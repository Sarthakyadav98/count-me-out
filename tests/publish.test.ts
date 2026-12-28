import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";

import { Database } from "../src/database.ts";
import { answerHackathonQuestion } from "../src/pipeline/hackathon-question.ts";
import type { DataFolder } from "./data-folder.ts";
import { runPipeline as runStages } from "./run-pipeline.ts";

let privateDir: string;
let outputDir: string;
let output: string;
beforeEach(() => {
  privateDir = mkdtempSync(join(tmpdir(), "private-"));
  outputDir = mkdtempSync(join(tmpdir(), "output-"));
  output = join(outputDir, "research.duckdb");
});

const runPipeline = (data: DataFolder = {}) => runStages(data, { privateDir, outputDir });

async function query<Row>(sql: string, path = output): Promise<Row[]> {
  const db = await Database.open(path);
  try {
    return await db.rows<Row>(sql);
  } finally {
    db.close();
  }
}

/** Fix one patient's shift in advance, so a test can choose it. */
async function presetShift(days: number): Promise<void> {
  await runPipeline();
  await query(`UPDATE id_map SET shift_days = ${days} WHERE kind = 'patient'`, join(privateDir, "identities.duckdb"));
}

test("a clean run is published with made-up IDs", async () => {
  const result = await runPipeline();
  expect(result.published).toBe(true);
  const [patient] = await query<{ patient_id: string }>("SELECT * FROM patients");
  expect(patient?.patient_id).toMatch(/^patient-[0-9a-f]{16}$/);
  expect(Object.keys(patient ?? {})).not.toContain("FIRST");
});

test("made-up IDs and shifts stay the same on every run", async () => {
  await runPipeline();
  const first = await query("SELECT patient_id, birth_date FROM patients");
  await runPipeline();
  expect(await query("SELECT patient_id, birth_date FROM patients")).toEqual(first);
});

test("one shift moves all of a patient's dates and keeps the gaps between them", async () => {
  await presetShift(-100);
  await runPipeline();
  expect(
    await query(`SELECT birth_date::TEXT AS born, started::TEXT AS started, tested::TEXT AS tested
      FROM patients, (SELECT start_date AS started FROM medications),
           (SELECT record_date AS tested FROM observations)`),
  ).toEqual([{ born: "1959-09-23", started: "2000-09-23", tested: "2001-09-23" }]);
});

test("someone who starts on their 18th birthday stays 18 when a leap day moves it", async () => {
  await presetShift(-10);
  await runPipeline({
    patients: [{ BIRTHDATE: "2004-03-01" }],
    medications: [{ START: "2022-03-01T10:00:00Z" }],
    conditions: [{ START: "2022-03-01" }],
    observations: [{ DATE: "2022-06-01T10:00:00Z" }],
  });
  // Worked out from the shifted dates the age would be 17, and they would be lost.
  expect(
    await query(`SELECT age, date_sub('year', birth_date, start_date)::INTEGER AS from_shifted
      FROM medications JOIN patients USING (patient_id)`),
  ).toEqual([{ age: 18, from_shifted: 17 }]);
  const db = await Database.open(output);
  expect(await answerHackathonQuestion(db, (name) => name)).toBe(1);
  db.close();
});

test("ages of 90 and over are grouped, and the birth date is withheld", async () => {
  await runPipeline({
    patients: [{ BIRTHDATE: "1905-01-01" }], // 97 at the HbA1c test
  });
  expect(await query("SELECT birth_date FROM patients")).toEqual([{ birth_date: null }]);
  expect(await query("SELECT age FROM observations")).toEqual([{ age: 90 }]);
});

test("ECG traces, and scores that add up to an exact age, are withheld", async () => {
  const result = await runPipeline({
    observations: [
      {},
      { CODE: "29303009", TYPE: "text", VALUE: "0.01 0.02", UNITS: "" },
      { CODE: "QALY", VALUE: "80.5", UNITS: "a" },
      { CODE: "DALY", VALUE: "14.5", UNITS: "a" },
    ],
  });
  expect(result.published).toBe(true);
  expect(await query("SELECT code FROM observations")).toEqual([{ code: "4548-4" }]);
});

test.each<[where: string, data: DataFolder]>([
  ["a column of its own", { patients: [{ GENDER: "Person" }] }],
  ["the middle of a text result", {
    observations: [{ TYPE: "text", VALUE: "Reviewed with Mr PERSON today", UNITS: "" }],
  }],
  ["a diagnosis description", {
    patients: [{ SSN: "999-12-3456" }],
    conditions: [{ DESCRIPTION: "Diabetes 999-12-3456" }],
  }],
])("a real identity hidden in %s stops publication", async (_where, data) => {
  writeFileSync(output, "an older published copy");
  const result = await runPipeline(data);
  expect(result.published).toBe(false);
  expect(result.checks[0]).toMatchObject({ passed: false });
  expect(JSON.stringify(result.checks)).not.toMatch(/PERSON|999-12/); // the report must not leak it
  expect(existsSync(output)).toBe(false);
});

test.each([
  "Id", "SSN", "DRIVERS", "PASSPORT", "FIRST", "LAST", "MAIDEN", "BIRTHPLACE", "ADDRESS", "CITY", "COUNTY", "ZIP", "LAT", "LON",
])("a real %s that slips into the output stops publication", async (column) => {
  const secret = "SECRET-VALUE-1";
  const result = await runPipeline({
    patients: [{ [column]: secret, MARITAL: secret }], // MARITAL is published
    ...(column === "Id" && { conditions: [], medications: [], observations: [] }),
  });
  expect(result.published).toBe(false);
  expect(result.checks[0]?.detail).toBe("found in patients.marital_status");
  expect(existsSync(output)).toBe(false);
});

test("the same patient has the same made-up ID in all four tables", async () => {
  await runPipeline();
  const ids = await query(`SELECT DISTINCT patient_id FROM (SELECT patient_id FROM patients
    UNION ALL SELECT patient_id FROM conditions UNION ALL SELECT patient_id FROM medications
    UNION ALL SELECT patient_id FROM observations)`);
  expect(ids).toHaveLength(1);
});

test("a second installation gives the same patient a different ID", async () => {
  await runPipeline();
  const first = await query("SELECT patient_id FROM patients");
  await runStages({}, { privateDir: mkdtempSync(join(tmpdir(), "private-")), outputDir });
  expect(await query("SELECT patient_id FROM patients")).not.toEqual(first);
});

test.each([[89, 89], [90, 90], [91, 90]])("someone aged %i is published as %i", async (age, published) => {
  await runPipeline({ patients: [{ BIRTHDATE: `${2002 - age}-01-01` }] }); // the test is on 1 Jan 2002
  expect(await query("SELECT age FROM observations")).toEqual([{ age: published }]);
});
