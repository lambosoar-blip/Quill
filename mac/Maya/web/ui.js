// What the window shows. All thinking happens in app/brain.js; this page draws the state it sends
// and passes clicks back. OS X 10.11 has an old Safari inside, so plain ES5 only.
(function () {
'use strict';
var S = null, view = 'talk', $ = function (id) { return document.getElementById(id); };
function tell(name, args) { try { window.webkit.messageHandlers.maya.postMessage({ name: name, args: JSON.stringify(args || {}) }); } catch (e) { console.log(name, args); } }
function each(list, f) { Array.prototype.forEach.call(list, f); }
function show(el, yes) { el.classList[yes ? 'remove' : 'add']('hidden'); }
function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
function button(text, cls, act) { var b = el('button', cls, text); b.onclick = act; return b; }
function empty(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
function two(n) { return (n < 10 ? '0' : '') + n; }
var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function clock(t) { var d = new Date(t); return two(d.getHours()) + ':' + two(d.getMinutes()); }
function dayName(t) {
  var d = new Date(t), n = new Date(S.now), a = new Date(d.getFullYear(), d.getMonth(), d.getDate()), b = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  var gap = Math.round((b - a) / 86400000);
  if (gap === 0) return 'Today';
  if (gap === 1) return 'Yesterday';
  if (gap === -1) return 'Tomorrow';
  return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + (d.getFullYear() !== n.getFullYear() ? ' ' + d.getFullYear() : '');
}
function escape(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
// A little Markdown, safely: everything is escaped first, and links open in the browser.
function rich(text, sources) {
  var links = [];
  function keep(html) { links.push(html); return '\u0001' + (links.length - 1) + '\u0001'; }
  function link(url, words) { return keep('<a data-open="' + escape(url) + '" title="' + escape(url) + '">' + escape(words) + '</a>'); }
  text = String(text).replace(/\u0001/g, '');
  text = text.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, function (all, words, url) { return link(url, words); });
  text = text.replace(/https?:\/\/[^\s<>"\u0001]+[^\s<>".,;:!?)\]\u0001]/g, function (url) { return link(url, url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 50)); });
  text = text.replace(/\s?\[(\d+)\]/g, function (all, n) {
    var s = sources && sources[n - 1];
    return s ? keep('<sup><a data-open="' + escape(s.url) + '" title="' + escape(s.title) + '">' + n + '</a></sup>') : '';
  });
  text = escape(text).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(\u201c])[*_]([^*_\n]+)[*_](?=[\s.,;:!?)\u201d]|$)/g, '$1<em>$2</em>');
  return text.split(/\n{2,}/).map(function (p) { return '<p>' + p.replace(/\n/g, '<br>') + '</p>'; }).join('')
    .replace(/\u0001(\d+)\u0001/g, function (all, n) { return links[n]; });
}
// Draws a part again only when what it shows has changed, so nothing flickers or loses its place.
var drawn = {};
function once(name, value, draw) { var j = JSON.stringify(value); if (drawn[name] === j) return false; drawn[name] = j; draw(); return true; }

// ------------------------------------------------------------ her picture: two short films over the still
var face = (function () {
  var idle, talk, talking = false, awake = true;
  function film(name) {
    var v = document.createElement('video');
    v.muted = true; v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.preload = 'auto'; v.loop = name === 'idle';
    v.src = 'face/' + name + '.mp4';
    $('stage').insertBefore(v, $('stage').querySelector('.shade'));
    return v;
  }
  function play(v) { var p = v.play(); if (p && p['catch']) p['catch'](function () {}); }
  function rest() { talking = false; try { idle.currentTime = 12; } catch (e) {} play(idle); talk.classList.remove('on'); setTimeout(function () { if (!talking) talk.pause(); }, 400); }
  return {
    start: function (always) {
      if (idle || (!always && window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
      idle = film('idle'); talk = film('talk');
      idle.addEventListener('playing', function () { idle.classList.add('on'); });
      talk.addEventListener('ended', rest);
      play(idle);
    },
    say: function () {
      if (!idle || talking || !awake || idle.paused) return;
      talking = true;
      try { talk.currentTime = 0; } catch (e) {}
      play(talk); talk.classList.add('on');
      setTimeout(function () { if (talking) idle.pause(); }, 400);
    },
    awake: function (yes) { awake = yes; if (!idle) return; if (yes) play(talking ? talk : idle); else { idle.pause(); talk.pause(); } }
  };
})();

// ------------------------------------------------------------ talk
var nodes = {}, lastSeen = null;
function messageNode(m) {
  var row = el('div', 'msg ' + m.from);
  if (m.label) row.appendChild(el('div', 'label', m.label));
  var b = el('div', 'bubble'); b.innerHTML = rich(m.text, m.sources); row.appendChild(b);
  if (m.albums) {
    var list = el('div', 'albums');
    m.albums.forEach(function (a) {
      var c = el('div', 'album'), cover = el('div', 'cover'), t = el('div');
      if (a.cover) cover.style.backgroundImage = 'url("' + encodeURI(a.cover) + '")'; else cover.textContent = '\u266a';
      c.appendChild(cover); c.appendChild(t);
      t.appendChild(el('b', '', a.title));
      t.appendChild(el('div', 'small', a.artist + (a.label ? ' \u00b7 ' + a.label : '') + (a.date ? ' \u00b7 ' + nice(a.date) : '')));
      t.appendChild(el('div', 'why', a.why));
      var u = el('div', 'small');
      if (a.url) { var l = el('a', '', 'Open in Apple Music'); l.setAttribute('data-open', a.url); u.appendChild(l); }
      else u.textContent = a.checked === 'missing' ? 'Not in Apple\u2019s catalogue yet. Check the source.' : 'Could not be checked just now.';
      t.appendChild(u); list.appendChild(c);
    });
    row.appendChild(list);
  }
  if (m.from === 'maya') {
    var under = el('div', 'under');
    var used = (m.sources || []).map(function (s, i) { return { s: s, n: i + 1 }; });
    var cited = used.filter(function (x) { return m.text.indexOf('[' + x.n + ']') >= 0; });
    (cited.length ? cited : used).slice(0, 6).forEach(function (x) { var a = el('a', '', x.n + ' ' + x.s.title); a.setAttribute('data-open', x.s.url); under.appendChild(a); });
    if (m.queries) { // Google asks for its searches to be shown with the answer
      under.appendChild(el('span', '', 'Google Search: '));
      m.queries.forEach(function (q) { var a = el('a', '', q); a.setAttribute('data-open', 'https://www.google.com/search?q=' + encodeURIComponent(q)); under.appendChild(a); });
    }
    under.appendChild(button(S.speaking === m.id ? 'Stop' : 'Listen', 'link', function () { tell('speak', { id: m.id }); }));
    under.appendChild(el('span', '', clock(m.at)));
    row.appendChild(under);
    if (m.actions) {
      var acts = el('div', 'actions');
      m.actions.forEach(function (a) { acts.appendChild(button(a.label, 'button tiny', function () { var args = {}; for (var k in a.args) args[k] = a.args[k]; args.message = m.id; tell(a.name, args); })); });
      row.appendChild(acts);
    }
  }
  return row;
}
function nice(date) { var p = date.split('-'); return p.length === 3 ? +p[2] + ' ' + MONTHS[p[1] - 1] + ' ' + p[0] : date; }
function drawTalk() {
  var box = $('talk'), scroll = $('talk-scroll'), low = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 60;
  var newest = S.messages[S.messages.length - 1], before = scroll.scrollHeight;
  var changedNow = once('talk', [S.messages, S.earlier, S.thinking, S.doing, S.speaking, dayName(S.now + 0), new Date(S.now).getDate()], function () {
    var fresh = {}, day = '', at = box.firstChild;
    function put(n) { if (n === at) at = at.nextSibling; else box.insertBefore(n, at); }
    function keyed(key, make) { var n = nodes[key] || make(); fresh[key] = n; put(n); }
    if (S.earlier) keyed('earlier', function () { var d = el('div', 'day'); d.appendChild(button('Show earlier messages', 'link', function () { tell('more'); })); return d; });
    S.messages.forEach(function (m) {
      var d = dayName(m.at);
      if (d !== day) { day = d; keyed('day' + d, function () { return el('div', 'day', d); }); }
      keyed(JSON.stringify(m) + (S.speaking === m.id), function () { return messageNode(m); });
    });
    if (S.thinking) keyed('typing' + S.doing, function () { var t = el('div', 'msg typing'); t.innerHTML = '<span></span><span></span><span></span>'; t.appendChild(el('em', '', S.doing)); return t; });
    for (var k in nodes) if (!fresh[k] && nodes[k].parentNode) nodes[k].parentNode.removeChild(nodes[k]);
    nodes = fresh;
  });
  if (changedNow && (low || lastSeen === null || (newest && newest.id !== lastSeen))) scroll.scrollTop = scroll.scrollHeight;
  else if (changedNow && scroll.scrollTop < 40) scroll.scrollTop += scroll.scrollHeight - before;
  if (newest && newest.from === 'maya' && lastSeen !== null && newest.id !== lastSeen) face.say();
  lastSeen = newest ? newest.id : '';
  once('notice', [S.notice, S.unanswered], function () {
    var n = empty($('notice')), problem = S.notice || (S.unanswered ? { text: 'She has not answered this yet.', retry: true } : null);
    show(n, !!problem);
    if (!problem) return;
    n.appendChild(el('span', '', problem.text));
    if (problem.settings) n.appendChild(button('Settings', 'button tiny', function () { go('settings'); }));
    else if (problem.retry) n.appendChild(button('Try again', 'button tiny', function () { tell('retry'); }));
  });
  $('send').disabled = S.thinking || !$('say').value.trim();
  $('always').className = S.settings.speak ? 'on' : '';
  $('always').title = S.settings.speak ? 'She says her answers aloud. Click to stop.' : 'Say her answers aloud';
}
function send() {
  var t = $('say').value.trim();
  if (!t || !S || S.thinking) return;
  tell('send', { text: t }); $('say').value = ''; grow();
}
function grow() { var t = $('say'); t.style.height = '32px'; t.style.height = Math.min(154, Math.max(32, t.scrollHeight)) + 'px'; $('send').disabled = !t.value.trim() || (S && S.thinking); }

// ------------------------------------------------------------ her days
function drawDays() {
  once('days', [S.diary, S.underWay, S.settings.life, S.working, new Date(S.now).getDate()], function () {
    var u = empty($('underway')), d = empty($('diary'));
    if (S.underWay.length) u.appendChild(el('h3', '', 'Under way'));
    S.underWay.forEach(function (t) { var r = el('div'); r.appendChild(el('b', '', t.name + '. ')); r.appendChild(document.createTextNode(t.state)); u.appendChild(r); });
    if (!S.diary.length) d.appendChild(el('p', 'empty', !S.settings.life ? 'Her own life is switched off in Settings.' : S.working ? 'She is writing her first page\u2026' : 'Nothing written yet.'));
    S.diary.slice().reverse().forEach(function (e) {
      var n = el('div', 'entry');
      n.appendChild(button('Remove', 'link', function () { tell('removeDiary', { at: e.at, text: e.text }); }));
      n.appendChild(el('div', 'at', dayName(e.at) + ', ' + clock(e.at) + (e.mood ? ' \u00b7 ' + e.mood : '')));
      var t = el('div', 'text'); t.innerHTML = rich(e.text); n.appendChild(t); d.appendChild(n);
    });
  });
}

// ------------------------------------------------------------ tasks
var editing = null, days = [], savedSeen = null;
function drawTasks() {
  once('tasks', [S.tasks, S.working, new Date(S.now).getDate()], function () {
    var box = empty($('tasks'));
    if (!S.tasks.length) box.appendChild(el('p', 'empty', 'No tasks yet.'));
    S.tasks.forEach(function (t) {
      var n = el('div', 'task' + (t.paused ? ' paused' : ''));
      n.appendChild(el('b', '', t.title));
      n.appendChild(el('div', 'when', t.when.charAt(0).toUpperCase() + t.when.slice(1) + (t.paused ? '. Paused.' : '. Next: ' + (t.next <= S.now ? 'in a moment' : dayName(t.next).toLowerCase().replace(/^[a-z]+(?=day )/, cap) + ' at ' + clock(t.next)) + '.')));
      n.appendChild(el('div', 'what', t.what));
      if (t.running) n.appendChild(el('div', 'small', 'She is on it\u2026'));
      else if (t.result) n.appendChild(el('div', 'small', (t.last ? 'Last time, ' + dayName(t.last).toLowerCase().replace(/^[a-z]+(?=day )/, cap) + ' at ' + clock(t.last) + ': ' : '') + t.result));
      var run = button('Do it now', 'button tiny', function () { tell('runTask', { id: t.id }); });
      run.disabled = S.working; n.appendChild(run);
      n.appendChild(button('Change', 'button tiny', function () { edit(t); }));
      n.appendChild(button(t.paused ? 'Resume' : 'Pause', 'button tiny', function () { if (t.paused && t.every === 'once' && t.next <= S.now) return edit(t); tell('pauseTask', { id: t.id }); }));
      n.appendChild(sure('Delete', 'button tiny', function () { tell('deleteTask', { id: t.id }); }));
      box.appendChild(n);
    });
  });
  $('t-problem').textContent = editing && S.taskProblem && editing.tried ? 'Not saved: ' + S.taskProblem : '';
  if (savedSeen !== null && S.taskSaved !== savedSeen) edit(null);
  savedSeen = S.taskSaved;
}
function cap(w) { return w.charAt(0).toUpperCase() + w.slice(1); }
// A button that asks once more before it removes something.
function sure(text, cls, act) {
  var b = button(text, cls, function () {
    if (b.getAttribute('data-sure')) return act();
    b.setAttribute('data-sure', '1'); b.textContent = 'Click again to confirm';
    setTimeout(function () { b.removeAttribute('data-sure'); b.textContent = text; }, 3500);
  });
  return b;
}
function edit(t) {
  editing = t ? { id: t.id || '' } : null;
  show($('task-form'), !!t); show($('t-new'), !t);
  if (!t) return;
  $('t-what').value = t.what || ''; $('t-title').value = t.title || ''; $('t-kind').value = t.kind || 'search'; $('t-every').value = t.every || 'day';
  $('t-time').value = t.time || '09:00'; $('t-day').value = t.day || 1; $('t-hours').value = t.hours || 4;
  var d = new Date(S.now + 86400000); $('t-date').value = t.date || d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  days = (t.days || [1]).slice(); form(); $('view-tasks').scrollTop = 0; $('t-what').focus();
}
function form() {
  var e = $('t-every').value, box = empty($('t-days'));
  show(box, e === 'week'); show($('t-day-row'), e === 'month'); show($('t-hours-row'), e === 'hours'); show($('t-date-row'), e === 'once'); show($('t-time-row'), e !== 'hours');
  [1, 2, 3, 4, 5, 6, 0].forEach(function (d) {
    box.appendChild(button(DAYS[d].slice(0, 3), days.indexOf(d) >= 0 ? 'on' : '', function () { var i = days.indexOf(d); if (i >= 0) days.splice(i, 1); else days.push(d); form(); }));
  });
}
function saveTask() {
  editing.tried = true;
  tell('saveTask', { id: editing.id, what: $('t-what').value, title: $('t-title').value, kind: $('t-kind').value, every: $('t-every').value, time: $('t-time').value.replace('.', ':'), day: +$('t-day').value, hours: +$('t-hours').value, date: $('t-date').value.trim(), days: days, paused: false });
}

// ------------------------------------------------------------ notebook
function drawNotes() {
  once('notes', S.notes, function () {
    var box = empty($('notes'));
    if (!S.notes.length) box.appendChild(el('p', 'empty', 'Empty for now. She writes things down as you talk.'));
    S.notes.forEach(function (text) {
      var n = el('div', 'note'); n.appendChild(el('span', '', text));
      n.appendChild(button('Change', 'link', function () {
        empty(n); var f = el('input', 'field'); f.type = 'text'; f.value = text; f.maxLength = 400; n.appendChild(f);
        function keep() { drawn.notes = null; tell('editNote', { old: text, text: f.value }); }
        f.onkeydown = function (e) { if (e.keyCode === 13) keep(); };
        n.appendChild(button('Save', 'button tiny', keep)); f.focus();
      }));
      n.appendChild(button('Remove', 'link', function () { tell('removeNote', { text: text }); }));
      box.appendChild(n);
    });
  });
}

// ------------------------------------------------------------ Google usage
function number(n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + ' million' : n >= 10000 ? Math.round(n / 1000) + ',000' : String(n).replace(/(\d)(?=(\d{3})+$)/g, '$1,'); }
function bar(part, whole, full) { var b = el('span', 'bar' + (full || part >= whole ? ' full' : '')), i = el('i'); i.style.width = Math.max(part ? 2 : 0, Math.min(100, 100 * (full ? 1 : part / whole))) + '%'; b.appendChild(i); return b; }
var NAMES = { 'gemini-flash-latest': 'Gemini Flash (newest)' };
function modelName(n) { return NAMES[n] || n.split('-').map(cap).join(' ').replace('Flash Lite', 'Flash-Lite'); }
function plural(n, w) { return number(n) + ' ' + w + (n === 1 ? '' : w === 'search' ? 'es' : 's'); }
function drawUsage() {
  var m = S.meter;
  var searches = m.searches + m.web;
  once('mini', [m.requests, searches, m.searchFull, m.googleSearch], function () {
    var b = empty($('mini'));
    b.appendChild(document.createTextNode('Google today: ' + plural(m.requests, 'request')));
    b.appendChild(el('br')); b.appendChild(document.createTextNode('Web: ' + plural(searches, 'search')));
    if (m.googleSearch) b.appendChild(bar(m.searches, m.searchLimit, m.searchFull));
  });
  $('u-reset').textContent = 'Google\u2019s day starts again ' + dayName(m.reset).toLowerCase() + ' at ' + clock(m.reset) + '.';
  once('usage', m, function () {
    var n = empty($('u-numbers')), d = empty($('u-days')), l = empty($('u-models')), most = 1, top = 13;
    function tile(value, words, more) { var t = el('div', 'tile'); t.appendChild(el('b', '', value)); t.appendChild(el('span', '', words)); if (more) t.appendChild(more); n.appendChild(t); }
    tile(number(m.requests), m.requests === 1 ? 'request today' : 'requests today');
    if (!m.googleSearch) tile(number(searches), 'web searches, made by Maya herself: this key has no free Google Search');
    else tile(number(m.searches), 'of about ' + m.searchLimit + ' free searches' + (m.searchFull ? ', all used' : ''), bar(m.searches, m.searchLimit, m.searchFull));
    tile(number(m.tokensIn + m.tokensOut), 'tokens, ' + number(m.tokensOut) + ' of them written');
    m.days.forEach(function (x, i) { if (x.count > most) { most = x.count; top = i; } });
    m.days.forEach(function (x, i) {
      var c = el('div', 'col' + (i === 13 ? ' now' : '') + (x.count && (i === 13 || i === top) ? ' told' : '')), h = Math.round(118 * x.count / most), f = el('i'), p = x.day.split('-');
      f.style.height = (x.count ? Math.max(3, h) : 0) + 'px'; c.appendChild(f);
      var e = el('em', '', x.count); e.style.bottom = h + 5 + 'px'; c.appendChild(e);
      c.title = nice(x.day) + ': ' + plural(x.count, 'request');
      c.appendChild(el('span', '', i === 13 ? 'Today' : +p[2])); d.appendChild(c);
    });
    if (!m.models.length) l.appendChild(el('p', 'empty', 'Nothing yet today.'));
    m.models.forEach(function (x) {
      var r = el('div', 'model');
      r.appendChild(el('span', '', (x.limit ? number(x.count) + ' of ' + number(x.limit) : plural(x.count, 'request')) + (x.full ? ', limit reached' : '')));
      r.appendChild(document.createTextNode(modelName(x.name)));
      if (x.limit) r.appendChild(bar(x.count, x.limit, x.full));
      l.appendChild(r);
    });
  });
}

// ------------------------------------------------------------ settings
function fill(id, value) { var n = $(id); if (document.activeElement !== n && !n.getAttribute('data-dirty')) n.value = value; }
function drawSettings() {
  fill('s-personality', S.personality); fill('s-world', S.world); fill('s-name', S.settings.name); fill('s-rate', S.settings.rate);
  $('s-speak').checked = S.settings.speak; $('s-life').checked = S.settings.life; $('s-first').checked = S.settings.writesFirst; $('s-first').disabled = !S.settings.life;
  $('s-login').checked = S.login; $('s-most').value = S.settings.mostOwn; $('s-mode').value = S.settings.mode;
  $('s-own').textContent = '(' + S.own + ' so far today)';
  $('s-live').disabled = S.working;
  $('s-key-state').textContent = S.checking ? 'Checking\u2026' : S.keyProblem || (S.keyOk ? 'The key works.' : S.hasKey ? 'Google does not accept the key any more.' : 'No key yet.');
  $('s-tav-state').textContent = S.tavily.state || (S.tavily.on ? 'Tavily is on: ' + S.tavily.count + ' of 1,000 free searches this month.' : !S.tavily.answered ? 'She has not searched since she was opened.' : S.tavily.answered === 'none' ? 'The search services turned her last search away. She used the public sources instead.' : S.tavily.answered === 'lost' ? 'The search services could not be reached at her last search. She used the public sources instead.' : S.tavily.answered + ' answered her last search, without an account.');
  show($('s-tav-off'), S.tavily.on);
  var y = S.sync;
  show($('s-sync'), y.ready); show($('y-off'), !y.on); show($('y-on'), y.on);
  $('y-show').textContent = y.code; $('y-problem').textContent = y.problem;
  $('y-last').textContent = y.busy ? 'Syncing\u2026' : y.last ? 'In step since ' + dayName(y.last).toLowerCase().replace(/^[a-z]+(?=day )/, cap) + ', ' + clock(y.last) + '.' : 'Not synced yet.';
  once('voices', S.voices, function () {
    var s = empty($('s-voice')), groups = {}, o = el('option', '', 'Choose for me'); o.value = ''; s.appendChild(o);
    S.voices.forEach(function (v) {
      if (!groups[v.lang]) { groups[v.lang] = el('optgroup'); groups[v.lang].label = v.lang; s.appendChild(groups[v.lang]); }
      var x = el('option', '', v.name); x.value = v.id; groups[v.lang].appendChild(x);
    });
  });
  $('s-voice').value = S.settings.voice;
  if ($('s-voice').selectedIndex < 0) $('s-voice').value = '';
}

// ------------------------------------------------------------ all together
function status() {
  if (S.thinking) return S.doing || 'Thinking\u2026';
  if (S.speaking) return 'Speaking';
  for (var i = 0; i < S.tasks.length; i++) if (S.tasks[i].running) return 'Busy with: ' + S.tasks[i].title;
  if (S.working) return 'Writing her diary';
  var e = S.diary[S.diary.length - 1];
  return e && e.mood && S.now - e.at < 43200000 ? cap(e.mood) : 'Here';
}
function go(name) {
  view = name;
  each(document.querySelectorAll('.view'), function (v) { v.classList[v.id === 'view-' + name ? 'add' : 'remove']('on'); });
  each($('nav').children, function (b) { var on = b.getAttribute('data-view') === name; b.className = on ? 'on' : ''; b.setAttribute('aria-selected', on); });
  if (name === 'talk') { $('talk-scroll').scrollTop = $('talk-scroll').scrollHeight; $('say').focus(); }
}
window.Maya = {
  show: function (json) {
    var first = !S; S = typeof json === 'string' ? JSON.parse(json) : json;
    document.body.className = '';
    show($('setup'), !S.ready); show($('main'), S.ready);
    if (!S.ready) {
      show($('setup-key'), !S.keyOk); show($('setup-who'), S.keyOk);
      $('key-problem').textContent = S.keyProblem; $('key-go').disabled = S.checking; $('key-go').textContent = S.checking ? 'Checking\u2026' : 'Continue';
      return;
    }
    if (first || !document.querySelector('.view.on')) { face.start(); go('talk'); }
    $('status').textContent = status();
    drawTalk(); drawDays(); drawTasks(); drawNotes(); drawUsage(); drawSettings();
  },
  go: go, awake: face.awake, films: face.start // the films start by themselves unless Reduce Motion is on
};
function set(name, value) { tell('set', { name: name, value: value }); }

document.addEventListener('click', function (e) {
  for (var n = e.target; n && n !== document; n = n.parentNode) {
    var url = n.getAttribute && n.getAttribute('data-open'), v = n.getAttribute && n.getAttribute('data-view');
    if (url) { e.preventDefault(); return tell('open', { url: url }); }
    if (v) return go(v);
  }
});
$('always').innerHTML = '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.6v4.8h3l4 3.4V4.2L6 7.6z"/><path d="M13 7.4a3.6 3.6 0 0 1 0 5.2M15.3 5.2a6.8 6.8 0 0 1 0 9.6"/></svg>';
$('always').onclick = function () { set('speak', !S.settings.speak); };
$('send').onclick = send;
$('say').oninput = grow;
$('say').onkeydown = function (e) { if (e.keyCode === 13 && !e.shiftKey && !e.altKey && !e.isComposing) { e.preventDefault(); send(); } }; // 229 while an accent is being chosen
$('key-go').onclick = function () { tell('setKey', { key: $('key').value }); };
$('key').onkeydown = function (e) { if (e.keyCode === 13) $('key-go').onclick(); };
$('who-go').onclick = function () { tell('begin', { name: $('your-name').value, personality: $('first-traits').value }); };
$('t-new').onclick = function () { edit({}); };
$('t-cancel').onclick = function () { edit(null); };
$('t-save').onclick = saveTask;
$('t-every').onchange = form;
$('n-add').onclick = function () { if ($('n-text').value.trim()) tell('addNote', { text: $('n-text').value }); $('n-text').value = ''; };
$('n-text').onkeydown = function (e) { if (e.keyCode === 13) $('n-add').onclick(); };
['s-personality', 's-world'].forEach(function (id) { $(id).oninput = function () { $(id).setAttribute('data-dirty', '1'); $('s-saved').textContent = 'Not saved yet'; }; });
$('s-save').onclick = function () {
  ['s-personality', 's-world'].forEach(function (id) { $(id).removeAttribute('data-dirty'); });
  tell('personality', { text: $('s-personality').value }); tell('world', { text: $('s-world').value }); $('s-saved').textContent = 'Saved. She follows it from the next answer.';
};
$('s-speak').onchange = function () { set('speak', this.checked); };
$('s-voice').onchange = function () { set('voice', this.value); tell('tryVoice'); };
$('s-try').onclick = function () { tell('tryVoice'); };
$('s-rate').onchange = function () { set('rate', +this.value); };
$('s-life').onchange = function () { set('life', this.checked); };
$('s-first').onchange = function () { set('writesFirst', this.checked); };
$('s-most').onchange = function () { set('mostOwn', +this.value); };
$('s-mode').onchange = function () { set('mode', this.value); };
$('s-live').onclick = function () { tell('liveNow'); go('days'); };
$('s-login').onchange = function () { tell('login'); };
$('s-name').onchange = function () { set('name', this.value.trim()); };
$('s-key-go').onclick = function () { if ($('s-key').value.trim()) tell('setKey', { key: $('s-key').value }); $('s-key').value = ''; };
$('s-tav-go').onclick = function () { if ($('s-tav').value.trim()) tell('setTavily', { key: $('s-tav').value }); $('s-tav').value = ''; };
$('y-start').onclick = function () { tell('syncStart'); };
$('y-join').onclick = function () { if ($('y-code').value.trim()) tell('syncJoin', { code: $('y-code').value }); };
$('y-now').onclick = function () { tell('syncNow'); };
$('y-buttons').appendChild(sure('Stop on this Mac', 'button', function () { $('y-code').value = ''; tell('syncStop'); }));
$('y-buttons').appendChild(document.createTextNode(' '));
$('y-buttons').appendChild(sure('Erase the shared copy', 'button', function () { $('y-code').value = ''; tell('syncErase'); }));
$('s-tav-off').onclick = function () { tell('setTavily', { key: '' }); };
$('s-files').onclick = function () { tell('files'); };
var clear = sure('Start a new conversation', 'button', function () { tell('clearChat'); go('talk'); });
$('s-clear').parentNode.replaceChild(clear, $('s-clear'));
tell('loaded');
})();
