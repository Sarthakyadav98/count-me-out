import type { Database } from "../database.ts";
import {
  BasicRule, CommonDefence, findMatch, PrivacyGuard, type Answerer, type FindMatch, type Match,
} from "../query/guard.ts";
import { ATTACKS, type Attack, type Target } from "./attacks.ts";

const DIAGNOSES_KNOWN = 2;

/** How an attack did against one defence. */
export interface Score {
  exposed: number; // the attacker worked out the secret correctly
  wrong: number; // the attacker was sure, but mistaken
}

export interface AttackResult {
  attack: string;
  targets: number;
  basicRule: Score;
  commonDefence: Score;
  ourGuard: Score;
}

export interface Victim extends Target {
  hasSecret: boolean;
}

/** Run each attack on the same patients against three defences. */
export async function simulate(
  db: Database, secret: string, targets: number, attacks: Attack[] = ATTACKS,
): Promise<AttackResult[]> {
  const victims = await pickVictims(db, secret, targets);
  const results: AttackResult[] = [];
  for (const attack of attacks) {
    const result: AttackResult = {
      attack: attack.name,
      targets: victims.length,
      basicRule: { exposed: 0, wrong: 0 },
      commonDefence: { exposed: 0, wrong: 0 },
      ourGuard: { exposed: 0, wrong: 0 },
    };
    for (const victim of victims) {
      // Each victim gets fresh defences with no question history. With a shared history,
      // one attack's questions could protect the next victim by luck, flattering us.
      const find = rememberMatches(db);
      const attempt = async (api: Answerer, score: Score): Promise<void> => {
        const finding = await attack.run(api, victim, secret);
        if (finding === null) return;
        if (finding === victim.hasSecret) score.exposed += 1;
        else score.wrong += 1;
      };
      await attempt(new BasicRule(db, find), result.basicRule);
      await attempt(new CommonDefence(db, find), result.commonDefence);
      await attempt(new PrivacyGuard(db, find), result.ourGuard);
    }
    results.push(result);
  }
  return results;
}

/** The three defences are asked the same questions, so each is only counted once. */
function rememberMatches(db: Database): FindMatch {
  const known = new Map<string, Promise<Match>>();
  return (question) => {
    const key = JSON.stringify(question);
    const match = known.get(key) ?? findMatch(db, question);
    known.set(key, match);
    return match;
  };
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
