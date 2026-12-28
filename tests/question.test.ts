import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { Database } from "../src/database.ts";
import { buildQuery } from "../src/query/build-sql.ts";
import { parseQuestion } from "../src/query/question.ts";
import { runPipeline } from "./run-pipeline.ts";

let db: Database;
beforeAll(async () => {
  const folder = () => mkdtempSync(join(tmpdir(), "question-"));
  const outputDir = folder();
  const diabetes = { START: "2000-01-01", CODE: "44054006" };
  // Four people. Their name is stored as "race", so a test can see who matched.
  await runPipeline(
    {
      patients: [
        { Id: "p1", RACE: "ana", GENDER: "F", BIRTHDATE: "1960-01-01" },
        { Id: "p2", RACE: "ben", GENDER: "M", BIRTHDATE: "1970-01-01" },
        { Id: "p3", RACE: "cai", GENDER: "M", BIRTHDATE: "1980-01-01" },
        { Id: "p4", RACE: "dee", GENDER: "F", BIRTHDATE: "1990-01-01", DEATHDATE: "2015-01-01" },
      ],
      conditions: [
        { ...diabetes, PATIENT: "p1" },
        { ...diabetes, PATIENT: "p2" },
        { ...diabetes, PATIENT: "p4" },
      ],
      medications: [
        { PATIENT: "p1", START: "2001-01-01T10:00:00Z" },
        { PATIENT: "p2", START: "2005-01-01T10:00:00Z" },
        { PATIENT: "p2", START: "2006-01-01T10:00:00Z" },
        { PATIENT: "p4", START: "2012-01-01T10:00:00Z", DESCRIPTION: "lisinopril 10 MG Oral Tablet" },
      ],
      observations: [
        { PATIENT: "p1", DATE: "2001-01-01T10:00:00Z", VALUE: "6.5" }, // same day as metformin
        { PATIENT: "p1", DATE: "2002-01-01T10:00:00Z", VALUE: "5.0" },
        { PATIENT: "p2", DATE: "2005-06-01T10:00:00Z", VALUE: "7.0" },
        { PATIENT: "p2", DATE: "2007-01-01T10:00:00Z", VALUE: "5.5" },
        { PATIENT: "p3", DATE: "2010-01-01T10:00:00Z", VALUE: "5.7" }, // exactly 5.7
        {
          PATIENT: "p3", DATE: "2010-01-01T10:00:00Z", CODE: "72166-2", TYPE: "text",
          VALUE: "Never smoker", UNITS: "",
        },
      ],
    },
    { privateDir: folder(), outputDir },
  );
  db = await Database.open(join(outputDir, "research.duckdb"));
});
afterAll(() => db.close());

async function whoMatches(question: unknown): Promise<string[]> {
  const { sql, params } = buildQuery(parseQuestion(question));
  const people = await db.rows<{ name: string }>(
    `SELECT race AS name FROM patients JOIN (${sql}) USING (patient_id) WHERE matched ORDER BY name`,
    params,
  );
  return people.map((person) => person.name);
}

const HBA1C = "4548-4";
const DIABETES = "44054006";
const metformin = { drug: "metformin" };

test.each<[name: string, question: unknown, expected: string[]]>([
  [
    "the hackathon question",
    {
      start: metformin,
      all: [
        { patient: { ageAtStart: { min: 18 } } },
        { diagnosis: DIABETES },
        { lab: HBA1C, above: 5.7, timing: "after_start" },
      ],
    },
    ["ben"],
  ],
  [
    "a test on the starting day",
    { start: metformin, all: [{ lab: HBA1C, above: 5.7, timing: "same_day_as_start" }] },
    ["ana"],
  ],
  [
    "a test before the latest start",
    {
      start: { drug: "metformin", record: "latest" },
      all: [{ lab: HBA1C, timing: "before_start" }],
    },
    ["ben"],
  ],
  [
    "within a number of days after the start",
    { start: metformin, all: [{ lab: HBA1C, timing: "after_start", withinDays: 200 }] },
    ["ben"],
  ],
  ["never took a drug", { all: [{ diagnosis: DIABETES }], none: [metformin] }, ["dee"]],
  ["either of two drugs", { any: [metformin, { drug: "Lisinopril" }] }, ["ana", "ben", "dee"]],
  ["the first result", { all: [{ lab: HBA1C, record: "first", above: 6 }] }, ["ana", "ben"]],
  ["the latest result", { all: [{ lab: HBA1C, record: "latest", above: 5.6 }] }, ["cai"]],
  [
    // Ben's first is 7.0 in 2005 and his latest is 5.5 in 2007, after metformin in 2005 and 2006.
    "the latest result, compared with the start",
    { start: metformin, all: [{ lab: HBA1C, record: "latest", above: 6, timing: "after_start" }] },
    [],
  ],
  [
    // Ana had a test on her starting day, but her latest was a year later.
    "the latest result is not on the starting day",
    { start: metformin, all: [{ lab: HBA1C, record: "latest", timing: "same_day_as_start" }] },
    [],
  ],
  ["above does not include equal", { all: [{ lab: HBA1C, above: 5.7 }] }, ["ana", "ben"]],
  ["below", { all: [{ lab: HBA1C, below: 5.5 }] }, ["ana"]],
  ["at least two different days", { all: [{ ...metformin, atLeast: 2 }] }, ["ben"]],
  ["a text result", { all: [{ lab: "72166-2", is: "never smoker" }] }, ["cai"]],
  ["sex and age", { all: [{ patient: { sex: "M", ageAtLastRecord: { max: 35 } } }] }, ["cai"]],
  ["has died", { all: [{ patient: { alive: false } }] }, ["dee"]],
  ["age at the record", { all: [{ ...metformin, ageAtRecord: { min: 40 } }] }, ["ana"]],
  [
    "groups inside groups",
    {
      all: [{ any: [{ all: [{ diagnosis: DIABETES }, { patient: { sex: "F" } }] }, { drug: "x" }] }],
      none: [{ patient: { alive: false } }],
    },
    ["ana"],
  ],
  ["SQL typed as a drug name matches nobody", { all: [{ drug: "x' OR '1'='1" }] }, []],
])("%s", async (_name, question, expected) => {
  expect(await whoMatches(question)).toEqual(expected);
});

describe("a question is refused, never half answered, when", () => {
  test.each<[problem: string, question: unknown, message: RegExp]>([
    ["it is not an object", "SELECT * FROM patients", /must be an object/],
    ["it is empty", {}, /at least one of/],
    ["a list is empty", { all: [] }, /needs a list of blocks/],
    ["it has an unknown field", { all: [{ drug: "a", dose: 5 }] }, /all\[0\]: "dose" is not supported/],
    ["it asks about a calendar year", { all: [{ drug: "a", year: 2015 }] }, /dates are shifted/],
    ["a value has the wrong type", { all: [{ lab: "a", above: "5.7" }] }, /all\[0\]\.above/],
    ["timing has no start", { all: [{ drug: "a", timing: "after_start" }] }, /needs a "start"/],
    ["ageAtStart has no start", { all: [{ patient: { ageAtStart: { min: 1 } } }] }, /needs a "start"/],
    ["withinDays has no direction", { all: [{ drug: "a", withinDays: 5 }] }, /withinDays/],
    ["an age limit is above 90", { all: [{ patient: { ageAtLastRecord: { min: 95 } } }] }, /90/],
    ["groups are nested too deep", { all: [{ all: [{ all: [{ all: [{ all: [{ drug: "a" }] }] }] }] }] }, /nested/],
    ["an age is not a whole number", { all: [{ patient: { ageAtLastRecord: { min: 18.5 } } }] }, /ageAtLastRecord\.min/],
    ["an age is negative", { all: [{ patient: { ageAtLastRecord: { min: -1 } } }] }, /ageAtLastRecord\.min/],
    ["the ages are the wrong way round", { all: [{ patient: { ageAtLastRecord: { min: 60, max: 40 } } }] }, /greater than max/],
    ["a patient block is empty", { all: [{ patient: {} }] }, /at least one condition/],
    ["it asks for a name", { all: [{ patient: { firstName: "Maya" } }] }, /"firstName" is not supported/],
    ["it asks for columns", { all: [{ drug: "a" }], columns: ["SSN"] }, /"columns" is not supported/],
    ["it sends its own SQL", { sql: "SELECT * FROM patients" }, /"sql" is not supported/],
    ["a code is blank", { all: [{ drug: "  " }] }, /all\[0\]\.drug/],
    ["a list is not a list", { all: { drug: "a" } }, /needs a list/],
    ["a block is null", { all: [null] }, /must be an object/],
    ["a limit is missing its number", { all: [{ lab: "a", above: null }] }, /all\[0\]\.above/],
    ["atLeast is zero", { all: [{ drug: "a", atLeast: 0 }] }, /atLeast/],
    ["atLeast is used with one record", { all: [{ drug: "a", record: "first", atLeast: 2 }] }, /only the first record/],
    ["a text result has a number limit", { all: [{ lab: "a", is: "x", above: 1 }] }, /cannot be used/],
    ["the start is not one event", { start: { drug: "a", diagnosis: "b" }, all: [{ drug: "a" }] }, /start/],
    ["it has too many blocks", { all: Array(21).fill({ drug: "a" }) }, /at most 20/],
  ])("%s", (_problem, question, message) => {
    expect(() => parseQuestion(question)).toThrow(message);
  });
});
