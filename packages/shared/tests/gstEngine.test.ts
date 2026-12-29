import { describe, expect, it } from 'vitest';
import { calculateDocumentTax, roundPaiseToNearestRupee } from '../src/gst/taxEngine';

describe('Indian GST Tax Engine (Exact Integer Paise)', () => {
  it('calculates intrastate CGST + SGST split accurately', () => {
    const res = calculateDocumentTax({
      taxpayerType: 'REGULAR_GST',
      docType: 'TAX_INVOICE',
      businessStateCode: '24',
      placeOfSupplyStateCode: '24',
      lines: [
        {
          qtyMilli: 2_000, // 2 units
          unitPricePaise: 50_000, // ₹500 each -> ₹1,000
          gstRateBps: 1800, // 18% -> 9% CGST + 9% SGST
        },
      ],
    });

    expect(res.isInterstate).toBe(false);
    expect(res.taxableValuePaise).toBe(100_000);
    expect(res.cgstPaise).toBe(9_000);
    expect(res.sgstPaise).toBe(9_000);
    expect(res.igstPaise).toBe(0);
    expect(res.grandTotalPaise).toBe(118_000); // ₹1,180.00
    expect(res.roundOffPaise).toBe(0);
  });

  it('calculates interstate IGST cleanly when Place of Supply differs', () => {
    const res = calculateDocumentTax({
      taxpayerType: 'REGULAR_GST',
      docType: 'TAX_INVOICE',
      businessStateCode: '24', // Gujarat
      placeOfSupplyStateCode: '27', // Maharashtra
      lines: [
        {
          qtyMilli: 1_500, // 1.5 kg
          unitPricePaise: 20_000, // ₹200/kg -> ₹300
          gstRateBps: 500, // 5% IGST = ₹15
        },
      ],
    });

    expect(res.isInterstate).toBe(true);
    expect(res.taxableValuePaise).toBe(30_000);
    expect(res.cgstPaise).toBe(0);
    expect(res.sgstPaise).toBe(0);
    expect(res.igstPaise).toBe(1_500);
    expect(res.grandTotalPaise).toBe(31_500);
  });

  it('reverse-extracts tax-inclusive prices with exact paisa reconciliation', () => {
    const res = calculateDocumentTax({
      taxpayerType: 'REGULAR_GST',
      docType: 'TAX_INVOICE',
      businessStateCode: '24',
      placeOfSupplyStateCode: '24',
      applyRoundOff: false,
      lines: [
        {
          qtyMilli: 1_000,
          unitPricePaise: 118_000, // ₹1,180 inclusive of 18% GST
          gstRateBps: 1800,
          taxInclusive: true,
        },
        {
          qtyMilli: 1_000,
          unitPricePaise: 99_900, // ₹999 inclusive of 18% GST (tricky rounding case)
          gstRateBps: 1800,
          taxInclusive: true,
        },
      ],
    });

    const line0 = res.lines[0]!;
    expect(line0.taxableValuePaise).toBe(100_000);
    expect(line0.cgstPaise).toBe(9_000);
    expect(line0.sgstPaise).toBe(9_000);
    expect(line0.lineTotalPaise).toBe(118_000);

    const line1 = res.lines[1]!;
    expect(line1.taxableValuePaise + line1.cgstPaise + line1.sgstPaise).toBe(99_900);
    expect(line1.lineTotalPaise).toBe(99_900);
    expect(res.grandTotalPaise).toBe(217_900);
  });

  it('supports mixed GST slabs (0%, 5%, 12%, 18%, 28%), Cess, flat & % discounts, and round-off', () => {
    const res = calculateDocumentTax({
      taxpayerType: 'REGULAR_GST',
      docType: 'TAX_INVOICE',
      businessStateCode: '24',
      placeOfSupplyStateCode: '24',
      applyRoundOff: true,
      lines: [
        {
          qtyMilli: 1_000,
          unitPricePaise: 10_000, // ₹100
          discountType: 'PERCENT',
          discountValue: 1000, // 10% -> ₹10 off -> ₹90
          gstRateBps: 2800, // 28% GST
          cessRateBps: 1200, // 12% Cess (aerated drinks)
        },
        {
          qtyMilli: 1_000,
          unitPricePaise: 5_045, // ₹50.45
          discountType: 'FLAT',
          discountValue: 45, // ₹0.45 off -> ₹50.00
          gstRateBps: 500, // 5% -> ₹1.25 CGST + ₹1.25 SGST = ₹52.50
        },
      ],
    });

    // Line 0: taxable 9000, CGST 1260, SGST 1260, Cess 1080 -> 12600
    expect(res.lines[0]!.taxableValuePaise).toBe(9_000);
    expect(res.lines[0]!.cgstPaise).toBe(1_260);
    expect(res.lines[0]!.sgstPaise).toBe(1_260);
    expect(res.lines[0]!.cessPaise).toBe(1_080);

    // Line 1: taxable 5000, CGST 125, SGST 125 -> 5250
    expect(res.lines[1]!.taxableValuePaise).toBe(5_000);
    expect(res.lines[1]!.cgstPaise).toBe(125);
    expect(res.lines[1]!.sgstPaise).toBe(125);

    // Raw total = 12600 + 5250 = 17850 (₹178.50) -> rounds half-up to ₹179.00 (17900), roundOff = +50
    expect(res.rawTotalPaise).toBe(17_850);
    expect(res.roundOffPaise).toBe(50);
    expect(res.grandTotalPaise).toBe(17_900);
  });

  it('zeros out all GST for Composition Scheme and Unregistered modes', () => {
    for (const regime of ['COMPOSITION', 'UNREGISTERED'] as const) {
      const res = calculateDocumentTax({
        taxpayerType: regime,
        docType: 'BILL_OF_SUPPLY',
        businessStateCode: '24',
        placeOfSupplyStateCode: '27',
        lines: [
          {
            qtyMilli: 3_000,
            unitPricePaise: 10_000,
            gstRateBps: 1800,
            cessRateBps: 500,
          },
        ],
      });
      expect(res.isTaxExemptMode).toBe(true);
      expect(res.cgstPaise).toBe(0);
      expect(res.sgstPaise).toBe(0);
      expect(res.igstPaise).toBe(0);
      expect(res.cessPaise).toBe(0);
      expect(res.grandTotalPaise).toBe(30_000);
    }
  });

  it('discloses GST under RCM without adding tax to buyer payable grand total', () => {
    const res = calculateDocumentTax({
      taxpayerType: 'REGULAR_GST',
      docType: 'TAX_INVOICE',
      businessStateCode: '24',
      placeOfSupplyStateCode: '24',
      isRcm: true,
      lines: [
        {
          qtyMilli: 1_000,
          unitPricePaise: 100_000,
          gstRateBps: 500,
        },
      ],
    });
    expect(res.isRcm).toBe(true);
    expect(res.cgstPaise).toBe(2_500);
    expect(res.sgstPaise).toBe(2_500);
    expect(res.grandTotalPaise).toBe(100_000);
  });

  it('rounds paise to nearest rupee cleanly in both directions', () => {
    expect(roundPaiseToNearestRupee(10_049)).toEqual({ roundedPaise: 10_000, roundOffPaise: -49 });
    expect(roundPaiseToNearestRupee(10_050)).toEqual({ roundedPaise: 10_100, roundOffPaise: 50 });
  });
});
