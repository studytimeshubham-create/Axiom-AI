import { z } from 'zod';
import { ITEM_UNITS } from '../india/hsnCatalog';
import { validateGstin } from '../india/gstin';

export const IPC_CHANNELS = {
  SYSTEM_GET_HEALTH: 'system:getHealth',
  SYSTEM_GET_SETTING: 'system:getSetting',
  SYSTEM_SET_SETTING: 'system:setSetting',

  WORKSPACE_GET: 'workspace:get',
  WORKSPACE_SAVE: 'workspace:save',
  WORKSPACE_UPLOAD_LOGO: 'workspace:uploadLogo',
  WORKSPACE_GET_LOGO_DATA_URL: 'workspace:getLogoDataUrl',

  INVENTORY_LIST: 'inventory:list',
  INVENTORY_SEARCH_AUTOCOMPLETE: 'inventory:searchAutocomplete',
  INVENTORY_CREATE_ITEM: 'inventory:createItem',
  INVENTORY_UPDATE_ITEM: 'inventory:updateItem',
  INVENTORY_DELETE_ITEM: 'inventory:deleteItem',
  INVENTORY_ADJUST_STOCK: 'inventory:adjustStock',
  INVENTORY_GET_MOVEMENTS: 'inventory:getMovements',
  INVENTORY_GET_SUMMARY: 'inventory:getSummary',

  KHATA_LIST_PARTIES: 'khata:listParties',
  KHATA_CREATE_PARTY: 'khata:createParty',
  KHATA_UPDATE_PARTY: 'khata:updateParty',
  KHATA_DELETE_PARTY: 'khata:deleteParty',
  KHATA_GET_STATEMENT: 'khata:getStatement',
  KHATA_RECORD_PAYMENT: 'khata:recordPayment',
  KHATA_VOID_PAYMENT: 'khata:voidPayment',
  KHATA_GET_SUMMARY: 'khata:getSummary',

  BILLING_LIST_DOCUMENTS: 'billing:listDocuments',
  BILLING_GET_DOCUMENT: 'billing:getDocument',
  BILLING_CREATE_DOCUMENT: 'billing:createDocument',
  BILLING_CONVERT_ESTIMATE: 'billing:convertEstimate',
  BILLING_SETTLE_PAYMENT: 'billing:settlePayment',
  BILLING_VOID_DOCUMENT: 'billing:voidDocument',
  BILLING_GET_SUMMARY: 'billing:getSummary',

  PDF_GET_PREVIEW_HTML: 'pdf:getPreviewHtml',
  PDF_GENERATE_BUFFER: 'pdf:generateBuffer',
  PDF_SAVE_AS: 'pdf:saveAs',
  PDF_PRINT: 'pdf:print',
} as const;

export const ThemeModeSchema = z.enum(['light', 'dark']);
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

export const AllowedSettingKeySchema = z.enum(['theme_mode', 'nav_expanded']);
export type AllowedSettingKey = z.infer<typeof AllowedSettingKeySchema>;

export const GetSettingInputSchema = z.object({
  key: AllowedSettingKeySchema,
});
export type GetSettingInput = z.infer<typeof GetSettingInputSchema>;

export const SetSettingInputSchema = z.object({
  key: AllowedSettingKeySchema,
  value: z.union([ThemeModeSchema, z.boolean()]),
});
export type SetSettingInput = z.infer<typeof SetSettingInputSchema>;

export const SystemHealthSchema = z.object({
  appVersion: z.string(),
  electronVersion: z.string(),
  nodeVersion: z.string(),
  platform: z.string(),
  dbPath: z.string(),
  journalMode: z.string(),
  foreignKeysEnabled: z.boolean(),
  synchronousMode: z.number().int(),
  migrationsApplied: z.array(z.string()),
  deviceId: z.string().min(1),
  blobStorePath: z.string(),
  blobStoreMode: z.literal('local_fallback'),
  uptimeMs: z.number().nonnegative(),
});
export type SystemHealth = z.infer<typeof SystemHealthSchema>;

export const AppRouteIdSchema = z.enum([
  'dashboard',
  'billing',
  'parties',
  'purchases',
  'inventory',
  'ocr-queue',
  'gst-reports',
  'settings',
]);
export type AppRouteId = z.infer<typeof AppRouteIdSchema>;

/* ─────────────────────────── Workspace & Taxpayer Regime ─────────────────────────── */

export const TaxpayerTypeSchema = z.enum(['REGULAR_GST', 'COMPOSITION', 'UNREGISTERED']);
export type TaxpayerType = z.infer<typeof TaxpayerTypeSchema>;

export const SaveWorkspaceInputSchema = z
  .object({
    legalName: z.string().trim().min(2, 'Legal business name is required').max(120),
    tradeName: z.string().trim().min(2, 'Shop / Trade name is required').max(120),
    taxpayerType: TaxpayerTypeSchema,
    gstin: z.string().trim().optional().nullable(),
    stateCode: z.string().regex(/^[0-9]{2}$/, 'Select a valid 2-digit Indian state code'),
    addressLine1: z.string().trim().max(200).default(''),
    addressLine2: z.string().trim().max(200).default(''),
    city: z.string().trim().max(80).default(''),
    pincode: z
      .string()
      .trim()
      .refine((v) => v === '' || /^[1-9][0-9]{5}$/.test(v), 'PIN code must be 6 digits')
      .default(''),
    phone: z.string().trim().max(20).default(''),
    email: z
      .string()
      .trim()
      .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Invalid email address')
      .default(''),
    upiVpa: z
      .string()
      .trim()
      .refine((v) => v === '' || /^[\w.-]+@[\w.-]+$/.test(v), 'UPI VPA must look like name@bank')
      .default(''),
    invoicePrefix: z
      .string()
      .trim()
      .min(1, 'Invoice prefix is required')
      .max(12)
      .regex(/^[A-Za-z0-9/-]+$/, 'Prefix may only contain letters, digits, / or -')
      .default('INV'),
    fyStartMonth: z.number().int().min(1).max(12).default(4),
  })
  .superRefine((data, ctx) => {
    const rawGstin = (data.gstin ?? '').trim();
    if (data.taxpayerType === 'REGULAR_GST' || data.taxpayerType === 'COMPOSITION') {
      if (!rawGstin) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['gstin'],
          message: 'GSTIN is required for Regular GST and Composition regimes',
        });
        return;
      }
      const check = validateGstin(rawGstin);
      if (!check.valid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['gstin'],
          message: check.error ?? 'Invalid GSTIN',
        });
        return;
      }
      if (check.stateCode && check.stateCode !== data.stateCode) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['gstin'],
          message: `GSTIN state code (${check.stateCode}) does not match selected business state (${data.stateCode})`,
        });
      }
    }
  });
export type SaveWorkspaceInput = z.infer<typeof SaveWorkspaceInputSchema>;

export const WorkspaceDtoSchema = z.object({
  id: z.string(),
  legalName: z.string(),
  tradeName: z.string(),
  taxpayerType: TaxpayerTypeSchema,
  gstin: z.string().nullable(),
  stateCode: z.string(),
  addressLine1: z.string(),
  addressLine2: z.string(),
  city: z.string(),
  pincode: z.string(),
  phone: z.string(),
  email: z.string(),
  upiVpa: z.string(),
  invoicePrefix: z.string(),
  fyStartMonth: z.number().int(),
  logoBlobKey: z.string().nullable(),
  updatedAt: z.number().int(),
});
export type WorkspaceDto = z.infer<typeof WorkspaceDtoSchema>;

export const UploadLogoInputSchema = z.object({
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']),
  base64Data: z.string().min(1).max(3_000_000),
});
export type UploadLogoInput = z.infer<typeof UploadLogoInputSchema>;

/* ─────────────────────────── Inventory & Stock Movements ─────────────────────────── */

export const ItemUnitSchema = z.enum(ITEM_UNITS);

export const StockSourceTypeSchema = z.enum([
  'OPENING',
  'SALE',
  'PURCHASE',
  'CREDIT_NOTE',
  'DEBIT_NOTE',
  'ADJUSTMENT',
]);
export type StockSourceType = z.infer<typeof StockSourceTypeSchema>;

export const CreateItemInputSchema = z.object({
  name: z.string().trim().min(1, 'Item name is required').max(140),
  sku: z.string().trim().max(48).default(''),
  hsnSac: z
    .string()
    .trim()
    .refine((v) => v === '' || /^[0-9]{4,8}$/.test(v), 'HSN/SAC must be 4 to 8 digits')
    .default(''),
  unit: ItemUnitSchema.default('PCS'),
  salePricePaise: z.number().int().min(0),
  purchasePricePaise: z.number().int().min(0).default(0),
  gstRateBps: z.number().int().min(0).max(2800).default(0),
  cessRateBps: z.number().int().min(0).max(10000).default(0),
  taxInclusive: z.boolean().default(false),
  openingStockMilli: z.number().int().min(0).default(0),
  lowStockThresholdMilli: z.number().int().min(0).default(0),
});
export type CreateItemInput = z.infer<typeof CreateItemInputSchema>;

export const UpdateItemInputSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, 'Item name is required').max(140),
  sku: z.string().trim().max(48).default(''),
  hsnSac: z
    .string()
    .trim()
    .refine((v) => v === '' || /^[0-9]{4,8}$/.test(v), 'HSN/SAC must be 4 to 8 digits')
    .default(''),
  unit: ItemUnitSchema.default('PCS'),
  salePricePaise: z.number().int().min(0),
  purchasePricePaise: z.number().int().min(0).default(0),
  gstRateBps: z.number().int().min(0).max(2800).default(0),
  cessRateBps: z.number().int().min(0).max(10000).default(0),
  taxInclusive: z.boolean().default(false),
  lowStockThresholdMilli: z.number().int().min(0).default(0),
});
export type UpdateItemInput = z.infer<typeof UpdateItemInputSchema>;

export const DeleteItemInputSchema = z.object({
  id: z.string().min(1),
});

export const AdjustStockInputSchema = z.object({
  itemId: z.string().min(1),
  qtyDeltaMilli: z
    .number()
    .int()
    .refine((n) => n !== 0, 'Adjustment quantity must be non-zero'),
  unitCostPaise: z.number().int().min(0).optional(),
  notes: z.string().trim().min(1, 'Please enter a short reason for this stock adjustment').max(200),
});
export type AdjustStockInput = z.infer<typeof AdjustStockInputSchema>;

export const ListItemsInputSchema = z.object({
  query: z.string().trim().max(120).optional(),
  lowStockOnly: z.boolean().optional(),
  limit: z.number().int().min(1).max(500).optional(),
});
export type ListItemsInput = z.infer<typeof ListItemsInputSchema>;

export const SearchAutocompleteInputSchema = z.object({
  query: z.string().trim().max(120),
  limit: z.number().int().min(1).max(50).optional(),
});
export type SearchAutocompleteInput = z.infer<typeof SearchAutocompleteInputSchema>;

export const GetMovementsInputSchema = z.object({
  itemId: z.string().min(1),
  limit: z.number().int().min(1).max(200).optional(),
});

export const ItemWithStockDtoSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string(),
  sku: z.string(),
  hsnSac: z.string(),
  unit: ItemUnitSchema,
  salePricePaise: z.number().int(),
  purchasePricePaise: z.number().int(),
  gstRateBps: z.number().int(),
  cessRateBps: z.number().int(),
  taxInclusive: z.boolean(),
  lowStockThresholdMilli: z.number().int(),
  currentStockMilli: z.number().int(),
  isLowStock: z.boolean(),
  updatedAt: z.number().int(),
});
export type ItemWithStockDto = z.infer<typeof ItemWithStockDtoSchema>;

export const StockMovementDtoSchema = z.object({
  id: z.string(),
  itemId: z.string(),
  sourceType: StockSourceTypeSchema,
  sourceId: z.string().nullable(),
  qtyDeltaMilli: z.number().int(),
  unitCostPaise: z.number().int(),
  notes: z.string(),
  occurredAt: z.number().int(),
});
export type StockMovementDto = z.infer<typeof StockMovementDtoSchema>;

export const InventorySummaryDtoSchema = z.object({
  totalItems: z.number().int(),
  lowStockCount: z.number().int(),
  outOfStockCount: z.number().int(),
  totalStockValuePaise: z.number().int(),
});
export type InventorySummaryDto = z.infer<typeof InventorySummaryDtoSchema>;

/* ─────────────────────────── Slice 3: Parties & Khata Ledger ─────────────────────────── */

export const PartyTypeSchema = z.enum(['CUSTOMER', 'SUPPLIER', 'BOTH']);
export type PartyType = z.infer<typeof PartyTypeSchema>;

export const PaymentDirectionSchema = z.enum(['IN', 'OUT']);
export type PaymentDirection = z.infer<typeof PaymentDirectionSchema>;

export const PaymentModeSchema = z.enum(['CASH', 'UPI', 'BANK', 'CHEQUE']);
export type PaymentMode = z.infer<typeof PaymentModeSchema>;

export const JournalRefTypeSchema = z.enum([
  'OPENING_BALANCE',
  'INVOICE',
  'PURCHASE_BILL',
  'PAYMENT_IN',
  'PAYMENT_OUT',
  'CREDIT_NOTE',
  'DEBIT_NOTE',
  'EXPENSE',
  'REVERSAL',
]);
export type JournalRefType = z.infer<typeof JournalRefTypeSchema>;

function validateOptionalPartyGstin(
  gstin: string | null | undefined,
  ctx: z.RefinementCtx,
): void {
  const trimmed = (gstin ?? '').trim();
  if (!trimmed) return;
  const check = validateGstin(trimmed);
  if (!check.valid) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['gstin'],
      message: check.error ?? 'Invalid GSTIN',
    });
  }
}

export const CreatePartyInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Party name is required').max(140),
    partyType: PartyTypeSchema.default('CUSTOMER'),
    phone: z.string().trim().max(24).default(''),
    gstin: z.string().trim().optional().nullable(),
    stateCode: z.string().regex(/^[0-9]{2}$/, 'Invalid state code').default('24'),
    billingAddress: z.string().trim().max(300).default(''),
    openingBalancePaise: z.number().int().default(0), // + Receivable (Lena Hai), - Payable (Dena Hai)
    creditLimitPaise: z.number().int().min(0).default(0),
    notes: z.string().trim().max(300).default(''),
  })
  .superRefine((data, ctx) => validateOptionalPartyGstin(data.gstin, ctx));
export type CreatePartyInput = z.infer<typeof CreatePartyInputSchema>;

export const UpdatePartyInputSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().trim().min(1, 'Party name is required').max(140),
    partyType: PartyTypeSchema,
    phone: z.string().trim().max(24).default(''),
    gstin: z.string().trim().optional().nullable(),
    stateCode: z.string().regex(/^[0-9]{2}$/, 'Invalid state code').default('24'),
    billingAddress: z.string().trim().max(300).default(''),
    creditLimitPaise: z.number().int().min(0).default(0),
    notes: z.string().trim().max(300).default(''),
  })
  .superRefine((data, ctx) => validateOptionalPartyGstin(data.gstin, ctx));
export type UpdatePartyInput = z.infer<typeof UpdatePartyInputSchema>;

export const ListPartiesInputSchema = z.object({
  query: z.string().trim().max(120).optional(),
  partyType: z.enum(['ALL', 'CUSTOMER', 'SUPPLIER', 'BOTH']).optional(),
  balanceFilter: z.enum(['ALL', 'RECEIVABLE', 'PAYABLE']).optional(),
  limit: z.number().int().min(1).max(500).optional(),
});
export type ListPartiesInput = z.infer<typeof ListPartiesInputSchema>;

export const PartyWithBalanceDtoSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string(),
  partyType: PartyTypeSchema,
  phone: z.string(),
  gstin: z.string().nullable(),
  stateCode: z.string(),
  billingAddress: z.string(),
  openingBalancePaise: z.number().int(),
  creditLimitPaise: z.number().int(),
  notes: z.string(),
  netBalancePaise: z.number().int(), // > 0 Receivable (Lena Hai), < 0 Payable (Dena Hai)
  overCreditLimit: z.boolean(),
  lastEntryAt: z.number().int().nullable(),
  updatedAt: z.number().int(),
});
export type PartyWithBalanceDto = z.infer<typeof PartyWithBalanceDtoSchema>;

export const RecordPaymentInputSchema = z.object({
  partyId: z.string().min(1),
  direction: PaymentDirectionSchema,
  mode: PaymentModeSchema.default('CASH'),
  amountPaise: z.number().int().positive('Payment amount must be greater than ₹0'),
  paymentDate: z.number().int().optional(),
  referenceNo: z.string().trim().max(80).default(''),
  notes: z.string().trim().max(300).default(''),
});
export type RecordPaymentInput = z.infer<typeof RecordPaymentInputSchema>;

export const VoidPaymentInputSchema = z.object({
  paymentId: z.string().min(1),
  reason: z.string().trim().min(1, 'Reason for voiding is required').max(200).default('Voided by user'),
});
export type VoidPaymentInput = z.infer<typeof VoidPaymentInputSchema>;

export const KhataStatementRowDtoSchema = z.object({
  journalEntryId: z.string(),
  entryDate: z.number().int(),
  refType: JournalRefTypeSchema,
  refId: z.string().nullable(),
  reversedEntryId: z.string().nullable(),
  narration: z.string(),
  debitPaise: z.number().int(),
  creditPaise: z.number().int(),
  runningBalancePaise: z.number().int(),
  paymentMode: PaymentModeSchema.nullable(),
  paymentStatus: z.enum(['POSTED', 'VOIDED']).nullable(),
  referenceNo: z.string().nullable(),
  canVoidPayment: z.boolean(),
});
export type KhataStatementRowDto = z.infer<typeof KhataStatementRowDtoSchema>;

export const PartyStatementDtoSchema = z.object({
  party: PartyWithBalanceDtoSchema,
  entries: z.array(KhataStatementRowDtoSchema),
  totalDebitPaise: z.number().int(),
  totalCreditPaise: z.number().int(),
  closingBalancePaise: z.number().int(),
});
export type PartyStatementDto = z.infer<typeof PartyStatementDtoSchema>;

export const AgeingBucketsDtoSchema = z.object({
  days0To30Paise: z.number().int(),
  days31To60Paise: z.number().int(),
  days60PlusPaise: z.number().int(),
});
export type AgeingBucketsDto = z.infer<typeof AgeingBucketsDtoSchema>;

export const KhataSummaryDtoSchema = z.object({
  totalParties: z.number().int(),
  customerCount: z.number().int(),
  supplierCount: z.number().int(),
  totalReceivablePaise: z.number().int(), // Lena Hai
  totalPayablePaise: z.number().int(), // Dena Hai (positive magnitude)
  netPositionPaise: z.number().int(), // receivable - payable
  receivableAgeing: AgeingBucketsDtoSchema,
  payableAgeing: AgeingBucketsDtoSchema,
});
export type KhataSummaryDto = z.infer<typeof KhataSummaryDtoSchema>;

/* ─────────────────────────── Slice 4: Sales Billing & GST Documents ─────────────────────────── */

export const SalesDocTypeSchema = z.enum([
  'TAX_INVOICE',
  'BILL_OF_SUPPLY',
  'ESTIMATE',
  'CREDIT_NOTE',
  'DEBIT_NOTE',
]);
export type SalesDocType = z.infer<typeof SalesDocTypeSchema>;

export const DocumentStatusSchema = z.enum([
  'DRAFT',
  'POSTED',
  'PARTIALLY_PAID',
  'PAID',
  'VOIDED',
  'CONVERTED',
]);
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

export const DiscountTypeSchema = z.enum(['FLAT', 'PERCENT']);

export const CreateDocumentLineInputSchema = z.object({
  itemId: z.string().nullable().optional(),
  description: z.string().trim().min(1, 'Line description is required').max(200),
  hsnSac: z
    .string()
    .trim()
    .refine((v) => v === '' || /^[0-9]{4,8}$/.test(v), 'HSN/SAC must be 4 to 8 digits')
    .default(''),
  qtyMilli: z.number().int().positive('Quantity must be greater than 0'),
  unit: ItemUnitSchema.default('PCS'),
  unitPricePaise: z.number().int().min(0),
  discountType: DiscountTypeSchema.default('FLAT'),
  discountValue: z.number().int().min(0).default(0),
  gstRateBps: z.number().int().min(0).max(2800).default(0),
  cessRateBps: z.number().int().min(0).max(10000).default(0),
  taxInclusive: z.boolean().default(false),
});
export type CreateDocumentLineInput = z.infer<typeof CreateDocumentLineInputSchema>;

export const CreateSalesDocumentInputSchema = z.object({
  docType: SalesDocTypeSchema,
  docDate: z.number().int().optional(),
  partyId: z.string().nullable().optional(),
  walkInPartyName: z.string().trim().max(120).optional(),
  placeOfSupplyState: z.string().regex(/^[0-9]{2}$/, 'Invalid Place of Supply state code').optional(),
  isRcm: z.boolean().default(false),
  applyRoundOff: z.boolean().default(true),
  sourceDocId: z.string().nullable().optional(),
  amountPaidPaise: z.number().int().min(0).default(0),
  paymentMode: PaymentModeSchema.default('CASH'),
  paymentReferenceNo: z.string().trim().max(80).default(''),
  notes: z.string().trim().max(400).default(''),
  lines: z.array(CreateDocumentLineInputSchema).min(1, 'Add at least one line item'),
});
export type CreateSalesDocumentInput = z.infer<typeof CreateSalesDocumentInputSchema>;

export const ListSalesDocumentsInputSchema = z.object({
  query: z.string().trim().max(120).optional(),
  docType: z.enum(['ALL', 'TAX_INVOICE', 'BILL_OF_SUPPLY', 'ESTIMATE', 'CREDIT_NOTE', 'DEBIT_NOTE']).optional(),
  status: z.enum(['ALL', 'POSTED', 'PARTIALLY_PAID', 'PAID', 'VOIDED', 'CONVERTED']).optional(),
  limit: z.number().int().min(1).max(300).optional(),
});
export type ListSalesDocumentsInput = z.infer<typeof ListSalesDocumentsInputSchema>;

export const ConvertEstimateInputSchema = z.object({
  estimateId: z.string().min(1),
  amountPaidPaise: z.number().int().min(0).default(0),
  paymentMode: PaymentModeSchema.default('CASH'),
  paymentReferenceNo: z.string().trim().max(80).default(''),
});
export type ConvertEstimateInput = z.infer<typeof ConvertEstimateInputSchema>;

export const SettleInvoicePaymentInputSchema = z.object({
  documentId: z.string().min(1),
  amountPaise: z.number().int().positive('Payment amount must be greater than ₹0'),
  mode: PaymentModeSchema.default('CASH'),
  paymentDate: z.number().int().optional(),
  referenceNo: z.string().trim().max(80).default(''),
  notes: z.string().trim().max(240).default(''),
});
export type SettleInvoicePaymentInput = z.infer<typeof SettleInvoicePaymentInputSchema>;

export const VoidSalesDocumentInputSchema = z.object({
  documentId: z.string().min(1),
  reason: z.string().trim().min(1, 'Reason for voiding is required').max(200).default('Voided by user'),
});
export type VoidSalesDocumentInput = z.infer<typeof VoidSalesDocumentInputSchema>;

export const DocumentLineDtoSchema = z.object({
  id: z.string(),
  lineIndex: z.number().int(),
  itemId: z.string().nullable(),
  description: z.string(),
  hsnSac: z.string(),
  qtyMilli: z.number().int(),
  unit: ItemUnitSchema,
  unitPricePaise: z.number().int(),
  discountType: DiscountTypeSchema,
  discountValue: z.number().int(),
  discountPaise: z.number().int(),
  taxInclusive: z.boolean(),
  taxableValuePaise: z.number().int(),
  gstRateBps: z.number().int(),
  cessRateBps: z.number().int(),
  cgstPaise: z.number().int(),
  sgstPaise: z.number().int(),
  igstPaise: z.number().int(),
  cessPaise: z.number().int(),
  lineTotalPaise: z.number().int(),
});
export type DocumentLineDto = z.infer<typeof DocumentLineDtoSchema>;

export const SalesDocumentDtoSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  docType: SalesDocTypeSchema,
  docNumber: z.string(),
  fyCode: z.string(),
  docDate: z.number().int(),
  partyId: z.string().nullable(),
  partyName: z.string(),
  partyGstin: z.string().nullable(),
  placeOfSupplyState: z.string(),
  isInterstate: z.boolean(),
  isRcm: z.boolean(),
  taxpayerTypeSnapshot: TaxpayerTypeSchema,
  status: DocumentStatusSchema,
  sourceDocId: z.string().nullable(),
  subtotalPaise: z.number().int(),
  discountPaise: z.number().int(),
  taxableValuePaise: z.number().int(),
  cgstPaise: z.number().int(),
  sgstPaise: z.number().int(),
  igstPaise: z.number().int(),
  cessPaise: z.number().int(),
  roundOffPaise: z.number().int(),
  grandTotalPaise: z.number().int(),
  amountPaidPaise: z.number().int(),
  balanceDuePaise: z.number().int(),
  irn: z.string().nullable().default(null),
  irnAckNo: z.string().nullable().default(null),
  irnAckDate: z.string().nullable().default(null),
  irnQrString: z.string().nullable().default(null),
  notes: z.string(),
  lines: z.array(DocumentLineDtoSchema),
  createdAt: z.number().int(),
});
export type SalesDocumentDto = z.infer<typeof SalesDocumentDtoSchema>;

export const SalesSummaryDtoSchema = z.object({
  totalInvoicesCount: z.number().int(),
  todaySalesPaise: z.number().int(),
  monthSalesPaise: z.number().int(),
  totalSalesPaise: z.number().int(),
  totalCollectedPaise: z.number().int(),
  totalUnpaidPaise: z.number().int(),
  openEstimatesCount: z.number().int(),
});
export type SalesSummaryDto = z.infer<typeof SalesSummaryDtoSchema>;

/* ─────────────────────────── Slice 5: Offline A4/A5 PDF & UPI QR ─────────────────────────── */

export const PdfPageSizeSchema = z.enum(['A4', 'A5']);
export type PdfPageSize = z.infer<typeof PdfPageSizeSchema>;

export const InvoicePdfRequestSchema = z.object({
  documentId: z.string().min(1),
  pageSize: PdfPageSizeSchema.default('A4'),
});
export type InvoicePdfRequest = z.infer<typeof InvoicePdfRequestSchema>;

export const InvoicePreviewResponseSchema = z.object({
  html: z.string(),
  docNumber: z.string(),
  pageSize: PdfPageSizeSchema,
  upiUri: z.string().nullable(),
});
export type InvoicePreviewResponse = z.infer<typeof InvoicePreviewResponseSchema>;

export const SavePdfResponseSchema = z.object({
  canceled: z.boolean(),
  savedPath: z.string().nullable(),
  blobKey: z.string().nullable(),
});
export type SavePdfResponse = z.infer<typeof SavePdfResponseSchema>;
