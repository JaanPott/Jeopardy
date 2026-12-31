const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('kv', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (data) => ipcRenderer.invoke('data:save', data),
  saveSync: (data) => ipcRenderer.sendSync('data:save-sync', data),
  exportBoard: (board, mediaFiles) => ipcRenderer.invoke('data:export', board, mediaFiles),
  importBoard: () => ipcRenderer.invoke('data:import'),
  mediaBase: () => ipcRenderer.invoke('media:base'),
  pickMedia: () => ipcRenderer.invoke('media:pick'),
  // Drag & drop: resolve the dropped File to a path, then copy it into the media folder.
  addMediaFile: (file) => ipcRenderer.invoke('media:add-path', webUtils.getPathForFile(file)),
  mediaGC: (keep) => ipcRenderer.invoke('media:gc', keep),
  youtubeInfo: (videoId) => ipcRenderer.invoke('youtube:info', videoId),
  buzzer: {
    start: (opts) => ipcRenderer.invoke('buzzer:start', opts),
    stop: () => ipcRenderer.invoke('buzzer:stop'),
    reset: () => ipcRenderer.invoke('buzzer:reset'),
    setTeams: (teams) => ipcRenderer.invoke('buzzer:teams', teams),
    onState: (cb) => ipcRenderer.on('buzzer:state', (_e, state) => cb(state))
  },
  toggleFullscreen: () => ipcRenderer.invoke('window:fullscreen'),
  onFullscreen: (cb) => ipcRenderer.on('window:fullscreen-changed', (_e, on) => cb(on))
});
