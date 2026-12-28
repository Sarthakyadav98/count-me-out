import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, expect, test } from "vitest";

import { createApp } from "../src/api/app.ts";
import { ATTACKS } from "../src/attack/attacks.ts";
import { buildTown, RESIDENTS } from "../src/demo/town.ts";

const diabetes = { all: [{ diagnosis: "44054006" }] };
let server: Server;
let base: string;
beforeAll(async () => {
  const town = await buildTown();
  const app = await createApp({
    research: town.db, town, reservedQuestions: [diabetes],
    readReports: () => ({ pipeline: null, attack: null, demoPeople: null }),
  });
  server = app.listen(0);
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
}, 30_000);
afterAll(() => server.close());

async function post(path: string, body: unknown) {
  const response = await fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test("a question gets a count and is said back in words", async () => {
  const { status, body } = await post("/api/count", diabetes);
  expect(status).toBe(200);
  expect(body.meaning).toBe("Patients who have Diabetes.");
  expect(body.answer).toMatchObject({ status: "answered", approximate: false });
});

test("a reserved question stays exact after a nearly identical one", async () => {
  await post("/api/count", { all: [{ drug: "metformin" }] }); // the same people
  expect((await post("/api/count", diabetes)).body.answer.approximate).toBe(false);
});

test.each([
  ["broken JSON", "{", /not valid JSON/],
  ["an unsupported field", { all: [{ drug: "metformin", dose: 5 }] }, /"dose" is not supported/],
  ["a misspelled drug", { all: [{ drug: "metfromin" }] }, /not in the catalogue/],
])("%s is refused with a reason", async (_name, question, message) => {
  const { status, body } = await post("/api/count", question);
  expect(status).toBe(400);
  expect(body.error).toMatch(message);
});

test("a question that is too long is refused, not a server error", async () => {
  expect((await post("/api/count", { all: [{ drug: "x".repeat(60_000) }] })).status).toBe(413);
});

test("every bad input in the demo is caught or converted", async () => {
  const demo = await (await fetch(`${base}/api/demo`)).json();
  expect(demo.badInputs.map((input: { rule: string }) => input.rule)).toEqual([
    "unexpected_unit", "implausible_value", "invalid_date", "future_date", "before_birth",
    "unknown_patient", "value_not_a_number", "unit_converted",
  ]);
  expect(JSON.stringify(demo)).not.toContain("hasSecret");
});

test.each(RESIDENTS.map((resident) => [resident.name, resident] as const))(
  "the demo exposes %s with a weaker defence, and not with the guard",
  async (_name, resident) => {
    for (const attack of ATTACKS) {
      const request = { resident: resident.id, attack: attack.name };
      const protection = attack.name === "Read the refusals" ? "common" : "basic";
      const weaker = await post("/api/demo/attack", { ...request, protection });
      expect(weaker.body).toMatchObject({ finding: resident.hasSecret, correct: true });
      const guarded = await post("/api/demo/attack", { ...request, protection: "guard" });
      expect(guarded.body.finding).toBeNull();
    }
  },
);
