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
const everyone: Block = { patient: { ageAtLastRecord: { min: 0 } } };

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

/** The count, or null if the question was refused. */
async function count(api: Answerer, question: object): Promise<number | null> {
  const answer = await api.ask(parseQuestion(question));
  return answer.status === "answered" ? answer.count : null;
}

/**
 * The counting attacks work out how many people fit the target's description, without
 * ever asking for it directly. First among everyone: it must be exactly 1. Then
 * among people with the secret: 1 means the target has it, 0 means they do not.
 */
async function twoSteps(
  secret: string,
  peopleLikeTarget: (within: Block) => Promise<number | null>,
): Promise<Finding> {
  if ((await peopleLikeTarget(everyone)) !== 1) return null;
  const withSecret = await peopleLikeTarget({ diagnosis: secret });
  return withSecret === 1 ? true : withSecret === 0 ? false : null;
}

const minus = (total: number | null, ...parts: (number | null)[]): number | null =>
  parts.reduce((left, part) => (left === null || part === null ? null : left - part), total);

export const ATTACKS: Attack[] = [
  {
    name: "Subtract",
    how: "Count a large group, then the same group without the target.",
    run: (api, target, secret) =>
      twoSteps(secret, async (within) =>
        minus(
          await count(api, { all: [within] }),
          await count(api, { all: [within], none: [{ all: describeTarget(target) }] }),
        ),
      ),
  },
  {
    name: "Subtract, disguised",
    how: "The same, but the group without the target is written as a list of harmless-looking groups.",
    run: (api, target, secret) =>
      twoSteps(secret, async (within) =>
        minus(
          await count(api, { all: [within] }),
          await count(api, { any: describeTarget(target).map((block) => ({ all: [within], none: [block] })) }),
        ),
      ),
  },
  {
    name: "Three-way split",
    how: "Split the group by sex first, so no two questions have nearly the same patients.",
    run: (api, target, secret) => {
      const otherSex = { patient: { sex: target.sex === "F" ? "M" : "F" } };
      return twoSteps(secret, async (within) =>
        minus(
          await count(api, { all: [within] }),
          await count(api, { all: [within, otherSex] }),
          await count(api, { all: [within], none: [otherSex, { all: describeTarget(target) }] }),
        ),
      );
    },
  },
  {
    name: "Exact measurement",
    how: "Knowing the target's exact weight, move a weight limit just past it and see the count drop.",
    run: async (api, target, secret) => {
      const { weight } = target;
      if (weight === null) return null;
      const otherSex = { patient: { sex: target.sex === "F" ? "M" : "F" } };
      const heavierThan = (kg: number): Block => ({ lab: BODY_WEIGHT, record: "latest", above: Number(kg.toFixed(2)) });
      return twoSteps(secret, async (within) =>
        minus(
          await count(api, { all: [within, heavierThan(weight - 0.01)] }),
          await count(api, { all: [within, heavierThan(weight - 0.01), otherSex] }),
          await count(api, { all: [within, heavierThan(weight + 0.01)], none: [otherSex] }),
        ),
      );
    },
  },
  {
    name: "Read the refusals",
    how: "Ignore the numbers. Leave the target out of a group, and see whether the question is refused.",
    run: async (api, target, secret) => {
      /** Is a group refused once the target is left out of it? */
      const refusedWithout = async (group: Block): Promise<boolean> => {
        await count(api, { all: [group] });
        return (await count(api, { all: [group], none: [{ all: describeTarget(target) }] })) === null;
      };
      // Refusals only mean something if they happen when the target IS in the group,
      // and do not happen when the target is NOT. Test both with facts we know.
      const otherSex = { patient: { sex: target.sex === "F" ? "M" : "F" } };
      if (!(await refusedWithout(everyone)) || (await refusedWithout(otherSex))) return null;
      return refusedWithout({ diagnosis: secret });
    },
  },
];
