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
];
