import {
  AiSettingsDtoSchema,
  SaveAiSettingsInputSchema,
  type AiProviderId,
  type AiSettingsDto,
  type SaveAiSettingsInput,
  type TtsProviderId,
} from '@axiom/shared';
import type { DatabaseContext } from '../db/database';
import { SecretVault } from '../security/secretVault';

const AI_CONFIG_SETTING_KEY = 'ai:gateway_config';

export const AI_VAULT_KEYS = {
  COLAB_BEARER_TOKEN: 'ai_colab_bearer_token',
  AI_STUDIO_FREE_KEY: 'ai_studio_free_api_key',
  AI_STUDIO_PAID_KEY: 'ai_studio_paid_api_key',
  MAYA_TTS_TOKEN: 'tts_maya_colab_token',
  GOOGLE_TTS_KEY: 'tts_google_cloud_api_key',
} as const;

export interface StoredAiConfig {
  fallbackOrder: AiProviderId[];
  voicePrimaryOverride: AiProviderId | null;
  ocrPrimaryOverride: AiProviderId | null;
  colab: {
    enabled: boolean;
    baseUrl: string;
    model: string;
    timeoutMs: number;
  };
  aiStudioFree: {
    enabled: boolean;
    model: string;
    rpmLimit: number;
    rpdLimit: number;
  };
  aiStudioPaid: {
    enabled: boolean;
    model: string;
    maxConcurrency: number;
    totalRequests: number;
    totalTokensEstimated: number;
  };
  tts: {
    primaryProvider: TtsProviderId;
    fallbackToWebSpeech: boolean;
    mayaColabUrl: string;
    mayaTimeoutMs: number;
    mayaVoicePreset: string;
  };
}

const DEFAULT_CONFIG: StoredAiConfig = {
  fallbackOrder: ['colab_gemma4', 'ai_studio_free', 'ai_studio_paid'],
  voicePrimaryOverride: null,
  ocrPrimaryOverride: null,
  colab: {
    enabled: true,
    baseUrl: '',
    model: 'google/gemma-4-E4B-it',
    timeoutMs: 25_000,
  },
  aiStudioFree: {
    enabled: true,
    model: 'gemini-2.5-flash',
    rpmLimit: 10,
    rpdLimit: 250,
  },
  aiStudioPaid: {
    enabled: true,
    model: 'gemini-2.5-flash',
    maxConcurrency: 3,
    totalRequests: 0,
    totalTokensEstimated: 0,
  },
  tts: {
    primaryProvider: 'maya_research_colab',
    fallbackToWebSpeech: true,
    mayaColabUrl: '',
    mayaTimeoutMs: 5_000,
    mayaVoicePreset: 'indian_warm_female',
  },
};

export function maskSecretValue(secret: string | null): string | null {
  if (!secret || !secret.trim()) return null;
  const trimmed = secret.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export class AiConfigStore {
  readonly vault: SecretVault;

  constructor(private readonly dbCtx: DatabaseContext) {
    this.vault = new SecretVault(dbCtx);
  }

  loadRawConfig(): StoredAiConfig {
    const row = this.dbCtx.sqlite
      .prepare<[string], { value_json: string }>(
        'SELECT value_json FROM local_settings WHERE key = ?',
      )
      .get(AI_CONFIG_SETTING_KEY);
    if (!row) return structuredClone(DEFAULT_CONFIG);
    try {
      const parsed = JSON.parse(row.value_json) as Partial<StoredAiConfig>;
      return {
        fallbackOrder:
          Array.isArray(parsed.fallbackOrder) && parsed.fallbackOrder.length === 3
            ? parsed.fallbackOrder
            : [...DEFAULT_CONFIG.fallbackOrder],
        voicePrimaryOverride: parsed.voicePrimaryOverride ?? null,
        ocrPrimaryOverride: parsed.ocrPrimaryOverride ?? null,
        colab: { ...DEFAULT_CONFIG.colab, ...(parsed.colab ?? {}) },
        aiStudioFree: { ...DEFAULT_CONFIG.aiStudioFree, ...(parsed.aiStudioFree ?? {}) },
        aiStudioPaid: { ...DEFAULT_CONFIG.aiStudioPaid, ...(parsed.aiStudioPaid ?? {}) },
        tts: { ...DEFAULT_CONFIG.tts, ...(parsed.tts ?? {}) },
      };
    } catch {
      return structuredClone(DEFAULT_CONFIG);
    }
  }

  persistRawConfig(cfg: StoredAiConfig): void {
    this.dbCtx.sqlite
      .prepare(
        `INSERT INTO local_settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run(AI_CONFIG_SETTING_KEY, JSON.stringify(cfg), Date.now());
  }

  saveInput(rawInput: SaveAiSettingsInput): StoredAiConfig {
    const input = SaveAiSettingsInputSchema.parse(rawInput);
    const current = this.loadRawConfig();

    if (input.fallbackOrder) {
      const unique = new Set(input.fallbackOrder);
      if (unique.size !== 3) {
        throw new Error('Fallback order must contain all 3 distinct AI providers.');
      }
      current.fallbackOrder = [...input.fallbackOrder];
    }
    if (input.voicePrimaryOverride !== undefined) {
      current.voicePrimaryOverride = input.voicePrimaryOverride;
    }
    if (input.ocrPrimaryOverride !== undefined) {
      current.ocrPrimaryOverride = input.ocrPrimaryOverride;
    }

    if (input.colab) {
      current.colab = {
        enabled: input.colab.enabled,
        baseUrl: input.colab.baseUrl.replace(/\/+$/, ''),
        model: input.colab.model,
        timeoutMs: input.colab.timeoutMs,
      };
      if (input.colab.clearBearerToken) {
        this.vault.deleteSecret(AI_VAULT_KEYS.COLAB_BEARER_TOKEN);
      } else if (input.colab.bearerToken && input.colab.bearerToken.trim()) {
        this.vault.setSecret(AI_VAULT_KEYS.COLAB_BEARER_TOKEN, input.colab.bearerToken.trim());
      }
    }

    if (input.aiStudioFree) {
      current.aiStudioFree = {
        enabled: input.aiStudioFree.enabled,
        model: input.aiStudioFree.model,
        rpmLimit: input.aiStudioFree.rpmLimit,
        rpdLimit: input.aiStudioFree.rpdLimit,
      };
      if (input.aiStudioFree.clearApiKey) {
        this.vault.deleteSecret(AI_VAULT_KEYS.AI_STUDIO_FREE_KEY);
      } else if (input.aiStudioFree.apiKey && input.aiStudioFree.apiKey.trim()) {
        this.vault.setSecret(AI_VAULT_KEYS.AI_STUDIO_FREE_KEY, input.aiStudioFree.apiKey.trim());
      }
    }

    if (input.aiStudioPaid) {
      current.aiStudioPaid = {
        ...current.aiStudioPaid,
        enabled: input.aiStudioPaid.enabled,
        model: input.aiStudioPaid.model,
        maxConcurrency: input.aiStudioPaid.maxConcurrency,
      };
      if (input.aiStudioPaid.clearApiKey) {
        this.vault.deleteSecret(AI_VAULT_KEYS.AI_STUDIO_PAID_KEY);
      } else if (input.aiStudioPaid.apiKey && input.aiStudioPaid.apiKey.trim()) {
        this.vault.setSecret(AI_VAULT_KEYS.AI_STUDIO_PAID_KEY, input.aiStudioPaid.apiKey.trim());
      }
    }

    if (input.tts) {
      current.tts = {
        primaryProvider: input.tts.primaryProvider,
        fallbackToWebSpeech: input.tts.fallbackToWebSpeech,
        mayaColabUrl: input.tts.mayaColabUrl.replace(/\/+$/, ''),
        mayaTimeoutMs: input.tts.mayaTimeoutMs,
        mayaVoicePreset: input.tts.mayaVoicePreset || 'indian_warm_female',
      };
      if (input.tts.clearMayaToken) {
        this.vault.deleteSecret(AI_VAULT_KEYS.MAYA_TTS_TOKEN);
      } else if (input.tts.mayaToken && input.tts.mayaToken.trim()) {
        this.vault.setSecret(AI_VAULT_KEYS.MAYA_TTS_TOKEN, input.tts.mayaToken.trim());
      }
      if (input.tts.clearGoogleTtsKey) {
        this.vault.deleteSecret(AI_VAULT_KEYS.GOOGLE_TTS_KEY);
      } else if (input.tts.googleTtsKey && input.tts.googleTtsKey.trim()) {
        this.vault.setSecret(AI_VAULT_KEYS.GOOGLE_TTS_KEY, input.tts.googleTtsKey.trim());
      }
    }

    this.persistRawConfig(current);
    return current;
  }

  incrementPaidUsage(estimatedTokens: number): void {
    const cfg = this.loadRawConfig();
    cfg.aiStudioPaid.totalRequests += 1;
    cfg.aiStudioPaid.totalTokensEstimated += Math.max(0, Math.trunc(estimatedTokens));
    this.persistRawConfig(cfg);
  }

  /**
   * Builds a strictly redacted DTO for Renderer — raw keys/tokens NEVER leave Main.
   */
  toSafeDto(runtimeStats: {
    cooldowns: Partial<Record<AiProviderId, number>>;
    freeRequestsLastMinute: number;
    freeRequestsToday: number;
  }): AiSettingsDto {
    const cfg = this.loadRawConfig();
    const now = Date.now();
    const activeCooldown = (id: AiProviderId) => {
      const until = runtimeStats.cooldowns[id];
      return until && until > now ? until : null;
    };

    const colabToken = this.vault.getSecret(AI_VAULT_KEYS.COLAB_BEARER_TOKEN);
    const freeKey = this.vault.getSecret(AI_VAULT_KEYS.AI_STUDIO_FREE_KEY);
    const paidKey = this.vault.getSecret(AI_VAULT_KEYS.AI_STUDIO_PAID_KEY);
    const mayaToken = this.vault.getSecret(AI_VAULT_KEYS.MAYA_TTS_TOKEN);
    const googleTtsKey = this.vault.getSecret(AI_VAULT_KEYS.GOOGLE_TTS_KEY);

    return AiSettingsDtoSchema.parse({
      fallbackOrder: cfg.fallbackOrder,
      voicePrimaryOverride: cfg.voicePrimaryOverride,
      ocrPrimaryOverride: cfg.ocrPrimaryOverride,
      colab: {
        ...cfg.colab,
        hasBearerToken: Boolean(colabToken),
        bearerTokenPreview: maskSecretValue(colabToken),
        cooldownUntilMs: activeCooldown('colab_gemma4'),
      },
      aiStudioFree: {
        ...cfg.aiStudioFree,
        hasApiKey: Boolean(freeKey),
        apiKeyPreview: maskSecretValue(freeKey),
        cooldownUntilMs: activeCooldown('ai_studio_free'),
        requestsLastMinute: runtimeStats.freeRequestsLastMinute,
        requestsToday: runtimeStats.freeRequestsToday,
      },
      aiStudioPaid: {
        ...cfg.aiStudioPaid,
        hasApiKey: Boolean(paidKey),
        apiKeyPreview: maskSecretValue(paidKey),
        cooldownUntilMs: activeCooldown('ai_studio_paid'),
      },
      tts: {
        ...cfg.tts,
        hasMayaToken: Boolean(mayaToken),
        mayaTokenPreview: maskSecretValue(mayaToken),
        hasGoogleTtsKey: Boolean(googleTtsKey),
        googleTtsKeyPreview: maskSecretValue(googleTtsKey),
      },
    });
  }
}
