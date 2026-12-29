const INR_FORMATTER = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const IN_NUMBER_FORMATTER = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 3,
});

/**
 * Formats integer paise (1 ₹ = 100 paise) as Indian currency string (e.g., ₹1,23,456.75).
 * Avoids floating-point drift by splitting integer rupees and paise before formatting.
 */
export function formatPaiseToInr(paise: number): string {
  if (!Number.isInteger(paise)) {
    throw new Error(`Expected integer paise, received ${paise}`);
  }
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const remPaise = abs % 100;
  // Format rupees part with en-IN grouping, then append exact 2-digit paise
  const rupeesFormatted = INR_FORMATTER.format(rupees).replace(/\.00$/, '');
  return `${sign}${rupeesFormatted}.${String(remPaise).padStart(2, '0')}`;
}

/**
 * Parses a decimal rupee string (e.g. "1234.50" or "1,234.5") into exact integer paise
 * using string manipulation (zero IEEE-754 floating-point multiplication).
 */
export function parseRupeesToPaise(input: string): number {
  const cleaned = input.replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return 0;
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid rupee amount: "${input}"`);
  }
  const isNeg = match[1] === '-';
  const whole = Number.parseInt(match[2]!, 10);
  const fracRaw = (match[3] ?? '').slice(0, 3); // inspect up to 3rd digit for half-up rounding
  const fracPadded = fracRaw.padEnd(3, '0');
  let paiseFrac = Number.parseInt(fracPadded.slice(0, 2), 10);
  const thirdDigit = Number.parseInt(fracPadded[2]!, 10);
  if (thirdDigit >= 5) {
    paiseFrac += 1;
  }
  const total = whole * 100 + paiseFrac;
  return isNeg ? -total : total;
}

/**
 * Converts integer paise to plain decimal rupee string suitable for form inputs (e.g. "125.50").
 */
export function paiseToDecimalString(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}${rupees}.${String(rem).padStart(2, '0')}`;
}

/**
 * Parses a decimal quantity string (e.g. "1.5" or "25") into exact integer milli-units (1500, 25000).
 */
export function parseQtyToMilli(input: string): number {
  const cleaned = input.replace(/[,\s]/g, '').trim();
  if (!cleaned) return 0;
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid quantity: "${input}"`);
  }
  const isNeg = match[1] === '-';
  const whole = Number.parseInt(match[2]!, 10);
  const fracRaw = (match[3] ?? '').slice(0, 4);
  const fracPadded = fracRaw.padEnd(4, '0');
  let milliFrac = Number.parseInt(fracPadded.slice(0, 3), 10);
  const fourthDigit = Number.parseInt(fracPadded[3]!, 10);
  if (fourthDigit >= 5) {
    milliFrac += 1;
  }
  const total = whole * 1000 + milliFrac;
  return isNeg ? -total : total;
}

/**
 * Formats integer milli-units (e.g. 1500 -> "1.5", 2000 -> "2", 1250 -> "1.25").
 */
export function formatMilliQty(milli: number): string {
  if (!Number.isInteger(milli)) {
    throw new Error(`Expected integer milli-units, received ${milli}`);
  }
  const sign = milli < 0 ? '-' : '';
  const abs = Math.abs(milli);
  const whole = Math.floor(abs / 1000);
  const rem = abs % 1000;
  if (rem === 0) {
    return `${sign}${IN_NUMBER_FORMATTER.format(whole)}`;
  }
  const frac = String(rem).padStart(3, '0').replace(/0+$/, '');
  return `${sign}${IN_NUMBER_FORMATTER.format(whole)}.${frac}`;
}

/**
 * Formats GST basis points (e.g. 1800 -> "18%", 25 -> "0.25%").
 */
export function formatBpsRate(bps: number): string {
  const whole = Math.floor(bps / 100);
  const rem = bps % 100;
  if (rem === 0) return `${whole}%`;
  const frac = String(rem).padStart(2, '0').replace(/0+$/, '');
  return `${whole}.${frac}%`;
}

/**
 * Formats timestamp (ms) or Date as Indian DD/MM/YYYY.
 */
export function formatIndianDate(dateInput: Date | number): string {
  const d = typeof dateInput === 'number' ? new Date(dateInput) : dateInput;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Returns Indian Financial Year code (April 1 – March 31), e.g., "2026-27".
 */
export function getIndianFinancialYear(dateInput: Date | number = new Date()): string {
  const d = typeof dateInput === 'number' ? new Date(dateInput) : dateInput;
  const year = d.getFullYear();
  const month = d.getMonth() + 1; // 1..12
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endShort}`;
}
