import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { computeGstinChecksum } from '@axiom/shared';
import { initDatabase } from '../src/main/db/database';
import { saveWorkspace } from '../src/main/domain/workspaceService';
import { createItem, listItems } from '../src/main/domain/inventoryService';
import { createParty, getPartyStatement } from '../src/main/domain/khataService';
import {
  convertEstimateToInvoice,
  createSalesDocument,
  getSalesSummary,
  settleInvoicePayment,
  voidSalesDocument,
} from '../src/main/domain/billingService';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'axiom-slice4-'));
  tempDirs.push(dir);
  return dir;
}

function seedRegularGstShop(dbCtx: ReturnType<typeof initDatabase>) {
  const prefix = '24AABCU9603R1Z';
  const gstin = `${prefix}${computeGstinChecksum(prefix)}`;
  return saveWorkspace(dbCtx, {
    legalName: 'Sharma Traders',
    tradeName: 'Sharma Traders',
    taxpayerType: 'REGULAR_GST',
    gstin,
    stateCode: '24',
    addressLine1: 'CG Road',
    addressLine2: '',
    city: 'Ahmedabad',
    pincode: '380009',
    phone: '9876543210',
    email: 'sharma@example.com',
    upiVpa: 'sharma@upi',
    invoicePrefix: 'INV',
    fyStartMonth: 4,
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Sales Billing, GST Ledger Wiring, Stock & Khata Integration', () => {
  it('posts a ₹1,180 intrastate Tax Invoice with ₹500 partial cash, updates stock & Khata, and reverses cleanly on void', () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom.sqlite'));

    try {
      seedRegularGstShop(dbCtx);

      const item = createItem(dbCtx, {
        name: 'LED Panel 18W',
        sku: 'LED-18W',
        hsnSac: '9405',
        unit: 'PCS',
        salePricePaise: 50_000, // ₹500
        purchasePricePaise: 35_000,
        gstRateBps: 1800,
        cessRateBps: 0,
        taxInclusive: false,
        openingStockMilli: 10_000, // 10 PCS
        lowStockThresholdMilli: 2_000,
      });

      const ramesh = createParty(dbCtx, {
        name: 'Ramesh Patel',
        partyType: 'CUSTOMER',
        phone: '9876500001',
        stateCode: '24', // Same state -> CGST + SGST
        billingAddress: 'Ahmedabad',
        openingBalancePaise: 0,
        creditLimitPaise: 0,
        notes: '',
      });

      const inv = createSalesDocument(dbCtx, {
        docType: 'TAX_INVOICE',
        partyId: ramesh.id,
        isRcm: false,
        applyRoundOff: true,
        amountPaidPaise: 50_000, // ₹500 partial cash
        paymentMode: 'CASH',
        paymentReferenceNo: '',
        notes: 'Counter sale',
        lines: [
          {
            itemId: item.id,
            description: item.name,
            hsnSac: item.hsnSac,
            qtyMilli: 2_000, // 2 PCS -> ₹1,000 + ₹90 CGST + ₹90 SGST = ₹1,180
            unit: 'PCS',
            unitPricePaise: 50_000,
            discountType: 'FLAT',
            discountValue: 0,
            gstRateBps: 1800,
            cessRateBps: 0,
            taxInclusive: false,
          },
        ],
      });

      expect(inv.docNumber).toMatch(/^INV\/\d{2}-\d{2}\/0001$/);
      expect(inv.isInterstate).toBe(false);
      expect(inv.taxableValuePaise).toBe(100_000);
      expect(inv.cgstPaise).toBe(9_000);
      expect(inv.sgstPaise).toBe(9_000);
      expect(inv.igstPaise).toBe(0);
      expect(inv.grandTotalPaise).toBe(118_000);
      expect(inv.amountPaidPaise).toBe(50_000);
      expect(inv.balanceDuePaise).toBe(68_000);
      expect(inv.status).toBe('PARTIALLY_PAID');

      // Stock deducted: 10 - 2 = 8 PCS
      const stockAfterSale = listItems(dbCtx).find((i) => i.id === item.id)!;
      expect(stockAfterSale.currentStockMilli).toBe(8_000);

      // Customer Khata increased by ₹680 (1180 Dr - 500 Cr)
      const khataAfterSale = getPartyStatement(dbCtx, ramesh.id);
      expect(khataAfterSale.closingBalancePaise).toBe(68_000);
      expect(khataAfterSale.entries).toHaveLength(2); // Invoice + immediate Payment In

      // Global ledger balance holds: SUM(debit) === SUM(credit)
      const ledgerSum = dbCtx.sqlite
        .prepare<[], { d: number; c: number }>(
          'SELECT SUM(debit_paise) AS d, SUM(credit_paise) AS c FROM journal_lines',
        )
        .get()!;
      expect(ledgerSum.d).toBe(ledgerSum.c);

      // Void invoice -> restores stock to 10 PCS, reverses invoice + allocated payment -> Khata back to ₹0
      const voided = voidSalesDocument(dbCtx, {
        documentId: inv.id,
        reason: 'Customer cancelled order',
      });
      expect(voided.status).toBe('VOIDED');
      expect(voided.balanceDuePaise).toBe(0);

      const stockAfterVoid = listItems(dbCtx).find((i) => i.id === item.id)!;
      expect(stockAfterVoid.currentStockMilli).toBe(10_000);

      const khataAfterVoid = getPartyStatement(dbCtx, ramesh.id);
      expect(khataAfterVoid.closingBalancePaise).toBe(0);

      const ledgerSumAfterVoid = dbCtx.sqlite
        .prepare<[], { d: number; c: number }>(
          'SELECT SUM(debit_paise) AS d, SUM(credit_paise) AS c FROM journal_lines',
        )
        .get()!;
      expect(ledgerSumAfterVoid.d).toBe(ledgerSumAfterVoid.c);
    } finally {
      dbCtx.close();
    }
  });

  it('handles interstate IGST, bill-by-bill settlement, Credit Note stock return, and Estimate conversion', () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom-interstate.sqlite'));

    try {
      seedRegularGstShop(dbCtx);

      const wire = createItem(dbCtx, {
        name: 'Copper Wire Coil',
        sku: 'WIRE-01',
        hsnSac: '8544',
        unit: 'BOX',
        salePricePaise: 100_000, // ₹1,000
        purchasePricePaise: 70_000,
        gstRateBps: 1800,
        cessRateBps: 0,
        taxInclusive: false,
        openingStockMilli: 20_000, // 20 BOX
        lowStockThresholdMilli: 5_000,
      });

      const mumbaiBuyer = createParty(dbCtx, {
        name: 'Mumbai Electricals',
        partyType: 'CUSTOMER',
        phone: '9820012345',
        stateCode: '27', // Maharashtra != Gujarat (24) -> IGST
        billingAddress: 'Andheri, Mumbai',
        openingBalancePaise: 0,
        creditLimitPaise: 0,
        notes: '',
      });

      // 1. Estimate does not touch stock or Khata
      const est = createSalesDocument(dbCtx, {
        docType: 'ESTIMATE',
        partyId: mumbaiBuyer.id,
        isRcm: false,
        applyRoundOff: true,
        amountPaidPaise: 0,
        paymentMode: 'CASH',
        paymentReferenceNo: '',
        notes: 'Quotation',
        lines: [
          {
            itemId: wire.id,
            description: wire.name,
            hsnSac: wire.hsnSac,
            qtyMilli: 3_000, // 3 BOX
            unit: 'BOX',
            unitPricePaise: 100_000,
            discountType: 'FLAT',
            discountValue: 0,
            gstRateBps: 1800,
            cessRateBps: 0,
            taxInclusive: false,
          },
        ],
      });
      expect(est.isInterstate).toBe(true);
      expect(est.igstPaise).toBe(54_000); // 18% of ₹3,000 = ₹540
      expect(listItems(dbCtx)[0]!.currentStockMilli).toBe(20_000);
      expect(getPartyStatement(dbCtx, mumbaiBuyer.id).closingBalancePaise).toBe(0);

      // 2. Convert Estimate -> Interstate Tax Invoice (Full Credit)
      const inv = convertEstimateToInvoice(dbCtx, {
        estimateId: est.id,
        amountPaidPaise: 0,
        paymentMode: 'UPI',
        paymentReferenceNo: '',
      });
      expect(inv.docType).toBe('TAX_INVOICE');
      expect(inv.isInterstate).toBe(true);
      expect(inv.igstPaise).toBe(54_000);
      expect(inv.grandTotalPaise).toBe(354_000); // ₹3,540
      expect(listItems(dbCtx)[0]!.currentStockMilli).toBe(17_000); // 20 - 3
      expect(getPartyStatement(dbCtx, mumbaiBuyer.id).closingBalancePaise).toBe(354_000);

      // 3. Settle invoice in full via UPI
      const settled = settleInvoicePayment(dbCtx, {
        documentId: inv.id,
        amountPaise: 354_000,
        mode: 'UPI',
        referenceNo: 'UPI-999',
        notes: 'Full payment',
      });
      expect(settled.status).toBe('PAID');
      expect(settled.balanceDuePaise).toBe(0);
      expect(getPartyStatement(dbCtx, mumbaiBuyer.id).closingBalancePaise).toBe(0);

      // 4. Issue Credit Note for 1 returned BOX -> restores stock to 18 BOX & credits buyer ₹1,180
      const cn = createSalesDocument(dbCtx, {
        docType: 'CREDIT_NOTE',
        partyId: mumbaiBuyer.id,
        sourceDocId: inv.id,
        isRcm: false,
        applyRoundOff: true,
        amountPaidPaise: 0,
        paymentMode: 'CASH',
        paymentReferenceNo: '',
        notes: '1 box damaged in transit',
        lines: [
          {
            itemId: wire.id,
            description: wire.name,
            hsnSac: wire.hsnSac,
            qtyMilli: 1_000,
            unit: 'BOX',
            unitPricePaise: 100_000,
            discountType: 'FLAT',
            discountValue: 0,
            gstRateBps: 1800,
            cessRateBps: 0,
            taxInclusive: false,
          },
        ],
      });
      expect(cn.docType).toBe('CREDIT_NOTE');
      expect(cn.grandTotalPaise).toBe(118_000);
      expect(listItems(dbCtx)[0]!.currentStockMilli).toBe(18_000); // 17 + 1
      expect(getPartyStatement(dbCtx, mumbaiBuyer.id).closingBalancePaise).toBe(-118_000);

      const summary = getSalesSummary(dbCtx);
      expect(summary.totalInvoicesCount).toBe(1);
      expect(summary.totalSalesPaise).toBe(236_000); // ₹3,540 - ₹1,180 credit note
    } finally {
      dbCtx.close();
    }
  });

  it('blocks Tax Invoice and enforces zero-tax Bill of Supply in Composition regime', () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom-comp.sqlite'));

    try {
      const prefix = '24AABCU9603R1Z';
      const gstin = `${prefix}${computeGstinChecksum(prefix)}`;
      saveWorkspace(dbCtx, {
        legalName: 'Comp Store',
        tradeName: 'Comp Store',
        taxpayerType: 'COMPOSITION',
        gstin,
        stateCode: '24',
        addressLine1: '',
        addressLine2: '',
        city: 'Surat',
        pincode: '395003',
        phone: '',
        email: '',
        upiVpa: '',
        invoicePrefix: 'INV',
        fyStartMonth: 4,
      });

      expect(() =>
        createSalesDocument(dbCtx, {
          docType: 'TAX_INVOICE',
          isRcm: false,
          applyRoundOff: true,
          amountPaidPaise: 10_000,
          paymentMode: 'CASH',
          paymentReferenceNo: '',
          notes: '',
          lines: [
            {
              description: 'Sugar 1kg',
              hsnSac: '1701',
              qtyMilli: 1_000,
              unit: 'KG',
              unitPricePaise: 10_000,
              discountType: 'FLAT',
              discountValue: 0,
              gstRateBps: 500,
              cessRateBps: 0,
              taxInclusive: false,
            },
          ],
        }),
      ).toThrow(/Tax Invoices can only be issued under Regular GST/);

      const bos = createSalesDocument(dbCtx, {
        docType: 'BILL_OF_SUPPLY',
        isRcm: false,
        applyRoundOff: true,
        amountPaidPaise: 10_000,
        paymentMode: 'CASH',
        paymentReferenceNo: '',
        notes: '',
        lines: [
          {
            description: 'Sugar 1kg',
            hsnSac: '1701',
            qtyMilli: 1_000,
            unit: 'KG',
            unitPricePaise: 10_000,
            discountType: 'FLAT',
            discountValue: 0,
            gstRateBps: 500,
            cessRateBps: 0,
            taxInclusive: false,
          },
        ],
      });
      expect(bos.cgstPaise).toBe(0);
      expect(bos.sgstPaise).toBe(0);
      expect(bos.grandTotalPaise).toBe(10_000);
      expect(bos.status).toBe('PAID');
    } finally {
      dbCtx.close();
    }
  });
});
