// The first steps on a new stick, one at a time: the internet, then Firefox, then the key. The key can only be made in the browser,
// and a stick for testers fetches its browser at the first start (arrivals.py). Whatever is there already is left out.
/* global OS, Maya */
(function () {
'use strict';
var $ = function (id) { return document.getElementById(id); }, el = OS.panes.el, button = OS.panes.button;
var key = $('setup-key'), box = el('div'), note = el('p', 'small'), net = null, far = { state: OS.env.noWeb ? 'waiting' : 'here' }, shown = '', setUp = false, skip = { net: false, web: false }, ui = {}, wants = '', since = 0, told = 0, leave = null, before = false, again = false;
box.id = 'setup-begin'; box.className = 'hidden'; key.parentNode.insertBefore(box, key); note.id = 'setup-note'; key.insertBefore(note, $('key'));
key.insertBefore(button('I have a backup from another stick', 'link', function () { again = true; draw(); }), key.lastElementChild);
function here() { return far.state === 'here'; }
function step() {
  if (again) return 'back';      // a new stick that begins from a backup
  if (shown === 'key') return 'key';      // whoever is typing is not taken away from it
  if (leave !== null && net && net.online && net.words !== leave) leave = null;      // another network was chosen
  if (leave !== null || shown !== 'web' && !skip.net && (!net || !net.online)) return 'net';      // a download that waits for the internet says so itself
  return here() || skip.web || $('key').value ? 'key' : 'web';
}
function draw() {
  if (!setUp) return; if (!net && !skip.net) { box.classList.add('hidden'); key.classList.add('hidden'); return; }      // known in a moment
  var s = step();
  box.classList.toggle('hidden', s === 'key'); key.classList.toggle('hidden', s !== 'key');
  if (s !== shown) { before = before || !!shown; shown = s; box.textContent = ''; ui = {}; PAGES[s](); }
  if (s === 'web') bar(); if (s === 'net' && ui.words) ui.words.textContent = net ? net.words : '';
}
var PAGES = {
  back: function () { OS.backup.begin(box, function () { again = false; draw(); }); },
  key: function () { if (before) key.querySelector('h1').textContent = 'Now the key.'; note.textContent = OS.env.noWeb && here() ? 'Firefox is here. The button opens Google\u2019s page in it: sign in there, make a key and copy it. To come back to me, rest the mouse at the top of the screen, in the middle, and click the M.' : ''; },
  net: function () {
    box.appendChild(el('h1', '', leave === null ? 'Hello, I\u2019m Maya.' : 'Another network')); box.appendChild(el('p', '', (leave === null ? 'First I need the internet. ' : '') + 'Choose your Wi-Fi here, or plug in a network cable. I notice by myself when it works.'));
    ui.words = el('p', 'small'); box.appendChild(ui.words); var l = el('div'); l.id = 'begin-nets'; l.appendChild(el('p', 'small', 'Looking for networks\u2026')); box.appendChild(l); OS.post('scan');
    box.appendChild(button(leave === null ? 'Go on without the internet' : 'Go back', 'link', function () { skip.net = true; leave = null; draw(); }));
  },
  web: function () {
    box.appendChild(el('h1', '', 'Firefox is on its way.')); box.appendChild(el('p', '', 'It is my web browser, and it comes from Mozilla. You need it for the next step, a free key from Google. You don\u2019t have to do anything.'));
    ui.bar = el('div', 'bar'); ui.fill = el('i'); ui.bar.setAttribute('role', 'progressbar'); ui.bar.appendChild(ui.fill); box.appendChild(ui.bar); ui.how = el('p', 'small'); ui.how.setAttribute('aria-live', 'polite'); box.appendChild(ui.how); ui.bad = el('p', 'problem'); box.appendChild(ui.bad);
    box.appendChild(button('Choose another network', 'link', function () { leave = net ? net.words : ''; draw(); }));
    box.appendChild(document.createTextNode(' ')); box.appendChild(button('I have a key already', 'link', function () { skip.web = true; draw(); }));
  }
};
function mb(n) { return Math.round(n / 1e6); }
function words() {
  return { waiting: 'I am waiting for the internet. It goes on by itself from where it stopped.', looking: 'Asking Mozilla for the newest one\u2026', coming: far.of ? mb(far.got) + ' of ' + mb(far.of) + ' MB' : 'It is coming\u2026',
    settling: 'It has arrived and is being put in place. On a slow stick this takes a few minutes.', again: 'I try again every half minute.', here: 'It is here.' }[far.state] || '';
}
function trouble() {
  if (far.state !== 'again' || far.tries < 2) return '';
  return far.why === 'clock' ? 'The clock of this computer seems to be wrong, so Mozilla\u2019s certificate is not accepted. It is set by the internet, usually within a minute or two.' : far.why === 'room' ? 'There is no room left for it on the stick. It should hold 8 GB or more.'
    : 'Mozilla does not answer. If this network wants you to sign in on a page first, take another one, such as your phone\u2019s hotspot.';
}
function bar() {
  if (!ui.bar) return; var p = far.state === 'settling' || far.state === 'here' ? 100 : far.of ? Math.min(100, 100 * far.got / far.of) : 0; if (far.of) ui.was = p; else if (far.state === 'waiting' || far.state === 'again') p = ui.was || 0;
  ui.fill.style.width = p + '%'; ui.bar.classList.toggle('busy', far.state === 'settling' || far.state === 'looking'); ui.bar.setAttribute('aria-valuenow', Math.round(p)); if (ui.how.textContent !== words()) ui.how.textContent = words(); if (ui.bad.textContent !== trouble()) ui.bad.textContent = trouble();
}
function tile() { var t = $('app-web'); if (t) t.lastChild.textContent = here() ? 'Web' : far.of && far.state === 'coming' ? 'Web, ' + Math.floor(100 * far.got / far.of) + ' %' : 'Web, on its way'; }
function look() {
  OS.hand('arriving', {}, function (f) {
    if (f && f.state) far = f; tile(); draw();
    if (!here()) return setTimeout(look, setUp ? 700 : 3000);
    if (wants && Date.now() - since < 900000) OS.post('web', [wants]); wants = '';
  });
}
OS.on('noWeb', function (url) {      // the browser was asked for before it was there
  wants = url || ''; since = Date.now(); if (!here()) tile(); if (setUp) { skip.web = false; if (shown === 'key' && !$('key').value) { shown = ''; } return draw(); }
  if (Date.now() - told < 20000) return; told = Date.now(); OS.say('Firefox is still on its way from Mozilla' + (far.state === 'coming' && far.of ? ', ' + mb(far.got) + ' of ' + mb(far.of) + ' MB so far' : far.state === 'waiting' ? '; it waits for the internet' : '') + '. ' + (url ? 'I open the page as soon as it is here.' : 'The button Web shows how far it is.'));
});
OS.also(function (s) { var was = setUp; setUp = !s.ready && !s.keyOk; if (setUp) draw(); else if (was) { box.classList.add('hidden'); shown = ''; } });
OS.begin = function (n) { net = n; draw(); };
setTimeout(function () { if (!net) OS.begin({ online: false, words: '' }); }, 6000);
setInterval(function () { if (setUp && shown === 'net') OS.post('net'); }, 2500);
// the browser takes its time at its first start, above all from a stick
key.querySelector('[data-open]').addEventListener('click', function () { if (!here()) return; var b = this, was = b.textContent; if (b.disabled) return; setTimeout(function () { b.disabled = true; b.textContent = 'Opening Firefox\u2026'; }, 0); var back = function () { b.disabled = false; b.textContent = was; }; window.addEventListener('blur', back, { once: true }); setTimeout(back, 30000); });
if (!here()) { tile(); window.addEventListener('load', look); }      // hands.js comes after this one
}());
