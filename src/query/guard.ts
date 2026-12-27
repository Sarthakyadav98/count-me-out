import type { Database } from "../database.ts";
import { buildQuery } from "./build-sql.ts";
import type { Question } from "./question.ts";

/** The smallest group of patients we will say anything about. */
export const SMALLEST_GROUP = 10;

export type Answer =
  | { status: "answered"; count: number; approximate: boolean; note?: string }
  | { status: "refused"; reason: string };

/** Anything that answers questions, so an attacker can be tried against each. */
export interface Answerer {
  ask(question: Question): Promise<Answer>;
}

interface Match {
  patients: Set<string>;
  smallestGroup: number;
}

/** Only the rule the brief asks for: refuse counts under 10. Used for comparison. */
export class BasicRule implements Answerer {
  constructor(private readonly db: Database) {}

  async ask(question: Question): Promise<Answer> {
    const { patients } = await findMatch(this.db, question);
    return patients.size < SMALLEST_GROUP ? tooFew() : exact(patients.size);
  }
}

/**
 * The brief's rule, plus two that stop someone combining several answers.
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
 */
export class PrivacyGuard implements Answerer {
  private readonly earlier: { key: string; patients: Set<string> }[] = [];

  constructor(private readonly db: Database) {}

  async ask(question: Question): Promise<Answer> {
    const { patients, smallestGroup } = await findMatch(this.db, question);
    if (patients.size < SMALLEST_GROUP) return tooFew();
    if (smallestGroup < SMALLEST_GROUP) {
      return {
        status: "refused",
        reason:
          `This combination of conditions singles out a group of fewer than ${SMALLEST_GROUP} ` +
          "patients. Try fewer or broader conditions.",
      };
    }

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
}

async function findMatch(db: Database, question: Question): Promise<Match> {
  const { sql, params } = buildQuery(question);
  const rows = await db.rows<Record<string, unknown>>(sql, params);
  const patients = new Set<string>();
  const groups = new Map<string, number>();
  for (const { patient_id, matched, ...blocks } of rows) {
    if (matched) patients.add(patient_id as string);
    const group = Object.values(blocks).join();
    groups.set(group, (groups.get(group) ?? 0) + 1);
  }
  return { patients, smallestGroup: Math.min(...groups.values()) };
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
