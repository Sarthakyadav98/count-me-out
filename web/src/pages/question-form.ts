/** The question builder's form, and how it becomes the JSON the API accepts. */

export type Kind = "diagnosis" | "drug" | "lab" | "patient";
export type Rule = "all" | "any" | "none";

export interface Condition {
  id: number;
  rule: Rule;
  kind: Kind;
  code: string; // diagnosis, drug or lab
  record: "any" | "first" | "latest";
  above: string;
  below: string;
  is: string;
  timing: "" | "before_start" | "same_day_as_start" | "after_start";
  withinDays: string;
  sex: "" | "F" | "M";
  ageWhen: "ageAtLastRecord" | "ageAtStart";
  ageMin: string;
  ageMax: string;
}

export interface QuestionForm {
  startDrug: string;
  conditions: Condition[];
}

let nextId = 1;
export function newCondition(values: Partial<Condition> = {}): Condition {
  return {
    id: nextId++, rule: "all", kind: "diagnosis", code: "", record: "any", above: "", below: "", is: "",
    timing: "", withinDays: "", sex: "", ageWhen: "ageAtLastRecord", ageMin: "", ageMax: "", ...values,
  };
}

export const EXAMPLES: { title: string; form: () => QuestionForm }[] = [
  {
    title: "The hackathon question",
    form: () => ({
      startDrug: "metformin",
      conditions: [
        newCondition({ kind: "patient", ageWhen: "ageAtStart", ageMin: "18" }),
        newCondition({ code: "44054006" }),
        newCondition({ kind: "lab", code: "4548-4", above: "5.7", timing: "after_start" }),
      ],
    }),
  },
  {
    title: "Women over 60 with hypertension",
    form: () => ({
      startDrug: "",
      conditions: [
        newCondition({ kind: "patient", sex: "F", ageMin: "61" }),
        newCondition({ code: "59621000" }),
      ],
    }),
  },
  {
    title: "Diabetes, but never took metformin",
    form: () => ({
      startDrug: "",
      conditions: [
        newCondition({ code: "44054006" }),
        newCondition({ rule: "none", kind: "drug", code: "metformin" }),
      ],
    }),
  },
  {
    title: "Insulin within a year of metformin",
    form: () => ({
      startDrug: "metformin",
      conditions: [
        newCondition({ kind: "drug", code: "insulin regular", timing: "after_start", withinDays: "365" }),
      ],
    }),
  },
];

export function toQuestion(form: QuestionForm): object {
  const blocks = (rule: Rule) => form.conditions.filter((c) => c.rule === rule).map(toBlock);
  const question: Record<string, unknown> = {};
  if (form.startDrug) question["start"] = { drug: form.startDrug, record: "first" };
  for (const rule of ["all", "any", "none"] as const) {
    const list = blocks(rule);
    if (list.length > 0) question[rule] = list;
  }
  return question;
}

function toBlock(c: Condition): object {
  if (c.kind === "patient") {
    const age = withoutBlanks({ min: toNumber(c.ageMin), max: toNumber(c.ageMax) });
    return {
      patient: withoutBlanks({
        sex: c.sex || undefined,
        [c.ageWhen]: Object.keys(age).length > 0 ? age : undefined,
      }),
    };
  }
  return withoutBlanks({
    [c.kind]: c.code,
    record: c.record === "any" ? undefined : c.record,
    above: c.kind === "lab" ? toNumber(c.above) : undefined,
    below: c.kind === "lab" ? toNumber(c.below) : undefined,
    is: c.kind === "lab" && c.is ? c.is : undefined,
    timing: c.timing || undefined,
    withinDays: toNumber(c.withinDays),
  });
}

const toNumber = (text: string): number | undefined => (text.trim() === "" ? undefined : Number(text));

function withoutBlanks(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}
