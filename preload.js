const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kv', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (data) => ipcRenderer.invoke('data:save', data),
  exportBoard: (board) => ipcRenderer.invoke('data:export', board),
  importBoard: () => ipcRenderer.invoke('data:import'),
  saveSync: (data) => ipcRenderer.sendSync('data:save-sync', data),
  toggleFullscreen: () => ipcRenderer.invoke('window:fullscreen'),
  onFullscreen: (cb) => ipcRenderer.on('window:fullscreen-changed', (_e, on) => cb(on))
});
