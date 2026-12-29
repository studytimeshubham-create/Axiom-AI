import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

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

/**
 * Single-business workspace profile & active Indian GST taxpayer regime.
 */
export const workspaces = sqliteTable('workspaces', {
  id: text('id').primaryKey(), // UUIDv7
  legalName: text('legal_name').notNull(),
  tradeName: text('trade_name').notNull(),
  taxpayerType: text('taxpayer_type').notNull(), // REGULAR_GST | COMPOSITION | UNREGISTERED
  gstin: text('gstin'),
  stateCode: text('state_code').notNull(), // 2-digit Indian GST state code
  addressLine1: text('address_line1').notNull().default(''),
  addressLine2: text('address_line2').notNull().default(''),
  city: text('city').notNull().default(''),
  pincode: text('pincode').notNull().default(''),
  phone: text('phone').notNull().default(''),
  email: text('email').notNull().default(''),
  upiVpa: text('upi_vpa').notNull().default(''),
  invoicePrefix: text('invoice_prefix').notNull().default('INV'),
  fyStartMonth: integer('fy_start_month').notNull().default(4), // April 1
  logoBlobKey: text('logo_blob_key'),
  hlcTs: text('hlc_ts').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/**
 * Item / SKU catalog.
 * Monetary values are stored in integer paise; GST/Cess rates in basis points (18% = 1800);
 * stock thresholds in integer milli-units (1.5 kg = 1500).
 */
export const items = sqliteTable(
  'items',
  {
    id: text('id').primaryKey(), // UUIDv7
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    nameLower: text('name_lower').notNull(), // indexed lowercase copy for fast <30ms autocomplete
    sku: text('sku').notNull().default(''),
    hsnSac: text('hsn_sac').notNull().default(''),
    unit: text('unit').notNull().default('PCS'),
    salePricePaise: integer('sale_price_paise').notNull().default(0),
    purchasePricePaise: integer('purchase_price_paise').notNull().default(0),
    gstRateBps: integer('gst_rate_bps').notNull().default(0),
    cessRateBps: integer('cess_rate_bps').notNull().default(0),
    taxInclusive: integer('tax_inclusive').notNull().default(0), // 0 | 1
    lowStockThresholdMilli: integer('low_stock_threshold_milli').notNull().default(0),
    hlcTs: text('hlc_ts').notNull(),
    deletedAt: integer('deleted_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_items_workspace_name_lower').on(table.workspaceId, table.nameLower),
    index('idx_items_workspace_sku').on(table.workspaceId, table.sku),
    index('idx_items_workspace_hsn').on(table.workspaceId, table.hsnSac),
  ],
);

/**
 * Append-only inventory stock ledger (never mutated or hard-deleted).
 * Current stock of an item = SUM(qty_delta_milli) for that item_id.
 */
export const stockMovements = sqliteTable(
  'stock_movements',
  {
    id: text('id').primaryKey(), // UUIDv7
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    sourceType: text('source_type').notNull(), // OPENING | SALE | PURCHASE | CREDIT_NOTE | DEBIT_NOTE | ADJUSTMENT
    sourceId: text('source_id'),
    qtyDeltaMilli: integer('qty_delta_milli').notNull(),
    unitCostPaise: integer('unit_cost_paise').notNull().default(0),
    notes: text('notes').notNull().default(''),
    occurredAt: integer('occurred_at').notNull(),
    hlcTs: text('hlc_ts').notNull(),
  },
  (table) => [
    index('idx_stock_movements_item').on(table.itemId),
    index('idx_stock_movements_workspace_occurred').on(table.workspaceId, table.occurredAt),
  ],
);

export type LocalSettingRow = typeof localSettings.$inferSelect;
export type SyncStateRow = typeof syncState.$inferSelect;
export type WorkspaceRow = typeof workspaces.$inferSelect;
export type ItemRow = typeof items.$inferSelect;
export type StockMovementRow = typeof stockMovements.$inferSelect;
