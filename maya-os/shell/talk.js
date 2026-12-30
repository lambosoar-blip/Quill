// The voice chat: the user talks, ear.py hears where they stop, Google writes it down (Brain's `heard`), and from there it is
// a message like any other, so that everything she can do from the chat works by voice too. Her answer is said aloud.
// It goes round: listen, hear, write, think, speak, listen. All sound is muted while it is the user's turn (ear.py).
(function () {
'use strict';
var P = OS.panes, el = P.el, button = P.button, $ = function (id) { return document.getElementById(id); };
var MIC = '<svg width="20" height="20" viewBox="0 0 20 20"><rect x="7.200" y="2.500" width="5.600" height="9.500" rx="2.800"/><path d="M4.500 9.500a5.500 5.500 0 0 0 11 0M10 15v2.700"/></svg>', HALT = '<svg width="20" height="20" viewBox="0 0 20 20"><rect x="5.500" y="5.500" width="9" height="9" rx="1.500"/></svg>';
var on = false, mode = '', timer = null, last = false, sounds = false, music = null, since = 0, note = '', told = false;
try { told = JSON.parse(OS.ask('read', ['voice chat.json'])).told; } catch (e) {}

var mic = el('button'); mic.id = 'mic'; mic.innerHTML = MIC; mic.title = 'Talk with Maya'; mic.setAttribute('aria-label', 'Talk with Maya'); mic.onclick = function () { if (on) stop(); else start(); };
$('composer').insertBefore(mic, $('always'));
var bar = el('div', 'hidden'), orb = el('button'), face = el('span'), words = el('div', 'words'), big = el('b'), small = el('span'), other = button('Another microphone', 'button tiny', next); bar.id = 'talk-bar'; orb.id = 'orb';
orb.appendChild(face); words.appendChild(big); words.appendChild(small); words.setAttribute('role', 'status'); bar.appendChild(orb); bar.appendChild(words); bar.appendChild(other); bar.appendChild(button('End', 'button', function () { stop(); })); $('view-talk').insertBefore(bar, $('composer'));
orb.onclick = press;

var SAYS = { listen: ['Listening', 'Talk to me. I answer when you pause.'], hear: ['I hear you', 'Pause when you are done.'], write: ['One moment\u2026', 'Working out what you said.'], think: ['Thinking\u2026', ''], speak: ['Speaking', 'Press the circle or Escape to talk now.'], deaf: ['I can\u2019t hear you', ''] };
function draw() {
  mic.classList.toggle('on', on); mic.title = on ? 'End the voice chat' : 'Talk with Maya'; var t = $('talk-scroll'), low = t.scrollHeight - t.scrollTop - t.clientHeight < 60; bar.className = on ? mode : 'hidden'; if (low) t.scrollTop = t.scrollHeight; if (!on) return;
  big.textContent = SAYS[mode][0]; small.textContent = note || (mode === 'think' ? Brain.now().doing : '') || SAYS[mode][1]; orb.title = mode === 'speak' ? 'Stop her and talk' : mode === 'deaf' ? 'Try again' : 'Listening'; orb.setAttribute('aria-label', orb.title);
  var i = mode === 'speak' ? HALT : MIC; if (face.shown !== i) { face.shown = i; face.innerHTML = i; } if (mode !== 'hear' && mode !== 'listen') orb.style.setProperty('--loud', 0);
  other.classList.toggle('hidden', mode !== 'deaf');
}
function turn(m, n) { mode = m; since = Date.now(); note = n || ''; draw(); }
function listen(n) { var b = Brain.now(); sounds = false; turn('listen', n || (told ? '' : 'What you say goes to Google to be understood. No recording is kept here.')); OS.post('listen'); OS.post('warm', [b.voice, b.rate]); }
function press() { if (mode === 'speak') OS.post('hush'); else if (mode === 'deaf') listen(); }

// ---------------------------------------------------------------- begin and end
function rest() {   // music stops for the talk, and what stopped goes on afterwards
  music = OS.radio.on() ? 'radio' : OS.player.on() ? 'player' : ''; if (music === 'radio') OS.radio.stop(); if (music === 'player') OS.player.pause();
  OS.hand('elsewhere', { do: 'pause' }, function (r) { if (r && !music) { if (on) music = 'elsewhere'; else OS.hand('elsewhere', { do: 'play' }); } });
}
function goOn() { if (music === 'radio' && OS.radio.last()) OS.radio.again(function () {}); if (music === 'player') OS.player.play(); if (music === 'elsewhere') OS.hand('elsewhere', { do: 'play' }); music = ''; }
function start(asked) {
  if (on) return; var b = Brain.now(); if (!b.ready) return; Maya.go('talk'); on = true; last = false; rest(); if (b.speaking && !asked) OS.post('hush');
  if (asked || b.thinking) turn('think'); else listen(told && OS.haiku.on() ? 'Google writes down what you say, then Haiku answers.' : ''); timer = setInterval(watch, 200);
}
function stop(quiet) {
  if (!on) return; on = false; clearInterval(timer); OS.post('deaf'); OS.post('cool'); if (mode === 'speak' && quiet !== 'said') OS.post('hush');
  mode = ''; draw(); if (sounds) music = ''; else goOn(); $('say').focus();
}
function watch() {   // looks at what her mind is doing; the page's own state only comes when the window is in front
  if (!on) return; var b = Brain.now();
  if (b.speaking) { if (mode === 'listen' || mode === 'hear') OS.post('deaf'); if (mode !== 'speak') turn('speak'); return; }
  if (b.thinking) { if (mode === 'listen' || mode === 'hear') OS.post('deaf'); if (mode !== 'think') turn('think'); else draw(); return; }
  if (sounds === 'radio' && !OS.radio.on()) sounds = false;   // that station did not answer
  if ((mode === 'think' || mode === 'speak') && Date.now() - since > 250) {
    if (last) return stop('said'); if (sounds) { stop('said'); return hint('The voice chat has ended, so that you can listen. Press the microphone to talk again.'); }
    listen(b.notice ? b.notice.text : '');
  }
}
var hintTimer; function hint(t) { var h = $('talk-hint') || el('p', 'small'); h.id = 'talk-hint'; h.style.cssText = 'text-align:center;margin:0 0 10px'; h.textContent = t; $('view-talk').insertBefore(h, $('composer')); clearTimeout(hintTimer); hintTimer = setTimeout(function () { h.remove(); }, 12000); }

// ---------------------------------------------------------------- what the ear says
OS.on('ear', function (e) {
  if (!on || !/^(listen|hear)$/.test(mode)) return;
  if (e.what === 'level') orb.style.setProperty('--loud', e.level);
  else if (e.what === 'hearing') turn('hear'); else if (e.what === 'open') turn('listen');
  else if (e.what === 'done') { if (!told) { told = true; OS.ask('write', ['voice chat.json', '{"told":true}']); } turn('write'); Brain.command('heard', '{}'); }
  else if (e.what === 'idle') { stop(); hint('The microphone went off, because nobody had talked for a while.'); }
  else turn('deaf', e.what === 'none' ? 'No microphone was found.' : e.what === 'silent' ? 'The microphone is on, but gives no sound at all.' : 'The microphone stopped. Press the circle to try again.');
});
OS.understood = function (bad, text) {
  if (!on || mode !== 'write') return; text = String(text || '').trim();
  if (bad) return listen(bad + ' Please say it again.'); if (!text || /^[\[(]\s*nothing\s*[\])]\W*$/i.test(text)) return listen('I didn\u2019t catch any words.');
  turn('think'); Brain.command('send', JSON.stringify({ text: text }));
};
function next() { OS.hand('mics', {}, function (l) { if (!on || !l) return; if (l.length < 2) return turn('deaf', l.length ? 'This is the only microphone: ' + l[0].name + '.' : 'No microphone was found.'); var i = l.findIndex(function (x) { return x.now; }), n = l[(i + 1) % l.length]; OS.hand('mic', { ident: n.id }, function () { if (on) listen('Now with: ' + n.name + '.'); }); }); }
document.addEventListener('keydown', function (e) { if (e.key !== 'Escape' || !on || document.querySelector('.pop') || document.querySelector('.ask-card')) return; if (mode === 'speak') press(); else stop(); });

OS.talking = function () { return on; };
OS.talk = {
  start: function () { if (on) return 'The voice chat is on already.'; if (!Brain.now().ready) return 'That is not possible yet.'; setTimeout(function () { start(true); }, 0); return 'The voice chat is on. Your answer is said aloud, and then the user can talk.'; },
  stop: function () { if (!on) return 'The voice chat is off already.'; last = true; return 'The voice chat ends after your answer.'; },
  // something to listen to was started or stopped on the user's wish while they talk with her
  music: function (starts, name) { if (!on) return; sounds = starts && name; if (!starts) music = ''; }
};
OS.microphones = function (p) { OS.hand('mics', {}, function (l) {   // in the panel for sound
  if (!l || !l.length || !p.isConnected) return; p.appendChild(el('h3', '', 'Microphone')); var s = el('select'); s.setAttribute('aria-label', 'Microphone'); s.style.maxWidth = '100%'; l.forEach(function (x) { var o = el('option', '', x.name); o.value = x.id; o.selected = x.now; s.appendChild(o); }); s.onchange = function () { OS.hand('mic', { ident: s.value }); }; p.appendChild(s);
}); };
})();
