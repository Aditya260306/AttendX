// BSIPL Attendance — Windows desktop app.
// Wraps the web app (web/dist) in a native window with the Office-style title bar:
// the page draws the title bar, Windows draws minimise / maximise / close on top of it.
//
//   npm run dev     → loads the Vite dev server (http://localhost:5173, or ATTENDX_DEV_URL)
//   npm start       → loads the built web app (run `npm run build:web` first)
//   npm run dist    → builds the web app and a Windows installer into desktop/release
const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, protocol, net, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { readConfig, startApi } = require('./runtime');

const isDev = process.argv.includes('--dev');
const isSmoke = process.argv.includes('--smoke'); // CI/self-check: load, report, quit
const DEV_URL = process.env.ATTENDX_DEV_URL || 'http://localhost:5173';
const APP_URL = 'app://attendx/';
const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, '.runtime');
const iconPath = path.join(__dirname, 'assets', 'attendance.ico');
let mainWindow, tray, apiChild, publicConfig;
let quitting = false;

// A real origin (app://attendx) instead of file://, so routing, storage and CORS behave like a website.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const webRoot = () => (app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..', 'web', 'dist'));
const isAppUrl = (url) => {
  const parsed = new URL(url);
  return (parsed.protocol === 'app:' && parsed.host === 'attendx')
    || (isDev && parsed.origin === new URL(DEV_URL).origin);
};

ipcMain.on('desktop:public-config', (event) => {
  event.returnValue = event.senderFrame && isAppUrl(event.senderFrame.url) ? publicConfig ?? null : null;
});

function settingsFile() {
  const folder = app.getPath('userData');
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'runtime.env');
  if (!fs.existsSync(file)) {
    fs.copyFileSync(path.join(__dirname, 'runtime.env.example'), file, fs.constants.COPYFILE_EXCL);
  }
  return file;
}

async function configureRuntime() {
  const file = settingsFile();
  for (;;) {
    try {
      return readConfig(file);
    } catch (error) {
      const { response } = await dialog.showMessageBox({
        type: 'info', title: 'BSIPL Attendance setup', message: 'Connect BSIPL Attendance to your office.',
        detail: `${error.message}\n\nEdit runtime.env, save it, then click Retry. You can also import a prepared runtime.env file.`,
        buttons: ['Open configuration folder', 'Import configuration', 'Retry', 'Exit'], cancelId: 3,
      });
      if (response === 3) return null;
      if (response === 0) await shell.openPath(path.dirname(file));
      if (response === 1) {
        const choice = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Configuration', extensions: ['env'] }] });
        if (!choice.canceled) {
          try {
            readConfig(choice.filePaths[0]);
            if (path.resolve(choice.filePaths[0]) !== file) fs.copyFileSync(choice.filePaths[0], file);
          } catch (importError) { dialog.showErrorBox('Configuration could not be imported', importError.message); }
        }
      }
    }
  }
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function openScreen(route) {
  showWindow();
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL(new URL(route, isDev ? DEV_URL : APP_URL).href);
}

async function manageOfficeSync(action) {
  const file = settingsFile();
  if (action === 'Install') {
    try {
      const { config } = readConfig(file);
      if (!config.SUPABASE_SERVICE_ROLE_KEY || !config.MACHINE_1_NAME?.trim() || !config.MACHINE_1_IP?.trim()) {
        throw new Error('Set the server key, MACHINE_1_NAME and MACHINE_1_IP in runtime.env first.');
      }
    } catch (error) {
      dialog.showErrorBox('Office sync setup', error.message);
      return;
    }
  }
  const script = path.join(resources, 'office-sync.ps1');
  const quote = (value) => "'" + value.replaceAll("'", "''") + "'";
  const argumentsText = `-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${script}" -Action ${action} -ConfigFile "${file}"`;
  const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = `$ErrorActionPreference='Stop'; $p=Start-Process -FilePath ${quote(powershell)} -ArgumentList ${quote(argumentsText)} -Verb RunAs -WindowStyle Hidden -Wait -PassThru; exit $p.ExitCode`;
  execFile(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], { windowsHide: true }, (error) => {
    if (error) dialog.showErrorBox('Office sync setup', 'Windows could not change the sync task. Check administrator approval, the default install location, and the legacy AttendX Agent service.');
    else dialog.showMessageBox({ message: action === 'Install' ? 'Office sync task enabled. Check Devices for sync activity.' : 'Office sync task removed.' });
  });
}

function createTray() {
  tray = new Tray(iconPath);
  tray.setToolTip('BSIPL Attendance');
  tray.on('click', showWindow);
  const items = [
    { label: 'Open BSIPL Attendance', click: showWindow },
    { label: 'Open Devices', click: () => openScreen('/devices') },
    { label: 'Sync attendance…', click: () => openScreen('/attendance?sync=device') },
  ];
  if (app.isPackaged) items.push(
    { type: 'separator' },
    { label: 'Open configuration folder', click: () => shell.openPath(app.getPath('userData')) },
    { label: 'Enable or update office sync at startup…', click: () => manageOfficeSync('Install') },
    { label: 'Disable office sync task…', click: () => manageOfficeSync('Remove') },
  );
  items.push({ type: 'separator' }, { label: 'Quit desktop app', click: () => app.quit() });
  tray.setContextMenu(Menu.buildFromTemplate(items));
}

function serveWebApp() {
  const root = webRoot();
  protocol.handle('app', (request) => {
    const { hostname, pathname } = new URL(request.url);
    if (hostname !== 'attendx') return new Response('Not found', { status: 404 });
    let file = path.normalize(path.join(root, decodeURIComponent(pathname)));
    if (!file.startsWith(root + path.sep) && file !== root) return new Response('Not found', { status: 404 });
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
    icon: iconPath,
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
  win.on('close', (event) => {
    if (!quitting && tray) { event.preventDefault(); win.hide(); }
  });

  // Print pages (salary slips, register) open as their own windows; anything else goes to the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url) && new URL(url).pathname.startsWith('/print/')) {
      return { action: 'allow', overrideBrowserWindowOptions: {
        width: 1000, height: 900, icon: iconPath, autoHideMenuBar: true, title: 'BSIPL Attendance — Print',
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
      } };
    }
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) { event.preventDefault(); if (/^https?:\/\//i.test(url)) shell.openExternal(url); }
  });

  if (isSmoke) {
    win.webContents.once('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 3000)); // let React render
      const report = await win.webContents.executeJavaScript(`
        (async () => {
          const config = window.desktop?.config;
          const logo = document.querySelector('img[src="/bsipl-logo.png"]');
          const result = {
            title: document.title, desktop: !!window.desktop?.isDesktop,
            login: !!document.querySelector('input[type="email"]'),
            logo: logo?.naturalWidth || 0,
            publicConfigOnly: config && Object.keys(config).sort().join(',') === 'apiUrl,supabaseKey,supabaseUrl',
          };
          if (config?.apiUrl?.startsWith('http://127.0.0.1:')) {
            result.health = (await fetch(config.apiUrl + '/health')).status;
            result.unauthenticated = (await fetch(config.apiUrl + '/api/devices')).status;
          }
          return result;
        })()
      `).catch((e) => ({ error: e.message }));
      console.log('SMOKE', JSON.stringify(report));
      if (!report.desktop || !report.login || !report.logo || !report.publicConfigOnly
        || (report.health !== undefined && (report.health !== 200 || report.unauthenticated !== 401))) {
        apiChild?.kill();
        app.exit(1);
      } else app.quit();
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
  app.on('second-instance', showWindow);
  app.on('before-quit', () => {
    quitting = true;
    if (apiChild?.connected) apiChild.disconnect();
  });
  app.whenReady().then(async () => {
    serveWebApp();
    if (!isDev || process.env.ATTENDX_RUNTIME_CONFIG) {
      const settings = process.env.ATTENDX_RUNTIME_CONFIG ? readConfig(process.env.ATTENDX_RUNTIME_CONFIG) : await configureRuntime();
      if (!settings) return app.quit();
      publicConfig = settings.publicConfig;
      if (!publicConfig.apiUrl) {
        const backend = startApi(resources, settings.config, path.join(app.getPath('userData'), 'api.log'));
        apiChild = backend.child;
        publicConfig.apiUrl = await backend.ready;
        apiChild.once('exit', () => {
          if (!quitting && !isSmoke) dialog.showErrorBox('Bundled API stopped', 'Quit and reopen BSIPL Attendance to restart it. See api.log for details.');
        });
      }
    }
    mainWindow = createWindow();
    if (!isSmoke && process.platform === 'win32') createTray();
  }).catch((error) => {
    if (isSmoke) console.error(error.message);
    else dialog.showErrorBox('BSIPL Attendance could not start', error.message);
    app.exit(1);
  });
  app.on('window-all-closed', () => app.quit());
}
