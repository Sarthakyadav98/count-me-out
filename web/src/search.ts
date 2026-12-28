export interface Choice {
  code: string;
  name: string;
  also?: string; // another name people may type
}

/**
 * Find choices containing every word typed, in any order: "press blood" finds "Blood
 * pressure". Names that start with the text come first, then words that start with it.
 *
 * The text to search is prepared once, so each key press only compares strings.
 */
export function makeSearch<T extends Choice>(choices: readonly T[]): (typed: string) => T[] {
  const prepared = choices.map((choice) => ({
    choice,
    name: choice.name.toLowerCase(),
    text: `${choice.name} ${choice.also ?? ""} ${choice.code}`.toLowerCase(),
  }));
  return (typed) => {
    const wanted = typed.trim().toLowerCase();
    if (wanted === "") return [...choices];
    const words = wanted.split(/\s+/);
    const groups: [T[], T[], T[]] = [[], [], []];
    for (const { choice, name, text } of prepared) {
      if (!words.every((word) => text.includes(word))) continue;
      groups[name.startsWith(wanted) ? 0 : ` ${text}`.includes(` ${wanted}`) ? 1 : 2].push(choice);
    }
    return groups.flat();
  };
}
