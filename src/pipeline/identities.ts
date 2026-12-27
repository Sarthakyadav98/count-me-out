import { randomBytes, randomInt } from "node:crypto";

import type { Database } from "../database.ts";

const MAX_SHIFT_DAYS = 365;

/** Every kind of ID in the data, and where the real values are found. */
const ID_SOURCES = {
  patient: "SELECT patient_id AS id FROM clean_patients",
  encounter: `SELECT encounter_id AS id FROM clean_conditions
              UNION SELECT encounter_id FROM clean_medications
              UNION SELECT encounter_id FROM clean_observations`,
  payer: "SELECT payer_id AS id FROM clean_medications",
} as const;

export type IdKind = keyof typeof ID_SOURCES;

/**
 * Give every real ID a random made-up one, and every patient a random date shift.
 *
 * The pairs are saved in identities.id_map, a separate private database file, so
 * a patient keeps the same made-up ID and shift each time the pipeline runs. They
 * are random, not calculated from the real ID, so nobody can recompute them.
 * Anyone holding that file can undo the privacy step: it must never be shared.
 */
export async function assignIdentities(db: Database): Promise<void> {
  await db.run(`
    CREATE TABLE IF NOT EXISTS identities.id_map (
      kind       TEXT NOT NULL,
      real_id    TEXT NOT NULL,
      public_id  TEXT NOT NULL UNIQUE,
      shift_days INTEGER,  -- patients only
      PRIMARY KEY (kind, real_id)
    )
  `);

  for (const [kind, source] of Object.entries(ID_SOURCES)) {
    const unknown = await db.rows<{ id: string }>(
      `SELECT DISTINCT id FROM (${source}) WHERE id IS NOT NULL
       AND id NOT IN (SELECT real_id FROM identities.id_map WHERE kind = $1)`,
      [kind],
    );
    const pairs = unknown.map(({ id }) => ({
      real_id: id,
      public_id: `${kind}-${randomBytes(8).toString("hex")}`,
      shift_days: kind === "patient" ? randomShift() : null,
    }));
    // One JSON parameter inserts them all at once instead of one query per ID.
    await db.run(
      `INSERT INTO identities.id_map
       SELECT $1, pair.real_id, pair.public_id, pair.shift_days
       FROM (SELECT unnest(from_json($2,
         '[{"real_id":"VARCHAR","public_id":"VARCHAR","shift_days":"INTEGER"}]')) AS pair)`,
      [kind, JSON.stringify(pairs)],
    );
  }
}

/** Between 1 and 365 days, earlier or later. Never 0, which would leave real dates. */
function randomShift(): number {
  const days = randomInt(1, MAX_SHIFT_DAYS + 1);
  return randomInt(2) === 0 ? days : -days;
}
