import { Hono } from 'hono';
import { createAuthRoutes, defaultGoogleTokenVerifier } from './auth/routes';
import { createSyncRoutes } from './sync/routes';
import type { AppEnv, WorkerAppOptions } from './types';

export function createWorkerApp(options: WorkerAppOptions = {}): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // Structured JSON observability logging middleware (Workers Logs & Traces)
  app.use('*', async (c, next) => {
    const startMs = Date.now();
    const requestId = crypto.randomUUID();
    c.set('requestId', requestId);
    try {
      await next();
    } finally {
      const authUser = c.get('authUser');
      console.log(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: c.res.status >= 500 ? 'error' : 'info',
          requestId,
          method: c.req.method,
          path: c.req.path,
          status: c.res.status,
          durationMs: Date.now() - startMs,
          workspaceId: authUser?.workspaceId ?? null,
        }),
      );
    }
  });

  app.onError((err, c) => {
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'error',
        requestId: c.get('requestId') ?? null,
        path: c.req.path,
        message: err.message,
      }),
    );
    return c.json({ error: 'ERR_INTERNAL', message: 'Internal Worker error' }, 500);
  });

  app.get('/health', (c) =>
    c.json({
      ok: true,
      service: 'axiom-ai-api',
      environment: c.env.ENVIRONMENT ?? 'development',
      blobStorageMode: 'local_fallback_r2_on_hold',
      timestamp: Date.now(),
    }),
  );

  app.route(
    '/api/v1/auth',
    createAuthRoutes(options.verifyGoogleIdToken ?? defaultGoogleTokenVerifier),
  );
  app.route('/api/v1/sync', createSyncRoutes());

  return app;
}

const app = createWorkerApp();

export default {
  fetch: app.fetch,
};
