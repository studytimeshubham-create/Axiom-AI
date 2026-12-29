import { ipcMain } from 'electron';
import {
  GetSettingInputSchema,
  IPC_CHANNELS,
  SetSettingInputSchema,
  SystemHealthSchema,
  type AdjustStockInput,
  type CreateItemInput,
  type ListItemsInput,
  type SaveWorkspaceInput,
  type SearchAutocompleteInput,
  type UpdateItemInput,
  type UploadLogoInput,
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
}
