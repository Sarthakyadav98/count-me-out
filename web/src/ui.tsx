import type { ReactNode } from "react";

interface SectionProps {
  id?: string; // lets another page link straight here
  title: string;
  intro?: string;
  children: ReactNode;
}

export function Section({ id, title, intro, children }: SectionProps) {
  return (
    <section id={id} className="scroll-mt-20 pt-16">
      <h2 className="text-3xl font-bold">{title}</h2>
      {intro && <p className="mt-2 max-w-prose text-quiet">{intro}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

/** Long content on a solid night background, so it is easy to read over the 3D scene. */
export function Sheet({ children }: { children: ReactNode }) {
  return (
    <div className="border-t border-line bg-night/92">
      <div className="mx-auto max-w-7xl px-5 pb-28 md:px-10">{children}</div>
    </div>
  );
}

export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-quiet">
            {head.map((title) => (
              <th key={title} scope="col" className="py-2.5 pr-6 font-bold">{title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, row) => (
            <tr key={row} className="border-b border-line align-top">
              {cells.map((cell, column) => (
                <td key={column} className="py-3 pr-6">{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PrimaryButton(props: { onClick: () => void; busy: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.busy}
      className="cursor-pointer bg-lamp px-7 py-3 text-lg font-bold text-night transition-colors hover:bg-moon disabled:cursor-wait disabled:opacity-60"
    >
      {props.children}
    </button>
  );
}

export function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mt-5 max-w-2xl border-l-4 border-alarm bg-night/90 px-4 py-3">{children}</p>
  );
}

export function Loading({ children }: { children: ReactNode }) {
  return <p className="mx-auto max-w-7xl px-5 pt-32 md:px-10">{children}</p>;
}

export const number = (value: number): string => value.toLocaleString("en");
