import { createReadStream } from "node:fs";

const QUOTE = 0x22;
const NEWLINE = 0x0a;
const CARRIAGE_RETURN = 0x0d;

export interface FileScan {
  header: string[];
  rows: number;
}

/**
 * Read a CSV's header and count its rows without using DuckDB.
 *
 * This is an independent count to check DuckDB's load against. A line break
 * inside quotes is part of a value, so it does not end the row.
 */
export async function scanCsv(path: string): Promise<FileScan> {
  let insideQuotes = false;
  let lineHasContent = false;
  let lines = 0;
  let headerDone = false;
  const headerBytes: number[] = [];

  for await (const chunk of createReadStream(path) as AsyncIterable<Buffer>) {
    for (const byte of chunk) {
      if (byte === QUOTE) insideQuotes = !insideQuotes;
      if (byte === NEWLINE && !insideQuotes) {
        if (lineHasContent) lines += 1;
        lineHasContent = false;
        headerDone = true;
        continue;
      }
      if (byte !== CARRIAGE_RETURN) lineHasContent = true;
      if (!headerDone) headerBytes.push(byte);
    }
  }
  if (lineHasContent) lines += 1; // the last line may have no line break

  const header = Buffer.from(headerBytes)
    .toString("utf8")
    .replace(/^\uFEFF/, "") // byte order mark that Excel adds
    .trim();
  return {
    header: header === "" ? [] : header.split(",").map((name) => name.replaceAll('"', "").trim()),
    rows: Math.max(lines - 1, 0),
  };
}
