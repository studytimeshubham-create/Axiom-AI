import { and, eq } from 'drizzle-orm';
import * as schema from '@axiom/shared/schema';
import {
  calculateDocumentTax,
  CreatePurchaseBillInputSchema,
  CreatePurchaseOrderInputSchema,
  generateUuidV7,
  getIndianFinancialYear,
  ListPurchaseDocumentsInputSchema,
  nextHlcTimestamp,
  PurchaseDocumentDtoSchema,
  PurchaseLineDtoSchema,
  PurchaseSummaryDtoSchema,
  SettleInvoicePaymentInputSchema,
  UpdatePoStatusInputSchema,
  VoidSalesDocumentInputSchema,
  type CreatePurchaseBillInput,
  type CreatePurchaseOrderInput,
  type ListPurchaseDocumentsInput,
  type PaymentMode,
  type PurchaseDocType,
  type PurchaseDocumentDto,
  type PurchaseSummaryDto,
  type SettleInvoicePaymentInput,
  type UpdatePoStatusInput,
  type VoidSalesDocumentInput,
} from '@axiom/shared';
import type { DatabaseContext } from '../db/database';
import { requireActiveWorkspace } from './workspaceService';
import {
  postJournalEntryInTx,
  reverseJournalEntryInTx,
  type JournalLineInput,
  type SystemAccountCode,
} from './ledgerEngine';

function paymentModeAccount(mode: PaymentMode): SystemAccountCode {
  return mode === 'CASH' ? 'CASH' : 'BANK_UPI';
}

function nextPurchaseDocNumberInTx(
  dbCtx: DatabaseContext,
  workspaceId: string,
  docType: PurchaseDocType,
  fyCode: string,
): string {
  const seqId = `${workspaceId}:${docType}:${fyCode}`;
  const existing = dbCtx.sqlite
    .prepare<[string], { last_seq: number }>('SELECT last_seq FROM document_sequences WHERE id = ?')
    .get(seqId);

  const nextSeq = (existing?.last_seq ?? 0) + 1;
  dbCtx.sqlite
    .prepare(
      `
      INSERT INTO document_sequences (id, workspace_id, doc_type, fy_code, last_seq)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET last_seq = excluded.last_seq
      `,
    )
    .run(seqId, workspaceId, docType, fyCode, nextSeq);

  const shortFy = `${fyCode.slice(2, 4)}-${fyCode.slice(5, 7)}`;
  const prefix = docType === 'PURCHASE_ORDER' ? 'PO' : 'PB';
  return `${prefix}/${shortFy}/${String(nextSeq).padStart(4, '0')}`;
}

export function hydratePurchaseDocument(dbCtx: DatabaseContext, docId: string): PurchaseDocumentDto {
  const doc = dbCtx.db
    .select()
    .from(schema.documents)
    .where(eq(schema.documents.id, docId))
    .get();

  if (!doc || (doc.docType !== 'PURCHASE_ORDER' && doc.docType !== 'PURCHASE_BILL')) {
    throw new Error(`Purchase document not found: ${docId}`);
  }

  const lineRows = dbCtx.db
    .select()
    .from(schema.documentLines)
    .where(eq(schema.documentLines.documentId, doc.id))
    .all()
    .sort((a, b) => a.lineIndex - b.lineIndex);

  const balanceDuePaise =
    doc.status === 'VOIDED' || doc.docType === 'PURCHASE_ORDER'
      ? 0
      : Math.max(0, doc.grandTotalPaise - doc.amountPaidPaise);

  return PurchaseDocumentDtoSchema.parse({
    id: doc.id,
    workspaceId: doc.workspaceId,
    docType: doc.docType,
    docNumber: doc.docNumber,
    supplierBillNo: doc.supplierBillNo,
    expectedDeliveryDate: doc.expectedDeliveryDate,
    fyCode: doc.fyCode,
    docDate: doc.docDate,
    partyId: doc.partyId,
    partyName: doc.partyNameSnapshot,
    partyGstin: doc.partyGstinSnapshot,
    placeOfSupplyState: doc.placeOfSupplyState,
    isInterstate: doc.isInterstate === 1,
    taxpayerTypeSnapshot: doc.taxpayerTypeSnapshot,
    status: doc.status,
    sourceDocId: doc.sourceDocId,
    itcEligibility: doc.itcEligibility,
    subtotalPaise: doc.subtotalPaise,
    discountPaise: doc.discountPaise,
    taxableValuePaise: doc.taxableValuePaise,
    cgstPaise: doc.cgstPaise,
    sgstPaise: doc.sgstPaise,
    igstPaise: doc.igstPaise,
    cessPaise: doc.cessPaise,
    roundOffPaise: doc.roundOffPaise,
    grandTotalPaise: doc.grandTotalPaise,
    amountPaidPaise: doc.amountPaidPaise,
    balanceDuePaise,
    notes: doc.notes,
    lines: lineRows.map((l) =>
      PurchaseLineDtoSchema.parse({
        id: l.id,
        lineIndex: l.lineIndex,
        itemId: l.itemId,
        description: l.description,
        hsnSac: l.hsnSac,
        qtyMilli: l.qtyMilli,
        receivedQtyMilli: l.receivedQtyMilli,
        unit: l.unit,
        unitPricePaise: l.unitPricePaise,
        discountType: l.discountType,
        discountValue: l.discountValue,
        discountPaise: l.discountPaise,
        taxInclusive: l.taxInclusive === 1,
        taxableValuePaise: l.taxableValuePaise,
        gstRateBps: l.gstRateBps,
        cessRateBps: l.cessRateBps,
        cgstPaise: l.cgstPaise,
        sgstPaise: l.sgstPaise,
        igstPaise: l.igstPaise,
        cessPaise: l.cessPaise,
        lineTotalPaise: l.lineTotalPaise,
      }),
    ),
    createdAt: doc.createdAt,
  });
}

/**
 * Creates a Purchase Order (no stock or ledger impact until converted to a Purchase Bill).
 */
export function createPurchaseOrder(
  dbCtx: DatabaseContext,
  rawInput: CreatePurchaseOrderInput,
): PurchaseDocumentDto {
  const input = CreatePurchaseOrderInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);

  const tx = dbCtx.sqlite.transaction(() => {
    const supplier = dbCtx.db
      .select()
      .from(schema.parties)
      .where(and(eq(schema.parties.id, input.partyId), eq(schema.parties.workspaceId, ws.id)))
      .get();

    if (!supplier) {
      throw new Error(`Supplier not found: ${input.partyId}`);
    }

    const supplierState = input.placeOfSupplyState ?? supplier.stateCode ?? ws.stateCode;
    // Always compute GST on POs if line rates > 0 (suppliers can charge GST even if buyer is Composition/Unregistered)
    const taxResult = calculateDocumentTax({
      taxpayerType: 'REGULAR_GST',
      docType: 'PURCHASE_ORDER',
      businessStateCode: ws.stateCode,
      placeOfSupplyStateCode: supplierState,
      isRcm: false,
      applyRoundOff: true,
      lines: input.lines.map((l) => ({
        qtyMilli: l.qtyMilli,
        unitPricePaise: l.unitPricePaise,
        discountType: l.discountType,
        discountValue: l.discountValue,
        gstRateBps: l.gstRateBps,
        cessRateBps: l.cessRateBps,
        taxInclusive: l.taxInclusive,
      })),
    });

    const now = Date.now();
    const docDate = input.docDate ?? now;
    const fyCode = getIndianFinancialYear(docDate);
    const docId = generateUuidV7(now);
    const docNumber = nextPurchaseDocNumberInTx(dbCtx, ws.id, 'PURCHASE_ORDER', fyCode);

    dbCtx.db
      .insert(schema.documents)
      .values({
        id: docId,
        workspaceId: ws.id,
        docType: 'PURCHASE_ORDER',
        docNumber,
        supplierBillNo: null,
        expectedDeliveryDate: input.expectedDeliveryDate ?? null,
        fyCode,
        docDate,
        partyId: supplier.id,
        partyNameSnapshot: supplier.name,
        partyGstinSnapshot: supplier.gstin,
        placeOfSupplyState: supplierState,
        isInterstate: taxResult.isInterstate ? 1 : 0,
        isRcm: 0,
        taxpayerTypeSnapshot: ws.taxpayerType,
        status: input.status,
        sourceDocId: null,
        subtotalPaise: taxResult.subtotalPaise,
        discountPaise: taxResult.discountPaise,
        taxableValuePaise: taxResult.taxableValuePaise,
        cgstPaise: taxResult.cgstPaise,
        sgstPaise: taxResult.sgstPaise,
        igstPaise: taxResult.igstPaise,
        cessPaise: taxResult.cessPaise,
        roundOffPaise: taxResult.roundOffPaise,
        grandTotalPaise: taxResult.grandTotalPaise,
        amountPaidPaise: 0,
        itcEligibility: 'NA',
        journalEntryId: null,
        reversalEntryId: null,
        irn: null,
        irnAckNo: null,
        irnAckDate: null,
        irnQrString: null,
        pdfBlobKey: null,
        notes: input.notes,
        hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
        createdAt: now,
        updatedAt: now,
      })
      .run();

    for (let i = 0; i < input.lines.length; i += 1) {
      const lineInput = input.lines[i]!;
      const calc = taxResult.lines[i]!;
      dbCtx.db
        .insert(schema.documentLines)
        .values({
          id: generateUuidV7(now),
          documentId: docId,
          lineIndex: i,
          itemId: lineInput.itemId ?? null,
          description: lineInput.description,
          hsnSac: lineInput.hsnSac,
          qtyMilli: lineInput.qtyMilli,
          receivedQtyMilli: 0,
          unit: lineInput.unit,
          unitPricePaise: lineInput.unitPricePaise,
          discountType: lineInput.discountType,
          discountValue: lineInput.discountValue,
          discountPaise: calc.discountPaise,
          taxInclusive: lineInput.taxInclusive ? 1 : 0,
          taxableValuePaise: calc.taxableValuePaise,
          gstRateBps: calc.effectiveGstRateBps,
          cessRateBps: calc.effectiveCessRateBps,
          cgstPaise: calc.cgstPaise,
          sgstPaise: calc.sgstPaise,
          igstPaise: calc.igstPaise,
          cessPaise: calc.cessPaise,
          lineTotalPaise: calc.lineTotalPaise,
        })
        .run();
    }

    return docId;
  });

  const docId = tx();
  return hydratePurchaseDocument(dbCtx, docId);
}

export function updatePurchaseOrderStatus(
  dbCtx: DatabaseContext,
  rawInput: UpdatePoStatusInput,
): PurchaseDocumentDto {
  const input = UpdatePoStatusInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);

  const doc = dbCtx.db
    .select()
    .from(schema.documents)
    .where(and(eq(schema.documents.id, input.documentId), eq(schema.documents.workspaceId, ws.id)))
    .get();

  if (!doc || doc.docType !== 'PURCHASE_ORDER') {
    throw new Error(`Purchase Order not found: ${input.documentId}`);
  }
  if (doc.status === 'COMPLETED' || doc.status === 'PARTIALLY_RECEIVED') {
    throw new Error(`Cannot change status of ${doc.docNumber} once goods have been received.`);
  }

  const now = Date.now();
  dbCtx.db
    .update(schema.documents)
    .set({
      status: input.status,
      hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
      updatedAt: now,
    })
    .where(eq(schema.documents.id, doc.id))
    .run();

  return hydratePurchaseDocument(dbCtx, doc.id);
}

/**
 * Posts a Purchase Bill (direct or converted from a Purchase Order):
 * - Increments SKU stock (+qtyMilli) & updates latest purchase_price_paise
 * - Credits Supplier Khata (ACCOUNTS_PAYABLE) & posts eligible Input GST ITC (or absorbs into COGS if ineligible/non-regular)
 * - Records optional immediate supplier payout
 * - Updates source PO line received_qty_milli and PO status (PARTIALLY_RECEIVED / COMPLETED)
 */
export function createPurchaseBill(
  dbCtx: DatabaseContext,
  rawInput: CreatePurchaseBillInput,
  createdByRole: 'OWNER' | 'STAFF' = 'OWNER',
): PurchaseDocumentDto {
  const input = CreatePurchaseBillInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);

  const tx = dbCtx.sqlite.transaction(() => {
    let supplier: schema.PartyRow | undefined;
    if (input.partyId) {
      supplier = dbCtx.db
        .select()
        .from(schema.parties)
        .where(and(eq(schema.parties.id, input.partyId), eq(schema.parties.workspaceId, ws.id)))
        .get();
      if (!supplier) {
        throw new Error(`Supplier not found: ${input.partyId}`);
      }
    }

    let sourcePo: PurchaseDocumentDto | null = null;
    if (input.sourcePoId) {
      sourcePo = hydratePurchaseDocument(dbCtx, input.sourcePoId);
      if (sourcePo.docType !== 'PURCHASE_ORDER') {
        throw new Error('Source document is not a Purchase Order.');
      }
      if (sourcePo.status === 'CANCELLED' || sourcePo.status === 'COMPLETED') {
        throw new Error(`Purchase Order ${sourcePo.docNumber} is already ${sourcePo.status}.`);
      }
    }

    const partyNameSnapshot =
      supplier?.name ?? (input.walkInSupplierName?.trim() || 'Cash Supplier');
    const supplierState = input.placeOfSupplyState ?? supplier?.stateCode ?? ws.stateCode;

    // Supplier invoice GST calculation (suppliers may charge GST regardless of buyer regime)
    const taxResult = calculateDocumentTax({
      taxpayerType: 'REGULAR_GST',
      docType: 'PURCHASE_BILL',
      businessStateCode: ws.stateCode,
      placeOfSupplyStateCode: supplierState,
      isRcm: false,
      applyRoundOff: input.applyRoundOff,
      lines: input.lines.map((l) => ({
        qtyMilli: l.qtyMilli,
        unitPricePaise: l.unitPricePaise,
        discountType: l.discountType,
        discountValue: l.discountValue,
        gstRateBps: l.gstRateBps,
        cessRateBps: l.cessRateBps,
        taxInclusive: l.taxInclusive,
      })),
    });

    const effectivePaid = Math.min(input.amountPaidPaise, taxResult.grandTotalPaise);
    if (!supplier && effectivePaid < taxResult.grandTotalPaise) {
      throw new Error('Select a Supplier party from Khata for credit or partial-payment purchase bills.');
    }

    const effectiveItc =
      ws.taxpayerType === 'REGULAR_GST' && taxResult.totalTaxPaise > 0
        ? input.itcEligibility
        : taxResult.totalTaxPaise > 0
          ? 'INELIGIBLE'
          : 'NA';
    const claimItc = effectiveItc === 'ELIGIBLE';

    const now = Date.now();
    const docDate = input.docDate ?? now;
    const fyCode = getIndianFinancialYear(docDate);
    const docId = generateUuidV7(now);
    const docNumber = nextPurchaseDocNumberInTx(dbCtx, ws.id, 'PURCHASE_BILL', fyCode);
    const hlcTs = nextHlcTimestamp(dbCtx.deviceId, now);

    const status =
      taxResult.grandTotalPaise === 0 || effectivePaid >= taxResult.grandTotalPaise
        ? 'PAID'
        : effectivePaid > 0
          ? 'PARTIALLY_PAID'
          : 'POSTED';

    // 1. Balanced double-entry purchase posting
    let journalEntryId: string | null = null;
    if (taxResult.grandTotalPaise > 0) {
      const lines: JournalLineInput[] = [];

      if (claimItc) {
        if (taxResult.taxableValuePaise > 0) {
          lines.push({
            accountCode: 'PURCHASE_COGS',
            debitPaise: taxResult.taxableValuePaise,
            creditPaise: 0,
          });
        }
        if (taxResult.cgstPaise > 0) {
          lines.push({ accountCode: 'INPUT_CGST', debitPaise: taxResult.cgstPaise, creditPaise: 0 });
        }
        if (taxResult.sgstPaise > 0) {
          lines.push({ accountCode: 'INPUT_SGST', debitPaise: taxResult.sgstPaise, creditPaise: 0 });
        }
        if (taxResult.igstPaise > 0) {
          lines.push({ accountCode: 'INPUT_IGST', debitPaise: taxResult.igstPaise, creditPaise: 0 });
        }
        if (taxResult.cessPaise > 0) {
          lines.push({ accountCode: 'INPUT_CESS', debitPaise: taxResult.cessPaise, creditPaise: 0 });
        }
      } else {
        // Tax not claimable as ITC -> absorbed into purchase cost
        const totalCost = taxResult.taxableValuePaise + taxResult.totalTaxPaise;
        if (totalCost > 0) {
          lines.push({
            accountCode: 'PURCHASE_COGS',
            debitPaise: totalCost,
            creditPaise: 0,
          });
        }
      }

      if (taxResult.roundOffPaise > 0) {
        lines.push({
          accountCode: 'ROUND_OFF',
          debitPaise: taxResult.roundOffPaise,
          creditPaise: 0,
        });
      } else if (taxResult.roundOffPaise < 0) {
        lines.push({
          accountCode: 'ROUND_OFF',
          debitPaise: 0,
          creditPaise: Math.abs(taxResult.roundOffPaise),
        });
      }

      if (supplier) {
        lines.push({
          accountCode: 'ACCOUNTS_PAYABLE',
          partyId: supplier.id,
          debitPaise: 0,
          creditPaise: taxResult.grandTotalPaise,
        });
      } else {
        lines.push({
          accountCode: paymentModeAccount(input.paymentMode),
          partyId: null,
          debitPaise: 0,
          creditPaise: taxResult.grandTotalPaise,
        });
      }

      journalEntryId = postJournalEntryInTx(dbCtx, {
        workspaceId: ws.id,
        entryDate: docDate,
        refType: 'PURCHASE_BILL',
        refId: docId,
        partyId: supplier?.id ?? null,
        narration: input.supplierBillNo
          ? `${docNumber} (Sup Bill ${input.supplierBillNo}) — ${partyNameSnapshot}`
          : `${docNumber} — ${partyNameSnapshot}`,
        createdByRole,
        lines,
      });
    }

    // 2. Insert purchase bill header
    dbCtx.db
      .insert(schema.documents)
      .values({
        id: docId,
        workspaceId: ws.id,
        docType: 'PURCHASE_BILL',
        docNumber,
        supplierBillNo: input.supplierBillNo.trim() || null,
        expectedDeliveryDate: null,
        fyCode,
        docDate,
        partyId: supplier?.id ?? null,
        partyNameSnapshot,
        partyGstinSnapshot: supplier?.gstin ?? null,
        placeOfSupplyState: supplierState,
        isInterstate: taxResult.isInterstate ? 1 : 0,
        isRcm: 0,
        taxpayerTypeSnapshot: ws.taxpayerType,
        status,
        sourceDocId: sourcePo?.id ?? null,
        subtotalPaise: taxResult.subtotalPaise,
        discountPaise: taxResult.discountPaise,
        taxableValuePaise: taxResult.taxableValuePaise,
        cgstPaise: taxResult.cgstPaise,
        sgstPaise: taxResult.sgstPaise,
        igstPaise: taxResult.igstPaise,
        cessPaise: taxResult.cessPaise,
        roundOffPaise: taxResult.roundOffPaise,
        grandTotalPaise: taxResult.grandTotalPaise,
        amountPaidPaise: effectivePaid,
        itcEligibility: effectiveItc,
        journalEntryId,
        reversalEntryId: null,
        irn: null,
        irnAckNo: null,
        irnAckDate: null,
        irnQrString: null,
        pdfBlobKey: null,
        notes: input.notes,
        hlcTs,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    // 3. Insert lines, increment stock, update item latest purchase cost, and update PO received qty
    for (let i = 0; i < input.lines.length; i += 1) {
      const lineInput = input.lines[i]!;
      const calc = taxResult.lines[i]!;

      dbCtx.db
        .insert(schema.documentLines)
        .values({
          id: generateUuidV7(now),
          documentId: docId,
          lineIndex: i,
          itemId: lineInput.itemId ?? null,
          description: lineInput.description,
          hsnSac: lineInput.hsnSac,
          qtyMilli: lineInput.qtyMilli,
          receivedQtyMilli: lineInput.qtyMilli,
          unit: lineInput.unit,
          unitPricePaise: lineInput.unitPricePaise,
          discountType: lineInput.discountType,
          discountValue: lineInput.discountValue,
          discountPaise: calc.discountPaise,
          taxInclusive: lineInput.taxInclusive ? 1 : 0,
          taxableValuePaise: calc.taxableValuePaise,
          gstRateBps: calc.effectiveGstRateBps,
          cessRateBps: calc.effectiveCessRateBps,
          cgstPaise: calc.cgstPaise,
          sgstPaise: calc.sgstPaise,
          igstPaise: calc.igstPaise,
          cessPaise: calc.cessPaise,
          lineTotalPaise: calc.lineTotalPaise,
        })
        .run();

      if (lineInput.itemId) {
        dbCtx.db
          .insert(schema.stockMovements)
          .values({
            id: generateUuidV7(now),
            workspaceId: ws.id,
            itemId: lineInput.itemId,
            sourceType: 'PURCHASE',
            sourceId: docId,
            qtyDeltaMilli: lineInput.qtyMilli,
            unitCostPaise: lineInput.unitPricePaise,
            notes: `Purchased via ${docNumber}`,
            occurredAt: docDate,
            hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
          })
          .run();

        // Update latest purchase cost on SKU catalog
        dbCtx.db
          .update(schema.items)
          .set({
            purchasePricePaise: lineInput.unitPricePaise,
            hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
            updatedAt: now,
          })
          .where(and(eq(schema.items.id, lineInput.itemId), eq(schema.items.workspaceId, ws.id)))
          .run();
      }

      if (sourcePo && lineInput.sourcePoLineId) {
        dbCtx.sqlite
          .prepare(
            `UPDATE document_lines SET received_qty_milli = received_qty_milli + ? WHERE id = ? AND document_id = ?`,
          )
          .run(lineInput.qtyMilli, lineInput.sourcePoLineId, sourcePo.id);
      }
    }

    // 4. Re-evaluate source PO status (PARTIALLY_RECEIVED vs COMPLETED)
    if (sourcePo) {
      const poLines = dbCtx.db
        .select()
        .from(schema.documentLines)
        .where(eq(schema.documentLines.documentId, sourcePo.id))
        .all();
      const allCompleted = poLines.every((l) => l.receivedQtyMilli >= l.qtyMilli);
      const anyReceived = poLines.some((l) => l.receivedQtyMilli > 0);
      const newPoStatus = allCompleted
        ? 'COMPLETED'
        : anyReceived
          ? 'PARTIALLY_RECEIVED'
          : sourcePo.status;

      dbCtx.db
        .update(schema.documents)
        .set({
          status: newPoStatus,
          hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
          updatedAt: now,
        })
        .where(eq(schema.documents.id, sourcePo.id))
        .run();
    }

    // 5. Immediate payout to supplier (if any)
    if (supplier && effectivePaid > 0) {
      const paymentId = generateUuidV7(now);
      const payJournalId = postJournalEntryInTx(dbCtx, {
        workspaceId: ws.id,
        entryDate: docDate,
        refType: 'PAYMENT_OUT',
        refId: paymentId,
        partyId: supplier.id,
        narration: `Supplier payment on ${docNumber} via ${input.paymentMode}`,
        createdByRole,
        lines: [
          {
            accountCode: 'ACCOUNTS_PAYABLE',
            partyId: supplier.id,
            debitPaise: effectivePaid,
            creditPaise: 0,
          },
          {
            accountCode: paymentModeAccount(input.paymentMode),
            partyId: null,
            debitPaise: 0,
            creditPaise: effectivePaid,
          },
        ],
      });

      dbCtx.db
        .insert(schema.payments)
        .values({
          id: paymentId,
          workspaceId: ws.id,
          direction: 'OUT',
          partyId: supplier.id,
          paymentDate: docDate,
          mode: input.paymentMode,
          amountPaise: effectivePaid,
          referenceNo: input.paymentReferenceNo,
          notes: `Settlement for ${docNumber}`,
          status: 'POSTED',
          journalEntryId: payJournalId,
          reversalEntryId: null,
          hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
          createdAt: now,
          updatedAt: now,
        })
        .run();

      dbCtx.db
        .insert(schema.paymentAllocations)
        .values({
          id: generateUuidV7(now),
          paymentId,
          documentId: docId,
          allocatedPaise: effectivePaid,
        })
        .run();
    }

    return docId;
  });

  const docId = tx();
  return hydratePurchaseDocument(dbCtx, docId);
}

export function settlePurchasePayment(
  dbCtx: DatabaseContext,
  rawInput: SettleInvoicePaymentInput,
  createdByRole: 'OWNER' | 'STAFF' = 'OWNER',
): PurchaseDocumentDto {
  const input = SettleInvoicePaymentInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);

  const tx = dbCtx.sqlite.transaction(() => {
    const doc = dbCtx.db
      .select()
      .from(schema.documents)
      .where(and(eq(schema.documents.id, input.documentId), eq(schema.documents.workspaceId, ws.id)))
      .get();

    if (!doc || doc.docType !== 'PURCHASE_BILL') {
      throw new Error(`Purchase Bill not found: ${input.documentId}`);
    }
    if (doc.status === 'VOIDED') {
      throw new Error('Cannot pay a voided Purchase Bill.');
    }
    if (!doc.partyId) {
      throw new Error('Cash purchase bills are already settled.');
    }

    const remaining = doc.grandTotalPaise - doc.amountPaidPaise;
    if (input.amountPaise > remaining) {
      throw new Error(`Payment exceeds balance payable (${remaining} paise remaining).`);
    }

    const now = Date.now();
    const paymentDate = input.paymentDate ?? now;
    const paymentId = generateUuidV7(now);

    const payJournalId = postJournalEntryInTx(dbCtx, {
      workspaceId: ws.id,
      entryDate: paymentDate,
      refType: 'PAYMENT_OUT',
      refId: paymentId,
      partyId: doc.partyId,
      narration: input.notes
        ? `Supplier payout for ${doc.docNumber} (${input.mode}) — ${input.notes}`
        : `Supplier payout for ${doc.docNumber} (${input.mode})`,
      createdByRole,
      lines: [
        {
          accountCode: 'ACCOUNTS_PAYABLE',
          partyId: doc.partyId,
          debitPaise: input.amountPaise,
          creditPaise: 0,
        },
        {
          accountCode: paymentModeAccount(input.mode),
          partyId: null,
          debitPaise: 0,
          creditPaise: input.amountPaise,
        },
      ],
    });

    dbCtx.db
      .insert(schema.payments)
      .values({
        id: paymentId,
        workspaceId: ws.id,
        direction: 'OUT',
        partyId: doc.partyId,
        paymentDate,
        mode: input.mode,
        amountPaise: input.amountPaise,
        referenceNo: input.referenceNo,
        notes: input.notes || `Payout for ${doc.docNumber}`,
        status: 'POSTED',
        journalEntryId: payJournalId,
        reversalEntryId: null,
        hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
        createdAt: now,
        updatedAt: now,
      })
      .run();

    dbCtx.db
      .insert(schema.paymentAllocations)
      .values({
        id: generateUuidV7(now),
        paymentId,
        documentId: doc.id,
        allocatedPaise: input.amountPaise,
      })
      .run();

    const newPaid = doc.amountPaidPaise + input.amountPaise;
    dbCtx.db
      .update(schema.documents)
      .set({
        amountPaidPaise: newPaid,
        status: newPaid >= doc.grandTotalPaise ? 'PAID' : 'PARTIALLY_PAID',
        hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
        updatedAt: now,
      })
      .where(eq(schema.documents.id, doc.id))
      .run();
  });

  tx();
  return hydratePurchaseDocument(dbCtx, input.documentId);
}

export function voidPurchaseBill(
  dbCtx: DatabaseContext,
  rawInput: VoidSalesDocumentInput,
  createdByRole: 'OWNER' | 'STAFF' = 'OWNER',
): PurchaseDocumentDto {
  const input = VoidSalesDocumentInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);

  const tx = dbCtx.sqlite.transaction(() => {
    const doc = dbCtx.db
      .select()
      .from(schema.documents)
      .where(and(eq(schema.documents.id, input.documentId), eq(schema.documents.workspaceId, ws.id)))
      .get();

    if (!doc || doc.docType !== 'PURCHASE_BILL') {
      throw new Error(`Purchase Bill not found: ${input.documentId}`);
    }
    if (doc.status === 'VOIDED') {
      throw new Error(`Purchase Bill ${doc.docNumber} is already voided.`);
    }

    const now = Date.now();
    let reversalEntryId: string | null = null;

    // 1. Reverse allocated payouts
    const allocs = dbCtx.sqlite
      .prepare<[string], { payment_id: string }>(
        'SELECT payment_id FROM payment_allocations WHERE document_id = ?',
      )
      .all(doc.id);

    for (const a of allocs) {
      const pay = dbCtx.db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.id, a.payment_id))
        .get();
      if (pay && pay.status === 'POSTED') {
        const payRevId = reverseJournalEntryInTx(dbCtx, {
          workspaceId: ws.id,
          originalEntryId: pay.journalEntryId,
          reason: `Purchase Bill ${doc.docNumber} voided: ${input.reason}`,
          entryDate: now,
          createdByRole,
        });
        dbCtx.db
          .update(schema.payments)
          .set({
            status: 'VOIDED',
            reversalEntryId: payRevId,
            hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
            updatedAt: now,
          })
          .where(eq(schema.payments.id, pay.id))
          .run();
      }
    }

    // 2. Reverse bill journal entry
    if (doc.journalEntryId) {
      reversalEntryId = reverseJournalEntryInTx(dbCtx, {
        workspaceId: ws.id,
        originalEntryId: doc.journalEntryId,
        reason: `Void ${doc.docNumber}: ${input.reason}`,
        entryDate: now,
        createdByRole,
      });
    }

    // 3. Reverse stock-in movements
    const origMovements = dbCtx.db
      .select()
      .from(schema.stockMovements)
      .where(
        and(
          eq(schema.stockMovements.workspaceId, ws.id),
          eq(schema.stockMovements.sourceId, doc.id),
        ),
      )
      .all();

    for (const mv of origMovements) {
      dbCtx.db
        .insert(schema.stockMovements)
        .values({
          id: generateUuidV7(now),
          workspaceId: ws.id,
          itemId: mv.itemId,
          sourceType: 'ADJUSTMENT',
          sourceId: doc.id,
          qtyDeltaMilli: -mv.qtyDeltaMilli,
          unitCostPaise: mv.unitCostPaise,
          notes: `Stock reversal for voided ${doc.docNumber}`,
          occurredAt: now,
          hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
        })
        .run();
    }

    // 4. Mark VOIDED
    dbCtx.db
      .update(schema.documents)
      .set({
        status: 'VOIDED',
        reversalEntryId,
        amountPaidPaise: 0,
        hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
        updatedAt: now,
      })
      .where(eq(schema.documents.id, doc.id))
      .run();
  });

  tx();
  return hydratePurchaseDocument(dbCtx, input.documentId);
}

export function listPurchaseDocuments(
  dbCtx: DatabaseContext,
  rawInput: ListPurchaseDocumentsInput = {},
): PurchaseDocumentDto[] {
  const input = ListPurchaseDocumentsInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const limit = input.limit ?? 150;
  const query = (input.query ?? '').trim().toLowerCase();

  let sql = `
    SELECT id FROM documents
    WHERE workspace_id = ?
      AND doc_type IN ('PURCHASE_ORDER', 'PURCHASE_BILL')
  `;
  const params: Array<string | number> = [ws.id];

  if (input.docType && input.docType !== 'ALL') {
    sql += ` AND doc_type = ?`;
    params.push(input.docType);
  }
  if (query) {
    const like = `%${query}%`;
    sql += ` AND (LOWER(doc_number) LIKE ? OR LOWER(party_name_snapshot) LIKE ? OR LOWER(COALESCE(supplier_bill_no, '')) LIKE ?)`;
    params.push(like, like, like);
  }

  sql += ` ORDER BY doc_date DESC, created_at DESC LIMIT ?`;
  params.push(limit);

  const ids = dbCtx.sqlite.prepare(sql).all(...params) as Array<{ id: string }>;
  return ids.map((r) => hydratePurchaseDocument(dbCtx, r.id));
}

export function getPurchaseSummary(dbCtx: DatabaseContext): PurchaseSummaryDto {
  const ws = requireActiveWorkspace(dbCtx);
  const rows = dbCtx.sqlite
    .prepare<
      [string],
      {
        doc_type: string;
        status: string;
        itc_eligibility: string;
        grand_total_paise: number;
        amount_paid_paise: number;
        cgst_paise: number;
        sgst_paise: number;
        igst_paise: number;
        cess_paise: number;
      }
    >(
      `
      SELECT doc_type, status, itc_eligibility, grand_total_paise, amount_paid_paise,
             cgst_paise, sgst_paise, igst_paise, cess_paise
      FROM documents
      WHERE workspace_id = ?
        AND doc_type IN ('PURCHASE_ORDER', 'PURCHASE_BILL')
        AND status != 'VOIDED' AND status != 'CANCELLED'
      `,
    )
    .all(ws.id);

  let totalBillsCount = 0;
  let openPosCount = 0;
  let totalPurchasesPaise = 0;
  let totalEligibleItcPaise = 0;
  let totalUnpaidPayablesPaise = 0;

  for (const r of rows) {
    if (r.doc_type === 'PURCHASE_ORDER') {
      if (r.status === 'DRAFT' || r.status === 'SENT' || r.status === 'PARTIALLY_RECEIVED') {
        openPosCount += 1;
      }
      continue;
    }
    totalBillsCount += 1;
    totalPurchasesPaise += Number(r.grand_total_paise ?? 0);
    totalUnpaidPayablesPaise += Math.max(
      0,
      Number(r.grand_total_paise ?? 0) - Number(r.amount_paid_paise ?? 0),
    );
    if (r.itc_eligibility === 'ELIGIBLE') {
      totalEligibleItcPaise +=
        Number(r.cgst_paise ?? 0) +
        Number(r.sgst_paise ?? 0) +
        Number(r.igst_paise ?? 0) +
        Number(r.cess_paise ?? 0);
    }
  }

  return PurchaseSummaryDtoSchema.parse({
    totalBillsCount,
    openPosCount,
    totalPurchasesPaise,
    totalEligibleItcPaise,
    totalUnpaidPayablesPaise,
  });
}
