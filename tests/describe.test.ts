import { expect, test } from "vitest";

import { checkNames, type Catalogue } from "../src/query/catalogue.ts";
import { describe as inWords } from "../src/query/describe.ts";
import { parseQuestion } from "../src/query/question.ts";

const catalogue: Catalogue = {
  diagnoses: [{ code: "44054006", name: "Diabetes" }],
  drugs: [{ code: "metformin", name: "metformin" }],
  labs: [
    { code: "4548-4", name: "HbA1c", unit: "%", results: [] },
    { code: "72166-2", name: "Smoking status", unit: null, results: ["Never smoker"] },
  ],
};
const diabetes = { diagnosis: "44054006" };
const metformin = { drug: "metformin" };
const start = metformin;
const hba1c = { lab: "4548-4" };

/** The sentence under each answer is how a researcher checks we understood them. */
test.each<[sentence: string, question: object]>([
  ["Patients who have Diabetes.", { all: [diabetes] }],
  ["Patients who took metformin.", { all: [metformin] }],
  ["Patients who have Diabetes and took metformin.", { all: [diabetes, metformin] }],
  ["Patients who have Diabetes or took metformin.", { any: [diabetes, metformin] }],
  ["Patients who have Diabetes and never took metformin.", { all: [diabetes], none: [metformin] }],
  ["Patients who took metformin and do not have Diabetes.", { all: [metformin], none: [diabetes] }],
  ["Patients who are female and were 18 or over at their last record.", {
    all: [{ patient: { sex: "F", ageAtLastRecord: { min: 18 } } }],
  }],
  ["Patients who are male and have died.", { all: [{ patient: { sex: "M", alive: false } }] }],
  ["Patients who were 40 to 60 at their last record.", { all: [{ patient: { ageAtLastRecord: { min: 40, max: 60 } } }] }],
  ["Patients who were 50 at their last record.", { all: [{ patient: { ageAtLastRecord: { min: 50, max: 50 } } }] }],
  ["Patients who had HbA1c above 5.7 and below 8.", { all: [{ ...hba1c, above: 5.7, below: 8 }] }],
  ["Patients who had, on their latest record, HbA1c above 7.", { all: [{ ...hba1c, record: "latest", above: 7 }] }],
  ['Patients who had Smoking status = "Never smoker".', { all: [{ lab: "72166-2", is: "Never smoker" }] }],
  ["Patients who took metformin on at least 3 days.", { all: [{ ...metformin, atLeast: 3 }] }],
  ["Patients who started metformin, and who had HbA1c above 5.7 on a day after that.", {
    start, all: [{ ...hba1c, above: 5.7, timing: "after_start" }],
  }],
  ["Patients who started metformin, and who had HbA1c within 90 days before that.", {
    start, all: [{ ...hba1c, timing: "before_start", withinDays: 90 }],
  }],
  ["Patients who started metformin, and who had HbA1c on that same day.", {
    start, all: [{ ...hba1c, timing: "same_day_as_start" }],
  }],
])("%s", (sentence, question) => {
  expect(inWords(parseQuestion(question), catalogue)).toBe(sentence);
});

test.each<[name: string, question: object]>([
  ["an unknown diagnosis", { all: [{ diagnosis: "999" }] }],
  ["an unknown test", { all: [{ lab: "999" }] }],
  ["an unknown starting drug", { start: { drug: "aspirn" }, all: [diabetes] }],
  ["an unknown name deep inside a group", { all: [{ any: [{ none: [{ drug: "aspirn" }] }] }] }],
  ["SQL in place of a code", { all: [{ diagnosis: "x' OR '1'='1" }] }],
])("%s is refused, without saying if it is unknown or only rare", (_name, question) => {
  expect(() => checkNames(parseQuestion(question), catalogue)).toThrow(/unknown, or fewer than 10 patients/);
});

test("capital letters in a drug name do not matter", () => {
  expect(() => checkNames(parseQuestion({ all: [{ drug: "MetFORMIN" }] }), catalogue)).not.toThrow();
});
