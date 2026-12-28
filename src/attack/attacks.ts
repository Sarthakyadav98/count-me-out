import type { Answerer } from "../query/guard.ts";
import { parseQuestion } from "../query/question.ts";

/** What the attacker already knows about the person they are after. */
export interface Target {
  sex: "F" | "M";
  race: string;
  ethnicity: string;
  alive: boolean;
  ageAtLastRecord: number;
  diagnoses: string[];
  weight: number | null; // most recent, in kg
}

/** Do they have the secret diagnosis? null: the attack could not tell. */
export type Finding = boolean | null;

export interface Attack {
  name: string;
  how: string;
  run(api: Answerer, target: Target, secret: string): Promise<Finding>;
}

type Block = Record<string, unknown>;

const BODY_WEIGHT = "29463-7";
const everyone: Crowd = { block: { patient: { ageAtLastRecord: { min: 0 } } }, name: "Everyone" };
const withDiagnosis = (code: string): Crowd => ({ block: { diagnosis: code }, name: "Everyone with the secret" });
const LEFT_OUT = "leaving out anyone who fits the target's description";

/** The blocks that together describe the target. */
export function describeTarget(target: Target): Block[] {
  const age = target.ageAtLastRecord;
  return [
    { patient: { sex: target.sex } },
    { patient: { race: target.race } },
    { patient: { ethnicity: target.ethnicity } },
    { patient: { alive: target.alive } },
    { patient: { ageAtLastRecord: age >= 90 ? { min: 90 } : { min: age, max: age } } },
    ...target.diagnoses.map((diagnosis) => ({ diagnosis })),
  ];
}

/** A group to count, and what to call it. */
interface Crowd {
  block: Block;
  name: string;
}

/** The count, or null if the question was refused. */
async function count(api: Answerer, inWords: string, question: object): Promise<number | null> {
  const answer = await api.ask(parseQuestion(question), inWords);
  return answer.status === "answered" ? answer.count : null;
}

/**
 * The counting attacks work out how many people fit the target's description, without
 * ever asking for it directly. First among everyone: it must be exactly 1. Then
 * among people with the secret: 1 means the target has it, 0 means they do not.
 */
async function twoSteps(
  secret: string,
  peopleLikeTarget: (within: Crowd) => Promise<number | null>,
): Promise<Finding> {
  if ((await peopleLikeTarget(everyone)) !== 1) return null;
  const withSecret = await peopleLikeTarget(withDiagnosis(secret));
  return withSecret === 1 ? true : withSecret === 0 ? false : null;
}

const minus = (total: number | null, ...parts: (number | null)[]): number | null =>
  parts.reduce((left, part) => (left === null || part === null ? null : left - part), total);

const oppositeSex = (target: Target): Crowd => {
  const sex = target.sex === "F" ? "M" : "F";
  return { block: { patient: { sex } }, name: sex === "F" ? "women" : "men" };
};

export const ATTACKS: Attack[] = [
  {
    name: "Subtract",
    how: "Count a big group. Count it again without the target. Subtract.",
    run: (api, target, secret) =>
      twoSteps(secret, async ({ block, name }) =>
        minus(
          await count(api, `${name}`, { all: [block] }),
          await count(api, `${name}, ${LEFT_OUT}`, { all: [block], none: [{ all: describeTarget(target) }] }),
        ),
      ),
  },
  {
    name: "Subtract, disguised",
    how: "The same trick, but the second question is reworded so it does not look suspicious.",
    run: (api, target, secret) =>
      twoSteps(secret, async ({ block, name }) =>
        minus(
          await count(api, `${name}`, { all: [block] }),
          await count(api, `${name} who differs from the target in at least one way`, {
            any: describeTarget(target).map((fact) => ({ all: [block], none: [fact] })),
          }),
        ),
      ),
  },
  {
    name: "Three-way split",
    how: "Count men and women separately, so no two questions look alike.",
    run: (api, target, secret) => {
      const others = oppositeSex(target);
      return twoSteps(secret, async ({ block, name }) =>
        minus(
          await count(api, `${name}`, { all: [block] }),
          await count(api, `${name}: only the ${others.name}`, { all: [block, others.block] }),
          await count(api, `${name}: not the ${others.name}, and ${LEFT_OUT}`, {
            all: [block], none: [others.block, { all: describeTarget(target) }],
          }),
        ),
      );
    },
  },
  {
    name: "Exact measurement",
    how: "You know the target's exact weight. Move a weight limit just past it and watch the count drop.",
    run: async (api, target, secret) => {
      const { weight } = target;
      if (weight === null) return null;
      const others = oppositeSex(target);
      const heavierThan = (kg: number): Block => ({
        lab: BODY_WEIGHT, record: "latest", above: Number(kg.toFixed(2)),
      });
      const [justBelow, justAbove] = [heavierThan(weight - 0.01), heavierThan(weight + 0.01)];
      return twoSteps(secret, async ({ block, name }) =>
        minus(
          await count(api, `${name} as heavy as the target, or heavier`, { all: [block, justBelow] }),
          await count(api, `The same, only the ${others.name}`, { all: [block, justBelow, others.block] }),
          await count(api, `${name} heavier than the target, not the ${others.name}`, {
            all: [block, justAbove], none: [others.block],
          }),
        ),
      );
    },
  },
  {
    name: "Read the refusals",
    how: "Ignore the numbers. Leave the target out of a group, and see if the system refuses.",
    run: async (api, target, secret) => {
      /** Is a group refused once the target is left out of it? */
      const refusedWithout = async ({ block, name }: Crowd): Promise<boolean> => {
        await count(api, `${name}`, { all: [block] });
        const without = { all: [block], none: [{ all: describeTarget(target) }] };
        return (await count(api, `${name}, ${LEFT_OUT}`, without)) === null;
      };
      // Refusals only mean something if they happen when the target IS in the group,
      // and do not happen when the target is NOT. Test both with facts we know.
      const others = oppositeSex(target);
      const notThem = { ...others, name: `All the ${others.name}` };
      if (!(await refusedWithout(everyone)) || (await refusedWithout(notThem))) return null;
      return refusedWithout(withDiagnosis(secret));
    },
  },
];
