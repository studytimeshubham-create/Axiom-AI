import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, QrCode, X } from 'lucide-react';
import type { SalesDocumentDto } from '@axiom/shared';

interface AttachIrnModalProps {
  doc: SalesDocumentDto;
  onClose: () => void;
}

export function AttachIrnModal({ doc, onClose }: AttachIrnModalProps) {
  const queryClient = useQueryClient();
  const [irn, setIrn] = useState(doc.irn ?? '');
  const [irnAckNo, setIrnAckNo] = useState(doc.irnAckNo ?? '');
  const [irnAckDate, setIrnAckDate] = useState(
    doc.irnAckDate ?? new Date().toISOString().slice(0, 10),
  );
  const [irnQrString, setIrnQrString] = useState(doc.irnQrString ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const attachMutation = useMutation({
    mutationFn: () =>
      window.axiom.gst.attachManualIrn({
        documentId: doc.id,
        irn,
        irnAckNo,
        irnAckDate,
        irnQrString,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['gst'] });
      void queryClient.invalidateQueries({ queryKey: ['billing'] });
      void queryClient.invalidateQueries({ queryKey: ['pdf'] });
      onClose();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to save IRN';
      setErrorMsg(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    attachMutation.mutate();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low shadow-2xl">
        <div className="flex items-center justify-between border-b border-outline-variant px-6 py-4">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-primary" />
            <div>
              <h2 className="text-base font-semibold text-on-surface">
                Attach NIC IRN · {doc.docNumber}
              </h2>
              <p className="text-xs text-on-surface-variant">
                Paste values received from the NIC IRP portal — prints automatically on invoice PDF
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-high"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-2xl bg-error-container px-3 py-2 text-xs text-on-error-container">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">
              IRN (64-character Invoice Reference Number) *
            </span>
            <input
              type="text"
              required
              value={irn}
              onChange={(e) => setIrn(e.target.value)}
              placeholder="e.g., 3c94f8f5d1a3b7c8e9f01234567890abcdef..."
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-xs text-on-surface focus:border-primary focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">Ack Number *</span>
              <input
                type="text"
                required
                value={irnAckNo}
                onChange={(e) => setIrnAckNo(e.target.value)}
                placeholder="112610012345678"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-xs text-on-surface"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">Ack Date *</span>
              <input
                type="text"
                required
                value={irnAckDate}
                onChange={(e) => setIrnAckDate(e.target.value)}
                placeholder="2026-12-29 14:30:00"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-xs text-on-surface"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">
              Signed QR Code String (JWT from NIC Portal) *
            </span>
            <textarea
              rows={3}
              required
              value={irnQrString}
              onChange={(e) => setIrnQrString(e.target.value)}
              placeholder="Paste signed QR string from NIC IRP response..."
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-xs text-on-surface focus:border-primary focus:outline-none"
            />
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-4 py-2 text-xs font-medium text-on-surface-variant hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={attachMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-semibold text-on-primary hover:opacity-90 disabled:opacity-60"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{attachMutation.isPending ? 'Saving...' : 'Save IRN to Invoice'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
