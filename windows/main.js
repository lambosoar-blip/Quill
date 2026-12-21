// Quill for Windows: the main process. Windows, menus, files, and the AI requests.
'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, shell, net, safeStorage, session, clipboard, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const gemini = require('./gemini');

const APP_NAME = 'Quill';
const OPEN_EXTS = ['docx', 'doc', 'rtf', 'odt', 'txt', 'md', 'markdown', 'html', 'htm'];
const SAVE_FILTERS = [
  { name: 'Word Document (.docx)', extensions: ['docx'] },
  { name: 'Rich Text (.rtf)', extensions: ['rtf'] },
  { name: 'OpenDocument Text (.odt)', extensions: ['odt'] },
  { name: 'Plain Text (.txt)', extensions: ['txt'] },
  { name: 'Markdown (.md)', extensions: ['md'] },
];
const SAVE_EXTS = ['docx', 'rtf', 'odt', 'txt', 'md'];
const PAGE_FORMATS = ['A4', 'A5', 'US Letter', 'US Legal'];
const TESTING = !!process.env.QUILL_TEST;

app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId('app.quill.windows');
if (process.env.QUILL_USER_DATA) app.setPath('userData', process.env.QUILL_USER_DATA);

// ---------------------------------------------------------------- settings

const DEFAULTS = { pageFormat: 'A4', zoom: 1, aiAuto: false, geminiModel: null, spell: true, toolbarAlways: false, key: '' };
let settings = Object.assign({}, DEFAULTS);
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

function loadSettings() {
  try { settings = Object.assign({}, DEFAULTS, JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))); } catch (e) { /* first run */ }
}
function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  } catch (e) { console.error('settings', e); }
}
function getKey() {
  const k = settings.key || '';
  if (!k) return '';
  if (k.startsWith('enc:')) {
    try { return safeStorage.decryptString(Buffer.from(k.slice(4), 'base64')); } catch (e) { return ''; }
  }
  return k.replace(/^plain:/, '');
}
function setKey(key) {
  key = String(key || '').replace(/\s+/g, '');
  if (!key) settings.key = '';
  else if (safeStorage.isEncryptionAvailable()) settings.key = 'enc:' + safeStorage.encryptString(key).toString('base64');
  else settings.key = 'plain:' + key;
  saveSettings();
}
function publicSettings() {
  const s = Object.assign({}, settings);
  delete s.key;
  s.hasKey = !!getKey();
  s.gap = gemini.GAP;
  s.busyWait = gemini.BUSY_WAIT;
  s.autoBatch = gemini.AUTO_BATCH;
  s.fullBatch = gemini.FULL_BATCH;
  return s;
}
function broadcastSettings() {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('settings', publicSettings());
  buildMenu();
}

// ---------------------------------------------------------------- windows

const docs = new Map(); // webContents id -> { win, path, name, dirty, blank, pageFormat, zoom, closing, pending }
let untitled = 0;

function entryFor(sender) { return docs.get(sender.id); }

function updateTitle(e) {
  if (!e || e.win.isDestroyed()) return;
  e.win.setTitle(`${e.dirty ? '*' : ''}${e.name} - ${APP_NAME}`);
}

function createWindow(payload) {
  untitled++;
  const name = untitled === 1 ? 'Untitled' : `Untitled ${untitled}`;
  const prev = BrowserWindow.getFocusedWindow();
  const area = screen.getPrimaryDisplay().workAreaSize;
  const opts = {
    width: Math.min(1060, area.width - 40), height: Math.min(1000, area.height - 40), minWidth: 480, minHeight: 360, show: false,
    title: `${name} - ${APP_NAME}`, backgroundColor: '#dbdbdb',
    icon: path.join(__dirname, 'app', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true,
    },
  };
  if (prev) { const [x, y] = prev.getPosition(); opts.x = x + 28; opts.y = y + 28; }
  const win = new BrowserWindow(opts);
  win.setMenuBarVisibility(true);
  const e = { win, path: null, name, dirty: false, blank: true, pageFormat: settings.pageFormat, zoom: settings.zoom, closing: false, pending: payload || null };
  const id = win.webContents.id;
  docs.set(id, e);
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('focus', buildMenu);
  win.on('page-title-updated', (ev) => { ev.preventDefault(); updateTitle(e); });
  win.on('close', (ev) => {
    if (e.closing || !e.dirty) return;
    ev.preventDefault();
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning', title: APP_NAME, message: `Do you want to save the changes to "${e.name}"?`,
      detail: "Your changes will be lost if you don't save them.",
      buttons: ['Save', "Don't Save", 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
    });
    if (choice === 0) win.webContents.send('command', 'save-then-close');
    else if (choice === 1) { e.closing = true; win.close(); }
    else quitting = false;
  });
  win.on('closed', () => { docs.delete(id); buildMenu(); });
  // links inside documents open in the web browser, never inside Quill
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (ev, url) => {
    ev.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });
  win.webContents.on('context-menu', (ev, params) => contextMenu(win, params));
  return e;
}

function contextMenu(win, params) {
  const wc = win.webContents;
  const items = [];
  if (params.misspelledWord) {
    for (const s of params.dictionarySuggestions.slice(0, 6)) items.push({ label: s, click: () => wc.replaceMisspelling(s) });
    if (!params.dictionarySuggestions.length) items.push({ label: 'No spelling suggestions', enabled: false });
    items.push({ label: 'Add to Dictionary', click: () => wc.session.addWordToSpellCheckerDictionary(params.misspelledWord) });
    items.push({ type: 'separator' });
  }
  if (params.isEditable) {
    items.push({ role: 'cut', label: 'Cut', enabled: params.editFlags.canCut });
    items.push({ role: 'copy', label: 'Copy', enabled: params.editFlags.canCopy });
    items.push({ role: 'paste', label: 'Paste', enabled: params.editFlags.canPaste });
    items.push({ label: 'Paste as Plain Text', enabled: params.editFlags.canPaste, click: () => wc.send('command', 'paste-plain') });
    items.push({ type: 'separator' });
    items.push({ role: 'selectAll', label: 'Select All' });
  } else if (params.selectionText) {
    items.push({ role: 'copy', label: 'Copy' });
  }
  if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
}

// The window to put an opened file in: the current one if it's empty, or a new one.
function targetWindow() {
  const w = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  const e = w && docs.get(w.webContents.id);
  if (e && e.blank && !e.dirty && !e.path && !e.pending) return e;
  return createWindow();
}

function deliver(e, payload) {
  if (e.ready) e.win.webContents.send('load-doc', payload);
  else e.pending = payload;
  e.blank = false;
  if (!e.win.isDestroyed()) { if (e.win.isMinimized()) e.win.restore(); e.win.focus(); }
}

async function openPath(p) {
  p = path.resolve(p);
  for (const e of docs.values()) {
    if (e.path && e.path.toLowerCase() === p.toLowerCase()) { e.win.focus(); return true; }
  }
  const ext = path.extname(p).slice(1).toLowerCase();
  let bytes;
  try { bytes = fs.readFileSync(p); } catch (err) {
    dialog.showMessageBox({ type: 'error', title: APP_NAME, message: "Couldn't open this file", detail: `${p}\n\n${err.message}` });
    return false;
  }
  let payload = { path: p, name: path.basename(p), ext, bytes: new Uint8Array(bytes), dirty: false };
  if (ext === 'doc' && !(bytes[0] === 0x50 && bytes[1] === 0x4b) && !/^\s*\{\\rtf/.test(bytes.slice(0, 20).toString('latin1'))) {
    try {
      const WordExtractor = require('word-extractor');
      const doc = await new WordExtractor().extract(bytes);
      payload = Object.assign(payload, { ext: 'txt', bytes: new Uint8Array(Buffer.from(doc.getBody(), 'utf8')), note: 'doc' });
    } catch (err) {
      dialog.showMessageBox({ type: 'error', title: APP_NAME, message: "Couldn't open this Word file",
        detail: `${path.basename(p)} is an old-style Word document Quill couldn't read. In Word, save it as .docx and open that instead.` });
      return false;
    }
  }
  deliver(targetWindow(), payload);
  app.addRecentDocument(p);
  return true;
}

async function openDialog() {
  const parent = BrowserWindow.getFocusedWindow();
  const res = await dialog.showOpenDialog(parent, {
    title: 'Open', properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Documents', extensions: OPEN_EXTS },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (res.canceled) return;
  for (const p of res.filePaths) await openPath(p);
}

function googleDocId(text) {
  text = String(text || '').trim();
  const m = /\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,})/.exec(text);
  if (m) return m[1];
  if (/^[A-Za-z0-9_-]{20,}$/.test(text)) return text;
  return null;
}

async function openGoogleDoc(link) {
  const id = googleDocId(link);
  if (!id) return { error: 'link' };
  let bytes;
  try {
    const res = await net.fetch(`https://docs.google.com/document/d/${id}/export?format=docx`, { redirect: 'follow' });
    bytes = Buffer.from(await res.arrayBuffer());
  } catch (err) {
    return { error: 'offline' };
  }
  if (bytes.length < 2 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return { error: 'private' };
  deliver(targetWindow(), { path: null, name: 'Google Doc', ext: 'docx', bytes: new Uint8Array(bytes), dirty: true });
  return { ok: true };
}

// ---------------------------------------------------------------- menus

function send(cmd, arg) {
  const w = BrowserWindow.getFocusedWindow();
  if (w) w.webContents.send('command', cmd, arg);
  else if (cmd === 'new') createWindow();
}

function buildMenu() {
  const w = BrowserWindow.getFocusedWindow();
  const e = w && docs.get(w.webContents.id);
  const fmt = e ? e.pageFormat : settings.pageFormat;
  const zoom = Math.round((e ? e.zoom : settings.zoom) * 100);
  // keys the page handles itself: shown in the menu, but not grabbed by it, so they act once
  const pageKeys = new Set(['CmdOrCtrl+B', 'CmdOrCtrl+I', 'CmdOrCtrl+U', 'CmdOrCtrl+L', 'CmdOrCtrl+E', 'CmdOrCtrl+R', 'CmdOrCtrl+J',
    'CmdOrCtrl+]', 'CmdOrCtrl+[', 'CmdOrCtrl+Space', 'CmdOrCtrl+Shift+N', 'CmdOrCtrl+Shift+T', 'CmdOrCtrl+Shift+H',
    'CmdOrCtrl+Shift+V', 'CmdOrCtrl+F', 'CmdOrCtrl+H', 'F3', 'Shift+F3', 'F7', 'F8']);
  const c = (label, cmd, accelerator, extra) => Object.assign({ label, accelerator, click: () => send(cmd) },
    pageKeys.has(accelerator) ? { registerAccelerator: false } : {}, extra || {});
  const template = [
    { label: '&File', submenu: [
      { label: '&New', accelerator: 'CmdOrCtrl+N', click: () => createWindow() },
      { label: '&Open…', accelerator: 'CmdOrCtrl+O', click: () => openDialog() },
      c('Open &Google Doc…', 'google-doc', 'CmdOrCtrl+Shift+O'),
      { type: 'separator' },
      c('&Save', 'save', 'CmdOrCtrl+S'),
      c('Save &As…', 'save-as', 'CmdOrCtrl+Shift+S'),
      { type: 'separator' },
      c('&Print…', 'print', 'CmdOrCtrl+P'),
      { type: 'separator' },
      { label: '&Close', accelerator: 'CmdOrCtrl+W', click: () => { const f = BrowserWindow.getFocusedWindow(); if (f) f.close(); } },
      { label: 'E&xit', click: () => app.quit() },
    ] },
    { label: '&Edit', submenu: [
      { role: 'undo', label: '&Undo', accelerator: 'CmdOrCtrl+Z' },
      { role: 'redo', label: '&Redo', accelerator: 'CmdOrCtrl+Y' },
      { type: 'separator' },
      { role: 'cut', label: 'Cu&t' },
      { role: 'copy', label: '&Copy' },
      { role: 'paste', label: '&Paste' },
      c('Paste as Plain Te&xt', 'paste-plain', 'CmdOrCtrl+Shift+V'),
      { role: 'selectAll', label: 'Select &All' },
      { type: 'separator' },
      c('&Find…', 'find', 'CmdOrCtrl+F'),
      c('R&eplace…', 'replace', 'CmdOrCtrl+H'),
      c('Find &Next', 'find-next', 'F3'),
      c('Find Pre&vious', 'find-prev', 'Shift+F3'),
      { type: 'separator' },
      { label: 'Check &Spelling as You Type', type: 'checkbox', checked: !!settings.spell, click: (mi) => { settings.spell = mi.checked; saveSettings(); broadcastSettings(); } },
      { label: 'AI Pr&oofreader', submenu: [
        { label: 'Check Sentences as I Type', type: 'checkbox', checked: !!settings.aiAuto, click: () => send('ai-toggle') },
        c('Proofread Whole Document', 'ai-all', 'F7'),
        c('Next Suggestion', 'ai-next', 'F8'),
        { type: 'separator' },
        c('Set Up Free AI Key…', 'ai-key'),
      ] },
    ] },
    { label: 'F&ormat', submenu: [
      c('&Normal Text', 'style-normal', 'CmdOrCtrl+Shift+N'),
      c('&Title', 'style-title', 'CmdOrCtrl+Shift+T'),
      c('&Heading', 'style-heading', 'CmdOrCtrl+Shift+H'),
      { type: 'separator' },
      c('&Font…', 'font'),
      c('Text &Color…', 'color'),
      c('Highlight Colo&r…', 'highlight'),
      { type: 'separator' },
      c('&Bold', 'bold', 'CmdOrCtrl+B'),
      c('&Italic', 'italic', 'CmdOrCtrl+I'),
      c('&Underline', 'underline', 'CmdOrCtrl+U'),
      c('&Strikethrough', 'strike'),
      { type: 'separator' },
      c('Bi&gger', 'bigger', 'CmdOrCtrl+]'),
      c('S&maller', 'smaller', 'CmdOrCtrl+['),
      { type: 'separator' },
      c('Align &Left', 'align-left', 'CmdOrCtrl+L'),
      c('C&enter', 'align-center', 'CmdOrCtrl+E'),
      c('Align &Right', 'align-right', 'CmdOrCtrl+R'),
      c('&Justify', 'align-justify', 'CmdOrCtrl+J'),
      { type: 'separator' },
      c('Bulleted List', 'list-ul'),
      c('Numbered List', 'list-ol'),
      { type: 'separator' },
      c('Clear Formatting', 'clear-format', 'CmdOrCtrl+Space'),
    ] },
    { label: '&View', submenu: [
      ...PAGE_FORMATS.map((f) => ({ label: `${f} Page`, type: 'radio', checked: fmt === f, click: () => send('page', f) })),
      { type: 'separator' },
      { label: 'No Page View', type: 'radio', checked: fmt === 'none', click: () => send('page', 'none') },
      { type: 'separator' },
      ...[75, 100, 125, 150, 200].map((p) => ({ label: `Zoom ${p}%`, type: 'radio', checked: zoom === p, click: () => send('zoom', p / 100) })),
      c('Zoom In', 'zoom-in', 'CmdOrCtrl+='),
      c('Zoom Out', 'zoom-out', 'CmdOrCtrl+-'),
      c('Actual Size', 'zoom-reset', 'CmdOrCtrl+0'),
      { type: 'separator' },
      { label: 'Always Show Toolbar', type: 'checkbox', checked: !!settings.toolbarAlways, click: (mi) => { settings.toolbarAlways = mi.checked; saveSettings(); broadcastSettings(); } },
      { role: 'togglefullscreen', label: 'Full Screen', accelerator: 'F11' },
      ...(process.env.QUILL_DEV ? [{ role: 'toggleDevTools' }] : []),
    ] },
    { label: '&Help', submenu: [
      { label: 'Get a Free AI Key (opens Google AI Studio)', click: () => shell.openExternal(gemini.KEY_PAGE) },
      { type: 'separator' },
      { label: 'About Quill', click: () => dialog.showMessageBox(BrowserWindow.getFocusedWindow(), {
        type: 'info', title: 'About Quill', message: `Quill ${app.getVersion()}`,
        detail: 'A simple word processor with an AI proofreader.\nThe proofreader uses Google\'s free Gemini AI with your own key.',
      }) },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------- fonts on this computer

let fontCache = null;
function listFonts() {
  if (fontCache) return fontCache;
  fontCache = new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([]);
    const keys = ['HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts', 'HKCU\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'];
    const names = new Set();
    let left = keys.length;
    for (const k of keys) {
      execFile('reg', ['query', k], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
        if (!err && out) {
          for (const line of out.split(/\r?\n/)) {
            const m = /^\s{4}(.+?)\s{4}REG_\w+\s{4}/.exec(line);
            if (!m) continue;
            let name = m[1].replace(/\s*\((TrueType|OpenType|All res|VGA res|8514\/a res)[^)]*\)\s*$/i, '');
            for (const part of name.split(/\s*&\s*/)) {
              const clean = part.replace(/\s+(Bold Italic|Bold Oblique|Bold|Italic|Oblique|Light Italic|Light|Semibold Italic|Semibold|SemiBold|Black Italic|Black|Medium Italic|Medium|Regular|Condensed|Semilight|SemiLight|Extra ?Light|ExtraBold|Heavy|Thin)$/i, '')
                .replace(/\s+(Bold|Italic|Light|Regular)$/i, '').trim();
              if (clean && !/^@/.test(clean) && clean.length < 48) names.add(clean);
            }
          }
        }
        if (--left === 0) resolve([...names].sort((a, b) => a.localeCompare(b)));
      });
    }
  });
  return fontCache;
}

// ---------------------------------------------------------------- talking to the window

ipcMain.handle('ready', (ev) => {
  const e = entryFor(ev.sender);
  if (!e) return null;
  e.ready = true;
  const pending = e.pending;
  e.pending = null;
  return { settings: publicSettings(), name: e.name, pageFormat: e.pageFormat, zoom: e.zoom, doc: pending, testing: TESTING };
});
ipcMain.handle('fonts', () => listFonts());
ipcMain.handle('set-setting', (ev, k, v) => {
  if (!['aiAuto', 'geminiModel', 'pageFormat', 'zoom', 'spell', 'toolbarAlways'].includes(k)) return;
  settings[k] = v;
  saveSettings();
  broadcastSettings();
});
ipcMain.on('view-state', (ev, st) => {
  const e = entryFor(ev.sender);
  if (!e) return;
  if (st.pageFormat) e.pageFormat = st.pageFormat;
  if (st.zoom) e.zoom = st.zoom;
  buildMenu();
});
ipcMain.on('doc-state', (ev, st) => {
  const e = entryFor(ev.sender);
  if (!e) return;
  if ('dirty' in st) e.dirty = !!st.dirty;
  if ('blank' in st) e.blank = !!st.blank;
  if ('name' in st && st.name) e.name = st.name;
  if ('path' in st) e.path = st.path || null;
  updateTitle(e);
});
ipcMain.handle('choose-save-path', async (ev, { name, ext, dir }) => {
  const e = entryFor(ev.sender);
  ext = SAVE_EXTS.includes(ext) ? ext : 'docx';
  const filters = SAVE_FILTERS.slice().sort((a, b) => (a.extensions[0] === ext ? -1 : b.extensions[0] === ext ? 1 : 0));
  const base = String(name || 'Untitled').replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*]+/g, ' ').trim() || 'Untitled';
  const res = await dialog.showSaveDialog(e && e.win, {
    title: 'Save As', defaultPath: path.join(dir || app.getPath('documents'), `${base}.${ext}`), filters,
  });
  if (res.canceled || !res.filePath) return null;
  let p = res.filePath;
  if (!SAVE_EXTS.includes(path.extname(p).slice(1).toLowerCase())) p += '.' + ext;
  return p;
});
ipcMain.handle('write-file', async (ev, p, bytes) => {
  try {
    const tmp = p + '.quill-saving';
    fs.writeFileSync(tmp, Buffer.from(bytes));
    fs.renameSync(tmp, p);
    app.addRecentDocument(p);
    return { ok: true, name: path.basename(p), path: p, dir: path.dirname(p) };
  } catch (err) {
    try { fs.unlinkSync(p + '.quill-saving'); } catch (e2) { /* nothing to tidy */ }
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('message', (ev, o) => {
  const e = entryFor(ev.sender);
  return dialog.showMessageBox(e && e.win, Object.assign({ title: APP_NAME, noLink: true }, o)).then((r) => r.response);
});
ipcMain.handle('open-key-page', () => shell.openExternal(gemini.KEY_PAGE));
ipcMain.handle('open-link', (ev, url) => { if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url); });
ipcMain.handle('ai-ask', (ev, batch, model) => {
  const key = getKey();
  if (!key) return { status: 'badkey', result: 'No key is set up yet.' };
  if (!Array.isArray(batch) || !batch.length) return { status: 'ok', result: {} };
  return gemini.ask((url, o) => net.fetch(url, o), key, batch.map(String).slice(0, 40), model || null);
});
ipcMain.handle('ai-set-key', (ev, key) => { setKey(key); broadcastSettings(); return !!getKey(); });
ipcMain.handle('ai-get-key', () => getKey());
ipcMain.handle('google-doc', (ev, link) => openGoogleDoc(link));
ipcMain.handle('close-me', (ev) => {
  const e = entryFor(ev.sender);
  if (e) { e.closing = true; e.win.close(); }
});
ipcMain.handle('print', (ev, pageFormat) => new Promise((resolve) => {
  const e = entryFor(ev.sender);
  const size = { A4: 'A4', A5: 'A5', 'US Letter': 'Letter', 'US Legal': 'Legal' }[pageFormat] || 'A4';
  e.win.webContents.print({ silent: false, printBackground: false, pageSize: size }, (ok, why) => resolve({ ok, why }));
}));
ipcMain.handle('open-dialog', () => openDialog());
ipcMain.handle('clipboard-text', () => clipboard.readText());
ipcMain.handle('open-path', (ev, p) => {
  if (typeof p === 'string' && OPEN_EXTS.includes(path.extname(p).slice(1).toLowerCase()) && fs.existsSync(p)) return openPath(p);
  return false;
});
if (TESTING) {
  // used only by the automatic tests
  ipcMain.handle('test-pdf', async (ev, pageFormat) => {
    const e = entryFor(ev.sender);
    const size = { A4: 'A4', A5: 'A5', 'US Letter': 'Letter', 'US Legal': 'Legal' }[pageFormat] || 'A4';
    const buf = await e.win.webContents.printToPDF({ pageSize: size, printBackground: false, preferCSSPageSize: true });
    return new Uint8Array(buf);
  });
  ipcMain.handle('test-open', (ev, p) => openPath(p));
  ipcMain.handle('test-set-key', (ev, k) => { setKey(k); broadcastSettings(); });
}

// ---------------------------------------------------------------- the app

let quitting = false;
app.on('before-quit', () => { quitting = true; });

function filesFrom(argv) {
  return argv.slice(app.isPackaged ? 1 : 2).filter((a) => !a.startsWith('-') && OPEN_EXTS.includes(path.extname(a).slice(1).toLowerCase()) && fs.existsSync(a));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (ev, argv, cwd) => {
    const files = argv.slice(1).filter((a) => !a.startsWith('-')).map((a) => path.resolve(cwd, a))
      .filter((a) => OPEN_EXTS.includes(path.extname(a).slice(1).toLowerCase()) && fs.existsSync(a));
    if (files.length) files.forEach(openPath);
    else createWindow();
  });
  app.whenReady().then(() => {
    loadSettings();
    if (TESTING) settings = Object.assign({}, DEFAULTS, { key: settings.key });
    session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'clipboard-sanitized-write'));
    buildMenu();
    const files = filesFrom(process.argv);
    if (files.length) files.forEach(openPath);
    else createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
