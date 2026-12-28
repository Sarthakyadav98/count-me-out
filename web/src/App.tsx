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
    <>
      <header className="on-cobalt bg-cobalt text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-10 gap-y-2 px-5 py-4 md:px-8">
          <p className="text-2xl font-bold">Count Me Out</p>
          <nav aria-label="Pages" className="-mx-3 flex flex-wrap">
            {PAGES.map(({ id, title }) => (
              <button
                key={id}
                type="button"
                aria-current={id === current ? "page" : undefined}
                onClick={() => setCurrent(id)}
                className="cursor-pointer px-3 py-2 text-lg decoration-spotlight decoration-4 underline-offset-8 hover:underline aria-[current=page]:font-bold aria-[current=page]:underline"
              >
                {title}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main className="pb-24">
        {/* Pages stay loaded but hidden, so switching tabs keeps your answers. */}
        {PAGES.map(({ id, view: View }) => (
          <div key={id} hidden={id !== current}>
            <View />
          </div>
        ))}
      </main>
    </>
  );
}
