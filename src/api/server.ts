import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { Database } from "../database.ts";
import { buildTown, TOWN_PEOPLE } from "../demo/town.ts";
import { createApp } from "./app.ts";

const { values } = parseArgs({
  options: {
    output: { type: "string", default: "output" },
    /** For a public website: only made-up patients, and the saved results of the real run. */
    demo: { type: "boolean", default: false },
    port: { type: "string", default: process.env["PORT"] ?? "3000" },
  },
});

const readJson = (path: string): unknown =>
  existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;

const dataset = join(values.output, "research.duckdb");
if (!values.demo && !existsSync(dataset)) {
  console.error(`Error: ${dataset} not found. Run the pipeline first.`);
  process.exit(1);
}

const town = await buildTown();
const reports = values.demo ? join("docs", "results") : values.output;
const app = await createApp({
  research: values.demo ? town.db : await Database.open(dataset, { readOnly: true }),
  town,
  reservedQuestions: [readJson(join("questions", "hackathon.json"))],
  readReports: () => ({
    demoPeople: values.demo ? TOWN_PEOPLE : null,
    pipeline: readJson(join(reports, "report.json")),
    attack: readJson(join(reports, "attack-report.json")),
  }),
  webFolder: "dist",
});
app.listen(Number(values.port), () => console.log(`Open http://localhost:${values.port}`));
