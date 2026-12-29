import {
  CloudAuthResponseSchema,
  CloudLoginInputSchema,
  CloudRegisterInputSchema,
  CloudSyncStatusDtoSchema,
  observeRemoteHlc,
  SyncConfigureInputSchema,
  SyncNowResultDtoSchema,
  SyncPullResponseSchema,
  SyncPushResponseSchema,
  type CloudAuthResponse,
  type CloudLoginInput,
  type CloudRegisterInput,
  type CloudSyncStatusDto,
  type SyncConfigureInput,
  type SyncEntityTable,
  type SyncNowResultDto,
  type SyncOp,
  type SyncStateStatus,
} from '@axiom/shared';
import { getLocalSetting, setLocalSetting, type DatabaseContext } from '../db/database';
import { rebuildAllPartyBalanceCaches } from '../domain/ledgerEngine';
import { getActiveWorkspace } from '../domain/workspaceService';
import { SecretVault } from '../security/secretVault';
import {
  loadGoogleOAuthConfig,
  maskClientId,
  runGoogleDesktopOAuthFlow,
} from './googleOAuth';

const DEFAULT_API_BASE_URL = 'https://axiom-ai-api.axiom-ai-shubham.workers.dev';
const PUSH_BATCH_SIZE = 100;

const VAULT_KEYS = {
  ACCESS_TOKEN: 'cloud_access_token',
  REFRESH_TOKEN: 'cloud_refresh_token',
  USER_PROFILE: 'cloud_user_profile',
} as const;

interface StoredCloudProfile {
  id: string;
  email: string;
  displayName: string;
  workspaceId: string;
  authProvider: 'EMAIL' | 'GOOGLE';
}

export interface SyncEngineOptions {
  fetchImpl?: typeof fetch;
  extraOAuthSearchPaths?: string[];
  openExternalUrl?: (url: string) => Promise<void>;
}

interface OutboxRowRaw {
  seq_id: number;
  entity_table: string;
  entity_id: string;
  operation: string;
  payload_json: string;
  hlc_ts: string;
}

const POSTED_DOC_STATUSES = new Set([
  'POSTED',
  'PARTIALLY_PAID',
  'PAID',
  'VOIDED',
  'CONVERTED',
  'COMPLETED',
]);

/**
 * Offline-First Bidirectional HLC Delta Sync Engine (Electron Main <-> Cloudflare Workers + D1/KV).
 * - Keeps LocalBlobStore active while Cloudflare R2 is on hold.
 * - Uses append-only union merge for financial events (journals, payments, stock movements).
 * - Uses HLC LWW merge for mutable master/draft records and rebuilds party_balance_cache atomically.
 */
export class SyncEngine {
  private readonly vault: SecretVault;
  private readonly fetchFn: typeof fetch;
  private readonly extraOAuthPaths: string[];
  private readonly openExternalFn: (url: string) => Promise<void>;
  private isSyncing = false;
  private lastError: string | null = null;
  private isOffline = false;

  constructor(
    private readonly dbCtx: DatabaseContext,
    options: SyncEngineOptions = {},
  ) {
    this.vault = new SecretVault(dbCtx);
    this.fetchFn = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.extraOAuthPaths = options.extraOAuthSearchPaths ?? [];
    this.openExternalFn =
      options.openExternalUrl ??
      (async (url: string) => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { shell } = require('electron') as { shell: { openExternal: (u: string) => Promise<void> } };
        await shell.openExternal(url);
      });
  }

  private getApiBaseUrl(): string {
    const saved = getLocalSetting<string>(this.dbCtx.db, 'cloud_api_url');
    return (saved && saved.trim() ? saved.trim() : DEFAULT_API_BASE_URL).replace(/\/+$/, '');
  }

  private getStoredProfile(): StoredCloudProfile | null {
    const raw = this.vault.getSecret(VAULT_KEYS.USER_PROFILE);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as StoredCloudProfile;
    } catch {
      return null;
    }
  }

  private persistAuthSession(auth: CloudAuthResponse): void {
    this.vault.setSecret(VAULT_KEYS.ACCESS_TOKEN, auth.accessToken);
    this.vault.setSecret(VAULT_KEYS.REFRESH_TOKEN, auth.refreshToken);
    this.vault.setSecret(VAULT_KEYS.USER_PROFILE, JSON.stringify(auth.user));
    this.lastError = null;
    this.isOffline = false;
  }

  private getPendingOutboxCount(): number {
    const row = this.dbCtx.sqlite
      .prepare<[], { cnt: number }>('SELECT COUNT(*) AS cnt FROM sync_outbox WHERE synced_at IS NULL')
      .get();
    return Number(row?.cnt ?? 0);
  }

  private getSyncCursor(): { lastPulledHlc: string | null; lastSyncedAt: number | null } {
    const row = this.dbCtx.sqlite
      .prepare<[], { last_pulled_hlc: string | null; last_synced_at: number | null }>(
        'SELECT last_pulled_hlc, last_synced_at FROM sync_state WHERE id = 1',
      )
      .get();
    return {
      lastPulledHlc: row?.last_pulled_hlc ?? null,
      lastSyncedAt: row?.last_synced_at ?? null,
    };
  }

  getStatus(): CloudSyncStatusDto {
    const profile = this.getStoredProfile();
    const pendingOutboxCount = this.getPendingOutboxCount();
    const cursor = this.getSyncCursor();
    const oauthConfig = loadGoogleOAuthConfig(this.extraOAuthPaths);
    const deviceSeriesSuffix = getLocalSetting<string>(this.dbCtx.db, 'device_series_suffix') ?? '';

    let status: SyncStateStatus = 'LOCAL_ONLY';
    if (profile) {
      if (this.isSyncing) {
        status = 'SYNCING';
      } else if (this.isOffline) {
        status = 'OFFLINE';
      } else if (this.lastError) {
        status = 'ERROR';
      } else {
        status = 'SYNCED';
      }
    }

    return CloudSyncStatusDtoSchema.parse({
      status,
      signedIn: Boolean(profile),
      apiBaseUrl: this.getApiBaseUrl(),
      userEmail: profile?.email ?? null,
      displayName: profile?.displayName ?? null,
      cloudWorkspaceId: profile?.workspaceId ?? null,
      deviceId: this.dbCtx.deviceId,
      deviceSeriesSuffix,
      pendingOutboxCount,
      lastPulledHlc: cursor.lastPulledHlc,
      lastSyncedAt: cursor.lastSyncedAt,
      lastError: this.lastError,
      googleOAuthConfigured: Boolean(oauthConfig),
      googleClientIdHint: oauthConfig ? maskClientId(oauthConfig.clientId) : null,
      blobStorageMode: 'local_fallback',
    });
  }

  configure(rawInput: SyncConfigureInput): CloudSyncStatusDto {
    const input = SyncConfigureInputSchema.parse(rawInput);
    if (input.apiBaseUrl !== undefined) {
      setLocalSetting(this.dbCtx.db, 'cloud_api_url', input.apiBaseUrl.replace(/\/+$/, ''));
    }
    if (input.deviceSeriesSuffix !== undefined) {
      setLocalSetting(this.dbCtx.db, 'device_series_suffix', input.deviceSeriesSuffix.toUpperCase());
    }
    return this.getStatus();
  }

  async register(rawInput: CloudRegisterInput): Promise<CloudSyncStatusDto> {
    const input = CloudRegisterInputSchema.parse(rawInput);
    const localWs = getActiveWorkspace(this.dbCtx);
    const res = await this.fetchFn(`${this.getApiBaseUrl()}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: input.email,
        password: input.password,
        displayName: input.displayName,
        workspaceId: input.workspaceId ?? localWs?.id,
      }),
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(errBody.message || `Cloud registration failed (HTTP ${res.status})`);
    }
    const auth = CloudAuthResponseSchema.parse(await res.json());
    this.persistAuthSession(auth);
    return this.getStatus();
  }

  async login(rawInput: CloudLoginInput): Promise<CloudSyncStatusDto> {
    const input = CloudLoginInputSchema.parse(rawInput);
    const res = await this.fetchFn(`${this.getApiBaseUrl()}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(errBody.message || `Cloud login failed (HTTP ${res.status})`);
    }
    const auth = CloudAuthResponseSchema.parse(await res.json());
    this.persistAuthSession(auth);
    return this.getStatus();
  }

  async loginWithGoogleIdToken(idToken: string): Promise<CloudSyncStatusDto> {
    const localWs = getActiveWorkspace(this.dbCtx);
    const res = await this.fetchFn(`${this.getApiBaseUrl()}/api/v1/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idToken,
        workspaceId: localWs?.id,
      }),
    });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(errBody.message || `Google Cloud Sign-In failed (HTTP ${res.status})`);
    }
    const auth = CloudAuthResponseSchema.parse(await res.json());
    this.persistAuthSession(auth);
    return this.getStatus();
  }

  async loginWithGoogleInteractive(): Promise<CloudSyncStatusDto> {
    const config = loadGoogleOAuthConfig(this.extraOAuthPaths);
    if (!config) {
      throw new Error(
        'Google OAuth client_secret.json not found. Place your Desktop OAuth client_secret.json in the Axiom AI folder.',
      );
    }
    const { idToken } = await runGoogleDesktopOAuthFlow(config, this.openExternalFn);
    return this.loginWithGoogleIdToken(idToken);
  }

  async logout(): Promise<CloudSyncStatusDto> {
    const refreshToken = this.vault.getSecret(VAULT_KEYS.REFRESH_TOKEN);
    if (refreshToken) {
      await this.fetchFn(`${this.getApiBaseUrl()}/api/v1/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      }).catch(() => {
        // Best-effort remote revoke even if currently offline
      });
    }
    this.vault.deleteSecret(VAULT_KEYS.ACCESS_TOKEN);
    this.vault.deleteSecret(VAULT_KEYS.REFRESH_TOKEN);
    this.vault.deleteSecret(VAULT_KEYS.USER_PROFILE);
    this.lastError = null;
    this.isOffline = false;
    return this.getStatus();
  }

  private async refreshTokens(): Promise<string> {
    const refreshToken = this.vault.getSecret(VAULT_KEYS.REFRESH_TOKEN);
    if (!refreshToken) {
      throw new Error('Cloud session expired. Please sign in again.');
    }
    const res = await this.fetchFn(`${this.getApiBaseUrl()}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) {
      throw new Error('Cloud refresh token expired. Please sign in again.');
    }
    const auth = CloudAuthResponseSchema.parse(await res.json());
    this.persistAuthSession(auth);
    return auth.accessToken;
  }

  private async authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
    let token = this.vault.getSecret(VAULT_KEYS.ACCESS_TOKEN);
    if (!token) {
      token = await this.refreshTokens();
    }

    const doFetch = (bearer: string) =>
      this.fetchFn(`${this.getApiBaseUrl()}${path}`, {
        ...init,
        headers: {
          ...(init.headers ?? {}),
          Authorization: `Bearer ${bearer}`,
        },
      });

    let res = await doFetch(token);
    if (res.status === 401) {
      const freshToken = await this.refreshTokens();
      res = await doFetch(freshToken);
    }
    return res;
  }

  /**
   * Executes one full bidirectional push + pull sync cycle against Cloudflare Workers + D1.
   */
  async syncNow(): Promise<SyncNowResultDto> {
    const profile = this.getStoredProfile();
    if (!profile) {
      return SyncNowResultDtoSchema.parse({
        ok: false,
        pushedCount: 0,
        pulledCount: 0,
        status: this.getStatus(),
        error: 'Sign in to Cloud Sync in Settings first.',
      });
    }

    if (this.isSyncing) {
      return SyncNowResultDtoSchema.parse({
        ok: true,
        pushedCount: 0,
        pulledCount: 0,
        status: this.getStatus(),
        error: null,
      });
    }

    this.isSyncing = true;
    let pushedCount = 0;
    let pulledCount = 0;

    try {
      // 1. Push local unsynced outbox ops in batches (only if local workspace matches cloud workspace)
      const localWs = getActiveWorkspace(this.dbCtx);
      if (localWs && localWs.id === profile.workspaceId) {
        pushedCount = await this.pushOutboxBatches(profile.workspaceId);
      }

      // 2. Pull remote delta ops since last_pulled_hlc
      pulledCount = await this.pullRemoteDeltas(profile.workspaceId);

      // Update last_synced_at
      this.dbCtx.sqlite
        .prepare('UPDATE sync_state SET last_synced_at = ? WHERE id = 1')
        .run(Date.now());

      this.isOffline = false;
      this.lastError = null;
      this.isSyncing = false;

      return SyncNowResultDtoSchema.parse({
        ok: true,
        pushedCount,
        pulledCount,
        status: this.getStatus(),
        error: null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed';
      const looksNetworkError =
        /fetch failed|ECONNREFUSED|ENOTFOUND|network|Failed to fetch/i.test(msg);
      this.isOffline = looksNetworkError;
      this.lastError = msg;
      this.isSyncing = false;

      return SyncNowResultDtoSchema.parse({
        ok: false,
        pushedCount,
        pulledCount,
        status: this.getStatus(),
        error: msg,
      });
    }
  }

  private async pushOutboxBatches(workspaceId: string): Promise<number> {
    let totalPushed = 0;
    while (true) {
      const rows = this.dbCtx.sqlite
        .prepare<[number], OutboxRowRaw>(
          `SELECT seq_id, entity_table, entity_id, operation, payload_json, hlc_ts
           FROM sync_outbox
           WHERE synced_at IS NULL
           ORDER BY seq_id ASC
           LIMIT ?`,
        )
        .all(PUSH_BATCH_SIZE);

      if (rows.length === 0) break;

      const ops: SyncOp[] = rows.map((r) => ({
        seqId: r.seq_id,
        entityTable: r.entity_table as SyncEntityTable,
        entityId: r.entity_id,
        operation: r.operation === 'APPEND' ? 'APPEND' : 'UPSERT',
        payload: JSON.parse(r.payload_json) as Record<string, unknown>,
        hlcTs: r.hlc_ts,
      }));

      const res = await this.authedFetch('/api/v1/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId: this.dbCtx.deviceId,
          workspaceId,
          ops,
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(errBody.message || `Sync push failed (HTTP ${res.status})`);
      }

      const pushResult = SyncPushResponseSchema.parse(await res.json());
      const now = Date.now();
      const markStmt = this.dbCtx.sqlite.prepare(
        'UPDATE sync_outbox SET synced_at = ? WHERE seq_id = ?',
      );
      const markTx = this.dbCtx.sqlite.transaction((seqIds: number[]) => {
        for (const id of seqIds) {
          markStmt.run(now, id);
        }
      });
      markTx(pushResult.ackedSeqIds);
      totalPushed += pushResult.ackedSeqIds.length;

      if (rows.length < PUSH_BATCH_SIZE) break;
    }
    return totalPushed;
  }

  private async pullRemoteDeltas(workspaceId: string): Promise<number> {
    let totalPulled = 0;
    let cursor = this.getSyncCursor().lastPulledHlc ?? '';

    while (true) {
      const qs = new URLSearchParams({
        sinceHlc: cursor,
        deviceId: this.dbCtx.deviceId,
        limit: '200',
      });
      const res = await this.authedFetch(`/api/v1/sync/pull?${qs.toString()}`, {
        method: 'GET',
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(errBody.message || `Sync pull failed (HTTP ${res.status})`);
      }

      const pullResult = SyncPullResponseSchema.parse(await res.json());
      if (pullResult.ops.length > 0) {
        this.applyRemoteOps(workspaceId, pullResult.ops);
        totalPulled += pullResult.ops.length;
      }

      if (pullResult.nextHlc && pullResult.nextHlc !== cursor) {
        cursor = pullResult.nextHlc;
        this.dbCtx.sqlite
          .prepare('UPDATE sync_state SET last_pulled_hlc = ? WHERE id = 1')
          .run(cursor);
      }

      if (!pullResult.hasMore) break;
    }

    return totalPulled;
  }

  /**
   * Atomically merges pulled remote operations into local SQLite while suppressing
   * outbound trigger echoes, then deterministically rebuilds party_balance_cache.
   */
  private applyRemoteOps(workspaceId: string, ops: SyncOp[]): void {
    const accountIdRemap = new Map<string, string>();

    const tx = this.dbCtx.sqlite.transaction(() => {
      this.dbCtx.sqlite.prepare('UPDATE sync_control SET is_applying = 1 WHERE id = 1').run();
      try {
        for (const op of ops) {
          observeRemoteHlc(op.hlcTs);
          this.applySingleOpInTx(op, accountIdRemap);
        }
      } finally {
        this.dbCtx.sqlite.prepare('UPDATE sync_control SET is_applying = 0 WHERE id = 1').run();
      }
    });

    tx();

    // Recompute all party Khata balances deterministically from immutable journal_lines
    const ws = getActiveWorkspace(this.dbCtx);
    if (ws && ws.id === workspaceId) {
      rebuildAllPartyBalanceCaches(this.dbCtx, workspaceId);
    }
  }

  private applySingleOpInTx(op: SyncOp, accountIdRemap: Map<string, string>): void {
    const p = op.payload;
    switch (op.entityTable) {
      case 'workspaces': {
        const existing = this.dbCtx.sqlite
          .prepare<[string], { hlc_ts: string }>('SELECT hlc_ts FROM workspaces WHERE id = ?')
          .get(String(p.id));
        if (existing && existing.hlc_ts >= String(p.hlc_ts)) return;
        this.dbCtx.sqlite
          .prepare(
            `INSERT INTO workspaces (
              id, legal_name, trade_name, taxpayer_type, gstin, state_code,
              address_line1, address_line2, city, pincode, phone, email, upi_vpa,
              invoice_prefix, fy_start_month, logo_blob_key, hlc_ts, created_at, updated_at
            ) VALUES (
              @id, @legal_name, @trade_name, @taxpayer_type, @gstin, @state_code,
              @address_line1, @address_line2, @city, @pincode, @phone, @email, @upi_vpa,
              @invoice_prefix, @fy_start_month, @logo_blob_key, @hlc_ts, @created_at, @updated_at
            )
            ON CONFLICT(id) DO UPDATE SET
              legal_name = excluded.legal_name,
              trade_name = excluded.trade_name,
              taxpayer_type = excluded.taxpayer_type,
              gstin = excluded.gstin,
              state_code = excluded.state_code,
              address_line1 = excluded.address_line1,
              address_line2 = excluded.address_line2,
              city = excluded.city,
              pincode = excluded.pincode,
              phone = excluded.phone,
              email = excluded.email,
              upi_vpa = excluded.upi_vpa,
              invoice_prefix = excluded.invoice_prefix,
              fy_start_month = excluded.fy_start_month,
              logo_blob_key = excluded.logo_blob_key,
              hlc_ts = excluded.hlc_ts,
              updated_at = excluded.updated_at`,
          )
          .run(p);
        return;
      }

      case 'accounts': {
        const existingByCode = this.dbCtx.sqlite
          .prepare<[string, string], { id: string }>(
            'SELECT id FROM accounts WHERE workspace_id = ? AND code = ?',
          )
          .get(String(p.workspace_id), String(p.code));
        if (existingByCode) {
          if (existingByCode.id !== String(p.id)) {
            accountIdRemap.set(String(p.id), existingByCode.id);
          }
          return;
        }
        this.dbCtx.sqlite
          .prepare(
            `INSERT OR IGNORE INTO accounts (id, workspace_id, code, name, account_type)
             VALUES (@id, @workspace_id, @code, @name, @account_type)`,
          )
          .run(p);
        return;
      }

      case 'parties': {
        const existing = this.dbCtx.sqlite
          .prepare<[string], { hlc_ts: string }>('SELECT hlc_ts FROM parties WHERE id = ?')
          .get(String(p.id));
        if (existing && existing.hlc_ts >= String(p.hlc_ts)) return;
        this.dbCtx.sqlite
          .prepare(
            `INSERT INTO parties (
              id, workspace_id, name, name_lower, party_type, phone, gstin, state_code,
              billing_address, opening_balance_paise, credit_limit_paise, notes,
              hlc_ts, deleted_at, created_at, updated_at
            ) VALUES (
              @id, @workspace_id, @name, @name_lower, @party_type, @phone, @gstin, @state_code,
              @billing_address, @opening_balance_paise, @credit_limit_paise, @notes,
              @hlc_ts, @deleted_at, @created_at, @updated_at
            )
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              name_lower = excluded.name_lower,
              party_type = excluded.party_type,
              phone = excluded.phone,
              gstin = excluded.gstin,
              state_code = excluded.state_code,
              billing_address = excluded.billing_address,
              credit_limit_paise = excluded.credit_limit_paise,
              notes = excluded.notes,
              hlc_ts = excluded.hlc_ts,
              deleted_at = excluded.deleted_at,
              updated_at = excluded.updated_at`,
          )
          .run(p);
        return;
      }

      case 'items': {
        const existing = this.dbCtx.sqlite
          .prepare<[string], { hlc_ts: string }>('SELECT hlc_ts FROM items WHERE id = ?')
          .get(String(p.id));
        if (existing && existing.hlc_ts >= String(p.hlc_ts)) return;
        this.dbCtx.sqlite
          .prepare(
            `INSERT INTO items (
              id, workspace_id, name, name_lower, sku, hsn_sac, unit,
              sale_price_paise, purchase_price_paise, gst_rate_bps, cess_rate_bps,
              tax_inclusive, low_stock_threshold_milli, hlc_ts, deleted_at, created_at, updated_at
            ) VALUES (
              @id, @workspace_id, @name, @name_lower, @sku, @hsn_sac, @unit,
              @sale_price_paise, @purchase_price_paise, @gst_rate_bps, @cess_rate_bps,
              @tax_inclusive, @low_stock_threshold_milli, @hlc_ts, @deleted_at, @created_at, @updated_at
            )
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              name_lower = excluded.name_lower,
              sku = excluded.sku,
              hsn_sac = excluded.hsn_sac,
              unit = excluded.unit,
              sale_price_paise = excluded.sale_price_paise,
              purchase_price_paise = excluded.purchase_price_paise,
              gst_rate_bps = excluded.gst_rate_bps,
              cess_rate_bps = excluded.cess_rate_bps,
              tax_inclusive = excluded.tax_inclusive,
              low_stock_threshold_milli = excluded.low_stock_threshold_milli,
              hlc_ts = excluded.hlc_ts,
              deleted_at = excluded.deleted_at,
              updated_at = excluded.updated_at`,
          )
          .run(p);
        return;
      }

      case 'stock_movements': {
        this.dbCtx.sqlite
          .prepare(
            `INSERT OR IGNORE INTO stock_movements (
              id, workspace_id, item_id, source_type, source_id,
              qty_delta_milli, unit_cost_paise, notes, occurred_at, hlc_ts
            ) VALUES (
              @id, @workspace_id, @item_id, @source_type, @source_id,
              @qty_delta_milli, @unit_cost_paise, @notes, @occurred_at, @hlc_ts
            )`,
          )
          .run(p);
        return;
      }

      case 'documents': {
        const existing = this.dbCtx.sqlite
          .prepare<[string], { hlc_ts: string; status: string }>(
            'SELECT hlc_ts, status FROM documents WHERE id = ?',
          )
          .get(String(p.id));
        if (existing) {
          if (existing.hlc_ts >= String(p.hlc_ts)) return;
          // Never allow a stale DRAFT to revert a POSTED/PAID/VOIDED document
          if (POSTED_DOC_STATUSES.has(existing.status) && String(p.status) === 'DRAFT') return;
        }
        this.dbCtx.sqlite
          .prepare(
            `INSERT INTO documents (
              id, workspace_id, doc_type, doc_number, fy_code, doc_date, party_id,
              party_name_snapshot, party_gstin_snapshot, place_of_supply_state,
              is_interstate, is_rcm, taxpayer_type_snapshot, status, source_doc_id,
              supplier_bill_no, expected_delivery_date, subtotal_paise, discount_paise,
              taxable_value_paise, cgst_paise, sgst_paise, igst_paise, cess_paise,
              round_off_paise, grand_total_paise, amount_paid_paise, itc_eligibility,
              journal_entry_id, reversal_entry_id, irn, irn_ack_no, irn_ack_date,
              irn_qr_string, pdf_blob_key, notes, hlc_ts, created_at, updated_at
            ) VALUES (
              @id, @workspace_id, @doc_type, @doc_number, @fy_code, @doc_date, @party_id,
              @party_name_snapshot, @party_gstin_snapshot, @place_of_supply_state,
              @is_interstate, @is_rcm, @taxpayer_type_snapshot, @status, @source_doc_id,
              @supplier_bill_no, @expected_delivery_date, @subtotal_paise, @discount_paise,
              @taxable_value_paise, @cgst_paise, @sgst_paise, @igst_paise, @cess_paise,
              @round_off_paise, @grand_total_paise, @amount_paid_paise, @itc_eligibility,
              @journal_entry_id, @reversal_entry_id, @irn, @irn_ack_no, @irn_ack_date,
              @irn_qr_string, @pdf_blob_key, @notes, @hlc_ts, @created_at, @updated_at
            )
            ON CONFLICT(id) DO UPDATE SET
              status = excluded.status,
              amount_paid_paise = excluded.amount_paid_paise,
              reversal_entry_id = excluded.reversal_entry_id,
              irn = excluded.irn,
              irn_ack_no = excluded.irn_ack_no,
              irn_ack_date = excluded.irn_ack_date,
              irn_qr_string = excluded.irn_qr_string,
              notes = excluded.notes,
              hlc_ts = excluded.hlc_ts,
              updated_at = excluded.updated_at`,
          )
          .run(p);
        return;
      }

      case 'document_lines': {
        this.dbCtx.sqlite
          .prepare(
            `INSERT INTO document_lines (
              id, document_id, line_index, item_id, description, hsn_sac,
              qty_milli, received_qty_milli, unit, unit_price_paise,
              discount_type, discount_value, discount_paise, tax_inclusive,
              taxable_value_paise, gst_rate_bps, cess_rate_bps,
              cgst_paise, sgst_paise, igst_paise, cess_paise, line_total_paise
            ) VALUES (
              @id, @document_id, @line_index, @item_id, @description, @hsn_sac,
              @qty_milli, @received_qty_milli, @unit, @unit_price_paise,
              @discount_type, @discount_value, @discount_paise, @tax_inclusive,
              @taxable_value_paise, @gst_rate_bps, @cess_rate_bps,
              @cgst_paise, @sgst_paise, @igst_paise, @cess_paise, @line_total_paise
            )
            ON CONFLICT(id) DO UPDATE SET
              received_qty_milli = excluded.received_qty_milli`,
          )
          .run(p);
        return;
      }

      case 'journal_entries': {
        this.dbCtx.sqlite
          .prepare(
            `INSERT OR IGNORE INTO journal_entries (
              id, workspace_id, entry_date, ref_type, ref_id, reversed_entry_id,
              party_id, narration, created_by_role, device_id, hlc_ts, created_at
            ) VALUES (
              @id, @workspace_id, @entry_date, @ref_type, @ref_id, @reversed_entry_id,
              @party_id, @narration, @created_by_role, @device_id, @hlc_ts, @created_at
            )`,
          )
          .run(p);
        return;
      }

      case 'journal_lines': {
        const mappedAccountId = accountIdRemap.get(String(p.account_id)) ?? String(p.account_id);
        this.dbCtx.sqlite
          .prepare(
            `INSERT OR IGNORE INTO journal_lines (
              id, journal_entry_id, account_id, party_id, debit_paise, credit_paise
            ) VALUES (
              @id, @journal_entry_id, @account_id, @party_id, @debit_paise, @credit_paise
            )`,
          )
          .run({ ...p, account_id: mappedAccountId });
        return;
      }

      case 'payments': {
        const existing = this.dbCtx.sqlite
          .prepare<[string], { hlc_ts: string }>('SELECT hlc_ts FROM payments WHERE id = ?')
          .get(String(p.id));
        if (existing && existing.hlc_ts >= String(p.hlc_ts)) return;
        this.dbCtx.sqlite
          .prepare(
            `INSERT INTO payments (
              id, workspace_id, direction, party_id, payment_date, mode, amount_paise,
              reference_no, notes, status, journal_entry_id, reversal_entry_id,
              hlc_ts, created_at, updated_at
            ) VALUES (
              @id, @workspace_id, @direction, @party_id, @payment_date, @mode, @amount_paise,
              @reference_no, @notes, @status, @journal_entry_id, @reversal_entry_id,
              @hlc_ts, @created_at, @updated_at
            )
            ON CONFLICT(id) DO UPDATE SET
              status = excluded.status,
              reversal_entry_id = excluded.reversal_entry_id,
              hlc_ts = excluded.hlc_ts,
              updated_at = excluded.updated_at`,
          )
          .run(p);
        return;
      }

      case 'payment_allocations': {
        this.dbCtx.sqlite
          .prepare(
            `INSERT OR IGNORE INTO payment_allocations (id, payment_id, document_id, allocated_paise)
             VALUES (@id, @payment_id, @document_id, @allocated_paise)`,
          )
          .run(p);
        return;
      }

      case 'expenses': {
        const existing = this.dbCtx.sqlite
          .prepare<[string], { hlc_ts: string }>('SELECT hlc_ts FROM expenses WHERE id = ?')
          .get(String(p.id));
        if (existing && existing.hlc_ts >= String(p.hlc_ts)) return;
        this.dbCtx.sqlite
          .prepare(
            `INSERT INTO expenses (
              id, workspace_id, category, vendor_name, expense_date, amount_paise,
              gst_paise, total_paise, itc_eligible, payment_mode, reference_no,
              receipt_blob_key, notes, status, journal_entry_id, reversal_entry_id,
              hlc_ts, created_at, updated_at
            ) VALUES (
              @id, @workspace_id, @category, @vendor_name, @expense_date, @amount_paise,
              @gst_paise, @total_paise, @itc_eligible, @payment_mode, @reference_no,
              @receipt_blob_key, @notes, @status, @journal_entry_id, @reversal_entry_id,
              @hlc_ts, @created_at, @updated_at
            )
            ON CONFLICT(id) DO UPDATE SET
              status = excluded.status,
              reversal_entry_id = excluded.reversal_entry_id,
              hlc_ts = excluded.hlc_ts,
              updated_at = excluded.updated_at`,
          )
          .run(p);
        return;
      }
    }
  }
}
