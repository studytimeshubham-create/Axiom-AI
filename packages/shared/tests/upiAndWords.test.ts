import { describe, expect, it } from 'vitest';
import { amountPaiseToIndianWords, buildUpiPaymentUri, integerToIndianWords } from '../src/index';

describe('Indian Amount in Words (Lakhs / Crores)', () => {
  it('converts integer amounts to Indian numbering words accurately', () => {
    expect(integerToIndianWords(0)).toBe('Zero');
    expect(integerToIndianWords(1180)).toBe('One Thousand One Hundred Eighty');
    expect(integerToIndianWords(123456)).toBe(
      'One Lakh Twenty Three Thousand Four Hundred Fifty Six',
    );
    expect(integerToIndianWords(20500000)).toBe('Two Crore Five Lakh');
  });

  it('formats paise amounts with exact rupee and paise legal suffix', () => {
    expect(amountPaiseToIndianWords(118_000)).toBe(
      'Rupees One Thousand One Hundred Eighty Only',
    );
    expect(amountPaiseToIndianWords(12_345_675)).toBe(
      'Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Seventy Five Paise Only',
    );
    expect(amountPaiseToIndianWords(0)).toBe('Rupees Zero Only');
    expect(amountPaiseToIndianWords(50)).toBe('Fifty Paise Only');
  });
});

describe('Dynamic UPI Payment URI Builder', () => {
  it('encodes payee VPA, shop name, exact 2-decimal rupees, INR currency, and invoice note', () => {
    const uri = buildUpiPaymentUri({
      upiVpa: 'sharmakirana@upi',
      payeeName: 'Sharma Kirana & General Store',
      amountPaise: 68_050,
      transactionNote: 'INV/26-27/0001',
    });
    expect(uri).toBe(
      'upi://pay?pa=sharmakirana%40upi&pn=Sharma%20Kirana%20%26%20General%20Store&am=680.50&cu=INR&tn=INV%2F26-27%2F0001',
    );
  });

  it('omits QR URI when balance due is zero or UPI VPA is empty', () => {
    expect(
      buildUpiPaymentUri({
        upiVpa: 'sharma@upi',
        payeeName: 'Sharma Store',
        amountPaise: 0,
        transactionNote: 'INV/26-27/0001',
      }),
    ).toBeNull();

    expect(
      buildUpiPaymentUri({
        upiVpa: '   ',
        payeeName: 'Sharma Store',
        amountPaise: 50_000,
      }),
    ).toBeNull();
  });
});
