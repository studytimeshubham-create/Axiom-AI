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
    nameLower: text('name_lower').notNull(),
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

/* ─────────────────────────── Slice 3: Ledger Core & Party Khata ─────────────────────────── */

/**
 * System-seeded internal Chart of Accounts (hidden behind MSME Khata UX).
 */
export const accounts = sqliteTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    code: text('code').notNull(), // CASH | BANK_UPI | ACCOUNTS_RECEIVABLE | ACCOUNTS_PAYABLE | ...
    name: text('name').notNull(),
    accountType: text('account_type').notNull(), // ASSET | LIABILITY | EQUITY | INCOME | EXPENSE
  },
  (table) => [index('idx_accounts_workspace_code').on(table.workspaceId, table.code)],
);

/**
 * Unified Customer / Supplier / Dual Party directory.
 */
export const parties = sqliteTable(
  'parties',
  {
    id: text('id').primaryKey(), // UUIDv7
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    nameLower: text('name_lower').notNull(),
    partyType: text('party_type').notNull(), // CUSTOMER | SUPPLIER | BOTH
    phone: text('phone').notNull().default(''),
    gstin: text('gstin'),
    stateCode: text('state_code').notNull().default('24'),
    billingAddress: text('billing_address').notNull().default(''),
    openingBalancePaise: integer('opening_balance_paise').notNull().default(0), // + Receivable, - Payable
    creditLimitPaise: integer('credit_limit_paise').notNull().default(0),
    notes: text('notes').notNull().default(''),
    hlcTs: text('hlc_ts').notNull(),
    deletedAt: integer('deleted_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_parties_workspace_name_lower').on(table.workspaceId, table.nameLower),
    index('idx_parties_workspace_phone').on(table.workspaceId, table.phone),
  ],
);

/**
 * Append-only double-entry journal header. Never updated or deleted; voids post REVERSAL entries.
 */
export const journalEntries = sqliteTable(
  'journal_entries',
  {
    id: text('id').primaryKey(), // UUIDv7
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    entryDate: integer('entry_date').notNull(),
    refType: text('ref_type').notNull(), // OPENING_BALANCE | INVOICE | PURCHASE_BILL | PAYMENT_IN | PAYMENT_OUT | CREDIT_NOTE | DEBIT_NOTE | EXPENSE | REVERSAL
    refId: text('ref_id'),
    reversedEntryId: text('reversed_entry_id'),
    partyId: text('party_id').references(() => parties.id, { onDelete: 'restrict' }),
    narration: text('narration').notNull().default(''),
    createdByRole: text('created_by_role').notNull().default('OWNER'),
    deviceId: text('device_id').notNull(),
    hlcTs: text('hlc_ts').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('idx_journal_entries_workspace_date').on(table.workspaceId, table.entryDate),
    index('idx_journal_entries_party').on(table.partyId, table.entryDate),
    index('idx_journal_entries_ref').on(table.refType, table.refId),
  ],
);

/**
 * Append-only balanced double-entry journal lines.
 * Invariant: SUM(debit_paise) === SUM(credit_paise) for every journal_entry_id.
 */
export const journalLines = sqliteTable(
  'journal_lines',
  {
    id: text('id').primaryKey(), // UUIDv7
    journalEntryId: text('journal_entry_id')
      .notNull()
      .references(() => journalEntries.id, { onDelete: 'cascade' }),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    partyId: text('party_id').references(() => parties.id, { onDelete: 'restrict' }),
    debitPaise: integer('debit_paise').notNull().default(0),
    creditPaise: integer('credit_paise').notNull().default(0),
  },
  (table) => [
    index('idx_journal_lines_entry').on(table.journalEntryId),
    index('idx_journal_lines_party_account').on(table.partyId, table.accountId),
  ],
);

/**
 * Payment receipts (Jama / IN) and payouts (Udhar / OUT).
 */
export const payments = sqliteTable(
  'payments',
  {
    id: text('id').primaryKey(), // UUIDv7
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    direction: text('direction').notNull(), // IN | OUT
    partyId: text('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    paymentDate: integer('payment_date').notNull(),
    mode: text('mode').notNull(), // CASH | UPI | BANK | CHEQUE
    amountPaise: integer('amount_paise').notNull(),
    referenceNo: text('reference_no').notNull().default(''),
    notes: text('notes').notNull().default(''),
    status: text('status').notNull().default('POSTED'), // POSTED | VOIDED
    journalEntryId: text('journal_entry_id').notNull(),
    reversalEntryId: text('reversal_entry_id'),
    hlcTs: text('hlc_ts').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_payments_workspace_party').on(table.workspaceId, table.partyId, table.paymentDate),
  ],
);

/**
 * Optional bill-by-bill payment allocations (used starting in Slice 4 & Slice 6).
 */
export const paymentAllocations = sqliteTable(
  'payment_allocations',
  {
    id: text('id').primaryKey(), // UUIDv7
    paymentId: text('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'cascade' }),
    documentId: text('document_id').notNull(),
    allocatedPaise: integer('allocated_paise').notNull(),
  },
  (table) => [index('idx_payment_allocations_payment').on(table.paymentId)],
);

/**
 * Local materialized cache of party net balances (always rebuildable from journal_lines).
 * net_balance_paise > 0 => Receivable (Lena Hai); < 0 => Payable (Dena Hai).
 */
export const partyBalanceCache = sqliteTable('party_balance_cache', {
  partyId: text('party_id')
    .primaryKey()
    .references(() => parties.id, { onDelete: 'cascade' }),
  workspaceId: text('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  netBalancePaise: integer('net_balance_paise').notNull().default(0),
  totalDebitPaise: integer('total_debit_paise').notNull().default(0),
  totalCreditPaise: integer('total_credit_paise').notNull().default(0),
  lastEntryAt: integer('last_entry_at'),
  updatedAt: integer('updated_at').notNull(),
});

export type LocalSettingRow = typeof localSettings.$inferSelect;
export type SyncStateRow = typeof syncState.$inferSelect;
export type WorkspaceRow = typeof workspaces.$inferSelect;
export type ItemRow = typeof items.$inferSelect;
export type StockMovementRow = typeof stockMovements.$inferSelect;
export type AccountRow = typeof accounts.$inferSelect;
export type PartyRow = typeof parties.$inferSelect;
export type JournalEntryRow = typeof journalEntries.$inferSelect;
export type JournalLineRow = typeof journalLines.$inferSelect;
export type PaymentRow = typeof payments.$inferSelect;
export type PartyBalanceCacheRow = typeof partyBalanceCache.$inferSelect;

/* ─────────────────────────── Slice 4: Sales & Purchase Documents ─────────────────────────── */

/**
 * FY-scoped sequential counter per document type (e.g. INV/26-27/0001).
 */
export const documentSequences = sqliteTable('document_sequences', {
  id: text('id').primaryKey(), // "<workspace_id>:<doc_type>:<fy_code>"
  workspaceId: text('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  docType: text('doc_type').notNull(),
  fyCode: text('fy_code').notNull(),
  lastSeq: integer('last_seq').notNull().default(0),
});

/**
 * Unified Sales & Purchase documents table.
 * Slice 4 uses TAX_INVOICE, BILL_OF_SUPPLY, ESTIMATE, CREDIT_NOTE, DEBIT_NOTE;
 * Slice 6 adds PURCHASE_ORDER & PURCHASE_BILL.
 */
export const documents = sqliteTable(
  'documents',
  {
    id: text('id').primaryKey(), // UUIDv7
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    docType: text('doc_type').notNull(),
    docNumber: text('doc_number').notNull(),
    fyCode: text('fy_code').notNull(),
    docDate: integer('doc_date').notNull(),
    partyId: text('party_id').references(() => parties.id, { onDelete: 'restrict' }),
    partyNameSnapshot: text('party_name_snapshot').notNull(),
    partyGstinSnapshot: text('party_gstin_snapshot'),
    placeOfSupplyState: text('place_of_supply_state').notNull(),
    isInterstate: integer('is_interstate').notNull().default(0),
    isRcm: integer('is_rcm').notNull().default(0),
    taxpayerTypeSnapshot: text('taxpayer_type_snapshot').notNull(),
    status: text('status').notNull().default('POSTED'), // DRAFT | SENT | PARTIALLY_RECEIVED | COMPLETED | CANCELLED | POSTED | PARTIALLY_PAID | PAID | VOIDED | CONVERTED
    sourceDocId: text('source_doc_id'),
    supplierBillNo: text('supplier_bill_no'),
    expectedDeliveryDate: integer('expected_delivery_date'),
    subtotalPaise: integer('subtotal_paise').notNull().default(0),
    discountPaise: integer('discount_paise').notNull().default(0),
    taxableValuePaise: integer('taxable_value_paise').notNull().default(0),
    cgstPaise: integer('cgst_paise').notNull().default(0),
    sgstPaise: integer('sgst_paise').notNull().default(0),
    igstPaise: integer('igst_paise').notNull().default(0),
    cessPaise: integer('cess_paise').notNull().default(0),
    roundOffPaise: integer('round_off_paise').notNull().default(0),
    grandTotalPaise: integer('grand_total_paise').notNull().default(0),
    amountPaidPaise: integer('amount_paid_paise').notNull().default(0),
    itcEligibility: text('itc_eligibility').notNull().default('NA'), // ELIGIBLE | INELIGIBLE | NA
    journalEntryId: text('journal_entry_id'),
    reversalEntryId: text('reversal_entry_id'),
    irn: text('irn'),
    irnAckNo: text('irn_ack_no'),
    irnAckDate: text('irn_ack_date'),
    irnQrString: text('irn_qr_string'),
    pdfBlobKey: text('pdf_blob_key'),
    notes: text('notes').notNull().default(''),
    hlcTs: text('hlc_ts').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_documents_workspace_date').on(table.workspaceId, table.docDate),
    index('idx_documents_workspace_party').on(table.workspaceId, table.partyId),
    index('idx_documents_workspace_type_fy').on(table.workspaceId, table.docType, table.fyCode),
  ],
);

export const documentLines = sqliteTable(
  'document_lines',
  {
    id: text('id').primaryKey(), // UUIDv7
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    lineIndex: integer('line_index').notNull(),
    itemId: text('item_id').references(() => items.id, { onDelete: 'set null' }),
    description: text('description').notNull(),
    hsnSac: text('hsn_sac').notNull().default(''),
    qtyMilli: integer('qty_milli').notNull(),
    receivedQtyMilli: integer('received_qty_milli').notNull().default(0),
    unit: text('unit').notNull().default('PCS'),
    unitPricePaise: integer('unit_price_paise').notNull(),
    discountType: text('discount_type').notNull().default('FLAT'), // FLAT | PERCENT
    discountValue: integer('discount_value').notNull().default(0),
    discountPaise: integer('discount_paise').notNull().default(0),
    taxInclusive: integer('tax_inclusive').notNull().default(0),
    taxableValuePaise: integer('taxable_value_paise').notNull(),
    gstRateBps: integer('gst_rate_bps').notNull().default(0),
    cessRateBps: integer('cess_rate_bps').notNull().default(0),
    cgstPaise: integer('cgst_paise').notNull().default(0),
    sgstPaise: integer('sgst_paise').notNull().default(0),
    igstPaise: integer('igst_paise').notNull().default(0),
    cessPaise: integer('cess_paise').notNull().default(0),
    lineTotalPaise: integer('line_total_paise').notNull(),
  },
  (table) => [index('idx_document_lines_doc').on(table.documentId)],
);

export type DocumentRow = typeof documents.$inferSelect;
export type DocumentLineRow = typeof documentLines.$inferSelect;

/* ─────────────────────────── Slice 6: Expenses ─────────────────────────── */

export const expenses = sqliteTable(
  'expenses',
  {
    id: text('id').primaryKey(), // UUIDv7
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    category: text('category').notNull(), // RENT | ELECTRICITY | SALARY | TRANSPORT | PACKAGING | MAINTENANCE | MISC
    vendorName: text('vendor_name').notNull().default(''),
    expenseDate: integer('expense_date').notNull(),
    amountPaise: integer('amount_paise').notNull(), // Base taxable amount
    gstPaise: integer('gst_paise').notNull().default(0),
    totalPaise: integer('total_paise').notNull(), // amountPaise + gstPaise
    itcEligible: integer('itc_eligible').notNull().default(0), // 0 | 1
    paymentMode: text('payment_mode').notNull().default('CASH'), // CASH | UPI | BANK | CHEQUE
    referenceNo: text('reference_no').notNull().default(''),
    receiptBlobKey: text('receipt_blob_key'),
    notes: text('notes').notNull().default(''),
    status: text('status').notNull().default('POSTED'), // POSTED | VOIDED
    journalEntryId: text('journal_entry_id').notNull(),
    reversalEntryId: text('reversal_entry_id'),
    hlcTs: text('hlc_ts').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [index('idx_expenses_workspace_date').on(table.workspaceId, table.expenseDate)],
);

export type ExpenseRow = typeof expenses.$inferSelect;

/* ─────────────────────────── Slice 8: Local Owner / Staff Role PINs ─────────────────────────── */

export const localPinProfiles = sqliteTable(
  'local_pin_profiles',
  {
    id: text('id').primaryKey(), // UUIDv7
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // OWNER | STAFF
    displayName: text('display_name').notNull(),
    pinHash: text('pin_hash').notNull(), // scrypt:<saltHex>:<keyHex>
    enabled: integer('enabled').notNull().default(1), // 0 | 1
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [index('idx_pin_profiles_workspace_role').on(table.workspaceId, table.role)],
);

export type LocalPinProfileRow = typeof localPinProfiles.$inferSelect;

/* ─────────────────────────── Slice 9: Local Sync Outbox & Control ─────────────────────────── */

export const syncControl = sqliteTable('sync_control', {
  id: integer('id').primaryKey(), // Always 1
  isApplying: integer('is_applying').notNull().default(0), // 1 while applying pulled remote ops
});

export const syncOutbox = sqliteTable(
  'sync_outbox',
  {
    seqId: integer('seq_id').primaryKey({ autoIncrement: true }),
    entityTable: text('entity_table').notNull(),
    entityId: text('entity_id').notNull(),
    operation: text('operation').notNull(), // UPSERT | APPEND
    payloadJson: text('payload_json').notNull(),
    hlcTs: text('hlc_ts').notNull(),
    createdAt: integer('created_at').notNull(),
    syncedAt: integer('synced_at'),
  },
  (table) => [index('idx_sync_outbox_unsynced').on(table.syncedAt, table.seqId)],
);

export type SyncOutboxRow = typeof syncOutbox.$inferSelect;
