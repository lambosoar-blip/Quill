// window.quill on Maya OS. On Windows this is ../../windows/src/bridge-tauri.js; the page itself (windows/src/index.js)
// is the same. Quill lives in a frame beside Maya; files and the internet go through her page (OS in host.js).
(function () {
'use strict';
var OS = window.parent.OS, hears = {}, next = null, held = null, state = { blank: true, name: 'Untitled' }, stamp = 0, kept = 0;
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
function load(doc) { stamp++; hears['load-doc'](doc); }
function blank() { load({ path: null, name: 'Untitled', ext: 'txt', bytes: new Uint8Array(), dirty: false }); }
// Asks about unsaved writing first, then goes on.
function after(act) { if (!state.dirty) return act(); next = act; run('close-request'); }
function openPath(path) {
  after(function () { load({ path: path, name: path.split('/').pop(), ext: (/\.([^.]+)$/.exec(path) || ['', 'txt'])[1].toLowerCase(), dirty: false }); });
}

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
  function go(path) {
    var r = OS.ask('list', [path]); where.textContent = r.path ? 'My files / ' + r.path.split('/').join(' / ') : 'My files'; pick.textContent = ''; chosen(r.path);
    if (r.path) line('\u2190  Back', function () { go(r.path.split('/').slice(0, -1).join('/')); });
    r.files.forEach(function (f) {
      if (f.kind === 'folder') line('\u25B8  ' + f.name, function () { go(f.path); });
      else if (wanted && wanted.test(f.name)) line(f.name, function () { wanted.act(f.path); }, 'doc');
    });
    if (!pick.childNodes.length) pick.appendChild(el('p', 'small', 'Nothing here.'));
  }
  function line(text, act, cls) { var b = el('button', cls || '', text); b.onclick = act; pick.appendChild(b); }
  go(start);
}
var KINDS = [['docx', 'Word document'], ['odt', 'OpenDocument'], ['rtf', 'Rich text'], ['txt', 'Plain text, without looks'], ['md', 'Markdown']];

window.quill = {
  shell: 'maya-os',
  ready: function () {
    var doc = null, r = json('.quill-kept.json');
    if (held) { doc = held; held = null; }
    else if (r.name) { doc = { path: r.path || null, name: r.name, ext: 'docx', bytes: toBytes(OS.ask('read', ['.quill-kept'])), dirty: true }; setTimeout(function () { say('This is the writing you had not saved.'); }, 600); }
    return Promise.resolve({ settings: open(), name: 'Untitled', pageFormat: settings.pageFormat, zoom: settings.zoom, doc: doc, geminiUrl: null });
  },
  fonts: function () { return Promise.resolve(OS.ask('fonts')); },
  setSetting: function (k, v) { settings[k] = v; OS.ask('write', ['quill.json', JSON.stringify(settings)]); if (hears.settings) hears.settings(open()); return Promise.resolve(); },
  viewState: function () { return Promise.resolve(); },
  docState: function (s) { state = s; $('os-name').textContent = (s.name || 'Untitled') + (s.dirty ? ' \u2022 not saved yet' : ''); if (!s.dirty) forget(); return Promise.resolve(); },
  chooseSavePath: function (o) {
    if (given) { var to = given; given = ''; return Promise.resolve(to); }
    var folder = 'Documents', name = String(o.name || 'Untitled').replace(/\.(docx|odt|rtf|txt|md|doc|html?)$/i, ''), dir = o.dir || 'Documents';
    return box('Save as', function (m, row, end) {
      var i = el('input'); i.type = 'text'; i.value = name === 'Untitled' ? '' : name; i.placeholder = 'Name of the text'; i.spellcheck = false; m.appendChild(i);
      var kind = el('select'); KINDS.forEach(function (k) { var x = el('option', '', k[1]); x.value = k[0]; kind.appendChild(x); }); kind.value = KINDS.some(function (k) { return k[0] === o.ext; }) ? o.ext : 'docx'; m.appendChild(kind);
      places(m, dir, null, function (p) { folder = p; });
      var word = el('p', 'small'), b = el('button', 'primary', 'Save'), sure = ''; m.appendChild(word);
      function go() {
        var n = i.value.replace(/[\/\\\0]+/g, ' ').replace(/^\.+/, '').trim(); if (!n) { word.textContent = 'Give it a name first.'; i.focus(); return; }
        var p = (folder ? folder + '/' : '') + n + '.' + kind.value;
        if (sure !== p && OS.ask('exists', [p])) { sure = p; word.textContent = 'There is a file with that name. Press Save again to replace it.'; return; }
        end(p);
      }
      b.onclick = go; i.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } }; row.appendChild(b);
    });
  },
  writeFile: function (path, data) { return Promise.resolve(OS.ask('saveBytes', [path, toText(new Uint8Array(data))])); },
  readFile: function (path) { var b = OS.ask('bytes', [path]); return b == null ? Promise.reject(new Error('The file could not be read.')) : Promise.resolve(toBytes(b)); },
  takeBytes: function () { return Promise.resolve(new Uint8Array()); },
  openDialog: function () {
    return box('Open', function (m, row, end) { var want = /\.(docx|doc|rtf|odt|txt|md|markdown|html?)$/i; want.act = function (p) { end(p); }; places(m, 'Documents', want, function () {}); }).then(function (p) { if (p) openPath(p); });
  },
  openPath: function (p) { openPath(p); return Promise.resolve(); },
  newWindow: function () { after(blank); return Promise.resolve(); },
  googleDoc: function (link) {
    var m = /\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,})/.exec(link) || /^([A-Za-z0-9_-]{20,})$/.exec(String(link).trim());
    if (!m) return Promise.resolve({ error: 'link' });
    return answer('googleDoc', [m[1]]).then(function (r) { if (r.error) return r; after(function () { load({ path: null, name: 'Google Doc', ext: 'docx', bytes: toBytes(r.data), dirty: true }); }); return {}; });
  },
  requestClose: function () { after(function () { blank(); window.parent.OS.panes.shut(); }); return Promise.resolve(); },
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
var waiting = {}, count = 0, given = '', paper = null;
function answer(name, args) { return new Promise(function (done) { waiting[++count] = done; OS.post(name, [count].concat(args)); }); }
function say(text) { var t = $('toast'); t.textContent = text; t.hidden = false; clearTimeout(say.t); say.t = setTimeout(function () { t.hidden = true; }, 4200); }

// ---- unsaved writing is kept aside every few seconds, and comes back after a power cut
function forget() { if (kept) { kept = 0; OS.ask('write', ['.quill-kept.json', '{}']); } }
function keepAside() {
  var t = window.quillTest; if (!t || !state.dirty) return Promise.resolve();
  var at = stamp, blocks = t.currentBlocks();
  return Promise.resolve(window.quillTestWrite('docx', blocks)).then(function (b) {
    if (at !== stamp || !state.dirty) return;
    OS.ask('write', ['.quill-kept', toText(new Uint8Array(b))]); OS.ask('write', ['.quill-kept.json', JSON.stringify({ name: state.name, path: state.path })]); kept = 1;
  });
}
var changed = false; setInterval(function () { if (changed) { changed = false; keepAside(); } }, 12000);
document.addEventListener('input', function (e) { if (e.target.id === 'editor') changed = true; }, true);

// ---- what Maya's page may ask
function inline(t) { return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(\S.*?)\*/g, '<i>$1</i>'); }
function html(text) {   // the little Markdown that Maya writes
  return String(text).replace(/\r/g, '').split(/\n\s*\n|\n(?=#|- )/).filter(function (p) { return p.trim(); }).map(function (p) {
    p = p.trim(); var h = /^(#{1,3})\s+(.*)$/.exec(p); if (h) return '<h' + h[1].length + '>' + inline(h[2]) + '</h' + h[1].length + '>'; if (/^- /.test(p)) return '<ul><li>' + inline(p.slice(2)) + '</li></ul>'; return '<p>' + inline(p).replace(/\n/g, '<br>') + '</p>';
  }).join('').replace(/<\/ul><ul>/g, '').replace(/<\/p>(?=<[ph])|<\/ul>(?=<[ph])/g, '$&<p><br></p>');
}
window.QuillOS = {
  open: function (path) { if (hears['load-doc'] && window.quillReady) openPath(path); else held = { path: path, name: path.split('/').pop(), ext: (/\.([^.]+)$/.exec(path) || ['', 'txt'])[1].toLowerCase(), dirty: false }; },
  keep: keepAside, got: function (id, r) { var f = waiting[id]; delete waiting[id]; if (f) f(r); },
  path: function () { return state.path || ''; }, name: function () { return state.name || 'Untitled'; },
  fresh: function (name, text) {
    if (state.dirty) return 'Nothing was changed: the text open in Quill, \u201c' + state.name + '\u201d, has words that are not saved. Ask the user whether to save it first.';
    load({ path: null, name: name || 'Untitled', ext: 'html', bytes: new TextEncoder().encode('<!doctype html><meta charset="utf-8"><body>' + (html(text) || '<p></p>')), dirty: true }); changed = true; return 'It is in Quill now, not saved yet.';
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
    given = path || ''; return Promise.resolve(window.quillTest.command(path ? 'save-as' : 'save')).then(function () { given = ''; return state.dirty || !state.path ? 'It was not saved.' : 'Saved as ' + state.path + '.'; }, function () { given = ''; return 'It was not saved.'; });
  },
  pdf: function () { return new Promise(function (done) { if (!$('editor').innerText.trim()) return done('There is no text in Quill to make a PDF of.'); paper = done; choose('pdf'); }); },
  text: function () { var t = $('editor').innerText.trim(); return { name: state.name, text: t }; }
};

// ---- the menus: on Windows the system draws them
var MENUS = { File: [['New', 'new', 'N'], ['Open\u2026', 'open', 'O'], ['Open Google Doc\u2026', 'google-doc'], 0, ['Save', 'save', 'S'], ['Save as\u2026', 'save-as', '\u21E7S'], ['Save as PDF', 'pdf', 'P'], 0, ['Close this text', 'close', 'W']],
  Edit: [['Undo', 'undo', 'Z'], ['Redo', 'redo', '\u21E7Z'], 0, ['Cut', 'cut', 'X'], ['Copy', 'copy', 'C'], ['Paste', 'paste-rich', 'V'], ['Paste without looks', 'paste-plain', '\u21E7V'], ['Select all', 'select-all', 'A'], 0, ['Find\u2026', 'find', 'F'], ['Replace\u2026', 'replace', 'H'], 0, ['Check spelling', 'spell', '', 'spell'], ['Suggest smoother sentences (asks Google)', 'ai-style', '', 'styleOn']],
  Format: [['Normal', 'style-normal'], ['Title', 'style-title'], ['Heading', 'style-heading'], 0, ['Strike through', 'strike'], ['Bigger', 'bigger', ']'], ['Smaller', 'smaller', '['], ['Clear looks', 'clear-format']],
  View: [['A4', 'page:A4'], ['A5', 'page:A5'], ['US Letter', 'page:US Letter'], ['No pages', 'page:none'], 0, ['Zoom in', 'zoom-in', '+'], ['Zoom out', 'zoom-out', '\u2212'], ['Actual size', 'zoom-reset', '0'], 0, ['Always show the toolbar', 'bar', '', 'toolbarAlways']] };
var openMenu = null;
function closeMenu() { if (openMenu) { openMenu.button.classList.remove('on'); openMenu.node.remove(); openMenu = null; } }
function choose(cmd) {
  if (cmd === 'spell') return window.quill.setSetting('spell', !settings.spell);
  if (cmd === 'bar') return window.quill.setSetting('toolbarAlways', !settings.toolbarAlways).then(function () { document.body.classList.toggle('toolbar-shown', settings.toolbarAlways); });
  if (cmd === 'pdf') { say('Making the PDF\u2026'); return OS.post('pdf', [state.path || 'Documents/' + state.name, settings.pageFormat, $('editor').innerHTML]); }
  if (cmd === 'paste-rich') { $('editor').focus(); if (!document.execCommand('paste')) run('paste-plain'); return; }
  var p = cmd.split(':'); run(p[0], p[1]);
}
function showMenu(name, button) {
  var was = openMenu && openMenu.button === button; closeMenu(); if (was) return;
  var m = el('div', 'os-menu'), r = button.getBoundingClientRect(); m.style.left = r.left + 'px'; m.style.top = r.bottom + 4 + 'px';
  MENUS[name].forEach(function (x) {
    if (!x) { m.appendChild(el('hr')); return; }
    var on = x[3] ? settings[x[3]] : x[1] === 'page:' + settings.pageFormat, b = el('button', on ? 'checked' : '', x[0]);
    if (x[2]) b.appendChild(el('span', '', (x[2][0] === '\u21E7' ? 'Shift ' + x[2].slice(1) : x[2]))); b.onmousedown = function (e) { e.preventDefault(); }; b.onclick = function () { closeMenu(); choose(x[1]); }; m.appendChild(b);
  });
  document.body.appendChild(m); button.classList.add('on'); openMenu = { node: m, button: button };
}
var bar = $('os-bar');
Object.keys(MENUS).forEach(function (n) { var b = el('button', '', n); b.onmousedown = function (e) { e.preventDefault(); showMenu(n, b); }; b.onmouseenter = function () { if (openMenu && openMenu.button !== b) showMenu(n, b); }; b.onclick = function (e) { if (!e.detail) showMenu(n, b); }; bar.insertBefore(b, $('os-name')); });
document.addEventListener('mousedown', function (e) { if (openMenu && !openMenu.node.contains(e.target) && !bar.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') closeMenu();
  if (e.key === 'F7') { e.preventDefault(); e.stopImmediatePropagation(); }
  if (e.ctrlKey && !e.altKey && e.code === 'KeyP') { e.preventDefault(); e.stopImmediatePropagation(); choose('pdf'); }
}, true);
OS.on('pdf', function (name) { if (paper) { paper(name ? 'The PDF is saved: ' + name : 'The PDF could not be made.'); paper = null; } say(name ? 'Saved in ' + name.split('/').slice(0, -1).join(' / ') + ' as ' + name.split('/').pop() : 'The PDF could not be made.'); });
})();
