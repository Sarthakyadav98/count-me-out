import { useEffect, useState } from "react";

// The server's own types, so the page and the API cannot drift apart.
import type { AttackResult } from "../../src/attack/simulate.ts";
import type { BadInputResult } from "../../src/demo/town.ts";
import type { CleanCount } from "../../src/pipeline/rules.ts";
import type { RuleCount } from "../../src/pipeline/clean.ts";
import type { FileCount } from "../../src/pipeline/ingest.ts";
import type { PublishResult } from "../../src/pipeline/publish.ts";
import type { Answer } from "../../src/query/guard.ts";

export type { AttackResult, Answer, BadInputResult };
export type { Catalogue } from "../../src/query/catalogue.ts";

export interface Demo {
  secret: string;
  people: number;
  residents: { id: string; name: string; summary: string }[];
  attacks: { name: string; how: string }[];
  badInputs: BadInputResult[];
}

export interface AttackRun {
  steps: { question: string; answer: Answer; crowd: string }[];
  target: number; // the target's place in the crowd
  finding: boolean | null;
}

export interface Reports {
  /** Set on the public demo, where every patient is made up. */
  demoPeople: number | null;
  pipeline:
    | (PublishResult & {
        finishedAt: string;
        ingested: FileCount[];
        cleaned: CleanCount[];
        rules: RuleCount[];
      })
    | null;
  attack: AttackResult[] | null;
}

export async function getJson<T>(path: string): Promise<T> {
  return read<T>(await fetch(path));
}

export async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return read<T>(response);
}

async function read<T>(response: Response): Promise<T> {
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "The server could not answer");
  return body;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

/** Load something once, when the page opens. */
export function useLoaded<T>(path: string): { data: T | null; error: string | null } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getJson<T>(path).then(setData, (reason: unknown) => setError(messageOf(reason)));
  }, [path]);
  return { data, error };
}
