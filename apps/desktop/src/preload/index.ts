import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '@axiom/shared/channels';
import type { GstPeriodReport } from '@axiom/shared';
import type {
  AdjustStockInput,
  AiProviderId,
  AiSettingsDto,
  AllowedSettingKey,
  AttachManualIrnInput,
  CloudLoginInput,
  CloudRegisterInput,
  CloudSyncStatusDto,
  CommitVoiceActionInput,
  CommitVoiceActionResponse,
  ConfigurePinsInput,
  ConvertEstimateInput,
  CreateExpenseInput,
  CreateItemInput,
  CreatePartyInput,
  CreatePurchaseBillInput,
  CreatePurchaseOrderInput,
  CreateSalesDocumentInput,
  DateRangeInput,
  DaybookReportDto,
  ExpenseDto,
  ExportFileResult,
  ExportGstr1Input,
  ExportGstr3bInput,
  ExportNicEInvoiceInput,
  FailoverSimulationResult,
  GstPeriodInput,
  InventorySummaryDto,
  InvoicePdfRequest,
  InvoicePreviewResponse,
  ItemWithStockDto,
  KhataSummaryDto,
  ListItemsInput,
  ListPartiesInput,
  ListPurchaseDocumentsInput,
  ListSalesDocumentsInput,
  PartyStatementDto,
  PartyWithBalanceDto,
  ProfitAndLossDto,
  ProviderHealthResult,
  PurchaseDocumentDto,
  PurchaseSummaryDto,
  RecordPaymentInput,
  RoleSessionDto,
  SalesDocumentDto,
  SalesSummaryDto,
  SaveAiSettingsInput,
  SavePdfResponse,
  SaveWorkspaceInput,
  SearchAutocompleteInput,
  SettleInvoicePaymentInput,
  StockMovementDto,
  SyncConfigureInput,
  SyncNowResultDto,
  SystemHealth,
  ThemeMode,
  TtsSynthesizeResult,
  TtsTestInput,
  UnlockWithPinInput,
  UpdateItemInput,
  UpdatePartyInput,
  UpdatePoStatusInput,
  UploadLogoInput,
  VoidPaymentInput,
  VoidSalesDocumentInput,
  VoiceSubmitInput,
  VoiceTurnResponse,
  WorkspaceDto,
} from '@axiom/shared/ipc';

export interface AxiomBridge {
  system: {
    getHealth: () => Promise<SystemHealth>;
    getSetting: <T = ThemeMode | boolean>(key: AllowedSettingKey) => Promise<T | null>;
    setSetting: (
      key: AllowedSettingKey,
      value: ThemeMode | boolean | number,
    ) => Promise<{ ok: true }>;
  };
  auth: {
    getSession: () => Promise<RoleSessionDto>;
    configurePins: (input: ConfigurePinsInput) => Promise<RoleSessionDto>;
    disablePins: () => Promise<RoleSessionDto>;
    unlockWithPin: (input: UnlockWithPinInput) => Promise<RoleSessionDto>;
    lock: () => Promise<RoleSessionDto>;
    setIdleLockMinutes: (minutes: number) => Promise<RoleSessionDto>;
  };
  workspace: {
    get: () => Promise<WorkspaceDto | null>;
    save: (input: SaveWorkspaceInput) => Promise<WorkspaceDto>;
    uploadLogo: (input: UploadLogoInput) => Promise<{ logoBlobKey: string; dataUrl: string }>;
    getLogoDataUrl: () => Promise<string | null>;
  };
  inventory: {
    list: (input?: ListItemsInput) => Promise<ItemWithStockDto[]>;
    searchAutocomplete: (input: SearchAutocompleteInput) => Promise<ItemWithStockDto[]>;
    createItem: (input: CreateItemInput) => Promise<ItemWithStockDto>;
    updateItem: (input: UpdateItemInput) => Promise<ItemWithStockDto>;
    deleteItem: (id: string) => Promise<{ ok: true }>;
    adjustStock: (input: AdjustStockInput) => Promise<ItemWithStockDto>;
    getMovements: (itemId: string, limit?: number) => Promise<StockMovementDto[]>;
    getSummary: () => Promise<InventorySummaryDto>;
  };
  khata: {
    listParties: (input?: ListPartiesInput) => Promise<PartyWithBalanceDto[]>;
    createParty: (input: CreatePartyInput) => Promise<PartyWithBalanceDto>;
    updateParty: (input: UpdatePartyInput) => Promise<PartyWithBalanceDto>;
    deleteParty: (id: string) => Promise<{ ok: true }>;
    getStatement: (partyId: string) => Promise<PartyStatementDto>;
    recordPayment: (
      input: RecordPaymentInput,
    ) => Promise<{ paymentId: string; journalEntryId: string; party: PartyWithBalanceDto }>;
    voidPayment: (
      input: VoidPaymentInput,
    ) => Promise<{ reversalEntryId: string; party: PartyWithBalanceDto }>;
    getSummary: () => Promise<KhataSummaryDto>;
  };
  billing: {
    listDocuments: (input?: ListSalesDocumentsInput) => Promise<SalesDocumentDto[]>;
    getDocument: (documentId: string) => Promise<SalesDocumentDto>;
    createDocument: (input: CreateSalesDocumentInput) => Promise<SalesDocumentDto>;
    convertEstimate: (input: ConvertEstimateInput) => Promise<SalesDocumentDto>;
    settlePayment: (input: SettleInvoicePaymentInput) => Promise<SalesDocumentDto>;
    voidDocument: (input: VoidSalesDocumentInput) => Promise<SalesDocumentDto>;
    getSummary: () => Promise<SalesSummaryDto>;
  };
  pdf: {
    getPreviewHtml: (input: InvoicePdfRequest) => Promise<InvoicePreviewResponse>;
    generateAndCache: (
      input: InvoicePdfRequest,
    ) => Promise<{ blobKey: string; docNumber: string; byteLength: number }>;
    saveAs: (input: InvoicePdfRequest) => Promise<SavePdfResponse>;
    print: (input: InvoicePdfRequest) => Promise<{ printed: boolean }>;
  };
  purchases: {
    listDocuments: (input?: ListPurchaseDocumentsInput) => Promise<PurchaseDocumentDto[]>;
    getDocument: (documentId: string) => Promise<PurchaseDocumentDto>;
    createPo: (input: CreatePurchaseOrderInput) => Promise<PurchaseDocumentDto>;
    updatePoStatus: (input: UpdatePoStatusInput) => Promise<PurchaseDocumentDto>;
    createBill: (input: CreatePurchaseBillInput) => Promise<PurchaseDocumentDto>;
    settlePayment: (input: SettleInvoicePaymentInput) => Promise<PurchaseDocumentDto>;
    voidBill: (input: VoidSalesDocumentInput) => Promise<PurchaseDocumentDto>;
    getSummary: () => Promise<PurchaseSummaryDto>;
  };
  expenses: {
    list: () => Promise<ExpenseDto[]>;
    create: (input: CreateExpenseInput) => Promise<ExpenseDto>;
    void: (expenseId: string, reason?: string) => Promise<ExpenseDto>;
  };
  reports: {
    getDaybook: (range?: DateRangeInput) => Promise<DaybookReportDto>;
    getPnL: (range?: DateRangeInput) => Promise<ProfitAndLossDto>;
  };
  gst: {
    getPeriodReport: (input: GstPeriodInput) => Promise<GstPeriodReport>;
    exportGstr1: (input: ExportGstr1Input) => Promise<ExportFileResult>;
    exportGstr3b: (input: ExportGstr3bInput) => Promise<ExportFileResult>;
    exportNicEInvoice: (input: ExportNicEInvoiceInput) => Promise<ExportFileResult>;
    attachManualIrn: (input: AttachManualIrnInput) => Promise<SalesDocumentDto>;
  };
  sync: {
    getStatus: () => Promise<CloudSyncStatusDto>;
    configure: (input: SyncConfigureInput) => Promise<CloudSyncStatusDto>;
    register: (input: CloudRegisterInput) => Promise<CloudSyncStatusDto>;
    login: (input: CloudLoginInput) => Promise<CloudSyncStatusDto>;
    loginGoogle: () => Promise<CloudSyncStatusDto>;
    logout: () => Promise<CloudSyncStatusDto>;
    syncNow: () => Promise<SyncNowResultDto>;
  };
  ai: {
    getConfig: () => Promise<AiSettingsDto>;
    saveConfig: (input: SaveAiSettingsInput) => Promise<AiSettingsDto>;
    testProvider: (providerId: AiProviderId) => Promise<ProviderHealthResult>;
    simulateFailover: () => Promise<FailoverSimulationResult>;
    testTtsSample: (input: TtsTestInput) => Promise<TtsSynthesizeResult>;
  };
  voice: {
    submit: (input: VoiceSubmitInput) => Promise<VoiceTurnResponse>;
    commitConfirmedAction: (input: CommitVoiceActionInput) => Promise<CommitVoiceActionResponse>;
    cancelProposedAction: (confirmationToken: string) => Promise<{ ok: true }>;
  };
}

const axiomBridge: AxiomBridge = {
  system: {
    getHealth: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_GET_HEALTH),
    getSetting: (key) => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_GET_SETTING, { key }),
    setSetting: (key, value) =>
      ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_SET_SETTING, { key, value }),
  },
  auth: {
    getSession: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_GET_SESSION),
    configurePins: (input) => ipcRenderer.invoke(IPC_CHANNELS.AUTH_CONFIGURE_PINS, input),
    disablePins: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_DISABLE_PINS),
    unlockWithPin: (input) => ipcRenderer.invoke(IPC_CHANNELS.AUTH_UNLOCK_WITH_PIN, input),
    lock: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_LOCK),
    setIdleLockMinutes: (minutes) =>
      ipcRenderer.invoke(IPC_CHANNELS.AUTH_SET_IDLE_LOCK_MINUTES, { minutes }),
  },
  workspace: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_GET),
    save: (input) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_SAVE, input),
    uploadLogo: (input) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_UPLOAD_LOGO, input),
    getLogoDataUrl: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_GET_LOGO_DATA_URL),
  },
  inventory: {
    list: (input) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_LIST, input ?? {}),
    searchAutocomplete: (input) =>
      ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_SEARCH_AUTOCOMPLETE, input),
    createItem: (input) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_CREATE_ITEM, input),
    updateItem: (input) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_UPDATE_ITEM, input),
    deleteItem: (id) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_DELETE_ITEM, { id }),
    adjustStock: (input) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_ADJUST_STOCK, input),
    getMovements: (itemId, limit) =>
      ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_GET_MOVEMENTS, { itemId, limit }),
    getSummary: () => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_GET_SUMMARY),
  },
  khata: {
    listParties: (input) => ipcRenderer.invoke(IPC_CHANNELS.KHATA_LIST_PARTIES, input ?? {}),
    createParty: (input) => ipcRenderer.invoke(IPC_CHANNELS.KHATA_CREATE_PARTY, input),
    updateParty: (input) => ipcRenderer.invoke(IPC_CHANNELS.KHATA_UPDATE_PARTY, input),
    deleteParty: (id) => ipcRenderer.invoke(IPC_CHANNELS.KHATA_DELETE_PARTY, { id }),
    getStatement: (partyId) => ipcRenderer.invoke(IPC_CHANNELS.KHATA_GET_STATEMENT, { partyId }),
    recordPayment: (input) => ipcRenderer.invoke(IPC_CHANNELS.KHATA_RECORD_PAYMENT, input),
    voidPayment: (input) => ipcRenderer.invoke(IPC_CHANNELS.KHATA_VOID_PAYMENT, input),
    getSummary: () => ipcRenderer.invoke(IPC_CHANNELS.KHATA_GET_SUMMARY),
  },
  billing: {
    listDocuments: (input) => ipcRenderer.invoke(IPC_CHANNELS.BILLING_LIST_DOCUMENTS, input ?? {}),
    getDocument: (documentId) =>
      ipcRenderer.invoke(IPC_CHANNELS.BILLING_GET_DOCUMENT, { documentId }),
    createDocument: (input) => ipcRenderer.invoke(IPC_CHANNELS.BILLING_CREATE_DOCUMENT, input),
    convertEstimate: (input) => ipcRenderer.invoke(IPC_CHANNELS.BILLING_CONVERT_ESTIMATE, input),
    settlePayment: (input) => ipcRenderer.invoke(IPC_CHANNELS.BILLING_SETTLE_PAYMENT, input),
    voidDocument: (input) => ipcRenderer.invoke(IPC_CHANNELS.BILLING_VOID_DOCUMENT, input),
    getSummary: () => ipcRenderer.invoke(IPC_CHANNELS.BILLING_GET_SUMMARY),
  },
  pdf: {
    getPreviewHtml: (input) => ipcRenderer.invoke(IPC_CHANNELS.PDF_GET_PREVIEW_HTML, input),
    generateAndCache: (input) => ipcRenderer.invoke(IPC_CHANNELS.PDF_GENERATE_BUFFER, input),
    saveAs: (input) => ipcRenderer.invoke(IPC_CHANNELS.PDF_SAVE_AS, input),
    print: (input) => ipcRenderer.invoke(IPC_CHANNELS.PDF_PRINT, input),
  },
  purchases: {
    listDocuments: (input) =>
      ipcRenderer.invoke(IPC_CHANNELS.PURCHASES_LIST_DOCUMENTS, input ?? {}),
    getDocument: (documentId) =>
      ipcRenderer.invoke(IPC_CHANNELS.PURCHASES_GET_DOCUMENT, { documentId }),
    createPo: (input) => ipcRenderer.invoke(IPC_CHANNELS.PURCHASES_CREATE_PO, input),
    updatePoStatus: (input) => ipcRenderer.invoke(IPC_CHANNELS.PURCHASES_UPDATE_PO_STATUS, input),
    createBill: (input) => ipcRenderer.invoke(IPC_CHANNELS.PURCHASES_CREATE_BILL, input),
    settlePayment: (input) => ipcRenderer.invoke(IPC_CHANNELS.PURCHASES_SETTLE_PAYMENT, input),
    voidBill: (input) => ipcRenderer.invoke(IPC_CHANNELS.PURCHASES_VOID_BILL, input),
    getSummary: () => ipcRenderer.invoke(IPC_CHANNELS.PURCHASES_GET_SUMMARY),
  },
  expenses: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.EXPENSES_LIST),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.EXPENSES_CREATE, input),
    void: (expenseId, reason) =>
      ipcRenderer.invoke(IPC_CHANNELS.EXPENSES_VOID, { expenseId, reason }),
  },
  reports: {
    getDaybook: (range) => ipcRenderer.invoke(IPC_CHANNELS.REPORTS_GET_DAYBOOK, range ?? {}),
    getPnL: (range) => ipcRenderer.invoke(IPC_CHANNELS.REPORTS_GET_PNL, range ?? {}),
  },
  gst: {
    getPeriodReport: (input) => ipcRenderer.invoke(IPC_CHANNELS.GST_GET_PERIOD_REPORT, input),
    exportGstr1: (input) => ipcRenderer.invoke(IPC_CHANNELS.GST_EXPORT_GSTR1, input),
    exportGstr3b: (input) => ipcRenderer.invoke(IPC_CHANNELS.GST_EXPORT_GSTR3B, input),
    exportNicEInvoice: (input) => ipcRenderer.invoke(IPC_CHANNELS.GST_EXPORT_NIC_EINVOICE, input),
    attachManualIrn: (input) => ipcRenderer.invoke(IPC_CHANNELS.GST_ATTACH_MANUAL_IRN, input),
  },
  sync: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.SYNC_GET_STATUS),
    configure: (input) => ipcRenderer.invoke(IPC_CHANNELS.SYNC_CONFIGURE, input),
    register: (input) => ipcRenderer.invoke(IPC_CHANNELS.SYNC_REGISTER, input),
    login: (input) => ipcRenderer.invoke(IPC_CHANNELS.SYNC_LOGIN, input),
    loginGoogle: () => ipcRenderer.invoke(IPC_CHANNELS.SYNC_LOGIN_GOOGLE),
    logout: () => ipcRenderer.invoke(IPC_CHANNELS.SYNC_LOGOUT),
    syncNow: () => ipcRenderer.invoke(IPC_CHANNELS.SYNC_NOW),
  },
  ai: {
    getConfig: () => ipcRenderer.invoke(IPC_CHANNELS.AI_GET_CONFIG),
    saveConfig: (input) => ipcRenderer.invoke(IPC_CHANNELS.AI_SAVE_CONFIG, input),
    testProvider: (providerId) => ipcRenderer.invoke(IPC_CHANNELS.AI_TEST_PROVIDER, { providerId }),
    simulateFailover: () => ipcRenderer.invoke(IPC_CHANNELS.AI_SIMULATE_FAILOVER),
    testTtsSample: (input) => ipcRenderer.invoke(IPC_CHANNELS.TTS_TEST_SAMPLE, input),
  },
  voice: {
    submit: (input) => ipcRenderer.invoke(IPC_CHANNELS.VOICE_SUBMIT, input),
    commitConfirmedAction: (input) =>
      ipcRenderer.invoke(IPC_CHANNELS.VOICE_COMMIT_ACTION, input),
    cancelProposedAction: (confirmationToken) =>
      ipcRenderer.invoke(IPC_CHANNELS.VOICE_CANCEL_ACTION, { confirmationToken }),
  },
};

contextBridge.exposeInMainWorld('axiom', axiomBridge);
