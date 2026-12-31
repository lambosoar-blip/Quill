// Pli, trial version. Every letter is in the page; nothing is fetched and nothing is sent.
const $ = i => document.getElementById(i), all = (s, r = document) => [...r.querySelectorAll(s)];
const rows = $('rows'), desk = $('desk'), q = $('q'), fresh = $('fresh');

/* ---------- screens ---------- */
const go = n => { all('[data-screen]').forEach(s => { s.hidden = s.dataset.screen !== n; }); scrollTo(0, 0); };

/* ---------- words ---------- */
// What someone wrote, line by line, whatever the browser put around it.
const lines = box => {
  const out = [''];
  const walk = n => { for (const c of n.childNodes) { if (c.nodeType === 3) out[out.length - 1] += c.data; else if (c.nodeName === 'BR') out.push(''); else { const block = /^(P|DIV|LI)$/.test(c.nodeName); if (block && out[out.length - 1]) out.push(''); walk(c); if (block && c.nextSibling) out.push(''); } } };
  walk(box); return out.map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
};
const put = (box, texts) => box.replaceChildren(...texts.map(t => { const p = document.createElement('p'); p.textContent = t; return p; }));
let sign = 'Alex';
const signed = texts => texts.map((t, i) => i === texts.length - 1 && t === 'Alex' ? sign : t).filter(Boolean);
const time = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const STAYS = 'It stays here until you press Send', OWN = 'You are writing this one yourself. Maya doesn’t read it.';

/* ---------- short messages ---------- */
let late = 0, back = null;
const toast = (t, undo) => { clearTimeout(late); $('tt').textContent = t; back = undo || null; $('tu').hidden = !undo; $('toast').hidden = false; late = setTimeout(() => { $('toast').hidden = true; }, undo ? 7000 : 4500); };
$('tu').addEventListener('click', () => { const b = back; back = null; $('toast').hidden = true; if (b) b(); });

/* ---------- the list ---------- */
const row = id => rows.querySelector('[data-l="' + id + '"]'), seen = r => !r.hidden;
const tidy = () => all('.group').forEach(g => { g.hidden = !all('.row', g).some(seen); });
const place = (r, box) => { const g = $(box), n = all('.row', g).find(x => x !== r && +x.dataset.n > +r.dataset.n); if (n) n.before(r); else g.append(r); tidy(); };
const open = id => {
  all('.letter').forEach(l => l.classList.toggle('on', l.id === id)); all('.row', rows).forEach(r => r.classList.toggle('on', r.dataset.l === id));
  const r = row(id); if (r) { r.classList.remove('new'); r.scrollIntoView({ block: 'nearest' }); } $('none').style.display = id ? 'none' : 'block'; desk.scrollTop = 0; keep();
};
const flat = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const search = () => {
  const v = q.value.trim(), f = flat(v); let n = 0;
  all('.row', rows).forEach(r => {
    const hit = !r.dataset.bin && (!v || flat(r.textContent + ' ' + $(r.dataset.l).querySelector('.in').textContent).includes(f)); r.hidden = !hit; if (hit) n++;
    all('b,span', r).forEach(e => { const t = e.textContent, i = v && flat(t).length === t.length ? flat(t).indexOf(f) : -1; e.textContent = t; if (i >= 0) { const m = document.createElement('mark'); m.textContent = t.slice(i, i + v.length); e.replaceChildren(t.slice(0, i), m, t.slice(i + v.length)); } });
  });
  $('found').hidden = !v; $('found').textContent = n ? n + (n === 1 ? ' letter' : ' letters') + ' with “' + v + '”' : 'No letter has “' + v + '” in it'; tidy();
};

/* ---------- Maya reads, Maya writes (both prepared) ---------- */
const said = {}, ready = {};
all('.letter').forEach(l => { said[l.id] = l.querySelector('.said').textContent; ready[l.id] = lines(l.querySelector('.ans .words')); });
const unfold = (l, why, then = () => {}) => {
  l.querySelector('.why').textContent = why; if (l.classList.contains('read')) { keep(); then(); return; }
  const s = l.querySelector('.said'); s.textContent = 'Maya is reading…'; l.classList.add('read', 'unfold'); row(l.id).classList.add('read'); desk.scrollTop = 0; keep();
  setTimeout(() => { s.textContent = said[l.id]; then(); }, 700);
};
const answer = (l, texts, by, quiet) => {
  const a = l.querySelector('.ans'), w = a.querySelector('.words'); a.classList.remove('gone'); a.querySelector('.rest').textContent = STAYS; put(w, texts); w.contentEditable = 'true';
  a.querySelector('.by').textContent = by; a.querySelector('.send').disabled = !texts.length; l.classList.add('has'); place(row(l.id), 'waiting'); keep(); if (quiet) return;
  a.scrollIntoView({ block: 'end' }); if (!texts.length) w.focus();
};
const act = {
  read: (l, b) => unfold(l, 'Maya read this because you asked ' + b.textContent),
  answer: (l, b) => unfold(l, 'Maya read this so that she could answer it', () => answer(l, signed(ready[l.id]), 'Maya wrote this because you said ' + b.textContent)),
  swap: (l, b) => { const waits = l.classList.contains('has') && !l.querySelector('.ans').classList.contains('gone'); answer(l, signed(b.dataset.text.split('|')), 'Maya ' + (waits ? 'changed' : 'wrote') + ' this because you said ' + b.textContent); },
  find: (l, b) => { q.value = b.dataset.text; search(); q.focus(); }
};

/* ---------- presses ---------- */
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'), t = e.target.closest('[data-later]'); if (g) { if (g.dataset.go === 'New letter' && fresh.classList.contains('gone')) blank(); go(g.dataset.go); } if (t) toast(t.dataset.later);
});
rows.addEventListener('click', e => { const r = e.target.closest('.row'); if (r) open(r.dataset.l); });
desk.addEventListener('click', e => {
  const b = e.target.closest('button'), l = b && b.closest('.letter'); if (!l) return; const a = l.querySelector('.ans'), w = a.querySelector('.words'), r = row(l.id), by = a.querySelector('.by').textContent;
  if (b.classList.contains('let')) unfold(l, 'Maya read this because you pressed “Let Maya read it”');
  else if (b.classList.contains('say')) act[b.dataset.do](l, b);
  else if (b.classList.contains('clip')) toast(b.dataset.file + ' is only a name here. In the finished app it would open beside Maya.');
  else if (b.dataset.a === 'answer') { if (l.classList.contains('has') && !a.classList.contains('gone')) { a.scrollIntoView({ block: 'end' }); w.focus(); } else answer(l, [], OWN); }
  else if (b.dataset.a === 'bin') { const on = all('.row', rows).filter(seen), i = on.indexOf(r), n = on[i + 1] || on[i - 1]; r.dataset.bin = '1'; search(); open(n ? n.dataset.l : ''); toast('The letter from ' + l.dataset.who + ' is in the bin.', () => { delete r.dataset.bin; search(); open(l.id); }); }
  else if (b.classList.contains('drop')) { const was = lines(w); l.classList.remove('has'); place(r, r.dataset.home); keep(); toast('Your answer to ' + l.dataset.who + ' is discarded.', () => { open(l.id); answer(l, was, by); }); }
  else if (b.classList.contains('send')) { a.classList.add('gone'); w.contentEditable = 'false'; a.querySelector('.rest').textContent = 'Sent at ' + time() + '. This is a trial, so nothing really left.'; place(r, r.dataset.home); keep(); }
});
q.addEventListener('input', search);
q.addEventListener('keydown', e => { if (e.key === 'Escape') { q.value = ''; search(); q.blur(); } if (e.key === 'Enter') { const r = all('.row', rows).find(seen); if (r) open(r.dataset.l); } });
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.closest && e.target.closest('[data-edit]') || rows.closest('[data-screen]').hidden) return;
  if (e.key === '/') { e.preventDefault(); q.focus(); }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const on = all('.row', rows).filter(seen), i = on.findIndex(r => r.classList.contains('on')), n = on[i + (e.key === 'ArrowDown' ? 1 : -1)]; if (n) { e.preventDefault(); open(n.dataset.l); n.focus({ preventScroll: true }); } }
});
all('[data-edit]').forEach(w => {
  w.contentEditable = 'true'; w.spellcheck = false; w.setAttribute('role', 'textbox'); w.setAttribute('aria-label', 'Your letter');
  w.addEventListener('input', () => { const t = !!w.textContent.trim(); if (!t) w.replaceChildren(); w.parentElement.querySelector('.send').disabled = !t; keep(); });
  w.addEventListener('paste', e => { e.preventDefault(); document.execCommand('insertText', false, (e.clipboardData || { getData: () => '' }).getData('text/plain')); });
});

/* ---------- a new letter ---------- */
const people = all('.person');
const address = p => { people.forEach(x => x.classList.toggle('on', x === p)); $('fto').textContent = p.querySelector('b').textContent; $('fad').textContent = p.querySelector('span').textContent; $('fsend').textContent = 'Send to ' + p.dataset.first; };
const page = (sub, texts, by) => { fresh.classList.remove('gone'); $('ftext').contentEditable = 'true'; $('fsub').value = sub; put($('ftext'), texts); $('fby').textContent = by; $('fsend').disabled = !texts.length; fresh.querySelector('.rest').textContent = STAYS; keep(); };
const blank = () => page('', [], OWN);
$('people').addEventListener('click', e => { const p = e.target.closest('.person'); if (p) { address(p); keep(); } });
$('fempty').addEventListener('click', () => { blank(); $('fsub').focus(); });
$('fsub').addEventListener('input', () => keep());
$('fsend').addEventListener('click', () => { const w = $('fto').textContent; fresh.classList.add('gone'); keep(); go('Letters'); toast('Sent to ' + w + '. This is a trial, so nothing really left.'); });

/* ---------- settings ---------- */
const fields = all('[data-screen=Settings] input, [data-screen=Settings] select'), name = fields.find(f => f.type === 'text'), pick = document.querySelector('.pick');
fields.forEach(f => f.addEventListener(f.type === 'text' ? 'input' : 'change', () => { if (f === name) sign = name.value.trim(); keep(); }));
pick.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { all('button', pick).forEach(x => x.classList.toggle('on', x === b)); keep(); } });

/* ---------- what is remembered, on this computer only ---------- */
const KEY = 'pli.state'; let soon = 0, on = false, kept = true;
const state = () => ({
  v: 1, at: (document.querySelector('.letter.on') || { id: '' }).id,
  letters: all('.letter').reduce((o, l) => { const r = row(l.id), a = l.querySelector('.ans'); o[l.id] = { fresh: r.classList.contains('new'), read: l.classList.contains('read') ? l.querySelector('.why').textContent : null, bin: !!r.dataset.bin, answer: l.classList.contains('has') ? { words: lines(a.querySelector('.words')), by: a.querySelector('.by').textContent, sent: a.classList.contains('gone') ? a.querySelector('.rest').textContent : '' } : null }; return o; }, {}),
  page: { to: people.findIndex(p => p.classList.contains('on')), sub: $('fsub').value, words: lines($('ftext')), by: $('fby').textContent, sent: fresh.classList.contains('gone') },
  settings: fields.map(f => f.type === 'checkbox' ? f.checked : f.value), with: all('button', pick).findIndex(b => b.classList.contains('on'))
});
const write = () => { clearTimeout(soon); if (!on) return; try { localStorage.setItem(KEY, JSON.stringify(state())); kept = true; } catch (e) { kept = false; } $('kept').textContent = kept ? 'What you do here is remembered on this computer only.' : 'This computer doesn’t let Pli remember what you do here.'; };
function keep() { if (!on) return; clearTimeout(soon); soon = setTimeout(write, 200); }
addEventListener('pagehide', write); document.addEventListener('visibilitychange', () => { if (document.hidden) write(); });
const text = x => typeof x === 'string' ? x : '', list = x => Array.isArray(x) ? x.map(text).filter(Boolean) : [];
const recall = s => {
  if (!s || s.v !== 1) return;
  if (Array.isArray(s.settings)) fields.forEach((f, i) => { const v = s.settings[i]; if (f.type === 'checkbox') { if (typeof v === 'boolean') f.checked = v; } else if (typeof v === 'string' && (f.tagName !== 'SELECT' || [...f.options].some(o => o.value === v))) f.value = v; });
  sign = name.value.trim(); const w = all('button', pick); if (w[s.with]) w.forEach((b, i) => b.classList.toggle('on', i === s.with));
  for (const l of all('.letter')) {
    const o = (s.letters || {})[l.id], r = row(l.id); if (!o) continue; const read = typeof o.read === 'string', a = l.querySelector('.ans');
    r.classList.toggle('new', !!o.fresh); r.classList.toggle('read', read); l.classList.toggle('read', read); l.querySelector('.why').textContent = text(o.read); if (o.bin) r.dataset.bin = '1'; else delete r.dataset.bin;
    if (o.answer) { answer(l, list(o.answer.words), text(o.answer.by), true); if (text(o.answer.sent)) { a.classList.add('gone'); a.querySelector('.words').contentEditable = 'false'; a.querySelector('.rest').textContent = o.answer.sent; place(r, r.dataset.home); } }
    else { l.classList.remove('has'); place(r, r.dataset.home); }
  }
  if (s.page) { if (people[s.page.to]) address(people[s.page.to]); page(text(s.page.sub), list(s.page.words), text(s.page.by)); if (s.page.sent) fresh.classList.add('gone'); }
  search(); const at = row(text(s.at)); open(at && !at.dataset.bin ? s.at : (all('.row', rows).find(seen) || { dataset: { l: '' } }).dataset.l);
};
let sure = 0;
$('again').addEventListener('click', () => {
  const b = $('again'); if (!sure) { b.textContent = 'Really forget what I did here?'; sure = setTimeout(() => { sure = 0; b.textContent = 'Start again with the samples'; }, 6000); return; }
  clearTimeout(sure); sure = 0; clearTimeout(soon); on = false; recall(first); on = true; b.textContent = 'Start again with the samples'; write(); go('Letters'); toast('The samples are as they were at the start.');
});
const first = JSON.parse(JSON.stringify(state()));
go('Letters');
try { recall(JSON.parse(localStorage.getItem(KEY))); } catch (e) { /* nothing kept, or not readable: the samples as they are */ }
on = true; write();
