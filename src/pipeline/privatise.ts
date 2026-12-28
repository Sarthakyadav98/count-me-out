import type { Database } from "../database.ts";
import { assignIdentities, type IdKind } from "./identities.ts";

/** HIPAA groups everyone aged 90 or over, because so few people are that old. */
export const OLDEST_AGE = 90;

/** Tests whose values could identify someone even without a name. */
const WITHHELD_TESTS = [
  { code: "29303009", what: "ECG traces", why: "a trace works like a fingerprint" },
  // Years lived in good health + years lost to illness = the patient's exact age,
  // which would undo the grouping of everyone aged 90 or over.
  { code: "QALY", what: "quality-of-life years", why: "added to DALY they give the exact age" },
  { code: "DALY", what: "disability years", why: "added to QALY they give the exact age" },
] as const;

/** The same codes as an SQL list. */
export const WITHHELD_CODES = WITHHELD_TESTS.map((test) => `'${test.code}'`).join(", ");

export interface PrivacyAction {
  action: string;
  rows: number;
}

/**
 * Stage 3: build the research tables from the clean ones.
 *
 * This lists the columns that may leave, rather than the ones to remove. A new
 * column is therefore private until someone decides otherwise.
 */
export async function privatise(db: Database): Promise<PrivacyAction[]> {
  await assignIdentities(db);

  // Each patient's shift is joined once and used for every date they have.
  await db.run(`
    CREATE OR REPLACE TEMP TABLE person AS
    SELECT patient_id, public_id, shift_days AS person_shift,
           patient_id IN (
             SELECT patient_id FROM clean_observations WHERE age >= ${OLDEST_AGE}
             UNION SELECT patient_id FROM clean_medications WHERE age >= ${OLDEST_AGE}
             UNION SELECT patient_id FROM clean_conditions WHERE age >= ${OLDEST_AGE}
             UNION SELECT patient_id FROM clean_patients
                   WHERE date_sub('year', birth_date, death_date) >= ${OLDEST_AGE}
           ) AS reached_oldest_age
    FROM clean_patients
    JOIN identities.id_map ON kind = 'patient' AND real_id = patient_id
  `);

  const age = `least(age, ${OLDEST_AGE})::INTEGER AS age`;

  // Someone's age today would need a real calendar date, which would give away part
  // of their shift. Their age at their own last record does not.
  await db.run(`
    CREATE OR REPLACE TEMP TABLE last_ages AS
    SELECT patient_id, max(age) AS last_age FROM (
      SELECT patient_id, age FROM clean_conditions
      UNION ALL SELECT patient_id, age FROM clean_medications
      UNION ALL SELECT patient_id, age FROM clean_observations
    ) GROUP BY patient_id
  `);

  // Sorting by the random ID also stops the row order from matching the input files.
  await db.run(`
    CREATE TABLE research.patients AS
    SELECT public_id AS patient_id,
           CASE WHEN NOT reached_oldest_age THEN birth_date + person_shift END AS birth_date,
           death_date + person_shift AS death_date,
           least(last_age, ${OLDEST_AGE})::INTEGER AS age_at_last_record,
           gender, race, ethnicity, marital_status, state, flags
    FROM clean_patients JOIN person USING (patient_id) LEFT JOIN last_ages USING (patient_id)
    ORDER BY public_id
  `);
  await db.run(`
    CREATE TABLE research.conditions AS
    SELECT person.public_id AS patient_id, ${publicId("encounter")}, code, description,
           start_date + person_shift AS start_date, stop_date + person_shift AS stop_date, ${age}, flags
    FROM clean_conditions record JOIN person USING (patient_id) ${idJoin("encounter")}
    ORDER BY person.public_id, start_date, code
  `);
  await db.run(`
    CREATE TABLE research.medications AS
    SELECT person.public_id AS patient_id, ${publicId("encounter")}, ${publicId("payer")},
           code, ingredients,
           start_date + person_shift AS start_date, stop_date + person_shift AS stop_date, ${age}, flags
    FROM clean_medications record JOIN person USING (patient_id)
    ${idJoin("encounter")} ${idJoin("payer")}
    ORDER BY person.public_id, start_date, code
  `);
  await db.run(`
    CREATE TABLE research.observations AS
    SELECT person.public_id AS patient_id, ${publicId("encounter")}, code, description,
           value_number, value_text, unit, record_date + person_shift AS record_date, ${age}, flags
    FROM clean_observations record JOIN person USING (patient_id) ${idJoin("encounter")}
    WHERE code NOT IN (${WITHHELD_CODES})
    ORDER BY person.public_id, record_date, code
  `);

  const withheld: PrivacyAction[] = [];
  for (const { code, what, why } of WITHHELD_TESTS) {
    withheld.push({
      action: `Withheld ${what}: ${why}`,
      rows: await db.count("SELECT count(*) FROM clean_observations WHERE code = $1", [code]),
    });
  }
  return [
    {
      action: "Patients given a made-up ID and one date shift",
      rows: await db.count("SELECT count(*) FROM person"),
    },
    {
      action: "Visits and payers given a made-up ID",
      rows: await db.count("SELECT count(*) FROM identities.id_map WHERE kind <> 'patient'"),
    },
    ...withheld,
    {
      action: `Patients who reached ${OLDEST_AGE}: birth date withheld, age shown as ${OLDEST_AGE}`,
      rows: await db.count("SELECT count(*) FROM person WHERE reached_oldest_age"),
    },
  ];
}

const publicId = (kind: IdKind): string => `${kind}_map.public_id AS ${kind}_id`;

const idJoin = (kind: IdKind): string =>
  `LEFT JOIN identities.id_map AS ${kind}_map
     ON ${kind}_map.kind = '${kind}' AND ${kind}_map.real_id = record.${kind}_id`;
