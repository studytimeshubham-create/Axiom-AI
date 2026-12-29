import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Printer,
  QrCode,
} from 'lucide-react';
import { formatIndianDate, formatPaiseToInr, type SalesDocumentDto } from '@axiom/shared';
import { InvoicePreviewModal } from '../billing/InvoicePreviewModal';
import { AttachIrnModal } from './AttachIrnModal';

type GstTab = 'GSTR1' | 'GSTR3B' | 'EINVOICE';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function fmtInrNum(rupees: number): string {
  return `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function GstComplianceView() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [activeTab, setActiveTab] = useState<GstTab>('GSTR1');
  const [selectedEinvIds, setSelectedEinvIds] = useState<string[]>([]);
  const [irnModalDoc, setIrnModalDoc] = useState<SalesDocumentDto | null>(null);
  const [previewDoc, setPreviewDoc] = useState<SalesDocumentDto | null>(null);
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [exportErr, setExportErr] = useState<string | null>(null);

  const { data: report, isLoading } = useQuery({
    queryKey: ['gst', 'period', year, month],
    queryFn: () => window.axiom.gst.getPeriodReport({ year, month }),
  });

  const exportGstr1Mutation = useMutation({
    mutationFn: (format: 'json' | 'xlsx' | 'csv') =>
      window.axiom.gst.exportGstr1({ year, month, format }),
    onSuccess: (res) => {
      setExportErr(null);
      if (!res.canceled && res.savedPath) {
        setExportMsg(`Exported GSTR-1 to ${res.savedPath}`);
      }
    },
    onError: (e) => setExportErr(e instanceof Error ? e.message : 'Export failed'),
  });

  const exportGstr3bMutation = useMutation({
    mutationFn: (format: 'json' | 'xlsx' | 'pdf') =>
      window.axiom.gst.exportGstr3b({ year, month, format }),
    onSuccess: (res) => {
      setExportErr(null);
      if (!res.canceled && res.savedPath) {
        setExportMsg(`Exported GSTR-3B to ${res.savedPath}`);
      }
    },
    onError: (e) => setExportErr(e instanceof Error ? e.message : 'Export failed'),
  });

  const exportNicMutation = useMutation({
    mutationFn: (documentIds: string[]) =>
      window.axiom.gst.exportNicEInvoice({ documentIds }),
    onSuccess: (res) => {
      setExportErr(null);
      if (!res.canceled && res.savedPath) {
        setExportMsg(`Exported NIC e-Invoice Bulk JSON v1.1 to ${res.savedPath}`);
      }
    },
    onError: (e) => {
      const msg = e instanceof Error ? e.message : 'NIC export failed';
      setExportErr(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  const errorIssues = (report?.issues ?? []).filter((i) => i.severity === 'ERROR');
  const warningIssues = (report?.issues ?? []).filter((i) => i.severity === 'WARNING');

  function toggleDocSelection(id: string) {
    setSelectedEinvIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      {/* Period Selector & Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-outline-variant bg-surface-container p-1">
          {(
            [
              { id: 'GSTR1', label: 'GSTR-1 (Sales)' },
              { id: 'GSTR3B', label: 'GSTR-3B (Tax & ITC)' },
              { id: 'EINVOICE', label: 'NIC e-Invoice v1.1 & IRN' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setExportMsg(null);
                setExportErr(null);
                setActiveTab(t.id);
              }}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === t.id
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="rounded-full border border-outline-variant bg-surface-container-low px-3.5 py-1.5 text-xs font-medium text-on-surface"
          >
            {MONTHS.map((m, idx) => (
              <option key={m} value={idx + 1}>
                {m}
              </option>
            ))}
          </select>
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="rounded-full border border-outline-variant bg-surface-container-low px-3.5 py-1.5 text-xs font-medium text-on-surface"
          >
            {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Export Status / Errors */}
      {exportMsg && (
        <div className="flex items-center gap-2 rounded-2xl bg-receivable-container px-4 py-2.5 text-xs font-medium text-receivable">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span className="truncate">{exportMsg}</span>
        </div>
      )}
      {exportErr && (
        <div className="flex items-center gap-2 rounded-2xl bg-error-container px-4 py-2.5 text-xs font-medium text-on-error-container">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{exportErr}</span>
        </div>
      )}

      {/* Pre-Flight GST Validator Banner */}
      {report && (
        <section
          className={`rounded-3xl border p-4 ${
            errorIssues.length > 0
              ? 'border-payable bg-payable-container/40'
              : warningIssues.length > 0
                ? 'border-warning bg-warning-container/40'
                : 'border-receivable bg-receivable-container/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-on-surface">
              {errorIssues.length === 0 ? (
                <CheckCircle2 className="h-5 w-5 text-receivable" />
              ) : (
                <AlertTriangle className="h-5 w-5 text-payable" />
              )}
              <span>
                GST Pre-Flight Check ({report.returnPeriod}):{' '}
                {errorIssues.length === 0
                  ? 'Ready for GST Portal Upload'
                  : `${errorIssues.length} Blocking Error(s) Found`}
                {warningIssues.length > 0 ? ` · ${warningIssues.length} Warning(s)` : ''}
              </span>
            </div>
            <span className="font-mono text-xs text-on-surface-variant">
              Export-Only v1.0 · Offline Local Generation
            </span>
          </div>

          {report.issues.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs">
              {report.issues.map((iss, idx) => (
                <li
                  key={`${iss.code}_${idx}`}
                  className="flex items-center gap-2 rounded-xl bg-surface-container-lowest/80 px-3 py-1.5"
                >
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                      iss.severity === 'ERROR'
                        ? 'bg-payable-container text-payable'
                        : 'bg-warning-container text-warning'
                    }`}
                  >
                    {iss.severity}
                  </span>
                  <span className="text-on-surface">{iss.message}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {isLoading || !report ? (
        <div className="p-10 text-center text-sm text-on-surface-variant">
          Building GST compliance tables for {MONTHS[month - 1]} {year}...
        </div>
      ) : (
        <>
          {/* TAB 1: GSTR-1 */}
          {activeTab === 'GSTR1' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="grid flex-1 gap-3 sm:grid-cols-4">
                  <div className="rounded-2xl border border-outline-variant bg-surface-container-low p-3.5">
                    <div className="text-xs text-on-surface-variant">B2B Buyers</div>
                    <div className="mt-0.5 tabular-nums text-xl font-semibold">
                      {report.gstr1.b2b.length}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-outline-variant bg-surface-container-low p-3.5">
                    <div className="text-xs text-on-surface-variant">B2CS Groups</div>
                    <div className="mt-0.5 tabular-nums text-xl font-semibold">
                      {report.gstr1.b2cs.length}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-outline-variant bg-surface-container-low p-3.5">
                    <div className="text-xs text-on-surface-variant">CDNR Notes</div>
                    <div className="mt-0.5 tabular-nums text-xl font-semibold">
                      {report.gstr1.cdnr.length}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-outline-variant bg-surface-container-low p-3.5">
                    <div className="text-xs text-on-surface-variant">HSN Rows</div>
                    <div className="mt-0.5 tabular-nums text-xl font-semibold">
                      {report.gstr1.hsn.data.length}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => exportGstr1Mutation.mutate('json')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90"
                  >
                    <FileJson className="h-3.5 w-3.5" />
                    Export GST Portal JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => exportGstr1Mutation.mutate('xlsx')}
                    className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-low px-4 py-2 text-xs font-semibold text-on-surface hover:bg-surface-container-high"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    Excel (.xlsx)
                  </button>
                  <button
                    type="button"
                    onClick={() => exportGstr1Mutation.mutate('csv')}
                    className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-low px-4 py-2 text-xs font-semibold text-on-surface hover:bg-surface-container-high"
                  >
                    <Download className="h-3.5 w-3.5" />
                    CSV
                  </button>
                </div>
              </div>

              {/* HSN Summary Preview Table */}
              <div className="overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low">
                <div className="border-b border-outline-variant bg-surface-container px-5 py-3 text-xs font-semibold text-on-surface">
                  HSN / SAC Outward Summary ({report.gstr1.hsn.data.length} rows)
                </div>
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-outline-variant text-[11px] text-on-surface-variant">
                      <th className="px-4 py-2.5">HSN / SAC</th>
                      <th className="px-4 py-2.5">UQC</th>
                      <th className="px-4 py-2.5 text-right">Qty</th>
                      <th className="px-4 py-2.5 text-right">Rate</th>
                      <th className="px-4 py-2.5 text-right">Taxable</th>
                      <th className="px-4 py-2.5 text-right">IGST</th>
                      <th className="px-4 py-2.5 text-right">CGST</th>
                      <th className="px-4 py-2.5 text-right">SGST</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant">
                    {report.gstr1.hsn.data.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-on-surface-variant">
                          No outward GST supplies in {MONTHS[month - 1]} {year}.
                        </td>
                      </tr>
                    ) : (
                      report.gstr1.hsn.data.map((h) => (
                        <tr key={`${h.hsn_sc}_${h.rt}_${h.uqc}`}>
                          <td className="px-4 py-2.5 font-mono font-semibold">{h.hsn_sc}</td>
                          <td className="px-4 py-2.5 text-on-surface-variant">{h.uqc}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{h.qty}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{h.rt}%</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{fmtInrNum(h.txval)}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{fmtInrNum(h.iamt)}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{fmtInrNum(h.camt)}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{fmtInrNum(h.samt)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: GSTR-3B */}
          {activeTab === 'GSTR3B' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => exportGstr3bMutation.mutate('json')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-on-primary"
                >
                  <FileJson className="h-3.5 w-3.5" />
                  Export GSTR-3B JSON
                </button>
                <button
                  type="button"
                  onClick={() => exportGstr3bMutation.mutate('xlsx')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-low px-4 py-2 text-xs font-semibold text-on-surface"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => exportGstr3bMutation.mutate('pdf')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-low px-4 py-2 text-xs font-semibold text-on-surface"
                >
                  <FileText className="h-3.5 w-3.5" />
                  PDF Summary
                </button>
              </div>

              <div className="overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-outline-variant bg-surface-container text-[11px] font-semibold text-on-surface-variant">
                      <th className="px-4 py-3">GSTR-3B Table</th>
                      <th className="px-4 py-3 text-right">Taxable Value</th>
                      <th className="px-4 py-3 text-right">IGST</th>
                      <th className="px-4 py-3 text-right">CGST</th>
                      <th className="px-4 py-3 text-right">SGST</th>
                      <th className="px-4 py-3 text-right">Cess</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant tabular-nums">
                    <tr>
                      <td className="px-4 py-3 font-medium">3.1(a) Outward Taxable Supplies</td>
                      <td className="px-4 py-3 text-right">{fmtInrNum(report.gstr3b.sup_details.osup_det.txval)}</td>
                      <td className="px-4 py-3 text-right">{fmtInrNum(report.gstr3b.sup_details.osup_det.iamt)}</td>
                      <td className="px-4 py-3 text-right">{fmtInrNum(report.gstr3b.sup_details.osup_det.camt)}</td>
                      <td className="px-4 py-3 text-right">{fmtInrNum(report.gstr3b.sup_details.osup_det.samt)}</td>
                      <td className="px-4 py-3 text-right">{fmtInrNum(report.gstr3b.sup_details.osup_det.csamt)}</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-medium">3.1(c) Nil Rated / Exempt</td>
                      <td className="px-4 py-3 text-right">{fmtInrNum(report.gstr3b.sup_details.osup_nil_exmp.txval)}</td>
                      <td className="px-4 py-3 text-right">₹0.00</td>
                      <td className="px-4 py-3 text-right">₹0.00</td>
                      <td className="px-4 py-3 text-right">₹0.00</td>
                      <td className="px-4 py-3 text-right">₹0.00</td>
                    </tr>
                    <tr className="bg-receivable-container/30">
                      <td className="px-4 py-3 font-semibold text-receivable">4(A)(5) Eligible Input Tax Credit (ITC)</td>
                      <td className="px-4 py-3 text-right">—</td>
                      <td className="px-4 py-3 text-right font-semibold text-receivable">{fmtInrNum(report.gstr3b.itc_elg.itc_avl.iamt)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-receivable">{fmtInrNum(report.gstr3b.itc_elg.itc_avl.camt)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-receivable">{fmtInrNum(report.gstr3b.itc_elg.itc_avl.samt)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-receivable">{fmtInrNum(report.gstr3b.itc_elg.itc_avl.csamt)}</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 text-on-surface-variant">4(D)(1) Ineligible ITC (Sec 17(5))</td>
                      <td className="px-4 py-3 text-right">—</td>
                      <td className="px-4 py-3 text-right">{fmtInrNum(report.gstr3b.itc_elg.itc_inelg.iamt)}</td>
                      <td className="px-4 py-3 text-right">{fmtInrNum(report.gstr3b.itc_elg.itc_inelg.camt)}</td>
                      <td className="px-4 py-3 text-right">{fmtInrNum(report.gstr3b.itc_elg.itc_inelg.samt)}</td>
                      <td className="px-4 py-3 text-right">{fmtInrNum(report.gstr3b.itc_elg.itc_inelg.csamt)}</td>
                    </tr>
                    <tr className="bg-primary-container/60 font-bold text-on-primary-container">
                      <td className="px-4 py-3.5">Net Tax Payable (Est.)</td>
                      <td className="px-4 py-3.5 text-right">{fmtInrNum(report.gstr3b.net_tax_payable.total_payable)}</td>
                      <td className="px-4 py-3.5 text-right">{fmtInrNum(report.gstr3b.net_tax_payable.iamt)}</td>
                      <td className="px-4 py-3.5 text-right">{fmtInrNum(report.gstr3b.net_tax_payable.camt)}</td>
                      <td className="px-4 py-3.5 text-right">{fmtInrNum(report.gstr3b.net_tax_payable.samt)}</td>
                      <td className="px-4 py-3.5 text-right">{fmtInrNum(report.gstr3b.net_tax_payable.csamt)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: NIC e-Invoice Bulk JSON v1.1 & Manual IRN */}
          {activeTab === 'EINVOICE' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-on-surface-variant">
                  Select B2B Tax Invoices / Credit / Debit Notes to export NIC IRP Bulk Upload JSON
                  v1.1, then paste received IRN + Signed QR back onto the invoice.
                </p>
                <button
                  type="button"
                  disabled={report.b2bEligibleDocs.length === 0 || exportNicMutation.isPending}
                  onClick={() => {
                    const ids =
                      selectedEinvIds.length > 0
                        ? selectedEinvIds
                        : report.b2bEligibleDocs.map((d) => d.id);
                    exportNicMutation.mutate(ids);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-on-primary disabled:opacity-50"
                >
                  <FileJson className="h-3.5 w-3.5" />
                  <span>
                    Export NIC JSON v1.1 (
                    {selectedEinvIds.length > 0
                      ? `${selectedEinvIds.length} Selected`
                      : `All ${report.b2bEligibleDocs.length}`}
                    )
                  </span>
                </button>
              </div>

              <div className="overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low">
                {report.b2bEligibleDocs.length === 0 ? (
                  <div className="p-10 text-center text-xs text-on-surface-variant">
                    No B2B documents with valid Buyer GSTIN found in {MONTHS[month - 1]} {year}.
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-outline-variant bg-surface-container text-[11px] font-semibold text-on-surface-variant">
                        <th className="px-4 py-3 w-8" />
                        <th className="px-4 py-3">Doc No.</th>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Buyer &amp; GSTIN</th>
                        <th className="px-4 py-3 text-right">Value</th>
                        <th className="px-4 py-3">IRN Status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant">
                      {report.b2bEligibleDocs.map((doc) => (
                        <tr key={doc.id}>
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              checked={selectedEinvIds.includes(doc.id)}
                              onChange={() => toggleDocSelection(doc.id)}
                              className="h-4 w-4 accent-primary"
                            />
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold">{doc.docNumber}</td>
                          <td className="px-4 py-3 tabular-nums text-on-surface-variant">
                            {formatIndianDate(doc.docDate)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-on-surface">{doc.partyName}</div>
                            <div className="font-mono text-[10px] text-on-surface-variant">
                              {doc.partyGstin}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums font-semibold">
                            {formatPaiseToInr(doc.grandTotalPaise)}
                          </td>
                          <td className="px-4 py-3">
                            {doc.irn ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-receivable-container px-2.5 py-0.5 text-[10px] font-semibold text-receivable">
                                <CheckCircle2 className="h-3 w-3" />
                                IRN Attached
                              </span>
                            ) : (
                              <span className="rounded-full bg-warning-container px-2.5 py-0.5 text-[10px] font-semibold text-warning">
                                Pending IRN
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setIrnModalDoc(doc)}
                                className="inline-flex items-center gap-1 rounded-full bg-secondary-container px-2.5 py-1 text-[11px] font-semibold text-on-secondary-container"
                              >
                                <QrCode className="h-3 w-3" />
                                {doc.irn ? 'Edit IRN' : 'Attach IRN'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setPreviewDoc(doc)}
                                className="inline-flex items-center gap-1 rounded-full border border-outline-variant px-2.5 py-1 text-[11px] font-medium text-on-surface"
                              >
                                <Printer className="h-3 w-3" />
                                PDF
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {irnModalDoc && <AttachIrnModal doc={irnModalDoc} onClose={() => setIrnModalDoc(null)} />}
      {previewDoc && <InvoicePreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />}
    </div>
  );
}
