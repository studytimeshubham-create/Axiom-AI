import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRightLeft,
  Banknote,
  ClipboardList,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShoppingBag,
} from 'lucide-react';
import {
  formatIndianDate,
  formatPaiseToInr,
  type PurchaseDocType,
  type PurchaseDocumentDto,
} from '@axiom/shared';
import { OwnerRequiredCard } from '../auth/OwnerRequiredCard';
import { InvoicePreviewModal } from '../billing/InvoicePreviewModal';
import { DaybookTabView, ProfitAndLossTabView } from './DaybookAndPnLView';
import { ExpensesTabView } from './ExpensesTabView';
import { PurchaseBuilderView } from './PurchaseBuilderView';

type HubTab = 'PURCHASES' | 'EXPENSES' | 'DAYBOOK' | 'PNL';

interface PurchasesHubViewProps {
  isStaffMode?: boolean;
  onRequestOwnerUnlock?: () => void;
}

export function PurchasesHubView({
  isStaffMode = false,
  onRequestOwnerUnlock,
}: PurchasesHubViewProps) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<HubTab>('PURCHASES');
  const [builder, setBuilder] = useState<
    | null
    | { docType: PurchaseDocType; convertFromPo?: PurchaseDocumentDto | null }
  >(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [previewDoc, setPreviewDoc] = useState<PurchaseDocumentDto | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: summary } = useQuery({
    queryKey: ['purchases', 'summary'],
    queryFn: () => window.axiom.purchases.getSummary(),
  });

  const { data: docs = [] } = useQuery({
    queryKey: ['purchases', 'list', searchQuery],
    queryFn: () => window.axiom.purchases.listDocuments({ query: searchQuery }),
  });

  const voidMutation = useMutation({
    mutationFn: (documentId: string) =>
      window.axiom.purchases.voidBill({ documentId, reason: 'Voided by user' }),
    onSuccess: () => {
      setErrorMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['khata'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Void failed'),
  });

  const payMutation = useMutation({
    mutationFn: (doc: PurchaseDocumentDto) =>
      window.axiom.purchases.settlePayment({
        documentId: doc.id,
        amountPaise: doc.balanceDuePaise,
        mode: 'BANK',
        referenceNo: '',
        notes: `Full settlement for ${doc.docNumber}`,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      void queryClient.invalidateQueries({ queryKey: ['khata'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
  });

  if (builder) {
    return (
      <PurchaseBuilderView
        docType={builder.docType}
        convertFromPo={builder.convertFromPo}
        onCancel={() => setBuilder(null)}
        onSaved={() => setBuilder(null)}
      />
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      {/* M3 Segmented Hub Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-outline-variant bg-surface-container p-1">
          {(
            [
              { id: 'PURCHASES', label: 'PO & Purchase Bills' },
              { id: 'EXPENSES', label: 'Expenses' },
              { id: 'DAYBOOK', label: 'Daybook' },
              { id: 'PNL', label: 'Profit & Loss' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === tab.id
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'PURCHASES' && !isStaffMode && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setBuilder({ docType: 'PURCHASE_ORDER' })}
              className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-low px-4 py-2 text-xs font-semibold text-on-surface hover:bg-surface-container-high"
            >
              <ClipboardList className="h-4 w-4" />
              <span>New Purchase Order</span>
            </button>
            <button
              type="button"
              onClick={() => setBuilder({ docType: 'PURCHASE_BILL' })}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              <span>New Purchase Bill</span>
            </button>
          </div>
        )}
      </div>

      {activeTab === 'EXPENSES' &&
        (isStaffMode ? (
          <OwnerRequiredCard
            title="Shop Expenses (Owner Only)"
            onRequestOwnerUnlock={onRequestOwnerUnlock ?? (() => {})}
          />
        ) : (
          <ExpensesTabView />
        ))}
      {activeTab === 'DAYBOOK' && <DaybookTabView />}
      {activeTab === 'PNL' &&
        (isStaffMode ? (
          <OwnerRequiredCard
            title="Profit & Loss Statement (Owner Only)"
            onRequestOwnerUnlock={onRequestOwnerUnlock ?? (() => {})}
          />
        ) : (
          <ProfitAndLossTabView />
        ))}

      {activeTab === 'PURCHASES' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
              <div className="text-xs text-on-surface-variant">Total Purchases</div>
              <div className="mt-1 tabular-nums text-2xl font-semibold text-on-surface">
                {formatPaiseToInr(summary?.totalPurchasesPaise ?? 0)}
              </div>
            </div>
            <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
              <div className="text-xs text-on-surface-variant">Eligible Input ITC</div>
              <div className="mt-1 tabular-nums text-2xl font-semibold text-receivable">
                {formatPaiseToInr(summary?.totalEligibleItcPaise ?? 0)}
              </div>
            </div>
            <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
              <div className="text-xs text-on-surface-variant">Unpaid Supplier Bills</div>
              <div className="mt-1 tabular-nums text-2xl font-semibold text-payable">
                {formatPaiseToInr(summary?.totalUnpaidPayablesPaise ?? 0)}
              </div>
            </div>
            <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
              <div className="text-xs text-on-surface-variant">Open Purchase Orders</div>
              <div className="mt-1 tabular-nums text-2xl font-semibold text-on-surface">
                {summary?.openPosCount ?? 0}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-2xl bg-error-container px-4 py-2.5 text-xs text-on-error-container">
              {errorMsg}
            </div>
          )}

          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute top-2.5 left-3.5 h-4 w-4 text-on-surface-variant" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search PO / Bill No., Supplier, or Supplier Invoice..."
              className="w-full rounded-full border border-outline-variant bg-surface-container-lowest py-2 pr-4 pl-10 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </div>

          <div className="overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low">
            {docs.length === 0 ? (
              <div className="p-12 text-center">
                <ShoppingBag className="mx-auto h-10 w-10 text-on-surface-variant opacity-60" />
                <h3 className="mt-3 text-base font-semibold text-on-surface">
                  No Purchase Orders or Bills yet
                </h3>
                <p className="mt-1 text-xs text-on-surface-variant">
                  Create a Purchase Order or log a supplier Purchase Bill to increment stock &amp; track ITC.
                </p>
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-outline-variant bg-surface-container text-[11px] font-semibold text-on-surface-variant">
                    <th className="px-4 py-3">Doc No.</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3">ITC</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3 text-right">Payable</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {docs.map((doc) => {
                    const isPo = doc.docType === 'PURCHASE_ORDER';
                    const canConvertPo =
                      !isStaffMode &&
                      isPo &&
                      (doc.status === 'DRAFT' ||
                        doc.status === 'SENT' ||
                        doc.status === 'PARTIALLY_RECEIVED');
                    const canPayBill =
                      !isStaffMode &&
                      !isPo &&
                      doc.status !== 'VOIDED' &&
                      doc.balanceDuePaise > 0 &&
                      Boolean(doc.partyId);
                    const canVoidBill = !isStaffMode && !isPo && doc.status !== 'VOIDED';

                    return (
                      <tr key={doc.id} className={doc.status === 'VOIDED' ? 'opacity-55' : ''}>
                        <td className="px-4 py-3">
                          <div className="font-mono font-semibold text-on-surface">{doc.docNumber}</div>
                          <div className="text-[10px] text-on-surface-variant">
                            {isPo ? 'Purchase Order' : doc.supplierBillNo ? `Sup #${doc.supplierBillNo}` : 'Purchase Bill'}
                          </div>
                        </td>
                        <td className="px-4 py-3 tabular-nums text-on-surface-variant">
                          {formatIndianDate(doc.docDate)}
                        </td>
                        <td className="px-4 py-3 font-medium text-on-surface">{doc.partyName}</td>
                        <td className="px-4 py-3">
                          {doc.itcEligibility === 'ELIGIBLE' ? (
                            <span className="rounded-full bg-receivable-container px-2 py-0.5 text-[10px] font-semibold text-receivable">
                              ELIGIBLE
                            </span>
                          ) : (
                            <span className="text-[10px] text-on-surface-variant">{doc.itcEligibility}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-semibold text-on-surface">
                          {formatPaiseToInr(doc.grandTotalPaise)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-semibold text-payable">
                          {doc.balanceDuePaise > 0 ? formatPaiseToInr(doc.balanceDuePaise) : '—'}
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-full bg-secondary-container px-2.5 py-0.5 text-[10px] font-semibold text-on-secondary-container">
                            {doc.status.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setPreviewDoc(doc)}
                              className="inline-flex items-center gap-1 rounded-full border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:bg-surface-container-high"
                            >
                              <Printer className="h-3 w-3" />
                              PDF
                            </button>
                            {canConvertPo && (
                              <button
                                type="button"
                                onClick={() =>
                                  setBuilder({ docType: 'PURCHASE_BILL', convertFromPo: doc })
                                }
                                className="inline-flex items-center gap-1 rounded-full bg-primary-container px-2.5 py-1 text-[11px] font-semibold text-on-primary-container"
                              >
                                <ArrowRightLeft className="h-3 w-3" />
                                Receive Bill
                              </button>
                            )}
                            {canPayBill && (
                              <button
                                type="button"
                                disabled={payMutation.isPending}
                                onClick={() => payMutation.mutate(doc)}
                                className="inline-flex items-center gap-1 rounded-full bg-receivable-container px-2.5 py-1 text-[11px] font-semibold text-receivable"
                              >
                                <Banknote className="h-3 w-3" />
                                Pay
                              </button>
                            )}
                            {canVoidBill && (
                              <button
                                type="button"
                                onClick={() => voidMutation.mutate(doc.id)}
                                className="inline-flex items-center gap-1 rounded-full border border-outline-variant px-2 py-1 text-[11px] text-on-surface-variant hover:border-payable hover:bg-payable-container hover:text-payable"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Void
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {previewDoc && <InvoicePreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />}
    </div>
  );
}
