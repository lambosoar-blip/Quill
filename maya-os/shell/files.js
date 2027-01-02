// The files of the user, at the right of Maya: looking through folders, finding by name, and what one can do with a file by a
// right click, a tap with two fingers, the keys of a Mac, or by dragging. The changes themselves are made by hands.py, the same
// that Maya uses from the chat. A click here is the user's own word, so nothing is asked, except before the bin is emptied;
// and nothing is ever replaced: a name that is taken gets a number.
(function () {
'use strict';
var P = OS.panes, el = P.el, button = P.button, icon = P.icon, $ = function (id) { return document.getElementById(id); };
var at = '', watched = '';                  // the folder, and the file that is open
var order = { by: 'name', back: false }; try { order = Object.assign(order, JSON.parse(OS.ask('read', ['files.json']))); } catch (e) {}
var words = '', turn = 0, closed = false;   // what is looked for; `closed`: a folder that takes no files, such as the bin
var list = [], chosen = {}, anchor = '', clip = null, naming = false, drag = null, dragged = 0;
OS.looking = function () { return P.shown() === 'docs' ? watched : ''; };
function shelfPane() { var p = P.open('docs', ''); p.title.id = 'path'; p.title.textContent = ''; p.body.textContent = ''; words = ''; turn++; list = []; chosen = {}; naming = false; return p.body; }
function trail(path) {
  var p = $('path'), sofar = '';
  function part(name, to) { var b = button(name, '', function () { browse(to); }); b.into = to; p.appendChild(b); }
  part('My files', ''); path.split('/').filter(Boolean).forEach(function (x) { sofar += (sofar ? '/' : '') + x; p.appendChild(document.createTextNode(' / ')); part(x, sofar); });
}
function size(n) { return n < 1000 ? n + ' B' : n < 1e6 ? Math.round(n / 1000) + ' KB' : n < 1e9 ? (n / 1e6).toFixed(1) + ' MB' : (n / 1e9).toFixed(1) + ' GB'; }
function name(p) { return p.split('/').pop(); }
function folder(p) { return p.split('/').slice(0, -1).join('/'); }
function called(p) { return p ? name(p) : 'My files'; }
function names(l) { return l.length === 1 ? '\u201c' + name(l[0]) + '\u201d' : l.length + ' items'; }
OS.drivePane = function () { watched = ''; at = ''; P.way('docs', null); return shelfPane(); };
OS.fileNote = function (t, back) { note(t, back); };
OS.browse = function (p, said) { browse(p); if (said) note(said); }; OS.show = function (p, text, said) { show(p, text, said); };
// An empty page for one file, with its trail above: for the kinds that opens.js draws.
OS.leaf = function (path) { var d = shelfPane(), page = el('div'); page.id = 'page'; watched = path; at = folder(path); trail(path); d.appendChild(page); return page; };
OS.reveal = function (path) { browse(folder(path)); again([path]); };

// ---------------------------------------------------------------- the list
function browse(path) {
  P.way('docs', null); var r = OS.ask('list', [path]), d = shelfPane(), f = el('div', 'finder'), i = el('input', 'field'), shelf = el('div'), late; at = r.path; watched = ''; trail(at);
  i.type = 'text'; i.id = 'find-file'; i.placeholder = 'Find in all your files'; i.spellcheck = false; i.autocomplete = 'off'; i.setAttribute('aria-label', 'Find in all your files, by name'); f.appendChild(i); d.appendChild(f);
  var o = button('', 'round', function () { var r = o.getBoundingClientRect(); sorts(r.left, r.bottom + 4); }); o.id = 'sort-files'; o.appendChild(icon('sort', 18)); f.appendChild(o); drawSort();
  i.oninput = function () { clearTimeout(late); late = setTimeout(function () { seek(i.value); }, 170); };
  i.onkeydown = function (e) {
    if (e.key === 'Escape' && i.value) { e.stopPropagation(); i.value = ''; seek(''); }
    if (e.key === 'Enter' && words && list.length) open(list[0]);
    if (e.key === 'ArrowDown' && list.length) { e.preventDefault(); row(list[0].path).focus(); }
  };
  var n = el('p', 'file-note'); n.id = 'file-note'; n.setAttribute('role', 'status'); d.appendChild(n);
  shelf.id = 'shelf'; d.appendChild(shelf); shelf.oncontextmenu = function (e) { menu(e, null); };
  shelf.onmousedown = function (e) { if (e.target === shelf && !e.button) { pick([]); } };
  fill(r.files, r.closed);
}
function seek(w) {   // in all folders, while it is typed
  w = w.trim(); var mine = ++turn; words = w; chosen = {};
  if (!w) { var r = OS.ask('list', [at]); return fill(r.files, r.closed); }
  OS.hand('seek', { words: w }, function (r) { if (mine !== turn || P.shown() !== 'docs' || !$('find-file')) return; fill(r ? r.list : [], true, r && r.more); });
}
function again(show) {   // the same list afresh, with these marked
  if (P.shown() !== 'docs' || !$('find-file')) return; var s = $('shelf'), top = s.scrollTop, had = s.contains(document.activeElement) || document.activeElement === document.body;
  function done(files, shut, more) { var keep = show || Object.keys(chosen); fill(files, shut, more); pick(keep); s.scrollTop = top; var b = show && show.length && row(show[0]); if (b) { b.scrollIntoView({ block: 'nearest' }); if (had) b.focus(); } }
  if (words) { var mine = ++turn; return OS.hand('seek', { words: words }, function (r) { if (mine === turn && r) done(r.list, true, r.more); }); }
  var r = OS.ask('list', [at]); if (r.path !== at) return browse(r.path); done(r.files, r.closed);
}
// ---------------------------------------------------------------- the order: chosen once, kept for every folder
var ORDERS = { name: 'Name', kind: 'Kind', at: 'Date modified', made: 'Date created', size: 'Size' };
function drawSort() { var o = $('sort-files'); if (!o) return; o.title = 'Sorted by ' + ORDERS[order.by].toLowerCase() + (order.back ? ', the other way round' : ''); o.setAttribute('aria-label', 'Sort. ' + o.title); o.classList.toggle('on', order.by !== 'name' || order.back); }
function sorts(x, y) { OS.menu(x, y, ['Sort by'].concat(Object.keys(ORDERS).map(function (k) { return [(k === order.by ? (order.back === (k === 'name' || k === 'kind') ? '\u2193 ' : '\u2191 ') : '\u2003') + ORDERS[k], function () { sortBy(k, k === order.by && !order.back); }]; }))); }
function sortBy(k, back) { order = { by: k, back: !!back }; OS.ask('write', ['files.json', JSON.stringify(order)]); drawSort(); if (P.shown() === 'docs' && $('find-file')) again(); }
OS.sortFiles = function (by, back) { var k = { name: 'name', kind: 'kind', modified: 'at', created: 'made', size: 'size' }[by]; if (!k) return ''; sortBy(k, back); return 'Sorted by ' + ORDERS[k].toLowerCase() + (k === 'name' || k === 'kind' ? back ? ', from Z to A' : ', from A to Z' : k === 'size' ? back ? ', the smallest first' : ', the largest first' : back ? ', the oldest first' : ', the newest first') + '. Folders stay on top.'; };
function inOrder(l) {   // folders first; what is the same in the order is by name
  function name(a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }); }
  var s = order.back ? -1 : 1, by = { name: name, kind: function (a, b) { return OS.kindOf(a).localeCompare(OS.kindOf(b)); }, at: function (a, b) { return b.at - a.at; }, made: function (a, b) { return b.made - a.made; }, size: function (a, b) { return b.size - a.size; } }[order.by];
  return l.slice().sort(function (a, b) { var d = (b.kind === 'folder') - (a.kind === 'folder'); if (d) return d; return a.kind === 'folder' && (order.by === 'size' || order.by === 'kind') ? name(a, b) : s * by(a, b) || name(a, b); });
}
OS.refresh = function () { if (naming || drag) return; if (P.shown() === 'docs' && !watched && $('find-file')) again(); else browse(at); };
var KINDS = { folder: 'docs', picture: 'picture', sound: 'music', film: 'picture', web: 'web', sheet: 'sheet', code: 'terminal', zip: 'zip', slides: 'slides' };
function day(t) { var d = new Date(t * 1000); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); }
function about(f) { return f.kind === 'folder' ? '' : order.by === 'kind' ? OS.kindOf(f) + ' \u00b7 ' + size(f.size) : (order.by === 'made' ? 'made ' + day(f.made) : day(f.at)) + ' \u00b7 ' + size(f.size); }
function line(f, meta) {
  var w = el('div', 'with-x'), b = button('', 'file', function (e) { press(e, f); }); b.f = f; b.title = f.name; if (f.kind === 'folder' && !f.closed) b.into = f.path;
  b.appendChild(icon(f.icon || KINDS[f.kind] || 'file')); b.appendChild(el('b', '', f.name)); b.appendChild(el('span', '', meta)); w.appendChild(b);
  var m = button('', 'round more', function () { var r = m.getBoundingClientRect(); menu({ clientX: r.left, clientY: r.bottom, preventDefault: function () {}, stopPropagation: function () {} }, f); }); m.title = 'What to do with it'; m.setAttribute('aria-label', 'What to do with ' + f.name); m.appendChild(icon('more', 16)); w.appendChild(m);
  w.oncontextmenu = function (e) { menu(e, f); }; b.onpointerdown = function (e) { grab(e, f); }; return w;
}
function fill(files, shut, more) {
  var s = $('shelf'), bin = at === 'Bin' && !words; if (!words || order.by !== 'name' || order.back) files = inOrder(files); list = files; closed = !!shut; naming = false; s.textContent = '';
  if (bin && files.length) {
    s.appendChild(el('p', 'small pad-x', 'With a right click you can put something back where it was.'));
    var e = button('Empty the bin', 'button tiny', function () { if (!e.sure) { e.sure = true; e.textContent = 'Really delete all of it for good?'; return; } OS.hand('change', { do: 'empty_bin' }, function () { again([]); note('The bin is empty.'); }); }); s.appendChild(e);
  }
  files.forEach(function (f) { s.appendChild(line(f, words ? called(folder(f.path)) : about(f))); });
  if (!at && !words && OS.drive) { var g = button('', 'file', OS.drive.open); g.id = 'to-drive'; g.appendChild(icon('drive')); g.appendChild(el('b', '', 'Google Drive')); g.appendChild(el('span', '', 'On the internet')); s.appendChild(g); g.into = '@drive'; }
  if (!files.length) s.appendChild(el('p', 'empty', words ? 'No file or folder has a name like that. Maya can look at what is in a file, when you ask her.' : at === 'Bin' ? 'The bin is empty.' : 'Nothing here yet. What you download in the browser arrives in Downloads.'));
  if (more) s.appendChild(el('p', 'small pad-x', 'There are more. Another word narrows it down.'));
  pick(Object.keys(chosen)); dim();
}
function row(path) { return Array.prototype.filter.call($('shelf').querySelectorAll('.file'), function (b) { return b.f && b.f.path === path; })[0]; }
function each(f) { var s = $('shelf'); if (s) Array.prototype.forEach.call(s.querySelectorAll('.file'), function (b) { if (b.f) f(b); }); }
function pick(paths) {
  chosen = {}; list.forEach(function (f) { if (paths.indexOf(f.path) >= 0) chosen[f.path] = f; }); each(function (b) { b.classList.toggle('picked', !!chosen[b.f.path]); b.setAttribute('aria-pressed', String(!!chosen[b.f.path])); });
  var n = Object.keys(chosen).length; if (n > 1) note(n + ' selected. A right click shows what you can do with them.', null, true); else if ($('file-note') && $('file-note').soft) note('');
}
function picked() { return list.filter(function (f) { return chosen[f.path]; }); }
function dim() { each(function (b) { b.classList.toggle('cut', !!clip && clip.do === 'move' && clip.paths.indexOf(b.f.path) >= 0); }); }
function open(f, how) {
  if (f.kind === 'folder') return browse(f.path); OS.openFile(f, how, wayBack(f)); if ($('find-file') && P.shown() === 'docs') pick([f.path]);   // Web opens over it, and the list stays
}
// Where the user was when they opened this file: the folder or the search, how far down, and how wide. Closing the file brings it back,
// with the file marked, also when it has another name in the same folder now.
function wayBack(f) {
  var w = { at: at, words: words, top: $('shelf').scrollTop, wide: $('main').classList.contains('wide') };
  return function (now) {
    var mark = now && folder(now) === folder(f.path) ? now : f.path; browse(w.at); if (w.wide) $('main').classList.add('wide');
    function end() { $('shelf').scrollTop = w.top; pick([mark]); anchor = mark; var b = row(mark); if (b) { b.scrollIntoView({ block: 'nearest' }); window.focus(); b.focus({ preventScroll: true }); } }
    if (!w.words) return end(); $('find-file').value = w.words; words = w.words; $('shelf').textContent = ''; var mine = ++turn;
    OS.hand('seek', { words: w.words }, function (r) { if (mine !== turn || P.shown() !== 'docs' || !$('find-file')) return; fill(r ? r.list : [], true, r && r.more); end(); });
  };
}
function press(e, f) {   // a click opens; with Ctrl (Command on a Mac's keyboard) or Shift it selects
  if (Date.now() - dragged < 250) return;
  if (e.ctrlKey || e.metaKey) { var l = Object.keys(chosen), i = l.indexOf(f.path); if (i < 0) l.push(f.path); else l.splice(i, 1); anchor = f.path; return pick(l); }
  if (e.shiftKey) { var p = list.map(function (x) { return x.path; }), a = Math.max(0, p.indexOf(anchor)), b = p.indexOf(f.path); return pick(p.slice(Math.min(a, b), Math.max(a, b) + 1)); }
  open(f);
}
var fade = 0;
function note(t, back, soft) {   // one line above the list: what was done, and the way back
  var n = $('file-note'); if (!n) return; clearTimeout(fade); n.textContent = t || ''; n.soft = !!soft;
  if (back) { n.appendChild(document.createTextNode(' ')); n.appendChild(button(back[0], 'link', back[1])); } if (t && !soft) fade = setTimeout(function () { note(''); }, 20000);
}

// ---------------------------------------------------------------- changes
function change(q, said, then) {
  if (/^(move|rename|put_in_bin)$/.test(q.do)) { var o = OS.inQuill(q.paths); if (o) return note('\u201c' + name(o) + '\u201d is open in Quill, so it stays where it is. Close that text there first (File, Close this text).'); }
  var undone = q.undone; delete q.undone; q.exact = true; var slow = setTimeout(function () { note('One moment\u2026', q.do === 'copy' && ['Stop', function () { OS.hand('stopCopy'); }]); }, 500);
  OS.hand('change', q, function (r) {
    clearTimeout(slow); if (!r) return note('That did not work.');
    var made = r.made || [], other = made.length === 1 && q.paths && q.do !== 'rename' && q.do !== 'put_in_bin' && (q.do !== 'copy' || q.to != null) && name(made[0]) !== name(q.paths[0]) || made.length === 1 && q.do === 'rename' && r.numbered, back = null;
    if (q.do === 'put_in_bin' && made.length) back = ['Undo', function () { change({ do: 'put_back', paths: made }, function (m) { return names(m) + (m.length === 1 ? ' is back.' : ' are back.'); }); }];
    if (q.do === 'move' && made.length && !undone && q.paths.every(function (p) { return folder(p) === folder(q.paths[0]); })) back = ['Undo', function () { change({ do: 'move', paths: made, to: folder(q.paths[0]), undone: true }, function (m) { return names(m) + (m.length === 1 ? ' is back in ' : ' are back in ') + called(folder(q.paths[0])) + '.'; }); }];
    again(q.do === 'put_in_bin' ? [] : made); note([made.length && said ? said(made) : '', other && q.do !== 'put_back' ? q.do === 'rename' ? 'That name was taken, so it is \u201c' + name(made[0]) + '\u201d now.' : 'There was a \u201c' + name(q.paths[0]) + '\u201d already.' : '', (r.bad || []).join(' ')].filter(Boolean).join(' '), back); if (then) then(made);
  });
}
OS.on('copying', function (a) { var n = $('file-note'); if (n && a[1]) note('Copying\u2026 ' + Math.round(100 * a[0] / a[1]) + ' %', ['Stop', function () { OS.hand('stopCopy'); }]); });
function take(how, l) { clip = { do: how, paths: l.map(function (f) { return f.path; }) }; dim(); note(names(clip.paths) + (how === 'copy' ? ' copied. ' : ' cut. ') + 'Open the folder where ' + (l.length > 1 ? 'they' : 'it') + ' should go, and choose Paste.'); }
function put(how, paths, to) {
  if (how === 'move' && paths.every(function (p) { return folder(p) === to; })) return note(paths.length > 1 ? 'They are in this folder already.' : 'It is in this folder already.');
  change({ do: how, paths: paths, to: to }, function (m) { return names(m) + (m.length === 1 ? ' is' : ' are') + ' in ' + called(to) + ' now.'; });
}
function paste(to) { if (!clip) return; var c = clip; if (c.do === 'move') clip = null; put(c.do, c.paths, to); }
function toBin(l) { change({ do: 'put_in_bin', paths: l.map(function (f) { return f.path; }) }, function (m) { return (l.length === 1 ? '\u201c' + l[0].name + '\u201d is' : m.length + ' items are') + ' in the bin.'; }); }
function toDrive(l) {
  OS.hand('driveState', {}, function (s) {
    if (!s || !s.on) return OS.drive.open(); note('Sending to Google Drive\u2026'); OS.sending = function (n, all) { if (all) note('Sending to Google Drive\u2026 ' + Math.round(100 * n / all) + ' %'); };
    OS.hand('driveSend', { paths: l.map(function (f) { return f.path; }) }, function (r) { OS.sending = null; note(r || 'That did not work.', OS.drive.fix(r)); });
  });
}
function newFolder() { change({ do: 'new_folder', to: (at ? at + '/' : '') + 'New folder' }, null, function (m) { var f = list.filter(function (x) { return x.path === m[0]; })[0]; note(''); if (f) rename(f); }); }
function rename(f) {   // in its own line; Enter keeps it, Escape leaves it
  var b = row(f.path); if (!b) return; var w = b.parentNode, i = el('input', 'field'), over = false, dot = f.kind === 'folder' ? -1 : f.name.lastIndexOf('.'); naming = true; w.classList.add('naming');
  i.type = 'text'; i.value = f.name; i.spellcheck = false; i.setAttribute('aria-label', 'New name'); var pic = icon(f.kind === 'folder' ? 'docs' : KINDS[f.kind] || 'file'); w.textContent = ''; w.appendChild(pic); w.appendChild(i); i.focus(); i.setSelectionRange(0, dot > 0 ? dot : f.name.length);
  function end(keep) { if (over) return; over = true; naming = false; var n = i.value.trim(); if (!keep || !n || n === f.name) return again([f.path]); change({ do: 'rename', paths: [f.path], name: n }); }
  i.onkeydown = function (e) { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); }; i.onblur = function () { end(true); };
}

// ---------------------------------------------------------------- the menu
function menu(e, f) {
  e.preventDefault(); e.stopPropagation(); if (naming || !$('find-file')) return; if (!f) pick([]); else if (!chosen[f.path]) { pick([f.path]); anchor = f.path; }
  var l = picked(), one = l.length === 1 && l[0], bin = /^Bin(\/|$)/.test(at) && !words, stay = l.some(function (x) { return x.stays; }), dirs = l.some(function (x) { return x.kind === 'folder'; }), inTo = one && one.kind === 'folder' && !one.closed && one.path !== 'Bin';
  if (bin) return OS.menu(e.clientX, e.clientY, l.length ? [one && ['Open', function () { open(one); }], ['Put back', function () { change({ do: 'put_back', paths: l.map(function (x) { return x.path; }) }, function (m) { return m.length === 1 ? names(m) + ' is back in ' + called(folder(m[0])) + '.' : m.length + ' items are back where they were.'; }); }, at !== 'Bin'], '-', ['Copy', function () { take('copy', l); }]] : [['Select all', all, !list.length]]);
  var pasteTo = inTo ? one.path : at, fresh = ['New folder', newFolder, closed], glue = [inTo && clip ? 'Paste into \u201c' + one.name.slice(0, 24) + (one.name.length > 24 ? '\u2026' : '') + '\u201d' : 'Paste', function () { paste(pasteTo); }, !clip || !inTo && closed];
  if (!l.length) return OS.menu(e.clientX, e.clientY, [fresh, glue, '-', ['Select all', all, !list.length], ['Sort by\u2026', function () { sorts(e.clientX, e.clientY); }]]);
  OS.menu(e.clientX, e.clientY, [l.length > 1 && l.length + ' selected', one && ['Open', function () { open(one); }], l.some(OS.attach.good) && ['Ask Maya about ' + (one ? 'it' : 'them'), function () { OS.attach.add(l); }], one && OS.canChoose(one) && ['Open with\u2026', function () { OS.openWith(one, e.clientX, e.clientY, open); }], one && words && ['Show in its folder', function () { var p = one.path; browse(folder(p)); again([p]); }], '-',
    one && ['Rename', function () { rename(one); }, stay], ['Duplicate', function () { change({ do: 'copy', paths: l.map(function (x) { return x.path; }) }); }, stay || !words && closed], '-',
    ['Copy', function () { take('copy', l); }], ['Cut', function () { take('move', l); }, stay], glue, '-', fresh, ['Send to Google Drive', function () { toDrive(l); }, dirs], OS.backup.menu(l), '-', ['Put in the bin', function () { toBin(l); }, stay]]);
}
function all() { pick(list.map(function (f) { return f.path; })); }
document.addEventListener('keydown', function (e) {   // the keys of a Mac, while the list is in use
  var s = $('shelf'); if (P.shown() !== 'docs' || !s || !$('find-file') || naming) return; var a = document.activeElement, k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey, l = picked(), f = a && a.f;
  if (ctrl && k === 'f' && $('right').contains(a)) { e.preventDefault(); return $('find-file').focus(); }
  if (!s.contains(a)) return; if (!l.length && f) l = [f]; var stay = l.some(function (x) { return x.stays; }), bin = /^Bin(\/|$)/.test(at) && !words;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { var r = Array.prototype.slice.call(s.querySelectorAll('.file')), i = r.indexOf(a) + (e.key === 'ArrowDown' ? 1 : -1); if (r[i]) { r[i].focus(); if (e.shiftKey && f && r[i].f) pick(Object.keys(chosen).concat([f.path, r[i].f.path])); } }
  else if (e.key === 'Escape' && Object.keys(chosen).length) pick([]);
  else if (ctrl && k === 'a') all(); else if (ctrl && k === 'c' && l.length) take('copy', l); else if (ctrl && k === 'x' && l.length && !stay && !bin) take('move', l); else if (ctrl && k === 'v' && clip && !closed) paste(at);
  else if (e.key === 'F2' && l.length === 1 && !stay && !bin) rename(l[0]); else if ((e.key === 'Delete' || e.key === 'Backspace' && ctrl) && l.length && !stay && !bin) toBin(l);
  else if (e.key === 'ContextMenu' && a.getBoundingClientRect && f) { var b = a.getBoundingClientRect(); menu({ clientX: b.left + 40, clientY: b.bottom - 6, preventDefault: function () {}, stopPropagation: function () {} }, f); }
  else return; e.preventDefault();
});

// ---------------------------------------------------------------- dragging: onto a folder, a part of the path at the top, the bin, the Drive, or the chat
function grab(e, f) { if (e.button || f.stays || /^Bin(\/|$)/.test(at) && !words || e.ctrlKey || e.shiftKey || e.metaKey) return; drag = { f: f, x: e.clientX, y: e.clientY, ghost: null, to: null }; }
function target(e) { var n = document.elementFromPoint(e.clientX, e.clientY); while (n && n.into === undefined && n !== document.body) n = n.parentNode; return n && n.into !== undefined && n.into !== null ? n : null; }
function fits(t) { return t && (t.into === '@maya' ? picked().some(OS.attach.good) : t.into === '@drive' ? !picked().some(function (f) { return f.kind === 'folder'; }) : t.into !== 'Maya' && !/^Maya\//.test(t.into) && picked().every(function (f) { return t.into !== f.path && t.into.indexOf(f.path + '/') !== 0 && t.into !== folder(f.path); })); }
document.addEventListener('pointermove', function (e) {
  if (!drag) return; if (!(e.buttons & 1)) return drop(null);
  if (!drag.ghost) { if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 8) return; if (!chosen[drag.f.path]) pick([drag.f.path]); drag.ghost = el('div', 'ghost'); document.body.appendChild(drag.ghost); document.documentElement.classList.add('dragging'); drag.roll = setInterval(roll, 40); }
  drag.px = e.clientX; drag.py = e.clientY; var t = target(e); if (!fits(t)) t = null; if (drag.to && drag.to !== t) drag.to.classList.remove('drop'); if (t) t.classList.add('drop'); drag.to = t; drag.copy = e.ctrlKey || e.metaKey;
  drag.ghost.textContent = names(Object.keys(chosen)) + (t ? t.into === '@maya' ? ' \u2192 show Maya' : t.into === '@drive' ? ' \u2192 Google Drive' : (drag.copy && t.into !== 'Bin' ? ' \u2192 copy to ' : ' \u2192 ') + called(t.into) : ''); drag.ghost.style.transform = 'translate(' + (e.clientX + 14) + 'px,' + (e.clientY + 12) + 'px)';
});
function roll() { var s = $('shelf'); if (!drag || !s) return; var r = s.getBoundingClientRect(); if (drag.px > r.left && drag.py < r.top + 36 && drag.py > r.top - 30) s.scrollTop -= 12; else if (drag.px > r.left && drag.py > r.bottom - 36) s.scrollTop += 12; }
function drop(to) {
  var d = drag; drag = null; if (!d || !d.ghost) return; clearInterval(d.roll); d.ghost.remove(); document.documentElement.classList.remove('dragging'); if (d.to) d.to.classList.remove('drop'); dragged = Date.now();
  if (!to) return; var l = picked(); if (to.into === '@maya') OS.attach.add(l); else if (to.into === '@drive') toDrive(l); else if (to.into === 'Bin') toBin(l); else put(d.copy ? 'copy' : 'move', l.map(function (f) { return f.path; }), to.into);
}
document.addEventListener('pointerup', function () { if (drag) drop(drag.to); }); document.addEventListener('pointercancel', function () { drop(null); });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && drag && drag.ghost) { e.preventDefault(); e.stopPropagation(); drop(null); } }, true);

// ---------------------------------------------------------------- one file, opened here
function show(path, text, said) {
  var r = OS.ask(text ? 'viewText' : 'view', [path]), d = shelfPane(), page = el('div'), n; page.id = 'page'; watched = path; at = folder(path); trail(path);
  if (r.kind === 'text') n = el('pre', '', r.text);
  else if (r.kind === 'picture') { n = el('img'); n.src = r.url; n.alt = ''; }
  else if (r.kind === 'film' || r.kind === 'sound') { n = el(r.kind === 'film' ? 'video' : 'audio'); n.controls = true; n.src = r.url; }
  else if (r.kind === 'pdf') { n = el('iframe'); n.src = r.url; }
  else n = el('pre', '', r.text || 'I can\u2019t show this kind of file yet.');
  if (said) page.appendChild(el('p', 'small said', said)); page.appendChild(n); d.appendChild(page);
}
OS.app({ id: 'docs', name: 'Documents', icon: 'docs', open: function () { browse(at); } });
OS.on('arrived', function (a) {   // what was fetched in the browser: music and films in Media, anything else in Downloads
  var names = a.names;
  if (P.shown() === 'docs' && !watched && /^(Downloads|Media)?$/.test(at) && !words) OS.refresh(); if (OS.shelves) OS.shelves();
  OS.post('notify', ['In ' + a.where, (names.length === 1 ? names[0] + ' has arrived.' : names.length + ' files have arrived: ' + names.slice(0, 3).join(', ') + (names.length > 3 ? '\u2026' : '')) + ' Click here to ' + (names.length === 1 ? 'open it.' : 'see them.'), true, { file: names.length === 1 ? a.where + '/' + names[0] : a.where, how: 'open' }]);
});
OS.on('show', function (w) {   // another program asks for it, or a message was clicked
  if (document.body.classList.contains('cinema')) OS.player.full(false); if (w.backup) return OS.backup.open(); if (w.stick) return OS.showStick(); if (w.app) return OS.openApp(w.app); if (w.file == null) return;
  if (w.how === 'show') return OS.reveal(w.file); var f = OS.ask('about', [w.file]); if (!f || f.kind === 'folder') browse(f ? w.file : ''); else OS.openFile(f);
});
OS.on('documents', function (w) {
  if (w.sort) OS.sortFiles(w.sort, w.back); if (w.find) { var hit = OS.ask('find', [w.folder, w.find]); if (hit) return OS.openFile({ path: hit, name: name(hit) }); } else if (w.sort && !w.folder && P.shown() === 'docs' && !watched) return;
  browse({ documents: 'Documents', downloads: 'Downloads', pictures: 'Pictures', media: 'Media', music: 'Media', maya: 'Maya', bin: 'Bin' }[w.folder] || '');
});
})();
