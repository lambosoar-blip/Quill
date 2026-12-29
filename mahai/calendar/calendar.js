// MahAi's planning in a browser. It opens the shared copy with the sync code, keeps only the tasks, and never writes anything there.
import { readCode, showCode } from '../src/sync.js';
import { dice, hmac, unlock } from '../src/locks.js';
import { nextTime, scheduleWords } from '../src/schedule.js';
import { dayName, hm, trim } from '../src/words.js';
import { addDays, between, dayStart, days, example, good, monthDays, throughout, waiting, weekStart } from './plan.js';

const ADDRESS = (['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).get('service')) || 'https://quill.lambosoar.workers.dev';
const $ = id => document.getElementById(id), el = (tag, cls, ...inside) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...inside.filter(x => x != null && x !== '')); return n; };
const press = (cls, act, ...inside) => { const b = el('button', cls, ...inside); b.type = 'button'; b.onclick = act; return b; };
const say = (t, how) => new Intl.DateTimeFormat('en-GB', how).format(t);
const KIND = { remind: 'Reminder', search: 'Look-up', write: 'Writing' }, PARTS = [['Morning', 0, 12], ['Afternoon', 12, 17], ['Evening', 17, 24]], SPAN = 14;
// At an address of its own the page remembers the code in this browser. Opened as a file it keeps it only for the tab, since files may share what they store.
const HOSTED = location.protocol.startsWith('http'), box = () => HOSTED ? localStorage : sessionStorage, NAME = 'mahai planning ';
const kept = { get: k => { try { return box().getItem(NAME + k); } catch { return null; } }, set: (k, v) => { try { if (v) box().setItem(NAME + k, v); else box().removeItem(NAME + k); } catch { /* not kept then */ } } };

let keys = null, seen = 0, known = new Map(), last = 0, trouble = '', busy = false, sample = null, view = kept.get('view') || 'plan', at = Date.now(), drawn = '';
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
function details(x) {
  const t = x.task || x;
  $('card').replaceChildren(el('h2', '', t.title), el('p', 'small', [KIND[t.kind], x.at ? `${dayName(x.at, Date.now())}, ${hm(x.at)}` : '', t.every === 'once' ? '' : scheduleWords(t, Date.now()), x.done ? 'done' : '', t.paused && !t.done ? 'paused' : ''].filter(Boolean).join(' \u00b7 ')), trim(t.what) && t.what !== t.title ? el('p', '', t.what) : '',
    el('p', 'small', 'To change it, tell MahAi or open her Tasks.'), el('p', 'row', press('button', () => $('card').close(), 'Close')));
  $('card').firstChild.id = 'card-title'; $('card').showModal();
}
const cls = x => `${x.task.kind}${x.done ? ' done' : ''}`;
const bit = x => press(`bit ${cls(x)}`, () => details(x), el('time', '', hm(x.at)), ' ', el('strong', '', x.task.title));
const key = () => el('p', 'key', ...Object.entries(KIND).map(([k, words]) => el('span', k, words)));
const range = (from, to) => { const a = new Date(from), b = new Date(to), year = { day: 'numeric', month: 'long', year: 'numeric' }; return `${say(from, a.getFullYear() !== b.getFullYear() ? year : a.getMonth() !== b.getMonth() ? { day: 'numeric', month: 'long' } : { day: 'numeric' })} to ${say(to, year)}`; };

function planning(all, now, repeats) {
  const from = dayStart(at), list = days(between(all, from, addDays(from, SPAN), now, repeats), from, SPAN), today = dayStart(now), box = el('section', 'sheet', el('h1', 'title', 'Planning'), el('p', 'sub', range(from, addDays(from, SPAN - 1))));
  let free = [];
  const gap = () => { if (free.length) box.append(el('section', 'day', el('h2', '', el('span', '', free.length === 1 ? say(free[0], { weekday: 'long', day: 'numeric' }) : `${say(free[0], { weekday: 'short', day: 'numeric' })} to ${say(free.at(-1), { weekday: 'short', day: 'numeric' })}`)), el('p', 'free', 'Nothing planned'))); free = []; };
  for (const d of list) {
    if (!d.items.length && d.at !== today) { free.push(d.at); continue; }
    gap();
    box.append(el('section', `day${d.at === today ? ' now' : ''}`, el('h2', '', el('b', '', String(new Date(d.at).getDate())), say(d.at, { weekday: 'long' }), el('br'), el('span', '', d.at === today ? 'Today' : say(d.at, { month: 'long' }))),
      el('div', '', ...(d.items.length ? d.items.map(x => press(`item ${x.done ? 'done' : ''}`, () => details(x), el('time', '', hm(x.at)), el('span', '', el('strong', '', x.task.title), trim(x.task.what) && x.task.what !== x.task.title ? el('small', '', x.task.what) : null), el('em', '', [x.done ? 'Done' : KIND[x.task.kind], x.task.every === 'once' ? '' : 'repeats'].filter(Boolean).join(', ')))) : [el('p', 'free', 'Nothing planned today')]))));
  }
  gap();
  const later = between(all, addDays(from, SPAN), addDays(from, 400), now, false), still = waiting(all);
  if (later.length || still.length) box.append(el('section', 'aside', ...(later.length ? [el('h2', '', 'Later, once'), el('ul', '', ...later.map(x => el('li', '', `${say(x.at, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}, ${hm(x.at)}: ${x.task.title}`)))] : []), ...(still.length ? [el('h2', '', 'Paused'), el('ul', '', ...still.map(t => el('li', '', `${t.title}, ${t.every === 'once' ? `${say(nextTime(t, 0), { weekday: 'short', day: 'numeric', month: 'long' })}, ${t.time}` : scheduleWords(t, now)}`)))] : [])));
  return box;
}
function week(all, now, repeats) {
  const from = weekStart(at), list = days(between(all, from, addDays(from, 7), now, repeats), from, 7), today = dayStart(now), mark = d => d.at === today ? 'now' : '';
  return el('section', 'print-wide', el('h1', 'title', range(from, addDays(from, 6))), el('p', 'sub', `${list.reduce((n, d) => n + d.items.length, 0) || 'Nothing'} planned this week`), el('div', 'wide', el('table', 'week',
    el('thead', '', el('tr', '', el('th', 'part'), ...list.map(d => el('th', mark(d), el('b', '', String(new Date(d.at).getDate())), say(d.at, { weekday: 'long' }))))),
    el('tbody', '', ...PARTS.map(([name, a, b]) => el('tr', '', el('th', 'part', name), ...list.map(d => el('td', mark(d), ...d.items.filter(x => { const h = new Date(x.at).getHours(); return h >= a && h < b; }).map(bit)))))))), key());
}
function month(all, now, repeats) {
  const m = monthDays(at), list = days(between(all, m.from, addDays(m.from, m.count), now, repeats), m.from, m.count), today = dayStart(now), rows = [];
  for (let i = 0; i < list.length; i += 7) rows.push(el('tr', '', ...list.slice(i, i + 7).map(d => el('td', `${new Date(d.at).getMonth() === m.month ? '' : 'out'} ${d.at === today ? 'now' : ''}`, el('span', 'n', String(new Date(d.at).getDate())), ...d.items.slice(0, d.items.length > 4 ? 3 : 4).map(bit), d.items.length > 4 ? press('link more', () => { at = d.at; show('plan'); }, `${d.items.length - 3} more`) : null))));
  return el('section', 'print-wide', el('h1', 'title', say(at, { month: 'long', year: 'numeric' })), el('div', 'wide', el('table', 'month', el('thead', '', el('tr', '', ...list.slice(0, 7).map(d => el('th', '', say(d.at, { weekday: 'long' }))))), el('tbody', '', ...rows))), key());
}
function draw() {
  const on = !!(keys && last) || !!sample; $('enter').hidden = on; $('app').hidden = !on; if (!on) return;
  const all = tasks(), now = Date.now(), repeats = $('repeats').checked, often = throughout(all);
  $('state').textContent = sample ? 'This is an example with invented tasks.' : trouble ? `${trouble} Shown as of ${hm(last)}.` : `As MahAi had it at ${hm(last)}. It looks for changes every minute.`; $('close').textContent = sample ? 'Close the example' : HOSTED ? 'Forget the code' : 'Close the planning';
  const same = JSON.stringify([all, view, at, repeats, hm(now)]); if (same === drawn) return; drawn = same; // a tap or a selection isn't disturbed for nothing
  for (const b of $('views').children) if (b.dataset.view === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  const strip = often.length && repeats ? el('p', 'strip', `All day long: ${often.map(t => `${t.title}, ${scheduleWords(t, now)}`).join('; ')}`) : null;
  const page = all.length ? { plan: planning, week, month }[view](all, now, repeats) : el('section', 'sheet', el('h1', 'title', 'Planning'), el('p', 'sub', 'MahAi has no tasks yet. Tell her \u201cremind me tomorrow at three to call the bank\u201d, and it appears here.'));
  if (strip) page.prepend(strip); $('page').replaceChildren(page); // inside the page, so it prints on the same sheet
}
function show(v) { view = v; kept.set('view', v); draw(); scrollTo(0, 0); }
const move = n => { if (view === 'month') { const d = new Date(at); at = new Date(d.getFullYear(), d.getMonth() + n, 1).getTime(); } else at = addDays(at, n * (view === 'week' ? 7 : SPAN)); draw(); };

$('code').oninput = () => { const code = find($('code').value), n = $('code').value.replace(/[^0-9a-z]/gi, '').length; if (code) $('code').value = showCode(code); $('code-problem').textContent = ''; $('code-count').textContent = !n ? '' : code ? 'The code is complete.' : `${n} of 25 characters${n === 25 ? ', but one of them is not right' : ''}`; };
$('code-form').onsubmit = async e => { e.preventDefault(); const b = $('open'); b.disabled = true; b.textContent = 'One moment\u2026'; $('code-problem').textContent = ''; try { $('code-problem').textContent = await open($('code').value); if (keys) $('code').value = $('code-count').textContent = ''; } finally { b.disabled = false; b.textContent = 'Open the planning'; draw(); } };
$('example').onclick = () => { sample = example(Date.now()); at = Date.now(); draw(); };
$('close').onclick = () => { if (!sample) kept.set('code', ''); keys = null; sample = null; known = new Map(); last = 0; drawn = ''; at = Date.now(); $('page').replaceChildren(); draw(); };
for (const b of $('views').children) b.onclick = () => show(b.dataset.view);
$('back').onclick = () => move(-1); $('on').onclick = () => move(1); $('today').onclick = () => { at = Date.now(); draw(); };
$('repeats').onchange = draw; $('print').onclick = () => print(); $('card').onclick = e => { if (e.target === $('card')) $('card').close(); };
let day = dayStart(Date.now());
const tick = () => { const now = dayStart(Date.now()); if (now !== day) { if (dayStart(at) === day) at = Date.now(); day = now; } if (document.visibilityState === 'visible') { if (keys && Date.now() - last > 55000) look(); draw(); } };
setInterval(tick, 15000); document.addEventListener('visibilitychange', tick); addEventListener('online', tick);
$('code-kept').textContent = HOSTED ? 'This browser remembers it until you press \u201cForget the code\u201d, so use the page only on a computer of your own.' : 'It is forgotten when you close this tab.';
const before = kept.get('code');
if (before) open(before).then(problem => { if (problem) { $('code').value = showCode(before); $('code-problem').textContent = problem; } draw(); }); else draw(); // without a connection the code stays, ready for another try
