import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';

export interface GoogleDesktopOAuthConfig {
  clientId: string;
  clientSecret: string;
  authUri: string;
  tokenUri: string;
  projectId: string | null;
  sourcePath: string;
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Resolves and validates Google Cloud Console's Desktop ("installed") client_secret.json.
 * Never returns raw client_secret to Renderer.
 */
export function loadGoogleOAuthConfig(extraSearchPaths: string[] = []): GoogleDesktopOAuthConfig | null {
  const candidates: string[] = [];
  if (process.env.AXIOM_GOOGLE_CLIENT_SECRET_PATH) {
    candidates.push(process.env.AXIOM_GOOGLE_CLIENT_SECRET_PATH);
  }
  candidates.push(
    ...extraSearchPaths,
    join(process.cwd(), 'client_secret.json'),
    join(process.cwd(), 'secrets', 'client_secret.json'),
    resolve(process.cwd(), '../../client_secret.json'),
    resolve(process.cwd(), '../../secrets/client_secret.json'),
  );

  for (const filePath of candidates) {
    if (!filePath || !existsSync(filePath)) continue;
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf-8')) as {
        installed?: Record<string, unknown>;
        web?: Record<string, unknown>;
      };
      const block = parsed.installed ?? parsed.web;
      if (!block) continue;
      const clientId = typeof block.client_id === 'string' ? block.client_id.trim() : '';
      const clientSecret = typeof block.client_secret === 'string' ? block.client_secret.trim() : '';
      const authUri =
        typeof block.auth_uri === 'string'
          ? block.auth_uri
          : 'https://accounts.google.com/o/oauth2/auth';
      const tokenUri =
        typeof block.token_uri === 'string'
          ? block.token_uri
          : 'https://oauth2.googleapis.com/token';
      const projectId = typeof block.project_id === 'string' ? block.project_id : null;

      if (clientId && clientSecret) {
        return {
          clientId,
          clientSecret,
          authUri,
          tokenUri,
          projectId,
          sourcePath: filePath,
        };
      }
    } catch {
      // Ignore malformed candidate and try next
    }
  }
  return null;
}

export function maskClientId(clientId: string): string {
  if (clientId.length <= 16) return `${clientId.slice(0, 6)}...`;
  return `${clientId.slice(0, 12)}...${clientId.slice(-16)}`;
}

/**
 * Runs an RFC 8252 Desktop Loopback OAuth 2.0 + PKCE (S256) flow in the user's system browser
 * and exchanges the authorization code for a Google OIDC `id_token`.
 */
export async function runGoogleDesktopOAuthFlow(
  config: GoogleDesktopOAuthConfig,
  openExternalUrl: (url: string) => Promise<void>,
  timeoutMs: number = 120_000,
): Promise<{ idToken: string }> {
  const codeVerifier = toBase64Url(randomBytes(32));
  const codeChallenge = toBase64Url(createHash('sha256').update(codeVerifier).digest());
  const state = toBase64Url(randomBytes(16));

  const authCode = await new Promise<{ code: string; redirectUri: string }>((resolvePromise, rejectPromise) => {
    let settled = false;
    const server = createServer((req, res) => {
      if (!req.url) return;
      const reqUrl = new URL(req.url, 'http://127.0.0.1');
      if (reqUrl.pathname !== '/oauth/callback') {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }

      const error = reqUrl.searchParams.get('error');
      const returnedState = reqUrl.searchParams.get('state');
      const code = reqUrl.searchParams.get('code');

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><body style="font-family:system-ui,sans-serif;text-align:center;padding:48px;color:#0A215C">
        <h2>${error ? 'Sign-in Cancelled' : 'Signed in to Axiom AI'}</h2>
        <p>${error ? 'You may close this browser tab and return to Axiom AI.' : 'Authentication complete. You can close this browser tab and return to Axiom AI.'}</p>
      </body></html>`);

      if (settled) return;
      settled = true;
      clearTimeout(timer);
      server.close();

      if (error) {
        rejectPromise(new Error(`Google sign-in cancelled: ${error}`));
      } else if (!code || returnedState !== state) {
        rejectPromise(new Error('Google OAuth callback validation failed (state mismatch).'));
      } else {
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        resolvePromise({ code, redirectUri: `http://127.0.0.1:${port}/oauth/callback` });
      }
    });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      server.close();
      rejectPromise(new Error('Google sign-in timed out after 2 minutes.'));
    }, timeoutMs);

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr !== 'object') {
        settled = true;
        clearTimeout(timer);
        server.close();
        rejectPromise(new Error('Failed to bind local OAuth callback port.'));
        return;
      }
      const redirectUri = `http://127.0.0.1:${addr.port}/oauth/callback`;
      const authUrl = new URL(config.authUri);
      authUrl.searchParams.set('client_id', config.clientId);
      authUrl.searchParams.set('redirect_uri', redirectUri);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('scope', 'openid email profile');
      authUrl.searchParams.set('state', state);
      authUrl.searchParams.set('code_challenge', codeChallenge);
      authUrl.searchParams.set('code_challenge_method', 'S256');
      authUrl.searchParams.set('access_type', 'offline');
      authUrl.searchParams.set('prompt', 'select_account');

      void openExternalUrl(authUrl.toString()).catch((err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        server.close();
        rejectPromise(err instanceof Error ? err : new Error(String(err)));
      });
    });
  });

  const tokenRes = await fetch(config.tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code: authCode.code,
      code_verifier: codeVerifier,
      redirect_uri: authCode.redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    throw new Error(`Google token exchange failed (${tokenRes.status}): ${errText.slice(0, 200)}`);
  }

  const tokenJson = (await tokenRes.json()) as { id_token?: string };
  if (!tokenJson.id_token) {
    throw new Error('Google token response did not contain an id_token.');
  }
  return { idToken: tokenJson.id_token };
}
