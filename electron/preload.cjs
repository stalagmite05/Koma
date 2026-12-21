const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('komaDesktop', {
  isDesktopApp: true,
  platform: process.platform,
});
