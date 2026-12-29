import { paiseToDecimalString } from './format';

export interface UpiPaymentUriInput {
  upiVpa: string;
  payeeName: string;
  amountPaise: number;
  transactionNote?: string;
}

/**
 * Builds an NPCI-compliant dynamic UPI payment URI:
 * `upi://pay?pa=<vpa>&pn=<shop>&am=<balance_due>&cu=INR&tn=<doc_no>`
 * Returns null if VPA is empty or amountPaise <= 0 (so settled invoices omit QR).
 */
export function buildUpiPaymentUri(input: UpiPaymentUriInput): string | null {
  const vpa = input.upiVpa.trim();
  if (!vpa || !Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    return null;
  }

  const params = new URLSearchParams();
  params.set('pa', vpa);
  params.set('pn', input.payeeName.trim() || 'Merchant');
  params.set('am', paiseToDecimalString(input.amountPaise));
  params.set('cu', 'INR');
  if (input.transactionNote?.trim()) {
    params.set('tn', input.transactionNote.trim());
  }

  // NPCI UPI apps prefer %20 over + for spaces in payee/note fields
  return `upi://pay?${params.toString().replace(/\+/g, '%20')}`;
}
