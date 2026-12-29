import type { AppRouteId } from '@axiom/shared/ipc';
import { Construction, Moon, Sun } from 'lucide-react';
import { useUiStore } from '../../store/uiStore';

const SLICE_META: Record<
  Exclude<AppRouteId, 'dashboard'>,
  { title: string; slice: string; summary: string }
> = {
  inventory: {
    title: 'Inventory & SKU Catalog',
    slice: 'Slice 2',
    summary:
      'Business onboarding (Regular GST, Composition, Non-GST), HSN/SAC item catalog, stock adjustments, and low-stock alerts.',
  },
  parties: {
    title: 'Parties & Khata Ledgers',
    slice: 'Slice 3',
    summary:
      'Customer & Supplier Khata statements, Jama/Udhar payments, and ageing summaries backed by an immutable double-entry ledger.',
  },
  billing: {
    title: 'Sales Billing & Invoicing',
    slice: 'Slice 4 & Slice 5',
    summary:
      'Tax Invoices, Bills of Supply, CGST/SGST/IGST splits, Estimates, Credit Notes, offline A4/A5 PDFs, and dynamic UPI QR codes.',
  },
  purchases: {
    title: 'Purchase Orders, Bills & Expenses',
    slice: 'Slice 6',
    summary:
      'Supplier Purchase Orders, one-click PO to Purchase Bill conversion, Input Tax Credit (ITC), Expenses, Daybook, and Profit & Loss.',
  },
  'gst-reports': {
    title: 'GST Compliance & Reports',
    slice: 'Slice 7',
    summary:
      'Pre-flight GST validator, export-only GSTR-1 & GSTR-3B JSON/Excel/CSV, NIC e-Invoice JSON v1.1, and manual IRN attachment.',
  },
  'ocr-queue': {
    title: 'Handwritten OCR Batch Queue',
    slice: 'Slice 12',
    summary:
      'Multi-source bill ingestion (drop, webcam, QR mobile uploader), persistent batch queue, and side-by-side review workbench.',
  },
  settings: {
    title: 'Settings & Preferences',
    slice: 'Slices 2, 8, 9 & 10',
    summary:
      'Business GST profile, Owner/Staff Role PINs, Cloudflare Sync auth, BYOK AI providers (Colab Gemma 4 / AI Studio), and Maya Research TTS.',
  },
};

export function RoutePlaceholder({ route }: { route: Exclude<AppRouteId, 'dashboard'> }) {
  const meta = SLICE_META[route];
  const { themeMode, setThemeMode } = useUiStore();

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-8 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary-container text-on-secondary-container">
          <Construction className="h-7 w-7" />
        </div>
        <span className="rounded-full bg-primary-container px-3 py-1 text-xs font-semibold text-on-primary-container">
          Planned for {meta.slice}
        </span>
        <h2 className="mt-3 text-xl font-semibold text-on-surface">{meta.title}</h2>
        <p className="mx-auto mt-2 max-w-lg text-sm text-on-surface-variant">{meta.summary}</p>
      </div>

      {route === 'settings' && (
        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-6">
          <h3 className="text-base font-semibold text-on-surface">Appearance (Active in Slice 1)</h3>
          <p className="mt-1 text-xs text-on-surface-variant">
            Persisted immediately to local SQLite (`local_settings`).
          </p>
          <div className="mt-4 flex gap-3">
            <button
              type="button"
              onClick={() => setThemeMode('light', true)}
              className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                themeMode === 'light'
                  ? 'bg-primary text-on-primary'
                  : 'border border-outline-variant bg-surface-container text-on-surface hover:bg-surface-container-high'
              }`}
            >
              <Sun className="h-4 w-4" />
              Light Theme
            </button>
            <button
              type="button"
              onClick={() => setThemeMode('dark', true)}
              className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                themeMode === 'dark'
                  ? 'bg-primary text-on-primary'
                  : 'border border-outline-variant bg-surface-container text-on-surface hover:bg-surface-container-high'
              }`}
            >
              <Moon className="h-4 w-4" />
              Dark Theme
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
