const { app, BrowserWindow, ipcMain, Menu, net, protocol, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const STATE_FILE = 'window-state.json';
const ICON_PATH = fs.existsSync(path.join(DIST_DIR, 'pwa-512x512.png'))
  ? path.join(DIST_DIR, 'pwa-512x512.png')
  : path.resolve(__dirname, '..', 'public', 'pwa-512x512.png');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

function readWindowState() {
  const fallback = { width: 1320, height: 860, isMaximized: false };
  try {
    const file = path.join(app.getPath('userData'), STATE_FILE);
    if (!fs.existsSync(file)) return fallback;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (typeof raw?.width === 'number' && typeof raw?.height === 'number') {
      return {
        width: Math.max(840, raw.width),
        height: Math.max(600, raw.height),
        x: typeof raw.x === 'number' ? raw.x : undefined,
        y: typeof raw.y === 'number' ? raw.y : undefined,
        isMaximized: Boolean(raw.isMaximized),
      };
    }
  } catch {
    // Ignore corrupt state file and fall back to default dimensions.
  }
  return fallback;
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    const file = path.join(app.getPath('userData'), STATE_FILE);
    fs.writeFileSync(
      file,
      JSON.stringify({
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y,
        isMaximized,
      }),
      'utf8'
    );
  } catch {
    // Ignore non-fatal disk write errors.
  }
}

function registerAppProtocol() {
  protocol.handle('app', (request) => {
    const url = new URL(request.url);
    let relPath = decodeURIComponent(url.pathname || '/');
    if (relPath === '/' || relPath === '') {
      relPath = '/index.html';
    }

    const safeRelPath = relPath.replace(/^\/+/, '');
    let candidate = path.resolve(DIST_DIR, safeRelPath);

    if (!candidate.startsWith(DIST_DIR)) {
      candidate = path.join(DIST_DIR, 'index.html');
    }

    if (!fs.existsSync(candidate) || fs.statSync(candidate).isDirectory()) {
      candidate = path.join(DIST_DIR, 'index.html');
    }

    return net.fetch(pathToFileURL(candidate).toString());
  });
}

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

let mainWindow = null;

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('koma:update-status', payload);
  }
}

function setupAutoUpdater() {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({ state: 'checking' });
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus({ state: 'available', version: info?.version });
  });

  autoUpdater.on('update-not-available', (info) => {
    sendUpdateStatus({ state: 'up-to-date', version: info?.version });
  });

  autoUpdater.on('download-progress', (progress) => {
    sendUpdateStatus({
      state: 'downloading',
      percent: Math.round(progress?.percent ?? 0),
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendUpdateStatus({ state: 'downloaded', version: info?.version });
  });

  autoUpdater.on('error', (err) => {
    sendUpdateStatus({
      state: 'error',
      message: err instanceof Error ? err.message : 'Unable to check for updates',
    });
  });

  if (app.isPackaged) {
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 3500);
  }
}

function registerIpcHandlers() {
  ipcMain.handle('koma:get-version', () => app.getVersion());
  ipcMain.handle('koma:get-storage-path', () => app.getPath('userData'));
  ipcMain.handle('koma:open-storage-folder', async () => {
    const dir = app.getPath('userData');
    const result = await shell.openPath(dir);
    return result === '';
  });
  ipcMain.handle('koma:check-updates', async () => {
    if (!app.isPackaged) {
      return {
        started: false,
        reason: 'Auto-updates run automatically in the installed Koma desktop app.',
      };
    }
    try {
      await autoUpdater.checkForUpdates();
      return { started: true };
    } catch (err) {
      return {
        started: false,
        reason: err instanceof Error ? err.message : 'Could not reach update server.',
      };
    }
  });
  ipcMain.handle('koma:install-update', () => {
    if (app.isPackaged) {
      autoUpdater.quitAndInstall(false, true);
    }
  });
}

function createMainWindow() {
  const state = readWindowState();

  mainWindow = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 800,
    minHeight: 560,
    title: 'Koma — Manga, Comics & Light Novels',
    backgroundColor: '#0C0C0E',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (state.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('close', () => {
    saveWindowState(mainWindow);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const isLocalApp = url.startsWith('app://koma/') || url.startsWith('http://localhost:3000');
    if (!isLocalApp) {
      event.preventDefault();
      if (isSafeExternalUrl(url)) {
        shell.openExternal(url);
      }
    }
  });

  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadURL('app://koma/index.html');
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.koma.reader');
    Menu.setApplicationMenu(null);
    registerAppProtocol();
    registerIpcHandlers();
    setupAutoUpdater();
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
}
