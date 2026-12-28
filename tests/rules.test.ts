import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { Database } from "../src/database.ts";
import { clean } from "../src/pipeline/clean.ts";
import { ingest } from "../src/pipeline/ingest.ts";
import { dataFolder, type DataFolder, type Row } from "./data-folder.ts";

/** Every rule at its edges: the last value that passes, and the first that does not. */

let db: Database;
beforeEach(async () => {
  db = await Database.open();
});
afterEach(() => db.close());

const NONE: DataFolder = { conditions: [], medications: [], observations: [] };

async function cleaned(data: DataFolder): Promise<void> {
  await ingest(db, dataFolder({ ...NONE, ...data }));
  await clean(db);
}
const rejectedFor = async (): Promise<string[]> =>
  (await db.rows<{ rule: string }>("SELECT rule FROM rejected_rows")).map(({ rule }) => rule);
async function flagsOf(table: string): Promise<string[]> {
  const [row] = await db.rows<{ flags: string[] }>(`SELECT flags FROM clean_${table}`);
  return row!.flags;
}

describe.each(["conditions", "medications"] as const)("a bad row in %s", (table) => {
  test.each<[rule: string, bad: Row]>([
    ["unknown_patient", { PATIENT: "nobody" }],
    ["missing_code", { CODE: "" }],
    ["invalid_date", { START: "2001-02-30" }],
    ["invalid_date", { START: "yesterday" }],
    ["invalid_date", { START: "" }],
    ["future_date", { START: "2999-01-01" }],
    ["before_birth", { START: "1959-12-31" }],
  ])("is rejected for %s: %o", async (rule, bad) => {
    await cleaned({ [table]: [bad] });
    expect(await rejectedFor()).toEqual([rule]);
  });

  test("is removed if it repeats an earlier row exactly", async () => {
    await cleaned({ [table]: [{}, {}] });
    expect(await rejectedFor()).toEqual(["exact_duplicate"]);
  });

  test("loses an unreadable stop date, but keeps the row", async () => {
    await cleaned({ [table]: [{ STOP: "soon" }] });
    expect(await rejectedFor()).toEqual([]);
    expect(await flagsOf(table)).toContain("stop_invalid");
  });

  test("may stop on the day it started", async () => {
    await cleaned({ [table]: [{ START: "2001-05-10", STOP: "2001-05-10" }] });
    expect(await flagsOf(table)).toEqual([]);
  });
});

describe("a date", () => {
  test.each([
    ["2002-01-01", "2002-01-01"],
    ["2002-01-01T00:00:00Z", "2002-01-01"],
    ["2004-02-29T10:00:00Z", "2004-02-29"], // a leap year
  ])("written %s is read as %s", async (written, expected) => {
    await cleaned({ observations: [{ DATE: written }] });
    expect(await db.rows("SELECT record_date::TEXT AS day FROM clean_observations")).toEqual([{ day: expected }]);
  });

  test.each(["2003-02-29", "2002-13-01", "2002-1-1", "2002/01/01", "20020101", "2002-01-01 10:00", "2002-01-01T10:00:00+05:30"])(
    "written %s is rejected, never guessed",
    async (written) => {
      await cleaned({ observations: [{ DATE: written }] });
      expect(await rejectedFor()).toEqual(["invalid_date"]);
    },
  );
});

describe("compared with the patient's life, a record", () => {
  test.each<[when: string, date: string, flags: string[]]>([
    ["on the day of birth", "1960-01-01", []],
    ["on the day of death", "2010-01-01", []],
    ["the day after death", "2010-01-02", ["after_death"]],
    ["60 days after death", "2010-03-02", ["after_death"]],
    ["61 days after death", "2010-03-03", ["after_death", "over_60_days_after_death"]],
  ])("%s is kept with the right marks", async (_when, DATE, flags) => {
    await cleaned({ patients: [{ DEATHDATE: "2010-01-01" }], observations: [{ DATE }] });
    expect(await rejectedFor()).toEqual([]);
    expect(await flagsOf("observations")).toEqual(flags);
  });
});

describe("a patient", () => {
  test.each<[rule: string, patients: Row[]]>([
    ["missing_patient_id", [{ Id: "" }]],
    ["repeated_patient_id", [{}, { FIRST: "Someone", LAST: "Else" }]],
    ["invalid_birth_date", [{ BIRTHDATE: "" }]],
    ["invalid_birth_date", [{ BIRTHDATE: "2999-01-01" }]],
  ])("is rejected for %s", async (rule, patients) => {
    await cleaned({ patients });
    expect(await rejectedFor()).toEqual([rule]);
  });

  test.each(["1950-01-01", "not known"])("with the impossible death date %s is kept as alive, and marked", async (DEATHDATE) => {
    await cleaned({ patients: [{ DEATHDATE }] });
    expect(await db.rows("SELECT death_date, flags FROM clean_patients")).toEqual([
      { death_date: null, flags: ["death_date_invalid"] },
    ]);
  });
});

describe("a lab value", () => {
  const GLOBULIN = { CODE: "10834-0" };
  const EGFR = { CODE: "33914-3" };

  test.each<[name: string, row: Row, value: number, unit: string]>([
    ["the lowest possible HbA1c", { VALUE: "2" }, 2, "%"],
    ["the highest possible HbA1c", { VALUE: "25" }, 25, "%"],
    ["exactly 5.7, not rounded", { VALUE: "5.7" }, 5.7, "%"],
    ["HbA1c in mmol/mol", { VALUE: "39", UNITS: "mmol/mol" }, 5.72, "%"],
    ["globulin already in g/dL", { ...GLOBULIN, VALUE: "2.7", UNITS: "g/dL" }, 2.7, "g/dL"],
    ["globulin with the wrong label", { ...GLOBULIN, VALUE: "9", UNITS: "g/L" }, 9, "g/dL"],
    ["globulin really in g/L", { ...GLOBULIN, VALUE: "9.5", UNITS: "g/L" }, 0.95, "g/dL"],
    ["eGFR with a shortened unit", { ...EGFR, VALUE: "90", UNITS: "mL/min" }, 90, "mL/min/{1.73_m2}"],
    ["an enzyme with another spelling", { CODE: "1742-6", VALUE: "30", UNITS: "[iU]/L" }, 30, "U/L"],
  ])("is stored correctly: %s", async (_name, row, value, unit) => {
    await cleaned({ observations: [row] });
    const [stored] = await db.rows<{ value_number: number; unit: string }>("SELECT * FROM clean_observations");
    expect(stored!.value_number).toBeCloseTo(value, 2);
    expect(stored!.unit).toBe(unit);
  });

  test.each<[rule: string, row: Row]>([
    ["implausible_value", { VALUE: "1.9" }],
    ["implausible_value", { VALUE: "25.1" }],
    ["implausible_value", { VALUE: "-6.1" }],
    ["implausible_value", { VALUE: "400", UNITS: "mmol/mol" }], // 38.7% once converted
    ["implausible_value", { ...GLOBULIN, VALUE: "95", UNITS: "g/L" }],
    ["implausible_value", { ...EGFR, VALUE: "251", UNITS: "mL/min/{1.73_m2}" }],
    ["value_not_a_number", { VALUE: '"6,1"' }],
    ["value_not_a_number", { VALUE: "NaN" }],
    ["value_not_a_number", { VALUE: "inf" }],
    ["value_not_a_number", { VALUE: "6.1%" }],
    ["value_not_a_number", { VALUE: "'); DROP TABLE clean_patients; --" }],
  ])("is rejected for %s: %o", async (rule, row) => {
    await cleaned({ observations: [row] });
    expect(await rejectedFor()).toEqual([rule]);
    expect(await db.count("SELECT count(*) FROM clean_patients")).toBe(1);
  });

  test("written in two units at the same moment is not a conflict", async () => {
    await cleaned({
      observations: [
        { ...GLOBULIN, VALUE: "2.7", UNITS: "g/dL" },
        { ...GLOBULIN, VALUE: "27", UNITS: "g/L" },
      ],
    });
    const rows = await db.rows<{ flags: string[] }>("SELECT flags FROM clean_observations");
    expect(rows.flatMap(({ flags }) => flags)).not.toContain("conflicting_results_same_time");
  });

  test("of a test with no rule uses its most common unit, and rejects any other", async () => {
    const glucose = { CODE: "2339-0", UNITS: "mg/dL" };
    await cleaned({
      observations: [
        { ...glucose, VALUE: "90" }, { ...glucose, VALUE: "95" }, { ...glucose, VALUE: "5", UNITS: "mmol/L" },
      ],
    });
    expect(await rejectedFor()).toEqual(["unexpected_unit"]);
  });
});

test("a prescription with no readable drug name is rejected", async () => {
  await cleaned({ medications: [{ DESCRIPTION: "" }] });
  expect(await rejectedFor()).toEqual(["missing_drug_name"]);
});

test("cleaning twice gives the same result as cleaning once", async () => {
  await cleaned({ observations: [{}, {}, { VALUE: "high" }] });
  const once = await db.rows("SELECT * FROM rejected_rows ORDER BY ALL");
  await clean(db);
  expect(await db.rows("SELECT * FROM rejected_rows ORDER BY ALL")).toEqual(once);
});
