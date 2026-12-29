import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import QRCode from 'qrcode';
import {
  amountPaiseToIndianWords,
  buildUpiPaymentUri,
  formatBpsRate,
  formatIndianDate,
  formatMilliQty,
  formatPaiseToInr,
  getStateNameByCode,
  type PdfPageSize,
  type PurchaseDocumentDto,
  type SalesDocumentDto,
  type WorkspaceDto,
} from '@axiom/shared';

export type PrintableDocument =
  | SalesDocumentDto
  | (PurchaseDocumentDto & {
      isRcm?: boolean;
      irn?: string | null;
      irnAckNo?: string | null;
      irnAckDate?: string | null;
      irnQrString?: string | null;
    });

export interface InvoiceTemplateInput {
  workspace: WorkspaceDto;
  doc: PrintableDocument;
  pageSize: PdfPageSize;
  logoDataUrl?: string | null;
  fontsDir?: string;
}

export interface InvoiceHtmlResult {
  html: string;
  upiUri: string | null;
}

let cachedFontCss: string | null = null;

function resolveFontsDir(explicitDir?: string): string | null {
  const candidates = [
    explicitDir,
    join(process.cwd(), 'resources', 'fonts'),
    join(process.cwd(), 'apps', 'desktop', 'resources', 'fonts'),
    join(__dirname, '../../resources/fonts'),
    join(__dirname, '../../../resources/fonts'),
  ].filter((p): p is string => Boolean(p));

  return candidates.find((dir) => existsSync(join(dir, 'noto-sans-latin-400.woff2'))) ?? null;
}

function loadEmbeddedFontCss(explicitDir?: string): string {
  if (cachedFontCss !== null) return cachedFontCss;
  const dir = resolveFontsDir(explicitDir);
  if (!dir) {
    cachedFontCss = '';
    return cachedFontCss;
  }

  const fontFiles: Array<{ file: string; family: string; weight: number }> = [
    { file: 'noto-sans-latin-400.woff2', family: 'AxiomNoto', weight: 400 },
    { file: 'noto-sans-latin-700.woff2', family: 'AxiomNoto', weight: 700 },
    { file: 'noto-sans-devanagari-400.woff2', family: 'AxiomNotoDevanagari', weight: 400 },
    { file: 'noto-sans-gujarati-400.woff2', family: 'AxiomNotoGujarati', weight: 400 },
  ];

  const rules: string[] = [];
  for (const f of fontFiles) {
    const fullPath = join(dir, f.file);
    if (!existsSync(fullPath)) continue;
    const b64 = readFileSync(fullPath).toString('base64');
    rules.push(`
      @font-face {
        font-family: '${f.family}';
        font-style: normal;
        font-weight: ${f.weight};
        font-display: block;
        src: url(data:font/woff2;base64,${b64}) format('woff2');
      }
    `);
  }

  cachedFontCss = rules.join('\n');
  return cachedFontCss;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function docTitle(docType: PrintableDocument['docType']): string {
  switch (docType) {
    case 'TAX_INVOICE':
      return 'TAX INVOICE';
    case 'BILL_OF_SUPPLY':
      return 'BILL OF SUPPLY';
    case 'ESTIMATE':
      return 'ESTIMATE / QUOTATION';
    case 'CREDIT_NOTE':
      return 'CREDIT NOTE';
    case 'DEBIT_NOTE':
      return 'DEBIT NOTE';
    case 'PURCHASE_ORDER':
      return 'PURCHASE ORDER';
    case 'PURCHASE_BILL':
      return 'PURCHASE BILL';
  }
}

interface HsnSummaryBucket {
  hsn: string;
  gstRateBps: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  totalTaxPaise: number;
}

function buildHsnSummary(doc: PrintableDocument): HsnSummaryBucket[] {
  const map = new Map<string, HsnSummaryBucket>();
  for (const line of doc.lines) {
    const key = `${line.hsnSac || 'NA'}::${line.gstRateBps}`;
    const existing = map.get(key) ?? {
      hsn: line.hsnSac || '—',
      gstRateBps: line.gstRateBps,
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      cessPaise: 0,
      totalTaxPaise: 0,
    };
    existing.taxablePaise += line.taxableValuePaise;
    existing.cgstPaise += line.cgstPaise;
    existing.sgstPaise += line.sgstPaise;
    existing.igstPaise += line.igstPaise;
    existing.cessPaise += line.cessPaise;
    existing.totalTaxPaise += line.cgstPaise + line.sgstPaise + line.igstPaise + line.cessPaise;
    map.set(key, existing);
  }
  return Array.from(map.values());
}

export async function buildInvoiceHtml(input: InvoiceTemplateInput): Promise<InvoiceHtmlResult> {
  const { workspace, doc, pageSize, logoDataUrl, fontsDir } = input;
  const isA5 = pageSize === 'A5';
  const isPurchaseDoc = doc.docType === 'PURCHASE_ORDER' || doc.docType === 'PURCHASE_BILL';
  const showGst =
    isPurchaseDoc
      ? doc.cgstPaise + doc.sgstPaise + doc.igstPaise + doc.cessPaise > 0
      : doc.taxpayerTypeSnapshot === 'REGULAR_GST' && doc.docType !== 'BILL_OF_SUPPLY';
  const isComposition = !isPurchaseDoc && doc.taxpayerTypeSnapshot === 'COMPOSITION';

  const upiUri =
    !isPurchaseDoc &&
    doc.status !== 'VOIDED' &&
    doc.docType !== 'ESTIMATE' &&
    doc.docType !== 'CREDIT_NOTE'
      ? buildUpiPaymentUri({
          upiVpa: workspace.upiVpa,
          payeeName: workspace.tradeName,
          amountPaise: doc.balanceDuePaise,
          transactionNote: doc.docNumber,
        })
      : null;

  const upiQrDataUrl = upiUri
    ? await QRCode.toDataURL(upiUri, {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: isA5 ? 112 : 136,
        color: { dark: '#0A215C', light: '#FFFFFF' },
      })
    : null;

  const irnQrDataUrl = doc.irnQrString
    ? await QRCode.toDataURL(doc.irnQrString, {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: isA5 ? 96 : 112,
      })
    : null;

  const fontCss = loadEmbeddedFontCss(fontsDir);
  const sellerStateName = getStateNameByCode(workspace.stateCode) ?? workspace.stateCode;
  const posStateName = getStateNameByCode(doc.placeOfSupplyState) ?? doc.placeOfSupplyState;
  const addressParts = [
    workspace.addressLine1,
    workspace.addressLine2,
    [workspace.city, workspace.pincode].filter(Boolean).join(' - '),
  ].filter(Boolean);

  const hsnBuckets = showGst ? buildHsnSummary(doc) : [];
  const amountWords = amountPaiseToIndianWords(doc.grandTotalPaise);

  const linesHtml = doc.lines
    .map(
      (line, idx) => `
      <tr>
        <td class="num center">${idx + 1}</td>
        <td>
          <div class="item-name">${escapeHtml(line.description)}</div>
          ${line.taxInclusive && showGst ? '<div class="sub">Tax Incl.</div>' : ''}
        </td>
        <td class="mono center">${escapeHtml(line.hsnSac || '—')}</td>
        <td class="num right">${escapeHtml(formatMilliQty(line.qtyMilli))} ${escapeHtml(line.unit)}</td>
        <td class="num right">${escapeHtml(formatPaiseToInr(line.unitPricePaise))}</td>
        ${
          doc.discountPaise > 0
            ? `<td class="num right">${line.discountPaise > 0 ? escapeHtml(formatPaiseToInr(line.discountPaise)) : '—'}</td>`
            : ''
        }
        ${
          showGst
            ? `
          <td class="num right">${escapeHtml(formatPaiseToInr(line.taxableValuePaise))}</td>
          <td class="num right">${escapeHtml(formatBpsRate(line.gstRateBps))}</td>
          <td class="num right">${escapeHtml(formatPaiseToInr(line.cgstPaise + line.sgstPaise + line.igstPaise + line.cessPaise))}</td>
        `
            : ''
        }
        <td class="num right bold">${escapeHtml(formatPaiseToInr(line.lineTotalPaise))}</td>
      </tr>
    `,
    )
    .join('');

  const hsnTableHtml =
    showGst && hsnBuckets.length > 0
      ? `
      <div class="section-title">HSN / SAC Tax Summary</div>
      <table class="grid hsn-grid">
        <thead>
          <tr>
            <th>HSN / SAC</th>
            <th class="right">Taxable Value</th>
            <th class="right">GST Rate</th>
            ${
              doc.isInterstate
                ? '<th class="right">IGST</th>'
                : '<th class="right">CGST</th><th class="right">SGST</th>'
            }
            ${doc.cessPaise > 0 ? '<th class="right">Cess</th>' : ''}
            <th class="right">Total Tax</th>
          </tr>
        </thead>
        <tbody>
          ${hsnBuckets
            .map(
              (b) => `
            <tr>
              <td class="mono">${escapeHtml(b.hsn)}</td>
              <td class="num right">${escapeHtml(formatPaiseToInr(b.taxablePaise))}</td>
              <td class="num right">${escapeHtml(formatBpsRate(b.gstRateBps))}</td>
              ${
                doc.isInterstate
                  ? `<td class="num right">${escapeHtml(formatPaiseToInr(b.igstPaise))}</td>`
                  : `<td class="num right">${escapeHtml(formatPaiseToInr(b.cgstPaise))}</td><td class="num right">${escapeHtml(formatPaiseToInr(b.sgstPaise))}</td>`
              }
              ${doc.cessPaise > 0 ? `<td class="num right">${escapeHtml(formatPaiseToInr(b.cessPaise))}</td>` : ''}
              <td class="num right bold">${escapeHtml(formatPaiseToInr(b.totalTaxPaise))}</td>
            </tr>
          `,
            )
            .join('')}
        </tbody>
      </table>
    `
      : '';

  const irnBlockHtml = doc.irn
    ? `
      <div class="irn-box">
        <div class="irn-meta">
          <div class="section-title" style="margin-top:0">NIC e-Invoice Details</div>
          <div><strong>IRN:</strong> <span class="mono">${escapeHtml(doc.irn)}</span></div>
          <div>
            <strong>Ack No.:</strong> <span class="mono">${escapeHtml(doc.irnAckNo ?? '—')}</span>
            &nbsp;&middot;&nbsp;
            <strong>Ack Date:</strong> ${escapeHtml(doc.irnAckDate ?? '—')}
          </div>
        </div>
        ${irnQrDataUrl ? `<img class="qr-img" src="${irnQrDataUrl}" alt="NIC Signed QR" />` : ''}
      </div>
    `
    : '';

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(doc.docNumber)} - ${escapeHtml(workspace.tradeName)}</title>
  <style>
    ${fontCss}

    @page {
      size: ${pageSize} portrait;
      margin: ${isA5 ? '8mm' : '12mm'};
    }

    * { box-sizing: border-box; }

    body {
      margin: 0;
      padding: ${isA5 ? '10px' : '16px'};
      font-family: 'AxiomNoto', 'AxiomNotoDevanagari', 'AxiomNotoGujarati', 'Noto Sans', sans-serif;
      color: #141B2D;
      background: #FFFFFF;
      font-size: ${isA5 ? '9.5px' : '11px'};
      line-height: 1.4;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    .sheet {
      position: relative;
      border: 1px solid #C6D0E4;
      border-radius: 10px;
      overflow: hidden;
      background: #FFFFFF;
    }

    .watermark {
      position: absolute;
      top: 42%;
      left: 50%;
      transform: translate(-50%, -50%) rotate(-24deg);
      font-size: ${isA5 ? '42px' : '64px'};
      font-weight: 700;
      color: rgba(179, 38, 30, 0.14);
      letter-spacing: 6px;
      pointer-events: none;
      z-index: 5;
    }

    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      background: #0A215C;
      color: #FFFFFF;
      padding: ${isA5 ? '10px 12px' : '14px 18px'};
    }

    .brand-left {
      display: flex;
      gap: 10px;
      align-items: flex-start;
    }

    .shop-logo {
      width: ${isA5 ? '36px' : '48px'};
      height: ${isA5 ? '36px' : '48px'};
      border-radius: 6px;
      background: #FFFFFF;
      object-fit: contain;
      padding: 2px;
    }

    .shop-name {
      font-size: ${isA5 ? '14px' : '18px'};
      font-weight: 700;
      letter-spacing: -0.2px;
    }

    .shop-sub {
      font-size: ${isA5 ? '8.5px' : '10px'};
      opacity: 0.9;
      margin-top: 2px;
    }

    .doc-badge {
      text-align: right;
      flex-shrink: 0;
    }

    .doc-title {
      display: inline-block;
      background: #4F96F7;
      color: #0A215C;
      font-weight: 700;
      font-size: ${isA5 ? '9.5px' : '11px'};
      padding: 3px 9px;
      border-radius: 999px;
      letter-spacing: 0.5px;
    }

    .doc-no {
      margin-top: 5px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: ${isA5 ? '11px' : '13px'};
      font-weight: 700;
    }

    .comp-banner {
      background: #EDF3FF;
      color: #0A215C;
      text-align: center;
      font-size: ${isA5 ? '8.5px' : '9.5px'};
      font-weight: 700;
      padding: 4px 10px;
      border-bottom: 1px solid #C6D0E4;
    }

    .body {
      padding: ${isA5 ? '10px 12px' : '14px 18px'};
    }

    .meta-grid {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: ${isA5 ? '8px' : '12px'};
      padding-bottom: ${isA5 ? '8px' : '10px'};
      border-bottom: 1px solid #E2E8F4;
    }

    .meta-col {
      flex: 1;
    }

    .meta-col.right-meta {
      text-align: right;
    }

    .meta-label {
      font-size: ${isA5 ? '8px' : '9px'};
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #54617A;
      font-weight: 700;
    }

    .buyer-name {
      font-size: ${isA5 ? '11.5px' : '13px'};
      font-weight: 700;
      margin-top: 2px;
    }

    .mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }

    .num {
      font-variant-numeric: tabular-nums;
    }

    .right { text-align: right; }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .sub { font-size: ${isA5 ? '7.5px' : '8.5px'}; color: #54617A; }

    table.grid {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: ${isA5 ? '8px' : '12px'};
    }

    table.grid th {
      background: #F2F5FC;
      color: #0A215C;
      font-weight: 700;
      font-size: ${isA5 ? '8.5px' : '9.5px'};
      padding: ${isA5 ? '4px 5px' : '6px 7px'};
      border-top: 1px solid #C6D0E4;
      border-bottom: 1px solid #C6D0E4;
      text-align: left;
    }

    table.grid th.right { text-align: right; }
    table.grid th.center { text-align: center; }

    table.grid td {
      padding: ${isA5 ? '4px 5px' : '6px 7px'};
      border-bottom: 1px solid #E9EEF8;
      vertical-align: top;
    }

    .item-name {
      font-weight: 500;
    }

    .summary-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 14px;
      margin-top: 6px;
    }

    .words-box {
      flex: 1.25;
      background: #F7F9FE;
      border: 1px solid #E2E8F4;
      border-radius: 8px;
      padding: ${isA5 ? '7px 9px' : '9px 12px'};
    }

    .totals-box {
      flex: 1;
      border: 1px solid #C6D0E4;
      border-radius: 8px;
      padding: ${isA5 ? '7px 9px' : '9px 12px'};
    }

    .tot-line {
      display: flex;
      justify-content: space-between;
      margin-bottom: 3px;
    }

    .tot-grand {
      display: flex;
      justify-content: space-between;
      font-size: ${isA5 ? '11.5px' : '13.5px'};
      font-weight: 700;
      color: #0A215C;
      border-top: 1px solid #C6D0E4;
      padding-top: 5px;
      margin-top: 5px;
    }

    .section-title {
      font-size: ${isA5 ? '8.5px' : '9.5px'};
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      color: #0A215C;
      margin: ${isA5 ? '8px 0 4px' : '10px 0 5px'};
    }

    .irn-box {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      border: 1px dashed #4F96F7;
      border-radius: 8px;
      padding: 8px 10px;
      margin-top: 8px;
      background: #F7FAFF;
    }

    .irn-meta { font-size: ${isA5 ? '8px' : '9px'}; word-break: break-all; }

    .footer-grid {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
      margin-top: ${isA5 ? '10px' : '14px'};
      padding-top: ${isA5 ? '8px' : '10px'};
      border-top: 1px solid #E2E8F4;
    }

    .upi-card {
      display: flex;
      align-items: center;
      gap: 10px;
      border: 1px solid #C6D0E4;
      border-radius: 8px;
      padding: ${isA5 ? '6px 8px' : '8px 10px'};
      background: #F9FBFF;
    }

    .qr-img {
      width: ${isA5 ? '68px' : '86px'};
      height: ${isA5 ? '68px' : '86px'};
      display: block;
    }

    .signatory {
      text-align: right;
      min-width: ${isA5 ? '120px' : '160px'};
    }

    .sig-line {
      margin-top: ${isA5 ? '26px' : '38px'};
      border-top: 1px solid #8A96B0;
      padding-top: 4px;
      font-size: ${isA5 ? '8.5px' : '9.5px'};
      font-weight: 700;
      color: #0A215C;
    }
  </style>
</head>
<body>
  <div class="sheet">
    ${doc.status === 'VOIDED' ? '<div class="watermark">VOIDED</div>' : ''}

    <div class="header">
      <div class="brand-left">
        ${logoDataUrl ? `<img class="shop-logo" src="${logoDataUrl}" alt="Shop Logo" />` : ''}
        <div>
          <div class="shop-name">${escapeHtml(workspace.tradeName)}</div>
          ${
            workspace.legalName !== workspace.tradeName
              ? `<div class="shop-sub">${escapeHtml(workspace.legalName)}</div>`
              : ''
          }
          ${addressParts.length > 0 ? `<div class="shop-sub">${escapeHtml(addressParts.join(', '))}</div>` : ''}
          <div class="shop-sub">
            State: ${escapeHtml(sellerStateName)} (${escapeHtml(workspace.stateCode)})
            ${workspace.gstin ? ` &middot; <strong>GSTIN: ${escapeHtml(workspace.gstin)}</strong>` : ''}
            ${workspace.phone ? ` &middot; Ph: ${escapeHtml(workspace.phone)}` : ''}
          </div>
        </div>
      </div>

      <div class="doc-badge">
        <div class="doc-title">${escapeHtml(docTitle(doc.docType))}</div>
        <div class="doc-no">${escapeHtml(doc.docNumber)}</div>
        <div class="shop-sub">Date: ${escapeHtml(formatIndianDate(doc.docDate))}</div>
      </div>
    </div>

    ${
      isComposition
        ? '<div class="comp-banner">Composition taxable person, not eligible to collect tax on supplies</div>'
        : ''
    }

    <div class="body">
      <div class="meta-grid">
        <div class="meta-col">
          <div class="meta-label">${isPurchaseDoc ? 'Supplier / Vendor' : 'Billed To'}</div>
          <div class="buyer-name">${escapeHtml(doc.partyName)}</div>
          ${doc.partyGstin ? `<div class="mono">GSTIN: ${escapeHtml(doc.partyGstin)}</div>` : ''}
          <div>Place of Supply: ${escapeHtml(posStateName)} (${escapeHtml(doc.placeOfSupplyState)})</div>
        </div>

        <div class="meta-col right-meta">
          <div class="meta-label">Invoice Details</div>
          <div>Financial Year: <strong>FY ${escapeHtml(doc.fyCode)}</strong></div>
          ${
            showGst
              ? `<div>Supply Type: <strong>${doc.isInterstate ? 'Interstate (IGST)' : 'Intrastate (CGST + SGST)'}</strong></div>
                 <div>Reverse Charge (RCM): <strong>${doc.isRcm ? 'Yes' : 'No'}</strong></div>`
              : `<div>Tax Regime: <strong>${isComposition ? 'Composition' : 'Unregistered / Non-GST'}</strong></div>`
          }
        </div>
      </div>

      <table class="grid">
        <thead>
          <tr>
            <th class="center" style="width:28px">#</th>
            <th>Item / Description</th>
            <th class="center">HSN/SAC</th>
            <th class="right">Qty</th>
            <th class="right">Rate</th>
            ${doc.discountPaise > 0 ? '<th class="right">Disc.</th>' : ''}
            ${
              showGst
                ? '<th class="right">Taxable</th><th class="right">GST</th><th class="right">Tax Amt</th>'
                : ''
            }
            <th class="right">Total</th>
          </tr>
        </thead>
        <tbody>
          ${linesHtml}
        </tbody>
      </table>

      <div class="summary-row">
        <div class="words-box">
          <div class="meta-label">Amount in Words</div>
          <div class="bold" style="margin-top:3px">${escapeHtml(amountWords)}</div>
          ${
            doc.notes
              ? `<div class="meta-label" style="margin-top:8px">Notes / Terms</div><div style="margin-top:2px">${escapeHtml(doc.notes)}</div>`
              : ''
          }
        </div>

        <div class="totals-box">
          <div class="tot-line">
            <span>Taxable / Subtotal</span>
            <span class="num">${escapeHtml(formatPaiseToInr(doc.taxableValuePaise))}</span>
          </div>
          ${
            showGst && !doc.isInterstate
              ? `
            <div class="tot-line">
              <span>CGST</span>
              <span class="num">${escapeHtml(formatPaiseToInr(doc.cgstPaise))}</span>
            </div>
            <div class="tot-line">
              <span>SGST</span>
              <span class="num">${escapeHtml(formatPaiseToInr(doc.sgstPaise))}</span>
            </div>
          `
              : ''
          }
          ${
            showGst && doc.isInterstate
              ? `
            <div class="tot-line">
              <span>IGST</span>
              <span class="num">${escapeHtml(formatPaiseToInr(doc.igstPaise))}</span>
            </div>
          `
              : ''
          }
          ${
            doc.cessPaise > 0
              ? `<div class="tot-line"><span>GST Cess</span><span class="num">${escapeHtml(formatPaiseToInr(doc.cessPaise))}</span></div>`
              : ''
          }
          ${
            doc.roundOffPaise !== 0
              ? `<div class="tot-line"><span>Round-Off</span><span class="num">${doc.roundOffPaise > 0 ? '+' : ''}${escapeHtml(formatPaiseToInr(doc.roundOffPaise))}</span></div>`
              : ''
          }
          <div class="tot-grand">
            <span>Grand Total</span>
            <span class="num">${escapeHtml(formatPaiseToInr(doc.grandTotalPaise))}</span>
          </div>
          ${
            doc.docType !== 'ESTIMATE' && doc.docType !== 'CREDIT_NOTE'
              ? `
            <div class="tot-line" style="margin-top:4px;color:#146C2E">
              <span>Amount Paid</span>
              <span class="num">${escapeHtml(formatPaiseToInr(doc.amountPaidPaise))}</span>
            </div>
            <div class="tot-line bold" style="color:${doc.balanceDuePaise > 0 ? '#B3261E' : '#146C2E'}">
              <span>Balance Due</span>
              <span class="num">${escapeHtml(formatPaiseToInr(doc.balanceDuePaise))}</span>
            </div>
          `
              : ''
          }
        </div>
      </div>

      ${hsnTableHtml}
      ${irnBlockHtml}

      <div class="footer-grid">
        <div>
          ${
            upiQrDataUrl
              ? `
            <div class="upi-card">
              <img class="qr-img" src="${upiQrDataUrl}" alt="Dynamic UPI Payment QR" />
              <div>
                <div class="bold" style="color:#0A215C">Scan &amp; Pay via UPI</div>
                <div class="num bold" style="font-size:${isA5 ? '11px' : '13px'};color:#146C2E;margin-top:2px">
                  ${escapeHtml(formatPaiseToInr(doc.balanceDuePaise))}
                </div>
                <div class="mono sub" style="margin-top:2px">UPI ID: ${escapeHtml(workspace.upiVpa)}</div>
                <div class="sub">GPay · PhonePe · Paytm · BHIM</div>
              </div>
            </div>
          `
              : `<div class="sub">Generated offline by Axiom AI · ${escapeHtml(pageSize)}</div>`
          }
        </div>

        <div class="signatory">
          <div class="sub">For <strong>${escapeHtml(workspace.tradeName)}</strong></div>
          <div class="sig-line">Authorised Signatory</div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

  return { html, upiUri };
}
