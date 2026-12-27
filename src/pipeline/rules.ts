import { type Database, sqlText } from "../database.ts";
import type { TableName } from "./schema.ts";

/** A reason to reject a row. Checks run in order and the first failure wins. */
export interface Check {
  rule: string;
  fails: string; // SQL condition
  reason: string; // SQL text expression, written for a person
}

/** Something worth recording about a row we keep. A row can have several. */
export interface Flag {
  rule: string;
  when: string; // SQL condition
}

export interface CleanStep {
  table: TableName;
  source: string; // SQL query giving row_id and everything the rules need
  checks: Check[];
  flags: Flag[];
  columns: string[]; // SQL expressions for the clean table
}

export interface CleanCount {
  table: TableName;
  loaded: number;
  kept: number;
  rejected: number;
}

/**
 * Split raw rows into clean_<table> and rejected_rows.
 *
 * Every row goes to exactly one of the two, and row_id always points back to the
 * untouched raw row, so any change can be traced to its original value.
 */
export async function applyRules(db: Database, step: CleanStep): Promise<CleanCount> {
  const { table, checks, flags } = step;
  const pick = (value: (check: Check) => string): string =>
    `CASE ${checks.map((c) => `WHEN ${c.fails} THEN ${value(c)}`).join("\n")} END`;

  await db.run(`
    CREATE OR REPLACE TEMP TABLE checked AS
    SELECT *, ${pick((c) => sqlText(c.rule))} AS failed_rule, ${pick((c) => c.reason)} AS failed_reason
    FROM (${step.source})
  `);
  await db.run(
    `INSERT INTO rejected_rows
     SELECT $1, 'row ' || row_id, 'clean', failed_rule, failed_reason
     FROM checked WHERE failed_rule IS NOT NULL`,
    [table],
  );
  const flagList = flags.map((flag) => `CASE WHEN ${flag.when} THEN ${sqlText(flag.rule)} END`);
  await db.run(`
    CREATE OR REPLACE TABLE clean_${table} AS
    SELECT row_id, ${step.columns.join(", ")},
           list_filter([${flagList.join(", ")}], lambda flag: flag IS NOT NULL) AS flags
    FROM checked WHERE failed_rule IS NULL
  `);
  await db.run("DROP TABLE checked");

  const loaded = await db.count(`SELECT count(*) FROM raw_${table}`);
  const kept = await db.count(`SELECT count(*) FROM clean_${table}`);
  const rejected = await db.count(
    "SELECT count(*) FROM rejected_rows WHERE table_name = $1 AND stage = 'clean'",
    [table],
  );
  if (kept + rejected !== loaded) {
    throw new Error(`${table}: ${loaded} rows loaded, but ${kept} kept and ${rejected} rejected`);
  }
  return { table, loaded, kept, rejected };
}
