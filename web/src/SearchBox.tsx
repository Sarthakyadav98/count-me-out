import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { makeSearch, type Choice } from "./search.ts";

interface SearchBoxProps {
  label: string;
  value: string; // the chosen code, or "" for nothing
  choices: readonly Choice[];
  onPick: (code: string) => void;
  nothing?: string; // offered first, for choosing nothing
  placeholder?: string;
  className: string;
}

/** A dropdown you can type in. Works with the mouse, or with arrows, Enter and Escape. */
export function SearchBox({ label, value, choices, onPick, nothing, placeholder, className }: SearchBoxProps) {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const [typed, setTyped] = useState<string | null>(null); // null: showing the choice, not searching
  const [open, setOpen] = useState(false);
  const [marked, setMarked] = useState(0);
  const [shift, setShift] = useState(0); // pixels moved left to stay on the screen

  const search = useMemo(() => makeSearch(choices), [choices]);
  const found: Choice[] = useMemo(() => {
    const results = search(typed ?? "");
    return nothing && !typed ? [{ code: "", name: nothing }, ...results] : results;
  }, [search, typed, nothing]);
  const chosen = choices.find(({ code }) => code === value)?.name ?? (value === "" ? (nothing ?? "") : value);

  useEffect(() => {
    if (open) list.current?.children[marked]?.scrollIntoView({ block: "nearest" });
  }, [open, marked]);

  function show(input: HTMLInputElement) {
    if (open) return;
    const width = Math.min(320, innerWidth * 0.85);
    setShift(Math.max(0, input.getBoundingClientRect().left + width + 12 - document.documentElement.clientWidth));
    setMarked(Math.max(0, found.findIndex(({ code }) => code === value)));
    setOpen(true);
    input.select();
  }
  function close() {
    setOpen(false);
    setTyped(null);
  }
  function pick(choice: Choice | undefined) {
    if (!choice) return;
    close();
    if (choice.code !== value) onPick(choice.code);
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") return close();
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return show(event.currentTarget);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setMarked(Math.min(Math.max(marked + step, 0), found.length - 1));
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      pick(found[marked]);
    }
  }

  const text = typed ?? chosen;
  return (
    <span className="relative inline-block max-w-full">
      <input
        type="text" role="combobox" aria-label={label} aria-expanded={open} aria-controls={id}
        aria-autocomplete="list" aria-activedescendant={open && found[marked] ? `${id}-${marked}` : undefined}
        autoComplete="off" spellCheck={false}
        size={Math.max(6, text.length)} placeholder={placeholder} value={text} className={className}
        onFocus={(event) => show(event.currentTarget)}
        onClick={(event) => show(event.currentTarget)}
        onBlur={close}
        onKeyDown={onKeyDown}
        onChange={(event) => {
          setTyped(event.target.value);
          setMarked(0);
          setOpen(true);
        }}
      />
      {open && (
        <ul
          ref={list} id={id} role="listbox" aria-label={label} style={{ left: -shift }}
          className="absolute top-full z-30 mt-1 max-h-72 w-80 max-w-[85vw] overflow-y-auto border border-line bg-night py-1 font-sans text-base leading-normal font-normal tracking-normal whitespace-normal text-moon text-shadow-none"
        >
          {found.map(({ code, name, also }, i) => (
            <li
              key={code} id={`${id}-${i}`} role="option" aria-selected={code === value}
              onMouseDown={(event) => event.preventDefault()} // keep the box focused until the click
              onMouseMove={() => i !== marked && setMarked(i)}
              onClick={() => pick({ code, name })}
              className={`cursor-pointer px-3 py-1.5 ${i === marked ? "bg-lamp text-night" : ""}`}
            >
              {name}
              {also && <span className={`block text-sm ${i === marked ? "" : "text-quiet"}`}>{also}</span>}
            </li>
          ))}
          {found.length === 0 && (
            <li role="option" aria-selected={false} aria-disabled className="px-3 py-2 text-quiet">
              Nothing matches “{typed}”. It may be spelled differently, or fewer than 10 patients have it.
            </li>
          )}
        </ul>
      )}
    </span>
  );
}
