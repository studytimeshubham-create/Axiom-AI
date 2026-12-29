const fs = require('node:fs');
const { app, BrowserWindow } = require('electron');

// Minimal headless Electron helper invoked by Vitest to verify real Chromium A4/A5 %PDF output
const jobFile = process.env.AXIOM_PDF_TEST_JOB;
if (!jobFile) {
  console.error('Missing AXIOM_PDF_TEST_JOB');
  process.exit(1);
}

// Keep Electron alive while rendering multiple sequential offscreen windows
app.on('window-all-closed', (e) => {
  e.preventDefault();
});

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 860,
    height: 1120,
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  try {
    const jobs = JSON.parse(fs.readFileSync(jobFile, 'utf-8'));
    for (const job of jobs) {
      await win.loadFile(job.htmlPath);
      await win.webContents.executeJavaScript(
        'document.fonts ? document.fonts.ready : Promise.resolve()',
      );
      const pdf = await win.webContents.printToPDF({
        pageSize: job.pageSize,
        printBackground: true,
        margins: { marginType: 'none' },
        preferCSSPageSize: true,
      });
      fs.writeFileSync(job.pdfPath, Buffer.from(pdf));
    }
    win.destroy();
    app.exit(0);
  } catch (err) {
    console.error(err);
    win.destroy();
    app.exit(1);
  }
});
