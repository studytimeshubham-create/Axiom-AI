import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const require = createRequire(import.meta.url);
const esbuild = require('esbuild');

const args = process.argv.slice(2);
const force = args.includes('--force');
const dbIdx = args.indexOf('--db');

function resolveDefaultAppDataDir() {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
    return join(appData, '@axiom', 'desktop');
  }
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', '@axiom', 'desktop');
  }
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), '@axiom', 'desktop');
}

const targetUserData = dbIdx >= 0 && args[dbIdx + 1] ? resolve(args[dbIdx + 1]) : resolveDefaultAppDataDir();
const dbPath = targetUserData.endsWith('.sqlite') ? targetUserData : join(targetUserData, 'axiom.sqlite');
const blobsDir = targetUserData.endsWith('.sqlite')
  ? join(resolve(targetUserData, '..'), 'blobs')
  : join(targetUserData, 'blobs');

mkdirSync(resolve(dbPath, '..'), { recursive: true });
mkdirSync(blobsDir, { recursive: true });

const outBundle = join(tmpdir(), `axiom-seed-runner-${Date.now()}.cjs`);
const entryCode = `
  import { initDatabase } from './apps/desktop/src/main/db/database';
  import { LocalBlobStore } from './apps/desktop/src/main/storage/blobStore';
  import { seedTwoMonthsDemoData } from './apps/desktop/src/main/db/seedDemoData';

  const dbPath = process.env.AXIOM_SEED_DB;
  const blobsDir = process.env.AXIOM_SEED_BLOBS;
  const force = process.env.AXIOM_SEED_FORCE === '1';

  const dbCtx = initDatabase(dbPath);
  const blobStore = new LocalBlobStore(blobsDir);
  try {
    const summary = seedTwoMonthsDemoData(dbCtx, blobStore, { force });
    console.log(JSON.stringify({ dbPath, ...summary }, null, 2));
  } finally {
    dbCtx.close();
  }
`;

try {
  await esbuild.build({
    stdin: {
      contents: entryCode,
      resolveDir: rootDir,
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['better-sqlite3', 'electron'],
    outfile: outBundle,
  });

  execFileSync(process.execPath, [outBundle], {
    cwd: rootDir,
    env: {
      ...process.env,
      NODE_PATH: join(rootDir, 'node_modules'),
      AXIOM_SEED_DB: dbPath,
      AXIOM_SEED_BLOBS: blobsDir,
      AXIOM_SEED_FORCE: force ? '1' : '0',
    },
    stdio: 'inherit',
  });
} finally {
  if (existsSync(outBundle)) {
    rmSync(outBundle, { force: true });
  }
}
