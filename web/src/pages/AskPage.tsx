import { useState, type ReactNode } from "react";

import { messageOf, postJson, useLoaded, type Answer, type Catalogue } from "./api.ts";
import {
  EXAMPLES, newCondition, toQuestion, type Condition, type Kind, type QuestionForm, type Rule,
} from "./question-form.ts";
import { Band, number, Page, PrimaryButton, Problem } from "./ui.tsx";

interface Reply {
  meaning: string;
  answer: Answer;
}

const field = "border border-quiet bg-white px-3 py-2";

export function AskPage() {
  const { data: catalogue, error: loadError } = useLoaded<Catalogue>("/api/catalogue");
  const [form, setForm] = useState<QuestionForm>(EXAMPLES[0]!.form);
  const [json, setJson] = useState<string | null>(null); // not null: editing the JSON by hand
  const [reply, setReply] = useState<Reply | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loadError) return <Page><Problem>{loadError}</Problem></Page>;
  if (!catalogue) return <Page><p className="mt-10">Loading the catalogue…</p></Page>;

  function change(next: QuestionForm) {
    setForm(next);
    setJson(null);
    setReply(null);
    setError(null);
  }
  function changeCondition(id: number, values: Partial<Condition>) {
    change({ ...form, conditions: form.conditions.map((c) => (c.id === id ? { ...c, ...values } : c)) });
  }

  async function ask() {
    setBusy(true);
    setError(null);
    setReply(null);
    try {
      setReply(await postJson<Reply>("/api/count", json === null ? toQuestion(form) : JSON.parse(json)));
    } catch (reason) {
      setError(reason instanceof SyntaxError ? "The JSON has a typing mistake in it." : messageOf(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Band title="How many patients…">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1">Start from an example:</span>
          {EXAMPLES.map((example) => (
            <button
              key={example.title}
              type="button"
              onClick={() => change(example.form())}
              className="cursor-pointer border border-white/60 px-3 py-1.5 hover:bg-cobalt-deep"
            >
              {example.title}
            </button>
          ))}
        </div>
      </Band>
      <Page>
      {json === null ? (
        <div className="mt-8">
          <Line>
            <label htmlFor="start">started taking</label>
            <select
              id="start" className={field} value={form.startDrug}
              onChange={(event) => change({ ...form, startDrug: event.target.value })}
            >
              <option value="">(no starting drug)</option>
              {catalogue.drugs.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
            </select>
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
            className="mt-4 cursor-pointer font-bold text-cobalt underline underline-offset-4"
          >
            Add a condition
          </button>
        </div>
      ) : (
        <label className="mt-8 block">
          <span className="font-bold">Question as JSON</span>
          <textarea
            className={`${field} mt-2 block h-80 w-full font-mono text-sm`}
            spellCheck={false}
            value={json}
            onChange={(event) => setJson(event.target.value)}
          />
        </label>
      )}

      <div className="mt-8 flex flex-wrap items-center gap-5">
        <PrimaryButton onClick={ask} busy={busy}>{busy ? "Counting…" : "Count patients"}</PrimaryButton>
        <button
          type="button"
          className="cursor-pointer text-cobalt underline underline-offset-4"
          onClick={() => setJson(json === null ? JSON.stringify(toQuestion(form), null, 2) : null)}
        >
          {json === null ? "Write it as JSON instead" : "Back to the form"}
        </button>
      </div>
      {error && <Problem>{error}</Problem>}
      {reply && <Result {...reply} />}
      </Page>
    </>
  );
}

function Result({ meaning, answer }: Reply) {
  return (
    <section aria-live="polite" className="mt-10 bg-cobalt px-6 py-7 text-white md:px-8">
      {answer.status === "answered" ? (
        <>
          <p className="text-8xl leading-none font-bold">{number(answer.count)}</p>
          <p className="mt-2 text-2xl">patients{answer.approximate && ", approximately"}</p>
          {answer.note && <p className="mt-2 max-w-prose text-white/85">{answer.note}</p>}
        </>
      ) : (
        <>
          <p className="text-4xl font-bold">Not answered, to protect patients</p>
          <p className="mt-2 text-lg">{answer.reason}</p>
        </>
      )}
      <p className="mt-6 border-t border-white/40 pt-4 text-white/85">We understood: {meaning}</p>
    </section>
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
      <Pick
        label={`Which ${c.kind}`} value={c.code}
        onPick={(code) => onChange({ code, above: "", below: "", is: "" })}
        options={[["", "choose…"], ...items.map(({ code, name }) => [code, name] as const)]}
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
      type="number" step="any" aria-label={props.label} className={`${field} w-24`}
      value={props.value} onChange={(event) => props.onType(event.target.value)}
    />
  );
}
