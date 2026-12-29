import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, Download, Printer, QrCode, X } from 'lucide-react';
import type { PdfPageSize } from '@axiom/shared';

interface InvoicePreviewModalProps {
  doc: { id: string; docNumber: string; partyName: string };
  onClose: () => void;
}

export function InvoicePreviewModal({ doc, onClose }: InvoicePreviewModalProps) {
  const [pageSize, setPageSize] = useState<PdfPageSize>('A4');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const { data: preview, isLoading, isError, error } = useQuery({
    queryKey: ['pdf', 'preview', doc.id, pageSize],
    queryFn: () => window.axiom.pdf.getPreviewHtml({ documentId: doc.id, pageSize }),
  });

  const savePdfMutation = useMutation({
    mutationFn: () => window.axiom.pdf.saveAs({ documentId: doc.id, pageSize }),
    onSuccess: (res) => {
      if (!res.canceled && res.savedPath) {
        setStatusMessage(`Saved ${pageSize} PDF to ${res.savedPath}`);
      }
    },
  });

  const printMutation = useMutation({
    mutationFn: () => window.axiom.pdf.print({ documentId: doc.id, pageSize }),
    onSuccess: (res) => {
      if (res.printed) {
        setStatusMessage(`Sent ${doc.docNumber} (${pageSize}) to printer.`);
      }
    },
  });

  // Ctrl+P triggers native OS print, Esc closes preview
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        if (!printMutation.isPending) {
          printMutation.mutate();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, printMutation]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
      <div className="flex h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low shadow-2xl">
        {/* Top Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant px-6 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-on-surface">
              Invoice Preview · {doc.docNumber}
            </h2>
            <p className="text-xs text-on-surface-variant">
              {doc.partyName} · 100% Offline PDF with bundled Noto Latin/Devanagari/Gujarati fonts
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* A4 / A5 Segmented Toggle */}
            <div className="inline-flex rounded-full border border-outline-variant bg-surface-container p-0.5 text-xs">
              {(['A4', 'A5'] as const).map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => {
                    setStatusMessage(null);
                    setPageSize(size);
                  }}
                  className={`rounded-full px-3 py-1 font-semibold transition-colors ${
                    pageSize === size
                      ? 'bg-primary text-on-primary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={savePdfMutation.isPending || isLoading}
              onClick={() => {
                setStatusMessage(null);
                savePdfMutation.mutate();
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest px-4 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container-high disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{savePdfMutation.isPending ? 'Generating PDF...' : `Save ${pageSize} PDF`}</span>
            </button>

            <button
              type="button"
              disabled={printMutation.isPending || isLoading}
              onClick={() => {
                setStatusMessage(null);
                printMutation.mutate();
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-on-primary hover:opacity-90 disabled:opacity-60"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{printMutation.isPending ? 'Printing...' : 'Print (Ctrl+P)'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="flex h-8 w-8 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-high"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Status / UPI QR Banner */}
        {(statusMessage || preview?.upiUri) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant bg-surface-container px-6 py-2 text-xs">
            {preview?.upiUri ? (
              <div className="flex items-center gap-1.5 text-receivable">
                <QrCode className="h-3.5 w-3.5 shrink-0" />
                <span>Dynamic UPI QR embedded for balance due</span>
              </div>
            ) : (
              <span />
            )}
            {statusMessage && (
              <div className="flex items-center gap-1.5 font-medium text-receivable">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{statusMessage}</span>
              </div>
            )}
          </div>
        )}

        {/* Sandboxed Live Preview Area */}
        <div className="flex flex-1 justify-center overflow-auto bg-surface-container-highest p-6">
          {isLoading && (
            <div className="self-center text-sm text-on-surface-variant">
              Rendering {pageSize} invoice preview...
            </div>
          )}

          {isError && (
            <div className="self-center rounded-2xl bg-error-container px-4 py-3 text-sm text-on-error-container">
              Failed to build preview:{' '}
              {error instanceof Error ? error.message : 'Unknown error'}
            </div>
          )}

          {preview && (
            <iframe
              title={`Invoice Preview ${doc.docNumber}`}
              srcDoc={preview.html}
              sandbox=""
              className={`h-full rounded-xl border border-outline-variant bg-white shadow-lg transition-[width] duration-200 ${
                pageSize === 'A5' ? 'w-[580px]' : 'w-[840px]'
              }`}
            />
          )}
        </div>
      </div>
    </div>
  );
}
