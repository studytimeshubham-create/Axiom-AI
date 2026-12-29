import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { computeGstinChecksum } from '@axiom/shared';
import { initDatabase } from '../src/main/db/database';
import { LocalBlobStore } from '../src/main/storage/blobStore';
import { saveWorkspace } from '../src/main/domain/workspaceService';
import { createItem, listItems } from '../src/main/domain/inventoryService';
import { createParty, getPartyStatement } from '../src/main/domain/khataService';
import { createSalesDocument } from '../src/main/domain/billingService';
import {
  createPurchaseBill,
  createPurchaseOrder,
  getPurchaseSummary,
  hydratePurchaseDocument,
  settlePurchasePayment,
  voidPurchaseBill,
} from '../src/main/domain/purchaseService';
import {
  createExpense,
  getDaybook,
  getProfitAndLoss,
  voidExpense,
} from '../src/main/domain/reportsService';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'axiom-slice6-'));
  tempDirs.push(dir);
  return dir;
}

function seedRegularGstShop(dbCtx: ReturnType<typeof initDatabase>) {
  const prefix = '24AABCU9603R1Z';
  const gstin = `${prefix}${computeGstinChecksum(prefix)}`;
  return saveWorkspace(dbCtx, {
    legalName: 'Vraj Sales & Services',
    tradeName: 'Vraj Sales & Services',
    taxpayerType: 'REGULAR_GST',
    gstin,
    stateCode: '24',
    addressLine1: 'Kalol GIDC',
    addressLine2: '',
    city: 'Vadodara',
    pincode: '390001',
    phone: '9876543210',
    email: 'vraj@example.com',
    upiVpa: 'vraj@upi',
    invoicePrefix: 'INV',
    fyStartMonth: 4,
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Purchase Orders, Purchase Bills, Stock-In, Vendor Khata & ITC', () => {
  it('converts PO partially & fully to Purchase Bills, increments stock, updates Vendor Khata & ITC, and reverses cleanly on void', () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom.sqlite'));

    try {
      seedRegularGstShop(dbCtx);

      const item = createItem(dbCtx, {
        name: 'PVC Pipe 2 inch',
        sku: 'PVC-2',
        hsnSac: '3917',
        unit: 'PCS',
        salePricePaise: 15_000,
        purchasePricePaise: 9_000,
        gstRateBps: 1800,
        cessRateBps: 0,
        taxInclusive: false,
        openingStockMilli: 0,
        lowStockThresholdMilli: 5_000,
      });

      const patel = createParty(dbCtx, {
        name: 'Patel Traders',
        partyType: 'SUPPLIER',
        phone: '9825000001',
        stateCode: '24',
        billingAddress: 'GIDC',
        openingBalancePaise: 0,
        creditLimitPaise: 0,
        notes: '',
      });

      // 1. Create PO for 10 units @ ₹100 + 18% GST -> no stock/Khata change yet
      const po = createPurchaseOrder(dbCtx, {
        partyId: patel.id,
        status: 'SENT',
        notes: 'Urgent order',
        lines: [
          {
            itemId: item.id,
            description: item.name,
            hsnSac: item.hsnSac,
            qtyMilli: 10_000, // 10 PCS
            unit: 'PCS',
            unitPricePaise: 10_000, // ₹100
            discountType: 'FLAT',
            discountValue: 0,
            gstRateBps: 1800,
            cessRateBps: 0,
            taxInclusive: false,
          },
        ],
      });
      expect(po.docNumber).toMatch(/^PO\/\d{2}-\d{2}\/0001$/);
      expect(listItems(dbCtx)[0]!.currentStockMilli).toBe(0);
      expect(getPartyStatement(dbCtx, patel.id).closingBalancePaise).toBe(0);

      // 2. Receive 8 units against PO -> PO becomes PARTIALLY_RECEIVED, stock = 8, Vendor Khata = -₹944, ITC = ₹144
      const pb1 = createPurchaseBill(dbCtx, {
        partyId: patel.id,
        supplierBillNo: 'PT-101',
        sourcePoId: po.id,
        itcEligibility: 'ELIGIBLE',
        applyRoundOff: true,
        amountPaidPaise: 0,
        paymentMode: 'BANK',
        paymentReferenceNo: '',
        notes: 'First delivery',
        lines: [
          {
            sourcePoLineId: po.lines[0]!.id,
            itemId: item.id,
            description: item.name,
            hsnSac: item.hsnSac,
            qtyMilli: 8_000, // 8 PCS -> ₹800 + ₹144 GST = ₹944
            unit: 'PCS',
            unitPricePaise: 10_000,
            discountType: 'FLAT',
            discountValue: 0,
            gstRateBps: 1800,
            cessRateBps: 0,
            taxInclusive: false,
          },
        ],
      });

      expect(pb1.docNumber).toMatch(/^PB\/\d{2}-\d{2}\/0001$/);
      expect(pb1.grandTotalPaise).toBe(94_400);
      expect(pb1.cgstPaise).toBe(7_200);
      expect(pb1.sgstPaise).toBe(7_200);
      expect(hydratePurchaseDocument(dbCtx, po.id).status).toBe('PARTIALLY_RECEIVED');

      const skuAfterPb1 = listItems(dbCtx)[0]!;
      expect(skuAfterPb1.currentStockMilli).toBe(8_000);
      expect(skuAfterPb1.purchasePricePaise).toBe(10_000); // Updated latest cost
      expect(getPartyStatement(dbCtx, patel.id).closingBalancePaise).toBe(-94_400);

      const summaryAfterPb1 = getPurchaseSummary(dbCtx);
      expect(summaryAfterPb1.totalEligibleItcPaise).toBe(14_400);
      expect(summaryAfterPb1.openPosCount).toBe(1);

      // 3. Receive remaining 2 units -> PO becomes COMPLETED
      const pb2 = createPurchaseBill(dbCtx, {
        partyId: patel.id,
        supplierBillNo: 'PT-102',
        sourcePoId: po.id,
        itcEligibility: 'ELIGIBLE',
        applyRoundOff: true,
        amountPaidPaise: 0,
        paymentMode: 'BANK',
        paymentReferenceNo: '',
        notes: 'Balance delivery',
        lines: [
          {
            sourcePoLineId: po.lines[0]!.id,
            itemId: item.id,
            description: item.name,
            hsnSac: item.hsnSac,
            qtyMilli: 2_000,
            unit: 'PCS',
            unitPricePaise: 10_000,
            discountType: 'FLAT',
            discountValue: 0,
            gstRateBps: 1800,
            cessRateBps: 0,
            taxInclusive: false,
          },
        ],
      });
      expect(hydratePurchaseDocument(dbCtx, po.id).status).toBe('COMPLETED');
      expect(listItems(dbCtx)[0]!.currentStockMilli).toBe(10_000);

      // 4. Pay PB1 in full & void PB2 -> stock drops back to 8, Vendor Khata settled to ₹0
      const paidPb1 = settlePurchasePayment(dbCtx, {
        documentId: pb1.id,
        amountPaise: 94_400,
        mode: 'UPI',
        referenceNo: 'UTR-777',
        notes: 'Settled PB1',
      });
      expect(paidPb1.status).toBe('PAID');

      const voidedPb2 = voidPurchaseBill(dbCtx, {
        documentId: pb2.id,
        reason: 'Wrong batch returned',
      });
      expect(voidedPb2.status).toBe('VOIDED');
      expect(listItems(dbCtx)[0]!.currentStockMilli).toBe(8_000);
      expect(getPartyStatement(dbCtx, patel.id).closingBalancePaise).toBe(0);

      // Global double-entry invariant check
      const ledgerTotals = dbCtx.sqlite
        .prepare<[], { d: number; c: number }>(
          'SELECT SUM(debit_paise) AS d, SUM(credit_paise) AS c FROM journal_lines',
        )
        .get()!;
      expect(ledgerTotals.d).toBe(ledgerTotals.c);
    } finally {
      dbCtx.close();
    }
  });
});

describe('Expenses, Daybook & Profit & Loss Accuracy (Excludes GST & Nets Voids)', () => {
  it('computes P&L excluding GST collected & claimable ITC and updates immediately on expense void', async () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom-pnl.sqlite'));
    const blobStore = new LocalBlobStore(join(dir, 'blobs'));

    try {
      seedRegularGstShop(dbCtx);

      const buyer = createParty(dbCtx, {
        name: 'Retail Buyer',
        partyType: 'CUSTOMER',
        phone: '',
        stateCode: '24',
        billingAddress: '',
        openingBalancePaise: 0,
        creditLimitPaise: 0,
        notes: '',
      });
      const vendor = createParty(dbCtx, {
        name: 'Wholesale Supplier',
        partyType: 'SUPPLIER',
        phone: '',
        stateCode: '24',
        billingAddress: '',
        openingBalancePaise: 0,
        creditLimitPaise: 0,
        notes: '',
      });

      // Sale: ₹2,000 taxable + ₹360 GST = ₹2,360 (Paid via Cash)
      createSalesDocument(dbCtx, {
        docType: 'TAX_INVOICE',
        partyId: buyer.id,
        isRcm: false,
        applyRoundOff: true,
        amountPaidPaise: 236_000,
        paymentMode: 'CASH',
        paymentReferenceNo: '',
        notes: '',
        lines: [
          {
            description: 'Goods Sold',
            hsnSac: '3917',
            qtyMilli: 1_000,
            unit: 'PCS',
            unitPricePaise: 200_000,
            discountType: 'FLAT',
            discountValue: 0,
            gstRateBps: 1800,
            cessRateBps: 0,
            taxInclusive: false,
          },
        ],
      });

      // Purchase: ₹1,000 taxable + ₹180 Eligible ITC = ₹1,180 (Credit)
      createPurchaseBill(dbCtx, {
        partyId: vendor.id,
        supplierBillNo: 'SUP-1',
        itcEligibility: 'ELIGIBLE',
        applyRoundOff: true,
        amountPaidPaise: 0,
        paymentMode: 'BANK',
        paymentReferenceNo: '',
        notes: '',
        lines: [
          {
            description: 'Goods Purchased',
            hsnSac: '3917',
            qtyMilli: 1_000,
            unit: 'PCS',
            unitPricePaise: 100_000,
            discountType: 'FLAT',
            discountValue: 0,
            gstRateBps: 1800,
            cessRateBps: 0,
            taxInclusive: false,
          },
        ],
      });

      // Expense 1: ₹300 Rent (Cash, no GST)
      const rentExp = await createExpense(dbCtx, blobStore, {
        category: 'RENT',
        vendorName: 'Landlord',
        amountPaise: 30_000,
        gstPaise: 0,
        itcEligible: false,
        paymentMode: 'CASH',
        referenceNo: '',
        notes: 'Shop rent',
      });

      // Expense 2: ₹200 + ₹36 GST Eligible ITC (UPI) -> Operating cost = ₹200, ITC += ₹36
      await createExpense(dbCtx, blobStore, {
        category: 'TRANSPORT',
        vendorName: 'Logistics Co',
        amountPaise: 20_000,
        gstPaise: 3_600,
        itcEligible: true,
        paymentMode: 'UPI',
        referenceNo: 'UTR-EXP',
        notes: 'Delivery freight',
      });

      const pnl = getProfitAndLoss(dbCtx);
      expect(pnl.netSalesRevenuePaise).toBe(200_000); // ₹2,000 (ex-GST)
      expect(pnl.purchaseCogsPaise).toBe(100_000); // ₹1,000 (ex-ITC)
      expect(pnl.grossProfitPaise).toBe(100_000); // ₹1,000
      expect(pnl.operatingExpensesPaise).toBe(50_000); // ₹300 + ₹200 (ex-ITC)
      expect(pnl.netProfitPaise).toBe(50_000); // ₹500
      expect(pnl.outputGstCollectedPaise).toBe(36_000); // ₹360
      expect(pnl.eligibleInputItcPaise).toBe(21_600); // ₹180 + ₹36 = ₹216

      // Void Rent expense -> Operating Expenses drops to ₹200, Net Profit rises to ₹800
      voidExpense(dbCtx, rentExp.id, 'Duplicate rent entry');
      const pnlAfterVoid = getProfitAndLoss(dbCtx);
      expect(pnlAfterVoid.operatingExpensesPaise).toBe(20_000);
      expect(pnlAfterVoid.netProfitPaise).toBe(80_000);

      // Daybook reflects cash in (₹2,360 + ₹300 void reversal) and bank/UPI out (₹236)
      const daybook = getDaybook(dbCtx);
      expect(daybook.entries.length).toBeGreaterThanOrEqual(5);
      expect(daybook.totalBankOutPaise).toBe(23_600);
    } finally {
      dbCtx.close();
    }
  });
});
