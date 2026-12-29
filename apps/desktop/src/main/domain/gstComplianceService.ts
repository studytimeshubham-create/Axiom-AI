import { writeFileSync } from 'node:fs';
import { dialog } from 'electron';
import ExcelJS from 'exceljs';
import { and, eq } from 'drizzle-orm';
import * as schema from '@axiom/shared/schema';
import {
  AttachManualIrnInputSchema,
  buildGstr1Payload,
  buildGstr3bPayload,
  buildNicEInvoiceBulkJson,
  ExportFileResultSchema,
  ExportGstr1InputSchema,
  ExportGstr3bInputSchema,
  ExportNicEInvoiceInputSchema,
  formatReturnPeriod,
  GstPeriodInputSchema,
  nextHlcTimestamp,
  validateGstin,
  validateGstPeriod,
  type AttachManualIrnInput,
  type ExportFileResult,
  type ExportGstr1Input,
  type ExportGstr3bInput,
  type ExportNicEInvoiceInput,
  type GstPeriodInput,
  type GstPeriodReport,
  type Gstr1Payload,
  type Gstr3bPayload,
  type SalesDocumentDto,
} from '@axiom/shared';
import type { DatabaseContext } from '../db/database';
import { requireActiveWorkspace } from './workspaceService';
import { getSalesDocument, listSalesDocuments } from './billingService';
import { listPurchaseDocuments } from './purchaseService';
import { listExpenses } from './reportsService';
import { renderHtmlToPdfBuffer } from '../pdf/invoicePdfService';

function monthBounds(year: number, month: number): { startMs: number; endMs: number } {
  const startMs = new Date(year, month - 1, 1, 0, 0, 0, 0).getTime();
  const endMs = new Date(year, month, 0, 23, 59, 59, 999).getTime();
  return { startMs, endMs };
}

export function getGstPeriodReport(
  dbCtx: DatabaseContext,
  rawInput: GstPeriodInput,
): GstPeriodReport {
  const { year, month } = GstPeriodInputSchema.parse(rawInput);
  const workspace = requireActiveWorkspace(dbCtx);
  const { startMs, endMs } = monthBounds(year, month);

  const allSales = listSalesDocuments(dbCtx, { limit: 300 }).filter(
    (d) => d.docDate >= startMs && d.docDate <= endMs,
  );
  const allPurchases = listPurchaseDocuments(dbCtx, { limit: 300 }).filter(
    (d) => d.docDate >= startMs && d.docDate <= endMs,
  );
  const allExpenses = listExpenses(dbCtx, 300).filter(
    (e) => e.expenseDate >= startMs && e.expenseDate <= endMs,
  );

  const issues = validateGstPeriod({ workspace, salesDocs: allSales });
  const gstr1 = buildGstr1Payload({ workspace, year, month, salesDocs: allSales });
  const gstr3b = buildGstr3bPayload({
    workspace,
    year,
    month,
    salesDocs: allSales,
    purchaseDocs: allPurchases,
    expenses: allExpenses,
  });

  const b2bEligibleDocs = allSales.filter(
    (d) =>
      d.status !== 'VOIDED' &&
      (d.docType === 'TAX_INVOICE' || d.docType === 'CREDIT_NOTE' || d.docType === 'DEBIT_NOTE') &&
      Boolean(d.partyGstin && validateGstin(d.partyGstin).valid),
  );

  return {
    year,
    month,
    returnPeriod: formatReturnPeriod(year, month),
    issues,
    gstr1,
    gstr3b,
    b2bEligibleDocs,
  };
}

export async function buildGstr1ExcelBuffer(gstr1: Gstr1Payload): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Axiom AI';
  wb.created = new Date();

  const b2bSheet = wb.addWorksheet('B2B');
  b2bSheet.addRow([
    'Buyer GSTIN',
    'Invoice No',
    'Invoice Date',
    'Invoice Value',
    'Place of Supply',
    'Reverse Charge',
    'Rate (%)',
    'Taxable Value',
    'IGST',
    'CGST',
    'SGST',
    'Cess',
  ]);
  for (const party of gstr1.b2b) {
    for (const inv of party.inv) {
      for (const itm of inv.itms) {
        b2bSheet.addRow([
          party.ctin,
          inv.inum,
          inv.idt,
          inv.val,
          inv.pos,
          inv.rchrg,
          itm.itm_det.rt,
          itm.itm_det.txval,
          itm.itm_det.iamt ?? 0,
          itm.itm_det.camt ?? 0,
          itm.itm_det.samt ?? 0,
          itm.itm_det.csamt,
        ]);
      }
    }
  }

  const b2csSheet = wb.addWorksheet('B2CS');
  b2csSheet.addRow([
    'Supply Type',
    'Place of Supply',
    'Rate (%)',
    'Taxable Value',
    'IGST',
    'CGST',
    'SGST',
    'Cess',
  ]);
  for (const row of gstr1.b2cs) {
    b2csSheet.addRow([
      row.sply_ty,
      row.pos,
      row.rt,
      row.txval,
      row.iamt ?? 0,
      row.camt ?? 0,
      row.samt ?? 0,
      row.csamt,
    ]);
  }

  const cdnrSheet = wb.addWorksheet('CDNR');
  cdnrSheet.addRow([
    'Buyer GSTIN',
    'Note Type',
    'Note No',
    'Note Date',
    'Note Value',
    'Place of Supply',
    'Rate (%)',
    'Taxable Value',
    'IGST',
    'CGST',
    'SGST',
    'Cess',
  ]);
  for (const party of gstr1.cdnr) {
    for (const nt of party.nt) {
      for (const itm of nt.itms) {
        cdnrSheet.addRow([
          party.ctin,
          nt.ntty,
          nt.nt_num,
          nt.nt_dt,
          nt.val,
          nt.pos,
          itm.itm_det.rt,
          itm.itm_det.txval,
          itm.itm_det.iamt ?? 0,
          itm.itm_det.camt ?? 0,
          itm.itm_det.samt ?? 0,
          itm.itm_det.csamt,
        ]);
      }
    }
  }

  const hsnSheet = wb.addWorksheet('HSN Summary');
  hsnSheet.addRow([
    'HSN/SAC',
    'Description',
    'UQC',
    'Total Qty',
    'Total Value',
    'GST Rate (%)',
    'Taxable Value',
    'IGST',
    'CGST',
    'SGST',
    'Cess',
  ]);
  for (const h of gstr1.hsn.data) {
    hsnSheet.addRow([
      h.hsn_sc,
      h.desc,
      h.uqc,
      h.qty,
      h.val,
      h.rt,
      h.txval,
      h.iamt,
      h.camt,
      h.samt,
      h.csamt,
    ]);
  }

  const docSheet = wb.addWorksheet('Doc Summary');
  docSheet.addRow(['Document Type', 'From', 'To', 'Total Issued', 'Cancelled', 'Net Issued']);
  for (const det of gstr1.doc_issue.doc_det) {
    for (const d of det.docs) {
      docSheet.addRow([det.doc_typ, d.from, d.to, d.totnum, d.cancel, d.net_issue]);
    }
  }

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

export function buildGstr1CsvString(gstr1: Gstr1Payload): string {
  const lines = [
    'Section,Party GSTIN,Doc No,Date,PoS,Rate %,Taxable Value,IGST,CGST,SGST,Cess,Total Value',
  ];
  for (const party of gstr1.b2b) {
    for (const inv of party.inv) {
      for (const itm of inv.itms) {
        lines.push(
          [
            'B2B',
            party.ctin,
            inv.inum,
            inv.idt,
            inv.pos,
            itm.itm_det.rt,
            itm.itm_det.txval,
            itm.itm_det.iamt ?? 0,
            itm.itm_det.camt ?? 0,
            itm.itm_det.samt ?? 0,
            itm.itm_det.csamt,
            inv.val,
          ].join(','),
        );
      }
    }
  }
  for (const row of gstr1.b2cs) {
    lines.push(
      [
        'B2CS',
        '',
        '',
        gstr1.fp,
        row.pos,
        row.rt,
        row.txval,
        row.iamt ?? 0,
        row.camt ?? 0,
        row.samt ?? 0,
        row.csamt,
        '',
      ].join(','),
    );
  }
  return lines.join('\n');
}

export async function buildGstr3bExcelBuffer(gstr3b: Gstr3bPayload): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('GSTR-3B Summary');
  sheet.addRow(['GSTR-3B Summary', `GSTIN: ${gstr3b.gstin}`, `Period: ${gstr3b.ret_period}`]);
  sheet.addRow([]);
  sheet.addRow(['Section', 'Taxable Value', 'IGST', 'CGST', 'SGST', 'Cess']);
  sheet.addRow([
    '3.1(a) Outward Taxable Supplies',
    gstr3b.sup_details.osup_det.txval,
    gstr3b.sup_details.osup_det.iamt,
    gstr3b.sup_details.osup_det.camt,
    gstr3b.sup_details.osup_det.samt,
    gstr3b.sup_details.osup_det.csamt,
  ]);
  sheet.addRow([
    '3.1(c) Nil Rated / Exempt',
    gstr3b.sup_details.osup_nil_exmp.txval,
    0,
    0,
    0,
    0,
  ]);
  sheet.addRow([
    '3.1(d) Reverse Charge (RCM)',
    gstr3b.sup_details.isup_rev.txval,
    gstr3b.sup_details.isup_rev.iamt,
    gstr3b.sup_details.isup_rev.camt,
    gstr3b.sup_details.isup_rev.samt,
    gstr3b.sup_details.isup_rev.csamt,
  ]);
  sheet.addRow([]);
  sheet.addRow([
    '4(A)(5) Eligible ITC Available',
    '',
    gstr3b.itc_elg.itc_avl.iamt,
    gstr3b.itc_elg.itc_avl.camt,
    gstr3b.itc_elg.itc_avl.samt,
    gstr3b.itc_elg.itc_avl.csamt,
  ]);
  sheet.addRow([
    '4(D)(1) Ineligible ITC (Sec 17(5))',
    '',
    gstr3b.itc_elg.itc_inelg.iamt,
    gstr3b.itc_elg.itc_inelg.camt,
    gstr3b.itc_elg.itc_inelg.samt,
    gstr3b.itc_elg.itc_inelg.csamt,
  ]);
  sheet.addRow([
    'Net Tax Payable (Output - Eligible ITC)',
    gstr3b.net_tax_payable.total_payable,
    gstr3b.net_tax_payable.iamt,
    gstr3b.net_tax_payable.camt,
    gstr3b.net_tax_payable.samt,
    gstr3b.net_tax_payable.csamt,
  ]);

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

function buildGstr3bHtml(gstr3b: Gstr3bPayload, tradeName: string): string {
  const fmt = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: A4 portrait; margin: 14mm; }
    body { font-family: system-ui, sans-serif; font-size: 11px; color: #141B2D; }
    h1 { color: #0A215C; font-size: 18px; margin: 0 0 4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th, td { border: 1px solid #C6D0E4; padding: 6px 8px; text-align: right; }
    th:first-child, td:first-child { text-align: left; }
    th { background: #F2F5FC; color: #0A215C; }
    .bold { font-weight: 700; background: #EDF3FF; }
  </style></head><body>
    <h1>GSTR-3B Summary Report — ${tradeName}</h1>
    <div><strong>GSTIN:</strong> ${gstr3b.gstin} &nbsp;|&nbsp; <strong>Return Period:</strong> ${gstr3b.ret_period}</div>
    <table>
      <thead><tr><th>Table / Description</th><th>Taxable</th><th>IGST</th><th>CGST</th><th>SGST</th><th>Cess</th></tr></thead>
      <tbody>
        <tr><td>3.1(a) Outward Taxable Supplies</td><td>${fmt(gstr3b.sup_details.osup_det.txval)}</td><td>${fmt(gstr3b.sup_details.osup_det.iamt)}</td><td>${fmt(gstr3b.sup_details.osup_det.camt)}</td><td>${fmt(gstr3b.sup_details.osup_det.samt)}</td><td>${fmt(gstr3b.sup_details.osup_det.csamt)}</td></tr>
        <tr><td>3.1(c) Nil Rated / Exempt</td><td>${fmt(gstr3b.sup_details.osup_nil_exmp.txval)}</td><td>₹0.00</td><td>₹0.00</td><td>₹0.00</td><td>₹0.00</td></tr>
        <tr><td>4(A)(5) Eligible Input Tax Credit (ITC)</td><td>—</td><td>${fmt(gstr3b.itc_elg.itc_avl.iamt)}</td><td>${fmt(gstr3b.itc_elg.itc_avl.camt)}</td><td>${fmt(gstr3b.itc_elg.itc_avl.samt)}</td><td>${fmt(gstr3b.itc_elg.itc_avl.csamt)}</td></tr>
        <tr><td>4(D)(1) Ineligible ITC (Sec 17(5))</td><td>—</td><td>${fmt(gstr3b.itc_elg.itc_inelg.iamt)}</td><td>${fmt(gstr3b.itc_elg.itc_inelg.camt)}</td><td>${fmt(gstr3b.itc_elg.itc_inelg.samt)}</td><td>${fmt(gstr3b.itc_elg.itc_inelg.csamt)}</td></tr>
        <tr class="bold"><td>Net Tax Payable (Est.)</td><td>${fmt(gstr3b.net_tax_payable.total_payable)}</td><td>${fmt(gstr3b.net_tax_payable.iamt)}</td><td>${fmt(gstr3b.net_tax_payable.camt)}</td><td>${fmt(gstr3b.net_tax_payable.samt)}</td><td>${fmt(gstr3b.net_tax_payable.csamt)}</td></tr>
      </tbody>
    </table>
  </body></html>`;
}

export async function exportGstr1WithDialog(
  dbCtx: DatabaseContext,
  rawInput: ExportGstr1Input,
): Promise<ExportFileResult> {
  const input = ExportGstr1InputSchema.parse(rawInput);
  const report = getGstPeriodReport(dbCtx, { year: input.year, month: input.month });
  const ext = input.format;
  const defaultName = `GSTR1_${report.gstr1.gstin || 'UNREG'}_${report.returnPeriod}.${ext}`;

  const saveRes = await dialog.showSaveDialog({
    title: `Export GSTR-1 (${ext.toUpperCase()})`,
    defaultPath: defaultName,
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  if (saveRes.canceled || !saveRes.filePath) {
    return ExportFileResultSchema.parse({ canceled: true, savedPath: null });
  }

  if (ext === 'json') {
    writeFileSync(saveRes.filePath, JSON.stringify(report.gstr1, null, 2), 'utf-8');
  } else if (ext === 'csv') {
    writeFileSync(saveRes.filePath, buildGstr1CsvString(report.gstr1), 'utf-8');
  } else {
    const buf = await buildGstr1ExcelBuffer(report.gstr1);
    writeFileSync(saveRes.filePath, buf);
  }
  return ExportFileResultSchema.parse({ canceled: false, savedPath: saveRes.filePath });
}

export async function exportGstr3bWithDialog(
  dbCtx: DatabaseContext,
  rawInput: ExportGstr3bInput,
): Promise<ExportFileResult> {
  const input = ExportGstr3bInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const report = getGstPeriodReport(dbCtx, { year: input.year, month: input.month });
  const ext = input.format;
  const defaultName = `GSTR3B_${report.gstr3b.gstin || 'UNREG'}_${report.returnPeriod}.${ext}`;

  const saveRes = await dialog.showSaveDialog({
    title: `Export GSTR-3B (${ext.toUpperCase()})`,
    defaultPath: defaultName,
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  if (saveRes.canceled || !saveRes.filePath) {
    return ExportFileResultSchema.parse({ canceled: true, savedPath: null });
  }

  if (ext === 'json') {
    writeFileSync(saveRes.filePath, JSON.stringify(report.gstr3b, null, 2), 'utf-8');
  } else if (ext === 'xlsx') {
    const buf = await buildGstr3bExcelBuffer(report.gstr3b);
    writeFileSync(saveRes.filePath, buf);
  } else {
    const html = buildGstr3bHtml(report.gstr3b, ws.tradeName);
    const pdfBuf = await renderHtmlToPdfBuffer(html, 'A4');
    writeFileSync(saveRes.filePath, pdfBuf);
  }
  return ExportFileResultSchema.parse({ canceled: false, savedPath: saveRes.filePath });
}

export function generateNicEInvoiceJsonForIds(
  dbCtx: DatabaseContext,
  rawInput: ExportNicEInvoiceInput,
) {
  const input = ExportNicEInvoiceInputSchema.parse(rawInput);
  const workspace = requireActiveWorkspace(dbCtx);

  const docs = input.documentIds.map((id) => {
    const doc = getSalesDocument(dbCtx, id);
    const party = doc.partyId
      ? dbCtx.db.select().from(schema.parties).where(eq(schema.parties.id, doc.partyId)).get()
      : undefined;
    return {
      doc,
      buyerAddress: party?.billingAddress ?? 'India',
    };
  });

  return buildNicEInvoiceBulkJson({ workspace, docs });
}

export async function exportNicEInvoiceWithDialog(
  dbCtx: DatabaseContext,
  rawInput: ExportNicEInvoiceInput,
): Promise<ExportFileResult> {
  const bulk = generateNicEInvoiceJsonForIds(dbCtx, rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const saveRes = await dialog.showSaveDialog({
    title: 'Export NIC e-Invoice Bulk JSON (Schema v1.1)',
    defaultPath: `NIC_EInvoice_v1.1_${ws.gstin ?? 'B2B'}_${Date.now()}.json`,
    filters: [{ name: 'NIC JSON v1.1', extensions: ['json'] }],
  });
  if (saveRes.canceled || !saveRes.filePath) {
    return ExportFileResultSchema.parse({ canceled: true, savedPath: null });
  }
  writeFileSync(saveRes.filePath, JSON.stringify(bulk, null, 2), 'utf-8');
  return ExportFileResultSchema.parse({ canceled: false, savedPath: saveRes.filePath });
}

/**
 * Attaches manually obtained NIC IRN, Ack No., Ack Date, and Signed QR string
 * onto a posted B2B sales document so its printed PDF displays the official IRN block.
 */
export function attachManualIrn(
  dbCtx: DatabaseContext,
  rawInput: AttachManualIrnInput,
): SalesDocumentDto {
  const input = AttachManualIrnInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const doc = getSalesDocument(dbCtx, input.documentId);
  if (doc.status === 'VOIDED') {
    throw new Error('Cannot attach an IRN to a voided document.');
  }

  const now = Date.now();
  dbCtx.db
    .update(schema.documents)
    .set({
      irn: input.irn,
      irnAckNo: input.irnAckNo,
      irnAckDate: input.irnAckDate,
      irnQrString: input.irnQrString,
      hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
      updatedAt: now,
    })
    .where(and(eq(schema.documents.id, doc.id), eq(schema.documents.workspaceId, ws.id)))
    .run();

  return getSalesDocument(dbCtx, doc.id);
}
