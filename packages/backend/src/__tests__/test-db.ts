import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import type { SQLInputValue } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import type {
  D1DatabaseLike,
  D1PreparedStatementLike,
  D1ResultLike,
} from '@guna-yes/billcraft-adapter-d1';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');

const migrationsDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../adapter-d1/migrations',
);

/** In-memory SQLite with every migration applied, speaking the D1 interface. */
export async function createTestDb(): Promise<D1DatabaseLike> {
  const db = createSqliteD1Shim();
  for (const file of readdirSync(migrationsDir).sort()) {
    await db.exec(readFileSync(resolve(migrationsDir, file), 'utf8'));
  }
  return db;
}

function createSqliteD1Shim(): D1DatabaseLike {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');

  const assertParamLimit = (values: SQLInputValue[]) => {
    if (values.length > 100) {
      throw new Error(
        `D1_ERROR: too many SQL variables (${values.length} > 100)`,
      );
    }
  };

  type InternalStmt = D1PreparedStatementLike & {
    _runSync: () => D1ResultLike<any>;
  };

  const makeStmt = (
    query: string,
    boundValues: SQLInputValue[] = [],
  ): InternalStmt => ({
    bind(...values: unknown[]) {
      const next = values as SQLInputValue[];
      assertParamLimit(next);
      return makeStmt(query, next);
    },
    async first<T = Record<string, unknown>>(
      colName?: string,
    ): Promise<T | null> {
      const stmt = sqlite.prepare(query);
      const row = stmt.get(...boundValues) as
        | Record<string, unknown>
        | undefined;
      if (!row) return null;
      if (colName) return (row[colName] as T) ?? null;
      return row as T;
    },
    async all<T = Record<string, unknown>>(): Promise<D1ResultLike<T>> {
      const stmt = sqlite.prepare(query);
      const rows = stmt.all(...boundValues) as T[];
      return { results: rows, success: true };
    },
    _runSync() {
      const stmt = sqlite.prepare(query);
      stmt.run(...boundValues);
      return { results: [], success: true };
    },
    async run<T = Record<string, unknown>>(): Promise<D1ResultLike<T>> {
      return this._runSync();
    },
  });

  return {
    prepare(query: string) {
      return makeStmt(query);
    },
    async batch<T = Record<string, unknown>>(
      statements: D1PreparedStatementLike[],
    ): Promise<D1ResultLike<T>[]> {
      sqlite.exec('BEGIN');
      try {
        const results: D1ResultLike<T>[] = [];
        for (const s of statements) {
          results.push((s as InternalStmt)._runSync());
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(query: string) {
      sqlite.exec(query);
    },
  };
}
