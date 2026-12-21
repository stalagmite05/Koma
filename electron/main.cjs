const { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const STATE_FILE = 'window-state.json';
const WATCH_FILE = 'watch-folders.json';
const ICON_PATH = fs.existsSync(path.join(DIST_DIR, 'pwa-512x512.png'))
  ? path.join(DIST_DIR, 'pwa-512x512.png')
  : path.resolve(__dirname, '..', 'public', 'pwa-512x512.png');

const ARCHIVE_BOOK_EXTS = new Set(['.cbz', '.zip', '.cbr', '.rar', '.pdf', '.epub', '.txt', '.md', '.markdown']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.bmp', '.gif']);
const TEMP_DOWNLOAD_EXTS = new Set(['.crdownload', '.part', '.tmp', '.download', '.!ut']);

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

function readWatchFolders() {
  try {
    const file = path.join(app.getPath('userData'), WATCH_FILE);
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .filter((p) => typeof p === 'string' && p.trim().length > 0)
          .map((p) => path.resolve(p))
      )
    );
  } catch {
    return [];
  }
}

function saveWatchFolders(folders) {
  try {
    const file = path.join(app.getPath('userData'), WATCH_FILE);
    const unique = Array.from(new Set(folders.map((p) => path.resolve(p))));
    fs.writeFileSync(file, JSON.stringify(unique, null, 2), 'utf8');
    return unique;
  } catch {
    return folders;
  }
}

function cleanStem(filename) {
  const base = path.basename(filename);
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return stem.replace(/[_-]+/g, ' ').trim() || base;
}

const COVER_IMAGE_STEM_RE = /^(cover|folder|poster|thumb|thumbnail)$/i;

function isCoverStem(filename) {
  const base = path.basename(filename);
  const dot = base.lastIndexOf('.');
  const stem = (dot > 0 ? base.slice(0, dot) : base).trim();
  return COVER_IMAGE_STEM_RE.test(stem);
}

function isFileReadableNow(fullPath) {
  try {
    const fd = fs.openSync(fullPath, 'r');
    fs.closeSync(fd);
    return true;
  } catch {
    return false;
  }
}

function walkWatchedFolder(rootDir) {
  const resolvedRoot = path.resolve(rootDir);
  if (!fs.existsSync(resolvedRoot)) return [];
  const results = [];

  function walk(dir, depth) {
    if (depth > 5) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === '__MACOSX' || entry.name === 'node_modules') {
        continue;
      }
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;

      const ext = path.extname(entry.name).toLowerCase();
      if (TEMP_DOWNLOAD_EXTS.has(ext)) continue;

      const isArchiveOrBook = ARCHIVE_BOOK_EXTS.has(ext);
      const isImage = IMAGE_EXTS.has(ext);
      if (!isArchiveOrBook && !isImage) continue;

      let stat;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }
      if (!stat || stat.size <= 0) continue;
      if (!isFileReadableNow(fullPath)) continue;

      const relPath = path.relative(resolvedRoot, fullPath);
      const relParts = relPath.split(path.sep).filter(Boolean);
      if (relParts.length === 0) continue;

      // Top-level subfolder becomes the series; top-level loose archive becomes its own series.
      let seriesTitle;
      let seriesKey;
      if (relParts.length === 1) {
        if (isImage) {
          seriesTitle = path.basename(resolvedRoot) || 'Manga Folder';
          seriesKey = `watch::${resolvedRoot}`;
        } else {
          seriesTitle = cleanStem(entry.name);
          seriesKey = `watch::${resolvedRoot}::${seriesTitle.toLowerCase()}`;
        }
      } else {
        seriesTitle = relParts[0];
        seriesKey = `watch::${resolvedRoot}::${relParts[0].toLowerCase()}`;
      }

      const parentRelDir = relParts.length > 1 ? relParts.slice(0, -1).join('/') : '';
      const isCoverImage = isImage && relParts.length === 2 && isCoverStem(entry.name);
      const nestedPrefix =
        !isImage && relParts.length >= 3
          ? relParts
              .slice(1, -1)
              .join(' / ')
              .replace(/[_-]+/g, ' ')
              .trim()
          : '';
      const baseStem = cleanStem(entry.name);
      const archiveChapterName =
        nestedPrefix && !baseStem.toLowerCase().includes(nestedPrefix.toLowerCase())
          ? `${nestedPrefix} — ${baseStem}`
          : baseStem;
      const imgChapterName =
        relParts.length >= 2 ? relParts[relParts.length - 2] : seriesTitle;

      results.push({
        rootDir: resolvedRoot,
        fullPath,
        relativePath: relPath.replace(/\\/g, '/'),
        name: entry.name,
        size: stat.size,
        mtimeMs: Math.round(stat.mtimeMs),
        seriesKey,
        seriesTitle,
        isImage,
        isCoverImage,
        chapterGroupKey: isImage && !isCoverImage ? `${seriesKey}::img::${parentRelDir}` : undefined,
        chapterName: isImage ? imgChapterName : archiveChapterName,
      });
    }
  }

  walk(resolvedRoot, 0);
  return results;
}

const activeWatchers = new Map();
let watchDebounceTimer = null;

function notifyWatchChange(rootDir) {
  if (watchDebounceTimer) clearTimeout(watchDebounceTimer);
  watchDebounceTimer = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('koma:watch-folder-changed', { rootDir });
    }
  }, 1800);
}

function syncFolderWatchers() {
  const folders = readWatchFolders();
  const desired = new Set(folders);

  for (const [dir, watcher] of activeWatchers.entries()) {
    if (!desired.has(dir)) {
      try {
        watcher.close();
      } catch {
        // Ignore close errors
      }
      activeWatchers.delete(dir);
    }
  }

  for (const dir of folders) {
    if (activeWatchers.has(dir) || !fs.existsSync(dir)) continue;
    try {
      const watcher = fs.watch(dir, { recursive: true }, (_eventType, filename) => {
        if (typeof filename === 'string') {
          const ext = path.extname(filename).toLowerCase();
          if (TEMP_DOWNLOAD_EXTS.has(ext)) return;
        }
        notifyWatchChange(dir);
      });
      watcher.on('error', () => {
        activeWatchers.delete(dir);
      });
      activeWatchers.set(dir, watcher);
    } catch {
      // Recursive fs.watch may fail on unsupported network mounts; manual/startup scan still works.
    }
  }
}

function isPathInside(targetPath, parentDir) {
  const resolvedTarget = path.resolve(targetPath);
  const resolvedParent = path.resolve(parentDir);
  return (
    resolvedTarget === resolvedParent ||
    resolvedTarget.startsWith(resolvedParent + path.sep)
  );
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
  ipcMain.handle('koma:open-folder-path', async (_event, folderPath) => {
    if (typeof folderPath !== 'string' || !folderPath) return false;
    const allowedRoots = [app.getPath('userData'), ...readWatchFolders()];
    if (!allowedRoots.some((root) => isPathInside(folderPath, root))) {
      return false;
    }
    const result = await shell.openPath(path.resolve(folderPath));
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

  // Watched Manga Folders
  ipcMain.handle('koma:get-watch-folders', () => readWatchFolders());
  ipcMain.handle('koma:add-watch-folder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Manga Folder to Auto-Read',
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { canceled: true, folders: readWatchFolders() };
    }
    const picked = path.resolve(result.filePaths[0]);
    const updated = saveWatchFolders([...readWatchFolders(), picked]);
    syncFolderWatchers();
    return { canceled: false, added: picked, folders: updated };
  });
  ipcMain.handle('koma:remove-watch-folder', (_event, folderPath) => {
    if (typeof folderPath !== 'string') return readWatchFolders();
    const target = path.resolve(folderPath);
    const updated = saveWatchFolders(readWatchFolders().filter((p) => path.resolve(p) !== target));
    syncFolderWatchers();
    return updated;
  });
  ipcMain.handle('koma:scan-watch-folders', () => {
    const folders = readWatchFolders();
    const files = [];
    for (const dir of folders) {
      files.push(...walkWatchedFolder(dir));
    }
    return { folders, files };
  });
  ipcMain.handle('koma:read-watch-file', async (_event, filePath) => {
    if (typeof filePath !== 'string' || !filePath) {
      throw new Error('Invalid file path');
    }
    const folders = readWatchFolders();
    const resolved = path.resolve(filePath);
    const allowed = folders.some((root) => {
      const resolvedRoot = path.resolve(root);
      return resolved.startsWith(resolvedRoot + path.sep);
    });
    if (!allowed) {
      throw new Error('File is outside watched manga folders');
    }
    const buf = await fs.promises.readFile(resolved);
    return new Uint8Array(buf);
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
    syncFolderWatchers();
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    for (const watcher of activeWatchers.values()) {
      try {
        watcher.close();
      } catch {
        // Ignore
      }
    }
    activeWatchers.clear();
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
