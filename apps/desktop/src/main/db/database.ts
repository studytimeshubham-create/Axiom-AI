import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import * as schema from '@axiom/shared/schema';
import { LOCAL_MIGRATIONS } from './migrations';

export type AxiomDb = BetterSQLite3Database<typeof schema>;

export interface DatabaseContext {
  sqlite: Database.Database;
  db: AxiomDb;
  dbPath: string;
  deviceId: string;
  migrationsApplied: string[];
  journalMode: string;
  foreignKeysEnabled: boolean;
  synchronousMode: number;
  close: () => void;
}

export function initDatabase(dbPath: string): DatabaseContext {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const sqlite = new Database(dbPath);

  // Crash-safe pragmas per rules.md & architecture.md
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('synchronous = FULL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');

  // Track applied migrations atomically & idempotently
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS __axiom_migrations (
      id TEXT PRIMARY KEY NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const appliedStmt = sqlite.prepare<[], { id: string }>(
    'SELECT id FROM __axiom_migrations ORDER BY id ASC',
  );
  const existingIds = new Set(appliedStmt.all().map((row) => row.id));

  const insertMigration = sqlite.prepare(
    'INSERT INTO __axiom_migrations (id, applied_at) VALUES (?, ?)',
  );

  for (const migration of LOCAL_MIGRATIONS) {
    if (!existingIds.has(migration.id)) {
      const applyTx = sqlite.transaction(() => {
        sqlite.exec(migration.sql);
        insertMigration.run(migration.id, Date.now());
      });
      applyTx();
    }
  }

  const migrationsApplied = appliedStmt.all().map((row) => row.id);
  const db = drizzle(sqlite, { schema });

  // Ensure singleton sync_state row with stable device_id
  let syncRow = db
    .select()
    .from(schema.syncState)
    .where(eq(schema.syncState.id, 1))
    .get();

  if (!syncRow) {
    const newDeviceId = `dev_${randomUUID()}`;
    db.insert(schema.syncState)
      .values({
        id: 1,
        deviceId: newDeviceId,
        lastPulledHlc: null,
        lastSyncedAt: null,
      })
      .run();
    syncRow = db
      .select()
      .from(schema.syncState)
      .where(eq(schema.syncState.id, 1))
      .get()!;
  }

  const journalMode = String(sqlite.pragma('journal_mode', { simple: true })).toLowerCase();
  const foreignKeysEnabled = Number(sqlite.pragma('foreign_keys', { simple: true })) === 1;
  const synchronousMode = Number(sqlite.pragma('synchronous', { simple: true }));

  return {
    sqlite,
    db,
    dbPath,
    deviceId: syncRow.deviceId,
    migrationsApplied,
    journalMode,
    foreignKeysEnabled,
    synchronousMode,
    close: () => {
      sqlite.close();
    },
  };
}

export function getLocalSetting<T>(db: AxiomDb, key: string): T | null {
  const row = db
    .select()
    .from(schema.localSettings)
    .where(eq(schema.localSettings.key, key))
    .get();
  if (!row) return null;
  return JSON.parse(row.valueJson) as T;
}

export function setLocalSetting<T>(db: AxiomDb, key: string, value: T): void {
  const now = Date.now();
  const valueJson = JSON.stringify(value);
  db.insert(schema.localSettings)
    .values({ key, valueJson, updatedAt: now })
    .onConflictDoUpdate({
      target: schema.localSettings.key,
      set: { valueJson, updatedAt: now },
    })
    .run();
}
