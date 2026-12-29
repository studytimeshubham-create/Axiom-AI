import { describe, expect, it } from 'vitest';
import {
  GetSettingInputSchema,
  SetSettingInputSchema,
  SystemHealthSchema,
  ThemeModeSchema,
} from '../src/ipc/contracts';

describe('Shared IPC contracts', () => {
  it('validates theme modes', () => {
    expect(ThemeModeSchema.parse('light')).toBe('light');
    expect(ThemeModeSchema.parse('dark')).toBe('dark');
    expect(() => ThemeModeSchema.parse('sepia')).toThrow();
  });

  it('validates setting keys strictly against allowlist', () => {
    expect(GetSettingInputSchema.parse({ key: 'theme_mode' })).toEqual({ key: 'theme_mode' });
    expect(
      SetSettingInputSchema.parse({ key: 'theme_mode', value: 'dark' }),
    ).toEqual({ key: 'theme_mode', value: 'dark' });
    expect(() => GetSettingInputSchema.parse({ key: 'raw_api_key' })).toThrow();
  });

  it('validates system health payload', () => {
    const parsed = SystemHealthSchema.parse({
      appVersion: '0.1.0',
      electronVersion: '35.2.0',
      nodeVersion: '22.14.0',
      platform: 'win32',
      dbPath: 'C:/Users/Test/AppData/Roaming/Axiom AI/axiom.sqlite',
      journalMode: 'wal',
      foreignKeysEnabled: true,
      synchronousMode: 2,
      migrationsApplied: ['0001_init_local_tables'],
      deviceId: 'dev_test_123',
      blobStorePath: 'C:/Users/Test/AppData/Roaming/Axiom AI/blobs',
      blobStoreMode: 'local_fallback',
      uptimeMs: 120,
    });
    expect(parsed.journalMode).toBe('wal');
    expect(parsed.blobStoreMode).toBe('local_fallback');
  });
});
