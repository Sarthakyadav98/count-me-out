import { expect, test } from "vitest";

import { parseQuestion } from "../src/query/question.ts";
import { EXAMPLES, isEmpty, newCondition, toQuestion, whatIsMissing } from "../web/src/pages/question-form.ts";
import { makeSearch } from "../web/src/search.ts";

test.each(EXAMPLES)("the example '$title' is complete and accepted by the API", ({ form }) => {
  expect(whatIsMissing(form())).toBeNull();
  expect(() => parseQuestion(toQuestion(form()))).not.toThrow();
});

test("a form with nothing chosen is empty, and the API refuses it", () => {
  const form = { startDrug: "", conditions: [] };
  expect(isEmpty(form)).toBe(true);
  expect(() => parseQuestion(toQuestion(form))).toThrow(/at least one/);
});

test("a drug on its own counts everyone who took it", () => {
  const form = { startDrug: "metformin", conditions: [] };
  expect(whatIsMissing(form)).toBeNull();
  expect(toQuestion(form)).toEqual({ all: [{ drug: "metformin" }] });
});

test("search finds part of a name, in any word order, best matches first", () => {
  const search = makeSearch([
    { code: "1", name: "Prediabetes" },
    { code: "2", name: "Diabetes", also: "Type 2 diabetes" },
    { code: "3", name: "Retinopathy due to diabetes" },
    { code: "4548-4", name: "HbA1c", also: "Hemoglobin A1c in Blood" },
  ]);
  const names = (typed: string) => search(typed).map(({ code }) => code);
  expect(names("DIAB")).toEqual(["2", "3", "1"]);
  expect(names("diabetes retino")).toEqual(["3"]);
  expect(names("type 2")).toEqual(["2"]);
  expect(names("globin")).toEqual(["4548-4"]);
  expect(names("4548")).toEqual(["4548-4"]);
  expect(names("  ")).toHaveLength(4);
  expect(names("xyz (")).toEqual([]);
});

test.each([
  ["no diagnosis picked", [newCondition()], /Pick a diagnosis/],
  ["an empty person", [newCondition({ kind: "patient" })], /sex or an age/],
  ["an impossible age", [newCondition({ kind: "patient", ageMin: "150" })], /0 to 90/],
  ["an oldest age of 90", [newCondition({ kind: "patient", ageMax: "90" })], /stored as 90/],
  ["ages the wrong way round", [newCondition({ kind: "patient", ageMin: "60", ageMax: "40" })], /youngest age is above/],
  ["a limit that is not a number", [newCondition({ kind: "lab", code: "4548-4", above: "5,7" })], /“5,7” is not a number/],
  ["limits nothing can fit", [newCondition({ kind: "lab", code: "4548-4", above: "8", below: "6" })], /smaller number/],
  ["too many conditions", Array.from({ length: 21 }, () => newCondition({ code: "44054006" })), /at most 20/],
  ["timing without a starting drug", [newCondition({ code: "44054006", timing: "after_start" })], /Pick that drug/],
])("explains what to do about %s", (_, conditions, message) => {
  expect(whatIsMissing({ startDrug: "", conditions })).toMatch(message);
});
