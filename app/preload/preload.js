const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('absiKick', {
  // يجلب معلومات البث (العنوان، المدة، الجودات المتاحة)
  info: (url) => ipcRenderer.invoke('kick:info', url),
  // يحمّل جزء من البث ويحوله إلى mp4 ويرجّع الملف
  clip: (opts) => ipcRenderer.invoke('kick:clip', opts),
  cancel: () => ipcRenderer.invoke('kick:cancel'),
  openFolder: () => ipcRenderer.invoke('kick:openFolder'),
  onProgress: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('kick:progress', h);
    return () => ipcRenderer.removeListener('kick:progress', h);
  }
});

// الإعدادات + التحديثات (GitHub)
contextBridge.exposeInMainWorld('absiApp', {
  info: () => ipcRenderer.invoke('app:info'),
  setSettings: (patch) => ipcRenderer.invoke('app:setSettings', patch),
  resetSettings: () => ipcRenderer.invoke('app:resetSettings'),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  runUpdate: () => ipcRenderer.invoke('update:run'),
  onProgress: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('update:progress', h); return () => ipcRenderer.removeListener('update:progress', h); },
  onSettings: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('app:settings', h); return () => ipcRenderer.removeListener('app:settings', h); }
});
