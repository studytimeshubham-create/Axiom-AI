import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Cpu,
  KeyRound,
  Play,
  ShieldCheck,
  Volume2,
  XCircle,
} from 'lucide-react';
import type {
  AiProviderId,
  FailoverSimulationResult,
  ProviderHealthResult,
  TtsLanguage,
  TtsProviderId,
  TtsSynthesizeResult,
} from '@axiom/shared/ipc';

const PROVIDER_LABELS: Record<AiProviderId, { title: string; subtitle: string }> = {
  colab_gemma4: {
    title: '1. Gemma 4 on Google Colab',
    subtitle: 'Your Colab Pro GPU tunnel (zero per-token cost, multimodal voice + OCR)',
  },
  ai_studio_free: {
    title: '2. Google AI Studio (Free Tier)',
    subtitle: 'Fast cloud fallback with local RPM/RPD tracker & automatic 429 cooldown',
  },
  ai_studio_paid: {
    title: '3. Google AI Studio (Paid API)',
    subtitle: 'High-throughput reliable fallback with local request/token counter',
  },
};

const TTS_SAMPLES: Record<TtsLanguage, string> = {
  'hi-IN': 'नमस्ते! आज की कुल बिक्री बयालीस हज़ार आठ सौ पचास रुपये है।',
  'gu-IN': 'નમસ્તે! આજનું કુલ વેચાણ બેતાળીસ હજાર આઠસો પચાસ રૂપિયા છે.',
  'en-IN': 'Namaste! Today total sales are rupees forty two thousand eight hundred fifty.',
};

export function AiAndTtsSettingsCard() {
  const queryClient = useQueryClient();
  const { data: cfg } = useQuery({
    queryKey: ['ai', 'config'],
    queryFn: () => window.axiom.ai.getConfig(),
  });

  const [fallbackOrder, setFallbackOrder] = useState<AiProviderId[]>([
    'colab_gemma4',
    'ai_studio_free',
    'ai_studio_paid',
  ]);
  const [voiceOverride, setVoiceOverride] = useState<AiProviderId | ''>('');
  const [ocrOverride, setOcrOverride] = useState<AiProviderId | ''>('');

  // Colab Gemma 4
  const [colabEnabled, setColabEnabled] = useState(true);
  const [colabUrl, setColabUrl] = useState('');
  const [colabModel, setColabModel] = useState('google/gemma-4-E4B-it');
  const [colabTimeoutMs, setColabTimeoutMs] = useState(25000);
  const [colabToken, setColabToken] = useState('');

  // AI Studio Free
  const [freeEnabled, setFreeEnabled] = useState(true);
  const [freeModel, setFreeModel] = useState('gemini-2.5-flash');
  const [freeRpm, setFreeRpm] = useState(10);
  const [freeRpd, setFreeRpd] = useState(250);
  const [freeKey, setFreeKey] = useState('');

  // AI Studio Paid
  const [paidEnabled, setPaidEnabled] = useState(true);
  const [paidModel, setPaidModel] = useState('gemini-2.5-flash');
  const [paidConcurrency, setPaidConcurrency] = useState(3);
  const [paidKey, setPaidKey] = useState('');

  // TTS Gateway (Maya Research Colab / Cloud / Web Speech)
  const [ttsPrimary, setTtsPrimary] = useState<TtsProviderId>('maya_research_colab');
  const [ttsFallback, setTtsFallback] = useState(true);
  const [mayaUrl, setMayaUrl] = useState('');
  const [mayaTimeoutMs, setMayaTimeoutMs] = useState(5000);
  const [mayaPreset, setMayaPreset] = useState('indian_warm_female');
  const [mayaToken, setMayaToken] = useState('');
  const [googleTtsKey, setGoogleTtsKey] = useState('');
  const [sampleLang, setSampleLang] = useState<TtsLanguage>('hi-IN');

  const [healthByProvider, setHealthByProvider] = useState<
    Partial<Record<AiProviderId, ProviderHealthResult>>
  >({});
  const [simResult, setSimResult] = useState<FailoverSimulationResult | null>(null);
  const [ttsFeedback, setTtsFeedback] = useState<TtsSynthesizeResult | null>(null);
  const [saveMessage, setSaveMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!cfg) return;
    setFallbackOrder(cfg.fallbackOrder);
    setVoiceOverride(cfg.voicePrimaryOverride ?? '');
    setOcrOverride(cfg.ocrPrimaryOverride ?? '');
    setColabEnabled(cfg.colab.enabled);
    setColabUrl(cfg.colab.baseUrl);
    setColabModel(cfg.colab.model);
    setColabTimeoutMs(cfg.colab.timeoutMs);
    setFreeEnabled(cfg.aiStudioFree.enabled);
    setFreeModel(cfg.aiStudioFree.model);
    setFreeRpm(cfg.aiStudioFree.rpmLimit);
    setFreeRpd(cfg.aiStudioFree.rpdLimit);
    setPaidEnabled(cfg.aiStudioPaid.enabled);
    setPaidModel(cfg.aiStudioPaid.model);
    setPaidConcurrency(cfg.aiStudioPaid.maxConcurrency);
    setTtsPrimary(cfg.tts.primaryProvider);
    setTtsFallback(cfg.tts.fallbackToWebSpeech);
    setMayaUrl(cfg.tts.mayaColabUrl);
    setMayaTimeoutMs(cfg.tts.mayaTimeoutMs);
    setMayaPreset(cfg.tts.mayaVoicePreset);
  }, [cfg]);

  const moveProvider = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= fallbackOrder.length) return;
    const copy = [...fallbackOrder];
    const tmp = copy[index]!;
    copy[index] = copy[nextIdx]!;
    copy[nextIdx] = tmp;
    setFallbackOrder(copy);
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      window.axiom.ai.saveConfig({
        fallbackOrder,
        voicePrimaryOverride: voiceOverride || null,
        ocrPrimaryOverride: ocrOverride || null,
        colab: {
          enabled: colabEnabled,
          baseUrl: colabUrl.trim(),
          model: colabModel.trim(),
          timeoutMs: colabTimeoutMs,
          ...(colabToken.trim() ? { bearerToken: colabToken.trim() } : {}),
        },
        aiStudioFree: {
          enabled: freeEnabled,
          model: freeModel.trim(),
          rpmLimit: freeRpm,
          rpdLimit: freeRpd,
          ...(freeKey.trim() ? { apiKey: freeKey.trim() } : {}),
        },
        aiStudioPaid: {
          enabled: paidEnabled,
          model: paidModel.trim(),
          maxConcurrency: paidConcurrency,
          ...(paidKey.trim() ? { apiKey: paidKey.trim() } : {}),
        },
        tts: {
          primaryProvider: ttsPrimary,
          fallbackToWebSpeech: ttsFallback,
          mayaColabUrl: mayaUrl.trim(),
          mayaTimeoutMs,
          mayaVoicePreset: mayaPreset.trim() || 'indian_warm_female',
          ...(mayaToken.trim() ? { mayaToken: mayaToken.trim() } : {}),
          ...(googleTtsKey.trim() ? { googleTtsKey: googleTtsKey.trim() } : {}),
        },
      }),
    onSuccess: () => {
      setColabToken('');
      setFreeKey('');
      setPaidKey('');
      setMayaToken('');
      setGoogleTtsKey('');
      setSaveMessage({
        type: 'ok',
        text: 'AI & TTS configuration saved. Keys encrypted in Electron OS Vault (safeStorage).',
      });
      void queryClient.invalidateQueries({ queryKey: ['ai'] });
    },
    onError: (err) =>
      setSaveMessage({ type: 'err', text: err instanceof Error ? err.message : 'Save failed' }),
  });

  const testProviderMutation = useMutation({
    mutationFn: (providerId: AiProviderId) => window.axiom.ai.testProvider(providerId),
    onSuccess: (res) => {
      setHealthByProvider((prev) => ({ ...prev, [res.providerId]: res }));
    },
  });

  const simulateMutation = useMutation({
    mutationFn: () => window.axiom.ai.simulateFailover(),
    onSuccess: (res) => setSimResult(res),
  });

  const ttsSampleMutation = useMutation({
    mutationFn: () =>
      window.axiom.ai.testTtsSample({
        text: TTS_SAMPLES[sampleLang],
        lang: sampleLang,
      }),
    onSuccess: (res) => {
      setTtsFeedback(res);
      if (res.audioBase64 && res.mimeType) {
        const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
        void audio.play().catch(() => {});
      } else if (res.providerUsed === 'web_speech' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(res.text);
        utter.lang = res.lang;
        window.speechSynthesis.speak(utter);
      }
    },
  });

  return (
    <section className="rounded-3xl border border-outline-variant bg-surface-container-low p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary-container text-on-primary-container">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-on-surface">
              BYOK AI Gateway &amp; Multilingual Voice TTS
            </h2>
            <p className="mt-0.5 text-xs text-on-surface-variant">
              Configure your 3-tier AI fallback chain (Colab Gemma 4, AI Studio Free, AI Studio
              Paid) and Maya Research TTS. Raw secrets stay encrypted in Electron Main.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary-container px-3 py-1 text-[11px] font-semibold text-on-secondary-container">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Owner PIN Protected</span>
        </span>
      </div>

      {/* Ordered Fallback Chain & Per-Capability Overrides */}
      <div className="rounded-2xl border border-outline-variant bg-surface-container p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-on-surface">AI Provider Fallback Priority</h3>
            <p className="text-[11px] text-on-surface-variant">
              Automatic failover on Colab timeout, HTTP 429 rate limits, or 5xx errors.
            </p>
          </div>
          <button
            type="button"
            disabled={simulateMutation.isPending}
            onClick={() => simulateMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest px-3.5 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container-high"
          >
            <Activity className="h-3.5 w-3.5 text-primary" />
            <span>Run Failover Simulator</span>
          </button>
        </div>

        <div className="space-y-2">
          {fallbackOrder.map((id, idx) => (
            <div
              key={id}
              className="flex items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2"
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-on-primary">
                  {idx + 1}
                </span>
                <div>
                  <div className="text-xs font-semibold text-on-surface">
                    {PROVIDER_LABELS[id].title}
                  </div>
                  <div className="text-[11px] text-on-surface-variant">
                    {PROVIDER_LABELS[id].subtitle}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveProvider(idx, -1)}
                  aria-label="Move up"
                  className="rounded-lg border border-outline-variant p-1.5 text-on-surface-variant hover:bg-surface-container-high disabled:opacity-35"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === fallbackOrder.length - 1}
                  onClick={() => moveProvider(idx, 1)}
                  aria-label="Move down"
                  className="rounded-lg border border-outline-variant p-1.5 text-on-surface-variant hover:bg-surface-container-high disabled:opacity-35"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="grid gap-3 pt-1 sm:grid-cols-2">
          <label className="block">
            <span className="text-[11px] font-medium text-on-surface-variant">
              Voice Assistant Primary Override
            </span>
            <select
              value={voiceOverride}
              onChange={(e) => setVoiceOverride(e.target.value as AiProviderId | '')}
              className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
            >
              <option value="">Use Default Fallback Order</option>
              <option value="colab_gemma4">Gemma 4 (Google Colab)</option>
              <option value="ai_studio_free">Google AI Studio (Free)</option>
              <option value="ai_studio_paid">Google AI Studio (Paid)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-on-surface-variant">
              Handwritten OCR Primary Override
            </span>
            <select
              value={ocrOverride}
              onChange={(e) => setOcrOverride(e.target.value as AiProviderId | '')}
              className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
            >
              <option value="">Use Default Fallback Order</option>
              <option value="colab_gemma4">Gemma 4 (Google Colab)</option>
              <option value="ai_studio_free">Google AI Studio (Free)</option>
              <option value="ai_studio_paid">Google AI Studio (Paid)</option>
            </select>
          </label>
        </div>

        {simResult && (
          <div className="rounded-xl border border-outline-variant bg-surface-container-low p-3 space-y-2">
            <div className="text-[11px] font-semibold text-on-surface">
              Failover Simulation Trace ({simResult.ok ? 'Recovered Automatically' : 'Failed'})
            </div>
            <div className="space-y-1">
              {simResult.steps.map((s) => (
                <div key={s.providerId} className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      s.outcome === 'SUCCESS'
                        ? 'bg-receivable-container text-receivable'
                        : 'bg-warning-container text-warning'
                    }`}
                  >
                    {s.outcome}
                  </span>
                  <span className="font-semibold text-on-surface">{s.providerId}</span>
                  <span className="text-on-surface-variant">
                    ({s.latencyMs}ms) — {s.detail}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Provider 1: Gemma 4 on Google Colab */}
      <div className="rounded-2xl border border-outline-variant bg-surface-container p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-on-surface">
            <input
              type="checkbox"
              checked={colabEnabled}
              onChange={(e) => setColabEnabled(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>Gemma 4 on Google Colab (Pro GPU Tunnel)</span>
          </label>
          <button
            type="button"
            disabled={testProviderMutation.isPending}
            onClick={() => testProviderMutation.mutate('colab_gemma4')}
            className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest px-3 py-1 text-[11px] font-semibold text-on-surface hover:bg-surface-container-high"
          >
            <Play className="h-3 w-3" />
            <span>Test Connection</span>
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="text-[11px] font-medium text-on-surface-variant">
              Colab Tunnel URL (from Axiom_AI_Colab_Server.ipynb)
            </span>
            <input
              type="url"
              value={colabUrl}
              onChange={(e) => setColabUrl(e.target.value)}
              placeholder="https://xxxx.trycloudflare.com"
              className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-on-surface-variant">Model ID</span>
            <input
              type="text"
              value={colabModel}
              onChange={(e) => setColabModel(e.target.value)}
              className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-xs text-on-surface"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-on-surface-variant">
              Bearer Token {cfg?.colab.bearerTokenPreview ? `(Saved: ${cfg.colab.bearerTokenPreview})` : '(Optional)'}
            </span>
            <input
              type="password"
              value={colabToken}
              onChange={(e) => setColabToken(e.target.value)}
              placeholder="Leave blank to keep saved token"
              className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-on-surface-variant">
              Cold-Start Timeout (ms)
            </span>
            <input
              type="number"
              min={2000}
              max={120000}
              value={colabTimeoutMs}
              onChange={(e) => setColabTimeoutMs(Number(e.target.value) || 25000)}
              className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
            />
          </label>
        </div>

        {healthByProvider.colab_gemma4 && (
          <ProviderHealthBadge result={healthByProvider.colab_gemma4} />
        )}
      </div>

      {/* Providers 2 & 3: Google AI Studio Free & Paid */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-outline-variant bg-surface-container p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-on-surface">
              <input
                type="checkbox"
                checked={freeEnabled}
                onChange={(e) => setFreeEnabled(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span>Google AI Studio (Free)</span>
            </label>
            <button
              type="button"
              disabled={testProviderMutation.isPending}
              onClick={() => testProviderMutation.mutate('ai_studio_free')}
              className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-[11px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              <Play className="h-3 w-3" />
              <span>Test</span>
            </button>
          </div>
          <label className="block">
            <span className="text-[11px] font-medium text-on-surface-variant">
              API Key {cfg?.aiStudioFree.apiKeyPreview ? `(Saved: ${cfg.aiStudioFree.apiKeyPreview})` : ''}
            </span>
            <input
              type="password"
              value={freeKey}
              onChange={(e) => setFreeKey(e.target.value)}
              placeholder="AIza... (blank keeps saved)"
              className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block col-span-2">
              <span className="text-[11px] font-medium text-on-surface-variant">Model</span>
              <input
                type="text"
                value={freeModel}
                onChange={(e) => setFreeModel(e.target.value)}
                className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-1.5 font-mono text-xs text-on-surface"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-on-surface-variant">RPM Cap</span>
              <input
                type="number"
                value={freeRpm}
                onChange={(e) => setFreeRpm(Number(e.target.value) || 10)}
                className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-xs text-on-surface"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-on-surface-variant">RPD Cap</span>
              <input
                type="number"
                value={freeRpd}
                onChange={(e) => setFreeRpd(Number(e.target.value) || 250)}
                className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-xs text-on-surface"
              />
            </label>
          </div>
          {healthByProvider.ai_studio_free && (
            <ProviderHealthBadge result={healthByProvider.ai_studio_free} />
          )}
        </div>

        <div className="rounded-2xl border border-outline-variant bg-surface-container p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-on-surface">
              <input
                type="checkbox"
                checked={paidEnabled}
                onChange={(e) => setPaidEnabled(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span>Google AI Studio (Paid)</span>
            </label>
            <button
              type="button"
              disabled={testProviderMutation.isPending}
              onClick={() => testProviderMutation.mutate('ai_studio_paid')}
              className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-[11px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              <Play className="h-3 w-3" />
              <span>Test</span>
            </button>
          </div>
          <label className="block">
            <span className="text-[11px] font-medium text-on-surface-variant">
              API Key {cfg?.aiStudioPaid.apiKeyPreview ? `(Saved: ${cfg.aiStudioPaid.apiKeyPreview})` : ''}
            </span>
            <input
              type="password"
              value={paidKey}
              onChange={(e) => setPaidKey(e.target.value)}
              placeholder="AIza... (blank keeps saved)"
              className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[11px] font-medium text-on-surface-variant">Model</span>
              <input
                type="text"
                value={paidModel}
                onChange={(e) => setPaidModel(e.target.value)}
                className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-1.5 font-mono text-xs text-on-surface"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-on-surface-variant">Concurrency</span>
              <input
                type="number"
                min={1}
                max={8}
                value={paidConcurrency}
                onChange={(e) => setPaidConcurrency(Number(e.target.value) || 3)}
                className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-xs text-on-surface"
              />
            </label>
          </div>
          <div className="text-[11px] text-on-surface-variant">
            Usage: {cfg?.aiStudioPaid.totalRequests ?? 0} reqs • ~
            {(cfg?.aiStudioPaid.totalTokensEstimated ?? 0).toLocaleString('en-IN')} tokens
          </div>
          {healthByProvider.ai_studio_paid && (
            <ProviderHealthBadge result={healthByProvider.ai_studio_paid} />
          )}
        </div>
      </div>

      {/* Pluggable TTS Gateway (Maya Research TTS on Colab / Google Cloud TTS / Web Speech) */}
      <div className="rounded-2xl border border-outline-variant bg-surface-container p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-on-surface">
            <Volume2 className="h-4 w-4 text-primary" />
            <span>Multilingual Voice TTS (Maya Research Colab / Cloud / Web Speech)</span>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={sampleLang}
              onChange={(e) => setSampleLang(e.target.value as TtsLanguage)}
              className="rounded-full border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-[11px] text-on-surface"
            >
              <option value="hi-IN">Hindi (हिन्दी)</option>
              <option value="gu-IN">Gujarati (ગુજરાતી)</option>
              <option value="en-IN">Indian English</option>
            </select>
            <button
              type="button"
              disabled={ttsSampleMutation.isPending}
              onClick={() => ttsSampleMutation.mutate()}
              className="inline-flex items-center gap-1 rounded-full bg-secondary-container px-3 py-1 text-[11px] font-semibold text-on-secondary-container hover:opacity-90"
            >
              <Volume2 className="h-3 w-3" />
              <span>Test Voice Sample</span>
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-[11px] font-medium text-on-surface-variant">
              Primary TTS Engine
            </span>
            <select
              value={ttsPrimary}
              onChange={(e) => setTtsPrimary(e.target.value as TtsProviderId)}
              className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
            >
              <option value="maya_research_colab">Maya Research TTS (Google Colab)</option>
              <option value="google_cloud_tts">Google Cloud TTS (BYOK)</option>
              <option value="web_speech">System / Web Speech API (Offline)</option>
            </select>
          </label>
          <label className="flex items-center gap-2 pt-5 text-xs text-on-surface">
            <input
              type="checkbox"
              checked={ttsFallback}
              onChange={(e) => setTtsFallback(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>Auto-fallback to Web Speech API on timeout / offline</span>
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-on-surface-variant">
              Maya Research Colab URL (same tunnel as Colab notebook)
            </span>
            <input
              type="url"
              value={mayaUrl}
              onChange={(e) => setMayaUrl(e.target.value)}
              placeholder="https://xxxx.trycloudflare.com"
              className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-on-surface-variant">
              Maya Bearer Token {cfg?.tts.mayaTokenPreview ? `(Saved: ${cfg.tts.mayaTokenPreview})` : '(Optional)'}
            </span>
            <input
              type="password"
              value={mayaToken}
              onChange={(e) => setMayaToken(e.target.value)}
              placeholder="Leave blank to keep saved token"
              className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-on-surface-variant">
              Maya Voice Preset &amp; Timeout (ms)
            </span>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <input
                type="text"
                value={mayaPreset}
                onChange={(e) => setMayaPreset(e.target.value)}
                className="rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
              />
              <input
                type="number"
                value={mayaTimeoutMs}
                onChange={(e) => setMayaTimeoutMs(Number(e.target.value) || 5000)}
                className="rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
              />
            </div>
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-on-surface-variant">
              Google Cloud TTS Key{' '}
              {cfg?.tts.googleTtsKeyPreview ? `(Saved: ${cfg.tts.googleTtsKeyPreview})` : '(Optional)'}
            </span>
            <input
              type="password"
              value={googleTtsKey}
              onChange={(e) => setGoogleTtsKey(e.target.value)}
              placeholder="AIza... (blank keeps saved)"
              className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
            />
          </label>
        </div>

        {ttsFeedback && (
          <div className="rounded-xl bg-surface-container-low px-3 py-2 text-[11px] text-on-surface-variant">
            <strong className="text-on-surface">{ttsFeedback.providerUsed}</strong> (
            {ttsFeedback.latencyMs}ms): {ttsFeedback.detail}
          </div>
        )}
      </div>

      {saveMessage && (
        <div
          className={`rounded-2xl px-4 py-2.5 text-xs ${
            saveMessage.type === 'ok'
              ? 'bg-receivable-container text-receivable'
              : 'bg-error-container text-on-error-container'
          }`}
        >
          {saveMessage.text}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          disabled={saveMutation.isPending}
          onClick={() => saveMutation.mutate()}
          className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-2.5 text-xs font-semibold text-on-primary hover:opacity-90 disabled:opacity-50"
        >
          <KeyRound className="h-4 w-4" />
          <span>{saveMutation.isPending ? 'Encrypting & Saving...' : 'Save AI & Voice Settings'}</span>
        </button>
      </div>
    </section>
  );
}

function ProviderHealthBadge({ result }: { result: ProviderHealthResult }) {
  return (
    <div
      className={`flex items-center gap-2 rounded-xl px-3 py-1.5 text-[11px] ${
        result.ok
          ? 'bg-receivable-container text-receivable'
          : 'bg-error-container text-on-error-container'
      }`}
    >
      {result.ok ? (
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <XCircle className="h-3.5 w-3.5 shrink-0" />
      )}
      <span className="font-semibold">{result.latencyMs}ms</span>
      <span className="truncate">{result.message}</span>
    </div>
  );
}
