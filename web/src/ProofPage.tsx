import { useLoaded, type Reports } from "./api.ts";
import { number, Problem, Section, Table } from "./ui.tsx";

const inWords = (rule: string): string => rule.replaceAll("_", " ");

export function ProofPage() {
  const { data, error } = useLoaded<Reports>("/api/report");
  if (error) return <Problem>{error}</Problem>;
  if (!data) return <p className="mt-10">Loading the report…</p>;
  const { pipeline, attack } = data;
  if (!pipeline) return <Problem>There is no report yet. Run the pipeline, then reload this page.</Problem>;

  const rowsIn = pipeline.ingested.reduce((sum, file) => sum + file.inFile, 0);
  return (
    <>
      <h1 className="mt-10 max-w-3xl text-4xl leading-tight font-bold">
        {number(rowsIn)} rows came in. Every one is accounted for.
      </h1>
      <p className="mt-3 text-quiet">
        From the pipeline run on {new Date(pipeline.finishedAt).toLocaleString("en-IN")}
      </p>

      <Section title="Checks before publishing" intro="If any of these fails, nothing is published.">
        <Table
          head={["Check", "Result", "How it was checked"]}
          rows={pipeline.checks.map(({ check, passed, detail }) => [
            check,
            <strong className={passed ? "text-scrub" : "text-exposed"}>{passed ? "Passed" : "Failed"}</strong>,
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
                  <strong className={exposed > 0 ? "text-exposed" : "text-scrub"}>{exposed} exposed</strong>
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
    </>
  );
}
