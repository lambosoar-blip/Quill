// What opens what. Each kind of file has the app that is made for it; "Open with" in the menu of a right click takes another one, once
// or always for that kind (opens.json). Nothing opens or runs by itself: a program is only shown, and starts by the user's own Run.
// Also here: the pages for spreadsheets, scripts, ZIP files and presentations. The reading is done in papers.py and drive.py.
(function () {
'use strict';
var P = OS.panes, el = P.el, button = P.button, icon = P.icon, always = {}; try { always = JSON.parse(OS.ask('read', ['opens.json'])) || {}; } catch (e) {}
var KINDS = {}, NAMES = { web: 'Web', quill: 'Quill', player: 'Player', here: 'Beside Maya', text: 'Beside Maya, as text', sheet: 'Beside Maya, as a table', code: 'Beside Maya, with Run', zip: 'Beside Maya', slides: 'Beside Maya, as PDF' };
function kind(app, name, ends, also) { ends.split(' ').forEach(function (e) { KINDS[e] = { app: app, name: name, also: also || [] }; }); }
kind('web', 'Web page', 'html htm xhtml', ['quill', 'text']);
kind('quill', 'Word document', 'docx doc'); kind('quill', 'OpenDocument text', 'odt'); kind('quill', 'Rich text', 'rtf'); kind('quill', 'Text', 'txt', ['text', 'web']); kind('quill', 'Markdown text', 'md markdown', ['text']);
kind('here', 'PDF', 'pdf', ['web']); kind('here', 'Picture', 'jpg jpeg png gif webp bmp avif', ['web']); kind('here', 'Picture', 'svg', ['web', 'text']); kind('here', 'Picture', 'heic heif tif tiff');
kind('player', 'Music', 'mp3 m4a ogg oga wav flac opus aac wma aif aiff'); kind('player', 'Film', 'mp4 webm mkv mov m4v ogv avi wmv flv mpg mpeg 3gp');
kind('sheet', 'Excel table', 'xlsx xlsm xls'); kind('sheet', 'OpenDocument table', 'ods'); kind('text', 'CSV table', 'csv tsv', ['quill']);
kind('slides', 'PowerPoint presentation', 'pptx ppt ppsx pps'); kind('slides', 'OpenDocument presentation', 'odp'); kind('zip', 'ZIP file', 'zip');
kind('code', 'Python script', 'py', ['quill']); kind('code', 'Shell script', 'sh', ['quill']);
kind('text', 'Code', 'js ts css xml json yml yaml toml ini conf sql c h cpp java go rs rb php r bat ps1 tex', ['quill']); kind('text', 'Subtitles', 'srt vtt', ['quill']); kind('text', 'Notes of a program', 'log', ['quill']); kind('text', 'Calendar or contact', 'ics vcf');
function end(n) { return (/\.([^.\/]+)$/.exec(n) || ['', ''])[1].toLowerCase(); }
OS.kindOf = function (f) { var k = KINDS[end(f.name)]; return f.kind === 'folder' ? 'Folder' : k ? k.name : end(f.name) ? end(f.name).toUpperCase() + ' file' : 'File'; };
function choices(n) { var k = KINDS[end(n)]; return k ? [k.app].concat(k.also) : ['text', 'web']; }
function usual(f) { var e = end(f.name), k = KINDS[e]; if (/^Maya\//.test(f.path)) return k && k.app !== 'here' && k.app !== 'player' ? 'text' : k ? k.app : 'none'; return always[e] && choices(f.name).indexOf(always[e]) >= 0 ? always[e] : k ? k.app : 'none'; }
var DO = {
  web: function (f) { OS.post('webFile', [f.path]); }, quill: function (f) { OS.openInQuill(f.path); }, player: function (f) { OS.playFile(f.path); },
  here: function (f) { OS.show(f.path); }, text: function (f) { OS.show(f.path, true); }, sheet: sheet, code: code, zip: zip, slides: slides, none: none
};
// way: how to come back to the list from which the user opened it, see P.way in os.js. Without one, closing just closes.
OS.openFile = function (f, how, way) { var a = how || usual(f); DO[a](f); if (a !== 'web' && !OS.windows.is(a)) P.way(P.shown(), way || null); return true; };
OS.openWith = function (f, x, y, open, keep) {   // the second menu, for one file
  var e = end(f.name), now = usual(f), l = choices(f.name).map(function (a) { return [(a === now ? '\u2713 ' : '') + NAMES[a], function () { if (keep) { if (a === (KINDS[e] || {}).app) delete always[e]; else always[e] = a; OS.ask('write', ['opens.json', JSON.stringify(always)]); } open(f, a); }]; });
  OS.menu(x, y, ['Open \u201c' + (f.name.length > 30 ? f.name.slice(0, 28) + '\u2026' : f.name) + '\u201d with'].concat(l, e && l.length > 1 ? ['-', [(keep ? '\u2611' : '\u2610') + '  Always for .' + e + ' files', function () { OS.openWith(f, x, y, open, !keep); }]] : []));
};
OS.canChoose = function (f) { return f.kind !== 'folder' && !/^Maya\//.test(f.path) && choices(f.name).length > 1; };
function size(n) { return n < 1000 ? n + ' B' : n < 1e6 ? Math.round(n / 1000) + ' KB' : n < 1e9 ? (n / 1e6).toFixed(1) + ' MB' : (n / 1e9).toFixed(1) + ' GB'; }
function top(page, text) { var t = el('div', 'leaf-top'), w = el('p', '', text || ''); t.appendChild(w); page.appendChild(t); t.words = w; return t; }

function none(f) {
  var page = OS.leaf(f.path), t = top(page, 'Maya OS has no app for this kind of file (' + (end(f.name) ? '.' + end(f.name) : 'without an ending') + ').'); page.className = 'plain';
  t.appendChild(button('Show it as text', 'button tiny', function () { OS.openFile(f, 'text', P.way('docs')); })); t.appendChild(button('Try it in Web', 'button tiny', function () { OS.openFile(f, 'web'); }));
}

// ---------------------------------------------------------------- spreadsheets
function letters(n) { var s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; }
function sheet(f) {
  var page = OS.leaf(f.path), t = top(page, 'Reading\u2026'); page.className = 'sheet';
  OS.hand('sheet', { path: f.path }, function (r) {
    if (!page.isConnected) return; if (!r || r.problem) { t.words.textContent = r ? r.problem : 'This spreadsheet could not be read.'; return; }
    t.words.textContent = 'Only to look at: sums are as last saved, and charts are left out.';
    var tabs = el('div', 'tabs'), line = el('div', 'cell-line'), box = el('div', 'grid'); tabs.setAttribute('role', 'tablist'); page.appendChild(tabs); page.appendChild(line); page.appendChild(box);
    r.sheets.forEach(function (s, i) { var b = button(s.name, '', function () { Array.prototype.forEach.call(tabs.childNodes, function (x) { x.classList.toggle('on', x === b); }); draw(s, box, line); }); b.setAttribute('role', 'tab'); tabs.appendChild(b); });
    if (tabs.firstChild) tabs.firstChild.click(); else t.words.textContent = 'There is no sheet in it.'; tabs.classList.toggle('hidden', r.sheets.length < 2);
  });
}
function draw(s, box, line) {
  box.textContent = ''; box.scrollTop = box.scrollLeft = 0; line.textContent = ''; box.onscroll = null; if (!s.rows.length) return box.appendChild(el('p', 'empty', 'This sheet is empty.'));
  var most = 0, long = {}, wide = {}, t = el('table'), g = el('colgroup'), h = el('thead'), hr = el('tr'), b = el('tbody'), at = 0, next = 0, big = {}, gone = {};
  s.rows.forEach(function (r, i) { r[1].forEach(function (c) { most = Math.max(most, c[0]); if (i < 400) { var n = c[1].split('\n').reduce(function (a, x) { return Math.max(a, x.length); }, 0); long[c[0]] = Math.max(long[c[0]] || 0, n); if (/n/.test(c[2])) wide[c[0]] = Math.max(wide[c[0]] || 0, n); } }); });
  s.join.forEach(function (j) { most = Math.max(most, j[1] + j[3] - 1); big[j[0] + ':' + j[1]] = j; }); most = Math.min(most, 255);
  g.appendChild(el('col')).style.width = '46px'; hr.appendChild(el('th')); var all = 46;
  for (var c = 0; c <= most; c++) { var w = s.wide[c] === 0 ? 0 : Math.round(Math.max(44, Math.min(420, (s.wide[c] || Math.max(6, Math.min(34, long[c] || 0))) * 7.6 + 14))); if (w) w = Math.max(w, Math.min(240, Math.round((wide[c] || 0) * 7.6 + 18)));   // a number that is cut off would be another number
    all += w; g.appendChild(el('col')).style.width = w + 'px'; hr.appendChild(el('th', '', w ? letters(c) : '')); }
  t.style.width = all + 'px'; h.appendChild(hr); t.appendChild(g); t.appendChild(h); t.appendChild(b); box.appendChild(t);
  function row(n, cells) {
    var r = el('tr'), by = {}; r.appendChild(el('th', '', String(n + 1))); (cells || []).forEach(function (c) { by[c[0]] = c; });
    for (var c = 0; c <= most; c++) {
      if (gone[n + ':' + c]) continue; var d = by[c], x = el('td', d ? d[2].replace('n', 'num ').replace('c', 'mid ').replace('b', 'bold ').replace('f', 'raw ') : '', d ? d[1] : ''), j = big[n + ':' + c]; if (d) x.at = letters(c) + (n + 1);
      if (j) { var down = Math.min(j[2], 400), over = Math.min(j[3], most - c + 1); if (down > 1) x.rowSpan = down; if (over > 1) x.colSpan = over; for (var a = 0; a < down; a++) for (var o = 0; o < over; o++) if (a || o) gone[(n + a) + ':' + (c + o)] = 1; }
      r.appendChild(x);
    }
    b.appendChild(r);
  }
  function more() {   // a few hundred at a time, as one scrolls: an old computer can't draw them all
    for (var k = 0; k < 250 && next < s.rows.length; k++) {
      var n = s.rows[next][0]; if (n - at > 40) { var gap = el('tr', 'gap'), d = el('td', '', 'Rows ' + (at + 1) + ' to ' + n + ' are empty'); d.colSpan = most + 2; gap.appendChild(d); b.appendChild(gap); at = n; }
      while (at < n) row(at++, null); row(n, s.rows[next][1]); at = n + 1; next++;
    }
    if (next >= s.rows.length && s.more && !box.querySelector('.end')) box.appendChild(el('p', 'small end', 'The sheet is longer than what is shown here.'));
  }
  more(); box.onscroll = function () { if (next < s.rows.length && box.scrollTop + box.clientHeight > box.scrollHeight - 900) more(); };
  t.onclick = function (e) { var x = e.target.closest('td'), old = t.querySelector('td.on'); if (old) old.classList.remove('on'); line.textContent = ''; if (!x || !x.at) return; x.classList.add('on'); line.appendChild(el('b', '', x.at)); line.appendChild(document.createTextNode(x.textContent)); };
}

// ---------------------------------------------------------------- scripts
function code(f) {
  var page = OS.leaf(f.path), r = OS.ask('view', [f.path]), t = top(page), net, write; page.className = 'script';
  var go = button('Run', 'button main', function (e) { if (e.isTrusted === false) return; OS.post('run', [f.path, net.checked, write.checked]); }); go.id = 'run-script'; t.insertBefore(go, t.words);
  t.words.textContent = 'It runs in a closed box: it sees only ' + (/\//.test(f.path) ? 'the folder \u201c' + f.path.split('/').slice(-2)[0] + '\u201d' : 'itself') + ', nothing else of yours.';
  function flip(words, more) { var l = el('label', 'flip'), i = el('input'), s = el('span', '', words); i.type = 'checkbox'; l.appendChild(i); l.appendChild(s); t.appendChild(l); if (more) { var m = el('p', 'small warn hidden', more); page.appendChild(m); i.onchange = function () { m.classList.toggle('hidden', !i.checked); }; } return i; }
  net = flip('Internet', 'With the internet, it could send what is in that folder to someone. Switch it on only for a script that you trust.');
  write = flip('May change files there', 'It can then change or delete what is in that folder, and that can\u2019t be undone here.');
  page.appendChild(el('pre', '', r && r.text != null ? r.text : 'This file could not be opened.'));
}

// ---------------------------------------------------------------- ZIP files
function zip(f) {
  var page = OS.leaf(f.path), t = top(page, 'Looking\u2026'); page.className = 'zip';
  OS.hand('zipLook', { path: f.path }, function (r) {
    if (!page.isConnected) return; if (!r || r.problem) { t.words.textContent = r ? r.problem : 'This ZIP file could not be read.'; return; }
    t.words.textContent = r.count + (r.count === 1 ? ' file, ' : ' files, ') + size(r.size) + ' when unpacked.' + (r.closed ? ' It is closed with a password, so it can\u2019t be unpacked here.' : '');
    if (r.count && !r.closed) { var b = button('Unpack', 'button main', function () {
      b.disabled = true; b.textContent = 'Unpacking\u2026'; OS.hand('unpack', { path: f.path }, function (d) {
        if (!d || d.problem) { b.disabled = false; b.textContent = 'Unpack'; t.words.textContent = d ? d.problem : 'That did not work.'; return; }
        if (page.isConnected) OS.browse(d.path, 'It is unpacked here, in a new folder.' + (d.skipped ? ' ' + d.skipped + (d.skipped === 1 ? ' file was' : ' files were') + ' left out, because ' + (d.skipped === 1 ? 'it' : 'they') + ' wanted to go somewhere else on this computer.' : ''));
      }); }); t.insertBefore(b, t.words); }
    var l = el('div', 'inside'); r.list.forEach(function (x) { var d = el('div'); d.appendChild(el('span', '', x.name)); d.appendChild(el('span', '', x.bad ? 'left out' : size(x.size))); l.appendChild(d); }); if (r.count > r.list.length) l.appendChild(el('p', 'small', 'and ' + (r.count - r.list.length) + ' more')); page.appendChild(l);
  });
}

// ---------------------------------------------------------------- presentations
function slides(f) {
  var page = OS.leaf(f.path), t = top(page, 'One moment\u2026'); page.className = 'plain';
  OS.hand('slidesKnown', { path: f.path }, function (r) {
    if (!page.isConnected) return; if (r && r.pdf) return OS.show(r.pdf, false, 'This is the PDF that was made of \u201c' + f.name + '\u201d.');
    if (!r || !r.on) { t.words.textContent = 'Maya OS can\u2019t show a presentation itself. With your Google Drive, Google can turn it into a PDF.'; t.appendChild(button('Connect Google Drive', 'button tiny', function () { OS.drive.open(); })); return; }
    t.words.textContent = 'Maya OS can\u2019t show a presentation itself, but Google can turn it into a PDF. For that a copy goes to your Google Drive, and Maya deletes this copy there as soon as the PDF is here.';
    var b = button('Show as PDF', 'button main', function () {
      b.disabled = true; b.textContent = 'Google is making the PDF\u2026'; OS.hand('slides', { path: f.path }, function (d) {
        if (d && d.left) OS.post('notify', ['Google Drive', d.left]); if (!page.isConnected) return;
        if (!d || d.problem) { b.disabled = false; b.textContent = 'Show as PDF'; t.words.textContent = (d ? d.problem : 'That did not work.') + (d && d.left ? ' ' + d.left : ''); return; }
        OS.show(d.pdf, false, 'Made by Google from \u201c' + f.name + '\u201d, and kept beside it. ' + (d.left || 'The copy in your Drive is gone again.'));
      }); }); t.insertBefore(b, t.words); page.appendChild(el('p', 'small', 'Films and movements in it don\u2019t play.'));
  });
}
})();
