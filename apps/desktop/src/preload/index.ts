import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC_CHANNELS,
  type AdjustStockInput,
  type AllowedSettingKey,
  type CreateItemInput,
  type CreatePartyInput,
  type InventorySummaryDto,
  type ItemWithStockDto,
  type KhataSummaryDto,
  type ListItemsInput,
  type ListPartiesInput,
  type PartyStatementDto,
  type PartyWithBalanceDto,
  type RecordPaymentInput,
  type SaveWorkspaceInput,
  type SearchAutocompleteInput,
  type StockMovementDto,
  type SystemHealth,
  type ThemeMode,
  type UpdateItemInput,
  type UpdatePartyInput,
  type UploadLogoInput,
  type VoidPaymentInput,
  type WorkspaceDto,
} from '@axiom/shared/ipc';

export interface AxiomBridge {
  system: {
    getHealth: () => Promise<SystemHealth>;
    getSetting: <T = ThemeMode | boolean>(key: AllowedSettingKey) => Promise<T | null>;
    setSetting: (
      key: AllowedSettingKey,
      value: ThemeMode | boolean,
    ) => Promise<{ ok: true }>;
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
}

const axiomBridge: AxiomBridge = {
  system: {
    getHealth: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_GET_HEALTH),
    getSetting: (key) => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_GET_SETTING, { key }),
    setSetting: (key, value) =>
      ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_SET_SETTING, { key, value }),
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
};

contextBridge.exposeInMainWorld('axiom', axiomBridge);
