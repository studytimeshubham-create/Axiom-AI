import type { AccessJwtClaims } from './auth/crypto';

/**
 * Runtime Worker bindings extending Wrangler's generated global `Env`
 * with production secrets (`wrangler secret put JWT_SECRET`, `GOOGLE_CLIENT_ID`).
 */
export interface WorkerBindings extends Env {
  JWT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
}

export interface GoogleIdentityPayload {
  sub: string;
  email: string;
  name: string;
  emailVerified: boolean;
  aud?: string;
}

export type GoogleTokenVerifier = (
  idToken: string,
  expectedClientId?: string,
) => Promise<GoogleIdentityPayload | null>;

export interface WorkerAppOptions {
  verifyGoogleIdToken?: GoogleTokenVerifier;
}

export interface AppVariables {
  authUser?: AccessJwtClaims;
  requestId: string;
}

export type AppEnv = {
  Bindings: WorkerBindings;
  Variables: AppVariables;
};
