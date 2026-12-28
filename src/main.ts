import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { Database } from "./database.ts";
import { clean, ruleCounts } from "./pipeline/clean.ts";
import { ingest, IngestError } from "./pipeline/ingest.ts";
import { publish } from "./pipeline/publish.ts";

const USAGE = "Usage: npm run pipeline -- --data <folder> [--output <folder>] [--private <folder>]";

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      data: { type: "string" },
      output: { type: "string", default: "output" },
      // Holds raw patient data, so it is kept apart from anything we publish.
      private: { type: "string", default: "private" },
    },
  });
  if (!values.data) throw new IngestError(USAGE);

  mkdirSync(values.output, { recursive: true });
  mkdirSync(values.private, { recursive: true });
  const db = await Database.open(join(values.private, "working.duckdb"));
  try {
    console.log("Stage 1: ingest");
    const ingested = await ingest(db, values.data);
    console.table(ingested);
    console.log("\nStage 2: clean");
    const cleaned = await clean(db);
    const rules = await ruleCounts(db);
    console.table(cleaned);
    console.table(rules);

    console.log("\nStage 3: make private");
    const reportPath = join(values.output, "report.json");
    rmSync(reportPath, { force: true }); // never leave an old report beside new data
    rmSync(join(values.output, "attack-report.json"), { force: true });
    const result = await publish(db, values.private, values.output);
    console.table(result.actions);
    console.table(result.checks);
    console.table(result.rows);
    const report = { finishedAt: new Date().toISOString(), ingested, cleaned, rules, ...result };
    writeFileSync(reportPath, JSON.stringify(report, null, 2));
    if (!result.published) throw new Error("A privacy check failed, so nothing was published.");
    console.log(`\nPublished ${join(values.output, "research.duckdb")}`);
  } finally {
    db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof IngestError ? `Error: ${error.message}` : error);
  process.exitCode = 1;
});
