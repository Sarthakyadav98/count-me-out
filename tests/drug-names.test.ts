import { expect, test } from "vitest";

import { genericNames } from "../src/pipeline/drug-names.ts";

test.each([
  ["24 HR Metformin hydrochloride 500 MG Extended Release Oral Tablet", ["metformin"]],
  ["amLODIPine 2.5 MG Oral Tablet", ["amlodipine"]],
  ["NDA020800 0.3 ML Epinephrine 1 MG/ML Auto-Injector", ["epinephrine"]],
  ["Vitamin B 12 5 MG/ML Injectable Solution", ["vitamin b 12"]],
  ["ferrous sulfate 325 MG Oral Tablet", ["ferrous sulfate"]],
  ["Carbamazepine[Tegretol]", ["carbamazepine"]],
  ["Yaz 28 Day Pack", ["drospirenone", "ethinyl estradiol"]],
  ["Acetaminophen/Hydrocodone", ["acetaminophen", "hydrocodone"]],
  ["Acetaminophen 325 MG / oxyCODONE Hydrochloride 5 MG Oral Tablet", ["acetaminophen", "oxycodone"]],
  [
    "5 ML hyaluronidase-oysk 2000 UNT/ML / trastuzumab 120 MG/ML Injection",
    ["hyaluronidase", "trastuzumab"],
  ],
  [
    "insulin human  isophane 70 UNT/ML / Regular Insulin  Human 30 UNT/ML Injectable Suspension [Humulin]",
    ["insulin isophane", "insulin regular"],
  ],
])("%s", (description, expected) => {
  expect(genericNames(description)).toEqual(expected);
});
