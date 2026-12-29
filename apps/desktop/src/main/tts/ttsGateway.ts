import {
  TtsSynthesizeResultSchema,
  TtsTestInputSchema,
  type TtsLanguage,
  type TtsProviderId,
  type TtsSynthesizeResult,
  type TtsTestInput,
} from '@axiom/shared';
import { AI_VAULT_KEYS, AiConfigStore } from '../ai/configStore';

export interface TtsGatewayOptions {
  fetchImpl?: typeof fetch;
  nowFn?: () => number;
}

const GOOGLE_TTS_VOICES: Record<TtsLanguage, { languageCode: string; name: string }> = {
  'hi-IN': { languageCode: 'hi-IN', name: 'hi-IN-Wavenet-D' },
  'gu-IN': { languageCode: 'gu-IN', name: 'gu-IN-Wavenet-A' },
  'en-IN': { languageCode: 'en-IN', name: 'en-IN-Wavenet-D' },
};

/**
 * Pluggable TTS Gateway supporting:
 * 1. Maya Research TTS (hosted on user's Google Colab tunnel URL)
 * 2. Google Cloud Text-to-Speech (optional BYOK)
 * 3. System / Web Speech API (renderer offline playback fallback)
 */
export class TTSGateway {
  private readonly fetchFn: typeof fetch;
  private readonly nowFn: () => number;

  constructor(
    private readonly store: AiConfigStore,
    options: TtsGatewayOptions = {},
  ) {
    this.fetchFn = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  async synthesize(rawInput: TtsTestInput): Promise<TtsSynthesizeResult> {
    const input = TtsTestInputSchema.parse(rawInput);
    const cfg = this.store.loadRawConfig().tts;
    const target: TtsProviderId = input.providerOverride ?? cfg.primaryProvider;
    const startMs = this.nowFn();

    if (target === 'web_speech') {
      return TtsSynthesizeResultSchema.parse({
        providerUsed: 'web_speech',
        fallbackTriggered: false,
        audioBase64: null,
        mimeType: null,
        text: input.text,
        lang: input.lang,
        latencyMs: 0,
        detail: 'Play locally using OS / Web Speech API',
      });
    }

    try {
      if (target === 'maya_research_colab') {
        if (!cfg.mayaColabUrl) {
          throw new Error('Maya Research Colab URL is not configured.');
        }
        const token = this.store.vault.getSecret(AI_VAULT_KEYS.MAYA_TTS_TOKEN);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), cfg.mayaTimeoutMs);
        try {
          const res = await this.fetchFn(`${cfg.mayaColabUrl}/tts`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              text: input.text,
              language: input.lang,
              voice_preset: cfg.mayaVoicePreset,
            }),
            signal: controller.signal,
          });
          if (!res.ok) {
            throw new Error(`Maya TTS HTTP ${res.status}`);
          }
          const contentType = res.headers.get('content-type') || 'audio/wav';
          if (contentType.includes('application/json')) {
            const json = (await res.json()) as { audio_base64?: string; mime_type?: string };
            if (!json.audio_base64) throw new Error('Maya TTS JSON missing audio_base64');
            return TtsSynthesizeResultSchema.parse({
              providerUsed: 'maya_research_colab',
              fallbackTriggered: false,
              audioBase64: json.audio_base64,
              mimeType: json.mime_type || 'audio/wav',
              text: input.text,
              lang: input.lang,
              latencyMs: Math.max(1, this.nowFn() - startMs),
              detail: 'Synthesized via Maya Research TTS on Google Colab',
            });
          }
          const buf = Buffer.from(await res.arrayBuffer());
          return TtsSynthesizeResultSchema.parse({
            providerUsed: 'maya_research_colab',
            fallbackTriggered: false,
            audioBase64: buf.toString('base64'),
            mimeType: contentType.split(';')[0] || 'audio/wav',
            text: input.text,
            lang: input.lang,
            latencyMs: Math.max(1, this.nowFn() - startMs),
            detail: 'Synthesized via Maya Research TTS on Google Colab',
          });
        } finally {
          clearTimeout(timer);
        }
      }

      // google_cloud_tts
      const apiKey = this.store.vault.getSecret(AI_VAULT_KEYS.GOOGLE_TTS_KEY);
      if (!apiKey) {
        throw new Error('Google Cloud TTS API key is not configured.');
      }
      const voice = GOOGLE_TTS_VOICES[input.lang];
      const res = await this.fetchFn(
        `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: { text: input.text },
            voice: { languageCode: voice.languageCode, name: voice.name },
            audioConfig: { audioEncoding: 'MP3' },
          }),
        },
      );
      if (!res.ok) {
        throw new Error(`Google Cloud TTS HTTP ${res.status}`);
      }
      const data = (await res.json()) as { audioContent?: string };
      if (!data.audioContent) throw new Error('Google Cloud TTS returned empty audio');
      return TtsSynthesizeResultSchema.parse({
        providerUsed: 'google_cloud_tts',
        fallbackTriggered: false,
        audioBase64: data.audioContent,
        mimeType: 'audio/mpeg',
        text: input.text,
        lang: input.lang,
        latencyMs: Math.max(1, this.nowFn() - startMs),
        detail: `Synthesized via Google Cloud TTS (${voice.name})`,
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'TTS provider unreachable';
      if (!cfg.fallbackToWebSpeech) {
        throw new Error(`TTS failed (${target}): ${reason}`);
      }
      return TtsSynthesizeResultSchema.parse({
        providerUsed: 'web_speech',
        fallbackTriggered: true,
        audioBase64: null,
        mimeType: null,
        text: input.text,
        lang: input.lang,
        latencyMs: Math.max(0, this.nowFn() - startMs),
        detail: `${target} failed (${reason}) -> fell back cleanly to Web Speech API`,
      });
    }
  }
}
