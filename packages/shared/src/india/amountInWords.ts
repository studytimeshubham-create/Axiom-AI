const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n]!;
  const ten = Math.floor(n / 10);
  const rem = n % 10;
  return rem === 0 ? TENS[ten]! : `${TENS[ten]} ${ONES[rem]}`;
}

function threeDigitsToWords(n: number): string {
  const hundred = Math.floor(n / 100);
  const rem = n % 100;
  if (hundred === 0) return twoDigitsToWords(rem);
  if (rem === 0) return `${ONES[hundred]} Hundred`;
  return `${ONES[hundred]} Hundred ${twoDigitsToWords(rem)}`;
}

/**
 * Converts a non-negative integer into Indian numbering words (Crore, Lakh, Thousand, Hundred).
 */
export function integerToIndianWords(n: number): string {
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`Expected non-negative integer, received ${n}`);
  }
  if (n === 0) return 'Zero';

  const parts: string[] = [];
  let rem = n;

  const crores = Math.floor(rem / 10_000_000);
  if (crores > 0) {
    parts.push(`${integerToIndianWords(crores)} Crore`);
    rem %= 10_000_000;
  }

  const lakhs = Math.floor(rem / 100_000);
  if (lakhs > 0) {
    parts.push(`${twoDigitsToWords(lakhs)} Lakh`);
    rem %= 100_000;
  }

  const thousands = Math.floor(rem / 1_000);
  if (thousands > 0) {
    parts.push(`${twoDigitsToWords(thousands)} Thousand`);
    rem %= 1_000;
  }

  if (rem > 0) {
    parts.push(threeDigitsToWords(rem));
  }

  return parts.join(' ');
}

/**
 * Formats integer paise as Indian invoice legal words, e.g.:
 * 118000 -> "Rupees One Thousand One Hundred Eighty Only"
 * 12345675 -> "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Seventy Five Paise Only"
 */
export function amountPaiseToIndianWords(paise: number): string {
  if (!Number.isInteger(paise)) {
    throw new Error(`Expected integer paise, received ${paise}`);
  }
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const remPaise = abs % 100;
  const prefix = paise < 0 ? 'Minus ' : '';

  if (rupees === 0 && remPaise === 0) {
    return 'Rupees Zero Only';
  }
  if (remPaise === 0) {
    return `${prefix}Rupees ${integerToIndianWords(rupees)} Only`;
  }
  if (rupees === 0) {
    return `${prefix}${twoDigitsToWords(remPaise)} Paise Only`;
  }
  return `${prefix}Rupees ${integerToIndianWords(rupees)} and ${twoDigitsToWords(remPaise)} Paise Only`;
}
