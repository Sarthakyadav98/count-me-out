import type { Database } from "../database.ts";

/**
 * The hackathon's research question, written directly in SQL:
 *
 * How many patients aged 18 or over when they started metformin, with type 2
 * diabetes, had at least one HbA1c above 5.7% after their first metformin date?
 *
 * Kept separate from the query engine on purpose, so the two can check each other.
 */
export function answerHackathonQuestion(
  db: Database,
  table: (name: string) => string, // where to read from: clean or research tables
): Promise<number> {
  return db.count(`
    WITH first_metformin AS (
      SELECT patient_id, min(start_date) AS started, arg_min(age, start_date) AS age
      FROM ${table("medications")}
      WHERE list_contains(ingredients, 'metformin')
      GROUP BY patient_id
    )
    SELECT count(*) FROM first_metformin AS person
    WHERE age >= 18
      AND EXISTS (
        SELECT 1 FROM ${table("conditions")} AS diagnosis
        WHERE diagnosis.patient_id = person.patient_id AND code = '44054006'
      )
      AND EXISTS (
        SELECT 1 FROM ${table("observations")} AS lab
        WHERE lab.patient_id = person.patient_id AND code = '4548-4'
          AND value_number > 5.7 AND record_date > started  -- a later day, not the same day
      )
  `);
}
