import { useEffect, useMemo, useRef, useState } from "react";

import type { PageProps } from "../App.tsx";
import { messageOf, postJson, useLoaded, type AttackRun, type Demo } from "../api.ts";
import { Loading, number, Problem, Section, Sheet, Table } from "../ui.tsx";
import { FlatCrowd, type CrowdView } from "../world/FlatCrowd.tsx";
import { standingAt, type View } from "../world/world.ts";
import { useView, useWorld } from "../world/WorldProvider.tsx";

const DEFENCES = [
  { id: "basic", title: "Only refusing under 10", about: "The rule in the brief" },
  { id: "common", title: "Also refusing similar questions", about: "The common fix" },
  { id: "guard", title: "Our protection", about: "What we built" },
] as const;

type DefenceId = (typeof DEFENCES)[number]["id"];
type Runs = Record<DefenceId, AttackRun>;

const STEP_TIME = 1500; // long enough to read the count

export function AttackPage({ active }: PageProps) {
  const { data: demo, error } = useLoaded<Demo>("/api/demo");
  if (error) return <Loading>{error}</Loading>;
  if (!demo) return <Loading>Loading the demo town…</Loading>;
  return <Stage demo={demo} active={active} />;
}

function Stage({ demo, active }: { demo: Demo; active: boolean }) {
  const world = useWorld();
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
    if (!active || !run || finished) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setStep(calm ? run.steps.length : step + 1), calm ? 0 : STEP_TIME);
    return () => clearTimeout(timer);
  }, [active, run, step, finished]);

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

  const crowd = useMemo(() => crowdView(run, step, firstName, demo.people), [run, step, firstName, demo.people]);
  const view = useMemo(() => sceneFor(crowd, run, finished), [crowd, run, finished]);
  useView(active, view);

  return (
    <>
      <div className="shade-left flex min-h-screen flex-col">
        <div className="over-scene mx-auto w-full max-w-7xl flex-1 px-5 pt-24 md:px-10">
          <h1 className="text-5xl leading-[0.92] font-extrabold md:text-7xl">
            One of these {demo.people}<br />people is {firstName}.
          </h1>
          <div className="mt-6 flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-3 text-xl">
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
              className="cursor-pointer bg-lamp px-6 py-2.5 font-bold text-night transition-colors [text-shadow:none] hover:bg-moon disabled:cursor-wait"
            >
              {busy ? "Attacking…" : "Run the attack"}
            </button>
          </div>
          <div className="mt-7 min-h-56 max-w-sm" aria-live="polite">
            {error && <Problem>{error}</Problem>}
            {!run ? (
              <p className="text-lg text-quiet">
                You know this about {firstName}: {resident.summary.toLowerCase()}. {attack.how}
              </p>
            ) : finished ? (
              <Verdict run={run} name={firstName} secret={demo.secret} />
            ) : (
              <Asking run={run} step={step} />
            )}
          </div>
          {!world && (
            <div className="h-80 pb-6">
              <FlatCrowd people={demo.people} view={crowd} description={describeCrowd(crowd, demo.people)} />
            </div>
          )}
        </div>

        <div className="border-t border-line bg-night/85">
          <div className="mx-auto grid max-w-7xl md:grid-cols-3 md:px-10" role="group" aria-label="Defences">
            {DEFENCES.map(({ id, title, about }) => (
              <button
                key={id}
                type="button"
                aria-pressed={runs !== null && defence === id}
                disabled={!runs}
                onClick={() => show(id)}
                className="-mt-px cursor-pointer border-t-3 border-transparent px-5 py-4 text-left transition-colors enabled:hover:bg-deep disabled:cursor-default aria-pressed:border-lamp aria-pressed:bg-deep"
              >
                <span className="block text-lg font-bold">{title}</span>
                <span className={runs?.[id].finding != null ? "text-lamp" : "text-quiet"}>
                  {!runs ? about : runs[id].finding === null ? `${firstName} stays hidden` : `${firstName} is exposed`}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {world && finished && crowd.spotlight !== null && active && (
        <NameLabel figure={crowd.spotlight} name={firstName} />
      )}
      <Sheet>
        {run && finished && <Transcript run={run} />}
        <BadInputs demo={demo} />
      </Sheet>
    </>
  );
}

/** The exposed person's name, kept beside their figure as the camera moves. */
function NameLabel({ figure, name }: { figure: number; name: string }) {
  const world = useWorld();
  const label = useRef<HTMLDivElement>(null);
  useEffect(() => world?.follow(label.current!, figure), [world, figure]);
  return (
    <div ref={label} className="pointer-events-none fixed top-0 left-0 -z-1">
      <span className="arrive ml-5 block bg-lamp px-3 py-1 text-xl font-bold text-night">{name}</span>
    </div>
  );
}

/** Turn the state of the attack into something for the camera and the searchlight to do. */
function sceneFor(crowd: CrowdView, run: AttackRun | null, finished: boolean): View {
  const stage: View = {
    camera: [-6, 10.5, 23], lookAt: [-6, 0.6, 0], crowd: null, tags: "none", exposed: null,
    beam: { on: "wander", radius: 2.4 },
  };
  if (!run) return stage;
  if (!finished) return { ...stage, crowd: crowd.lit.includes("0") ? crowd.lit : null, beam: null };
  // The beam lands in the middle of the crowd, never near the target: that would be a clue.
  if (crowd.spotlight === null) return { ...stage, beam: { on: [3, 0], radius: 3.4 } };
  // Found: fly over to them, keeping them to the right of the text.
  const [x, z] = standingAt(crowd.spotlight);
  return {
    ...stage, camera: [x - 4, 6.2, z + 13], lookAt: [x - 3.6, 1.3, z],
    crowd: crowd.lit, exposed: crowd.spotlight, beam: { on: crowd.spotlight, radius: 0.85 },
  };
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
      <p className="text-quiet">Question {step + 1} of {run.steps.length}</p>
      <p className="mt-1 font-display text-8xl leading-none font-extrabold">
        {answer.status === "answered" ? number(answer.count) : <span className="text-6xl">Refused</span>}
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
        <p className="font-display text-4xl leading-none font-bold">{name} stays hidden.</p>
        <p className="mt-3 leading-snug text-quiet">
          {refusal?.status === "refused" ? refusal.reason : "The counts do not point at one person."}
        </p>
      </>
    );
  }
  return (
    <>
      <p className="font-display text-4xl leading-none font-bold text-lamp">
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
      className="cursor-pointer border-b-2 border-lamp bg-night/70 py-2 pr-2 pl-3 font-bold"
    >
      {props.options.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
    </select>
  );
}
