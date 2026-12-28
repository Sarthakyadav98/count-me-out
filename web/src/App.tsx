import { useEffect, useState, type ComponentType, type MouseEvent, type ReactNode } from "react";

import { useLoaded, type Reports } from "./api.ts";
import { Logo } from "./Logo.tsx";
import { AskPage } from "./pages/AskPage.tsx";
import { AttackPage } from "./pages/AttackPage.tsx";
import { ProofPage } from "./pages/ProofPage.tsx";
import { StoryPage } from "./pages/StoryPage.tsx";
import { goTo, usePath } from "./router.ts";
import { useWorld, WorldProvider } from "./world/WorldProvider.tsx";

export interface PageProps {
  active: boolean;
}

const PAGES: { path: string; title: string; view: ComponentType<PageProps> }[] = [
  { path: "/", title: "Story", view: StoryPage },
  { path: "/attack", title: "Attack", view: AttackPage },
  { path: "/ask", title: "Ask", view: AskPage },
  { path: "/proof", title: "Proof", view: ProofPage },
];

export function App() {
  const { data: reports } = useLoaded<Reports>("/api/report");
  const path = usePath();
  const current = PAGES.find((page) => page.path === path) ?? PAGES[0]!;
  useEffect(() => {
    document.title = current.path === "/" ? "Count Me Out: private answers from patient records" : `${current.title} | Count Me Out`;
  }, [current]);
  return (
    <WorldProvider>
      <header className="fixed inset-x-0 top-0 z-20 bg-linear-to-b from-night from-55% to-transparent">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-8 px-5 py-4 md:px-10">
          <Link to="/" className="flex items-center gap-3 font-display text-xl font-bold tracking-tight">
            <Logo className="size-9" />
            Count Me Out
          </Link>
          <nav aria-label="Pages" className="-mx-3 flex">
            {PAGES.map((page) => (
              <Link
                key={page.path}
                to={page.path}
                current={page === current}
                className="px-3 py-2 text-quiet decoration-lamp decoration-3 underline-offset-8 transition-colors hover:text-moon aria-[current=page]:text-moon aria-[current=page]:underline"
              >
                {page.title}
              </Link>
            ))}
            <MotionSwitch />
          </nav>
          {reports?.demoPeople && (
            <p className="basis-full text-sm text-quiet">
              Live demo with {reports.demoPeople} made-up patients. On the research data, the answer is 66.
            </p>
          )}
        </div>
      </header>
      <main>
        {/* Pages stay loaded but hidden, so coming back finds your answers still there. */}
        {PAGES.map((page) => (
          <div key={page.path} hidden={page !== current} className="arrive">
            <page.view active={page === current} />
          </div>
        ))}
      </main>
    </WorldProvider>
  );
}

/** Some people cannot read beside moving things. This stops all of it. */
function MotionSwitch() {
  const world = useWorld();
  const [still, setStill] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => world?.setStill(still), [world, still]);
  if (!world) return null;
  return (
    <button
      type="button" aria-pressed={still} onClick={() => setStill(!still)}
      className="ml-3 hidden cursor-pointer border border-line px-3 text-sm text-quiet hover:text-moon md:block"
    >
      {still ? "Motion off" : "Motion on"}
    </button>
  );
}

export function Link(props: { to: string; current?: boolean; className?: string; children: ReactNode }) {
  function follow(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return; // let the browser open a new tab
    event.preventDefault();
    goTo(props.to);
  }
  return (
    <a href={props.to} onClick={follow} aria-current={props.current ? "page" : undefined} className={props.className}>
      {props.children}
    </a>
  );
}
