import { z } from 'zod';

export const AiProviderIdSchema = z.enum(['colab_gemma4', 'ai_studio_free', 'ai_studio_paid']);
export type AiProviderId = z.infer<typeof AiProviderIdSchema>;

export const TtsProviderIdSchema = z.enum([
  'maya_research_colab',
  'google_cloud_tts',
  'web_speech',
]);
export type TtsProviderId = z.infer<typeof TtsProviderIdSchema>;

export const AiCapabilitySchema = z.enum(['voice', 'ocr', 'general']);
export type AiCapability = z.infer<typeof AiCapabilitySchema>;

export const TtsLanguageSchema = z.enum(['hi-IN', 'gu-IN', 'en-IN']);
export type TtsLanguage = z.infer<typeof TtsLanguageSchema>;

export const AiSettingsDtoSchema = z.object({
  fallbackOrder: z.array(AiProviderIdSchema).length(3),
  voicePrimaryOverride: AiProviderIdSchema.nullable(),
  ocrPrimaryOverride: AiProviderIdSchema.nullable(),
  colab: z.object({
    enabled: z.boolean(),
    baseUrl: z.string(),
    model: z.string(),
    timeoutMs: z.number().int().min(2000).max(120000),
    hasBearerToken: z.boolean(),
    bearerTokenPreview: z.string().nullable(),
    cooldownUntilMs: z.number().int().nullable(),
  }),
  aiStudioFree: z.object({
    enabled: z.boolean(),
    model: z.string(),
    rpmLimit: z.number().int().min(1).max(120),
    rpdLimit: z.number().int().min(10).max(10000),
    hasApiKey: z.boolean(),
    apiKeyPreview: z.string().nullable(),
    cooldownUntilMs: z.number().int().nullable(),
    requestsLastMinute: z.number().int().min(0),
    requestsToday: z.number().int().min(0),
  }),
  aiStudioPaid: z.object({
    enabled: z.boolean(),
    model: z.string(),
    maxConcurrency: z.number().int().min(1).max(8),
    hasApiKey: z.boolean(),
    apiKeyPreview: z.string().nullable(),
    cooldownUntilMs: z.number().int().nullable(),
    totalRequests: z.number().int().min(0),
    totalTokensEstimated: z.number().int().min(0),
  }),
  tts: z.object({
    primaryProvider: TtsProviderIdSchema,
    fallbackToWebSpeech: z.boolean(),
    mayaColabUrl: z.string(),
    mayaTimeoutMs: z.number().int().min(1500).max(30000),
    mayaVoicePreset: z.string(),
    hasMayaToken: z.boolean(),
    mayaTokenPreview: z.string().nullable(),
    hasGoogleTtsKey: z.boolean(),
    googleTtsKeyPreview: z.string().nullable(),
  }),
});
export type AiSettingsDto = z.infer<typeof AiSettingsDtoSchema>;

export const SaveAiSettingsInputSchema = z.object({
  fallbackOrder: z.array(AiProviderIdSchema).length(3).optional(),
  voicePrimaryOverride: AiProviderIdSchema.nullable().optional(),
  ocrPrimaryOverride: AiProviderIdSchema.nullable().optional(),
  colab: z
    .object({
      enabled: z.boolean(),
      baseUrl: z.string().trim().max(300),
      model: z.string().trim().min(1).max(120),
      timeoutMs: z.number().int().min(2000).max(120000),
      bearerToken: z.string().trim().max(300).optional(),
      clearBearerToken: z.boolean().optional(),
    })
    .optional(),
  aiStudioFree: z
    .object({
      enabled: z.boolean(),
      model: z.string().trim().min(1).max(120),
      rpmLimit: z.number().int().min(1).max(120),
      rpdLimit: z.number().int().min(10).max(10000),
      apiKey: z.string().trim().max(300).optional(),
      clearApiKey: z.boolean().optional(),
    })
    .optional(),
  aiStudioPaid: z
    .object({
      enabled: z.boolean(),
      model: z.string().trim().min(1).max(120),
      maxConcurrency: z.number().int().min(1).max(8),
      apiKey: z.string().trim().max(300).optional(),
      clearApiKey: z.boolean().optional(),
    })
    .optional(),
  tts: z
    .object({
      primaryProvider: TtsProviderIdSchema,
      fallbackToWebSpeech: z.boolean(),
      mayaColabUrl: z.string().trim().max(300),
      mayaTimeoutMs: z.number().int().min(1500).max(30000),
      mayaVoicePreset: z.string().trim().max(120),
      mayaToken: z.string().trim().max(300).optional(),
      clearMayaToken: z.boolean().optional(),
      googleTtsKey: z.string().trim().max(300).optional(),
      clearGoogleTtsKey: z.boolean().optional(),
    })
    .optional(),
});
export type SaveAiSettingsInput = z.infer<typeof SaveAiSettingsInputSchema>;

export const ProviderHealthResultSchema = z.object({
  providerId: AiProviderIdSchema,
  ok: z.boolean(),
  latencyMs: z.number().int().min(0),
  model: z.string(),
  message: z.string(),
  checkedAt: z.number().int(),
});
export type ProviderHealthResult = z.infer<typeof ProviderHealthResultSchema>;

export const FailoverStepSchema = z.object({
  providerId: AiProviderIdSchema,
  outcome: z.enum(['SUCCESS', 'TIMEOUT', 'RATE_LIMITED', 'OFFLINE', 'SKIPPED_COOLDOWN']),
  statusCode: z.number().int().optional(),
  latencyMs: z.number().int().min(0),
  detail: z.string(),
});
export type FailoverStep = z.infer<typeof FailoverStepSchema>;

export const FailoverSimulationResultSchema = z.object({
  ok: z.boolean(),
  steps: z.array(FailoverStepSchema),
  finalProviderId: AiProviderIdSchema.nullable(),
  responseText: z.string().nullable(),
});
export type FailoverSimulationResult = z.infer<typeof FailoverSimulationResultSchema>;

export const TtsTestInputSchema = z.object({
  text: z.string().trim().min(1).max(400),
  lang: TtsLanguageSchema.default('hi-IN'),
  providerOverride: TtsProviderIdSchema.optional(),
});
export type TtsTestInput = z.infer<typeof TtsTestInputSchema>;

export const TtsSynthesizeResultSchema = z.object({
  providerUsed: TtsProviderIdSchema,
  fallbackTriggered: z.boolean(),
  audioBase64: z.string().nullable(),
  mimeType: z.string().nullable(),
  text: z.string(),
  lang: TtsLanguageSchema,
  latencyMs: z.number().int().min(0),
  detail: z.string(),
});
export type TtsSynthesizeResult = z.infer<typeof TtsSynthesizeResultSchema>;
