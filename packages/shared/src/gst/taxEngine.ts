import type { TaxpayerType } from '../ipc/contracts';

export type DiscountType = 'FLAT' | 'PERCENT';

export interface TaxLineInput {
  qtyMilli: number; // integer milli-units (1000 = 1.000)
  unitPricePaise: number; // integer paise per 1 unit
  discountType?: DiscountType;
  discountValue?: number; // paise if FLAT, basis points (1000 = 10%) if PERCENT
  gstRateBps: number; // basis points (1800 = 18%)
  cessRateBps?: number; // basis points
  taxInclusive?: boolean;
}

export interface CalculatedTaxLine {
  grossPaise: number;
  discountPaise: number;
  taxableValuePaise: number;
  effectiveGstRateBps: number;
  effectiveCessRateBps: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  lineTotalPaise: number;
}

export interface DocumentTaxInput {
  taxpayerType: TaxpayerType;
  docType: 'TAX_INVOICE' | 'BILL_OF_SUPPLY' | 'ESTIMATE' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'PURCHASE_ORDER' | 'PURCHASE_BILL';
  businessStateCode: string;
  placeOfSupplyStateCode: string;
  isRcm?: boolean;
  applyRoundOff?: boolean;
  lines: TaxLineInput[];
}

export interface CalculatedDocumentTax {
  isInterstate: boolean;
  isTaxExemptMode: boolean;
  isRcm: boolean;
  lines: CalculatedTaxLine[];
  subtotalPaise: number;
  discountPaise: number;
  taxableValuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  totalTaxPaise: number;
  rawTotalPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
}

/**
 * Exact BigInt half-up division: round(numerator / denominator) for non-negative integers.
 * Zero IEEE-754 floating-point math.
 */
export function roundHalfUpBigInt(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) {
    throw new Error('Denominator must be positive');
  }
  if (numerator < 0n) {
    return -roundHalfUpBigInt(-numerator, denominator);
  }
  return Number((numerator + denominator / 2n) / denominator);
}

/**
 * Rounds an integer paise amount to the nearest ₹1 (100 paise) using half-up semantics.
 */
export function roundPaiseToNearestRupee(paise: number): { roundedPaise: number; roundOffPaise: number } {
  const roundedPaise = roundHalfUpBigInt(BigInt(paise), 100n) * 100;
  return {
    roundedPaise,
    roundOffPaise: roundedPaise - paise,
  };
}

/**
 * Pure deterministic Indian GST Tax Engine.
 * - Intrastate (Business State == Place of Supply): splits GST into CGST + SGST.
 * - Interstate (Business State != Place of Supply): applies IGST.
 * - Composition & Unregistered regimes (and BILL_OF_SUPPLY): zero GST collected.
 * - Handles tax-exclusive, tax-inclusive reverse extraction, flat/% discounts, Cess, RCM, and round-off.
 */
export function calculateDocumentTax(input: DocumentTaxInput): CalculatedDocumentTax {
  const isInterstate = input.businessStateCode !== input.placeOfSupplyStateCode;
  const isRcm = Boolean(input.isRcm) && input.taxpayerType === 'REGULAR_GST';
  const isTaxExemptMode =
    input.taxpayerType === 'COMPOSITION' ||
    input.taxpayerType === 'UNREGISTERED' ||
    input.docType === 'BILL_OF_SUPPLY';
  const applyRoundOff = input.applyRoundOff ?? true;

  const calculatedLines: CalculatedTaxLine[] = [];
  let subtotalPaise = 0;
  let discountPaiseSum = 0;
  let taxableValuePaiseSum = 0;
  let cgstSum = 0;
  let sgstSum = 0;
  let igstSum = 0;
  let cessSum = 0;
  let rawLinesTotal = 0;

  for (const line of input.lines) {
    if (!Number.isInteger(line.qtyMilli) || line.qtyMilli <= 0) {
      throw new Error(`Line quantity must be a positive integer (milli-units), got ${line.qtyMilli}`);
    }
    if (!Number.isInteger(line.unitPricePaise) || line.unitPricePaise < 0) {
      throw new Error(`Line unit price must be non-negative integer paise, got ${line.unitPricePaise}`);
    }

    const grossPaise = roundHalfUpBigInt(
      BigInt(line.qtyMilli) * BigInt(line.unitPricePaise),
      1000n,
    );

    const discountType = line.discountType ?? 'FLAT';
    const rawDiscountVal = Math.max(0, Math.trunc(line.discountValue ?? 0));
    const computedDiscount =
      discountType === 'PERCENT'
        ? roundHalfUpBigInt(BigInt(grossPaise) * BigInt(Math.min(rawDiscountVal, 10000)), 10000n)
        : rawDiscountVal;
    const lineDiscountPaise = Math.min(grossPaise, computedDiscount);
    const netAmountPaise = grossPaise - lineDiscountPaise;

    const effectiveGstRateBps = isTaxExemptMode ? 0 : Math.max(0, Math.trunc(line.gstRateBps));
    const effectiveCessRateBps = isTaxExemptMode ? 0 : Math.max(0, Math.trunc(line.cessRateBps ?? 0));
    const totalRateBps = effectiveGstRateBps + effectiveCessRateBps;

    let taxableValuePaise = netAmountPaise;
    let cgstPaise = 0;
    let sgstPaise = 0;
    let igstPaise = 0;
    let cessPaise = 0;
    let lineTotalPaise = netAmountPaise;

    if (totalRateBps > 0) {
      if (line.taxInclusive) {
        // Reverse extract taxable value from tax-inclusive price so taxable + tax === netAmountPaise exactly
        taxableValuePaise = roundHalfUpBigInt(
          BigInt(netAmountPaise) * 10000n,
          10000n + BigInt(totalRateBps),
        );
        const totalTax = netAmountPaise - taxableValuePaise;
        if (effectiveCessRateBps > 0) {
          cessPaise = roundHalfUpBigInt(
            BigInt(totalTax) * BigInt(effectiveCessRateBps),
            BigInt(totalRateBps),
          );
        }
        const gstTotal = totalTax - cessPaise;
        if (isInterstate) {
          igstPaise = gstTotal;
        } else {
          cgstPaise = Math.floor(gstTotal / 2);
          sgstPaise = gstTotal - cgstPaise;
        }
        lineTotalPaise = isRcm ? taxableValuePaise : netAmountPaise;
      } else {
        // Forward tax-exclusive calculation
        taxableValuePaise = netAmountPaise;
        if (effectiveGstRateBps > 0) {
          if (isInterstate) {
            igstPaise = roundHalfUpBigInt(
              BigInt(taxableValuePaise) * BigInt(effectiveGstRateBps),
              10000n,
            );
          } else {
            // Split rate equally for intrastate CGST + SGST (half of gstRateBps each)
            cgstPaise = roundHalfUpBigInt(
              BigInt(taxableValuePaise) * BigInt(effectiveGstRateBps),
              20000n,
            );
            sgstPaise = cgstPaise;
          }
        }
        if (effectiveCessRateBps > 0) {
          cessPaise = roundHalfUpBigInt(
            BigInt(taxableValuePaise) * BigInt(effectiveCessRateBps),
            10000n,
          );
        }
        lineTotalPaise = isRcm
          ? taxableValuePaise
          : taxableValuePaise + cgstPaise + sgstPaise + igstPaise + cessPaise;
      }
    }

    subtotalPaise += grossPaise;
    discountPaiseSum += lineDiscountPaise;
    taxableValuePaiseSum += taxableValuePaise;
    cgstSum += cgstPaise;
    sgstSum += sgstPaise;
    igstSum += igstPaise;
    cessSum += cessPaise;
    rawLinesTotal += lineTotalPaise;

    calculatedLines.push({
      grossPaise,
      discountPaise: lineDiscountPaise,
      taxableValuePaise,
      effectiveGstRateBps,
      effectiveCessRateBps,
      cgstPaise,
      sgstPaise,
      igstPaise,
      cessPaise,
      lineTotalPaise,
    });
  }

  const totalTaxPaise = cgstSum + sgstSum + igstSum + cessSum;
  const rawTotalPaise = rawLinesTotal;
  const { roundedPaise, roundOffPaise } = applyRoundOff
    ? roundPaiseToNearestRupee(rawTotalPaise)
    : { roundedPaise: rawTotalPaise, roundOffPaise: 0 };

  return {
    isInterstate,
    isTaxExemptMode,
    isRcm,
    lines: calculatedLines,
    subtotalPaise,
    discountPaise: discountPaiseSum,
    taxableValuePaise: taxableValuePaiseSum,
    cgstPaise: cgstSum,
    sgstPaise: sgstSum,
    igstPaise: igstSum,
    cessPaise: cessSum,
    totalTaxPaise,
    rawTotalPaise,
    roundOffPaise,
    grandTotalPaise: roundedPaise,
  };
}
