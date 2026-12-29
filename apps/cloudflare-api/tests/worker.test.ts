import { afterEach, describe, expect, it } from 'vitest';
import { createWorkerApp } from '../src/index';
import { createTestWorkerEnv } from './d1KvTestHarness';

let cleanup: (() => void) | null = null;

afterEach(() => {
  cleanup?.();
  cleanup = null;
});

function setupWorker() {
  const { env, close } = createTestWorkerEnv();
  cleanup = close;
  const app = createWorkerApp({
    verifyGoogleIdToken: async (idToken) => {
      if (idToken === 'valid-google-id-token') {
        return {
          sub: 'google-sub-12345',
          email: 'shubham@kirana.in',
          name: 'Shubham Patel',
          emailVerified: true,
        };
      }
      return null;
    },
  });
  return { app, env };
}

describe('Slice 9: Cloudflare Worker Auth (Email/Password, Google OAuth, Rotating Refresh JWT)', () => {
  it('handles registration, login, JWT verification, refresh rotation, and logout revocation', async () => {
    const { app, env } = setupWorker();

    // Health check reports LocalBlobStore (R2 on hold)
    const healthRes = await app.request('/health', {}, env);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { ok: boolean; blobStorageMode: string };
    expect(health.ok).toBe(true);
    expect(health.blobStorageMode).toBe('local_fallback_r2_on_hold');

    // Register
    const regRes = await app.request(
      '/api/v1/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@vraj.in',
          password: 'StrongPassword123',
          displayName: 'Vraj Owner',
        }),
      },
      env,
    );
    expect(regRes.status).toBe(201);
    const regBody = (await regRes.json()) as {
      accessToken: string;
      refreshToken: string;
      user: { workspaceId: string; email: string };
    };
    expect(regBody.accessToken).toBeTruthy();
    expect(regBody.refreshToken).toMatch(/^axr_/);

    // Duplicate email rejected with 409
    const dupRes = await app.request(
      '/api/v1/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@vraj.in',
          password: 'AnotherPassword123',
          displayName: 'Dup',
        }),
      },
      env,
    );
    expect(dupRes.status).toBe(409);

    // Wrong password rejected with 401
    const badLogin = await app.request(
      '/api/v1/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'owner@vraj.in', password: 'WrongPassword' }),
      },
      env,
    );
    expect(badLogin.status).toBe(401);

    // /me requires valid JWT
    const unauthMe = await app.request('/api/v1/auth/me', {}, env);
    expect(unauthMe.status).toBe(401);

    const meRes = await app.request(
      '/api/v1/auth/me',
      { headers: { Authorization: `Bearer ${regBody.accessToken}` } },
      env,
    );
    expect(meRes.status).toBe(200);
    expect(((await meRes.json()) as { email: string }).email).toBe('owner@vraj.in');

    // Refresh token rotates and immediately invalidates old token
    const refreshRes = await app.request(
      '/api/v1/auth/refresh',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: regBody.refreshToken }),
      },
      env,
    );
    expect(refreshRes.status).toBe(200);
    const rotated = (await refreshRes.json()) as { refreshToken: string; accessToken: string };
    expect(rotated.refreshToken).not.toBe(regBody.refreshToken);

    // Replay of old refresh token fails with 401
    const replayRes = await app.request(
      '/api/v1/auth/refresh',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: regBody.refreshToken }),
      },
      env,
    );
    expect(replayRes.status).toBe(401);

    // Logout revokes current refresh token
    await app.request(
      '/api/v1/auth/logout',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rotated.refreshToken }),
      },
      env,
    );
    const postLogoutRefresh = await app.request(
      '/api/v1/auth/refresh',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rotated.refreshToken }),
      },
      env,
    );
    expect(postLogoutRefresh.status).toBe(401);
  });

  it('authenticates via Google OAuth ID token and rejects invalid tokens', async () => {
    const { app, env } = setupWorker();

    const badRes = await app.request(
      '/api/v1/auth/google',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: 'invalid-token-123456' }),
      },
      env,
    );
    expect(badRes.status).toBe(401);

    const okRes = await app.request(
      '/api/v1/auth/google',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: 'valid-google-id-token' }),
      },
      env,
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as { user: { email: string; authProvider: string } };
    expect(body.user.email).toBe('shubham@kirana.in');
    expect(body.user.authProvider).toBe('GOOGLE');
  });
});

describe('Slice 9: Cloudflare Worker Sync Push (Idempotent) & HLC Delta Pull', () => {
  it('accepts idempotent repeated pushes, isolates workspaces, and returns HLC deltas to peer devices', async () => {
    const { app, env } = setupWorker();

    const reg = await app.request(
      '/api/v1/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'sync@shop.in',
          password: 'StrongPassword123',
          displayName: 'Sync Shop',
          workspaceId: 'ws-001',
        }),
      },
      env,
    );
    const { accessToken } = (await reg.json()) as { accessToken: string };
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    };

    // Cross-workspace push rejected with 403
    const crossTenant = await app.request(
      '/api/v1/sync/push',
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          deviceId: 'dev_A',
          workspaceId: 'ws-OTHER',
          ops: [],
        }),
      },
      env,
    );
    expect(crossTenant.status).toBe(403);

    const batchPayload = {
      deviceId: 'dev_A',
      workspaceId: 'ws-001',
      ops: [
        {
          seqId: 1,
          entityTable: 'parties',
          entityId: 'party-1',
          operation: 'UPSERT',
          payload: { id: 'party-1', name: 'Ramesh' },
          hlcTs: '001767000000001:0000:dev_A',
        },
        {
          seqId: 2,
          entityTable: 'journal_entries',
          entityId: 'je-1',
          operation: 'APPEND',
          payload: { id: 'je-1', narration: 'Invoice 1' },
          hlcTs: '001767000000002:0000:dev_A',
        },
      ],
    };

    // First push accepts 2 ops
    const push1 = await app.request(
      '/api/v1/sync/push',
      { method: 'POST', headers: authHeaders, body: JSON.stringify(batchPayload) },
      env,
    );
    expect(push1.status).toBe(200);
    const res1 = (await push1.json()) as {
      ackedSeqIds: number[];
      acceptedCount: number;
      duplicateCount: number;
    };
    expect(res1.ackedSeqIds).toEqual([1, 2]);
    expect(res1.acceptedCount).toBe(2);
    expect(res1.duplicateCount).toBe(0);

    // Repeated identical push is 100% idempotent (0 new rows, 2 duplicates, both acked)
    const push2 = await app.request(
      '/api/v1/sync/push',
      { method: 'POST', headers: authHeaders, body: JSON.stringify(batchPayload) },
      env,
    );
    expect(push2.status).toBe(200);
    const res2 = (await push2.json()) as {
      ackedSeqIds: number[];
      acceptedCount: number;
      duplicateCount: number;
    };
    expect(res2.ackedSeqIds).toEqual([1, 2]);
    expect(res2.acceptedCount).toBe(0);
    expect(res2.duplicateCount).toBe(2);

    // Device A pulling its own ops sees 0 ops
    const pullSelf = await app.request('/api/v1/sync/pull?sinceHlc=&deviceId=dev_A', {
      headers: { Authorization: `Bearer ${accessToken}` },
    }, env);
    expect(((await pullSelf.json()) as { ops: unknown[] }).ops).toHaveLength(0);

    // Device B pulling since beginning receives both ops in HLC order
    const pullB = await app.request('/api/v1/sync/pull?sinceHlc=&deviceId=dev_B', {
      headers: { Authorization: `Bearer ${accessToken}` },
    }, env);
    const pullBBody = (await pullB.json()) as { ops: Array<{ entityId: string }>; nextHlc: string };
    expect(pullBBody.ops.map((o) => o.entityId)).toEqual(['party-1', 'je-1']);
    expect(pullBBody.nextHlc).toBe('001767000000002:0000:dev_A');

    // Device B pulling again with nextHlc receives 0 ops
    const pullBAgain = await app.request(
      `/api/v1/sync/pull?sinceHlc=${encodeURIComponent(pullBBody.nextHlc)}&deviceId=dev_B`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
      env,
    );
    expect(((await pullBAgain.json()) as { ops: unknown[] }).ops).toHaveLength(0);
  });
});
