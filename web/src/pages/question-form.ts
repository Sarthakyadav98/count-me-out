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

// The same limits as the API, in src/query/question.ts.
const MAX_CONDITIONS = 20;
const MAX_DAYS = 36500;

/** Nothing chosen yet. The API refuses this, because from a program it is probably a mistake. */
export const isEmpty = (form: QuestionForm): boolean => !form.startDrug && form.conditions.length === 0;

/** What still needs filling in, in words that match the form. Null when it is ready.
 *  This is only to help: the API checks every question again. */
export function whatIsMissing({ startDrug, conditions }: QuestionForm): string | null {
  if (conditions.length > MAX_CONDITIONS) return `A question can have at most ${MAX_CONDITIONS} conditions.`;
  for (const c of conditions) {
    if (!startDrug && (c.timing || (c.kind === "patient" && c.ageWhen === "ageAtStart" && (c.ageMin || c.ageMax)))) {
      return "One condition depends on when a drug was started. Pick that drug on the first line, or remove the condition.";
    }
    if (c.kind === "patient") {
      if (!c.sex && !c.ageMin && !c.ageMax) return "Choose a sex or an age for the person, or remove that condition.";
      if (![c.ageMin, c.ageMax].every(isAge)) return "Ages need to be whole numbers from 0 to 90.";
      if (c.ageMax && Number(c.ageMax) === 90) {
        return "Everyone aged 90 or over is stored as 90, to protect them. Leave the oldest age blank, or use 89 or less.";
      }
      if (c.ageMin && c.ageMax && Number(c.ageMin) > Number(c.ageMax)) return "The youngest age is above the oldest age.";
    } else if (!c.code) {
      const name = c.kind === "lab" ? "test" : c.kind;
      return `One condition is not finished. Pick a ${name}, or remove that condition.`;
    }
    const notNumber = [c.above, c.below].find((text) => text.trim() && !Number.isFinite(Number(text)));
    if (notNumber) return `“${notNumber}” is not a number. Use a dot for decimals, such as 5.7.`;
    if (c.above.trim() && c.below.trim() && Number(c.above) >= Number(c.below)) {
      return "Nothing can be above and below those limits at once. “Above” needs to be the smaller number.";
    }
    const days = Number(c.withinDays);
    if (c.withinDays && !(Number.isInteger(days) && days >= 1 && days <= MAX_DAYS)) {
      return `The number of days needs to be a whole number from 1 to ${MAX_DAYS}.`;
    }
  }
  return null;
}

const isAge = (text: string): boolean =>
  text === "" || (Number.isInteger(Number(text)) && Number(text) >= 0 && Number(text) <= 90);

export function toQuestion(form: QuestionForm): object {
  const blocks = (rule: Rule) => form.conditions.filter((c) => c.rule === rule).map(toBlock);
  // Only a drug was picked: count everyone who ever took it.
  if (form.startDrug && form.conditions.length === 0) return { all: [{ drug: form.startDrug }] };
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
