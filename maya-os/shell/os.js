// What Maya OS adds around her page: the greeting, the corner (home, Wi-Fi, sound, keyboard, off), the launcher, and small
// menus. The dock is in dock.js, the documents are in files.js.
// A new app later needs one line in APPS.
(function () {
'use strict';
var $ = function (id) { return document.getElementById(id); };
function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
function button(text, cls, act) { var b = el('button', cls, text); b.onclick = act; return b; }
var ICONS = {
  out: '<path d="M11 3.500h5.500V9M16.500 3.500l-7 7M8 4.500H3.500v12h12V12"/>', into: '<path d="M15 10.500H9.500V5M9.500 10.500l7-7M8 4.500H3.500v12h12V12"/>', 'half-left': '<path d="M2.500 4h15v12h-15zM10 4v12M4.500 7H8M4.500 10H8M4.500 13H8"/>', 'half-right': '<path d="M2.500 4h15v12h-15zM10 4v12M12 7h3.500M12 10h3.500M12 13h3.500"/>',
  sort: '<path d="M3 5h9M3 10h6.500M3 15h4M15 4.500v11M12.300 12.700L15 15.500l2.700-2.800"/>', sheet: '<path d="M3 3.500h14v13H3zM3 8h14M3 12.300h14M8 3.500v13"/>', zip: '<path d="M5 2.500h10v15H5zM10 2.500v2M10 6.500v2M10 10.500v1.500M8.700 12h2.600v3H8.700z"/>', slides: '<path d="M2.500 4h15v9.500h-15zM10 13.500V16M7 17h6M5.500 10.500l3-3 2 2 3.500-3.500"/>',
  more: '<path d="M5 10h.1M10 10h.1M15 10h.1"/>', bin: '<path d="M4 5.500h12M8 5.500V3.500h4v2M5.500 5.500l.8 11.500h7.400l.8-11.500M8.500 8.500v5.500M11.500 8.500v5.500"/>',
  apps: '<rect x="3" y="3" width="5.6" height="5.6" rx="1.4"/><rect x="11.4" y="3" width="5.6" height="5.6" rx="1.4"/><rect x="3" y="11.4" width="5.6" height="5.6" rx="1.4"/><rect x="11.4" y="11.4" width="5.6" height="5.6" rx="1.4"/>',
  web: '<circle cx="10" cy="10" r="7.5"/><path d="M2.5 10h15M10 2.5c5 5 5 10 0 15M10 2.5c-5 5-5 10 0 15"/>',
  docs: '<path d="M2.5 5.5v10h15v-8H9.5l-2-2z"/>', file: '<path d="M5 2.5h7l3.5 3.5v11.5H5zM12 2.5V6h3.5"/>',
  picture: '<path d="M3 4h14v12H3zM3 14l4-4 3 3 3-4 4 4"/>', music: '<path d="M7.5 15V4.5l8-1.5v10.5"/><circle cx="5.7" cy="15" r="1.8"/><circle cx="13.7" cy="13.5" r="1.8"/>',
  wifi: '<path d="M2.5 8a11 11 0 0 1 15 0M5 11a7.2 7.2 0 0 1 10 0M7.6 13.8a3.4 3.4 0 0 1 4.8 0"/><path d="M10 16.3v.1"/>', cable: '<path d="M4 4h12v8H4zM10 12v5M6.5 17h7"/>',
  none: '<path d="M2.5 8a11 11 0 0 1 15 0M5 11a7.2 7.2 0 0 1 10 0M10 16.3v.1M3 3l14 14"/>',
  sound: '<path d="M3 7.6v4.8h3l4 3.4V4.2L6 7.6z"/><path d="M13 7.4a3.6 3.6 0 0 1 0 5.2"/>', keys: '<path d="M2 5.5h16v9H2zM5 8.5h.1M8 8.5h.1M11 8.5h.1M14 8.5h.1M6 11.5h8"/>',
  off: '<path d="M10 2.5v7M6 5a6.5 6.5 0 1 0 8 0"/>', wide: '<path d="M8 4H4v4M12 16h4v-4M4 4l5 5M16 16l-5-5"/>', close: '<path d="M5 5l10 10M15 5L5 15"/>', up: '<path d="M12 5l-5 5 5 5"/>',
  quill: '<path d="M16.8 3.2C11 3 6.4 6.6 5.4 13.6c5.6.3 10.6-3 11.4-10.4zM3.2 17l5.6-6.4"/>', play: '<circle cx="10" cy="10" r="7.5"/><path d="M8.3 6.900v6.200l5-3.100z"/>', calc: '<rect x="4" y="2.5" width="12" height="15" rx="2"/><path d="M7 6h6M7 10h.1M10 10h.1M13 10h.1M7 13.500h.1M10 13.500h.1M13 13.500h.1"/>',
  notes: '<path d="M3.5 3.500h13v8.500l-4.5 4.500h-8.500zM12 16.500V12h4.500M6.5 7h7M6.5 10h4"/>', calendar: '<rect x="3" y="4.5" width="14" height="12.5" rx="2"/><path d="M3 8.500h14M7 2.500v3.500M13 2.500v3.5"/>', pulse: '<path d="M2 10.500h3.500l2-5.5 4 10.5 2.5-5h4"/>', update: '<path d="M10 3v9M6.3 8.500L10 12.200l3.7-3.700M3.5 16.500h13"/>',
  spotify: '<circle cx="10" cy="10" r="7.5"/><path d="M6 7.800c2.900-.8 5.900-.5 8.300.9M6.500 10.500c2.400-.6 4.700-.4 6.800.8M7 13c1.900-.4 3.700-.3 5.200.6"/>',
  pencil: '<path d="M12.800 4.200l3 3L7.500 15.500l-3.800.8.8-3.800z"/>', radio: '<rect x="2.500" y="7" width="15" height="10" rx="2"/><circle cx="7" cy="12" r="2.400"/><path d="M12.500 10.500h2.500M12.500 13.500h2.500M5 7l9.500-4"/>', bt: '<path d="M5.500 6l9 8-4.500 3.500v-15L14.500 6l-9 8"/>', lamp: '<circle cx="10" cy="10" r="3.300"/><path d="M10 2.500v1.500M10 16v1.500M2.500 10H4M16 10h1.500M4.700 4.700l1 1M14.300 14.300l1 1M15.300 4.700l-1 1M5.700 14.300l-1 1"/>',
  looks: '<path d="M10 2.500a7.500 7.500 0 1 0 0 15c1.600 0 1.900-1 1.400-2-.6-1.300.2-2.500 1.700-2.500h1.900c1.500 0 2.500-1.200 2.500-3C17.500 5.800 14.200 2.500 10 2.500z"/><path d="M6.300 9v.1M8.500 6v.1M12 6v.1M14.300 8.700v.1"/>',
  terminal: '<rect x="2.500" y="3.500" width="15" height="13" rx="2"/><path d="M5.500 7.500l3 2.500-3 2.500M10.500 13h4"/>', stick: '<rect x="5.500" y="7" width="9" height="10.500" rx="1.800"/><path d="M7.500 7V2.500h5V7M9.300 4.700v.1M10.900 4.700v.1"/>', battery: '',
  easel: '<path d="M4 3.500h12v8.500H4zM10 12v2.500M6.500 12L4.500 17.500M13.500 12l2 5.500M6.500 9.500l2.500-3 2 2 1.500-1.500 1.500 2.500"/>', back: '<path d="M15 4.500v11L7 10zM5 4.500v11"/>', next: '<path d="M5 4.500v11L13 10zM15 4.500v11"/>', go: '<path d="M6 4v12l10-6z"/>', hold: '<path d="M6.5 4.500v11M13.5 4.500v11"/>'
};
function icon(name, size) { var s = el('span'); s.style.display = 'flex'; s.innerHTML = '<svg width="' + (size || 18) + '" height="' + (size || 18) + '" viewBox="0 0 20 20">' + ICONS[name] + '</svg>'; return s; }

// ---------------------------------------------------------------- the right side: one place, where each app has its pane
var right = el('div'), panes = {}, shown = '', APPS = [], tiles = {}; right.id = 'right'; right.className = 'hidden'; $('main').appendChild(right);
function shut() {
  if (!shown) return;
  var p = panes[shown]; if (p.hide) p.hide(); shown = ''; right.className = 'hidden'; $('main').classList.remove('wide'); mark();
}
// Closing. What was opened from a list, such as Documents, has a way back to it: P.way(pane, what brings the list back). The cross, the
// dock and "close" said to Maya take that way; Home and everything else only put the pane aside.
var ways = {};
function way(id, w) { if (arguments.length > 1) { if (w) ways[id] = w; else delete ways[id]; } return ways[id] || null; }
function close(now) { var w = ways[shown]; if (!w) return shut(); delete ways[shown]; w(now); }
function mark() { APPS.forEach(function (a) { tiles[a.id].classList.toggle('on', a.id === shown); }); if (OS.mini) OS.mini(shown); }
// Gives the pane of an app and shows it. `build` runs once; `strip` puts the title beside the corner, to leave more room.
function pane(id, title, build, strip) {
  var p = panes[id]; if (OS.windows && OS.windows.is(id)) { OS.windows.front(id); return p; }   // it has a window of its own just now
  if (!p) {
    p = panes[id] = { box: el('div', 'pane' + (strip ? ' strip' : '')), title: el('div', 'title', title), body: el('div', 'body') }; p.box.id = 'pane-' + id;
    var top = el('div', 'top'); top.appendChild(p.title);
    (OS.windows && OS.windows.movable(id) ? [['out', 'In a window of its own', function () { OS.windows.out(id); }]] : []).concat([['wide', 'Wider', function () { $('main').classList.toggle('wide'); }], ['close', 'Close', function () { close(); }]]).forEach(function (x) { var b = button('', 'tool', x[2]); b.title = x[1]; b.setAttribute('aria-label', x[1]); b.appendChild(icon(x[0], 16)); top.appendChild(b); });
    p.box.appendChild(top); p.box.appendChild(p.body); right.appendChild(p.box); if (build) build(p);
  }
  if (shown !== id) {
    if (shown && panes[shown].hide) panes[shown].hide();
    shown = id; Object.keys(panes).forEach(function (k) { panes[k].box.classList.toggle('hidden', k !== id); }); right.className = 'at-' + id; if (id !== 'quill') $('main').classList.remove('wide'); mark();
    if (p.later) { var f = p.later; p.later = null; f(p.body); } if (p.show) p.show();
  }
  return p;
}
OS.panes = { has: function (id) { return !!panes[id]; }, empty: function (id) { panes[id].body.textContent = ''; }, refill: function (id, f) { if (shown === id) f(panes[id].body); else panes[id].later = f; },   // for an app that goes to a window of its own and comes back
  icons: ICONS, open: pane, shut: shut, close: close, way: way, shown: function () { return shown; }, el: el, button: button, icon: icon };

// ---------------------------------------------------------------- a small menu, for a right click or a tap with two fingers
// OS.menu(x, y, [[words, what to do, not now?], '-', 'only words', ...], above): `above` puts it over the place instead of under it.
var menu = null;
OS.shutMenu = function () { var d = menu && menu.ofDrawer; if (menu) menu.remove(); menu = null; if (d && foot && !foot.matches(':hover')) foot.onmouseleave(); };
OS.menu = function (x, y, items, above) {
  OS.shutMenu(); var m = menu = el('div', 'menu'), line = false; m.setAttribute('role', 'menu');
  items.forEach(function (i) {
    if (!i) return; if (i === '-') { line = !!m.childNodes.length; return; } if (line) { m.appendChild(el('hr')); line = false; }
    if (typeof i === 'string') return m.appendChild(el('p', '', i));
    var b = button(i[0], '', function () { OS.shutMenu(); i[1](); }); b.setAttribute('role', 'menuitem'); b.disabled = !!i[2]; m.appendChild(b);
  });
  document.body.appendChild(m); var w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(6, Math.min(x, innerWidth - w - 6)) + 'px'; m.style.top = Math.max(6, above ? y - h : y + h > innerHeight - 6 ? Math.min(y - h, innerHeight - h - 6) : y) + 'px';
};
document.addEventListener('mousedown', function (e) { if (menu && !menu.contains(e.target)) OS.shutMenu(); }, true);
window.addEventListener('resize', OS.shutMenu); document.addEventListener('wheel', function (e) { if (menu && !menu.contains(e.target)) OS.shutMenu(); }, { passive: true });
document.addEventListener('keydown', function (e) {
  if (!menu) return; var l = Array.prototype.slice.call(menu.querySelectorAll('button:not(:disabled)')), i = l.indexOf(document.activeElement);
  if (e.key === 'Escape') OS.shutMenu(); else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') l[(i + (e.key === 'ArrowDown' ? 1 : i < 0 ? 0 : -1) + l.length) % l.length].focus(); else if (e.key === 'Enter' && i >= 0) l[i].click(); else return;
  e.preventDefault(); e.stopPropagation();
}, true);

// ---------------------------------------------------------------- launcher
// The apps wait below the edge of her panel, so that her face has the room. They come up when the mouse is at the bottom
// (or with a click on Apps, for a finger or the keyboard), and go when it leaves.
var foot = el('div'), launch = el('div'), apps = button('', ''), going; foot.id = 'foot'; launch.id = 'launch'; apps.id = 'apps';
apps.appendChild(icon('apps', 16)); apps.appendChild(el('span', '', 'Apps')); apps.setAttribute('aria-expanded', 'false');
$('side').insertBefore(foot, $('mini')); [launch, apps, $('mini'), $('h-mini')].forEach(function (n) { foot.appendChild(n); });
function drawer(yes) { clearTimeout(going); if (!yes && (lift && lift.on || menu && menu.ofDrawer)) return; if (yes && !foot.classList.contains('open')) lay(); foot.classList.toggle('open', yes); apps.setAttribute('aria-expanded', String(yes)); }
foot.onmouseenter = function () { foot.since = Date.now(); drawer(true); }; foot.onmouseleave = function () { clearTimeout(going); going = setTimeout(function () { drawer(false); }, 350); };
apps.onpointerdown = function (e) { apps.by = e.pointerType; };   // a mouse has opened it already, by being there
apps.onclick = function (e) { var by = e.detail ? apps.by : ''; apps.by = ''; drawer(by === 'mouse' || by === 'touch' && Date.now() - foot.since < 700 || !foot.classList.contains('open')); };
document.addEventListener('mousedown', function (e) { if (!foot.contains(e.target)) drawer(false); });
foot.addEventListener('keydown', function (e) { if (e.key === 'Escape' && foot.classList.contains('open')) { e.stopPropagation(); drawer(false); apps.focus(); } });
foot.addEventListener('focusout', function (e) { if (e.relatedTarget && !foot.contains(e.relatedTarget) && !foot.matches(':hover')) drawer(false); });
// Pages of fifteen, five rows of three, in the order that the user gave them; what is new comes at the end. An app of Maya OS itself
// can only be hidden, and comes back from the same menu; one that the user added can be deleted, with what it saved.
var EACH = 15, sheets = el('div', 'sheets'), strip = el('div', 'apps-strip'), turn_ = el('div', 'turns'), dots = el('span', 'dots'), at = 0, set = { order: [], hidden: [] };
try { set = Object.assign(set, JSON.parse(OS.ask('read', ['drawer.json'])) || {}); } catch (e) {} if (!Array.isArray(set.order)) set.order = []; if (!Array.isArray(set.hidden)) set.hidden = [];
function head(name, label, d) { var b = button('', 'head', function () { leaf(at + d); }); b.setAttribute('aria-label', label); b.title = label; b.appendChild(icon('up', 18)); return b; }
var before = head('up', 'The page before', -1), after = head('up', 'The next page', 1); after.firstChild.style.transform = 'scaleX(-1)';
sheets.appendChild(strip); sheets.onscroll = function () { if (sheets.scrollLeft) sheets.scrollLeft = 0; };   // the pages move by themselves only
 launch.appendChild(sheets); launch.appendChild(turn_); [before, dots, after].forEach(function (x) { turn_.appendChild(x); });
function own(id) { return id.indexOf('app-') === 0; }
function inOrder() { var l = APPS.filter(function (a) { return set.hidden.indexOf(a.id) < 0; }), k = function (a) { var i = set.order.indexOf(a.id); return i < 0 ? 1e6 + APPS.indexOf(a) : i; }; return l.sort(function (a, b) { return k(a) - k(b); }); }
function keepSet() { OS.ask('write', ['drawer.json', JSON.stringify(set)]); }
function lay() {   // puts the buttons on their pages; the buttons themselves stay the same
  var l = inOrder(), had = document.activeElement, n = Math.max(1, Math.ceil(l.length / EACH)); strip.textContent = '';
  for (var p = 0; p < n; p++) { var s = el('div', 'apps-page'); l.slice(p * EACH, p * EACH + EACH).forEach(function (a) { s.appendChild(tiles[a.id]); }); strip.appendChild(s); }
  at = Math.min(at, n - 1); dots.textContent = ''; for (p = 0; p < n; p++) (function (p) { var d = button('', 'dot-page', function () { leaf(p); }); d.setAttribute('aria-label', 'Page ' + (p + 1) + ' of ' + n); dots.appendChild(d); })(p);
  turn_.classList.toggle('hidden', n < 2); leaf(at, true); if (had && had !== document.activeElement && launch.contains(had)) had.focus({ preventScroll: true });
}
function leaf(p, still) { var n = strip.childNodes.length; p = Math.max(0, Math.min(n - 1, p)); at = p; strip.style.transition = still ? 'none' : ''; strip.style.transform = 'translateX(' + -100 * p + '%)'; before.disabled = !p; after.disabled = p >= n - 1; Array.prototype.forEach.call(dots.childNodes, function (d, i) { d.classList.toggle('on', i === p); }); Array.prototype.forEach.call(strip.childNodes, function (s, i) { s.inert = i !== p; }); }
OS.drawer = {
  open: function () { return foot.classList.contains('open'); }, turn: function (d) { leaf(at + d); }, page: function () { return [at + 1, strip.childNodes.length]; }, names: function () { return inOrder().map(function (a) { return a.name; }); }, hiddenNames: function () { return APPS.filter(function (a) { return set.hidden.indexOf(a.id) >= 0; }).map(function (a) { return a.name; }); },
  hide: function (id, yes) { set.hidden = set.hidden.filter(function (x) { return x !== id; }); if (yes && !own(id)) set.hidden.push(id); keepSet(); lay(); }, original: function () { set = { order: [], hidden: [] }; keepSet(); at = 0; lay(); },
  order: function (ids) { set.order = ids.concat(inOrder().map(function (a) { return a.id; }).filter(function (x) { return ids.indexOf(x) < 0; })); keepSet(); lay(); }
};
var sideways = 0, slid = 0; launch.addEventListener('wheel', function (e) {   // two fingers sideways, or the wheel
  var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaMode || Math.abs(e.deltaY) >= 50 ? e.deltaY : 0; if (sheets.scrollHeight > sheets.clientHeight + 2 && d === e.deltaY) return; e.preventDefault(); if (Date.now() - slid < 420) return; sideways = d && sideways * d > 0 ? sideways + d : d; if (Math.abs(sideways) > 40) { slid = Date.now(); leaf(at + (sideways > 0 ? 1 : -1)); sideways = 0; } }, { passive: false });
launch.addEventListener('keydown', function (e) {
  var l = inOrder().map(function (a) { return tiles[a.id]; }), i = l.indexOf(document.activeElement), to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + 3, ArrowUp: i - 3 }[e.key]; if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); leaf(at + (e.key === 'PageDown' ? 1 : -1)); var f = l[at * EACH]; if (f) f.focus({ preventScroll: true }); return; }
  if (to == null) return; e.preventDefault(); if (i < 0) to = at * EACH; if (!l[to]) return; leaf(Math.floor(to / EACH)); l[to].focus({ preventScroll: true });
});
function bare(e) { e.preventDefault(); var h = APPS.filter(function (a) { return set.hidden.indexOf(a.id) >= 0; }); OS.menu(e.clientX, e.clientY, (h.length ? ['Hidden apps'].concat(h.map(function (a) { return ['Show ' + a.name + ' again', function () { OS.drawer.hide(a.id, false); }]; })) : ['Drag an app to move it']).concat(['-', ['Back to the original order', OS.drawer.original, !set.order.length && !h.length]])); menu.ofDrawer = true; }
launch.oncontextmenu = bare;
function away(a) {   // deleting one that the user added: asked once more, because what it saved goes too
  var c = el('div', 'ask-card'); c.appendChild(el('h3', '', 'Delete \u201c' + a.name + '\u201d?')); c.appendChild(el('p', '', 'What you saved in it goes too. ' + (/^app-gh-/.test(a.id) ? 'The app itself can be installed again from GitHub, without what was in it.' : 'The design stays in Easel, and a new app can be made from it.')));
  var no = button('Keep it', 'button', function () { c.remove(); }); c.appendChild(button('Delete it', 'button main', function () { c.remove(); OS.designPress({ do: 'app', id: a.id.slice(4) }, function () {}); lay(); })); c.appendChild(document.createTextNode(' ')); c.appendChild(no); c.onkeydown = function (e) { if (e.key === 'Escape') { e.stopPropagation(); c.remove(); } }; document.body.appendChild(c); no.focus();
}
// Dragging an app: to another place, over an edge to the next page, or into the dock.
var lift = null, set_ = 0;
document.addEventListener('pointermove', function (e) {
  if (!lift) return; if (!(e.buttons & 1)) return land(null);
  if (!lift.on) { if (Math.abs(e.clientX - lift.x) + Math.abs(e.clientY - lift.y) < 8) return; lift.on = true; lift.b.classList.add('lifted'); lift.ghost = lift.b.cloneNode(true); lift.ghost.id = ''; lift.ghost.className = 'tile-ghost'; document.body.appendChild(lift.ghost); document.documentElement.classList.add('dragging'); OS.dock.offer(true); }
  lift.ghost.style.transform = 'translate(' + (e.clientX - 34) + 'px,' + (e.clientY - 30) + 'px)'; lift.to = null; lift.dock = OS.dock.over(e.clientX, e.clientY); var r = sheets.getBoundingClientRect();
  Array.prototype.forEach.call(launch.querySelectorAll('.goes'), function (x) { x.classList.remove('goes', 'behind'); }); if (e.clientX > r.right + 8 || e.clientY < r.top - 10 || e.clientY > r.bottom + 30) { clearTimeout(lift.flip); lift.flip = 0; return; }
  var edge = e.clientX > r.right - 16 ? 1 : e.clientX < r.left + 16 ? -1 : 0; if (edge && at + edge >= 0 && at + edge < strip.childNodes.length) { if (!lift.flip) lift.flip = setTimeout(function () { if (lift) { lift.flip = 0; leaf(at + edge); } }, 450); } else { clearTimeout(lift.flip); lift.flip = 0; }
  var l = Array.prototype.filter.call(strip.childNodes[at].childNodes, function (b) { return b !== lift.b; }), best = null, far = 1e9; l.forEach(function (b) { var q = b.getBoundingClientRect(), d = Math.hypot(e.clientX - q.left - q.width / 2, e.clientY - q.top - q.height / 2); if (d < far) { far = d; best = b; } });
  if (best) { var q = best.getBoundingClientRect(), behind = e.clientX > q.left + q.width / 2; best.classList.add('goes'); best.classList.toggle('behind', behind); lift.to = [best.id.slice(4), behind]; }
});
function land(yes) {
  var l = lift; lift = null; if (!l || !l.on) return; set_ = Date.now(); clearTimeout(l.flip); l.ghost.remove(); l.b.classList.remove('lifted'); document.documentElement.classList.remove('dragging'); Array.prototype.forEach.call(launch.querySelectorAll('.goes'), function (x) { x.classList.remove('goes', 'behind'); });
  if (yes && l.dock != null) OS.dock.keep(l.id, true, l.dock); else if (yes && l.to) { var o = inOrder().map(function (a) { return a.id; }).filter(function (x) { return x !== l.id; }), i = o.indexOf(l.to[0]); o.splice(i + (l.to[1] ? 1 : 0), 0, l.id); set.order = o; keepSet(); lay(); } OS.dock.offer(false);
}
document.addEventListener('pointerup', function () { land(true); }); document.addEventListener('pointercancel', function () { land(null); });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && lift && lift.on) { e.preventDefault(); e.stopPropagation(); land(null); } }, true);

OS.app = function (a) {   // { id, name, icon, open, outside: a window of its own, after: the app it stands behind }
  var b = tiles[a.id] = button('', 'tile', function () { if (Date.now() - set_ < 350) return; if (shown === a.id) close(); else { way(a.id, null); a.open(b); } if (!a.outside) drawer(false); }); b.id = 'app-' + a.id;
  b.oncontextmenu = function (e) { e.preventDefault(); e.stopPropagation(); OS.menu(e.clientX, e.clientY, [['Open', function () { b.click(); }], OS.dock.choice(a), '-', own(a.id) ? ['Delete\u2026', function () { away(a); }] : ['Hide from the apps', function () { OS.drawer.hide(a.id, true); }]]); menu.ofDrawer = true; };
  b.onpointerdown = function (e) { if (!e.button && e.pointerType !== 'touch') lift = { id: a.id, b: b, x: e.clientX, y: e.clientY }; };
  var face = el('span', 'face'); face.appendChild(icon(a.icon, 24)); b.appendChild(face); b.appendChild(el('span', 'name', a.name)); var i = a.after ? APPS.map(function (x) { return x.id; }).indexOf(a.after) : -1; if (i < 0) APPS.push(a); else APPS.splice(i + 1, 0, a); if (counts[a.id]) stamp(b, a.id); if (ready) lay(); return b;
};
var ready = false; setTimeout(function () { ready = true; lay(); }, 0);
OS.appGone = function (id) {   // an app that the user made and took away again
  if (shown === id) shut(); var p = panes[id]; if (p) { right.removeChild(p.box); delete panes[id]; } if (tiles[id]) tiles[id].remove(); delete tiles[id]; APPS = APPS.filter(function (a) { return a.id !== id; }); if (ready) lay();
};
OS.openApp = function (id) { var n = String(id).toLowerCase(), a = APPS.filter(function (x) { return x.id === id; })[0] || APPS.filter(function (x) { return x.name.toLowerCase() === n; })[0]; if (a) id = a.id; if (a && shown !== id) { way(id, null); a.open(tiles[id]); } return !!a; };
OS.apps = function () { return APPS; };
var counts = {};   // a number on an app, among the apps and in the dock: what waits there
OS.badge = function (id, n) { if (arguments.length > 1) { n = n > 99 ? '99+' : n ? String(n) : ''; if ((counts[id] || '') === n) return n; if (n) counts[id] = n; else delete counts[id]; stamp(tiles[id], id); if (OS.dock) stamp($('dock-' + id), id); } return counts[id] || ''; };
function stamp(b, id) { if (!b) return; if (counts[id]) b.setAttribute('data-n', counts[id]); else b.removeAttribute('data-n'); var a = APPS.filter(function (x) { return x.id === id; })[0]; if (a) b.setAttribute('aria-label', a.name + (counts[id] ? ', ' + counts[id] + ' unread' : '')); }
OS.stamp = stamp;
OS.ownWindow = function (name, start) { return function (b) {   // an app with a window of its own
  start(); var w = b.lastChild; w.textContent = 'Opening\u2026'; var back = function () { w.textContent = name; }; window.addEventListener('blur', back, { once: true }); setTimeout(back, 30000);
}; };
OS.app({ id: 'web', name: 'Web', icon: 'web', outside: true, open: OS.ownWindow('Web', function () { OS.post('web', ['']); }) });

// ---------------------------------------------------------------- greeting and clock
var hello = el('div'), helloIn = el('div'), greeting = el('h1'), today = el('p'), name = '';
hello.id = 'hello'; hello.appendChild(helloIn); helloIn.appendChild(greeting); helloIn.appendChild(today);
$('view-talk').insertBefore(hello, $('talk-scroll'));
function clock() {
  var d = new Date(), h = d.getHours();
  greeting.textContent = (h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening') + (name ? ', ' + name : '') + (h < 5 ? '?' : '.');
  today.textContent = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  $('clock').textContent = (h < 10 ? '0' : '') + h + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
}
OS.on('state', function (s) { if (s.settings.name !== name) { name = s.settings.name; clock(); } });

// ---------------------------------------------------------------- the corner
var corner = el('div'), net = null, open = '';
corner.id = 'corner';
// Home: everything goes aside and Maya is there, whatever was open. Windows stay open, and so does a text in Quill.
OS.home = function () {
  closePop(); OS.shutMenu(); drawer(false); if (document.body.classList.contains('cinema')) OS.player.full(false);
  shut(); if (document.querySelector('.view.on')) Maya.go('talk'); OS.post('home');
};
var house = button('', '', OS.home); house.id = 'c-home'; house.title = 'Home'; house.setAttribute('aria-label', 'Home'); // the M of the logo (logo/signature.svg) with its full stop, a little bolder; the wave would be lost at this size
house.innerHTML = '<svg width="38" height="22" viewBox="9 23 100 58"><path d="M88.178 78.963Q87.346 78.852 85.905 78.547Q84.463 78.242 82.966 77.355Q81.47 76.468 80.416 74.666Q79.363 72.865 79.363 69.871Q79.363 66.434 80.777 62.303Q82.19 58.173 84.242 53.682Q86.293 49.192 88.178 44.812Q89.675 41.319 89.675 39.49Q89.675 37.66 88.289 37.66Q86.736 37.66 83.659 40.127Q80.582 42.594 76.535 47.584Q75.482 48.915 73.819 51.271Q72.156 53.627 70.271 56.482Q68.386 59.337 66.584 62.248Q64.782 65.158 63.424 67.598Q62.065 70.037 61.456 71.479Q60.735 73.197 59.792 73.835Q58.85 74.472 58.018 74.472Q57.298 74.472 56.799 74.084Q56.244 73.696 56.244 73.142Q56.244 72.809 56.411 72.587Q56.743 71.922 58.074 69.538Q59.404 67.154 61.178 63.218Q62.953 59.282 64.56 54.07Q65.059 52.463 65.586 50.356Q66.113 48.249 66.556 46.004Q67 43.759 67.305 41.79Q67.609 39.822 67.609 38.603Q67.609 36.662 66.944 35.748Q66.279 34.833 65.17 34.833Q63.95 34.833 62.398 35.886Q60.846 36.939 59.238 38.935Q56.466 42.428 54.359 45.394Q52.253 48.36 50.506 51.298Q48.76 54.237 47.069 57.563Q45.378 60.89 43.493 65.02Q41.608 69.15 39.169 74.583Q38.781 75.47 37.866 75.858Q36.951 76.246 36.175 76.246Q35.399 76.246 34.9 75.914Q34.401 75.581 34.567 74.971Q35.787 73.031 37.284 70.12Q38.781 67.21 40.333 63.662Q41.885 60.113 43.327 56.288Q44.768 52.463 45.905 48.804Q47.041 45.145 47.707 41.929Q48.372 38.714 48.372 36.441Q48.372 32.172 46.57 30.342Q44.768 28.513 41.941 28.513Q39.446 28.513 36.452 29.732Q33.458 30.952 30.437 33.059Q27.415 35.165 24.754 37.827Q20.929 41.652 18.739 46.143Q16.549 50.633 16.549 55.235Q16.549 58.339 17.713 60.502Q18.878 62.664 20.79 63.772Q22.703 64.881 25.032 64.881Q27.415 64.881 29.494 63.689Q31.573 62.497 33.153 60.585Q34.734 58.672 35.621 56.538Q36.508 54.403 36.508 52.518Q36.508 50.91 35.621 49.857Q34.734 48.804 32.793 48.804Q32.571 48.804 32.322 48.831Q32.072 48.859 31.795 48.859H31.629Q31.241 48.859 30.908 48.72Q30.576 48.582 30.576 48.36Q30.576 48.138 31.158 47.861Q31.74 47.584 33.292 47.584Q35.787 47.584 37.034 49.053Q38.282 50.522 38.282 52.795Q38.282 55.013 37.145 57.341Q36.009 59.67 34.068 61.666Q32.128 63.662 29.716 64.881Q27.305 66.101 24.754 66.101Q21.761 66.101 19.183 64.715Q16.605 63.329 15.052 60.696Q13.5 58.062 13.5 54.403Q13.5 50.91 14.941 47.501Q16.383 44.091 18.684 41.07Q20.984 38.048 23.59 35.72Q26.473 33.114 29.688 31.257Q32.904 29.4 36.092 28.374Q39.28 27.348 42.052 27.348Q46.154 27.348 48.843 29.788Q51.532 32.227 51.532 37.66Q51.532 39.878 50.922 42.733Q50.312 45.588 49.481 48.443Q48.649 51.298 47.873 53.516H47.984Q49.98 49.912 51.56 47.334Q53.14 44.757 54.747 42.539Q56.355 40.321 58.351 37.882Q60.07 35.831 62.287 34.611Q64.505 33.391 66.556 33.391Q68.386 33.391 69.661 34.611Q70.936 35.831 70.936 38.769Q70.936 39.102 70.936 39.323Q70.936 39.545 70.88 39.989Q70.381 45.311 68.774 50.439Q67.166 55.567 65.447 60.779Q67.166 58.118 70.104 54.015Q73.043 49.912 76.535 45.533Q80.804 40.21 84.463 37.549Q88.122 34.888 90.506 34.888Q93.5 34.888 93.5 38.547Q93.5 39.933 92.973 41.874Q92.447 43.814 91.338 45.976Q90.118 48.416 88.649 51.603Q87.18 54.791 85.849 58.284Q84.519 61.777 83.659 65.131Q82.8 68.485 82.8 71.312Q82.8 74.362 84.214 76.219Q85.628 78.076 89.12 78.076H89.453Q90.284 78.076 90.284 78.409Q90.284 78.63 89.73 78.852Q89.176 79.074 88.178 78.963Z"/><circle cx="100.5" cy="74" r="5.500"/></svg>'; corner.appendChild(house);
var time = button('', '', function () { pop('clock'); }); time.id = 'clock'; time.title = 'The date'; corner.appendChild(time);
[['battery', 'battery', 'Battery'], ['stick', 'stick', 'Room on the stick'], ['net', 'none', 'Internet'], ['bt', 'bt', 'Bluetooth'], ['sound', 'sound', 'Sound and screen'], ['looks', 'looks', 'Look of the chat'], ['keys', 'keys', 'Keyboard and password'], ['off', 'off', 'Switch off']].forEach(function (x) {
  var b = button('', '', function () { pop(x[0]); }); b.id = 'c-' + x[0]; b.title = x[2]; b.setAttribute('aria-label', x[2]); b.appendChild(icon(x[1])); corner.appendChild(b);
});
document.body.appendChild(corner);
// Panes that put their title beside the corner leave it as much room as it takes, with or without a battery.
function fitCorner() { document.body.style.setProperty('--corner', corner.offsetWidth + 32 + 'px'); }
$('c-battery').classList.add('hidden'); $('c-battery').appendChild(el('span')); fitCorner(); window.addEventListener('resize', fitCorner);
var cell = null;
OS.on('battery', function (b) {
  cell = b; var c = $('c-battery'), low = b && b.state === 'battery' && b.level <= 15; c.classList.toggle('hidden', !b); if (!b) { if (open === 'battery') closePop(); return fitCorner(); }
  ICONS.battery = '<rect x="1.500" y="6" width="14.500" height="8.500" rx="2"/><path d="M18.300 9v2.500"/><rect class="fill" x="3.200" y="7.700" width="' + (11.1 * Math.max(4, b.level) / 100).toFixed(1) + '" height="5.100" rx=".8"/>' + (b.state === 'battery' ? '' : '<path class="bolt" d="M9.600 4.300l-3 6.200h4.200l-2.200 5.500"/>');
  c.replaceChild(icon('battery', 20), c.firstChild); c.lastChild.textContent = b.level + '%'; c.classList.toggle('low', !!low); c.title = 'Battery: ' + b.level + ' percent' + (b.state === 'charging' ? ', charging' : ''); fitCorner();
  if (open === 'battery') { closePop(); pop('battery'); }
});
function lookStick() { OS.hand('stick', {}, function (s) { if (!s) return; $('c-stick').classList.toggle('low', [s.files, s.system].some(function (r) { return r.used / r.total > .92; })); if ($('stick-box')) drawStick($('stick-box'), s); }); }
function gb(n) { return n < 1e9 ? Math.round(n / 1e6) + ' MB' : (n / 1e9).toFixed(1) + ' GB'; }
function bar(p, name, r, words) {
  p.appendChild(el('h3', '', name)); var full = r.used / r.total, b = el('div', 'bar' + (full > .92 ? ' low' : '')), i = el('i'); i.style.width = Math.max(1, Math.min(100, 100 * full)) + '%'; b.appendChild(i); p.appendChild(b);
  p.appendChild(el('p', 'small', gb(r.used) + ' of ' + gb(r.total) + ' used, ' + gb(r.total - r.used) + ' free. ' + words));
}
function drawStick(p, s) {
  p.textContent = ''; bar(p, 'Your files', s.files, 'Locked with your start-up password.'); bar(p, 'Maya OS and its programs', s.system, 'Leave about 500 MB free here, for updates.');
  if (s.startup) bar(p, 'Start-up part (EFI)', s.startup, 'The computer starts from here. It hardly ever changes.');
  if (s.whole) p.appendChild(el('p', 'small', 'The stick holds ' + gb(s.whole) + ' in all.'));
  var what = el('div'), ask = button('What takes the most room', 'button tiny', function () { ask.disabled = true; OS.hand('heavy', {}, function (h) { ask.remove(); if (!h || !what.isConnected) return; what.appendChild(el('h3', '', 'What takes the most room')); function line(name, n, go) { var b = button('', 'net', go || function () {}); b.disabled = !go; b.appendChild(el('span', '', name)); b.appendChild(el('span', '', gb(n))); what.appendChild(b); }
    h.folders.forEach(function (f) { line(f.name, f.size, f.path && function () { closePop(); OS.openApp('docs'); OS.browse(f.path); }); }); if (h.files.length) what.appendChild(el('p', 'small', 'The largest files:')); h.files.slice(0, 5).forEach(function (f) { line(f.path.split('/').pop(), f.size, function () { closePop(); OS.reveal(f.path); }); }); }); });
  p.appendChild(ask); p.appendChild(what); p.appendChild(button('Move to a bigger stick\u2026', 'button tiny', function () { closePop(); OS.move(); })); p.appendChild(button('Backup\u2026', 'button tiny', function () { closePop(); OS.backup.open(); }));
}
// Everything to a bigger stick: a page of its own (move.html), because Maya must not write while it is copied.
OS.move = function () { Promise.resolve(OS.beforeLeaving && OS.beforeLeaving()).catch(function () {}).then(function () { if (OS.player && OS.player.on()) OS.player.pause(); if (OS.radio && OS.radio.on()) OS.radio.stop(); OS.post('movePage'); }); };
OS.on('moveNo', function (l) { OS.say('Close these first, then we can move: ' + l.map(function (t) { return '\u201c' + String(t || 'a window').slice(0, 60) + '\u201d'; }).join(', ') + '. Nothing may write on the stick while it is copied.'); });
// A word in time, before the part with the files is full. Once at each of two steps, and again only after there was room in between.
function nearlyFull() {
  OS.hand('nearlyFull', {}, function (f) {
    if (!f) return; var told = 0; try { told = +JSON.parse(OS.ask('read', ['full-told.json'])) || 0; } catch (e) {} if (f.step === told) return; OS.ask('write', ['full-told.json', JSON.stringify(f.step)]); if (f.step < told || !f.step) return;
    var w = 'Your part of the stick is ' + (f.step > 1 ? 'almost full' : 'getting full') + ': ' + gb(f.left) + ' are left. ' + (f.folders.length ? 'The most room is taken by ' + f.folders.join(', ') + '. ' : '') + (f.files.length ? 'The largest file is \u201c' + f.files[0].path.split('/').pop() + '\u201d (' + gb(f.files[0].size) + '). ' : '') + 'You can put what you don\u2019t need in the bin and empty it, or move to a bigger stick: both are under the small picture of a stick at the top right.';
    OS.say(w); OS.post('notify', ['The stick is ' + (f.step > 1 ? 'almost full' : 'getting full'), gb(f.left) + ' are left for your files. Click here to see what takes the most room.', false, { app: 'docs', stick: true }]);
  });
}
setTimeout(nearlyFull, 45000); setInterval(nearlyFull, 900000);
OS.showStick = function () { if (open !== 'stick') pop('stick'); };
setTimeout(lookStick, 20000); setInterval(lookStick, 600000);
function sign(which) { return $(which === 'clock' ? 'clock' : 'c-' + which); }
function closePop() { var p = document.querySelector('.pop'); if (p) p.parentNode.removeChild(p); if (open) sign(open).classList.remove('on'); open = ''; }
function pop(which) {
  var was = open; closePop(); if (was === which) return;
  open = which; sign(which).classList.add('on');
  var p = el('div', 'pop'); document.body.appendChild(p); PANELS[which](p);
}
document.addEventListener('mousedown', function (e) { var p = document.querySelector('.pop'); if (p && !p.contains(e.target) && !corner.contains(e.target)) closePop(); });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePop(); });
OS.wifi = function (name) { wanted = name; if (open !== 'net') pop('net'); else OS.post('scan'); };
var wanted = '';
// Unsaved writing in Quill is kept aside first; it comes back at the next start.
function leave(how) {
  if (how === 'sleep') { if (OS.talking && OS.talking()) OS.talk.stop(); if (OS.radio && OS.radio.on()) OS.radio.stop(); if (OS.player && OS.player.on()) OS.player.pause(); OS.hand('elsewhere', { do: 'pause' }, function () { OS.post('off', ['sleep']); }); return; }
  Promise.resolve(OS.beforeLeaving && OS.beforeLeaving()).catch(function () {}).then(function () { OS.post('off', [how]); }); }
OS.leave = leave;
var PANELS = {
  battery: function (p) {
    var b = cell, t = b.minutes ? (b.minutes < 60 ? b.minutes + ' minutes' : Math.floor(b.minutes / 60) + ' h ' + ('0' + b.minutes % 60).slice(-2) + ' min') : '';
    p.appendChild(el('h3', '', 'Battery')); var r = el('div', 'bar' + (b.state === 'battery' && b.level <= 15 ? ' low' : '')), i = el('i'); i.style.width = b.level + '%'; r.appendChild(i); p.appendChild(r);
    p.appendChild(el('p', '', b.level + ' percent. ' + { charging: 'Charging' + (t ? ', full in about ' + t : '') + '.', full: 'Full and plugged in.', plugged: 'Plugged in, but not charging just now.', battery: t ? 'About ' + t + ' left at the present use.' : 'Running on the battery.' }[b.state]));
    if (b.health || b.cycles) p.appendChild(el('h3', '', 'What it still holds'));
    if (b.health) { var h = el('div', 'bar' + (b.health < 50 ? ' low' : '')), j = el('i'); j.style.width = b.health + '%'; h.appendChild(j); p.appendChild(h); p.appendChild(el('p', '', b.health + ' percent of what it held when it was new.')); }
    if (b.cycles) p.appendChild(el('p', 'small', 'It has been through ' + b.cycles + ' full charge' + (b.cycles === 1 ? '' : 's') + '.'));
  },
  stick: function (p) { var b = el('div'); b.id = 'stick-box'; b.appendChild(el('h3', '', 'Room on the stick')); b.appendChild(el('p', 'small', 'Looking\u2026')); p.appendChild(b); lookStick(); },
  net: function (p) {
    p.appendChild(el('h3', '', 'Internet'));
    var state = el('p', 'small', net ? net.words : ''), list = el('div'); state.id = 'net-words'; list.id = 'nets'; p.appendChild(state); p.appendChild(list);
    list.appendChild(el('p', 'small', 'Looking for networks\u2026')); OS.post('scan');
  },
  sound: function (p) {
    p.appendChild(el('h3', '', 'Sound'));
    var r = el('input'); r.type = 'range'; r.min = 0; r.max = 100; r.value = OS.ask('volume'); r.setAttribute('aria-label', 'Volume');
    r.oninput = function () { OS.post('setVolume', [+r.value]); }; p.appendChild(r);
    p.appendChild(el('h3', '', 'Brightness of the screen')); var b = el('input'), late; b.type = 'range'; b.min = 15; b.max = 100; b.setAttribute('aria-label', 'Brightness'); p.appendChild(b); var under = el('p', 'small'); p.appendChild(under);
    function look() { OS.hand('screenNow', {}, function (n) {
      if (!n) return; b.value = n.level; under.textContent = '';
      if (n.lamp) under.appendChild(button(n.way === 'light' ? 'The screen doesn\u2019t get darker' : 'Use the lamp of the screen again', 'link', function () { OS.hand('screen', { level: +b.value, way: n.way === 'light' ? 'picture' : 'light' }, look); }));
    }); }
    b.oninput = function () { clearTimeout(late); late = setTimeout(function () { OS.hand('screen', { level: +b.value }); }, 120); }; look(); OS.microphones(p);
    var h = el('h3', '', 'Size of everything'), row = el('div', 'sizes'); p.insertBefore(h, under.nextSibling); p.insertBefore(row, h.nextSibling);
    function sizes(s) { if (!s) return; row.textContent = ''; [['\u2212', 'Smaller', s.size - 25], ['+', 'Larger', s.size + 25]].forEach(function (x, i) { var b = button(x[0], 'button', function () { OS.hand('size', { size: x[2] }, sizes); }); b.setAttribute('aria-label', x[1]); row.appendChild(b); if (!i) row.appendChild(el('span', '', s.size + '%')); }); if (s.size !== s.fitting) row.appendChild(button('What fits', 'link', function () { OS.hand('size', { size: null }, sizes); })); }
    OS.hand('sizeNow', {}, sizes);
  },
  bt: function (p) {
    p.appendChild(el('h3', '', 'Bluetooth')); var words = el('p', 'small'), list = el('div'); p.appendChild(words); p.appendChild(list);
    function busy(t) { turn++; list.textContent = ''; words.textContent = t; }
    var gone = function () { return !words.isConnected; }, turn = 0;
    function rows(s) { list.textContent = ''; s.list.forEach(function (d) {
      var r = el('div', 'bt-row'), b = button('', 'net', function () { if (d.typing) return; busy(d.connected ? 'Disconnecting\u2026' : 'Connecting to ' + d.name + '\u2026'); OS.hand(d.connected ? 'btDisconnect' : 'btConnect', { name: d.name }, show); });
      b.appendChild(el('span', '', d.name)); b.appendChild(el('span', '', d.typing ? 'Works by itself' : d.connected ? 'Connected' + (d.battery != null ? ', ' + d.battery + '%' : '') : d.paired ? 'Known' : 'New')); r.appendChild(b);
      if (d.paired && !d.typing) { var f = button('Forget', 'button tiny', function () { if (f.sure) { busy('Forgetting ' + d.name + '\u2026'); return OS.hand('btForget', { name: d.name }, show); } f.sure = true; f.textContent = 'Really forget?'; }); r.appendChild(f); }
      list.appendChild(r); }); }
    function show(note) { turn++; OS.hand('btState', {}, function (s) {
      if (!s) return; list.textContent = '';
      if (!s.on) { words.textContent = (note ? note + ' ' : '') + 'Bluetooth is off.'; list.appendChild(button('Switch on', 'button main', function () { busy('Switching on\u2026'); OS.bluetooth(function (bad) { if (bad) show(bad); else look(); }); })); return; }
      words.textContent = note || (s.list.length ? '' : 'Nothing found. A new device must first be in pairing mode, usually with its light blinking, and close by.' + (s.trouble ? ' ' + s.trouble : '')); rows(s);
      list.appendChild(button('Look for devices', 'button tiny', look)); list.appendChild(button('Switch off', 'button tiny', function () { busy('Switching off\u2026'); OS.hand('btOff', { again: true }, function () { show(); }); }));
    }); }
    function look() {   // what turns up can be chosen at once, while the search goes on
      busy('Looking for devices, about 25 seconds\u2026'); var mine = ++turn, shown = '';
      OS.hand('btLook', {}, function () { if (mine === turn && !gone()) show(); });
      (function peek() { setTimeout(function () { if (mine !== turn || gone()) return; OS.hand('btState', {}, function (s) { if (mine !== turn || !s) return; var now = JSON.stringify(s.list); if (now !== shown) { shown = now; rows(s); } peek(); }); }, 1500); })();
    }
    show();
  },
  looks: function (p) { OS.looks.panel(p); },
  keys: function (p) {
    p.appendChild(el('h3', '', 'Keyboard'));
    var k = OS.ask('keyboards'), s = el('select');
    k.list.forEach(function (x) { var o = el('option', '', x[1]); o.value = x[0]; s.appendChild(o); }); s.value = k.now; s.setAttribute('aria-label', 'Keyboard');
    s.onchange = function () { OS.post('setKeyboard', [s.value]); }; p.appendChild(s);
    p.appendChild(el('h3', '', 'Start-up password'));
    var f = ['The one you use now', 'The new one', 'The new one again'].map(function (w) { var i = el('input', 'field'); i.type = 'password'; i.placeholder = w; i.setAttribute('aria-label', w); i.style.margin = '6px 0'; p.appendChild(i); return i; });
    var word = el('p', 'problem'), go = button('Change it', 'button', function () {
      if (f[1].value.length < 10 || /^[\d\s]*$/.test(f[1].value)) { word.textContent = 'Use at least 10 characters, and not only numbers. Three or four words that have nothing to do with each other are good.'; return; }
      if (f[1].value !== f[2].value) { word.textContent = 'The two new ones are not the same.'; return; }
      go.disabled = true; word.textContent = ''; OS.post('password', [f[0].value, f[1].value]);
    });
    word.id = 'pass-word'; go.id = 'pass-go'; p.appendChild(go); p.appendChild(word);
  },
  clock: function (p) {
    var d = new Date(), t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 3 - (d.getDay() + 6) % 7), one = new Date(t.getFullYear(), 0, 4), week = 1 + Math.round(((t - one) / 864e5 - 3 + (one.getDay() + 6) % 7) / 7);
    p.appendChild(el('h3', '', d.toLocaleDateString('en-GB', { weekday: 'long' }))).id = 'date-day'; p.appendChild(el('p', 'date', d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }))); p.appendChild(el('p', 'small', 'Week ' + week));
    p.appendChild(button('Open the calendar', 'button tiny', function () { closePop(); if (over) OS.post('home'); OS.openApp('calendar'); }));
  },
  off: function (p) {
    p.appendChild(el('h3', '', 'Good night?'));
    p.appendChild(button('Sleep', 'button main', function () { closePop(); leave('sleep'); }));
    p.appendChild(button('Switch off', 'button', function () { leave('poweroff'); }));
    p.appendChild(button('Start again', 'button', function () { leave('reboot'); }));
    p.appendChild(el('p', 'small', 'Asleep: leave the stick in. A key or the power button wakes the computer, and it asks for your password.')); p.appendChild(el('p', 'small', 'Switched off: wait until the screen is black before you take the stick out.'));
  }
};
OS.on('password', function (problem) { if (!$('pass-word')) return; $('pass-go').disabled = false; $('pass-word').textContent = problem || 'Changed.'; });
OS.on('net', function (n) {
  net = n; var b = $('c-net'); b.replaceChild(icon(n.kind), b.firstChild); b.title = n.words;
  if ($('net-words')) $('net-words').textContent = n.words;
  OS.online(n.online);
  if (OS.begin) OS.begin(n);
});
OS.on('nets', function (r) { ['nets', 'begin-nets'].forEach(function (id) { networks(r, $(id)); }); });
function networks(r, list) {
  if (!list || list.querySelector('input')) return;
  list.textContent = '';
  if (r.problem) list.appendChild(el('p', 'problem', r.problem));
  r.list.forEach(function (n) {
    var b = button('', 'net', function () {
      if (n.now) return;
      if (!n.locked || n.known) { list.textContent = ''; list.appendChild(el('p', 'small', 'Joining ' + n.name + '\u2026')); return OS.post('join', [n.name, '']); }
      list.textContent = ''; list.appendChild(el('p', '', n.name));
      var i = el('input', 'field'); i.type = 'password'; i.placeholder = 'Wi-Fi password'; i.setAttribute('aria-label', 'Wi-Fi password'); list.appendChild(i);
      var see = el('label', 'check'), tick = el('input'); tick.type = 'checkbox'; tick.onchange = function () { i.type = tick.checked ? 'text' : 'password'; }; see.appendChild(tick); see.appendChild(document.createTextNode('Show it')); list.appendChild(el('p')).appendChild(see);
      function join() { var w = i.value; list.textContent = ''; list.appendChild(el('p', 'small', 'Joining ' + n.name + '\u2026')); OS.post('join', [n.name, w]); }
      i.onkeydown = function (e) { if (e.key === 'Enter') join(); };
      list.appendChild(button('Join', 'button main', join)); i.focus();
    });
    b.appendChild(el('span', '', n.name)); b.appendChild(el('span', '', n.now ? 'Connected' : n.known ? 'Known' : n.locked ? 'Password' : 'Open')); list.appendChild(b); b.wants = n.name;
  });
  if (wanted) { var w = Array.prototype.filter.call(list.childNodes, function (b) { return b.wants === wanted; })[0]; wanted = ''; if (w) return w.click(); }
  if (!r.list.length) list.appendChild(el('p', 'small', r.wifi ? 'No networks found yet.' : 'This computer\u2019s Wi-Fi did not start. A network cable works without any setting.'));
  list.appendChild(button('Look again', 'button tiny', function () { OS.post('scan'); }));
}

// ---------------------------------------------------------------- the corner and the dock over other programs (edge.py)
// The window is cut down to the corner and its open panel, or to the dock and its menu; here they only take their place at the
// middle of the top or the bottom. With only Maya in view nothing is cut, and edge.py just wants to know where the dock is.
var over = '', sent = '', peek = 0;
function rect(n, r) { var b = n.getBoundingClientRect(); return [b.left, b.top, b.width, b.height, r]; }
function tellShape() {
  if (!over) return; var p = document.querySelector('.pop'), l = [over === 'dock' ? rect($('dock'), 14) : rect(corner, 12)], a = document.activeElement; if (p) l.push(rect(p, 14)); if (menu) l.push(rect(menu, 11));
  var hold = !!(p && a && p.contains(a) && a.tagName === 'INPUT' && /^(text|password)$/.test(a.type)) || OS.dock.busy(), now = JSON.stringify([l, hold]); if (now !== sent) { sent = now; OS.post('shape', [l, hold]); }
}
setInterval(tellShape, 90);
OS.over = function (what, home, windows) {   // 'top', 'dock' or ''
  over = what; sent = ''; closePop(); OS.shutMenu(); document.body.classList.toggle('over', what === 'top');
  if (what === 'dock') OS.dock.up(home, windows); else OS.dock.down(); if (what) { fitCorner(); clock(); tellShape(); }
};
document.addEventListener('keydown', function (e) { if (over && e.key === 'Escape' && !open) OS.post('edgeOff'); });
// a film that fills Maya's own window hides the corner too
document.addEventListener('mousemove', function (e) {
  if (!document.body.classList.contains('cinema')) return; var b = document.body.classList;
  if (b.contains('peek')) { var n = [corner, document.querySelector('.pop')].some(function (x) { if (!x) return false; var r = x.getBoundingClientRect(); return e.clientX > r.left - 26 && e.clientX < r.right + 26 && e.clientY < r.bottom + 26; }); if (!n) { b.remove('peek'); closePop(); } return; }
  clearTimeout(peek); if (e.clientY <= 2 && e.clientX > innerWidth / 4 && e.clientX < innerWidth * .75) peek = setTimeout(function () { b.add('peek'); }, 450);
});
// ---------------------------------------------------------------- what happened before she was here (mend.py, keeper.py)
OS.on('mend', function (r) {
  if (r.state === 'closed' && !$('closed')) { var b = el('p', '', 'The stick is damaged, and your files are open only to look at and copy. What you change now is gone when you switch off.'); b.id = 'closed'; $('view-talk').insertBefore(b, $('view-talk').firstChild); }
  if (r.words) { OS.say(r.words); if (r.folder) OS.browse(r.folder); }
});
OS.on('again', function (why) {
  var q = {}, l = OS.quillTabs().filter(function (t) { return t.dirty; }); if (l.length) q.name = l.map(function (t) { return t.name; }).join('\u201d and \u201c');
  OS.say((why === 'asked' ? 'I am back. ' : 'I had stopped answering, so I was started again. Nothing else was closed. ') + (q.name ? 'What you had not saved in Quill, \u201c' + q.name + '\u201d, was kept: open Quill, and it is there. ' : '') + (OS.env && OS.env.still ? 'It happened more than once, so my films rest until the next start, and you see only my picture.' : ''));
});
clock(); setInterval(clock, 5000); OS.post('net');
})();
