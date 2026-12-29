import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRightLeft,
  Banknote,
  FileMinus2,
  Plus,
  Printer,
  ReceiptIndianRupee,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  formatIndianDate,
  formatPaiseToInr,
  type SalesDocType,
  type SalesDocumentDto,
} from '@axiom/shared';
import { InvoiceBuilderView } from './InvoiceBuilderView';
import { InvoicePreviewModal } from './InvoicePreviewModal';
import { SettleInvoiceModal } from './SettleInvoiceModal';

type DocFilter = 'ALL' | SalesDocType;

const STATUS_BADGES: Record<string, string> = {
  PAID: 'bg-receivable-container text-receivable',
  PARTIALLY_PAID: 'bg-warning-container text-warning',
  POSTED: 'bg-secondary-container text-on-secondary-container',
  CONVERTED: 'bg-primary-container text-on-primary-container',
  VOIDED: 'bg-payable-container text-payable',
};

export function SalesBillingView() {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<
    | { view: 'LIST' }
    | { view: 'BUILDER'; docType?: SalesDocType; creditNoteSource?: SalesDocumentDto | null }
  >({ view: 'LIST' });
  const [searchQuery, setSearchQuery] = useState('');
  const [docFilter, setDocFilter] = useState<DocFilter>('ALL');
  const [settleDoc, setSettleDoc] = useState<SalesDocumentDto | null>(null);
  const [previewDoc, setPreviewDoc] = useState<SalesDocumentDto | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: summary } = useQuery({
    queryKey: ['billing', 'summary'],
    queryFn: () => window.axiom.billing.getSummary(),
  });

  const { data: documents = [], isLoading } = useQuery({
    queryKey: ['billing', 'list', searchQuery, docFilter],
    queryFn: () =>
      window.axiom.billing.listDocuments({
        query: searchQuery,
        docType: docFilter,
      }),
  });

  const convertEstimateMutation = useMutation({
    mutationFn: (estimateId: string) =>
      window.axiom.billing.convertEstimate({
        estimateId,
        amountPaidPaise: 0,
        paymentMode: 'CASH',
        paymentReferenceNo: '',
      }),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['billing'] });
      void queryClient.invalidateQueries({ queryKey: ['khata'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to convert estimate';
      setActionError(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  const voidMutation = useMutation({
    mutationFn: (documentId: string) =>
      window.axiom.billing.voidDocument({
        documentId,
        reason: 'Voided from Sales Billing list',
      }),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['billing'] });
      void queryClient.invalidateQueries({ queryKey: ['khata'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to void document';
      setActionError(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  // Ctrl+N opens new invoice builder
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n' && mode.view === 'LIST') {
        e.preventDefault();
        setMode({ view: 'BUILDER' });
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode.view]);

  if (mode.view === 'BUILDER') {
    return (
      <InvoiceBuilderView
        initialDocType={mode.docType}
        prefillFromCreditNoteSource={mode.creditNoteSource ?? null}
        onCancel={() => setMode({ view: 'LIST' })}
        onSaved={(savedDoc) => {
          setMode({ view: 'LIST' });
          setPreviewDoc(savedDoc);
        }}
      />
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
          <div className="text-xs font-medium text-on-surface-variant">Today&apos;s Sales</div>
          <div className="mt-1 tabular-nums text-2xl font-semibold text-on-surface">
            {formatPaiseToInr(summary?.todaySalesPaise ?? 0)}
          </div>
        </div>
        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
          <div className="text-xs font-medium text-on-surface-variant">This Month&apos;s Sales</div>
          <div className="mt-1 tabular-nums text-2xl font-semibold text-on-surface">
            {formatPaiseToInr(summary?.monthSalesPaise ?? 0)}
          </div>
        </div>
        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
          <div className="text-xs font-medium text-on-surface-variant">Collected</div>
          <div className="mt-1 tabular-nums text-2xl font-semibold text-receivable">
            {formatPaiseToInr(summary?.totalCollectedPaise ?? 0)}
          </div>
        </div>
        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
          <div className="text-xs font-medium text-on-surface-variant">Unpaid on Invoices</div>
          <div className="mt-1 tabular-nums text-2xl font-semibold text-payable">
            {formatPaiseToInr(summary?.totalUnpaidPaise ?? 0)}
          </div>
        </div>
      </div>

      {actionError && (
        <div className="rounded-2xl bg-error-container px-4 py-2.5 text-xs font-medium text-on-error-container">
          {actionError}
        </div>
      )}

      {/* Filter & Primary Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[240px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute top-2.5 left-3.5 h-4 w-4 text-on-surface-variant" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search invoice no. or customer..."
              className="w-full rounded-full border border-outline-variant bg-surface-container-lowest py-2 pr-4 pl-10 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </div>

          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'TAX_INVOICE', label: 'Tax Invoices' },
              { id: 'BILL_OF_SUPPLY', label: 'Bills of Supply' },
              { id: 'ESTIMATE', label: 'Estimates' },
              { id: 'CREDIT_NOTE', label: 'Credit Notes' },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setDocFilter(chip.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                docFilter === chip.id
                  ? 'bg-secondary-container text-on-secondary-container'
                  : 'border border-outline-variant text-on-surface-variant hover:bg-surface-container-high'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setMode({ view: 'BUILDER' })}
          className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-on-primary shadow-xs hover:opacity-90"
        >
          <Plus className="h-4 w-4" />
          <span>New Invoice (Ctrl+N)</span>
        </button>
      </div>

      {/* Documents Table */}
      <div className="overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low">
        {isLoading ? (
          <div className="p-10 text-center text-sm text-on-surface-variant">
            Loading sales documents...
          </div>
        ) : documents.length === 0 ? (
          <div className="p-12 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary-container text-on-secondary-container">
              <ReceiptIndianRupee className="h-6 w-6" />
            </div>
            <h3 className="text-base font-semibold text-on-surface">No sales documents yet</h3>
            <p className="mt-1 text-xs text-on-surface-variant">
              Create a GST Tax Invoice, Bill of Supply, or Estimate with automatic stock &amp; Khata updates.
            </p>
            <button
              type="button"
              onClick={() => setMode({ view: 'BUILDER' })}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-medium text-on-primary"
            >
              <Plus className="h-4 w-4" />
              Create First Invoice
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container text-[11px] font-semibold text-on-surface-variant">
                  <th className="px-4 py-3">Doc No. &amp; Type</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Tax Split</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Balance Due</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {documents.map((doc) => {
                  const totalTax = doc.cgstPaise + doc.sgstPaise + doc.igstPaise + doc.cessPaise;
                  const canSettle =
                    doc.status !== 'VOIDED' &&
                    doc.docType !== 'ESTIMATE' &&
                    doc.docType !== 'CREDIT_NOTE' &&
                    doc.balanceDuePaise > 0 &&
                    Boolean(doc.partyId);
                  const canConvert = doc.docType === 'ESTIMATE' && doc.status === 'POSTED';
                  const canCreditNote =
                    (doc.docType === 'TAX_INVOICE' || doc.docType === 'BILL_OF_SUPPLY') &&
                    doc.status !== 'VOIDED';
                  const canVoid = doc.status !== 'VOIDED' && doc.status !== 'CONVERTED';

                  return (
                    <tr
                      key={doc.id}
                      className={`hover:bg-surface-container/60 ${doc.status === 'VOIDED' ? 'opacity-60' : ''}`}
                    >
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold text-on-surface">{doc.docNumber}</div>
                        <div className="text-[10px] text-on-surface-variant">
                          {doc.docType.replace(/_/g, ' ')}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-on-surface-variant">
                        {formatIndianDate(doc.docDate)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-on-surface">{doc.partyName}</div>
                        {doc.partyGstin && (
                          <div className="font-mono text-[10px] text-on-surface-variant">
                            {doc.partyGstin}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-on-surface-variant">
                        {totalTax === 0
                          ? 'Zero Tax'
                          : doc.isInterstate
                            ? `IGST ${formatPaiseToInr(doc.igstPaise)}`
                            : `C+S ${formatPaiseToInr(doc.cgstPaise + doc.sgstPaise)}`}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums font-semibold text-on-surface">
                        {formatPaiseToInr(doc.grandTotalPaise)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums font-semibold">
                        {doc.balanceDuePaise > 0 ? (
                          <span className="text-payable">{formatPaiseToInr(doc.balanceDuePaise)}</span>
                        ) : (
                          <span className="text-on-surface-variant">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            STATUS_BADGES[doc.status] ?? 'bg-surface-container-highest text-on-surface'
                          }`}
                        >
                          {doc.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(doc)}
                            title="Preview / Print / Save A4 or A5 PDF"
                            className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-[11px] font-semibold text-on-surface hover:bg-surface-container-high"
                          >
                            <Printer className="h-3 w-3" />
                            PDF
                          </button>
                          {canSettle && (
                            <button
                              type="button"
                              onClick={() => setSettleDoc(doc)}
                              title="Collect Payment"
                              className="inline-flex items-center gap-1 rounded-full bg-receivable-container px-2.5 py-1 text-[11px] font-semibold text-receivable hover:opacity-90"
                            >
                              <Banknote className="h-3 w-3" />
                              Pay
                            </button>
                          )}
                          {canConvert && (
                            <button
                              type="button"
                              disabled={convertEstimateMutation.isPending}
                              onClick={() => convertEstimateMutation.mutate(doc.id)}
                              title="Convert Estimate to Invoice"
                              className="inline-flex items-center gap-1 rounded-full bg-primary-container px-2.5 py-1 text-[11px] font-semibold text-on-primary-container hover:opacity-90"
                            >
                              <ArrowRightLeft className="h-3 w-3" />
                              Convert
                            </button>
                          )}
                          {canCreditNote && (
                            <button
                              type="button"
                              onClick={() =>
                                setMode({
                                  view: 'BUILDER',
                                  docType: 'CREDIT_NOTE',
                                  creditNoteSource: doc,
                                })
                              }
                              title="Issue Credit Note (Sales Return)"
                              className="inline-flex items-center gap-1 rounded-full border border-outline-variant px-2 py-1 text-[11px] text-on-surface-variant hover:bg-surface-container-high"
                            >
                              <FileMinus2 className="h-3 w-3" />
                              Return
                            </button>
                          )}
                          {canVoid && (
                            <button
                              type="button"
                              disabled={voidMutation.isPending}
                              onClick={() => voidMutation.mutate(doc.id)}
                              title="Void Document (Reverses Ledger & Stock)"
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
          </div>
        )}
      </div>

      {settleDoc && <SettleInvoiceModal doc={settleDoc} onClose={() => setSettleDoc(null)} />}
      {previewDoc && <InvoicePreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />}
    </div>
  );
}
