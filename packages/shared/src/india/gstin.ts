export interface IndianState {
  code: string;
  name: string;
}

export const INDIAN_STATES: readonly IndianState[] = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra & Nagar Haveli and Daman & Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
  { code: '97', name: 'Other Territory' },
] as const;

const VALID_STATE_CODES = new Set(INDIAN_STATES.map((s) => s.code));

export function getStateNameByCode(code: string): string | null {
  return INDIAN_STATES.find((s) => s.code === code)?.name ?? null;
}

const GSTIN_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/**
 * Computes the official Indian GSTIN Mod-36 checksum character (15th character)
 * from the first 14 uppercase characters.
 */
export function computeGstinChecksum(first14: string): string {
  const normalized = first14.trim().toUpperCase();
  if (normalized.length !== 14) {
    throw new Error('GSTIN prefix must be exactly 14 characters');
  }
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const ch = normalized[i]!;
    const codePoint = GSTIN_ALPHABET.indexOf(ch);
    if (codePoint === -1) {
      throw new Error(`Invalid character in GSTIN: ${ch}`);
    }
    const factor = i % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    const quotient = Math.floor(product / 36);
    const remainder = product % 36;
    sum += quotient + remainder;
  }
  const checkCodePoint = (36 - (sum % 36)) % 36;
  return GSTIN_ALPHABET[checkCodePoint]!;
}

export interface GstinValidationResult {
  valid: boolean;
  normalized: string;
  stateCode: string | null;
  error?: string;
}

/**
 * Strictly validates an Indian 15-character GSTIN (format, valid state code, and Mod-36 checksum).
 */
export function validateGstin(rawGstin: string): GstinValidationResult {
  const normalized = rawGstin.trim().toUpperCase();
  if (normalized.length !== 15) {
    return {
      valid: false,
      normalized,
      stateCode: null,
      error: 'GSTIN must be exactly 15 characters',
    };
  }
  if (!GSTIN_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      stateCode: null,
      error: 'GSTIN format is invalid (expected 2-digit state + 10-char PAN + entity + Z + check)',
    };
  }
  const stateCode = normalized.slice(0, 2);
  if (!VALID_STATE_CODES.has(stateCode)) {
    return {
      valid: false,
      normalized,
      stateCode: null,
      error: `Unknown Indian GST state code "${stateCode}"`,
    };
  }
  const expectedChecksum = computeGstinChecksum(normalized.slice(0, 14));
  if (normalized[14] !== expectedChecksum) {
    return {
      valid: false,
      normalized,
      stateCode,
      error: `Invalid GSTIN checksum (expected "${expectedChecksum}", got "${normalized[14]}")`,
    };
  }
  return { valid: true, normalized, stateCode };
}
