import { calculateDocumentTax, computeGstinChecksum, type ItemUnit } from '@axiom/shared';
import type { DatabaseContext } from './database';
import type { BlobStorageAdapter } from '../storage/blobStore';
import {
  createSalesDocument,
  settleInvoicePayment,
  voidSalesDocument,
} from '../domain/billingService';
import { attachManualIrn } from '../domain/gstComplianceService';
import { createItem, listItems } from '../domain/inventoryService';
import { createParty, listParties, recordPayment, voidPayment } from '../domain/khataService';
import {
  createPurchaseBill,
  createPurchaseOrder,
  settlePurchasePayment,
  voidPurchaseBill,
} from '../domain/purchaseService';
import { createExpense } from '../domain/reportsService';
import { getActiveWorkspace, saveWorkspace } from '../domain/workspaceService';

function validGstin(prefix14: string): string {
  return `${prefix14}${computeGstinChecksum(prefix14)}`;
}

function daysAgo(days: number, hour = 11, minute = 30): number {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}

export interface DemoSeedSummary {
  workspaceName: string;
  itemsCreated: number;
  partiesCreated: number;
  purchaseOrdersCreated: number;
  purchaseBillsCreated: number;
  salesDocumentsCreated: number;
  paymentsCreated: number;
  expensesCreated: number;
  skippedReason?: string;
}

/**
 * Seeds ~62 days (2 full months) of realistic Indian MSME Kirana & Wholesale transactions
 * through the real domain services so every double-entry journal, GST split, ITC entry,
 * Khata balance, stock movement, and sync outbox record is 100% consistent.
 */
export function seedTwoMonthsDemoData(
  dbCtx: DatabaseContext,
  blobStore: BlobStorageAdapter,
  options: { force?: boolean } = {},
): DemoSeedSummary {
  let ws = getActiveWorkspace(dbCtx);
  if (!ws) {
    ws = saveWorkspace(dbCtx, {
      tradeName: 'Vraj Sales & Services',
      legalName: 'Vraj Sales & Services',
      taxpayerType: 'REGULAR_GST',
      gstin: validGstin('24AABCU9603R1Z'),
      stateCode: '24',
      addressLine1: 'Kalol GIDC - 110',
      addressLine2: 'Panchmahal',
      city: 'Vadodara',
      pincode: '390001',
      phone: '+91 6352878872',
      email: 'studytime.shubham@gmail.com',
      upiVpa: '6352878872@fam',
      invoicePrefix: 'INV',
      fyStartMonth: 4,
    });
  }

  const existingItems = listItems(dbCtx, {});
  const existingParties = listParties(dbCtx, {});
  if (!options.force && (existingItems.length > 0 || existingParties.length > 0)) {
    return {
      workspaceName: ws.tradeName,
      itemsCreated: 0,
      partiesCreated: 0,
      purchaseOrdersCreated: 0,
      purchaseBillsCreated: 0,
      salesDocumentsCreated: 0,
      paymentsCreated: 0,
      expensesCreated: 0,
      skippedReason: `Workspace "${ws.tradeName}" already has ${existingItems.length} items and ${existingParties.length} parties. Pass --force to append anyway.`,
    };
  }

  /* ── 1. Seed 16 Realistic Indian Inventory SKUs (mixed GST slabs + Hindi/Gujarati labels) ── */
  const itemSpecs: Array<{
    key: string;
    name: string;
    sku: string;
    hsnSac: string;
    unit: ItemUnit;
    salePricePaise: number;
    purchasePricePaise: number;
    gstRateBps: number;
    cessRateBps?: number;
    openingStockMilli: number;
    lowStockThresholdMilli: number;
  }> = [
    {
      key: 'rice',
      name: 'Basmati Rice 5kg (बासमती चावल)',
      sku: 'GRO-RICE-5K',
      hsnSac: '1006',
      unit: 'PKT',
      salePricePaise: 54000,
      purchasePricePaise: 45500,
      gstRateBps: 500,
      openingStockMilli: 45_000,
      lowStockThresholdMilli: 12_000,
    },
    {
      key: 'oil',
      name: 'Fortune Sunlite Oil 1L',
      sku: 'GRO-OIL-1L',
      hsnSac: '1507',
      unit: 'LTR',
      salePricePaise: 14800,
      purchasePricePaise: 12900,
      gstRateBps: 500,
      openingStockMilli: 80_000,
      lowStockThresholdMilli: 20_000,
    },
    {
      key: 'atta',
      name: 'Aashirvaad Atta 10kg (આશીર્વાદ લોટ)',
      sku: 'GRO-ATTA-10K',
      hsnSac: '1101',
      unit: 'PKT',
      salePricePaise: 43500,
      purchasePricePaise: 37500,
      gstRateBps: 500,
      openingStockMilli: 36_000,
      lowStockThresholdMilli: 10_000,
    },
    {
      key: 'dal',
      name: 'Toor Dal Unbranded 1kg (तूर दाल)',
      sku: 'GRO-DAL-1K',
      hsnSac: '0713',
      unit: 'KG',
      salePricePaise: 16500,
      purchasePricePaise: 13800,
      gstRateBps: 0, // Exempt unbranded pulses
      openingStockMilli: 60_000,
      lowStockThresholdMilli: 15_000,
    },
    {
      key: 'ghee',
      name: 'Amul Pure Ghee 1L (અમૂલ ઘી)',
      sku: 'DRY-GHEE-1L',
      hsnSac: '0405',
      unit: 'LTR',
      salePricePaise: 62500,
      purchasePricePaise: 54500,
      gstRateBps: 1200,
      openingStockMilli: 28_000,
      lowStockThresholdMilli: 8_000,
    },
    {
      key: 'tea',
      name: 'Tata Tea Gold 500g',
      sku: 'BEV-TEA-500',
      hsnSac: '0902',
      unit: 'PKT',
      salePricePaise: 29500,
      purchasePricePaise: 24800,
      gstRateBps: 500,
      openingStockMilli: 50_000,
      lowStockThresholdMilli: 12_000,
    },
    {
      key: 'parle',
      name: 'Parle-G Family Carton (24 Pkt)',
      sku: 'SNK-PARLE-BX',
      hsnSac: '1905',
      unit: 'BOX',
      salePricePaise: 32000,
      purchasePricePaise: 26500,
      gstRateBps: 1800,
      openingStockMilli: 30_000,
      lowStockThresholdMilli: 8_000,
    },
    {
      key: 'colgate',
      name: 'Colgate Dental Cream 200g',
      sku: 'FMC-COL-200',
      hsnSac: '3306',
      unit: 'PCS',
      salePricePaise: 12200,
      purchasePricePaise: 9600,
      gstRateBps: 1800,
      openingStockMilli: 75_000,
      lowStockThresholdMilli: 20_000,
    },
    {
      key: 'surf',
      name: 'Surf Excel Matic 2kg',
      sku: 'FMC-SURF-2K',
      hsnSac: '3402',
      unit: 'PKT',
      salePricePaise: 46000,
      purchasePricePaise: 38200,
      gstRateBps: 1800,
      openingStockMilli: 35_000,
      lowStockThresholdMilli: 10_000,
    },
    {
      key: 'bhujia',
      name: 'Haldiram Aloo Bhujia 400g',
      sku: 'SNK-BHUJ-400',
      hsnSac: '2106',
      unit: 'PKT',
      salePricePaise: 11500,
      purchasePricePaise: 9100,
      gstRateBps: 1200,
      openingStockMilli: 55_000,
      lowStockThresholdMilli: 12_000,
    },
    {
      key: 'coffee',
      name: 'Nescafe Classic Jar 100g',
      sku: 'BEV-NES-100',
      hsnSac: '2101',
      unit: 'PCS',
      salePricePaise: 34000,
      purchasePricePaise: 27800,
      gstRateBps: 1800,
      openingStockMilli: 22_000,
      lowStockThresholdMilli: 6_000,
    },
    {
      key: 'led',
      name: 'Crompton LED Bulb 9W Cool Day',
      sku: 'ELC-LED-9W',
      hsnSac: '8539',
      unit: 'PCS',
      salePricePaise: 11000,
      purchasePricePaise: 7800,
      gstRateBps: 1200,
      openingStockMilli: 14_000, // Will dip below low-stock threshold after sales!
      lowStockThresholdMilli: 12_000,
    },
    {
      key: 'ext',
      name: 'Havells 4-Way Extension Board',
      sku: 'ELC-EXT-4W',
      hsnSac: '8536',
      unit: 'PCS',
      salePricePaise: 48500,
      purchasePricePaise: 36000,
      gstRateBps: 1800,
      openingStockMilli: 9_000, // Low stock alert item
      lowStockThresholdMilli: 10_000,
    },
    {
      key: 'cola',
      name: 'Coca-Cola 2L Crate (9 Bottles)',
      sku: 'BEV-COLA-CR',
      hsnSac: '2202',
      unit: 'BOX',
      salePricePaise: 72000,
      purchasePricePaise: 59000,
      gstRateBps: 2800,
      cessRateBps: 1200, // 28% GST + 12% Compensation Cess
      openingStockMilli: 24_000,
      lowStockThresholdMilli: 6_000,
    },
    {
      key: 'carton',
      name: 'Corrugated Dispatch Cartons (5-Ply)',
      sku: 'PKG-CTN-5P',
      hsnSac: '4819',
      unit: 'PCS',
      salePricePaise: 4500,
      purchasePricePaise: 3100,
      gstRateBps: 1800,
      openingStockMilli: 25_000, // Will drop below threshold
      lowStockThresholdMilli: 30_000,
    },
    {
      key: 'service',
      name: 'Annual Maintenance & Setup Service',
      sku: 'SRV-AMC-01',
      hsnSac: '998719',
      unit: 'PCS',
      salePricePaise: 250000, // ₹2,500
      purchasePricePaise: 0,
      gstRateBps: 1800,
      openingStockMilli: 50_000,
      lowStockThresholdMilli: 0,
    },
  ];

  const items = new Map<string, ReturnType<typeof createItem>>();
  for (const spec of itemSpecs) {
    items.set(
      spec.key,
      createItem(dbCtx, {
        name: spec.name,
        sku: spec.sku,
        hsnSac: spec.hsnSac,
        unit: spec.unit,
        salePricePaise: spec.salePricePaise,
        purchasePricePaise: spec.purchasePricePaise,
        gstRateBps: spec.gstRateBps,
        cessRateBps: spec.cessRateBps ?? 0,
        taxInclusive: false,
        openingStockMilli: spec.openingStockMilli,
        lowStockThresholdMilli: spec.lowStockThresholdMilli,
      }),
    );
  }

  /* ── 2. Seed 12 Realistic Customers & Suppliers (B2B Intrastate, B2B Interstate, Retail Khata) ── */
  const parties = {
    krishna: createParty(dbCtx, {
      name: 'Shree Krishna Traders (શ્રી કૃષ્ણ ટ્રેડર્સ)',
      partyType: 'CUSTOMER',
      phone: '9825011223',
      gstin: validGstin('24AAACS1429B1Z'),
      stateCode: '24',
      billingAddress: 'GIDC Makarpura, Vadodara, Gujarat 390010',
      openingBalancePaise: 1_250_000, // ₹12,500 opening receivable
      creditLimitPaise: 15_000_000,
      notes: 'Regular B2B wholesale buyer in Vadodara',
    }),
    patelProv: createParty(dbCtx, {
      name: 'Patel Provision Store',
      partyType: 'CUSTOMER',
      phone: '9898123456',
      gstin: validGstin('24AABCP4412K1Z'),
      stateCode: '24',
      billingAddress: 'Station Road, Kalol, Panchmahal 389330',
      openingBalancePaise: 0,
      creditLimitPaise: 10_000_000,
      notes: 'Monthly settlement on 5th',
    }),
    navkar: createParty(dbCtx, {
      name: 'Navkar Enterprises Vadodara',
      partyType: 'CUSTOMER',
      phone: '9724088990',
      gstin: validGstin('24AAACN7731M1Z'),
      stateCode: '24',
      billingAddress: 'Alkapuri RC Dutt Road, Vadodara 390007',
      openingBalancePaise: 0,
      creditLimitPaise: 20_000_000,
      notes: 'Requires e-Invoice IRN on B2B bills',
    }),
    mahalaxmi: createParty(dbCtx, {
      name: 'Mahalaxmi Distributors Mumbai',
      partyType: 'CUSTOMER',
      phone: '9820199887',
      gstin: validGstin('27AABCM5521Q1Z'),
      stateCode: '27', // Maharashtra -> IGST!
      billingAddress: 'APMC Market, Vashi, Navi Mumbai 400703',
      openingBalancePaise: 0,
      creditLimitPaise: 25_000_000,
      notes: 'Interstate IGST wholesale buyer',
    }),
    jodhpur: createParty(dbCtx, {
      name: 'Jodhpur Mart & Superstore',
      partyType: 'CUSTOMER',
      phone: '9414055667',
      gstin: validGstin('08AABCJ8842R1Z'),
      stateCode: '08', // Rajasthan -> IGST!
      billingAddress: 'Sardarpura B Road, Jodhpur, Rajasthan 342003',
      openingBalancePaise: 0,
      creditLimitPaise: 15_000_000,
      notes: 'Interstate dispatch via VRL Transport',
    }),
    ramesh: createParty(dbCtx, {
      name: 'Ramesh Patel (रमेश पटेल)',
      partyType: 'CUSTOMER',
      phone: '9909133445',
      stateCode: '24',
      billingAddress: 'Halol Main Bazar, Panchmahal 389350',
      openingBalancePaise: 450_000, // ₹4,500 old udhar (60+ days!)
      creditLimitPaise: 2_500_000, // ₹25,000 limit
      notes: 'Regular retail khata customer',
    }),
    sharmaji: createParty(dbCtx, {
      name: 'Sharmaji General Store (शर्माजी स्टोर)',
      partyType: 'CUSTOMER',
      phone: '9879244556',
      stateCode: '24',
      billingAddress: 'Waghodia Road, Vadodara 390019',
      openingBalancePaise: 0,
      creditLimitPaise: 3_000_000,
      notes: 'Weekly UPI Jama settlement',
    }),
    mehta: createParty(dbCtx, {
      name: 'Mehta Caterers Halol',
      partyType: 'CUSTOMER',
      phone: '9662077881',
      stateCode: '24',
      billingAddress: 'Godhra Highway, Halol 389350',
      openingBalancePaise: 0,
      creditLimitPaise: 5_000_000,
      notes: 'Bulk catering grocery orders',
    }),
    gujAgro: createParty(dbCtx, {
      name: 'Gujarat Agro Wholesale Hub',
      partyType: 'SUPPLIER',
      phone: '9825100400',
      gstin: validGstin('24AAACG3321E1Z'),
      stateCode: '24',
      billingAddress: 'APMC Unjha Road, Ahmedabad 380001',
      openingBalancePaise: -850_000, // ₹8,500 opening payable
      creditLimitPaise: 0,
      notes: 'Primary grain, oil, and atta distributor',
    }),
    suratFmcg: createParty(dbCtx, {
      name: 'Surat FMCG Depot Pvt Ltd',
      partyType: 'SUPPLIER',
      phone: '9825477665',
      gstin: validGstin('24AAACS9912H1Z'),
      stateCode: '24',
      billingAddress: 'Ring Road Textile Market, Surat 395002',
      openingBalancePaise: 0,
      creditLimitPaise: 0,
      notes: 'FMCG & snacks super-stockist',
    }),
    mumbaiSupply: createParty(dbCtx, {
      name: 'Mumbai National Electricals & FMCG',
      partyType: 'SUPPLIER',
      phone: '9820466554',
      gstin: validGstin('27AAACM6610D1Z'),
      stateCode: '27', // Interstate IGST Input ITC!
      billingAddress: 'Lohar Chawl, Mumbai 400002',
      openingBalancePaise: 0,
      creditLimitPaise: 0,
      notes: 'Interstate electricals & beverages supplier',
    }),
    kalolPkg: createParty(dbCtx, {
      name: 'Kalol Local Packaging Works',
      partyType: 'SUPPLIER',
      phone: '9978122334',
      stateCode: '24',
      billingAddress: 'Kalol Industrial Area, Gujarat 389330',
      openingBalancePaise: 0,
      creditLimitPaise: 0,
      notes: 'Local unregistered carton supplier',
    }),
  };

  const makeLine = (
    key: string,
    qty: number,
    opts?: { unitPricePaise?: number; discountType?: 'FLAT' | 'PERCENT'; discountValue?: number },
  ) => {
    const it = items.get(key)!;
    return {
      itemId: it.id,
      description: it.name,
      hsnSac: it.hsnSac,
      qtyMilli: Math.round(qty * 1000),
      unit: it.unit,
      unitPricePaise: opts?.unitPricePaise ?? it.salePricePaise,
      discountType: opts?.discountType ?? ('FLAT' as const),
      discountValue: opts?.discountValue ?? 0,
      gstRateBps: it.gstRateBps,
      cessRateBps: it.cessRateBps,
      taxInclusive: false,
    };
  };

  const makeBuyLine = (key: string, qty: number, sourcePoLineId?: string | null) => {
    const it = items.get(key)!;
    return {
      itemId: it.id,
      description: it.name,
      hsnSac: it.hsnSac,
      qtyMilli: Math.round(qty * 1000),
      unit: it.unit,
      unitPricePaise: it.purchasePricePaise,
      discountType: 'FLAT' as const,
      discountValue: 0,
      gstRateBps: it.gstRateBps,
      cessRateBps: it.cessRateBps,
      taxInclusive: false,
      sourcePoLineId: sourcePoLineId ?? null,
    };
  };

  let poCount = 0;
  let pbCount = 0;
  let salesCount = 0;
  let payCount = 0;
  let expCount = 0;

  /* ── 3. Purchase Orders & Purchase Bills (Nov & Dec — Stock-In + Eligible/Ineligible ITC) ── */
  // PO 1 (58 days ago - early Nov) -> Fully received into Purchase Bill
  const po1 = createPurchaseOrder(dbCtx, {
    docDate: daysAgo(58),
    expectedDeliveryDate: daysAgo(55),
    partyId: parties.gujAgro.id,
    placeOfSupplyState: '24',
    status: 'SENT',
    notes: 'November restock — grains & edible oil',
    lines: [makeBuyLine('rice', 40), makeBuyLine('oil', 60), makeBuyLine('atta', 30)],
  });
  poCount += 1;

  const pb1 = createPurchaseBill(dbCtx, {
    docDate: daysAgo(55),
    partyId: parties.gujAgro.id,
    supplierBillNo: 'GAH/26-27/1104',
    placeOfSupplyState: '24',
    sourcePoId: po1.id,
    itcEligibility: 'ELIGIBLE',
    applyRoundOff: true,
    amountPaidPaise: 2_500_000, // ₹25,000 paid via Bank
    paymentMode: 'BANK',
    paymentReferenceNo: 'NEFT-NOV-1104',
    notes: 'Full receipt against PO-0001',
    lines: [
      makeBuyLine('rice', 40, po1.lines[0]!.id),
      makeBuyLine('oil', 60, po1.lines[1]!.id),
      makeBuyLine('atta', 30, po1.lines[2]!.id),
    ],
  });
  pbCount += 1;

  // PB 2 (50 days ago - Nov, Surat FMCG Eligible ITC)
  const pb2 = createPurchaseBill(dbCtx, {
    docDate: daysAgo(50),
    partyId: parties.suratFmcg.id,
    supplierBillNo: 'SFD/26-27/882',
    placeOfSupplyState: '24',
    itcEligibility: 'ELIGIBLE',
    applyRoundOff: true,
    amountPaidPaise: 1_500_000,
    paymentMode: 'UPI',
    paymentReferenceNo: 'UPI-SFD-882',
    notes: 'November FMCG stock',
    lines: [
      makeBuyLine('parle', 25),
      makeBuyLine('colgate', 60),
      makeBuyLine('surf', 25),
      makeBuyLine('bhujia', 45),
    ],
  });
  pbCount += 1;

  // PB 3 (43 days ago - Nov, Interstate Maharashtra IGST Eligible ITC)
  createPurchaseBill(dbCtx, {
    docDate: daysAgo(43),
    partyId: parties.mumbaiSupply.id,
    supplierBillNo: 'MNE/IGST/2041',
    placeOfSupplyState: '24',
    itcEligibility: 'ELIGIBLE',
    applyRoundOff: true,
    amountPaidPaise: 1_800_000,
    paymentMode: 'BANK',
    paymentReferenceNo: 'RTGS-2041',
    notes: 'Interstate IGST stock purchase (LED, Extensions, Beverages)',
    lines: [makeBuyLine('led', 25), makeBuyLine('ext', 15), makeBuyLine('cola', 20)],
  });
  pbCount += 1;

  // PB 4 (37 days ago - Late Nov, Ineligible Sec 17(5) ITC for GSTR-3B Table 4 testing)
  createPurchaseBill(dbCtx, {
    docDate: daysAgo(37),
    partyId: parties.suratFmcg.id,
    supplierBillNo: 'SFD/26-27/945',
    placeOfSupplyState: '24',
    itcEligibility: 'INELIGIBLE',
    applyRoundOff: true,
    amountPaidPaise: 500_000,
    paymentMode: 'CASH',
    paymentReferenceNo: '',
    notes: 'Festival staff gift hampers — Sec 17(5) Ineligible ITC',
    lines: [makeBuyLine('coffee', 10), makeBuyLine('bhujia', 20)],
  });
  pbCount += 1;

  // PB 5 (32 days ago - Wrong duplicate entry -> Voided to demonstrate clean reversal)
  const pbVoid = createPurchaseBill(dbCtx, {
    docDate: daysAgo(32),
    partyId: parties.kalolPkg.id,
    supplierBillNo: 'KPW/99',
    placeOfSupplyState: '24',
    itcEligibility: 'NA',
    applyRoundOff: true,
    amountPaidPaise: 0,
    paymentMode: 'CASH',
    paymentReferenceNo: '',
    notes: 'Entered twice by mistake',
    lines: [makeBuyLine('carton', 40)],
  });
  voidPurchaseBill(dbCtx, { documentId: pbVoid.id, reason: 'Duplicate supplier bill entry' });
  pbCount += 1;

  // PO 2 (22 days ago - Early Dec) -> PARTIALLY RECEIVED (so user can test converting remaining qty!)
  const po2 = createPurchaseOrder(dbCtx, {
    docDate: daysAgo(22),
    expectedDeliveryDate: daysAgo(18),
    partyId: parties.gujAgro.id,
    placeOfSupplyState: '24',
    status: 'SENT',
    notes: 'December bulk procurement — partial shipment received',
    lines: [makeBuyLine('rice', 50), makeBuyLine('ghee', 24), makeBuyLine('tea', 40)],
  });
  poCount += 1;

  createPurchaseBill(dbCtx, {
    docDate: daysAgo(19),
    partyId: parties.gujAgro.id,
    supplierBillNo: 'GAH/26-27/1290',
    placeOfSupplyState: '24',
    sourcePoId: po2.id,
    itcEligibility: 'ELIGIBLE',
    applyRoundOff: true,
    amountPaidPaise: 2_000_000,
    paymentMode: 'BANK',
    paymentReferenceNo: 'NEFT-DEC-1290',
    notes: 'Partial receipt (30 rice, 16 ghee, 40 tea) — balance pending',
    lines: [
      makeBuyLine('rice', 30, po2.lines[0]!.id),
      makeBuyLine('ghee', 16, po2.lines[1]!.id),
      makeBuyLine('tea', 40, po2.lines[2]!.id),
    ],
  });
  pbCount += 1;

  // PB 7 (14 days ago - Dec, Surat FMCG)
  createPurchaseBill(dbCtx, {
    docDate: daysAgo(14),
    partyId: parties.suratFmcg.id,
    supplierBillNo: 'SFD/26-27/1108',
    placeOfSupplyState: '24',
    itcEligibility: 'ELIGIBLE',
    applyRoundOff: true,
    amountPaidPaise: 1_000_000,
    paymentMode: 'BANK',
    paymentReferenceNo: 'IMPS-1108',
    notes: 'December FMCG replenishment',
    lines: [makeBuyLine('parle', 20), makeBuyLine('surf', 20), makeBuyLine('coffee', 15)],
  });
  pbCount += 1;

  // PB 8 (9 days ago - Dec, Interstate Mumbai IGST)
  createPurchaseBill(dbCtx, {
    docDate: daysAgo(9),
    partyId: parties.mumbaiSupply.id,
    supplierBillNo: 'MNE/IGST/2189',
    placeOfSupplyState: '24',
    itcEligibility: 'ELIGIBLE',
    applyRoundOff: true,
    amountPaidPaise: 0, // Unpaid supplier payable
    paymentMode: 'BANK',
    paymentReferenceNo: '',
    notes: 'New Year beverage crate shipment (30 days credit)',
    lines: [makeBuyLine('cola', 15)],
  });
  pbCount += 1;

  // PB 9 (5 days ago - Dec, Unregistered local supplier)
  createPurchaseBill(dbCtx, {
    docDate: daysAgo(5),
    partyId: parties.kalolPkg.id,
    supplierBillNo: 'KPW/142',
    placeOfSupplyState: '24',
    itcEligibility: 'NA',
    applyRoundOff: true,
    amountPaidPaise: 155_000,
    paymentMode: 'CASH',
    paymentReferenceNo: '',
    notes: 'Packaging cartons cash purchase',
    lines: [makeBuyLine('carton', 50)],
  });
  pbCount += 1;

  // PO 3 (3 days ago - Open SENT PO) & PO 4 (1 day ago - DRAFT PO)
  createPurchaseOrder(dbCtx, {
    docDate: daysAgo(3),
    expectedDeliveryDate: daysAgo(-4),
    partyId: parties.mumbaiSupply.id,
    placeOfSupplyState: '24',
    status: 'SENT',
    notes: 'Urgent restock for Crompton LED & Havells Extension Boards',
    lines: [makeBuyLine('led', 50), makeBuyLine('ext', 25)],
  });
  poCount += 1;

  createPurchaseOrder(dbCtx, {
    docDate: daysAgo(1),
    expectedDeliveryDate: daysAgo(-7),
    partyId: parties.suratFmcg.id,
    placeOfSupplyState: '24',
    status: 'DRAFT',
    notes: 'Draft January order — pending owner review',
    lines: [makeBuyLine('colgate', 40), makeBuyLine('bhujia', 30)],
  });
  poCount += 1;

  // Settle part of PB1 & PB2 later in November
  settlePurchasePayment(dbCtx, {
    documentId: pb1.id,
    amountPaise: 1_000_000,
    mode: 'BANK',
    paymentDate: daysAgo(45),
    referenceNo: 'NEFT-GAH-BAL1',
    notes: 'Second tranche for GAH/1104',
  });
  payCount += 1;

  settlePurchasePayment(dbCtx, {
    documentId: pb2.id,
    amountPaise: 500_000,
    mode: 'UPI',
    paymentDate: daysAgo(38),
    referenceNo: 'UPI-SFD-BAL',
    notes: 'Partial settlement for SFD/882',
  });
  payCount += 1;

  /* ── 4. Sales Invoices, Credit Notes, Estimates & Voids Across 2 Full Months ── */
  const postSale = (spec: {
    daysBack: number;
    hour?: number;
    partyId?: string | null;
    walkInName?: string;
    pos: string;
    isRcm?: boolean;
    paidPaise?: number;
    fullPaid?: boolean;
    mode?: 'CASH' | 'UPI' | 'BANK' | 'CHEQUE';
    refNo?: string;
    notes?: string;
    lines: ReturnType<typeof makeLine>[];
  }) => {
    let amountPaidPaise = spec.paidPaise ?? 0;
    if (spec.fullPaid) {
      const calc = calculateDocumentTax({
        docType: 'TAX_INVOICE',
        taxpayerType: ws.taxpayerType,
        businessStateCode: ws.stateCode,
        placeOfSupplyStateCode: spec.pos,
        isRcm: spec.isRcm ?? false,
        applyRoundOff: true,
        lines: spec.lines,
      });
      amountPaidPaise = calc.grandTotalPaise;
    }
    const doc = createSalesDocument(dbCtx, {
      docType: 'TAX_INVOICE',
      docDate: daysAgo(spec.daysBack, spec.hour ?? 12, 15),
      partyId: spec.partyId ?? null,
      walkInPartyName: spec.walkInName,
      placeOfSupplyState: spec.pos,
      isRcm: spec.isRcm ?? false,
      applyRoundOff: true,
      amountPaidPaise,
      paymentMode: spec.mode ?? 'UPI',
      paymentReferenceNo: spec.refNo ?? '',
      notes: spec.notes ?? '',
      lines: spec.lines,
    });
    salesCount += 1;
    return doc;
  };

  // --- Late Oct / Early Nov (50–61 days ago -> populates 31-60 / 60+ ageing & Nov GSTR-1) ---
  const invNov1 = postSale({
    daysBack: 61,
    partyId: parties.ramesh.id,
    pos: '24',
    paidPaise: 150_000, // Partial paid -> leaves balance in 60+ days ageing!
    mode: 'CASH',
    notes: 'Diwali grocery order (Udhar balance)',
    lines: [makeLine('rice', 6), makeLine('oil', 10), makeLine('ghee', 4)],
  });

  const invNov2 = postSale({
    daysBack: 56,
    partyId: parties.krishna.id,
    pos: '24',
    paidPaise: 1_500_000,
    mode: 'BANK',
    refNo: 'NEFT-SKT-01',
    notes: 'Wholesale B2B intrastate order',
    lines: [makeLine('rice', 15), makeLine('atta', 12), makeLine('tea', 18), makeLine('dal', 20)],
  });

  postSale({
    daysBack: 52,
    partyId: parties.mahalaxmi.id,
    pos: '27', // Interstate IGST!
    paidPaise: 2_000_000,
    mode: 'BANK',
    refNo: 'RTGS-MUM-52',
    notes: 'Interstate IGST dispatch to Vashi APMC',
    lines: [
      makeLine('parle', 14),
      makeLine('surf', 12),
      makeLine('cola', 10),
      makeLine('bhujia', 20),
    ],
  });

  postSale({
    daysBack: 48,
    partyId: parties.sharmaji.id,
    pos: '24',
    paidPaise: 200_000,
    mode: 'UPI',
    refNo: 'UPI-SHARMA-48',
    notes: 'Weekly kirana replenishment',
    lines: [makeLine('oil', 12), makeLine('colgate', 18), makeLine('tea', 10)],
  });

  const invNovNavkar = postSale({
    daysBack: 44,
    partyId: parties.navkar.id,
    pos: '24',
    paidPaise: 1_200_000,
    mode: 'BANK',
    refNo: 'IMPS-NAV-44',
    notes: 'Office pantry & electrical supply (e-Invoice generated on NIC)',
    lines: [
      makeLine('coffee', 8),
      makeLine('led', 10),
      makeLine('ext', 6),
      makeLine('service', 2),
    ],
  });

  // Attach sample Manual IRN to Navkar's B2B invoice so IRN PDF block can be previewed immediately!
  attachManualIrn(dbCtx, {
    documentId: invNovNavkar.id,
    irn: 'a4f9c2e81b7d3056e912a8c4f1b0e7293c6d8a5b1e4f209c7d8a3b5e6f1c2d4a',
    irnAckNo: '112614908765432',
    irnAckDate: '2026-11-15 14:22:10',
    irnQrString: `eyJhbGciOiJSUzI1NiJ9.AXIOM-DEMO-NIC-SIGNED-QR-${invNovNavkar.docNumber}`,
  });

  postSale({
    daysBack: 41,
    walkInName: 'Walk-in Cash Customer (Kalol)',
    pos: '24',
    fullPaid: true,
    mode: 'CASH',
    notes: 'Counter B2CS retail cash bill',
    lines: [makeLine('rice', 2), makeLine('ghee', 2), makeLine('dal', 5), makeLine('bhujia', 4)],
  });

  postSale({
    daysBack: 38,
    partyId: parties.patelProv.id,
    pos: '24',
    paidPaise: 0, // Full credit -> sits in 31-60 ageing bucket!
    mode: 'BANK',
    notes: '30-day credit B2B bill',
    lines: [makeLine('atta', 10), makeLine('oil', 15), makeLine('surf', 8)],
  });

  postSale({
    daysBack: 35,
    partyId: parties.jodhpur.id,
    pos: '08', // Rajasthan IGST!
    paidPaise: 1_400_000,
    mode: 'BANK',
    refNo: 'NEFT-JDP-35',
    notes: 'Interstate IGST order (Rajasthan)',
    lines: [makeLine('ghee', 10), makeLine('tea', 15), makeLine('coffee', 6), makeLine('carton', 20)],
  });

  // Credit Note 1 (Nov return from Shree Krishna Traders -> GSTR-1 CDNR)
  createSalesDocument(dbCtx, {
    docType: 'CREDIT_NOTE',
    docDate: daysAgo(34),
    partyId: parties.krishna.id,
    placeOfSupplyState: '24',
    sourceDocId: invNov2.id,
    isRcm: false,
    applyRoundOff: true,
    amountPaidPaise: 0,
    paymentMode: 'CASH',
    paymentReferenceNo: '',
    notes: '2 damaged atta packets returned against ' + invNov2.docNumber,
    lines: [makeLine('atta', 2)],
  });
  salesCount += 1;

  postSale({
    daysBack: 31,
    partyId: parties.mehta.id,
    pos: '24',
    paidPaise: 800_000,
    mode: 'UPI',
    refNo: 'UPI-MEHTA-31',
    notes: 'Wedding catering bulk grocery supply',
    lines: [makeLine('rice', 12), makeLine('oil', 20), makeLine('dal', 15), makeLine('ghee', 5)],
  });

  // --- December 2026 (1–28 days ago -> Current Month GSTR-1, GSTR-3B, 0-30 ageing & P&L) ---
  const invDec1 = postSale({
    daysBack: 27,
    partyId: parties.krishna.id,
    pos: '24',
    paidPaise: 1_000_000,
    mode: 'BANK',
    refNo: 'NEFT-SKT-DEC1',
    notes: 'December Week 1 wholesale order',
    lines: [
      makeLine('rice', 14),
      makeLine('oil', 18),
      makeLine('parle', 10, { discountType: 'PERCENT', discountValue: 500 }), // 5% discount
    ],
  });

  postSale({
    daysBack: 24,
    partyId: parties.ramesh.id,
    pos: '24',
    paidPaise: 300_000,
    mode: 'UPI',
    refNo: 'UPI-RAM-24',
    notes: 'Monthly household & shop stock',
    lines: [makeLine('atta', 5), makeLine('tea', 6), makeLine('colgate', 10), makeLine('surf', 4)],
  });

  postSale({
    daysBack: 21,
    partyId: parties.mahalaxmi.id,
    pos: '27', // IGST
    paidPaise: 1_800_000,
    mode: 'BANK',
    refNo: 'RTGS-MUM-21',
    notes: 'Interstate IGST December shipment',
    lines: [makeLine('cola', 12), makeLine('parle', 12), makeLine('bhujia', 18), makeLine('carton', 25)],
  });

  // Voided Invoice in Dec (demonstrates reversal entry & VOIDED badge)
  const invDecVoid = postSale({
    daysBack: 19,
    partyId: parties.patelProv.id,
    pos: '24',
    paidPaise: 0,
    notes: 'Wrong party selected — voided',
    lines: [makeLine('tea', 5), makeLine('coffee', 3)],
  });
  voidSalesDocument(dbCtx, {
    documentId: invDecVoid.id,
    reason: 'Wrong customer selected; re-billed under Navkar Enterprises',
  });

  const invDecNavkar = postSale({
    daysBack: 18,
    partyId: parties.navkar.id,
    pos: '24',
    paidPaise: 0, // Unpaid B2B receivable
    notes: 'Annual AMC + LED replacement batch',
    lines: [makeLine('led', 12), makeLine('ext', 8), makeLine('service', 3)],
  });

  postSale({
    daysBack: 15,
    partyId: parties.sharmaji.id,
    pos: '24',
    paidPaise: 500_000,
    mode: 'UPI',
    refNo: 'UPI-SHARMA-15',
    notes: 'Mid-month kirana stock',
    lines: [makeLine('rice', 8), makeLine('dal', 12), makeLine('colgate', 15), makeLine('bhujia', 12)],
  });

  postSale({
    daysBack: 12,
    partyId: parties.patelProv.id,
    pos: '24',
    paidPaise: 900_000,
    mode: 'BANK',
    refNo: 'IMPS-PP-12',
    notes: 'December B2B intrastate supply',
    lines: [makeLine('atta', 10), makeLine('ghee', 6), makeLine('surf', 8), makeLine('oil', 12)],
  });

  // Reverse Charge (RCM) B2B Invoice (tests GSTR-3B Table 3.1(d) / RCM flag!)
  postSale({
    daysBack: 10,
    partyId: parties.navkar.id,
    pos: '24',
    isRcm: true,
    paidPaise: 250_000,
    mode: 'BANK',
    refNo: 'NEFT-RCM-10',
    notes: 'GTA / Reverse Charge service billing',
    lines: [makeLine('service', 1)],
  });

  postSale({
    daysBack: 8,
    partyId: parties.jodhpur.id,
    pos: '08', // IGST
    paidPaise: 1_000_000,
    mode: 'BANK',
    refNo: 'NEFT-JDP-08',
    notes: 'Winter festival IGST dispatch',
    lines: [makeLine('ghee', 8), makeLine('coffee', 8), makeLine('cola', 6)],
  });

  postSale({
    daysBack: 6,
    partyId: parties.mehta.id,
    pos: '24',
    paidPaise: 400_000,
    mode: 'CASH',
    notes: 'Christmas event catering supplies',
    lines: [makeLine('rice', 10), makeLine('oil', 15), makeLine('cola', 5), makeLine('carton', 15)],
  });

  // Credit Note 2 (Dec return from Navkar -> GSTR-1 CDNR)
  createSalesDocument(dbCtx, {
    docType: 'CREDIT_NOTE',
    docDate: daysAgo(5),
    partyId: parties.navkar.id,
    placeOfSupplyState: '24',
    sourceDocId: invDecNavkar.id,
    isRcm: false,
    applyRoundOff: true,
    amountPaidPaise: 0,
    paymentMode: 'CASH',
    paymentReferenceNo: '',
    notes: '2 faulty LED bulbs returned',
    lines: [makeLine('led', 2)],
  });
  salesCount += 1;

  postSale({
    daysBack: 3,
    partyId: parties.ramesh.id,
    pos: '24',
    paidPaise: 100_000,
    mode: 'CASH',
    notes: 'Year-end counter purchase (partial cash, rest udhar)',
    lines: [makeLine('rice', 4), makeLine('atta', 4), makeLine('tea', 5), makeLine('colgate', 8)],
  });

  postSale({
    daysBack: 2,
    walkInName: 'Walk-in Retail Customer (Vadodara)',
    pos: '24',
    fullPaid: true,
    mode: 'UPI',
    refNo: 'UPI-WALKIN-02',
    notes: 'Counter B2CS UPI sale',
    lines: [makeLine('ghee', 2), makeLine('bhujia', 5), makeLine('tea', 2)],
  });

  // --- TODAY (2026-12-29) — Lights up Dashboard "Today's Sales" & Daybook immediately! ---
  postSale({
    daysBack: 0,
    hour: 9,
    partyId: parties.krishna.id,
    pos: '24',
    paidPaise: 600_000,
    mode: 'UPI',
    refNo: 'UPI-TODAY-01',
    notes: 'Morning wholesale dispatch (partial UPI, balance for QR testing!)',
    lines: [makeLine('rice', 8), makeLine('oil', 12), makeLine('ghee', 4), makeLine('tea', 6)],
  });

  postSale({
    daysBack: 0,
    hour: 11,
    partyId: parties.sharmaji.id,
    pos: '24',
    paidPaise: 350_000,
    mode: 'CASH',
    notes: 'Counter billing — mixed Hindi/Gujarati invoice',
    lines: [makeLine('atta', 4), makeLine('dal', 8), makeLine('parle', 4), makeLine('colgate', 10)],
  });

  postSale({
    daysBack: 0,
    hour: 13,
    partyId: parties.mahalaxmi.id,
    pos: '27', // IGST today!
    paidPaise: 0, // Unpaid -> ideal to test dynamic UPI QR with full balance due!
    notes: 'Interstate IGST year-end order (unpaid — UPI QR ready)',
    lines: [makeLine('surf', 6), makeLine('coffee', 4), makeLine('led', 8), makeLine('ext', 4)],
  });

  // 2 Open Estimates (ready to test one-click "Convert to Invoice")
  createSalesDocument(dbCtx, {
    docType: 'ESTIMATE',
    docDate: daysAgo(4),
    partyId: parties.mehta.id,
    placeOfSupplyState: '24',
    isRcm: false,
    applyRoundOff: true,
    amountPaidPaise: 0,
    paymentMode: 'CASH',
    paymentReferenceNo: '',
    notes: 'New Year Eve catering quotation — awaiting confirmation',
    lines: [makeLine('rice', 15), makeLine('oil', 20), makeLine('ghee', 8), makeLine('cola', 8)],
  });
  salesCount += 1;

  createSalesDocument(dbCtx, {
    docType: 'ESTIMATE',
    docDate: daysAgo(1),
    partyId: parties.patelProv.id,
    placeOfSupplyState: '24',
    isRcm: false,
    applyRoundOff: true,
    amountPaidPaise: 0,
    paymentMode: 'BANK',
    paymentReferenceNo: '',
    notes: 'January opening stock quotation',
    lines: [makeLine('atta', 12), makeLine('tea', 10), makeLine('surf', 10)],
  });
  salesCount += 1;

  /* ── 5. Standalone Khata Receipts (Jama) & Supplier Payouts ── */
  settleInvoicePayment(dbCtx, {
    documentId: invNov1.id,
    amountPaise: 100_000,
    mode: 'CASH',
    paymentDate: daysAgo(40),
    referenceNo: '',
    notes: 'Part cash Jama from Ramesh',
  });
  payCount += 1;

  settleInvoicePayment(dbCtx, {
    documentId: invDec1.id,
    amountPaise: 400_000,
    mode: 'UPI',
    paymentDate: daysAgo(16),
    referenceNo: 'UPI-SKT-16',
    notes: 'Mid-December UPI transfer',
  });
  payCount += 1;

  const khataPayments: Array<{
    partyId: string;
    direction: 'IN' | 'OUT';
    mode: 'CASH' | 'UPI' | 'BANK' | 'CHEQUE';
    amountPaise: number;
    daysBack: number;
    ref: string;
    notes: string;
  }> = [
    {
      partyId: parties.krishna.id,
      direction: 'IN',
      mode: 'BANK',
      amountPaise: 850_000,
      daysBack: 46,
      ref: 'NEFT-OB-SKT',
      notes: 'Opening balance recovery',
    },
    {
      partyId: parties.ramesh.id,
      direction: 'IN',
      mode: 'UPI',
      amountPaise: 250_000,
      daysBack: 11,
      ref: 'GPAY-RAM-11',
      notes: 'Ramesh udhar Jama via GPay',
    },
    {
      partyId: parties.sharmaji.id,
      direction: 'IN',
      mode: 'CASH',
      amountPaise: 300_000,
      daysBack: 7,
      ref: '',
      notes: 'Weekly cash Jama',
    },
    {
      partyId: parties.patelProv.id,
      direction: 'IN',
      mode: 'CHEQUE',
      amountPaise: 500_000,
      daysBack: 4,
      ref: 'CHQ-440192',
      notes: 'SBI Cheque cleared',
    },
    {
      partyId: parties.gujAgro.id,
      direction: 'OUT',
      mode: 'BANK',
      amountPaise: 850_000,
      daysBack: 30,
      ref: 'NEFT-GAH-OB',
      notes: 'Cleared opening payable to Gujarat Agro',
    },
    {
      partyId: parties.suratFmcg.id,
      direction: 'OUT',
      mode: 'UPI',
      amountPaise: 600_000,
      daysBack: 6,
      ref: 'UPI-SFD-PAY',
      notes: 'On-account supplier payment',
    },
    {
      partyId: parties.ramesh.id,
      direction: 'IN',
      mode: 'UPI',
      amountPaise: 150_000,
      daysBack: 0,
      ref: 'GPAY-TODAY-RAM',
      notes: 'Today morning Jama receipt',
    },
  ];

  for (const kp of khataPayments) {
    recordPayment(dbCtx, {
      partyId: kp.partyId,
      direction: kp.direction,
      mode: kp.mode,
      amountPaise: kp.amountPaise,
      paymentDate: daysAgo(kp.daysBack, 14, 0),
      referenceNo: kp.ref,
      notes: kp.notes,
    });
    payCount += 1;
  }

  // One voided payment (shows reversal cleanly in Khata Statement)
  const wrongPay = recordPayment(dbCtx, {
    partyId: parties.mehta.id,
    direction: 'IN',
    mode: 'CASH',
    amountPaise: 200_000,
    paymentDate: daysAgo(13),
    referenceNo: '',
    notes: 'Accidental duplicate receipt',
  });
  voidPayment(dbCtx, {
    paymentId: wrongPay.paymentId,
    reason: 'Duplicate cash receipt entry voided',
  });
  payCount += 1;

  /* ── 6. Two Months of Shop Expenses (Nov & Dec — feeds Daybook, P&L & GSTR-3B ITC) ── */
  const expenseSpecs: Array<{
    daysBack: number;
    category: 'RENT' | 'ELECTRICITY' | 'SALARY' | 'TRANSPORT' | 'PACKAGING' | 'MAINTENANCE' | 'MISC';
    vendorName: string;
    amountPaise: number;
    gstPaise: number;
    itcEligible: boolean;
    mode: 'CASH' | 'UPI' | 'BANK' | 'CHEQUE';
    ref: string;
    notes: string;
  }> = [
    {
      daysBack: 54,
      category: 'RENT',
      vendorName: 'Kalol GIDC Shed Landlord',
      amountPaise: 1_800_000, // ₹18,000
      gstPaise: 0,
      itcEligible: false,
      mode: 'BANK',
      ref: 'NEFT-RENT-NOV',
      notes: 'Shop & godown rent — November 2026',
    },
    {
      daysBack: 49,
      category: 'ELECTRICITY',
      vendorName: 'MGVCL Gujarat Power',
      amountPaise: 345_000, // ₹3,450
      gstPaise: 0,
      itcEligible: false,
      mode: 'UPI',
      ref: 'MGVCL-NOV',
      notes: 'November electricity bill',
    },
    {
      daysBack: 42,
      category: 'TRANSPORT',
      vendorName: 'Shree Maruti Tempo Services',
      amountPaise: 420_000, // ₹4,200 + ₹210 GST
      gstPaise: 21_000,
      itcEligible: true,
      mode: 'CASH',
      ref: 'LR-8821',
      notes: 'Local Vadodara & Halol delivery freight',
    },
    {
      daysBack: 33,
      category: 'SALARY',
      vendorName: 'Counter Staff (2 Helpers)',
      amountPaise: 2_400_000, // ₹24,000
      gstPaise: 0,
      itcEligible: false,
      mode: 'BANK',
      ref: 'SAL-NOV-2026',
      notes: 'November staff salaries',
    },
    {
      daysBack: 26,
      category: 'RENT',
      vendorName: 'Kalol GIDC Shed Landlord',
      amountPaise: 1_800_000,
      gstPaise: 0,
      itcEligible: false,
      mode: 'BANK',
      ref: 'NEFT-RENT-DEC',
      notes: 'Shop & godown rent — December 2026',
    },
    {
      daysBack: 20,
      category: 'ELECTRICITY',
      vendorName: 'MGVCL Gujarat Power',
      amountPaise: 318_000,
      gstPaise: 0,
      itcEligible: false,
      mode: 'UPI',
      ref: 'MGVCL-DEC',
      notes: 'December electricity bill',
    },
    {
      daysBack: 14,
      category: 'PACKAGING',
      vendorName: 'Baroda BOPP Tapes & Straps',
      amountPaise: 260_000,
      gstPaise: 46_800, // 18% GST Eligible ITC
      itcEligible: true,
      mode: 'UPI',
      ref: 'UPI-BOPP-14',
      notes: 'Packing tape rolls & stretch film',
    },
    {
      daysBack: 8,
      category: 'MAINTENANCE',
      vendorName: 'CoolTech Weighing Scale Repair',
      amountPaise: 150_000,
      gstPaise: 27_000,
      itcEligible: true,
      mode: 'CASH',
      ref: 'INV-CT-08',
      notes: 'Digital weighing scale calibration & battery',
    },
    {
      daysBack: 2,
      category: 'SALARY',
      vendorName: 'Counter Staff (2 Helpers)',
      amountPaise: 2_400_000,
      gstPaise: 0,
      itcEligible: false,
      mode: 'BANK',
      ref: 'SAL-DEC-2026',
      notes: 'December staff salaries',
    },
    {
      daysBack: 0,
      category: 'MISC',
      vendorName: 'Shop Tea, Water & Cleaning',
      amountPaise: 85_000, // ₹850 today
      gstPaise: 0,
      itcEligible: false,
      mode: 'CASH',
      ref: '',
      notes: 'Daily shop petty cash expenses',
    },
  ];

  for (const exp of expenseSpecs) {
    createExpense(dbCtx, blobStore, {
      category: exp.category,
      vendorName: exp.vendorName,
      expenseDate: daysAgo(exp.daysBack, 16, 0),
      amountPaise: exp.amountPaise,
      gstPaise: exp.gstPaise,
      itcEligible: exp.itcEligible,
      paymentMode: exp.mode,
      referenceNo: exp.ref,
      notes: exp.notes,
    });
    expCount += 1;
  }

  return {
    workspaceName: ws.tradeName,
    itemsCreated: items.size,
    partiesCreated: Object.keys(parties).length,
    purchaseOrdersCreated: poCount,
    purchaseBillsCreated: pbCount,
    salesDocumentsCreated: salesCount,
    paymentsCreated: payCount,
    expensesCreated: expCount,
  };
}
