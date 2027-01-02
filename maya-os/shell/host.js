// The native side of brain.js on Maya OS. On the Mac this is main.m; here her mind runs in the page itself and
// maya.py does the rest. A question that needs its answer at once goes through prompt(), which waits for it.
/* global Brain, Maya */
var OS = (function () {
'use strict';
var word = window.MAYA_WORD || '';   // shows maya.py that it is this page that asks, and not a design in a frame
function ask(name, args) { return JSON.parse(prompt(JSON.stringify({ name: name, args: args || [], word: word }))); }
function post(name, args) { window.webkit.messageHandlers.maya.postMessage(JSON.stringify({ name: name, args: args || [], word: word })); }
var also = [], pending = false, loaded = false, seen = true, first = null, hears = {};
function draw() {
  if (pending) return;
  pending = true;
  setTimeout(function () {
    pending = false;
    if (!loaded || !seen) return; if (!OS.attach) return setTimeout(draw, 40);   // the rest of the page is still on its way
    var s = JSON.parse(Brain.state());
    Maya.show(s); firstSteps(s);
    if (hears.state) hears.state(s);
    also.forEach(function (f) { f(s); });
  }, 0);
}
// The key and the sync code that were pasted in Terminal while the stick was made.
var trying = 0;
function firstSteps(s) {
  if (!first) return;
  var box = document.getElementById('key');
  if (s.keyOk) {
    if (first.key) { first.key = ''; post('firstDone', [JSON.stringify(first)]); }
    if (first.sync && s.ready) { Brain.command('syncJoin', JSON.stringify({ code: first.sync })); first.sync = ''; post('firstDone', [JSON.stringify(first)]); }
    if (!first.key && !first.sync) first = null;
  } else if (first.key && box && !box.value && document.activeElement !== box) box.value = first.key;
}
function online(yes) {
  if (!yes || !first || !first.key || Date.now() - trying < 20000) return;
  trying = Date.now();
  Brain.command('setKey', JSON.stringify({ key: first.key }));
}
return {
  ask: ask, post: post, draw: draw, online: online,
  on: function (name, f) { hears[name] = f; },
  also: function (f) { also.push(f); },   // hears every new state too
  got: function (name, value) { if (hears[name]) hears[name](value); },
  done: function (id, status, text, location, error) { Brain.httpDone(id, status, text, location, error); },
  tell: function (name, json) {
    if (name === 'loaded') { first = ask('first'); Brain.start(); loaded = true; window.addEventListener('load', function () { post('loaded'); }); return draw(); }   // the rest of the page may still be on its way from a slow stick
    if (name === 'syncErase' && OS.step) return OS.step.erase(function () { Brain.command(name, json); });
    Brain.command(name, json);
  },
  seenNow: function () { return seen; },
  seen: function (yes) { seen = yes; if (OS.step) OS.step.seen(yes); Brain.setVisible(yes); Maya.awake(yes); if (yes) draw(); }
};
})();
var host = {
  read: function (name) { return OS.ask('read', [name]); },
  write: function (name, text) { OS.ask('write', [name, text]); },
  log: function (line) { OS.post('log', [String(line)]); },
  http: function (id, method, url, headers, body, follow) { OS.post('http', [id, method, url, headers, body, follow]); },
  wait: function (id, ms) { setTimeout(function () { OS.done(id, 0, '', '', ''); }, ms); },
  changed: function () { OS.draw(); },
  notify: function (title, text) { OS.post('notify', [title, text]); },
  speak: function (id, text, voice, rate) { OS.post('speak', [id, text, voice, rate]); },
  hush: function () { OS.post('hush'); },
  voices: (function () { var list = null; return function () { return list || (list = OS.ask('voices')); }; })(),
  onScreen: function () { return OS.ask('onScreen'); },
  open: function (url) { OS.post('web', [url]); },
  files: function () { OS.got('documents', { folder: 'maya' }); },
  atLogin: function () { return true; }, login: function () {},
  dice: function (n) { return Array.prototype.slice.call(crypto.getRandomValues(new Uint8Array(n))); },
  hmac: function (key, code, text) { return OS.ask('hmac', [key, code, text]); },
  lock: function (enc, mac, id, words) { return OS.ask('lock', [enc, mac, id, words]); },
  unlock: function (enc, mac, id, blob) { return OS.ask('unlock', [enc, mac, id, blob]); },
  // Maya OS only: her own ways to show things. The answers go back to her.
  documents: function (folder, name, sort, back) { OS.got('documents', { folder: folder || '', find: name || '', sort: sort || '', back: !!back }); return (sort && OS.sortFiles ? OS.sortFiles(sort, back) + ' ' : '') + OS.ask('look', [folder || '', name || '']); },
  app: function (id) { return OS.openApp(id) ? 'It is open.' : 'There is no such app.'; },
  draft: function () { return OS.draft(); }
};
var env = OS.env = OS.ask('env'); if (env.api) { host.api = env.api; host.music = env.music; } if (env.sync) host.sync = env.sync;
