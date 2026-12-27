import { mkdirSync } from "node:fs";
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
    console.table(await ingest(db, values.data));
    console.log("\nStage 2: clean");
    console.table(await clean(db));
    console.table(await ruleCounts(db));

    console.log("\nStage 3: make private");
    const result = await publish(db, values.private, values.output);
    console.table(result.actions);
    console.table(result.checks);
    console.table(result.rows);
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
