import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { Database } from "../database.ts";
import { simulate, type Score } from "./simulate.ts";

const TYPE_2_DIABETES = "44054006";

const { values } = parseArgs({
  options: {
    output: { type: "string", default: "output" },
    targets: { type: "string", default: "50" },
    secret: { type: "string", default: TYPE_2_DIABETES }, // the diagnosis to uncover
  },
});

const path = join(values.output, "research.duckdb");
const targets = Number(values.targets);
if (!existsSync(path)) {
  console.error(`Error: ${path} not found. Run the pipeline first.`);
  process.exitCode = 1;
} else if (!Number.isInteger(targets) || targets < 1) {
  console.error("Error: --targets must be a whole number of 1 or more.");
  process.exitCode = 1;
} else {
  console.log(`Trying to uncover one diagnosis (${values.secret}) for ${targets} patients...`);
  const db = await Database.open(path, { readOnly: true });
  const results = await simulate(db, values.secret, targets);
  db.close();
  const inWords = ({ exposed, wrong }: Score) => `${exposed}${wrong > 0 ? ` (and ${wrong} wrong)` : ""}`;
  console.table(
    results.map(({ attack, basicRule, commonDefence, ourGuard }) => ({
      attack,
      "exposed: only under 10": inWords(basicRule),
      "exposed: common defence": inWords(commonDefence),
      "exposed: ours": inWords(ourGuard),
    })),
  );
  writeFileSync(join(values.output, "attack-report.json"), JSON.stringify(results, null, 2));
}
