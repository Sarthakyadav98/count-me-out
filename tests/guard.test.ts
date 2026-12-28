import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { ATTACKS, type Target } from "../src/attack/attacks.ts";
import { Database } from "../src/database.ts";
import { BasicRule, CommonDefence, PrivacyGuard, type Answer } from "../src/query/guard.ts";
import { parseQuestion } from "../src/query/question.ts";
import type { Row } from "./data-folder.ts";
import { runPipeline } from "./run-pipeline.ts";

/**
 * 60 made-up patients, numbered 0 to 59. Even numbers are women. Patients 0 to 29
 * have the secret. Patients 0 (has it) and 59 (does not) each have a diagnosis that
 * nobody else has, so an attacker who knows it can describe exactly one person.
 */
const people = Array.from({ length: 60 }, (_, i) => i);
const isWoman = (i: number) => i % 2 === 0;
/** Everyone's weight is different, and patients 0 and 59 are near the light end. */
const weight = (i: number) => 60 + ((i * 11 + 12) % 60);
const diagnoses: Record<string, (i: number) => boolean> = {
  secret: (i) => i < 30,
  "only-0": (i) => i === 0,
  "only-59": (i) => i === 59,
  "nine-people": (i) => i < 9,
  "ten-people": (i) => i < 10,
  "all-women": isWoman,
  "women-except-3": (i) => isWoman(i) && i > 5,
  "women-except-15": (i) => isWoman(i) && i >= 30,
  "all-except-5": (i) => i >= 5,
};

let db: Database;
beforeAll(async () => {
  const folder = () => mkdtempSync(join(tmpdir(), "guard-"));
  const outputDir = folder();
  const conditions: Row[] = Object.entries(diagnoses).flatMap(([code, has]) =>
    people.filter(has).map((i) => ({ PATIENT: `p${i}`, CODE: code })),
  );
  await runPipeline(
    {
      patients: people.map((i) => ({
        Id: `p${i}`, GENDER: isWoman(i) ? "F" : "M", RACE: "white", ETHNICITY: "nonhispanic",
      })),
      conditions,
      medications: people.map((i) => ({ PATIENT: `p${i}` })),
      observations: people.map((i) => ({
        PATIENT: `p${i}`, CODE: "29463-7", VALUE: String(weight(i)), UNITS: "kg",
      })),
    },
    { privateDir: folder(), outputDir },
  );
  db = await Database.open(join(outputDir, "research.duckdb"));
});
afterAll(() => db.close());

const has = (diagnosis: string) => ({ diagnosis });
async function askAll(...questions: object[]): Promise<Answer[]> {
  const guard = new PrivacyGuard(db);
  const answers = [];
  for (const question of questions) answers.push(await guard.ask(parseQuestion(question)));
  return answers;
}

test("a count of 9 is refused and a count of 10 is answered", async () => {
  const [nine, ten] = await askAll({ all: [has("nine-people")] }, { all: [has("ten-people")] });
  expect(nine).toEqual({ status: "refused", reason: "Fewer than 10 patients match." });
  expect(ten).toEqual({ status: "answered", count: 10, approximate: false });
});

test("a large count is refused if the question singles someone out", async () => {
  const [answer] = await askAll({ all: [has("secret")], none: [has("only-0")] }); // 29 match
  expect(answer).toMatchObject({ status: "refused" });
});

test("the refusal is the same whether or not the person has the secret", async () => {
  const [hasIt] = await askAll({ all: [has("secret")], none: [has("only-0")] });
  const [doesNot] = await askAll({ all: [has("secret")], none: [has("only-59")] });
  expect(hasIt).toEqual(doesNot);
});

test("nearly the same patients as an earlier question get that earlier count", async () => {
  const women = { all: [{ patient: { sex: "F" } }] };
  const [first, same, fewer, different, repeated] = await askAll(
    women,
    { all: [has("all-women")] }, // exactly the same 30 people
    { all: [has("women-except-3")] }, // 27 of them
    { all: [has("women-except-15")] }, // 15 of them, so far enough apart
    women,
  );
  expect(first).toMatchObject({ count: 30, approximate: false });
  expect(same).toMatchObject({ count: 30, approximate: true });
  expect(fewer).toEqual(same); // no way to tell "same" from "3 fewer"
  expect(different).toMatchObject({ count: 15, approximate: false });
  expect(repeated).toEqual(first);
});

test("two nearly identical questions sent at the same moment are still compared", async () => {
  const guard = new PrivacyGuard(db);
  const answers = await Promise.all(
    ["all-women", "women-except-3"].map((code) => guard.ask(parseQuestion({ all: [has(code)] }))),
  );
  expect(answers).toMatchObject([
    { count: 30, approximate: false },
    { count: 30, approximate: true },
  ]);
});

test("people with the start event who match no condition are a group of their own", async () => {
  // 25 of the 30 match, which would reveal that 5 do not.
  const [answer] = await askAll({ start: has("secret"), all: [has("all-except-5")] });
  expect(answer?.status).toBe("refused");
});

const weightAbove = (kg: number) => ({ all: [{ lab: "29463-7", above: kg }] });
const weightBelow = (kg: number) => ({ all: [{ lab: "29463-7", below: kg }] });

test.each<[name: string, second: object, refused: boolean]>([
  ["one person between them", weightAbove(76.5), true],
  ["one person between them, from the other side", weightBelow(74.5), true],
  ["the same limit", weightAbove(75.5), false],
  ["twenty people between them", weightAbove(95.5), false],
])("after 'weight above 75.5', a limit with %s", async (_name, second, refused) => {
  const [, answer] = await askAll(weightAbove(75.5), second);
  expect(answer?.status).toBe(refused ? "refused" : "answered");
});

describe.each(ATTACKS)("the attack '$name'", (attack) => {
  const target = (i: number): Target => ({
    sex: isWoman(i) ? "F" : "M", race: "white", ethnicity: "nonhispanic", alive: true,
    ageAtLastRecord: 42, diagnoses: [`only-${i}`], weight: weight(i),
  });

  // Without this, a broken attack would make the guard look good.
  test("works against a weaker defence", async () => {
    const weaker = () => (attack.name === "Read the refusals" ? new CommonDefence(db) : new BasicRule(db));
    expect(await attack.run(weaker(), target(0), "secret")).toBe(true);
    expect(await attack.run(weaker(), target(59), "secret")).toBe(false);
  });

  test("learns nothing from the guard", async () => {
    expect(await attack.run(new PrivacyGuard(db), target(0), "secret")).toBeNull();
    expect(await attack.run(new PrivacyGuard(db), target(59), "secret")).toBeNull();
  });
});
