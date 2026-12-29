import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * Local-only key-value settings (theme preference, window bounds, UI prefs).
 * Never stores raw API keys or tokens — those live exclusively in Electron safeStorage.
 */
export const localSettings = sqliteTable('local_settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/**
 * Local-only sync watermark and stable device identifier (singleton row id = 1).
 * Used by the Cloudflare D1 delta sync engine in Slice 9.
 */
export const syncState = sqliteTable('sync_state', {
  id: integer('id').primaryKey(),
  deviceId: text('device_id').notNull(),
  lastPulledHlc: text('last_pulled_hlc'),
  lastSyncedAt: integer('last_synced_at'),
});

export type LocalSettingRow = typeof localSettings.$inferSelect;
export type SyncStateRow = typeof syncState.$inferSelect;
