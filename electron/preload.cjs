const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('komaDesktop', {
  isDesktopApp: true,
  platform: process.platform,
  getAppVersion: () => ipcRenderer.invoke('koma:get-version'),
  getStoragePath: () => ipcRenderer.invoke('koma:get-storage-path'),
  openStorageFolder: () => ipcRenderer.invoke('koma:open-storage-folder'),
  openFolderPath: (folderPath) => ipcRenderer.invoke('koma:open-folder-path', folderPath),
  checkForAppUpdates: () => ipcRenderer.invoke('koma:check-updates'),
  installAppUpdate: () => ipcRenderer.invoke('koma:install-update'),
  onAppUpdateStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('koma:update-status', listener);
    return () => ipcRenderer.removeListener('koma:update-status', listener);
  },
  getWatchFolders: () => ipcRenderer.invoke('koma:get-watch-folders'),
  addWatchFolder: () => ipcRenderer.invoke('koma:add-watch-folder'),
  removeWatchFolder: (folderPath) => ipcRenderer.invoke('koma:remove-watch-folder', folderPath),
  scanWatchFolders: () => ipcRenderer.invoke('koma:scan-watch-folders'),
  statWatchFile: (filePath) => ipcRenderer.invoke('koma:stat-watch-file', filePath),
  readWatchFileRange: (filePath, offset, length) =>
    ipcRenderer.invoke('koma:read-watch-file-range', filePath, offset, length),
  peekWatchCbz: (filePath) => ipcRenderer.invoke('koma:peek-watch-cbz', filePath),
  readWatchFile: (filePath) => ipcRenderer.invoke('koma:read-watch-file', filePath),
  logCrashCode: (code, detail) => ipcRenderer.invoke('koma:log-crash-code', code, detail),
  setBootStep: (step) => ipcRenderer.invoke('koma:set-boot-step', step),
  getSafeMode: () => ipcRenderer.invoke('koma:get-safe-mode'),
  onWatchFolderChanged: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('koma:watch-folder-changed', listener);
    return () => ipcRenderer.removeListener('koma:watch-folder-changed', listener);
  },
});
