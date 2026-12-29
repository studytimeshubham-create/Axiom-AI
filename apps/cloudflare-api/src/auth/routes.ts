import { Hono, type MiddlewareHandler } from 'hono';
import {
  CloudGoogleAuthInputSchema,
  CloudLoginInputSchema,
  CloudRefreshInputSchema,
  CloudRegisterInputSchema,
  generateUuidV7,
  type CloudAuthResponse,
  type CloudUserDto,
} from '@axiom/shared';
import type { AppEnv, GoogleIdentityPayload, GoogleTokenVerifier, WorkerBindings } from '../types';
import {
  generateOpaqueRefreshToken,
  hashPassword,
  sha256Hex,
  signAccessJwt,
  verifyAccessJwt,
  verifyPassword,
} from './crypto';

const ACCESS_TOKEN_TTL_SECONDS = 900; // 15 minutes
const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

interface CloudUserRow {
  id: string;
  email: string;
  password_hash: string | null;
  google_sub: string | null;
  display_name: string;
  workspace_id: string;
  auth_provider: string;
}

interface RefreshSessionRecord {
  userId: string;
  email: string;
  workspaceId: string;
  displayName: string;
  authProvider: 'EMAIL' | 'GOOGLE';
  createdAt: number;
}

export function resolveJwtSecret(env: WorkerBindings): string {
  if (env.JWT_SECRET && env.JWT_SECRET.length >= 16) {
    return env.JWT_SECRET;
  }
  const mode: string = env.ENVIRONMENT ?? 'development';
  if (mode === 'production') {
    throw new Error('JWT_SECRET secret binding is required in production.');
  }
  // Local wrangler dev fallback only (never used in production)
  return 'axiom-dev-local-jwt-secret-change-in-prod-2026';
}

/**
 * Default Google ID token verifier calling Google's tokeninfo endpoint.
 */
export const defaultGoogleTokenVerifier: GoogleTokenVerifier = async (
  idToken: string,
  expectedClientId?: string,
): Promise<GoogleIdentityPayload | null> => {
  const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = (await res.json()) as {
    sub?: string;
    email?: string;
    name?: string;
    email_verified?: string | boolean;
    aud?: string;
  };
  if (!data.sub || !data.email) return null;
  const emailVerified = data.email_verified === true || data.email_verified === 'true';
  if (!emailVerified) return null;
  if (expectedClientId && data.aud && data.aud !== expectedClientId) return null;
  return {
    sub: data.sub,
    email: data.email.toLowerCase(),
    name: data.name || data.email.split('@')[0] || 'Axiom User',
    emailVerified,
    aud: data.aud,
  };
};

async function issueAuthSession(
  env: WorkerBindings,
  user: CloudUserDto,
): Promise<CloudAuthResponse> {
  const secret = resolveJwtSecret(env);
  const accessToken = await signAccessJwt(
    {
      sub: user.id,
      email: user.email,
      workspaceId: user.workspaceId,
      displayName: user.displayName,
      authProvider: user.authProvider,
    },
    secret,
    ACCESS_TOKEN_TTL_SECONDS,
  );

  const refreshToken = generateOpaqueRefreshToken();
  const tokenHash = await sha256Hex(refreshToken);
  const sessionRecord: RefreshSessionRecord = {
    userId: user.id,
    email: user.email,
    workspaceId: user.workspaceId,
    displayName: user.displayName,
    authProvider: user.authProvider,
    createdAt: Date.now(),
  };

  await env.SESSIONS.put(`refresh:${tokenHash}`, JSON.stringify(sessionRecord), {
    expirationTtl: REFRESH_TOKEN_TTL_SECONDS,
  });

  return {
    accessToken,
    refreshToken,
    expiresInSeconds: ACCESS_TOKEN_TTL_SECONDS,
    user,
  };
}

export const requireAuthJwt: MiddlewareHandler<AppEnv> = async (c, next) => {
  const authHeader = c.req.header('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return c.json({ error: 'ERR_UNAUTHORIZED', message: 'Missing Bearer access token' }, 401);
  }
  const token = authHeader.slice(7).trim();
  const claims = await verifyAccessJwt(token, resolveJwtSecret(c.env));
  if (!claims) {
    return c.json({ error: 'ERR_UNAUTHORIZED', message: 'Invalid or expired access token' }, 401);
  }
  c.set('authUser', claims);
  await next();
};

export function createAuthRoutes(verifyGoogleIdToken: GoogleTokenVerifier): Hono<AppEnv> {
  const auth = new Hono<AppEnv>();

  auth.post('/register', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = CloudRegisterInputSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'ERR_VALIDATION', issues: parsed.error.issues }, 400);
    }
    const input = parsed.data;
    const existing = await c.env.DB.prepare('SELECT id FROM cloud_users WHERE email = ?')
      .bind(input.email)
      .first<{ id: string }>();
    if (existing) {
      return c.json(
        { error: 'ERR_EMAIL_EXISTS', message: 'An account with this email already exists.' },
        409,
      );
    }

    const now = Date.now();
    const userId = generateUuidV7(now);
    const workspaceId = input.workspaceId ?? generateUuidV7(now);
    const passwordHash = await hashPassword(input.password);

    await c.env.DB.prepare(
      `INSERT INTO cloud_users (
        id, email, password_hash, google_sub, display_name, workspace_id, auth_provider, created_at, updated_at
      ) VALUES (?, ?, ?, NULL, ?, ?, 'EMAIL', ?, ?)`,
    )
      .bind(userId, input.email, passwordHash, input.displayName, workspaceId, now, now)
      .run();

    const user: CloudUserDto = {
      id: userId,
      email: input.email,
      displayName: input.displayName,
      workspaceId,
      authProvider: 'EMAIL',
    };
    const response = await issueAuthSession(c.env, user);
    return c.json(response, 201);
  });

  auth.post('/login', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = CloudLoginInputSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'ERR_VALIDATION', issues: parsed.error.issues }, 400);
    }
    const input = parsed.data;

    const row = await c.env.DB.prepare(
      'SELECT id, email, password_hash, google_sub, display_name, workspace_id, auth_provider FROM cloud_users WHERE email = ?',
    )
      .bind(input.email)
      .first<CloudUserRow>();

    if (!row || !row.password_hash) {
      return c.json({ error: 'ERR_INVALID_CREDENTIALS', message: 'Invalid email or password.' }, 401);
    }

    const valid = await verifyPassword(input.password, row.password_hash);
    if (!valid) {
      return c.json({ error: 'ERR_INVALID_CREDENTIALS', message: 'Invalid email or password.' }, 401);
    }

    const user: CloudUserDto = {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      workspaceId: row.workspace_id,
      authProvider: row.auth_provider === 'GOOGLE' ? 'GOOGLE' : 'EMAIL',
    };
    const response = await issueAuthSession(c.env, user);
    return c.json(response, 200);
  });

  auth.post('/google', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = CloudGoogleAuthInputSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'ERR_VALIDATION', issues: parsed.error.issues }, 400);
    }

    const identity = await verifyGoogleIdToken(parsed.data.idToken, c.env.GOOGLE_CLIENT_ID);
    if (!identity) {
      return c.json(
        { error: 'ERR_INVALID_GOOGLE_TOKEN', message: 'Google ID token verification failed.' },
        401,
      );
    }

    const now = Date.now();
    let row = await c.env.DB.prepare(
      'SELECT id, email, password_hash, google_sub, display_name, workspace_id, auth_provider FROM cloud_users WHERE google_sub = ? OR email = ?',
    )
      .bind(identity.sub, identity.email)
      .first<CloudUserRow>();

    if (!row) {
      const userId = generateUuidV7(now);
      const workspaceId = parsed.data.workspaceId ?? generateUuidV7(now);
      await c.env.DB.prepare(
        `INSERT INTO cloud_users (
          id, email, password_hash, google_sub, display_name, workspace_id, auth_provider, created_at, updated_at
        ) VALUES (?, ?, NULL, ?, ?, ?, 'GOOGLE', ?, ?)`,
      )
        .bind(userId, identity.email, identity.sub, identity.name, workspaceId, now, now)
        .run();

      row = {
        id: userId,
        email: identity.email,
        password_hash: null,
        google_sub: identity.sub,
        display_name: identity.name,
        workspace_id: workspaceId,
        auth_provider: 'GOOGLE',
      };
    } else if (!row.google_sub) {
      await c.env.DB.prepare(
        'UPDATE cloud_users SET google_sub = ?, updated_at = ? WHERE id = ?',
      )
        .bind(identity.sub, now, row.id)
        .run();
    }

    const user: CloudUserDto = {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      workspaceId: row.workspace_id,
      authProvider: 'GOOGLE',
    };
    const response = await issueAuthSession(c.env, user);
    return c.json(response, 200);
  });

  auth.post('/refresh', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = CloudRefreshInputSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'ERR_VALIDATION', issues: parsed.error.issues }, 400);
    }

    const tokenHash = await sha256Hex(parsed.data.refreshToken);
    const kvKey = `refresh:${tokenHash}`;
    const stored = await c.env.SESSIONS.get(kvKey);
    if (!stored) {
      return c.json(
        { error: 'ERR_INVALID_REFRESH', message: 'Refresh token expired or revoked.' },
        401,
      );
    }

    // Strict refresh token rotation: immediately invalidate old token
    await c.env.SESSIONS.delete(kvKey);

    const session = JSON.parse(stored) as RefreshSessionRecord;
    const response = await issueAuthSession(c.env, {
      id: session.userId,
      email: session.email,
      displayName: session.displayName,
      workspaceId: session.workspaceId,
      authProvider: session.authProvider,
    });
    return c.json(response, 200);
  });

  auth.post('/logout', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = CloudRefreshInputSchema.safeParse(raw);
    if (parsed.success) {
      const tokenHash = await sha256Hex(parsed.data.refreshToken);
      await c.env.SESSIONS.delete(`refresh:${tokenHash}`);
    }
    return c.json({ ok: true }, 200);
  });

  auth.get('/me', requireAuthJwt, (c) => {
    const user = c.get('authUser')!;
    return c.json({
      id: user.sub,
      email: user.email,
      displayName: user.displayName,
      workspaceId: user.workspaceId,
      authProvider: user.authProvider,
    });
  });

  return auth;
}
