import { useEffect } from "react";

import type { PageProps } from "../App.tsx";
import { useLoaded, type Demo, type Reports } from "../api.ts";
import { scrollToSection } from "../router.ts";
import { Loading, number, Section, Sheet, Table } from "../ui.tsx";
import type { View } from "../world/world.ts";
import { useView } from "../world/WorldProvider.tsx";

/** Straight down from high above: individual people fade into a pattern. */
const OVERHEAD: View = {
  camera: [0, 34, 9], lookAt: [0, 0, 2.5], crowd: null, beam: null, tags: "none",
  exposed: null,
};

/** One made-up record, to show what the privacy step does. */
const BEFORE_AND_AFTER: [label: string, before: string, after: string, why: string][] = [
  ["Name", "Maya Rivera", "Removed", "It says who she is."],
  ["Address", "12 Hill Road, Amherst", "Removed", "So does this. Only the state is kept."],
  ["Social security, passport and driving licence", "999-32-2242 and others", "Removed", "Each one belongs to a single person."],
  ["Patient ID", "8b0484cd-3dbd…", "patient-3fa9c17e…", "Made up at random, so it cannot be worked back. The same ID is used in all four files."],
  ["Born", "15 Jan 1958", "7 Oct 1957", "Moved 100 days earlier."],
  ["Started metformin", "3 May 2005", "23 Jan 2005", "Moved by the same 100 days."],
  ["Blood test", "10 Jan 2006", "2 Oct 2005", "Moved by the same 100 days."],
  ["Time from drug to test", "252 days", "252 days", "Unchanged, so research answers stay right."],
];

/** Each cleaning rule in everyday words, and why it exists. */
const RULES: Record<string, { what: string; why: string }> = {
  exact_duplicate: {
    what: "Exact copy of another row",
    why: "Counting the same test twice would be wrong. If even one value differs, both are kept.",
  },
  repeated_patient_id: { what: "Patient ID used twice", why: "We cannot tell which person the other records belong to." },
  invalid_birth_date: { what: "Impossible birth date", why: "Ages could not be worked out." },
  unknown_patient: { what: "Patient is not in the patient list", why: "A record that belongs to nobody cannot be counted." },
  invalid_date: { what: "Not a real date", why: "We cannot tell if it came before or after anything else." },
  future_date: { what: "Dated in the future", why: "It cannot have happened yet." },
  before_birth: { what: "Dated before the patient was born", why: "It cannot be theirs." },
  unexpected_unit: { what: "A unit we cannot convert safely", why: "A guess could silently change a result." },
  implausible_value: { what: "A result no living person could have", why: "It is a typing or unit mistake." },
  value_not_a_number: { what: "Should be a number, but is not", why: "It cannot be compared with a limit." },
  blank_stop_means_ongoing: { what: "No end date", why: "In these files, a blank end date means it is still going on." },
  time_removed_from_date: {
    what: "Time of day removed",
    why: "Some files have only dates and others have times. Now every date looks the same.",
  },
  after_death: {
    what: "Recorded after the patient died",
    why: "Often genuine, such as the cause of death, so it is kept and marked.",
  },
  over_60_days_after_death: { what: "Recorded more than 60 days after death", why: "Too late to be ordinary paperwork, so it is marked separately." },
  stop_invalid: {
    what: "End date before start date",
    why: "The start is still useful, so only the end date is cleared.",
  },
  blank_unit_on_text_result: { what: "No unit", why: "The result is in words, such as \"Never smoker\", so it needs none." },
  unit_relabelled: { what: "Wrong unit label", why: "The number only makes sense in another unit, so the label is corrected." },
  unit_respelled: { what: "Same unit, spelled two ways", why: "Now it has one spelling." },
  unit_converted: { what: "Converted to the standard unit", why: "Each test needs one unit so results can be compared." },
  conflicting_results_same_time: {
    what: "Two different results at the same moment",
    why: "We cannot know which is right, so both are kept and marked.",
  },
};
const ruleOf = (rule: string) => RULES[rule] ?? { what: rule.replaceAll("_", " "), why: "" };
const FILES: Record<string, string> = { conditions: "diagnoses", medications: "prescriptions", observations: "test results" };
const fileName = (table: string): string => FILES[table] ?? table;

export function ProofPage({ active }: PageProps) {
  useView(active, OVERHEAD);
  const { data, error } = useLoaded<Reports>("/api/report");
  const { data: demo } = useLoaded<Demo>("/api/demo");
  // Someone opened a link straight to a section: go there once it exists.
  useEffect(() => {
    if (active && data && demo) scrollToSection();
  }, [active, data, demo]);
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
        <Section
          id="records"
          title="How every record is checked"
          intro="Each row goes through a list of rules, in order. If it breaks one, it is removed and the reason is saved. If something is odd but usable, the row is kept with a mark. Nothing disappears without a trace."
        >
          <Table
            head={["File", "Came in", "Unreadable", "Removed", "Kept", "Held back for privacy", "Published"]}
            rows={pipeline.ingested.map((file, i) => {
              const kept = pipeline.cleaned[i]?.kept ?? 0;
              const out = pipeline.rows[i]?.rows ?? 0;
              return [
                fileName(file.table), number(file.inFile), number(file.rejected),
                number(pipeline.cleaned[i]?.rejected ?? 0), number(kept), number(kept - out), number(out),
              ];
            })}
          />
          <p className="mt-4 max-w-prose text-quiet">
            The rows are counted twice, by two separate programs. If the totals ever disagree, everything stops.
          </p>
        </Section>

        <Section
          title="What each rule found"
          intro="One row can have more than one mark. Rules that found nothing in this data are not listed."
        >
          <Table
            head={["File", "What was found", "What we did", "Rows", "Why"]}
            rows={pipeline.rules.map((rule) => {
              const { what, why } = ruleOf(rule.rule);
              return [
                fileName(rule.table), <strong>{what}</strong>,
                rule.action === "rejected" ? "Removed" : "Kept, with a mark", number(rule.rows), why,
              ];
            })}
          />
        </Section>

        {demo && <BadInputs demo={demo} />}

        <Section
          id="names"
          title="How the names come off"
          intro="Here is one made-up person's record, before and after. This person's secret number is 100 days earlier. Each person gets their own, picked at random."
        >
          <Table
            head={["", "Before", "After", "Why"]}
            rows={BEFORE_AND_AFTER.map(([label, before, after, why]) => [
              label, before, <strong className="text-lamp">{after}</strong>, why,
            ])}
          />
          <p className="mt-4 max-w-prose text-quiet">
            The list of real and made-up IDs is kept in a separate private file. The website cannot open it.
          </p>
          <h3 className="mt-10 mb-3 text-xl font-bold">How much was hidden</h3>
          <Table
            head={["Action", "How many"]}
            rows={pipeline.actions.map(({ action, rows }) => [action, number(rows)])}
          />
        </Section>

        <Section
          title="Four checks before anything is published"
          intro="The finished data is tested automatically. If one check fails, nothing is released."
        >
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
            id="attacks"
            title="How many patients could be found out"
            intro={`We tried to discover one illness for ${attack[0]?.targets} patients, using five tricks against three kinds of protection. The basic rule refuses counts under 10. The common fix also refuses questions that are nearly the same. "Wrong" means a guess that turned out false.`}
          >
            <Table
              head={["Trick", "Basic rule", "Common fix", "Our protection"]}
              rows={attack.map((result) => [
                result.attack,
                ...[result.basicRule, result.commonDefence, result.ourGuard].map(({ exposed, wrong }) => (
                  <span>
                    <strong className={exposed > 0 ? "text-alarm" : "text-lamp"}>{exposed} found out</strong>
                    {wrong > 0 && `, ${wrong} wrong`}
                  </span>
                )),
              ])}
            />
          </Section>
        )}
      </Sheet>
    </>
  );
}

function BadInputs({ demo }: { demo: Demo }) {
  return (
    <Section
      title="The rules at work: 8 broken records"
      intro="The real data had few serious mistakes, so we made our own. These 8 test results went through the same rules, in a small set of made-up people. Each has just one thing out of place, shown in bold, so we know which rule caught it."
    >
      <Table
        head={["What is wrong", "In the file", "What happened"]}
        rows={demo.badInputs.map((input) => [
          input.title,
          <InTheFile input={input} />,
          <span>
            <strong className={input.outcome === "rejected" ? "text-alarm" : "text-lamp"}>
              {input.outcome === "rejected" ? "Rejected" : "Converted"}
            </strong>
            . {input.explanation}
          </span>,
        ])}
      />
    </Section>
  );
}

/** Which part of a broken record each rule objects to. */
const BROKEN_PART: Record<string, "value" | "unit" | "date" | "patient"> = {
  unexpected_unit: "unit", unit_converted: "unit", implausible_value: "value", value_not_a_number: "value",
  invalid_date: "date", future_date: "date", before_birth: "date", unknown_patient: "patient",
};

function InTheFile({ input }: { input: Demo["badInputs"][number] }) {
  const part = (name: "value" | "unit" | "date", text: string) =>
    BROKEN_PART[input.rule] === name ? <strong>{text}</strong> : text;
  return (
    <span className="text-quiet [&>strong]:text-moon">
      HbA1c {part("value", input.value)} {part("unit", input.unit)}, {part("date", input.date.slice(0, 10))}
      {BROKEN_PART[input.rule] === "patient" && <>, <strong>unknown patient ID</strong></>}
    </span>
  );
}
