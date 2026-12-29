-- Axiom AI Cloudflare D1 Migration 0001: Cloud Auth & HLC Delta Sync Store
-- Note: Binary blobs (PDFs & bill scans) remain on Desktop LocalBlobStore while R2 is on hold.

CREATE TABLE IF NOT EXISTS cloud_users (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  google_sub TEXT UNIQUE,
  display_name TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  auth_provider TEXT NOT NULL DEFAULT 'EMAIL',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cloud_users_workspace
  ON cloud_users(workspace_id);

-- Append-only idempotent HLC sync event log scoped per workspace.
-- UNIQUE(workspace_id, entity_table, entity_id, hlc_ts) guarantees idempotent repeated pushes.
CREATE TABLE IF NOT EXISTS sync_events (
  server_seq INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL,
  origin_device_id TEXT NOT NULL,
  entity_table TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  hlc_ts TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  UNIQUE(workspace_id, entity_table, entity_id, hlc_ts)
);

CREATE INDEX IF NOT EXISTS idx_sync_events_workspace_hlc
  ON sync_events(workspace_id, hlc_ts, server_seq);

CREATE INDEX IF NOT EXISTS idx_sync_events_workspace_device
  ON sync_events(workspace_id, origin_device_id, hlc_ts);

-- Latest materialized snapshot per (workspace, table, entity) resolved via HLC LWW.
CREATE TABLE IF NOT EXISTS sync_snapshots (
  workspace_id TEXT NOT NULL,
  entity_table TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  hlc_ts TEXT NOT NULL,
  origin_device_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, entity_table, entity_id)
);

CREATE INDEX IF NOT EXISTS idx_sync_snapshots_workspace_hlc
  ON sync_snapshots(workspace_id, hlc_ts);
