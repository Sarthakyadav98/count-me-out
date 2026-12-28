import type { DuckDBValue } from "@duckdb/node-api";

import {
  allBlocks, isGroup, type Block, type Group, type PatientBlock, type Question, type RecordBlock,
  type StartEvent,
} from "./question.ts";

export interface Query {
  sql: string;
  params: DuckDBValue[];
}

/**
 * Turn a question into one SQL query with a row for every patient:
 *
 *   patient_id, matched, started, block_1, block_2, ...
 *
 * `matched` says whether the patient fits the whole question, `started` whether they
 * have the start event, and each block_N whether they fit that one block. The privacy guard needs the blocks too, to see
 * how small a group the question can single out.
 *
 * Everything the researcher typed goes in as a parameter ($1, $2...). Only text
 * written in this file ever becomes SQL, so there is nothing to inject into.
 */
export function buildQuery(question: Question): Query {
  const values = new Parameters();
  const start = question.start && startSql(question.start, values);
  // Someone without the start event cannot match anything in the question.
  const only = (condition: string): string =>
    start ? `(start_event.patient_id IS NOT NULL AND ${condition})` : condition;

  const blocks = [...allBlocks(question)].map(
    (block, i) => `${only(blockSql(block, values))} AS block_${i + 1}`,
  );
  const sql = `
    ${start ? `WITH start_event AS (${start})` : ""}
    SELECT person.patient_id, ${only(`(${groupSql(question, values)})`)} AS matched,
           ${start ? "start_event.patient_id IS NOT NULL" : "true"} AS started,
           ${blocks.join(", ")}
    FROM patients AS person
    ${start ? "LEFT JOIN start_event ON start_event.patient_id = person.patient_id" : ""}`;
  return { sql, params: values.list };
}

/** Collects values and hands back the placeholder to write in the SQL. */
class Parameters {
  readonly list: DuckDBValue[] = [];
  add(value: DuckDBValue): string {
    this.list.push(value);
    return `$${this.list.length}`;
  }
}

function groupSql(group: Group, values: Parameters): string {
  const conditions = (blocks: Block[] = []): string[] =>
    blocks.map((block) => (isGroup(block) ? `(${groupSql(block, values)})` : blockSql(block, values)));
  const parts = conditions(group.all);
  if (group.any) parts.push(`(${conditions(group.any).join(" OR ")})`);
  if (group.none) parts.push(`NOT (${conditions(group.none).join(" OR ")})`);
  return parts.join(" AND ");
}

function blockSql(block: PatientBlock | RecordBlock, values: Parameters): string {
  if ("patient" in block) return patientSql(block.patient, values);
  return `person.patient_id IN (${recordSql(block, values)})`;
}

interface AgeRange {
  min?: number | undefined;
  max?: number | undefined;
}

function ageSql(column: string, age: AgeRange | undefined, values: Parameters): string[] {
  const parts: string[] = [];
  if (age?.min !== undefined) parts.push(`${column} >= ${values.add(age.min)}`);
  if (age?.max !== undefined) parts.push(`${column} <= ${values.add(age.max)}`);
  return parts;
}

function patientSql(patient: PatientBlock["patient"], values: Parameters): string {
  const parts = [
    ...ageSql("start_event.age", patient.ageAtStart, values),
    ...ageSql("person.age_at_last_record", patient.ageAtLastRecord, values),
  ];
  if (patient.sex) parts.push(`person.gender = ${values.add(patient.sex)}`);
  if (patient.race) parts.push(`person.race = lower(${values.add(patient.race)})`);
  if (patient.ethnicity) parts.push(`person.ethnicity = lower(${values.add(patient.ethnicity)})`);
  if (patient.alive !== undefined) {
    parts.push(`person.death_date IS ${patient.alive ? "" : "NOT"} NULL`);
  }
  // A blank value is "no match", never NULL, so that "none of" works correctly.
  return `coalesce(${parts.join(" AND ")}, false)`;
}

/** All records of one diagnosis, drug or lab, with the same column names for each. */
function recordsOf(block: StartEvent | RecordBlock, values: Parameters): string {
  if ("diagnosis" in block) {
    return `SELECT patient_id, start_date AS day, age, NULL::DOUBLE AS number, NULL::TEXT AS result
            FROM conditions WHERE code = ${values.add(block.diagnosis)}`;
  }
  if ("drug" in block) {
    return `SELECT patient_id, start_date AS day, age, NULL::DOUBLE AS number, NULL::TEXT AS result
            FROM medications WHERE list_contains(ingredients, lower(${values.add(block.drug)}))`;
  }
  return `SELECT patient_id, record_date AS day, age, value_number AS number, value_text AS result
          FROM observations WHERE code = ${values.add(block.lab)}`;
}

/**
 * Keep only each patient's first or latest day. Several records that day all count.
 *
 * `records` sits in its own subquery so that "day" can only mean the record's day.
 * Without that, SQL takes it from the outer query, where it is the start day.
 */
function onOneDay(records: string, record: "any" | "first" | "latest"): string {
  if (record === "any") return records;
  const day = record === "first" ? "min" : "max";
  return `SELECT * FROM (${records}) QUALIFY day = ${day}(day) OVER (PARTITION BY patient_id)`;
}

function startSql(start: StartEvent, values: Parameters): string {
  return `SELECT patient_id, any_value(day) AS day, any_value(age) AS age
          FROM (${onOneDay(recordsOf(start, values), start.record)}) GROUP BY patient_id`;
}

/** The set of patients who have the records this block describes. */
function recordSql(block: RecordBlock, values: Parameters): string {
  const records = onOneDay(recordsOf(block, values), block.record);
  const parts = ageSql("record.age", block.ageAtRecord, values);
  if ("lab" in block) {
    if (block.above !== undefined) parts.push(`number > ${values.add(block.above)}`);
    if (block.below !== undefined) parts.push(`number < ${values.add(block.below)}`);
    if (block.is !== undefined) parts.push(`lower(result) = lower(${values.add(block.is)})`);
  }
  if (block.timing) {
    const operator = { before_start: "<", same_day_as_start: "=", after_start: ">" }[block.timing];
    parts.push(`record.day ${operator} start_event.day`);
  }
  if (block.withinDays) {
    parts.push(`abs(record.day - start_event.day) <= ${values.add(block.withinDays)}`);
  }
  return `
    SELECT record.patient_id FROM (${records}) AS record
    ${block.timing ? "JOIN start_event ON start_event.patient_id = record.patient_id" : ""}
    ${parts.length > 0 ? `WHERE ${parts.join(" AND ")}` : ""}
    GROUP BY record.patient_id
    HAVING count(DISTINCT record.day) >= ${values.add(block.atLeast)}`;
}
