import type { Database } from "../database.ts";
import { buildQuery } from "./build-sql.ts";
import { allBlocks, type PatientBlock, type Question, type RecordBlock } from "./question.ts";

/** The smallest group of patients we will say anything about. */
export const SMALLEST_GROUP = 10;

export type Answer =
  | { status: "answered"; count: number; approximate: boolean; note?: string }
  | { status: "refused"; reason: string };

/** Anything that answers questions, so an attacker can be tried against each. */
export interface Answerer {
  /** inWords is the question in plain English, for a demo to show. Defences ignore it. */
  ask(question: Question, inWords?: string): Promise<Answer>;
}

export interface Match {
  patients: Set<string>;
  smallestGroup: number;
  /** Who matches each block on its own, in the order allBlocks() gives them. */
  blocks: Set<string>[];
}

/** One condition from an answered question, and who matched it. */
interface UsedCondition {
  topic: string; // what it is about, e.g. "lab 4548-4"
  key: string;
  patients: Set<string>;
}

/** Finds who matches a question. Simulations pass one that remembers, to save time. */
export type FindMatch = (question: Question) => Promise<Match>;

/** Only the rule the brief asks for: refuse counts under 10. Used for comparison. */
export class BasicRule implements Answerer {
  constructor(
    db: Database,
    private readonly find: FindMatch = (question) => findMatch(db, question),
  ) {}

  async ask(question: Question): Promise<Answer> {
    const { patients } = await this.find(question);
    return patients.size < SMALLEST_GROUP ? tooFew() : exact(patients.size);
  }
}

/**
 * The usual next step, also here for comparison: remember every group already counted,
 * and refuse a new one that differs from it by 1 to 9 people.
 *
 * It has two holes. Three questions can be combined although no two are close. And it
 * refuses only when leaving someone out changes the group, so the refusal is a clue.
 */
export class CommonDefence implements Answerer {
  private readonly earlier: Set<string>[] = [];

  constructor(
    db: Database,
    private readonly find: FindMatch = (question) => findMatch(db, question),
  ) {}

  async ask(question: Question): Promise<Answer> {
    const { patients } = await this.find(question);
    if (patients.size < SMALLEST_GROUP) return tooFew();
    const tooClose = this.earlier.some((old) => {
      const apart = difference(old, patients);
      return apart > 0 && apart < SMALLEST_GROUP;
    });
    if (tooClose) return { status: "refused", reason: "Too close to an earlier question." };
    this.earlier.push(patients);
    return exact(patients.size);
  }
}

/**
 * The brief's rule, plus three that stop someone combining several answers.
 *
 * 1. Small groups: the blocks in a question divide patients into groups ("woman,
 *    62, asthma", "woman, 62, no asthma"...). If any of those groups has 1 to 9
 *    people, the question is refused, even when its count is large. This looks at
 *    how specific the question is, not at its answer, so the refusal itself gives
 *    nothing away.
 *
 * 2. Near-identical groups: if the matching patients differ by fewer than 10 people
 *    from an earlier answer, that earlier count is repeated and marked approximate.
 *    A difference of 0 is treated the same as 1 to 9, so nobody can tell them apart.
 *
 * 3. Nearly equal limits: "weight above 71.2" and "weight above 71.4" may have only
 *    one person between them. If a condition is that close to one already used for
 *    the same test, drug or diagnosis, the question is refused.
 */
export class PrivacyGuard implements Answerer {
  private readonly earlier: { key: string; patients: Set<string> }[] = [];
  private readonly used: UsedCondition[] = [];
  private lastAnswer: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: Database,
    private readonly find: FindMatch = (question) => findMatch(db, question),
  ) {}

  /**
   * One question at a time. Two similar questions sent at the same moment would
   * otherwise each be compared with the past, and not with each other.
   */
  ask(question: Question): Promise<Answer> {
    const answer = this.lastAnswer.then(() => this.decide(question));
    this.lastAnswer = answer.catch(() => {}); // a failed question must not block the next
    return answer;
  }

  private async decide(question: Question): Promise<Answer> {
    const { patients, smallestGroup, blocks } = await this.find(question);
    if (patients.size < SMALLEST_GROUP) return tooFew();
    if (smallestGroup < SMALLEST_GROUP) {
      return {
        status: "refused",
        reason:
          `These conditions split the patients into groups, and one of the groups has fewer than ${SMALLEST_GROUP} ` +
          "people. That can happen even when the question looks broad: if almost everyone matches a condition, " +
          "the few who do not are the small group.",
      };
    }

    const conditions = [...allBlocks(question)].map((block, i) => ({
      topic: topicOf(block),
      key: JSON.stringify([question.start, block]),
      patients: blocks[i] ?? new Set<string>(),
    }));
    for (const condition of conditions) {
      if (await this.isNearlyUsed(condition)) {
        return {
          status: "refused",
          reason:
            `Fewer than ${SMALLEST_GROUP} patients separate one of these conditions from a condition in an ` +
            "earlier question. Use the same limits as before, or ones further apart.",
        };
      }
    }
    // From here on the question is answered, so its conditions count as used.
    this.used.push(...conditions.filter(({ key }) => !this.used.some((old) => old.key === key)));

    const key = JSON.stringify(question);
    if (this.earlier.some((answer) => answer.key === key)) return exact(patients.size);
    const near = this.earlier.find((answer) => difference(answer.patients, patients) < SMALLEST_GROUP);
    if (near) {
      return {
        status: "answered",
        count: near.patients.size,
        approximate: true,
        note: `Within ${SMALLEST_GROUP - 1} patients of the true count: this group is nearly the same as an earlier question's.`,
      };
    }
    this.earlier.push({ key, patients });
    return exact(patients.size);
  }

  /**
   * True if 1 to 9 patients separate this condition from an earlier one on the same
   * topic. "Above 71.4" and "below 71.2" also count: between them they cover everyone
   * weighed except the person in the gap.
   */
  private async isNearlyUsed({ topic, key, patients }: UsedCondition): Promise<boolean> {
    const others = this.used.filter((old) => old.topic === topic && old.key !== key);
    if (others.length === 0) return false;
    const everyone = await peopleWith(this.db, topic);
    const isTiny = (people: number): boolean => people > 0 && people < SMALLEST_GROUP;
    return others.some((old) => {
      const apart = difference(old.patients, patients);
      return isTiny(apart) || isTiny(everyone - apart);
    });
  }
}

function topicOf(block: PatientBlock | RecordBlock): string {
  if ("diagnosis" in block) return `diagnosis ${block.diagnosis}`;
  if ("drug" in block) return `drug ${block.drug.toLowerCase()}`;
  return "lab" in block ? `lab ${block.lab}` : "patient";
}

/** How many patients have any record on this topic. */
function peopleWith(db: Database, topic: string): Promise<number> {
  const [kind, code] = [topic.split(" ", 1)[0], topic.slice(topic.indexOf(" ") + 1)];
  const count = (table: string, condition: string): Promise<number> =>
    db.count(`SELECT count(DISTINCT patient_id) FROM ${table} WHERE ${condition}`, [code]);
  if (kind === "diagnosis") return count("conditions", "code = $1");
  if (kind === "drug") return count("medications", "list_contains(ingredients, $1)");
  if (kind === "lab") return count("observations", "code = $1");
  return db.count("SELECT count(*) FROM patients");
}

export async function findMatch(db: Database, question: Question): Promise<Match> {
  const { sql, params } = buildQuery(question);
  const rows = await db.rows<Record<string, unknown>>(sql, params);
  const patients = new Set<string>();
  const groups = new Map<string, number>();
  const blocks = [...allBlocks(question)].map(() => new Set<string>());
  for (const { patient_id, matched, started, ...columns } of rows) {
    const patient = patient_id as string;
    if (matched) patients.add(patient);
    const fits = blocks.map((_, i) => columns[`block_${i + 1}`] === true);
    fits.forEach((fit, i) => fit && blocks[i]?.add(patient));
    // Someone who has the start event but fits no block is a different group from
    // someone without it.
    const group = [started, ...fits].join();
    groups.set(group, (groups.get(group) ?? 0) + 1);
  }
  return { patients, smallestGroup: Math.min(...groups.values()), blocks };
}

/** How many patients are in one set but not the other. */
function difference(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const patient of a) if (b.has(patient)) shared += 1;
  return a.size + b.size - 2 * shared;
}

const exact = (count: number): Answer => ({ status: "answered", count, approximate: false });

const tooFew = (): Answer => ({
  status: "refused",
  reason: `Fewer than ${SMALLEST_GROUP} patients match.`,
});
