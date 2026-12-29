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
  {
    id: '0002_workspace_and_inventory',
    sql: `
      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY NOT NULL,
        legal_name TEXT NOT NULL,
        trade_name TEXT NOT NULL,
        taxpayer_type TEXT NOT NULL,
        gstin TEXT,
        state_code TEXT NOT NULL,
        address_line1 TEXT NOT NULL DEFAULT '',
        address_line2 TEXT NOT NULL DEFAULT '',
        city TEXT NOT NULL DEFAULT '',
        pincode TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        upi_vpa TEXT NOT NULL DEFAULT '',
        invoice_prefix TEXT NOT NULL DEFAULT 'INV',
        fy_start_month INTEGER NOT NULL DEFAULT 4,
        logo_blob_key TEXT,
        hlc_ts TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS items (
        id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        name_lower TEXT NOT NULL,
        sku TEXT NOT NULL DEFAULT '',
        hsn_sac TEXT NOT NULL DEFAULT '',
        unit TEXT NOT NULL DEFAULT 'PCS',
        sale_price_paise INTEGER NOT NULL DEFAULT 0,
        purchase_price_paise INTEGER NOT NULL DEFAULT 0,
        gst_rate_bps INTEGER NOT NULL DEFAULT 0,
        cess_rate_bps INTEGER NOT NULL DEFAULT 0,
        tax_inclusive INTEGER NOT NULL DEFAULT 0,
        low_stock_threshold_milli INTEGER NOT NULL DEFAULT 0,
        hlc_ts TEXT NOT NULL,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_items_workspace_name_lower
        ON items(workspace_id, name_lower);
      CREATE INDEX IF NOT EXISTS idx_items_workspace_sku
        ON items(workspace_id, sku);
      CREATE INDEX IF NOT EXISTS idx_items_workspace_hsn
        ON items(workspace_id, hsn_sac);

      CREATE TABLE IF NOT EXISTS stock_movements (
        id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        source_type TEXT NOT NULL,
        source_id TEXT,
        qty_delta_milli INTEGER NOT NULL,
        unit_cost_paise INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        occurred_at INTEGER NOT NULL,
        hlc_ts TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_stock_movements_item
        ON stock_movements(item_id);
      CREATE INDEX IF NOT EXISTS idx_stock_movements_workspace_occurred
        ON stock_movements(workspace_id, occurred_at);
    `,
  },
];
