// BSIPL Attendance — Windows desktop app.
// Wraps the web app (web/dist) in a native window with the Office-style title bar:
// the page draws the title bar, Windows draws minimise / maximise / close on top of it.
//
//   npm run dev     → loads the Vite dev server (http://localhost:5173, or ATTENDX_DEV_URL)
//   npm start       → loads the built web app (run `npm run build:web` first)
//   npm run dist    → builds the web app and a Windows installer into desktop/release
const { app, BrowserWindow, protocol, net, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const isDev = process.argv.includes('--dev');
const isSmoke = process.argv.includes('--smoke'); // CI/self-check: load, report, quit
const DEV_URL = process.env.ATTENDX_DEV_URL || 'http://localhost:5173';
const APP_URL = 'app://attendx/';

// A real origin (app://attendx) instead of file://, so routing, storage and CORS behave like a website.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const webRoot = () => (app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..', 'web', 'dist'));
const isAppUrl = (url) => url.startsWith(APP_URL) || (isDev && url.startsWith(DEV_URL));

function serveWebApp() {
  const root = webRoot();
  protocol.handle('app', (request) => {
    const { pathname } = new URL(request.url);
    let file = path.normalize(path.join(root, decodeURIComponent(pathname)));
    if (!file.startsWith(root)) return new Response('Not found', { status: 404 });
    // Unknown paths are app routes (/attendance, /print/slips…) → index.html
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    return net.fetch(pathToFileURL(file).toString());
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 800,
    minHeight: 560,
    show: false,
    title: 'BSIPL Attendance',
    backgroundColor: '#f5f5f5',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#ffffff', symbolColor: '#1e1e1e', height: 51 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.once('ready-to-show', () => { if (!isSmoke) { win.maximize(); win.show(); } });

  // Print pages (salary slips, register) open as their own windows; anything else goes to the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url)) {
      return { action: 'allow', overrideBrowserWindowOptions: { width: 1000, height: 900, autoHideMenuBar: true, title: 'BSIPL Attendance — Print' } };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) { event.preventDefault(); shell.openExternal(url); }
  });

  if (isSmoke) {
    win.webContents.once('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 3000)); // let React render
      const report = await win.webContents.executeJavaScript(
        '({ title: document.title, desktop: !!(window.desktop && window.desktop.isDesktop), text: (document.getElementById("root")?.innerText || "").slice(0, 80) })'
      ).catch((e) => ({ error: e.message }));
      console.log('SMOKE', JSON.stringify(report));
      app.quit();
    });
    win.webContents.once('did-fail-load', (_e, code, desc) => { console.log('SMOKE-FAIL', code, desc); app.exit(1); });
  }

  win.loadURL(isDev ? DEV_URL : APP_URL);
  return win;
}

// One window only: opening the app again focuses the existing one.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(() => {
    serveWebApp();
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
