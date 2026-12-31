// What Maya OS adds around her page: the greeting, the corner (Wi-Fi, sound, keyboard, off), the launcher, the documents.
// A new app later needs one line in APPS.
(function () {
'use strict';
var $ = function (id) { return document.getElementById(id); };
function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
function button(text, cls, act) { var b = el('button', cls, text); b.onclick = act; return b; }
var ICONS = {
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
  radio: '<rect x="2.500" y="7" width="15" height="10" rx="2"/><circle cx="7" cy="12" r="2.400"/><path d="M12.500 10.500h2.500M12.500 13.500h2.500M5 7l9.500-4"/>', bt: '<path d="M5.500 6l9 8-4.500 3.500v-15L14.500 6l-9 8"/>', lamp: '<circle cx="10" cy="10" r="3.300"/><path d="M10 2.500v1.500M10 16v1.500M2.500 10H4M16 10h1.500M4.700 4.700l1 1M14.300 14.300l1 1M15.300 4.700l-1 1M5.700 14.300l-1 1"/>',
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
function mark() { APPS.forEach(function (a) { tiles[a.id].classList.toggle('on', a.id === shown); }); if (OS.mini) OS.mini(shown); }
// Gives the pane of an app and shows it. `build` runs once; `strip` puts the title beside the corner, to leave more room.
function pane(id, title, build, strip) {
  var p = panes[id];
  if (!p) {
    p = panes[id] = { box: el('div', 'pane' + (strip ? ' strip' : '')), title: el('div', 'title', title), body: el('div', 'body') }; p.box.id = 'pane-' + id;
    var top = el('div', 'top'); top.appendChild(p.title);
    [['wide', 'Wider', function () { $('main').classList.toggle('wide'); }], ['close', 'Close', shut]].forEach(function (x) { var b = button('', 'tool', x[2]); b.title = x[1]; b.setAttribute('aria-label', x[1]); b.appendChild(icon(x[0], 16)); top.appendChild(b); });
    p.box.appendChild(top); p.box.appendChild(p.body); right.appendChild(p.box); if (build) build(p);
  }
  if (shown !== id) {
    if (shown && panes[shown].hide) panes[shown].hide();
    shown = id; Object.keys(panes).forEach(function (k) { panes[k].box.classList.toggle('hidden', k !== id); }); right.className = 'at-' + id; if (id !== 'quill') $('main').classList.remove('wide'); mark();
    if (p.show) p.show();
  }
  return p;
}
OS.panes = { icons: ICONS, open: pane, shut: shut, shown: function () { return shown; }, el: el, button: button, icon: icon };

// ---------------------------------------------------------------- launcher
// The apps wait below the edge of her panel, so that her face has the room. They come up when the mouse is at the bottom
// (or with a click on Apps, for a finger or the keyboard), and go when it leaves.
var foot = el('div'), launch = el('div'), apps = button('', ''), going; foot.id = 'foot'; launch.id = 'launch'; apps.id = 'apps';
apps.appendChild(icon('apps', 16)); apps.appendChild(el('span', '', 'Apps')); apps.setAttribute('aria-expanded', 'false');
$('side').insertBefore(foot, $('mini')); [launch, apps, $('mini'), $('h-mini')].forEach(function (n) { foot.appendChild(n); });
function drawer(yes) { clearTimeout(going); foot.classList.toggle('open', yes); apps.setAttribute('aria-expanded', String(yes)); }
foot.onmouseenter = function () { foot.since = Date.now(); drawer(true); }; foot.onmouseleave = function () { clearTimeout(going); going = setTimeout(function () { drawer(false); }, 350); };
apps.onpointerdown = function (e) { apps.by = e.pointerType; };   // a mouse has opened it already, by being there
apps.onclick = function (e) { var by = e.detail ? apps.by : ''; apps.by = ''; drawer(by === 'mouse' || by === 'touch' && Date.now() - foot.since < 700 || !foot.classList.contains('open')); };
document.addEventListener('mousedown', function (e) { if (!foot.contains(e.target)) drawer(false); });
foot.addEventListener('keydown', function (e) { if (e.key === 'Escape' && foot.classList.contains('open')) { e.stopPropagation(); drawer(false); apps.focus(); } });
foot.addEventListener('focusout', function (e) { if (e.relatedTarget && !foot.contains(e.relatedTarget) && !foot.matches(':hover')) drawer(false); });
OS.app = function (a) {   // { id, name, icon, open, outside: a window of its own, after: the app it stands behind }
  var b = tiles[a.id] = button('', '', function () { if (shown === a.id) shut(); else a.open(b); if (!a.outside) drawer(false); }); b.id = 'app-' + a.id;
  b.appendChild(icon(a.icon, 20)); b.appendChild(el('span', '', a.name)); APPS.push(a); launch.insertBefore(b, a.after && tiles[a.after] ? tiles[a.after].nextSibling : null);
};
OS.appGone = function (id) {   // an app that the user made and took away again
  if (shown === id) shut(); var p = panes[id]; if (p) { right.removeChild(p.box); delete panes[id]; } if (tiles[id]) launch.removeChild(tiles[id]); delete tiles[id]; APPS = APPS.filter(function (a) { return a.id !== id; });
};
OS.openApp = function (id) { var n = String(id).toLowerCase(), a = APPS.filter(function (x) { return x.id === id; })[0] || APPS.filter(function (x) { return x.name.toLowerCase() === n; })[0]; if (a) id = a.id; if (a && shown !== id) a.open(tiles[id]); return !!a; };
OS.apps = function () { return APPS; };
OS.outside = function (name, start) { return function (b) {   // an app with a window of its own
  start(); var w = b.lastChild; w.textContent = 'Opening\u2026'; var back = function () { w.textContent = name; }; window.addEventListener('blur', back, { once: true }); setTimeout(back, 30000);
}; };
OS.app({ id: 'web', name: 'Web', icon: 'web', outside: true, open: OS.outside('Web', function () { OS.post('web', ['']); }) });
OS.app({ id: 'docs', name: 'Documents', icon: 'docs', open: function () { browse(at); } });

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
var time = el('span'); time.id = 'clock'; corner.appendChild(time);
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
}
setTimeout(lookStick, 20000); setInterval(lookStick, 600000);
function closePop() { var p = document.querySelector('.pop'); if (p) p.parentNode.removeChild(p); if (open) $('c-' + open).classList.remove('on'); open = ''; }
function pop(which) {
  var was = open; closePop(); if (was === which) return;
  open = which; $('c-' + which).classList.add('on');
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
});
OS.on('nets', function (r) {
  var list = $('nets'); if (!list || list.querySelector('input')) return;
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
});

// ---------------------------------------------------------------- documents, at the right
var at = '', watched = '';   // the folder, and the file that is open
OS.looking = function () { return shown === 'docs' ? watched : ''; };
function shelfPane() { var p = pane('docs', ''); p.title.id = 'path'; p.title.textContent = ''; p.body.textContent = ''; return p.body; }
function trail(path) {
  var p = $('path'), sofar = '';
  p.appendChild(button('My files', '', function () { browse(''); }));
  path.split('/').filter(Boolean).forEach(function (part) { sofar += (sofar ? '/' : '') + part; var to = sofar; p.appendChild(document.createTextNode(' / ')); p.appendChild(button(part, '', function () { browse(to); })); });
}
function size(n) { return n < 1000 ? n + ' B' : n < 1e6 ? Math.round(n / 1000) + ' KB' : (n / 1e6).toFixed(1) + ' MB'; }
OS.drivePane = function () { watched = ''; at = ''; return shelfPane(); };
OS.browse = function (p) { browse(p); }; OS.show = function (p) { show(p); };
function browse(path) {
  var r = OS.ask('list', [path]), d = shelfPane(), shelf = el('div'); shelf.id = 'shelf'; at = r.path; watched = ''; trail(at);
  r.files.forEach(function (f) {
    var b = button('', 'file', function () { if (f.kind === 'folder') browse(f.path); else if (!OS.openFile(f)) show(f.path); });
    b.appendChild(icon({ folder: 'docs', picture: 'picture', sound: 'music', film: 'picture' }[f.kind] || 'file')); b.appendChild(el('b', '', f.name)); b.title = f.name;
    b.appendChild(el('span', '', f.kind === 'folder' ? '' : new Date(f.at * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' \u00b7 ' + size(f.size))); shelf.appendChild(b);
  });
  if (!at && OS.drive) { var g = button('', 'file', OS.drive.open); g.appendChild(icon('drive')); g.appendChild(el('b', '', 'Google Drive')); g.appendChild(el('span', '', 'On the internet')); shelf.appendChild(g); }
  if (!r.files.length) shelf.appendChild(el('p', 'empty', 'Nothing here yet. What you download in the browser arrives in Downloads.'));
  if (at === 'Bin' && r.files.length) { var e = button('Empty the bin', 'button tiny', function () { if (!e.sure) { e.sure = true; e.textContent = 'Really delete all of it for good?'; return; } OS.hand('change', { do: 'empty_bin' }, function () { browse('Bin'); }); }); shelf.insertBefore(e, shelf.firstChild); shelf.insertBefore(el('p', 'small pad-x', 'Ask Maya to put something back where it was.'), shelf.firstChild); }
  d.appendChild(shelf);
}
function show(path) {
  var r = OS.ask('view', [path]), d = shelfPane(), page = el('div'), n; page.id = 'page'; watched = path; at = path.split('/').slice(0, -1).join('/'); trail(path);
  if (r.kind === 'text') n = el('pre', '', r.text);
  else if (r.kind === 'picture') { n = el('img'); n.src = r.url; n.alt = ''; }
  else if (r.kind === 'film' || r.kind === 'sound') { n = el(r.kind === 'film' ? 'video' : 'audio'); n.controls = true; n.src = r.url; }
  else if (r.kind === 'pdf') { n = el('iframe'); n.src = r.url; }
  else n = el('pre', '', r.text || 'I can\u2019t show this kind of file yet.');
  page.appendChild(n); d.appendChild(page);
}
OS.refresh = function () { browse(at); };
OS.on('arrived', function (names) {   // music and films that were fetched in the browser
  if (shown === 'docs' && !watched && /^(Downloads|Media)?$/.test(at)) browse(at); if (OS.shelves) OS.shelves();
  OS.post('notify', ['Media', names.length === 1 ? names[0] + ' has arrived.' : names.length + ' have arrived: ' + names.slice(0, 3).join(', ') + (names.length > 3 ? '\u2026' : ''), true]);
});
OS.openFile = function () { return false; };   // apps.js knows which app opens what
OS.on('documents', function (w) {
  if (w.find) { var hit = OS.ask('find', [w.folder, w.find]); if (hit) return OS.openFile({ path: hit, name: hit.split('/').pop() }) || show(hit); }
  browse({ documents: 'Documents', downloads: 'Downloads', pictures: 'Pictures', media: 'Media', music: 'Media', maya: 'Maya', bin: 'Bin' }[w.folder] || '');
});
// ---------------------------------------------------------------- the corner over other programs (edge.py)
// The window is cut down to the corner and its open panel; here they only take their place at the middle of the top.
var over = false, sent = '', peek = 0;
function rect(n, r) { var b = n.getBoundingClientRect(); return [b.left, b.top, b.width, b.height, r]; }
function tellShape() {
  if (!over) return; var p = document.querySelector('.pop'), l = [rect(corner, 12)], a = document.activeElement; if (p) l.push(rect(p, 14));
  var hold = !!(p && a && p.contains(a) && a.tagName === 'INPUT' && /^(text|password)$/.test(a.type)), now = JSON.stringify([l, hold]); if (now !== sent) { sent = now; OS.post('shape', [l, hold]); }
}
setInterval(tellShape, 90);
OS.over = function (yes) { over = yes; sent = ''; closePop(); document.body.classList.toggle('over', yes); if (yes) { fitCorner(); clock(); tellShape(); } };
document.addEventListener('keydown', function (e) { if (over && e.key === 'Escape' && !open) OS.post('edgeOff'); });
// a film that fills Maya's own window hides the corner too
document.addEventListener('mousemove', function (e) {
  if (!document.body.classList.contains('cinema')) return; var b = document.body.classList;
  if (b.contains('peek')) { var n = [corner, document.querySelector('.pop')].some(function (x) { if (!x) return false; var r = x.getBoundingClientRect(); return e.clientX > r.left - 26 && e.clientX < r.right + 26 && e.clientY < r.bottom + 26; }); if (!n) { b.remove('peek'); closePop(); } return; }
  clearTimeout(peek); if (e.clientY <= 2 && e.clientX > innerWidth / 4 && e.clientX < innerWidth * .75) peek = setTimeout(function () { b.add('peek'); }, 450);
});
clock(); setInterval(clock, 5000); OS.post('net');
})();
