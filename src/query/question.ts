import { z } from "zod";

/**
 * What a researcher may ask, as JSON. For example, the hackathon question:
 *
 *   {
 *     "start": { "drug": "metformin", "record": "first" },
 *     "all": [
 *       { "patient": { "ageAtStart": { "min": 18 } } },
 *       { "diagnosis": "44054006" },
 *       { "lab": "4548-4", "above": 5.7, "timing": "after_start" }
 *     ]
 *   }
 *
 * Unknown fields are errors. Ignoring one would answer a different question from
 * the one that was asked, without saying so.
 */

const MAX_BLOCKS = 20;
const MAX_DEPTH = 4;

// Ages of 90 and over are stored as 90, so a limit above that cannot be answered.
const ageRange = z
  .strictObject({ min: z.int().min(0).max(90).optional(), max: z.int().min(0).max(89).optional() })
  .refine((age) => age.min !== undefined || age.max !== undefined, "needs min or max")
  .refine((age) => (age.min ?? 0) <= (age.max ?? 90), "min is greater than max");

const code = z.string().trim().min(1).max(200);

const patientBlock = z.strictObject({
  patient: z
    .strictObject({
      sex: z.enum(["F", "M"]).optional(),
      race: code.optional(),
      ethnicity: code.optional(),
      alive: z.boolean().optional(),
      ageAtStart: ageRange.optional(),
      ageAtLastRecord: ageRange.optional(),
    })
    .refine((patient) => Object.keys(patient).length > 0, "needs at least one condition"),
});

/** Options shared by diagnosis, drug and lab blocks. */
const recordOptions = {
  record: z.enum(["any", "first", "latest"]).default("any"),
  atLeast: z.int().min(1).max(1000).default(1), // on this many different days
  timing: z.enum(["before_start", "same_day_as_start", "after_start"]).optional(),
  withinDays: z.int().min(1).max(36500).optional(),
  ageAtRecord: ageRange.optional(),
};

const diagnosisBlock = z.strictObject({ diagnosis: code, ...recordOptions });
const drugBlock = z.strictObject({ drug: code, ...recordOptions });
const labBlock = z.strictObject({
  lab: code,
  above: z.number().optional(), // greater than, not equal
  below: z.number().optional(), // less than, not equal
  is: code.optional(), // for tests with a text result
  ...recordOptions,
});

const startEvent = z.union([
  z.strictObject({ diagnosis: code, record: z.enum(["first", "latest"]).default("first") }),
  z.strictObject({ drug: code, record: z.enum(["first", "latest"]).default("first") }),
  z.strictObject({ lab: code, record: z.enum(["first", "latest"]).default("first") }),
]);

export type StartEvent = z.infer<typeof startEvent>;
export type PatientBlock = z.infer<typeof patientBlock>;
export type RecordBlock =
  | z.infer<typeof diagnosisBlock>
  | z.infer<typeof drugBlock>
  | z.infer<typeof labBlock>;
export interface Group {
  all?: Block[];
  any?: Block[];
  none?: Block[];
}
export type Block = PatientBlock | RecordBlock | Group;
export interface Question extends Group {
  start?: StartEvent;
}

/** The question cannot be answered as written. The message is safe to show. */
export class QuestionError extends Error {}

/** Check untrusted JSON and return a question the SQL builder can rely on. */
export function parseQuestion(input: unknown): Question {
  const { start, ...group } = objectOrFail(input, "question");
  const question: Question = parseGroup(group, "question", 1);
  if (start !== undefined) question.start = parseWith(startEvent, start, "start");

  const blocks = [...allBlocks(question)];
  if (blocks.length > MAX_BLOCKS) fail("question", `can have at most ${MAX_BLOCKS} blocks`);
  if (!question.start && blocks.some(needsStart)) {
    fail("question", 'uses "timing" or "ageAtStart", so it needs a "start" event');
  }
  return question;
}

function parseGroup(input: unknown, path: string, depth: number): Group {
  if (depth > MAX_DEPTH) fail(path, `groups can be nested at most ${MAX_DEPTH} deep`);
  const fields = objectOrFail(input, path);
  const group: Group = {};
  for (const [key, value] of Object.entries(fields)) {
    if (key !== "all" && key !== "any" && key !== "none") fail(path, unsupported([key]));
    if (!Array.isArray(value) || value.length === 0) fail(`${path}.${key}`, "needs a list of blocks");
    group[key] = value.map((block, i) => parseBlock(block, `${path}.${key}[${i}]`, depth + 1));
  }
  if (Object.keys(group).length === 0) fail(path, 'needs at least one of "all", "any" or "none"');
  return group;
}

function parseBlock(input: unknown, path: string, depth: number): Block {
  const fields = objectOrFail(input, path);
  if ("patient" in fields) return parseWith(patientBlock, fields, path);
  if ("diagnosis" in fields) return checkOptions(parseWith(diagnosisBlock, fields, path), path);
  if ("drug" in fields) return checkOptions(parseWith(drugBlock, fields, path), path);
  if ("lab" in fields) return checkOptions(parseWith(labBlock, fields, path), path);
  return parseGroup(fields, path, depth);
}

/** Combinations that look valid field by field, but have no clear meaning together. */
function checkOptions<T extends RecordBlock>(block: T, path: string): T {
  if (block.withinDays && block.timing !== "before_start" && block.timing !== "after_start") {
    fail(path, '"withinDays" needs "timing" to be before_start or after_start');
  }
  if (block.record !== "any" && block.atLeast > 1) {
    fail(path, `"atLeast" cannot be used with only the ${block.record} record`);
  }
  if ("lab" in block && block.is && (block.above !== undefined || block.below !== undefined)) {
    fail(path, '"is" is for text results and cannot be used with "above" or "below"');
  }
  return block;
}

/** Every patient, diagnosis, drug and lab block, however deeply nested. */
export function* allBlocks(group: Group): Generator<PatientBlock | RecordBlock> {
  for (const block of [...(group.all ?? []), ...(group.any ?? []), ...(group.none ?? [])]) {
    if (isGroup(block)) yield* allBlocks(block);
    else yield block;
  }
}

export function isGroup(block: Block): block is Group {
  return "all" in block || "any" in block || "none" in block;
}

function needsStart(block: PatientBlock | RecordBlock): boolean {
  return "patient" in block ? block.patient.ageAtStart !== undefined : block.timing !== undefined;
}

// --- Error messages ---

function parseWith<T>(schema: z.ZodType<T>, input: unknown, path: string): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  if (issue?.code === "unrecognized_keys") {
    return fail([path, ...issue.path].join("."), unsupported(issue.keys));
  }
  return fail([path, ...(issue?.path ?? [])].join("."), issue?.message ?? "is not valid");
}

function unsupported(keys: string[]): string {
  const names = keys.map((key) => `"${key}"`).join(", ");
  return keys.some((key) => /year|date|month/i.test(key))
    ? `${names} is not supported: calendar dates are shifted for privacy, so any answer would be wrong`
    : `${names} is not supported`;
}

function objectOrFail(input: unknown, path: string): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return fail(path, "must be an object");
  }
  return input as Record<string, unknown>;
}

function fail(path: string, problem: string): never {
  throw new QuestionError(`${path}: ${problem}`);
}
