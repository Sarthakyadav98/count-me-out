import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { Database } from "./database.ts";
import { clean, ruleCounts } from "./pipeline/clean.ts";
import { ingest, IngestError } from "./pipeline/ingest.ts";

const USAGE = "Usage: npm run pipeline -- --data <folder> [--private <folder>]";

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      data: { type: "string" },
      // Holds raw patient data, so it is kept apart from anything we publish.
      private: { type: "string", default: "private" },
    },
  });
  if (!values.data) throw new IngestError(USAGE);

  mkdirSync(values.private, { recursive: true });
  const db = await Database.open(join(values.private, "working.duckdb"));
  try {
    console.log("Stage 1: ingest");
    console.table(await ingest(db, values.data));
    console.log("\nStage 2: clean");
    console.table(await clean(db));
    console.table(await ruleCounts(db));
  } finally {
    db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof IngestError ? `Error: ${error.message}` : error);
  process.exitCode = 1;
});
