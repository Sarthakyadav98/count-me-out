import type { PageProps } from "../App.tsx";
import { useLoaded, type Reports } from "../api.ts";
import { Loading, number, Section, Sheet, Table } from "../ui.tsx";
import type { View } from "../world/world.ts";
import { useView } from "../world/WorldProvider.tsx";

/** Straight down from high above: individual people fade into a pattern. */
const OVERHEAD: View = {
  camera: [0, 34, 9], lookAt: [0, 0, 2.5], crowd: null, beam: null, tags: "none",
  exposed: null,
};

/** The cleaning rules in everyday words. An unlisted rule still shows, by its own name. */
const RULES: Record<string, string> = {
  exact_duplicate: "Exact copy of another row, removed",
  repeated_patient_id: "Patient ID used twice, second one removed",
  unknown_patient: "Belongs to a patient who is not in the patient list",
  invalid_date: "Not a real date",
  future_date: "Dated in the future",
  before_birth: "Dated before the patient was born",
  unexpected_unit: "Measured in a unit we cannot convert safely",
  implausible_value: "A result no living person could have",
  blank_stop_means_ongoing: "No end date, so treated as still going on",
  time_removed_from_date: "Time of day removed, date kept",
  after_death: "Recorded after the patient died",
  over_60_days_after_death: "Recorded more than 60 days after death",
  stop_invalid: "End date was before the start date, so the end date was cleared",
  blank_unit_on_text_result: "Result is in words, so it needs no unit",
  unit_relabelled: "Unit label was wrong, so the label was fixed",
  unit_respelled: "Same unit, spelled two ways",
  unit_converted: "Converted to the standard unit",
  conflicting_results_same_time: "Two different results at the same moment, both kept",
};
const inWords = (rule: string): string => RULES[rule] ?? rule.replaceAll("_", " ");
const FILES: Record<string, string> = { conditions: "diagnoses", medications: "prescriptions", observations: "test results" };
const fileName = (table: string): string => FILES[table] ?? table;

export function ProofPage({ active }: PageProps) {
  useView(active, OVERHEAD);
  const { data, error } = useLoaded<Reports>("/api/report");
  if (error) return <Loading>{error}</Loading>;
  if (!data) return <Loading>Loading the report…</Loading>;
  const { pipeline, attack } = data;
  if (!pipeline) return <Loading>There is no report yet. Run the pipeline, then reload this page.</Loading>;

  const total = (rows: number[]): number => rows.reduce((sum, amount) => sum + amount, 0);
  const rowsIn = total(pipeline.ingested.map((file) => file.inFile));
  const clean = total(pipeline.cleaned.map((file) => file.kept));
  const published = total(pipeline.rows.map((file) => file.rows));
  const journey = [
    [number(rowsIn), "rows came in"],
    [`− ${number(rowsIn - clean)}`, "rejected, each with a reason"],
    [`− ${number(clean - published)}`, "withheld to protect patients"],
    [`= ${number(published)}`, "published"],
  ] as const;
  return (
    <>
      <div className="shade-left">
      <div className="over-scene mx-auto flex min-h-[78vh] max-w-7xl flex-col justify-end px-5 pt-28 pb-12 md:px-10">
        <h1 className="text-6xl leading-[0.9] font-extrabold md:text-8xl">Every row is<br />accounted for.</h1>
        <dl className="mt-10 flex flex-wrap gap-x-12 gap-y-6">
          {journey.map(([amount, meaning]) => (
            <div key={meaning} className="flex flex-col-reverse">
              <dt className="text-quiet">{meaning}</dt>
              <dd className="font-display text-4xl font-bold">{amount}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-6 text-quiet">
          From the pipeline run on {new Date(pipeline.finishedAt).toLocaleString("en-IN")}
        </p>
      </div>
      </div>
      <Sheet>
      <Section title="Four checks before anything is published" intro="The cleaned, private data is tested automatically. If one check fails, nothing is released.">
        <Table
          head={["Check", "Result", "How it was checked"]}
          rows={pipeline.checks.map(({ check, passed, detail }) => [
            check,
            <strong className={passed ? "text-lamp" : "text-alarm"}>{passed ? "Passed" : "Failed"}</strong>,
            detail,
          ])}
        />
      </Section>

      {attack && (
        <Section
          title="How many patients could be found out"
          intro={`We tried to discover one illness for ${attack[0]?.targets} patients, using five tricks against three kinds of protection. The basic rule refuses counts under 10. The common fix also refuses questions that are nearly the same. "Wrong" means a guess that turned out false.`}
        >
          <Table
            head={["Trick", "Basic rule", "Common fix", "Our protection"]}
            rows={attack.map((result) => [
              result.attack,
              ...[result.basicRule, result.commonDefence, result.ourGuard].map(({ exposed, wrong }) => (
                <span>
                  <strong className={exposed > 0 ? "text-alarm" : "text-lamp"}>{exposed} exposed</strong>
                  {wrong > 0 && `, ${wrong} wrong`}
                </span>
              )),
            ])}
          />
        </Section>
      )}

      <Section title="Where every row went" intro="Unreadable means the line itself was broken. Published is smaller than clean because a few kinds of result were held back for privacy.">
        <Table
          head={["File", "In the file", "Unreadable", "Rejected by a rule", "Clean", "Published"]}
          rows={pipeline.ingested.map((file, i) => [
            fileName(file.table),
            number(file.inFile),
            number(file.rejected),
            number(pipeline.cleaned[i]?.rejected ?? 0),
            number(pipeline.cleaned[i]?.kept ?? 0),
            number(pipeline.rows[i]?.rows ?? 0),
          ])}
        />
      </Section>

      <Section title="What was fixed or removed" intro="Kept and marked means the row is still used, with a note about what we changed or noticed.">
        <Table
          head={["File", "Rule", "Action", "Rows"]}
          rows={pipeline.rules.map((rule) => [
            fileName(rule.table), inWords(rule.rule), rule.action === "rejected" ? "Removed" : "Kept and marked", number(rule.rows),
          ])}
        />
      </Section>

      <Section title="What was done to protect patients">
        <Table
          head={["Action", "How many"]}
          rows={pipeline.actions.map(({ action, rows }) => [action, number(rows)])}
        />
      </Section>
      </Sheet>
    </>
  );
}
