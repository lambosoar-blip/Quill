// The dock: the favourite apps of the user and what is open, at the middle of the bottom. It stays hidden until the mouse
// rests there; edge.py notices that, over any program, and says so with OS.over('dock', …) in os.js.
(function () {
'use strict';
var P = OS.panes, el = P.el, button = P.button, icon = P.icon, dock = el('div'), kept = null, home = false, windows = [];
var FIRST = ['web', 'docs', 'quill', 'player', 'spotify']; dock.id = 'dock'; dock.setAttribute('role', 'toolbar'); dock.setAttribute('aria-label', 'Dock'); document.body.appendChild(dock);
function app(id) { return OS.apps().filter(function (a) { return a.id === id; })[0]; }
function favourites() {
  if (!kept) { try { kept = JSON.parse(OS.ask('read', ['dock.json'])); } catch (e) {} if (!Array.isArray(kept)) kept = FIRST.slice(); }
  return kept;
}
function keep(id, yes) { var l = favourites().filter(function (x) { return x !== id && app(x); }); if (yes) l.push(id); kept = l; OS.ask('write', ['dock.json', JSON.stringify(l)]); if (dock.classList.contains('up')) draw(); }
function choice(a) { var on = favourites().indexOf(a.id) >= 0; return [on ? 'Take out of the dock' : 'Keep in the dock', function () { keep(a.id, !on); }]; }

// What is open: windows of other programs, by their app; and beside Maya the pane that is in view, and what is playing.
var APP = { Web: 'web', Spotify: 'spotify', Pulse: 'pulse', Terminal: 'terminal', Script: 'terminal' };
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
  dock.textContent = ''; var last = null;
  items().forEach(function (i) {
    if (last && last.fav && !i.fav) dock.appendChild(el('i', 'gap')); last = i;
    var name = i.app ? i.app.name : i.name, b = button('', 'dock-item' + (i.open ? ' open' : '') + (i.front ? ' front' : ''), function () { press(i, b); }); b.id = 'dock-' + i.id.replace(/\W+/g, '-');
    b.appendChild(icon(i.app ? i.app.icon : 'apps', 26)); b.appendChild(el('span', '', name)); b.title = i.wins.length === 1 && i.wins[0].title || ''; b.setAttribute('aria-label', name + (i.open ? ', open' : ''));
    b.oncontextmenu = function (e) { e.preventDefault(); more(i, b); }; dock.appendChild(b); if (OS.badge(i.id)) { b.setAttribute('data-n', OS.badge(i.id)); b.setAttribute('aria-label', name + ', ' + OS.badge(i.id) + ' unread' + (i.open ? ', open' : '')); }
  });
}
function short(w) { var t = w.title || w.app; return t.length > 46 ? t.slice(0, 44) + '\u2026' : t; }
function over(b, list) { var r = b.getBoundingClientRect(); OS.menu(r.left, dock.getBoundingClientRect().top - 7, list, true); }
function go(w) { OS.post('goTo', [w.id]); }
function press(i, b) {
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
  if (i.app) list.push('-', choice(i.app)); over(b, list);
}
OS.dock = {
  choice: choice, keep: keep, has: function (id) { return favourites().indexOf(id) >= 0; }, names: function () { return favourites().map(app).filter(Boolean).map(function (a) { return a.name; }); },
  up: function (atHome, list) {
    home = atHome; windows = list || []; draw(); dock.classList.toggle('cut', !home); dock.classList.add('up');
    // with Maya in view it leaves her own panel at the left free, where the drawer with all apps is
    dock.style.maxWidth = (home ? innerWidth - 2 * document.getElementById('side').offsetWidth - 16 : innerWidth - 60) + 'px';
  },
  down: function () { dock.classList.remove('up'); }
};
})();
