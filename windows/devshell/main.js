// Developer shell (Electron) for Quill's page, used for the automatic checks on Linux.
// The real Windows app is the Tauri one in ../src-tauri; this mirrors its commands.
'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, shell, net, safeStorage, session, clipboard, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const KEY_PAGE = 'https://aistudio.google.com/apikey';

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

const DEFAULTS = { pageFormat: 'A4', zoom: 1, aiAuto: true, styleOn: false, geminiModel: null, spell: true, toolbarAlways: false, key: '' };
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
function getKey() { return String(settings.key || ''); }
function setKey(key) { settings.key = String(key || '').replace(/\s+/g, ''); saveSettings(); }
function publicSettings() {
  const s = Object.assign({}, settings);
  delete s.key;
  s.hasKey = !!getKey();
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
    icon: path.join(__dirname, '..', 'app', 'icon.png'),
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
  win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('focus', buildMenu);
  win.on('page-title-updated', (ev) => { ev.preventDefault(); updateTitle(e); });
  win.on('close', (ev) => {
    if (e.closing || !e.dirty) return;
    ev.preventDefault();
    win.webContents.send('command', 'close-request');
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
  if (!fs.existsSync(p)) return false;
  const ext = path.extname(p).slice(1).toLowerCase();
  deliver(targetWindow(), { path: p, name: path.basename(p), ext, dirty: false, google: false });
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
  if (!id) return 'link';
  let bytes;
  try {
    const res = await net.fetch(`https://docs.google.com/document/d/${id}/export?format=docx`, { redirect: 'follow' });
    bytes = Buffer.from(await res.arrayBuffer());
  } catch (err) {
    return 'offline';
  }
  if (bytes.length < 2 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return 'private';
  deliver(targetWindow(), { path: null, name: 'Google Doc', ext: 'docx', bytes: new Uint8Array(bytes), dirty: true, google: true });
  return 'ok';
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
  const c = (label, cmd, accelerator, extra) => Object.assign({ label, accelerator, click: () => send(cmd), registerAccelerator: false }, extra || {});
  const template = [
    { label: '&File', submenu: [
      c('&New', 'new', 'CmdOrCtrl+N'),
      c('&Open…', 'open', 'CmdOrCtrl+O'),
      c('Open &Google Doc…', 'google-doc', 'CmdOrCtrl+Shift+O'),
      { type: 'separator' },
      c('&Save', 'save', 'CmdOrCtrl+S'),
      c('Save &As…', 'save-as', 'CmdOrCtrl+Shift+S'),
      { type: 'separator' },
      c('&Print…', 'print', 'CmdOrCtrl+P'),
      { type: 'separator' },
      c('&Close', 'close', 'CmdOrCtrl+W'),
      { label: 'E&xit', click: () => app.quit() },
    ] },
    { label: '&Edit', submenu: [
      { role: 'undo', label: '&Undo', accelerator: 'CmdOrCtrl+Z', registerAccelerator: false },
      { role: 'redo', label: '&Redo', accelerator: 'CmdOrCtrl+Y', registerAccelerator: false },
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
        { label: 'Suggest Smoother Sentences (free Gemini key)', type: 'checkbox', checked: !!settings.styleOn, click: () => send('ai-style') },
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
      { label: 'Get a Free AI Key (opens Google AI Studio)', click: () => shell.openExternal(KEY_PAGE) },
      { type: 'separator' },
      c('About Quill', 'about'),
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
  return { settings: publicSettings(), name: e.name, pageFormat: e.pageFormat, zoom: e.zoom, doc: pending, testing: TESTING,
    geminiUrl: process.env.QUILL_GEMINI_URL || null };
});
ipcMain.handle('fonts', () => listFonts());
ipcMain.handle('set-setting', (ev, k, v) => {
  if (!['aiAuto', 'styleOn', 'geminiModel', 'pageFormat', 'zoom', 'spell', 'toolbarAlways'].includes(k)) return;
  settings[k] = v;
  saveSettings();
  broadcastSettings();
});
ipcMain.handle('view-state', (ev, st) => {
  const e = entryFor(ev.sender);
  if (!e) return;
  if (st.pageFormat) e.pageFormat = st.pageFormat;
  if (st.zoom) e.zoom = st.zoom;
  buildMenu();
});
ipcMain.handle('doc-state', (ev, st) => {
  const e = entryFor(ev.sender);
  if (!e) return;
  e.dirty = !!st.dirty;
  e.blank = !!st.blank;
  if (st.name) e.name = st.name;
  e.path = st.path || null;
  updateTitle(e);
});
ipcMain.handle('choose-save-path', async (ev, { name, ext, dir }) => {
  const e = entryFor(ev.sender);
  ext = SAVE_EXTS.includes(ext) ? ext : 'docx';
  const filters = SAVE_FILTERS.slice().sort((a, b) => (a.extensions[0] === ext ? -1 : b.extensions[0] === ext ? 1 : 0));
  const base = String(name || 'Untitled').replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*]+/g, ' ').trim() || 'Untitled';
  const res = await dialog.showSaveDialog(e && e.win, { title: 'Save As', defaultPath: path.join(dir || app.getPath('documents'), `${base}.${ext}`), filters });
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
    return { ok: true, name: path.basename(p), path: p, dir: path.dirname(p) };
  } catch (err) {
    try { fs.unlinkSync(p + '.quill-saving'); } catch (e2) { /* nothing to tidy */ }
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('read-file', (ev, p) => new Uint8Array(fs.readFileSync(p)));
ipcMain.handle('take-bytes', () => new Uint8Array());
ipcMain.handle('open-link', (ev, url) => { if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url); });
ipcMain.handle('get-key', () => getKey());
ipcMain.handle('set-key', (ev, key) => { setKey(key); broadcastSettings(); return !!getKey(); });
ipcMain.handle('google-doc', (ev, link) => openGoogleDoc(link));
ipcMain.handle('request-close', (ev) => { const e = entryFor(ev.sender); if (e) e.win.close(); });
ipcMain.handle('close-now', (ev) => { const e = entryFor(ev.sender); if (e) { e.closing = true; e.win.close(); } });
ipcMain.handle('new-window', () => { createWindow(); });
ipcMain.handle('open-dialog', () => openDialog());
ipcMain.handle('clipboard-text', () => clipboard.readText());
ipcMain.handle('open-path', (ev, p) => (typeof p === 'string' && OPEN_EXTS.includes(path.extname(p).slice(1).toLowerCase()) ? openPath(p) : false));
ipcMain.handle('http-post', async (ev, url, headers, body) => {
  const test = process.env.QUILL_GEMINI_URL ? process.env.QUILL_GEMINI_URL.split('%s')[0] : null;
  if (!url.startsWith('https://generativelanguage.googleapis.com/') && !(test && url.startsWith(test))) return { status: 0, text: "This address isn't allowed." };
  try {
    const res = await net.fetch(url, { method: 'POST', headers, body });
    return { status: res.status, text: await res.text() };
  } catch (err) { return { status: 0, text: String(err.message || err) }; }
});
ipcMain.handle('gector-urls', () => {
  const dir = process.env.QUILL_GECTOR_DIR;
  if (!dir || !fs.existsSync(path.join(dir, 'gector.onnx'))) return null;
  const u = (n) => require('url').pathToFileURL(path.join(dir, n)).href;
  return { meta: u('meta.json'), labels: u('labels.json'), verbs: u('verbs.json'), vocab: u('vocab.json'), merges: u('merges.txt'), model: u('gector.onnx') };
});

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
