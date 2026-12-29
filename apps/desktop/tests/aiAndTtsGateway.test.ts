import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { IPC_CHANNELS } from '@axiom/shared/channels';
import { AIGateway } from '../src/main/ai/aiGateway';
import { initDatabase } from '../src/main/db/database';
import { createIpcHandlerMap } from '../src/main/ipc/registerHandlers';
import { RoleForbiddenError, RoleSessionManager } from '../src/main/security/roleGuard';
import { LocalBlobStore } from '../src/main/storage/blobStore';
import { runGoogleDesktopOAuthFlow } from '../src/main/sync/googleOAuth';
import { TTSGateway } from '../src/main/tts/ttsGateway';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'axiom-slice10-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Slice 10: BYOK AI Gateway Failover, Cooldown & Secret Redaction', () => {
  it('fails over Colab timeout -> AI Studio Free 429 -> AI Studio Paid 200 and skips cooled-down providers on next request', async () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom.sqlite'));
    let now = 1_700_000_000_000;

    try {
      const gw = new AIGateway(dbCtx, {
        nowFn: () => now,
        fetchImpl: async (_url, init) => {
          // Simulate Colab cold-start abort/timeout
          const abortErr = new Error('The operation was aborted');
          abortErr.name = 'AbortError';
          if (init?.signal) {
            throw abortErr;
          }
          throw abortErr;
        },
        geminiCaller: async ({ providerId }) => {
          if (providerId === 'ai_studio_free') {
            const err = new Error('HTTP 429 RESOURCE_EXHAUSTED: Free tier quota exceeded') as Error & {
              statusCode: number;
              isRateLimit: boolean;
            };
            err.statusCode = 429;
            err.isRateLimit = true;
            throw err;
          }
          return { text: '{"ok":true,"sales":42850}', estimatedTokens: 120 };
        },
      });

      gw.saveConfig({
        fallbackOrder: ['colab_gemma4', 'ai_studio_free', 'ai_studio_paid'],
        colab: {
          enabled: true,
          baseUrl: 'https://demo.trycloudflare.com',
          model: 'google/gemma-4-E4B-it',
          timeoutMs: 2500,
          bearerToken: 'axc_super_secret_colab_token_9999',
        },
        aiStudioFree: {
          enabled: true,
          model: 'gemini-2.5-flash',
          rpmLimit: 10,
          rpdLimit: 250,
          apiKey: 'AIzaSyFreeTierSecretKey1234567890',
        },
        aiStudioPaid: {
          enabled: true,
          model: 'gemini-2.5-flash',
          maxConcurrency: 3,
          apiKey: 'AIzaSyPaidTierSecretKey0987654321',
        },
      });

      // Request 1: Colab TIMEOUT -> AI Studio Free 429 -> AI Studio Paid 200
      const res1 = await gw.generate({ prompt: 'Aaj ke sales kitne hue?' }, 'voice');
      expect(res1.providerUsed).toBe('ai_studio_paid');
      expect(res1.text).toContain('42850');
      expect(res1.attempts.map((a) => `${a.providerId}:${a.outcome}`)).toEqual([
        'colab_gemma4:TIMEOUT',
        'ai_studio_free:RATE_LIMITED',
        'ai_studio_paid:SUCCESS',
      ]);

      // Request 2 (5 seconds later): Colab & Free are skipped immediately due to active cooldown
      now += 5_000;
      const res2 = await gw.generate({ prompt: 'Ramesh pe kitna udhar hai?' }, 'voice');
      expect(res2.providerUsed).toBe('ai_studio_paid');
      expect(res2.attempts.map((a) => `${a.providerId}:${a.outcome}`)).toEqual([
        'colab_gemma4:SKIPPED_COOLDOWN',
        'ai_studio_free:SKIPPED_COOLDOWN',
        'ai_studio_paid:SUCCESS',
      ]);

      // Verify per-capability override changes chain resolution
      gw.saveConfig({ ocrPrimaryOverride: 'ai_studio_paid' });
      expect(gw.resolveChain('ocr')[0]).toBe('ai_studio_paid');
      expect(gw.resolveChain('voice')[0]).toBe('colab_gemma4');

      // Security check: getConfig() NEVER exposes raw keys or bearer tokens
      const safeDto = gw.getConfig();
      const serialized = JSON.stringify(safeDto);
      expect(serialized).not.toContain('axc_super_secret_colab_token_9999');
      expect(serialized).not.toContain('AIzaSyFreeTierSecretKey1234567890');
      expect(serialized).not.toContain('AIzaSyPaidTierSecretKey0987654321');
      expect(safeDto.colab.bearerTokenPreview).toBe('axc_...9999');
      expect(safeDto.aiStudioFree.apiKeyPreview).toBe('AIza...7890');
      expect(safeDto.aiStudioPaid.apiKeyPreview).toBe('AIza...4321');
      expect(safeDto.aiStudioPaid.totalRequests).toBe(2);
    } finally {
      dbCtx.close();
    }
  });

  it('enforces Owner-only IPC guard on AI config & keys under STAFF mode', () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom.sqlite'));
    try {
      const blobStore = new LocalBlobStore(join(dir, 'blobs'));
      const roleSession = new RoleSessionManager(dbCtx);
      const handlers = createIpcHandlerMap({
        dbCtx,
        blobStore,
        roleSession,
        appVersion: '0.1.0-test',
        startedAtMs: Date.now(),
      });

      handlers[IPC_CHANNELS.WORKSPACE_SAVE]!({
        tradeName: 'Test Shop',
        legalName: 'Test Shop',
        taxpayerType: 'UNREGISTERED',
        stateCode: '24',
        invoicePrefix: 'INV',
      });
      handlers[IPC_CHANNELS.AUTH_CONFIGURE_PINS]!({
        ownerName: 'Owner',
        ownerPin: '1234',
        enableStaff: true,
        staffName: 'Staff',
        staffPin: '5678',
      });
      handlers[IPC_CHANNELS.AUTH_UNLOCK_WITH_PIN]!({ pin: '5678' });

      expect(() => handlers[IPC_CHANNELS.AI_GET_CONFIG]!()).toThrow(RoleForbiddenError);
      expect(() => handlers[IPC_CHANNELS.AI_SAVE_CONFIG]!({})).toThrow(RoleForbiddenError);
      expect(() =>
        handlers[IPC_CHANNELS.AI_TEST_PROVIDER]!({ providerId: 'colab_gemma4' }),
      ).toThrow(RoleForbiddenError);
      expect(() => handlers[IPC_CHANNELS.AI_SIMULATE_FAILOVER]!()).toThrow(RoleForbiddenError);
    } finally {
      dbCtx.close();
    }
  });
});

describe('Slice 10: Pluggable TTS Gateway (Maya Research Colab -> Web Speech Fallback)', () => {
  it('returns WAV audio when Maya Colab responds 200 and falls back cleanly to Web Speech on 503', async () => {
    const dir = createTempDir();
    const dbCtx = initDatabase(join(dir, 'axiom.sqlite'));
    try {
      const gw = new AIGateway(dbCtx);
      gw.saveConfig({
        tts: {
          primaryProvider: 'maya_research_colab',
          fallbackToWebSpeech: true,
          mayaColabUrl: 'https://maya-demo.trycloudflare.com',
          mayaTimeoutMs: 4000,
          mayaVoicePreset: 'indian_warm_female',
          mayaToken: 'maya_secret_token_7777',
        },
      });

      // Case 1: Maya Colab returns 503 -> clean fallback to Web Speech
      const tts503 = new TTSGateway(gw.store, {
        fetchImpl: async () => new Response('Service Unavailable', { status: 503 }),
      });
      const fallbackRes = await tts503.synthesize({
        text: 'रमेश के खाते में 500 रुपये जमा हो गए।',
        lang: 'hi-IN',
      });
      expect(fallbackRes.providerUsed).toBe('web_speech');
      expect(fallbackRes.fallbackTriggered).toBe(true);
      expect(fallbackRes.audioBase64).toBeNull();

      // Case 2: Maya Colab returns 200 audio/wav -> returns base64 WAV audio
      const fakeWav = Buffer.from('RIFF....WAVEfmt ', 'utf-8');
      const tts200 = new TTSGateway(gw.store, {
        fetchImpl: async () =>
          new Response(fakeWav, { status: 200, headers: { 'Content-Type': 'audio/wav' } }),
      });
      const mayaRes = await tts200.synthesize({
        text: 'નમસ્તે!',
        lang: 'gu-IN',
      });
      expect(mayaRes.providerUsed).toBe('maya_research_colab');
      expect(mayaRes.fallbackTriggered).toBe(false);
      expect(mayaRes.mimeType).toBe('audio/wav');
      expect(Buffer.from(mayaRes.audioBase64!, 'base64').toString('utf-8')).toBe('RIFF....WAVEfmt ');
    } finally {
      dbCtx.close();
    }
  });
});

describe('Slice 9 Fix Regression: Google Desktop OAuth Loopback redirect_uri consistency', () => {
  it('sends the exact same non-zero loopback redirect_uri in both authorize and token exchange', async () => {
    let tokenExchangeRedirectUri = '';
    const tokenServer = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const params = new URLSearchParams(Buffer.concat(chunks).toString('utf-8'));
        tokenExchangeRedirectUri = params.get('redirect_uri') ?? '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id_token: 'mock-google-oidc-id-token' }));
      });
    });

    await new Promise<void>((resolve) => tokenServer.listen(0, '127.0.0.1', resolve));
    const addr = tokenServer.address();
    const tokenPort = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      let authorizeRedirectUri = '';
      const result = await runGoogleDesktopOAuthFlow(
        {
          clientId: 'test-client.apps.googleusercontent.com',
          clientSecret: 'test-secret',
          authUri: 'https://accounts.google.com/o/oauth2/auth',
          tokenUri: `http://127.0.0.1:${tokenPort}/token`,
          projectId: 'test',
          sourcePath: 'test',
        },
        async (authUrl) => {
          const parsed = new URL(authUrl);
          authorizeRedirectUri = parsed.searchParams.get('redirect_uri') ?? '';
          const state = parsed.searchParams.get('state') ?? '';
          // Simulate browser hitting the local loopback callback immediately
          await fetch(`${authorizeRedirectUri}?code=test-auth-code&state=${encodeURIComponent(state)}`);
        },
        10_000,
      );

      expect(result.idToken).toBe('mock-google-oidc-id-token');
      expect(authorizeRedirectUri).toMatch(/^http:\/\/127\.0\.0\.1:[1-9][0-9]*\/oauth\/callback$/);
      expect(tokenExchangeRedirectUri).toBe(authorizeRedirectUri);
    } finally {
      tokenServer.close();
    }
  });
});
