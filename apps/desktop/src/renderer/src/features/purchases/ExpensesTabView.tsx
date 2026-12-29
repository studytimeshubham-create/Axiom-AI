import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Plus, RotateCcw, Wallet } from 'lucide-react';
import {
  formatIndianDate,
  formatPaiseToInr,
  parseRupeesToPaise,
  type ExpenseCategory,
  type PaymentMode,
} from '@axiom/shared';

const CATEGORIES: ExpenseCategory[] = [
  'RENT',
  'ELECTRICITY',
  'SALARY',
  'TRANSPORT',
  'PACKAGING',
  'MAINTENANCE',
  'MISC',
];

export function ExpensesTabView() {
  const queryClient = useQueryClient();
  const [category, setCategory] = useState<ExpenseCategory>('RENT');
  const [vendorName, setVendorName] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [gstStr, setGstStr] = useState('0');
  const [itcEligible, setItcEligible] = useState(false);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('CASH');
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: workspace } = useQuery({
    queryKey: ['workspace'],
    queryFn: () => window.axiom.workspace.get(),
  });

  const { data: expenses = [] } = useQuery({
    queryKey: ['expenses', 'list'],
    queryFn: () => window.axiom.expenses.list(),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      window.axiom.expenses.create({
        category,
        vendorName,
        expenseDate: dateStr ? new Date(`${dateStr}T12:00:00`).getTime() : Date.now(),
        amountPaise: parseRupeesToPaise(amountStr),
        gstPaise: parseRupeesToPaise(gstStr || '0'),
        itcEligible: workspace?.taxpayerType === 'REGULAR_GST' && itcEligible,
        paymentMode,
        referenceNo: '',
        notes,
      }),
    onSuccess: () => {
      setVendorName('');
      setAmountStr('');
      setGstStr('0');
      setNotes('');
      setErrorMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to save expense';
      setErrorMsg(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  const voidMutation = useMutation({
    mutationFn: (id: string) => window.axiom.expenses.void(id, 'Voided by user'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    createMutation.mutate();
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
      {/* Record Expense Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-3.5 rounded-3xl border border-outline-variant bg-surface-container-low p-5 self-start"
      >
        <div className="flex items-center gap-2">
          <Wallet className="h-5 w-5 text-primary" />
          <h3 className="text-base font-semibold text-on-surface">Record Shop Expense</h3>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-2xl bg-error-container px-3 py-2 text-xs text-on-error-container">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <label className="block space-y-1">
          <span className="text-xs font-medium text-on-surface-variant">Category *</span>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
            className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">Base Amount (₹) *</span>
            <input
              type="text"
              inputMode="decimal"
              required
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder="2000.00"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 tabular-nums text-sm font-semibold text-on-surface"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">GST Paid (₹)</span>
            <input
              type="text"
              inputMode="decimal"
              value={gstStr}
              onChange={(e) => setGstStr(e.target.value)}
              placeholder="0.00"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 tabular-nums text-sm text-on-surface"
            />
          </label>
        </div>

        {workspace?.taxpayerType === 'REGULAR_GST' && (
          <label className="flex cursor-pointer items-center gap-2 text-xs text-on-surface">
            <input
              type="checkbox"
              checked={itcEligible}
              onChange={(e) => setItcEligible(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>Claim GST as Eligible Input Tax Credit (ITC)</span>
          </label>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">Mode</span>
            <select
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface"
            >
              <option value="CASH">CASH</option>
              <option value="UPI">UPI</option>
              <option value="BANK">BANK</option>
              <option value="CHEQUE">CHEQUE</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">Date</span>
            <input
              type="date"
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface"
            />
          </label>
        </div>

        <input
          type="text"
          value={vendorName}
          onChange={(e) => setVendorName(e.target.value)}
          placeholder="Payee / Vendor (e.g., Torrent Power / Landlord)"
          className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
        />

        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Notes (e.g., December shop rent)"
          className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
        />

        <button
          type="submit"
          disabled={createMutation.isPending}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-primary py-2.5 text-sm font-medium text-on-primary hover:opacity-90 disabled:opacity-60"
        >
          <Plus className="h-4 w-4" />
          <span>{createMutation.isPending ? 'Saving...' : 'Save Expense'}</span>
        </button>
      </form>

      {/* Expense Ledger List */}
      <div className="overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low">
        <div className="border-b border-outline-variant bg-surface-container px-5 py-3 text-xs font-semibold text-on-surface">
          Recorded Expenses ({expenses.length})
        </div>
        {expenses.length === 0 ? (
          <div className="p-10 text-center text-xs text-on-surface-variant">
            No shop expenses recorded yet.
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-outline-variant text-[11px] text-on-surface-variant">
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Category &amp; Payee</th>
                <th className="px-4 py-2.5">Mode</th>
                <th className="px-4 py-2.5 text-right">Total</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {expenses.map((exp) => (
                <tr key={exp.id} className={exp.status === 'VOIDED' ? 'opacity-55' : ''}>
                  <td className="px-4 py-3 tabular-nums text-on-surface-variant">
                    {formatIndianDate(exp.expenseDate)}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-secondary-container px-2 py-0.5 text-[10px] font-semibold text-on-secondary-container">
                      {exp.category}
                    </span>
                    {exp.itcEligible && (
                      <span className="ml-1.5 rounded-full bg-receivable-container px-2 py-0.5 text-[10px] font-semibold text-receivable">
                        ITC
                      </span>
                    )}
                    <div className="mt-1 font-medium text-on-surface">
                      {exp.vendorName || exp.notes || 'Shop Overhead'}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-on-surface-variant">{exp.paymentMode}</td>
                  <td className="px-4 py-3 text-right tabular-nums font-semibold text-payable">
                    {formatPaiseToInr(exp.totalPaise)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {exp.status === 'POSTED' ? (
                      <button
                        type="button"
                        onClick={() => voidMutation.mutate(exp.id)}
                        className="inline-flex items-center gap-1 rounded-full border border-outline-variant px-2.5 py-1 text-[11px] text-on-surface-variant hover:border-payable hover:bg-payable-container hover:text-payable"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Void
                      </button>
                    ) : (
                      <span className="text-[10px] font-semibold text-payable">VOIDED</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
