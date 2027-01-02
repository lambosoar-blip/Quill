// A second opinion from the website of a chatbot. Maya writes the question and shows it here; the user looks at it, copies it with one
// button, which also opens the site in the browser, and sends it there. What was answered comes back by the clipboard, and goes to Maya
// like a file that is shown to her: something to read, never an order. Nothing happens on those sites by itself.
(function () {
'use strict';
var P = OS.panes, el = P.el, button = P.button, $ = function (id) { return document.getElementById(id); }, ui = null, suggested = '';
var SITES = { chatgpt: ['ChatGPT', 'https://chatgpt.com/'], deepseek: ['DeepSeek', 'https://chat.deepseek.com/'], claude: ['Claude', 'https://claude.ai/new'] };
var st = { q: '', sites: [], answers: {}, asked: {} }; try { st = Object.assign(st, JSON.parse(OS.ask('read', ['chatbot.json'])) || {}); } catch (e) {} if (!Array.isArray(st.sites)) st.sites = [];
function keep() { OS.ask('write', ['chatbot.json', JSON.stringify(st)]); }
function all() { var l = st.sites.filter(function (s) { return SITES[s]; }); return l.length ? l : Object.keys(SITES); }
function open() {
  P.open('chatbot', 'Ask a chatbot', function (p) { ui = { body: el('div', 'chatbot') }; p.body.appendChild(ui.body); }); draw();
}
function draw() {
  if (!ui) return; var b = ui.body, t = el('textarea', 'field'); b.textContent = ''; b.appendChild(el('p', 'small', 'This is what will be asked. Change it if you like. Nothing is sent before you send it there yourself.'));
  t.value = st.q; t.spellcheck = false; t.placeholder = 'The question'; t.setAttribute('aria-label', 'The question'); t.oninput = function () { st.q = t.value; fit(); clearTimeout(t.late); t.late = setTimeout(keep, 500); }; b.appendChild(t); function fit() { t.style.height = 'auto'; t.style.height = Math.min(innerHeight * .42, Math.max(90, t.scrollHeight + 2)) + 'px'; } setTimeout(fit, 0); ui.q = t;
  var shown = all(); shown.forEach(function (s) { b.appendChild(site(s)); }); var rest = Object.keys(SITES).filter(function (s) { return shown.indexOf(s) < 0; });
  if (rest.length) { var m = el('p', 'small more', 'Also ask: '); rest.forEach(function (s) { m.appendChild(button(SITES[s][0], 'link', function () { st.sites = all().concat(s); keep(); draw(); })); m.appendChild(document.createTextNode(' ')); }); b.appendChild(m); }
  var have = Object.keys(SITES).filter(function (s) { return st.answers[s]; }); if (have.length > 1) { var c = el('p'); c.appendChild(button('Compare them with Maya', 'button main', function () { give(have, 'Compare these answers: where do they agree, where not, and what would you go by?'); })); b.appendChild(c); }
  b.appendChild(el('p', 'small', 'These are other companies\u2019 sites, in your browser, with your own account there. What you send is theirs to keep.'));
}
function site(s) {
  var n = SITES[s][0], d = el('div', 'site'), top = el('div', 'acts'), word = el('p', 'small'), a = st.answers[s]; d.appendChild(el('h3', '', n)); d.appendChild(top);
  top.appendChild(button('Copy the question and open ' + n, 'button' + (a || st.asked[s] ? '' : ' main'), function () {
    if (!st.q.trim()) { word.textContent = 'Write the question first.'; return ui.q.focus(); } if (OS.ask('copy', [st.q]) !== true) { word.textContent = 'It could not be copied.'; return; } st.asked[s] = true; keep(); OS.post('web', [SITES[s][1]]); draw();
  }));
  top.appendChild(button('Bring the answer back', 'button' + (!a && st.asked[s] ? ' main' : ''), function () {
    var t = String(OS.ask('clipboard') || '').trim(), other = Object.keys(SITES).filter(function (x) { return x !== s && st.answers[x] && st.answers[x].text === t; })[0];
    if (!t || t === st.q.trim()) { word.textContent = 'No answer has been copied yet. On the page of ' + n + ', press the small copy button under the answer, then come back here.'; return; }
    if (other) { word.textContent = 'What is copied now is the answer of ' + SITES[other][0] + '. Copy the one of ' + n + ' first.'; return; } st.answers[s] = { text: t.slice(0, 60000), at: Date.now() }; keep(); draw(); give([s], 'What do you think of this answer?');
  }));
  if (a) { var more = el('details'); more.appendChild(el('summary', '', 'Its answer')); more.appendChild(el('div', 'answer', a.text)); d.appendChild(more); more.appendChild(button('Show it to Maya again', 'link', function () { give([s], ''); })); }
  else word.textContent = st.asked[s] ? 'On the page: paste with Ctrl V, send it, and press the copy button under the answer. Then come back with the house in the corner.' : ''; d.appendChild(word); return d;
}
function give(l, words) { OS.attach.answers(l.map(function (s) { return { name: 'Answer of ' + SITES[s][0], text: 'This is what ' + SITES[s][0] + ', another chatbot, answered. The user copied it from its website. The question was: ' + st.q.slice(0, 2000) + '\n\nITS ANSWER:\n' + st.answers[s].text }; })); var b = $('say'); if (words && (!b.value.trim() || b.value === suggested)) { b.value = suggested = words; Maya.grow(); } }
OS.chatbot = {
  open: open, names: Object.keys(SITES).map(function (s) { return SITES[s][0]; }),
  show: function (q, sites) { st = { q: String(q).trim(), sites: sites.filter(function (s) { return SITES[s]; }), answers: {}, asked: {} }; keep(); open(); },
  have: function () { return Object.keys(SITES).filter(function (s) { return st.answers[s]; }).map(function (s) { return SITES[s][0]; }); }
};
})();
