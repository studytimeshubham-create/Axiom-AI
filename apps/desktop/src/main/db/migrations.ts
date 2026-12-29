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
  {
    id: '0003_ledger_and_khata',
    sql: `
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        account_type TEXT NOT NULL
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_workspace_code
        ON accounts(workspace_id, code);

      CREATE TABLE IF NOT EXISTS parties (
        id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        name_lower TEXT NOT NULL,
        party_type TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        gstin TEXT,
        state_code TEXT NOT NULL DEFAULT '24',
        billing_address TEXT NOT NULL DEFAULT '',
        opening_balance_paise INTEGER NOT NULL DEFAULT 0,
        credit_limit_paise INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        hlc_ts TEXT NOT NULL,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_parties_workspace_name_lower
        ON parties(workspace_id, name_lower);
      CREATE INDEX IF NOT EXISTS idx_parties_workspace_phone
        ON parties(workspace_id, phone);

      CREATE TABLE IF NOT EXISTS journal_entries (
        id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        entry_date INTEGER NOT NULL,
        ref_type TEXT NOT NULL,
        ref_id TEXT,
        reversed_entry_id TEXT,
        party_id TEXT REFERENCES parties(id) ON DELETE RESTRICT,
        narration TEXT NOT NULL DEFAULT '',
        created_by_role TEXT NOT NULL DEFAULT 'OWNER',
        device_id TEXT NOT NULL,
        hlc_ts TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_journal_entries_workspace_date
        ON journal_entries(workspace_id, entry_date);
      CREATE INDEX IF NOT EXISTS idx_journal_entries_party
        ON journal_entries(party_id, entry_date);
      CREATE INDEX IF NOT EXISTS idx_journal_entries_ref
        ON journal_entries(ref_type, ref_id);

      CREATE TABLE IF NOT EXISTS journal_lines (
        id TEXT PRIMARY KEY NOT NULL,
        journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
        party_id TEXT REFERENCES parties(id) ON DELETE RESTRICT,
        debit_paise INTEGER NOT NULL DEFAULT 0 CHECK (debit_paise >= 0),
        credit_paise INTEGER NOT NULL DEFAULT 0 CHECK (credit_paise >= 0)
      );

      CREATE INDEX IF NOT EXISTS idx_journal_lines_entry
        ON journal_lines(journal_entry_id);
      CREATE INDEX IF NOT EXISTS idx_journal_lines_party_account
        ON journal_lines(party_id, account_id);

      CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        direction TEXT NOT NULL,
        party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
        payment_date INTEGER NOT NULL,
        mode TEXT NOT NULL,
        amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
        reference_no TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'POSTED',
        journal_entry_id TEXT NOT NULL,
        reversal_entry_id TEXT,
        hlc_ts TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_payments_workspace_party
        ON payments(workspace_id, party_id, payment_date);

      CREATE TABLE IF NOT EXISTS payment_allocations (
        id TEXT PRIMARY KEY NOT NULL,
        payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
        document_id TEXT NOT NULL,
        allocated_paise INTEGER NOT NULL CHECK (allocated_paise > 0)
      );

      CREATE INDEX IF NOT EXISTS idx_payment_allocations_payment
        ON payment_allocations(payment_id);

      CREATE TABLE IF NOT EXISTS party_balance_cache (
        party_id TEXT PRIMARY KEY NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        net_balance_paise INTEGER NOT NULL DEFAULT 0,
        total_debit_paise INTEGER NOT NULL DEFAULT 0,
        total_credit_paise INTEGER NOT NULL DEFAULT 0,
        last_entry_at INTEGER,
        updated_at INTEGER NOT NULL
      );
    `,
  },
  {
    id: '0004_sales_documents',
    sql: `
      CREATE TABLE IF NOT EXISTS document_sequences (
        id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        doc_type TEXT NOT NULL,
        fy_code TEXT NOT NULL,
        last_seq INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        doc_type TEXT NOT NULL,
        doc_number TEXT NOT NULL,
        fy_code TEXT NOT NULL,
        doc_date INTEGER NOT NULL,
        party_id TEXT REFERENCES parties(id) ON DELETE RESTRICT,
        party_name_snapshot TEXT NOT NULL,
        party_gstin_snapshot TEXT,
        place_of_supply_state TEXT NOT NULL,
        is_interstate INTEGER NOT NULL DEFAULT 0,
        is_rcm INTEGER NOT NULL DEFAULT 0,
        taxpayer_type_snapshot TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'POSTED',
        source_doc_id TEXT,
        subtotal_paise INTEGER NOT NULL DEFAULT 0,
        discount_paise INTEGER NOT NULL DEFAULT 0,
        taxable_value_paise INTEGER NOT NULL DEFAULT 0,
        cgst_paise INTEGER NOT NULL DEFAULT 0,
        sgst_paise INTEGER NOT NULL DEFAULT 0,
        igst_paise INTEGER NOT NULL DEFAULT 0,
        cess_paise INTEGER NOT NULL DEFAULT 0,
        round_off_paise INTEGER NOT NULL DEFAULT 0,
        grand_total_paise INTEGER NOT NULL DEFAULT 0,
        amount_paid_paise INTEGER NOT NULL DEFAULT 0,
        itc_eligibility TEXT NOT NULL DEFAULT 'NA',
        journal_entry_id TEXT,
        reversal_entry_id TEXT,
        irn TEXT,
        irn_ack_no TEXT,
        irn_ack_date TEXT,
        irn_qr_string TEXT,
        pdf_blob_key TEXT,
        notes TEXT NOT NULL DEFAULT '',
        hlc_ts TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_documents_workspace_date
        ON documents(workspace_id, doc_date);
      CREATE INDEX IF NOT EXISTS idx_documents_workspace_party
        ON documents(workspace_id, party_id);
      CREATE INDEX IF NOT EXISTS idx_documents_workspace_type_fy
        ON documents(workspace_id, doc_type, fy_code);

      CREATE TABLE IF NOT EXISTS document_lines (
        id TEXT PRIMARY KEY NOT NULL,
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        line_index INTEGER NOT NULL,
        item_id TEXT REFERENCES items(id) ON DELETE SET NULL,
        description TEXT NOT NULL,
        hsn_sac TEXT NOT NULL DEFAULT '',
        qty_milli INTEGER NOT NULL CHECK (qty_milli > 0),
        unit TEXT NOT NULL DEFAULT 'PCS',
        unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
        discount_type TEXT NOT NULL DEFAULT 'FLAT',
        discount_value INTEGER NOT NULL DEFAULT 0,
        discount_paise INTEGER NOT NULL DEFAULT 0,
        tax_inclusive INTEGER NOT NULL DEFAULT 0,
        taxable_value_paise INTEGER NOT NULL,
        gst_rate_bps INTEGER NOT NULL DEFAULT 0,
        cess_rate_bps INTEGER NOT NULL DEFAULT 0,
        cgst_paise INTEGER NOT NULL DEFAULT 0,
        sgst_paise INTEGER NOT NULL DEFAULT 0,
        igst_paise INTEGER NOT NULL DEFAULT 0,
        cess_paise INTEGER NOT NULL DEFAULT 0,
        line_total_paise INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_document_lines_doc
        ON document_lines(document_id);
    `,
  },
  {
    id: '0005_purchases_and_expenses',
    sql: `
      ALTER TABLE documents ADD COLUMN supplier_bill_no TEXT;
      ALTER TABLE documents ADD COLUMN expected_delivery_date INTEGER;
      ALTER TABLE document_lines ADD COLUMN received_qty_milli INTEGER NOT NULL DEFAULT 0;

      CREATE TABLE IF NOT EXISTS expenses (
        id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        category TEXT NOT NULL,
        vendor_name TEXT NOT NULL DEFAULT '',
        expense_date INTEGER NOT NULL,
        amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
        gst_paise INTEGER NOT NULL DEFAULT 0 CHECK (gst_paise >= 0),
        total_paise INTEGER NOT NULL CHECK (total_paise > 0),
        itc_eligible INTEGER NOT NULL DEFAULT 0,
        payment_mode TEXT NOT NULL DEFAULT 'CASH',
        reference_no TEXT NOT NULL DEFAULT '',
        receipt_blob_key TEXT,
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'POSTED',
        journal_entry_id TEXT NOT NULL,
        reversal_entry_id TEXT,
        hlc_ts TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_expenses_workspace_date
        ON expenses(workspace_id, expense_date);
    `,
  },
  {
    id: '0006_local_role_pins',
    sql: `
      CREATE TABLE IF NOT EXISTS local_pin_profiles (
        id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        display_name TEXT NOT NULL,
        pin_hash TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_pin_profiles_workspace_role
        ON local_pin_profiles(workspace_id, role);
    `,
  },
  {
    id: '0007_sync_outbox_and_cloud',
    sql: `
      CREATE TABLE IF NOT EXISTS sync_control (
        id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
        is_applying INTEGER NOT NULL DEFAULT 0
      );
      INSERT OR IGNORE INTO sync_control (id, is_applying) VALUES (1, 0);

      CREATE TABLE IF NOT EXISTS sync_outbox (
        seq_id INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_table TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        hlc_ts TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        synced_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_sync_outbox_unsynced
        ON sync_outbox(synced_at, seq_id);

      -- Workspaces triggers
      CREATE TRIGGER IF NOT EXISTS trg_sync_workspaces_ins AFTER INSERT ON workspaces
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'workspaces', NEW.id, 'UPSERT',
          json_object(
            'id', NEW.id, 'legal_name', NEW.legal_name, 'trade_name', NEW.trade_name,
            'taxpayer_type', NEW.taxpayer_type, 'gstin', NEW.gstin, 'state_code', NEW.state_code,
            'address_line1', NEW.address_line1, 'address_line2', NEW.address_line2,
            'city', NEW.city, 'pincode', NEW.pincode, 'phone', NEW.phone, 'email', NEW.email,
            'upi_vpa', NEW.upi_vpa, 'invoice_prefix', NEW.invoice_prefix,
            'fy_start_month', NEW.fy_start_month, 'logo_blob_key', NEW.logo_blob_key,
            'hlc_ts', NEW.hlc_ts, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at
          ),
          NEW.hlc_ts, CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      CREATE TRIGGER IF NOT EXISTS trg_sync_workspaces_upd AFTER UPDATE ON workspaces
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'workspaces', NEW.id, 'UPSERT',
          json_object(
            'id', NEW.id, 'legal_name', NEW.legal_name, 'trade_name', NEW.trade_name,
            'taxpayer_type', NEW.taxpayer_type, 'gstin', NEW.gstin, 'state_code', NEW.state_code,
            'address_line1', NEW.address_line1, 'address_line2', NEW.address_line2,
            'city', NEW.city, 'pincode', NEW.pincode, 'phone', NEW.phone, 'email', NEW.email,
            'upi_vpa', NEW.upi_vpa, 'invoice_prefix', NEW.invoice_prefix,
            'fy_start_month', NEW.fy_start_month, 'logo_blob_key', NEW.logo_blob_key,
            'hlc_ts', NEW.hlc_ts, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at
          ),
          NEW.hlc_ts, CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      -- Accounts trigger (Chart of Accounts seeded per workspace)
      CREATE TRIGGER IF NOT EXISTS trg_sync_accounts_ins AFTER INSERT ON accounts
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'accounts', NEW.id, 'UPSERT',
          json_object(
            'id', NEW.id, 'workspace_id', NEW.workspace_id,
            'code', NEW.code, 'name', NEW.name, 'account_type', NEW.account_type
          ),
          COALESCE((SELECT hlc_ts FROM workspaces WHERE id = NEW.workspace_id), '000000000000001:0000:local'),
          CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      -- Parties triggers
      CREATE TRIGGER IF NOT EXISTS trg_sync_parties_ins AFTER INSERT ON parties
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'parties', NEW.id, 'UPSERT',
          json_object(
            'id', NEW.id, 'workspace_id', NEW.workspace_id, 'name', NEW.name,
            'name_lower', NEW.name_lower, 'party_type', NEW.party_type, 'phone', NEW.phone,
            'gstin', NEW.gstin, 'state_code', NEW.state_code, 'billing_address', NEW.billing_address,
            'opening_balance_paise', NEW.opening_balance_paise, 'credit_limit_paise', NEW.credit_limit_paise,
            'notes', NEW.notes, 'hlc_ts', NEW.hlc_ts, 'deleted_at', NEW.deleted_at,
            'created_at', NEW.created_at, 'updated_at', NEW.updated_at
          ),
          NEW.hlc_ts, CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      CREATE TRIGGER IF NOT EXISTS trg_sync_parties_upd AFTER UPDATE ON parties
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'parties', NEW.id, 'UPSERT',
          json_object(
            'id', NEW.id, 'workspace_id', NEW.workspace_id, 'name', NEW.name,
            'name_lower', NEW.name_lower, 'party_type', NEW.party_type, 'phone', NEW.phone,
            'gstin', NEW.gstin, 'state_code', NEW.state_code, 'billing_address', NEW.billing_address,
            'opening_balance_paise', NEW.opening_balance_paise, 'credit_limit_paise', NEW.credit_limit_paise,
            'notes', NEW.notes, 'hlc_ts', NEW.hlc_ts, 'deleted_at', NEW.deleted_at,
            'created_at', NEW.created_at, 'updated_at', NEW.updated_at
          ),
          NEW.hlc_ts, CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      -- Items triggers
      CREATE TRIGGER IF NOT EXISTS trg_sync_items_ins AFTER INSERT ON items
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'items', NEW.id, 'UPSERT',
          json_object(
            'id', NEW.id, 'workspace_id', NEW.workspace_id, 'name', NEW.name,
            'name_lower', NEW.name_lower, 'sku', NEW.sku, 'hsn_sac', NEW.hsn_sac,
            'unit', NEW.unit, 'sale_price_paise', NEW.sale_price_paise,
            'purchase_price_paise', NEW.purchase_price_paise, 'gst_rate_bps', NEW.gst_rate_bps,
            'cess_rate_bps', NEW.cess_rate_bps, 'tax_inclusive', NEW.tax_inclusive,
            'low_stock_threshold_milli', NEW.low_stock_threshold_milli,
            'hlc_ts', NEW.hlc_ts, 'deleted_at', NEW.deleted_at,
            'created_at', NEW.created_at, 'updated_at', NEW.updated_at
          ),
          NEW.hlc_ts, CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      CREATE TRIGGER IF NOT EXISTS trg_sync_items_upd AFTER UPDATE ON items
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'items', NEW.id, 'UPSERT',
          json_object(
            'id', NEW.id, 'workspace_id', NEW.workspace_id, 'name', NEW.name,
            'name_lower', NEW.name_lower, 'sku', NEW.sku, 'hsn_sac', NEW.hsn_sac,
            'unit', NEW.unit, 'sale_price_paise', NEW.sale_price_paise,
            'purchase_price_paise', NEW.purchase_price_paise, 'gst_rate_bps', NEW.gst_rate_bps,
            'cess_rate_bps', NEW.cess_rate_bps, 'tax_inclusive', NEW.tax_inclusive,
            'low_stock_threshold_milli', NEW.low_stock_threshold_milli,
            'hlc_ts', NEW.hlc_ts, 'deleted_at', NEW.deleted_at,
            'created_at', NEW.created_at, 'updated_at', NEW.updated_at
          ),
          NEW.hlc_ts, CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      -- Stock Movements (Append-Only)
      CREATE TRIGGER IF NOT EXISTS trg_sync_stock_movements_ins AFTER INSERT ON stock_movements
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'stock_movements', NEW.id, 'APPEND',
          json_object(
            'id', NEW.id, 'workspace_id', NEW.workspace_id, 'item_id', NEW.item_id,
            'source_type', NEW.source_type, 'source_id', NEW.source_id,
            'qty_delta_milli', NEW.qty_delta_milli, 'unit_cost_paise', NEW.unit_cost_paise,
            'notes', NEW.notes, 'occurred_at', NEW.occurred_at, 'hlc_ts', NEW.hlc_ts
          ),
          NEW.hlc_ts, CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      -- Documents triggers
      CREATE TRIGGER IF NOT EXISTS trg_sync_documents_ins AFTER INSERT ON documents
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'documents', NEW.id, 'UPSERT',
          json_object(
            'id', NEW.id, 'workspace_id', NEW.workspace_id, 'doc_type', NEW.doc_type,
            'doc_number', NEW.doc_number, 'fy_code', NEW.fy_code, 'doc_date', NEW.doc_date,
            'party_id', NEW.party_id, 'party_name_snapshot', NEW.party_name_snapshot,
            'party_gstin_snapshot', NEW.party_gstin_snapshot,
            'place_of_supply_state', NEW.place_of_supply_state,
            'is_interstate', NEW.is_interstate, 'is_rcm', NEW.is_rcm,
            'taxpayer_type_snapshot', NEW.taxpayer_type_snapshot, 'status', NEW.status,
            'source_doc_id', NEW.source_doc_id, 'supplier_bill_no', NEW.supplier_bill_no,
            'expected_delivery_date', NEW.expected_delivery_date,
            'subtotal_paise', NEW.subtotal_paise, 'discount_paise', NEW.discount_paise,
            'taxable_value_paise', NEW.taxable_value_paise, 'cgst_paise', NEW.cgst_paise,
            'sgst_paise', NEW.sgst_paise, 'igst_paise', NEW.igst_paise, 'cess_paise', NEW.cess_paise,
            'round_off_paise', NEW.round_off_paise, 'grand_total_paise', NEW.grand_total_paise,
            'amount_paid_paise', NEW.amount_paid_paise, 'itc_eligibility', NEW.itc_eligibility,
            'journal_entry_id', NEW.journal_entry_id, 'reversal_entry_id', NEW.reversal_entry_id,
            'irn', NEW.irn, 'irn_ack_no', NEW.irn_ack_no, 'irn_ack_date', NEW.irn_ack_date,
            'irn_qr_string', NEW.irn_qr_string, 'pdf_blob_key', NEW.pdf_blob_key,
            'notes', NEW.notes, 'hlc_ts', NEW.hlc_ts,
            'created_at', NEW.created_at, 'updated_at', NEW.updated_at
          ),
          NEW.hlc_ts, CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      CREATE TRIGGER IF NOT EXISTS trg_sync_documents_upd AFTER UPDATE ON documents
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'documents', NEW.id, 'UPSERT',
          json_object(
            'id', NEW.id, 'workspace_id', NEW.workspace_id, 'doc_type', NEW.doc_type,
            'doc_number', NEW.doc_number, 'fy_code', NEW.fy_code, 'doc_date', NEW.doc_date,
            'party_id', NEW.party_id, 'party_name_snapshot', NEW.party_name_snapshot,
            'party_gstin_snapshot', NEW.party_gstin_snapshot,
            'place_of_supply_state', NEW.place_of_supply_state,
            'is_interstate', NEW.is_interstate, 'is_rcm', NEW.is_rcm,
            'taxpayer_type_snapshot', NEW.taxpayer_type_snapshot, 'status', NEW.status,
            'source_doc_id', NEW.source_doc_id, 'supplier_bill_no', NEW.supplier_bill_no,
            'expected_delivery_date', NEW.expected_delivery_date,
            'subtotal_paise', NEW.subtotal_paise, 'discount_paise', NEW.discount_paise,
            'taxable_value_paise', NEW.taxable_value_paise, 'cgst_paise', NEW.cgst_paise,
            'sgst_paise', NEW.sgst_paise, 'igst_paise', NEW.igst_paise, 'cess_paise', NEW.cess_paise,
            'round_off_paise', NEW.round_off_paise, 'grand_total_paise', NEW.grand_total_paise,
            'amount_paid_paise', NEW.amount_paid_paise, 'itc_eligibility', NEW.itc_eligibility,
            'journal_entry_id', NEW.journal_entry_id, 'reversal_entry_id', NEW.reversal_entry_id,
            'irn', NEW.irn, 'irn_ack_no', NEW.irn_ack_no, 'irn_ack_date', NEW.irn_ack_date,
            'irn_qr_string', NEW.irn_qr_string, 'pdf_blob_key', NEW.pdf_blob_key,
            'notes', NEW.notes, 'hlc_ts', NEW.hlc_ts,
            'created_at', NEW.created_at, 'updated_at', NEW.updated_at
          ),
          NEW.hlc_ts, CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      -- Document Lines triggers
      CREATE TRIGGER IF NOT EXISTS trg_sync_document_lines_ins AFTER INSERT ON document_lines
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'document_lines', NEW.id, 'UPSERT',
          json_object(
            'id', NEW.id, 'document_id', NEW.document_id, 'line_index', NEW.line_index,
            'item_id', NEW.item_id, 'description', NEW.description, 'hsn_sac', NEW.hsn_sac,
            'qty_milli', NEW.qty_milli, 'received_qty_milli', NEW.received_qty_milli,
            'unit', NEW.unit, 'unit_price_paise', NEW.unit_price_paise,
            'discount_type', NEW.discount_type, 'discount_value', NEW.discount_value,
            'discount_paise', NEW.discount_paise, 'tax_inclusive', NEW.tax_inclusive,
            'taxable_value_paise', NEW.taxable_value_paise, 'gst_rate_bps', NEW.gst_rate_bps,
            'cess_rate_bps', NEW.cess_rate_bps, 'cgst_paise', NEW.cgst_paise,
            'sgst_paise', NEW.sgst_paise, 'igst_paise', NEW.igst_paise,
            'cess_paise', NEW.cess_paise, 'line_total_paise', NEW.line_total_paise
          ),
          COALESCE((SELECT hlc_ts FROM documents WHERE id = NEW.document_id), '000000000000001:0000:local'),
          CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      CREATE TRIGGER IF NOT EXISTS trg_sync_document_lines_upd AFTER UPDATE ON document_lines
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'document_lines', NEW.id, 'UPSERT',
          json_object(
            'id', NEW.id, 'document_id', NEW.document_id, 'line_index', NEW.line_index,
            'item_id', NEW.item_id, 'description', NEW.description, 'hsn_sac', NEW.hsn_sac,
            'qty_milli', NEW.qty_milli, 'received_qty_milli', NEW.received_qty_milli,
            'unit', NEW.unit, 'unit_price_paise', NEW.unit_price_paise,
            'discount_type', NEW.discount_type, 'discount_value', NEW.discount_value,
            'discount_paise', NEW.discount_paise, 'tax_inclusive', NEW.tax_inclusive,
            'taxable_value_paise', NEW.taxable_value_paise, 'gst_rate_bps', NEW.gst_rate_bps,
            'cess_rate_bps', NEW.cess_rate_bps, 'cgst_paise', NEW.cgst_paise,
            'sgst_paise', NEW.sgst_paise, 'igst_paise', NEW.igst_paise,
            'cess_paise', NEW.cess_paise, 'line_total_paise', NEW.line_total_paise
          ),
          COALESCE((SELECT hlc_ts FROM documents WHERE id = NEW.document_id), '000000000000001:0000:local'),
          CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      -- Journal Entries (Append-Only)
      CREATE TRIGGER IF NOT EXISTS trg_sync_journal_entries_ins AFTER INSERT ON journal_entries
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'journal_entries', NEW.id, 'APPEND',
          json_object(
            'id', NEW.id, 'workspace_id', NEW.workspace_id, 'entry_date', NEW.entry_date,
            'ref_type', NEW.ref_type, 'ref_id', NEW.ref_id,
            'reversed_entry_id', NEW.reversed_entry_id, 'party_id', NEW.party_id,
            'narration', NEW.narration, 'created_by_role', NEW.created_by_role,
            'device_id', NEW.device_id, 'hlc_ts', NEW.hlc_ts, 'created_at', NEW.created_at
          ),
          NEW.hlc_ts, CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      -- Journal Lines (Append-Only)
      CREATE TRIGGER IF NOT EXISTS trg_sync_journal_lines_ins AFTER INSERT ON journal_lines
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'journal_lines', NEW.id, 'APPEND',
          json_object(
            'id', NEW.id, 'journal_entry_id', NEW.journal_entry_id,
            'account_id', NEW.account_id, 'party_id', NEW.party_id,
            'debit_paise', NEW.debit_paise, 'credit_paise', NEW.credit_paise
          ),
          COALESCE((SELECT hlc_ts FROM journal_entries WHERE id = NEW.journal_entry_id), '000000000000001:0000:local'),
          CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      -- Payments (Append on insert; Upsert on void status update)
      CREATE TRIGGER IF NOT EXISTS trg_sync_payments_ins AFTER INSERT ON payments
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'payments', NEW.id, 'APPEND',
          json_object(
            'id', NEW.id, 'workspace_id', NEW.workspace_id, 'direction', NEW.direction,
            'party_id', NEW.party_id, 'payment_date', NEW.payment_date, 'mode', NEW.mode,
            'amount_paise', NEW.amount_paise, 'reference_no', NEW.reference_no,
            'notes', NEW.notes, 'status', NEW.status, 'journal_entry_id', NEW.journal_entry_id,
            'reversal_entry_id', NEW.reversal_entry_id, 'hlc_ts', NEW.hlc_ts,
            'created_at', NEW.created_at, 'updated_at', NEW.updated_at
          ),
          NEW.hlc_ts, CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      CREATE TRIGGER IF NOT EXISTS trg_sync_payments_upd AFTER UPDATE ON payments
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'payments', NEW.id, 'UPSERT',
          json_object(
            'id', NEW.id, 'workspace_id', NEW.workspace_id, 'direction', NEW.direction,
            'party_id', NEW.party_id, 'payment_date', NEW.payment_date, 'mode', NEW.mode,
            'amount_paise', NEW.amount_paise, 'reference_no', NEW.reference_no,
            'notes', NEW.notes, 'status', NEW.status, 'journal_entry_id', NEW.journal_entry_id,
            'reversal_entry_id', NEW.reversal_entry_id, 'hlc_ts', NEW.hlc_ts,
            'created_at', NEW.created_at, 'updated_at', NEW.updated_at
          ),
          NEW.hlc_ts, CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      -- Payment Allocations (Append-Only)
      CREATE TRIGGER IF NOT EXISTS trg_sync_payment_allocations_ins AFTER INSERT ON payment_allocations
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'payment_allocations', NEW.id, 'APPEND',
          json_object(
            'id', NEW.id, 'payment_id', NEW.payment_id,
            'document_id', NEW.document_id, 'allocated_paise', NEW.allocated_paise
          ),
          COALESCE((SELECT hlc_ts FROM payments WHERE id = NEW.payment_id), '000000000000001:0000:local'),
          CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      -- Expenses triggers
      CREATE TRIGGER IF NOT EXISTS trg_sync_expenses_ins AFTER INSERT ON expenses
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'expenses', NEW.id, 'UPSERT',
          json_object(
            'id', NEW.id, 'workspace_id', NEW.workspace_id, 'category', NEW.category,
            'vendor_name', NEW.vendor_name, 'expense_date', NEW.expense_date,
            'amount_paise', NEW.amount_paise, 'gst_paise', NEW.gst_paise,
            'total_paise', NEW.total_paise, 'itc_eligible', NEW.itc_eligible,
            'payment_mode', NEW.payment_mode, 'reference_no', NEW.reference_no,
            'receipt_blob_key', NEW.receipt_blob_key, 'notes', NEW.notes,
            'status', NEW.status, 'journal_entry_id', NEW.journal_entry_id,
            'reversal_entry_id', NEW.reversal_entry_id, 'hlc_ts', NEW.hlc_ts,
            'created_at', NEW.created_at, 'updated_at', NEW.updated_at
          ),
          NEW.hlc_ts, CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;

      CREATE TRIGGER IF NOT EXISTS trg_sync_expenses_upd AFTER UPDATE ON expenses
      WHEN (SELECT is_applying FROM sync_control WHERE id = 1) = 0
      BEGIN
        INSERT INTO sync_outbox (entity_table, entity_id, operation, payload_json, hlc_ts, created_at)
        VALUES (
          'expenses', NEW.id, 'UPSERT',
          json_object(
            'id', NEW.id, 'workspace_id', NEW.workspace_id, 'category', NEW.category,
            'vendor_name', NEW.vendor_name, 'expense_date', NEW.expense_date,
            'amount_paise', NEW.amount_paise, 'gst_paise', NEW.gst_paise,
            'total_paise', NEW.total_paise, 'itc_eligible', NEW.itc_eligible,
            'payment_mode', NEW.payment_mode, 'reference_no', NEW.reference_no,
            'receipt_blob_key', NEW.receipt_blob_key, 'notes', NEW.notes,
            'status', NEW.status, 'journal_entry_id', NEW.journal_entry_id,
            'reversal_entry_id', NEW.reversal_entry_id, 'hlc_ts', NEW.hlc_ts,
            'created_at', NEW.created_at, 'updated_at', NEW.updated_at
          ),
          NEW.hlc_ts, CAST(strftime('%s', 'now') AS INTEGER) * 1000
        );
      END;
    `,
  },
];
