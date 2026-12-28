import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { PageProps } from "../App.tsx";
import { messageOf, postJson, useLoaded, type Answer, type Catalogue, type Reports } from "../api.ts";
import {
  EXAMPLES, isEmpty, newCondition, toQuestion, whatIsMissing, type Condition, type Kind, type QuestionForm, type Rule,
} from "./question-form.ts";
import type { Choice } from "../search.ts";
import { SearchBox } from "../SearchBox.tsx";
import { Loading, number, PrimaryButton, Problem } from "../ui.tsx";
import { PEOPLE, type View } from "../world/world.ts";
import { useView } from "../world/WorldProvider.tsx";

interface Reply {
  meaning: string;
  answer: Answer;
}

const field = "border border-line bg-night px-3 py-2";

export function AskPage({ active }: PageProps) {
  const { data: catalogue, error: loadError } = useLoaded<Catalogue>("/api/catalogue");
  const { data: reports } = useLoaded<Reports>("/api/report");
  const [form, setForm] = useState<QuestionForm>(EXAMPLES[0]!.form);
  const [json, setJson] = useState<string | null>(null); // not null: editing the JSON by hand
  const [reply, setReply] = useState<Reply | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latestAsk = useRef(0);
  const [showTotal, setShowTotal] = useState(false); // asked with nothing chosen

  const patients = reports?.demoPeople ?? reports?.pipeline?.rows.find(({ table }) => table === "patients")?.rows ?? null;
  const patientsPerFigure = patients ? patients / PEOPLE : null;
  const view = useMemo(() => sceneFor(reply?.answer ?? null, patientsPerFigure), [reply, patientsPerFigure]);
  useView(active, view);

  if (loadError) return <Loading>{loadError}</Loading>;
  if (!catalogue) return <Loading>Loading the catalogue…</Loading>;

  /** The question changed, so anything still being counted is out of date. */
  function forgetAnswer() {
    latestAsk.current += 1;
    setBusy(false);
    setReply(null);
    setError(null);
    setShowTotal(false);
  }
  function change(next: QuestionForm) {
    setForm(next);
    setJson(null);
    forgetAnswer();
  }
  function changeCondition(id: number, values: Partial<Condition>) {
    change({ ...form, conditions: form.conditions.map((c) => (c.id === id ? { ...c, ...values } : c)) });
  }

  async function ask() {
    forgetAnswer();
    const thisAsk = latestAsk.current;
    const empty = json === null && isEmpty(form);
    setShowTotal(empty);
    if (empty) return;
    const blankLimit = !editing && sentenceParts(form)?.lab.above.trim() === "";
    const missing = json !== null ? null : blankLimit ? "Type a number after “above”." : whatIsMissing(form);
    if (missing) return setError(missing);
    setBusy(true);
    try {
      const answer = await postJson<Reply>("/api/count", json === null ? toQuestion(form) : JSON.parse(json));
      if (thisAsk === latestAsk.current) setReply(answer);
    } catch (reason) {
      if (thisAsk !== latestAsk.current) return;
      setError(reason instanceof SyntaxError ? "The JSON has a typing mistake in it." : messageOf(reason));
    } finally {
      if (thisAsk === latestAsk.current) setBusy(false);
    }
  }

  return (
    <div className="shade-left min-h-screen">
      <div className="mx-auto max-w-7xl px-5 pt-24 pb-12 md:px-10">
      <div className="over-scene flex flex-wrap items-center gap-x-5 gap-y-2">
        <span>Try one:</span>
        {EXAMPLES.map((example) => (
          <button
            key={example.title}
            type="button"
            onClick={() => change(example.form())}
            className="cursor-pointer border-b border-line pb-0.5 text-quiet transition-colors hover:border-lamp hover:text-moon"
          >
            {example.title}
          </button>
        ))}
      </div>

      {json !== null ? (
        <label className="mt-10 block max-w-3xl">
          <span className="font-display text-3xl font-bold">Question as JSON</span>
          <textarea
            className={`${field} mt-4 block h-80 w-full font-mono text-sm`}
            spellCheck={false}
            value={json}
            onChange={(event) => {
              setJson(event.target.value);
              forgetAnswer();
            }}
          />
        </label>
      ) : editing || !fitsSentence(form) ? (
        <div className="mt-10 bg-night/85 p-5 md:p-7">
          <h1 className="text-4xl font-extrabold">How many patients…</h1>
          <div className="mt-5">
            <Line>
              <span>started taking</span>
              <SearchBox
                label="Starting drug" value={form.startDrug} choices={catalogue.drugs} nothing="(no starting drug)"
                onPick={(startDrug) => change({ ...form, startDrug })} className={`${field} w-72 max-w-full`}
              />
            </Line>
            {form.conditions.map((condition) => (
              <ConditionLine
                key={condition.id}
                condition={condition}
                catalogue={catalogue}
                hasStart={form.startDrug !== ""}
                onChange={(values) => changeCondition(condition.id, values)}
                onRemove={() =>
                  change({ ...form, conditions: form.conditions.filter((c) => c.id !== condition.id) })
                }
              />
            ))}
            <button
              type="button"
              onClick={() => change({ ...form, conditions: [...form.conditions, newCondition()] })}
              className="mt-4 cursor-pointer font-bold text-lamp underline underline-offset-4"
            >
              Add a condition
            </button>
          </div>
        </div>
      ) : (
        <Sentence form={form} catalogue={catalogue} onChange={changeCondition} onDrug={(startDrug) => change({ ...form, startDrug })} />
      )}

      {json === null && !editing && fitsSentence(form) && !reply && (
        <p className="over-scene mt-5 max-w-3xl text-lg text-quiet">
          Change any yellow word. Metformin is a common diabetes drug. HbA1c is a blood test that shows average
          sugar over about three months, and above 5.7% is higher than normal.
        </p>
      )}
      <div className="over-scene mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
        <PrimaryButton onClick={ask} busy={busy}>{busy ? "Counting…" : "Count patients"}</PrimaryButton>
        {json === null && fitsSentence(form) && (
          <TextButton onClick={() => setEditing(!editing)}>
            {editing ? "Back to the sentence" : "Change the conditions"}
          </TextButton>
        )}
        <TextButton onClick={() => setJson(json === null ? JSON.stringify(toQuestion(form), null, 2) : null)}>
          {json === null ? "Write it as JSON" : "Back to the form"}
        </TextButton>
      </div>
      {showTotal && patients !== null && (
        <p role="status" className="over-scene mt-7 max-w-2xl text-xl">
          There are <strong className="text-lamp">{number(patients)} patients</strong> in total. Pick a drug or add a
          condition to narrow it down.
        </p>
      )}
      {error && <Problem>{error}</Problem>}
      {reply && <Result {...reply} patientsPerFigure={patientsPerFigure} />}
      </div>
    </div>
  );
}

/** Light up a share of the crowd that matches the answer. A refusal turns the light off. */
function sceneFor(answer: Answer | null, patientsPerFigure: number | null): View {
  const above: View = {
    camera: [3, 15, 25], lookAt: [1, -3.5, 0], crowd: null, beam: null, tags: "none", exposed: null,
  };
  if (!answer) return above;
  if (answer.status === "refused") return { ...above, crowd: "0".repeat(PEOPLE), beam: null };
  if (!patientsPerFigure) return above;
  const lit = Math.max(1, Math.round(answer.count / patientsPerFigure));
  // 7919 and the crowd size share no factors, so this scatters the figures evenly.
  const crowd = Array.from({ length: PEOPLE }, (_, i) => ((i * 7919) % PEOPLE < lit ? "1" : "0")).join("");
  return { ...above, crowd, beam: null };
}

function Result({ meaning, answer, patientsPerFigure }: Reply & { patientsPerFigure: number | null }) {
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    section.current?.scrollIntoView({ block: "end", behavior: calm ? "auto" : "smooth" });
  }, []);
  return (
    <section ref={section} aria-live="polite" className="over-scene arrive mt-8 max-w-2xl pb-6">
      {answer.status === "answered" ? (
        <>
          <p className="font-display text-[clamp(6rem,16vw,12rem)] leading-[0.8] font-extrabold text-lamp">
            {number(answer.count)}
          </p>
          <p className="mt-4 text-2xl">patients{answer.approximate && ", approximately"}</p>
          {answer.note && <p className="mt-2 text-quiet">{answer.note}</p>}
          {patientsPerFigure && (
            <p className="mt-2 text-quiet">
              Out of {number(Math.round(patientsPerFigure * PEOPLE))}. Each figure in the crowd stands for about{" "}
              {Math.round(patientsPerFigure)} patients.
            </p>
          )}
        </>
      ) : (
        <>
          <p className="font-display text-5xl leading-none font-extrabold">We can’t show this number.</p>
          <p className="mt-4 text-lg">{answer.reason}</p>
          <p className="mt-3 text-lg">A number that small could point to someone, so the light stays off.</p>
        </>
      )}
      <p className="mt-5 border-t border-line pt-4 text-quiet">What we counted: {meaning}</p>
    </section>
  );
}

function TextButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="cursor-pointer underline decoration-line underline-offset-4 hover:decoration-lamp">
      {children}
    </button>
  );
}

/** The common question, written so that it reads aloud. Everything underlined can change. */
function Sentence({ form, catalogue, onChange, onDrug }: {
  form: QuestionForm;
  catalogue: Catalogue;
  onChange: (id: number, values: Partial<Condition>) => void;
  onDrug: (drug: string) => void;
}) {
  const { person, diagnosis, lab } = sentenceParts(form)!;
  return (
    <h1 className="over-scene mt-7 max-w-5xl text-3xl leading-[1.45] font-bold md:text-[2.75rem]">
      How many patients with{" "}
      <span className="whitespace-nowrap">
        <Word label="Diagnosis" value={diagnosis.code} items={catalogue.diagnoses} onPick={(code) => onChange(diagnosis.id, { code })} />,
      </span>
      {" "}aged{" "}
      <NumberWord label="Youngest age" value={person.ageMin} onType={(ageMin) => onChange(person.id, { ageMin })} />
      {" "}or over when they started{" "}
      <span className="whitespace-nowrap">
        <Word label="Drug" value={form.startDrug} items={catalogue.drugs} onPick={onDrug} />,
      </span>
      {" "}had{" "}
      <Word label="Test" value={lab.code} items={catalogue.labs.filter(({ results }) => results.length === 0)} onPick={(code) => onChange(lab.id, { code })} />
      {" "}above{" "}
      <NumberWord label="Limit" value={lab.above} onType={(above) => onChange(lab.id, { above })} />
      {" "}on a later day?
    </h1>
  );
}

/** The three conditions the sentence needs, or null if this question has a different shape. */
function sentenceParts({ startDrug, conditions }: QuestionForm) {
  const [person, diagnosis, lab] = conditions;
  const fits =
    startDrug !== "" && conditions.length === 3 && conditions.every(({ rule }) => rule === "all") &&
    person?.kind === "patient" && person.ageWhen === "ageAtStart" && !person.sex && !person.ageMax &&
    diagnosis?.kind === "diagnosis" && diagnosis.record === "any" && !diagnosis.timing &&
    lab?.kind === "lab" && lab.record === "any" && !lab.below && !lab.is &&
    lab.timing === "after_start" && !lab.withinDays;
  return fits ? { person, diagnosis, lab } : null;
}

const fitsSentence = (form: QuestionForm): boolean => sentenceParts(form) !== null;

const word = "border-b-3 border-lamp bg-transparent text-lamp";

/** A search box exactly as wide as the word it shows. */
function Word({ label, value, items, onPick }: {
  label: string; value: string; items: Choice[]; onPick: (code: string) => void;
}) {
  return (
    <SearchBox
      label={label} value={value} choices={items} onPick={onPick}
      className={`${word} max-w-full min-w-[4ch] cursor-pointer field-sizing-content`}
    />
  );
}

function NumberWord({ label, value, onType }: { label: string; value: string; onType: (value: string) => void }) {
  return (
    <input
      type="text" inputMode="decimal" autoComplete="off" aria-label={label} value={value}
      onChange={(event) => onType(event.target.value)}
      className={`${word} w-[2.2em] text-center`}
    />
  );
}

function Line({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-3 border-t border-line py-4">{children}</div>;
}

interface ConditionProps {
  condition: Condition;
  catalogue: Catalogue;
  hasStart: boolean;
  onChange: (values: Partial<Condition>) => void;
  onRemove: () => void;
}

function ConditionLine({ condition: c, catalogue, hasStart, onChange, onRemove }: ConditionProps) {
  return (
    <Line>
      <Pick
        label="How this condition counts" value={c.rule} onPick={(rule) => onChange({ rule: rule as Rule })}
        options={[["all", "and must match"], ["any", "and at least one of"], ["none", "and must not match"]]}
      />
      <Pick
        label="Kind of condition" value={c.kind}
        onPick={(kind) => onChange({ ...newCondition({ kind: kind as Kind, rule: c.rule }), id: c.id })}
        options={[["diagnosis", "diagnosis"], ["drug", "drug"], ["lab", "test or measurement"], ["patient", "person"]]}
      />
      {c.kind === "patient" ? (
        <PersonFields c={c} hasStart={hasStart} onChange={onChange} />
      ) : (
        <RecordFields c={c} catalogue={catalogue} hasStart={hasStart} onChange={onChange} />
      )}
      <button type="button" onClick={onRemove} className="ml-auto cursor-pointer text-quiet underline">
        Remove
      </button>
    </Line>
  );
}

type FieldProps = { c: Condition; hasStart: boolean; onChange: (values: Partial<Condition>) => void };

function PersonFields({ c, hasStart, onChange }: FieldProps) {
  return (
    <>
      <Pick
        label="Sex" value={c.sex} onPick={(sex) => onChange({ sex: sex as Condition["sex"] })}
        options={[["", "any sex"], ["F", "female"], ["M", "male"]]}
      />
      <span>aged</span>
      <NumberBox label="Youngest age" value={c.ageMin} onType={(ageMin) => onChange({ ageMin })} />
      <span>to</span>
      <NumberBox label="Oldest age" value={c.ageMax} onType={(ageMax) => onChange({ ageMax })} />
      <Pick
        label="When the age is measured" value={c.ageWhen}
        onPick={(ageWhen) => onChange({ ageWhen: ageWhen as Condition["ageWhen"] })}
        options={[
          ["ageAtLastRecord", "at their last record"],
          ...(hasStart || c.ageWhen === "ageAtStart" ? [["ageAtStart", "when they started"] as const] : []),
        ]}
      />
    </>
  );
}

function RecordFields({ c, catalogue, hasStart, onChange }: FieldProps & { catalogue: Catalogue }) {
  const items =
    c.kind === "diagnosis" ? catalogue.diagnoses : c.kind === "drug" ? catalogue.drugs : catalogue.labs;
  const lab = c.kind === "lab" ? catalogue.labs.find(({ code }) => code === c.code) : undefined;
  return (
    <>
      {c.kind !== "drug" && (
        <Pick
          label="Which record" value={c.record}
          onPick={(record) => onChange({ record: record as Condition["record"] })}
          options={[["any", "any"], ["first", "first"], ["latest", "latest"]]}
        />
      )}
      <SearchBox
        label={`Which ${c.kind === "lab" ? "test" : c.kind}`} value={c.code} choices={items} placeholder="Type to search…"
        onPick={(code) => onChange({ code, above: "", below: "", is: "" })} className={`${field} w-80 max-w-full`}
      />
      {lab && lab.results.length > 0 && (
        <Pick
          label="Result" value={c.is} onPick={(is) => onChange({ is })}
          options={[["", "any result"], ...lab.results.map((result) => [result, result] as const)]}
        />
      )}
      {lab && lab.results.length === 0 && (
        <>
          <span>above</span>
          <NumberBox label="Above" value={c.above} onType={(above) => onChange({ above })} />
          <span>below</span>
          <NumberBox label="Below" value={c.below} onType={(below) => onChange({ below })} />
          <span className="text-quiet">{lab.unit}</span>
        </>
      )}
      {(hasStart || c.timing) && (
        <Pick
          label="When, compared with the start" value={c.timing}
          onPick={(timing) => onChange({ timing: timing as Condition["timing"], withinDays: "" })}
          options={[
            ["", "at any time"], ["after_start", "after starting"], ["before_start", "before starting"],
            ["same_day_as_start", "on the starting day"],
          ]}
        />
      )}
      {(c.timing === "after_start" || c.timing === "before_start") && (
        <>
          <span>within</span>
          <NumberBox label="Within days" value={c.withinDays} onType={(withinDays) => onChange({ withinDays })} />
          <span>days</span>
        </>
      )}
    </>
  );
}

function Pick(props: {
  label: string;
  value: string;
  options: readonly (readonly [value: string, title: string])[];
  onPick: (value: string) => void;
}) {
  return (
    <select
      aria-label={props.label}
      className={`${field} max-w-72`}
      value={props.value}
      onChange={(event) => props.onPick(event.target.value)}
    >
      {props.options.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
    </select>
  );
}

function NumberBox(props: { label: string; value: string; onType: (value: string) => void }) {
  return (
    <input
      type="text" inputMode="decimal" autoComplete="off" aria-label={props.label} className={`${field} w-24`}
      value={props.value} onChange={(event) => props.onType(event.target.value)}
    />
  );
}
