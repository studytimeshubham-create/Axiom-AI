import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  CheckCircle2,
  ImagePlus,
  ReceiptText,
  Save,
  Store,
  AlertCircle,
} from 'lucide-react';
import {
  getIndianFinancialYear,
  getStateNameByCode,
  INDIAN_STATES,
  validateGstin,
  type SaveWorkspaceInput,
  type TaxpayerType,
  type WorkspaceDto,
} from '@axiom/shared';

interface BusinessProfileFormProps {
  initialWorkspace: WorkspaceDto | null;
  submitLabel?: string;
  onSaved?: (workspace: WorkspaceDto) => void;
}

const REGIMES: Array<{
  id: TaxpayerType;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'REGULAR_GST',
    title: 'Regular GST',
    subtitle: 'Tax Invoices, CGST/SGST/IGST, ITC, GSTR-1 & 3B',
  },
  {
    id: 'COMPOSITION',
    title: 'Composition Scheme',
    subtitle: 'Bill of Supply (no GST collected), turnover tracking',
  },
  {
    id: 'UNREGISTERED',
    title: 'Unregistered / Non-GST',
    subtitle: 'Simple Retail Bill, hides GST filing modules',
  },
];

export function BusinessProfileForm({
  initialWorkspace,
  submitLabel = 'Save Business Profile',
  onSaved,
}: BusinessProfileFormProps) {
  const queryClient = useQueryClient();
  const [legalName, setLegalName] = useState(initialWorkspace?.legalName ?? '');
  const [tradeName, setTradeName] = useState(initialWorkspace?.tradeName ?? '');
  const [taxpayerType, setTaxpayerType] = useState<TaxpayerType>(
    initialWorkspace?.taxpayerType ?? 'REGULAR_GST',
  );
  const [gstin, setGstin] = useState(initialWorkspace?.gstin ?? '');
  const [stateCode, setStateCode] = useState(initialWorkspace?.stateCode ?? '24');
  const [addressLine1, setAddressLine1] = useState(initialWorkspace?.addressLine1 ?? '');
  const [addressLine2, setAddressLine2] = useState(initialWorkspace?.addressLine2 ?? '');
  const [city, setCity] = useState(initialWorkspace?.city ?? '');
  const [pincode, setPincode] = useState(initialWorkspace?.pincode ?? '');
  const [phone, setPhone] = useState(initialWorkspace?.phone ?? '');
  const [email, setEmail] = useState(initialWorkspace?.email ?? '');
  const [upiVpa, setUpiVpa] = useState(initialWorkspace?.upiVpa ?? '');
  const [invoicePrefix, setInvoicePrefix] = useState(initialWorkspace?.invoicePrefix ?? 'INV');
  const [formError, setFormError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    if (!initialWorkspace) return;
    setLegalName(initialWorkspace.legalName);
    setTradeName(initialWorkspace.tradeName);
    setTaxpayerType(initialWorkspace.taxpayerType);
    setGstin(initialWorkspace.gstin ?? '');
    setStateCode(initialWorkspace.stateCode);
    setAddressLine1(initialWorkspace.addressLine1);
    setAddressLine2(initialWorkspace.addressLine2);
    setCity(initialWorkspace.city);
    setPincode(initialWorkspace.pincode);
    setPhone(initialWorkspace.phone);
    setEmail(initialWorkspace.email);
    setUpiVpa(initialWorkspace.upiVpa);
    setInvoicePrefix(initialWorkspace.invoicePrefix);
  }, [initialWorkspace]);

  const { data: logoDataUrl } = useQuery({
    queryKey: ['workspace', 'logo'],
    queryFn: () => window.axiom.workspace.getLogoDataUrl(),
    enabled: Boolean(initialWorkspace),
  });

  const needsGstin = taxpayerType === 'REGULAR_GST' || taxpayerType === 'COMPOSITION';
  const gstinCheck = gstin.trim().length > 0 ? validateGstin(gstin) : null;

  const saveMutation = useMutation({
    mutationFn: (payload: SaveWorkspaceInput) => window.axiom.workspace.save(payload),
    onSuccess: (saved) => {
      setFormError(null);
      setSavedToast(true);
      void queryClient.invalidateQueries({ queryKey: ['workspace'] });
      setTimeout(() => setSavedToast(false), 3000);
      onSaved?.(saved);
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to save workspace profile';
      setFormError(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  const uploadLogoMutation = useMutation({
    mutationFn: (payload: { mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml'; base64Data: string }) =>
      window.axiom.workspace.uploadLogo(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspace', 'logo'] });
    },
  });

  function handleGstinChange(value: string) {
    const upper = value.toUpperCase().slice(0, 15);
    setGstin(upper);
    const res = validateGstin(upper);
    if (res.valid && res.stateCode) {
      setStateCode(res.stateCode);
    }
  }

  function handleLogoFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'] as const;
    if (!allowed.includes(file.type as (typeof allowed)[number])) {
      setFormError('Logo must be PNG, JPEG, WebP, or SVG');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64Data = result.split(',')[1] ?? '';
      if (base64Data) {
        uploadLogoMutation.mutate({
          mimeType: file.type as (typeof allowed)[number],
          base64Data,
        });
      }
    };
    reader.readAsDataURL(file);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    saveMutation.mutate({
      legalName,
      tradeName: tradeName.trim() || legalName,
      taxpayerType,
      gstin: needsGstin ? gstin.trim().toUpperCase() : null,
      stateCode,
      addressLine1,
      addressLine2,
      city,
      pincode,
      phone,
      email,
      upiVpa,
      invoicePrefix: invoicePrefix.trim() || 'INV',
      fyStartMonth: 4,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {formError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl bg-error-container px-4 py-3 text-sm text-on-error-container"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      {savedToast && (
        <div className="flex items-center gap-2 rounded-2xl bg-receivable-container px-4 py-3 text-sm font-medium text-receivable">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>Business profile saved to local SQLite.</span>
        </div>
      )}

      {/* 1. Taxpayer Regime Selector */}
      <div className="space-y-2.5">
        <label className="text-xs font-semibold tracking-wider uppercase text-on-surface-variant">
          Indian GST Taxpayer Regime
        </label>
        <div className="grid gap-3 md:grid-cols-3">
          {REGIMES.map((r) => {
            const active = taxpayerType === r.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setTaxpayerType(r.id)}
                className={`rounded-2xl border p-4 text-left transition-colors ${
                  active
                    ? 'border-primary bg-primary-container text-on-primary-container'
                    : 'border-outline-variant bg-surface-container text-on-surface hover:bg-surface-container-high'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{r.title}</span>
                  {active && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                </div>
                <p className="mt-1 text-xs opacity-85">{r.subtitle}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Core Identity & GSTIN */}
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-on-surface-variant">
            Shop / Trade Name *
          </span>
          <div className="relative">
            <Store className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-on-surface-variant" />
            <input
              type="text"
              required
              value={tradeName}
              onChange={(e) => {
                setTradeName(e.target.value);
                if (!legalName) setLegalName(e.target.value);
              }}
              placeholder="e.g., Sharma Kirana Store"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest py-2 pr-3 pl-9 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </div>
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-on-surface-variant">
            Legal Name (on GST / PAN) *
          </span>
          <div className="relative">
            <Building2 className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-on-surface-variant" />
            <input
              type="text"
              required
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              placeholder="e.g., Rajeshkumar Sharma"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest py-2 pr-3 pl-9 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </div>
        </label>

        {needsGstin && (
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-on-surface-variant">
              15-Digit GSTIN *
            </span>
            <input
              type="text"
              required
              maxLength={15}
              value={gstin}
              onChange={(e) => handleGstinChange(e.target.value)}
              placeholder="e.g., 24AABCU9603R1ZM"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-sm uppercase text-on-surface focus:border-primary focus:outline-none"
            />
            {gstinCheck && (
              <p
                className={`text-xs ${
                  gstinCheck.valid ? 'text-receivable' : 'text-payable'
                }`}
              >
                {gstinCheck.valid
                  ? `Valid GSTIN · ${getStateNameByCode(gstinCheck.stateCode ?? '') ?? ''} (${gstinCheck.stateCode})`
                  : gstinCheck.error}
              </p>
            )}
          </label>
        )}

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-on-surface-variant">
            Business State (Place of Supply Origin) *
          </span>
          <select
            value={stateCode}
            onChange={(e) => setStateCode(e.target.value)}
            className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
          >
            {INDIAN_STATES.map((st) => (
              <option key={st.code} value={st.code}>
                {st.code} — {st.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* 3. Address & Contact */}
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-on-surface-variant">Address Line 1</span>
          <input
            type="text"
            value={addressLine1}
            onChange={(e) => setAddressLine1(e.target.value)}
            placeholder="Shop No., Market / Street"
            className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-on-surface-variant">Address Line 2</span>
          <input
            type="text"
            value={addressLine2}
            onChange={(e) => setAddressLine2(e.target.value)}
            placeholder="Area / Landmark"
            className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-on-surface-variant">City</span>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Ahmedabad"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-on-surface-variant">PIN Code</span>
            <input
              type="text"
              maxLength={6}
              value={pincode}
              onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="380001"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-on-surface-variant">Phone</span>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-on-surface-variant">Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="shop@example.com"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </label>
        </div>
      </div>

      {/* 4. Billing, UPI QR & FY */}
      <div className="grid gap-4 md:grid-cols-3">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-on-surface-variant">
            UPI VPA (for Invoice QR)
          </span>
          <input
            type="text"
            value={upiVpa}
            onChange={(e) => setUpiVpa(e.target.value)}
            placeholder="sharmakirana@upi"
            className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-on-surface-variant">Invoice Prefix *</span>
          <div className="relative">
            <ReceiptText className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-on-surface-variant" />
            <input
              type="text"
              required
              maxLength={12}
              value={invoicePrefix}
              onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
              placeholder="INV"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest py-2 pr-3 pl-9 font-mono text-sm uppercase text-on-surface focus:border-primary focus:outline-none"
            />
          </div>
        </label>

        <div className="space-y-1.5">
          <span className="text-xs font-medium text-on-surface-variant">Financial Year</span>
          <div className="flex h-[38px] items-center rounded-xl border border-outline-variant bg-surface-container px-3 text-sm text-on-surface-variant">
            FY {getIndianFinancialYear()} (Apr 1 – Mar 31)
          </div>
        </div>
      </div>

      {/* Optional Shop Logo (after initial workspace exists) */}
      {initialWorkspace && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-outline-variant bg-surface-container p-4">
          <div className="flex items-center gap-3">
            {logoDataUrl ? (
              <img
                src={logoDataUrl}
                alt="Shop logo"
                className="h-12 w-12 rounded-xl border border-outline-variant object-contain bg-surface-container-lowest p-1"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-surface-container-high text-on-surface-variant">
                <ImagePlus className="h-5 w-5" />
              </div>
            )}
            <div>
              <div className="text-sm font-medium text-on-surface">Invoice Shop Logo</div>
              <div className="text-xs text-on-surface-variant">
                Stored offline in LocalBlobStore (PNG, JPEG, WebP, or SVG)
              </div>
            </div>
          </div>
          <label className="cursor-pointer rounded-full border border-outline-variant bg-surface-container-lowest px-4 py-2 text-xs font-medium text-on-surface hover:bg-surface-container-high">
            {uploadLogoMutation.isPending ? 'Uploading...' : 'Upload Logo'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="hidden"
              onChange={handleLogoFile}
            />
          </label>
        </div>
      )}

      <div className="flex items-center justify-end gap-3 pt-2">
        <button
          type="submit"
          disabled={saveMutation.isPending}
          className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-2.5 text-sm font-medium text-on-primary transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          <Save className="h-4 w-4" />
          <span>{saveMutation.isPending ? 'Saving...' : submitLabel}</span>
        </button>
      </div>
    </form>
  );
}
