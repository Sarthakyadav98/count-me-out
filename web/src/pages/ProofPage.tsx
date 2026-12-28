import type { PageProps } from "../App.tsx";
import { useLoaded, type Reports } from "../api.ts";
import { Loading, number, Section, Sheet, Table } from "../ui.tsx";
import type { View } from "../world/world.ts";
import { useView } from "../world/WorldProvider.tsx";

/** Straight down from high above: individual people fade into a pattern. */
const OVERHEAD: View = {
  camera: [0, 34, 9], lookAt: [0, 0, 2.5], crowd: null, beam: { on: "wander", radius: 4.5 }, tags: "none",
  exposed: null,
};

const inWords = (rule: string): string => rule.replaceAll("_", " ");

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
      <Section title="Checks before publishing" intro="If any of these fails, nothing is published.">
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
          title="What happened when we attacked it"
          intro={`We tried to uncover one diagnosis for ${attack[0]?.targets} patients in the research data, against three defences. "Wrong" means the attacker was sure, but mistaken.`}
        >
          <Table
            head={["Attack", "Only refusing under 10", "Also refusing similar questions", "Our protection"]}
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

      <Section title="Where every row went">
        <Table
          head={["File", "In the file", "Unreadable", "Rejected by a rule", "Clean", "Published"]}
          rows={pipeline.ingested.map((file, i) => [
            file.table,
            number(file.inFile),
            number(file.rejected),
            number(pipeline.cleaned[i]?.rejected ?? 0),
            number(pipeline.cleaned[i]?.kept ?? 0),
            number(pipeline.rows[i]?.rows ?? 0),
          ])}
        />
      </Section>

      <Section title="What each cleaning rule did">
        <Table
          head={["File", "Rule", "Action", "Rows"]}
          rows={pipeline.rules.map((rule) => [
            rule.table, inWords(rule.rule), rule.action, number(rule.rows),
          ])}
        />
      </Section>

      <Section title="What was hidden">
        <Table
          head={["Action", "How many"]}
          rows={pipeline.actions.map(({ action, rows }) => [action, number(rows)])}
        />
      </Section>
      </Sheet>
    </>
  );
}
