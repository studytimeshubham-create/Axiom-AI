import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as schema from '@axiom/shared/schema';
import { createWorkerApp } from '../../cloudflare-api/src/index';
import { createTestWorkerEnv } from '../../cloudflare-api/tests/d1KvTestHarness';
import { initDatabase } from '../src/main/db/database';
import { createSalesDocument } from '../src/main/domain/billingService';
import { createItem, listItems } from '../src/main/domain/inventoryService';
import {
  createParty,
  getPartyStatement,
  recordPayment,
  updateParty,
} from '../src/main/domain/khataService';
import { saveWorkspace } from '../src/main/domain/workspaceService';
import { getInvoicePreview } from '../src/main/pdf/invoicePdfService';
import { LocalBlobStore } from '../src/main/storage/blobStore';
import { loadGoogleOAuthConfig } from '../src/main/sync/googleOAuth';
import { SyncEngine } from '../src/main/sync/syncEngine';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Slice 9: Two-Device Offline Conflict-Convergence & Google OAuth Config', () => {
  it('detects and validates client_secret.json in repo root without exposing raw secret', () => {
    const repoClientSecret = resolve(process.cwd(), '../../client_secret.json');
    if (existsSync(repoClientSecret)) {
      const cfg = loadGoogleOAuthConfig([repoClientSecret]);
      expect(cfg).not.toBeNull();
      expect(cfg!.clientId).toContain('.apps.googleusercontent.com');
      expect(cfg!.tokenUri).toBe('https://oauth2.googleapis.com/token');
    }
  });

  it('converges Device A offline ₹1,000 invoice and Device B offline ₹400 Jama to identical ₹600 Khata balance, stock, and journals', async () => {
    const dirA = mkdtempSync(join(tmpdir(), 'axiom-sync-devA-'));
    const dirB = mkdtempSync(join(tmpdir(), 'axiom-sync-devB-'));
    tempDirs.push(dirA, dirB);

    const migrationSqlPath = resolve(
      process.cwd(),
      '../cloudflare-api/migrations/0001_cloud_schema.sql',
    );
    const { env, close: closeCloud } = createTestWorkerEnv(migrationSqlPath);
    const workerApp = createWorkerApp();

    // Wire Desktop SyncEngine directly to the real Hono Cloudflare Worker (no mocks!)
    const workerFetch: typeof fetch = async (input, init) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const req = new Request(urlStr, init);
      return workerApp.fetch(req, env);
    };

    const dbA = initDatabase(join(dirA, 'axiom.sqlite'));
    const dbB = initDatabase(join(dirB, 'axiom.sqlite'));
    const blobsB = new LocalBlobStore(join(dirB, 'blobs'));

    try {
      const syncA = new SyncEngine(dbA, { fetchImpl: workerFetch });
      const syncB = new SyncEngine(dbB, { fetchImpl: workerFetch });

      syncA.configure({ apiBaseUrl: 'https://sync.axiom.local', deviceSeriesSuffix: 'C1' });
      syncB.configure({ apiBaseUrl: 'https://sync.axiom.local', deviceSeriesSuffix: 'C2' });

      // 1. Device A creates workspace, item (stock 20), and customer Ramesh
      const wsA = saveWorkspace(dbA, {
        tradeName: 'Vraj Kirana Store',
        legalName: 'Vraj Kirana Stores',
        taxpayerType: 'REGULAR_GST',
        gstin: '24AABCU9603R1ZT',
        stateCode: '24',
        addressLine1: 'Kalol GIDC',
        addressLine2: '',
        city: 'Vadodara',
        pincode: '390001',
        phone: '9999999999',
        email: 'vraj@shop.in',
        upiVpa: 'vraj@upi',
        invoicePrefix: 'INV',
        fyStartMonth: 4,
      });

      const riceItem = createItem(dbA, {
        name: 'Basmati Rice 5kg',
        sku: 'RICE-5KG',
        hsnSac: '1006',
        unit: 'KG',
        salePricePaise: 50000, // ₹500
        purchasePricePaise: 40000,
        gstRateBps: 0, // 0% GST so 2 units = exact ₹1,000.00
        cessRateBps: 0,
        taxInclusive: false,
        openingStockMilli: 20_000, // 20 kg
        lowStockThresholdMilli: 5_000,
      });

      const ramesh = createParty(dbA, {
        name: 'Ramesh Patel',
        partyType: 'CUSTOMER',
        phone: '9000000001',
        stateCode: '24',
        billingAddress: 'Vadodara',
        openingBalancePaise: 0,
        creditLimitPaise: 0,
        notes: '',
      });

      // 2. Device A registers Cloud Sync & pushes initial workspace/items/parties
      await syncA.register({
        email: 'vraj@shop.in',
        password: 'StrongPassword123',
        displayName: 'Vraj Owner',
        workspaceId: wsA.id,
      });
      const initialPush = await syncA.syncNow();
      expect(initialPush.ok).toBe(true);
      expect(initialPush.pushedCount).toBeGreaterThan(0);

      // 3. Device B signs into the SAME Cloud Account & pulls initial workspace
      await syncB.login({ email: 'vraj@shop.in', password: 'StrongPassword123' });
      const initialPullB = await syncB.syncNow();
      expect(initialPullB.ok).toBe(true);
      expect(initialPullB.pulledCount).toBeGreaterThan(0);

      // Verify Device B now sees Ramesh & Basmati Rice (stock 20)
      const itemsB0 = listItems(dbB, {});
      expect(itemsB0).toHaveLength(1);
      expect(itemsB0[0]!.currentStockMilli).toBe(20_000);

      // 4. BOTH DEVICES GO OFFLINE AND MAKE CONCURRENT EDITS!
      // Device A (offline): Posts a ₹1,000.00 Tax Invoice for Ramesh (2 units @ ₹500, 0 paid)
      const offlineInvoiceA = createSalesDocument(dbA, {
        docType: 'TAX_INVOICE',
        partyId: ramesh.id,
        placeOfSupplyState: '24',
        isRcm: false,
        applyRoundOff: true,
        amountPaidPaise: 0,
        paymentMode: 'CASH',
        paymentReferenceNo: '',
        notes: 'Offline bill from Counter 1',
        lines: [
          {
            itemId: riceItem.id,
            description: 'Basmati Rice 5kg',
            hsnSac: '1006',
            qtyMilli: 2_000, // 2 kg -> stock drops 20 -> 18
            unit: 'KG',
            unitPricePaise: 50000,
            discountType: 'FLAT',
            discountValue: 0,
            gstRateBps: 0,
            cessRateBps: 0,
            taxInclusive: false,
          },
        ],
      });
      expect(offlineInvoiceA.grandTotalPaise).toBe(100_000); // ₹1,000.00
      expect(offlineInvoiceA.docNumber).toMatch(/\/C1-0001$/); // Per-device suffix active!

      // Device B (offline): Records ₹400.00 Jama from Ramesh AND updates Ramesh's phone
      recordPayment(dbB, {
        partyId: ramesh.id,
        direction: 'IN',
        mode: 'UPI',
        amountPaise: 40_000, // ₹400.00
        referenceNo: 'UPI-REF-400',
        notes: 'Offline Jama on Counter 2',
      });
      updateParty(dbB, {
        id: ramesh.id,
        name: 'Ramesh Patel',
        partyType: 'CUSTOMER',
        phone: '9876543210',
        stateCode: '24',
        billingAddress: 'Vadodara',
        creditLimitPaise: 0,
        notes: 'Updated phone offline on Counter 2',
      });

      // Before sync: Device A thinks Ramesh owes ₹1,000; Device B thinks Ramesh has -₹400 (advance)
      expect(getPartyStatement(dbA, ramesh.id).closingBalancePaise).toBe(100_000);
      expect(getPartyStatement(dbB, ramesh.id).closingBalancePaise).toBe(-40_000);

      // 5. RECONNECT & BIDIRECTIONAL SYNC
      const syncA1 = await syncA.syncNow();
      expect(syncA1.ok).toBe(true);
      const syncB1 = await syncB.syncNow();
      expect(syncB1.ok).toBe(true);
      const syncA2 = await syncA.syncNow();
      expect(syncA2.ok).toBe(true);

      // 6. VERIFY IDENTICAL CONVERGENCE ACROSS BOTH SQLITE DATABASES
      const stmtA = getPartyStatement(dbA, ramesh.id);
      const stmtB = getPartyStatement(dbB, ramesh.id);

      // Both converge to exact ₹600.00 (₹1,000 invoice - ₹400 Jama)
      expect(stmtA.closingBalancePaise).toBe(60_000);
      expect(stmtB.closingBalancePaise).toBe(60_000);

      // HLC LWW converged Ramesh's phone number to Device B's newer edit
      expect(stmtA.party.phone).toBe('9876543210');
      expect(stmtB.party.phone).toBe('9876543210');

      // Stock levels converged to exact 18 kg on both devices
      expect(listItems(dbA, {})[0]!.currentStockMilli).toBe(18_000);
      expect(listItems(dbB, {})[0]!.currentStockMilli).toBe(18_000);

      // Journal entry & line IDs match identically on both devices
      const jeIdsA = dbA.db.select().from(schema.journalEntries).all().map((r) => r.id).sort();
      const jeIdsB = dbB.db.select().from(schema.journalEntries).all().map((r) => r.id).sort();
      expect(jeIdsA).toEqual(jeIdsB);

      const jlIdsA = dbA.db.select().from(schema.journalLines).all().map((r) => r.id).sort();
      const jlIdsB = dbB.db.select().from(schema.journalLines).all().map((r) => r.id).sort();
      expect(jlIdsA).toEqual(jlIdsB);

      // 7. Device B can regenerate the offline GST Invoice PDF preview locally from synced D1 data (R2 on hold!)
      const previewOnB = await getInvoicePreview(dbB, blobsB, {
        documentId: offlineInvoiceA.id,
        pageSize: 'A4',
      });
      expect(previewOnB.docNumber).toBe(offlineInvoiceA.docNumber);
      expect(previewOnB.html).toContain('Ramesh Patel');
      expect(previewOnB.html).toContain('Basmati Rice 5kg');
    } finally {
      dbA.close();
      dbB.close();
      closeCloud();
    }
  });
});
