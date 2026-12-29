import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { initDatabase } from '../src/main/db/database';
import { saveWorkspace } from '../src/main/domain/workspaceService';
import {
  postJournalEntry,
  rebuildAllPartyBalanceCaches,
  recomputePartyBalanceFromJournal,
  UnbalancedJournalError,
} from '../src/main/domain/ledgerEngine';
import {
  createParty,
  getKhataSummary,
  getPartyStatement,
  listParties,
  recordPayment,
  softDeleteParty,
  voidPayment,
} from '../src/main/domain/khataService';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'axiom-slice3-'));
  tempDirs.push(dir);
  return dir;
}

function seedWorkspace(dbCtx: ReturnType<typeof initDatabase>) {
  return saveWorkspace(dbCtx, {
    legalName: 'Sharma Kirana',
    tradeName: 'Sharma Kirana Store',
    taxpayerType: 'UNREGISTERED',
    stateCode: '24',
    addressLine1: '',
    addressLine2: '',
    city: 'Ahmedabad',
    pincode: '380001',
    phone: '',
    email: '',
    upiVpa: '',
    invoicePrefix: 'INV',
    fyStartMonth: 4,
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Immutable Double-Entry Ledger Engine Invariants', () => {
  it('rejects unbalanced, negative, or floating-point journal entries and rolls back atomically', () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom.sqlite'));

    try {
      const ws = seedWorkspace(dbCtx);

      expect(() =>
        postJournalEntry(dbCtx, {
          workspaceId: ws.id,
          entryDate: Date.now(),
          refType: 'PAYMENT_IN',
          narration: 'Bad unbalanced entry',
          lines: [
            { accountCode: 'CASH', debitPaise: 50000, creditPaise: 0 },
            { accountCode: 'ACCOUNTS_RECEIVABLE', debitPaise: 0, creditPaise: 49999 },
          ],
        }),
      ).toThrow(UnbalancedJournalError);

      expect(() =>
        postJournalEntry(dbCtx, {
          workspaceId: ws.id,
          entryDate: Date.now(),
          refType: 'PAYMENT_IN',
          narration: 'Float entry rejected',
          lines: [
            { accountCode: 'CASH', debitPaise: 100.5, creditPaise: 0 },
            { accountCode: 'ACCOUNTS_RECEIVABLE', debitPaise: 0, creditPaise: 100.5 },
          ],
        }),
      ).toThrow(UnbalancedJournalError);

      const entryCount = dbCtx.sqlite
        .prepare<[], { c: number }>('SELECT COUNT(*) AS c FROM journal_entries')
        .get()!.c;
      const lineCount = dbCtx.sqlite
        .prepare<[], { c: number }>('SELECT COUNT(*) AS c FROM journal_lines')
        .get()!.c;
      expect(entryCount).toBe(0);
      expect(lineCount).toBe(0);
    } finally {
      dbCtx.close();
    }
  });
});

describe('Party Khata Statements, Reversals, Cache Parity & Ageing', () => {
  it('handles opening balances, Jama/Payout payments, void reversals, and exact cache parity', () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom.sqlite'));

    try {
      const ws = seedWorkspace(dbCtx);

      // 1. Create Customer Ramesh Patel with ₹1,000 opening udhar (+100000 paise)
      const ramesh = createParty(dbCtx, {
        name: 'Ramesh Patel',
        partyType: 'CUSTOMER',
        phone: '9876543210',
        stateCode: '24',
        billingAddress: 'Kalupur, Ahmedabad',
        openingBalancePaise: 100_000,
        creditLimitPaise: 80_000, // ₹800 limit -> ₹1,000 triggers overCreditLimit
        notes: '',
      });
      expect(ramesh.netBalancePaise).toBe(100_000);
      expect(ramesh.overCreditLimit).toBe(true);

      // 2. Create Supplier Patel Traders with ₹5,000 opening payable (-500000 paise)
      const patel = createParty(dbCtx, {
        name: 'Patel Traders',
        partyType: 'SUPPLIER',
        phone: '9825011111',
        stateCode: '24',
        billingAddress: 'APMC Market',
        openingBalancePaise: -500_000,
        creditLimitPaise: 0,
        notes: '',
      });
      expect(patel.netBalancePaise).toBe(-500_000);

      // 3. Record ₹500 Jama (Cash) from Ramesh -> balance becomes ₹500 Receivable (under ₹800 limit)
      const jama = recordPayment(dbCtx, {
        partyId: ramesh.id,
        direction: 'IN',
        mode: 'CASH',
        amountPaise: 50_000,
        referenceNo: '',
        notes: 'Counter cash receipt',
      });
      expect(jama.party.netBalancePaise).toBe(50_000);
      expect(jama.party.overCreditLimit).toBe(false);

      // 4. Record ₹2,000 Payout (UPI) to Patel Traders -> balance becomes ₹3,000 Payable
      const payout = recordPayment(dbCtx, {
        partyId: patel.id,
        direction: 'OUT',
        mode: 'UPI',
        amountPaise: 200_000,
        referenceNo: 'UTR123456',
        notes: 'Partial vendor settlement',
      });
      expect(payout.party.netBalancePaise).toBe(-300_000);

      // 5. Void Ramesh's ₹500 Jama -> appends REVERSAL, returns balance to ₹1,000
      const voidRes = voidPayment(dbCtx, {
        paymentId: jama.paymentId,
        reason: 'Entered on wrong party',
      });
      expect(voidRes.party.netBalancePaise).toBe(100_000);

      // Double-void is blocked
      expect(() =>
        voidPayment(dbCtx, { paymentId: jama.paymentId, reason: 'Duplicate void' }),
      ).toThrow(/already been voided/);

      // Statement contains Opening + Original Payment (VOIDED) + Reversal = 3 rows
      const stmt = getPartyStatement(dbCtx, ramesh.id);
      expect(stmt.entries).toHaveLength(3);
      expect(stmt.entries[1]?.paymentStatus).toBe('VOIDED');
      expect(stmt.entries[2]?.refType).toBe('REVERSAL');
      expect(stmt.closingBalancePaise).toBe(100_000);

      // Global ledger balance check: SUM(debit) === SUM(credit) across entire DB
      const totals = dbCtx.sqlite
        .prepare<[], { d: number; c: number }>(
          'SELECT SUM(debit_paise) AS d, SUM(credit_paise) AS c FROM journal_lines',
        )
        .get()!;
      expect(totals.d).toBe(totals.c);
      expect(totals.d).toBeGreaterThan(0);

      // Cache parity check against fresh recomputation from journal_lines
      expect(recomputePartyBalanceFromJournal(dbCtx, ws.id, ramesh.id).netBalancePaise).toBe(
        100_000,
      );
      expect(recomputePartyBalanceFromJournal(dbCtx, ws.id, patel.id).netBalancePaise).toBe(
        -300_000,
      );

      // Full rebuild produces identical numbers
      rebuildAllPartyBalanceCaches(dbCtx, ws.id);
      const parties = listParties(dbCtx);
      expect(parties.find((p) => p.id === ramesh.id)?.netBalancePaise).toBe(100_000);
      expect(parties.find((p) => p.id === patel.id)?.netBalancePaise).toBe(-300_000);

      // Cannot delete party with non-zero balance
      expect(() => softDeleteParty(dbCtx, { id: ramesh.id })).toThrow(/non-zero/);

      // Settle Ramesh to ₹0 and delete cleanly
      recordPayment(dbCtx, {
        partyId: ramesh.id,
        direction: 'IN',
        mode: 'UPI',
        amountPaise: 100_000,
        referenceNo: '',
        notes: 'Full settlement',
      });
      expect(softDeleteParty(dbCtx, { id: ramesh.id })).toEqual({ ok: true });
      expect(listParties(dbCtx).some((p) => p.id === ramesh.id)).toBe(false);
    } finally {
      dbCtx.close();
    }
  });

  it('calculates receivables and payables ageing buckets (0-30, 31-60, 60+ days)', () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom-ageing.sqlite'));

    try {
      const ws = seedWorkspace(dbCtx);
      const now = Date.now();
      const dayMs = 86_400_000;

      const customer = createParty(dbCtx, {
        name: 'Suresh Hardware',
        partyType: 'CUSTOMER',
        phone: '',
        stateCode: '24',
        billingAddress: '',
        openingBalancePaise: 0,
        creditLimitPaise: 0,
        notes: '',
      });

      // Post 3 debit charges at 10 days ago (₹100), 45 days ago (₹200), 75 days ago (₹300)
      for (const [daysAgo, amount] of [
        [10, 10_000],
        [45, 20_000],
        [75, 30_000],
      ] as const) {
        postJournalEntry(dbCtx, {
          workspaceId: ws.id,
          entryDate: now - daysAgo * dayMs,
          refType: 'INVOICE',
          partyId: customer.id,
          narration: `Invoice ${daysAgo}d ago`,
          lines: [
            { accountCode: 'ACCOUNTS_RECEIVABLE', partyId: customer.id, debitPaise: amount, creditPaise: 0 },
            { accountCode: 'SALES_REVENUE', debitPaise: 0, creditPaise: amount },
          ],
        });
      }

      const summary = getKhataSummary(dbCtx, now);
      expect(summary.totalReceivablePaise).toBe(60_000);
      expect(summary.receivableAgeing.days0To30Paise).toBe(10_000);
      expect(summary.receivableAgeing.days31To60Paise).toBe(20_000);
      expect(summary.receivableAgeing.days60PlusPaise).toBe(30_000);
    } finally {
      dbCtx.close();
    }
  });
});
