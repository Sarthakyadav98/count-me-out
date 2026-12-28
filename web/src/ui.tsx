import type { ReactNode } from "react";

export function Page({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-7xl px-5 md:px-8">{children}</div>;
}

/** The blue band at the top of a page. */
export function Band({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="on-cobalt bg-cobalt text-white">
      <Page>
        <h1 className="max-w-4xl pt-6 text-4xl leading-[1.05] font-bold md:text-6xl">{title}</h1>
        <div className="pt-5 pb-10">{children}</div>
      </Page>
    </div>
  );
}

export function Section({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <section className="mt-14">
      <h2 className="text-2xl font-bold">{title}</h2>
      {intro && <p className="mt-2 max-w-prose text-quiet">{intro}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b-2 border-ink">
            {head.map((title) => (
              <th key={title} scope="col" className="py-2 pr-6 font-bold">{title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, row) => (
            <tr key={row} className="border-b border-line align-top">
              {cells.map((cell, column) => (
                <td key={column} className="py-2.5 pr-6">{cell}</td>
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
      className="cursor-pointer bg-cobalt px-6 py-3 text-lg font-bold text-white hover:bg-ink disabled:cursor-wait disabled:opacity-60"
    >
      {props.children}
    </button>
  );
}

export function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mt-5 border-l-4 border-exposed bg-exposed-pale px-4 py-3">{children}</p>
  );
}

export const number = (value: number): string => value.toLocaleString("en");
