// Maya OS's own apps, beside Maya. Each is OS.app({...}) with a pane; os.js has the launcher and the panes.
(function () {
'use strict';
var P = OS.panes, el = P.el, button = P.button, icon = P.icon, $ = function (id) { return document.getElementById(id); };
function read(name, other) { try { return JSON.parse(OS.ask('read', [name])) || other; } catch (e) { return other; } }
function tool(name, label, act, size) { var b = button('', 'round', act); b.title = label; b.setAttribute('aria-label', label); b.appendChild(icon(name, size || 20)); return b; }
function two(n) { return (n < 10 ? '0' : '') + n; }

// ---------------------------------------------------------------- player
var film = el('video'), list = [], now = -1, ui = null, mini = el('div'); film.preload = 'metadata'; film.setAttribute('playsinline', ''); mini.id = 'mini-player'; mini.className = 'hidden mini';
$('side').insertBefore(mini, $('foot'));
function title(f) { return f ? f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ') : ''; }
function clock(s) { s = Math.max(0, Math.round(s || 0)); var h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + two(m) : m) + ':' + two(s % 60); }
function start(i) {
  if (i < 0 || i >= list.length) return;
  now = i; ui.problem.textContent = ''; film.src = OS.ask('view', [list[i].path]).url; film.play().catch(function () {}); drawPlayer();
}
film.addEventListener('play', function () { if (OS.lastHeard !== 'player' || OS.radio && OS.radio.on()) OS.quiet('player'); });
function step(d) { if (d < 0 && film.currentTime > 4) film.currentTime = 0; else start(now + d); }
function toggle() { if (now < 0) start(0); else if (film.paused) film.play().catch(function () {}); else film.pause(); }
function drawPlayer() {
  if (!ui) return;
  var f = list[now], on = !film.paused; ui.stage.classList.toggle('hidden', !f || f.kind !== 'film'); ui.now.textContent = f ? title(f) : 'Nothing is playing';
  [ui.play, mini.play].forEach(function (b) { b.replaceChild(icon(on ? 'hold' : 'go', 20), b.firstChild); b.title = on ? 'Pause' : 'Play'; b.setAttribute('aria-label', b.title); });
  Array.prototype.forEach.call(ui.shelf.querySelectorAll('.file'), function (n) { n.classList.toggle('now', !!f && n.path === f.path); });
  mini.name.textContent = title(f); OS.mini(P.shown());
}
OS.mini = function (shown) { mini.classList.toggle('hidden', now < 0 || film.ended && now === list.length - 1 || shown === 'player' || film.paused && !mini.touched); };
function times() { if (!ui) return; ui.at.textContent = clock(film.currentTime); ui.end.textContent = isFinite(film.duration) ? clock(film.duration) : ''; if (!ui.sliding) ui.seek.value = isFinite(film.duration) && film.duration ? film.currentTime / film.duration * 1000 : 0; }
function player() {
  return P.open('player', 'Player', function (p) {
    ui = { stage: el('div', 'stage'), now: el('div', 'playing'), at: el('span'), end: el('span'), seek: el('input'), shelf: el('div', 'shelf'), problem: el('p', 'problem') };
    ui.stage.appendChild(film); film.onclick = toggle; film.ondblclick = function () { full(); }; p.body.appendChild(ui.stage);
    var bar = el('div', 'transport'), line = el('div', 'seek'), keys = el('div', 'keys'); bar.appendChild(ui.now); bar.appendChild(ui.problem); bar.appendChild(line); bar.appendChild(keys);
    ui.seek.type = 'range'; ui.seek.min = 0; ui.seek.max = 1000; ui.seek.value = 0; ui.seek.setAttribute('aria-label', 'Place in the recording');
    ui.seek.oninput = function () { ui.sliding = true; if (isFinite(film.duration)) ui.at.textContent = clock(ui.seek.value / 1000 * film.duration); }; ui.seek.onchange = function () { ui.sliding = false; if (isFinite(film.duration)) film.currentTime = ui.seek.value / 1000 * film.duration; };
    line.appendChild(ui.at); line.appendChild(ui.seek); line.appendChild(ui.end);
    ui.play = tool('go', 'Play', toggle, 20); ui.play.classList.add('big'); keys.appendChild(tool('back', 'Previous', function () { step(-1); })); keys.appendChild(ui.play); keys.appendChild(tool('next', 'Next', function () { step(1); }));
    var f = tool('wide', 'Full screen', function () { full(); }); f.classList.add('film-only'); keys.appendChild(f); p.body.appendChild(bar); p.body.appendChild(ui.shelf);
    p.show = shelf; shelf();
  });
}
// Maya's window fills the screen already, so a film that fills the window fills the screen.
function full(yes) { var f = list[now], on = typeof yes === 'boolean' ? yes : !ui.stage.classList.contains('full'); if (on && (!f || f.kind !== 'film')) return false; ui.stage.classList.toggle('full', on); document.body.classList.toggle('cinema', on); return true; }
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && ui && ui.stage.classList.contains('full')) { e.stopPropagation(); full(false); } }, true);
OS.quiet = function (who) { OS.lastHeard = who; if (who !== 'player') film.pause(); if (who !== 'radio' && OS.radio && OS.radio.on()) OS.radio.stop(); OS.hand('elsewhere', { do: 'pause' }); };
OS.player = {
  on: function () { return now >= 0 && !film.paused && !film.ended; }, name: function () { return title(list[now]); }, pause: function () { film.pause(); },
  play: function () { if (now < 0) return 'Nothing was playing.'; film.play().catch(function () {}); return title(list[now]) + ' goes on.'; },
  step: function (d) { if (d > 0 && now >= list.length - 1) return 'That was the last one.'; if (d < 0) film.currentTime = 0; step(d); return 'Now: ' + title(list[now]) + '.'; },
  full: function (yes) { if (!ui) return 'No film is open.'; if (yes) player(); return full(yes) ? yes ? 'The film fills the screen. Escape brings the rest back.' : 'The rest of the screen is back.' : 'No film is open.'; },
  find: function (words) {
    var w = words.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean), best = -1, most = 0; player(); shelf(); if (!list.length) return 'There is no music and there are no films in the files of the user.';
    list.forEach(function (f, i) { var n = f.name.toLowerCase(), t = f.path.toLowerCase(), s = w.filter(function (x) { return t.indexOf(x) >= 0; }).length + w.filter(function (x) { return n.indexOf(x) >= 0; }).length / 100; if (s > most) { most = s; best = i; } });
    if (!w.length || /^(music|something|anything|my music|a song)$/i.test(words.trim())) { best = 0; while (best < list.length - 1 && list[best].kind !== 'sound') best++; } else if (best < 0 || most < (w.length + 1) / 2 - .01) return 'No file has a name like that. There are ' + list.length + ', such as: ' + list.slice(0, 12).map(title).join('; ') + '.';
    start(best); return 'Playing ' + title(list[best]) + '.';
  }
};
function shelf() {
  var was = list[now] && list[now].path; list = OS.ask('media'); now = -1; list.forEach(function (f, i) { if (f.path === was) now = i; });
  ui.shelf.textContent = ''; var place = null;
  list.forEach(function (f, i) {
    var folder = f.path.split('/').slice(0, -1).join(' / '); if (folder !== place) { place = folder; ui.shelf.appendChild(el('h3', '', folder)); }
    var b = button('', 'file', function () { start(i); }); b.path = f.path; b.appendChild(icon(f.kind === 'film' ? 'play' : 'music')); b.appendChild(el('b', '', title(f))); ui.shelf.appendChild(b);
  });
  if (!list.length) ui.shelf.appendChild(el('p', 'empty', 'No music or videos yet. What you put in Media or Downloads shows up here.'));
  drawPlayer();
}
OS.shelves = function () { if (ui && P.shown() === 'player') shelf(); };
function playFile(path) { player(); shelf(); for (var i = 0; i < list.length; i++) if (list[i].path === path) return start(i); }
['play', 'pause', 'ended'].forEach(function (e) { film.addEventListener(e, function () { if (e === 'play') mini.touched = true; if (e === 'ended' && now < list.length - 1 && list[now].kind === 'sound' && list[now + 1].kind === 'sound') return start(now + 1); drawPlayer(); }); });
film.addEventListener('timeupdate', times); film.addEventListener('loadedmetadata', times);
film.addEventListener('error', function () { if (now >= 0) { ui.problem.textContent = 'This file could not be played.'; drawPlayer(); } });
mini.name = button('', 'name', player); mini.play = tool('go', 'Play', toggle); mini.appendChild(mini.play); mini.appendChild(mini.name);
mini.appendChild(tool('close', 'Stop the music', function () { film.pause(); mini.touched = false; OS.mini(P.shown()); }, 16));
OS.app({ id: 'player', name: 'Player', icon: 'play', open: player });

// ---------------------------------------------------------------- calculator
// Reads a sum the way it is written. No JavaScript is run from what is typed.
function sum(text) {
  var s = text.replace(/\s/g, '').replace(/,/g, '.').replace(/\u00d7/g, '*').replace(/\u00f7/g, '/').replace(/\u2212/g, '-'), i = 0;
  function add() { var v = mul(), o, r; while ((o = s[i]) === '+' || o === '-') { i++; r = mul(true); if (r.percent) r = { v: v.v * r.v }; v = { v: o === '+' ? v.v + r.v : v.v - r.v }; } return v; }
  function mul() { var v = pow(), o; while ((o = s[i]) === '*' || o === '/') { i++; var r = pow(); if (o === '/' && r.v === 0) throw 'You can\u2019t divide by zero'; v = { v: o === '*' ? v.v * r.v : v.v / r.v }; } return v; }
  function pow() { if (s[i] === '-') { i++; var n = pow(); return { v: -n.v, percent: n.percent }; } var v = one(); if (s[i] === '^') { i++; return { v: Math.pow(v.v, pow().v) }; } return v; }
  function one() {
    var v, m;
    if (s[i] === '(') { i++; v = add().v; if (s[i] === ')') i++; else if (i < s.length) throw ''; }
    else if (s[i] === '\u221a') { i++; v = one().v; if (v < 0) throw 'No root of a negative number'; v = Math.sqrt(v); }
    else { m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i)); if (!m) throw ''; i += m[0].length; v = +m[0]; }
    if (s[i] === '%') { i++; return { v: v / 100, percent: true }; }
    return { v: v };
  }
  var out = add(); if (i < s.length) throw ''; if (!isFinite(out.v)) throw 'Too large for me'; return +out.v.toPrecision(12);
}
OS.sum = sum;
function pretty(n) { var t = String(n).split('e'), p = t[0].split('.'); p[0] = p[0].replace(/\B(?=(\d{3})+$)/g, '\u202f'); return p.join('.') + (t[1] ? ' \u00d7 10^' + +t[1] : ''); }
OS.app({ id: 'calc', name: 'Calculator', icon: 'calc', open: function () {
  var p = P.open('calc', 'Calculator', function (p) {
    var tape = el('div', 'tape'), line = el('input', 'sum'), out = el('div', 'answer'), pad = el('div', 'pad'), fresh = false; line.type = 'text'; line.spellcheck = false; line.setAttribute('aria-label', 'Sum');
    function look() { try { out.textContent = line.value ? '= ' + pretty(sum(line.value)) : '\u00a0'; } catch (e) { out.textContent = '\u00a0'; } }
    function put(t) {
      if (fresh) { fresh = false; if (/[\d.(\u221a]/.test(t)) line.value = ''; }
      var a = line.selectionStart, b = line.selectionEnd; line.value = line.value.slice(0, a) + t + line.value.slice(b); line.focus(); line.setSelectionRange(a + t.length, a + t.length); look();
    }
    function equals() {
      if (!line.value || fresh) return; var v;
      try { v = sum(line.value); } catch (e) { out.textContent = e && typeof e === 'string' ? e : 'I can\u2019t read that sum'; return; }
      var b = button('', '', function () { fresh = false; put(String(v)); }); b.title = 'Use this answer'; b.appendChild(el('span', '', line.value)); b.appendChild(el('b', '', pretty(v))); tape.appendChild(b); tape.scrollTop = tape.scrollHeight; while (tape.childNodes.length > 60) tape.removeChild(tape.firstChild);
      line.value = String(v).indexOf('e') < 0 ? String(v) : ''; out.textContent = '= ' + pretty(v); line.focus(); fresh = true;
    }
    function wipe() { line.value = ''; fresh = false; look(); line.focus(); }
    function rub() { if (fresh) return wipe(); var a = line.selectionStart, b = line.selectionEnd; if (a === b && a) a--; line.value = line.value.slice(0, a) + line.value.slice(b); line.setSelectionRange(a, a); line.focus(); look(); }
    line.onkeydown = function (e) {
      if (e.ctrlKey || e.metaKey) return; var k = e.key;
      if (k === 'Enter' || k === '=') { e.preventDefault(); equals(); } else if (k === 'Escape') { e.preventDefault(); wipe(); }
      else if (k === '*' || k === 'x') { e.preventDefault(); put('\u00d7'); } else if (k === '/') { e.preventDefault(); put('\u00f7'); } else if (k === ',') { e.preventDefault(); put('.'); } else if (k === '-') { e.preventDefault(); put('\u2212'); }
      else if (k.length === 1) { e.preventDefault(); if (/[\d.+()%^]/.test(k)) put(k); }
    };
    line.oninput = function () { fresh = false; look(); };
    [['C', wipe, 'soft'], ['(', 0, 'soft'], [')', 0, 'soft'], ['\u00f7', 0, 'op'], ['7'], ['8'], ['9'], ['\u00d7', 0, 'op'], ['4'], ['5'], ['6'], ['\u2212', 0, 'op'], ['1'], ['2'], ['3'], ['+', 0, 'op'], ['0'], ['.'], ['%', 0, 'soft'], ['=', equals, 'eq'], ['\u221a', 0, 'soft'], ['^', 0, 'soft'], ['\u232b', rub, 'soft wide']].forEach(function (k) {
      var b = button(k[0], k[2] || '', k[1] || function () { put(k[0]); }); b.onmousedown = function (e) { e.preventDefault(); }; if (k[0] === '\u232b') b.setAttribute('aria-label', 'Delete'); pad.appendChild(b); });
    p.body.appendChild(tape); p.body.appendChild(line); p.body.appendChild(out); p.body.appendChild(pad); p.show = function () { setTimeout(function () { line.focus(); }, 30); }; look();
  }); p.show();
} });

// ---------------------------------------------------------------- sticky notes
var notes = null, notesPane = null;
// Each card has a number and the moment it was made, by which they lie; cards from before 1.7.8 get both here, in the order they had.
function stickies() { if (notes) return notes; notes = read('stickies.json', []); var t = Date.now(), old = false; notes.forEach(function (n) { if (!n.id) { n.id = newId(); old = true; } t = n.made = n.made || Math.min(t - 1, n.at || t - 1); }); if (old) writeNotes(); return notes; }
function newId() { return Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(8)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
function fresh(text, a) { return { id: newId(), text: text, colour: a.length ? (a[0].colour + 1) % COLOURS.length : 0, at: Date.now(), made: Math.max(Date.now(), a.length ? a[0].made + 1 : 0) }; }
function writeNotes() { OS.ask('write', ['stickies.json', JSON.stringify(stickies())]); }
function keepNotes() { writeNotes(); redraw(); OS.step.wrote(); }
function lie(a) { a.sort(function (x, y) { return y.made - x.made || (x.id < y.id ? -1 : 1); }); }
function inHand() { var e = document.activeElement, c = e && e.tagName === 'TEXTAREA' && e.closest('.sticky'); return c ? c.note : ''; }   // the card that is being written on, in Notes or on the home screen
OS.stickies = {   // for Maya, when the user asks her
  all: function () { return stickies().map(function (n) { return n.text; }).filter(function (t) { return t.trim(); }); },
  find: function (words) { var w = words.toLowerCase().split(/\s+/).filter(Boolean); return this.all().filter(function (t) { t = t.toLowerCase(); return w.length && w.every(function (x) { return t.indexOf(x) >= 0; }); }); },
  add: function (text) { var a = stickies(); a.unshift(fresh(text.slice(0, 5000), a)); keepNotes(); },
  change: function (old, text) { stickies().forEach(function (n) { if (n.text === old) { n.text = text; n.at = Date.now(); old = null; } }); keepNotes(); },
  remove: function (text) { var a = stickies(), i = a.map(function (n) { return n.text; }).indexOf(text); if (i < 0) return false; OS.step.removed(a.splice(i, 1)[0].id); keepNotes(); return true; },
  pin: function (text, yes) { var n = stickies().filter(function (x) { return x.text === text; })[0]; if (!n) return false; pin(n.id, yes); return true; }, pinned: function () { return pins.map(function (i) { return note(i); }).filter(Boolean).map(function (n) { return n.text; }); },
  where: function () {   // whether they are on the iPhone too, and the switch for it, right here (step.js)
    var w = $('notes-where'); if (!w || w.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; w.textContent = ''; if (OS.step) OS.step.line('s', w); w.appendChild(el('span', '', ' Maya reads them only when you ask her about them.'));
  },
  // For step.js: what the iPhone says goes in here. A card that is being written on is left alone.
  step: {
    list: function () { return Promise.resolve({ items: stickies().map(function (n) { return { l: n.id, m: n.at + ':' + n.colour, empty: !n.text.trim(), busy: !!late && inHand() === n.id }; }) }); }, id: function (l) { return l; }, held: function (l) { return inHand() === l; },
    read: function (l) { var n = stickies().filter(function (x) { return x.id === l; })[0]; return Promise.resolve(n ? { body: JSON.stringify([n.text, n.colour]), words: n.text.trim(), title: n.text.trim().slice(0, 40), at: n.at, made: n.made } : null); },
    write: function (l, x, info) {
      if (l && inHand() === l) return Promise.resolve('hold'); var a = stickies(), b = JSON.parse(x.body), old = l && a.filter(function (n) { return n.id === l; })[0], n = old || { id: l || info.id && !a.some(function (o) { return o.id === info.id; }) && info.id || newId() };
      n.text = String(b[0]); n.colour = COLOURS[b[1]] ? b[1] : 0; n.at = +x.at || Date.now(); n.made = +x.made || n.made || Date.now(); if (!old) a.push(n); lie(a); writeNotes(); redraw(); return Promise.resolve({ l: n.id, m: n.at + ':' + n.colour, body: JSON.stringify([n.text, n.colour]), words: n.text.trim() });
    },
    remove: function (l) { if (inHand() === l) return Promise.resolve('hold'); var a = stickies(), i = a.map(function (n) { return n.id; }).indexOf(l); if (i >= 0) { a.splice(i, 1); writeNotes(); redraw(); } return Promise.resolve(true); },
    same: function (a, b) { var x = JSON.parse(a.body), y = JSON.parse(b.body); return Promise.resolve(x[0].trim() === y[0].trim() ? x[1] === y[1] ? true : 'newest' : false); }
  }
};
var late = 0, stale = false;
function redraw() { if (inHand()) stale = true; else { stale = false; if (notesPane) notesPane(); drawPins(); } }
var COLOURS = ['#f3e3a1', '#cfe3b4', '#bfe0e2', '#f0c9bd', '#dccdeb'];
P.icons.pin = '<path d="M7.500 2.500h5M8.500 2.500v5L6 11h8l-2.500-3.500v-5M10 11v6.500"/>';
function keep() { clearTimeout(late); late = 0; writeNotes(); OS.step.wrote(); }
function soon() { clearTimeout(late); late = setTimeout(keep, 700); }
function note(id) { return stickies().filter(function (n) { return n.id === id; })[0]; }
// One card, as it lies in Notes and, when it is pinned, on the home screen. It is the same note in both places.
function card(n, id, foot, least) {
  var c = el('div', 'sticky'), t = el('textarea'), f = el('div', 'foot'); c.id = id; c.note = n.id; c.style.background = COLOURS[n.colour] || COLOURS[0]; t.value = n.text; t.placeholder = 'Write here'; t.setAttribute('aria-label', 'Note');
  c.fit = function () { t.style.height = 'auto'; t.style.height = Math.max(least, t.scrollHeight) + 'px'; };
  t.oninput = function () { n.text = t.value; n.at = Date.now(); c.fit(); soon(); }; t.onblur = function () { if (late) keep(); if (stale) setTimeout(redraw, 60); };
  COLOURS.forEach(function (x, k) { var d = button('', 'dot', function () { n.colour = k; n.at = Date.now(); c.style.background = x; keep(); }); d.style.background = x; d.title = 'Colour'; d.setAttribute('aria-label', 'Colour ' + (k + 1)); f.appendChild(d); });
  c.text = t; c.appendChild(t); foot(f, c); c.appendChild(f); return c;
}
// ---- pinned to the home screen, at its right side. Which ones is a matter of this computer; the notes themselves go on as before.
var pins = read('pins.json', []), wall = el('div'); wall.id = 'pins'; $('view-talk').appendChild(wall); if (!Array.isArray(pins)) pins = [];
function pin(id, yes) { pins = pins.filter(function (x) { return x !== id; }); if (yes) pins.unshift(id); OS.ask('write', ['pins.json', JSON.stringify(pins)]); drawPins(); if (notesPane && !inHand()) notesPane(); }
function drawPins(focus) {
  var l = pins.map(note).filter(Boolean), top = wall.scrollTop; wall.textContent = ''; $('view-talk').classList.toggle('pinned', l.length > 0);
  l.forEach(function (n) {
    var c = card(n, 'pin-' + n.id, function (f, c) {
      var x = button('', 'unpin', function () { pin(n.id, false); told('It is back in Notes.'); }); x.title = 'Close: it goes back into Notes'; x.setAttribute('aria-label', 'Close, and put it back into Notes'); x.appendChild(icon('close', 12)); c.appendChild(x);
    }, 52); wall.appendChild(c); c.fit(); if (focus === n.id) c.text.focus();
  });
  wall.scrollTop = top;
}
function told(t) { var n = el('p', 'pin-told', t); wall.parentNode.appendChild(n); setTimeout(function () { n.remove(); }, 2600); }
window.addEventListener('resize', function () { Array.prototype.forEach.call(wall.childNodes, function (c) { c.fit(); }); });
new ResizeObserver(function () { Array.prototype.forEach.call(wall.childNodes, function (c) { c.fit(); }); }).observe(wall);   // they have no height while an app is open beside Maya
OS.pins = { draw: drawPins, home: function () { return pins.length > 0; } };
OS.app({ id: 'notes', name: 'Notes', icon: 'notes', open: function () {
  P.open('notes', 'Notes', function (p) {
    var board = el('div', 'wall'), gone = el('p', 'gone'), where = el('p', 'small where'); where.id = 'notes-where';
    function draw(focus) {
      var all = stickies(), top = board.scrollTop; board.textContent = '';
      all.forEach(function (n) {
        var c = card(n, 'card-' + n.id, function (f) {
          var on = pins.indexOf(n.id) >= 0, b = button('', 'pin' + (on ? ' on' : ''), function () { pin(n.id, !on); gone.textContent = on ? 'It is no longer on the home screen.' : 'It is on the home screen now, at the right of Maya.'; }); b.title = on ? 'Take it off the home screen' : 'Pin it to the home screen'; b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', on); b.appendChild(icon('pin', 15)); f.appendChild(b);
          f.appendChild(button('Remove', 'link', function () {
            var i = all.indexOf(n), was = pins.indexOf(n.id) >= 0; if (i < 0) return; all.splice(i, 1); OS.step.removed(n.id); keep(); if (was) pin(n.id, false); draw(); gone.textContent = '';
            if (n.text.trim()) { gone.appendChild(document.createTextNode('Removed. ')); gone.appendChild(button('Bring it back', 'link', function () { all.push(n); lie(all); keep(); if (was) pin(n.id, true); gone.textContent = ''; draw(); })); }
          }));
        }, 96);
        board.appendChild(c); c.fit(); if (focus === n) c.text.focus();
      });
      if (!all.length) board.appendChild(el('p', 'empty', 'No notes yet.')); board.scrollTop = focus ? 0 : top;
    }
    var add = button('New note', 'button', function () { var all = stickies(), n = fresh('', all); all.unshift(n); keep(); draw(n); }); add.id = 'note-new';
    var row = el('div', 'row'); row.appendChild(add); row.appendChild(gone); p.body.appendChild(row); p.body.appendChild(where); p.body.appendChild(board); OS.stickies.where(); notesPane = draw; draw();
    p.show = function () { if (late) keep(); OS.stickies.where(); if (!inHand()) draw(); }; p.hide = function () { if (late) keep(); drawPins(); };
  });
} });
setTimeout(drawPins, 0);

// ---------------------------------------------------------------- calendar, with her tasks
var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], tasks = [], cal = null;
function ymd(d) { return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }
function falls(t, d) {   // does this task come on this day?
  if (t.every === 'once') return t.date === ymd(d);
  if (d < new Date(new Date().setHours(0, 0, 0, 0))) return false; if (t.every === 'day') return true;
  if (t.every === 'weekdays') return d.getDay() > 0 && d.getDay() < 6; if (t.every === 'week') return t.days.indexOf(d.getDay()) >= 0;
  return t.every === 'month' && d.getDate() === Math.min(t.day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate());
}
function onDay(d) { return tasks.filter(function (t) { return !t.paused && falls(t, d); }).sort(function (a, b) { return a.time < b.time ? -1 : 1; }); }
function drawCalendar() {
  if (!cal || P.shown() !== 'calendar') return;
  var today = ymd(new Date()), y = cal.month.getFullYear(), m = cal.month.getMonth(), d = new Date(y, m, 1 - (new Date(y, m, 1).getDay() + 6) % 7); cal.name.textContent = MONTHS[m] + ' ' + y; cal.grid.textContent = '';
  ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach(function (w) { cal.grid.appendChild(el('span', '', w)); });
  for (var i = 0; i < 42; i++, d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) (function (d) {
    var on = onDay(d), b = button('', (d.getMonth() === m ? '' : 'other ') + (ymd(d) === today ? 'today ' : '') + (ymd(d) === ymd(cal.day) ? 'on' : ''), function () { cal.day = d; if (d.getMonth() !== m) cal.month = new Date(d.getFullYear(), d.getMonth(), 1); drawCalendar(); });
    b.appendChild(el('b', '', d.getDate())); var dots = el('i'); on.slice(0, 4).forEach(function (t) { dots.appendChild(el('u', t.every === 'once' ? 'once' : '')); }); b.appendChild(dots); b.setAttribute('aria-label', d.getDate() + ' ' + MONTHS[d.getMonth()] + (on.length ? ', ' + on.length + ' to do' : '')); cal.grid.appendChild(b);
  })(d);
  cal.list.textContent = ''; cal.list.appendChild(el('h3', '', ymd(cal.day) === today ? 'Today' : cal.day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })));
  onDay(cal.day).forEach(function (t) { var n = el('div', 'due'); n.appendChild(el('span', '', t.time)); var w = el('div'); w.appendChild(el('b', '', t.title)); if (t.kind === 'remind' && t.what !== t.title) w.appendChild(el('p', '', t.what)); n.appendChild(w); cal.list.appendChild(n); });
  if (cal.list.childNodes.length === 1) cal.list.appendChild(el('p', 'empty', 'Nothing planned.'));
  if (ymd(cal.day) >= today) cal.list.appendChild(button('Add a reminder', 'button', function () { Maya.go('tasks'); $('main').classList.remove('wide'); Maya.edit({ every: 'once', kind: 'remind', date: ymd(cal.day), time: '09:00' }); }));
  var hours = tasks.filter(function (t) { return t.every === 'hours' && !t.paused; }); if (hours.length) cal.list.appendChild(el('p', 'small', 'Also through the day: ' + hours.map(function (t) { return t.title + ', ' + t.when; }).join('; ') + '.'));
}
OS.also(function (s) { tasks = s.tasks || []; drawCalendar(); });
OS.app({ id: 'calendar', name: 'Calendar', icon: 'calendar', open: function () {
  P.open('calendar', 'Calendar', function (p) {
    var n = new Date(); cal = { month: new Date(n.getFullYear(), n.getMonth(), 1), day: n, name: el('b'), grid: el('div', 'month'), list: el('div', 'agenda') };
    var head = el('div', 'head'); function by(k) { return function () { cal.month = new Date(cal.month.getFullYear(), cal.month.getMonth() + k, 1); drawCalendar(); }; }
    head.appendChild(cal.name); head.appendChild(tool('up', 'Earlier', by(-1), 18)); head.appendChild(button('Today', 'button tiny', function () { var n = new Date(); cal.day = n; cal.month = new Date(n.getFullYear(), n.getMonth(), 1); drawCalendar(); })); var l = tool('up', 'Later', by(1), 18); l.firstChild.style.transform = 'scaleX(-1)'; head.appendChild(l);
    p.body.appendChild(head); p.body.appendChild(cal.grid); p.body.appendChild(cal.list); p.show = drawCalendar;
  }); drawCalendar();
} });

// ---------------------------------------------------------------- Spotify, Pulse, and updates
OS.app({ id: 'spotify', name: 'Spotify', icon: 'spotify', outside: true, open: OS.ownWindow('Spotify', function () { OS.post('spotify'); }) });
OS.app({ id: 'pulse', name: 'Pulse', icon: 'pulse', outside: true, open: OS.ownWindow('Pulse', function () { OS.post('pulse'); }) });
OS.app({ id: 'terminal', name: 'Terminal', icon: 'terminal', outside: true, open: OS.ownWindow('Terminal', function () { OS.post('terminal'); }) });
var news = null, state = 'idle';
function drawUpdate() {
  var b = $('app-update'); if (b) b.classList.toggle('news', !!(news && news.newer)); var box = $('update-box'); if (!box) return; box.textContent = '';
  function say(t, c) { box.appendChild(el('p', c || '', t)); }
  if (state === 'working') { say('Fetching the update and putting it in place. This takes a few minutes; you can go on in the meantime.'); box.appendChild(el('div', 'working')); return; }
  if (state === 'done') { say('The update is in place.'); say('Maya closes and opens again to use it. It takes a moment.', 'small'); box.appendChild(button('Open the new version', 'button main', function () { Promise.resolve(OS.beforeLeaving()).catch(function () {}).then(function () { OS.post('renew'); }); })); var w = el('p', 'problem'); w.id = 'update-problem'; box.appendChild(w); return; }
  say('You have version ' + (news ? news.mine : '\u2026') + '.');
  if (news && afresh) say('Looking whether there is a newer one\u2026', 'small');
  if (!news) return say('Looking for a newer one\u2026', 'small');
  if (news.problem) say(news.problem, 'problem');
  else if (!news.newer) say('That is the newest.');
  else { say('Version ' + news.version + ' is ready.'); var u = el('ul'); (news.words || []).forEach(function (x) { u.appendChild(el('li', '', x)); }); box.appendChild(u); }
  if (news.newer) { box.appendChild(button('Update Maya OS', 'button main', function () { state = 'working'; drawUpdate(); OS.post('update'); })); say('Your files, your conversation and your password stay as they are.', 'small'); }
  else if (!afresh) box.appendChild(button('Look again', 'button', function () { news = null; drawUpdate(); OS.post('news'); }));
}
// What was found earlier may be hours old and another version out since, so each time the page is opened it looks again. The earlier answer stays meanwhile.
var afresh = false;
function freshen() { if (state !== 'idle' || afresh) return; afresh = true; setTimeout(function () { afresh = false; }, 40000); drawUpdate(); OS.post('news'); }
// A new version is told once, on the screen, and again never: the number is kept. A click opens the page; nothing installs by itself.
var asking = [];
function tellNews(n) {
  if (n && n.problem && !/seal/.test(n.problem)) { clearTimeout(tellNews.t); tellNews.t = setTimeout(function () { if (state === 'idle') OS.post('news'); }, 1800000); }   // no internet just now
  if (!n || !n.newer || state !== 'idle') return; var knows = asking.length || P.shown() === 'update';
  if (OS.env.fetches && !knows) return;      // a new stick for testers puts it in place by itself (arrivals.py)
  if (read('update-told.json', '') === n.version) return; OS.ask('write', ['update-told.json', JSON.stringify(n.version)]); if (knows) return;
  var l = n.words || [], w = l.slice(0, 2).map(function (x) { x = String(x).split(/\.\s/)[0]; return '\u2022 ' + (x.length > 112 ? x.slice(0, 110).replace(/\s+\S*$/, '') + '\u2026' : x) + '\n'; }).join('') + (l.length > 2 ? 'and ' + (l.length - 2) + ' more.\n' : '');
  OS.post('notify', ['Maya OS ' + n.version + ' is ready', w + 'Click here to see it. Nothing changes until you press Update there.', false, { app: 'update' }]);
}
OS.on('news', function (n) { afresh = false; news = n; tellNews(n); if (state !== 'working') drawUpdate(); asking.splice(0).forEach(function (f) { f(n); }); });
OS.updating = { look: function (done) { if (state === 'working') return done({ problem: 'An update is being put in place right now.' }); if (state === 'done') return done({ problem: 'The update is in place; the button in the Update pane opens the new version.' }); asking.push(done); OS.post('news'); }, install: function () { state = 'working'; drawUpdate(); OS.post('update'); } };
OS.on('updated', function (problem) { state = problem ? 'idle' : 'done'; if (problem) news.problem = problem; drawUpdate(); });
OS.on('renew', function (problem) { if ($('update-problem')) $('update-problem').textContent = problem; });
OS.app({ id: 'update', name: 'Update', icon: 'update', open: function () { P.open('update', 'Update Maya OS', function (p) { var b = el('div'); b.id = 'update-box'; p.body.appendChild(b); OS.fromGitHub(p.body); }); drawUpdate(); freshen(); OS.post('unnotify', ['update']); } });
setTimeout(function () { OS.post('news'); }, 90000); setInterval(function () { if (state === 'idle') OS.post('news'); }, 21600000);

OS.playFile = playFile;   // which app opens what is in opens.js
})();
