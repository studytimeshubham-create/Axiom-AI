import { z } from 'zod';
import { validateGstin } from '../india/gstin';
import type { ExpenseDto, PurchaseDocumentDto, SalesDocumentDto, WorkspaceDto } from '../ipc/contracts';

/** Convert integer paise to exact 2-decimal rupee number only at the final JSON/CSV serialization boundary. */
export function paiseToRupeesNum(paise: number): number {
  return Math.round(paise) / 100;
}

/** Convert integer milli-units (1000 = 1.000) to decimal quantity for GST JSON. */
export function milliToQtyNum(milli: number): number {
  return Math.round(milli) / 1000;
}

/** Convert integer basis points (1800 = 18%) to GST percentage rate. */
export function bpsToPercentNum(bps: number): number {
  return Math.round(bps) / 100;
}

function formatGstrDate(epochMs: number): string {
  const d = new Date(epochMs);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function formatNicDate(epochMs: number): string {
  const d = new Date(epochMs);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatReturnPeriod(year: number, month: number): string {
  return `${String(month).padStart(2, '0')}${year}`;
}

const UNIT_TO_UQC: Record<string, string> = {
  PCS: 'PCS-PIECES',
  KG: 'KGS-KILOGRAMS',
  GM: 'GMS-GRAMMES',
  LTR: 'LTR-LITRES',
  BOX: 'BOX-BOX',
  DOZ: 'DOZ-DOZENS',
  MTR: 'MTR-METERS',
  PKT: 'PAC-PACKS',
};

const UNIT_TO_NIC: Record<string, string> = {
  PCS: 'PCS',
  KG: 'KGS',
  GM: 'GMS',
  LTR: 'LTR',
  BOX: 'BOX',
  DOZ: 'DOZ',
  MTR: 'MTR',
  PKT: 'PAC',
};

/* ─────────────────────────── Pre-Flight Validation ─────────────────────────── */

export const GstValidationIssueSchema = z.object({
  severity: z.enum(['ERROR', 'WARNING']),
  code: z.enum([
    'WORKSPACE_NOT_REGULAR_GST',
    'INVALID_SELLER_GSTIN',
    'MISSING_HSN',
    'INVALID_BUYER_GSTIN',
    'DUPLICATE_DOC_NUMBER',
    'INTERSTATE_TAX_MISMATCH',
    'NEGATIVE_OR_ZERO_TOTAL',
    'MISSING_NIC_PINCODE',
  ]),
  docId: z.string().nullable(),
  docNumber: z.string().nullable(),
  message: z.string(),
});
export type GstValidationIssue = z.infer<typeof GstValidationIssueSchema>;

export function validateGstPeriod(params: {
  workspace: WorkspaceDto;
  salesDocs: SalesDocumentDto[];
}): GstValidationIssue[] {
  const { workspace, salesDocs } = params;
  const issues: GstValidationIssue[] = [];

  if (workspace.taxpayerType !== 'REGULAR_GST') {
    issues.push({
      severity: 'ERROR',
      code: 'WORKSPACE_NOT_REGULAR_GST',
      docId: null,
      docNumber: null,
      message: `Current taxpayer regime is ${workspace.taxpayerType}. GSTR-1 / GSTR-3B / NIC e-Invoice exports apply to Regular GST businesses.`,
    });
  }

  if (!workspace.gstin || !validateGstin(workspace.gstin).valid) {
    issues.push({
      severity: 'ERROR',
      code: 'INVALID_SELLER_GSTIN',
      docId: null,
      docNumber: null,
      message: 'Business profile is missing a valid 15-character GSTIN.',
    });
  }

  if (!/^[1-9][0-9]{5}$/.test(workspace.pincode || '')) {
    issues.push({
      severity: 'WARNING',
      code: 'MISSING_NIC_PINCODE',
      docId: null,
      docNumber: null,
      message: 'Business 6-digit PIN code is missing in Settings (required for NIC e-Invoice JSON v1.1).',
    });
  }

  const seenDocNumbers = new Map<string, string>();

  for (const doc of salesDocs) {
    if (doc.docType === 'ESTIMATE') continue;

    // Check duplicate doc numbers across FY (excluding estimates)
    const dupKey = `${doc.fyCode}::${doc.docNumber}`;
    if (seenDocNumbers.has(dupKey)) {
      issues.push({
        severity: 'ERROR',
        code: 'DUPLICATE_DOC_NUMBER',
        docId: doc.id,
        docNumber: doc.docNumber,
        message: `Duplicate document number ${doc.docNumber} found in FY ${doc.fyCode}.`,
      });
    } else {
      seenDocNumbers.set(dupKey, doc.id);
    }

    if (doc.status === 'VOIDED') continue;

    if (doc.grandTotalPaise <= 0) {
      issues.push({
        severity: 'ERROR',
        code: 'NEGATIVE_OR_ZERO_TOTAL',
        docId: doc.id,
        docNumber: doc.docNumber,
        message: `${doc.docNumber} has zero or negative grand total.`,
      });
    }

    if (doc.partyGstin && !validateGstin(doc.partyGstin).valid) {
      issues.push({
        severity: 'ERROR',
        code: 'INVALID_BUYER_GSTIN',
        docId: doc.id,
        docNumber: doc.docNumber,
        message: `${doc.docNumber} has an invalid buyer GSTIN (${doc.partyGstin}).`,
      });
    }

    // Verify intrastate vs interstate tax head consistency
    if (doc.isInterstate && (doc.cgstPaise > 0 || doc.sgstPaise > 0)) {
      issues.push({
        severity: 'ERROR',
        code: 'INTERSTATE_TAX_MISMATCH',
        docId: doc.id,
        docNumber: doc.docNumber,
        message: `${doc.docNumber} is interstate (PoS ${doc.placeOfSupplyState}) but contains CGST/SGST instead of IGST.`,
      });
    } else if (!doc.isInterstate && doc.igstPaise > 0) {
      issues.push({
        severity: 'ERROR',
        code: 'INTERSTATE_TAX_MISMATCH',
        docId: doc.id,
        docNumber: doc.docNumber,
        message: `${doc.docNumber} is intrastate (PoS ${doc.placeOfSupplyState}) but contains IGST instead of CGST/SGST.`,
      });
    }

    for (const line of doc.lines) {
      if (!/^[0-9]{4,8}$/.test(line.hsnSac || '')) {
        issues.push({
          severity: 'ERROR',
          code: 'MISSING_HSN',
          docId: doc.id,
          docNumber: doc.docNumber,
          message: `${doc.docNumber} line "${line.description}" is missing a valid 4–8 digit HSN/SAC code.`,
        });
      }
    }
  }

  return issues;
}

/* ─────────────────────────── GSTR-1 Schema & Serializer ─────────────────────────── */

const Gstr1RateItemSchema = z.object({
  num: z.number().int().positive(),
  itm_det: z.object({
    rt: z.number(),
    txval: z.number(),
    iamt: z.number().optional(),
    camt: z.number().optional(),
    samt: z.number().optional(),
    csamt: z.number(),
  }),
});

export const Gstr1PayloadSchema = z.object({
  gstin: z.string(),
  fp: z.string().regex(/^[0-9]{6}$/),
  b2b: z.array(
    z.object({
      ctin: z.string(),
      inv: z.array(
        z.object({
          inum: z.string(),
          idt: z.string(),
          val: z.number(),
          pos: z.string(),
          rchrg: z.enum(['Y', 'N']),
          inv_typ: z.literal('R'),
          itms: z.array(Gstr1RateItemSchema),
        }),
      ),
    }),
  ),
  b2cl: z.array(
    z.object({
      pos: z.string(),
      inv: z.array(
        z.object({
          inum: z.string(),
          idt: z.string(),
          val: z.number(),
          itms: z.array(Gstr1RateItemSchema),
        }),
      ),
    }),
  ),
  b2cs: z.array(
    z.object({
      sply_ty: z.enum(['INTRA', 'INTER']),
      pos: z.string(),
      typ: z.literal('OE'),
      rt: z.number(),
      txval: z.number(),
      iamt: z.number().optional(),
      camt: z.number().optional(),
      samt: z.number().optional(),
      csamt: z.number(),
    }),
  ),
  cdnr: z.array(
    z.object({
      ctin: z.string(),
      nt: z.array(
        z.object({
          ntty: z.enum(['C', 'D']),
          nt_num: z.string(),
          nt_dt: z.string(),
          val: z.number(),
          pos: z.string(),
          rchrg: z.enum(['Y', 'N']),
          inv_typ: z.literal('R'),
          itms: z.array(Gstr1RateItemSchema),
        }),
      ),
    }),
  ),
  cdnur: z.array(
    z.object({
      typ: z.literal('B2CL'),
      ntty: z.enum(['C', 'D']),
      nt_num: z.string(),
      nt_dt: z.string(),
      val: z.number(),
      pos: z.string(),
      itms: z.array(Gstr1RateItemSchema),
    }),
  ),
  hsn: z.object({
    data: z.array(
      z.object({
        num: z.number().int().positive(),
        hsn_sc: z.string(),
        desc: z.string(),
        uqc: z.string(),
        qty: z.number(),
        val: z.number(),
        txval: z.number(),
        rt: z.number(),
        iamt: z.number(),
        camt: z.number(),
        samt: z.number(),
        csamt: z.number(),
      }),
    ),
  }),
  doc_issue: z.object({
    doc_det: z.array(
      z.object({
        doc_num: z.number().int().positive(),
        doc_typ: z.string(),
        docs: z.array(
          z.object({
            num: z.number().int().positive(),
            from: z.string(),
            to: z.string(),
            totnum: z.number().int().nonnegative(),
            cancel: z.number().int().nonnegative(),
            net_issue: z.number().int().nonnegative(),
          }),
        ),
      }),
    ),
  }),
});
export type Gstr1Payload = z.infer<typeof Gstr1PayloadSchema>;

function groupDocumentLinesByRate(doc: SalesDocumentDto) {
  const byRate = new Map<
    number,
    { txval: number; cgst: number; sgst: number; igst: number; cess: number }
  >();
  for (const l of doc.lines) {
    const cur = byRate.get(l.gstRateBps) ?? { txval: 0, cgst: 0, sgst: 0, igst: 0, cess: 0 };
    cur.txval += l.taxableValuePaise;
    cur.cgst += l.cgstPaise;
    cur.sgst += l.sgstPaise;
    cur.igst += l.igstPaise;
    cur.cess += l.cessPaise;
    byRate.set(l.gstRateBps, cur);
  }
  return Array.from(byRate.entries()).map(([rateBps, agg], idx) => ({
    num: (idx + 1) * 100 + Math.round(bpsToPercentNum(rateBps)),
    itm_det: {
      rt: bpsToPercentNum(rateBps),
      txval: paiseToRupeesNum(agg.txval),
      ...(doc.isInterstate
        ? { iamt: paiseToRupeesNum(agg.igst) }
        : { camt: paiseToRupeesNum(agg.cgst), samt: paiseToRupeesNum(agg.sgst) }),
      csamt: paiseToRupeesNum(agg.cess),
    },
  }));
}

const B2CL_THRESHOLD_PAISE = 25_000_000; // ₹2,50,000

export function buildGstr1Payload(params: {
  workspace: WorkspaceDto;
  year: number;
  month: number;
  salesDocs: SalesDocumentDto[];
}): Gstr1Payload {
  const { workspace, year, month, salesDocs } = params;
  const fp = formatReturnPeriod(year, month);

  const b2bMap = new Map<string, Gstr1Payload['b2b'][number]['inv']>();
  const b2clMap = new Map<string, Gstr1Payload['b2cl'][number]['inv']>();
  const b2csMap = new Map<
    string,
    {
      sply_ty: 'INTRA' | 'INTER';
      pos: string;
      rtBps: number;
      txval: number;
      cgst: number;
      sgst: number;
      igst: number;
      cess: number;
    }
  >();
  const cdnrMap = new Map<string, Gstr1Payload['cdnr'][number]['nt']>();
  const cdnurList: Gstr1Payload['cdnur'] = [];
  const hsnMap = new Map<
    string,
    {
      hsn: string;
      desc: string;
      uqc: string;
      rtBps: number;
      qtyMilli: number;
      valPaise: number;
      txvalPaise: number;
      igstPaise: number;
      cgstPaise: number;
      sgstPaise: number;
      cessPaise: number;
    }
  >();

  // Track doc_issue summary (including voided docs as cancelled)
  const docStats = new Map<string, { label: string; numbers: string[]; cancel: number }>();
  const docTypeLabels: Record<string, string> = {
    TAX_INVOICE: 'Invoices for outward supply',
    BILL_OF_SUPPLY: 'Bill of Supply',
    CREDIT_NOTE: 'Credit Note',
    DEBIT_NOTE: 'Debit Note',
  };

  for (const doc of salesDocs) {
    if (doc.docType === 'ESTIMATE') continue;

    const stat = docStats.get(doc.docType) ?? {
      label: docTypeLabels[doc.docType] ?? doc.docType,
      numbers: [],
      cancel: 0,
    };
    stat.numbers.push(doc.docNumber);
    if (doc.status === 'VOIDED') {
      stat.cancel += 1;
      docStats.set(doc.docType, stat);
      continue;
    }
    docStats.set(doc.docType, stat);

    const hasValidBuyerGstin = Boolean(doc.partyGstin && validateGstin(doc.partyGstin).valid);

    if (doc.docType === 'TAX_INVOICE') {
      if (hasValidBuyerGstin && doc.partyGstin) {
        const list = b2bMap.get(doc.partyGstin) ?? [];
        list.push({
          inum: doc.docNumber,
          idt: formatGstrDate(doc.docDate),
          val: paiseToRupeesNum(doc.grandTotalPaise),
          pos: doc.placeOfSupplyState,
          rchrg: doc.isRcm ? 'Y' : 'N',
          inv_typ: 'R',
          itms: groupDocumentLinesByRate(doc),
        });
        b2bMap.set(doc.partyGstin, list);
      } else if (doc.isInterstate && doc.grandTotalPaise > B2CL_THRESHOLD_PAISE) {
        const list = b2clMap.get(doc.placeOfSupplyState) ?? [];
        list.push({
          inum: doc.docNumber,
          idt: formatGstrDate(doc.docDate),
          val: paiseToRupeesNum(doc.grandTotalPaise),
          itms: groupDocumentLinesByRate(doc),
        });
        b2clMap.set(doc.placeOfSupplyState, list);
      } else {
        // B2CS grouped by (INTRA/INTER, PoS, rate)
        for (const l of doc.lines) {
          const sply_ty = doc.isInterstate ? 'INTER' : 'INTRA';
          const key = `${sply_ty}::${doc.placeOfSupplyState}::${l.gstRateBps}`;
          const cur = b2csMap.get(key) ?? {
            sply_ty,
            pos: doc.placeOfSupplyState,
            rtBps: l.gstRateBps,
            txval: 0,
            cgst: 0,
            sgst: 0,
            igst: 0,
            cess: 0,
          };
          cur.txval += l.taxableValuePaise;
          cur.cgst += l.cgstPaise;
          cur.sgst += l.sgstPaise;
          cur.igst += l.igstPaise;
          cur.cess += l.cessPaise;
          b2csMap.set(key, cur);
        }
      }
    } else if (doc.docType === 'CREDIT_NOTE' || doc.docType === 'DEBIT_NOTE') {
      const ntty = doc.docType === 'CREDIT_NOTE' ? 'C' : 'D';
      if (hasValidBuyerGstin && doc.partyGstin) {
        const list = cdnrMap.get(doc.partyGstin) ?? [];
        list.push({
          ntty,
          nt_num: doc.docNumber,
          nt_dt: formatGstrDate(doc.docDate),
          val: paiseToRupeesNum(doc.grandTotalPaise),
          pos: doc.placeOfSupplyState,
          rchrg: doc.isRcm ? 'Y' : 'N',
          inv_typ: 'R',
          itms: groupDocumentLinesByRate(doc),
        });
        cdnrMap.set(doc.partyGstin, list);
      } else if (doc.isInterstate && doc.grandTotalPaise > B2CL_THRESHOLD_PAISE) {
        cdnurList.push({
          typ: 'B2CL',
          ntty,
          nt_num: doc.docNumber,
          nt_dt: formatGstrDate(doc.docDate),
          val: paiseToRupeesNum(doc.grandTotalPaise),
          pos: doc.placeOfSupplyState,
          itms: groupDocumentLinesByRate(doc),
        });
      }
    }

    // Aggregate HSN Summary (Credit Notes subtract, Invoices/Debit Notes add)
    const sign = doc.docType === 'CREDIT_NOTE' ? -1 : 1;
    for (const l of doc.lines) {
      const hsn = l.hsnSac || '0000';
      const uqc = UNIT_TO_UQC[l.unit] ?? 'OTH-OTHERS';
      const key = `${hsn}::${uqc}::${l.gstRateBps}`;
      const cur = hsnMap.get(key) ?? {
        hsn,
        desc: l.description.slice(0, 30),
        uqc,
        rtBps: l.gstRateBps,
        qtyMilli: 0,
        valPaise: 0,
        txvalPaise: 0,
        igstPaise: 0,
        cgstPaise: 0,
        sgstPaise: 0,
        cessPaise: 0,
      };
      cur.qtyMilli += sign * l.qtyMilli;
      cur.valPaise += sign * l.lineTotalPaise;
      cur.txvalPaise += sign * l.taxableValuePaise;
      cur.igstPaise += sign * l.igstPaise;
      cur.cgstPaise += sign * l.cgstPaise;
      cur.sgstPaise += sign * l.sgstPaise;
      cur.cessPaise += sign * l.cessPaise;
      hsnMap.set(key, cur);
    }
  }

  const payload: Gstr1Payload = {
    gstin: workspace.gstin ?? '',
    fp,
    b2b: Array.from(b2bMap.entries()).map(([ctin, inv]) => ({ ctin, inv })),
    b2cl: Array.from(b2clMap.entries()).map(([pos, inv]) => ({ pos, inv })),
    b2cs: Array.from(b2csMap.values()).map((b) => ({
      sply_ty: b.sply_ty,
      pos: b.pos,
      typ: 'OE' as const,
      rt: bpsToPercentNum(b.rtBps),
      txval: paiseToRupeesNum(b.txval),
      ...(b.sply_ty === 'INTER'
        ? { iamt: paiseToRupeesNum(b.igst) }
        : { camt: paiseToRupeesNum(b.cgst), samt: paiseToRupeesNum(b.sgst) }),
      csamt: paiseToRupeesNum(b.cess),
    })),
    cdnr: Array.from(cdnrMap.entries()).map(([ctin, nt]) => ({ ctin, nt })),
    cdnur: cdnurList,
    hsn: {
      data: Array.from(hsnMap.values()).map((h, idx) => ({
        num: idx + 1,
        hsn_sc: h.hsn,
        desc: h.desc,
        uqc: h.uqc,
        qty: milliToQtyNum(h.qtyMilli),
        val: paiseToRupeesNum(h.valPaise),
        txval: paiseToRupeesNum(h.txvalPaise),
        rt: bpsToPercentNum(h.rtBps),
        iamt: paiseToRupeesNum(h.igstPaise),
        camt: paiseToRupeesNum(h.cgstPaise),
        samt: paiseToRupeesNum(h.sgstPaise),
        csamt: paiseToRupeesNum(h.cessPaise),
      })),
    },
    doc_issue: {
      doc_det: Array.from(docStats.values()).map((stat, idx) => {
        const sorted = [...stat.numbers].sort();
        return {
          doc_num: idx + 1,
          doc_typ: stat.label,
          docs: [
            {
              num: 1,
              from: sorted[0] ?? '',
              to: sorted[sorted.length - 1] ?? '',
              totnum: stat.numbers.length,
              cancel: stat.cancel,
              net_issue: stat.numbers.length - stat.cancel,
            },
          ],
        };
      }),
    },
  };

  return Gstr1PayloadSchema.parse(payload);
}

/* ─────────────────────────── GSTR-3B Schema & Serializer ─────────────────────────── */

const TaxHeadRupeesSchema = z.object({
  txval: z.number().optional(),
  iamt: z.number(),
  camt: z.number(),
  samt: z.number(),
  csamt: z.number(),
});

export const Gstr3bPayloadSchema = z.object({
  gstin: z.string(),
  ret_period: z.string().regex(/^[0-9]{6}$/),
  sup_details: z.object({
    osup_det: TaxHeadRupeesSchema.extend({ txval: z.number() }), // Table 3.1(a)
    osup_nil_exmp: z.object({ txval: z.number() }), // Table 3.1(c)
    isup_rev: TaxHeadRupeesSchema.extend({ txval: z.number() }), // Table 3.1(d)
  }),
  inter_sup: z.object({
    unreg_details: z.array(
      z.object({
        pos: z.string(),
        txval: z.number(),
        iamt: z.number(),
      }),
    ),
  }),
  itc_elg: z.object({
    itc_avl: z.object({
      ty: z.literal('OTH'),
      iamt: z.number(),
      camt: z.number(),
      samt: z.number(),
      csamt: z.number(),
    }),
    itc_inelg: z.object({
      ty: z.literal('RUL'),
      iamt: z.number(),
      camt: z.number(),
      samt: z.number(),
      csamt: z.number(),
    }),
    itc_net: z.object({
      iamt: z.number(),
      camt: z.number(),
      samt: z.number(),
      csamt: z.number(),
    }),
  }),
  net_tax_payable: z.object({
    iamt: z.number(),
    camt: z.number(),
    samt: z.number(),
    csamt: z.number(),
    total_payable: z.number(),
  }),
});
export type Gstr3bPayload = z.infer<typeof Gstr3bPayloadSchema>;

export function buildGstr3bPayload(params: {
  workspace: WorkspaceDto;
  year: number;
  month: number;
  salesDocs: SalesDocumentDto[];
  purchaseDocs: PurchaseDocumentDto[];
  expenses: ExpenseDto[];
}): Gstr3bPayload {
  const { workspace, year, month, salesDocs, purchaseDocs, expenses } = params;
  const ret_period = formatReturnPeriod(year, month);

  let outTaxable = 0;
  let outIgst = 0;
  let outCgst = 0;
  let outSgst = 0;
  let outCess = 0;
  let outNilExempt = 0;
  let rcmTaxable = 0;
  let rcmIgst = 0;
  let rcmCgst = 0;
  let rcmSgst = 0;
  let rcmCess = 0;

  const interUnregByPos = new Map<string, { txval: number; igst: number }>();

  for (const doc of salesDocs) {
    if (doc.status === 'VOIDED' || doc.docType === 'ESTIMATE') continue;
    const sign = doc.docType === 'CREDIT_NOTE' ? -1 : 1;

    if (doc.docType === 'BILL_OF_SUPPLY') {
      outNilExempt += sign * doc.taxableValuePaise;
      continue;
    }

    if (doc.isRcm) {
      rcmTaxable += sign * doc.taxableValuePaise;
      rcmIgst += sign * doc.igstPaise;
      rcmCgst += sign * doc.cgstPaise;
      rcmSgst += sign * doc.sgstPaise;
      rcmCess += sign * doc.cessPaise;
      continue;
    }

    let docNil = 0;
    let docTaxable = 0;
    for (const l of doc.lines) {
      if (l.gstRateBps === 0 && l.cessRateBps === 0) {
        docNil += l.taxableValuePaise;
      } else {
        docTaxable += l.taxableValuePaise;
      }
    }

    outNilExempt += sign * docNil;
    outTaxable += sign * docTaxable;
    outIgst += sign * doc.igstPaise;
    outCgst += sign * doc.cgstPaise;
    outSgst += sign * doc.sgstPaise;
    outCess += sign * doc.cessPaise;

    // Table 3.2: Interstate supplies to unregistered persons
    const isRegisteredBuyer = Boolean(doc.partyGstin && validateGstin(doc.partyGstin).valid);
    if (doc.isInterstate && !isRegisteredBuyer && docTaxable > 0) {
      const cur = interUnregByPos.get(doc.placeOfSupplyState) ?? { txval: 0, igst: 0 };
      cur.txval += sign * docTaxable;
      cur.igst += sign * doc.igstPaise;
      interUnregByPos.set(doc.placeOfSupplyState, cur);
    }
  }

  // Table 4: Eligible & Ineligible ITC from Purchase Bills & Expenses
  let elgIgst = 0;
  let elgCgst = 0;
  let elgSgst = 0;
  let elgCess = 0;
  let inelgIgst = 0;
  let inelgCgst = 0;
  let inelgSgst = 0;
  let inelgCess = 0;

  for (const pb of purchaseDocs) {
    if (pb.docType !== 'PURCHASE_BILL' || pb.status === 'VOIDED') continue;
    if (pb.itcEligibility === 'ELIGIBLE') {
      elgIgst += pb.igstPaise;
      elgCgst += pb.cgstPaise;
      elgSgst += pb.sgstPaise;
      elgCess += pb.cessPaise;
    } else if (pb.itcEligibility === 'INELIGIBLE') {
      inelgIgst += pb.igstPaise;
      inelgCgst += pb.cgstPaise;
      inelgSgst += pb.sgstPaise;
      inelgCess += pb.cessPaise;
    }
  }

  for (const exp of expenses) {
    if (exp.status !== 'POSTED' || !exp.itcEligible || exp.gstPaise <= 0) continue;
    const half = Math.floor(exp.gstPaise / 2);
    elgCgst += half;
    elgSgst += exp.gstPaise - half;
  }

  const netIgstPayable = Math.max(0, outIgst - elgIgst);
  const netCgstPayable = Math.max(0, outCgst - elgCgst);
  const netSgstPayable = Math.max(0, outSgst - elgSgst);
  const netCessPayable = Math.max(0, outCess - elgCess);

  return Gstr3bPayloadSchema.parse({
    gstin: workspace.gstin ?? '',
    ret_period,
    sup_details: {
      osup_det: {
        txval: paiseToRupeesNum(outTaxable),
        iamt: paiseToRupeesNum(outIgst),
        camt: paiseToRupeesNum(outCgst),
        samt: paiseToRupeesNum(outSgst),
        csamt: paiseToRupeesNum(outCess),
      },
      osup_nil_exmp: {
        txval: paiseToRupeesNum(outNilExempt),
      },
      isup_rev: {
        txval: paiseToRupeesNum(rcmTaxable),
        iamt: paiseToRupeesNum(rcmIgst),
        camt: paiseToRupeesNum(rcmCgst),
        samt: paiseToRupeesNum(rcmSgst),
        csamt: paiseToRupeesNum(rcmCess),
      },
    },
    inter_sup: {
      unreg_details: Array.from(interUnregByPos.entries()).map(([pos, agg]) => ({
        pos,
        txval: paiseToRupeesNum(agg.txval),
        iamt: paiseToRupeesNum(agg.igst),
      })),
    },
    itc_elg: {
      itc_avl: {
        ty: 'OTH' as const,
        iamt: paiseToRupeesNum(elgIgst),
        camt: paiseToRupeesNum(elgCgst),
        samt: paiseToRupeesNum(elgSgst),
        csamt: paiseToRupeesNum(elgCess),
      },
      itc_inelg: {
        ty: 'RUL' as const,
        iamt: paiseToRupeesNum(inelgIgst),
        camt: paiseToRupeesNum(inelgCgst),
        samt: paiseToRupeesNum(inelgSgst),
        csamt: paiseToRupeesNum(inelgCess),
      },
      itc_net: {
        iamt: paiseToRupeesNum(elgIgst),
        camt: paiseToRupeesNum(elgCgst),
        samt: paiseToRupeesNum(elgSgst),
        csamt: paiseToRupeesNum(elgCess),
      },
    },
    net_tax_payable: {
      iamt: paiseToRupeesNum(netIgstPayable),
      camt: paiseToRupeesNum(netCgstPayable),
      samt: paiseToRupeesNum(netSgstPayable),
      csamt: paiseToRupeesNum(netCessPayable),
      total_payable: paiseToRupeesNum(
        netIgstPayable + netCgstPayable + netSgstPayable + netCessPayable,
      ),
    },
  });
}

/* ─────────────────────────── NIC e-Invoice Bulk JSON v1.1 ─────────────────────────── */

export const NicEInvoiceSchema = z.object({
  Version: z.literal('1.1'),
  TranDtls: z.object({
    TaxSch: z.literal('GST'),
    SupTyp: z.literal('B2B'),
    RegRev: z.enum(['Y', 'N']),
  }),
  DocDtls: z.object({
    Typ: z.enum(['INV', 'CRN', 'DBN']),
    No: z.string().min(1).max(16),
    Dt: z.string().regex(/^[0-9]{2}\/[0-9]{2}\/[0-9]{4}$/),
  }),
  SellerDtls: z.object({
    Gstin: z.string().length(15),
    LglNm: z.string().min(1),
    TrdNm: z.string().min(1),
    Addr1: z.string().min(1),
    Loc: z.string().min(1),
    Pin: z.number().int().min(100000).max(999999),
    Stcd: z.string().length(2),
  }),
  BuyerDtls: z.object({
    Gstin: z.string().length(15),
    LglNm: z.string().min(1),
    Pos: z.string().length(2),
    Addr1: z.string().min(1),
    Loc: z.string().min(1),
    Pin: z.number().int().min(100000).max(999999),
    Stcd: z.string().length(2),
  }),
  ItemList: z
    .array(
      z.object({
        SlNo: z.string(),
        PrdDesc: z.string().min(1),
        IsServc: z.enum(['Y', 'N']),
        HsnCd: z.string().regex(/^[0-9]{4,8}$/),
        Qty: z.number().positive(),
        Unit: z.string().min(2),
        UnitPrice: z.number().nonnegative(),
        TotAmt: z.number().nonnegative(),
        Discount: z.number().nonnegative(),
        AssAmt: z.number().nonnegative(),
        GstRt: z.number().nonnegative(),
        IgstAmt: z.number().nonnegative(),
        CgstAmt: z.number().nonnegative(),
        SgstAmt: z.number().nonnegative(),
        CesAmt: z.number().nonnegative(),
        TotItemVal: z.number().nonnegative(),
      }),
    )
    .min(1),
  ValDtls: z.object({
    AssVal: z.number().nonnegative(),
    CgstVal: z.number().nonnegative(),
    SgstVal: z.number().nonnegative(),
    IgstVal: z.number().nonnegative(),
    CesVal: z.number().nonnegative(),
    Discount: z.number().nonnegative(),
    RndOffAmt: z.number(),
    TotInvVal: z.number().nonnegative(),
  }),
});
export type NicEInvoicePayload = z.infer<typeof NicEInvoiceSchema>;

export interface GstPeriodReport {
  year: number;
  month: number;
  returnPeriod: string;
  issues: GstValidationIssue[];
  gstr1: Gstr1Payload;
  gstr3b: Gstr3bPayload;
  b2bEligibleDocs: SalesDocumentDto[];
}

export function buildNicEInvoiceBulkJson(params: {
  workspace: WorkspaceDto;
  docs: Array<{ doc: SalesDocumentDto; buyerAddress?: string; buyerPin?: string }>;
}): NicEInvoicePayload[] {
  const { workspace, docs } = params;
  if (!workspace.gstin || !validateGstin(workspace.gstin).valid) {
    throw new Error('Seller business must have a valid 15-character GSTIN to export NIC e-Invoice JSON.');
  }
  const sellerPin = Number.parseInt(workspace.pincode || '380001', 10);
  if (Number.isNaN(sellerPin) || sellerPin < 100000 || sellerPin > 999999) {
    throw new Error('Seller business must have a valid 6-digit PIN code in Settings.');
  }

  return docs.map(({ doc, buyerAddress, buyerPin }) => {
    if (!doc.partyGstin || !validateGstin(doc.partyGstin).valid) {
      throw new Error(
        `Document ${doc.docNumber} requires a valid 15-character Buyer GSTIN for NIC e-Invoice export.`,
      );
    }
    const typ =
      doc.docType === 'CREDIT_NOTE'
        ? ('CRN' as const)
        : doc.docType === 'DEBIT_NOTE'
          ? ('DBN' as const)
          : ('INV' as const);

    const parsedBuyerPin = Number.parseInt((buyerPin ?? '').replace(/\D/g, '').slice(0, 6) || String(sellerPin), 10);
    const safeBuyerPin =
      !Number.isNaN(parsedBuyerPin) && parsedBuyerPin >= 100000 && parsedBuyerPin <= 999999
        ? parsedBuyerPin
        : sellerPin;

    const itemList = doc.lines.map((l, idx) => {
      if (!/^[0-9]{4,8}$/.test(l.hsnSac || '')) {
        throw new Error(
          `Document ${doc.docNumber} line "${l.description}" is missing a valid 4–8 digit HSN/SAC code.`,
        );
      }
      const isServc = l.hsnSac.startsWith('99') ? ('Y' as const) : ('N' as const);
      const totAmtPaise = l.taxableValuePaise + l.discountPaise;
      return {
        SlNo: String(idx + 1),
        PrdDesc: l.description.slice(0, 300),
        IsServc: isServc,
        HsnCd: l.hsnSac,
        Qty: milliToQtyNum(l.qtyMilli),
        Unit: UNIT_TO_NIC[l.unit] ?? 'OTH',
        UnitPrice: paiseToRupeesNum(l.unitPricePaise),
        TotAmt: paiseToRupeesNum(totAmtPaise),
        Discount: paiseToRupeesNum(l.discountPaise),
        AssAmt: paiseToRupeesNum(l.taxableValuePaise),
        GstRt: bpsToPercentNum(l.gstRateBps),
        IgstAmt: paiseToRupeesNum(l.igstPaise),
        CgstAmt: paiseToRupeesNum(l.cgstPaise),
        SgstAmt: paiseToRupeesNum(l.sgstPaise),
        CesAmt: paiseToRupeesNum(l.cessPaise),
        TotItemVal: paiseToRupeesNum(l.lineTotalPaise),
      };
    });

    return NicEInvoiceSchema.parse({
      Version: '1.1',
      TranDtls: {
        TaxSch: 'GST',
        SupTyp: 'B2B',
        RegRev: doc.isRcm ? 'Y' : 'N',
      },
      DocDtls: {
        Typ: typ,
        No: doc.docNumber.slice(0, 16),
        Dt: formatNicDate(doc.docDate),
      },
      SellerDtls: {
        Gstin: workspace.gstin!,
        LglNm: workspace.legalName,
        TrdNm: workspace.tradeName,
        Addr1: workspace.addressLine1 || workspace.city || 'India',
        Loc: workspace.city || 'India',
        Pin: sellerPin,
        Stcd: workspace.stateCode,
      },
      BuyerDtls: {
        Gstin: doc.partyGstin,
        LglNm: doc.partyName,
        Pos: doc.placeOfSupplyState,
        Addr1: buyerAddress?.trim() || 'India',
        Loc: buyerAddress?.trim().slice(0, 60) || 'India',
        Pin: safeBuyerPin,
        Stcd: doc.partyGstin.slice(0, 2),
      },
      ItemList: itemList,
      ValDtls: {
        AssVal: paiseToRupeesNum(doc.taxableValuePaise),
        CgstVal: paiseToRupeesNum(doc.cgstPaise),
        SgstVal: paiseToRupeesNum(doc.sgstPaise),
        IgstVal: paiseToRupeesNum(doc.igstPaise),
        CesVal: paiseToRupeesNum(doc.cessPaise),
        Discount: paiseToRupeesNum(doc.discountPaise),
        RndOffAmt: paiseToRupeesNum(doc.roundOffPaise),
        TotInvVal: paiseToRupeesNum(doc.grandTotalPaise),
      },
    });
  });
}
