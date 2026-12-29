import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';
import type { WorkerBindings } from '../src/types';

/**
 * In-memory SQLite-backed D1Database shim executing the exact Cloudflare D1 SQL migrations.
 */
export function createSqliteD1Shim(migrationSqlPath: string): {
  db: D1Database;
  close: () => void;
} {
  const sqlite = new Database(':memory:');
  sqlite.exec(readFileSync(migrationSqlPath, 'utf-8'));

  function makePrepared(query: string, boundArgs: unknown[] = []): D1PreparedStatement {
    const stmt: Partial<D1PreparedStatement> = {
      bind(...values: unknown[]) {
        return makePrepared(query, values);
      },
      async first<T = unknown>(colName?: string): Promise<T | null> {
        const row = sqlite.prepare(query).get(...boundArgs) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (colName) return (row[colName] as T) ?? null;
        return row as T;
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const info = sqlite.prepare(query).run(...boundArgs);
        return {
          success: true,
          results: [],
          meta: {
            duration: 0,
            size_after: 0,
            rows_read: 0,
            rows_written: info.changes,
            last_row_id: Number(info.lastInsertRowid),
            changed_db: info.changes > 0,
            changes: info.changes,
          },
        };
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const rows = sqlite.prepare(query).all(...boundArgs) as T[];
        return {
          success: true,
          results: rows,
          meta: {
            duration: 0,
            size_after: 0,
            rows_read: rows.length,
            rows_written: 0,
            last_row_id: 0,
            changed_db: false,
            changes: 0,
          },
        };
      },
    };
    return stmt as D1PreparedStatement;
  }

  const d1: Partial<D1Database> = {
    prepare(query: string) {
      return makePrepared(query);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      const results: D1Result<T>[] = [];
      sqlite.exec('BEGIN');
      try {
        for (const s of statements) {
          results.push(await s.run<T>());
        }
        sqlite.exec('COMMIT');
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
      return results;
    },
  };

  return {
    db: d1 as D1Database,
    close: () => sqlite.close(),
  };
}

/**
 * In-memory Cloudflare KVNamespace shim for testing refresh token rotation and revocation.
 */
export function createMemoryKvShim(): KVNamespace {
  const store = new Map<string, string>();
  const getImpl = (async (key: string) => store.get(key) ?? null) as KVNamespace['get'];
  const kv: Partial<KVNamespace> = {
    get: getImpl,
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
  return kv as KVNamespace;
}

export function createTestWorkerEnv(
  migrationSqlPath: string = resolve(process.cwd(), 'migrations/0001_cloud_schema.sql'),
): { env: WorkerBindings; close: () => void } {
  const { db, close } = createSqliteD1Shim(migrationSqlPath);
  const env: WorkerBindings = {
    DB: db,
    SESSIONS: createMemoryKvShim(),
    ENVIRONMENT: 'development',
    JWT_SECRET: 'test-suite-jwt-secret-key-at-least-32-chars',
    GOOGLE_CLIENT_ID: '871193070109-test.apps.googleusercontent.com',
  };
  return { env, close };
}
