import type { Database } from "../database.ts";
import { BasicRule, PrivacyGuard, type Answerer } from "../query/guard.ts";
import { ATTACKS, type Attack, type Target } from "./attacks.ts";

const DIAGNOSES_KNOWN = 2;

export interface AttackResult {
  attack: string;
  targets: number;
  exposedByBasicRule: number;
  exposedWithGuard: number;
}

export interface Victim extends Target {
  hasSecret: boolean;
}

/** Attack the same patients twice: with only the brief's rule, then with our guard. */
export async function simulate(
  db: Database, secret: string, targets: number, attacks: Attack[] = ATTACKS,
): Promise<AttackResult[]> {
  const victims = await pickVictims(db, secret, targets);
  const results: AttackResult[] = [];
  for (const attack of attacks) {
    results.push({
      attack: attack.name,
      targets: victims.length,
      exposedByBasicRule: await exposed(attack, () => new BasicRule(db), victims, secret),
      exposedWithGuard: await exposed(attack, () => new PrivacyGuard(db), victims, secret),
    });
  }
  return results;
}

/**
 * How many victims had their secret correctly worked out.
 *
 * Each victim gets a fresh API with no question history. With a shared history, one
 * attack's questions could protect the next victim by luck, which would flatter us.
 */
async function exposed(
  attack: Attack, newApi: () => Answerer, victims: Victim[], secret: string,
): Promise<number> {
  let found = 0;
  for (const victim of victims) {
    if ((await attack.run(newApi(), victim, secret)) === victim.hasSecret) found += 1;
  }
  return found;
}

/** Patients in random-ID order, which is a random sample that stays the same each run. */
export async function pickVictims(db: Database, secret: string, targets: number): Promise<Victim[]> {
  return db.rows<Victim>(
    `
    WITH known AS (
      SELECT patient_id, list(code ORDER BY hash(patient_id || code)) AS codes
      FROM (SELECT DISTINCT patient_id, code FROM conditions WHERE code <> $1) GROUP BY patient_id
    ), latest_weight AS (
      SELECT patient_id, arg_max(value_number, record_date) AS weight
      FROM observations WHERE code = '29463-7' GROUP BY patient_id
    )
    SELECT gender AS sex, race, ethnicity, death_date IS NULL AS alive,
           age_at_last_record AS "ageAtLastRecord", weight,
           coalesce(codes, [])[1:${DIAGNOSES_KNOWN}] AS diagnoses,
           patient_id IN (SELECT patient_id FROM conditions WHERE code = $1) AS "hasSecret"
    FROM patients LEFT JOIN known USING (patient_id) LEFT JOIN latest_weight USING (patient_id)
    ORDER BY patient_id LIMIT $2`,
    [secret, targets],
  );
}
