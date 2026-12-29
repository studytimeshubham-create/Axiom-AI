import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import * as schema from '@axiom/shared/schema';
import {
  ConfigurePinsInputSchema,
  generateUuidV7,
  RoleSessionDtoSchema,
  UnlockWithPinInputSchema,
  type ConfigurePinsInput,
  type LocalRole,
  type RoleSessionDto,
  type UnlockWithPinInput,
} from '@axiom/shared';
import { getLocalSetting, setLocalSetting, type DatabaseContext } from '../db/database';
import { getActiveWorkspace, requireActiveWorkspace } from '../domain/workspaceService';

const SCRYPT_KEY_LEN = 32;
const MAX_FAILED_ATTEMPTS = 5;
const BASE_LOCKOUT_MS = 30_000; // 30s lockout after 5 consecutive failed PIN tries

export class RoleForbiddenError extends Error {
  readonly code = 'ERR_FORBIDDEN_ROLE';
  constructor(message = 'ERR_FORBIDDEN_ROLE: Owner PIN is required for this action.') {
    super(message.startsWith('ERR_FORBIDDEN_ROLE') ? message : `ERR_FORBIDDEN_ROLE: ${message}`);
    this.name = 'RoleForbiddenError';
  }
}

export class PinLockedOutError extends Error {
  readonly code = 'ERR_PIN_LOCKOUT';
  readonly remainingMs: number;
  constructor(remainingMs: number) {
    super(
      `ERR_PIN_LOCKOUT: Too many failed PIN attempts. Try again in ${Math.ceil(remainingMs / 1000)}s.`,
    );
    this.name = 'PinLockedOutError';
    this.remainingMs = remainingMs;
  }
}

/**
 * Hashes a 4-6 digit PIN with a unique 16-byte salt using memory-hard scrypt.
 */
export function hashPin(pin: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(pin.trim(), salt, SCRYPT_KEY_LEN).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

/**
 * Timing-safe verification of a plaintext PIN against a stored scrypt hash.
 */
export function verifyPinHash(pin: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = parts[1]!;
  const expectedHex = parts[2]!;
  const derived = scryptSync(pin.trim(), salt, SCRYPT_KEY_LEN);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

/**
 * Main-process authoritative Role Session & IPC Guard.
 * Enforces Owner vs. Staff boundaries strictly in Electron Main (never trusting Renderer).
 */
export class RoleSessionManager {
  private activeRole: LocalRole = 'OWNER';
  private isLocked = false;
  private failedAttempts = 0;
  private lockoutUntilMs = 0;

  constructor(private readonly dbCtx: DatabaseContext) {}

  private loadProfiles(workspaceId: string): {
    owner: schema.LocalPinProfileRow | null;
    staff: schema.LocalPinProfileRow | null;
  } {
    const rows = this.dbCtx.db
      .select()
      .from(schema.localPinProfiles)
      .where(eq(schema.localPinProfiles.workspaceId, workspaceId))
      .all();
    const owner = rows.find((r) => r.role === 'OWNER' && r.enabled === 1) ?? null;
    const staff = rows.find((r) => r.role === 'STAFF' && r.enabled === 1) ?? null;
    return { owner, staff };
  }

  getActiveRole(): LocalRole {
    return this.activeRole;
  }

  getSession(nowMs: number = Date.now()): RoleSessionDto {
    const ws = getActiveWorkspace(this.dbCtx);
    const idleAutoLockMinutes =
      getLocalSetting<number>(this.dbCtx.db, 'idle_lock_minutes') ?? 0;

    if (!ws) {
      return RoleSessionDtoSchema.parse({
        pinsEnabled: false,
        staffEnabled: false,
        isLocked: false,
        activeRole: 'OWNER',
        activeDisplayName: 'Owner',
        ownerDisplayName: 'Owner',
        staffDisplayName: null,
        idleAutoLockMinutes,
        lockoutRemainingMs: 0,
      });
    }

    const { owner, staff } = this.loadProfiles(ws.id);
    const pinsEnabled = Boolean(owner);
    const staffEnabled = Boolean(owner && staff);

    if (!pinsEnabled) {
      this.activeRole = 'OWNER';
      this.isLocked = false;
    }

    const activeDisplayName =
      this.activeRole === 'STAFF' && staff
        ? staff.displayName
        : owner?.displayName ?? 'Owner';

    return RoleSessionDtoSchema.parse({
      pinsEnabled,
      staffEnabled,
      isLocked: pinsEnabled ? this.isLocked : false,
      activeRole: this.activeRole,
      activeDisplayName,
      ownerDisplayName: owner?.displayName ?? 'Owner',
      staffDisplayName: staff?.displayName ?? null,
      idleAutoLockMinutes,
      lockoutRemainingMs: Math.max(0, this.lockoutUntilMs - nowMs),
    });
  }

  /**
   * Throws ERR_FORBIDDEN_ROLE if session is locked or activeRole is STAFF.
   */
  requireOwnerRole(actionDescription?: string): void {
    const session = this.getSession();
    if (!session.pinsEnabled) return;
    if (session.isLocked) {
      throw new RoleForbiddenError('Session is locked. Unlock with Owner PIN first.');
    }
    if (session.activeRole !== 'OWNER') {
      throw new RoleForbiddenError(
        actionDescription
          ? `Owner PIN is required to ${actionDescription}.`
          : 'Owner PIN is required for this action.',
      );
    }
  }

  /**
   * Throws ERR_FORBIDDEN_ROLE if PINs are enabled and session is locked.
   */
  requireUnlocked(): void {
    const session = this.getSession();
    if (session.pinsEnabled && session.isLocked) {
      throw new RoleForbiddenError('Session is locked. Enter Owner or Staff PIN to continue.');
    }
  }

  /**
   * Configures or updates Owner & optional Staff PINs (Owner-only once enabled).
   */
  configurePins(rawInput: ConfigurePinsInput): RoleSessionDto {
    this.requireOwnerRole('configure Role PINs');
    const input = ConfigurePinsInputSchema.parse(rawInput);
    const ws = requireActiveWorkspace(this.dbCtx);
    const now = Date.now();

    const ownerHash = hashPin(input.ownerPin);
    const staffHash = input.enableStaff && input.staffPin ? hashPin(input.staffPin) : null;

    const tx = this.dbCtx.sqlite.transaction(() => {
      const upsertProfile = (role: LocalRole, displayName: string, pinHash: string, enabled: number) => {
        const existing = this.dbCtx.db
          .select()
          .from(schema.localPinProfiles)
          .where(
            and(
              eq(schema.localPinProfiles.workspaceId, ws.id),
              eq(schema.localPinProfiles.role, role),
            ),
          )
          .get();

        if (existing) {
          this.dbCtx.db
            .update(schema.localPinProfiles)
            .set({ displayName, pinHash, enabled, updatedAt: now })
            .where(eq(schema.localPinProfiles.id, existing.id))
            .run();
        } else {
          this.dbCtx.db
            .insert(schema.localPinProfiles)
            .values({
              id: generateUuidV7(now),
              workspaceId: ws.id,
              role,
              displayName,
              pinHash,
              enabled,
              createdAt: now,
              updatedAt: now,
            })
            .run();
        }
      };

      upsertProfile('OWNER', input.ownerName, ownerHash, 1);

      if (input.enableStaff && staffHash) {
        upsertProfile('STAFF', input.staffName || 'Counter Staff', staffHash, 1);
      } else {
        this.dbCtx.db
          .update(schema.localPinProfiles)
          .set({ enabled: 0, updatedAt: now })
          .where(
            and(
              eq(schema.localPinProfiles.workspaceId, ws.id),
              eq(schema.localPinProfiles.role, 'STAFF'),
            ),
          )
          .run();
      }
    });

    tx();
    this.activeRole = 'OWNER';
    this.isLocked = false;
    this.failedAttempts = 0;
    this.lockoutUntilMs = 0;
    return this.getSession();
  }

  disablePins(): RoleSessionDto {
    this.requireOwnerRole('disable Role PIN protection');
    const ws = requireActiveWorkspace(this.dbCtx);
    const now = Date.now();
    this.dbCtx.db
      .update(schema.localPinProfiles)
      .set({ enabled: 0, updatedAt: now })
      .where(eq(schema.localPinProfiles.workspaceId, ws.id))
      .run();
    this.activeRole = 'OWNER';
    this.isLocked = false;
    this.failedAttempts = 0;
    this.lockoutUntilMs = 0;
    return this.getSession();
  }

  setIdleAutoLockMinutes(minutes: number): RoleSessionDto {
    this.requireOwnerRole('change idle auto-lock settings');
    const clamped = Math.max(0, Math.min(240, Math.trunc(minutes)));
    setLocalSetting(this.dbCtx.db, 'idle_lock_minutes', clamped);
    return this.getSession();
  }

  lock(): RoleSessionDto {
    const session = this.getSession();
    if (session.pinsEnabled) {
      this.isLocked = true;
    }
    return this.getSession();
  }

  unlockWithPin(rawInput: UnlockWithPinInput, nowMs: number = Date.now()): RoleSessionDto {
    const input = UnlockWithPinInputSchema.parse(rawInput);
    const ws = requireActiveWorkspace(this.dbCtx);

    if (this.lockoutUntilMs > nowMs) {
      throw new PinLockedOutError(this.lockoutUntilMs - nowMs);
    }

    const { owner, staff } = this.loadProfiles(ws.id);
    if (!owner) {
      this.activeRole = 'OWNER';
      this.isLocked = false;
      return this.getSession(nowMs);
    }

    const matchesOwner =
      (!input.targetRole || input.targetRole === 'OWNER') && verifyPinHash(input.pin, owner.pinHash);
    const matchesStaff =
      Boolean(staff) &&
      (!input.targetRole || input.targetRole === 'STAFF') &&
      verifyPinHash(input.pin, staff!.pinHash);

    if (matchesOwner) {
      this.activeRole = 'OWNER';
      this.isLocked = false;
      this.failedAttempts = 0;
      this.lockoutUntilMs = 0;
      return this.getSession(nowMs);
    }

    if (matchesStaff) {
      this.activeRole = 'STAFF';
      this.isLocked = false;
      this.failedAttempts = 0;
      this.lockoutUntilMs = 0;
      return this.getSession(nowMs);
    }

    // Record failure and apply exponential lockout after 5 consecutive bad tries
    this.failedAttempts += 1;
    if (this.failedAttempts >= MAX_FAILED_ATTEMPTS) {
      const streak = this.failedAttempts - MAX_FAILED_ATTEMPTS;
      const penaltyMs = BASE_LOCKOUT_MS * Math.pow(2, Math.min(streak, 4));
      this.lockoutUntilMs = nowMs + penaltyMs;
      throw new PinLockedOutError(penaltyMs);
    }

    const remainingTries = MAX_FAILED_ATTEMPTS - this.failedAttempts;
    throw new Error(`Invalid PIN. ${remainingTries} attempt(s) remaining before lockout.`);
  }
}
