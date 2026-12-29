/**
 * Pure zero-dependency IPC channel registry.
 * Safe to import in sandboxed Electron preload scripts where only `require('electron')` is permitted.
 */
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

  PURCHASES_LIST_DOCUMENTS: 'purchases:listDocuments',
  PURCHASES_GET_DOCUMENT: 'purchases:getDocument',
  PURCHASES_CREATE_PO: 'purchases:createPo',
  PURCHASES_UPDATE_PO_STATUS: 'purchases:updatePoStatus',
  PURCHASES_CREATE_BILL: 'purchases:createBill',
  PURCHASES_SETTLE_PAYMENT: 'purchases:settlePayment',
  PURCHASES_VOID_BILL: 'purchases:voidBill',
  PURCHASES_GET_SUMMARY: 'purchases:getSummary',

  EXPENSES_LIST: 'expenses:list',
  EXPENSES_CREATE: 'expenses:create',
  EXPENSES_VOID: 'expenses:void',

  REPORTS_GET_DAYBOOK: 'reports:getDaybook',
  REPORTS_GET_PNL: 'reports:getPnL',

  GST_GET_PERIOD_REPORT: 'gst:getPeriodReport',
  GST_EXPORT_GSTR1: 'gst:exportGstr1',
  GST_EXPORT_GSTR3B: 'gst:exportGstr3b',
  GST_EXPORT_NIC_EINVOICE: 'gst:exportNicEInvoice',
  GST_ATTACH_MANUAL_IRN: 'gst:attachManualIrn',

  AUTH_GET_SESSION: 'auth:getSession',
  AUTH_CONFIGURE_PINS: 'auth:configurePins',
  AUTH_DISABLE_PINS: 'auth:disablePins',
  AUTH_UNLOCK_WITH_PIN: 'auth:unlockWithPin',
  AUTH_LOCK: 'auth:lock',
  AUTH_SET_IDLE_LOCK_MINUTES: 'auth:setIdleLockMinutes',

  SYNC_GET_STATUS: 'sync:getStatus',
  SYNC_CONFIGURE: 'sync:configure',
  SYNC_REGISTER: 'sync:register',
  SYNC_LOGIN: 'sync:login',
  SYNC_LOGIN_GOOGLE: 'sync:loginGoogle',
  SYNC_LOGOUT: 'sync:logout',
  SYNC_NOW: 'sync:now',

  AI_GET_CONFIG: 'ai:getConfig',
  AI_SAVE_CONFIG: 'ai:saveConfig',
  AI_TEST_PROVIDER: 'ai:testProvider',
  AI_SIMULATE_FAILOVER: 'ai:simulateFailover',
  TTS_TEST_SAMPLE: 'tts:testSample',

  VOICE_SUBMIT: 'voice:submit',
  VOICE_COMMIT_ACTION: 'voice:commitConfirmedAction',
  VOICE_CANCEL_ACTION: 'voice:cancelProposedAction',
} as const;
