import { Hono } from 'hono';
import {
  nextHlcTimestamp,
  SYNCED_TABLES,
  SyncPushRequestSchema,
  type SyncEntityTable,
  type SyncOp,
  type SyncPullResponse,
  type SyncPushResponse,
} from '@axiom/shared';
import { requireAuthJwt } from '../auth/routes';
import type { AppEnv } from '../types';

const TABLE_ORDER_INDEX = new Map<string, number>(SYNCED_TABLES.map((t, idx) => [t, idx]));

interface SyncEventRow {
  server_seq: number;
  origin_device_id: string;
  entity_table: string;
  entity_id: string;
  operation: string;
  payload_json: string;
  hlc_ts: string;
}

export function createSyncRoutes(): Hono<AppEnv> {
  const sync = new Hono<AppEnv>();
  sync.use('*', requireAuthJwt);

  /**
   * Idempotent batch push of local outbox operations into Cloudflare D1.
   */
  sync.post('/push', async (c) => {
    const authUser = c.get('authUser')!;
    const raw = await c.req.json().catch(() => null);
    const parsed = SyncPushRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'ERR_VALIDATION', issues: parsed.error.issues }, 400);
    }

    const req = parsed.data;
    if (req.workspaceId !== authUser.workspaceId) {
      return c.json(
        { error: 'ERR_WORKSPACE_MISMATCH', message: 'Workspace ID does not match authenticated account.' },
        403,
      );
    }

    const now = Date.now();
    const ackedSeqIds: number[] = [];
    let acceptedCount = 0;
    let duplicateCount = 0;

    if (req.ops.length > 0) {
      const statements: D1PreparedStatement[] = [];
      for (const op of req.ops) {
        const payloadJson = JSON.stringify(op.payload);
        statements.push(
          c.env.DB.prepare(
            `INSERT OR IGNORE INTO sync_events (
              workspace_id, origin_device_id, entity_table, entity_id, operation, payload_json, hlc_ts, received_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(
            req.workspaceId,
            req.deviceId,
            op.entityTable,
            op.entityId,
            op.operation,
            payloadJson,
            op.hlcTs,
            now,
          ),
        );

        statements.push(
          c.env.DB.prepare(
            `INSERT INTO sync_snapshots (
              workspace_id, entity_table, entity_id, operation, payload_json, hlc_ts, origin_device_id, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(workspace_id, entity_table, entity_id) DO UPDATE SET
              operation = excluded.operation,
              payload_json = excluded.payload_json,
              hlc_ts = excluded.hlc_ts,
              origin_device_id = excluded.origin_device_id,
              updated_at = excluded.updated_at
            WHERE excluded.hlc_ts > sync_snapshots.hlc_ts`,
          ).bind(
            req.workspaceId,
            op.entityTable,
            op.entityId,
            op.operation,
            payloadJson,
            op.hlcTs,
            req.deviceId,
            now,
          ),
        );

        if (typeof op.seqId === 'number') {
          ackedSeqIds.push(op.seqId);
        }
      }

      const results = await c.env.DB.batch(statements);
      // Every even-indexed result is the sync_events INSERT OR IGNORE
      for (let i = 0; i < results.length; i += 2) {
        const changes = results[i]?.meta?.changes ?? 0;
        if (changes > 0) {
          acceptedCount += 1;
        } else {
          duplicateCount += 1;
        }
      }
    }

    const response: SyncPushResponse = {
      ackedSeqIds,
      acceptedCount,
      duplicateCount,
      serverHlc: nextHlcTimestamp('cf-worker', now),
    };
    return c.json(response, 200);
  });

  /**
   * HLC delta pull scoped to the authenticated user's workspace.
   */
  sync.get('/pull', async (c) => {
    const authUser = c.get('authUser')!;
    const sinceHlc = (c.req.query('sinceHlc') ?? '').trim();
    const deviceId = (c.req.query('deviceId') ?? '').trim();
    const limitParam = Number(c.req.query('limit') ?? '200');
    const limit = Math.max(1, Math.min(500, Number.isFinite(limitParam) ? Math.trunc(limitParam) : 200));

    let rows: SyncEventRow[];
    if (!sinceHlc) {
      // Fresh device hydration: return all workspace events
      const result = await c.env.DB.prepare(
        `SELECT server_seq, origin_device_id, entity_table, entity_id, operation, payload_json, hlc_ts
         FROM sync_events
         WHERE workspace_id = ? AND origin_device_id != ?
         ORDER BY hlc_ts ASC, server_seq ASC
         LIMIT ?`,
      )
        .bind(authUser.workspaceId, deviceId, limit + 1)
        .all<SyncEventRow>();
      rows = result.results ?? [];
    } else {
      const result = await c.env.DB.prepare(
        `SELECT server_seq, origin_device_id, entity_table, entity_id, operation, payload_json, hlc_ts
         FROM sync_events
         WHERE workspace_id = ? AND hlc_ts > ? AND origin_device_id != ?
         ORDER BY hlc_ts ASC, server_seq ASC
         LIMIT ?`,
      )
        .bind(authUser.workspaceId, sinceHlc, deviceId, limit + 1)
        .all<SyncEventRow>();
      rows = result.results ?? [];
    }

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;

    // Preserve causal HLC ordering while ensuring foreign-key parent tables precede child rows at equal HLC
    const sorted = [...pageRows].sort((a, b) => {
      if (a.hlc_ts !== b.hlc_ts) return a.hlc_ts < b.hlc_ts ? -1 : 1;
      const rankA = TABLE_ORDER_INDEX.get(a.entity_table) ?? 99;
      const rankB = TABLE_ORDER_INDEX.get(b.entity_table) ?? 99;
      if (rankA !== rankB) return rankA - rankB;
      return a.server_seq - b.server_seq;
    });

    const ops: SyncOp[] = sorted.map((row) => ({
      entityTable: row.entity_table as SyncEntityTable,
      entityId: row.entity_id,
      operation: row.operation === 'APPEND' ? 'APPEND' : 'UPSERT',
      payload: JSON.parse(row.payload_json) as Record<string, unknown>,
      hlcTs: row.hlc_ts,
      originDeviceId: row.origin_device_id,
    }));

    const nextHlc =
      pageRows.length > 0 ? pageRows[pageRows.length - 1]!.hlc_ts : sinceHlc || null;

    const response: SyncPullResponse = {
      ops,
      nextHlc,
      hasMore,
      serverTime: Date.now(),
    };
    return c.json(response, 200);
  });

  return sync;
}
