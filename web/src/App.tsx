import { useState } from "react";

import { AskPage } from "./AskPage.tsx";
import { AttackPage } from "./AttackPage.tsx";
import { ProofPage } from "./ProofPage.tsx";

const PAGES = [
  { id: "attack", title: "Attack it", view: AttackPage },
  { id: "ask", title: "Ask a question", view: AskPage },
  { id: "proof", title: "See the proof", view: ProofPage },
] as const;

export function App() {
  const [current, setCurrent] = useState<string>("attack");
  return (
    <div className="mx-auto max-w-6xl px-5 pb-24">
      <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4 border-b-2 border-ink pt-8">
        <div className="pb-4">
          <p className="text-xl font-bold">Count Me Out</p>
          <p className="text-quiet">Answers from patient records, without the patients</p>
        </div>
        <nav aria-label="Pages" className="flex flex-wrap">
          {PAGES.map(({ id, title }) => (
            <button
              key={id}
              type="button"
              aria-current={id === current ? "page" : undefined}
              onClick={() => setCurrent(id)}
              className="cursor-pointer px-4 py-3 text-lg hover:bg-scrub-pale aria-[current=page]:bg-ink aria-[current=page]:font-bold aria-[current=page]:text-white"
            >
              {title}
            </button>
          ))}
        </nav>
      </header>
      <main>
        {/* Pages stay loaded but hidden, so switching tabs keeps your answers. */}
        {PAGES.map(({ id, view: View }) => (
          <div key={id} hidden={id !== current}>
            <View />
          </div>
        ))}
      </main>
    </div>
  );
}
