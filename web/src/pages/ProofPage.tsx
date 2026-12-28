import { useLoaded, type Reports } from "./api.ts";
import { Band, number, Page, Problem, Section, Table } from "./ui.tsx";

const inWords = (rule: string): string => rule.replaceAll("_", " ");

export function ProofPage() {
  const { data, error } = useLoaded<Reports>("/api/report");
  if (error) return <Page><Problem>{error}</Problem></Page>;
  if (!data) return <Page><p className="mt-10">Loading the report…</p></Page>;
  const { pipeline, attack } = data;
  if (!pipeline) {
    return <Page><Problem>There is no report yet. Run the pipeline, then reload this page.</Problem></Page>;
  }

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
      <Band title="Every row is accounted for.">
        <dl className="flex flex-wrap gap-x-12 gap-y-6">
          {journey.map(([amount, meaning]) => (
            <div key={meaning} className="flex flex-col-reverse">
              <dt className="text-white/85">{meaning}</dt>
              <dd className="text-4xl font-bold">{amount}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-6 text-white/85">
          From the pipeline run on {new Date(pipeline.finishedAt).toLocaleString("en-IN")}
        </p>
      </Band>
      <Page>

      <Section title="Checks before publishing" intro="If any of these fails, nothing is published.">
        <Table
          head={["Check", "Result", "How it was checked"]}
          rows={pipeline.checks.map(({ check, passed, detail }) => [
            check,
            <strong className={passed ? "text-cobalt" : "text-exposed"}>{passed ? "Passed" : "Failed"}</strong>,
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
                  <strong className={exposed > 0 ? "text-exposed" : "text-cobalt"}>{exposed} exposed</strong>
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
      </Page>
    </>
  );
}
