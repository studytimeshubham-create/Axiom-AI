import { and, eq, isNull } from 'drizzle-orm';
import * as schema from '@axiom/shared/schema';
import {
  CreatePartyInputSchema,
  generateUuidV7,
  KhataStatementRowDtoSchema,
  KhataSummaryDtoSchema,
  ListPartiesInputSchema,
  nextHlcTimestamp,
  PartyStatementDtoSchema,
  PartyWithBalanceDtoSchema,
  RecordPaymentInputSchema,
  UpdatePartyInputSchema,
  VoidPaymentInputSchema,
  type AgeingBucketsDto,
  type CreatePartyInput,
  type KhataSummaryDto,
  type ListPartiesInput,
  type PartyStatementDto,
  type PartyWithBalanceDto,
  type PaymentMode,
  type RecordPaymentInput,
  type UpdatePartyInput,
  type VoidPaymentInput,
} from '@axiom/shared';
import type { DatabaseContext } from '../db/database';
import { requireActiveWorkspace } from './workspaceService';
import {
  postJournalEntryInTx,
  refreshPartyBalanceCacheInTx,
  reverseJournalEntryInTx,
  type SystemAccountCode,
} from './ledgerEngine';

const MS_PER_DAY = 86_400_000;

interface RawPartyRow {
  id: string;
  workspace_id: string;
  name: string;
  party_type: string;
  phone: string;
  gstin: string | null;
  state_code: string;
  billing_address: string;
  opening_balance_paise: number;
  credit_limit_paise: number;
  notes: string;
  updated_at: number;
  net_balance_paise: number;
  last_entry_at: number | null;
}

function mapRawParty(row: RawPartyRow): PartyWithBalanceDto {
  const netBalancePaise = Number(row.net_balance_paise ?? 0);
  const creditLimitPaise = Number(row.credit_limit_paise ?? 0);
  const overCreditLimit = creditLimitPaise > 0 && netBalancePaise > creditLimitPaise;
  return PartyWithBalanceDtoSchema.parse({
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    partyType: row.party_type,
    phone: row.phone,
    gstin: row.gstin,
    stateCode: row.state_code,
    billingAddress: row.billing_address,
    openingBalancePaise: row.opening_balance_paise,
    creditLimitPaise,
    notes: row.notes,
    netBalancePaise,
    overCreditLimit,
    lastEntryAt: row.last_entry_at ?? null,
    updatedAt: row.updated_at,
  });
}

function getPartyWithBalanceById(
  dbCtx: DatabaseContext,
  workspaceId: string,
  partyId: string,
): PartyWithBalanceDto {
  const row = dbCtx.sqlite
    .prepare<[string, string], RawPartyRow>(
      `
      SELECT
        p.id, p.workspace_id, p.name, p.party_type, p.phone, p.gstin,
        p.state_code, p.billing_address, p.opening_balance_paise,
        p.credit_limit_paise, p.notes, p.updated_at,
        COALESCE(c.net_balance_paise, 0) AS net_balance_paise,
        c.last_entry_at
      FROM parties p
      LEFT JOIN party_balance_cache c ON c.party_id = p.id
      WHERE p.workspace_id = ? AND p.id = ? AND p.deleted_at IS NULL
      LIMIT 1
      `,
    )
    .get(workspaceId, partyId);

  if (!row) {
    throw new Error(`Party not found: ${partyId}`);
  }
  return mapRawParty(row);
}

function paymentModeToAccountCode(mode: PaymentMode): SystemAccountCode {
  return mode === 'CASH' ? 'CASH' : 'BANK_UPI';
}

export function createParty(
  dbCtx: DatabaseContext,
  rawInput: CreatePartyInput,
): PartyWithBalanceDto {
  const input = CreatePartyInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const now = Date.now();
  const partyId = generateUuidV7(now);
  const hlcTs = nextHlcTimestamp(dbCtx.deviceId, now);
  const normalizedGstin = (input.gstin ?? '').trim().toUpperCase() || null;

  const tx = dbCtx.sqlite.transaction(() => {
    dbCtx.db
      .insert(schema.parties)
      .values({
        id: partyId,
        workspaceId: ws.id,
        name: input.name,
        nameLower: input.name.toLowerCase(),
        partyType: input.partyType,
        phone: input.phone,
        gstin: normalizedGstin,
        stateCode: input.stateCode,
        billingAddress: input.billingAddress,
        openingBalancePaise: input.openingBalancePaise,
        creditLimitPaise: input.creditLimitPaise,
        notes: input.notes,
        hlcTs,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    if (input.openingBalancePaise > 0) {
      // Customer owes shop (Lena Hai / Receivable)
      postJournalEntryInTx(dbCtx, {
        workspaceId: ws.id,
        entryDate: now,
        refType: 'OPENING_BALANCE',
        refId: partyId,
        partyId,
        narration: 'Opening balance (Receivable / Lena Hai)',
        lines: [
          {
            accountCode: 'ACCOUNTS_RECEIVABLE',
            partyId,
            debitPaise: input.openingBalancePaise,
            creditPaise: 0,
          },
          {
            accountCode: 'OPENING_EQUITY',
            partyId: null,
            debitPaise: 0,
            creditPaise: input.openingBalancePaise,
          },
        ],
      });
    } else if (input.openingBalancePaise < 0) {
      // Shop owes party (Dena Hai / Payable)
      const absAmount = Math.abs(input.openingBalancePaise);
      postJournalEntryInTx(dbCtx, {
        workspaceId: ws.id,
        entryDate: now,
        refType: 'OPENING_BALANCE',
        refId: partyId,
        partyId,
        narration: 'Opening balance (Payable / Dena Hai)',
        lines: [
          {
            accountCode: 'OPENING_EQUITY',
            partyId: null,
            debitPaise: absAmount,
            creditPaise: 0,
          },
          {
            accountCode: 'ACCOUNTS_PAYABLE',
            partyId,
            debitPaise: 0,
            creditPaise: absAmount,
          },
        ],
      });
    } else {
      refreshPartyBalanceCacheInTx(dbCtx, ws.id, partyId, now);
    }
  });

  tx();
  return getPartyWithBalanceById(dbCtx, ws.id, partyId);
}

export function updateParty(
  dbCtx: DatabaseContext,
  rawInput: UpdatePartyInput,
): PartyWithBalanceDto {
  const input = UpdatePartyInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const now = Date.now();
  const hlcTs = nextHlcTimestamp(dbCtx.deviceId, now);
  const normalizedGstin = (input.gstin ?? '').trim().toUpperCase() || null;

  const result = dbCtx.db
    .update(schema.parties)
    .set({
      name: input.name,
      nameLower: input.name.toLowerCase(),
      partyType: input.partyType,
      phone: input.phone,
      gstin: normalizedGstin,
      stateCode: input.stateCode,
      billingAddress: input.billingAddress,
      creditLimitPaise: input.creditLimitPaise,
      notes: input.notes,
      hlcTs,
      updatedAt: now,
    })
    .where(
      and(
        eq(schema.parties.id, input.id),
        eq(schema.parties.workspaceId, ws.id),
        isNull(schema.parties.deletedAt),
      ),
    )
    .run();

  if (result.changes === 0) {
    throw new Error(`Party not found: ${input.id}`);
  }
  return getPartyWithBalanceById(dbCtx, ws.id, input.id);
}

export function softDeleteParty(dbCtx: DatabaseContext, rawId: { id: string }): { ok: true } {
  const ws = requireActiveWorkspace(dbCtx);
  const party = getPartyWithBalanceById(dbCtx, ws.id, rawId.id);
  if (party.netBalancePaise !== 0) {
    throw new Error(
      'Cannot delete a party with a non-zero Khata balance. Settle or void outstanding entries first.',
    );
  }
  const now = Date.now();
  dbCtx.db
    .update(schema.parties)
    .set({
      deletedAt: now,
      hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
      updatedAt: now,
    })
    .where(and(eq(schema.parties.id, party.id), eq(schema.parties.workspaceId, ws.id)))
    .run();
  return { ok: true };
}

export function listParties(
  dbCtx: DatabaseContext,
  rawInput: ListPartiesInput = {},
): PartyWithBalanceDto[] {
  const input = ListPartiesInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const limit = input.limit ?? 300;
  const query = (input.query ?? '').trim().toLowerCase();

  let sql = `
    SELECT
      p.id, p.workspace_id, p.name, p.party_type, p.phone, p.gstin,
      p.state_code, p.billing_address, p.opening_balance_paise,
      p.credit_limit_paise, p.notes, p.updated_at,
      COALESCE(c.net_balance_paise, 0) AS net_balance_paise,
      c.last_entry_at
    FROM parties p
    LEFT JOIN party_balance_cache c ON c.party_id = p.id
    WHERE p.workspace_id = ? AND p.deleted_at IS NULL
  `;
  const params: Array<string | number> = [ws.id];

  if (input.partyType && input.partyType !== 'ALL') {
    if (input.partyType === 'CUSTOMER') {
      sql += ` AND p.party_type IN ('CUSTOMER', 'BOTH')`;
    } else if (input.partyType === 'SUPPLIER') {
      sql += ` AND p.party_type IN ('SUPPLIER', 'BOTH')`;
    } else {
      sql += ` AND p.party_type = ?`;
      params.push(input.partyType);
    }
  }

  if (input.balanceFilter === 'RECEIVABLE') {
    sql += ` AND COALESCE(c.net_balance_paise, 0) > 0`;
  } else if (input.balanceFilter === 'PAYABLE') {
    sql += ` AND COALESCE(c.net_balance_paise, 0) < 0`;
  }

  if (query) {
    const like = `%${query}%`;
    sql += ` AND (p.name_lower LIKE ? OR p.phone LIKE ? OR LOWER(COALESCE(p.gstin, '')) LIKE ?)`;
    params.push(like, like, like);
  }

  sql += ` ORDER BY ABS(COALESCE(c.net_balance_paise, 0)) DESC, p.name_lower ASC LIMIT ?`;
  params.push(limit);

  const rows = dbCtx.sqlite.prepare(sql).all(...params) as RawPartyRow[];
  return rows.map(mapRawParty);
}

/**
 * Records a standalone Jama (Payment IN) or Udhar/Payout (Payment OUT) and posts
 * an immutable balanced double-entry journal entry atomically.
 */
export function recordPayment(
  dbCtx: DatabaseContext,
  rawInput: RecordPaymentInput,
  createdByRole: 'OWNER' | 'STAFF' = 'OWNER',
): { paymentId: string; journalEntryId: string; party: PartyWithBalanceDto } {
  const input = RecordPaymentInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const party = getPartyWithBalanceById(dbCtx, ws.id, input.partyId);

  const now = Date.now();
  const paymentDate = input.paymentDate ?? now;
  const paymentId = generateUuidV7(now);
  const hlcTs = nextHlcTimestamp(dbCtx.deviceId, now);
  const cashOrBankAccount = paymentModeToAccountCode(input.mode);

  // Use ACCOUNTS_PAYABLE for pure suppliers, ACCOUNTS_RECEIVABLE otherwise;
  // both aggregate cleanly into party net Khata balance.
  const partyControlAccount: SystemAccountCode =
    party.partyType === 'SUPPLIER' ? 'ACCOUNTS_PAYABLE' : 'ACCOUNTS_RECEIVABLE';

  const defaultNarration =
    input.direction === 'IN'
      ? `Payment received (Jama) via ${input.mode}`
      : `Payment given (Udhar / Payout) via ${input.mode}`;
  const narration = input.notes
    ? `${defaultNarration} — ${input.notes}`
    : input.referenceNo
      ? `${defaultNarration} · Ref ${input.referenceNo}`
      : defaultNarration;

  let journalEntryId = '';

  const tx = dbCtx.sqlite.transaction(() => {
    journalEntryId = postJournalEntryInTx(dbCtx, {
      workspaceId: ws.id,
      entryDate: paymentDate,
      refType: input.direction === 'IN' ? 'PAYMENT_IN' : 'PAYMENT_OUT',
      refId: paymentId,
      partyId: party.id,
      narration,
      createdByRole,
      lines:
        input.direction === 'IN'
          ? [
              {
                accountCode: cashOrBankAccount,
                partyId: null,
                debitPaise: input.amountPaise,
                creditPaise: 0,
              },
              {
                accountCode: partyControlAccount,
                partyId: party.id,
                debitPaise: 0,
                creditPaise: input.amountPaise,
              },
            ]
          : [
              {
                accountCode: partyControlAccount,
                partyId: party.id,
                debitPaise: input.amountPaise,
                creditPaise: 0,
              },
              {
                accountCode: cashOrBankAccount,
                partyId: null,
                debitPaise: 0,
                creditPaise: input.amountPaise,
              },
            ],
    });

    dbCtx.db
      .insert(schema.payments)
      .values({
        id: paymentId,
        workspaceId: ws.id,
        direction: input.direction,
        partyId: party.id,
        paymentDate,
        mode: input.mode,
        amountPaise: input.amountPaise,
        referenceNo: input.referenceNo,
        notes: input.notes,
        status: 'POSTED',
        journalEntryId,
        reversalEntryId: null,
        hlcTs,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  tx();

  return {
    paymentId,
    journalEntryId,
    party: getPartyWithBalanceById(dbCtx, ws.id, party.id),
  };
}

/**
 * Voids a posted payment by marking status = VOIDED and appending a compensating
 * REVERSAL journal entry (never deletes history).
 */
export function voidPayment(
  dbCtx: DatabaseContext,
  rawInput: VoidPaymentInput,
  createdByRole: 'OWNER' | 'STAFF' = 'OWNER',
): { reversalEntryId: string; party: PartyWithBalanceDto } {
  const input = VoidPaymentInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);

  const payment = dbCtx.db
    .select()
    .from(schema.payments)
    .where(and(eq(schema.payments.id, input.paymentId), eq(schema.payments.workspaceId, ws.id)))
    .get();

  if (!payment) {
    throw new Error(`Payment not found: ${input.paymentId}`);
  }
  if (payment.status === 'VOIDED') {
    throw new Error('This payment has already been voided.');
  }

  let reversalEntryId = '';
  const now = Date.now();

  const tx = dbCtx.sqlite.transaction(() => {
    reversalEntryId = reverseJournalEntryInTx(dbCtx, {
      workspaceId: ws.id,
      originalEntryId: payment.journalEntryId,
      reason: input.reason,
      entryDate: now,
      createdByRole,
    });

    dbCtx.db
      .update(schema.payments)
      .set({
        status: 'VOIDED',
        reversalEntryId,
        hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
        updatedAt: now,
      })
      .where(eq(schema.payments.id, payment.id))
      .run();
  });

  tx();

  return {
    reversalEntryId,
    party: getPartyWithBalanceById(dbCtx, ws.id, payment.partyId),
  };
}

/**
 * Returns chronological running-balance Khata statement for a party.
 */
export function getPartyStatement(
  dbCtx: DatabaseContext,
  partyId: string,
): PartyStatementDto {
  const ws = requireActiveWorkspace(dbCtx);
  const party = getPartyWithBalanceById(dbCtx, ws.id, partyId);

  const rows = dbCtx.sqlite
    .prepare<
      [string, string],
      {
        journal_entry_id: string;
        entry_date: number;
        ref_type: string;
        ref_id: string | null;
        reversed_entry_id: string | null;
        narration: string;
        debit_paise: number;
        credit_paise: number;
        payment_mode: string | null;
        payment_status: string | null;
        reference_no: string | null;
      }
    >(
      `
      SELECT
        je.id AS journal_entry_id,
        je.entry_date,
        je.ref_type,
        je.ref_id,
        je.reversed_entry_id,
        je.narration,
        SUM(jl.debit_paise) AS debit_paise,
        SUM(jl.credit_paise) AS credit_paise,
        p.mode AS payment_mode,
        p.status AS payment_status,
        p.reference_no AS reference_no
      FROM journal_lines jl
      INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
      INNER JOIN accounts a ON a.id = jl.account_id
      LEFT JOIN payments p ON p.id = je.ref_id AND je.ref_type IN ('PAYMENT_IN', 'PAYMENT_OUT')
      WHERE je.workspace_id = ?
        AND jl.party_id = ?
        AND a.code IN ('ACCOUNTS_RECEIVABLE', 'ACCOUNTS_PAYABLE')
      GROUP BY je.id
      ORDER BY je.entry_date ASC, je.created_at ASC, je.id ASC
      `,
    )
    .all(ws.id, party.id);

  let runningBalance = 0;
  let totalDebit = 0;
  let totalCredit = 0;

  const entries = rows.map((r) => {
    const debit = Number(r.debit_paise ?? 0);
    const credit = Number(r.credit_paise ?? 0);
    totalDebit += debit;
    totalCredit += credit;
    runningBalance += debit - credit;

    const isPayment = r.ref_type === 'PAYMENT_IN' || r.ref_type === 'PAYMENT_OUT';
    const canVoidPayment = isPayment && r.payment_status === 'POSTED';

    return KhataStatementRowDtoSchema.parse({
      journalEntryId: r.journal_entry_id,
      entryDate: r.entry_date,
      refType: r.ref_type,
      refId: r.ref_id,
      reversedEntryId: r.reversed_entry_id,
      narration: r.narration,
      debitPaise: debit,
      creditPaise: credit,
      runningBalancePaise: runningBalance,
      paymentMode: r.payment_mode,
      paymentStatus: r.payment_status,
      referenceNo: r.reference_no,
      canVoidPayment,
    });
  });

  return PartyStatementDtoSchema.parse({
    party,
    entries,
    totalDebitPaise: totalDebit,
    totalCreditPaise: totalCredit,
    closingBalancePaise: runningBalance,
  });
}

/**
 * Computes workspace-wide Khata totals and Receivables/Payables Ageing Buckets (0–30, 31–60, 60+ days).
 * Uses FIFO ageing of each party's open net balance against their latest debit/credit entries.
 */
export function getKhataSummary(
  dbCtx: DatabaseContext,
  nowMs: number = Date.now(),
): KhataSummaryDto {
  const ws = requireActiveWorkspace(dbCtx);

  const partyRows = dbCtx.sqlite
    .prepare<
      [string],
      {
        id: string;
        party_type: string;
        net_balance_paise: number;
      }
    >(
      `
      SELECT p.id, p.party_type, COALESCE(c.net_balance_paise, 0) AS net_balance_paise
      FROM parties p
      LEFT JOIN party_balance_cache c ON c.party_id = p.id
      WHERE p.workspace_id = ? AND p.deleted_at IS NULL
      `,
    )
    .all(ws.id);

  let customerCount = 0;
  let supplierCount = 0;
  let totalReceivablePaise = 0;
  let totalPayablePaise = 0;

  const receivableAgeing: AgeingBucketsDto = {
    days0To30Paise: 0,
    days31To60Paise: 0,
    days60PlusPaise: 0,
  };
  const payableAgeing: AgeingBucketsDto = {
    days0To30Paise: 0,
    days31To60Paise: 0,
    days60PlusPaise: 0,
  };

  const recentEntriesStmt = dbCtx.sqlite.prepare<
    [string, string],
    { entry_date: number; debit_paise: number; credit_paise: number }
  >(
    `
    SELECT je.entry_date, SUM(jl.debit_paise) AS debit_paise, SUM(jl.credit_paise) AS credit_paise
    FROM journal_lines jl
    INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
    INNER JOIN accounts a ON a.id = jl.account_id
    WHERE je.workspace_id = ?
      AND jl.party_id = ?
      AND a.code IN ('ACCOUNTS_RECEIVABLE', 'ACCOUNTS_PAYABLE')
    GROUP BY je.id
    ORDER BY je.entry_date DESC, je.created_at DESC
    `,
  );

  function addToBucket(bucket: AgeingBucketsDto, ageDays: number, amount: number): void {
    if (ageDays <= 30) {
      bucket.days0To30Paise += amount;
    } else if (ageDays <= 60) {
      bucket.days31To60Paise += amount;
    } else {
      bucket.days60PlusPaise += amount;
    }
  }

  for (const p of partyRows) {
    if (p.party_type === 'CUSTOMER' || p.party_type === 'BOTH') customerCount += 1;
    if (p.party_type === 'SUPPLIER' || p.party_type === 'BOTH') supplierCount += 1;

    const net = Number(p.net_balance_paise ?? 0);
    if (net > 0) {
      totalReceivablePaise += net;
      let remaining = net;
      const lines = recentEntriesStmt.all(ws.id, p.id);
      for (const line of lines) {
        if (remaining <= 0) break;
        const charge = Number(line.debit_paise ?? 0);
        if (charge <= 0) continue;
        const alloc = Math.min(remaining, charge);
        const ageDays = Math.max(0, Math.floor((nowMs - line.entry_date) / MS_PER_DAY));
        addToBucket(receivableAgeing, ageDays, alloc);
        remaining -= alloc;
      }
      if (remaining > 0) {
        receivableAgeing.days0To30Paise += remaining;
      }
    } else if (net < 0) {
      const absPayable = Math.abs(net);
      totalPayablePaise += absPayable;
      let remaining = absPayable;
      const lines = recentEntriesStmt.all(ws.id, p.id);
      for (const line of lines) {
        if (remaining <= 0) break;
        const credit = Number(line.credit_paise ?? 0);
        if (credit <= 0) continue;
        const alloc = Math.min(remaining, credit);
        const ageDays = Math.max(0, Math.floor((nowMs - line.entry_date) / MS_PER_DAY));
        addToBucket(payableAgeing, ageDays, alloc);
        remaining -= alloc;
      }
      if (remaining > 0) {
        payableAgeing.days0To30Paise += remaining;
      }
    }
  }

  return KhataSummaryDtoSchema.parse({
    totalParties: partyRows.length,
    customerCount,
    supplierCount,
    totalReceivablePaise,
    totalPayablePaise,
    netPositionPaise: totalReceivablePaise - totalPayablePaise,
    receivableAgeing,
    payableAgeing,
  });
}
