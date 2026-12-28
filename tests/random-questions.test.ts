import { afterAll, beforeAll, expect, test } from "vitest";

import type { Database } from "../src/database.ts";
import { buildTown } from "../src/demo/town.ts";
import { findMatch, PrivacyGuard, SMALLEST_GROUP } from "../src/query/guard.ts";
import { isGroup, parseQuestion, type Block, type Group, type Question, type RecordBlock } from "../src/query/question.ts";

/**
 * Ask hundreds of random questions, and answer each one a second time with plain
 * loops that share no code with the SQL. Any difference is a bug in one of them.
 */

interface Entry { patient: string; topic: string; day: number; age: number; number: number | null; text: string | null }
interface Person { patient_id: string; gender: string; age: number | null; alive: boolean }

let db: Database;
let people: Person[];
const entries = new Map<string, Entry[]>(); // by patient and topic
const topics: RecordTopic[] = [];
interface RecordTopic { kind: "diagnosis" | "drug" | "lab"; code: string; numbers: number[]; texts: string[] }

beforeAll(async () => {
  db = (await buildTown()).db;
  people = await db.rows<Person>(
    "SELECT patient_id, gender, age_at_last_record AS age, death_date IS NULL AS alive FROM patients",
  );
  const day = (column: string) => `date_diff('day', DATE '1900-01-01', ${column})::INTEGER AS day, age`;
  const all = await db.rows<Entry>(`
    SELECT patient_id AS patient, 'diagnosis ' || code AS topic, ${day("start_date")}, NULL::DOUBLE AS number, NULL AS text
    FROM conditions
    UNION ALL SELECT patient_id, 'drug ' || drug, ${day("start_date")}, NULL, NULL
    FROM (SELECT *, unnest(ingredients) AS drug FROM medications)
    UNION ALL SELECT patient_id, 'lab ' || code, ${day("record_date")}, value_number, value_text FROM observations`);
  const byTopic = groupBy(all, ({ topic }) => topic);
  for (const [topic, list] of [...byTopic].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [kind, code] = [topic.split(" ")[0], topic.slice(topic.indexOf(" ") + 1)];
    topics.push({
      kind: kind as RecordTopic["kind"], code,
      numbers: [...new Set(list.flatMap(({ number }) => number ?? []))].sort((a, b) => a - b),
      texts: [...new Set(list.flatMap(({ text }) => text ?? []))].sort(),
    });
  }
  for (const [key, list] of groupBy(all, ({ patient, topic }) => `${patient} ${topic}`)) entries.set(key, list);
});
afterAll(() => db.close());

function groupBy(list: Entry[], keyOf: (entry: Entry) => string): Map<string, Entry[]> {
  const groups = new Map<string, Entry[]>();
  for (const entry of list) {
    const group = groups.get(keyOf(entry));
    if (group) group.push(entry);
    else groups.set(keyOf(entry), [entry]);
  }
  return groups;
}

// --- Random questions, the same ones on every run ---

let seed = 7;
function random(): number {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
}
const chance = (share: number): boolean => random() < share;
const oneOf = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;

function randomRecord(hasStart: boolean): object {
  const { kind, code, numbers, texts } = oneOf(topics);
  const block: Record<string, unknown> = { [kind]: code };
  if (kind === "lab" && numbers.length > 0 && chance(0.7)) block[oneOf(["above", "below"])] = oneOf(numbers);
  else if (kind === "lab" && texts.length > 0 && chance(0.7)) block["is"] = oneOf(texts);
  if (chance(0.4)) block["record"] = oneOf(["first", "latest"]);
  else if (chance(0.2)) block["atLeast"] = 2;
  if (chance(0.2)) block["ageAtRecord"] = { min: Math.floor(random() * 80) };
  if (hasStart && chance(0.6)) {
    block["timing"] = oneOf(["before_start", "same_day_as_start", "after_start"]);
    if (block["timing"] !== "same_day_as_start" && chance(0.5)) block["withinDays"] = 1 + Math.floor(random() * 2000);
  }
  return block;
}

function randomBlock(hasStart: boolean, depth: number): object {
  if (depth < 3 && chance(0.15)) return randomGroup(hasStart, depth + 1);
  if (chance(0.7)) return randomRecord(hasStart);
  const patient: Record<string, unknown> = {};
  if (chance(0.5)) patient["sex"] = oneOf(["F", "M"]);
  if (chance(0.2)) patient["alive"] = chance(0.5);
  if (hasStart && chance(0.3)) patient["ageAtStart"] = { min: Math.floor(random() * 60) };
  if (Object.keys(patient).length === 0) patient["ageAtLastRecord"] = { min: Math.floor(random() * 80) };
  return { patient };
}

function randomGroup(hasStart: boolean, depth = 1): Record<string, unknown> {
  const group: Record<string, unknown> = {};
  for (const rule of ["all", "any", "none"]) {
    if (chance(0.5)) group[rule] = Array.from({ length: 1 + Math.floor(random() * 2) }, () => randomBlock(hasStart, depth));
  }
  return Object.keys(group).length > 0 ? group : { all: [randomBlock(hasStart, depth)] };
}

function randomQuestion(): Question {
  const { kind, code } = oneOf(topics);
  const start = chance(0.5) ? { [kind]: code, record: oneOf(["first", "latest"]) } : undefined;
  return parseQuestion({ ...(start && { start }), ...randomGroup(start !== undefined) });
}

// --- The second way of answering ---

const recordsOf = (person: Person, block: object): Entry[] => {
  const [kind, code] = Object.entries(block).find(([key]) => ["diagnosis", "drug", "lab"].includes(key))!;
  return entries.get(`${person.patient_id} ${kind} ${code}`) ?? [];
};
const edgeDay = (list: Entry[], which: string): number =>
  list.reduce((day, entry) => (which === "first" ? Math.min(day, entry.day) : Math.max(day, entry.day)), list[0]!.day);

function fitsRecord(person: Person, block: RecordBlock, start: Entry | undefined): boolean {
  let list = recordsOf(person, block);
  if (list.length > 0 && block.record !== "any") {
    const day = edgeDay(list, block.record);
    list = list.filter((entry) => entry.day === day);
  }
  const days = new Set<number>();
  for (const entry of list) {
    if ("lab" in block) {
      if (block.above !== undefined && !(entry.number !== null && entry.number > block.above)) continue;
      if (block.below !== undefined && !(entry.number !== null && entry.number < block.below)) continue;
      if (block.is !== undefined && entry.text?.toLowerCase() !== block.is.toLowerCase()) continue;
    }
    if (block.ageAtRecord?.min !== undefined && entry.age < block.ageAtRecord.min) continue;
    const gap = start ? entry.day - start.day : 0;
    if (block.timing === "before_start" && gap >= 0) continue;
    if (block.timing === "same_day_as_start" && gap !== 0) continue;
    if (block.timing === "after_start" && gap <= 0) continue;
    if (block.withinDays && Math.abs(gap) > block.withinDays) continue;
    days.add(entry.day);
  }
  return days.size >= block.atLeast;
}

function fits(person: Person, block: Block, start: Entry | undefined): boolean {
  if (isGroup(block)) return fitsGroup(person, block, start);
  if (!("patient" in block)) return fitsRecord(person, block, start);
  const { sex, alive, ageAtStart, ageAtLastRecord } = block.patient;
  if (sex && person.gender !== sex) return false;
  if (alive !== undefined && person.alive !== alive) return false;
  if (ageAtStart && (start?.age ?? -1) < ageAtStart.min!) return false;
  return !(ageAtLastRecord && (person.age ?? -1) < ageAtLastRecord.min!);
}

function fitsGroup(person: Person, { all = [], any, none = [] }: Group, start: Entry | undefined): boolean {
  const ok = (block: Block): boolean => fits(person, block, start);
  return all.every(ok) && (!any || any.some(ok)) && !none.some(ok);
}

function answerByHand(question: Question): string[] {
  return people
    .filter((person) => {
      if (!question.start) return fitsGroup(person, question, undefined);
      const list = recordsOf(person, question.start);
      if (list.length === 0) return false;
      const day = edgeDay(list, question.start.record);
      return fitsGroup(person, question, list.find((entry) => entry.day === day));
    })
    .map(({ patient_id }) => patient_id)
    .sort();
}

test("300 random questions get the same patients from SQL and from plain loops", async () => {
  let interesting = 0;
  for (let i = 0; i < 300; i += 1) {
    const question = randomQuestion();
    const byHand = answerByHand(question);
    const { patients } = await findMatch(db, question);
    expect([...patients].sort(), JSON.stringify(question)).toEqual(byHand);
    if (byHand.length > 0 && byHand.length < people.length) interesting += 1;
  }
  expect(interesting).toBeGreaterThan(120); // not just "nobody" and "everyone"
});

test("whatever is asked, the guard never gives a small count or an exact near-copy", async () => {
  const guard = new PrivacyGuard(db);
  const exact = new Map<string, Set<string>>();
  for (let i = 0; i < 200; i += 1) {
    const question = randomQuestion();
    const answer = await guard.ask(question);
    if (answer.status === "refused") continue;
    const { patients } = await findMatch(db, question);
    expect(patients.size).toBeGreaterThanOrEqual(SMALLEST_GROUP);
    expect(Math.abs(answer.count - patients.size)).toBeLessThan(SMALLEST_GROUP);
    const asked = JSON.stringify(question);
    if (answer.approximate || exact.has(asked)) continue; // the very same question may repeat its count
    for (const [oldQuestion, old] of exact) {
      const apart = old.size + patients.size - 2 * [...patients].filter((id) => old.has(id)).length;
      expect(apart, `${oldQuestion}\n${asked}`).toBeGreaterThanOrEqual(SMALLEST_GROUP);
    }
    exact.set(asked, patients);
  }
  expect(exact.size).toBeGreaterThan(5);
});
