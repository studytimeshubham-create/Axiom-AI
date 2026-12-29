import { describe, expect, it } from 'vitest';
import {
  buildGstr1Payload,
  buildGstr3bPayload,
  buildNicEInvoiceBulkJson,
  computeGstinChecksum,
  validateGstPeriod,
  type ExpenseDto,
  type PurchaseDocumentDto,
  type SalesDocumentDto,
  type WorkspaceDto,
} from '../src/index';

const sellerGstin = `24AABCU9603R1Z${computeGstinChecksum('24AABCU9603R1Z')}`;
const buyerGujGstin = `24AAACR5055K1Z${computeGstinChecksum('24AAACR5055K1Z')}`;
const buyerMhGstin = `27AAACR5055K1Z${computeGstinChecksum('27AAACR5055K1Z')}`;

const sampleWorkspace: WorkspaceDto = {
  id: 'ws_1',
  legalName: 'Vraj Sales & Services',
  tradeName: 'Vraj Sales & Services',
  taxpayerType: 'REGULAR_GST',
  gstin: sellerGstin,
  stateCode: '24',
  addressLine1: 'Kalol GIDC - 110',
  addressLine2: 'Panchmahal',
  city: 'Vadodara',
  pincode: '390001',
  phone: '9876543210',
  email: 'vraj@example.com',
  upiVpa: 'vraj@upi',
  invoicePrefix: 'INV',
  fyStartMonth: 4,
  logoBlobKey: null,
  updatedAt: Date.now(),
};

function makeSalesDoc(overrides: Partial<SalesDocumentDto>): SalesDocumentDto {
  return {
    id: 'doc_1',
    workspaceId: 'ws_1',
    docType: 'TAX_INVOICE',
    docNumber: 'INV/26-27/0001',
    fyCode: '2026-27',
    docDate: new Date(2026, 11, 15).getTime(),
    partyId: 'p_1',
    partyName: 'Buyer One',
    partyGstin: buyerGujGstin,
    placeOfSupplyState: '24',
    isInterstate: false,
    isRcm: false,
    taxpayerTypeSnapshot: 'REGULAR_GST',
    status: 'PAID',
    sourceDocId: null,
    subtotalPaise: 100_000,
    discountPaise: 0,
    taxableValuePaise: 100_000,
    cgstPaise: 9_000,
    sgstPaise: 9_000,
    igstPaise: 0,
    cessPaise: 0,
    roundOffPaise: 0,
    grandTotalPaise: 118_000,
    amountPaidPaise: 118_000,
    balanceDuePaise: 0,
    irn: null,
    irnAckNo: null,
    irnAckDate: null,
    irnQrString: null,
    notes: '',
    lines: [
      {
        id: 'l_1',
        lineIndex: 0,
        itemId: 'i_1',
        description: 'PVC Pipe',
        hsnSac: '3917',
        qtyMilli: 2_000,
        unit: 'PCS',
        unitPricePaise: 50_000,
        discountType: 'FLAT',
        discountValue: 0,
        discountPaise: 0,
        taxInclusive: false,
        taxableValuePaise: 100_000,
        gstRateBps: 1800,
        cessRateBps: 0,
        cgstPaise: 9_000,
        sgstPaise: 9_000,
        igstPaise: 0,
        cessPaise: 0,
        lineTotalPaise: 118_000,
      },
    ],
    createdAt: Date.now(),
    ...overrides,
  };
}

describe('GST Compliance Serializers (GSTR-1, GSTR-3B, NIC e-Invoice v1.1 & Pre-Flight)', () => {
  it('classifies B2B, B2CL, B2CS, CDNR, HSN summary, and Doc summary accurately in GSTR-1', () => {
    const b2bIntra = makeSalesDoc({ id: 'd1', docNumber: 'INV/26-27/0001' });
    const b2clInter = makeSalesDoc({
      id: 'd2',
      docNumber: 'INV/26-27/0002',
      partyGstin: null,
      placeOfSupplyState: '27',
      isInterstate: true,
      taxableValuePaise: 30_000_000, // ₹3,00,000 (> ₹2.5L -> B2CL)
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 5_400_000,
      grandTotalPaise: 35_400_000,
      lines: [
        {
          ...b2bIntra.lines[0]!,
          id: 'l_2',
          taxableValuePaise: 30_000_000,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 5_400_000,
          lineTotalPaise: 35_400_000,
        },
      ],
    });
    const b2csRetail = makeSalesDoc({
      id: 'd3',
      docNumber: 'INV/26-27/0003',
      partyGstin: null,
      placeOfSupplyState: '24',
      isInterstate: false,
    });
    const cdnr = makeSalesDoc({
      id: 'd4',
      docType: 'CREDIT_NOTE',
      docNumber: 'CN/26-27/0001',
      partyGstin: buyerMhGstin,
      placeOfSupplyState: '27',
      isInterstate: true,
      taxableValuePaise: 50_000,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 9_000,
      grandTotalPaise: 59_000,
      lines: [
        {
          ...b2bIntra.lines[0]!,
          id: 'l_4',
          qtyMilli: 1_000,
          taxableValuePaise: 50_000,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 9_000,
          lineTotalPaise: 59_000,
        },
      ],
    });

    const gstr1 = buildGstr1Payload({
      workspace: sampleWorkspace,
      year: 2026,
      month: 12,
      salesDocs: [b2bIntra, b2clInter, b2csRetail, cdnr],
    });

    expect(gstr1.fp).toBe('122026');
    expect(gstr1.b2b).toHaveLength(1);
    expect(gstr1.b2b[0]!.ctin).toBe(buyerGujGstin);
    expect(gstr1.b2cl).toHaveLength(1);
    expect(gstr1.b2cl[0]!.pos).toBe('27');
    expect(gstr1.b2cs).toHaveLength(1);
    expect(gstr1.b2cs[0]!.txval).toBe(1000);
    expect(gstr1.cdnr).toHaveLength(1);
    expect(gstr1.cdnr[0]!.nt[0]!.ntty).toBe('C');
    expect(gstr1.hsn.data).toHaveLength(1);
    expect(gstr1.doc_issue.doc_det.length).toBeGreaterThanOrEqual(2);
  });

  it('computes GSTR-3B Table 3.1, 3.2, Table 4 Eligible & Ineligible ITC, and Net Tax Payable', () => {
    const sale = makeSalesDoc({});
    const purchase: PurchaseDocumentDto = {
      id: 'pb_1',
      workspaceId: 'ws_1',
      docType: 'PURCHASE_BILL',
      docNumber: 'PB/26-27/0001',
      supplierBillNo: 'SUP-1',
      expectedDeliveryDate: null,
      fyCode: '2026-27',
      docDate: new Date(2026, 11, 16).getTime(),
      partyId: 'sup_1',
      partyName: 'Patel Traders',
      partyGstin: buyerGujGstin,
      placeOfSupplyState: '24',
      isInterstate: false,
      taxpayerTypeSnapshot: 'REGULAR_GST',
      status: 'POSTED',
      sourceDocId: null,
      itcEligibility: 'ELIGIBLE',
      subtotalPaise: 50_000,
      discountPaise: 0,
      taxableValuePaise: 50_000,
      cgstPaise: 4_500,
      sgstPaise: 4_500,
      igstPaise: 0,
      cessPaise: 0,
      roundOffPaise: 0,
      grandTotalPaise: 59_000,
      amountPaidPaise: 0,
      balanceDuePaise: 59_000,
      notes: '',
      lines: [],
      createdAt: Date.now(),
    };
    const expense: ExpenseDto = {
      id: 'exp_1',
      workspaceId: 'ws_1',
      category: 'TRANSPORT',
      vendorName: 'Courier',
      expenseDate: new Date(2026, 11, 18).getTime(),
      amountPaise: 10_000,
      gstPaise: 1_000, // ₹5 CGST + ₹5 SGST
      totalPaise: 11_000,
      itcEligible: true,
      paymentMode: 'UPI',
      referenceNo: '',
      receiptBlobKey: null,
      notes: '',
      status: 'POSTED',
      createdAt: Date.now(),
    };

    const gstr3b = buildGstr3bPayload({
      workspace: sampleWorkspace,
      year: 2026,
      month: 12,
      salesDocs: [sale],
      purchaseDocs: [purchase],
      expenses: [expense],
    });

    expect(gstr3b.sup_details.osup_det.txval).toBe(1000);
    expect(gstr3b.sup_details.osup_det.camt).toBe(90);
    expect(gstr3b.itc_elg.itc_net.camt).toBe(50); // ₹45 + ₹5
    expect(gstr3b.itc_elg.itc_net.samt).toBe(50);
    expect(gstr3b.net_tax_payable.camt).toBe(40); // ₹90 - ₹50
    expect(gstr3b.net_tax_payable.samt).toBe(40);
    expect(gstr3b.net_tax_payable.total_payable).toBe(80);
  });

  it('generates valid NIC e-Invoice Bulk JSON v1.1 and catches missing HSN + duplicate doc numbers in pre-flight', () => {
    const validDoc = makeSalesDoc({});
    const bulk = buildNicEInvoiceBulkJson({
      workspace: sampleWorkspace,
      docs: [{ doc: validDoc, buyerAddress: 'CG Road, Ahmedabad', buyerPin: '380009' }],
    });
    expect(bulk).toHaveLength(1);
    expect(bulk[0]!.Version).toBe('1.1');
    expect(bulk[0]!.DocDtls.Typ).toBe('INV');
    expect(bulk[0]!.ValDtls.TotInvVal).toBe(1180);

    // Pre-flight catches missing HSN + duplicate doc number
    const dupBadDoc = makeSalesDoc({
      id: 'd_bad',
      docNumber: 'INV/26-27/0001',
      lines: [{ ...validDoc.lines[0]!, hsnSac: '' }],
    });
    const issues = validateGstPeriod({
      workspace: sampleWorkspace,
      salesDocs: [validDoc, dupBadDoc],
    });
    expect(issues.some((i) => i.code === 'DUPLICATE_DOC_NUMBER')).toBe(true);
    expect(issues.some((i) => i.code === 'MISSING_HSN')).toBe(true);
  });
});
