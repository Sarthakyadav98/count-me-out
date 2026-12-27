import { existsSync } from "node:fs";
import { basename, join } from "node:path";

import { type Database, sqlName, sqlText } from "../database.ts";
import { scanCsv } from "./scan.ts";
import { FILES, TABLES, type TableName } from "./schema.ts";

/** The input folder cannot be used at all, for example because a file is missing. */
export class IngestError extends Error {}

/** Row accounting for one file: inFile === loaded + rejected. */
export interface FileCount {
  table: TableName;
  inFile: number;
  loaded: number;
  rejected: number;
}

/**
 * Stage 1: copy the four CSV files into raw_<table> without changing any value.
 *
 * Every column is loaded as text. Interpreting dates, numbers and units is the
 * cleaning stage's job, where a bad value can be rejected with a reason instead
 * of failing the load or silently becoming NULL.
 */
export async function ingest(db: Database, dataDir: string): Promise<FileCount[]> {
  const missing = TABLES.filter((table) => !existsSync(csvPath(dataDir, table)));
  if (missing.length > 0) {
    throw new IngestError(`${dataDir} is missing: ${missing.map((t) => `${t}.csv`).join(", ")}`);
  }

  await db.run(`
    CREATE OR REPLACE TABLE rejected_rows (
      table_name TEXT,  -- which file the row came from
      row_ref    TEXT,  -- 'line N' of the file, or 'row N' once loaded
      stage      TEXT,  -- which stage removed it
      rule       TEXT,  -- short rule name, used for counting
      reason     TEXT   -- explanation for a person
    )
  `);

  const counts: FileCount[] = [];
  for (const table of TABLES) counts.push(await loadFile(db, table, csvPath(dataDir, table)));
  return counts;
}

function csvPath(dataDir: string, table: TableName): string {
  return join(dataDir, `${table}.csv`);
}

async function loadFile(db: Database, table: TableName, path: string): Promise<FileCount> {
  const file = basename(path);
  const { header, rows: inFile } = await scanCsv(path);
  const absent = FILES[table].filter((column) => !header.includes(column));
  if (absent.length > 0) throw new IngestError(`${file} is missing columns: ${absent.join(", ")}`);

  // Column names come from the file, so a different column order still works.
  // Only columns we know are selected: an unexpected one could hold identifying
  // data, so it is never carried forward.
  const columns = header.map((name) => `${sqlText(name)}: 'VARCHAR'`).join(", ");
  const wanted = FILES[table].map(sqlName).join(", ");
  await db.run("DROP TABLE IF EXISTS reject_errors");
  await db.run("DROP TABLE IF EXISTS reject_scans");
  await db.run(`
    CREATE OR REPLACE TABLE raw_${table} AS
    SELECT row_number() OVER () AS row_id, ${wanted}
    FROM read_csv(${sqlText(path)}, columns = {${columns}}, header = true, auto_detect = false,
                  delim = ',', quote = '"', escape = '"', parallel = false, store_rejects = true)
  `);

  // One broken line can raise several errors, so group to one entry per line.
  await db.run(
    `
    INSERT INTO rejected_rows
    SELECT $1, 'line ' || line, 'ingest', 'malformed_row',
           'Line does not match the header: ' || string_agg(DISTINCT error_type::TEXT, ', ')
    FROM reject_errors GROUP BY line
    `,
    [table],
  );

  const loaded = await db.count(`SELECT count(*) FROM raw_${table}`);
  const rejected = await db.count("SELECT count(*) FROM rejected_rows WHERE table_name = $1", [table]);
  if (loaded + rejected !== inFile) {
    throw new IngestError(
      `${file}: ${inFile} rows in the file, but ${loaded} loaded and ${rejected} rejected. ` +
        "Refusing to continue with unexplained rows.",
    );
  }
  return { table, inFile, loaded, rejected };
}
