// Developer shell (Electron) used only for the automatic checks on Linux: the same
// window.quill as the Tauri app, so the same page runs in both.
'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const inv = (c, ...a) => ipcRenderer.invoke(c, ...a);

contextBridge.exposeInMainWorld('quill', {
  shell: 'electron',
  ready: () => inv('ready'),
  fonts: () => inv('fonts'),
  setSetting: (k, v) => inv('set-setting', k, v),
  viewState: (st) => inv('view-state', st),
  docState: (st) => inv('doc-state', st),
  chooseSavePath: (o) => inv('choose-save-path', o),
  writeFile: (p, bytes) => inv('write-file', p, bytes),
  readFile: (p) => inv('read-file', p),
  takeBytes: () => inv('take-bytes'),
  openDialog: () => inv('open-dialog'),
  openPath: (p) => inv('open-path', p),
  newWindow: () => inv('new-window'),
  googleDoc: (link) => inv('google-doc', link),
  requestClose: () => inv('request-close'),
  closeNow: () => inv('close-now'),
  openLink: (url) => inv('open-link', url),
  openKeyPage: () => inv('open-link', 'https://aistudio.google.com/apikey'),
  clipboardText: () => inv('clipboard-text'),
  getKey: () => inv('get-key'),
  setKey: (k) => inv('set-key', k),
  httpPost: (url, headers, body) => inv('http-post', url, headers, body),
  gectorUrls: () => inv('gector-urls'),
  on: (channel, fn) => {
    if (!['command', 'load-doc', 'settings'].includes(channel)) return;
    ipcRenderer.on(channel, (ev, ...args) => fn(...args));
  },
  onDrop: (fn) => {
    window.addEventListener('drop', (e) => {
      const files = [...((e.dataTransfer && e.dataTransfer.files) || [])];
      if (!files.length) return;
      e.preventDefault();
      fn(files.map((f) => webUtils.getPathForFile(f)).filter(Boolean), { x: e.clientX, y: e.clientY });
    }, true);
  },
});
