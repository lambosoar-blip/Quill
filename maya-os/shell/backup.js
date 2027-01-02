// The backup: what Settings shows of it, the page on which things are brought back, the first start of a new stick from a backup, and
// what Maya can do with it. The work is in backup.py. In the Drive only Maya's own folder "Maya backup" is ever written in or tidied.
(function () {
'use strict';
var P = OS.panes, el = P.el, button = P.button, icon = P.icon, $ = function (id) { return document.getElementById(id); }, st = null, heard = [];
P.icons.safe = '<rect x="3" y="3.500" width="14" height="12" rx="2"/><circle cx="10" cy="9.500" r="3"/><path d="M10 6.500v1M10 11.500v1M7 9.500h1M12 9.500h1M5.500 15.500v2M14.500 15.500v2"/>';
function size(n) { return n < 1000 ? n + ' B' : n < 1e6 ? Math.round(n / 1000) + ' KB' : n < 1e9 ? (n / 1e6).toFixed(1) + ' MB' : (n / 1e9).toFixed(1) + ' GB'; }
function two(n) { return ('0' + n).slice(-2); }
function when(t) { var d = new Date(t * 1000), n = new Date(); return (d.toDateString() === n.toDateString() ? 'today' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })) + ', ' + two(d.getHours()) + ':' + two(d.getMinutes()); }
function day(t) { return new Date(t.slice(0, 10) + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }); }
function hour(t) { var d = new Date(t.slice(0, 16) + 'Z'); return two(d.getHours()) + ':' + two(d.getMinutes()); }
function look(done) { OS.hand('backupState', {}, function (s) { if (s) take(s); if (done) done(s); }); }
function take(s) { st = s; heard = heard.filter(function (f) { return f(s) !== false; }); }
OS.on('backup', take);
function secret(words) { var i = el('input', 'field'); i.type = 'password'; i.placeholder = words; i.setAttribute('aria-label', words); i.autocomplete = 'off'; return i; }

// ---------------------------------------------------------------- in Settings
var part = el('div'), asking = ''; part.id = 's-backup'; (function () { var s = $('s-sync'); s.parentNode.insertBefore(part, s); })();
function draw() {
  if (!st || part.contains(document.activeElement) && /^(INPUT)$/.test(document.activeElement.tagName)) return true; part.textContent = ''; part.appendChild(el('h3', '', 'Backup'));
  if (!st.on) return off(); var n = st.now, p = el('p', 'lead', n.state === 'going' ? 'A backup is being made: ' + n.at + ' of ' + n.of + (n.bytes ? ', ' + size(n.bytes) + ' sent' : '') + '. You can go on with your work.' : st.done ? 'The last backup is from ' + when(st.done) + ': ' + st.files + ' files, ' + size(st.size) + '. You can go back ' + (st.days > 1 ? st.days + ' days' : 'to that day') + '.' : 'The first backup begins by itself as soon as there is internet.'); part.appendChild(p);
  if (n.words || st.problem) part.appendChild(el('p', n.state === 'waiting' ? 'small' : 'problem', n.words || st.problem)); if (!st.drive) part.appendChild(el('p', 'problem', 'Google Drive is not connected, so nothing goes there.'));
  var r = el('p'); if (!st.drive) r.appendChild(button('Connect Google Drive', 'button main', function () { OS.drive.open(); }));
  var b = button('Back up now', 'button', function () { b.disabled = true; OS.hand('backupNow', {}, function () { look(); }); }); b.disabled = n.state === 'going' || !st.drive; r.appendChild(b); r.appendChild(document.createTextNode(' ')); r.appendChild(button('Bring something back', 'button', function () { back(); })); part.appendChild(r);
  if (st.chosen.length) { var c = el('div', 'kept-list'); c.appendChild(el('p', 'small', 'Besides your texts and what I keep for you, you chose these:')); st.chosen.forEach(function (x) { var l = el('p', 'small'); l.appendChild(el('b', '', x.split('/').pop())); l.appendChild(document.createTextNode(' ')); l.appendChild(button('Leave it out', 'link', function () { OS.hand('backupChoose', { paths: [x], yes: false }, function () { look(); }); })); c.appendChild(l); }); part.appendChild(c); }
  if (st.big.length) part.appendChild(el('p', 'small', 'Too large, so not in it: ' + st.big.map(function (x) { return x.split('/').pop(); }).join(', ') + '.'));
  var more = el('p', 'small'); part.appendChild(more); more.appendChild(button('Another password', 'link', function () { asking = asking === 'word' ? '' : 'word'; draw(); })); more.appendChild(button('Switch it off', 'link', function () { asking = asking === 'off' ? '' : 'off'; draw(); }));
  if (asking === 'word') word('The pieces that are in the Drive stay, and only the new password opens them then.', 'Use the new one', 'backupPassword');
  if (asking === 'off') { part.appendChild(el('p', 'small', 'What is in the Drive stays there until you remove it.')); var o = el('p'); o.appendChild(button('Switch off, and leave it there', 'button', function () { asking = ''; OS.hand('backupOff', {}, function () { look(); }); })); o.appendChild(document.createTextNode(' ')); var g = button('Switch off and remove it from the Drive', 'button', function () { if (!g.sure) { g.sure = true; g.textContent = 'Really remove the whole backup?'; return; } asking = ''; OS.hand('backupAway', {}, function (bad) { if (bad) OS.post('notify', ['Backup', bad, true]); look(); }); }); o.appendChild(g); part.appendChild(o); }
  part.appendChild(what());
  return true;
}
function what() { return el('p', 'small', 'In it: the texts in Documents and all that you wrote in Quill, our conversation, your notes, contacts and tasks, my settings, and your apps from Easel. Not in it: music, films, pictures, Downloads, and Firefox. To add another file, right-click it in Documents and choose \u201cKeep in the backup\u201d. In your Drive I add, replace and remove files only in my own folder, \u201cMaya backup\u201d. Everything else there stays as it is.'); }
function off() {
  part.appendChild(el('p', 'lead', 'If this stick is lost or breaks, a new one can have your texts and all that I know again. Once a day what has changed goes to your Google Drive, locked here before it leaves. The last seven days stay there.'));
  if (!st.drive) { part.appendChild(el('p', '', 'It needs your Google Drive, which is not connected yet.')); part.appendChild(button('Connect Google Drive', 'button main', function () { OS.drive.open(); })); part.appendChild(what()); return true; }
  word('', 'Switch the backup on', st.had ? 'backupPassword' : 'backupOn'); part.appendChild(what()); return true;
}
function word(text, label, act) {
  var box = el('div', 'backup-word'), a = secret('A password for the backup'), b = secret('The same again'), bad = el('p', 'problem'); if (text) box.appendChild(el('p', 'small', text));
  box.appendChild(a); box.appendChild(b); box.appendChild(el('p', 'small', 'Write it down on paper. Without it nobody can open the backup, not Google, and not me.')); box.appendChild(bad);
  var go = button(label, 'button main', function () {
    if (a.value !== b.value) { bad.textContent = 'The two are not the same.'; return; } go.disabled = true; bad.textContent = '';
    OS.hand(act, { word: a.value }, function (r) { go.disabled = false; if (r == null || r) { bad.textContent = r || 'It did not work.'; return; } a.value = b.value = ''; asking = ''; a.blur(); b.blur(); go.blur(); look(draw); });
  }); box.appendChild(go); b.onkeydown = a.onkeydown = function (e) { if (e.key === 'Enter') go.click(); }; part.appendChild(box);
}
heard.push(function () { draw(); });
function settings() { Maya.go('settings'); look(function () { draw(); part.scrollIntoView({ block: 'start' }); }); }
document.querySelector('[data-view=settings]').addEventListener('click', function () { look(draw); });

// ---------------------------------------------------------------- bringing things back, one by one
var pane = null, now = null;   // now: { set, day, r: what is in it }
function back() {
  P.open('backup', 'Bring back from the backup', function (p) { pane = p.body; }); pane.textContent = ''; pane.appendChild(el('p', 'small pad', 'Looking in your Drive\u2026'));
  OS.hand('backupSets', {}, function (r) {
    pane.textContent = ''; if (!r || r.problem || !r.list.length) { pane.appendChild(el('p', r && r.problem ? 'problem pad' : 'empty pad', r ? r.problem || 'There is no backup in your Drive yet.' : 'It did not work.')); return; }
    var head = el('div', 'back-head'), rest = el('div', 'back-rest'); pane.appendChild(head); pane.appendChild(rest); days(head, r.list, function (s, d) { open(rest, s, d); });
  });
}
function days(head, list, chosen) {   // which backup, and which day
  var s = el('select'), flat = []; s.setAttribute('aria-label', 'Which backup'); list.forEach(function (x) { x.days.forEach(function (d) { flat.push([x, d]); var o = el('option', '', day(d[0]) + ', ' + hour(d[2]) + (list.length > 1 ? x.mine ? ' (this stick)' : ' (another stick, begun ' + day(x.made).replace(/^\w+,? /, '') + ')' : '')); o.value = flat.length - 1; s.appendChild(o); }); });
  s.onchange = function () { chosen(flat[+s.value][0], flat[+s.value][1]); }; head.appendChild(s); chosen(flat[0][0], flat[0][1]);
}
function key(rest, s, then) {   // the password of a backup from another stick
  if (s.open) return then(); rest.textContent = ''; var i = secret('The password of this backup'), bad = el('p', 'problem'), go = button('Open it', 'button main', function () { if (!i.value) return; go.disabled = true; bad.textContent = ''; go.textContent = 'Opening\u2026'; OS.hand('backupUnlock', { folder: s.folder, word: i.value }, function (r) { go.disabled = false; go.textContent = 'Open it'; if (r == null || r) { bad.textContent = r || 'It did not work.'; i.select(); return; } s.open = true; then(); }); });
  i.onkeydown = function (e) { if (e.key === 'Enter') go.click(); }; var b = el('div', 'backup-word'); b.appendChild(i); b.appendChild(bad); b.appendChild(go); rest.appendChild(b); i.focus();
}
function open(rest, s, d) {
  key(rest, s, function () {
    rest.textContent = ''; rest.appendChild(el('p', 'small', 'Opening it\u2026'));
    OS.hand('backupLook', { folder: s.folder, id: d[1], name: d[3] }, function (r) { rest.textContent = ''; if (!r || r.problem) { rest.appendChild(el('p', 'problem', r ? r.problem : 'It did not work.')); return; } show(rest, s, d, r); });
  });
}
function show(rest, s, d, r) {
  var find = el('input', 'field'), list = el('div', 'back-list'), word_ = el('p', 'file-note'), go = button('Bring back', 'button main', bring), sure = {}; find.type = 'text'; find.placeholder = 'Find a text by its name'; find.spellcheck = false; find.setAttribute('aria-label', 'Find a text by its name'); rest.appendChild(find); rest.appendChild(list);
  var l = r.texts.sort(function (a, b) { return b.at - a.at; });
  function fill() {
    list.textContent = ''; var w = find.value.toLowerCase().trim(); l.filter(function (f) { return !w || f.path.toLowerCase().indexOf(w) >= 0; }).slice(0, 400).forEach(function (f) {
      var a = el('label', 'check'), i = el('input'), parts = f.path.split('/'); i.type = 'checkbox'; i.checked = !!sure[f.path]; i.onchange = function () { if (i.checked) sure[f.path] = true; else delete sure[f.path]; count(); }; a.appendChild(i); a.appendChild(el('b', '', parts.pop())); a.appendChild(el('span', '', parts.join(' / ') + ' \u00b7 ' + when(f.at))); list.appendChild(a); });
    if (!list.childNodes.length) list.appendChild(el('p', 'small', 'Nothing with that name.'));
  }
  function count() { var n = Object.keys(sure).length; go.disabled = !n; go.textContent = n > 1 ? 'Bring ' + n + ' back' : 'Bring back'; }
  function bring() {
    go.disabled = true; word_.textContent = 'Bringing back\u2026'; var mine = function (x) { if (!word_.isConnected) return false; if (x.now.state === 'back' && x.now.of) word_.textContent = 'Bringing back: ' + x.now.at + ' of ' + x.now.of; else if (x.now.words) word_.textContent = x.now.words; }; heard.push(mine);
    OS.hand('backupBring', { folder: s.folder, id: d[1], name: d[3], paths: Object.keys(sure) }, function (x) {
      heard = heard.filter(function (f) { return f !== mine; }); word_.textContent = ''; sure = {}; fill(); count(); if (!x) { word_.textContent = 'It did not work.'; return; }
      var t = []; if (x.done && x.done.length) t.push(x.done.length === 1 ? '\u201c' + x.done[0].split('/').pop() + '\u201d is back in ' + (x.done[0].split('/').slice(0, -1).join(' / ') || 'My files') + '.' : x.done.length + ' are back where they were. One that has changed since stays, and the old one lies beside it.'); if (x.same && x.same.length) t.push(x.same.length === 1 ? '\u201c' + x.same[0].split('/').pop() + '\u201d is here already, just the same.' : x.same.length + ' are here already, just the same.'); if (x.bad && x.bad.length) t.push('Not found in the backup: ' + x.bad.join(', ') + '.'); if (x.problem) t.push(x.problem);
      word_.textContent = t.join(' '); if (x.done && x.done.length) { word_.appendChild(document.createTextNode(' ')); word_.appendChild(button('Show', 'link', function () { OS.reveal(x.done[0]); })); } if (OS.step) OS.step.wrote();
    });
  }
  rest.appendChild(word_); var row = el('p', 'back-go'); row.appendChild(go); rest.appendChild(row); find.oninput = fill; fill(); count();
  if (r.notes || r.contacts) { var more = el('p', 'small'); more.appendChild(document.createTextNode('Also in it: ')); if (r.notes) more.appendChild(button('notes that are gone now', 'link', function () { notes(s, d, function (t) { word_.textContent = t; }); })); if (r.notes && r.contacts) more.appendChild(document.createTextNode(', ')); if (r.contacts) more.appendChild(button('contacts that are gone now', 'link', function () { people(s, d, function (t) { word_.textContent = t; }); })); more.appendChild(document.createTextNode('. A click adds them again; the ones you have stay as they are.')); rest.appendChild(more); }
}
function old(s, d, what, done) { OS.hand('backupOld', { folder: s.folder, id: d[1], name: d[3], what: what }, function (r) { var v = null; try { v = JSON.parse(r.text); } catch (e) {} done(v, r ? r.problem || 'There are none in it.' : 'It did not work.'); }); }
function notes(s, d, done) {
  old(s, d, 'notes', function (l, no) {
    if (!Array.isArray(l)) return done(no); OS.stickies.step.list().then(function (h) { var have = h.items.map(function (i) { return i.l; }), all = OS.stickies.all(); l = l.filter(function (n) { return n && typeof n.text === 'string' && n.text.trim() && have.indexOf(n.id) < 0 && all.indexOf(n.text) < 0; });
      (function next(i) { if (i >= l.length) { if (l.length && OS.step) OS.step.wrote(); return done(l.length ? l.length === 1 ? 'One note is back in Notes.' : l.length + ' notes are back in Notes.' : 'No note of that day is missing.'); } OS.stickies.step.write(null, { body: JSON.stringify([l[i].text, l[i].colour]), at: l[i].at, made: l[i].made }, { id: l[i].id }).then(function () { next(i + 1); }); })(0); });
  });
}
function people(s, d, done) {
  old(s, d, 'contacts', function (c, no) {
    if (!c || !Array.isArray(c.people)) return done(no); OS.contacts.open(); if (!OS.contacts.ready()) return done('The contacts could not be read just now.'); old(s, d, 'faces', function (f) { var n = 0; c.people.forEach(function (x) { if (!x || OS.contacts.get(x.id) || OS.contacts.twin({ name: x.name || '', emails: x.emails || [] })) return; if (f && f[x.id]) x.photo = f[x.id]; if (!OS.contacts.put(x).bad) n++; }); done(n ? n === 1 ? 'One contact is back in Carnet.' : n + ' contacts are back in Carnet.' : 'No contact of that day is missing.'); });
  });
}

// ---------------------------------------------------------------- a new stick begins from a backup (begin.js shows this at the first start)
function begin(box, leave) {
  function page(title, words) { box.textContent = ''; box.appendChild(el('h1', '', title)); if (words) box.appendChild(el('p', '', words)); var b = el('p', 'problem'); b.id = 'back-bad'; return b; }
  function no() { var b = button('Go back', 'link', leave); return b; }
  function first() {
    page('From your backup', 'One moment\u2026'); OS.hand('driveState', {}, function (s) { if (!s) s = { problem: 'Google Drive did not start.' }; if (!s.key) return google(s); if (!s.on) return join(s); choose(); });
  }
  function google(s) {
    var bad = page('Your key for Google Drive', 'The backup lies in your Google Drive, and I need the key with which you connected it. It is the file whose name begins with client_secret. If you don\u2019t have it any more, Google makes a new one for free.'), row = el('div', 'adder'), i = el('input', 'field secret'), go = button('Save', 'button main', function () { if (i.value.trim()) OS.hand('driveKey', { text: i.value }, done); });
    function done(r) { if (r == null || r) bad.textContent = r || 'It did not work.'; else first(); }
    (s.files || []).forEach(function (f) { box.appendChild(button('Use ' + f.split('/').pop().slice(0, 34), 'button main', function () { OS.hand('driveKey', { path: f }, done); })); });
    i.type = 'text'; i.autocomplete = 'off'; i.spellcheck = false; i.placeholder = 'Paste what is in the file'; i.setAttribute('aria-label', 'The key from Google'); i.onkeydown = function (e) { if (e.key === 'Enter') go.click(); }; row.appendChild(i); row.appendChild(go); box.appendChild(row); box.appendChild(bad);
    box.appendChild(el('p')).appendChild(button('Google\u2019s page for keys', 'button', function () { OS.post('web', ['https://console.cloud.google.com/auth/overview/personal']); })); box.appendChild(no());
  }
  function join(s) {
    var bad = page('Connect your Google Drive', 'Google\u2019s page opens in Firefox. Choose your account, tick both boxes, and come back here: rest the mouse at the top of the screen, in the middle, and click the M.'), c = button('Connect', 'button main', function () {
      c.disabled = true; c.textContent = 'Waiting for Google\u2026'; bad.textContent = ''; OS.hand('driveConnect', {}, function (r) { OS.post('front'); if (r == null || r) { c.disabled = false; c.textContent = 'Connect'; bad.textContent = r === 'stopped' ? '' : r || 'It did not work.'; } else choose(); }); });
    if (s.problem) bad.textContent = s.problem; box.appendChild(el('p')).appendChild(c); box.appendChild(bad); box.appendChild(button('Use another key', 'link', function () { OS.hand('driveDropKey', {}, first); })); box.appendChild(document.createTextNode('  ')); box.appendChild(no());
  }
  function choose() {
    page('From your backup', 'Looking in your Drive\u2026'); OS.hand('backupSets', {}, function (r) {
      if (!r || r.problem || !r.list.length) { var b = page('From your backup', r && !r.problem ? 'There is no backup in this Drive.' : ''); b.textContent = r ? r.problem || '' : 'It did not work.'; box.appendChild(b); box.appendChild(button('Look again', 'button', first)); box.appendChild(el('p')).appendChild(no()); return; }
      page('Which day?', 'The newest is usually right. All your texts and all that I knew on that day come to this stick.'); var head = el('p'), rest = el('div'), bad = el('p', 'problem'), at = null, go = button('Bring everything back', 'button main', function () { key(rest, at[0], function () { rest.textContent = ''; whole(at[0], at[1]); }); });
      box.appendChild(head); box.appendChild(rest); box.appendChild(bad); box.appendChild(go); box.appendChild(el('p')).appendChild(no()); days(head, r.list, function (s, d) { at = [s, d]; rest.textContent = ''; });
    });
  }
  function whole(s, d) {
    var bad = page('Bringing everything back', 'This takes a few minutes, longer on a slow line. If the line breaks off, it goes on by itself.'), bar = el('div', 'bar'), fill = el('i'), w = el('p', 'small'); bar.appendChild(fill); box.appendChild(bar); box.appendChild(w); box.appendChild(bad);
    heard.push(function (x) { if (!w.isConnected) return false; if (x.now.of) { fill.style.width = Math.round(100 * x.now.at / x.now.of) + '%'; w.textContent = x.now.words || x.now.at + ' of ' + x.now.of; } });
    OS.hand('backupBring', { folder: s.folder, id: d[1], name: d[3], everything: true }, function (x) {
      if (!x || x.problem) { bad.textContent = x ? x.problem : 'It did not work.'; box.appendChild(button('Try again', 'button main', function () { whole(s, d); })); box.appendChild(el('p')).appendChild(no()); return; }
      page('Everything is back.', x.done.length + ' text' + (x.done.length === 1 ? '' : 's') + ', our conversation, your notes, contacts and tasks.' + (x.bad.length ? ' Missing in the backup: ' + x.bad.join(', ') + '.' : '')); box.appendChild(el('p', 'small', 'This stick makes no backup yet: choose a password for it in Settings, under Backup. Mail and the link with your iPhone are connected anew too, where they were before.')); box.appendChild(button('Go on', 'button main', function () { OS.post('reopen'); }));
    });
  }
  first();
}

// ---------------------------------------------------------------- what Maya can do with it (the tool is in hands.js)
OS.backupUse = function (a, done, offer) {
  if (a.do === 'state') return OS.hand('backupWords', {}, done);
  if (a.do === 'now') return look(function (s) { if (!s || !s.on) { settings(); return done('The backup is not switched on yet. Settings are open at Backup, where the user chooses a password for it' + (s && s.drive ? '.' : '; Google Drive has to be connected first.')); } OS.hand('backupNow', {}, function (r) { done(r || 'A backup is being made now. It goes on by itself, and Settings shows how far it is.'); }); });
  if (a.do === 'bring_back') { back(); return done('The page for it is open beside you. The user chooses the day and the texts there.'); }
  if (a.do === 'keep_file' || a.do === 'leave_file_out') { var p = [].concat(a.paths || []).map(String).filter(Boolean); if (!p.length) return done('Which files? Find their paths with find_files first.'); return OS.hand('backupChoose', { paths: p, yes: a.do === 'keep_file' }, function (r) { done(r ? (r.done.length ? (a.do === 'keep_file' ? 'In the backup from now on: ' : 'Not in the backup any more: ') + r.done.join(', ') + '. ' : '') + r.bad + (r.on ? '' : ' The backup itself is not switched on yet; that is in Settings, under Backup.') : ''); }); }
  settings(); done('Settings are open at Backup. Switching it on needs a password that the user types there, never in the chat.');
};
OS.backup = { open: settings, back: back, begin: begin, menu: function (l) {   // for the menu of files: [words, act] or null
  if (!l.length || l.some(function (f) { return f.kind === 'folder'; }) || !st) return null; var kept = l.every(function (f) { return st.chosen.indexOf(f.path) >= 0; }), by = l.every(function (f) { return /^Documents\//.test(f.path) && /\.(docx?|odt|rtf|txt|md|markdown|tex)$/i.test(f.path); });
  return by && !kept ? ['In the backup by itself', function () {}, true] : [kept ? 'Leave out of the backup' : 'Keep in the backup', function () { OS.hand('backupChoose', { paths: l.map(function (f) { return f.path; }), yes: !kept }, function (r) { look(); OS.fileNote(r ? r.bad || (kept ? 'Not in the backup any more.' : 'In the backup from now on.' + (r.on ? '' : ' The backup is not switched on yet.')) : 'That did not work.', r && !r.on ? ['Switch it on', settings] : null); }); }];
} };
setTimeout(function () { look(draw); }, 1500);
})();
