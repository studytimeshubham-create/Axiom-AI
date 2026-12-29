import { ipcMain } from 'electron';
import {
  GetSettingInputSchema,
  IPC_CHANNELS,
  SetSettingInputSchema,
  SystemHealthSchema,
  type AdjustStockInput,
  type AttachManualIrnInput,
  type ConvertEstimateInput,
  type CreateExpenseInput,
  type CreateItemInput,
  type CreatePartyInput,
  type CreatePurchaseBillInput,
  type CreatePurchaseOrderInput,
  type CreateSalesDocumentInput,
  type DateRangeInput,
  type ExportGstr1Input,
  type ExportGstr3bInput,
  type ExportNicEInvoiceInput,
  type GstPeriodInput,
  type InvoicePdfRequest,
  type ListItemsInput,
  type ListPartiesInput,
  type ListPurchaseDocumentsInput,
  type ListSalesDocumentsInput,
  type RecordPaymentInput,
  type SaveWorkspaceInput,
  type SearchAutocompleteInput,
  type SettleInvoicePaymentInput,
  type UpdateItemInput,
  type UpdatePartyInput,
  type UpdatePoStatusInput,
  type UploadLogoInput,
  type VoidPaymentInput,
  type VoidSalesDocumentInput,
} from '@axiom/shared/ipc';
import { getLocalSetting, setLocalSetting, type DatabaseContext } from '../db/database';
import type { BlobStorageAdapter } from '../storage/blobStore';
import {
  getActiveWorkspace,
  getWorkspaceLogoDataUrl,
  saveWorkspace,
  uploadWorkspaceLogo,
} from '../domain/workspaceService';
import {
  adjustItemStock,
  createItem,
  getInventorySummary,
  getItemMovements,
  listItems,
  searchItemsAutocomplete,
  softDeleteItem,
  updateItem,
} from '../domain/inventoryService';
import {
  createParty,
  getKhataSummary,
  getPartyStatement,
  listParties,
  recordPayment,
  softDeleteParty,
  updateParty,
  voidPayment,
} from '../domain/khataService';
import {
  convertEstimateToInvoice,
  createSalesDocument,
  getSalesDocument,
  getSalesSummary,
  listSalesDocuments,
  settleInvoicePayment,
  voidSalesDocument,
} from '../domain/billingService';
import {
  generateAndCacheInvoicePdf,
  getInvoicePreview,
  printInvoiceNative,
  saveInvoicePdfWithDialog,
} from '../pdf/invoicePdfService';
import {
  createPurchaseBill,
  createPurchaseOrder,
  getPurchaseSummary,
  hydratePurchaseDocument,
  listPurchaseDocuments,
  settlePurchasePayment,
  updatePurchaseOrderStatus,
  voidPurchaseBill,
} from '../domain/purchaseService';
import {
  createExpense,
  getDaybook,
  getProfitAndLoss,
  listExpenses,
  voidExpense,
} from '../domain/reportsService';
import {
  attachManualIrn,
  exportGstr1WithDialog,
  exportGstr3bWithDialog,
  exportNicEInvoiceWithDialog,
  getGstPeriodReport,
} from '../domain/gstComplianceService';

export interface HandlerDeps {
  dbCtx: DatabaseContext;
  blobStore: BlobStorageAdapter;
  appVersion: string;
  startedAtMs: number;
}

export function registerIpcHandlers({
  dbCtx,
  blobStore,
  appVersion,
  startedAtMs,
}: HandlerDeps): void {
  /* ── System ── */
  ipcMain.handle(IPC_CHANNELS.SYSTEM_GET_HEALTH, () => {
    return SystemHealthSchema.parse({
      appVersion,
      electronVersion: process.versions.electron ?? 'unknown',
      nodeVersion: process.versions.node,
      platform: process.platform,
      dbPath: dbCtx.dbPath,
      journalMode: dbCtx.journalMode,
      foreignKeysEnabled: dbCtx.foreignKeysEnabled,
      synchronousMode: dbCtx.synchronousMode,
      migrationsApplied: dbCtx.migrationsApplied,
      deviceId: dbCtx.deviceId,
      blobStorePath: blobStore.rootPath,
      blobStoreMode: blobStore.mode,
      uptimeMs: Math.max(0, Date.now() - startedAtMs),
    });
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_GET_SETTING, (_event, rawInput: unknown) => {
    const { key } = GetSettingInputSchema.parse(rawInput);
    return getLocalSetting(dbCtx.db, key);
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_SET_SETTING, (_event, rawInput: unknown) => {
    const { key, value } = SetSettingInputSchema.parse(rawInput);
    setLocalSetting(dbCtx.db, key, value);
    return { ok: true as const };
  });

  /* ── Workspace & Taxpayer Regime ── */
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_GET, () => getActiveWorkspace(dbCtx));

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_SAVE, (_event, rawInput: unknown) =>
    saveWorkspace(dbCtx, rawInput as SaveWorkspaceInput),
  );

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_UPLOAD_LOGO, (_event, rawInput: unknown) =>
    uploadWorkspaceLogo(dbCtx, blobStore, rawInput as UploadLogoInput),
  );

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_GET_LOGO_DATA_URL, () =>
    getWorkspaceLogoDataUrl(dbCtx, blobStore),
  );

  /* ── Inventory & Stock Movements ── */
  ipcMain.handle(IPC_CHANNELS.INVENTORY_LIST, (_event, rawInput: unknown) =>
    listItems(dbCtx, (rawInput ?? {}) as ListItemsInput),
  );

  ipcMain.handle(IPC_CHANNELS.INVENTORY_SEARCH_AUTOCOMPLETE, (_event, rawInput: unknown) =>
    searchItemsAutocomplete(dbCtx, rawInput as SearchAutocompleteInput),
  );

  ipcMain.handle(IPC_CHANNELS.INVENTORY_CREATE_ITEM, (_event, rawInput: unknown) =>
    createItem(dbCtx, rawInput as CreateItemInput),
  );

  ipcMain.handle(IPC_CHANNELS.INVENTORY_UPDATE_ITEM, (_event, rawInput: unknown) =>
    updateItem(dbCtx, rawInput as UpdateItemInput),
  );

  ipcMain.handle(IPC_CHANNELS.INVENTORY_DELETE_ITEM, (_event, rawInput: unknown) =>
    softDeleteItem(dbCtx, rawInput as { id: string }),
  );

  ipcMain.handle(IPC_CHANNELS.INVENTORY_ADJUST_STOCK, (_event, rawInput: unknown) =>
    adjustItemStock(dbCtx, rawInput as AdjustStockInput),
  );

  ipcMain.handle(IPC_CHANNELS.INVENTORY_GET_MOVEMENTS, (_event, rawInput: unknown) =>
    getItemMovements(dbCtx, rawInput as { itemId: string; limit?: number }),
  );

  ipcMain.handle(IPC_CHANNELS.INVENTORY_GET_SUMMARY, () => getInventorySummary(dbCtx));

  /* ── Parties & Khata Ledger ── */
  ipcMain.handle(IPC_CHANNELS.KHATA_LIST_PARTIES, (_event, rawInput: unknown) =>
    listParties(dbCtx, (rawInput ?? {}) as ListPartiesInput),
  );

  ipcMain.handle(IPC_CHANNELS.KHATA_CREATE_PARTY, (_event, rawInput: unknown) =>
    createParty(dbCtx, rawInput as CreatePartyInput),
  );

  ipcMain.handle(IPC_CHANNELS.KHATA_UPDATE_PARTY, (_event, rawInput: unknown) =>
    updateParty(dbCtx, rawInput as UpdatePartyInput),
  );

  ipcMain.handle(IPC_CHANNELS.KHATA_DELETE_PARTY, (_event, rawInput: unknown) =>
    softDeleteParty(dbCtx, rawInput as { id: string }),
  );

  ipcMain.handle(IPC_CHANNELS.KHATA_GET_STATEMENT, (_event, rawInput: unknown) => {
    const { partyId } = rawInput as { partyId: string };
    return getPartyStatement(dbCtx, partyId);
  });

  ipcMain.handle(IPC_CHANNELS.KHATA_RECORD_PAYMENT, (_event, rawInput: unknown) =>
    recordPayment(dbCtx, rawInput as RecordPaymentInput),
  );

  ipcMain.handle(IPC_CHANNELS.KHATA_VOID_PAYMENT, (_event, rawInput: unknown) =>
    voidPayment(dbCtx, rawInput as VoidPaymentInput),
  );

  ipcMain.handle(IPC_CHANNELS.KHATA_GET_SUMMARY, () => getKhataSummary(dbCtx));

  /* ── Sales Billing & GST Documents ── */
  ipcMain.handle(IPC_CHANNELS.BILLING_LIST_DOCUMENTS, (_event, rawInput: unknown) =>
    listSalesDocuments(dbCtx, (rawInput ?? {}) as ListSalesDocumentsInput),
  );

  ipcMain.handle(IPC_CHANNELS.BILLING_GET_DOCUMENT, (_event, rawInput: unknown) => {
    const { documentId } = rawInput as { documentId: string };
    return getSalesDocument(dbCtx, documentId);
  });

  ipcMain.handle(IPC_CHANNELS.BILLING_CREATE_DOCUMENT, (_event, rawInput: unknown) =>
    createSalesDocument(dbCtx, rawInput as CreateSalesDocumentInput),
  );

  ipcMain.handle(IPC_CHANNELS.BILLING_CONVERT_ESTIMATE, (_event, rawInput: unknown) =>
    convertEstimateToInvoice(dbCtx, rawInput as ConvertEstimateInput),
  );

  ipcMain.handle(IPC_CHANNELS.BILLING_SETTLE_PAYMENT, (_event, rawInput: unknown) =>
    settleInvoicePayment(dbCtx, rawInput as SettleInvoicePaymentInput),
  );

  ipcMain.handle(IPC_CHANNELS.BILLING_VOID_DOCUMENT, (_event, rawInput: unknown) =>
    voidSalesDocument(dbCtx, rawInput as VoidSalesDocumentInput),
  );

  ipcMain.handle(IPC_CHANNELS.BILLING_GET_SUMMARY, () => getSalesSummary(dbCtx));

  /* ── Offline A4/A5 Invoice PDF & Native Print ── */
  ipcMain.handle(IPC_CHANNELS.PDF_GET_PREVIEW_HTML, (_event, rawInput: unknown) =>
    getInvoicePreview(dbCtx, blobStore, rawInput as InvoicePdfRequest),
  );

  ipcMain.handle(IPC_CHANNELS.PDF_GENERATE_BUFFER, async (_event, rawInput: unknown) => {
    const res = await generateAndCacheInvoicePdf(dbCtx, blobStore, rawInput as InvoicePdfRequest);
    return { blobKey: res.blobKey, docNumber: res.docNumber, byteLength: res.buffer.byteLength };
  });

  ipcMain.handle(IPC_CHANNELS.PDF_SAVE_AS, (_event, rawInput: unknown) =>
    saveInvoicePdfWithDialog(dbCtx, blobStore, rawInput as InvoicePdfRequest),
  );

  ipcMain.handle(IPC_CHANNELS.PDF_PRINT, (_event, rawInput: unknown) =>
    printInvoiceNative(dbCtx, blobStore, rawInput as InvoicePdfRequest),
  );

  /* ── Purchases & Purchase Orders ── */
  ipcMain.handle(IPC_CHANNELS.PURCHASES_LIST_DOCUMENTS, (_event, rawInput: unknown) =>
    listPurchaseDocuments(dbCtx, (rawInput ?? {}) as ListPurchaseDocumentsInput),
  );

  ipcMain.handle(IPC_CHANNELS.PURCHASES_GET_DOCUMENT, (_event, rawInput: unknown) => {
    const { documentId } = rawInput as { documentId: string };
    return hydratePurchaseDocument(dbCtx, documentId);
  });

  ipcMain.handle(IPC_CHANNELS.PURCHASES_CREATE_PO, (_event, rawInput: unknown) =>
    createPurchaseOrder(dbCtx, rawInput as CreatePurchaseOrderInput),
  );

  ipcMain.handle(IPC_CHANNELS.PURCHASES_UPDATE_PO_STATUS, (_event, rawInput: unknown) =>
    updatePurchaseOrderStatus(dbCtx, rawInput as UpdatePoStatusInput),
  );

  ipcMain.handle(IPC_CHANNELS.PURCHASES_CREATE_BILL, (_event, rawInput: unknown) =>
    createPurchaseBill(dbCtx, rawInput as CreatePurchaseBillInput),
  );

  ipcMain.handle(IPC_CHANNELS.PURCHASES_SETTLE_PAYMENT, (_event, rawInput: unknown) =>
    settlePurchasePayment(dbCtx, rawInput as SettleInvoicePaymentInput),
  );

  ipcMain.handle(IPC_CHANNELS.PURCHASES_VOID_BILL, (_event, rawInput: unknown) =>
    voidPurchaseBill(dbCtx, rawInput as VoidSalesDocumentInput),
  );

  ipcMain.handle(IPC_CHANNELS.PURCHASES_GET_SUMMARY, () => getPurchaseSummary(dbCtx));

  /* ── Expenses ── */
  ipcMain.handle(IPC_CHANNELS.EXPENSES_LIST, () => listExpenses(dbCtx));

  ipcMain.handle(IPC_CHANNELS.EXPENSES_CREATE, (_event, rawInput: unknown) =>
    createExpense(dbCtx, blobStore, rawInput as CreateExpenseInput),
  );

  ipcMain.handle(IPC_CHANNELS.EXPENSES_VOID, (_event, rawInput: unknown) => {
    const { expenseId, reason } = rawInput as { expenseId: string; reason?: string };
    return voidExpense(dbCtx, expenseId, reason);
  });

  /* ── Daybook & Profit & Loss ── */
  ipcMain.handle(IPC_CHANNELS.REPORTS_GET_DAYBOOK, (_event, rawInput: unknown) =>
    getDaybook(dbCtx, (rawInput ?? {}) as DateRangeInput),
  );

  ipcMain.handle(IPC_CHANNELS.REPORTS_GET_PNL, (_event, rawInput: unknown) =>
    getProfitAndLoss(dbCtx, (rawInput ?? {}) as DateRangeInput),
  );

  /* ── Export-Only GST Compliance & Manual IRN ── */
  ipcMain.handle(IPC_CHANNELS.GST_GET_PERIOD_REPORT, (_event, rawInput: unknown) =>
    getGstPeriodReport(dbCtx, rawInput as GstPeriodInput),
  );

  ipcMain.handle(IPC_CHANNELS.GST_EXPORT_GSTR1, (_event, rawInput: unknown) =>
    exportGstr1WithDialog(dbCtx, rawInput as ExportGstr1Input),
  );

  ipcMain.handle(IPC_CHANNELS.GST_EXPORT_GSTR3B, (_event, rawInput: unknown) =>
    exportGstr3bWithDialog(dbCtx, rawInput as ExportGstr3bInput),
  );

  ipcMain.handle(IPC_CHANNELS.GST_EXPORT_NIC_EINVOICE, (_event, rawInput: unknown) =>
    exportNicEInvoiceWithDialog(dbCtx, rawInput as ExportNicEInvoiceInput),
  );

  ipcMain.handle(IPC_CHANNELS.GST_ATTACH_MANUAL_IRN, (_event, rawInput: unknown) =>
    attachManualIrn(dbCtx, rawInput as AttachManualIrnInput),
  );
}
