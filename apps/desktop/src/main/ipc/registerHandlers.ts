import { ipcMain } from 'electron';
import {
  GetSettingInputSchema,
  IPC_CHANNELS,
  SetSettingInputSchema,
  SystemHealthSchema,
  type AdjustStockInput,
  type AiProviderId,
  type AttachManualIrnInput,
  type CloudLoginInput,
  type CloudRegisterInput,
  type CommitVoiceActionInput,
  type ConfigurePinsInput,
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
  type SaveAiSettingsInput,
  type SaveWorkspaceInput,
  type SearchAutocompleteInput,
  type SettleInvoicePaymentInput,
  type SyncConfigureInput,
  type TtsTestInput,
  type UnlockWithPinInput,
  type UpdateItemInput,
  type UpdatePartyInput,
  type UpdatePoStatusInput,
  type UploadLogoInput,
  type VoidPaymentInput,
  type VoidSalesDocumentInput,
  type VoiceSubmitInput,
} from '@axiom/shared/ipc';
import { getLocalSetting, setLocalSetting, type DatabaseContext } from '../db/database';
import type { BlobStorageAdapter } from '../storage/blobStore';
import { RoleSessionManager } from '../security/roleGuard';
import { SyncEngine } from '../sync/syncEngine';
import { AIGateway } from '../ai/aiGateway';
import { VoiceOrchestrator } from '../ai/voiceOrchestrator';
import { TTSGateway } from '../tts/ttsGateway';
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
  roleSession: RoleSessionManager;
  syncEngine?: SyncEngine;
  aiGateway?: AIGateway;
  ttsGateway?: TTSGateway;
  voiceOrchestrator?: VoiceOrchestrator;
  appVersion: string;
  startedAtMs: number;
}

export type IpcHandlerMap = Record<string, (rawInput?: unknown) => unknown>;

/**
 * Pure map of every IPC channel to its handler with Main-process Role PIN guards enforced.
 * Exported so automated security tests can invoke privileged channels directly under STAFF role.
 */
export function createIpcHandlerMap({
  dbCtx,
  blobStore,
  roleSession,
  syncEngine = new SyncEngine(dbCtx),
  aiGateway = new AIGateway(dbCtx),
  ttsGateway = new TTSGateway(aiGateway.store),
  voiceOrchestrator = new VoiceOrchestrator(dbCtx, aiGateway, ttsGateway, roleSession),
  appVersion,
  startedAtMs,
}: HandlerDeps): IpcHandlerMap {
  return {
    /* ── System & Role PIN Auth (Always Accessible for Lock/Unlock) ── */
    [IPC_CHANNELS.SYSTEM_GET_HEALTH]: () =>
      SystemHealthSchema.parse({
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
      }),

    [IPC_CHANNELS.SYSTEM_GET_SETTING]: (rawInput) => {
      const { key } = GetSettingInputSchema.parse(rawInput);
      return getLocalSetting(dbCtx.db, key);
    },

    [IPC_CHANNELS.SYSTEM_SET_SETTING]: (rawInput) => {
      const { key, value } = SetSettingInputSchema.parse(rawInput);
      if (key === 'idle_lock_minutes') {
        roleSession.requireOwnerRole('change idle auto-lock settings');
      }
      setLocalSetting(dbCtx.db, key, value);
      return { ok: true as const };
    },

    [IPC_CHANNELS.AUTH_GET_SESSION]: () => roleSession.getSession(),

    [IPC_CHANNELS.AUTH_CONFIGURE_PINS]: (rawInput) =>
      roleSession.configurePins(rawInput as ConfigurePinsInput),

    [IPC_CHANNELS.AUTH_DISABLE_PINS]: () => roleSession.disablePins(),

    [IPC_CHANNELS.AUTH_UNLOCK_WITH_PIN]: (rawInput) =>
      roleSession.unlockWithPin(rawInput as UnlockWithPinInput),

    [IPC_CHANNELS.AUTH_LOCK]: () => roleSession.lock(),

    [IPC_CHANNELS.AUTH_SET_IDLE_LOCK_MINUTES]: (rawInput) => {
      const { minutes } = rawInput as { minutes: number };
      return roleSession.setIdleAutoLockMinutes(minutes);
    },

    /* ── Workspace & Taxpayer Regime (Write = Owner Only) ── */
    [IPC_CHANNELS.WORKSPACE_GET]: () => getActiveWorkspace(dbCtx),

    [IPC_CHANNELS.WORKSPACE_SAVE]: (rawInput) => {
      // Allow first-run onboarding when no workspace exists yet; require Owner once configured
      if (getActiveWorkspace(dbCtx)) {
        roleSession.requireOwnerRole('modify business profile or GST settings');
      }
      return saveWorkspace(dbCtx, rawInput as SaveWorkspaceInput);
    },

    [IPC_CHANNELS.WORKSPACE_UPLOAD_LOGO]: (rawInput) => {
      roleSession.requireOwnerRole('upload business logo');
      return uploadWorkspaceLogo(dbCtx, blobStore, rawInput as UploadLogoInput);
    },

    [IPC_CHANNELS.WORKSPACE_GET_LOGO_DATA_URL]: () => getWorkspaceLogoDataUrl(dbCtx, blobStore),

    /* ── Inventory (Staff = Read-Only Stock Lookup; Mutations = Owner Only) ── */
    [IPC_CHANNELS.INVENTORY_LIST]: (rawInput) => {
      roleSession.requireUnlocked();
      return listItems(dbCtx, (rawInput ?? {}) as ListItemsInput);
    },

    [IPC_CHANNELS.INVENTORY_SEARCH_AUTOCOMPLETE]: (rawInput) => {
      roleSession.requireUnlocked();
      return searchItemsAutocomplete(dbCtx, rawInput as SearchAutocompleteInput);
    },

    [IPC_CHANNELS.INVENTORY_CREATE_ITEM]: (rawInput) => {
      roleSession.requireOwnerRole('create inventory items');
      return createItem(dbCtx, rawInput as CreateItemInput);
    },

    [IPC_CHANNELS.INVENTORY_UPDATE_ITEM]: (rawInput) => {
      roleSession.requireOwnerRole('edit inventory items');
      return updateItem(dbCtx, rawInput as UpdateItemInput);
    },

    [IPC_CHANNELS.INVENTORY_DELETE_ITEM]: (rawInput) => {
      roleSession.requireOwnerRole('delete inventory items');
      return softDeleteItem(dbCtx, rawInput as { id: string });
    },

    [IPC_CHANNELS.INVENTORY_ADJUST_STOCK]: (rawInput) => {
      roleSession.requireOwnerRole('manually adjust stock quantities');
      return adjustItemStock(dbCtx, rawInput as AdjustStockInput);
    },

    [IPC_CHANNELS.INVENTORY_GET_MOVEMENTS]: (rawInput) => {
      roleSession.requireUnlocked();
      return getItemMovements(dbCtx, rawInput as { itemId: string; limit?: number });
    },

    [IPC_CHANNELS.INVENTORY_GET_SUMMARY]: () => {
      roleSession.requireUnlocked();
      return getInventorySummary(dbCtx);
    },

    /* ── Parties & Khata (Staff can view, create customer, receive Jama; Void/Delete/Payout = Owner) ── */
    [IPC_CHANNELS.KHATA_LIST_PARTIES]: (rawInput) => {
      roleSession.requireUnlocked();
      return listParties(dbCtx, (rawInput ?? {}) as ListPartiesInput);
    },

    [IPC_CHANNELS.KHATA_CREATE_PARTY]: (rawInput) => {
      roleSession.requireUnlocked();
      return createParty(dbCtx, rawInput as CreatePartyInput);
    },

    [IPC_CHANNELS.KHATA_UPDATE_PARTY]: (rawInput) => {
      roleSession.requireOwnerRole('edit party details');
      return updateParty(dbCtx, rawInput as UpdatePartyInput);
    },

    [IPC_CHANNELS.KHATA_DELETE_PARTY]: (rawInput) => {
      roleSession.requireOwnerRole('delete a party');
      return softDeleteParty(dbCtx, rawInput as { id: string });
    },

    [IPC_CHANNELS.KHATA_GET_STATEMENT]: (rawInput) => {
      roleSession.requireUnlocked();
      const { partyId } = rawInput as { partyId: string };
      return getPartyStatement(dbCtx, partyId);
    },

    [IPC_CHANNELS.KHATA_RECORD_PAYMENT]: (rawInput) => {
      roleSession.requireUnlocked();
      const input = rawInput as RecordPaymentInput;
      if (input.direction === 'OUT') {
        roleSession.requireOwnerRole('record outgoing supplier/party payouts');
      }
      return recordPayment(dbCtx, input, roleSession.getActiveRole());
    },

    [IPC_CHANNELS.KHATA_VOID_PAYMENT]: (rawInput) => {
      roleSession.requireOwnerRole('void a Khata payment');
      return voidPayment(dbCtx, rawInput as VoidPaymentInput, roleSession.getActiveRole());
    },

    [IPC_CHANNELS.KHATA_GET_SUMMARY]: () => {
      roleSession.requireUnlocked();
      return getKhataSummary(dbCtx);
    },

    /* ── Sales Billing (Staff can create/settle bills; Voiding = Owner Only) ── */
    [IPC_CHANNELS.BILLING_LIST_DOCUMENTS]: (rawInput) => {
      roleSession.requireUnlocked();
      return listSalesDocuments(dbCtx, (rawInput ?? {}) as ListSalesDocumentsInput);
    },

    [IPC_CHANNELS.BILLING_GET_DOCUMENT]: (rawInput) => {
      roleSession.requireUnlocked();
      const { documentId } = rawInput as { documentId: string };
      return getSalesDocument(dbCtx, documentId);
    },

    [IPC_CHANNELS.BILLING_CREATE_DOCUMENT]: (rawInput) => {
      roleSession.requireUnlocked();
      return createSalesDocument(
        dbCtx,
        rawInput as CreateSalesDocumentInput,
        roleSession.getActiveRole(),
      );
    },

    [IPC_CHANNELS.BILLING_CONVERT_ESTIMATE]: (rawInput) => {
      roleSession.requireUnlocked();
      return convertEstimateToInvoice(
        dbCtx,
        rawInput as ConvertEstimateInput,
        roleSession.getActiveRole(),
      );
    },

    [IPC_CHANNELS.BILLING_SETTLE_PAYMENT]: (rawInput) => {
      roleSession.requireUnlocked();
      return settleInvoicePayment(
        dbCtx,
        rawInput as SettleInvoicePaymentInput,
        roleSession.getActiveRole(),
      );
    },

    [IPC_CHANNELS.BILLING_VOID_DOCUMENT]: (rawInput) => {
      roleSession.requireOwnerRole('void a sales invoice or credit note');
      return voidSalesDocument(
        dbCtx,
        rawInput as VoidSalesDocumentInput,
        roleSession.getActiveRole(),
      );
    },

    [IPC_CHANNELS.BILLING_GET_SUMMARY]: () => {
      roleSession.requireUnlocked();
      return getSalesSummary(dbCtx);
    },

    /* ── Offline A4/A5 Invoice PDF & Native Print (Unlocked Staff + Owner) ── */
    [IPC_CHANNELS.PDF_GET_PREVIEW_HTML]: (rawInput) => {
      roleSession.requireUnlocked();
      return getInvoicePreview(dbCtx, blobStore, rawInput as InvoicePdfRequest);
    },

    [IPC_CHANNELS.PDF_GENERATE_BUFFER]: async (rawInput) => {
      roleSession.requireUnlocked();
      const res = await generateAndCacheInvoicePdf(dbCtx, blobStore, rawInput as InvoicePdfRequest);
      return { blobKey: res.blobKey, docNumber: res.docNumber, byteLength: res.buffer.byteLength };
    },

    [IPC_CHANNELS.PDF_SAVE_AS]: (rawInput) => {
      roleSession.requireUnlocked();
      return saveInvoicePdfWithDialog(dbCtx, blobStore, rawInput as InvoicePdfRequest);
    },

    [IPC_CHANNELS.PDF_PRINT]: (rawInput) => {
      roleSession.requireUnlocked();
      return printInvoiceNative(dbCtx, blobStore, rawInput as InvoicePdfRequest);
    },

    /* ── Purchases & POs (Writes/Voids = Owner Only) ── */
    [IPC_CHANNELS.PURCHASES_LIST_DOCUMENTS]: (rawInput) => {
      roleSession.requireUnlocked();
      return listPurchaseDocuments(dbCtx, (rawInput ?? {}) as ListPurchaseDocumentsInput);
    },

    [IPC_CHANNELS.PURCHASES_GET_DOCUMENT]: (rawInput) => {
      roleSession.requireUnlocked();
      const { documentId } = rawInput as { documentId: string };
      return hydratePurchaseDocument(dbCtx, documentId);
    },

    [IPC_CHANNELS.PURCHASES_CREATE_PO]: (rawInput) => {
      roleSession.requireOwnerRole('create Purchase Orders');
      return createPurchaseOrder(dbCtx, rawInput as CreatePurchaseOrderInput);
    },

    [IPC_CHANNELS.PURCHASES_UPDATE_PO_STATUS]: (rawInput) => {
      roleSession.requireOwnerRole('update Purchase Order status');
      return updatePurchaseOrderStatus(dbCtx, rawInput as UpdatePoStatusInput);
    },

    [IPC_CHANNELS.PURCHASES_CREATE_BILL]: (rawInput) => {
      roleSession.requireOwnerRole('post supplier Purchase Bills');
      return createPurchaseBill(
        dbCtx,
        rawInput as CreatePurchaseBillInput,
        roleSession.getActiveRole(),
      );
    },

    [IPC_CHANNELS.PURCHASES_SETTLE_PAYMENT]: (rawInput) => {
      roleSession.requireOwnerRole('record supplier bill payouts');
      return settlePurchasePayment(
        dbCtx,
        rawInput as SettleInvoicePaymentInput,
        roleSession.getActiveRole(),
      );
    },

    [IPC_CHANNELS.PURCHASES_VOID_BILL]: (rawInput) => {
      roleSession.requireOwnerRole('void a Purchase Bill');
      return voidPurchaseBill(
        dbCtx,
        rawInput as VoidSalesDocumentInput,
        roleSession.getActiveRole(),
      );
    },

    [IPC_CHANNELS.PURCHASES_GET_SUMMARY]: () => {
      roleSession.requireUnlocked();
      return getPurchaseSummary(dbCtx);
    },

    /* ── Expenses (Owner Only) ── */
    [IPC_CHANNELS.EXPENSES_LIST]: () => {
      roleSession.requireOwnerRole('view shop expenses');
      return listExpenses(dbCtx);
    },

    [IPC_CHANNELS.EXPENSES_CREATE]: (rawInput) => {
      roleSession.requireOwnerRole('record shop expenses');
      return createExpense(
        dbCtx,
        blobStore,
        rawInput as CreateExpenseInput,
        roleSession.getActiveRole(),
      );
    },

    [IPC_CHANNELS.EXPENSES_VOID]: (rawInput) => {
      roleSession.requireOwnerRole('void a shop expense');
      const { expenseId, reason } = rawInput as { expenseId: string; reason?: string };
      return voidExpense(dbCtx, expenseId, reason, roleSession.getActiveRole());
    },

    /* ── Reports (Daybook = Unlocked; P&L = Owner Only) ── */
    [IPC_CHANNELS.REPORTS_GET_DAYBOOK]: (rawInput) => {
      roleSession.requireUnlocked();
      return getDaybook(dbCtx, (rawInput ?? {}) as DateRangeInput);
    },

    [IPC_CHANNELS.REPORTS_GET_PNL]: (rawInput) => {
      roleSession.requireOwnerRole('view Profit & Loss reports');
      return getProfitAndLoss(dbCtx, (rawInput ?? {}) as DateRangeInput);
    },

    /* ── Export-Only GST Compliance & Manual IRN (Owner Only) ── */
    [IPC_CHANNELS.GST_GET_PERIOD_REPORT]: (rawInput) => {
      roleSession.requireOwnerRole('access GST compliance reports');
      return getGstPeriodReport(dbCtx, rawInput as GstPeriodInput);
    },

    [IPC_CHANNELS.GST_EXPORT_GSTR1]: (rawInput) => {
      roleSession.requireOwnerRole('export GSTR-1 files');
      return exportGstr1WithDialog(dbCtx, rawInput as ExportGstr1Input);
    },

    [IPC_CHANNELS.GST_EXPORT_GSTR3B]: (rawInput) => {
      roleSession.requireOwnerRole('export GSTR-3B files');
      return exportGstr3bWithDialog(dbCtx, rawInput as ExportGstr3bInput);
    },

    [IPC_CHANNELS.GST_EXPORT_NIC_EINVOICE]: (rawInput) => {
      roleSession.requireOwnerRole('export NIC e-Invoice JSON');
      return exportNicEInvoiceWithDialog(dbCtx, rawInput as ExportNicEInvoiceInput);
    },

    [IPC_CHANNELS.GST_ATTACH_MANUAL_IRN]: (rawInput) => {
      roleSession.requireOwnerRole('attach manual IRN details');
      return attachManualIrn(dbCtx, rawInput as AttachManualIrnInput);
    },

    /* ── Cloud Auth & Bidirectional HLC Sync (Config/Auth = Owner Only; Sync Trigger = Unlocked) ── */
    [IPC_CHANNELS.SYNC_GET_STATUS]: () => syncEngine.getStatus(),

    [IPC_CHANNELS.SYNC_CONFIGURE]: (rawInput) => {
      roleSession.requireOwnerRole('configure Cloud Sync or device invoice suffix');
      return syncEngine.configure(rawInput as SyncConfigureInput);
    },

    [IPC_CHANNELS.SYNC_REGISTER]: (rawInput) => {
      roleSession.requireOwnerRole('register a Cloud Sync account');
      return syncEngine.register(rawInput as CloudRegisterInput);
    },

    [IPC_CHANNELS.SYNC_LOGIN]: (rawInput) => {
      roleSession.requireOwnerRole('sign in to Cloud Sync');
      return syncEngine.login(rawInput as CloudLoginInput);
    },

    [IPC_CHANNELS.SYNC_LOGIN_GOOGLE]: () => {
      roleSession.requireOwnerRole('sign in to Cloud Sync with Google');
      return syncEngine.loginWithGoogleInteractive();
    },

    [IPC_CHANNELS.SYNC_LOGOUT]: () => {
      roleSession.requireOwnerRole('sign out of Cloud Sync');
      return syncEngine.logout();
    },

    [IPC_CHANNELS.SYNC_NOW]: () => {
      roleSession.requireUnlocked();
      return syncEngine.syncNow();
    },

    /* ── Slice 10: BYOK AI & TTS Gateway (Config/Keys = Owner Only; Never returns raw secrets) ── */
    [IPC_CHANNELS.AI_GET_CONFIG]: () => {
      roleSession.requireOwnerRole('view AI provider and API key settings');
      return aiGateway.getConfig();
    },

    [IPC_CHANNELS.AI_SAVE_CONFIG]: (rawInput) => {
      roleSession.requireOwnerRole('modify AI provider keys or fallback chain');
      return aiGateway.saveConfig(rawInput as SaveAiSettingsInput);
    },

    [IPC_CHANNELS.AI_TEST_PROVIDER]: (rawInput) => {
      roleSession.requireOwnerRole('test AI provider connections');
      const { providerId } = rawInput as { providerId: AiProviderId };
      return aiGateway.testProvider(providerId);
    },

    [IPC_CHANNELS.AI_SIMULATE_FAILOVER]: () => {
      roleSession.requireOwnerRole('run AI failover simulation');
      return aiGateway.simulateFailover();
    },

    [IPC_CHANNELS.TTS_TEST_SAMPLE]: (rawInput) => {
      roleSession.requireUnlocked();
      return ttsGateway.synthesize(rawInput as TtsTestInput);
    },

    /* ── Slice 11: Multilingual Voice Assistant (Role-aware + Mandatory Write Confirmation Tokens) ── */
    [IPC_CHANNELS.VOICE_SUBMIT]: (rawInput) =>
      voiceOrchestrator.handleVoiceTurn(rawInput as VoiceSubmitInput),

    [IPC_CHANNELS.VOICE_COMMIT_ACTION]: (rawInput) =>
      voiceOrchestrator.commitConfirmedAction(rawInput as CommitVoiceActionInput),

    [IPC_CHANNELS.VOICE_CANCEL_ACTION]: (rawInput) => {
      const { confirmationToken } = rawInput as { confirmationToken: string };
      return voiceOrchestrator.cancelProposedAction(confirmationToken);
    },
  };
}

export function registerIpcHandlers(deps: HandlerDeps): void {
  const handlers = createIpcHandlerMap(deps);
  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.handle(channel, (_event, rawInput: unknown) => handler(rawInput));
  }
}
