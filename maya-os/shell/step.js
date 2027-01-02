// Notes and Quill's texts in step with the iPhone, on Maya OS: when it runs, how a text becomes a file and back, and what Settings
// shows. What is done is decided in ../../maya/src/step.js, the same file as on the iPhone; the files are in step.py. It goes with the
// sync of the conversation, in a locker of its own, so that an older Maya on another device is not disturbed by it.
(function () {
'use strict';
var P = OS.panes, el = P.el, button = P.button, $ = function (id) { return document.getElementById(id); };
var wants = { s: true, q: false }; try { wants = Object.assign(wants, JSON.parse(OS.ask('read', ['step-wants.json'])) || {}); } catch (e) {}
var main = { on: false, code: '', last: 0 }, shown = true, lastRun = 0, soon = 0, turn = 0, all = [], marks = {}, waits = {}, allowed = {}, step = null;
function hand(name, args) { return new Promise(function (done, fail) { OS.hand(name, args || {}, function (r) { if (r === null && !/^(stepGet|textRead)$/.test(name)) fail(new Error(name + ': no answer')); else done(r); }); }); }
function easy(act) { return function () { var a = arguments, done = a[a.length - 1], r = function () { done(act.apply(null, a)); }; if (++turn % 8) r(); else setTimeout(r, 0); }; }   // so that the page lives on while a novel is locked

// ---------------------------------------------------------------- a text as a file and as a page. Quill's own reader and writer do it, in a page of Quill that nobody sees.
var mill = null, idle = 0;
function quill() {
  clearTimeout(idle); idle = setTimeout(function () { if (mill) { mill.frame.remove(); mill = null; } }, 180000); if (mill) return mill.ready;
  var f = el('iframe'); f.style.display = 'none'; f.src = 'quill/convert.html'; mill = { frame: f }; document.body.appendChild(f);
  return mill.ready = new Promise(function (done, fail) { var n = 0; (function look() { var w = f.contentWindow; if (w && w.quillReady && w.quillTest) done(w); else if (++n > 600) { mill.frame.remove(); mill = null; fail(new Error('Quill did not open')); } else setTimeout(look, 50); })(); });
}
function bytes(b64) { var s = atob(b64), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
function base64(b) { var s = ''; for (var i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return btoa(s); }
// Only what a text may hold: nothing that runs, and nothing that is fetched from elsewhere.
var GOOD = /^(P|DIV|H[1-6]|BLOCKQUOTE|PRE|LI|UL|OL|B|I|U|S|BR|STRONG|EM|SPAN|SUB|SUP|A|IMG|FONT|STRIKE|DEL|INS|MARK|CODE|SMALL|TABLE|TBODY|THEAD|TR|TD|TH|HR|CENTER)$/;
function clean(html) {
  var page = new DOMParser().parseFromString(String(html), 'text/html'), L = ['font-family', 'font-size', 'font-weight', 'font-style', 'color', 'background-color', 'text-align', 'text-decoration', 'text-decoration-line', 'vertical-align', 'break-before', 'margin-left', 'width', 'height'];
  Array.prototype.slice.call(page.body.querySelectorAll('*')).forEach(function (e) {
    if (!GOOD.test(e.tagName)) { if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE|SVG|LINK|META|BASE|FORM|INPUT|BUTTON|VIDEO|AUDIO|TITLE|MATH)$/i.test(e.tagName)) e.remove(); else e.replaceWith.apply(e, Array.prototype.slice.call(e.childNodes)); return; }
    var keep = []; Array.prototype.slice.call(e.attributes).forEach(function (a) {
      if (a.name === 'src' && e.tagName === 'IMG' && /^data:image\/(png|jpe?g|gif|bmp|webp);base64,[\w+\/=\s]+$/i.test(a.value) || a.name === 'href' && e.tagName === 'A' && /^(https?:|mailto:)/i.test(a.value) || /^(width|height|color|size|face|align|start|data-level|class)$/.test(a.name) && /^[\w #.,%-]{1,80}$/.test(a.value)) keep.push([a.name, a.value]);
    });
    var look = L.map(function (k) { return [k, e.style.getPropertyValue(k)]; }).filter(function (x) { return x[1] && !/url|expression/i.test(x[1]); });
    Array.prototype.slice.call(e.attributes).forEach(function (a) { e.removeAttribute(a.name); }); keep.forEach(function (x) { e.setAttribute(x[0], x[1]); }); look.forEach(function (x) { e.style.setProperty(x[0], x[1]); });
    if (e.tagName === 'IMG' && !e.getAttribute('src')) e.remove();
  });
  return page.body;
}
function toPage(ext, data) { return quill().then(function (w) { return w.quillTestRead(ext, new w.Uint8Array(data)).then(function (b) { return written(w, b); }); }); }
// What Quill would put into its page, without putting it there: placing the cursor in a novel takes an old computer half a minute, and nobody looks at this page.
function written(w, blocks) {
  var e = w.document.getElementById('editor'), html, t = w.document.createElement('template'); Object.defineProperty(e, 'innerHTML', { configurable: true, set: function (v) { html = v; throw new Error('enough'); } });
  try { w.quillTest.setContent(blocks); } catch (x) { if (html === undefined) throw x; } finally { delete e.innerHTML; }
  t.innerHTML = html; return t.innerHTML || '<p><br></p>';
}
function toFile(ext, html) {
  return quill().then(function (w) {
    var e = w.document.getElementById('editor'), b = clean(html); e.innerHTML = '';
    Array.prototype.slice.call(b.childNodes).forEach(function (n) { if (n.nodeType === 1 || n.nodeType === 3 && n.nodeValue.trim()) e.appendChild(w.document.adoptNode(n)); });
    var walk = w.document.createTreeWalker(e, 4), gone = [], n; while ((n = walk.nextNode())) if (/^(UL|OL|BLOCKQUOTE|TABLE|TBODY|TR)$/.test(n.parentNode.tagName) && !n.nodeValue.trim()) gone.push(n); gone.forEach(function (x) { x.remove(); });
    Array.prototype.forEach.call(e.querySelectorAll('div,blockquote,center'), function (d) { if (!d.querySelector('p,h1,h2,h3,h4,h5,h6,ul,ol,div,blockquote')) { var p = w.document.createElement('p'); if (d.style.textAlign) p.style.textAlign = d.style.textAlign; while (d.firstChild) p.appendChild(d.firstChild); d.replaceWith(p); } });   // a new line on the iPhone is a div
    var blocks = w.quillTest.currentBlocks(); e.innerHTML = '';
    return Promise.resolve(w.quillTestWrite(ext, blocks)).then(function (d) { return new Uint8Array(d); });
  });
}
var bare = MayaStep.words;

// ---------------------------------------------------------------- the texts
function open() { var w = OS.quillWindow(), q = w && w.QuillOS; return q && q.path ? { q: q, path: q.path(), dirty: q.dirty(), seen: P.shown() === 'quill' } : null; }
function atHand(l) { var o = open(), m = marks[l]; return o && m && o.path === m.path ? o : null; }   // this one is open in Quill now
// While it is being written and saved again and again, a text goes out in a pause, or every ten minutes: reading a novel takes an old computer a moment.
var out = {};
function writing(l) { var o = atHand(l), yes = !!o && !allowed[l] && o.seen && o.q.idle() < 20000 && Date.now() - (out[l] || 0) < 600000; if (!yes) out[l] = Date.now(); return yes; }
function busy(l) { var o = atHand(l); return !!o && (o.dirty || o.seen) && !allowed[l]; }
function held() { var o = open(), l = o && Object.keys(waits).filter(function (k) { return marks[k] && marks[k].path === o.path; })[0]; if (o) o.q.waits(l ? waits[l].gone ? 'This text was removed on your iPhone.' : 'This text was changed on your iPhone.' + (o.dirty ? ' Yours has words that are not saved, so both will be kept.' : '') : '', l && (waits[l].gone ? 'Close it here too' : 'Show the new one'), function () { o.q.saved().then(function (ok) { if (!ok) return; allowed[l] = true; run().then(function () { delete allowed[l]; }); }); }); }
var texts = {
  keeps: true, id: function (l) { return String(l); },
  list: function () { return hand('texts').then(function (r) { marks = {}; r.items.forEach(function (i) { marks[i[0]] = { path: i[1], mark: i[2] }; }); return { items: r.items.map(function (i) { return { l: i[0], m: i[2], busy: writing(i[0]) }; }), gone: r.gone, lost: r.lost }; }); },
  read: function (l) { return hand('textRead', { l: l }).then(function (r) { if (!r) return null; marks[l] = { path: r.path, mark: r.mark }; return toPage(r.ext, bytes(r.data)).then(function (h) { return { body: h, words: bare(h), title: r.name, at: r.at, made: r.made }; }); }); },
  held: function (l) { return busy(l); },
  write: function (l, x, info) {
    var m = l && marks[l], ext = m ? /\.([^.]+)$/.exec(m.path)[1].toLowerCase() : 'docx', o = l && atHand(l);
    if (l && busy(l)) { waits[l] = {}; held(); return Promise.resolve('hold'); }
    function file() { return toFile(ext, x.body).then(function (d) { return toPage(ext, d).then(function (h) { var whole = bare(h) === bare(x.body); if (whole && (!/^(txt|md)$/.test(ext) || plain(x.body))) return d; if (ext === 'docx') throw new Error('\u201c' + x.title + '\u201d holds something that a Word file would lose, so it was left as it is'); ext = 'docx'; return file(); }); }); }   // what the kind of file can't hold becomes a Word file
    return file().then(function (d) {
      if (!l || busy(l)) { if (l) { waits[l] = {}; held(); return 'hold'; } }
      return hand('textWrite', { l: l || '', data: base64(d), ext: ext, title: info.copy ? name(x.title) : x.title || '', was: m ? m.mark : '', keep_old: true, beside: info.copy || '', ident: info.lost || info.id || '' }).then(function (r) {
        if (r.changed) return 'hold'; marks[r.l] = { path: r.path, mark: r.mark }; delete waits[r.l]; held(); if (o) o.q.again(r.path); if (P.shown() === 'docs') OS.refresh();
        return texts.read(r.l).then(function (y) { return { l: r.l, m: marks[r.l].mark, body: y.body, words: y.words, title: y.title }; });
      });
    });
  },
  remove: function (l) {
    var o = atHand(l); if (busy(l)) { waits[l] = { gone: true }; held(); return Promise.resolve('hold'); } if (o) o.q.empty();
    return hand('textRemove', { l: l, was: marks[l] ? marks[l].mark : '' }).then(function (ok) { if (!ok) return 'hold'; delete waits[l]; held(); if (P.shown() === 'docs') OS.refresh(); return true; });
  },
  same: function (a, b) { return Promise.resolve(bare(a.body) === bare(b.body) ? a.body === b.body ? true : 'newest' : false); }
};
function name(t) { return String(t).replace(/[\/\\:]+/g, ' '); }
function plain(html) { return !/<(b|i|u|s|h[1-6]|strong|em|img|a|sub|sup|ul|ol)\b|text-align: *(center|right|justify)|font-weight|background-color/i.test(html); }

// ---------------------------------------------------------------- the round
function said(x) {
  var n = '\u201c' + String(x.title || 'Untitled').slice(0, 60) + '\u201d', place = 'this computer';
  return { new: n + ' came from your iPhone.', gone: n + ' was removed on your iPhone, so it is ' + (x.kind === 'q' ? 'in the bin here.' : 'gone here too.'), stays: n + ' was removed on one device and changed on the other, so it stays.', both: n + ' was changed on both devices. Both versions are kept. The other one is \u201c' + x.copy + '\u201d.', big: n + ' is too big to travel (more than 4 MB). It stays on ' + place + '.', full: 'There is no room left for ' + n + ' in the shared copy. It stays on ' + place + '.' }[x.what] || '';
}
function begin() {
  if (!step) {
    step = MayaStep.keeper({
      address: OS.env.sync || '', by: 'computer', kinds: { s: OS.stickies.step, q: texts }, on: function (k) { return wants[k]; }, now: Date.now, dice: function (n) { return host.dice(n); }, log: function (l) { OS.post('log', [String(l)]); },
      hmac: function (key, code, t, done) { done(host.hmac(key || '', code || '', t)); }, lock: easy(function (enc, mac, id, w) { return host.lock(enc, mac, id, w); }), unlock: easy(function (enc, mac, id, b) { return host.unlock(enc, mac, id, b); }),
      send: function (url, body, auth, done) { OS.hand('stepSend', { url: url, body: body, auth: auth }, function (r) { r = r || [0, '']; done(r[0], r[1]); }); },
      open: function () { return hand('stepGet', { name: 'state' }).then(function (s) { return s ? JSON.stringify(s) : ''; }); }, still: 240000, save: function (t) { return hand('stepPut', { name: 'state', value: JSON.parse(t) }).then(check); },
      shelf: { get: function (n) { return hand('stepGet', { name: n }); }, put: function (n, v) { return hand('stepPut', { name: n, value: v }).then(check); }, clear: function () { return hand('stepClear'); } },
      changed: function () { if (main.seen) draw(); }, tell: function (x) { if (/both|big|full/.test(x.what)) OS.post('notify', ['Maya', said(x)]); }
    });
  }
  return step.ready().catch(function (e) { OS.post('log', ['step: ' + e]); }); // then the round says what is wrong, and tries again
}
function check(bad) { if (bad) throw new Error(bad); }
function run() { clearTimeout(soon); soon = 0; lastRun = Date.now(); if (!main.on && !step) return Promise.resolve(); return begin().then(function () { step.follow(main.on ? main.code : '', main.last); return step.cycle(); }).then(draw, function (e) { OS.post('log', ['step: ' + e]); }); }
setInterval(function () { if (main.on && Date.now() - lastRun > (shown ? 45000 : 300000)) run(); held(); }, 5000);
OS.also(function (s) { var was = main; main = { on: !!(s.sync && s.sync.on), code: s.sync && s.sync.code || '', last: s.sync && s.sync.last || 0, seen: was.seen }; if (main.on !== was.on || main.code !== was.code) setTimeout(run, 300); });
OS.step = {
  run: run, wants: wants, wrote: function () { if (!main.on) return; clearTimeout(soon); soon = setTimeout(run, 2500); }, removed: function (id) { if (step) step.removed('s', id); this.wrote(); }, state: function () { return step && step.state(); }, inside: function () { return step; },
  seen: function (yes) { if (yes && !shown && main.on) { if (step) step.wake(20000); setTimeout(run, 800); } shown = yes; }, erase: function (then) { if (step && step.state().on) step.erase(function (ok) { if (ok === false) OS.post('notify', ['Maya', 'The shared notes and texts could not be erased just now. Please try again.']); else then(); }); else then(); },
  on: function (k) { return main.on && wants[k]; }, toPage: toPage, toFile: toFile
};

// ---------------------------------------------------------------- Settings, under the sync of the conversation
var part = el('div', 'hidden'), last = el('p', 'small'), bad = el('p', 'problem'), ticks = {}, pick = el('div'), happened = el('div'), log = button('What happened lately', 'link', function () { log.open = !log.open; draw(); }); part.id = 'y-step';
[['s', 'My notes, the same here and on the iPhone'], ['q', 'My texts in Quill, the same here and on the iPhone']].forEach(function (x) { var l = el('label', 'check'), i = el('input'), p = el('p'); i.type = 'checkbox'; i.id = 'y-' + (x[0] === 's' ? 'notes' : 'texts'); ticks[x[0]] = i; i.onchange = function () { want(x[0], i.checked); }; l.appendChild(i); l.appendChild(document.createTextNode(' ' + x[1])); p.appendChild(l); part.appendChild(p); });
[pick, last, bad, log, happened].forEach(function (n) { part.appendChild(n); }); pick.id = 'y-pick'; (function () { var y = $('y-on'); if (y) y.insertBefore(part, y.lastElementChild); })();
function keep() { OS.ask('write', ['step-wants.json', JSON.stringify({ s: wants.s, q: wants.q })]); }
function want(k, yes) { if (k === 'q' && yes && !wants.q) { ticks.q.checked = false; return choose(true); } wants[k] = yes; keep(); pick.textContent = ''; draw(); run(); }
// Every text of the computer, with a tick for those that were written in Quill. What has no tick stays as it is, here and there.
function choose(first) {
  pick.textContent = ''; pick.appendChild(el('p', 'small', 'Looking for your texts\u2026'));
  Promise.all([begin().then(function () { return step.ready(); }), hand('textChoices')]).then(function (r) {
    var l = r[1], box = el('div', 'text-list'); pick.textContent = '';
    pick.appendChild(el('p', 'small', (first ? 'These texts will be the same on both devices. Ticked are those that were written in Quill. ' : '') + 'A text without a tick stays as it is on each device. They travel locked, and Maya reads one only when you ask her.'));
    l.forEach(function (t) { var a = el('label', 'check'), i = el('input'), of = t.id && step.of('q', t.id); i.type = 'checkbox'; i.checked = of && of.out ? false : first ? t.quill : !!t.id; t.box = i; a.appendChild(i); a.appendChild(el('b', '', t.name)); a.appendChild(el('span', '', t.folder)); box.appendChild(a); });
    if (!l.length) box.appendChild(el('p', 'small', 'No texts here yet. What you write in Quill from now on goes along.')); pick.appendChild(box); var row = el('p');
    row.appendChild(button(first ? 'Keep these in step' : 'Save', 'button main', function () {
      var yes = l.filter(function (t) { return t.box.checked; }), no = l.filter(function (t) { return !t.box.checked && t.id; });
      hand('textMember', { paths: yes.map(function (t) { return t.path; }) }).then(function (ids) { ids.forEach(function (i) { if (i) { var of = step.of('q', i); if (of && of.out) step.leaveOut('q', i, false); } }); no.forEach(function (t) { step.leaveOut('q', t.id, true); }); wants.q = true; keep(); pick.textContent = ''; draw(); run(); });
    })); row.appendChild(document.createTextNode(' ')); row.appendChild(button('Cancel', 'button', function () { pick.textContent = ''; draw(); })); pick.appendChild(row); pick.scrollIntoView({ block: 'nearest' });
  }).catch(function (e) { pick.textContent = 'That did not work just now.'; OS.post('log', ['step: ' + e]); });
}
function when(t) { var d = new Date(t), n = new Date(), c = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); return (d.toDateString() === n.toDateString() ? 'Today' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })) + ', ' + c; }
function draw() {
  part.classList.toggle('hidden', !main.on); ticks.s.checked = wants.s; if (!pick.childNodes.length) ticks.q.checked = wants.q; if (!step || !main.on) { last.textContent = bad.textContent = ''; log.classList.add('hidden'); return; }
  var s = step.state(), p = [], n; if (wants.s) { n = step.count('s'); p.push(n + (n === 1 ? ' note' : ' notes')); } if (wants.q) { n = step.count('q'); p.push(n + (n === 1 ? ' text in Quill' : ' texts in Quill')); }
  last.textContent = p.length && s.last ? p.join(' and ') + ' in step. ' + when(s.last) + '.' : p.length ? 'Not shared yet.' : ''; var h = step.held('q'); if (h.length) last.textContent += ' Waiting, because it is open in Quill: ' + h.map(function (x) { return '\u201c' + x.title + '\u201d'; }).join(', ') + '.';
  if (wants.q && !pick.childNodes.length) { last.appendChild(document.createTextNode(' ')); last.appendChild(button('Leave some out', 'link', function () { choose(false); })); } bad.textContent = s.problem || '';
  var l = step.log().map(function (x) { return [x.at, said(x)]; }).filter(function (x) { return x[1]; }).slice(0, 10); log.classList.toggle('hidden', !l.length); happened.textContent = ''; if (log.open) l.forEach(function (x) { happened.appendChild(el('p', 'small', when(x[0]) + ': ' + x[1])); });
  if (OS.stickies.where) OS.stickies.where();
}
main.seen = true;
})();
