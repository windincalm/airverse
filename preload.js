const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('avStore', {
  get: () => ipcRenderer.invoke('store:get'),
  set: (data) => ipcRenderer.invoke('store:set', data),
  path: () => ipcRenderer.invoke('store:path'),
  saveMedia: (name, buffer) => ipcRenderer.invoke('media:save', { name: name, data: buffer }),
  importMedia: (p) => ipcRenderer.invoke('media:import', p),
  exportFolder: (payload) => ipcRenderer.invoke('export:folder', payload)
});
