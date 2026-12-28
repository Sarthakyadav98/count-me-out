import { expect, test } from "vitest";

import { parseQuestion } from "../src/query/question.ts";
import { EXAMPLES, newCondition, toQuestion, whatIsMissing } from "../web/src/pages/question-form.ts";

test.each(EXAMPLES)("the example '$title' is complete and accepted by the API", ({ form }) => {
  expect(whatIsMissing(form())).toBeNull();
  expect(() => parseQuestion(toQuestion(form()))).not.toThrow();
});

test("a drug on its own counts everyone who took it", () => {
  const form = { startDrug: "metformin", conditions: [] };
  expect(whatIsMissing(form)).toBeNull();
  expect(toQuestion(form)).toEqual({ all: [{ drug: "metformin" }] });
});

test.each([
  ["nothing chosen", [], /empty/],
  ["no diagnosis picked", [newCondition()], /Pick a diagnosis/],
  ["an empty person", [newCondition({ kind: "patient" })], /sex or an age/],
  ["an impossible age", [newCondition({ kind: "patient", ageMin: "150" })], /0 to 90/],
  ["timing without a starting drug", [newCondition({ code: "44054006", timing: "after_start" })], /Pick that drug/],
])("explains what to do about %s", (_, conditions, message) => {
  expect(whatIsMissing({ startDrug: "", conditions })).toMatch(message);
});
