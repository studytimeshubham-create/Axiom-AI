import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getLocalSetting, initDatabase, setLocalSetting } from '../src/main/db/database';
import { LocalBlobStore } from '../src/main/storage/blobStore';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'axiom-slice1-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('Local SQLite WAL & Drizzle Migrations', () => {
  it('opens in WAL mode with FULL sync, foreign_keys ON, and idempotent migrations', () => {
    const dir = createTempDir();
    const dbPath = join(dir, 'axiom.sqlite');

    const first = initDatabase(dbPath);
    try {
      expect(first.journalMode).toBe('wal');
      expect(first.foreignKeysEnabled).toBe(true);
      expect(first.synchronousMode).toBe(2); // PRAGMA synchronous = FULL
      expect(first.migrationsApplied).toEqual([
        '0001_init_local_tables',
        '0002_workspace_and_inventory',
        '0003_ledger_and_khata',
        '0004_sales_documents',
        '0005_purchases_and_expenses',
        '0006_local_role_pins',
        '0007_sync_outbox_and_cloud',
      ]);
      expect(first.deviceId).toMatch(/^dev_/);

      setLocalSetting(first.db, 'theme_mode', 'dark');
      expect(getLocalSetting<string>(first.db, 'theme_mode')).toBe('dark');

      // Upsert check
      setLocalSetting(first.db, 'theme_mode', 'light');
      expect(getLocalSetting<string>(first.db, 'theme_mode')).toBe('light');
    } finally {
      first.close();
    }

    // Re-open to verify migration idempotency & deviceId persistence
    const second = initDatabase(dbPath);
    try {
      expect(second.migrationsApplied).toEqual([
        '0001_init_local_tables',
        '0002_workspace_and_inventory',
        '0003_ledger_and_khata',
        '0004_sales_documents',
        '0005_purchases_and_expenses',
        '0006_local_role_pins',
        '0007_sync_outbox_and_cloud',
      ]);
      expect(second.deviceId).toBe(first.deviceId);
      expect(getLocalSetting<string>(second.db, 'theme_mode')).toBe('light');
    } finally {
      second.close();
    }
  });
});

describe('LocalBlobStore fallback adapter (R2 on hold)', () => {
  it('stores, reads, checks existence, and deletes blobs locally', async () => {
    const dir = createTempDir();
    const store = new LocalBlobStore(join(dir, 'blobs'));
    expect(store.mode).toBe('local_fallback');

    const payload = Buffer.from('Axiom AI offline PDF test', 'utf-8');
    await store.put('pdfs/inv-001.pdf', payload);

    expect(await store.exists('pdfs/inv-001.pdf')).toBe(true);
    const loaded = await store.get('pdfs/inv-001.pdf');
    expect(loaded?.toString('utf-8')).toBe('Axiom AI offline PDF test');

    await store.delete('pdfs/inv-001.pdf');
    expect(await store.exists('pdfs/inv-001.pdf')).toBe(false);
    expect(await store.get('pdfs/inv-001.pdf')).toBeNull();
  });
});
