/**
 * Unit rules for lab tests. Each test ends up with exactly one unit.
 *
 * Tests not listed here use their most common unit in the data, and a row in any
 * other unit is rejected: guessing a conversion could change a result silently.
 */

/** Different spellings of the same unit. */
export const UNIT_SPELLINGS: Record<string, string> = { "[iU]/L": "U/L" };

export interface LabRule {
  code: string; // LOINC
  test: string;
  unit: string; // the unit we store
  plausible: [low: number, high: number]; // in the stored unit; outside is rejected
  /** Units that are really the stored unit with the wrong label, if the value fits. */
  mislabelled?: string[];
  /** Real conversions: stored = value * factor + offset. */
  convert?: { from: string; factor: number; offset: number }[];
}

export const LAB_RULES: LabRule[] = [
  {
    code: "4548-4",
    test: "HbA1c",
    unit: "%",
    plausible: [2, 25],
    // The two official HbA1c scales: NGSP (%) = 0.09148 x IFCC (mmol/mol) + 2.152
    convert: [{ from: "mmol/mol", factor: 0.09148, offset: 2.152 }],
  },
  {
    code: "10834-0",
    test: "Globulin",
    unit: "g/dL",
    plausible: [0.5, 9],
    // 2.7 "g/L" is not possible in a living person, but 2.7 g/dL is normal.
    mislabelled: ["g/L"],
    convert: [{ from: "g/L", factor: 0.1, offset: 0 }],
  },
  {
    code: "33914-3",
    test: "eGFR",
    unit: "mL/min/{1.73_m2}",
    plausible: [0, 250],
    // This LOINC code is defined per 1.73 m2; some rows just shorten the unit.
    mislabelled: ["mL/min"],
  },
];
