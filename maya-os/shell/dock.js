// The dock: the favourite apps of the user and what is open, at the middle of the bottom. It stays hidden until the mouse
// rests there; edge.py notices that, over any program, and says so with OS.over('dock', …) in os.js.
(function () {
'use strict';
var P = OS.panes, el = P.el, button = P.button, icon = P.icon, dock = el('div'), kept = null, home = false, windows = [];
var FIRST = ['web', 'docs', 'quill', 'notes', 'carnet', 'player', 'spotify'], SIZES = { small: 20, medium: 26, large: 36, 'very large': 48 }; dock.id = 'dock'; dock.setAttribute('role', 'toolbar'); dock.setAttribute('aria-label', 'Dock'); document.body.appendChild(dock);
function app(id) { return OS.apps().filter(function (a) { return a.id === id; })[0]; }
// How it looks: { size, always, had: what was put into it once because a new version brought it, so that taking it out again lasts }
var look = { size: 'medium', always: false, had: [] }; try { look = Object.assign(look, JSON.parse(OS.ask('read', ['dock-look.json'])) || {}); } catch (e) {} if (!SIZES[look.size]) look.size = 'medium'; if (!Array.isArray(look.had)) look.had = [];
function keepLook() { OS.ask('write', ['dock-look.json', JSON.stringify(look)]); }
function favourites() {
  if (!kept) {
    try { kept = JSON.parse(OS.ask('read', ['dock.json'])); } catch (e) {} var own = Array.isArray(kept), late = ['notes', 'carnet'].filter(function (x) { return look.had.indexOf(x) < 0; }); if (!own) kept = FIRST.slice();
    if (late.length) {   // 1.8: Notes and Carnet belong in the dock. They go behind Quill, or to the end, once.
      if (own) { var add = late.filter(function (x) { return kept.indexOf(x) < 0; }), q = kept.indexOf('quill'); kept.splice.apply(kept, [q < 0 ? kept.length : q + 1, 0].concat(add)); OS.ask('write', ['dock.json', JSON.stringify(kept)]); } look.had = look.had.concat(late); keepLook();
    }
  }
  return kept;
}
function save(l) { kept = l; OS.ask('write', ['dock.json', JSON.stringify(l)]); if (dock.classList.contains('up')) draw(); }
// An app that is not there just now, such as one that is fetched again in a moment, keeps its place.
function keep(id, yes, before) { var l = favourites().filter(function (x) { return x !== id; }), at = before ? l.indexOf(before) : -1; if (yes) l.splice(at < 0 ? l.length : at, 0, id); save(l); }
function choice(a) { var on = favourites().indexOf(a.id) >= 0; return [on ? 'Take out of the dock' : 'Keep in the dock', function () { keep(a.id, !on); }]; }

// What is open: windows of other programs, by their app; and beside Maya the pane that is in view, and what is playing.
var APP = { Web: 'web', Spotify: 'spotify', Pulse: 'pulse', Terminal: 'terminal', Script: 'terminal', Quill: 'quill', Easel: 'easel', Pli: 'pli' };
function here(id) { return P.shown() === id || id === 'player' && OS.player.on() || id === 'radio' && !!OS.radio.on(); }
function items() {
  var l = favourites().map(app).filter(Boolean).map(function (a) { return { id: a.id, app: a, fav: true, wins: [] }; });
  function find(id, name) { var i = l.filter(function (x) { return x.id === id; })[0]; if (!i) l.push(i = { id: id, app: app(id), name: name, wins: [] }); return i; }
  windows.forEach(function (w) { find(APP[w.app] || 'other ' + w.app, w.app).wins.push(w); });
  OS.apps().forEach(function (a) { if (!a.outside && here(a.id)) find(a.id); });
  l.forEach(function (i) { i.here = !!i.app && !i.app.outside && here(i.id); i.open = i.here || i.wins.length > 0; i.front = i.wins.some(function (w) { return w.front; }) || home && P.shown() === i.id && !i.wins.length; });
  return l;
}
function draw() {
  if (drag && drag.on) return; dock.textContent = ''; var last = null; dock.style.setProperty('--item', Math.max(66, SIZES[look.size] + 52) + 'px');
  items().forEach(function (i) {
    if (last && last.fav && !i.fav) dock.appendChild(el('i', 'gap')); last = i;
    var name = i.app ? i.app.name : i.name, b = button('', 'dock-item' + (i.open ? ' open' : '') + (i.front ? ' front' : ''), function () { press(i, b); }); b.id = 'dock-' + i.id.replace(/\W+/g, '-');
    b.appendChild(icon(i.app ? i.app.icon : 'apps', SIZES[look.size])); b.appendChild(el('span', '', name)); b.title = i.wins.length === 1 && i.wins[0].title || ''; b.setAttribute('aria-label', name + (i.open ? ', open' : ''));
    b.oncontextmenu = function (e) { e.preventDefault(); e.stopPropagation(); more(i, b); }; b.item = i; b.onpointerdown = function (e) { grab(e, i, b); }; dock.appendChild(b); if (OS.badge(i.id)) { b.setAttribute('data-n', OS.badge(i.id)); b.setAttribute('aria-label', name + ', ' + OS.badge(i.id) + ' unread' + (i.open ? ', open' : '')); }
  });
}
function short(w) { var t = w.title || w.app; return t.length > 46 ? t.slice(0, 44) + '\u2026' : t; }
function over(b, list) { var r = b.getBoundingClientRect(); OS.menu(r.left, dock.getBoundingClientRect().top - 7, list, true); }
function go(w) { OS.post('goTo', [w.id]); }
function press(i, b) {
  if (Date.now() - moved < 300) return;
  if (i.wins.length > 1) return over(b, [i.app ? i.app.name : i.name].concat(i.wins.map(function (w) { return [short(w), function () { go(w); }]; })));
  if (i.wins.length) return go(i.wins[0]);
  if (i.app.outside) return i.app.open(b);
  if (!home) OS.post('home'); else OS.post('edgeOff'); if (P.shown() !== i.id) OS.openApp(i.id);
}
function shutHere(i) { if (i.id === 'player') OS.player.pause(); if (i.id === 'radio') OS.radio.stop(); if (P.shown() === i.id) P.close(); draw(); }
function shutWindows(l) { OS.hand('closeWindows', { ids: l.map(function (w) { return w.id; }) }, function (now) { if (now) windows = now; if (dock.classList.contains('up')) draw(); }); }
function more(i, b) {   // the right click
  var n = i.wins.length, list = n === 1 ? [short(i.wins[0])] : [i.app ? i.app.name : i.name];
  if (n > 1) i.wins.forEach(function (w) { list.push([short(w), function () { go(w); }]); });
  if (n > 1) list.push('-'); if (n) list.push([n > 1 ? 'Close all ' + n : 'Close', function () { shutWindows(i.wins); }]); else if (i.here) list.push(['Close', function () { shutHere(i); }]); else list.push(['Open', function () { press(i, b); }]);
  if (n === 1) { list.push('-'); [['Left half of the screen', 'left'], ['Right half of the screen', 'right'], ['The whole screen', 'whole']].forEach(function (x) { list.push([x[0], function () { OS.post('snap', [i.wins[0].id, x[1]]); OS.post('edgeOff'); }]); }); }
  if (i.app && !n && OS.windows.movable(i.id)) list.push(['In a window of its own', function () { OS.openApp(i.id); OS.windows.out(i.id); }]);
  if (i.app) list.push('-', choice(i.app)); list.push(['The dock itself\u2026', function () { setTimeout(function () { settings(b); }, 0); }]); over(b, list);
}

// ---------------------------------------------------------------- how it looks: a right click beside the apps, or from the menu of one
function settings(b) {
  var names = Object.keys(SIZES), i = names.indexOf(look.size), r = b.getBoundingClientRect();
  OS.menu(r.left, dock.getBoundingClientRect().top - 7, ['Drag an app to move it, and up out of the dock to take it out', ['Larger', function () { size(names[i + 1]); }, i >= names.length - 1], ['Smaller', function () { size(names[i - 1]); }, i <= 0], '-', [look.always ? 'Hide it when it is not used' : 'Always show it on the home screen', function () { always(!look.always); }], ['Back to the original', original]], true);
}
function size(n) { if (!SIZES[n]) return; look.size = n; keepLook(); draw(); settle(); }
function always(yes) { look.always = !!yes; keepLook(); settle(); }
function original() { look.size = 'medium'; look.always = false; keepLook(); save(FIRST.slice()); settle(); }
dock.oncontextmenu = function (e) { e.preventDefault(); settings({ getBoundingClientRect: function () { return { left: e.clientX - 40 }; } }); };
// Always shown: on Maya's own screen it has its place at the bottom, and the page ends above it. Over other programs it comes at the
// edge as ever, because there it would cover what they show.
var shown = false;   // edge.py has it on the screen just now
function settle() {
  var b = document.body, on = look.always && !b.classList.contains('cinema'); b.classList.toggle('docked', on);
  if (on && !shown) { home = true; windows = windows || []; draw(); dock.classList.add('up'); dock.classList.remove('cut'); wide(); } else if (!on && !shown) dock.classList.remove('up');
  b.style.setProperty('--dock', on ? dock.offsetHeight + 'px' : '0px');
}
function wide() { dock.style.maxWidth = (home ? innerWidth - 2 * document.getElementById('side').offsetWidth - 16 : innerWidth - 60) + 'px'; }
window.addEventListener('resize', function () { if (look.always) settle(); }); window.addEventListener('load', function () { setTimeout(settle, 400); });
var was = ''; setInterval(function () {   // with the dock always in view, what is open beside Maya is marked at once; other windows when the dock is asked for, or now and then
  if (!look.always || shown || drag) return; var now = JSON.stringify([P.shown(), OS.player.on(), !!OS.radio.on()]); if (now !== was) { was = now; draw(); } }, 800);
setInterval(function () { if (look.always && !shown && OS.seenNow && OS.seenNow()) OS.hand('openNow', {}, function (l) { if (l && !shown && !drag) { windows = l; draw(); } }); }, 6000);

// ---------------------------------------------------------------- dragging: along the dock to another place, up and out of it; and an app from the drawer into it
var drag = null, moved = 0;
function grab(e, i, b) { if (e.button || !i.app) return; drag = { id: i.id, fav: i.fav, b: b, x: e.clientX, y: e.clientY, on: false }; }
function place(x, y) {   // before which favourite, '' for the end; null when it is not over the dock
  var r = dock.getBoundingClientRect(); if (x < r.left - 30 || x > r.right + 30 || y < r.top - 46) return null;
  var l = Array.prototype.filter.call(dock.querySelectorAll('.dock-item'), function (b) { return b.item && b.item.fav && !(drag && b.item.id === drag.id); }); for (var k = 0; k < l.length; k++) { var q = l[k].getBoundingClientRect(); if (y < q.bottom && x < q.left + q.width / 2) return l[k].item.id; } return '';
}
function mark(before) {   // where it would go
  Array.prototype.forEach.call(dock.querySelectorAll('.dock-item'), function (b) { b.classList.toggle('before', before !== null && b.item && b.item.fav && b.item.id === before); });
  var favs = dock.querySelectorAll('.dock-item'), last = null; Array.prototype.forEach.call(favs, function (b) { if (b.item && b.item.fav && !(drag && b.item.id === drag.id)) last = b; b.classList.remove('after'); }); if (before === '' && last) last.classList.add('after');
}
document.addEventListener('pointermove', function (e) {
  if (!drag) return; if (!(e.buttons & 1)) return end(null);
  if (!drag.on) { if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 7) return; drag.on = true; drag.b.classList.add('lifted'); document.documentElement.classList.add('dragging'); }
  drag.to = place(e.clientX, e.clientY); drag.b.style.transform = 'translate(' + (e.clientX - drag.x) + 'px,' + (e.clientY - drag.y) + 'px)'; drag.b.classList.toggle('out', drag.to === null); mark(drag.to);
});
function end(yes) { var d = drag; drag = null; if (!d || !d.on) return; moved = Date.now(); document.documentElement.classList.remove('dragging'); if (!yes) return draw(); if (d.to === null) { if (d.fav) keep(d.id, false); else draw(); } else if (d.to !== d.id) keep(d.id, true, d.to); else draw(); }
document.addEventListener('pointerup', function () { end(true); }); document.addEventListener('pointercancel', function () { end(null); });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && drag && drag.on) { e.preventDefault(); e.stopPropagation(); end(null); } }, true);
OS.dock = {
  choice: choice, keep: keep, has: function (id) { return favourites().indexOf(id) >= 0; }, names: function () { return favourites().map(app).filter(Boolean).map(function (a) { return a.name; }); },
  again: function () { if (dock.classList.contains('up')) OS.hand('openNow', {}, function (l) { if (l && !drag) { windows = l; draw(); } }); },
  busy: function () { return !!drag; }, look: function () { return { size: look.size, always: look.always, sizes: Object.keys(SIZES) }; }, size: size, always: always, original: original,
  order: function (ids) { var l = favourites(); save(ids.filter(function (x) { return app(x); }).concat(l.filter(function (x) { return ids.indexOf(x) < 0; }))); },
  // for the drawer, while an app is dragged from it: the dock comes up, shows where it would go, and takes it
  offer: function (yes) { if (yes) { home = true; draw(); dock.classList.add('up'); dock.classList.remove('cut'); wide(); } else { mark(null); if (!shown && !look.always) dock.classList.remove('up'); } },
  over: function (x, y) { var p = place(x, y); mark(p); return p; },
  up: function (atHome, list) {
    shown = true; home = atHome; windows = list || []; draw(); dock.classList.toggle('cut', !home); dock.classList.add('up'); wide();   // with Maya in view it leaves her own panel at the left free, where the drawer with all apps is
  },
  down: function () { shown = false; dock.classList.remove('cut'); if (!look.always) dock.classList.remove('up'); else { home = true; settle(); } }
};
})();
