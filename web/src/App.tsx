import type { ComponentType, MouseEvent, ReactNode } from "react";

import { AskPage } from "./pages/AskPage.tsx";
import { AttackPage } from "./pages/AttackPage.tsx";
import { ProofPage } from "./pages/ProofPage.tsx";
import { StoryPage } from "./pages/StoryPage.tsx";
import { goTo, usePath } from "./router.ts";
import { WorldProvider } from "./world/WorldProvider.tsx";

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
  const path = usePath();
  const current = PAGES.find((page) => page.path === path) ?? PAGES[0]!;
  return (
    <WorldProvider>
      <header className="fixed inset-x-0 top-0 z-20 bg-linear-to-b from-night from-55% to-transparent">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-8 px-5 py-4 md:px-10">
          <Link to="/" className="font-display text-xl font-bold tracking-tight">Count Me Out</Link>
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
          </nav>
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
