import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { Database } from "../database.ts";
import { buildTown } from "../demo/town.ts";
import { createApp } from "./app.ts";

const { values } = parseArgs({
  options: {
    output: { type: "string", default: "output" },
    port: { type: "string", default: process.env["PORT"] ?? "3000" },
  },
});

const readJson = (path: string): unknown =>
  existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;

const dataset = join(values.output, "research.duckdb");
if (!existsSync(dataset)) {
  console.error(`Error: ${dataset} not found. Run the pipeline first.`);
  process.exit(1);
}

const app = await createApp({
  research: await Database.open(dataset, { readOnly: true }),
  town: await buildTown(),
  reservedQuestions: [readJson(join("questions", "hackathon.json"))],
  readReports: () => ({
    pipeline: readJson(join(values.output, "report.json")),
    attack: readJson(join(values.output, "attack-report.json")),
  }),
  webFolder: "dist",
});
app.listen(Number(values.port), () => console.log(`Open http://localhost:${values.port}`));
