import { useState } from "react";

import { messageOf, postJson, useLoaded, type Answer, type AttackRun, type Demo } from "./api.ts";
import { number, PrimaryButton, Problem, Section, Table } from "./ui.tsx";

interface Outcome {
  resident: string;
  basic: AttackRun;
  common: AttackRun;
  guard: AttackRun;
}

export function AttackPage() {
  const { data: demo, error: loadError } = useLoaded<Demo>("/api/demo");
  const [residentId, setResidentId] = useState("maya");
  const [attackName, setAttackName] = useState("Subtract");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loadError) return <Problem>{loadError}</Problem>;
  if (!demo) return <p className="mt-10">Loading the demo town…</p>;
  const resident = demo.residents.find(({ id }) => id === residentId)!;
  const firstName = resident.name.split(" ")[0]!;

  async function run() {
    setBusy(true);
    setError(null);
    const attack = (protection: string) =>
      postJson<AttackRun>("/api/demo/attack", { resident: residentId, attack: attackName, protection });
    try {
      const [basic, common, guard] = await Promise.all([attack("basic"), attack("common"), attack("guard")]);
      setOutcome({ resident: firstName, basic, common, guard });
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="mt-10 max-w-3xl text-4xl leading-tight font-bold md:text-5xl">
        Can you find out if {firstName} has {demo.secret}?
      </h1>
      <p className="mt-4 max-w-prose text-lg">
        The system only gives counts, and never a count under 10. That sounds safe. Pick someone you know a
        little about, pick an attack, and see what the counts give away.
      </p>

      <div className="mt-8 grid gap-8 md:grid-cols-2">
        <Choices
          legend="Who are you after?"
          name="resident"
          chosen={residentId}
          onChoose={(id) => { setResidentId(id); setOutcome(null); }}
          options={demo.residents.map(({ id, name, summary }) => ({ id, title: name, detail: summary }))}
        />
        <Choices
          legend="How will you attack?"
          name="attack"
          chosen={attackName}
          onChoose={(name) => { setAttackName(name); setOutcome(null); }}
          options={demo.attacks.map(({ name, how }) => ({ id: name, title: name, detail: how }))}
        />
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-5">
        <PrimaryButton onClick={run} busy={busy}>{busy ? "Attacking…" : "Run the attack"}</PrimaryButton>
        <p className="text-quiet">These people are made up. The research data is never attacked here.</p>
      </div>
      {error && <Problem>{error}</Problem>}

      {outcome && (
        <div className="mt-10 grid gap-10 lg:grid-cols-3" aria-live="polite">
          <Side title="Only refusing counts under 10" run={outcome.basic} name={outcome.resident} secret={demo.secret} />
          <Side title="Also refusing similar questions" run={outcome.common} name={outcome.resident} secret={demo.secret} />
          <Side title="With our protection" run={outcome.guard} name={outcome.resident} secret={demo.secret} />
        </div>
      )}

      <Section
        title="Now feed it bad data"
        intro="We added these broken test results to the demo town's files. This is what the pipeline did with each one."
      >
        <Table
          head={["What is wrong", "In the file", "What happened"]}
          rows={demo.badInputs.map((input) => [
            input.title,
            `${input.value} ${input.unit}, ${input.date.slice(0, 10)}`,
            <span>
              <strong className={input.outcome === "rejected" ? "text-exposed" : "text-scrub"}>
                {input.outcome === "rejected" ? "Rejected" : "Converted"}
              </strong>
              . {input.explanation}
            </span>,
          ])}
        />
      </Section>
    </>
  );
}

function Choices(props: {
  legend: string;
  name: string;
  chosen: string;
  onChoose: (id: string) => void;
  options: { id: string; title: string; detail: string }[];
}) {
  return (
    <fieldset>
      <legend className="mb-3 text-xl font-bold">{props.legend}</legend>
      {props.options.map(({ id, title, detail }) => (
        <label
          key={id}
          className="flex cursor-pointer gap-3 border-t border-line px-3 py-3 last:border-b hover:bg-scrub-pale has-checked:bg-scrub-pale"
        >
          <input
            type="radio"
            name={props.name}
            checked={props.chosen === id}
            onChange={() => props.onChoose(id)}
            className="mt-1.5 size-4 shrink-0 accent-scrub"
          />
          <span>
            <span className="block font-bold">{title}</span>
            <span className="text-quiet">{detail}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

interface SideProps {
  title: string;
  run: AttackRun;
  name: string;
  secret: string;
}

function Side({ title, run, name, secret }: SideProps) {
  const exposed = run.finding !== null;
  return (
    <section>
      <h2 className="text-xl font-bold">{title}</h2>
      <div
        className={`mt-3 border-2 bg-white px-5 py-4 ${exposed ? "border-exposed" : "border-scrub"}`}
      >
        <p className="text-lg">
          {name}{" "}
          <span className="relative inline-block overflow-hidden px-1 align-bottom font-bold">
            {/* The answer is only written on the page once the attack has found it. */}
            {exposed ? `${run.finding ? "has" : "does not have"} ${secret}` : `may have ${secret}`}
            <span className="redaction absolute inset-0 bg-ink" data-open={exposed} aria-hidden="true" />
          </span>
        </p>
        <p className={`mt-1 text-2xl font-bold ${exposed ? "text-exposed" : "text-scrub"}`}>
          {exposed
            ? "Exposed"
            : "The attacker learned nothing"}
        </p>
        {exposed && <Subtraction run={run} name={name} secret={secret} />}
      </div>
      <ol className="mt-4">
        {run.steps.map(({ question, answer }, i) => (
          <li key={i} className="grid grid-cols-[1fr_auto] gap-4 border-b border-line py-3">
            <span className="text-quiet">{question}</span>
            <Reply answer={answer} />
          </li>
        ))}
      </ol>
      {!exposed && <WhyStopped steps={run.steps} />}
    </section>
  );
}

/** The sum that gives the person away. Half the questions are about everyone, half about the secret. */
function Subtraction({ run, name, secret }: { run: AttackRun; name: string; secret: string }) {
  if (run.steps.some(({ answer }) => answer.status === "refused")) {
    return (
      <p className="mt-3">
        Leaving {name} out of the people with {secret} was{" "}
        <strong>{run.finding ? "refused, so it changed the group" : "answered, so it changed nothing"}</strong>.
      </p>
    );
  }
  const counts = run.steps.map(({ answer }) => (answer.status === "answered" ? answer.count : 0));
  const half = counts.length / 2;
  const sum = ([total = 0, ...parts]: number[]) => (
    <strong>
      {[total, ...parts].map(number).join(" − ")} = {total - parts.reduce((a, b) => a + b, 0)}
    </strong>
  );
  return (
    <div className="mt-3 space-y-1">
      <p>{sum(counts.slice(0, half))}, so only {name} fits the description</p>
      <p>{sum(counts.slice(half))} among people with {secret}</p>
    </div>
  );
}

function Reply({ answer }: { answer: Answer }) {
  if (answer.status === "refused") return <strong className="text-scrub">Refused</strong>;
  return (
    <strong className="text-right text-lg leading-tight">
      {number(answer.count)}
      {answer.approximate && <span className="block text-sm font-normal text-quiet">approximate</span>}
    </strong>
  );
}

function WhyStopped({ steps }: { steps: AttackRun["steps"] }) {
  const refusal = steps.map(({ answer }) => answer).find((answer) => answer.status === "refused");
  return (
    <p className="mt-4 text-quiet">
      {refusal?.status === "refused"
        ? refusal.reason
        : "The counts could not be combined to point at one person."}
    </p>
  );
}
