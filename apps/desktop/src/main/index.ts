import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, session } from 'electron';
import { initDatabase, type DatabaseContext } from './db/database';
import { LocalBlobStore } from './storage/blobStore';
import { RoleSessionManager } from './security/roleGuard';
import { SyncEngine } from './sync/syncEngine';
import { AIGateway } from './ai/aiGateway';
import { TTSGateway } from './tts/ttsGateway';
import { registerIpcHandlers } from './ipc/registerHandlers';

const startedAtMs = Date.now();
let dbCtx: DatabaseContext | null = null;

function resolveAppIcon(): string | undefined {
  const filename = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const candidates = [
    join(app.getAppPath(), 'resources', filename),
    join(__dirname, '../../resources', filename),
  ];
  return candidates.find((p) => existsSync(p));
}

function createMainWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'Axiom AI',
    icon: resolveAppIcon(),
    backgroundColor: '#F9F9FF',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }

  return mainWindow;
}

void app.whenReady().then(() => {
  // Enforce strict offline-safe CSP (no remote fonts or third-party scripts)
  const isDev = Boolean(process.env['ELECTRON_RENDERER_URL']);
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const csp = isDev
      ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self' ws://localhost:* http://localhost:*;"
      : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self';";
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp],
      },
    });
  });

  const userDataDir = app.getPath('userData');
  const dbPath = join(userDataDir, 'axiom.sqlite');
  const blobsDir = join(userDataDir, 'blobs');

  dbCtx = initDatabase(dbPath);
  const blobStore = new LocalBlobStore(blobsDir);
  const roleSession = new RoleSessionManager(dbCtx);
  const syncEngine = new SyncEngine(dbCtx, {
    extraOAuthSearchPaths: [
      join(userDataDir, 'client_secret.json'),
      join(app.getAppPath(), 'client_secret.json'),
    ],
  });
  const aiGateway = new AIGateway(dbCtx);
  const ttsGateway = new TTSGateway(aiGateway.store);

  registerIpcHandlers({
    dbCtx,
    blobStore,
    roleSession,
    syncEngine,
    aiGateway,
    ttsGateway,
    appVersion: app.getVersion(),
    startedAtMs,
  });

  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (dbCtx) {
    dbCtx.close();
    dbCtx = null;
  }
});
