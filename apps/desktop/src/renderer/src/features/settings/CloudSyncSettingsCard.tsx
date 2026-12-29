import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  HardDrive,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';

export function CloudSyncSettingsCard() {
  const queryClient = useQueryClient();
  const { data: status } = useQuery({
    queryKey: ['sync', 'status'],
    queryFn: () => window.axiom.sync.getStatus(),
  });

  const [apiBaseUrl, setApiBaseUrl] = useState('https://axiom-ai-api.axiom-ai-shubham.workers.dev');
  const [seriesSuffix, setSeriesSuffix] = useState('');
  const [authTab, setAuthTab] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (status) {
      setApiBaseUrl(status.apiBaseUrl);
      setSeriesSuffix(status.deviceSeriesSuffix);
    }
  }, [status?.apiBaseUrl, status?.deviceSeriesSuffix]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries();
  };

  const configMutation = useMutation({
    mutationFn: () =>
      window.axiom.sync.configure({
        apiBaseUrl: apiBaseUrl.trim(),
        deviceSeriesSuffix: seriesSuffix.trim().toUpperCase(),
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Cloud API URL & device invoice suffix saved.' });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
    onError: (err) =>
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Save failed' }),
  });

  const emailAuthMutation = useMutation({
    mutationFn: async () => {
      if (authTab === 'REGISTER') {
        return window.axiom.sync.register({
          email: email.trim(),
          password,
          displayName: displayName.trim() || email.split('@')[0] || 'Shop Owner',
        });
      }
      return window.axiom.sync.login({ email: email.trim(), password });
    },
    onSuccess: () => {
      setPassword('');
      setFeedback({ type: 'ok', text: 'Signed in to Cloudflare Cloud Sync.' });
      invalidateAll();
    },
    onError: (err) =>
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Sign-in failed' }),
  });

  const googleMutation = useMutation({
    mutationFn: () => window.axiom.sync.loginGoogle(),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Signed in with Google OAuth.' });
      invalidateAll();
    },
    onError: (err) =>
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Google Sign-In failed' }),
  });

  const syncNowMutation = useMutation({
    mutationFn: () => window.axiom.sync.syncNow(),
    onSuccess: (res) => {
      if (res.ok) {
        setFeedback({
          type: 'ok',
          text: `Sync complete — pushed ${res.pushedCount} local op(s), pulled ${res.pulledCount} remote op(s).`,
        });
      } else {
        setFeedback({ type: 'err', text: res.error ?? 'Sync failed' });
      }
      invalidateAll();
    },
    onError: (err) =>
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Sync failed' }),
  });

  const logoutMutation = useMutation({
    mutationFn: () => window.axiom.sync.logout(),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Signed out. Local SQLite remains fully usable offline.' });
      invalidateAll();
    },
  });

  return (
    <section className="rounded-3xl border border-outline-variant bg-surface-container-low p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary-container text-on-primary-container">
            <Cloud className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-on-surface">
              Cloudflare D1 Multi-Device Sync &amp; Cloud Account
            </h2>
            <p className="mt-0.5 text-xs text-on-surface-variant">
              Offline-first bidirectional HLC delta sync via Cloudflare Workers + D1 + KV. Tokens
              are encrypted with Electron OS Vault (<code className="font-mono">safeStorage</code>).
            </p>
          </div>
        </div>
        {status && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
              status.signedIn
                ? status.status === 'OFFLINE' || status.status === 'ERROR'
                  ? 'bg-warning-container text-warning'
                  : 'bg-receivable-container text-receivable'
                : 'bg-surface-container-highest text-on-surface-variant'
            }`}
          >
            {status.signedIn ? (
              status.status === 'OFFLINE' ? (
                <CloudOff className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )
            ) : (
              <HardDrive className="h-3.5 w-3.5" />
            )}
            <span>
              {status.signedIn
                ? `${status.status} • ${status.pendingOutboxCount} pending`
                : `Local Only • ${status.pendingOutboxCount} queued`}
            </span>
          </span>
        )}
      </div>

      {/* LocalBlobStore notice while R2 is on hold */}
      <div className="mt-4 flex items-center gap-2 rounded-2xl bg-surface-container px-3.5 py-2.5 text-xs text-on-surface-variant">
        <HardDrive className="h-4 w-4 shrink-0 text-primary" />
        <span>
          <strong>Blob Storage:</strong> Local Fallback active (<code className="font-mono">LocalBlobStore</code>
          ; Cloudflare R2 on hold). Synced devices regenerate A4/A5 GST PDFs deterministically from
          synced D1 document rows.
        </span>
      </div>

      {/* Worker Endpoint & Optional Per-Device Invoice Suffix */}
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <label className="block sm:col-span-2">
          <span className="text-[11px] font-medium text-on-surface-variant">
            Cloudflare Worker API URL
          </span>
          <input
            type="url"
            value={apiBaseUrl}
            onChange={(e) => setApiBaseUrl(e.target.value)}
            placeholder="http://127.0.0.1:8787 or https://axiom-ai-api.<you>.workers.dev"
            className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface focus:border-primary focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-medium text-on-surface-variant">
            Device Invoice Suffix (Optional)
          </span>
          <input
            type="text"
            maxLength={8}
            value={seriesSuffix}
            onChange={(e) => setSeriesSuffix(e.target.value.toUpperCase())}
            placeholder="e.g. C1"
            className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-xs text-on-surface focus:border-primary focus:outline-none"
          />
        </label>
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] text-on-surface-variant">
          Device ID: {status?.deviceId ?? '—'}
        </span>
        <button
          type="button"
          disabled={configMutation.isPending}
          onClick={() => configMutation.mutate()}
          className="rounded-full border border-outline-variant bg-surface-container px-4 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container-high"
        >
          Save Endpoint &amp; Suffix
        </button>
      </div>

      {feedback && (
        <div
          className={`mt-4 rounded-2xl px-4 py-2.5 text-xs ${
            feedback.type === 'ok'
              ? 'bg-receivable-container text-receivable'
              : 'bg-error-container text-on-error-container'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Signed-in Session Panel OR Sign-In Form */}
      {status?.signedIn ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-outline-variant bg-surface-container p-4">
          <div className="space-y-1 text-xs">
            <div className="font-semibold text-on-surface">
              {status.displayName} ({status.userEmail})
            </div>
            <div className="font-mono text-[11px] text-on-surface-variant">
              Workspace: {status.cloudWorkspaceId}
            </div>
            <div className="text-[11px] text-on-surface-variant">
              Last Synced:{' '}
              {status.lastSyncedAt
                ? new Date(status.lastSyncedAt).toLocaleString('en-IN')
                : 'Not synced yet'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={syncNowMutation.isPending}
              onClick={() => syncNowMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncNowMutation.isPending ? 'animate-spin' : ''}`}
              />
              <span>{syncNowMutation.isPending ? 'Syncing...' : 'Sync Now'}</span>
            </button>
            <button
              type="button"
              disabled={logoutMutation.isPending}
              onClick={() => logoutMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant px-3.5 py-2 text-xs font-medium text-on-surface-variant hover:bg-surface-container-high"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-4 rounded-2xl border border-outline-variant bg-surface-container p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-full border border-outline-variant bg-surface-container-low p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setAuthTab('LOGIN')}
                className={`rounded-full px-3.5 py-1 font-semibold ${
                  authTab === 'LOGIN'
                    ? 'bg-primary text-on-primary'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setAuthTab('REGISTER')}
                className={`rounded-full px-3.5 py-1 font-semibold ${
                  authTab === 'REGISTER'
                    ? 'bg-primary text-on-primary'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Create Account
              </button>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-on-surface-variant">
              <ShieldCheck
                className={`h-3.5 w-3.5 ${
                  status?.googleOAuthConfigured ? 'text-receivable' : 'text-on-surface-variant'
                }`}
              />
              <span>
                {status?.googleOAuthConfigured
                  ? `Google OAuth ready (${status.googleClientIdHint})`
                  : 'Place client_secret.json to enable Google Sign-In'}
              </span>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {authTab === 'REGISTER' && (
              <label className="block sm:col-span-2">
                <span className="text-[11px] font-medium text-on-surface-variant">
                  Owner Display Name
                </span>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Shubham Patel"
                  className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface focus:border-primary focus:outline-none"
                />
              </label>
            )}
            <label className="block">
              <span className="text-[11px] font-medium text-on-surface-variant">Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@shop.in"
                className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface focus:border-primary focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-on-surface-variant">Password</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 characters"
                className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface focus:border-primary focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={emailAuthMutation.isPending || !email.trim() || !password}
              onClick={() => emailAuthMutation.mutate()}
              className="rounded-full bg-primary px-5 py-2 text-xs font-semibold text-on-primary hover:opacity-90 disabled:opacity-50"
            >
              {emailAuthMutation.isPending
                ? 'Please wait...'
                : authTab === 'REGISTER'
                  ? 'Register & Enable Sync'
                  : 'Sign In with Email'}
            </button>

            <button
              type="button"
              disabled={googleMutation.isPending || !status?.googleOAuthConfigured}
              onClick={() => googleMutation.mutate()}
              className="rounded-full border border-outline-variant bg-surface-container-lowest px-4 py-2 text-xs font-semibold text-on-surface hover:bg-surface-container-high disabled:opacity-50"
            >
              {googleMutation.isPending ? 'Waiting for Google...' : 'Continue with Google'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
