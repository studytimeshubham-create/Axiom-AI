import { and, eq } from 'drizzle-orm';
import * as schema from '@axiom/shared/schema';
import {
  calculateDocumentTax,
  ConvertEstimateInputSchema,
  CreateSalesDocumentInputSchema,
  DocumentLineDtoSchema,
  generateUuidV7,
  getIndianFinancialYear,
  ListSalesDocumentsInputSchema,
  nextHlcTimestamp,
  SalesDocumentDtoSchema,
  SalesSummaryDtoSchema,
  SettleInvoicePaymentInputSchema,
  VoidSalesDocumentInputSchema,
  type ConvertEstimateInput,
  type CreateSalesDocumentInput,
  type ListSalesDocumentsInput,
  type PaymentMode,
  type SalesDocType,
  type SalesDocumentDto,
  type SalesSummaryDto,
  type SettleInvoicePaymentInput,
  type VoidSalesDocumentInput,
} from '@axiom/shared';
import { getLocalSetting, type DatabaseContext } from '../db/database';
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

function nextDocNumberInTx(
  dbCtx: DatabaseContext,
  workspaceId: string,
  docType: SalesDocType,
  fyCode: string,
  invoicePrefix: string,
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
  const prefixMap: Record<SalesDocType, string> = {
    TAX_INVOICE: invoicePrefix || 'INV',
    BILL_OF_SUPPLY: 'BOS',
    ESTIMATE: 'EST',
    CREDIT_NOTE: 'CN',
    DEBIT_NOTE: 'DN',
  };
  const rawSuffix = getLocalSetting<string>(dbCtx.db, 'device_series_suffix') ?? '';
  const suffix = rawSuffix.trim().replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const seqFormatted = String(nextSeq).padStart(4, '0');
  return suffix
    ? `${prefixMap[docType]}/${shortFy}/${suffix}-${seqFormatted}`
    : `${prefixMap[docType]}/${shortFy}/${seqFormatted}`;
}

function hydrateSalesDocument(dbCtx: DatabaseContext, docId: string): SalesDocumentDto {
  const doc = dbCtx.db
    .select()
    .from(schema.documents)
    .where(eq(schema.documents.id, docId))
    .get();

  if (!doc) {
    throw new Error(`Sales document not found: ${docId}`);
  }

  const lineRows = dbCtx.db
    .select()
    .from(schema.documentLines)
    .where(eq(schema.documentLines.documentId, doc.id))
    .all()
    .sort((a, b) => a.lineIndex - b.lineIndex);

  const balanceDuePaise =
    doc.status === 'VOIDED' || doc.docType === 'ESTIMATE' || doc.docType === 'CREDIT_NOTE'
      ? 0
      : Math.max(0, doc.grandTotalPaise - doc.amountPaidPaise);

  return SalesDocumentDtoSchema.parse({
    id: doc.id,
    workspaceId: doc.workspaceId,
    docType: doc.docType,
    docNumber: doc.docNumber,
    fyCode: doc.fyCode,
    docDate: doc.docDate,
    partyId: doc.partyId,
    partyName: doc.partyNameSnapshot,
    partyGstin: doc.partyGstinSnapshot,
    placeOfSupplyState: doc.placeOfSupplyState,
    isInterstate: doc.isInterstate === 1,
    isRcm: doc.isRcm === 1,
    taxpayerTypeSnapshot: doc.taxpayerTypeSnapshot,
    status: doc.status,
    sourceDocId: doc.sourceDocId,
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
    irn: doc.irn,
    irnAckNo: doc.irnAckNo,
    irnAckDate: doc.irnAckDate,
    irnQrString: doc.irnQrString,
    notes: doc.notes,
    lines: lineRows.map((l) =>
      DocumentLineDtoSchema.parse({
        id: l.id,
        lineIndex: l.lineIndex,
        itemId: l.itemId,
        description: l.description,
        hsnSac: l.hsnSac,
        qtyMilli: l.qtyMilli,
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

function createSalesDocumentInTx(
  dbCtx: DatabaseContext,
  rawInput: CreateSalesDocumentInput,
  createdByRole: 'OWNER' | 'STAFF' = 'OWNER',
): string {
  const input = CreateSalesDocumentInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);

  if (ws.taxpayerType !== 'REGULAR_GST' && input.docType === 'TAX_INVOICE') {
    throw new Error(
      'Tax Invoices can only be issued under Regular GST. Use Bill of Supply for Composition or Unregistered businesses.',
    );
  }

  let partyRow: schema.PartyRow | undefined;
  if (input.partyId) {
    partyRow = dbCtx.db
      .select()
      .from(schema.parties)
      .where(and(eq(schema.parties.id, input.partyId), eq(schema.parties.workspaceId, ws.id)))
      .get();
    if (!partyRow) {
      throw new Error(`Selected party not found: ${input.partyId}`);
    }
  }

  const partyNameSnapshot = partyRow?.name ?? (input.walkInPartyName?.trim() || 'Walk-in Cash Customer');
  const partyGstinSnapshot = partyRow?.gstin ?? null;
  const placeOfSupplyState =
    input.placeOfSupplyState ?? partyRow?.stateCode ?? ws.stateCode;

  const taxResult = calculateDocumentTax({
    taxpayerType: ws.taxpayerType,
    docType: input.docType,
    businessStateCode: ws.stateCode,
    placeOfSupplyStateCode: placeOfSupplyState,
    isRcm: input.isRcm,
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

  const isFinancialSale =
    input.docType === 'TAX_INVOICE' ||
    input.docType === 'BILL_OF_SUPPLY' ||
    input.docType === 'DEBIT_NOTE';
  const isCreditNote = input.docType === 'CREDIT_NOTE';
  const isEstimate = input.docType === 'ESTIMATE';

  const effectiveAmountPaid = isEstimate || isCreditNote
    ? 0
    : Math.min(input.amountPaidPaise, taxResult.grandTotalPaise);

  if (isFinancialSale && !partyRow && effectiveAmountPaid < taxResult.grandTotalPaise) {
    throw new Error(
      'Select a Customer party from Khata for credit (Udhar) or partial-payment bills.',
    );
  }

  if (isCreditNote && !partyRow && input.amountPaidPaise === 0) {
    // Allow cash walk-in credit note (refunded directly to Cash/Bank)
  }

  const now = Date.now();
  const docDate = input.docDate ?? now;
  const fyCode = getIndianFinancialYear(docDate);
  const docId = generateUuidV7(now);
  const hlcTs = nextHlcTimestamp(dbCtx.deviceId, now);
  const docNumber = nextDocNumberInTx(dbCtx, ws.id, input.docType, fyCode, ws.invoicePrefix);

  let status: 'POSTED' | 'PARTIALLY_PAID' | 'PAID' = 'POSTED';
  if (isFinancialSale) {
    if (taxResult.grandTotalPaise === 0 || effectiveAmountPaid >= taxResult.grandTotalPaise) {
      status = 'PAID';
    } else if (effectiveAmountPaid > 0) {
      status = 'PARTIALLY_PAID';
    }
  }

  let journalEntryId: string | null = null;

  // 1. Post balanced double-entry journal for financial sales & credit notes
  if ((isFinancialSale || isCreditNote) && taxResult.grandTotalPaise > 0) {
    const journalLines: JournalLineInput[] = [];

    if (isFinancialSale) {
      // Debit AR (for Khata party) or Cash/Bank directly (walk-in paid in full)
      if (partyRow) {
        journalLines.push({
          accountCode: 'ACCOUNTS_RECEIVABLE',
          partyId: partyRow.id,
          debitPaise: taxResult.grandTotalPaise,
          creditPaise: 0,
        });
      } else {
        journalLines.push({
          accountCode: paymentModeAccount(input.paymentMode),
          partyId: null,
          debitPaise: taxResult.grandTotalPaise,
          creditPaise: 0,
        });
      }

      if (taxResult.taxableValuePaise > 0) {
        journalLines.push({
          accountCode: 'SALES_REVENUE',
          debitPaise: 0,
          creditPaise: taxResult.taxableValuePaise,
        });
      }

      if (!taxResult.isRcm) {
        if (taxResult.cgstPaise > 0) {
          journalLines.push({
            accountCode: 'OUTPUT_CGST',
            debitPaise: 0,
            creditPaise: taxResult.cgstPaise,
          });
        }
        if (taxResult.sgstPaise > 0) {
          journalLines.push({
            accountCode: 'OUTPUT_SGST',
            debitPaise: 0,
            creditPaise: taxResult.sgstPaise,
          });
        }
        if (taxResult.igstPaise > 0) {
          journalLines.push({
            accountCode: 'OUTPUT_IGST',
            debitPaise: 0,
            creditPaise: taxResult.igstPaise,
          });
        }
        if (taxResult.cessPaise > 0) {
          journalLines.push({
            accountCode: 'OUTPUT_CESS',
            debitPaise: 0,
            creditPaise: taxResult.cessPaise,
          });
        }
      }

      if (taxResult.roundOffPaise > 0) {
        journalLines.push({
          accountCode: 'ROUND_OFF',
          debitPaise: 0,
          creditPaise: taxResult.roundOffPaise,
        });
      } else if (taxResult.roundOffPaise < 0) {
        journalLines.push({
          accountCode: 'ROUND_OFF',
          debitPaise: Math.abs(taxResult.roundOffPaise),
          creditPaise: 0,
        });
      }

      journalEntryId = postJournalEntryInTx(dbCtx, {
        workspaceId: ws.id,
        entryDate: docDate,
        refType: input.docType === 'DEBIT_NOTE' ? 'DEBIT_NOTE' : 'INVOICE',
        refId: docId,
        partyId: partyRow?.id ?? null,
        narration: `${docNumber} — ${partyNameSnapshot}`,
        createdByRole,
        lines: journalLines,
      });
    } else if (isCreditNote) {
      // Credit Note reverses revenue & output GST and credits Customer Khata (or Cash for walk-in)
      if (taxResult.taxableValuePaise > 0) {
        journalLines.push({
          accountCode: 'SALES_REVENUE',
          debitPaise: taxResult.taxableValuePaise,
          creditPaise: 0,
        });
      }
      if (!taxResult.isRcm) {
        if (taxResult.cgstPaise > 0) {
          journalLines.push({
            accountCode: 'OUTPUT_CGST',
            debitPaise: taxResult.cgstPaise,
            creditPaise: 0,
          });
        }
        if (taxResult.sgstPaise > 0) {
          journalLines.push({
            accountCode: 'OUTPUT_SGST',
            debitPaise: taxResult.sgstPaise,
            creditPaise: 0,
          });
        }
        if (taxResult.igstPaise > 0) {
          journalLines.push({
            accountCode: 'OUTPUT_IGST',
            debitPaise: taxResult.igstPaise,
            creditPaise: 0,
          });
        }
        if (taxResult.cessPaise > 0) {
          journalLines.push({
            accountCode: 'OUTPUT_CESS',
            debitPaise: taxResult.cessPaise,
            creditPaise: 0,
          });
        }
      }
      if (taxResult.roundOffPaise > 0) {
        journalLines.push({
          accountCode: 'ROUND_OFF',
          debitPaise: taxResult.roundOffPaise,
          creditPaise: 0,
        });
      } else if (taxResult.roundOffPaise < 0) {
        journalLines.push({
          accountCode: 'ROUND_OFF',
          debitPaise: 0,
          creditPaise: Math.abs(taxResult.roundOffPaise),
        });
      }

      if (partyRow) {
        journalLines.push({
          accountCode: 'ACCOUNTS_RECEIVABLE',
          partyId: partyRow.id,
          debitPaise: 0,
          creditPaise: taxResult.grandTotalPaise,
        });
      } else {
        journalLines.push({
          accountCode: paymentModeAccount(input.paymentMode),
          partyId: null,
          debitPaise: 0,
          creditPaise: taxResult.grandTotalPaise,
        });
      }

      journalEntryId = postJournalEntryInTx(dbCtx, {
        workspaceId: ws.id,
        entryDate: docDate,
        refType: 'CREDIT_NOTE',
        refId: docId,
        partyId: partyRow?.id ?? null,
        narration: `Sales Return ${docNumber} — ${partyNameSnapshot}`,
        createdByRole,
        lines: journalLines,
      });
    }
  }

  // 2. Insert document header
  dbCtx.db
    .insert(schema.documents)
    .values({
      id: docId,
      workspaceId: ws.id,
      docType: input.docType,
      docNumber,
      fyCode,
      docDate,
      partyId: partyRow?.id ?? null,
      partyNameSnapshot,
      partyGstinSnapshot,
      placeOfSupplyState,
      isInterstate: taxResult.isInterstate ? 1 : 0,
      isRcm: taxResult.isRcm ? 1 : 0,
      taxpayerTypeSnapshot: ws.taxpayerType,
      status,
      sourceDocId: input.sourceDocId ?? null,
      subtotalPaise: taxResult.subtotalPaise,
      discountPaise: taxResult.discountPaise,
      taxableValuePaise: taxResult.taxableValuePaise,
      cgstPaise: taxResult.cgstPaise,
      sgstPaise: taxResult.sgstPaise,
      igstPaise: taxResult.igstPaise,
      cessPaise: taxResult.cessPaise,
      roundOffPaise: taxResult.roundOffPaise,
      grandTotalPaise: taxResult.grandTotalPaise,
      amountPaidPaise: effectiveAmountPaid,
      itcEligibility: 'NA',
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

  // 3. Insert document lines & append stock movements
  const shouldDeductStock = input.docType === 'TAX_INVOICE' || input.docType === 'BILL_OF_SUPPLY';
  const shouldRestoreStock = input.docType === 'CREDIT_NOTE';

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

    if (lineInput.itemId && (shouldDeductStock || shouldRestoreStock)) {
      dbCtx.db
        .insert(schema.stockMovements)
        .values({
          id: generateUuidV7(now),
          workspaceId: ws.id,
          itemId: lineInput.itemId,
          sourceType: shouldDeductStock ? 'SALE' : 'CREDIT_NOTE',
          sourceId: docId,
          qtyDeltaMilli: shouldDeductStock ? -lineInput.qtyMilli : lineInput.qtyMilli,
          unitCostPaise: lineInput.unitPricePaise,
          notes: `${shouldDeductStock ? 'Sold' : 'Returned'} via ${docNumber}`,
          occurredAt: docDate,
          hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
        })
        .run();
    }
  }

  // 4. Record immediate bill-by-bill payment allocation for named Khata parties
  if (isFinancialSale && partyRow && effectiveAmountPaid > 0) {
    const paymentId = generateUuidV7(now);
    const payJournalId = postJournalEntryInTx(dbCtx, {
      workspaceId: ws.id,
      entryDate: docDate,
      refType: 'PAYMENT_IN',
      refId: paymentId,
      partyId: partyRow.id,
      narration: `Payment received on ${docNumber} via ${input.paymentMode}`,
      createdByRole,
      lines: [
        {
          accountCode: paymentModeAccount(input.paymentMode),
          partyId: null,
          debitPaise: effectiveAmountPaid,
          creditPaise: 0,
        },
        {
          accountCode: 'ACCOUNTS_RECEIVABLE',
          partyId: partyRow.id,
          debitPaise: 0,
          creditPaise: effectiveAmountPaid,
        },
      ],
    });

    dbCtx.db
      .insert(schema.payments)
      .values({
        id: paymentId,
        workspaceId: ws.id,
        direction: 'IN',
        partyId: partyRow.id,
        paymentDate: docDate,
        mode: input.paymentMode,
        amountPaise: effectiveAmountPaid,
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
        allocatedPaise: effectiveAmountPaid,
      })
      .run();
  }

  return docId;
}

export function createSalesDocument(
  dbCtx: DatabaseContext,
  rawInput: CreateSalesDocumentInput,
  createdByRole: 'OWNER' | 'STAFF' = 'OWNER',
): SalesDocumentDto {
  const tx = dbCtx.sqlite.transaction(() =>
    createSalesDocumentInTx(dbCtx, rawInput, createdByRole),
  );
  const docId = tx();
  return hydrateSalesDocument(dbCtx, docId);
}

/**
 * Converts an open ESTIMATE into a TAX_INVOICE (Regular GST) or BILL_OF_SUPPLY
 * (Composition / Unregistered) atomically, posting stock-out and ledger entries.
 */
export function convertEstimateToInvoice(
  dbCtx: DatabaseContext,
  rawInput: ConvertEstimateInput,
  createdByRole: 'OWNER' | 'STAFF' = 'OWNER',
): SalesDocumentDto {
  const input = ConvertEstimateInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);

  const tx = dbCtx.sqlite.transaction(() => {
    const estimate = hydrateSalesDocument(dbCtx, input.estimateId);
    if (estimate.workspaceId !== ws.id || estimate.docType !== 'ESTIMATE') {
      throw new Error('Only open Estimates can be converted into invoices.');
    }
    if (estimate.status === 'CONVERTED' || estimate.status === 'VOIDED') {
      throw new Error(`Estimate ${estimate.docNumber} is already ${estimate.status}.`);
    }

    const targetDocType: SalesDocType =
      ws.taxpayerType === 'REGULAR_GST' ? 'TAX_INVOICE' : 'BILL_OF_SUPPLY';

    const newDocId = createSalesDocumentInTx(
      dbCtx,
      {
        docType: targetDocType,
        docDate: Date.now(),
        partyId: estimate.partyId,
        walkInPartyName: estimate.partyName,
        placeOfSupplyState: estimate.placeOfSupplyState,
        isRcm: estimate.isRcm,
        applyRoundOff: true,
        sourceDocId: estimate.id,
        amountPaidPaise: input.amountPaidPaise,
        paymentMode: input.paymentMode,
        paymentReferenceNo: input.paymentReferenceNo,
        notes: estimate.notes
          ? `${estimate.notes} (Converted from ${estimate.docNumber})`
          : `Converted from ${estimate.docNumber}`,
        lines: estimate.lines.map((l) => ({
          itemId: l.itemId,
          description: l.description,
          hsnSac: l.hsnSac,
          qtyMilli: l.qtyMilli,
          unit: l.unit,
          unitPricePaise: l.unitPricePaise,
          discountType: l.discountType,
          discountValue: l.discountValue,
          gstRateBps: l.gstRateBps,
          cessRateBps: l.cessRateBps,
          taxInclusive: l.taxInclusive,
        })),
      },
      createdByRole,
    );

    const now = Date.now();
    dbCtx.db
      .update(schema.documents)
      .set({
        status: 'CONVERTED',
        hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
        updatedAt: now,
      })
      .where(eq(schema.documents.id, estimate.id))
      .run();

    return newDocId;
  });

  const newDocId = tx();
  return hydrateSalesDocument(dbCtx, newDocId);
}

/**
 * Records a bill-by-bill payment against an unpaid or partially paid sales invoice.
 */
export function settleInvoicePayment(
  dbCtx: DatabaseContext,
  rawInput: SettleInvoicePaymentInput,
  createdByRole: 'OWNER' | 'STAFF' = 'OWNER',
): SalesDocumentDto {
  const input = SettleInvoicePaymentInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);

  const tx = dbCtx.sqlite.transaction(() => {
    const doc = dbCtx.db
      .select()
      .from(schema.documents)
      .where(and(eq(schema.documents.id, input.documentId), eq(schema.documents.workspaceId, ws.id)))
      .get();

    if (!doc) {
      throw new Error(`Document not found: ${input.documentId}`);
    }
    if (doc.status === 'VOIDED' || doc.docType === 'ESTIMATE' || doc.docType === 'CREDIT_NOTE') {
      throw new Error(`Cannot record payment against ${doc.docType} (${doc.status}).`);
    }
    if (!doc.partyId) {
      throw new Error('Walk-in cash bills are already settled in full.');
    }

    const remaining = doc.grandTotalPaise - doc.amountPaidPaise;
    if (remaining <= 0) {
      throw new Error(`Invoice ${doc.docNumber} is already fully paid.`);
    }
    if (input.amountPaise > remaining) {
      throw new Error(
        `Payment exceeds balance due (${remaining} paise remaining on ${doc.docNumber}).`,
      );
    }

    const now = Date.now();
    const paymentDate = input.paymentDate ?? now;
    const paymentId = generateUuidV7(now);

    const payJournalId = postJournalEntryInTx(dbCtx, {
      workspaceId: ws.id,
      entryDate: paymentDate,
      refType: 'PAYMENT_IN',
      refId: paymentId,
      partyId: doc.partyId,
      narration: input.notes
        ? `Payment against ${doc.docNumber} (${input.mode}) — ${input.notes}`
        : `Payment against ${doc.docNumber} (${input.mode})`,
      createdByRole,
      lines: [
        {
          accountCode: paymentModeAccount(input.mode),
          partyId: null,
          debitPaise: input.amountPaise,
          creditPaise: 0,
        },
        {
          accountCode: 'ACCOUNTS_RECEIVABLE',
          partyId: doc.partyId,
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
        direction: 'IN',
        partyId: doc.partyId,
        paymentDate,
        mode: input.mode,
        amountPaise: input.amountPaise,
        referenceNo: input.referenceNo,
        notes: input.notes || `Settlement against ${doc.docNumber}`,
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
    const newStatus = newPaid >= doc.grandTotalPaise ? 'PAID' : 'PARTIALLY_PAID';

    dbCtx.db
      .update(schema.documents)
      .set({
        amountPaidPaise: newPaid,
        status: newStatus,
        hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
        updatedAt: now,
      })
      .where(eq(schema.documents.id, doc.id))
      .run();
  });

  tx();
  return hydrateSalesDocument(dbCtx, input.documentId);
}

/**
 * Voids a sales document cleanly:
 * - Appends reversal journal entry for the invoice/credit note
 * - Reverses any posted payments allocated to this invoice
 * - Appends mirror stock movements restoring exact deducted/added quantities
 * - Marks document status = VOIDED (never hard-deletes)
 */
export function voidSalesDocument(
  dbCtx: DatabaseContext,
  rawInput: VoidSalesDocumentInput,
  createdByRole: 'OWNER' | 'STAFF' = 'OWNER',
): SalesDocumentDto {
  const input = VoidSalesDocumentInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);

  const tx = dbCtx.sqlite.transaction(() => {
    const doc = dbCtx.db
      .select()
      .from(schema.documents)
      .where(and(eq(schema.documents.id, input.documentId), eq(schema.documents.workspaceId, ws.id)))
      .get();

    if (!doc) {
      throw new Error(`Document not found: ${input.documentId}`);
    }
    if (doc.status === 'VOIDED') {
      throw new Error(`Document ${doc.docNumber} is already voided.`);
    }

    const now = Date.now();
    let reversalEntryId: string | null = null;

    // 1. Reverse any posted payments allocated to this document
    const allocRows = dbCtx.sqlite
      .prepare<[string], { payment_id: string }>(
        `SELECT payment_id FROM payment_allocations WHERE document_id = ?`,
      )
      .all(doc.id);

    for (const alloc of allocRows) {
      const pay = dbCtx.db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.id, alloc.payment_id))
        .get();

      if (pay && pay.status === 'POSTED') {
        const payRevId = reverseJournalEntryInTx(dbCtx, {
          workspaceId: ws.id,
          originalEntryId: pay.journalEntryId,
          reason: `Invoice ${doc.docNumber} voided: ${input.reason}`,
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

    // 2. Reverse invoice / credit note journal entry
    if (doc.journalEntryId) {
      reversalEntryId = reverseJournalEntryInTx(dbCtx, {
        workspaceId: ws.id,
        originalEntryId: doc.journalEntryId,
        reason: `Void ${doc.docNumber}: ${input.reason}`,
        entryDate: now,
        createdByRole,
      });
    }

    // 3. Reverse every stock movement created by this document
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

    // 4. Mark document VOIDED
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
  return hydrateSalesDocument(dbCtx, input.documentId);
}

export function getSalesDocument(dbCtx: DatabaseContext, documentId: string): SalesDocumentDto {
  const ws = requireActiveWorkspace(dbCtx);
  const doc = hydrateSalesDocument(dbCtx, documentId);
  if (doc.workspaceId !== ws.id) {
    throw new Error('Document does not belong to the active workspace.');
  }
  return doc;
}

export function listSalesDocuments(
  dbCtx: DatabaseContext,
  rawInput: ListSalesDocumentsInput = {},
): SalesDocumentDto[] {
  const input = ListSalesDocumentsInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const limit = input.limit ?? 150;
  const query = (input.query ?? '').trim().toLowerCase();

  let sql = `
    SELECT id FROM documents
    WHERE workspace_id = ?
      AND doc_type IN ('TAX_INVOICE', 'BILL_OF_SUPPLY', 'ESTIMATE', 'CREDIT_NOTE', 'DEBIT_NOTE')
  `;
  const params: Array<string | number> = [ws.id];

  if (input.docType && input.docType !== 'ALL') {
    sql += ` AND doc_type = ?`;
    params.push(input.docType);
  }
  if (input.status && input.status !== 'ALL') {
    sql += ` AND status = ?`;
    params.push(input.status);
  }
  if (query) {
    const like = `%${query}%`;
    sql += ` AND (LOWER(doc_number) LIKE ? OR LOWER(party_name_snapshot) LIKE ?)`;
    params.push(like, like);
  }

  sql += ` ORDER BY doc_date DESC, created_at DESC LIMIT ?`;
  params.push(limit);

  const ids = dbCtx.sqlite.prepare(sql).all(...params) as Array<{ id: string }>;
  return ids.map((row) => hydrateSalesDocument(dbCtx, row.id));
}

export function getSalesSummary(
  dbCtx: DatabaseContext,
  nowMs: number = Date.now(),
): SalesSummaryDto {
  const ws = requireActiveWorkspace(dbCtx);
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

  const rows = dbCtx.sqlite
    .prepare<
      [string],
      {
        doc_type: string;
        doc_date: number;
        status: string;
        grand_total_paise: number;
        amount_paid_paise: number;
      }
    >(
      `
      SELECT doc_type, doc_date, status, grand_total_paise, amount_paid_paise
      FROM documents
      WHERE workspace_id = ?
        AND doc_type IN ('TAX_INVOICE', 'BILL_OF_SUPPLY', 'ESTIMATE', 'CREDIT_NOTE', 'DEBIT_NOTE')
        AND status != 'VOIDED'
      `,
    )
    .all(ws.id);

  let totalInvoicesCount = 0;
  let todaySalesPaise = 0;
  let monthSalesPaise = 0;
  let totalSalesPaise = 0;
  let totalCollectedPaise = 0;
  let totalUnpaidPaise = 0;
  let openEstimatesCount = 0;

  for (const r of rows) {
    if (r.doc_type === 'ESTIMATE') {
      if (r.status === 'POSTED') openEstimatesCount += 1;
      continue;
    }
    const sign = r.doc_type === 'CREDIT_NOTE' ? -1 : 1;
    const netAmount = sign * Number(r.grand_total_paise ?? 0);

    if (r.doc_type === 'TAX_INVOICE' || r.doc_type === 'BILL_OF_SUPPLY') {
      totalInvoicesCount += 1;
      totalCollectedPaise += Number(r.amount_paid_paise ?? 0);
      totalUnpaidPaise += Math.max(0, Number(r.grand_total_paise ?? 0) - Number(r.amount_paid_paise ?? 0));
    }

    totalSalesPaise += netAmount;
    if (r.doc_date >= startOfMonth) monthSalesPaise += netAmount;
    if (r.doc_date >= startOfToday) todaySalesPaise += netAmount;
  }

  return SalesSummaryDtoSchema.parse({
    totalInvoicesCount,
    todaySalesPaise,
    monthSalesPaise,
    totalSalesPaise,
    totalCollectedPaise,
    totalUnpaidPaise,
    openEstimatesCount,
  });
}
