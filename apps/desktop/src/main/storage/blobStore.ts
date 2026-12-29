import { mkdirSync, readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

/**
 * Pluggable blob storage contract so Cloudflare R2 can drop in later
 * without changing any billing, PDF, or OCR domain code.
 */
export interface BlobStorageAdapter {
  readonly mode: 'local_fallback';
  readonly rootPath: string;
  put(key: string, data: Buffer): Promise<string>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}

export class LocalBlobStore implements BlobStorageAdapter {
  readonly mode = 'local_fallback' as const;
  readonly rootPath: string;

  constructor(rootPath: string) {
    this.rootPath = rootPath;
    mkdirSync(this.rootPath, { recursive: true });
  }

  private resolveSafePath(key: string): string {
    const clean = normalize(key).replace(/^(\.\.(\/|\\|$))+/, '');
    const full = join(this.rootPath, clean);
    if (!full.startsWith(this.rootPath)) {
      throw new Error(`Invalid blob key path traversal attempt: ${key}`);
    }
    return full;
  }

  async put(key: string, data: Buffer): Promise<string> {
    const target = this.resolveSafePath(key);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
    return target;
  }

  async get(key: string): Promise<Buffer | null> {
    const target = this.resolveSafePath(key);
    if (!existsSync(target)) return null;
    return readFileSync(target);
  }

  async delete(key: string): Promise<void> {
    const target = this.resolveSafePath(key);
    if (existsSync(target)) {
      unlinkSync(target);
    }
  }

  async exists(key: string): Promise<boolean> {
    return existsSync(this.resolveSafePath(key));
  }
}
