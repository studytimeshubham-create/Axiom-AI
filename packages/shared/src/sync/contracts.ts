import { z } from 'zod';

/**
 * Synced tables ordered by foreign-key dependency topology so fresh devices
 * can materialize a full workspace cleanly in one transaction.
 */
export const SYNCED_TABLES = [
  'workspaces',
  'accounts',
  'parties',
  'items',
  'documents',
  'document_lines',
  'journal_entries',
  'journal_lines',
  'payments',
  'payment_allocations',
  'stock_movements',
  'expenses',
] as const;

export const SyncEntityTableSchema = z.enum(SYNCED_TABLES);
export type SyncEntityTable = z.infer<typeof SyncEntityTableSchema>;

/**
 * Append-only financial event tables merged strictly by UUIDv7 set union.
 * Two offline devices never clobber balances or stock movements.
 */
export const APPEND_ONLY_SYNC_TABLES: ReadonlySet<SyncEntityTable> = new Set<SyncEntityTable>([
  'stock_movements',
  'journal_entries',
  'journal_lines',
  'payments',
  'payment_allocations',
]);

export const SyncOperationSchema = z.enum(['UPSERT', 'APPEND']);
export type SyncOperation = z.infer<typeof SyncOperationSchema>;

export const SyncOpSchema = z.object({
  seqId: z.number().int().positive().optional(),
  entityTable: SyncEntityTableSchema,
  entityId: z.string().min(1),
  operation: SyncOperationSchema,
  payload: z.record(z.string(), z.unknown()),
  hlcTs: z.string().min(10),
  originDeviceId: z.string().min(1).optional(),
});
export type SyncOp = z.infer<typeof SyncOpSchema>;

export const SyncPushRequestSchema = z.object({
  deviceId: z.string().min(1).max(120),
  workspaceId: z.string().min(1).max(120),
  ops: z.array(SyncOpSchema).max(500),
});
export type SyncPushRequest = z.infer<typeof SyncPushRequestSchema>;

export const SyncPushResponseSchema = z.object({
  ackedSeqIds: z.array(z.number().int()),
  acceptedCount: z.number().int().min(0),
  duplicateCount: z.number().int().min(0),
  serverHlc: z.string(),
});
export type SyncPushResponse = z.infer<typeof SyncPushResponseSchema>;

export const SyncPullResponseSchema = z.object({
  ops: z.array(SyncOpSchema),
  nextHlc: z.string().nullable(),
  hasMore: z.boolean(),
  serverTime: z.number().int(),
});
export type SyncPullResponse = z.infer<typeof SyncPullResponseSchema>;

/* ─────────────────────────── Cloud Auth Contracts ─────────────────────────── */

export const CloudRegisterInputSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  displayName: z.string().trim().min(1, 'Name is required').max(100),
  workspaceId: z.string().min(1).max(120).optional(),
});
export type CloudRegisterInput = z.infer<typeof CloudRegisterInputSchema>;

export const CloudLoginInputSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required').max(128),
});
export type CloudLoginInput = z.infer<typeof CloudLoginInputSchema>;

export const CloudGoogleAuthInputSchema = z.object({
  idToken: z.string().min(10),
  workspaceId: z.string().min(1).max(120).optional(),
});
export type CloudGoogleAuthInput = z.infer<typeof CloudGoogleAuthInputSchema>;

export const CloudRefreshInputSchema = z.object({
  refreshToken: z.string().min(16),
});
export type CloudRefreshInput = z.infer<typeof CloudRefreshInputSchema>;

export const CloudUserDtoSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  displayName: z.string(),
  workspaceId: z.string(),
  authProvider: z.enum(['EMAIL', 'GOOGLE']),
});
export type CloudUserDto = z.infer<typeof CloudUserDtoSchema>;

export const CloudAuthResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresInSeconds: z.number().int().positive(),
  user: CloudUserDtoSchema,
});
export type CloudAuthResponse = z.infer<typeof CloudAuthResponseSchema>;

/* ─────────────────────────── Desktop Sync Status DTO ─────────────────────────── */

export const SyncStateStatusSchema = z.enum([
  'LOCAL_ONLY',
  'SYNCED',
  'SYNCING',
  'OFFLINE',
  'ERROR',
]);
export type SyncStateStatus = z.infer<typeof SyncStateStatusSchema>;

export const CloudSyncStatusDtoSchema = z.object({
  status: SyncStateStatusSchema,
  signedIn: z.boolean(),
  apiBaseUrl: z.string(),
  userEmail: z.string().nullable(),
  displayName: z.string().nullable(),
  cloudWorkspaceId: z.string().nullable(),
  deviceId: z.string(),
  deviceSeriesSuffix: z.string(),
  pendingOutboxCount: z.number().int().min(0),
  lastPulledHlc: z.string().nullable(),
  lastSyncedAt: z.number().int().nullable(),
  lastError: z.string().nullable(),
  googleOAuthConfigured: z.boolean(),
  googleClientIdHint: z.string().nullable(),
  blobStorageMode: z.literal('local_fallback'),
});
export type CloudSyncStatusDto = z.infer<typeof CloudSyncStatusDtoSchema>;

export const SyncNowResultDtoSchema = z.object({
  ok: z.boolean(),
  pushedCount: z.number().int().min(0),
  pulledCount: z.number().int().min(0),
  status: CloudSyncStatusDtoSchema,
  error: z.string().nullable(),
});
export type SyncNowResultDto = z.infer<typeof SyncNowResultDtoSchema>;
