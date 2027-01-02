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
var sound = new Audio(), now = null, on = false, turn = 0, ui = null, told = null, looking = false, mini = el('div'), wait; sound.preload = 'none';
// The list is the user's own: groups of stations in radio.json, in their order. A station that came with Maya OS is kept there by its first
// name (`of`) and what was changed on it, so that an update can still mend its address. What was taken off stays in `gone` and can come back.
// Until something is changed nothing is written; before 1.8.1 the file held only the stations the user had added.
var groups = [], gone = [];
function known(name) { var f = null; KNOWN.forEach(function (g) { g[1].forEach(function (s) { if (s.name === name) f = s; }); }); return f; }
function good(u) { return typeof u === 'string' && /^https?:\/\/[^\s"<>]+$/i.test(u) && u.length < 2000; }
function real(s) {   // from the file; null when there is nothing to play
  if (!s || typeof s !== 'object') return null; var k = s.of ? known(s.of) : null, u = Array.isArray(s.urls) ? s.urls.filter(good) : []; if (!k && !(u.length && s.name)) return null;
  return { of: k ? s.of : '', name: String(s.name || k.name), place: String(s.place != null ? s.place : k ? k.place : ''), also: k ? k.also + ' ' + k.name : '', urls: u.length ? u : k.urls.slice(), own: !!u.length, found: !!u.length };
}
function bare(s, group) { var o = {}, k = s.of ? known(s.of) : null; if (k) o.of = s.of; if (!k || s.name !== k.name) o.name = s.name; if (!k || s.place !== k.place) o.place = s.place; if (s.own || !k) o.urls = s.urls; if (group) o.group = group; return o; }
function all() { return groups.reduce(function (a, g) { return a.concat(g.list); }, []); }
function clean(w) { return String(w || '').replace(/\s+/g, ' ').trim().slice(0, 80); }
function group(name) { var n = clean(name).toLowerCase(); return groups.filter(function (g) { return g.name.toLowerCase() === n; })[0]; }
function into(name, s, first) { name = clean(name) || 'Yours'; var g = group(name); if (!g) { g = { name: name, list: [] }; if (name === 'Yours') groups.unshift(g); else groups.push(g); } if (first) g.list.unshift(s); else g.list.push(s); }
function of(s) { return groups.filter(function (g) { return g.list.indexOf(s) >= 0; })[0]; }
function out(s) { var g = of(s); if (g) g.list.splice(g.list.indexOf(s), 1); return g; }
(function () {
  var text = '', kept = null; try { text = OS.ask('read', ['radio.json']) || ''; kept = JSON.parse(text || '[]'); } catch (e) { if (text) OS.ask('write', ['radio-unreadable.json', text]); }
  if (Array.isArray(kept)) { kept = kept.map(real).filter(Boolean); if (kept.length) groups.push({ name: 'Yours', list: kept }); }
  else if (kept && Array.isArray(kept.groups)) {
    groups = kept.groups.filter(function (g) { return g && g.name && Array.isArray(g.list); }).map(function (g) { return { name: String(g.name), list: g.list.map(real).filter(Boolean) }; });
    gone = (Array.isArray(kept.gone) ? kept.gone : []).map(function (s) { var r = real(s); if (r) r.group = String(s.group || ''); return r; }).filter(Boolean);
  }
  var here = all().concat(gone).map(function (s) { return s.of; });   // a station that an update brings for the first time goes to its group
  KNOWN.forEach(function (g) { g[1].forEach(function (s) { if (here.indexOf(s.name) < 0) into(g[0], real({ of: s.name })); }); }); groups = groups.filter(function (g) { return g.list.length; });
})();
function keep() {
  groups = groups.filter(function (g) { return g.list.length; }); if (!looking) list();
  OS.ask('write', ['radio.json', JSON.stringify({ v: 2, groups: groups.map(function (g) { return { name: g.name, list: g.list.map(function (s) { return bare(s); }) }; }), gone: gone.map(function (s) { return bare(s, s.group); }) })]);
}
function takeOff(s) { var g = out(s); if (!g) return; s.group = g.name; gone.unshift(s); if (now === s && on) stop(); keep(); }
function bringBack(s) { var i = gone.indexOf(s); if (i < 0) return; gone.splice(i, 1); into(s.group, s); delete s.group; keep(); }
function put(s, name) { var g = group(name); if (g && g === of(s)) return; out(s); into(name, s); }
function plain(s) { return String(s || '').toLowerCase().replace(/[^\w.]+/g, ' ').trim(); }
function match(words, list) {   // the station that is meant, or null
  var w = plain(words).split(' ').filter(function (x) { return x && !/^(radio|station|fm|the|live|jazz)$/.test(x); }), best = null, most = 0; if (!w.length) w = plain(words).split(' ');
  list.forEach(function (s) { var n = plain(s.name), t = n + ' ' + plain(s.also) + ' ' + plain(s.place), hit = w.filter(function (x) { return (' ' + t + ' ').indexOf(' ' + x) >= 0; }).length, score = hit / w.length + (n === plain(words) ? 1 : 0) + (n.indexOf(w[0]) === 0 ? .2 : 0); if (hit === w.length && score > most) { most = score; best = s; } });
  return best;
}
function tell(w) { var t = told; told = null; if (t) t(w); }   // whoever asked for a station hears once what became of it
// Tries every address of a station, then the directory's. done('') once it is really heard.
function play(s, done) {
  clearTimeout(wait); tell('Something else was started.'); told = done || null;
  var mine = ++turn, urls = s.urls.slice(), asked = !!s.found; now = s; on = true; draw('Connecting\u2026');
  function next() {
    if (mine !== turn) return; clearTimeout(wait);
    if (!urls.length && !asked) { asked = true; wait = setTimeout(next, 30000); return OS.hand('stations', { words: s.of || s.name }, function (r) { if (mine !== turn) return; var f = r && match(s.of || s.name, r.list || []); if (f) urls = f.urls.slice(); next(); }); }
    if (!urls.length) return fail(s.name + ' does not answer just now.');
    sound.src = urls.shift(); wait = setTimeout(next, 15000); sound.play().catch(function () {});
  }
  function fail(w) { clearTimeout(wait); turn++; on = false; sound.removeAttribute('src'); sound.load(); draw(w); tell(w); }
  sound.onerror = function () { if (sound.getAttribute('src')) next(); };
  sound.onplaying = function () { clearTimeout(wait); if (mine === turn) { draw(''); tell(''); } };
  sound.onwaiting = function () { if (mine !== turn) return; clearTimeout(wait); wait = setTimeout(next, 20000); draw('Connecting\u2026'); };
  sound.onended = next;
  try { OS.quiet('radio'); next(); } catch (e) { fail('The radio did not start: something went wrong in Maya OS.'); setTimeout(function () { throw e; }); }   // it is written down with the other problems
}
function stop() { turn++; clearTimeout(wait); on = false; tell('It was stopped before it was heard.'); sound.pause(); sound.removeAttribute('src'); sound.load(); draw(''); }
function toggle() { if (on) stop(); else if (now) play(now); }
function find(words, tag, done) { OS.hand('stations', { words: words, tag: tag || '' }, function (r) { done(r || { list: [], problem: 'The list of stations could not be reached.' }); }); }
function same(u) { return all().filter(function (x) { return x.urls.indexOf(u) >= 0; })[0]; }
function add(s, name) {   // on the list, or the one that is there already with this address
  var old = same(s.urls[0]); if (old) return old; var back = gone.filter(function (x) { return x.urls.indexOf(s.urls[0]) >= 0; })[0]; if (back) { bringBack(back); return back; }
  var n = { of: '', name: clean(s.name), place: clean(s.place), also: '', urls: s.urls.slice(0, 6), own: true, found: true }; into(name || 'Yours', n, !name); keep(); return n;
}
var editing = false, drag = null, dragged = 0;
function tool(name, words, act, size) { var x = button('', 'tool', function (e) { e.stopPropagation(); act(e); }); x.title = words; x.setAttribute('aria-label', words); x.appendChild(icon(name, size || 14)); return x; }
function press(s) { if (now === s && on) stop(); else play(s); }
function row(s, box, fresh) {   // `fresh`: found in the directory, goes on the list when it is played
  var b = button('', 'file', function () { if (Date.now() - dragged < 300) return; if (fresh) b.station = add(s); press(b.station); });
  b.station = fresh && same(s.urls[0]) || s; b.appendChild(icon('radio')); b.appendChild(el('b', '', s.name)); b.appendChild(el('span', '', s.place || '')); if (fresh) return box.appendChild(b);
  var line = el('div', 'with-x station'); line.station = s; line.appendChild(b); box.appendChild(line); line.oncontextmenu = function (e) { e.preventDefault(); menu(e.clientX, e.clientY, s); };
  b.onpointerdown = function (e) { if (!e.button && e.pointerType !== 'touch') drag = { s: s, x: e.clientX, y: e.clientY }; };
  if (editing) { line.appendChild(tool('pencil', 'Change ' + s.name, function () { form(s); }, 15)); line.appendChild(tool('close', 'Take ' + s.name + ' off the list', function () { takeOff(s); })); return; }
  var m = tool('more', 'More about ' + s.name, function () { var r = m.getBoundingClientRect(); menu(r.right - 200, r.bottom, s); }); m.classList.add('more'); line.appendChild(m);
}
function shift(s, d) {   // one place up or down, also into the group above or below
  var g = of(s), i = g.list.indexOf(s), n = groups[groups.indexOf(g) + d]; if (g.list[i + d]) { g.list.splice(i, 1); g.list.splice(i + d, 0, s); } else if (n) { g.list.splice(i, 1); if (d < 0) n.list.push(s); else n.list.unshift(s); } keep();
}
function menu(x, y, s) {
  var g = of(s), i = g.list.indexOf(s), n = groups.indexOf(g);
  function others() { OS.menu(x, y, ['Put \u201c' + s.name + '\u201d in'].concat(groups.filter(function (o) { return o !== g; }).map(function (o) { return [o.name, function () { put(s, o.name); keep(); }]; }), ['-', ['A new group\u2026', function () { form(s, true); }]])); }
  OS.menu(x, y, [[now === s && on ? 'Stop' : 'Play', function () { press(s); }], '-', ['Change\u2026', function () { form(s); }], ['Move up', function () { shift(s, -1); }, !i && !n], ['Move down', function () { shift(s, 1); }, i === g.list.length - 1 && n === groups.length - 1], ['Put in another group\u2026', others], '-', ['Take off the list', function () { takeOff(s); }]]);
}
function heading(g) {
  var h = el('h3', 'group', g.name), n = groups.indexOf(g); h.group = g; ui.shelf.appendChild(h);
  function rename() {
    var f = el('input', 'field'), over = false; f.type = 'text'; f.value = g.name; f.maxLength = 80; f.setAttribute('aria-label', 'Name of the group'); h.textContent = ''; h.appendChild(f); f.focus(); f.select();
    function end(yes) { if (over) return; over = true; var w = clean(f.value), o = group(w); if (!yes || !w || w === g.name) return list(); if (o && o !== g) { o.list = o.list.concat(g.list); g.list = []; } else g.name = w; keep(); }   // the name of another group: the two become one
    f.onkeydown = function (e) { if (e.key === 'Enter') end(true); if (e.key === 'Escape') { e.stopPropagation(); end(false); } }; f.onblur = function () { end(true); };
  }
  function go(d) { groups.splice(n, 1); groups.splice(n + d, 0, g); keep(); }
  function more(x, y) { OS.menu(x, y, [['Rename the group\u2026', rename], ['Move the group up', function () { go(-1); }, !n], ['Move the group down', function () { go(1); }, n === groups.length - 1]]); }
  h.oncontextmenu = function (e) { e.preventDefault(); more(e.clientX, e.clientY); }; if (!editing) return;
  var t = tool('pencil', 'Rename or move the group ' + g.name, function () { var r = t.getBoundingClientRect(); more(r.left, r.bottom); }); h.appendChild(t);
}
function list() {
  looking = false; if (!ui) return; var at = ui.shelf.scrollTop, line = el('div', 'radio-do'); ui.shelf.textContent = ''; ui.shelf.appendChild(line);
  line.appendChild(button('Add a station', 'button', function () { form(null); })); line.appendChild(button(editing ? 'Done' : 'Edit the list', 'button', function () { editing = !editing; list(); }));
  if (editing) ui.shelf.appendChild(el('p', 'small radio-how', 'Drag a station to where you want it. The pencil changes its name, its group or its address, and the cross takes it off the list.'));
  groups.forEach(function (g) { heading(g); g.list.forEach(function (s) { row(s, ui.shelf); }); });
  if (editing && gone.length) { ui.shelf.appendChild(el('h3', '', 'Taken off')); gone.forEach(function (s) { var l = el('div', 'with-x away'); l.appendChild(el('b', '', s.name)); l.appendChild(button('Bring back', 'button', function () { bringBack(s); })); ui.shelf.appendChild(l); }); }
  if (!editing) ui.shelf.appendChild(button('More stations that carry NPR', 'button tiny', function () { search('', 'npr'); })); ui.shelf.scrollTop = at; draw(ui.words);
}

// ---------------------------------------------------------------- putting a station in its place with the mouse
function under(e) {   // the station or the group under the mouse
  var n = document.elementFromPoint(e.clientX, e.clientY); n = n && n.closest('#pane-radio .station, #pane-radio .group'); if (!n) return null; if (n.group) return { n: n, g: n.group };
  var r = n.getBoundingClientRect(); return n.station === drag.s ? null : { n: n, s: n.station, after: e.clientY > r.top + r.height / 2 };
}
function unmark() { if (drag.to) drag.to.n.classList.remove('before', 'after', 'drop'); }
function roll() { var r = ui.shelf.getBoundingClientRect(); if (drag.py < r.top + 36) ui.shelf.scrollTop -= 12; else if (drag.py > r.bottom - 36) ui.shelf.scrollTop += 12; }
document.addEventListener('pointermove', function (e) {
  if (!drag) return; if (!(e.buttons & 1)) return drop(false);
  if (!drag.ghost) { if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 8) return; drag.ghost = el('div', 'ghost', drag.s.name); document.body.appendChild(drag.ghost); document.documentElement.classList.add('dragging'); drag.py = e.clientY; drag.roll = setInterval(roll, 40); }
  drag.py = e.clientY; drag.ghost.style.transform = 'translate(' + (e.clientX + 14) + 'px,' + (e.clientY + 12) + 'px)'; unmark(); drag.to = under(e); if (drag.to) drag.to.n.classList.add(drag.to.g ? 'drop' : drag.to.after ? 'after' : 'before');
});
function drop(yes) {
  var d = drag; if (!d) return; unmark(); drag = null; if (!d.ghost) return; clearInterval(d.roll); d.ghost.remove(); document.documentElement.classList.remove('dragging'); dragged = Date.now(); if (!yes || !d.to) return;
  out(d.s); if (d.to.g) d.to.g.list.unshift(d.s); else { var l = of(d.to.s).list; l.splice(l.indexOf(d.to.s) + (d.to.after ? 1 : 0), 0, d.s); } keep();
}
document.addEventListener('pointerup', function () { drop(true); }); document.addEventListener('pointercancel', function () { drop(false); });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && drag && drag.ghost) { e.preventDefault(); e.stopPropagation(); drop(false); } }, true);

// ---------------------------------------------------------------- a station of the user's own
// Looks at what is behind an address (hands.py), then listens to it. done('' or what is wrong, the station, 'page', 'silent' or 'bad')
function tryOut(url, name, done) {
  url = String(url || '').trim(); if (url && (!/^[a-z][a-z0-9+.-]*:/i.test(url) || /^[\w.-]+:\d+(\/|$)/.test(url))) url = 'http://' + url; if (!good(url)) return done('That is not the address of a station. It begins with http:// or https://.', null, 'bad');
  OS.hand('stream', { url: url }, function (r) {
    var u = r && r.urls ? r.urls.filter(good) : []; if (!u.length) return done(r && r.problem || 'The address could not be looked at.', null, r && r.page ? 'page' : 'bad');
    var s = { of: '', name: clean(name) || clean(r.name) || url.replace(/^https?:\/\/(www\.)?/i, '').split(/[\/:?]/)[0], place: '', also: '', urls: u, own: true, found: true };
    play(s, function (bad) { done(/does not answer/.test(bad) ? 'Nothing could be heard from this address.' : bad, s, bad ? 'silent' : ''); });
  });
}
var box = null;
function shutForm() { if (box) box.remove(); box = null; }
function form(s, fresh) {   // a new station when s is null; `fresh`: it goes to a new group
  shutForm(); var b = box = el('div', 'ask-card station-card'), f = {}, busy = false, words = el('p', 'small say'), extra = el('div', 'extra'), foot = el('div'), pick = el('select'), go = button(s ? 'Keep' : 'Listen and add', 'button', save); b.setAttribute('role', 'dialog'); b.appendChild(el('h3', '', s ? 'Change the station' : 'Add a station'));
  function say(w, at) { words.textContent = w; extra.textContent = ''; if (at) at.focus(); }
  function field(k, label, value, hint) { var l = el('label', '', label), i = f[k] = el('input', 'field'); i.type = 'text'; i.spellcheck = false; i.value = value || ''; i.placeholder = hint || ''; i.oninput = function () { if (!busy) say(''); }; l.appendChild(i); b.appendChild(l); }
  function choice(v, w) { var c = el('option', '', w); c.value = v; pick.appendChild(c); }
  if (!s) field('url', 'Address of its stream', '', 'https://\u2026'); field('name', 'Name', s && s.name, s ? '' : 'Leave it empty to take the station\u2019s own'); field('place', 'A few words about it', s && s.place, 'Antananarivo, jazz');
  var l = el('label', '', 'Group'); if (!group('Yours')) choice('Yours', 'Yours'); groups.forEach(function (o) { choice(o.name, o.name); }); choice('', 'A new group\u2026'); pick.value = fresh ? '' : s ? of(s).name : group('Yours') ? group('Yours').name : 'Yours'; l.appendChild(pick); b.appendChild(l);
  field('group', 'Name of the new group'); function which() { f.group.parentNode.classList.toggle('hidden', !!pick.value); } pick.onchange = function () { which(); if (!pick.value) f.group.focus(); }; which(); if (s) field('url', 'Address of its stream', s.urls[0]);
  b.appendChild(words); b.appendChild(extra); foot.appendChild(go); foot.appendChild(button('Cancel', 'button', leave)); b.appendChild(foot);
  function leave() { if (busy) stop(); shutForm(); }
  b.onkeydown = function (e) { if (e.key === 'Escape') { e.stopPropagation(); leave(); } else if (e.key === 'Enter' && e.target.tagName === 'INPUT') save(); };
  function done(x) {   // x: the station as it was tried out, or null when its address stays
    var k = s || add(x, where()), name = clean(f.name.value); if (on && x && now === x) now = k; if (s && !of(s)) return shutForm();   // taken off meanwhile
    if (x && s) { s.urls = x.urls; s.own = s.found = true; } k.name = name || (s ? s.name : x.name); if (s || clean(f.place.value)) k.place = clean(f.place.value); put(k, where()); shutForm(); keep();
    Array.prototype.forEach.call(ui ? ui.shelf.querySelectorAll('.station') : [], function (n) { if (n.station === k) n.scrollIntoView({ block: 'nearest' }); });
  }
  function where() { return pick.value || clean(f.group.value); }
  function save() {
    if (busy) return; if (!where()) return say('The new group needs a name.', f.group); var u = f.url.value.trim(); if (!u) return say('The address of the stream is missing.', f.url); if (s && u === s.urls[0]) return done(null);
    function twin(u) { var t = same(u); if (!t || t === s) return false; say('This station is on the list already, as \u201c' + t.name + '\u201d.'); return true; }
    if (twin(u)) return; busy = go.disabled = true; say('Listening\u2026');
    tryOut(u, f.name.value, function (bad, x, why) {
      if (box !== b) { if (!bad) stop(); return; } busy = go.disabled = false; if (x && twin(x.urls[0])) return stop(); if (!bad) return done(x); say(bad);
      if (why === 'silent') extra.appendChild(button('Keep it anyway', 'link', function () { done(x); }));
      if (why === 'page' && !s) extra.appendChild(button('Look for the station by its name', 'link', function () { var w = clean(f.name.value); if (!w) return say('Write its name first.', f.name); shutForm(); if (ui) { ui.field.value = w; search(w); } }));
    });
  }
  document.body.appendChild(b); (fresh ? f.group : s ? f.name : f.url).focus();
}
function search(words, tag) {
  looking = true;
  ui.shelf.textContent = ''; ui.shelf.appendChild(el('p', 'empty', 'Looking\u2026'));
  find(words, tag, function (r) {
    if (!looking) return;
    ui.shelf.textContent = ''; ui.shelf.appendChild(button('Back to the list', 'button tiny', function () { ui.field.value = ''; list(); }));
    r.list.forEach(function (s) { row(s, ui.shelf, true); }); if (!r.list.length) ui.shelf.appendChild(el('p', 'empty', r.problem || 'No station with a name like that.')); draw(ui.words);
  });
}
function draw(words) {
  var b = [mini.play]; if (ui) { b.push(ui.play); ui.words = words; ui.now.textContent = now ? now.name : 'Choose a station'; ui.problem.textContent = words || ''; Array.prototype.forEach.call(ui.shelf.querySelectorAll('.file'), function (n) { n.classList.toggle('now', on && n.station === now); }); }
  b.forEach(function (x) { x.replaceChild(icon(on ? 'hold' : 'go', 20), x.firstChild); x.title = on ? 'Stop' : 'Play'; x.setAttribute('aria-label', x.title); });
  mini.name.textContent = now ? now.name : ''; mini.classList.toggle('hidden', !on || P.shown() === 'radio');
}
mini.id = 'mini-radio'; mini.className = 'hidden mini'; mini.play = button('', 'round', toggle); mini.play.appendChild(icon('go', 20)); mini.name = button('', 'name', function () { OS.openApp('radio'); }); mini.appendChild(mini.play); mini.appendChild(mini.name); $('side').insertBefore(mini, $('foot'));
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
  names: function () { return groups.map(function (g) { return g.name + ': ' + g.list.map(function (s) { return s.name + (s.place ? ' (' + s.place + ')' : ''); }).join('; '); }).concat(gone.length ? 'Taken off, can be brought back: ' + gone.map(function (s) { return s.name; }).join('; ') : []); },
  find: function (words, done) { find(/^npr\b/i.test(words) ? '' : words, /^npr\b/i.test(words) ? 'npr' : '', done); },
  play: function (words, done) {   // done(what happened)
    function told(s) { return function (bad) { done(bad || s.name + ' is playing.'); }; }
    var s = words ? match(words, all()) : now || all()[0]; if (s) return play(s, told(s)); if (!words) return done('There is no station on the list.');
    look(words, function (bad, f) { if (bad) return done(bad); var k = add(f); play(k, told(k)); });
  },
  // What Maya changes on the list: a is { do, station, name, group, address, before }. done(what happened)
  edit: function (a, done) {
    var s = a.station ? match(a.station, a.do === 'bring_back' ? gone : all()) : null, name = clean(a.name), g = clean(a.group);
    function said(k, w) { done('\u201c' + k.name + '\u201d ' + w + ' It is in the group \u201c' + of(k).name + '\u201d.'); }
    if (a.do === 'add') {
      if (!a.address) { if (!a.station && !name) return done('Which station? Its name or the address of its stream is needed.'); return look(a.station || name, function (bad, f) { if (bad) return done(bad + ' With the address of its stream it can be added too.'); var k = add(f, g); if (name && name !== k.name) { k.name = name; keep(); } said(k, 'is on the list.'); }); }
      return tryOut(a.address, name || a.station, function (bad, x) { if (bad) return done('Not added. ' + bad); var k = same(x.urls[0]), old = !!k; if (!k) k = add(x, g); if (now === x) now = k; draw(''); said(k, old ? 'was on the list already, and is playing.' : 'is on the list, and is playing.'); });
    }
    if (!s) return done(a.station ? 'There is no station called \u201c' + a.station + '\u201d ' + (a.do === 'bring_back' ? 'among those taken off.' : 'on the list.') : 'Which station?');
    if (a.do === 'take_off') { takeOff(s); return done('\u201c' + s.name + '\u201d is off the list. It can be brought back: in Radio, under Edit the list, or by asking you.'); }
    if (a.do === 'bring_back') { bringBack(s); return said(s, 'is back on the list.'); }
    function rest() {
      if (name) s.name = name; if (g) put(s, g); var b = a.before && match(a.before, all().filter(function (x) { return x !== s; })); if (b) { out(s); var l = of(b).list; l.splice(l.indexOf(b), 0, s); } keep();
      said(s, 'is changed.' + (b ? ' It stands before \u201c' + b.name + '\u201d.' : a.before ? ' There is no station called \u201c' + a.before + '\u201d, so its place is the same.' : ''));
    }
    if (!a.address) return rest(); tryOut(a.address, s.name, function (bad, x) { if (bad) return done('Nothing is changed. ' + bad); var t = same(x.urls[0]); if (t && t !== s) { stop(); return done('Nothing is changed: that address is on the list already, as \u201c' + t.name + '\u201d.'); } s.urls = x.urls; s.own = s.found = true; if (now === x) now = s; rest(); });
  }
};
function look(words, done) { find(words, '', function (r) { var f = match(words, r.list) || r.list[0]; done(f ? '' : r.problem || 'No station called \u201c' + words + '\u201d was found.', f); }); }
})();
