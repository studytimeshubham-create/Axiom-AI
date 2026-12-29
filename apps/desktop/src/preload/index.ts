import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC_CHANNELS,
  type AdjustStockInput,
  type AllowedSettingKey,
  type CreateItemInput,
  type InventorySummaryDto,
  type ItemWithStockDto,
  type ListItemsInput,
  type SaveWorkspaceInput,
  type SearchAutocompleteInput,
  type StockMovementDto,
  type SystemHealth,
  type ThemeMode,
  type UpdateItemInput,
  type UploadLogoInput,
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
};

contextBridge.exposeInMainWorld('axiom', axiomBridge);
