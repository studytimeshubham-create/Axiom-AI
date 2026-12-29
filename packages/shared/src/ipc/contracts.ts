import { z } from 'zod';

export const IPC_CHANNELS = {
  SYSTEM_GET_HEALTH: 'system:getHealth',
  SYSTEM_GET_SETTING: 'system:getSetting',
  SYSTEM_SET_SETTING: 'system:setSetting',
} as const;

export const ThemeModeSchema = z.enum(['light', 'dark']);
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

export const AllowedSettingKeySchema = z.enum(['theme_mode', 'nav_expanded']);
export type AllowedSettingKey = z.infer<typeof AllowedSettingKeySchema>;

export const GetSettingInputSchema = z.object({
  key: AllowedSettingKeySchema,
});
export type GetSettingInput = z.infer<typeof GetSettingInputSchema>;

export const SetSettingInputSchema = z.object({
  key: AllowedSettingKeySchema,
  value: z.union([ThemeModeSchema, z.boolean()]),
});
export type SetSettingInput = z.infer<typeof SetSettingInputSchema>;

export const SystemHealthSchema = z.object({
  appVersion: z.string(),
  electronVersion: z.string(),
  nodeVersion: z.string(),
  platform: z.string(),
  dbPath: z.string(),
  journalMode: z.string(),
  foreignKeysEnabled: z.boolean(),
  synchronousMode: z.number().int(),
  migrationsApplied: z.array(z.string()),
  deviceId: z.string().min(1),
  blobStorePath: z.string(),
  blobStoreMode: z.literal('local_fallback'),
  uptimeMs: z.number().nonnegative(),
});
export type SystemHealth = z.infer<typeof SystemHealthSchema>;

export const AppRouteIdSchema = z.enum([
  'dashboard',
  'billing',
  'parties',
  'purchases',
  'inventory',
  'ocr-queue',
  'gst-reports',
  'settings',
]);
export type AppRouteId = z.infer<typeof AppRouteIdSchema>;
