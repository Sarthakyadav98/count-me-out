import { copyFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { type Database, sqlText } from "../database.ts";
import { checkPrivacy, publishedRows, type PrivacyCheck } from "./privacy-checks.ts";
import { privatise, type PrivacyAction } from "./privatise.ts";

export interface PublishResult {
  actions: PrivacyAction[];
  checks: PrivacyCheck[];
  rows: { table: string; rows: number }[];
  published: boolean;
}

/**
 * Build the research database in the private folder, test it, and copy it to the
 * output folder only if every check passes. An older published copy is removed
 * first, so a failed run can never leave stale data looking current.
 */
export async function publish(
  db: Database,
  privateDir: string,
  outputDir: string,
): Promise<PublishResult> {
  const draft = join(privateDir, "research-draft.duckdb");
  const target = join(outputDir, "research.duckdb");
  rmSync(draft, { force: true });
  rmSync(target, { force: true });

  await db.run(`ATTACH ${sqlText(join(privateDir, "identities.duckdb"))} AS identities`);
  await db.run(`ATTACH ${sqlText(draft)} AS research`);
  let result: Omit<PublishResult, "published">;
  try {
    const actions = await privatise(db);
    result = { actions, checks: await checkPrivacy(db), rows: await publishedRows(db) };
  } finally {
    await db.run("DETACH research");
    await db.run("DETACH identities");
  }

  const published = result.checks.every((check) => check.passed);
  if (published) copyFileSync(draft, target);
  rmSync(draft, { force: true });
  return { ...result, published };
}
