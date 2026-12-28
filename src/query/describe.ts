import type { Catalogue, CatalogueItem } from "./catalogue.ts";
import {
  isGroup, type Block, type Group, type PatientBlock, type Question, type RecordBlock,
  type StartEvent,
} from "./question.ts";

/**
 * Say a question back in plain English. The researcher sees how we understood it,
 * so a mistake in the question shows up before anyone trusts the number.
 */
export function describe(question: Question, catalogue: Catalogue): string {
  const words = new Wording(catalogue);
  const start = question.start ? ` who had ${words.start(question.start)} (the start)` : "";
  return `Patients${start}${start ? ", and" : ""} ${words.group(question)}`;
}

class Wording {
  constructor(private readonly catalogue: Catalogue) {}

  group({ all, any, none }: Group): string {
    const list = (blocks: Block[], joiner: string): string =>
      blocks.map((block) => this.block(block)).join(joiner);
    const parts: string[] = [];
    if (all) parts.push(list(all, " and "));
    if (any) parts.push(any.length === 1 ? list(any, "") : `(${list(any, " or ")})`);
    if (none) {
      const [only] = none;
      const text = none.length === 1 && only && isGroup(only) ? this.group(only) : list(none, " or ");
      parts.push(`not (${text})`);
    }
    return parts.join(" and ");
  }

  start(event: StartEvent): string {
    return `their ${event.record} ${this.thing(event)}`;
  }

  private block(block: Block): string {
    if (isGroup(block)) return `(${this.group(block)})`;
    return "patient" in block ? this.patient(block.patient) : this.record(block);
  }

  private patient(patient: PatientBlock["patient"]): string {
    const parts: string[] = [];
    if (patient.sex) parts.push(patient.sex === "F" ? "female" : "male");
    if (patient.race) parts.push(`race ${patient.race}`);
    if (patient.ethnicity) parts.push(patient.ethnicity);
    if (patient.alive !== undefined) parts.push(patient.alive ? "alive" : "died");
    if (patient.ageAtStart) parts.push(`${range(patient.ageAtStart)} at the start`);
    if (patient.ageAtLastRecord) parts.push(`${range(patient.ageAtLastRecord)} at their last record`);
    return parts.join(", ");
  }

  private record(block: RecordBlock): string {
    let text = `with ${block.record === "any" ? "" : `their ${block.record} `}${this.thing(block)}`;
    if ("lab" in block) {
      if (block.above !== undefined) text += ` above ${block.above}`;
      if (block.below !== undefined) text += `${block.above !== undefined ? " and" : ""} below ${block.below}`;
      if (block.is !== undefined) text += ` = "${block.is}"`;
    }
    if (block.atLeast > 1) text += ` on at least ${block.atLeast} days`;
    if (block.ageAtRecord) text += ` when ${range(block.ageAtRecord)}`;
    if (block.timing === "same_day_as_start") text += " on the day of the start";
    else if (block.timing) {
      const side = block.timing === "after_start" ? "after" : "before";
      text += block.withinDays ? ` within ${block.withinDays} days ${side} the start` : ` ${side} the start`;
    }
    return text;
  }

  private thing(block: StartEvent | RecordBlock): string {
    if ("diagnosis" in block) return this.name(this.catalogue.diagnoses, block.diagnosis);
    if ("drug" in block) return `${block.drug} prescription`;
    return this.name(this.catalogue.labs, block.lab);
  }

  private name(items: CatalogueItem[], code: string): string {
    return items.find((item) => item.code === code)?.name ?? code;
  }
}

function range({ min, max }: { min?: number | undefined; max?: number | undefined }): string {
  if (min === 0 && max === undefined) return "of any age";
  if (min !== undefined && max !== undefined) return min === max ? `aged ${min}` : `aged ${min} to ${max}`;
  return min !== undefined ? `aged ${min} or over` : `aged ${max} or under`;
}
