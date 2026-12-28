import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Target } from "../attack/attacks.ts";
import { Database } from "../database.ts";
import { clean } from "../pipeline/clean.ts";
import { ingest } from "../pipeline/ingest.ts";
import { publish } from "../pipeline/publish.ts";
import { FILES, TABLES, type TableName } from "../pipeline/schema.ts";

/**
 * A made-up town for the live demo. Attacking it shows the real risk without ever
 * weakening the protection on the research dataset.
 */

type Row = Record<string, string>;

const TOWN_SIZE = 600;
export const SECRET = { code: "44054006", name: "type 2 diabetes" };
const DIAGNOSES = {
  hypertension: { code: "59621000", name: "Hypertension" },
  asthma: { code: "195967001", name: "Asthma" },
  anemia: { code: "271737000", name: "Anemia (disorder)" },
  osteoporosis: { code: "64859006", name: "Osteoporosis (disorder)" },
};
const BODY_WEIGHT = "29463-7";

export interface Resident extends Target {
  id: string;
  name: string;
  summary: string;
  hasSecret: boolean;
}

/** The people judges can go after. The attacker knows everything here but hasSecret. */
export const RESIDENTS: Resident[] = [
  resident("maya", "Maya Rivera", "F", 62, 71.3, ["asthma", "anemia"], true),
  resident("tom", "Tom Okafor", "M", 47, 88.6, ["hypertension", "asthma"], false),
  resident("lena", "Lena Fischer", "F", 78, 54.2, ["osteoporosis", "anemia"], false),
  resident("raj", "Raj Menon", "M", 55, 93.4, ["hypertension", "anemia"], true),
];

export interface BadInput {
  title: string;
  row: Row;
}

/** Bad rows added to the town's files, to show how the pipeline responds. */
const BAD_OBSERVATIONS: BadInput[] = [
  { title: "HbA1c in an unknown unit", row: { VALUE: "6.1", UNITS: "mg" } },
  { title: "HbA1c of 48%, which is impossible", row: { VALUE: "48" } },
  { title: "30 February", row: { DATE: "2015-02-30T10:00:00Z" } },
  { title: "A test in the year 2999", row: { DATE: "2999-01-01T10:00:00Z" } },
  { title: "A test before the patient was born", row: { DATE: "1890-01-01T10:00:00Z" } },
  { title: "A patient who does not exist", row: { PATIENT: "unknown-person" } },
  { title: "A value that is not a number", row: { VALUE: "high" } },
  { title: "HbA1c in mmol/mol, which we can convert", row: { VALUE: "48", UNITS: "mmol/mol" } },
];

export interface BadInputResult {
  title: string;
  value: string;
  unit: string;
  date: string;
  outcome: "rejected" | "kept";
  rule: string;
  explanation: string;
}

export interface Town {
  db: Database;
  badInputs: BadInputResult[];
}

export const TOWN_PEOPLE = TOWN_SIZE + RESIDENTS.length;

/** Write the town's files and run them through the real pipeline. */
export async function buildTown(): Promise<Town> {
  const temporary = (name: string): string => mkdtempSync(join(tmpdir(), `town-${name}-`));
  const [dataDir, privateDir, outputDir] = [temporary("data"), temporary("private"), temporary("out")];
  const rows = townRows();
  const firstBadRow = rows.observations.length + 1;
  rows.observations.push(
    ...BAD_OBSERVATIONS.map(({ row }) => ({ ...hba1c("person-9", "2015-03-01", 6.1), ...row })),
  );
  for (const table of TABLES) {
    const columns: readonly string[] = FILES[table];
    const lines = rows[table].map((row) => columns.map((column) => row[column] ?? "").join(","));
    writeFileSync(join(dataDir, `${table}.csv`), [columns.join(","), ...lines, ""].join("\n"));
  }

  const working = await Database.open();
  try {
    await ingest(working, dataDir);
    await clean(working);
    const badInputs: BadInputResult[] = [];
    for (const [i, { title }] of BAD_OBSERVATIONS.entries()) {
      badInputs.push({ title, ...(await outcomeOf(working, firstBadRow + i)) });
    }
    const { published, checks } = await publish(working, privateDir, outputDir);
    if (!published) throw new Error(`The demo town was not published: ${JSON.stringify(checks)}`);
    return { db: await Database.open(join(outputDir, "research.duckdb")), badInputs };
  } finally {
    working.close();
  }
}

async function outcomeOf(db: Database, rowId: number): Promise<Omit<BadInputResult, "title">> {
  const [raw] = await db.rows<{ value: string; unit: string; date: string }>(
    `SELECT coalesce(VALUE, '') AS value, coalesce(UNITS, '') AS unit, coalesce(DATE, '') AS date
     FROM raw_observations WHERE row_id = $1`, [rowId]);
  if (!raw) throw new Error(`Demo row ${rowId} is missing`);
  const [rejection] = await db.rows<{ rule: string; reason: string }>(
    "SELECT rule, reason FROM rejected_rows WHERE table_name = 'observations' AND row_ref = $1",
    [`row ${rowId}`]);
  if (rejection) {
    return { ...raw, outcome: "rejected", rule: rejection.rule, explanation: rejection.reason };
  }
  const [kept] = await db.rows<{ value: number; unit: string; flags: string[] }>(
    "SELECT value_number AS value, unit, flags FROM clean_observations WHERE row_id = $1", [rowId]);
  return {
    ...raw, outcome: "kept",
    rule: kept?.flags.find((flag) => flag.startsWith("unit_")) ?? "",
    explanation: `Stored as ${kept?.value.toFixed(1)} ${kept?.unit}`,
  };
}

function townRows(): Record<TableName, Row[]> {
  const rows: Record<TableName, Row[]> = {
    patients: [], conditions: [], medications: [], observations: [],
  };
  const random = seededRandom(2026);

  for (let i = 0; i < TOWN_SIZE; i += 1) {
    const age = 25 + Math.floor(random() * 60);
    const sex = random() < 0.5 ? "F" : "M";
    const illnesses = Object.values(DIAGNOSES).filter(() => random() < 0.3);
    const weight = Math.round((50 + random() * 60) * 10) / 10;
    // An ordinary neighbour must never fit a resident's description, or share their
    // exact weight, by chance.
    const sameAge = RESIDENTS.some((r) => r.sex === sex && r.ageAtLastRecord === age);
    const sameWeight = RESIDENTS.some((r) => r.weight === weight);
    addPerson(rows, {
      id: `person-${i}`, first: `Demo${i}`, last: `Neighbour${i}`, sex, age: sameAge ? age + 1 : age,
      weight: sameWeight ? weight + 1 : weight,
      diagnoses: illnesses.map((illness) => illness.code),
      hasSecret: random() < 0.35,
    });
  }
  for (const { id, name, sex, ageAtLastRecord, weight, diagnoses, hasSecret } of RESIDENTS) {
    const [first = "", last = ""] = name.split(" ");
    addPerson(rows, { id, first, last, sex, age: ageAtLastRecord, weight: weight ?? 70, diagnoses, hasSecret });
  }
  return rows;
}

interface Person {
  id: string; first: string; last: string; sex: "F" | "M"; age: number; weight: number;
  diagnoses: string[]; hasSecret: boolean;
}

function addPerson(rows: Record<TableName, Row[]>, person: Person): void {
  const LAST_VISIT = "2020-06-01";
  rows.patients.push({
    Id: person.id, FIRST: person.first, LAST: person.last, GENDER: person.sex,
    BIRTHDATE: `${2020 - person.age}-01-15`, RACE: "white", ETHNICITY: "nonhispanic", STATE: "Demo State",
  });
  const names = new Map(Object.values(DIAGNOSES).map(({ code, name }) => [code, name]));
  for (const code of person.diagnoses) {
    rows.conditions.push({
      START: "2012-04-01", PATIENT: person.id, CODE: code, DESCRIPTION: names.get(code) ?? code,
    });
  }
  if (person.hasSecret) {
    rows.conditions.push({
      START: "2013-04-01", PATIENT: person.id, CODE: SECRET.code, DESCRIPTION: "Diabetes",
    });
    rows.medications.push({
      START: "2013-05-01T09:00:00Z", PATIENT: person.id, CODE: "860975",
      DESCRIPTION: "24 HR Metformin hydrochloride 500 MG Extended Release Oral Tablet",
    });
  }
  rows.observations.push(hba1c(person.id, LAST_VISIT, person.hasSecret ? 7.1 : 5.2), {
    DATE: `${LAST_VISIT}T09:00:00Z`, PATIENT: person.id, CODE: BODY_WEIGHT, DESCRIPTION: "Body Weight",
    VALUE: String(person.weight), UNITS: "kg", TYPE: "numeric",
  });
}

function hba1c(patient: string, day: string, value: number): Row {
  return {
    DATE: `${day}T09:00:00Z`, PATIENT: patient, CODE: "4548-4",
    DESCRIPTION: "Hemoglobin A1c/Hemoglobin.total in Blood", VALUE: String(value), UNITS: "%",
    TYPE: "numeric",
  };
}

function resident(
  id: string, name: string, sex: "F" | "M", age: number, weight: number,
  illnesses: (keyof typeof DIAGNOSES)[], hasSecret: boolean,
): Resident {
  return {
    id, name, sex, weight, hasSecret, race: "white", ethnicity: "nonhispanic", alive: true,
    ageAtLastRecord: age,
    diagnoses: illnesses.map((illness) => DIAGNOSES[illness].code),
    summary: `${sex === "F" ? "Woman" : "Man"}, ${age}, ${weight} kg, has ${illnesses.join(" and ")}`,
  };
}

/** The same "random" numbers every time, so the demo never surprises us (mulberry32). */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
