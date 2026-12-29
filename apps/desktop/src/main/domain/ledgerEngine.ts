import { and, eq } from 'drizzle-orm';
import * as schema from '@axiom/shared/schema';
import {
  generateUuidV7,
  nextHlcTimestamp,
  type JournalRefType,
} from '@axiom/shared';
import type { DatabaseContext } from '../db/database';

export type SystemAccountCode =
  | 'CASH'
  | 'BANK_UPI'
  | 'ACCOUNTS_RECEIVABLE'
  | 'ACCOUNTS_PAYABLE'
  | 'SALES_REVENUE'
  | 'PURCHASE_COGS'
  | 'OUTPUT_CGST'
  | 'OUTPUT_SGST'
  | 'OUTPUT_IGST'
  | 'OUTPUT_CESS'
  | 'INPUT_CGST'
  | 'INPUT_SGST'
  | 'INPUT_IGST'
  | 'INPUT_CESS'
  | 'EXPENSE_GENERAL'
  | 'ROUND_OFF'
  | 'OPENING_EQUITY';

interface SystemAccountSeed {
  code: SystemAccountCode;
  name: string;
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
}

export const SYSTEM_ACCOUNTS: readonly SystemAccountSeed[] = [
  { code: 'CASH', name: 'Cash in Hand', accountType: 'ASSET' },
  { code: 'BANK_UPI', name: 'Bank & UPI Account', accountType: 'ASSET' },
  { code: 'ACCOUNTS_RECEIVABLE', name: 'Accounts Receivable (Customer Khata)', accountType: 'ASSET' },
  { code: 'ACCOUNTS_PAYABLE', name: 'Accounts Payable (Supplier Khata)', accountType: 'LIABILITY' },
  { code: 'SALES_REVENUE', name: 'Sales Revenue', accountType: 'INCOME' },
  { code: 'PURCHASE_COGS', name: 'Purchases & Cost of Goods Sold', accountType: 'EXPENSE' },
  { code: 'OUTPUT_CGST', name: 'Output CGST Payable', accountType: 'LIABILITY' },
  { code: 'OUTPUT_SGST', name: 'Output SGST Payable', accountType: 'LIABILITY' },
  { code: 'OUTPUT_IGST', name: 'Output IGST Payable', accountType: 'LIABILITY' },
  { code: 'OUTPUT_CESS', name: 'Output GST Cess Payable', accountType: 'LIABILITY' },
  { code: 'INPUT_CGST', name: 'Input CGST (ITC)', accountType: 'ASSET' },
  { code: 'INPUT_SGST', name: 'Input SGST (ITC)', accountType: 'ASSET' },
  { code: 'INPUT_IGST', name: 'Input IGST (ITC)', accountType: 'ASSET' },
  { code: 'INPUT_CESS', name: 'Input GST Cess (ITC)', accountType: 'ASSET' },
  { code: 'EXPENSE_GENERAL', name: 'Operating Expenses', accountType: 'EXPENSE' },
  { code: 'ROUND_OFF', name: 'Invoice Round-Off', accountType: 'EXPENSE' },
  { code: 'OPENING_EQUITY', name: 'Opening Balance Equity', accountType: 'EQUITY' },
] as const;

export class UnbalancedJournalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnbalancedJournalError';
  }
}

export interface JournalLineInput {
  accountCode: SystemAccountCode;
  partyId?: string | null;
  debitPaise: number;
  creditPaise: number;
}

export interface PostJournalInput {
  workspaceId: string;
  entryDate: number;
  refType: JournalRefType;
  refId?: string | null;
  reversedEntryId?: string | null;
  partyId?: string | null;
  narration: string;
  createdByRole?: 'OWNER' | 'STAFF';
  lines: JournalLineInput[];
}

export interface PartyBalanceSnapshot {
  netBalancePaise: number;
  totalDebitPaise: number;
  totalCreditPaise: number;
  lastEntryAt: number | null;
}

/**
 * Ensures all system Chart of Accounts rows exist for the workspace.
 * Safe to call repeatedly inside or outside a transaction.
 */
export function ensureSystemAccounts(
  dbCtx: DatabaseContext,
  workspaceId: string,
): Map<SystemAccountCode, string> {
  const existing = dbCtx.db
    .select()
    .from(schema.accounts)
    .where(eq(schema.accounts.workspaceId, workspaceId))
    .all();

  const map = new Map<SystemAccountCode, string>();
  for (const row of existing) {
    map.set(row.code as SystemAccountCode, row.id);
  }

  for (const seed of SYSTEM_ACCOUNTS) {
    if (!map.has(seed.code)) {
      const id = `acct_${workspaceId}_${seed.code}`;
      dbCtx.sqlite
        .prepare(
          `INSERT OR IGNORE INTO accounts (id, workspace_id, code, name, account_type) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(id, workspaceId, seed.code, seed.name, seed.accountType);
      map.set(seed.code, id);
    }
  }

  return map;
}

/**
 * Recomputes a single party's exact Khata balance directly from immutable journal_lines
 * posted to ACCOUNTS_RECEIVABLE and ACCOUNTS_PAYABLE.
 * Convention: netBalancePaise > 0 => Receivable (Lena Hai); < 0 => Payable (Dena Hai).
 */
export function recomputePartyBalanceFromJournal(
  dbCtx: DatabaseContext,
  workspaceId: string,
  partyId: string,
): PartyBalanceSnapshot {
  const row = dbCtx.sqlite
    .prepare<
      [string, string],
      {
        total_debit: number | null;
        total_credit: number | null;
        last_entry_at: number | null;
      }
    >(
      `
      SELECT
        COALESCE(SUM(jl.debit_paise), 0) AS total_debit,
        COALESCE(SUM(jl.credit_paise), 0) AS total_credit,
        MAX(je.entry_date) AS last_entry_at
      FROM journal_lines jl
      INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
      INNER JOIN accounts a ON a.id = jl.account_id
      WHERE je.workspace_id = ?
        AND jl.party_id = ?
        AND a.code IN ('ACCOUNTS_RECEIVABLE', 'ACCOUNTS_PAYABLE')
      `,
    )
    .get(workspaceId, partyId);

  const totalDebitPaise = Number(row?.total_debit ?? 0);
  const totalCreditPaise = Number(row?.total_credit ?? 0);
  return {
    netBalancePaise: totalDebitPaise - totalCreditPaise,
    totalDebitPaise,
    totalCreditPaise,
    lastEntryAt: row?.last_entry_at ?? null,
  };
}

export function refreshPartyBalanceCacheInTx(
  dbCtx: DatabaseContext,
  workspaceId: string,
  partyId: string,
  nowMs: number = Date.now(),
): PartyBalanceSnapshot {
  const snap = recomputePartyBalanceFromJournal(dbCtx, workspaceId, partyId);
  dbCtx.sqlite
    .prepare(
      `
      INSERT INTO party_balance_cache (
        party_id, workspace_id, net_balance_paise, total_debit_paise, total_credit_paise, last_entry_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(party_id) DO UPDATE SET
        net_balance_paise = excluded.net_balance_paise,
        total_debit_paise = excluded.total_debit_paise,
        total_credit_paise = excluded.total_credit_paise,
        last_entry_at = excluded.last_entry_at,
        updated_at = excluded.updated_at
      `,
    )
    .run(
      partyId,
      workspaceId,
      snap.netBalancePaise,
      snap.totalDebitPaise,
      snap.totalCreditPaise,
      snap.lastEntryAt,
      nowMs,
    );
  return snap;
}

/**
 * Rebuilds party_balance_cache for every party in a workspace from immutable journal_lines.
 */
export function rebuildAllPartyBalanceCaches(dbCtx: DatabaseContext, workspaceId: string): void {
  const tx = dbCtx.sqlite.transaction(() => {
    const partyRows = dbCtx.db
      .select({ id: schema.parties.id })
      .from(schema.parties)
      .where(eq(schema.parties.workspaceId, workspaceId))
      .all();
    const now = Date.now();
    for (const p of partyRows) {
      refreshPartyBalanceCacheInTx(dbCtx, workspaceId, p.id, now);
    }
  });
  tx();
}

/**
 * Core invariant validator + writer intended to be called inside an active SQLite transaction.
 * Asserts:
 *  - >= 2 lines
 *  - all amounts are non-negative integer paise
 *  - every line has strictly one non-zero side (debit OR credit)
 *  - SUM(debit_paise) === SUM(credit_paise)
 */
export function postJournalEntryInTx(dbCtx: DatabaseContext, input: PostJournalInput): string {
  if (input.lines.length < 2) {
    throw new UnbalancedJournalError('A double-entry journal must contain at least 2 lines.');
  }

  let totalDebit = 0;
  let totalCredit = 0;

  for (let i = 0; i < input.lines.length; i += 1) {
    const line = input.lines[i]!;
    if (!Number.isInteger(line.debitPaise) || !Number.isInteger(line.creditPaise)) {
      throw new UnbalancedJournalError(
        `Journal line ${i} must use integer paise (got debit=${line.debitPaise}, credit=${line.creditPaise}).`,
      );
    }
    if (line.debitPaise < 0 || line.creditPaise < 0) {
      throw new UnbalancedJournalError(`Journal line ${i} cannot contain negative amounts.`);
    }
    if ((line.debitPaise === 0 && line.creditPaise === 0) || (line.debitPaise > 0 && line.creditPaise > 0)) {
      throw new UnbalancedJournalError(
        `Journal line ${i} must have exactly one positive side (debit OR credit).`,
      );
    }
    totalDebit += line.debitPaise;
    totalCredit += line.creditPaise;
  }

  if (totalDebit !== totalCredit || totalDebit <= 0) {
    throw new UnbalancedJournalError(
      `Unbalanced journal entry: SUM(debit)=${totalDebit} paise !== SUM(credit)=${totalCredit} paise.`,
    );
  }

  const accountMap = ensureSystemAccounts(dbCtx, input.workspaceId);
  const now = Date.now();
  const entryId = generateUuidV7(now);
  const hlcTs = nextHlcTimestamp(dbCtx.deviceId, now);

  dbCtx.db
    .insert(schema.journalEntries)
    .values({
      id: entryId,
      workspaceId: input.workspaceId,
      entryDate: input.entryDate,
      refType: input.refType,
      refId: input.refId ?? null,
      reversedEntryId: input.reversedEntryId ?? null,
      partyId: input.partyId ?? null,
      narration: input.narration,
      createdByRole: input.createdByRole ?? 'OWNER',
      deviceId: dbCtx.deviceId,
      hlcTs,
      createdAt: now,
    })
    .run();

  const affectedParties = new Set<string>();
  if (input.partyId) {
    affectedParties.add(input.partyId);
  }

  for (const line of input.lines) {
    const accountId = accountMap.get(line.accountCode);
    if (!accountId) {
      throw new Error(`System account missing for code: ${line.accountCode}`);
    }
    const linePartyId = line.partyId ?? null;
    if (linePartyId) {
      affectedParties.add(linePartyId);
    }
    dbCtx.db
      .insert(schema.journalLines)
      .values({
        id: generateUuidV7(now),
        journalEntryId: entryId,
        accountId,
        partyId: linePartyId,
        debitPaise: line.debitPaise,
        creditPaise: line.creditPaise,
      })
      .run();
  }

  for (const partyId of affectedParties) {
    refreshPartyBalanceCacheInTx(dbCtx, input.workspaceId, partyId, now);
  }

  return entryId;
}

/**
 * Atomic standalone wrapper around postJournalEntryInTx.
 */
export function postJournalEntry(dbCtx: DatabaseContext, input: PostJournalInput): string {
  const tx = dbCtx.sqlite.transaction(() => postJournalEntryInTx(dbCtx, input));
  return tx();
}

/**
 * Appends an exact mirror reversal entry for an existing immutable journal entry.
 * Refuses to double-reverse an already-reversed entry.
 */
export function reverseJournalEntryInTx(
  dbCtx: DatabaseContext,
  params: {
    workspaceId: string;
    originalEntryId: string;
    reason: string;
    entryDate?: number;
    createdByRole?: 'OWNER' | 'STAFF';
  },
): string {
  const original = dbCtx.db
    .select()
    .from(schema.journalEntries)
    .where(
      and(
        eq(schema.journalEntries.id, params.originalEntryId),
        eq(schema.journalEntries.workspaceId, params.workspaceId),
      ),
    )
    .get();

  if (!original) {
    throw new Error(`Journal entry not found: ${params.originalEntryId}`);
  }

  const alreadyReversed = dbCtx.db
    .select({ id: schema.journalEntries.id })
    .from(schema.journalEntries)
    .where(eq(schema.journalEntries.reversedEntryId, original.id))
    .get();

  if (alreadyReversed) {
    throw new Error(`Journal entry ${original.id} has already been reversed.`);
  }

  const originalLines = dbCtx.sqlite
    .prepare<
      [string],
      {
        code: SystemAccountCode;
        party_id: string | null;
        debit_paise: number;
        credit_paise: number;
      }
    >(
      `
      SELECT a.code, jl.party_id, jl.debit_paise, jl.credit_paise
      FROM journal_lines jl
      INNER JOIN accounts a ON a.id = jl.account_id
      WHERE jl.journal_entry_id = ?
      `,
    )
    .all(original.id);

  if (originalLines.length < 2) {
    throw new Error(`Corrupt journal entry ${original.id}: fewer than 2 lines.`);
  }

  return postJournalEntryInTx(dbCtx, {
    workspaceId: params.workspaceId,
    entryDate: params.entryDate ?? Date.now(),
    refType: 'REVERSAL',
    refId: original.refId,
    reversedEntryId: original.id,
    partyId: original.partyId,
    narration: `Reversal: ${params.reason}${original.narration ? ` (${original.narration})` : ''}`,
    createdByRole: params.createdByRole ?? 'OWNER',
    lines: originalLines.map((l) => ({
      accountCode: l.code,
      partyId: l.party_id,
      debitPaise: l.credit_paise,
      creditPaise: l.debit_paise,
    })),
  });
}
