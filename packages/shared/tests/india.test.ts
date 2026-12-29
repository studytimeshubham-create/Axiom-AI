import { describe, expect, it } from 'vitest';
import {
  computeGstinChecksum,
  formatBpsRate,
  formatIndianDate,
  formatMilliQty,
  formatPaiseToInr,
  generateUuidV7,
  getIndianFinancialYear,
  getStateNameByCode,
  nextHlcTimestamp,
  paiseToDecimalString,
  parseQtyToMilli,
  parseRupeesToPaise,
  searchHsnSac,
  validateGstin,
} from '../src/index';
import { SaveWorkspaceInputSchema } from '../src/ipc/contracts';

describe('Indian GSTIN validator', () => {
  it('validates authentic GSTINs across Indian states with Mod-36 checksum', () => {
    const gujaratPrefix = '24AABCU9603R1Z';
    const gujaratGstin = `${gujaratPrefix}${computeGstinChecksum(gujaratPrefix)}`;
    const gujResult = validateGstin(gujaratGstin);
    expect(gujResult.valid).toBe(true);
    expect(gujResult.stateCode).toBe('24');
    expect(getStateNameByCode('24')).toBe('Gujarat');

    const mhPrefix = '27AAACR5055K1Z';
    const mhGstin = `${mhPrefix}${computeGstinChecksum(mhPrefix)}`;
    expect(validateGstin(mhGstin.toLowerCase()).valid).toBe(true);
    expect(validateGstin(mhGstin).stateCode).toBe('27');
  });

  it('rejects malformed, invalid state, and bad checksum GSTINs', () => {
    expect(validateGstin('24AABCU9603R1Z').valid).toBe(false); // 14 chars
    expect(validateGstin('99AABCU9603R1Z5').valid).toBe(false); // unknown state 99
    expect(validateGstin('2412345678901Z5').valid).toBe(false); // bad PAN pattern

    const prefix = '24AABCU9603R1Z';
    const goodCheck = computeGstinChecksum(prefix);
    const badCheck = goodCheck === 'A' ? 'B' : 'A';
    const res = validateGstin(`${prefix}${badCheck}`);
    expect(res.valid).toBe(false);
    expect(res.error).toContain('checksum');
  });

  it('enforces GSTIN + state match in SaveWorkspaceInputSchema by taxpayer regime', () => {
    const prefix = '24AABCU9603R1Z';
    const validGujGstin = `${prefix}${computeGstinChecksum(prefix)}`;

    // Unregistered allows empty GSTIN
    expect(
      SaveWorkspaceInputSchema.parse({
        legalName: 'Sharma Kirana',
        tradeName: 'Sharma Kirana Store',
        taxpayerType: 'UNREGISTERED',
        stateCode: '24',
      }).taxpayerType,
    ).toBe('UNREGISTERED');

    // Regular GST requires valid GSTIN
    expect(() =>
      SaveWorkspaceInputSchema.parse({
        legalName: 'Sharma Kirana',
        tradeName: 'Sharma Kirana Store',
        taxpayerType: 'REGULAR_GST',
        stateCode: '24',
      }),
    ).toThrow();

    // Regular GST rejects state code mismatch (GSTIN says 24 Gujarat, state says 27 Maharashtra)
    expect(() =>
      SaveWorkspaceInputSchema.parse({
        legalName: 'Sharma Kirana',
        tradeName: 'Sharma Kirana Store',
        taxpayerType: 'REGULAR_GST',
        gstin: validGujGstin,
        stateCode: '27',
      }),
    ).toThrow(/does not match/);

    // Regular GST succeeds when matching
    expect(
      SaveWorkspaceInputSchema.parse({
        legalName: 'Sharma Kirana',
        tradeName: 'Sharma Kirana Store',
        taxpayerType: 'REGULAR_GST',
        gstin: validGujGstin,
        stateCode: '24',
      }).gstin,
    ).toBe(validGujGstin);
  });
});

describe('Integer Paise, Milli-Units, FY, HSN & UUIDv7 utilities', () => {
  it('parses and formats integer paise cleanly without float drift', () => {
    expect(parseRupeesToPaise('19.99')).toBe(1999);
    expect(parseRupeesToPaise('1,23,456.75')).toBe(12345675);
    expect(parseRupeesToPaise('0.1')).toBe(10);
    expect(parseRupeesToPaise('10.005')).toBe(1001); // half-up
    expect(formatPaiseToInr(12345675)).toBe('₹1,23,456.75');
    expect(formatPaiseToInr(-50000)).toBe('-₹500.00');
    expect(paiseToDecimalString(1999)).toBe('19.99');
  });

  it('parses and formats integer milli-units accurately', () => {
    expect(parseQtyToMilli('1.5')).toBe(1500);
    expect(parseQtyToMilli('0.250')).toBe(250);
    expect(parseQtyToMilli('-2.375')).toBe(-2375);
    expect(formatMilliQty(1500)).toBe('1.5');
    expect(formatMilliQty(2000)).toBe('2');
    expect(formatMilliQty(-2375)).toBe('-2.375');
    expect(formatBpsRate(1800)).toBe('18%');
    expect(formatBpsRate(25)).toBe('0.25%');
  });

  it('computes Indian Financial Year (April 1 – March 31) and DD/MM/YYYY', () => {
    expect(getIndianFinancialYear(new Date(2026, 3, 1))).toBe('2026-27'); // Apr 1, 2026
    expect(getIndianFinancialYear(new Date(2026, 2, 31))).toBe('2025-26'); // Mar 31, 2026
    expect(formatIndianDate(new Date(2026, 11, 29))).toBe('29/12/2026');
  });

  it('searches bundled HSN/SAC catalog offline', () => {
    const rice = searchHsnSac('1006');
    expect(rice.some((e) => e.code === '1006')).toBe(true);
    const cement = searchHsnSac('cement');
    expect(cement[0]?.gstRateBps).toBe(2800);
  });

  it('generates monotonic UUIDv7 and HLC timestamps', () => {
    const u1 = generateUuidV7(1_700_000_000_000);
    const u2 = generateUuidV7(1_700_000_000_005);
    expect(u1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(u2 > u1).toBe(true);

    const h1 = nextHlcTimestamp('dev_1', 1_700_000_000_000);
    const h2 = nextHlcTimestamp('dev_1', 1_700_000_000_000);
    expect(h2 > h1).toBe(true);
  });
});
