import type { Database } from "../database.ts";
import { LAB_RULES } from "../pipeline/lab-units.ts";
import { SMALLEST_GROUP } from "./guard.ts";
import { allBlocks, QuestionError, type Question } from "./question.ts";

export interface CatalogueItem {
  code: string;
  name: string;
  also?: string; // another name people may search for
}
export interface LabItem extends CatalogueItem {
  unit: string | null;
  results: string[]; // for tests with a text result
}
export interface Catalogue {
  diagnoses: CatalogueItem[];
  drugs: CatalogueItem[];
  labs: LabItem[];
}

/** Names people know that the data does not use. */
const ALSO_CALLED: Record<string, string> = {
  "44054006": "Type 2 diabetes",
  "59621000": "High blood pressure",
};

/**
 * What can be asked about. Anything with fewer than 10 patients is left out, since
 * listing a rare disease would reveal that someone here has it.
 */
export async function loadCatalogue(db: Database): Promise<Catalogue> {
  const common = `HAVING count(DISTINCT patient_id) >= ${SMALLEST_GROUP}`;
  const diagnoses = await db.rows<CatalogueItem>(
    `SELECT code, mode(description) AS name FROM conditions GROUP BY code ${common} ORDER BY name`,
  );
  const drugs = await db.rows<CatalogueItem>(
    `SELECT drug AS code, drug AS name
     FROM (SELECT patient_id, unnest(ingredients) AS drug FROM medications)
     GROUP BY drug ${common} ORDER BY drug`,
  );
  const labs = await db.rows<LabItem>(
    `WITH common_results AS (
       SELECT code, value_text FROM observations WHERE value_text IS NOT NULL
       GROUP BY code, value_text ${common}
     )
     SELECT code, mode(description) AS name, any_value(unit) AS unit,
            coalesce((SELECT list(value_text ORDER BY value_text) FROM common_results
                      WHERE common_results.code = observations.code), []) AS results
     FROM observations GROUP BY code ${common} ORDER BY name`,
  );
  for (const diagnosis of diagnoses) {
    diagnosis.name = diagnosis.name.replace(/ \((disorder|finding|situation)\)$/, "");
    const also = ALSO_CALLED[diagnosis.code];
    if (also) diagnosis.also = also;
  }
  for (const lab of labs) {
    const short = LAB_RULES.find((rule) => rule.code === lab.code)?.test;
    if (short) Object.assign(lab, { name: short, also: lab.name });
  }
  return { diagnoses, drugs, labs };
}

/**
 * Refuse anything not in the catalogue. "Unknown" and "too rare" get the same
 * message, and a typing mistake is not reported as "nobody has this".
 */
export function checkNames(question: Question, catalogue: Catalogue): void {
  const known = (items: CatalogueItem[], code: string): boolean =>
    items.some((item) => item.code === code);
  for (const block of [...allBlocks(question), ...(question.start ? [question.start] : [])]) {
    if ("patient" in block) continue;
    const [kind, code, found] =
      "diagnosis" in block
        ? (["diagnosis", block.diagnosis, known(catalogue.diagnoses, block.diagnosis)] as const)
        : "drug" in block
          ? (["drug", block.drug, known(catalogue.drugs, block.drug.toLowerCase())] as const)
          : (["lab", block.lab, known(catalogue.labs, block.lab)] as const);
    if (!found) {
      throw new QuestionError(
        `${kind} "${code}" is not in the catalogue: it is unknown, or fewer than ${SMALLEST_GROUP} patients have it`,
      );
    }
  }
}
