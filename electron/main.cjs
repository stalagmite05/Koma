const { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, shell, utilityProcess } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { pathToFileURL } = require('url');

const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const STATE_FILE = 'window-state.json';
const WATCH_FILE = 'watch-folders.json';
const BOOT_STATE_FILE = 'boot-state.json';
const SAFE_MODE_FLAG_FILE = 'safe-mode.json';
const SKIPPED_SUBDIRS_FILE = 'skipped-watch-subdirs.json';
let isSafeModeActive = false;
let disableGpuPref = false;
let lastBootStep = 'init';
let healthyBootTimer = null;
const ICON_PATH = fs.existsSync(path.join(DIST_DIR, 'pwa-512x512.png'))
  ? path.join(DIST_DIR, 'pwa-512x512.png')
  : path.resolve(__dirname, '..', 'public', 'pwa-512x512.png');

const ARCHIVE_BOOK_EXTS = new Set(['.cbz', '.zip', '.cbr', '.rar', '.pdf', '.epub', '.txt', '.md', '.markdown']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.jpe', '.jfif', '.png', '.webp', '.avif', '.bmp', '.gif']);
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

function normalizePathForCompare(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function dedupeWatchFolders(folders) {
  const seen = new Set();
  const out = [];
  for (const raw of folders) {
    if (typeof raw !== 'string' || raw.trim().length === 0) continue;
    const resolved = path.resolve(raw);
    const key = normalizePathForCompare(resolved);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(resolved);
  }
  return out;
}

function readWatchFolders() {
  try {
    const file = path.join(app.getPath('userData'), WATCH_FILE);
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return dedupeWatchFolders(parsed);
  } catch {
    return [];
  }
}

function saveWatchFolders(folders) {
  try {
    const file = path.join(app.getPath('userData'), WATCH_FILE);
    const unique = dedupeWatchFolders(folders);
    fs.writeFileSync(file, JSON.stringify(unique, null, 2), 'utf8');
    return unique;
  } catch {
    return folders;
  }
}

const SKIPPED_WATCH_DIRS = new Set([
  '__macosx',
  'node_modules',
  'appdata',
  '$recycle.bin',
  'system volume information',
  'windows',
  'program files',
  'program files (x86)',
  'programdata',
]);
const SKIPPED_HIDDEN_RE = /^\.(git|svn|hg|vscode|idea|DS_Store|Trash|stfolder|stversions|sync|thumbnails|_)/i;
const MAX_WATCH_FILES = 100000;

function readSkippedWatchSubdirs() {
  try {
    const file = path.join(app.getPath('userData'), SKIPPED_SUBDIRS_FILE);
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return dedupeWatchFolders(parsed);
  } catch {
    return [];
  }
}

function saveSkippedWatchSubdirs(list) {
  try {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    const unique = dedupeWatchFolders(list);
    fs.writeFileSync(path.join(dir, SKIPPED_SUBDIRS_FILE), JSON.stringify(unique, null, 2), 'utf8');
    return unique;
  } catch {
    return list;
  }
}

function addSkippedWatchSubdir(subdirPath) {
  if (!subdirPath || typeof subdirPath !== 'string') return;
  const current = readSkippedWatchSubdirs();
  const key = normalizePathForCompare(subdirPath);
  if (current.some((p) => normalizePathForCompare(p) === key)) return;
  saveSkippedWatchSubdirs([...current, subdirPath]);
}

function removeSkippedWatchSubdir(subdirPath) {
  if (!subdirPath || typeof subdirPath !== 'string') return;
  const key = normalizePathForCompare(subdirPath);
  saveSkippedWatchSubdirs(readSkippedWatchSubdirs().filter((p) => normalizePathForCompare(p) !== key));
}

function clearSkippedUnderRoot(rootDir) {
  if (!rootDir || typeof rootDir !== 'string') return;
  saveSkippedWatchSubdirs(
    readSkippedWatchSubdirs().filter((p) => !isPathInside(p, rootDir, true))
  );
}

function resolveTopLevelSubdir(targetPath, watchedFolders) {
  if (!targetPath || typeof targetPath !== 'string') return null;
  const resolved = path.resolve(targetPath);
  for (const root of watchedFolders) {
    const resolvedRoot = path.resolve(root);
    if (!isPathInside(resolved, resolvedRoot, false)) continue;
    const rel = path.relative(resolvedRoot, resolved);
    const first = rel.split(path.sep).filter(Boolean)[0];
    if (first) return path.join(resolvedRoot, first);
  }
  return null;
}

function formatExitCode(exitCode) {
  const num = Number(exitCode);
  if (!Number.isFinite(num)) return String(exitCode);
  const unsignedHex = (num >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return num < 0 || num > 255 ? `${num} (0x${unsignedHex})` : String(num);
}

function showScannerCrashPopup(offendingPath, exitCodeLabel, lastOp, lastPath) {
  const label = offendingPath ? path.basename(offendingPath) : 'a watched folder';
  const detail =
    `Crash Code: KOMA-2006\n` +
    `Folder paused: ${offendingPath || lastPath || 'unknown'}\n` +
    `Last operation: ${lastOp || 'unknown'}\n` +
    `Worker exit code: ${exitCodeLabel}\n\n` +
    `Koma stayed open and paused scanning this folder so your library can load safely. ` +
    `Details were saved to crash.log.`;

  if (!app.isReady()) return;
  const targetPromise =
    mainWindow && !mainWindow.isDestroyed()
      ? dialog.showMessageBox(mainWindow, {
          type: 'warning',
          title: 'Folder Scanner Stopped (KOMA-2006)',
          message: `[KOMA-2006] Koma's folder scanner stopped on "${label}".`,
          detail,
          buttons: ['OK', 'Open Log Folder', 'Retry Folder Next Time'],
          defaultId: 0,
        })
      : dialog.showMessageBox({
          type: 'warning',
          title: 'Folder Scanner Stopped (KOMA-2006)',
          message: `[KOMA-2006] Koma's folder scanner stopped on "${label}".`,
          detail,
          buttons: ['OK', 'Open Log Folder', 'Retry Folder Next Time'],
          defaultId: 0,
        });

  targetPromise
    .then((res) => {
      if (res.response === 1) {
        const dir = app.getPath('userData');
        fs.mkdirSync(dir, { recursive: true });
        void shell.openPath(dir);
      } else if (res.response === 2 && offendingPath) {
        removeSkippedWatchSubdir(offendingPath);
      }
    })
    .catch(() => {});
}

function runIsolatedWatchScan(folders) {
  return new Promise((resolve) => {
    const scanStart = Date.now();
    const skippedSubdirs = readSkippedWatchSubdirs();
    const collectedFiles = [];
    let lastOp = 'starting';
    let lastPath = '';
    let lastLogDepth0 = '';
    let lastProgressCount = 0;
    let settled = false;
    let doneReceived = false;
    let timeoutId = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timeoutId) clearTimeout(timeoutId);
      resolve(result);
    };

    const scannerScript = path.join(__dirname, 'watch-scanner.cjs');
    let child;
    try {
      child = utilityProcess.fork(scannerScript, [], {
        serviceName: 'Koma Watch Scanner',
      });
    } catch (err) {
      appendCrashCode('KOMA-2006', `Failed to fork watch scanner: ${err?.stack || err}`);
      finish({ folders, files: [] });
      return;
    }

    timeoutId = setTimeout(() => {
      appendCrashCode(
        'KOMA-2006',
        `Watch scanner timed out after 120s at op=${lastOp} path="${lastPath}" (${collectedFiles.length} files)`
      );
      try {
        child.kill();
      } catch {
        // Ignore kill error
      }
      const offending = resolveTopLevelSubdir(lastPath, folders);
      if (offending) addSkippedWatchSubdir(offending);
      showScannerCrashPopup(offending, 'timeout (120s)', lastOp, lastPath);
      finish({ folders, files: collectedFiles });
    }, 120000);

    child.on('message', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'progress') {
        lastOp = msg.op || lastOp;
        lastPath = msg.path || lastPath;
        const depth = typeof msg.depth === 'number' ? msg.depth : 2;
        const count = typeof msg.count === 'number' ? msg.count : collectedFiles.length;
        // Always keep boot-state.json updated with exact path for depth <= 1
        if (depth <= 1 && lastPath) {
          writeBootState(`ipc:scan:${lastOp}:${lastPath}`);
        }
        if (depth === 0 && lastPath && lastPath !== lastLogDepth0) {
          lastLogDepth0 = lastPath;
          appendTrace('STEP', `ipc:scan-subdir:${path.basename(lastPath)} (${lastOp})`);
        } else if (depth === -1 && lastPath) {
          appendTrace('STEP', `ipc:scan-${lastOp}:${lastPath}`);
        } else if (count - lastProgressCount >= 2000) {
          lastProgressCount = count;
          appendTrace('STEP', `ipc:scan-progress:${count} files`);
        }
        return;
      }
      if (msg.type === 'chunk' && Array.isArray(msg.files)) {
        for (let i = 0; i < msg.files.length; i++) {
          collectedFiles.push(msg.files[i]);
        }
        return;
      }
      if (msg.type === 'error') {
        appendCrashCode('KOMA-2003', `Scanner worker error at op=${lastOp} path="${lastPath}": ${msg.message}`);
        return;
      }
      if (msg.type === 'done') {
        doneReceived = true;
        if (msg.hitCap) {
          appendCrashCode('KOMA-2004', `Watch scan reached ${MAX_WATCH_FILES} file limit`);
        }
        setBootStep(`ipc:scan-watch-folders:done (${collectedFiles.length} files in ${Date.now() - scanStart}ms)`);
        finish({ folders, files: collectedFiles });
      }
    });

    child.on('exit', (exitCode) => {
      if (doneReceived) return;
      const codeLabel = formatExitCode(exitCode);
      const offending = resolveTopLevelSubdir(lastPath, folders);
      appendCrashCode(
        'KOMA-2006',
        `Scanner worker exited unexpectedly (code=${codeLabel}) at op=${lastOp} path="${lastPath}" offending="${offending || ''}" collected=${collectedFiles.length}`
      );
      if (offending) {
        addSkippedWatchSubdir(offending);
      }
      showScannerCrashPopup(offending, codeLabel, lastOp, lastPath);
      setBootStep(`ipc:scan-watch-folders:recovered (${collectedFiles.length} files)`);
      finish({ folders, files: collectedFiles });
    });

    child.postMessage({
      type: 'scan',
      folders,
      skippedSubdirs,
      maxFiles: MAX_WATCH_FILES,
    });
  });
}

// Lightweight polling replaces recursive fs.watch() to avoid native Windows/libuv
// ReadDirectoryChangesW assertion crashes (src\win\fs-event.c) in Electron.
const watchFolderSnapshots = new Map();
let watchPollTimer = null;
let isPollingWatchFolders = false;
const WATCH_POLL_INTERVAL_MS = 45000;

function notifyWatchChange(rootDir) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('koma:watch-folder-changed', { rootDir });
  }
}

async function computeQuickDirSignature(rootDir) {
  try {
    const entries = await fs.promises.readdir(rootDir, { withFileTypes: true });
    let count = 0;
    let maxMtime = 0;
    const sampleNames = [];
    for (const entry of entries) {
      if (
        SKIPPED_HIDDEN_RE.test(entry.name) ||
        SKIPPED_WATCH_DIRS.has(entry.name.toLowerCase()) ||
        entry.isSymbolicLink()
      ) {
        continue;
      }
      count += 1;
      if (sampleNames.length < 200) sampleNames.push(entry.name);
      try {
        const st = await fs.promises.lstat(path.join(rootDir, entry.name));
        if (st.mtimeMs > maxMtime) maxMtime = Math.round(st.mtimeMs);
      } catch {
        // Ignore transient entry lstat error
      }
    }
    return `${count}:${maxMtime}:${sampleNames.join('|')}`;
  } catch {
    return null;
  }
}

async function pollWatchedFolders() {
  if (isPollingWatchFolders || isSafeModeActive || !mainWindow || mainWindow.isDestroyed()) return;
  isPollingWatchFolders = true;
  try {
    const folders = readWatchFolders();
    for (const dir of folders) {
      const resolvedDir = path.resolve(dir);
      if (path.parse(resolvedDir).root === resolvedDir) continue;
      const sig = await computeQuickDirSignature(resolvedDir);
      if (!sig) continue;
      const prev = watchFolderSnapshots.get(resolvedDir);
      watchFolderSnapshots.set(resolvedDir, sig);
      if (prev && prev !== sig) {
        notifyWatchChange(dir);
      }
    }
  } finally {
    isPollingWatchFolders = false;
  }
}

function stopFolderWatchers() {
  if (watchPollTimer) {
    clearInterval(watchPollTimer);
    watchPollTimer = null;
  }
  watchFolderSnapshots.clear();
}

function syncFolderWatchers() {
  const folders = readWatchFolders();
  const desired = new Set(folders.map((f) => path.resolve(f)));
  for (const key of watchFolderSnapshots.keys()) {
    if (!desired.has(key)) watchFolderSnapshots.delete(key);
  }
  if (folders.length === 0 || isSafeModeActive) {
    stopFolderWatchers();
    return;
  }
  // Seed baseline snapshot without triggering a duplicate change event
  void (async () => {
    for (const dir of folders) {
      const resolvedDir = path.resolve(dir);
      if (path.parse(resolvedDir).root === resolvedDir) continue;
      if (!watchFolderSnapshots.has(resolvedDir)) {
        const sig = await computeQuickDirSignature(resolvedDir);
        if (sig) watchFolderSnapshots.set(resolvedDir, sig);
      }
    }
  })();
  if (!watchPollTimer) {
    watchPollTimer = setInterval(() => {
      void pollWatchedFolders();
    }, WATCH_POLL_INTERVAL_MS);
  }
}

function isPathInside(targetPath, parentDir, allowEqual = true) {
  const normalizedTarget = normalizePathForCompare(targetPath);
  const normalizedParent = normalizePathForCompare(parentDir);
  const rel = path.relative(normalizedParent, normalizedTarget);
  if (rel === '') return allowEqual;
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function registerAppProtocol() {
  protocol.handle('app', (request) => {
    const url = new URL(request.url);
    let relPath = decodeURIComponent(url.pathname || '/');
    if (relPath === '/' || relPath === '') {
      relPath = '/index.html';
    }

    const safeRelPath = relPath.replace(/^\/+/, '');
    if (
      safeRelPath === 'sw.js' ||
      safeRelPath === 'registerSW.js' ||
      safeRelPath.startsWith('workbox-')
    ) {
      return new Response('', {
        status: 200,
        headers: { 'content-type': 'application/javascript; charset=utf-8' },
      });
    }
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
    const raw = err instanceof Error ? err.message : 'Unable to check for updates';
    appendCrashCode('KOMA-5001', raw);
    const message =
      raw.includes('404') || raw.includes('releases.atom')
        ? '[KOMA-5001] Cannot read GitHub Releases (404). Make sure the stalagmite05/Koma repo is Public on GitHub.'
        : `[KOMA-5001] ${raw.split('\n')[0].slice(0, 140)}`;
    sendUpdateStatus({
      state: 'error',
      message,
    });
  });

  if (app.isPackaged && !isSafeModeActive) {
    setTimeout(() => {
      if (isSafeModeActive) return;
      setBootStep('auto-updater-check');
      autoUpdater.checkForUpdates().catch(() => {});
    }, 15000);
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
    const target = normalizePathForCompare(folderPath);
    const updated = saveWatchFolders(
      readWatchFolders().filter((p) => normalizePathForCompare(p) !== target)
    );
    clearSkippedUnderRoot(folderPath);
    syncFolderWatchers();
    return updated;
  });
  let activeWatchScanPromise = null;
  ipcMain.handle('koma:scan-watch-folders', async () => {
    if (activeWatchScanPromise) return activeWatchScanPromise;
    activeWatchScanPromise = (async () => {
      setBootStep('ipc:scan-watch-folders:start');
      const folders = readWatchFolders();
      if (folders.length === 0) {
        setBootStep('ipc:scan-watch-folders:done (0 files)');
        return { folders, files: [] };
      }
      return await runIsolatedWatchScan(folders);
    })().finally(() => {
      activeWatchScanPromise = null;
    });
    return activeWatchScanPromise;
  });
  ipcMain.handle('koma:stat-watch-file', async (_event, filePath) => {
    if (typeof filePath !== 'string' || !filePath) {
      throw new Error('Invalid file path');
    }
    const folders = readWatchFolders();
    const resolved = path.resolve(filePath);
    if (!folders.some((root) => isPathInside(resolved, root, false))) {
      appendCrashCode('KOMA-2005', `stat-watch-file rejected path: ${resolved}`);
      throw new Error('[KOMA-2005] File is outside watched manga folders');
    }
    const stat = await fs.promises.stat(resolved);
    return { size: stat.size, mtimeMs: Math.round(stat.mtimeMs) };
  });

  ipcMain.handle('koma:read-watch-file-range', async (_event, filePath, offset, length) => {
    if (typeof filePath !== 'string' || !filePath) {
      throw new Error('[KOMA-3003] Invalid file path');
    }
    const folders = readWatchFolders();
    const resolved = path.resolve(filePath);
    if (!folders.some((root) => isPathInside(resolved, root, false))) {
      appendCrashCode('KOMA-2005', `read-watch-file-range rejected path: ${resolved}`);
      throw new Error('[KOMA-2005] File is outside watched manga folders');
    }
    const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
    const safeLength = Math.min(24 * 1024 * 1024, Math.max(0, Math.floor(Number(length) || 0)));
    if (safeLength === 0) return new Uint8Array(0);
    const fh = await fs.promises.open(resolved, 'r');
    try {
      setBootStep(`ipc:read-range:${path.basename(resolved)}@${safeOffset}`);
      const buf = Buffer.alloc(safeLength);
      const { bytesRead } = await fh.read(buf, 0, safeLength, safeOffset);
      return Uint8Array.from(buf.subarray(0, bytesRead));
    } catch (err) {
      appendCrashCode('KOMA-3003', `range read failed (${resolved}): ${err?.message || err}`);
      throw err;
    } finally {
      await fh.close();
    }
  });

  ipcMain.handle('koma:peek-watch-cbz', async (_event, filePath) => {
    if (typeof filePath !== 'string' || !filePath) return null;
    const folders = readWatchFolders();
    const resolved = path.resolve(filePath);
    if (!folders.some((root) => isPathInside(resolved, root, false))) {
      appendCrashCode('KOMA-2005', `peek-watch-cbz rejected path: ${resolved}`);
      return null;
    }
    setBootStep(`ipc:peek-cbz:${path.basename(resolved)}`);
    const result = await peekCbzCoverAndMetaFromDisk(resolved);
    setBootStep(`ipc:peek-cbz:done:${path.basename(resolved)}`);
    return result;
  });

  ipcMain.handle('koma:read-watch-file', async (_event, filePath) => {
    if (typeof filePath !== 'string' || !filePath) {
      throw new Error('[KOMA-3003] Invalid file path');
    }
    const folders = readWatchFolders();
    const resolved = path.resolve(filePath);
    const allowed = folders.some((root) => isPathInside(resolved, root, false));
    if (!allowed) {
      appendCrashCode('KOMA-2005', `read-watch-file rejected path: ${resolved}`);
      throw new Error('[KOMA-2005] File is outside watched manga folders');
    }
    const stat = await fs.promises.stat(resolved);
    if (stat.size > 256 * 1024 * 1024) {
      appendCrashCode('KOMA-3001', `read-watch-file > 256 MB: ${resolved} (${stat.size} bytes)`);
      throw new Error('[KOMA-3001] Archive too large for single IPC read; use chunked reader.');
    }
    try {
      setBootStep(`ipc:read-file:${path.basename(resolved)} (${stat.size}B)`);
      const buf = await fs.promises.readFile(resolved);
      return new Uint8Array(buf);
    } catch (err) {
      appendCrashCode('KOMA-3003', `read-watch-file failed (${resolved}): ${err?.message || err}`);
      throw err;
    }
  });

  ipcMain.handle('koma:log-crash-code', (_event, code, detail) => {
    const safeCode = typeof code === 'string' && /^KOMA-\d{4}$/.test(code) ? code : 'KOMA-1008';
    const safeDetail = typeof detail === 'string' ? detail.slice(0, 4000) : '';
    appendCrashCode(safeCode, safeDetail);
  });

  ipcMain.handle('koma:set-boot-step', (_event, step) => {
    if (step === null) {
      setBootStep('renderer:idle');
      return;
    }
    if (typeof step === 'string' && step.trim().length > 0) {
      setBootStep(step.slice(0, 300));
    }
  });

  ipcMain.handle('koma:get-safe-mode', () => isSafeModeActive);
}

async function peekCbzCoverAndMetaFromDisk(filePath) {
  let fh;
  try {
    fh = await fs.promises.open(filePath, 'r');
    const stat = await fh.stat();
    const fileSize = stat.size;
    if (fileSize < 22) return null;

    const tailSize = Math.min(fileSize, 65557);
    const tailBuf = Buffer.alloc(tailSize);
    const tailRead = await fh.read(tailBuf, 0, tailSize, fileSize - tailSize);
    if (tailRead.bytesRead < 22) return null;

    let eocdPos = -1;
    for (let i = tailSize - 22; i >= 0; i--) {
      if (tailBuf.readUInt32LE(i) === 0x06054b50) {
        const commentLen = tailBuf.readUInt16LE(i + 20);
        if (i + 22 + commentLen <= tailSize) {
          eocdPos = i;
          break;
        }
      }
    }
    if (eocdPos < 0) return null;

    const totalEntries = tailBuf.readUInt16LE(eocdPos + 10);
    const cdSize = tailBuf.readUInt32LE(eocdPos + 12);
    const cdOffset = tailBuf.readUInt32LE(eocdPos + 16);
    if (
      totalEntries === 0xffff ||
      cdSize === 0xffffffff ||
      cdOffset === 0xffffffff ||
      cdSize <= 0 ||
      cdSize > 32 * 1024 * 1024 ||
      cdOffset + cdSize > fileSize
    ) {
      return null;
    }

    const cdBuf = Buffer.alloc(cdSize);
    const cdRead = await fh.read(cdBuf, 0, cdSize, cdOffset);
    if (cdRead.bytesRead < cdSize) return null;

    let cursor = 0;
    let comicInfoEntry = null;
    const imageEntries = [];

    while (cursor + 46 <= cdSize) {
      if (cdBuf.readUInt32LE(cursor) !== 0x02014b50) break;
      const flags = cdBuf.readUInt16LE(cursor + 8);
      const method = cdBuf.readUInt16LE(cursor + 10);
      const compressedSize = cdBuf.readUInt32LE(cursor + 20);
      const uncompressedSize = cdBuf.readUInt32LE(cursor + 24);
      const nameLen = cdBuf.readUInt16LE(cursor + 28);
      const extraLen = cdBuf.readUInt16LE(cursor + 30);
      const commentLen = cdBuf.readUInt16LE(cursor + 32);
      const localHeaderOffset = cdBuf.readUInt32LE(cursor + 42);

      if (cursor + 46 + nameLen > cdSize) break;
      const encoding = (flags & 0x800) !== 0 ? 'utf8' : 'latin1';
      const name = cdBuf.toString(encoding, cursor + 46, cursor + 46 + nameLen);
      cursor += 46 + nameLen + extraLen + commentLen;

      if (name.endsWith('/')) continue;
      if ((flags & 0x1) !== 0) continue; // Skip encrypted entries
      if (method !== 0 && method !== 8) continue;
      if (
        compressedSize === 0xffffffff ||
        uncompressedSize === 0xffffffff ||
        localHeaderOffset === 0xffffffff
      ) {
        continue;
      }

      const base = name.split(/[/\\]/).pop() || '';
      if (
        !comicInfoEntry &&
        base.toLowerCase() === 'comicinfo.xml' &&
        compressedSize > 0 &&
        compressedSize <= 4 * 1024 * 1024 &&
        uncompressedSize <= 4 * 1024 * 1024
      ) {
        comicInfoEntry = {
          name,
          method,
          compressedSize,
          localHeaderOffset,
          maxOutputLength: 4 * 1024 * 1024,
        };
        continue;
      }

      const ext = path.extname(name).toLowerCase();
      if (
        IMAGE_EXTS.has(ext) &&
        !name.toLowerCase().includes('__macosx') &&
        compressedSize > 0 &&
        compressedSize <= 32 * 1024 * 1024 &&
        uncompressedSize <= 64 * 1024 * 1024
      ) {
        imageEntries.push({
          name,
          method,
          compressedSize,
          localHeaderOffset,
          maxOutputLength: 64 * 1024 * 1024,
        });
      }
    }

    const extractEntry = async (entry) => {
      if (!entry || entry.localHeaderOffset + 30 > fileSize) return null;
      const localHdr = Buffer.alloc(30);
      const hdrRead = await fh.read(localHdr, 0, 30, entry.localHeaderOffset);
      if (hdrRead.bytesRead < 30) return null;
      if (localHdr.readUInt32LE(0) !== 0x04034b50) return null;
      const lNameLen = localHdr.readUInt16LE(26);
      const lExtraLen = localHdr.readUInt16LE(28);
      const dataStart = entry.localHeaderOffset + 30 + lNameLen + lExtraLen;
      if (dataStart + entry.compressedSize > fileSize) return null;

      const compBuf = Buffer.alloc(entry.compressedSize);
      const dataRead = await fh.read(compBuf, 0, entry.compressedSize, dataStart);
      if (dataRead.bytesRead < entry.compressedSize) return null;
      if (entry.method === 0) return compBuf;
      if (entry.method === 8) {
        return zlib.inflateRawSync(compBuf, {
          maxOutputLength: entry.maxOutputLength || 64 * 1024 * 1024,
        });
      }
      return null;
    };

    let comicInfoXml;
    if (comicInfoEntry) {
      try {
        const xmlBuf = await extractEntry(comicInfoEntry);
        if (xmlBuf) comicInfoXml = xmlBuf.toString('utf8');
      } catch {
        // Ignore malformed ComicInfo
      }
    }

    let coverBytes;
    let coverName;
    if (imageEntries.length > 0) {
      imageEntries.sort((a, b) => ZIP_COLLATOR.compare(a.name, b.name));
      const first = imageEntries[0];
      try {
        const imgBuf = await extractEntry(first);
        if (imgBuf) {
          coverBytes = Uint8Array.from(imgBuf);
          coverName = first.name;
        }
      } catch {
        // Ignore corrupted cover image entry
      }
    }

    if (!comicInfoXml && !coverBytes) return null;
    return { comicInfoXml, coverBytes, coverName };
  } catch (err) {
    appendCrashCode('KOMA-3002', `CBZ peek failed (${filePath}): ${err?.message || err}`);
    return null;
  } finally {
    if (fh) {
      await fh.close().catch(() => {});
    }
  }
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

  mainWindow.on('unresponsive', () => {
    appendCrashCode('KOMA-1004', 'BrowserWindow became unresponsive');
    showNativeCrashPopup(
      'KOMA-1004',
      'Koma window stopped responding while processing a large file or folder.',
      { primaryLabel: 'Reload Koma', secondaryLabel: 'Wait', onPrimary: 'reload' }
    );
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    const code =
      details.reason === 'oom'
        ? 'KOMA-1001'
        : details.reason === 'crashed'
        ? 'KOMA-1002'
        : 'KOMA-1003';
    appendCrashCode(code, `render-process-gone: reason=${details.reason} exitCode=${details.exitCode}`);
    if (details.reason === 'clean-exit') return;
    const reasonText =
      details.reason === 'oom'
        ? 'Koma ran out of memory while processing a large file or folder.'
        : `Koma renderer stopped (${details.reason}, exit ${details.exitCode}).`;
    showNativeCrashPopup(code, reasonText, {
      primaryLabel: 'Reload Koma',
      secondaryLabel: 'Close',
      onPrimary: 'reload',
      onSecondary: 'close',
      bypassThrottle: true,
    });
  });

  mainWindow.webContents.once('did-finish-load', () => {
    setBootStep('window:did-finish-load');
    if (!isSafeModeActive) {
      setTimeout(() => {
        if (!isSafeModeActive && mainWindow && !mainWindow.isDestroyed()) {
          setBootStep('sync-folder-watchers');
          syncFolderWatchers();
        }
      }, 2500);
    }
    if (healthyBootTimer) clearTimeout(healthyBootTimer);
    healthyBootTimer = setTimeout(() => {
      clearBootState();
      appendTrace('BOOT', 'startup completed cleanly');
    }, 15000);
  });

  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    setBootStep('window:loadURL:dev');
    mainWindow.loadURL(devUrl);
  } else {
    setBootStep('window:loadURL:app');
    mainWindow.loadURL('app://koma/index.html');
  }
}

let lastCrashPopupAt = 0;
let crashPopupOpen = false;

function getCrashLogPath() {
  const dir = app.getPath('userData');
  return path.join(dir, 'crash.log');
}

const MAX_CRASH_LOG_BYTES = 2 * 1024 * 1024;

function appendTrace(tag, message) {
  try {
    const dir = app.getPath('userData');
    const logPath = getCrashLogPath();
    fs.mkdirSync(dir, { recursive: true });
    try {
      const st = fs.statSync(logPath);
      if (st.size > MAX_CRASH_LOG_BYTES) {
        const buf = fs.readFileSync(logPath);
        const tail = buf.subarray(Math.max(0, buf.length - 256 * 1024));
        fs.writeFileSync(logPath, tail);
      }
    } catch {
      // Log file may not exist yet
    }
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] [${tag}] ${message}\n`);
  } catch {
    // Ignore log write failure
  }
}

function appendCrashCode(code, message) {
  appendTrace(code, message);
}

function readBootState() {
  try {
    const file = path.join(app.getPath('userData'), BOOT_STATE_FILE);
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeBootState(step) {
  try {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, BOOT_STATE_FILE),
      JSON.stringify({
        step,
        startedAt: Date.now(),
        version: app.getVersion(),
        safeMode: isSafeModeActive,
      }),
      'utf8'
    );
  } catch {
    // Ignore non-fatal state write failure
  }
}

function clearBootState() {
  try {
    const file = path.join(app.getPath('userData'), BOOT_STATE_FILE);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    // Ignore cleanup errors
  }
}

function setBootStep(step) {
  lastBootStep = step;
  writeBootState(step);
  appendTrace('STEP', step);
}

function readSafeModePref() {
  try {
    const file = path.join(app.getPath('userData'), SAFE_MODE_FLAG_FILE);
    if (!fs.existsSync(file)) return { disableGpu: false };
    return JSON.parse(fs.readFileSync(file, 'utf8')) || { disableGpu: false };
  } catch {
    return { disableGpu: false };
  }
}

function writeSafeModePref(patch) {
  try {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, SAFE_MODE_FLAG_FILE);
    fs.writeFileSync(file, JSON.stringify({ ...readSafeModePref(), ...patch }), 'utf8');
  } catch {
    // Ignore write failure
  }
}

function showNativeCrashPopup(code, reasonText, options = {}) {
  const now = Date.now();
  if (!options.bypassThrottle && (crashPopupOpen || now - lastCrashPopupAt < 5000)) {
    return;
  }
  if (crashPopupOpen) return;

  const detail =
    `Crash Code: ${code}\n` +
    `Look up ${code} in README.md on GitHub for troubleshooting steps.\n` +
    `Details were saved to crash.log in your Koma data folder.`;

  if (!app.isReady()) {
    try {
      dialog.showErrorBox(`Koma Error (${code})`, `${reasonText}\n\n${detail}`);
    } catch {
      // Ignore dialog errors during early boot
    }
    return;
  }

  lastCrashPopupAt = now;
  crashPopupOpen = true;
  const primaryLabel = options.primaryLabel || 'OK';
  const secondaryLabel = options.secondaryLabel;
  const buttons = secondaryLabel
    ? [primaryLabel, 'Open Log Folder', secondaryLabel]
    : [primaryLabel, 'Open Log Folder'];

  const showPromise =
    mainWindow && !mainWindow.isDestroyed()
      ? dialog.showMessageBox(mainWindow, {
          type: 'warning',
          title: `Koma Crash (${code})`,
          message: `[${code}] ${reasonText}`,
          detail,
          buttons,
          defaultId: 0,
        })
      : dialog.showMessageBox({
          type: 'warning',
          title: `Koma Crash (${code})`,
          message: `[${code}] ${reasonText}`,
          detail,
          buttons,
          defaultId: 0,
        });

  showPromise
    .then((res) => {
      if (res.response === 1) {
        try {
          const dir = app.getPath('userData');
          fs.mkdirSync(dir, { recursive: true });
          void shell.openPath(dir);
        } catch {
          // Ignore open path errors
        }
      } else if (res.response === 0 && options.onPrimary === 'reload') {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.reload();
        }
      } else if (secondaryLabel && res.response === 2 && options.onSecondary === 'close') {
        app.quit();
      }
    })
    .catch(() => {})
    .finally(() => {
      crashPopupOpen = false;
    });
}

app.on('child-process-gone', (_event, details) => {
  appendCrashCode(
    'KOMA-1005',
    `child-process-gone: type=${details.type} reason=${details.reason} exitCode=${details.exitCode}`
  );
  if (details.reason === 'clean-exit') return;
  showNativeCrashPopup(
    'KOMA-1005',
    `A Koma background helper process stopped (${details.type}: ${details.reason}, exit ${details.exitCode}).`,
    { primaryLabel: 'Continue' }
  );
});

process.on('uncaughtException', (err) => {
  appendCrashCode('KOMA-1006', `uncaughtException: ${err?.stack || err}`);
  showNativeCrashPopup(
    'KOMA-1006',
    `An unexpected error occurred in Koma's main process: ${err?.message || err}`,
    { primaryLabel: 'Continue', secondaryLabel: 'Close', onSecondary: 'close', bypassThrottle: true }
  );
});

process.on('unhandledRejection', (reason) => {
  appendCrashCode('KOMA-1007', `unhandledRejection: ${reason}`);
  showNativeCrashPopup(
    'KOMA-1007',
    `An unhandled background error occurred: ${reason instanceof Error ? reason.message : String(reason)}`,
    { primaryLabel: 'Continue' }
  );
});

process.on('warning', (warning) => {
  appendTrace('WARN', `${warning.name}: ${warning.message}`);
});

// Read GPU preference before app is ready so hardware acceleration can be disabled cleanly
try {
  const pref = readSafeModePref();
  disableGpuPref = Boolean(pref.disableGpu) || process.argv.includes('--safe-mode');
  if (disableGpuPref) {
    app.disableHardwareAcceleration();
  }
} catch {
  // Ignore early preference read failures
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  appendTrace('BOOT', 'exiting: another Koma instance holds single-instance lock');
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('before-quit', () => {
    if (healthyBootTimer) clearTimeout(healthyBootTimer);
    stopFolderWatchers();
    clearBootState();
    appendTrace('EXIT', 'before-quit');
  });

  app.on('will-quit', () => {
    clearBootState();
    appendTrace('EXIT', 'will-quit');
  });

  app.on('quit', (_event, exitCode) => {
    appendTrace('EXIT', `quit exitCode=${exitCode}`);
  });

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.koma.reader');
    Menu.setApplicationMenu(null);

    const logPath = getCrashLogPath();
    appendTrace(
      'BOOT',
      `Koma v${app.getVersion()} starting (platform=${process.platform} arch=${process.arch} electron=${process.versions.electron} userData=${app.getPath('userData')})`
    );

    const pref = readSafeModePref();
    const previousBoot = readBootState();
    if (process.argv.includes('--safe-mode') || pref.nextLaunchSafeMode) {
      isSafeModeActive = true;
      if (pref.nextLaunchSafeMode) {
        writeSafeModePref({ nextLaunchSafeMode: false });
      }
    } else if (previousBoot) {
      const prevStep = previousBoot.step || 'unknown';
      appendCrashCode('KOMA-1009', `Previous launch closed unexpectedly at step="${prevStep}"`);
      try {
        const res = await dialog.showMessageBox({
          type: 'warning',
          title: 'Koma Crash Recovery (KOMA-1009)',
          message: '[KOMA-1009] Koma closed unexpectedly on the previous launch.',
          detail:
            `Last step before closing: ${prevStep}\n` +
            `Log file: ${logPath}\n\n` +
            `Start in Safe Mode to pause automatic folder scanning and disable GPU acceleration so Koma stays open.`,
          buttons: ['Start Safe Mode', 'Open Log Folder', 'Continue Normally'],
          defaultId: 0,
        });
        if (res.response === 1) {
          void shell.openPath(app.getPath('userData'));
          isSafeModeActive = true;
        } else if (res.response === 0) {
          isSafeModeActive = true;
          writeSafeModePref({ disableGpu: true, nextLaunchSafeMode: !disableGpuPref });
          if (!disableGpuPref) {
            appendTrace('BOOT', 'relaunching with --safe-mode to disable GPU acceleration');
            clearBootState();
            app.relaunch({ args: [...process.argv.slice(1), '--safe-mode'] });
            app.exit(0);
            return;
          }
        } else {
          writeSafeModePref({ disableGpu: false, nextLaunchSafeMode: false });
        }
      } catch {
        isSafeModeActive = true;
      }
    }

    setBootStep(isSafeModeActive ? 'boot:safe-mode' : 'boot:normal');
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
    appendTrace('EXIT', 'window-all-closed');
    stopFolderWatchers();
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
