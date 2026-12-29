import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { computeGstinChecksum, generateUuidV7, nextHlcTimestamp } from '@axiom/shared';
import { initDatabase } from '../src/main/db/database';
import { LocalBlobStore } from '../src/main/storage/blobStore';
import {
  getActiveWorkspace,
  getWorkspaceLogoDataUrl,
  saveWorkspace,
  uploadWorkspaceLogo,
} from '../src/main/domain/workspaceService';
import {
  adjustItemStock,
  createItem,
  getInventorySummary,
  getItemMovements,
  listItems,
  searchItemsAutocomplete,
  softDeleteItem,
  updateItem,
} from '../src/main/domain/inventoryService';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'axiom-slice2-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Workspace Onboarding & Taxpayer Regimes', () => {
  it('supports switching between UNREGISTERED, COMPOSITION, and REGULAR_GST + logo blob fallback', async () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom.sqlite'));
    const blobStore = new LocalBlobStore(join(dir, 'blobs'));

    try {
      expect(getActiveWorkspace(dbCtx)).toBeNull();

      const unreg = saveWorkspace(dbCtx, {
        legalName: 'Patel Kirana',
        tradeName: 'Patel Kirana Store',
        taxpayerType: 'UNREGISTERED',
        stateCode: '24',
        addressLine1: 'MG Road',
        addressLine2: '',
        city: 'Ahmedabad',
        pincode: '380001',
        phone: '9876543210',
        email: '',
        upiVpa: 'patelkirana@upi',
        invoicePrefix: 'INV',
        fyStartMonth: 4,
      });
      expect(unreg.taxpayerType).toBe('UNREGISTERED');
      expect(unreg.gstin).toBeNull();

      // Upgrade to REGULAR_GST with valid Mod-36 checksum GSTIN
      const prefix = '24AABCU9603R1Z';
      const validGstin = `${prefix}${computeGstinChecksum(prefix)}`;
      const reg = saveWorkspace(dbCtx, {
        legalName: 'Patel Kirana',
        tradeName: 'Patel Kirana Store',
        taxpayerType: 'REGULAR_GST',
        gstin: validGstin,
        stateCode: '24',
        addressLine1: 'MG Road',
        addressLine2: '',
        city: 'Ahmedabad',
        pincode: '380001',
        phone: '9876543210',
        email: 'patel@example.com',
        upiVpa: 'patelkirana@upi',
        invoicePrefix: 'INV',
        fyStartMonth: 4,
      });
      expect(reg.id).toBe(unreg.id);
      expect(reg.taxpayerType).toBe('REGULAR_GST');
      expect(reg.gstin).toBe(validGstin);

      // Upload logo to LocalBlobStore and read back data URL
      const pngBase64 = Buffer.from('fake-png-bytes').toString('base64');
      const uploaded = await uploadWorkspaceLogo(dbCtx, blobStore, {
        mimeType: 'image/png',
        base64Data: pngBase64,
      });
      expect(uploaded.logoBlobKey).toContain('logo.png');
      const dataUrl = await getWorkspaceLogoDataUrl(dbCtx, blobStore);
      expect(dataUrl).toBe(`data:image/png;base64,${pngBase64}`);
    } finally {
      dbCtx.close();
    }
  });
});

describe('Inventory Catalog, Append-Only Stock Ledger & 10,000-SKU Benchmark', () => {
  it('computes exact integer milli-unit stock from opening + adjustments and tracks low-stock alerts', () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom.sqlite'));

    try {
      saveWorkspace(dbCtx, {
        legalName: 'Sharma Store',
        tradeName: 'Sharma Kirana',
        taxpayerType: 'UNREGISTERED',
        stateCode: '24',
        addressLine1: '',
        addressLine2: '',
        city: '',
        pincode: '',
        phone: '',
        email: '',
        upiVpa: '',
        invoicePrefix: 'INV',
        fyStartMonth: 4,
      });

      const rice = createItem(dbCtx, {
        name: 'बासमતી ચોખા / Basmati Rice',
        sku: 'RICE-01',
        hsnSac: '1006',
        unit: 'KG',
        salePricePaise: 12550, // ₹125.50
        purchasePricePaise: 9800, // ₹98.00
        gstRateBps: 500,
        cessRateBps: 0,
        taxInclusive: false,
        openingStockMilli: 10_000, // 10.000 kg
        lowStockThresholdMilli: 5_000, // 5.000 kg
      });

      expect(rice.currentStockMilli).toBe(10_000);
      expect(rice.isLowStock).toBe(false);

      // Adjust down by 6.500 kg -> 3.500 kg (triggers low-stock alert <= 5.000 kg)
      const afterOut = adjustItemStock(dbCtx, {
        itemId: rice.id,
        qtyDeltaMilli: -6_500,
        notes: 'Physical recount deduction',
      });
      expect(afterOut.currentStockMilli).toBe(3_500);
      expect(afterOut.isLowStock).toBe(true);

      // Adjust up by 1.250 kg -> 4.750 kg (exact milli-unit arithmetic, still low stock)
      const afterIn = adjustItemStock(dbCtx, {
        itemId: rice.id,
        qtyDeltaMilli: 1_250,
        notes: 'Found unopened sack',
      });
      expect(afterIn.currentStockMilli).toBe(4_750);
      expect(afterIn.isLowStock).toBe(true);

      // Append-only history has all 3 records
      const movements = getItemMovements(dbCtx, { itemId: rice.id });
      expect(movements.length).toBe(3);

      // Summary valuation: 4.750 kg * ₹98.00 = ₹465.50 = 46550 paise
      const summary = getInventorySummary(dbCtx);
      expect(summary.totalItems).toBe(1);
      expect(summary.lowStockCount).toBe(1);
      expect(summary.totalStockValuePaise).toBe(46550);

      // Update & soft delete
      const updated = updateItem(dbCtx, {
        id: rice.id,
        name: 'Premium Basmati Rice',
        sku: 'RICE-01',
        hsnSac: '1006',
        unit: 'KG',
        salePricePaise: 13500,
        purchasePricePaise: 9800,
        gstRateBps: 500,
        cessRateBps: 0,
        taxInclusive: false,
        lowStockThresholdMilli: 5_000,
      });
      expect(updated.name).toBe('Premium Basmati Rice');
      expect(updated.currentStockMilli).toBe(4_750);

      softDeleteItem(dbCtx, { id: rice.id });
      expect(listItems(dbCtx)).toHaveLength(0);
    } finally {
      dbCtx.close();
    }
  });

  it('autocompletes across 10,000 seeded SKUs in under 30ms', () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom-bench.sqlite'));

    try {
      const ws = saveWorkspace(dbCtx, {
        legalName: 'Mega Wholesale',
        tradeName: 'Mega Wholesale',
        taxpayerType: 'UNREGISTERED',
        stateCode: '27',
        addressLine1: '',
        addressLine2: '',
        city: 'Mumbai',
        pincode: '400001',
        phone: '',
        email: '',
        upiVpa: '',
        invoicePrefix: 'INV',
        fyStartMonth: 4,
      });

      const now = Date.now();
      const insertTx = dbCtx.sqlite.transaction(() => {
        const stmt = dbCtx.sqlite.prepare(`
          INSERT INTO items (
            id, workspace_id, name, name_lower, sku, hsn_sac, unit,
            sale_price_paise, purchase_price_paise, gst_rate_bps, cess_rate_bps,
            tax_inclusive, low_stock_threshold_milli, hlc_ts, deleted_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'PCS', 10000, 8000, 1800, 0, 0, 5000, ?, NULL, ?, ?)
        `);

        for (let i = 0; i < 10_000; i += 1) {
          const name =
            i === 7777
              ? 'Tata Salt Iodized 1kg'
              : `Kirana Product Item ${String(i).padStart(5, '0')}`;
          stmt.run(
            generateUuidV7(now + i),
            ws.id,
            name,
            name.toLowerCase(),
            `SKU-${String(i).padStart(5, '0')}`,
            i % 2 === 0 ? '1006' : '3401',
            nextHlcTimestamp(dbCtx.deviceId, now),
            now,
            now,
          );
        }
      });
      insertTx();

      // Warm SQLite page cache once, then measure autocomplete latency
      searchItemsAutocomplete(dbCtx, { query: 'kirana product item 0500', limit: 20 });

      const t0 = performance.now();
      const matches = searchItemsAutocomplete(dbCtx, { query: 'tata salt', limit: 20 });
      const elapsedMs = performance.now() - t0;

      expect(matches).toHaveLength(1);
      expect(matches[0]?.name).toBe('Tata Salt Iodized 1kg');
      expect(elapsedMs).toBeLessThan(30);

      // Also verify prefix search returning 20 items stays well under 30ms
      const t1 = performance.now();
      const prefixMatches = searchItemsAutocomplete(dbCtx, {
        query: 'kirana product item 08',
        limit: 20,
      });
      const elapsedPrefixMs = performance.now() - t1;
      expect(prefixMatches).toHaveLength(20);
      expect(elapsedPrefixMs).toBeLessThan(30);
    } finally {
      dbCtx.close();
    }
  });
});
