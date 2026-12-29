// MahAi's planning in a browser. It opens the shared copy with the sync code, keeps only the tasks, and never writes anything there.
import { readCode, showCode } from '../src/sync.js';
import { dice, hmac, unlock } from '../src/locks.js';
import { isOpen, scheduleWords } from '../src/schedule.js';
import { dayName, hm, trim } from '../src/words.js';
import { example, good } from '../src/plan.js';
import { KIND, createPlanning } from '../src/planning.js';

const ADDRESS = (['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).get('service')) || 'https://quill.lambosoar.workers.dev';
const $ = id => document.getElementById(id), el = (tag, cls, ...inside) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...inside.filter(x => x != null && x !== '')); return n; };
const press = (cls, act, ...inside) => { const b = el('button', cls, ...inside); b.type = 'button'; b.onclick = act; return b; };
// At an address of its own the page remembers the code in this browser. Opened as a file it keeps it only for the tab, since files may share what they store.
const HOSTED = location.protocol.startsWith('http'), box = () => HOSTED ? localStorage : sessionStorage, NAME = 'mahai planning ';
const kept = { get: k => { try { return box().getItem(NAME + k); } catch { return null; } }, set: (k, v) => { try { if (v) box().setItem(NAME + k, v); else box().removeItem(NAME + k); } catch { /* not kept then */ } } };

let keys = null, seen = 0, known = new Map(), last = 0, trouble = '', busy = false, sample = null, drawn = '';
const device = dice(8).map(b => b.toString(16).padStart(2, '0')).join('');

// ------------------------------------------------------------ reading the shared copy
async function look() { // '' when all is well
  if (busy || !keys) return trouble;
  busy = true; const mine = keys;
  try {
    for (let more = true; more;) {
      let r; try { r = await fetch(`${ADDRESS}/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mine.auth}` }, body: JSON.stringify({ room: mine.room.slice(0, 32), device, since: seen, put: [] }) }); } catch { return trouble = 'No connection. It will try again.'; }
      if (mine !== keys) return '';
      if (r.status === 404) return trouble = 'The code is well formed, but no MahAi is sharing with it. In MahAi, open Settings, Your other devices: it must say when she was last in step. If it shows a problem, press \u201cSync now\u201d there, then try again.';
      if (r.status === 403) return trouble = 'This code was not accepted.';
      if (!r.ok) return trouble = `The sync service has a problem (${r.status}). It will try again.`;
      const d = await r.json(), records = await Promise.all(d.items.map(async x => { try { return JSON.parse(await unlock(mine.enc, mine.mac, x.id, x.blob)); } catch { return null; } }));
      if (mine !== keys) return '';
      for (const x of records) if (x?.k?.startsWith('k:') && !(known.get(x.k)?.t > x.t)) known.set(x.k, { t: x.t, task: x.v && { ...x.v, id: x.k.slice(2) } }); // messages and notes are let go here
      seen = d.seq; more = d.more;
    }
    last = Date.now(); return trouble = '';
  } finally { busy = false; if (keys) draw(); }
}
// The code may come with words around it, as when a whole paragraph was copied.
const find = said => { const words = said.toUpperCase().replace(/U/g, 'V'); return readCode(words) || (words.match(/[0-9A-Z]{5}(?:[^0-9A-Z]+[0-9A-Z]{5}){4}|[0-9A-Z]{25}/g) || []).map(readCode).find(Boolean) || ''; }; // there is never a U in a code
const keysOf = async (code, who) => { const names = ['room', 'auth', 'enc', 'mac'], made = await Promise.all(names.map(n => hmac(null, code.slice(0, 24), `${who} ${n}`))); return Object.fromEntries(names.map((n, i) => [n, made[i]])); };
async function mayas(code) { // is it the code of Maya, the other app?
  const k = await keysOf(code, 'maya');
  try { return (await fetch(`${ADDRESS}/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${k.auth}` }, body: JSON.stringify({ room: k.room.slice(0, 32), device, since: 0, put: [] }) })).ok; } catch { return false; }
}
function wrong(words) {
  const n = words.toUpperCase().replace(/[^0-9A-Z]/g, '').length;
  return !n ? 'Paste the code first.' : n < 25 ? `Only ${n} of the 25 characters are here. Copy the whole code.` : n > 25 ? `There are ${n} characters here, and a code has 25. Paste only the code.` : 'One of the characters is not right. Compare it with the code in MahAi, or copy it again.';
}
async function open(words) {
  const code = find(words); if (!code) return wrong(words);
  keys = await keysOf(code, 'mahai'); seen = 0; known = new Map(); last = 0; trouble = ''; sample = null;
  const problem = await look();
  if (!last) { keys = null; if (/no MahAi is sharing/.test(problem) && await mayas(code)) return 'This is Maya\u2019s code. MahAi has a code of her own: open MahAi, not Maya, then Settings, Your other devices.'; return problem.replace(' It will try again.', ' Try again in a moment.'); }
  kept.set('code', code); return '';
}
const tasks = () => (sample || [...known.values()].map(x => x.task).filter(Boolean)).filter(good);

// ------------------------------------------------------------ drawing
function details(t, x) {
  $('card').replaceChildren(el('h2', '', t.title), el('p', 'small', [KIND[t.kind], x.at ? `${dayName(x.at, Date.now())}, ${hm(x.at)}` : '', t.every === 'once' && !isOpen(t) ? '' : scheduleWords(t, Date.now()), x.done ? 'done' : '', t.paused && !t.done ? 'paused' : ''].filter(Boolean).join(' \u00b7 ')), trim(t.what) && t.what !== t.title ? el('p', '', t.what) : '',
    el('p', 'small', 'To change it, tell MahAi or open her Tasks.'), el('p', 'row', press('button', () => $('card').close(), 'Close')));
  $('card').firstChild.id = 'card-title'; $('card').showModal();
}
const plan = createPlanning({ pick: details, moved: () => show(plan.view()) });
if (['plan', 'week', 'month'].includes(kept.get('view'))) plan.show(kept.get('view'));
function draw() {
  const on = !!(keys && last) || !!sample; $('enter').hidden = on; $('app').hidden = !on; if (!on) return;
  const all = tasks(), now = Date.now(), repeats = $('repeats').checked;
  $('state').textContent = sample ? 'This is an example with invented tasks.' : trouble ? `${trouble} Shown as of ${hm(last)}.` : `As MahAi had it at ${hm(last)}. It looks for changes every minute.`; $('close').textContent = sample ? 'Close the example' : HOSTED ? 'Forget the code' : 'Close the planning';
  const same = JSON.stringify([all, plan.mark(), repeats, hm(now)]); if (same === drawn) return; drawn = same; // a tap or a selection isn't disturbed for nothing
  for (const b of $('views').children) if (b.dataset.view === plan.view()) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  $('page').replaceChildren(plan.draw(all, now, repeats, 'MahAi has no tasks yet. Tell her \u201cremind me tomorrow at three to call the bank\u201d, and it appears here.'));
}
function show(v) { plan.show(v); kept.set('view', v); draw(); scrollTo(0, 0); }

$('code').oninput = () => { const code = find($('code').value), n = $('code').value.replace(/[^0-9a-z]/gi, '').length; if (code) $('code').value = showCode(code); $('code-problem').textContent = ''; $('code-count').textContent = !n ? '' : code ? 'The code is complete.' : `${n} of 25 characters${n === 25 ? ', but one of them is not right' : ''}`; };
$('code-form').onsubmit = async e => { e.preventDefault(); const b = $('open'); b.disabled = true; b.textContent = 'One moment\u2026'; $('code-problem').textContent = ''; try { $('code-problem').textContent = await open($('code').value); if (keys) $('code').value = $('code-count').textContent = ''; } finally { b.disabled = false; b.textContent = 'Open the planning'; draw(); } };
$('example').onclick = () => { sample = example(Date.now()); plan.today(); draw(); };
$('close').onclick = () => { if (!sample) kept.set('code', ''); keys = null; sample = null; known = new Map(); last = 0; drawn = ''; plan.today(); $('page').replaceChildren(); draw(); };
for (const b of $('views').children) b.onclick = () => show(b.dataset.view);
$('back').onclick = () => { plan.move(-1); draw(); }; $('on').onclick = () => { plan.move(1); draw(); }; $('today').onclick = () => { plan.today(); draw(); };
$('repeats').onchange = draw; $('print').onclick = () => print(); $('card').onclick = e => { if (e.target === $('card')) $('card').close(); };
const tick = () => { if (document.visibilityState === 'visible') { if (keys && Date.now() - last > 55000) look(); draw(); } };
setInterval(tick, 15000); document.addEventListener('visibilitychange', tick); addEventListener('online', tick);
$('code-kept').textContent = HOSTED ? 'This browser remembers it until you press \u201cForget the code\u201d, so use the page only on a computer of your own.' : 'It is forgotten when you close this tab.';
const before = kept.get('code');
if (before) open(before).then(problem => { if (problem) { $('code').value = showCode(before); $('code-problem').textContent = problem; } draw(); }); else draw(); // without a connection the code stays, ready for another try
