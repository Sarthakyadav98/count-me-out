import type { Database } from "../database.ts";
import { answerHackathonQuestion } from "./hackathon-question.ts";
import { WITHHELD_CODES } from "./privatise.ts";
import { TABLES } from "./schema.ts";

export interface PrivacyCheck {
  check: string;
  passed: boolean;
  detail: string;
}

/** Raw columns holding something that could identify a person or place. */
const IDENTIFYING: Record<string, string[]> = {
  raw_patients: [
    "Id", "SSN", "DRIVERS", "PASSPORT", "FIRST", "LAST", "MAIDEN", "BIRTHPLACE", "ADDRESS",
    "CITY", "COUNTY", "ZIP", "LAT", "LON",
  ],
  raw_conditions: ["PATIENT", "ENCOUNTER"],
  raw_medications: ["PATIENT", "ENCOUNTER", "PAYER"],
  raw_observations: ["PATIENT", "ENCOUNTER"],
};

/** Shorter values such as ZIP codes would match inside unrelated codes by chance. */
const SHORTEST_PARTIAL_MATCH = 6;

/** Test the finished research tables. If any check fails, they must not be published. */
export async function checkPrivacy(db: Database): Promise<PrivacyCheck[]> {
  return [
    await noIdentifiersLeft(db),
    await datesShiftedTogether(db),
    await noRecordsLost(db),
    await answerUnchanged(db),
  ];
}

/** Search every text value in the output for every real name, address and ID. */
async function noIdentifiersLeft(db: Database): Promise<PrivacyCheck> {
  const real = Object.entries(IDENTIFYING).flatMap(([table, columns]) =>
    columns.map((column) => `SELECT "${column}" AS secret FROM ${table}`),
  );
  await db.run(`CREATE OR REPLACE TEMP TABLE secrets AS
    SELECT DISTINCT trim(secret) AS secret FROM (${real.join(" UNION ALL ")})
    WHERE length(trim(secret)) > 0`);

  // Columns are read from the database, so a column added later is scanned too.
  const columns = await db.rows<{ table: string; column: string; type: string }>(`
    SELECT table_name AS "table", column_name AS "column", data_type AS type
    FROM duckdb_columns() WHERE database_name = 'research' AND data_type IN ('VARCHAR', 'VARCHAR[]')
  `);
  const values = columns.map(({ table, column, type }) => {
    const value = type === "VARCHAR[]" ? `unnest("${column}")` : `"${column}"`;
    return `SELECT DISTINCT '${table}.${column}' AS place, ${value} AS value FROM research.${table}`;
  });
  await db.run(`CREATE OR REPLACE TEMP TABLE published AS ${values.join(" UNION ALL ")}`);

  const whole = await db.rows<{ place: string }>(
    "SELECT DISTINCT place FROM published WHERE value IN (SELECT secret FROM secrets)",
  );
  // Real IDs hidden inside longer text. Made-up IDs are random, so they are skipped.
  const partial = await db.rows<{ place: string }>(`
    SELECT DISTINCT place FROM published JOIN secrets
      ON length(secret) >= ${SHORTEST_PARTIAL_MATCH} AND contains(lower(value), lower(secret))
    WHERE place NOT LIKE '%\\_id' ESCAPE '\\'
  `);
  const leaks = [...new Set([...whole, ...partial].map((leak) => leak.place))];
  const searched = await db.count("SELECT count(*) FROM secrets");
  return {
    check: "No real name, address or ID in the output",
    passed: leaks.length === 0,
    detail:
      leaks.length === 0
        ? `searched ${columns.length} columns for ${searched.toLocaleString("en")} real values`
        : `found in ${leaks.join(", ")}`, // the place only, never the value itself
  };
}

/** For each patient, every kind of date must have moved by that patient's one shift. */
async function datesShiftedTogether(db: Database): Promise<PrivacyCheck> {
  const dateColumns: [table: string, column: string][] = [
    ["patients", "birth_date"], ["patients", "death_date"],
    ["conditions", "start_date"], ["conditions", "stop_date"],
    ["medications", "start_date"], ["medications", "stop_date"],
    ["observations", "record_date"],
  ];
  const comparisons = dateColumns.map(([table, column]) => {
    // Rows withheld from the output have no shifted date to compare with.
    const kept = table === "observations" ? `WHERE code NOT IN (${WITHHELD_CODES})` : "";
    return `
      SELECT person_shift,
             CASE WHEN after.first_day IS NULL THEN NULL
                  ELSE after.first_day - before.first_day END AS first_moved,
             CASE WHEN after.last_day IS NULL THEN NULL
                  ELSE after.last_day - before.last_day END AS last_moved
      FROM person
      JOIN (SELECT patient_id, min(${column}) AS first_day, max(${column}) AS last_day
            FROM clean_${table} ${kept} GROUP BY ALL) AS before ON before.patient_id = person.patient_id
      LEFT JOIN (SELECT patient_id, min(${column}) AS first_day, max(${column}) AS last_day
            FROM research.${table} GROUP BY ALL) AS after ON after.patient_id = person.public_id`;
  });
  const wrong = await db.count(`
    SELECT count(*) FROM (${comparisons.join(" UNION ALL ")})
    WHERE first_moved <> person_shift OR last_moved <> person_shift OR person_shift = 0
  `);
  return {
    check: "All of a patient's dates moved by the same number of days",
    passed: wrong === 0,
    detail: wrong === 0 ? `checked ${dateColumns.length} date columns` : `${wrong} mismatches`,
  };
}

async function noRecordsLost(db: Database): Promise<PrivacyCheck> {
  const lost: string[] = [];
  for (const table of TABLES) {
    const kept = table === "observations" ? `WHERE code NOT IN (${WITHHELD_CODES})` : "";
    const expected = await db.count(`SELECT count(*) FROM clean_${table} ${kept}`);
    const actual = await db.count(`SELECT count(*) FROM research.${table}`);
    if (expected !== actual) lost.push(table);
  }
  return {
    check: "Every clean record is published, except the ones withheld on purpose",
    passed: lost.length === 0,
    detail: lost.length === 0 ? `checked ${TABLES.length} tables` : `wrong count in ${lost.join(", ")}`,
  };
}

async function answerUnchanged(db: Database): Promise<PrivacyCheck> {
  const before = await answerHackathonQuestion(db, (name) => `clean_${name}`);
  const after = await answerHackathonQuestion(db, (name) => `research.${name}`);
  return {
    check: "The research answer is the same before and after",
    passed: before === after,
    // Not the numbers themselves: on a small dataset they could be under 10.
    detail: before === after ? "same answer from the clean and private data" : "answers differ",
  };
}

export async function publishedRows(db: Database): Promise<{ table: string; rows: number }[]> {
  const counts = [];
  for (const table of TABLES) {
    counts.push({ table, rows: await db.count(`SELECT count(*) FROM research.${table}`) });
  }
  return counts;
}
