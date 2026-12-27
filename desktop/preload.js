// NEM Logger - Copyright (C) 2026 Nemury Valladares, W4NEM
// Free software under the GNU GPL v3 or later; see LICENSE. No warranty.
// Gives the logger page a small, safe bridge to the desktop program.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  version: () => ipcRenderer.invoke('app:version'),
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (cfg) => ipcRenderer.invoke('config:set', cfg),
  setScale: (s) => ipcRenderer.invoke('ui:scale', s),
  onScaleStep: (fn) => ipcRenderer.on('ui:step', (e, d) => fn(d)),
  onFeedback: (fn) => ipcRenderer.on('app:feedback', () => fn()),
  onSettings: (fn) => ipcRenderer.on('app:settings', () => fn()),
  onSerialPorts: (fn) => ipcRenderer.on('serial:ports', (e, list) => fn(list)),
  pickSerial: (id) => ipcRenderer.invoke('serial:pick', id || ''),
});
