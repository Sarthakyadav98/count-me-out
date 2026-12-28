import type { Catalogue, CatalogueItem } from "./catalogue.ts";
import {
  isGroup, type Block, type Group, type PatientBlock, type Question, type RecordBlock,
} from "./question.ts";

/**
 * Say a question back in plain English. The researcher sees how we understood it,
 * so a mistake in the question shows up before anyone trusts the number.
 */
export function describe(question: Question, catalogue: Catalogue): string {
  const words = new Wording(catalogue);
  const conditions = words.group(question);
  if (!question.start) return `Patients who ${conditions}.`;
  return `Patients who ${words.start(question.start)}, and who ${conditions}.`;
}

class Wording {
  constructor(private readonly catalogue: Catalogue) {}

  group({ all = [], any = [], none = [] }: Group): string {
    return inAList([
      ...all.map((block) => this.block(block)),
      ...(any.length > 0 ? [any.map((block) => this.block(block)).join(" or ")] : []),
      ...none.map((block) => this.not(block)),
    ]);
  }

  start(event: NonNullable<Question["start"]>): string {
    const which = event.record === "latest" ? "latest" : "first";
    if ("drug" in event) return which === "first" ? `started ${event.drug}` : `last took ${event.drug}`;
    return `had their ${which} ${this.nameOf(event)} (the start)`;
  }

  private block(block: Block): string {
    if (isGroup(block)) return `(${this.group(block)})`;
    return "patient" in block ? this.patient(block.patient) : this.record(block);
  }

  private not(block: Block): string {
    if (!isGroup(block) && !("patient" in block) && isPlain(block)) {
      if ("diagnosis" in block) return `do not have ${this.nameOf(block)}`;
      if ("drug" in block) return `never took ${block.drug}`;
    }
    return `do not match this: ${this.block(block)}`;
  }

  private patient(patient: PatientBlock["patient"]): string {
    const parts: string[] = [];
    if (patient.sex) parts.push(`are ${patient.sex === "F" ? "female" : "male"}`);
    if (patient.race) parts.push(`are ${patient.race}`);
    if (patient.ethnicity) parts.push(`are ${patient.ethnicity}`);
    if (patient.alive !== undefined) parts.push(patient.alive ? "are alive" : "have died");
    if (patient.ageAtStart) parts.push(`were ${range(patient.ageAtStart)} at that time`);
    if (patient.ageAtLastRecord) parts.push(`were ${range(patient.ageAtLastRecord)} at their last record`);
    return parts.join(" and ");
  }

  private record(block: RecordBlock): string {
    const which = block.record === "any" ? "" : `, on their ${block.record} record,`;
    let text =
      "diagnosis" in block ? `have${which} ${this.nameOf(block)}`
      : "drug" in block ? `took${which} ${block.drug}`
      : `had${which} ${this.nameOf(block)}`;
    if ("lab" in block) {
      if (block.above !== undefined) text += ` above ${block.above}`;
      if (block.below !== undefined) text += `${block.above !== undefined ? " and" : ""} below ${block.below}`;
      if (block.is !== undefined) text += ` = "${block.is}"`;
    }
    if (block.atLeast > 1) text += ` on at least ${block.atLeast} days`;
    if (block.ageAtRecord) text += ` when ${range(block.ageAtRecord)}`;
    if (block.timing === "same_day_as_start") text += " on that same day";
    else if (block.timing) {
      const side = block.timing === "after_start" ? "after" : "before";
      text += block.withinDays ? ` within ${block.withinDays} days ${side} that` : ` on a day ${side} that`;
    }
    return text;
  }

  private nameOf(block: { diagnosis: string } | { drug: string } | { lab: string }): string {
    if ("diagnosis" in block) return this.look(this.catalogue.diagnoses, block.diagnosis);
    if ("drug" in block) return block.drug;
    return this.look(this.catalogue.labs, block.lab);
  }

  private look(items: CatalogueItem[], code: string): string {
    return items.find((item) => item.code === code)?.name ?? code;
  }
}

/** A diagnosis or drug with no extra options, which can be said as "never" or "do not". */
function isPlain(block: RecordBlock): boolean {
  return block.record === "any" && block.atLeast === 1 && !block.timing && !block.ageAtRecord;
}

function inAList(parts: string[]): string {
  if (parts.length < 3) return parts.join(" and ");
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

function range({ min, max }: { min?: number | undefined; max?: number | undefined }): string {
  if (min === 0 && max === undefined) return "any age";
  if (min !== undefined && max !== undefined) return min === max ? `${min}` : `${min} to ${max}`;
  return min !== undefined ? `${min} or over` : `${max} or under`;
}
