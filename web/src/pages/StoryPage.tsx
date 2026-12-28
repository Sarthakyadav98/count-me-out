import { useEffect, useState, type ReactNode } from "react";

import { Link, type PageProps } from "../App.tsx";
import { postJson, useLoaded, type Answer, type Reports } from "../api.ts";
import { number } from "../ui.tsx";
import { PEOPLE, standingAt, type View } from "../world/world.ts";
import { useWorld } from "../world/WorldProvider.tsx";
import { EXAMPLES, toQuestion } from "./question-form.ts";

/** Pick a steady, scattered set of figures. */
const crowdWhere = (mark: (i: number) => string): string =>
  Array.from({ length: PEOPLE }, (_, i) => mark(i)).join("");

const TARGET = 395; // stands clear of the text, near the front
const [targetX, targetZ] = standingAt(TARGET);
const near = (i: number, radius: number): boolean => {
  const [x, z] = standingAt(i);
  return Math.hypot(x - targetX, z - targetZ) < radius;
};
const scattered = Array.from({ length: PEOPLE }, (_, i) => i).sort((a, b) => ((a * 7919) % 604) - ((b * 7919) % 604));
const matching = new Set(scattered.slice(0, 66));

const base: View = { camera: [0, 2.4, 19], lookAt: [0, 1.6, 0], crowd: null, beam: null, tags: "none", exposed: null };

const SCENES: View[] = [
  { ...base, camera: [0, 3.1, 19.5], lookAt: [0, 3.7, 0], beam: { on: "wander", radius: 2.6 }, tags: "worn" },
  { ...base, camera: [-9, 6.5, 19], lookAt: [-3, 0.6, 0], crowd: crowdWhere((i) => (i % 23 === 5 ? "x" : "-")), tags: "worn" },
  { ...base, camera: [6, 2.6, 16], lookAt: [-2, 3.2, 0], tags: "gone" },
  { ...base, camera: [4, 12, 23], lookAt: [-6, 0, 0], crowd: crowdWhere((i) => (matching.has(i) ? "1" : "0")) },
  {
    ...base, camera: [targetX - 3, 3.8, targetZ + 10], lookAt: [targetX - 2.6, 1.7, targetZ],
    crowd: crowdWhere(() => "0"), beam: { on: TARGET, radius: 0.75 }, exposed: TARGET,
  },
  {
    ...base, camera: [targetX - 5, 9, targetZ + 16], lookAt: [targetX - 4, 0.6, targetZ],
    crowd: crowdWhere((i) => (near(i, 2.9) ? "1" : "0")), beam: { on: [targetX, targetZ], radius: 3.1 },
  },
];

export function StoryPage({ active }: PageProps) {
  const world = useWorld();
  const { data } = useLoaded<Reports>("/api/report");
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    postJson<{ answer: Answer }>("/api/count", toQuestion(EXAMPLES[0]!.form()))
      .then((reply) => setAnswer(reply.answer), () => setAnswer(null)); // the story works without it
  }, []);

  // Scrolling moves the camera between scenes. The crowd changes as each scene takes over.
  useEffect(() => {
    if (!active || !world) return;
    function show() {
      const progress = Math.max(0, Math.min(scrollY / innerHeight, SCENES.length - 1));
      const from = Math.floor(progress);
      const to = Math.min(from + 1, SCENES.length - 1);
      const share = smooth(progress - from);
      const [a, b] = [SCENES[from]!, SCENES[to]!];
      const blend = (key: "camera" | "lookAt") =>
        a[key].map((value, axis) => value + (b[key][axis]! - value) * share) as View["camera"];
      world!.show({ ...(progress - from < 0.5 ? a : b), camera: blend("camera"), lookAt: blend("lookAt") });
    }
    show();
    addEventListener("scroll", show, { passive: true });
    addEventListener("resize", show);
    return () => {
      removeEventListener("scroll", show);
      removeEventListener("resize", show);
    };
  }, [active, world]);

  const pipeline = data?.pipeline;
  const rowsIn = pipeline?.ingested.reduce((sum, file) => sum + file.inFile, 0);
  const subtract = data?.attack?.find(({ attack }) => attack === "Subtract");

  return (
    <div>
      <section className="over-scene flex min-h-screen flex-col items-center px-5 pt-[17vh] text-center">
        <h1 className="text-[clamp(3.5rem,12vw,10.5rem)] leading-[0.86] font-extrabold">Count Me Out</h1>
        <p className="mt-6 max-w-xl text-xl md:text-2xl">
          Hospital records can answer questions that help everyone. This tool gives researchers the answers, and
          never the people.
        </p>
        <p className="mt-auto pb-8 text-quiet">Scroll to see how it works</p>
      </section>

      <Scene title="Every record is checked.">
        {rowsIn ? `${number(rowsIn)} rows of patient records come in. ` : ""}Impossible dates, wrong units and
        repeated rows are fixed or pulled out. Each one is written down with a reason.
        <Details to="/proof#records">See every rule and how many rows it touched</Details>
      </Scene>
      <Scene title="Then the names come off." right>
        Names, addresses and ID numbers are taken out, and each person gets one made-up ID. Their dates all move by
        the same secret number of days, so the time between two events is still right.
        <Details to="/proof#names">See one record before and after</Details>
      </Scene>
      <Scene title="Researchers only get a number.">
        For example: how many adults with diabetes still had high blood sugar after starting metformin, a common
        diabetes drug?
        {answer?.status === "answered" && (
          <strong className="mt-2 block font-display text-8xl leading-none text-lamp">{number(answer.count)}</strong>
        )}
        <span className="mt-2 block">No names. No list. Just how many.</span>
        <More to="/ask">Ask your own question</More>
      </Scene>
      <Scene title="But numbers can still find you." accent>
        Count everyone with diabetes. Count them again, leaving out Maya. If the number drops by one, you know
        she has it.
        {subtract && (
          <> We tried this on {subtract.targets} patients. It worked on {subtract.basicRule.exposed}.</>
        )}
        <More to="/attack">Try the attack yourself</More>
      </Scene>
      <Scene title="So our light never lands on fewer than ten.">
        If a question describes so few people that it points at someone, we refuse it. We refuse it whether or not
        they have the illness, so the refusal gives nothing away either.
        <More to="/proof">See the proof</More>
      </Scene>
    </div>
  );
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

function Scene(props: { title: string; right?: boolean; accent?: boolean; children: ReactNode }) {
  return (
    <section className={`flex min-h-screen items-center ${props.right ? "shade-right" : "shade-left"}`}>
      <div className="mx-auto w-full max-w-7xl px-5 md:px-10">
        <div className={`over-scene max-w-lg ${props.right ? "ml-auto" : ""}`}>
          <h2 className={`text-5xl leading-[0.95] font-extrabold md:text-7xl ${props.accent ? "text-lamp" : ""}`}>
            {props.title}
          </h2>
          <div className="mt-6 text-lg leading-relaxed md:text-xl">{props.children}</div>
        </div>
      </div>
    </section>
  );
}

/** A quieter link, for people who want to know how something works. */
function Details({ to, children }: { to: string; children: ReactNode }) {
  return (
    <p className="mt-5">
      <Link to={to} className="border-b-2 border-lamp pb-0.5 font-bold transition-colors hover:text-lamp">
        {children}
      </Link>
    </p>
  );
}

function More({ to, children }: { to: string; children: ReactNode }) {
  return (
    <p className="mt-7">
      <Link to={to} className="inline-block bg-lamp px-6 py-3 font-bold text-night transition-colors hover:bg-moon [text-shadow:none]">
        {children}
      </Link>
    </p>
  );
}
