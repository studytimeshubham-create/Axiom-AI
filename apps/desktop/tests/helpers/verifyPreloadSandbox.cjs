const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const preloadPath = process.env.AXIOM_TEST_PRELOAD;
const outFile = process.env.AXIOM_TEST_OUT;

app.on('window-all-closed', (e) => e.preventDefault());

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  try {
    await win.loadURL('data:text/html;charset=utf-8,<!doctype html><html><body>ok</body></html>');
    const result = await win.webContents.executeJavaScript(`({
      hasRequire: typeof window.require !== 'undefined',
      hasAxiom: typeof window.axiom === 'object' && window.axiom !== null,
      namespaces: window.axiom ? Object.keys(window.axiom).sort() : [],
      hasWorkspaceSave: typeof window.axiom?.workspace?.save === 'function',
      hasSystemHealth: typeof window.axiom?.system?.getHealth === 'function',
      hasPdfPreview: typeof window.axiom?.pdf?.getPreviewHtml === 'function',
    })`);
    fs.writeFileSync(outFile, JSON.stringify(result), 'utf-8');
    win.destroy();
    app.exit(0);
  } catch (err) {
    console.error(err);
    win.destroy();
    app.exit(1);
  }
});
