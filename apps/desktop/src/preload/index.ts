import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC_CHANNELS,
  type AllowedSettingKey,
  type SystemHealth,
  type ThemeMode,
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
}

const axiomBridge: AxiomBridge = {
  system: {
    getHealth: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_GET_HEALTH),
    getSetting: (key) => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_GET_SETTING, { key }),
    setSetting: (key, value) =>
      ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_SET_SETTING, { key, value }),
  },
};

contextBridge.exposeInMainWorld('axiom', axiomBridge);
