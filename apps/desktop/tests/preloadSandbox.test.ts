import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Sandboxed Electron Preload Bridge', () => {
  it('bundles with only require("electron") and exposes window.axiom in a sandboxed BrowserWindow', () => {
    const preloadPath = resolve(process.cwd(), 'out/preload/index.js');
    expect(existsSync(preloadPath)).toBe(true);

    // 1. Static check: sandboxed preload must NEVER require third-party modules like zod
    const code = readFileSync(preloadPath, 'utf-8');
    const requires = Array.from(code.matchAll(/require\(["']([^"']+)["']\)/g)).map((m) => m[1]);
    expect(requires).toEqual(['electron']);

    // 2. Runtime check inside real sandboxed Electron BrowserWindow
    const electronBin = [
      resolve(process.cwd(), '../../node_modules/electron/dist/electron.exe'),
      resolve(process.cwd(), 'node_modules/electron/dist/electron.exe'),
      resolve(process.cwd(), '../../node_modules/electron/dist/electron'),
    ].find((p) => existsSync(p));
    expect(electronBin).toBeDefined();

    const dir = mkdtempSync(join(tmpdir(), 'axiom-preload-'));
    tempDirs.push(dir);
    const outFile = join(dir, 'result.json');
    const helper = resolve(process.cwd(), 'tests/helpers/verifyPreloadSandbox.cjs');

    execFileSync(electronBin!, [helper, `--user-data-dir=${join(dir, 'ud')}`], {
      env: {
        ...process.env,
        AXIOM_TEST_PRELOAD: preloadPath,
        AXIOM_TEST_OUT: outFile,
      },
      timeout: 20_000,
    });

    const res = JSON.parse(readFileSync(outFile, 'utf-8')) as {
      hasRequire: boolean;
      hasAxiom: boolean;
      namespaces: string[];
      hasWorkspaceSave: boolean;
      hasSystemHealth: boolean;
      hasPdfPreview: boolean;
    };

    expect(res.hasRequire).toBe(false);
    expect(res.hasAxiom).toBe(true);
    expect(res.namespaces).toEqual([
      'ai',
      'auth',
      'billing',
      'expenses',
      'gst',
      'inventory',
      'khata',
      'pdf',
      'purchases',
      'reports',
      'sync',
      'system',
      'voice',
      'workspace',
    ]);
    expect(res.hasWorkspaceSave).toBe(true);
    expect(res.hasSystemHealth).toBe(true);
    expect(res.hasPdfPreview).toBe(true);
  }, 30_000);
});
