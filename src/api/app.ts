import express, { type ErrorRequestHandler, type Express } from "express";
import { z } from "zod";

import { ATTACKS } from "../attack/attacks.ts";
import type { Database } from "../database.ts";
import { RESIDENTS, SECRET, type Town } from "../demo/town.ts";
import { checkNames, loadCatalogue } from "../query/catalogue.ts";
import { describe } from "../query/describe.ts";
import { BasicRule, CommonDefence, PrivacyGuard, type Answer } from "../query/guard.ts";
import { parseQuestion, QuestionError, type Question } from "../query/question.ts";

export interface AppOptions {
  research: Database; // the published dataset, never the private one
  town: Town;
  /** Answered first, so a similar question can never make this one approximate. */
  reservedQuestions: unknown[];
  readReports: () => { pipeline: unknown; attack: unknown };
  webFolder?: string;
}

export async function createApp(options: AppOptions): Promise<Express> {
  const catalogue = await loadCatalogue(options.research);
  const guard = new PrivacyGuard(options.research);
  for (const question of options.reservedQuestions) await guard.ask(parseQuestion(question));

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "50kb" }));

  app.get("/api/catalogue", (_request, response) => {
    response.json(catalogue);
  });

  app.post("/api/count", async (request, response) => {
    const question = parseQuestion(request.body);
    checkNames(question, catalogue);
    response.json({ meaning: describe(question, catalogue), answer: await guard.ask(question) });
  });

  app.get("/api/report", (_request, response) => {
    response.json(options.readReports());
  });

  addDemoRoutes(app, options.town, await loadCatalogue(options.town.db));

  if (options.webFolder) app.use(express.static(options.webFolder));
  app.use("/api", (_request, response) => {
    response.status(404).json({ error: "No such address" });
  });
  app.use(handleError);
  return app;
}

const attackRequest = z.strictObject({
  resident: z.string(),
  attack: z.string(),
  protection: z.enum(["basic", "common", "guard"]),
});

/** The Attack Lab. Everything here uses the made-up town, never the research data. */
function addDemoRoutes(
  app: Express, town: Town, catalogue: Awaited<ReturnType<typeof loadCatalogue>>,
): void {
  app.get("/api/demo", (_request, response) => {
    response.json({
      secret: SECRET.name,
      residents: RESIDENTS.map(({ id, name, summary }) => ({ id, name, summary })),
      attacks: ATTACKS.map(({ name, how }) => ({ name, how })),
      badInputs: town.badInputs,
    });
  });

  app.post("/api/demo/attack", async (request, response) => {
    const input = attackRequest.safeParse(request.body);
    const resident = RESIDENTS.find(({ id }) => id === input.data?.resident);
    const attack = ATTACKS.find(({ name }) => name === input.data?.attack);
    if (!input.success || !resident || !attack) {
      response.status(400).json({ error: "Choose a resident, an attack and a protection" });
      return;
    }

    const Defence = { basic: BasicRule, common: CommonDefence, guard: PrivacyGuard }[input.data.protection];
    const api = new Defence(town.db);
    const steps: { question: string; answer: Answer }[] = [];
    const watched = {
      async ask(question: Question): Promise<Answer> {
        const answer = await api.ask(question);
        steps.push({ question: describe(question, catalogue), answer });
        return answer;
      },
    };
    const finding = await attack.run(watched, resident, SECRET.code);
    response.json({ steps, finding, correct: finding === null ? null : finding === resident.hasSecret });
  });
}

const handleError: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof QuestionError) {
    response.status(400).json({ error: error.message });
  } else if (error instanceof SyntaxError) {
    response.status(400).json({ error: "The request is not valid JSON" });
  } else {
    console.error(error); // details stay on the server
    response.status(500).json({ error: "Something went wrong" });
  }
};
