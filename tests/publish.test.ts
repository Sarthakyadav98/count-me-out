import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";

import { Database } from "../src/database.ts";
import { clean } from "../src/pipeline/clean.ts";
import { answerHackathonQuestion } from "../src/pipeline/hackathon-question.ts";
import { ingest } from "../src/pipeline/ingest.ts";
import { publish, type PublishResult } from "../src/pipeline/publish.ts";
import { dataFolder, type DataFolder } from "./data-folder.ts";

let privateDir: string;
let outputDir: string;
let output: string;
beforeEach(() => {
  privateDir = mkdtempSync(join(tmpdir(), "private-"));
  outputDir = mkdtempSync(join(tmpdir(), "output-"));
  output = join(outputDir, "research.duckdb");
});

async function runPipeline(data: DataFolder = {}): Promise<PublishResult> {
  const db = await Database.open();
  try {
    await ingest(db, dataFolder(data));
    await clean(db);
    return await publish(db, privateDir, outputDir);
  } finally {
    db.close();
  }
}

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

test("ECG traces are withheld", async () => {
  const result = await runPipeline({
    observations: [{}, { CODE: "29303009", TYPE: "text", VALUE: "0.01 0.02", UNITS: "" }],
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
