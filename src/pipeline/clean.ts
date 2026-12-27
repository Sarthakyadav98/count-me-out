import { type Database, sqlName } from "../database.ts";
import { genericNames } from "./drug-names.ts";
import { LAB_RULES, UNIT_SPELLINGS } from "./lab-units.ts";
import { applyRules, type Check, type CleanCount, type Flag } from "./rules.ts";
import { FILES, type TableName } from "./schema.ts";

/** Stage 2: turn raw_<table> into clean_<table>, rejecting or flagging by rule. */
export async function clean(db: Database): Promise<CleanCount[]> {
  await db.run("DELETE FROM rejected_rows WHERE stage = 'clean'"); // safe to re-run
  await loadDrugNames(db);
  await loadLabUnits(db);
  return [
    await cleanPatients(db), // first: the other tables check against it
    await cleanConditions(db),
    await cleanMedications(db),
    await cleanObservations(db),
  ];
}

export interface RuleCount {
  table: string;
  rule: string;
  action: "rejected" | "kept and flagged";
  rows: number;
}

/** How many rows each rule affected. */
export async function ruleCounts(db: Database): Promise<RuleCount[]> {
  const flagged = Object.keys(FILES).map(
    (table) => `SELECT '${table}' AS "table", unnest(flags) AS rule, 'kept and flagged' AS action
                FROM clean_${table}`,
  );
  return db.rows<RuleCount>(`
    SELECT "table", rule, action, count(*)::INTEGER AS rows FROM (
      SELECT table_name AS "table", rule, 'rejected' AS action FROM rejected_rows
      UNION ALL ${flagged.join(" UNION ALL ")}
    ) GROUP BY ALL ORDER BY action DESC, "table", rows DESC, rule
  `);
}

// --- SQL pieces shared by several tables ---

const isBlank = (column: string): string => `coalesce(trim(${column}), '') = ''`;

/** The calendar date exactly as written, or NULL if it is not a real date. */
const asDate = (column: string): string =>
  `CASE WHEN regexp_full_match(${column}, '\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2}:\\d{2}Z)?')
        THEN try_cast(left(${column}, 10) AS DATE) END`;

/** The first row holding exactly the same values in every column of the file. */
const firstCopy = (table: TableName): string =>
  `min(raw.row_id) OVER (PARTITION BY ${FILES[table].map(sqlName).join(", ")})`;

/** Checks that apply to any record belonging to a patient. */
const recordChecks = (dateColumn: string): Check[] => [
  {
    rule: "exact_duplicate",
    fails: "row_id <> first_copy",
    reason: "'Identical in every column to row ' || first_copy",
  },
  {
    rule: "unknown_patient",
    fails: "patient_id IS NULL",
    reason: "'No accepted patient has this ID'",
  },
  { rule: "missing_code", fails: isBlank("CODE"), reason: "'The code is blank'" },
  {
    rule: "invalid_date",
    fails: "record_date IS NULL",
    reason: `'Not a real date: ' || coalesce(${dateColumn}, 'blank')`,
  },
  {
    rule: "future_date",
    fails: "record_date > current_date",
    reason: "'Dated in the future: ' || record_date",
  },
  {
    rule: "before_birth",
    fails: "record_date < birth_date",
    reason: "'Dated before the patient was born: ' || record_date",
  },
];

const AFTER_DEATH: Flag[] = [
  { rule: "after_death", when: "record_date > death_date" },
  { rule: "over_60_days_after_death", when: "record_date > death_date + 60" },
];

/** Age is worked out here, from real dates. Shifting dates later could move a
 *  birthday by a day, because of leap years. */
const AGE = "date_sub('year', birth_date, record_date)::INTEGER AS age";

// A STOP that is unreadable or before START is blanked. The flag stops that blank
// from being mistaken for "still ongoing".
const STOP_INVALID = `NOT ${isBlank("STOP")} AND (stop_date IS NULL OR stop_date < record_date)`;
const STOP_DATE = `CASE WHEN ${STOP_INVALID} THEN NULL ELSE stop_date END AS stop_date`;
const STOP_FLAGS: Flag[] = [
  { rule: "stop_invalid", when: STOP_INVALID },
  { rule: "blank_stop_means_ongoing", when: isBlank("STOP") },
];

// --- One function per table ---

function cleanPatients(db: Database): Promise<CleanCount> {
  const deathInvalid = `NOT ${isBlank("DEATHDATE")} AND (death IS NULL OR death < birth)`;
  return applyRules(db, {
    table: "patients",
    source: `
      SELECT *, ${asDate("BIRTHDATE")} AS birth, ${asDate("DEATHDATE")} AS death,
             min(row_id) OVER (PARTITION BY Id) AS first_with_id
      FROM raw_patients`,
    checks: [
      { rule: "missing_patient_id", fails: isBlank("Id"), reason: "'The patient ID is blank'" },
      {
        rule: "repeated_patient_id",
        fails: "row_id <> first_with_id",
        reason: "'The same patient ID is already used by row ' || first_with_id",
      },
      {
        rule: "invalid_birth_date",
        fails: "birth IS NULL OR birth > current_date",
        reason: "'Not a possible birth date: ' || coalesce(BIRTHDATE, 'blank')",
      },
    ],
    flags: [{ rule: "death_date_invalid", when: deathInvalid }],
    // Names, addresses and ID numbers stay behind in raw_patients.
    columns: [
      "Id AS patient_id",
      "birth AS birth_date",
      `CASE WHEN ${deathInvalid} THEN NULL ELSE death END AS death_date`,
      "GENDER AS gender",
      "RACE AS race",
      "ETHNICITY AS ethnicity",
      "MARITAL AS marital_status",
      "STATE AS state",
    ],
  });
}

function cleanConditions(db: Database): Promise<CleanCount> {
  return applyRules(db, {
    table: "conditions",
    source: `
      SELECT raw.*, ${asDate("START")} AS record_date, ${asDate("STOP")} AS stop_date,
             ${firstCopy("conditions")} AS first_copy, patient_id, birth_date, death_date
      FROM raw_conditions raw LEFT JOIN clean_patients ON patient_id = PATIENT`,
    checks: recordChecks("START"),
    flags: [...STOP_FLAGS, ...AFTER_DEATH],
    columns: [
      "patient_id", "ENCOUNTER AS encounter_id", "CODE AS code", "DESCRIPTION AS description",
      "record_date AS start_date", STOP_DATE, AGE,
    ],
  });
}

function cleanMedications(db: Database): Promise<CleanCount> {
  return applyRules(db, {
    table: "medications",
    source: `
      SELECT raw.*, ${asDate("START")} AS record_date, ${asDate("STOP")} AS stop_date,
             ${firstCopy("medications")} AS first_copy, patient_id, birth_date, death_date,
             ingredients
      FROM raw_medications raw
      LEFT JOIN clean_patients ON patient_id = PATIENT
      LEFT JOIN drug_names ON written_name = raw.DESCRIPTION`,
    checks: [
      ...recordChecks("START"),
      {
        rule: "missing_drug_name",
        fails: "ingredients IS NULL OR len(ingredients) = 0",
        reason: "'No drug name could be read from the description'",
      },
    ],
    flags: [
      { rule: "time_removed_from_date", when: "length(START) > 10" },
      ...STOP_FLAGS,
      ...AFTER_DEATH,
    ],
    columns: [
      "patient_id", "ENCOUNTER AS encounter_id", "PAYER AS payer_id", "CODE AS code", "ingredients",
      "record_date AS start_date", STOP_DATE, AGE,
    ],
  });
}

function cleanObservations(db: Database): Promise<CleanCount> {
  return applyRules(db, {
    table: "observations",
    // spelled: fix unit spelling.  measured: find the unit rule for this test and
    // unit, and work out the value in the stored unit.
    source: `
      WITH spelled AS (
        SELECT raw.*, coalesce(better, UNITS) AS unit, better IS NOT NULL AS respelled,
               TYPE = 'numeric' AS is_number, try_cast(VALUE AS DOUBLE) AS number,
               ${firstCopy("observations")} AS first_copy
        FROM raw_observations raw LEFT JOIN unit_spellings ON spelling = UNITS
      ), usual AS (
        SELECT CODE AS usual_code, arg_max(unit, (uses, unit)) AS usual_unit
        FROM (SELECT CODE, unit, count(*) AS uses FROM spelled WHERE is_number GROUP BY ALL)
        GROUP BY CODE
      ), measured AS (
        SELECT spelled.*, low, high,
               coalesce(rule_unit, usual_unit) AS stored_unit,
               CASE WHEN unit IS NOT DISTINCT FROM coalesce(rule_unit, usual_unit) THEN 'same'
                    WHEN mislabelled AND number BETWEEN low AND high THEN 'relabel'
                    WHEN factor IS NOT NULL THEN 'convert' END AS unit_action,
               CASE WHEN unit_action = 'convert' THEN number * factor + shift
                    ELSE number END AS stored_number
        FROM spelled
        LEFT JOIN usual ON usual_code = CODE
        LEFT JOIN lab_tests ON test_code = CODE
        LEFT JOIN lab_units ON lab_units.unit_code = CODE AND from_unit = unit
      )
      SELECT measured.*, ${asDate("DATE")} AS record_date, patient_id, birth_date, death_date,
             -- compared after unit conversion, so one reading in two units is no conflict
             min(stored_number) OVER same_test <> max(stored_number) OVER same_test AS conflicting
      FROM measured LEFT JOIN clean_patients ON patient_id = PATIENT
      WINDOW same_test AS (PARTITION BY PATIENT, DATE, CODE)`,
    checks: [
      ...recordChecks("DATE"),
      { rule: "missing_value", fails: isBlank("VALUE"), reason: "'The value is blank'" },
      {
        rule: "value_not_a_number",
        fails: "is_number AND (number IS NULL OR NOT isfinite(number))",
        reason: "'Marked numeric, but the value is not a number'",
      },
      {
        rule: "unexpected_unit",
        fails: "is_number AND unit_action IS NULL",
        reason: "'Unit is ' || coalesce(unit, 'blank') || ' but this test is stored in ' || stored_unit",
      },
      {
        rule: "implausible_value",
        fails: "is_number AND stored_number NOT BETWEEN low AND high",
        reason:
          "'Value ' || VALUE || ' ' || coalesce(unit, '') || ' is outside the possible range ' || low || ' to ' || high || ' ' || stored_unit",
      },
    ],
    flags: [
      { rule: "time_removed_from_date", when: "length(DATE) > 10" },
      { rule: "unit_respelled", when: "is_number AND respelled" },
      { rule: "unit_relabelled", when: "is_number AND unit_action = 'relabel'" },
      { rule: "unit_converted", when: "is_number AND unit_action = 'convert'" },
      { rule: "conflicting_results_same_time", when: "is_number AND conflicting" },
      { rule: "blank_unit_on_text_result", when: "NOT is_number AND unit IS NULL" },
      ...AFTER_DEATH,
    ],
    columns: [
      "patient_id", "ENCOUNTER AS encounter_id", "CODE AS code", "DESCRIPTION AS description",
      "CASE WHEN is_number THEN stored_number END AS value_number",
      "CASE WHEN NOT is_number THEN VALUE END AS value_text",
      "CASE WHEN is_number THEN stored_unit ELSE unit END AS unit",
      "record_date", AGE,
    ],
  });
}

// --- Rules written in TypeScript, loaded as tables so SQL can join to them ---

async function loadDrugNames(db: Database): Promise<void> {
  await db.run("CREATE OR REPLACE TABLE drug_names (written_name TEXT, ingredients TEXT[])");
  const drugs = await db.rows<{ name: string }>(
    "SELECT DISTINCT DESCRIPTION AS name FROM raw_medications WHERE DESCRIPTION IS NOT NULL",
  );
  for (const { name } of drugs) {
    await db.run("INSERT INTO drug_names SELECT $1, string_split($2, '|')", [
      name, genericNames(name).join("|"),
    ]);
  }
}

async function loadLabUnits(db: Database): Promise<void> {
  await db.run("CREATE OR REPLACE TABLE unit_spellings (spelling TEXT, better TEXT)");
  for (const [spelling, better] of Object.entries(UNIT_SPELLINGS)) {
    await db.run("INSERT INTO unit_spellings VALUES ($1, $2)", [spelling, better]);
  }

  await db.run(
    "CREATE OR REPLACE TABLE lab_tests (test_code TEXT, rule_unit TEXT, low DOUBLE, high DOUBLE)",
  );
  await db.run(`CREATE OR REPLACE TABLE lab_units
    (unit_code TEXT, from_unit TEXT, mislabelled BOOLEAN, factor DOUBLE, shift DOUBLE)`);
  for (const rule of LAB_RULES) {
    await db.run("INSERT INTO lab_tests VALUES ($1, $2, $3, $4)", [
      rule.code, rule.unit, ...rule.plausible,
    ]);
    const conversions = rule.convert ?? [];
    const units = new Set([...(rule.mislabelled ?? []), ...conversions.map((c) => c.from)]);
    for (const unit of units) {
      const conversion = conversions.find((c) => c.from === unit);
      await db.run("INSERT INTO lab_units VALUES ($1, $2, $3, $4, $5)", [
        rule.code, unit, rule.mislabelled?.includes(unit) ?? false,
        conversion?.factor ?? null, conversion?.offset ?? null,
      ]);
    }
  }
}
