import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatIndianDate, formatPaiseToInr } from '@axiom/shared';

type Preset = 'TODAY' | 'MONTH' | 'FY';

function computePresetRange(preset: Preset): { startDate: number; endDate: number } {
  const now = new Date();
  if (preset === 'TODAY') {
    return {
      startDate: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime(),
      endDate: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime(),
    };
  }
  if (preset === 'FY') {
    const startYear = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
    return {
      startDate: new Date(startYear, 3, 1, 0, 0, 0, 0).getTime(),
      endDate: new Date(startYear + 1, 2, 31, 23, 59, 59, 999).getTime(),
    };
  }
  return {
    startDate: new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime(),
    endDate: new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).getTime(),
  };
}

export function DaybookTabView() {
  const [preset, setPreset] = useState<Preset>('MONTH');
  const range = computePresetRange(preset);

  const { data: daybook } = useQuery({
    queryKey: ['reports', 'daybook', preset],
    queryFn: () => window.axiom.reports.getDaybook(range),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {(['TODAY', 'MONTH', 'FY'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPreset(p)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                preset === p
                  ? 'bg-primary text-on-primary'
                  : 'border border-outline-variant text-on-surface-variant hover:bg-surface-container-high'
              }`}
            >
              {p === 'TODAY' ? 'Today' : p === 'MONTH' ? 'This Month' : 'Current FY'}
            </button>
          ))}
        </div>
        <span className="text-xs text-on-surface-variant">
          {formatIndianDate(range.startDate)} – {formatIndianDate(range.endDate)}
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
          <div className="text-xs text-on-surface-variant">Cash In</div>
          <div className="mt-1 tabular-nums text-xl font-semibold text-receivable">
            {formatPaiseToInr(daybook?.totalCashInPaise ?? 0)}
          </div>
        </div>
        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
          <div className="text-xs text-on-surface-variant">Cash Out</div>
          <div className="mt-1 tabular-nums text-xl font-semibold text-payable">
            {formatPaiseToInr(daybook?.totalCashOutPaise ?? 0)}
          </div>
        </div>
        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
          <div className="text-xs text-on-surface-variant">UPI / Bank In</div>
          <div className="mt-1 tabular-nums text-xl font-semibold text-receivable">
            {formatPaiseToInr(daybook?.totalBankInPaise ?? 0)}
          </div>
        </div>
        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
          <div className="text-xs text-on-surface-variant">UPI / Bank Out</div>
          <div className="mt-1 tabular-nums text-xl font-semibold text-payable">
            {formatPaiseToInr(daybook?.totalBankOutPaise ?? 0)}
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-outline-variant bg-surface-container text-[11px] font-semibold text-on-surface-variant">
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Particulars / Party</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3 text-right">Cash Flow</th>
              <th className="px-4 py-3 text-right">Bank / UPI Flow</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {(daybook?.entries ?? []).length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-on-surface-variant">
                  No ledger entries in this date range.
                </td>
              </tr>
            ) : (
              daybook!.entries.map((entry) => (
                <tr key={entry.journalEntryId} className="hover:bg-surface-container/60">
                  <td className="px-4 py-3 tabular-nums text-on-surface-variant">
                    {formatIndianDate(entry.entryDate)}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded bg-surface-container-highest px-1.5 py-0.5 font-mono text-[10px] font-semibold text-on-surface">
                      {entry.refType}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-on-surface">{entry.narration}</div>
                    {entry.partyName && (
                      <div className="text-[10px] text-on-surface-variant">{entry.partyName}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums font-semibold text-on-surface">
                    {formatPaiseToInr(entry.amountPaise)}
                  </td>
                  <td
                    className={`px-4 py-3 text-right tabular-nums font-medium ${
                      entry.cashDeltaPaise > 0
                        ? 'text-receivable'
                        : entry.cashDeltaPaise < 0
                          ? 'text-payable'
                          : 'text-on-surface-variant'
                    }`}
                  >
                    {entry.cashDeltaPaise === 0
                      ? '—'
                      : `${entry.cashDeltaPaise > 0 ? '+' : ''}${formatPaiseToInr(entry.cashDeltaPaise)}`}
                  </td>
                  <td
                    className={`px-4 py-3 text-right tabular-nums font-medium ${
                      entry.bankUpiDeltaPaise > 0
                        ? 'text-receivable'
                        : entry.bankUpiDeltaPaise < 0
                          ? 'text-payable'
                          : 'text-on-surface-variant'
                    }`}
                  >
                    {entry.bankUpiDeltaPaise === 0
                      ? '—'
                      : `${entry.bankUpiDeltaPaise > 0 ? '+' : ''}${formatPaiseToInr(entry.bankUpiDeltaPaise)}`}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ProfitAndLossTabView() {
  const [preset, setPreset] = useState<Preset>('FY');
  const range = computePresetRange(preset);

  const { data: pnl } = useQuery({
    queryKey: ['reports', 'pnl', preset],
    queryFn: () => window.axiom.reports.getPnL(range),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {(['TODAY', 'MONTH', 'FY'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPreset(p)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                preset === p
                  ? 'bg-primary text-on-primary'
                  : 'border border-outline-variant text-on-surface-variant hover:bg-surface-container-high'
              }`}
            >
              {p === 'TODAY' ? 'Today' : p === 'MONTH' ? 'This Month' : 'Current FY'}
            </button>
          ))}
        </div>
        <span className="text-xs text-on-surface-variant">
          {formatIndianDate(range.startDate)} – {formatIndianDate(range.endDate)} · Excludes GST collected &amp; claimable ITC
        </span>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <section className="space-y-3 rounded-3xl border border-outline-variant bg-surface-container-low p-6 text-sm">
          <h3 className="text-base font-semibold text-on-surface">Profit &amp; Loss Statement</h3>
          <div className="space-y-2.5">
            <div className="flex justify-between rounded-xl bg-surface-container px-4 py-2.5">
              <span className="font-medium text-on-surface">Net Sales Revenue (ex-GST &amp; Returns)</span>
              <span className="tabular-nums font-semibold text-receivable">
                {formatPaiseToInr(pnl?.netSalesRevenuePaise ?? 0)}
              </span>
            </div>

            <div className="flex justify-between rounded-xl bg-surface-container px-4 py-2.5">
              <span className="text-on-surface-variant">Less: Purchases / COGS</span>
              <span className="tabular-nums font-medium text-payable">
                -{formatPaiseToInr(pnl?.purchaseCogsPaise ?? 0)}
              </span>
            </div>

            <div className="flex justify-between border-y border-outline-variant px-4 py-2.5 font-semibold text-on-surface">
              <span>Gross Profit</span>
              <span className="tabular-nums">{formatPaiseToInr(pnl?.grossProfitPaise ?? 0)}</span>
            </div>

            <div className="space-y-1.5 px-4 py-1">
              <div className="flex justify-between text-xs font-semibold text-on-surface-variant">
                <span>Less: Operating Expenses</span>
                <span className="tabular-nums text-payable">
                  -{formatPaiseToInr(pnl?.operatingExpensesPaise ?? 0)}
                </span>
              </div>
              {(pnl?.expensesByCategory ?? []).map((cat) => (
                <div key={cat.category} className="flex justify-between pl-4 text-xs text-on-surface-variant">
                  <span>{cat.category}</span>
                  <span className="tabular-nums">{formatPaiseToInr(cat.amountPaise)}</span>
                </div>
              ))}
            </div>

            <div className="flex justify-between rounded-2xl bg-primary-container px-4 py-3.5 text-base font-bold text-on-primary-container">
              <span>Net Profit / (Loss)</span>
              <span className="tabular-nums">{formatPaiseToInr(pnl?.netProfitPaise ?? 0)}</span>
            </div>
          </div>
        </section>

        <section className="space-y-3 rounded-3xl border border-outline-variant bg-surface-container-low p-5 self-start text-xs">
          <h3 className="text-sm font-semibold text-on-surface">GST Liability vs. ITC Snapshot</h3>
          <div className="space-y-2">
            <div className="flex justify-between rounded-xl bg-surface-container p-3">
              <span className="text-on-surface-variant">Output GST Collected</span>
              <span className="tabular-nums font-semibold text-on-surface">
                {formatPaiseToInr(pnl?.outputGstCollectedPaise ?? 0)}
              </span>
            </div>
            <div className="flex justify-between rounded-xl bg-surface-container p-3">
              <span className="text-on-surface-variant">Eligible Input ITC</span>
              <span className="tabular-nums font-semibold text-receivable">
                {formatPaiseToInr(pnl?.eligibleInputItcPaise ?? 0)}
              </span>
            </div>
            <div className="flex justify-between rounded-xl bg-secondary-container p-3 font-semibold text-on-secondary-container">
              <span>Est. Net GST Payable</span>
              <span className="tabular-nums">
                {formatPaiseToInr(
                  Math.max(
                    0,
                    (pnl?.outputGstCollectedPaise ?? 0) - (pnl?.eligibleInputItcPaise ?? 0),
                  ),
                )}
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
