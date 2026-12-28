const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('fntune', {
  getBootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  saveState: (patch) => ipcRenderer.invoke('state:save', patch),

  previewProfile: (id) => ipcRenderer.invoke('rust:preview-profile', id),
  previewBuild: (id) => ipcRenderer.invoke('rust:preview-build', id),
  previewSettings: (changes) => ipcRenderer.invoke('rust:preview-settings', changes),
  previewImport: (text) => ipcRenderer.invoke('rust:preview-import', text),
  applyProfile: (id) => ipcRenderer.invoke('rust:apply-profile', id),
  applyBuild: (id) => ipcRenderer.invoke('rust:apply-build', id),
  applySettings: (input) => ipcRenderer.invoke('rust:apply-settings', input),
  importCfg: (text) => ipcRenderer.invoke('rust:import-cfg', text),
  rollback: (target) => ipcRenderer.invoke('rust:rollback', target),
  applyTweaks: (ids, source) => ipcRenderer.invoke('win:apply-tweaks', ids, source),
  labStart: (aId, bId) => ipcRenderer.invoke('lab:start', { aId, bId }),
  labApply: (id) => ipcRenderer.invoke('lab:apply', id),
  labRecord: (id, input) => ipcRenderer.invoke('lab:record', id, input),
  labKeep: (id, which) => ipcRenderer.invoke('lab:keep', id, which),
  labCancel: (id) => ipcRenderer.invoke('lab:cancel', id),
  watchStatus: () => ipcRenderer.invoke('watch:status'),
  watchFix: () => ipcRenderer.invoke('watch:fix'),
  backupNow: () => ipcRenderer.invoke('rust:backup'),
  listBackups: () => ipcRenderer.invoke('rust:list-backups'),
  openCfgFolder: () => ipcRenderer.invoke('rust:open-cfg'),
  openExternal: (url) => ipcRenderer.invoke('open:external', url),

  updaterStatus: () => ipcRenderer.invoke('updater:status'),
  updaterCheck: () => ipcRenderer.invoke('updater:check'),
  updaterInstall: () => ipcRenderer.invoke('updater:install'),
  onUpdaterStatus: (callback) => subscribe('updater:status', callback),

  windowAction: (action) => ipcRenderer.send('window:action', action),
  onAppRefresh: (callback) => subscribe('app:refresh', callback),
  onAppEvent: (callback) => subscribe('app:event', callback),
});
