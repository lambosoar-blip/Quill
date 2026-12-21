// The small, safe bridge between Quill's window and the main process.
'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('quill', {
  ready: () => ipcRenderer.invoke('ready'),
  fonts: () => ipcRenderer.invoke('fonts'),
  setSetting: (k, v) => ipcRenderer.invoke('set-setting', k, v),
  viewState: (st) => ipcRenderer.send('view-state', st),
  docState: (st) => ipcRenderer.send('doc-state', st),
  chooseSavePath: (o) => ipcRenderer.invoke('choose-save-path', o),
  writeFile: (p, bytes) => ipcRenderer.invoke('write-file', p, bytes),
  message: (o) => ipcRenderer.invoke('message', o),
  openKeyPage: () => ipcRenderer.invoke('open-key-page'),
  openLink: (url) => ipcRenderer.invoke('open-link', url),
  aiAsk: (batch, model) => ipcRenderer.invoke('ai-ask', batch, model),
  aiSetKey: (key) => ipcRenderer.invoke('ai-set-key', key),
  aiGetKey: () => ipcRenderer.invoke('ai-get-key'),
  googleDoc: (link) => ipcRenderer.invoke('google-doc', link),
  closeMe: () => ipcRenderer.invoke('close-me'),
  print: (fmt) => ipcRenderer.invoke('print', fmt),
  openDialog: () => ipcRenderer.invoke('open-dialog'),
  clipboardText: () => ipcRenderer.invoke('clipboard-text'),
  openPath: (p) => ipcRenderer.invoke('open-path', p),
  pathForFile: (f) => { try { return webUtils.getPathForFile(f); } catch (e) { return ''; } },
  testPdf: (fmt) => ipcRenderer.invoke('test-pdf', fmt),
  testOpen: (p) => ipcRenderer.invoke('test-open', p),
  testSetKey: (k) => ipcRenderer.invoke('test-set-key', k),
  on: (channel, fn) => {
    if (!['command', 'load-doc', 'settings'].includes(channel)) return;
    ipcRenderer.on(channel, (ev, ...args) => fn(...args));
  },
});
