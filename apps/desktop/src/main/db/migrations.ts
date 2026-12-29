export interface SqlMigration {
  id: string;
  sql: string;
}

/**
 * Embedded versioned SQL migrations mirroring packages/shared/src/db/schema.ts.
 * Embedded directly in the main bundle so Electron ASAR packaging never breaks migration lookup.
 */
export const LOCAL_MIGRATIONS: SqlMigration[] = [
  {
    id: '0001_init_local_tables',
    sql: `
      CREATE TABLE IF NOT EXISTS local_settings (
        key TEXT PRIMARY KEY NOT NULL,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sync_state (
        id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
        device_id TEXT NOT NULL,
        last_pulled_hlc TEXT,
        last_synced_at INTEGER
      );
    `,
  },
];
