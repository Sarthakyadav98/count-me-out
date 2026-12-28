import { DuckDBInstance, type DuckDBConnection, type DuckDBValue } from "@duckdb/node-api";

/** A small wrapper so the rest of the code does not depend on DuckDB's client API. */
export class Database {
  private constructor(
    private readonly instance: DuckDBInstance,
    private readonly connection: DuckDBConnection,
  ) {}

  static async open(path = ":memory:", options: { readOnly?: boolean } = {}): Promise<Database> {
    const instance = await DuckDBInstance.create(
      path,
      options.readOnly ? { access_mode: "READ_ONLY" } : {},
    );
    return new Database(instance, await instance.connect());
  }

  async run(sql: string, params: DuckDBValue[] = []): Promise<void> {
    await this.connection.run(sql, params);
  }

  async rows<Row>(sql: string, params: DuckDBValue[] = []): Promise<Row[]> {
    const reader = await this.connection.runAndReadAll(sql, params);
    return reader.getRowObjectsJS() as Row[];
  }

  /** For queries that return a single number, such as SELECT count(*). */
  async count(sql: string, params: DuckDBValue[] = []): Promise<number> {
    const reader = await this.connection.runAndReadAll(sql, params);
    return Number(reader.getRowsJS()[0]?.[0] ?? 0);
  }

  close(): void {
    this.connection.closeSync();
    this.instance.closeSync();
  }
}

/** Quote a value as an SQL string, for the few places that cannot take parameters. */
export function sqlText(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** Quote a table or column name. */
export function sqlName(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}
