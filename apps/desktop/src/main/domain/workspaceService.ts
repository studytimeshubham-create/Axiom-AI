import { eq } from 'drizzle-orm';
import * as schema from '@axiom/shared/schema';
import {
  generateUuidV7,
  nextHlcTimestamp,
  SaveWorkspaceInputSchema,
  UploadLogoInputSchema,
  WorkspaceDtoSchema,
  type SaveWorkspaceInput,
  type UploadLogoInput,
  type WorkspaceDto,
} from '@axiom/shared';
import type { DatabaseContext } from '../db/database';
import type { BlobStorageAdapter } from '../storage/blobStore';

const MIME_TO_EXT: Record<UploadLogoInput['mimeType'], string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

function toWorkspaceDto(row: schema.WorkspaceRow): WorkspaceDto {
  return WorkspaceDtoSchema.parse({
    id: row.id,
    legalName: row.legalName,
    tradeName: row.tradeName,
    taxpayerType: row.taxpayerType,
    gstin: row.gstin,
    stateCode: row.stateCode,
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2,
    city: row.city,
    pincode: row.pincode,
    phone: row.phone,
    email: row.email,
    upiVpa: row.upiVpa,
    invoicePrefix: row.invoicePrefix,
    fyStartMonth: row.fyStartMonth,
    logoBlobKey: row.logoBlobKey,
    updatedAt: row.updatedAt,
  });
}

export function getActiveWorkspace(dbCtx: DatabaseContext): WorkspaceDto | null {
  const row = dbCtx.db.select().from(schema.workspaces).limit(1).get();
  return row ? toWorkspaceDto(row) : null;
}

export function requireActiveWorkspace(dbCtx: DatabaseContext): WorkspaceDto {
  const ws = getActiveWorkspace(dbCtx);
  if (!ws) {
    throw new Error('Workspace is not configured yet. Complete business onboarding first.');
  }
  return ws;
}

export function saveWorkspace(
  dbCtx: DatabaseContext,
  rawInput: SaveWorkspaceInput,
): WorkspaceDto {
  const input = SaveWorkspaceInputSchema.parse(rawInput);
  const now = Date.now();
  const hlcTs = nextHlcTimestamp(dbCtx.deviceId, now);
  const normalizedGstin =
    input.taxpayerType === 'UNREGISTERED'
      ? null
      : (input.gstin ?? '').trim().toUpperCase() || null;

  const existing = dbCtx.db.select().from(schema.workspaces).limit(1).get();

  if (!existing) {
    const id = generateUuidV7(now);
    dbCtx.db
      .insert(schema.workspaces)
      .values({
        id,
        legalName: input.legalName,
        tradeName: input.tradeName,
        taxpayerType: input.taxpayerType,
        gstin: normalizedGstin,
        stateCode: input.stateCode,
        addressLine1: input.addressLine1,
        addressLine2: input.addressLine2,
        city: input.city,
        pincode: input.pincode,
        phone: input.phone,
        email: input.email,
        upiVpa: input.upiVpa,
        invoicePrefix: input.invoicePrefix.toUpperCase(),
        fyStartMonth: input.fyStartMonth,
        logoBlobKey: null,
        hlcTs,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  } else {
    dbCtx.db
      .update(schema.workspaces)
      .set({
        legalName: input.legalName,
        tradeName: input.tradeName,
        taxpayerType: input.taxpayerType,
        gstin: normalizedGstin,
        stateCode: input.stateCode,
        addressLine1: input.addressLine1,
        addressLine2: input.addressLine2,
        city: input.city,
        pincode: input.pincode,
        phone: input.phone,
        email: input.email,
        upiVpa: input.upiVpa,
        invoicePrefix: input.invoicePrefix.toUpperCase(),
        fyStartMonth: input.fyStartMonth,
        hlcTs,
        updatedAt: now,
      })
      .where(eq(schema.workspaces.id, existing.id))
      .run();
  }

  return requireActiveWorkspace(dbCtx);
}

export async function uploadWorkspaceLogo(
  dbCtx: DatabaseContext,
  blobStore: BlobStorageAdapter,
  rawInput: UploadLogoInput,
): Promise<{ logoBlobKey: string; dataUrl: string }> {
  const input = UploadLogoInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const ext = MIME_TO_EXT[input.mimeType];
  const key = `workspace/${ws.id}/logo.${ext}`;
  const buffer = Buffer.from(input.base64Data, 'base64');

  await blobStore.put(key, buffer);

  const now = Date.now();
  const hlcTs = nextHlcTimestamp(dbCtx.deviceId, now);
  dbCtx.db
    .update(schema.workspaces)
    .set({ logoBlobKey: key, hlcTs, updatedAt: now })
    .where(eq(schema.workspaces.id, ws.id))
    .run();

  return {
    logoBlobKey: key,
    dataUrl: `data:${input.mimeType};base64,${input.base64Data}`,
  };
}

export async function getWorkspaceLogoDataUrl(
  dbCtx: DatabaseContext,
  blobStore: BlobStorageAdapter,
): Promise<string | null> {
  const ws = getActiveWorkspace(dbCtx);
  if (!ws?.logoBlobKey) return null;
  const buf = await blobStore.get(ws.logoBlobKey);
  if (!buf) return null;
  const ext = ws.logoBlobKey.split('.').pop()?.toLowerCase() ?? 'png';
  const mime = EXT_TO_MIME[ext] ?? 'image/png';
  return `data:${mime};base64,${buf.toString('base64')}`;
}
