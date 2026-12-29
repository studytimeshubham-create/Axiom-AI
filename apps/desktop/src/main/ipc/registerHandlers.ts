import { ipcMain } from 'electron';
import {
  GetSettingInputSchema,
  IPC_CHANNELS,
  SetSettingInputSchema,
  SystemHealthSchema,
} from '@axiom/shared/ipc';
import { getLocalSetting, setLocalSetting, type DatabaseContext } from '../db/database';
import type { BlobStorageAdapter } from '../storage/blobStore';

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
}
