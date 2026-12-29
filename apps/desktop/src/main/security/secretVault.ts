import type { DatabaseContext } from '../db/database';

/**
 * Encrypted secret storage backed by Electron `safeStorage` (Windows DPAPI / macOS Keychain / libsecret).
 * Persists encrypted payloads in `local_settings` under `vault:<key>` (unreachable from Renderer settings IPC).
 * Falls back cleanly to base64 encoding only when running outside Electron (e.g. headless Vitest tests).
 */
export class SecretVault {
  constructor(private readonly dbCtx: DatabaseContext) {}

  private getElectronSafeStorage(): {
    isEncryptionAvailable: () => boolean;
    encryptString: (plain: string) => Buffer;
    decryptString: (buf: Buffer) => string;
  } | null {
    try {
      // Dynamic require keeps this module cleanly testable in pure Node/Vitest
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const electron = require('electron') as {
        safeStorage?: {
          isEncryptionAvailable: () => boolean;
          encryptString: (plain: string) => Buffer;
          decryptString: (buf: Buffer) => string;
        };
      };
      if (electron?.safeStorage && electron.safeStorage.isEncryptionAvailable()) {
        return electron.safeStorage;
      }
      return null;
    } catch {
      return null;
    }
  }

  setSecret(key: string, plaintext: string): void {
    const ss = this.getElectronSafeStorage();
    const record = ss
      ? { mode: 'safeStorage', data: ss.encryptString(plaintext).toString('base64') }
      : { mode: 'test_fallback', data: Buffer.from(plaintext, 'utf-8').toString('base64') };

    const now = Date.now();
    this.dbCtx.sqlite
      .prepare(
        `INSERT INTO local_settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run(`vault:${key}`, JSON.stringify(record), now);
  }

  getSecret(key: string): string | null {
    const row = this.dbCtx.sqlite
      .prepare<[string], { value_json: string }>(
        'SELECT value_json FROM local_settings WHERE key = ?',
      )
      .get(`vault:${key}`);
    if (!row) return null;

    try {
      const parsed = JSON.parse(row.value_json) as { mode: string; data: string };
      const buf = Buffer.from(parsed.data, 'base64');
      if (parsed.mode === 'safeStorage') {
        const ss = this.getElectronSafeStorage();
        if (!ss) return null;
        return ss.decryptString(buf);
      }
      return buf.toString('utf-8');
    } catch {
      return null;
    }
  }

  deleteSecret(key: string): void {
    this.dbCtx.sqlite.prepare('DELETE FROM local_settings WHERE key = ?').run(`vault:${key}`);
  }
}
