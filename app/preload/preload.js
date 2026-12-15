const { contextBridge, ipcRenderer } = require('electron');

// الإعدادات + التحديثات (GitHub)
contextBridge.exposeInMainWorld('absiApp', {
  info: () => ipcRenderer.invoke('app:info'),
  setSettings: (patch) => ipcRenderer.invoke('app:setSettings', patch),
  resetSettings: () => ipcRenderer.invoke('app:resetSettings'),
  songsSearch: (q) => ipcRenderer.invoke('songs:search', q),
  songsFetch: (u) => ipcRenderer.invoke('songs:fetch', u),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  runUpdate: () => ipcRenderer.invoke('update:run'),
  onProgress: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('update:progress', h); return () => ipcRenderer.removeListener('update:progress', h); },
  onSettings: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('app:settings', h); return () => ipcRenderer.removeListener('app:settings', h); }
});
