import { and, desc, eq } from 'drizzle-orm';
import * as schema from '@axiom/shared/schema';
import {
  CreateExpenseInputSchema,
  DateRangeInputSchema,
  DaybookEntryDtoSchema,
  DaybookReportDtoSchema,
  ExpenseDtoSchema,
  generateUuidV7,
  nextHlcTimestamp,
  ProfitAndLossDtoSchema,
  type CreateExpenseInput,
  type DateRangeInput,
  type DaybookReportDto,
  type ExpenseCategory,
  type ExpenseDto,
  type PaymentMode,
  type ProfitAndLossDto,
} from '@axiom/shared';
import type { DatabaseContext } from '../db/database';
import type { BlobStorageAdapter } from '../storage/blobStore';
import { requireActiveWorkspace } from './workspaceService';
import {
  postJournalEntryInTx,
  reverseJournalEntryInTx,
  type JournalLineInput,
  type SystemAccountCode,
} from './ledgerEngine';

function paymentModeAccount(mode: PaymentMode): SystemAccountCode {
  return mode === 'CASH' ? 'CASH' : 'BANK_UPI';
}

function toExpenseDto(row: schema.ExpenseRow): ExpenseDto {
  return ExpenseDtoSchema.parse({
    id: row.id,
    workspaceId: row.workspaceId,
    category: row.category,
    vendorName: row.vendorName,
    expenseDate: row.expenseDate,
    amountPaise: row.amountPaise,
    gstPaise: row.gstPaise,
    totalPaise: row.totalPaise,
    itcEligible: row.itcEligible === 1,
    paymentMode: row.paymentMode,
    referenceNo: row.referenceNo,
    receiptBlobKey: row.receiptBlobKey,
    notes: row.notes,
    status: row.status,
    createdAt: row.createdAt,
  });
}

export async function createExpense(
  dbCtx: DatabaseContext,
  blobStore: BlobStorageAdapter,
  rawInput: CreateExpenseInput,
  createdByRole: 'OWNER' | 'STAFF' = 'OWNER',
): Promise<ExpenseDto> {
  const input = CreateExpenseInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const now = Date.now();
  const expenseDate = input.expenseDate ?? now;
  const expenseId = generateUuidV7(now);
  const totalPaise = input.amountPaise + input.gstPaise;
  const claimItc = ws.taxpayerType === 'REGULAR_GST' && input.itcEligible && input.gstPaise > 0;

  let receiptBlobKey: string | null = null;
  if (input.receiptBase64 && input.receiptMimeType) {
    const ext = input.receiptMimeType.split('/')[1] ?? 'jpg';
    receiptBlobKey = `expenses/${expenseId}.${ext}`;
    await blobStore.put(receiptBlobKey, Buffer.from(input.receiptBase64, 'base64'));
  }

  const tx = dbCtx.sqlite.transaction(() => {
    const lines: JournalLineInput[] = [];
    if (claimItc) {
      lines.push({
        accountCode: 'EXPENSE_GENERAL',
        debitPaise: input.amountPaise,
        creditPaise: 0,
      });
      const half = Math.floor(input.gstPaise / 2);
      const other = input.gstPaise - half;
      if (half > 0) {
        lines.push({ accountCode: 'INPUT_CGST', debitPaise: half, creditPaise: 0 });
      }
      if (other > 0) {
        lines.push({ accountCode: 'INPUT_SGST', debitPaise: other, creditPaise: 0 });
      }
    } else {
      lines.push({
        accountCode: 'EXPENSE_GENERAL',
        debitPaise: totalPaise,
        creditPaise: 0,
      });
    }

    lines.push({
      accountCode: paymentModeAccount(input.paymentMode),
      debitPaise: 0,
      creditPaise: totalPaise,
    });

    const narration = [
      `Expense (${input.category})`,
      input.vendorName ? `— ${input.vendorName}` : '',
      input.notes ? `· ${input.notes}` : '',
    ]
      .filter(Boolean)
      .join(' ');

    const journalEntryId = postJournalEntryInTx(dbCtx, {
      workspaceId: ws.id,
      entryDate: expenseDate,
      refType: 'EXPENSE',
      refId: expenseId,
      partyId: null,
      narration,
      createdByRole,
      lines,
    });

    dbCtx.db
      .insert(schema.expenses)
      .values({
        id: expenseId,
        workspaceId: ws.id,
        category: input.category,
        vendorName: input.vendorName,
        expenseDate,
        amountPaise: input.amountPaise,
        gstPaise: input.gstPaise,
        totalPaise,
        itcEligible: claimItc ? 1 : 0,
        paymentMode: input.paymentMode,
        referenceNo: input.referenceNo,
        receiptBlobKey,
        notes: input.notes,
        status: 'POSTED',
        journalEntryId,
        reversalEntryId: null,
        hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  tx();
  const row = dbCtx.db.select().from(schema.expenses).where(eq(schema.expenses.id, expenseId)).get()!;
  return toExpenseDto(row);
}

export function listExpenses(dbCtx: DatabaseContext, limit = 150): ExpenseDto[] {
  const ws = requireActiveWorkspace(dbCtx);
  const rows = dbCtx.db
    .select()
    .from(schema.expenses)
    .where(eq(schema.expenses.workspaceId, ws.id))
    .orderBy(desc(schema.expenses.expenseDate), desc(schema.expenses.createdAt))
    .limit(limit)
    .all();

  return rows.map(toExpenseDto);
}

export function voidExpense(
  dbCtx: DatabaseContext,
  expenseId: string,
  reason = 'Voided by user',
  createdByRole: 'OWNER' | 'STAFF' = 'OWNER',
): ExpenseDto {
  const ws = requireActiveWorkspace(dbCtx);
  const tx = dbCtx.sqlite.transaction(() => {
    const exp = dbCtx.db
      .select()
      .from(schema.expenses)
      .where(and(eq(schema.expenses.id, expenseId), eq(schema.expenses.workspaceId, ws.id)))
      .get();

    if (!exp) throw new Error(`Expense not found: ${expenseId}`);
    if (exp.status === 'VOIDED') throw new Error('Expense is already voided.');

    const now = Date.now();
    const revId = reverseJournalEntryInTx(dbCtx, {
      workspaceId: ws.id,
      originalEntryId: exp.journalEntryId,
      reason: `Void expense (${exp.category}): ${reason}`,
      entryDate: now,
      createdByRole,
    });

    dbCtx.db
      .update(schema.expenses)
      .set({
        status: 'VOIDED',
        reversalEntryId: revId,
        hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
        updatedAt: now,
      })
      .where(eq(schema.expenses.id, exp.id))
      .run();
  });

  tx();
  const row = dbCtx.db.select().from(schema.expenses).where(eq(schema.expenses.id, expenseId)).get()!;
  return toExpenseDto(row);
}

function defaultCurrentMonthRange(): { startDate: number; endDate: number } {
  const now = new Date();
  const startDate = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime();
  const endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).getTime();
  return { startDate, endDate };
}

/**
 * Chronological Daybook across every financial activity with Cash & Bank/UPI flow totals.
 */
export function getDaybook(
  dbCtx: DatabaseContext,
  rawRange: DateRangeInput = {},
): DaybookReportDto {
  const range = DateRangeInputSchema.parse(rawRange);
  const ws = requireActiveWorkspace(dbCtx);
  const defaults = defaultCurrentMonthRange();
  const startDate = range.startDate ?? defaults.startDate;
  const endDate = range.endDate ?? defaults.endDate;

  const rows = dbCtx.sqlite
    .prepare<
      [string, number, number],
      {
        journal_entry_id: string;
        entry_date: number;
        ref_type: string;
        ref_id: string | null;
        party_name: string | null;
        narration: string;
        total_debit: number;
        cash_delta: number;
        bank_delta: number;
      }
    >(
      `
      SELECT
        je.id AS journal_entry_id,
        je.entry_date,
        je.ref_type,
        je.ref_id,
        p.name AS party_name,
        je.narration,
        SUM(jl.debit_paise) AS total_debit,
        SUM(CASE WHEN a.code = 'CASH' THEN jl.debit_paise - jl.credit_paise ELSE 0 END) AS cash_delta,
        SUM(CASE WHEN a.code = 'BANK_UPI' THEN jl.debit_paise - jl.credit_paise ELSE 0 END) AS bank_delta
      FROM journal_entries je
      INNER JOIN journal_lines jl ON jl.journal_entry_id = je.id
      INNER JOIN accounts a ON a.id = jl.account_id
      LEFT JOIN parties p ON p.id = je.party_id
      WHERE je.workspace_id = ?
        AND je.entry_date >= ?
        AND je.entry_date <= ?
      GROUP BY je.id
      ORDER BY je.entry_date DESC, je.created_at DESC
      `,
    )
    .all(ws.id, startDate, endDate);

  let totalCashInPaise = 0;
  let totalCashOutPaise = 0;
  let totalBankInPaise = 0;
  let totalBankOutPaise = 0;

  const entries = rows.map((r) => {
    const cashDelta = Number(r.cash_delta ?? 0);
    const bankDelta = Number(r.bank_delta ?? 0);
    if (cashDelta > 0) totalCashInPaise += cashDelta;
    else if (cashDelta < 0) totalCashOutPaise += Math.abs(cashDelta);

    if (bankDelta > 0) totalBankInPaise += bankDelta;
    else if (bankDelta < 0) totalBankOutPaise += Math.abs(bankDelta);

    return DaybookEntryDtoSchema.parse({
      journalEntryId: r.journal_entry_id,
      entryDate: r.entry_date,
      refType: r.ref_type,
      refId: r.ref_id,
      partyName: r.party_name ?? null,
      narration: r.narration,
      amountPaise: Number(r.total_debit ?? 0),
      cashDeltaPaise: cashDelta,
      bankUpiDeltaPaise: bankDelta,
    });
  });

  return DaybookReportDtoSchema.parse({
    startDate,
    endDate,
    totalCashInPaise,
    totalCashOutPaise,
    totalBankInPaise,
    totalBankOutPaise,
    entries,
  });
}

/**
 * Computes Profit & Loss directly from immutable double-entry ledger lines
 * (automatically excluding GST collected/claimable ITC and netting out Credit Notes & voids).
 */
export function getProfitAndLoss(
  dbCtx: DatabaseContext,
  rawRange: DateRangeInput = {},
): ProfitAndLossDto {
  const range = DateRangeInputSchema.parse(rawRange);
  const ws = requireActiveWorkspace(dbCtx);
  const defaults = defaultCurrentMonthRange();
  const startDate = range.startDate ?? defaults.startDate;
  const endDate = range.endDate ?? defaults.endDate;

  const accountRows = dbCtx.sqlite
    .prepare<[string, number, number], { code: string; debit: number; credit: number }>(
      `
      SELECT
        a.code,
        COALESCE(SUM(jl.debit_paise), 0) AS debit,
        COALESCE(SUM(jl.credit_paise), 0) AS credit
      FROM journal_lines jl
      INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
      INNER JOIN accounts a ON a.id = jl.account_id
      WHERE je.workspace_id = ?
        AND je.entry_date >= ?
        AND je.entry_date <= ?
      GROUP BY a.code
      `,
    )
    .all(ws.id, startDate, endDate);

  const byCode = new Map<string, { debit: number; credit: number }>();
  for (const r of accountRows) {
    byCode.set(r.code, { debit: Number(r.debit ?? 0), credit: Number(r.credit ?? 0) });
  }

  const netCredit = (code: string) => {
    const row = byCode.get(code);
    return row ? row.credit - row.debit : 0;
  };
  const netDebit = (code: string) => {
    const row = byCode.get(code);
    return row ? row.debit - row.credit : 0;
  };

  const netSalesRevenuePaise = netCredit('SALES_REVENUE');
  const purchaseCogsPaise = netDebit('PURCHASE_COGS');
  const grossProfitPaise = netSalesRevenuePaise - purchaseCogsPaise;
  const operatingExpensesPaise = netDebit('EXPENSE_GENERAL');
  const roundOffNetPaise = netDebit('ROUND_OFF'); // positive = net expense, negative = net gain
  const netProfitPaise = grossProfitPaise - operatingExpensesPaise - roundOffNetPaise;

  const outputGstCollectedPaise =
    netCredit('OUTPUT_CGST') +
    netCredit('OUTPUT_SGST') +
    netCredit('OUTPUT_IGST') +
    netCredit('OUTPUT_CESS');

  const eligibleInputItcPaise =
    netDebit('INPUT_CGST') +
    netDebit('INPUT_SGST') +
    netDebit('INPUT_IGST') +
    netDebit('INPUT_CESS');

  // Category-wise breakdown of active expenses (excluding claimable ITC)
  const expRows = dbCtx.sqlite
    .prepare<[string, number, number], { category: ExpenseCategory; total_cost: number }>(
      `
      SELECT
        category,
        SUM(CASE WHEN itc_eligible = 1 THEN amount_paise ELSE total_paise END) AS total_cost
      FROM expenses
      WHERE workspace_id = ?
        AND status = 'POSTED'
        AND expense_date >= ?
        AND expense_date <= ?
      GROUP BY category
      ORDER BY total_cost DESC
      `,
    )
    .all(ws.id, startDate, endDate);

  return ProfitAndLossDtoSchema.parse({
    startDate,
    endDate,
    netSalesRevenuePaise,
    purchaseCogsPaise,
    grossProfitPaise,
    operatingExpensesPaise,
    expensesByCategory: expRows.map((e) => ({
      category: e.category,
      amountPaise: Number(e.total_cost ?? 0),
    })),
    roundOffNetPaise,
    netProfitPaise,
    outputGstCollectedPaise,
    eligibleInputItcPaise,
  });
}
