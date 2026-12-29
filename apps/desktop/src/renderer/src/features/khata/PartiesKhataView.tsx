import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  formatIndianDate,
  formatPaiseToInr,
  getStateNameByCode,
  type PartyWithBalanceDto,
  type PaymentDirection,
} from '@axiom/shared';
import { useUiStore } from '../../store/uiStore';
import { PartyFormSheet } from './PartyFormSheet';
import { RecordPaymentModal } from './RecordPaymentModal';

type PartyFilter = 'ALL' | 'CUSTOMER' | 'SUPPLIER';
type BalanceFilter = 'ALL' | 'RECEIVABLE' | 'PAYABLE';

function formatPartyBalanceBadge(netPaise: number): {
  label: string;
  amount: string;
  className: string;
} {
  if (netPaise > 0) {
    return {
      label: 'Lena Hai',
      amount: formatPaiseToInr(netPaise),
      className: 'bg-receivable-container text-receivable',
    };
  }
  if (netPaise < 0) {
    return {
      label: 'Dena Hai',
      amount: formatPaiseToInr(Math.abs(netPaise)),
      className: 'bg-payable-container text-payable',
    };
  }
  return {
    label: 'Settled',
    amount: '₹0.00',
    className: 'bg-surface-container-highest text-on-surface-variant',
  };
}

export function PartiesKhataView() {
  const queryClient = useQueryClient();
  const { voiceNavTarget, clearVoiceNavTarget } = useUiStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [partyFilter, setPartyFilter] = useState<PartyFilter>('ALL');
  const [balanceFilter, setBalanceFilter] = useState<BalanceFilter>('ALL');
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(null);

  useEffect(() => {
    if (voiceNavTarget?.partyId) {
      setSelectedPartyId(voiceNavTarget.partyId);
      clearVoiceNavTarget();
    }
  }, [voiceNavTarget, clearVoiceNavTarget]);
  const [sheetState, setSheetState] = useState<{ open: boolean; party: PartyWithBalanceDto | null }>({
    open: false,
    party: null,
  });
  const [paymentModal, setPaymentModal] = useState<{
    party: PartyWithBalanceDto;
    direction: PaymentDirection;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: workspace } = useQuery({
    queryKey: ['workspace'],
    queryFn: () => window.axiom.workspace.get(),
  });

  const { data: summary } = useQuery({
    queryKey: ['khata', 'summary'],
    queryFn: () => window.axiom.khata.getSummary(),
  });

  const { data: parties = [], isLoading } = useQuery({
    queryKey: ['khata', 'parties', searchQuery, partyFilter, balanceFilter],
    queryFn: () =>
      window.axiom.khata.listParties({
        query: searchQuery,
        partyType: partyFilter,
        balanceFilter,
      }),
  });

  useEffect(() => {
    if (!selectedPartyId && parties.length > 0) {
      setSelectedPartyId(parties[0]!.id);
    } else if (selectedPartyId && parties.length > 0 && !parties.some((p) => p.id === selectedPartyId)) {
      setSelectedPartyId(parties[0]!.id);
    } else if (parties.length === 0) {
      setSelectedPartyId(null);
    }
  }, [parties, selectedPartyId]);

  const { data: statement, isLoading: statementLoading } = useQuery({
    queryKey: ['khata', 'statement', selectedPartyId],
    queryFn: () => window.axiom.khata.getStatement(selectedPartyId!),
    enabled: Boolean(selectedPartyId),
  });

  const voidPaymentMutation = useMutation({
    mutationFn: (paymentId: string) =>
      window.axiom.khata.voidPayment({
        paymentId,
        reason: 'Voided from Khata statement',
      }),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['khata'] });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Failed to void payment');
    },
  });

  const deletePartyMutation = useMutation({
    mutationFn: (id: string) => window.axiom.khata.deleteParty(id),
    onSuccess: () => {
      setActionError(null);
      setSelectedPartyId(null);
      void queryClient.invalidateQueries({ queryKey: ['khata'] });
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Cannot delete party';
      setActionError(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  return (
    <div className="flex h-full flex-col gap-5 p-6">
      {/* Top KPI & Ageing Strip */}
      <div className="grid shrink-0 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() =>
            setBalanceFilter((cur) => (cur === 'RECEIVABLE' ? 'ALL' : 'RECEIVABLE'))
          }
          className={`rounded-3xl border p-4 text-left transition-colors ${
            balanceFilter === 'RECEIVABLE'
              ? 'border-receivable bg-receivable-container text-receivable'
              : 'border-outline-variant bg-surface-container-low hover:bg-surface-container'
          }`}
        >
          <div className="text-xs font-medium opacity-80">Total Receivable (Lena Hai)</div>
          <div className="mt-1 tabular-nums text-2xl font-semibold text-receivable">
            {formatPaiseToInr(summary?.totalReceivablePaise ?? 0)}
          </div>
          {summary && summary.totalReceivablePaise > 0 && (
            <div className="mt-1.5 flex gap-2 tabular-nums text-[11px] text-on-surface-variant">
              <span>0–30d: {formatPaiseToInr(summary.receivableAgeing.days0To30Paise)}</span>
              {summary.receivableAgeing.days31To60Paise > 0 && (
                <span>31–60d: {formatPaiseToInr(summary.receivableAgeing.days31To60Paise)}</span>
              )}
              {summary.receivableAgeing.days60PlusPaise > 0 && (
                <span className="font-semibold text-payable">
                  60+d: {formatPaiseToInr(summary.receivableAgeing.days60PlusPaise)}
                </span>
              )}
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => setBalanceFilter((cur) => (cur === 'PAYABLE' ? 'ALL' : 'PAYABLE'))}
          className={`rounded-3xl border p-4 text-left transition-colors ${
            balanceFilter === 'PAYABLE'
              ? 'border-payable bg-payable-container text-payable'
              : 'border-outline-variant bg-surface-container-low hover:bg-surface-container'
          }`}
        >
          <div className="text-xs font-medium opacity-80">Total Payable (Dena Hai)</div>
          <div className="mt-1 tabular-nums text-2xl font-semibold text-payable">
            {formatPaiseToInr(summary?.totalPayablePaise ?? 0)}
          </div>
          {summary && summary.totalPayablePaise > 0 && (
            <div className="mt-1.5 flex gap-2 tabular-nums text-[11px] text-on-surface-variant">
              <span>0–30d: {formatPaiseToInr(summary.payableAgeing.days0To30Paise)}</span>
              {summary.payableAgeing.days60PlusPaise > 0 && (
                <span>60+d: {formatPaiseToInr(summary.payableAgeing.days60PlusPaise)}</span>
              )}
            </div>
          )}
        </button>

        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
          <div className="text-xs font-medium text-on-surface-variant">Net Khata Position</div>
          <div
            className={`mt-1 tabular-nums text-2xl font-semibold ${
              (summary?.netPositionPaise ?? 0) >= 0 ? 'text-receivable' : 'text-payable'
            }`}
          >
            {formatPaiseToInr(summary?.netPositionPaise ?? 0)}
          </div>
          <div className="mt-1.5 text-[11px] text-on-surface-variant">
            {(summary?.netPositionPaise ?? 0) >= 0 ? 'Net Receivable' : 'Net Payable'}
          </div>
        </div>

        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
          <div className="text-xs font-medium text-on-surface-variant">Active Parties</div>
          <div className="mt-1 tabular-nums text-2xl font-semibold text-on-surface">
            {summary?.totalParties ?? 0}
          </div>
          <div className="mt-1.5 tabular-nums text-[11px] text-on-surface-variant">
            {summary?.customerCount ?? 0} Customers · {summary?.supplierCount ?? 0} Suppliers
          </div>
        </div>
      </div>

      {actionError && (
        <div className="shrink-0 rounded-2xl bg-error-container px-4 py-2.5 text-xs font-medium text-on-error-container">
          {actionError}
        </div>
      )}

      {/* Master-Detail Khata Split */}
      <div className="grid min-h-0 flex-1 gap-5 lg:grid-cols-[360px_1fr]">
        {/* Left Pane: Party Directory */}
        <section className="flex min-h-[420px] flex-col overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low">
          <div className="space-y-3 border-b border-outline-variant p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-on-surface">Party Directory</h2>
              <button
                type="button"
                onClick={() => setSheetState({ open: true, party: null })}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-medium text-on-primary hover:opacity-90"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Add Party</span>
              </button>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-on-surface-variant" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, phone, GSTIN..."
                className="w-full rounded-full border border-outline-variant bg-surface-container-lowest py-2 pr-3 pl-9 text-xs text-on-surface focus:border-primary focus:outline-none"
              />
            </div>

            <div className="flex gap-1.5">
              {(['ALL', 'CUSTOMER', 'SUPPLIER'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setPartyFilter(tab)}
                  className={`flex-1 rounded-full py-1 text-xs font-medium transition-colors ${
                    partyFilter === tab
                      ? 'bg-secondary-container text-on-secondary-container'
                      : 'text-on-surface-variant hover:bg-surface-container-high'
                  }`}
                >
                  {tab === 'ALL' ? 'All' : tab === 'CUSTOMER' ? 'Customers' : 'Suppliers'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 divide-y divide-outline-variant overflow-y-auto">
            {isLoading ? (
              <div className="p-6 text-center text-xs text-on-surface-variant">
                Loading parties...
              </div>
            ) : parties.length === 0 ? (
              <div className="p-8 text-center">
                <BookOpen className="mx-auto h-8 w-8 text-on-surface-variant opacity-60" />
                <p className="mt-2 text-xs font-medium text-on-surface">No parties found</p>
                <p className="mt-1 text-[11px] text-on-surface-variant">
                  Add a Customer or Supplier to start tracking their Khata.
                </p>
                <button
                  type="button"
                  onClick={() => setSheetState({ open: true, party: null })}
                  className="mt-3 inline-flex items-center gap-1 rounded-full bg-primary px-3.5 py-1.5 text-xs font-medium text-on-primary"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add First Party
                </button>
              </div>
            ) : (
              parties.map((p) => {
                const badge = formatPartyBalanceBadge(p.netBalancePaise);
                const selected = p.id === selectedPartyId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setActionError(null);
                      setSelectedPartyId(p.id);
                    }}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                      selected
                        ? 'bg-primary-container/60'
                        : 'hover:bg-surface-container'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-on-surface">
                          {p.name}
                        </span>
                        {p.overCreditLimit && (
                          <span title="Exceeded credit limit">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" />
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-on-surface-variant">
                        <span className="capitalize">{p.partyType.toLowerCase()}</span>
                        {p.phone && <span>· {p.phone}</span>}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className={`rounded-full px-2.5 py-0.5 tabular-nums text-xs font-semibold ${badge.className}`}>
                        {badge.amount}
                      </div>
                      <div className="mt-0.5 text-[10px] text-on-surface-variant">{badge.label}</div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Pane: Selected Party Khata Statement */}
        <section className="flex min-h-[420px] flex-col overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low">
          {!selectedPartyId ? (
            <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary-container text-on-secondary-container">
                <BookOpen className="h-7 w-7" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-on-surface">
                Select a Party to View Khata Statement
              </h3>
              <p className="mt-1 max-w-sm text-xs text-on-surface-variant">
                Every Jama and Udhar entry is backed by an immutable balanced double-entry ledger
                stored offline in SQLite.
              </p>
            </div>
          ) : statementLoading || !statement ? (
            <div className="flex flex-1 items-center justify-center text-sm text-on-surface-variant">
              Loading Khata statement...
            </div>
          ) : (
            <>
              {/* Party Statement Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-outline-variant p-5">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-semibold text-on-surface">
                      {statement.party.name}
                    </h2>
                    <span className="rounded-full bg-surface-container-highest px-2.5 py-0.5 text-[11px] font-medium capitalize text-on-surface-variant">
                      {statement.party.partyType.toLowerCase()}
                    </span>
                    {statement.party.overCreditLimit && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-warning-container px-2.5 py-0.5 text-[11px] font-semibold text-warning">
                        <AlertTriangle className="h-3 w-3" />
                        Over Credit Limit ({formatPaiseToInr(statement.party.creditLimitPaise)})
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-on-surface-variant">
                    {statement.party.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="h-3.5 w-3.5" />
                        {statement.party.phone}
                      </span>
                    )}
                    <span>
                      State: {statement.party.stateCode} —{' '}
                      {getStateNameByCode(statement.party.stateCode) ?? ''}
                    </span>
                    {statement.party.gstin && (
                      <span className="font-mono">GSTIN: {statement.party.gstin}</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPaymentModal({ party: statement.party, direction: 'IN' })
                    }
                    className="inline-flex items-center gap-1.5 rounded-full bg-receivable-container px-4 py-2 text-xs font-semibold text-receivable transition-opacity hover:opacity-90"
                  >
                    <ArrowDownLeft className="h-4 w-4" />
                    <span>Payment In (Jama)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPaymentModal({ party: statement.party, direction: 'OUT' })
                    }
                    className="inline-flex items-center gap-1.5 rounded-full bg-payable-container px-4 py-2 text-xs font-semibold text-payable transition-opacity hover:opacity-90"
                  >
                    <ArrowUpRight className="h-4 w-4" />
                    <span>Payment Out</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheetState({ open: true, party: statement.party })}
                    aria-label="Edit party"
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-outline-variant text-on-surface-variant hover:bg-surface-container-high"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deletePartyMutation.mutate(statement.party.id)}
                    aria-label="Delete party"
                    title="Delete party (only when balance is ₹0.00)"
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-outline-variant text-on-surface-variant hover:bg-payable-container hover:text-payable"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Running Balance Summary Bar */}
              <div className="grid grid-cols-3 gap-3 border-b border-outline-variant bg-surface-container/60 px-5 py-3 text-xs">
                <div>
                  <div className="text-on-surface-variant">Total Debits (Udhar / Bills)</div>
                  <div className="mt-0.5 tabular-nums text-sm font-semibold text-on-surface">
                    {formatPaiseToInr(statement.totalDebitPaise)}
                  </div>
                </div>
                <div>
                  <div className="text-on-surface-variant">Total Credits (Jama / Purchases)</div>
                  <div className="mt-0.5 tabular-nums text-sm font-semibold text-on-surface">
                    {formatPaiseToInr(statement.totalCreditPaise)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-on-surface-variant">Closing Khata Balance</div>
                  <div
                    className={`mt-0.5 tabular-nums text-base font-bold ${
                      statement.closingBalancePaise > 0
                        ? 'text-receivable'
                        : statement.closingBalancePaise < 0
                          ? 'text-payable'
                          : 'text-on-surface'
                    }`}
                  >
                    {formatPaiseToInr(Math.abs(statement.closingBalancePaise))}{' '}
                    <span className="text-xs font-medium">
                      {statement.closingBalancePaise > 0
                        ? 'Lena Hai'
                        : statement.closingBalancePaise < 0
                          ? 'Dena Hai'
                          : 'Settled'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Chronological Running-Balance Statement Table */}
              <div className="flex-1 overflow-y-auto">
                {statement.entries.length === 0 ? (
                  <div className="p-10 text-center text-xs text-on-surface-variant">
                    No ledger entries yet for {statement.party.name}. Record a Payment In (Jama) or
                    Payment Out above.
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-surface-container text-[11px] font-semibold text-on-surface-variant">
                      <tr className="border-b border-outline-variant">
                        <th className="px-4 py-2.5">Date</th>
                        <th className="px-4 py-2.5">Particulars</th>
                        <th className="px-4 py-2.5 text-right">Debit (₹)</th>
                        <th className="px-4 py-2.5 text-right">Credit (₹)</th>
                        <th className="px-4 py-2.5 text-right">Balance (₹)</th>
                        <th className="px-4 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant">
                      {statement.entries.map((row) => (
                        <tr
                          key={row.journalEntryId}
                          className={`hover:bg-surface-container/60 ${
                            row.paymentStatus === 'VOIDED' ? 'opacity-65' : ''
                          }`}
                        >
                          <td className="whitespace-nowrap px-4 py-3 tabular-nums text-on-surface-variant">
                            {formatIndianDate(row.entryDate)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                  row.refType === 'REVERSAL'
                                    ? 'bg-warning-container text-warning'
                                    : 'bg-surface-container-highest text-on-surface'
                                }`}
                              >
                                {row.refType}
                              </span>
                              {row.paymentMode && (
                                <span className="rounded-full bg-secondary-container px-2 py-0.5 text-[10px] font-medium text-on-secondary-container">
                                  {row.paymentMode}
                                </span>
                              )}
                              {row.paymentStatus === 'VOIDED' && (
                                <span className="rounded-full bg-payable-container px-2 py-0.5 text-[10px] font-semibold text-payable">
                                  VOIDED
                                </span>
                              )}
                            </div>
                            <div className="mt-1 text-on-surface">{row.narration}</div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums font-medium text-on-surface">
                            {row.debitPaise > 0 ? formatPaiseToInr(row.debitPaise) : '—'}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums font-medium text-on-surface">
                            {row.creditPaise > 0 ? formatPaiseToInr(row.creditPaise) : '—'}
                          </td>
                          <td
                            className={`whitespace-nowrap px-4 py-3 text-right tabular-nums font-semibold ${
                              row.runningBalancePaise > 0
                                ? 'text-receivable'
                                : row.runningBalancePaise < 0
                                  ? 'text-payable'
                                  : 'text-on-surface'
                            }`}
                          >
                            {formatPaiseToInr(Math.abs(row.runningBalancePaise))}{' '}
                            <span className="text-[10px] font-normal">
                              {row.runningBalancePaise > 0
                                ? 'Dr'
                                : row.runningBalancePaise < 0
                                  ? 'Cr'
                                  : ''}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            {row.canVoidPayment && row.refId ? (
                              <button
                                type="button"
                                disabled={voidPaymentMutation.isPending}
                                onClick={() => voidPaymentMutation.mutate(row.refId!)}
                                className="inline-flex items-center gap-1 rounded-full border border-outline-variant px-2.5 py-1 text-[11px] font-medium text-on-surface-variant hover:border-payable hover:bg-payable-container hover:text-payable"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Void</span>
                              </button>
                            ) : (
                              <span className="text-on-surface-variant">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {sheetState.open && (
        <PartyFormSheet
          party={sheetState.party}
          defaultStateCode={workspace?.stateCode ?? '24'}
          onSaved={(saved) => setSelectedPartyId(saved.id)}
          onClose={() => setSheetState({ open: false, party: null })}
        />
      )}

      {paymentModal && (
        <RecordPaymentModal
          party={paymentModal.party}
          initialDirection={paymentModal.direction}
          onClose={() => setPaymentModal(null)}
        />
      )}
    </div>
  );
}
