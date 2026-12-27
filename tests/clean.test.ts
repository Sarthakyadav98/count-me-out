import { afterEach, beforeEach, expect, test } from "vitest";

import { Database } from "../src/database.ts";
import { clean } from "../src/pipeline/clean.ts";
import { ingest } from "../src/pipeline/ingest.ts";
import { dataFolder, type DataFolder, type Row } from "./data-folder.ts";

let db: Database;
beforeEach(async () => {
  db = await Database.open();
});
afterEach(() => db.close());

async function cleaned(data: DataFolder): Promise<void> {
  await ingest(db, dataFolder(data));
  await clean(db);
}
const rejections = () =>
  db.rows("SELECT table_name, row_ref, rule FROM rejected_rows ORDER BY table_name, row_ref");
const observations = () =>
  db.rows("SELECT value_number, unit, flags FROM clean_observations ORDER BY row_id");

test.each<[rule: string, bad: Row]>([
  ["unknown_patient", { PATIENT: "nobody" }],
  ["unknown_patient", { PATIENT: "" }],
  ["missing_code", { CODE: "" }],
  ["invalid_date", { DATE: "2002-02-30T10:00:00Z" }],
  ["invalid_date", { DATE: "01/02/2002" }],
  ["invalid_date", { DATE: "" }],
  ["future_date", { DATE: "2999-01-01T10:00:00Z" }],
  ["before_birth", { DATE: "1950-01-01T10:00:00Z" }],
  ["missing_value", { VALUE: "" }],
  ["value_not_a_number", { VALUE: "high" }],
  ["unexpected_unit", { UNITS: "mg" }],
  ["unexpected_unit", { UNITS: "" }],
  // 48 mmol/mol is a normal reading, but nobody has an HbA1c of 48%
  ["implausible_value", { VALUE: "48" }],
])("an observation is rejected for %s: %o", async (rule, bad) => {
  await cleaned({ observations: [{}, bad] });
  expect(await rejections()).toEqual([{ table_name: "observations", row_ref: "row 2", rule }]);
});

test("only the later exact copies of a row are removed", async () => {
  await cleaned({ observations: [{}, {}, {}, { VALUE: "6.2" }] });
  expect(await rejections()).toMatchObject([
    { row_ref: "row 2", rule: "exact_duplicate" },
    { row_ref: "row 3", rule: "exact_duplicate" },
  ]);
  const kept = await db.rows<{ flags: string[] }>("SELECT flags FROM clean_observations");
  expect(kept.map((row) => row.flags.includes("conflicting_results_same_time"))).toEqual([true, true]);
});

test("HbA1c in mmol/mol is converted to %", async () => {
  await cleaned({ observations: [{ VALUE: "48", UNITS: "mmol/mol" }] });
  const [row] = await db.rows<{ value_number: number; unit: string }>(
    "SELECT value_number, unit FROM clean_observations",
  );
  expect(row?.unit).toBe("%");
  expect(row?.value_number).toBeCloseTo(6.5, 1);
});

test("globulin labelled g/L is relabelled or converted depending on its value", async () => {
  const globulin = { CODE: "10834-0", UNITS: "g/L" };
  await cleaned({ observations: [{ ...globulin, VALUE: "2.7" }, { ...globulin, VALUE: "27" }] });
  expect(await observations()).toMatchObject([
    { value_number: 2.7, unit: "g/dL", flags: ["time_removed_from_date", "unit_relabelled"] },
    { value_number: 2.7, unit: "g/dL", flags: ["time_removed_from_date", "unit_converted"] },
  ]);
});

test("a stop date before the start is blanked and flagged, and the row is kept", async () => {
  await cleaned({
    medications: [{ START: "2001-05-10T10:00:00Z", STOP: "2001-05-04T10:00:00Z" }, { STOP: "" }],
  });
  expect(await db.rows("SELECT stop_date, flags FROM clean_medications ORDER BY row_id")).toEqual([
    { stop_date: null, flags: ["time_removed_from_date", "stop_invalid"] },
    { stop_date: null, flags: ["time_removed_from_date", "blank_stop_means_ongoing"] },
  ]);
});

test("records after death are kept and flagged", async () => {
  await cleaned({
    patients: [{ DEATHDATE: "2002-01-01" }],
    observations: [{ DATE: "2002-01-02T00:10:00Z" }, { DATE: "2002-06-01T00:10:00Z" }],
  });
  const rows = await db.rows<{ flags: string[] }>("SELECT flags FROM clean_observations ORDER BY row_id");
  expect(rows[0]?.flags).toEqual(["time_removed_from_date", "after_death"]);
  expect(rows[1]?.flags).toContain("over_60_days_after_death");
});

test("a rejected patient's records are rejected too", async () => {
  await cleaned({ patients: [{ BIRTHDATE: "1960-13-01" }] });
  expect((await rejections()).map((row) => (row as { rule: string }).rule)).toEqual([
    "unknown_patient", "unknown_patient", "unknown_patient", "invalid_birth_date",
  ]);
});

test("the calendar date is kept as written, with no time zone change", async () => {
  await cleaned({ observations: [{ DATE: "2002-01-01T23:59:59Z" }] });
  expect(await db.rows("SELECT record_date::TEXT AS day FROM clean_observations")).toEqual([
    { day: "2002-01-01" },
  ]);
});

test("age counts completed years on the day of the record", async () => {
  await cleaned({
    patients: [{ BIRTHDATE: "1984-01-01" }],
    observations: [{ DATE: "2001-12-31T10:00:00Z" }, { DATE: "2002-01-01T10:00:00Z" }],
    conditions: [], medications: [],
  });
  expect(await db.rows("SELECT age FROM clean_observations ORDER BY row_id")).toEqual([
    { age: 17 }, { age: 18 },
  ]);
});
