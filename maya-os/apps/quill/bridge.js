// window.quill on Maya OS. On Windows this is ../../windows/src/bridge-tauri.js; the page itself (windows/src/index.js)
// is the same. Each open text has a page of Quill to itself; which are open is kept in ../../shell/quill.js, which gives this page its `tab`.
// Files and the internet go through Maya's page (OS in host.js).
(function () {
'use strict';
var OS = window.parent.OS, tab = window.frameElement.tab, hears = {}, next = null, state = { blank: true, name: 'Untitled' }, stamp = 0, kept = 0;
var $ = function (id) { return document.getElementById(id); };
function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
function json(name) { try { return JSON.parse(OS.ask('read', [name])) || {}; } catch (e) { return {}; } }
function toBytes(b64) { var s = atob(b64 || ''), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
function toText(bytes) { var s = ''; for (var i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768)); return btoa(s); }
var DEFAULTS = { pageFormat: 'A4', zoom: 1, aiAuto: true, styleOn: false, geminiModel: null, spell: true, toolbarAlways: true };
var settings = Object.assign({}, DEFAULTS, json('quill.json'));
function key() { return json('settings.json').key || ''; }   // Maya's own Gemini key; used only for "smoother sentences"
function open() { return Object.assign({}, settings, { hasKey: !!key(), aiAuto: settings.styleOn }); }
function run(cmd, arg) { if (hears.command) hears.command(cmd, arg); }
function load(doc, from) { stamp++; google = from || null; hears['load-doc'](doc); }
function blank() { load({ path: null, name: 'Untitled', ext: 'txt', bytes: new Uint8Array(), dirty: false }); }
// Asks about unsaved writing first, then goes on.
function after(act) { if (!state.dirty) return act(); next = act; run('close-request'); }
function openPath(path, here) { if (path !== state.path && (state.path || state.dirty || $('editor').innerText.trim())) { if (here) own(); return tab.open(path); } after(function () { if (here) own(); var d = found(path); load(d, d.from); }); }   // a text beside this one, unless this page is empty
function own() { OS.panes.way('quill', null); }   // opened or begun in Quill itself, so closing it doesn't lead back to Documents
// What a file is for the page. A Word copy of a Google document that nobody has saved yet has no place of its own: the first Save asks
// for one, so that its owner knows where it is.
function found(path) {
  var g = OS.ask('origin', [path]), d = { path: path, name: path.split('/').pop(), ext: (/\.([^.]+)$/.exec(path) || ['', 'txt'])[1].toLowerCase(), dirty: false, from: null };
  if (g) { d.from = { name: g.name, link: g.link, old: g.fresh ? path : '' }; if (g.fresh) { var b = OS.ask('bytes', [path]); if (b != null) { d.path = null; d.bytes = toBytes(b); d.name = g.name || d.name; } } }
  return d;
}

// ---- where a text came from: one line above it, as long as it is a copy of a Google document
var google = null, line = el('div'), lineWords = el('span', '', 'Word copy of your Google Doc. The original doesn\u2019t change.'), lineOpen = el('button', '', 'Open the original'), lineSend = el('button', '', 'Send to Google Drive');
line.id = 'os-google'; line.hidden = true; [lineWords, lineOpen, lineSend].forEach(function (x) { line.appendChild(x); }); $('toolbar').insertAdjacentElement('afterend', line);
var wait = el('div'); wait.id = 'os-wait'; wait.hidden = true; line.insertAdjacentElement('afterend', wait);
function drawLine() { line.hidden = !google; lineOpen.hidden = !google || !google.link; }
lineOpen.onclick = function () { if (google && google.link) OS.post('web', [google.link]); };
lineSend.onclick = function () {   // always a new document there, never the old one
  Promise.resolve(state.dirty || !state.path ? window.quillTest.command('save') : 0).then(function () {
    if (state.dirty || !state.path) return; var path = state.path; lineSend.disabled = true; lineSend.textContent = 'Sending\u2026';
    OS.hand('driveSend', { paths: [path], doc: true }, function (r) { lineSend.disabled = false; lineSend.textContent = 'Send to Google Drive'; if (r && r.link) say('It is in your Drive now, as a new Google Doc in \u201cFrom Maya\u201d.', 'Open it', function () { OS.post('web', [r.link]); }); else say(r && (r.words || r) || 'That did not work.'); });
  });
};

// ---- the texts that were open last: paths only, the newest first (hands.py keeps them right when a file moves)
function recent() { var l = json('quill-recent.json'); return (Array.isArray(l) ? l : []).filter(function (p) { return !/^Bin\//.test(p) && OS.ask('exists', [p]); }).slice(0, 10); }
function remember(path) { if (!path || remember.last === path) return; remember.last = path; OS.ask('write', ['quill-recent.json', JSON.stringify([path].concat(recent().filter(function (p) { return p !== path; })).slice(0, 10))]); }

// ---- choosing a file, in Quill's own small window
function box(title, build) {
  return new Promise(function (done) {
    var back = $('modalBack'), m = $('modal'), row = el('div', 'buttons'); m.innerHTML = ''; m.appendChild(el('h2', '', title));
    function end(v) { document.removeEventListener('keydown', keys, true); back.hidden = true; $('editor').focus(); done(v); }
    function keys(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(null); } }
    document.addEventListener('keydown', keys, true);
    var cancel = el('button', '', 'Cancel'); cancel.onclick = function () { end(null); }; row.appendChild(cancel);
    build(m, row, end); m.appendChild(row); back.hidden = false;
    var f = m.querySelector('input,.pick button'); if (f) { f.focus(); if (f.select) f.select(); }
  });
}
function places(m, start, wanted, chosen) {   // folders one can walk through; files only when they are wanted
  var where = el('div', 'where'), pick = el('div', 'pick'); m.appendChild(where); m.appendChild(pick);
  var turn = 0;
  if (wanted) {   // a search by name through every folder, only for what can be opened here
    var seek = el('input'); seek.type = 'text'; seek.placeholder = 'Find a text by its name'; seek.spellcheck = false; m.insertBefore(seek, where);
    seek.oninput = function () { clearTimeout(seek.wait); seek.wait = setTimeout(look, 160); };
    seek.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); var b = pick.querySelector('.doc'); if (b && seek.value.trim()) b.click(); } else if (e.key === 'ArrowDown') { e.preventDefault(); var f = pick.querySelector('button'); if (f) f.focus(); } };
  }
  function look() {
    var w = seek.value.trim(), mine = ++turn; if (!w) return go(start);
    OS.hand('seek', { words: w }, function (r) {
      if (mine !== turn) return; var l = (r && r.list || []).filter(function (f) { return f.kind !== 'folder' && wanted.test(f.name) && !/^(Maya|Bin)\//.test(f.path); }).slice(0, 60); where.textContent = 'In all your folders'; pick.textContent = '';
      l.forEach(function (f) { line(f.name, function () { wanted.act(f.path); }, 'doc').appendChild(el('span', '', inside(f.path))); }); if (!l.length) pick.appendChild(el('p', 'small', 'No text has a name like that.'));
    });
  }
  function go(path) {
    turn++; var r = OS.ask('list', [path]); where.textContent = r.path ? 'My files / ' + r.path.split('/').join(' / ') : 'My files'; pick.textContent = ''; chosen(r.path);
    if (r.path) line('\u2190  Back', function () { go(r.path.split('/').slice(0, -1).join('/')); });
    r.files.forEach(function (f) {
      if (f.kind === 'folder') line('\u25B8  ' + f.name, function () { go(f.path); });
      else if (wanted && wanted.test(f.name)) line(f.name, function () { wanted.act(f.path); }, 'doc');
    });
    if (!pick.childNodes.length) pick.appendChild(el('p', 'small', 'Nothing here.'));
  }
  function line(text, act, cls) { var b = el('button', cls || '', text); b.onclick = act; pick.appendChild(b); return b; }
  go(start);
}
function inside(path) { return path.split('/').slice(0, -1).join(' / ') || 'My files'; }   // the folder, in words
var KINDS = [['docx', 'Word document'], ['odt', 'OpenDocument'], ['rtf', 'Rich text'], ['txt', 'Plain text, without looks'], ['md', 'Markdown']];

window.quill = {
  shell: 'maya-os',
  ready: function () {
    var doc = null, w = tab.begin() || {}, r = w.kept;
    if (r) { google = r.from || null; doc = { path: r.path || null, name: r.name, ext: 'docx', bytes: toBytes(w.data), dirty: true }; kept = 1; setTimeout(function () { say('This writing is not saved yet.'); }, 600); }
    else if (w.path) { doc = found(w.path); google = doc.from; }
    if (w.at) [0, 250, 900].forEach(function (ms) { (function go() { if (window.quillReady) setTimeout(function () { if (!typed) $('scroller').scrollTop = w.at; }, ms); else setTimeout(go, 60); })(); });   // where it was
    return Promise.resolve({ settings: open(), name: 'Untitled', pageFormat: settings.pageFormat, zoom: settings.zoom, doc: doc, geminiUrl: null });
  },
  fonts: function () { return Promise.resolve(OS.ask('fonts')); },
  setSetting: function (k, v) { settings[k] = v; OS.ask('write', ['quill.json', JSON.stringify(settings)]); if (hears.settings) hears.settings(open()); return Promise.resolve(); },
  viewState: function () { return Promise.resolve(); },
  docState: function (s) { state = s; $('os-name').textContent = (s.name || 'Untitled') + (s.dirty ? ' \u2022 not saved yet' : ''); drawLine(); if (s.path) remember(s.path); else remember.last = ''; if (!s.dirty) forget(); tab.now(s); return Promise.resolve(); },
  chooseSavePath: function (o) {
    if (given) { var to = given; given = ''; if (tab.other(to)) { twice = true; return Promise.resolve(null); } return Promise.resolve(to); }
    var folder = 'Documents', name = String(o.name || 'Untitled').replace(/\.(docx|odt|rtf|txt|md|doc|html?)$/i, ''), dir = o.dir || 'Documents';
    return box('Save as', function (m, row, end) {
      var i = el('input'); i.type = 'text'; i.value = name === 'Untitled' ? '' : name; i.placeholder = 'Name of the text'; i.spellcheck = false; m.appendChild(i);
      var kind = el('select'); KINDS.forEach(function (k) { var x = el('option', '', k[1]); x.value = k[0]; kind.appendChild(x); }); kind.value = KINDS.some(function (k) { return k[0] === o.ext; }) ? o.ext : 'docx'; m.appendChild(kind);
      places(m, dir, null, function (p) { folder = p; });
      var word = el('p', 'small'), b = el('button', 'primary', 'Save'), sure = ''; m.appendChild(word);
      function go() {
        var n = i.value.replace(/[\/\\\0]+/g, ' ').replace(/^\.+/, '').trim(); if (!n) { word.textContent = 'Give it a name first.'; i.focus(); return; }
        var p = (folder ? folder + '/' : '') + n + '.' + kind.value;
        if (tab.other(p)) { word.textContent = 'That text is open beside this one. Give this one another name, or close that one first.'; return; }
        if (sure !== p && OS.ask('exists', [p])) { sure = p; word.textContent = 'There is a file with that name. Press Save again to replace it.'; return; }
        end(p);
      }
      b.onclick = go; i.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } }; row.appendChild(b);
    });
  },
  writeFile: function (path, data) {
    var r = OS.ask('saveBytes', [path, toText(new Uint8Array(data))]); if (!r || !r.ok) return Promise.resolve(r); OS.ask('written', [path]); if (OS.step) OS.step.wrote();
    if (google && google.old) { OS.ask('keptAs', [google.old, path]); google.old = ''; }
    say('Saved in ' + inside(path) + '.', 'Show', function () { OS.reveal(path); }); return Promise.resolve(r);
  },
  readFile: function (path) { var b = OS.ask('bytes', [path]); return b == null ? Promise.reject(new Error('The file could not be read.')) : Promise.resolve(toBytes(b)); },
  takeBytes: function () { return Promise.resolve(new Uint8Array()); },
  openDialog: function () {
    return box('Open', function (m, row, end) { var want = /\.(docx|doc|rtf|odt|txt|md|markdown|html?)$/i; want.act = function (p) { end(p); }; places(m, 'Documents', want, function () {}); }).then(function (p) { if (p) openPath(p, true); });
  },
  openPath: function (p) { openPath(p, true); return Promise.resolve(); },
  newWindow: function () { own(); tab.fresh(function () {}); return Promise.resolve(); },
  googleDoc: function (link) {
    var m = /\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,})/.exec(link) || /^([A-Za-z0-9_-]{20,})$/.exec(String(link).trim());
    if (!m) return Promise.resolve({ error: 'link' });
    return answer('googleDoc', [m[1]]).then(function (r) { if (r.error) return r; own(); tab.fresh(function (q) { q.load({ path: null, name: 'Google Doc', ext: 'docx', bytes: toBytes(r.data), dirty: true }, { name: '', old: '', link: 'https://docs.google.com/document/d/' + m[1] + '/edit' }); }); return {}; });
  },
  requestClose: function () { window.QuillOS.close(); return Promise.resolve(); },
  closeNow: function () { var act = next; next = null; state.dirty = false; if (act) act(); return Promise.resolve(); },
  openLink: function (url) { OS.post('web', [url]); return Promise.resolve(); },
  openKeyPage: function () { OS.post('web', ['https://aistudio.google.com/apikey']); return Promise.resolve(); },
  clipboardText: function () { return Promise.resolve(OS.ask('clipboard') || ''); },
  getKey: function () { return Promise.resolve(key()); },
  setKey: function () { return Promise.resolve(!!key()); },   // the key belongs to Maya: her Settings change it
  httpPost: function (url, headers, body) { return answer('gemini', [url, JSON.stringify(headers || {}), body]); },
  gectorUrls: function () { return Promise.resolve(null); },   // its engine needs a newer processor than a Core 2 Duo
  on: function (name, f) { hears[name] = f; },
  onDrop: function () {}
};
var waiting = {}, count = 0, given = '', twice = false, paper = null;
function answer(name, args) { return new Promise(function (done) { var n = (tab.k || 'q') + (++count); waiting[n] = done; OS.post(name, [n].concat(args)); }); }   // the key of the tab, because every page hears the answers
function say(text, label, act) {
  var t = $('toast'); t.textContent = text; t.hidden = false; if (label) { var b = el('button', '', label); b.onmousedown = function (e) { e.preventDefault(); }; b.onclick = function () { t.hidden = true; act(); }; t.appendChild(b); }
  clearTimeout(say.t); say.t = setTimeout(function () { t.hidden = true; }, label ? 9000 : 4200);
}

// ---- unsaved writing is kept aside every few seconds, and comes back after a power cut
function forget() { if (kept) { kept = 0; tab.forget(); } }
function keepAside() {
  var t = window.quillTest; if (!t || !state.dirty) return Promise.resolve();
  var at = stamp, blocks = t.currentBlocks();
  return Promise.resolve(window.quillTestWrite('docx', blocks)).then(function (b) {
    if (at !== stamp || !state.dirty) return;
    tab.keep({ name: state.name || 'Untitled', path: state.path, from: google }, toText(new Uint8Array(b))); kept = 1;
  });
}
var changed = false, typed = 0; setInterval(function () { if (changed) { changed = false; keepAside(); } }, 12000);
document.addEventListener('input', function (e) { if (e.target.id === 'editor') { changed = true; typed = Date.now(); } }, true);

// ---- what Maya's page may ask
function inline(t) { return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(\S.*?)\*/g, '<i>$1</i>'); }
function html(text) {   // the little Markdown that Maya writes
  return String(text).replace(/\r/g, '').split(/\n\s*\n|\n(?=#|- )/).filter(function (p) { return p.trim(); }).map(function (p) {
    p = p.trim(); var h = /^(#{1,3})\s+(.*)$/.exec(p); if (h) return '<h' + h[1].length + '>' + inline(h[2]) + '</h' + h[1].length + '>'; if (/^- /.test(p)) return '<ul><li>' + inline(p.slice(2)) + '</li></ul>'; return '<p>' + inline(p).replace(/\n/g, '<br>') + '</p>';
  }).join('').replace(/<\/ul><ul>/g, '').replace(/<\/p>(?=<[ph])|<\/ul>(?=<[ph])/g, '$&<p><br></p>');
}
window.QuillOS = {
  open: function (path) { openPath(path); }, load: function (d, from) { load(d, from); changed = true; }, close: function (then) { after(function () { tab.gone(then); }); },
  printed: function (name) { if (paper) { paper(name ? 'The PDF is saved: ' + name : 'The PDF could not be made.'); paper = null; } say(name ? 'Saved in ' + name.split('/').slice(0, -1).join(' / ') + ' as ' + name.split('/').pop() : 'The PDF could not be made.'); },
  phone: function (s) { var b = $('os-phone'); b.textContent = s.words; b.title = s.tip || ''; b.classList.toggle('going', !!s.on); },
  keep: keepAside, got: function (id, r) { var f = waiting[id]; delete waiting[id]; if (f) f(r); },
  // for shell/step.js: a version from the iPhone waits as long as the text is in use here
  dirty: function () { return !!state.dirty; }, idle: function () { return Date.now() - typed; }, again: function (path) { state.dirty = false; var d = found(path); load(d, d.from); }, empty: function () { state.dirty = false; blank(); },
  saved: function () { return state.dirty ? Promise.resolve(window.quillTest.command('save')).then(function () { return !state.dirty; }, function () { return false; }) : Promise.resolve(true); },
  waits: function (words, label, act) { if (wait.words === words) return; wait.words = words; wait.hidden = !words; wait.textContent = ''; if (!words) return; wait.appendChild(el('span', '', words)); var b = el('button', '', label); b.onclick = function () { b.disabled = true; wait.words = ''; act(); }; wait.appendChild(b); },
  path: function () { return state.path || ''; }, name: function () { return state.name || 'Untitled'; },
  fresh: function (name, text) {
    if (state.dirty) return 'Nothing was changed: the text open in Quill, \u201c' + state.name + '\u201d, has words that are not saved. Ask the user whether to save it first.';
    own(); load({ path: null, name: name || 'Untitled', ext: 'html', bytes: new TextEncoder().encode('<!doctype html><meta charset="utf-8"><body>' + (html(text) || '<p></p>')), dirty: true }); changed = true; return 'It is in Quill now, not saved yet.';
  },
  add: function (text) {
    var e = $('editor'), s = window.getSelection(), r = document.createRange(), empty = !e.innerText.trim(), last = e.lastElementChild; e.focus();
    if (empty) r.selectNodeContents(last || e); else { r.selectNodeContents(last || e); r.collapse(false); } s.removeAllRanges(); s.addRange(r);
    if (!empty) { document.execCommand('insertParagraph'); if (last && last.tagName === 'P' && !/^\s*(#|- )/.test(text)) document.execCommand('insertParagraph'); } document.execCommand('insertHTML', false, html(text)); changed = true; e.lastElementChild.scrollIntoView({ block: 'nearest' });
    return state.dirty ? 'Added at the end of \u201c' + state.name + '\u201d. Not saved yet.' : 'The words could not be added.';
  },
  change: function (find, text) {
    var e = $('editor'), w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), all = '', at = [], n, want = find.replace(/[\s#*]+/g, '');
    while ((n = w.nextNode())) for (var i = 0; i < n.length; i++) if (!/[\s#*]/.test(n.data[i])) { all += n.data[i]; at.push([n, i]); }
    var p = want ? all.indexOf(want) : -1; if (p < 0) return 'That passage is not in the text; it has to be copied exactly. Nothing was changed.'; if (all.indexOf(want, p + 1) >= 0) return 'That passage is there more than once. Give a longer piece. Nothing was changed.';
    var r = document.createRange(), z = at[p + want.length - 1], s = window.getSelection(); r.setStart(at[p][0], at[p][1]); r.setEnd(z[0], z[1] + 1); e.focus(); s.removeAllRanges(); s.addRange(r);
    if (!text) document.execCommand('delete'); else if (/\n\s*\n|^#|^- /m.test(text)) document.execCommand('insertHTML', false, html(text)); else document.execCommand('insertHTML', false, inline(text)); changed = true;
    return 'The passage in \u201c' + state.name + '\u201d is changed. Not saved yet; Undo in Quill brings the old words back.';
  },
  save: function (path) {
    given = path || ''; twice = false; return Promise.resolve(window.quillTest.command(path ? 'save-as' : 'save')).then(function () { given = ''; if (twice) return 'It was not saved: a text with that name is open beside this one in Quill.'; return state.dirty || !state.path ? 'It was not saved.' : 'Saved as ' + state.path + '.'; }, function () { given = ''; return 'It was not saved.'; });
  },
  pdf: function () { return new Promise(function (done) { if (!$('editor').innerText.trim()) return done('There is no text in Quill to make a PDF of.'); paper = done; choose('pdf'); }); },
  text: function () { var t = $('editor').innerText.trim(); return { name: state.name, text: t }; }
};

// ---- the menus: on Windows the system draws them
var MENUS = { File: [['New', 'new', 'N'], ['Open\u2026', 'open', 'O'], ['Open recent', 'recent'], ['Open Google Doc\u2026', 'google-doc'], 0, ['Save', 'save', 'S'], ['Save as\u2026', 'save-as', '\u21E7S'], ['Save as PDF', 'pdf', 'P'], 0, ['Close this text', 'close', 'W']],
  Edit: [['Undo', 'undo', 'Z'], ['Redo', 'redo', '\u21E7Z'], 0, ['Cut', 'cut', 'X'], ['Copy', 'copy', 'C'], ['Paste', 'paste-rich', 'V'], ['Paste without looks', 'paste-plain', '\u21E7V'], ['Select all', 'select-all', 'A'], 0, ['Find\u2026', 'find', 'F'], ['Replace\u2026', 'replace', 'H'], 0, ['Check spelling', 'spell', '', 'spell'], ['Suggest smoother sentences (asks Google)', 'ai-style', '', 'styleOn']],
  Format: [['Normal', 'style-normal'], ['Title', 'style-title'], ['Heading', 'style-heading'], 0, ['Strike through', 'strike'], ['Bigger', 'bigger', ']'], ['Smaller', 'smaller', '['], ['Clear looks', 'clear-format']],
  View: [['A4', 'page:A4'], ['A5', 'page:A5'], ['US Letter', 'page:US Letter'], ['No pages', 'page:none'], 0, ['Zoom in', 'zoom-in', '+'], ['Zoom out', 'zoom-out', '\u2212'], ['Actual size', 'zoom-reset', '0'], 0, ['Always show the toolbar', 'bar', '', 'toolbarAlways']] };
var openMenu = null;
function closeMenu() { if (openMenu) { openMenu.button.classList.remove('on'); openMenu.node.remove(); openMenu = null; } }
function choose(cmd) {
  if (cmd === 'spell') return window.quill.setSetting('spell', !settings.spell);
  if (cmd === 'bar') return window.quill.setSetting('toolbarAlways', !settings.toolbarAlways).then(function () { document.body.classList.toggle('toolbar-shown', settings.toolbarAlways); });
  if (cmd === 'pdf') { say('Making the PDF\u2026'); return tab.paper(); return OS.post('pdf', [state.path || 'Documents/' + state.name, settings.pageFormat, $('editor').innerHTML]); }
  if (cmd === 'paste-rich') { $('editor').focus(); if (!document.execCommand('paste')) run('paste-plain'); return; }
  var p = cmd.split(':'); run(p[0], p[1]);
}
function showMenu(name, button) {
  var was = openMenu && openMenu.button === button; closeMenu(); if (was) return;
  var m = sheet(button);
  MENUS[name].forEach(function (x) {
    if (!x) { m.appendChild(el('hr')); return; }
    var on = x[3] ? settings[x[3]] : x[1] === 'page:' + settings.pageFormat, b = el('button', on ? 'checked' : '', x[0]);
    if (x[2]) b.appendChild(el('span', '', (x[2][0] === '\u21E7' ? 'Shift ' + x[2].slice(1) : x[2]))); b.onmousedown = function (e) { e.preventDefault(); }; b.onclick = function () { closeMenu(); if (x[1] === 'recent') showRecent(button); else choose(x[1]); }; if (x[1] === 'recent') b.appendChild(el('span', '', '\u25B8')); m.appendChild(b);
  });
}
function sheet(button) { var m = el('div', 'os-menu'), r = button.getBoundingClientRect(); m.style.left = r.left + 'px'; m.style.top = r.bottom + 4 + 'px'; document.body.appendChild(m); button.classList.add('on'); openMenu = { node: m, button: button }; return m; }
function showRecent(button) {
  var m = sheet(button), l = recent(); m.classList.add('recent'); function entry(text, act) { var b = el('button', '', text); b.onmousedown = function (e) { e.preventDefault(); }; b.onclick = function () { closeMenu(); act(); }; m.appendChild(b); return b; }
  l.forEach(function (p) { entry(p.split('/').pop(), function () { openPath(p, true); }).appendChild(el('span', '', inside(p))); });
  if (!l.length) return m.appendChild(el('p', '', 'No texts yet.')); m.appendChild(el('hr')); entry('Clear this list', function () { OS.ask('write', ['quill-recent.json', '[]']); remember.last = ''; say('The list is empty. The texts themselves are still there.'); });
}
var bar = $('os-bar'), phone = el('button', '', 'iPhone'), plus = el('button', '', '+'); phone.id = 'os-phone'; phone.onclick = function () { tab.sign(); }; plus.id = 'os-plus'; plus.title = 'Another text beside this one'; plus.setAttribute('aria-label', plus.title); plus.onclick = function () { run('new'); }; bar.appendChild(phone); bar.appendChild(plus);
Object.keys(MENUS).forEach(function (n) { var b = el('button', '', n); b.onmousedown = function (e) { e.preventDefault(); showMenu(n, b); }; b.onmouseenter = function () { if (openMenu && openMenu.button !== b) showMenu(n, b); }; b.onclick = function (e) { if (!e.detail) showMenu(n, b); }; bar.insertBefore(b, $('os-name')); });
document.addEventListener('mousedown', function (e) { if (openMenu && !openMenu.node.contains(e.target) && !bar.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') closeMenu();
  if (e.ctrlKey && !e.altKey && !e.shiftKey && /^Page(Up|Down)$/.test(e.key) && tab.many() > 1) { e.preventDefault(); e.stopImmediatePropagation(); tab.turn(e.key === 'PageDown' ? 1 : -1); }
  if (e.key === 'F7') { e.preventDefault(); e.stopImmediatePropagation(); }
  if (e.ctrlKey && !e.altKey && e.code === 'KeyP') { e.preventDefault(); e.stopImmediatePropagation(); choose('pdf'); }
}, true);
})();
