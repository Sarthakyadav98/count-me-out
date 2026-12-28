import { appendFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

import { Database } from "../src/database.ts";
import { ingest } from "../src/pipeline/ingest.ts";
import { scanCsv } from "../src/pipeline/scan.ts";
import { dataFolder } from "./data-folder.ts";

let db: Database;
beforeEach(async () => {
  db = await Database.open();
});
afterEach(() => db.close());

test("values are loaded exactly as written", async () => {
  await ingest(db, dataFolder());
  expect(await db.rows("SELECT DATE, VALUE FROM raw_observations")).toEqual([
    { DATE: "2002-01-01T10:00:00Z", VALUE: "6.1" },
  ]);
});

test.each([
  ["too few fields", "2001-01-01,only,three"],
  ["too many fields", "2001-01-01,,p1,e1,1,Flu,extra,extra"],
])("a row with %s is recorded, not dropped", async (_name, line) => {
  const folder = dataFolder();
  appendFileSync(join(folder, "conditions.csv"), `${line}\n`);
  const counts = await ingest(db, folder);
  expect(counts.find((count) => count.table === "conditions")).toEqual({
    table: "conditions", inFile: 2, loaded: 1, rejected: 1,
  });
  expect(await db.rows("SELECT table_name, row_ref, rule FROM rejected_rows")).toEqual([
    { table_name: "conditions", row_ref: "line 3", rule: "malformed_row" },
  ]);
});

test("a line break inside quotes does not split a row", async () => {
  const folder = dataFolder();
  appendFileSync(join(folder, "conditions.csv"), '2001-01-01,,p1,e1,1,"two\nlines"\n');
  const counts = await ingest(db, folder);
  expect(counts.find((count) => count.table === "conditions")?.loaded).toBe(2);
});

test.each([
  ["Windows line endings", "a,b\r\n1,2\r\n3,4\r\n", 2],
  ["no line break at the end", "a,b\n1,2\n3,4", 2],
  ["blank lines", "a,b\n1,2\n\n3,4\n\n", 2],
  ["a line break inside quotes", 'a,b\n1,"two\nlines"\n', 1],
  ["doubled quotes inside quotes", 'a,b\n1,"say ""hi"""\n', 1],
  ["a byte order mark from Excel", "\uFEFFa,b\n1,2\n", 1],
  ["quoted column names", '"a","b"\n1,2\n', 1],
  ["only a header", "a,b\n", 0],
])("rows are counted correctly with %s", async (_name, text, rows) => {
  const path = join(dataFolder(), "small.csv");
  writeFileSync(path, text);
  expect(await scanCsv(path)).toEqual({ header: ["a", "b"], rows });
});

test("a missing file stops the run", async () => {
  const folder = dataFolder();
  rmSync(join(folder, "medications.csv"));
  await expect(ingest(db, folder)).rejects.toThrow("medications.csv");
});

test("a missing column stops the run", async () => {
  const folder = dataFolder();
  writeFileSync(join(folder, "conditions.csv"), "START,PATIENT\n2000-01-01,p1\n");
  await expect(ingest(db, folder)).rejects.toThrow("STOP");
});

test("columns in another order still load, and an unknown column is left behind", async () => {
  const folder = dataFolder();
  writeFileSync(
    join(folder, "conditions.csv"),
    "PHONE,CODE,START,STOP,PATIENT,ENCOUNTER,DESCRIPTION\n555,1,2000-01-01,,p1,e1,Flu\n",
  );
  await ingest(db, folder);
  const [row] = await db.rows<Record<string, unknown>>("SELECT * FROM raw_conditions");
  expect(row).toMatchObject({ CODE: "1", START: "2000-01-01" });
  expect(row).not.toHaveProperty("PHONE");
});
