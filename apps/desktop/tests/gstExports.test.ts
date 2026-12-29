import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { computeGstinChecksum } from '@axiom/shared';
import { initDatabase } from '../src/main/db/database';
import { saveWorkspace } from '../src/main/domain/workspaceService';
import { createParty } from '../src/main/domain/khataService';
import { createSalesDocument } from '../src/main/domain/billingService';
import { createPurchaseBill } from '../src/main/domain/purchaseService';
import {
  attachManualIrn,
  buildGstr1CsvString,
  buildGstr1ExcelBuffer,
  buildGstr3bExcelBuffer,
  generateNicEInvoiceJsonForIds,
  getGstPeriodReport,
} from '../src/main/domain/gstComplianceService';
import { buildInvoiceHtml } from '../src/main/pdf/invoiceTemplate';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'axiom-slice7-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('GST Compliance Exports (GSTR-1/3B Excel & CSV, NIC v1.1 & Manual IRN on PDF)', () => {
  it('generates GSTR-1/3B workbooks, NIC v1.1 JSON, and renders attached IRN + QR on invoice HTML', async () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom.sqlite'));
    const fontsDir = resolve(process.cwd(), 'resources/fonts');

    try {
      const sellerGstin = `24AABCU9603R1Z${computeGstinChecksum('24AABCU9603R1Z')}`;
      const buyerGstin = `27AAACR5055K1Z${computeGstinChecksum('27AAACR5055K1Z')}`;

      const ws = saveWorkspace(dbCtx, {
        legalName: 'Vraj Sales & Services',
        tradeName: 'Vraj Sales & Services',
        taxpayerType: 'REGULAR_GST',
        gstin: sellerGstin,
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

      const b2bBuyer = createParty(dbCtx, {
        name: 'Mumbai Wholesale Corp',
        partyType: 'CUSTOMER',
        phone: '9820012345',
        gstin: buyerGstin,
        stateCode: '27',
        billingAddress: 'Andheri East, Mumbai 400069',
        openingBalancePaise: 0,
        creditLimitPaise: 0,
        notes: '',
      });

      const supplier = createParty(dbCtx, {
        name: 'Gujarat Pipes Ltd',
        partyType: 'SUPPLIER',
        phone: '9825012345',
        gstin: sellerGstin,
        stateCode: '24',
        billingAddress: 'Ahmedabad',
        openingBalancePaise: 0,
        creditLimitPaise: 0,
        notes: '',
      });

      const docDate = new Date(2026, 11, 20).getTime(); // Dec 2026
      const inv = createSalesDocument(dbCtx, {
        docType: 'TAX_INVOICE',
        docDate,
        partyId: b2bBuyer.id,
        isRcm: false,
        applyRoundOff: true,
        amountPaidPaise: 0,
        paymentMode: 'BANK',
        paymentReferenceNo: '',
        notes: '',
        lines: [
          {
            description: 'PVC Pipe Bundle',
            hsnSac: '3917',
            qtyMilli: 10_000,
            unit: 'PCS',
            unitPricePaise: 10_000, // ₹1,000 + 18% IGST = ₹1,180
            discountType: 'FLAT',
            discountValue: 0,
            gstRateBps: 1800,
            cessRateBps: 0,
            taxInclusive: false,
          },
        ],
      });

      createPurchaseBill(dbCtx, {
        docDate,
        partyId: supplier.id,
        supplierBillNo: 'GP-501',
        itcEligibility: 'ELIGIBLE',
        applyRoundOff: true,
        amountPaidPaise: 0,
        paymentMode: 'BANK',
        paymentReferenceNo: '',
        notes: '',
        lines: [
          {
            description: 'Raw PVC',
            hsnSac: '3917',
            qtyMilli: 5_000,
            unit: 'PCS',
            unitPricePaise: 10_000, // ₹500 + ₹45 CGST + ₹45 SGST
            discountType: 'FLAT',
            discountValue: 0,
            gstRateBps: 1800,
            cessRateBps: 0,
            taxInclusive: false,
          },
        ],
      });

      const report = getGstPeriodReport(dbCtx, { year: 2026, month: 12 });
      expect(report.issues.filter((i) => i.severity === 'ERROR')).toHaveLength(0);
      expect(report.gstr1.b2b).toHaveLength(1);
      expect(report.gstr3b.sup_details.osup_det.iamt).toBe(180);
      expect(report.gstr3b.itc_elg.itc_net.camt).toBe(45);
      expect(report.gstr3b.itc_elg.itc_net.samt).toBe(45);

      // Verify ExcelJS .xlsx buffers (PK zip header) & CSV
      const gstr1Xlsx = await buildGstr1ExcelBuffer(report.gstr1);
      expect(gstr1Xlsx.subarray(0, 2).toString('ascii')).toBe('PK');
      expect(gstr1Xlsx.byteLength).toBeGreaterThan(3_000);

      const gstr3bXlsx = await buildGstr3bExcelBuffer(report.gstr3b);
      expect(gstr3bXlsx.subarray(0, 2).toString('ascii')).toBe('PK');

      const csv = buildGstr1CsvString(report.gstr1);
      expect(csv).toContain(buyerGstin);
      expect(csv).toContain(inv.docNumber);

      // Verify NIC e-Invoice Bulk JSON v1.1
      const nicBulk = generateNicEInvoiceJsonForIds(dbCtx, { documentIds: [inv.id] });
      expect(nicBulk).toHaveLength(1);
      expect(nicBulk[0]!.Version).toBe('1.1');
      expect(nicBulk[0]!.BuyerDtls.Gstin).toBe(buyerGstin);

      // Attach manual IRN & verify invoice PDF HTML includes official NIC IRN + QR block
      const withIrn = attachManualIrn(dbCtx, {
        documentId: inv.id,
        irn: '3c94f8f5d1a3b7c8e9f01234567890abcdef1234567890abcdef1234567890ab',
        irnAckNo: '112610098765432',
        irnAckDate: '2026-12-29 14:45:00',
        irnQrString: 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJkYXRhIjoic2lnbmVkIn0.sig',
      });
      expect(withIrn.irn).toContain('3c94f8f5');

      const htmlRes = await buildInvoiceHtml({
        workspace: ws,
        doc: withIrn,
        pageSize: 'A4',
        fontsDir,
      });
      expect(htmlRes.html).toContain('NIC e-Invoice Details');
      expect(htmlRes.html).toContain('112610098765432');
      expect(htmlRes.html).toContain('NIC Signed QR');
    } finally {
      dbCtx.close();
    }
  });
});
