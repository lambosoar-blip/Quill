// Web radio: a few stations that are always there, and any other through the free directory radio-browser.info.
(function () {
'use strict';
var P = OS.panes, el = P.el, button = P.button, icon = P.icon, $ = function (id) { return document.getElementById(id); };
var KNOWN = [
  ['Jazz', [
    { name: 'WBGO', also: 'jazz 88.3 newark', place: 'Newark, jazz', urls: ['https://ais-sa8.cdnstream1.com/3629_128.mp3'] },
    { name: 'WBGO TOO', also: 'wbgo2 2 two hd2 the jazz bee', place: 'Newark, jazz, second channel', urls: ['https://ais-sa8.cdnstream1.com/3630_128.mp3'] },
    { name: 'Jazz24', also: 'knkx', place: 'Seattle, jazz', urls: ['https://knkx-live-a.edge.audiocdn.com/6285_256k'] },
    { name: 'KCSM Jazz 91', also: '', place: 'San Mateo, jazz', urls: ['http://ice7.securenetsystems.net/KCSM2'] },
    { name: 'WDCB', also: 'jazz blues', place: 'Chicago, jazz and blues', urls: ['http://wdcb-ice.streamguys.org/wdcb128'] },
    { name: 'WKCR', also: 'columbia university', place: 'New York, jazz and more', urls: ['https://wkcr.streamguys1.com:80/live'] }]],
  ['France and the world', [
    { name: 'France Culture', also: 'radio france', place: 'Paris, talk and ideas', urls: ['https://icecast.radiofrance.fr/franceculture-hifi.aac', 'https://icecast.radiofrance.fr/franceculture-midfi.mp3'] },
    { name: 'France Musique', also: 'radio france', place: 'Paris, classical and jazz', urls: ['https://icecast.radiofrance.fr/francemusique-hifi.aac', 'https://icecast.radiofrance.fr/francemusique-midfi.mp3'] },
    { name: 'RFI', also: 'monde radio france internationale', place: 'Paris, world news in French', urls: ['https://rfimonde-96k.ice.infomaniak.ch/rfimonde-96k.mp3', 'http://live02.rfi.fr/rfimonde-32.mp3'] },
    { name: 'BBC World Service', also: 'news', place: 'London, world news', urls: ['https://stream.live.vc.bbcmedia.co.uk/bbc_world_service', 'http://stream.live.vc.bbcmedia.co.uk/bbc_world_service'] }]],
  ['NPR and its stations', [
    { name: 'NPR', also: 'national public radio news', place: 'News and talk', urls: ['https://npr-ice.streamguys1.com/live.mp3'] },
    { name: 'WNYC FM', also: '93.9', place: 'New York', urls: ['https://fm939.wnyc.org/wnycfm', 'https://fm939.wnyc.org/wnycfm.aac'] },
    { name: 'WNYC AM', also: '820', place: 'New York', urls: ['https://am820.wnyc.org/wnycam', 'https://am820.wnyc.org/wnycam.aac'] },
    { name: 'WQXR', also: 'classical', place: 'New York, classical', urls: ['https://stream.wqxr.org/wqxr', 'https://stream.wqxr.org/wqxr.aac'] },
    { name: 'WBUR', also: '90.9', place: 'Boston', urls: ['http://wbur-sc.streamguys.com/wbur'] },
    { name: 'KQED', also: '88.5', place: 'San Francisco', urls: ['https://streams.kqed.org/kqedradio', 'http://streams.kqed.org/kqedradio'] },
    { name: 'KCRW', also: '89.9', place: 'Santa Monica', urls: ['https://streams.kcrw.com/kcrw_aac'] }]]];
var own = []; try { own = JSON.parse(OS.ask('read', ['radio.json'])) || []; } catch (e) {}
var sound = new Audio(), now = null, on = false, turn = 0, ui = null, mini = el('div'), wait; sound.preload = 'none';
function all() { return KNOWN.reduce(function (a, g) { return a.concat(g[1]); }, []).concat(own); }
function plain(s) { return String(s || '').toLowerCase().replace(/[^\w.]+/g, ' ').trim(); }
function match(words, list) {   // the station that is meant, or null
  var w = plain(words).split(' ').filter(function (x) { return x && !/^(radio|station|fm|the|live|jazz)$/.test(x); }), best = null, most = 0; if (!w.length) w = plain(words).split(' ');
  list.forEach(function (s) { var n = plain(s.name), t = n + ' ' + plain(s.also) + ' ' + plain(s.place), hit = w.filter(function (x) { return (' ' + t + ' ').indexOf(' ' + x) >= 0; }).length, score = hit / w.length + (n === plain(words) ? 1 : 0) + (n.indexOf(w[0]) === 0 ? .2 : 0); if (hit === w.length && score > most) { most = score; best = s; } });
  return best;
}
// Tries every address of a station, then the directory's. done('') once it is really heard.
function play(s, done) {
  var mine = ++turn, urls = s.urls.slice(), asked = !!s.found; done = done || function () {}; now = s; on = true; draw('Connecting\u2026'); if (OS.quiet) OS.quiet('radio');
  function next() {
    clearTimeout(wait); if (mine !== turn) return done('Something else was started.');
    if (!urls.length && !asked) { asked = true; return OS.hand('stations', { words: s.name }, function (r) { var f = r && match(s.name, r.list); if (f) urls = f.urls.slice(); if (!urls.length) return fail(); next(); }); }
    if (!urls.length) return fail();
    sound.src = urls.shift(); wait = setTimeout(next, 15000); sound.play().catch(function () {});
  }
  function fail() { on = false; sound.removeAttribute('src'); sound.load(); var w = s.name + ' does not answer just now.'; draw(w); done(w); }
  sound.onerror = function () { if (sound.getAttribute('src')) next(); };
  sound.onplaying = function () { clearTimeout(wait); if (mine === turn) { draw(''); done(''); } };
  sound.onwaiting = function () { clearTimeout(wait); wait = setTimeout(next, 20000); if (mine === turn) draw('Connecting\u2026'); };
  sound.onended = next; next();
}
function stop() { turn++; clearTimeout(wait); on = false; sound.pause(); sound.removeAttribute('src'); sound.load(); draw(''); }
function toggle() { if (on) stop(); else if (now) play(now); }
function find(words, tag, done) { OS.hand('stations', { words: words, tag: tag || '' }, function (r) { done(r || { list: [], problem: 'The list of stations could not be reached.' }); }); }
function add(s) { if (all().some(function (x) { return x.urls[0] === s.urls[0]; })) return; own.unshift({ name: s.name, place: s.place, urls: s.urls, found: true }); own = own.slice(0, 60); OS.ask('write', ['radio.json', JSON.stringify(own)]); }
function row(s, box, mine) {
  var b = button('', 'file', function () { if (now === s && on) stop(); else { if (!mine && s.fresh) { s.found = true; add(s); } play(s); } }); b.station = s; b.appendChild(icon('radio')); b.appendChild(el('b', '', s.name)); b.appendChild(el('span', '', s.place || '')); box.appendChild(b);
  if (mine) { var x = button('', 'tool', function (e) { e.stopPropagation(); own = own.filter(function (o) { return o !== s; }); OS.ask('write', ['radio.json', JSON.stringify(own)]); list(); }); x.title = 'Take off the list'; x.setAttribute('aria-label', 'Take ' + s.name + ' off the list'); x.appendChild(icon('close', 14)); var line = el('div', 'with-x'); box.replaceChild(line, b); line.appendChild(b); line.appendChild(x); }
}
function list() {
  if (!ui) return; ui.shelf.textContent = '';
  if (own.length) { ui.shelf.appendChild(el('h3', '', 'Yours')); own.forEach(function (s) { row(s, ui.shelf, true); }); }
  KNOWN.forEach(function (g) { ui.shelf.appendChild(el('h3', '', g[0])); g[1].forEach(function (s) { row(s, ui.shelf); }); });
  ui.shelf.appendChild(button('More stations that carry NPR', 'button tiny', function () { search('', 'npr'); })); draw(ui.words);
}
function search(words, tag) {
  ui.shelf.textContent = ''; ui.shelf.appendChild(el('p', 'empty', 'Looking\u2026'));
  find(words, tag, function (r) {
    ui.shelf.textContent = ''; ui.shelf.appendChild(button('Back to the list', 'button tiny', function () { ui.field.value = ''; list(); }));
    r.list.forEach(function (s) { s.fresh = true; row(s, ui.shelf); }); if (!r.list.length) ui.shelf.appendChild(el('p', 'empty', r.problem || 'No station with a name like that.')); draw(ui.words);
  });
}
function draw(words) {
  var b = [mini.play]; if (ui) { b.push(ui.play); ui.words = words; ui.now.textContent = now ? now.name : 'Choose a station'; ui.problem.textContent = words || ''; Array.prototype.forEach.call(ui.shelf.querySelectorAll('.file'), function (n) { n.classList.toggle('now', on && n.station === now); }); }
  b.forEach(function (x) { x.replaceChild(icon(on ? 'hold' : 'go', 20), x.firstChild); x.title = on ? 'Stop' : 'Play'; x.setAttribute('aria-label', x.title); });
  mini.name.textContent = now ? now.name : ''; mini.classList.toggle('hidden', !on || P.shown() === 'radio');
}
mini.id = 'mini-radio'; mini.className = 'hidden mini'; mini.play = button('', 'round', toggle); mini.play.appendChild(icon('go', 20)); mini.name = button('', 'name', function () { OS.openApp('radio'); }); mini.appendChild(mini.play); mini.appendChild(mini.name); $('side').insertBefore(mini, $('launch'));
OS.app({ id: 'radio', name: 'Radio', icon: 'radio', after: 'player', open: function () {
  P.open('radio', 'Radio', function (p) {
    ui = { now: el('div', 'playing'), problem: el('p', 'small'), shelf: el('div', 'shelf'), field: el('input', 'field'), words: '' }; var bar = el('div', 'transport'), keys = el('div', 'keys');
    ui.play = button('', 'round big', toggle); ui.play.appendChild(icon('go', 20)); bar.appendChild(ui.now); bar.appendChild(ui.problem); keys.appendChild(ui.play); bar.appendChild(keys);
    ui.field.type = 'text'; ui.field.placeholder = 'Find a station by name'; ui.field.spellcheck = false; ui.field.setAttribute('aria-label', 'Find a station by name'); ui.field.onkeydown = function (e) { if (e.key === 'Enter' && ui.field.value.trim()) search(ui.field.value.trim()); };
    p.body.appendChild(bar); var f = el('div', 'finder'); f.appendChild(ui.field); p.body.appendChild(f); p.body.appendChild(ui.shelf); p.show = p.hide = function () { setTimeout(function () { draw(ui.words); }, 0); }; list();
  });
} });
OS.radio = {
  on: function () { return on && now ? now.name : ''; }, stop: stop, again: function (done) { if (now) play(now, done); else done('No station was playing.'); }, last: function () { return now; },
  names: function () { return all().map(function (s) { return s.name + (s.place ? ' (' + s.place + ')' : ''); }); },
  find: function (words, done) { find(/^npr\b/i.test(words) ? '' : words, /^npr\b/i.test(words) ? 'npr' : '', done); },
  play: function (words, done) {   // done(what happened)
    function told(s) { return function (bad) { done(bad || s.name + ' is playing.'); }; }
    var s = words ? match(words, all()) : now || KNOWN[0][1][0]; if (s) return play(s, told(s));
    find(words, '', function (r) { var f = match(words, r.list) || r.list[0]; if (!f) return done(r.problem || 'No station called \u201c' + words + '\u201d was found.'); f.found = true; add(f); list(); play(f, told(f)); });
  }
};
})();
