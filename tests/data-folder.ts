import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FILES, TABLES, type TableName } from "../src/pipeline/schema.ts";

export type Row = Record<string, string>;
export type DataFolder = Partial<Record<TableName, Row[]>>;

const patient = { Id: "p1", BIRTHDATE: "1960-01-01", FIRST: "Test", LAST: "Person", GENDER: "F" };

/** Defaults for each table, so a test only states the values it cares about. */
const DEFAULTS: Record<TableName, Row> = {
  patients: patient,
  conditions: { START: "2000-01-01", PATIENT: "p1", CODE: "44054006", DESCRIPTION: "Diabetes" },
  medications: {
    START: "2001-01-01T10:00:00Z", PATIENT: "p1", CODE: "860975",
    DESCRIPTION: "24 HR Metformin hydrochloride 500 MG Extended Release Oral Tablet",
  },
  observations: {
    DATE: "2002-01-01T10:00:00Z", PATIENT: "p1", CODE: "4548-4",
    DESCRIPTION: "Hemoglobin A1c", VALUE: "6.1", UNITS: "%", TYPE: "numeric",
  },
};

/** Write a small data folder of made-up patients. Tables not given get one default row. */
export function dataFolder(data: DataFolder = {}): string {
  const folder = mkdtempSync(join(tmpdir(), "clinical-"));
  for (const table of TABLES) {
    const columns: readonly string[] = FILES[table];
    const lines = (data[table] ?? [{}]).map((row) => {
      const full = { ...DEFAULTS[table], ...row };
      return columns.map((column) => full[column] ?? "").join(",");
    });
    writeFileSync(join(folder, `${table}.csv`), [columns.join(","), ...lines, ""].join("\n"));
  }
  return folder;
}
