import { useEffect, useMemo, useState } from "react";

import { messageOf, postJson, useLoaded, type AttackRun, type Demo } from "./api.ts";
import { Crowd, type CrowdView } from "./Crowd.tsx";
import { number, Page, Problem, Section, Table } from "./ui.tsx";

const DEFENCES = [
  { id: "basic", title: "Only refusing under 10", about: "The rule in the brief" },
  { id: "common", title: "Also refusing similar questions", about: "The common fix" },
  { id: "guard", title: "Our protection", about: "What we built" },
] as const;

type DefenceId = (typeof DEFENCES)[number]["id"];
type Runs = Record<DefenceId, AttackRun>;

const STEP_TIME = 1500; // long enough to read the count

export function AttackPage() {
  const { data: demo, error } = useLoaded<Demo>("/api/demo");
  if (error) return <Page><Problem>{error}</Problem></Page>;
  if (!demo) return <Page><p className="mt-10">Loading the demo town…</p></Page>;
  return (
    <>
      <Stage demo={demo} />
      <Page>
        <BadInputs demo={demo} />
      </Page>
    </>
  );
}

function Stage({ demo }: { demo: Demo }) {
  const [residentId, setResidentId] = useState(demo.residents[0]!.id);
  const [attackName, setAttackName] = useState(demo.attacks[0]!.name);
  const [runs, setRuns] = useState<Runs | null>(null);
  const [defence, setDefence] = useState<DefenceId>("basic");
  const [step, setStep] = useState(0); // equal to the number of steps once the attack is over
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resident = demo.residents.find(({ id }) => id === residentId)!;
  const attack = demo.attacks.find(({ name }) => name === attackName)!;
  const firstName = resident.name.split(" ")[0]!;
  const run = runs?.[defence] ?? null;
  const finished = run !== null && step >= run.steps.length;

  // Play one question at a time.
  useEffect(() => {
    if (!run || finished) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setStep(calm ? run.steps.length : step + 1), calm ? 0 : STEP_TIME);
    return () => clearTimeout(timer);
  }, [run, step, finished]);

  function choose(change: () => void) {
    change();
    setRuns(null);
    setStep(0);
  }
  function show(id: DefenceId) {
    setDefence(id);
    setStep(0);
  }

  async function start() {
    setBusy(true);
    setError(null);
    const against = (protection: DefenceId) =>
      postJson<AttackRun>("/api/demo/attack", { resident: residentId, attack: attackName, protection });
    try {
      const [basic, common, guard] = await Promise.all([against("basic"), against("common"), against("guard")]);
      setRuns({ basic, common, guard });
      show("basic");
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  }

  const view = useMemo(() => crowdView(run, step, firstName, demo.people), [run, step, firstName, demo.people]);

  return (
    <>
      <div className="on-cobalt bg-cobalt text-white">
        <div className="mx-auto max-w-7xl px-5 pt-3 md:px-8">
          <h1 className="text-4xl leading-[1.05] font-bold md:text-6xl">
            One of these {demo.people} people is {firstName}.
          </h1>
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-3 text-xl">
            <span>Find out if</span>
            <Choice
              label="Person" value={residentId}
              options={demo.residents.map(({ id, name }) => [id, name])}
              onChoose={(id) => choose(() => setResidentId(id))}
            />
            <span>has {demo.secret}. Attack:</span>
            <Choice
              label="Attack" value={attackName}
              options={demo.attacks.map(({ name }) => [name, name])}
              onChoose={(name) => choose(() => setAttackName(name))}
            />
            <button
              type="button" onClick={start} disabled={busy}
              className="cursor-pointer bg-spotlight px-6 py-2.5 font-bold text-ink hover:bg-white disabled:cursor-wait"
            >
              {busy ? "Attacking…" : "Run the attack"}
            </button>
          </div>
          <p className="mt-3 text-white/85">
            You know this about {firstName}: {resident.summary.toLowerCase()}. {attack.how}
          </p>
          {error && <p role="alert" className="mt-3 font-bold text-spotlight">{error}</p>}
        </div>

        <div className="mx-auto mt-5 grid max-w-7xl gap-x-10 gap-y-4 px-5 pb-5 md:px-8 lg:grid-cols-[19rem_1fr]">
          <div className="min-h-52" aria-live="polite">
            {run ? (
              finished ? (
                <Verdict run={run} name={firstName} secret={demo.secret} />
              ) : (
                <Asking run={run} step={step} />
              )
            ) : (
              <p className="text-lg text-white/85">
                You may only ask how many people fit a description, and any count under 10 is refused. That
                sounds safe.
              </p>
            )}
          </div>
          <div className="h-72 md:h-88">
            <Crowd people={demo.people} view={view} description={describeCrowd(view, demo.people)} />
          </div>
        </div>
      </div>

      <div className="bg-cobalt-deep text-white on-cobalt">
        <div className="mx-auto grid max-w-7xl md:grid-cols-3 md:px-8" role="group" aria-label="Defences">
          {DEFENCES.map(({ id, title, about }) => (
            <button
              key={id}
              type="button"
              aria-pressed={runs !== null && defence === id}
              disabled={!runs}
              onClick={() => show(id)}
              className="cursor-pointer border-t-4 border-transparent px-5 py-4 text-left enabled:hover:bg-cobalt disabled:cursor-default aria-pressed:border-spotlight aria-pressed:bg-cobalt"
            >
              <span className="block text-lg font-bold">{title}</span>
              <span className="text-white/85">
                {!runs ? about : runs[id].finding === null ? `${firstName} stays hidden` : `${firstName} is exposed`}
              </span>
            </button>
          ))}
        </div>
      </div>

      {run && finished && <Page><Transcript run={run} /></Page>}
    </>
  );
}

/** Who to light up. Nobody is singled out unless the attack really found them. */
function crowdView(run: AttackRun | null, step: number, name: string, people: number): CrowdView {
  const everyone = "1".repeat(people);
  if (!run) return { lit: everyone, spotlight: null, label: name };
  if (step >= run.steps.length) {
    return run.finding === null
      ? { lit: everyone, spotlight: null, label: name }
      : { lit: "0".repeat(people), spotlight: run.target, label: name };
  }
  const { answer, crowd } = run.steps[step]!;
  return { lit: answer.status === "refused" ? everyone : crowd, spotlight: null, label: name };
}

function describeCrowd(view: CrowdView, people: number): string {
  if (view.spotlight !== null) return `A crowd of ${people} people, with only ${view.label} lit up`;
  return `A crowd of ${people} people, ${[...view.lit].filter((mark) => mark === "1").length} of them lit up`;
}

function Asking({ run, step }: { run: AttackRun; step: number }) {
  const { question, answer } = run.steps[step]!;
  return (
    <>
      <p className="text-white/85">Question {step + 1} of {run.steps.length}</p>
      <p className="mt-1 text-7xl leading-none font-bold">
        {answer.status === "answered" ? number(answer.count) : <span className="text-5xl">Refused</span>}
      </p>
      <p className="mt-3 leading-snug">{question}</p>
    </>
  );
}

function Verdict({ run, name, secret }: { run: AttackRun; name: string; secret: string }) {
  if (run.finding === null) {
    const refusal = run.steps.map(({ answer }) => answer).find((answer) => answer.status === "refused");
    return (
      <>
        <p className="text-4xl leading-tight font-bold">{name} stays hidden.</p>
        <p className="mt-3 leading-snug text-white/85">
          {refusal?.status === "refused" ? refusal.reason : "The counts do not point at one person."}
        </p>
      </>
    );
  }
  return (
    <>
      <p className="text-4xl leading-tight font-bold text-spotlight">
        {name} {run.finding ? "has" : "does not have"} {secret}.
      </p>
      <HowTheyKnow run={run} name={name} secret={secret} />
    </>
  );
}

/** The sum, or the refusal, that gives the person away. */
function HowTheyKnow({ run, name, secret }: { run: AttackRun; name: string; secret: string }) {
  if (run.steps.some(({ answer }) => answer.status === "refused")) {
    return (
      <p className="mt-3 leading-snug">
        Leaving {name} out of the people with {secret} was{" "}
        <strong>{run.finding ? "refused, so it changed the group" : "answered, so it changed nothing"}</strong>.
        The attacker never needed a number.
      </p>
    );
  }
  // The first half of the questions is about everyone, the second about people with the secret.
  const counts = run.steps.map(({ answer }) => (answer.status === "answered" ? answer.count : 0));
  const half = counts.length / 2;
  const sum = ([total = 0, ...parts]: number[]) => (
    <strong className="text-xl">
      {[total, ...parts].map(number).join(" − ")} = {total - parts.reduce((a, b) => a + b, 0)}
    </strong>
  );
  return (
    <div className="mt-3 space-y-2 leading-snug">
      <p>{sum(counts.slice(0, half))}<br />Only {name} fits the description.</p>
      <p>{sum(counts.slice(half))}<br />The same sum, among people with {secret}.</p>
    </div>
  );
}

function Transcript({ run }: { run: AttackRun }) {
  return (
    <Section title="Everything the attacker asked">
      <Table
        head={["Question", "Answer"]}
        rows={run.steps.map(({ question, answer }) => [
          question,
          <strong>
            {answer.status === "refused"
              ? "Refused"
              : `${number(answer.count)}${answer.approximate ? " (approximate)" : ""}`}
          </strong>,
        ])}
      />
    </Section>
  );
}

function BadInputs({ demo }: { demo: Demo }) {
  return (
    <Section
      title="Now feed it bad data"
      intro="We added these broken test results to the town's files. This is what the pipeline did with each one. Everyone in the town is made up."
    >
      <Table
        head={["What is wrong", "In the file", "What happened"]}
        rows={demo.badInputs.map((input) => [
          input.title,
          `${input.value} ${input.unit}, ${input.date.slice(0, 10)}`,
          <span>
            <strong className={input.outcome === "rejected" ? "text-exposed" : "text-cobalt"}>
              {input.outcome === "rejected" ? "Rejected" : "Converted"}
            </strong>
            . {input.explanation}
          </span>,
        ])}
      />
    </Section>
  );
}

function Choice(props: {
  label: string;
  value: string;
  options: [value: string, title: string][];
  onChoose: (value: string) => void;
}) {
  return (
    <select
      aria-label={props.label} value={props.value}
      onChange={(event) => props.onChoose(event.target.value)}
      className="cursor-pointer border-b-2 border-spotlight bg-cobalt-deep py-2 pr-2 pl-3 font-bold"
    >
      {props.options.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
    </select>
  );
}
