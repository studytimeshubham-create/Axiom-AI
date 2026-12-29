import { randomUUID } from 'node:crypto';
import { unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BrowserWindow, dialog } from 'electron';
import { eq } from 'drizzle-orm';
import * as schema from '@axiom/shared/schema';
import {
  InvoicePdfRequestSchema,
  InvoicePreviewResponseSchema,
  SavePdfResponseSchema,
  type InvoicePdfRequest,
  type InvoicePreviewResponse,
  type PdfPageSize,
  type SavePdfResponse,
} from '@axiom/shared';
import type { DatabaseContext } from '../db/database';
import type { BlobStorageAdapter } from '../storage/blobStore';
import { getWorkspaceLogoDataUrl, requireActiveWorkspace } from '../domain/workspaceService';
import { getSalesDocument } from '../domain/billingService';
import { hydratePurchaseDocument } from '../domain/purchaseService';
import { buildInvoiceHtml, type PrintableDocument } from './invoiceTemplate';

/**
 * Renders self-contained invoice HTML into a real PDF Buffer using Electron's Chromium
 * engine (HarfBuzz Indic shaping + bundled offline Noto woff2 fonts + CSS @page A4/A5).
 */
export async function renderHtmlToPdfBuffer(
  html: string,
  pageSize: PdfPageSize,
): Promise<Buffer> {
  const tempHtmlPath = join(tmpdir(), `axiom-inv-${randomUUID()}.html`);
  writeFileSync(tempHtmlPath, html, 'utf-8');

  const win = new BrowserWindow({
    show: false,
    width: pageSize === 'A5' ? 620 : 860,
    height: 1120,
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  try {
    await win.loadFile(tempHtmlPath);
    // Ensure embedded woff2 fonts & QR images are completely decoded before PDF rasterization
    await win.webContents.executeJavaScript('document.fonts ? document.fonts.ready : Promise.resolve()');

    const pdfBytes = await win.webContents.printToPDF({
      pageSize,
      printBackground: true,
      margins: { marginType: 'none' },
      preferCSSPageSize: true,
    });
    return Buffer.from(pdfBytes);
  } finally {
    win.destroy();
    try {
      unlinkSync(tempHtmlPath);
    } catch {
      // ignore temp cleanup errors
    }
  }
}

function loadPrintableDocument(dbCtx: DatabaseContext, documentId: string): PrintableDocument {
  const row = dbCtx.db
    .select({ docType: schema.documents.docType })
    .from(schema.documents)
    .where(eq(schema.documents.id, documentId))
    .get();
  if (!row) {
    throw new Error(`Document not found: ${documentId}`);
  }
  if (row.docType === 'PURCHASE_ORDER' || row.docType === 'PURCHASE_BILL') {
    return hydratePurchaseDocument(dbCtx, documentId);
  }
  return getSalesDocument(dbCtx, documentId);
}

export async function getInvoicePreview(
  dbCtx: DatabaseContext,
  blobStore: BlobStorageAdapter,
  rawReq: InvoicePdfRequest,
): Promise<InvoicePreviewResponse> {
  const req = InvoicePdfRequestSchema.parse(rawReq);
  const workspace = requireActiveWorkspace(dbCtx);
  const doc = loadPrintableDocument(dbCtx, req.documentId);
  const logoDataUrl = await getWorkspaceLogoDataUrl(dbCtx, blobStore);

  const { html, upiUri } = await buildInvoiceHtml({
    workspace,
    doc,
    pageSize: req.pageSize,
    logoDataUrl,
  });

  return InvoicePreviewResponseSchema.parse({
    html,
    docNumber: doc.docNumber,
    pageSize: req.pageSize,
    upiUri,
  });
}

export async function generateAndCacheInvoicePdf(
  dbCtx: DatabaseContext,
  blobStore: BlobStorageAdapter,
  rawReq: InvoicePdfRequest,
): Promise<{ buffer: Buffer; blobKey: string; docNumber: string }> {
  const preview = await getInvoicePreview(dbCtx, blobStore, rawReq);
  const buffer = await renderHtmlToPdfBuffer(preview.html, preview.pageSize);
  const blobKey = `pdfs/${rawReq.documentId}_${preview.pageSize}.pdf`;

  await blobStore.put(blobKey, buffer);

  dbCtx.db
    .update(schema.documents)
    .set({ pdfBlobKey: blobKey, updatedAt: Date.now() })
    .where(eq(schema.documents.id, rawReq.documentId))
    .run();

  return { buffer, blobKey, docNumber: preview.docNumber };
}

export async function saveInvoicePdfWithDialog(
  dbCtx: DatabaseContext,
  blobStore: BlobStorageAdapter,
  rawReq: InvoicePdfRequest,
): Promise<SavePdfResponse> {
  const req = InvoicePdfRequestSchema.parse(rawReq);
  const { buffer, blobKey, docNumber } = await generateAndCacheInvoicePdf(dbCtx, blobStore, req);
  const safeName = `${docNumber.replace(/[\\/:"*?<>|]/g, '-')}_${req.pageSize}.pdf`;

  const result = await dialog.showSaveDialog({
    title: 'Save Invoice PDF',
    defaultPath: safeName,
    filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
  });

  if (result.canceled || !result.filePath) {
    return SavePdfResponseSchema.parse({
      canceled: true,
      savedPath: null,
      blobKey,
    });
  }

  writeFileSync(result.filePath, buffer);
  return SavePdfResponseSchema.parse({
    canceled: false,
    savedPath: result.filePath,
    blobKey,
  });
}

export async function printInvoiceNative(
  dbCtx: DatabaseContext,
  blobStore: BlobStorageAdapter,
  rawReq: InvoicePdfRequest,
): Promise<{ printed: boolean }> {
  const preview = await getInvoicePreview(dbCtx, blobStore, rawReq);
  const tempHtmlPath = join(tmpdir(), `axiom-print-${randomUUID()}.html`);
  writeFileSync(tempHtmlPath, preview.html, 'utf-8');

  const win = new BrowserWindow({
    show: false,
    width: preview.pageSize === 'A5' ? 620 : 860,
    height: 1120,
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  try {
    await win.loadFile(tempHtmlPath);
    await win.webContents.executeJavaScript('document.fonts ? document.fonts.ready : Promise.resolve()');

    const printed = await new Promise<boolean>((resolve) => {
      win.webContents.print(
        {
          silent: false,
          printBackground: true,
          pageSize: preview.pageSize,
        },
        (success) => resolve(success),
      );
    });
    return { printed };
  } finally {
    win.destroy();
    try {
      unlinkSync(tempHtmlPath);
    } catch {
      // ignore temp cleanup errors
    }
  }
}
