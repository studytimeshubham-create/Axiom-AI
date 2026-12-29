import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { IPC_CHANNELS } from '@axiom/shared/channels';
import * as schema from '@axiom/shared/schema';
import { initDatabase } from '../src/main/db/database';
import { createIpcHandlerMap } from '../src/main/ipc/registerHandlers';
import {
  hashPin,
  PinLockedOutError,
  RoleForbiddenError,
  RoleSessionManager,
  verifyPinHash,
} from '../src/main/security/roleGuard';
import { LocalBlobStore } from '../src/main/storage/blobStore';

const tempDirs: string[] = [];

function createTestHarness() {
  const dir = mkdtempSync(join(tmpdir(), 'axiom-slice8-'));
  tempDirs.push(dir);
  const dbCtx = initDatabase(join(dir, 'axiom.sqlite'));
  const blobStore = new LocalBlobStore(join(dir, 'blobs'));
  const roleSession = new RoleSessionManager(dbCtx);
  const handlers = createIpcHandlerMap({
    dbCtx,
    blobStore,
    roleSession,
    appVersion: '0.1.0-test',
    startedAtMs: Date.now(),
  });

  // Seed initial workspace, item, customer, supplier, and an invoice while Owner (pre-PIN)
  handlers[IPC_CHANNELS.WORKSPACE_SAVE]!({
    tradeName: 'Shree Ganesh Kirana',
    legalName: 'Shree Ganesh Kirana Stores',
    taxpayerType: 'REGULAR_GST',
    gstin: '24AABCU9603R1ZT',
    stateCode: '24',
    addressLine1: 'MG Road',
    city: 'Ahmedabad',
    pincode: '380001',
    invoicePrefix: 'INV',
  });

  const item = handlers[IPC_CHANNELS.INVENTORY_CREATE_ITEM]!({
    name: 'Basmati Rice 5kg',
    hsnSac: '1006',
    unit: 'KG',
    salePricePaise: 50000,
    purchasePricePaise: 40000,
    gstRateBps: 500,
    openingStockMilli: 20_000,
    lowStockThresholdMilli: 5_000,
  }) as { id: string };

  const customer = handlers[IPC_CHANNELS.KHATA_CREATE_PARTY]!({
    name: 'Ramesh Patel',
    partyType: 'CUSTOMER',
    stateCode: '24',
    openingBalancePaise: 0,
  }) as { id: string };

  const supplier = handlers[IPC_CHANNELS.KHATA_CREATE_PARTY]!({
    name: 'Gujarat Wholesale Agro',
    partyType: 'SUPPLIER',
    stateCode: '24',
    openingBalancePaise: 0,
  }) as { id: string };

  const ownerInvoice = handlers[IPC_CHANNELS.BILLING_CREATE_DOCUMENT]!({
    docType: 'TAX_INVOICE',
    partyId: customer.id,
    placeOfSupplyState: '24',
    lines: [
      {
        itemId: item.id,
        description: 'Basmati Rice 5kg',
        hsnSac: '1006',
        qtyMilli: 1_000,
        unit: 'KG',
        unitPricePaise: 50000,
        gstRateBps: 500,
      },
    ],
  }) as { id: string; grandTotalPaise: number };

  const ownerPayment = handlers[IPC_CHANNELS.KHATA_RECORD_PAYMENT]!({
    partyId: customer.id,
    direction: 'IN',
    amountPaise: 10000,
    mode: 'CASH',
  }) as { paymentId: string };

  return { dbCtx, roleSession, handlers, item, customer, supplier, ownerInvoice, ownerPayment };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Slice 8: Role PIN Hashing & Lockout Backoff', () => {
  it('hashes PINs with unique scrypt salts and verifies in constant time', () => {
    const h1 = hashPin('1234');
    const h2 = hashPin('1234');
    expect(h1).toMatch(/^scrypt:[0-9a-f]{32}:[0-9a-f]{64}$/);
    expect(h1).not.toBe(h2); // distinct random salts
    expect(verifyPinHash('1234', h1)).toBe(true);
    expect(verifyPinHash('1234', h2)).toBe(true);
    expect(verifyPinHash('1235', h1)).toBe(false);
    expect(verifyPinHash('1234', 'invalid-format')).toBe(false);
  });

  it('enforces exponential lockout backoff after 5 consecutive failed PIN attempts', () => {
    const { dbCtx, roleSession } = createTestHarness();
    try {
      roleSession.configurePins({
        ownerName: 'Shubham',
        ownerPin: '9876',
        enableStaff: true,
        staffName: 'Counter Staff',
        staffPin: '1111',
      });
      roleSession.lock();

      const t0 = 1_700_000_000_000;
      // First 4 failed attempts throw regular invalid PIN error
      for (let i = 0; i < 4; i++) {
        expect(() => roleSession.unlockWithPin({ pin: '0000' }, t0 + i * 1000)).toThrow(
          /Invalid PIN/,
        );
      }

      // 5th failed attempt triggers 30s lockout
      let lockoutErr: unknown;
      try {
        roleSession.unlockWithPin({ pin: '0000' }, t0 + 5000);
      } catch (e) {
        lockoutErr = e;
      }
      expect(lockoutErr).toBeInstanceOf(PinLockedOutError);
      expect((lockoutErr as PinLockedOutError).remainingMs).toBe(30_000);

      // Even the correct Owner PIN is rejected during active lockout cooldown
      expect(() => roleSession.unlockWithPin({ pin: '9876' }, t0 + 15_000)).toThrow(
        PinLockedOutError,
      );

      // After cooldown expires, correct Owner PIN unlocks and resets failure counter
      const unlocked = roleSession.unlockWithPin({ pin: '9876' }, t0 + 36_000);
      expect(unlocked.isLocked).toBe(false);
      expect(unlocked.activeRole).toBe('OWNER');
      expect(unlocked.lockoutRemainingMs).toBe(0);
    } finally {
      dbCtx.close();
    }
  });
});

describe('Slice 8: Main-Process Privileged IPC Guard (Owner vs. Staff)', () => {
  it('blocks every privileged Owner IPC handler under STAFF with ERR_FORBIDDEN_ROLE and zero DB mutation', () => {
    const { dbCtx, handlers, item, customer, supplier, ownerInvoice, ownerPayment } =
      createTestHarness();
    try {
      // Configure Owner + Staff PINs and switch into STAFF mode
      handlers[IPC_CHANNELS.AUTH_CONFIGURE_PINS]!({
        ownerName: 'Owner',
        ownerPin: '4321',
        enableStaff: true,
        staffName: 'Cashier',
        staffPin: '2222',
      });
      const staffSession = handlers[IPC_CHANNELS.AUTH_UNLOCK_WITH_PIN]!({
        pin: '2222',
      }) as { activeRole: string; isLocked: boolean };
      expect(staffSession.activeRole).toBe('STAFF');
      expect(staffSession.isLocked).toBe(false);

      const countRows = () => ({
        items: dbCtx.db.select().from(schema.items).all().length,
        journals: dbCtx.db.select().from(schema.journalEntries).all().length,
        expenses: dbCtx.db.select().from(schema.expenses).all().length,
        documents: dbCtx.db.select().from(schema.documents).all().length,
      });
      const before = countRows();

      const assertForbidden = (fn: () => unknown) => {
        expect(fn).toThrow(RoleForbiddenError);
        expect(fn).toThrow(/ERR_FORBIDDEN_ROLE/);
      };

      // Workspace & Auth config
      assertForbidden(() =>
        handlers[IPC_CHANNELS.WORKSPACE_SAVE]!({
          tradeName: 'Hacked Shop',
          legalName: 'Hacked',
          taxpayerType: 'UNREGISTERED',
          stateCode: '24',
          invoicePrefix: 'HACK',
        }),
      );
      assertForbidden(() =>
        handlers[IPC_CHANNELS.AUTH_CONFIGURE_PINS]!({
          ownerName: 'Staff Takeover',
          ownerPin: '9999',
          enableStaff: false,
        }),
      );
      assertForbidden(() => handlers[IPC_CHANNELS.AUTH_DISABLE_PINS]!());
      assertForbidden(() => handlers[IPC_CHANNELS.AUTH_SET_IDLE_LOCK_MINUTES]!({ minutes: 0 }));

      // Inventory mutations
      assertForbidden(() =>
        handlers[IPC_CHANNELS.INVENTORY_CREATE_ITEM]!({
          name: 'Unauthorized Item',
          unit: 'PCS',
          salePricePaise: 1000,
          purchasePricePaise: 500,
          gstRateBps: 0,
        }),
      );
      assertForbidden(() =>
        handlers[IPC_CHANNELS.INVENTORY_ADJUST_STOCK]!({
          itemId: item.id,
          qtyDeltaMilli: -5_000,
          notes: 'Shrinkage',
        }),
      );
      assertForbidden(() => handlers[IPC_CHANNELS.INVENTORY_DELETE_ITEM]!({ id: item.id }));

      // Khata voids, deletes, and outgoing supplier payouts
      assertForbidden(() =>
        handlers[IPC_CHANNELS.KHATA_VOID_PAYMENT]!({
          paymentId: ownerPayment.paymentId,
          reason: 'oops',
        }),
      );
      assertForbidden(() =>
        handlers[IPC_CHANNELS.KHATA_RECORD_PAYMENT]!({
          partyId: supplier.id,
          direction: 'OUT',
          amountPaise: 5000,
          mode: 'CASH',
        }),
      );
      assertForbidden(() => handlers[IPC_CHANNELS.KHATA_DELETE_PARTY]!({ id: customer.id }));

      // Sales voiding
      assertForbidden(() =>
        handlers[IPC_CHANNELS.BILLING_VOID_DOCUMENT]!({
          documentId: ownerInvoice.id,
          reason: 'Staff void attempt',
        }),
      );

      // Purchases, Expenses, Profit & Loss, GST Compliance Exports
      assertForbidden(() =>
        handlers[IPC_CHANNELS.PURCHASES_CREATE_BILL]!({
          partyId: supplier.id,
          placeOfSupplyState: '24',
          itcEligibility: 'ELIGIBLE',
          lines: [
            {
              itemId: item.id,
              description: 'Basmati Rice 5kg',
              hsnSac: '1006',
              qtyMilli: 1_000,
              unit: 'KG',
              unitPricePaise: 40000,
              gstRateBps: 500,
            },
          ],
        }),
      );
      assertForbidden(() =>
        handlers[IPC_CHANNELS.EXPENSES_CREATE]!({
          category: 'RENT',
          vendorName: 'Landlord',
          amountPaise: 1500000,
          paymentMode: 'BANK',
        }),
      );
      assertForbidden(() => handlers[IPC_CHANNELS.EXPENSES_LIST]!());
      assertForbidden(() => handlers[IPC_CHANNELS.REPORTS_GET_PNL]!({}));
      assertForbidden(() =>
        handlers[IPC_CHANNELS.GST_GET_PERIOD_REPORT]!({
          fromDate: Date.now() - 86_400_000,
          toDate: Date.now(),
        }),
      );
      assertForbidden(() =>
        handlers[IPC_CHANNELS.GST_EXPORT_GSTR1]!({
          fromDate: Date.now() - 86_400_000,
          toDate: Date.now(),
          format: 'XLSX',
        }),
      );

      // Zero DB mutation across all blocked calls
      expect(countRows()).toEqual(before);

      // Meanwhile, STAFF IS permitted to lookup stock, create a sales invoice, and receive customer Jama
      const stockList = handlers[IPC_CHANNELS.INVENTORY_LIST]!({}) as Array<{ id: string }>;
      expect(stockList.length).toBe(1);

      const staffBill = handlers[IPC_CHANNELS.BILLING_CREATE_DOCUMENT]!({
        docType: 'TAX_INVOICE',
        partyId: customer.id,
        placeOfSupplyState: '24',
        lines: [
          {
            itemId: item.id,
            description: 'Basmati Rice 5kg',
            hsnSac: '1006',
            qtyMilli: 1_000,
            unit: 'KG',
            unitPricePaise: 50000,
            gstRateBps: 500,
          },
        ],
      }) as { id: string };
      expect(staffBill.id).toBeTruthy();

      const staffJama = handlers[IPC_CHANNELS.KHATA_RECORD_PAYMENT]!({
        partyId: customer.id,
        direction: 'IN',
        amountPaise: 25000,
        mode: 'UPI',
      }) as { paymentId: string };
      expect(staffJama.paymentId).toBeTruthy();

      // Audit attribution: journal entries created by Staff carry created_by_role = 'STAFF'
      const journals = dbCtx.db.select().from(schema.journalEntries).all();
      const staffJournals = journals.filter((j) => j.createdByRole === 'STAFF');
      expect(staffJournals.length).toBeGreaterThanOrEqual(2);

      // Switching back to OWNER with Owner PIN restores privileged access
      const backToOwner = handlers[IPC_CHANNELS.AUTH_UNLOCK_WITH_PIN]!({
        pin: '4321',
        targetRole: 'OWNER',
      }) as { activeRole: string };
      expect(backToOwner.activeRole).toBe('OWNER');

      const pnl = handlers[IPC_CHANNELS.REPORTS_GET_PNL]!({}) as { netSalesRevenuePaise: number };
      expect(pnl.netSalesRevenuePaise).toBeGreaterThan(0);
    } finally {
      dbCtx.close();
    }
  });
});
