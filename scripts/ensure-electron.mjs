import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

// Safeguard for Windows + Node 24 where electron's extract-zip step can exit before writing electron.exe
if (process.platform !== 'win32') {
  process.exit(0);
}

const require = createRequire(import.meta.url);
const electronDir = join(process.cwd(), 'node_modules', 'electron');
const exePath = join(electronDir, 'dist', 'electron.exe');
const pathTxt = join(electronDir, 'path.txt');

if (!existsSync(electronDir) || (existsSync(exePath) && existsSync(pathTxt))) {
  process.exit(0);
}

try {
  const { downloadArtifact } = require('@electron/get');
  const pkg = require(join(electronDir, 'package.json'));
  const zipPath = await downloadArtifact({
    version: pkg.version,
    artifactName: 'electron',
    platform: process.platform,
    arch: process.arch,
  });

  const distDir = join(electronDir, 'dist');
  mkdirSync(distDir, { recursive: true });
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${distDir.replace(/'/g, "''")}' -Force`,
    ],
    { stdio: 'inherit' },
  );
  writeFileSync(pathTxt, 'electron.exe', 'utf-8');
  console.log(`[ensure-electron] Extracted Electron v${pkg.version} cleanly.`);
} catch (err) {
  console.warn('[ensure-electron] Warning:', err instanceof Error ? err.message : err);
}
