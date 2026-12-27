import { createTextStorageAdapter } from "@priemskiyyy/silo";
import type { SqliteAdapterOptions } from "src/types/SqliteAdapterOptions";
import type { SqliteStatement } from "src/types/SqliteStatement";

// The table name is interpolated into SQL and must be validated.
const TABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

type Statements = {
  select: SqliteStatement;
  upsert: SqliteStatement;
  remove: SqliteStatement;
  list: SqliteStatement;
};

const cell = (row: unknown): unknown => {
  if (typeof row !== "object" || row === null) {
    return undefined;
  }

  return Object.values(row).at(0);
};

const isTableMissing = (error: unknown) =>
  error instanceof Error && error.message.includes("no such table");

/**
 * Stores JSON text in a SQLite table, created lazily. The application owns the connection, and a
 * write while its transaction is open belongs to that transaction.
 *
 * @example
 * ```ts
 * const adapter = sqlite({ database: new DatabaseSync("state.db") });
 * ```
 */
export const sqlite = ({
  database,
  table = "silo",
  available = () => true,
  format,
}: SqliteAdapterOptions) => {
  if (!TABLE_NAME.test(table)) {
    throw new Error(
      `The sqlite adapter cannot use the table "${table}": a table name is letters, digits and underscores, and starts with a letter or an underscore.`,
    );
  }

  let prepared: Statements | null = null;

  const statements = () => {
    if (prepared !== null) {
      return prepared;
    }

    database.exec(
      `CREATE TABLE IF NOT EXISTS "${table}" (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
    );
    prepared = {
      select: database.prepare(`SELECT value FROM "${table}" WHERE key = ?`),
      upsert: database.prepare(
        `INSERT INTO "${table}" (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      ),
      remove: database.prepare(`DELETE FROM "${table}" WHERE key = ?`),
      list: database.prepare(`SELECT key FROM "${table}"`),
    };

    return prepared;
  };

  // The first use can be inside a transaction of the application, and its rollback takes the new table back.
  const run = <TAnswer>(ask: (known: Statements) => TAnswer) => {
    try {
      return ask(statements());
    } catch (error) {
      if (!isTableMissing(error)) {
        throw error;
      }
    }

    prepared = null;

    return ask(statements());
  };

  return createTextStorageAdapter({
    mode: "sync",
    name: "sqlite",
    native: database,
    format,
    read: (key) => {
      const row = run(({ select }) => select.get(key));

      // bun:sqlite answers null when no row matches, and the other drivers undefined.
      if (row === undefined || row === null) {
        return undefined;
      }

      const text = cell(row);

      if (typeof text !== "string") {
        throw new Error(
          `The sqlite adapter found something that is not text under "${key}" in "${table}".`,
        );
      }

      return text;
    },
    write: (key, text) => {
      run(({ upsert }) => upsert.run(key, text));
    },
    remove: (key) => {
      run(({ remove }) => remove.run(key));
    },
    keys: () =>
      run(({ list }) => list.all()).flatMap((row) => {
        const key = cell(row);

        return typeof key === "string" ? [key] : [];
      }),
    available,
    dispose: () => {},
  });
};
