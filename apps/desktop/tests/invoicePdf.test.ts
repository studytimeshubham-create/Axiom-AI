import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { computeGstinChecksum } from '@axiom/shared';
import { initDatabase } from '../src/main/db/database';
import { saveWorkspace } from '../src/main/domain/workspaceService';
import { createParty } from '../src/main/domain/khataService';
import { createSalesDocument } from '../src/main/domain/billingService';
import { buildInvoiceHtml } from '../src/main/pdf/invoiceTemplate';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'axiom-slice5-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function resolveElectronBinary(): string | null {
  const candidates = [
    resolve(process.cwd(), '../../node_modules/electron/dist/electron.exe'),
    resolve(process.cwd(), 'node_modules/electron/dist/electron.exe'),
    resolve(process.cwd(), '../../node_modules/electron/dist/electron'),
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

describe('Offline A4/A5 Invoice PDF & Dynamic UPI QR Engine', () => {
  it(
    'builds Regular GST, Composition, and Unregistered mixed-script invoices and renders real A4 & A5 %PDF files',
    async () => {
      const dir = createTempDir();
      const dbCtx = initDatabase(join(dir, 'axiom.sqlite'));
      const fontsDir = resolve(process.cwd(), 'resources/fonts');

      try {
        const prefix = '24AABCU9603R1Z';
        const validGstin = `${prefix}${computeGstinChecksum(prefix)}`;

        // 1. Regular GST invoice with English + हिन्दी + ગુજરાતી text and ₹680 balance due
        const regWs = saveWorkspace(dbCtx, {
          legalName: 'Sharma Kirana & Traders',
          tradeName: 'Sharma Kirana Store',
          taxpayerType: 'REGULAR_GST',
          gstin: validGstin,
          stateCode: '24',
          addressLine1: 'Kalupur Market',
          addressLine2: '',
          city: 'Ahmedabad',
          pincode: '380001',
          phone: '9876543210',
          email: 'sharma@example.com',
          upiVpa: 'sharmakirana@upi',
          invoicePrefix: 'INV',
          fyStartMonth: 4,
        });

        const buyer = createParty(dbCtx, {
          name: 'Ramesh Patel / रमेश पटेल / રમેશ પટેલ',
          partyType: 'CUSTOMER',
          phone: '9825099999',
          stateCode: '24',
          billingAddress: 'Navrangpura, Ahmedabad',
          openingBalancePaise: 0,
          creditLimitPaise: 0,
          notes: '',
        });

        const regInv = createSalesDocument(dbCtx, {
          docType: 'TAX_INVOICE',
          partyId: buyer.id,
          isRcm: false,
          applyRoundOff: true,
          amountPaidPaise: 50_000, // ₹500 paid -> ₹680 balance due -> dynamic UPI QR included
          paymentMode: 'CASH',
          paymentReferenceNo: '',
          notes: 'धन्यवाद · આભાર',
          lines: [
            {
              description: 'Basmati Rice 5kg / बासमती चावल / બાસમતી ચોખા',
              hsnSac: '1006',
              qtyMilli: 2_000,
              unit: 'PKT',
              unitPricePaise: 50_000,
              discountType: 'FLAT',
              discountValue: 0,
              gstRateBps: 1800,
              cessRateBps: 0,
              taxInclusive: false,
            },
          ],
        });

        const regA4 = await buildInvoiceHtml({
          workspace: regWs,
          doc: regInv,
          pageSize: 'A4',
          fontsDir,
        });
        const regA5 = await buildInvoiceHtml({
          workspace: regWs,
          doc: regInv,
          pageSize: 'A5',
          fontsDir,
        });

        expect(regA4.upiUri).toContain('upi://pay?pa=sharmakirana%40upi');
        expect(regA4.upiUri).toContain('am=680.00');
        expect(regA4.html).toContain('TAX INVOICE');
        expect(regA4.html).toContain('HSN / SAC Tax Summary');
        expect(regA4.html).toContain('AxiomNotoDevanagari');
        expect(regA4.html).toContain('AxiomNotoGujarati');
        expect(regA4.html).toContain('data:image/png;base64,');
        expect(regA4.html).toContain('Rupees One Thousand One Hundred Eighty Only');
        expect(regA4.html).toContain('बासमती चावल');
        expect(regA4.html).toContain('બાસમતી ચોખા');
        expect(regA5.html).toContain('size: A5 portrait');

        // 2. Composition Scheme Bill of Supply (paid in full -> no UPI QR)
        const compWs = saveWorkspace(dbCtx, {
          legalName: 'Sharma Kirana & Traders',
          tradeName: 'Sharma Kirana Store',
          taxpayerType: 'COMPOSITION',
          gstin: validGstin,
          stateCode: '24',
          addressLine1: 'Kalupur Market',
          addressLine2: '',
          city: 'Ahmedabad',
          pincode: '380001',
          phone: '9876543210',
          email: '',
          upiVpa: 'sharmakirana@upi',
          invoicePrefix: 'INV',
          fyStartMonth: 4,
        });

        const compBos = createSalesDocument(dbCtx, {
          docType: 'BILL_OF_SUPPLY',
          partyId: buyer.id,
          isRcm: false,
          applyRoundOff: true,
          amountPaidPaise: 25_000, // paid in full -> balanceDue = 0 -> omit UPI QR
          paymentMode: 'UPI',
          paymentReferenceNo: 'UTR-11',
          notes: '',
          lines: [
            {
              description: 'Sugar / चीनी / ખાંડ',
              hsnSac: '1701',
              qtyMilli: 5_000,
              unit: 'KG',
              unitPricePaise: 5_000,
              discountType: 'FLAT',
              discountValue: 0,
              gstRateBps: 500,
              cessRateBps: 0,
              taxInclusive: false,
            },
          ],
        });

        const compA4 = await buildInvoiceHtml({
          workspace: compWs,
          doc: compBos,
          pageSize: 'A4',
          fontsDir,
        });
        expect(compA4.upiUri).toBeNull();
        expect(compA4.html).toContain('BILL OF SUPPLY');
        expect(compA4.html).toContain(
          'Composition taxable person, not eligible to collect tax on supplies',
        );
        expect(compA4.html).not.toContain('HSN / SAC Tax Summary');

        // 3. Unregistered / Non-GST Retail Bill
        const unregWs = saveWorkspace(dbCtx, {
          legalName: 'Local Kirana',
          tradeName: 'Local Kirana',
          taxpayerType: 'UNREGISTERED',
          stateCode: '24',
          addressLine1: '',
          addressLine2: '',
          city: 'Vadodara',
          pincode: '390001',
          phone: '',
          email: '',
          upiVpa: 'localkirana@upi',
          invoicePrefix: 'INV',
          fyStartMonth: 4,
        });

        const unregBos = createSalesDocument(dbCtx, {
          docType: 'BILL_OF_SUPPLY',
          partyId: buyer.id,
          isRcm: false,
          applyRoundOff: true,
          amountPaidPaise: 0,
          paymentMode: 'CASH',
          paymentReferenceNo: '',
          notes: '',
          lines: [
            {
              description: 'Tea / चाय / ચા',
              hsnSac: '',
              qtyMilli: 1_000,
              unit: 'PKT',
              unitPricePaise: 15_000,
              discountType: 'FLAT',
              discountValue: 0,
              gstRateBps: 0,
              cessRateBps: 0,
              taxInclusive: false,
            },
          ],
        });

        const unregA5 = await buildInvoiceHtml({
          workspace: unregWs,
          doc: unregBos,
          pageSize: 'A5',
          fontsDir,
        });
        expect(unregA5.upiUri).toContain('am=150.00');
        expect(unregA5.html).toContain('Unregistered / Non-GST');

        // 4. Real Electron Chromium printToPDF verification for A4 & A5 across all 3 regimes
        const electronBin = resolveElectronBinary();
        expect(electronBin).not.toBeNull();

        const jobs = [
          { name: 'reg_a4', html: regA4.html, pageSize: 'A4' },
          { name: 'reg_a5', html: regA5.html, pageSize: 'A5' },
          { name: 'comp_a4', html: compA4.html, pageSize: 'A4' },
          { name: 'unreg_a5', html: unregA5.html, pageSize: 'A5' },
        ].map((item) => {
          const htmlPath = join(dir, `${item.name}.html`);
          const pdfPath = join(dir, `${item.name}.pdf`);
          writeFileSync(htmlPath, item.html, 'utf-8');
          return { ...item, htmlPath, pdfPath };
        });

        const jobFile = join(dir, 'jobs.json');
        writeFileSync(jobFile, JSON.stringify(jobs), 'utf-8');

        const helperScript = resolve(process.cwd(), 'tests/helpers/renderPdfViaElectron.cjs');
        execFileSync(electronBin!, [helperScript, `--user-data-dir=${join(dir, 'electron-ud')}`], {
          env: { ...process.env, AXIOM_PDF_TEST_JOB: jobFile },
          timeout: 30_000,
        });

        for (const job of jobs) {
          const pdfBuf = readFileSync(job.pdfPath);
          expect(pdfBuf.subarray(0, 7).toString('ascii')).toBe('%PDF-1.');
          expect(pdfBuf.byteLength).toBeGreaterThan(15_000);
        }
      } finally {
        dbCtx.close();
      }
    },
    45_000,
  );
});
