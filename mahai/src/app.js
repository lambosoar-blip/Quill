// What the screen shows. All thinking happens in mind.js; this draws its state and passes taps back.
import { createMind, KEPT, PERSONALITY } from './mind.js';
import { openStore } from './store.js';
import { createOffice } from './office.js';
import { createPlugins } from './plugins.js';
import { createPlugView } from './plugview.js';
import { createPush } from './push.js';
import { ACCEPT } from './files.js';
import { rich } from './rich.js';
import { due, isOpen, scheduleWords } from './schedule.js';
import { good } from './plan.js';
import { createPlanning } from './planning.js';
import { move } from './move.js';
import { DAY, clip, dayName, hm, isWeb, spoken, ymd } from './words.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, ...inside) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...inside.filter(x => x != null && x !== '')); return n; };
const button = (words, cls, act) => { const b = el('button', cls, words); b.type = 'button'; b.onclick = act; return b; };
const icon = path => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path'); s.setAttribute('viewBox', '0 0 24 24'); p.setAttribute('d', path); s.append(p); return s; };
const CLIP = 'M8 12.5l6.2-6.2a3 3 0 0 1 4.3 4.3l-8 8a5 5 0 0 1-7-7l7.7-7.7';
const SET = 'M20 12.5V12a8 8 0 1 0-8 8M12 7.5V12l2.5 2M15.5 18.5l2 2 4-4.5', DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const low = words => words.replace(/^(Today|Tomorrow|Yesterday)/, w => w.toLowerCase());
// A button that asks once more before something is gone.
const sure = (words, cls, again, act) => {
  const b = button(words, cls, () => {
    if (b.dataset.sure) { delete b.dataset.sure; b.textContent = words; return act(); }
    b.dataset.sure = 1; b.textContent = again; setTimeout(() => { delete b.dataset.sure; b.textContent = words; }, 4000);
  });
  return b;
};

// ------------------------------------------------------------ what this device can do
let sounds, reading = '';
function ring() { // two soft notes; the phone allows sound only after a first tap
  if (sounds?.state !== 'running') return;
  for (const [i, pitch] of [660, 880].entries()) {
    const at = sounds.currentTime + i * .17, tone = sounds.createOscillator(), level = sounds.createGain();
    tone.frequency.value = pitch; level.gain.setValueAtTime(0, at); level.gain.linearRampToValueAtTime(.16, at + .02); level.gain.exponentialRampToValueAtTime(.001, at + .6);
    tone.connect(level).connect(sounds.destination); tone.start(at); tone.stop(at + .65);
  }
}
addEventListener('pointerdown', () => { if (!sounds) { try { sounds = new AudioContext(); } catch { /* no sound */ } } else if (sounds.state !== 'running') sounds.resume(); }, { capture: true });
function readAloud(m) {
  const same = reading === m.id;
  speechSynthesis.cancel(); reading = '';
  if (!same) {
    const words = new SpeechSynthesisUtterance(spoken(m.text));
    words.lang = /[\u00e0\u00e2\u00e7\u00e8\u00e9\u00ea\u00ee\u00f4\u00f9]|\b(le|les|des|une|est|vous|pour)\b/i.test(m.text) ? 'fr-FR' : 'en-GB';
    words.onend = words.onerror = () => { if (reading === m.id) { reading = ''; draw(); } };
    reading = m.id; speechSynthesis.speak(words);
  }
  draw();
}
const pc = window.__TAURI_INTERNALS__; // the Windows app
const NAME = pc ? 'PC' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'phone' : 'computer';
const DESK = NAME === 'PC' || NAME === 'computer';
const device = {
  name: NAME, patience: DESK ? 0 : 90000, visible: () => document.visibilityState === 'visible' && (!pc || document.hasFocus()), ring, said: readAloud, office: pc && createOffice(pc.invoke),
  async notify(title, body, tag) { // while MahAi is open in the background; when she is closed, sw.js does it
    if (pc) return pc.invoke('notify', { title, body }).catch(error => console.warn(error));
    if (window.Notification?.permission === 'granted' && push.state() !== 'on') (await navigator.serviceWorker?.ready)?.showNotification(title, { body, tag, icon: 'icons/icon-192.png' });
  }
};

// ------------------------------------------------------------ drawing
let S, view = '', planned = 0;
const draw = () => { if (!planned) planned = requestAnimationFrame(() => { planned = 0; paint(); }); };
const drawn = {};
const once = (name, value, act) => { const mark = JSON.stringify(value); if (drawn[name] !== mark) { drawn[name] = mark; act(); } };

const store = await openStore(KEPT, error => { console.error(error); $('notice').hidden = false; $('notice').textContent = 'This device could not save the last change. It may be full.'; });
if (pc) device.plugins = createPlugins({ invoke: pc.invoke, store, changed: () => draw() });
const mind = createMind({ store, device, changed: draw, shared: () => push.post(), address: new URLSearchParams(location.search).get('service') && ['localhost', '127.0.0.1'].includes(location.hostname) ? new URLSearchParams(location.search).get('service') : '' });
const push = createPush({ store, mind }), moving = move({ $, el, button, sure, mind, push, copy, draw });

async function copy(text, b, words = 'Copy') { try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { b.textContent = 'Could not copy'; } setTimeout(() => { b.textContent = words; }, 1800); }
function draft(text) {
  const row = el('p'), c = button('Copy', 'button tiny plain', () => copy(text, c));
  row.append(c);
  if (navigator.share) row.append(button('Share', 'button tiny plain', () => navigator.share({ text }).catch(() => {})));
  return el('div', 'draft', el('div', '', text), row);
}
// What she proposes to change in Office. Nothing happens before the user says yes.
function planCard(m, p) {
  const words = { '': '', no: 'Left as it was.', undone: 'Taken back.', done: p.said, failed: p.said }[p.state], few = p.lines.length > 6 && p.state === '';
  const lines = el('ul', '', ...(p.state && p.state !== 'failed' ? [] : p.lines.slice(0, 6)).map(l => el('li', '', l))), box = el('section', 'plan', el('h3', '', p.title), lines);
  if (few) { const more = button(`Show all ${p.lines.length}`, 'button tiny plain', () => { lines.replaceChildren(...p.lines.map(l => el('li', '', l))); more.remove(); }); box.append(more); }
  if (words) box.append(el('p', p.state === 'failed' ? 'problem' : '', words));
  const say = answer => () => mind.do.plan(m.id, p.id, answer);
  if (p.busy) box.append(el('p', 'small', 'One moment\u2026'));
  else if (!p.state || p.state === 'failed') box.append(el('p', 'row', button(p.state ? 'Try again' : p.yes || 'Do it', 'button tiny main', say('yes')), button('No', 'button tiny', say('no'))));
  else if (p.undo) box.append(el('p', 'row', button('Take it back', 'button tiny', say('undo'))));
  return box;
}
const chip = name => el('div', 'chip', icon(CLIP), el('span', '', name));
function message(m, newest) {
  if (m.from === 'me') return el('div', 'msg me', ...(m.files || []).map(f => chip(f.name)), m.text ? el('div', 'words', m.text) : null);
  const box = el('article', 'msg her');
  if (m.label) box.append(el('div', 'label', m.label, m.due ? el('span', '', `was due ${low(dayName(m.due, Date.now()))}, ${hm(m.due)}`) : null));
  box.append(rich(m.text, m.sources, draft));
  const back = key => (m.undo || []).some(u => (u.task || u.note) === key) ? button('Undo', 'button tiny plain', () => mind.do.takeBack(m.id, key)) : null;
  for (const s of m.saved || []) {
    if (s.ticked && !s.undone) { box.append(el('div', 'setrow', el('p', 'took', `Done: ${s.title}`), back(s.id))); continue; }
    if (s.undone) { box.append(el('p', 'took', `Taken back: ${s.title}`)); continue; }
    const row = button('', 'set', () => go('tasks'));
    row.append(icon(SET), el('span', '', el('b', '', s.when === 'open date' ? 'On your list, open date' : `${s.kind === 'remind' ? 'Reminder set' : 'Task set'}: ${low(s.when)}`), el('span', '', s.often ? `${s.title}, ${s.often}` : s.title)));
    box.append(el('div', 'setrow', row, back(s.id)));
  }
  for (const n of m.noted || []) box.append(n.undone ? el('p', 'took', `Not kept: ${n.text}`) : el('div', 'setrow', el('p', 'took', `Noted: ${n.text}`), back(n.text)));
  if (m.actions) box.append(el('div', 'actions', ...m.actions.map(a => button(a.label, 'button tiny', () => { mind.do[a.name]?.(...a.args); mind.do.settle(m.id); }))));
  for (const p of m.plans || []) box.append(planCard(m, p));
  const under = el('div', 'under'), used = (m.sources || []).map((s, i) => ({ ...s, n: i + 1 })), cited = used.filter(s => m.text.includes(`[${s.n}]`));
  for (const s of (cited.length ? cited : used).slice(0, 6)) if (isWeb(s.url)) { const a = el('a', '', `${s.n} ${s.title}`); a.href = s.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; under.append(a); }
  for (const q of m.queries || []) { const a = el('a', '', `Google: ${q}`); a.href = `https://www.google.com/search?q=${encodeURIComponent(q)}`; a.target = '_blank'; a.rel = 'noopener noreferrer'; under.append(a); } // Google asks for its searches to be shown
  const c = button('Copy', '', () => copy(m.text.replace(/ ?\[\d+\]/g, '').replace(/```\w*\n?/g, ''), c));
  if (newest && !m.task && m.text.length > 150) under.append(button('More detail', 'deeper', () => mind.do.deeper()));
  under.append(c, button(reading === m.id ? 'Stop' : 'Listen', '', () => readAloud(m)), el('span', '', hm(m.at)));
  box.append(under);
  return box;
}

let nodes = new Map(), shown = 80, newest = null;
function paintTalk() {
  const scroll = $('scroll'), box = $('talk'), list = S.messages.slice(-shown), fresh = new Map(), before = scroll.scrollHeight, down = before - scroll.scrollTop - scroll.clientHeight < 80;
  let at = box.firstChild, day = '';
  const put = (key, make) => { const n = nodes.get(key) || make(); fresh.set(key, n); if (n === at) at = at.nextSibling; else box.insertBefore(n, at); };
  if (S.messages.length > shown) put('earlier', () => el('div', 'day', button('Show earlier messages', 'button tiny plain', () => { shown += 100; draw(); })));
  for (const m of list) {
    const d = dayName(m.at, Date.now());
    if (d !== day) { day = d; put(`day ${d} ${ymd(m.at)}`, () => el('div', 'day', d)); }
    const newest = m === S.messages.at(-1) && !S.thinking; put(JSON.stringify(m) + (reading === m.id) + newest, () => message(m, newest));
  }
  if (S.partial) { put('partial', () => el('div', 'msg her')); fresh.get('partial').replaceChildren(rich(S.partial, null, draft)); }
  else if (S.thinking) { put('dots', () => el('div', 'msg dots', el('i'), el('i'), el('i'), el('span'))); fresh.get('dots').lastChild.textContent = S.doing; }
  for (const [key, n] of nodes) if (fresh.get(key) !== n) n.remove();
  nodes = fresh;
  const last = S.messages.at(-1)?.id || '', mine = S.messages.at(-1)?.from === 'me';
  if (newest === null || (last !== newest && mine)) scroll.scrollTop = scroll.scrollHeight;
  else if (down && list.length && scroll.scrollHeight !== before) { // keep up with her, but don't push the start of a long answer out of sight
    const talk = box.lastElementChild, top = talk.offsetTop - box.offsetTop - 60;
    scroll.scrollTop = Math.min(scroll.scrollHeight, Math.max(scroll.scrollTop, top));
  }
  newest = last;
  once('notice', [S.notice, S.waiting], () => {
    const n = $('notice'), problem = S.notice || (S.waiting ? { text: 'She has not answered this yet.' } : null);
    n.hidden = !problem; n.replaceChildren();
    if (problem) n.append(el('div', '', problem.text), ...(problem.key ? [button('Settings', 'button tiny', () => go('settings'))] : []), button('Try again', 'button tiny', () => mind.do.retry()));
  });
  const bare = !S.sync.on && !S.memo.kept && !S.memo.keepLater && S.messages.length > 30 && !moving.old;
  once('keep', [bare, moving.shown], () => {
    const n = $('keep-hint'); n.hidden = !bare && !moving.shown;
    if (moving.shown) n.replaceChildren('MahAi has an address of her own now, where nothing else can reach her data. ', button('Show me how to move', 'button tiny plain', () => { go('settings'); $('move').scrollIntoView(); }));
    else if (bare) n.replaceChildren(`Everything is kept only on this ${NAME}. If it is lost, so is this. `, button('Make a backup', 'button tiny plain', () => { go('settings'); $('backup-head').scrollIntoView(); }), button('Later', 'button tiny plain', () => mind.do.keepLater()));
  });
  ready();
}

const when = t => { const at = due(t); return at ? `${dayName(at, Date.now())}, ${hm(at)}` : ''; };
const waiting = () => S.tasks.filter(t => !t.done && !t.paused && !isOpen(t)).sort((a, b) => due(a) - due(b));
function paintNext() {
  once('next', [waiting().slice(0, 3).map(t => [t.id, t.title, when(t)])], () => $('next').replaceChildren(...(waiting().length ? [el('h2', '', 'Coming up'), ...waiting().slice(0, 3).map(t => el('p', '', t.title, el('span', '', when(t))))] : [])));
}
function paintTasks() {
  const state = push.state();
  once('hint', [state, S.tasks.length > 0], () => {
    const box = $('closed-hint'), show = S.tasks.length > 0 && ['off', 'install'].includes(state);
    box.hidden = !show;
    if (show) box.replaceChildren('Reminders appear only while MahAi is open. ', button('Let them reach you when she is closed', 'button tiny plain', () => { go('settings'); $('push-go').scrollIntoView({ block: 'center' }); }));
  });
  const how = S.settings.show || 'list';
  $('tasks').hidden = how !== 'list'; $('planning').hidden = $('t-move').hidden = how === 'list'; $('view-tasks').classList.toggle('broad', how !== 'list');
  for (const b of $('t-views').children) b.setAttribute('aria-pressed', b.dataset.show === how);
  if (how !== 'list') {
    plan.show(how);
    const all = S.tasks.filter(good), now = Date.now(), repeats = $('t-repeats').checked;
    once('planning', [all, plan.mark(), repeats, hm(now)], () => $('planning').replaceChildren(plan.draw(all, now, repeats, 'Nothing on the list yet.')));
    return;
  }
  once('tasks', [S.tasks, S.working, ymd(Date.now()), S.tasks.map(when)], () => {
    const box = $('tasks'), done = S.tasks.filter(t => t.done).sort((a, b) => b.since - a.since), others = [...waiting(), ...S.tasks.filter(t => t.paused && !t.done)], some = S.tasks.filter(t => isOpen(t) && !t.done && !t.paused).sort((a, b) => a.since - b.since);
    box.replaceChildren(...(S.tasks.length ? [] : [el('p', 'empty', 'Nothing planned.')]), ...others.map(one), ...(some.length ? [el('h2', '', 'Open date')] : []), ...some.map(one), ...(done.length ? [el('h2', '', 'Done')] : []), ...done.slice(0, 20).map(one));
  });
  function one(t) {
    const words = scheduleWords(t, Date.now()), row = el('div', 'row');
    if (!t.done && t.every === 'once') row.append(button('Done', 'button tiny', () => mind.do.finishTask(t.id)));
    if (!t.done) { const run = button('Do it now', 'button tiny', () => { mind.do.runTask(t.id); go('talk'); }); run.disabled = S.working; if (t.kind !== 'remind') row.append(run); row.append(button(isOpen(t) ? 'Give it a date' : 'Change', 'button tiny', () => edit(t, isOpen(t))), isOpen(t) && !t.paused ? '' : button(t.paused ? 'Resume' : 'Pause', 'button tiny', () => t.paused && t.every === 'once' && !isOpen(t) && !due({ ...t, paused: false }) ? edit(t) : mind.do.pauseTask(t.id))); } else row.append(button('Set again', 'button tiny', () => edit(t)));
    row.append(sure('Delete', 'button tiny plain', 'Tap again to delete', () => mind.do.deleteTask(t.id)));
    return el('div', `task${t.paused ? ' off' : ''}`, el('h3', '', t.title),
      el('p', 'when', t.done ? words : t.paused ? `Paused. ${words[0].toUpperCase()}${words.slice(1)}` : isOpen(t) ? '' : t.every === 'once' ? when(t) : `${when(t)}, then ${words}`),
      t.what === t.title ? null : el('p', 'what', t.what), t.running ? el('p', 'small', 'She is on it\u2026') : t.result ? el('p', 'small', t.result) : null, row);
  }
}
function paintNotes() {
  once('notes', S.notes, () => $('notes').replaceChildren(...(S.notes.length ? S.notes.map(text => {
    const row = el('div', 'note', el('span', '', text), button('Change', 'button tiny plain', () => {
      const field = el('input'); field.value = text; field.maxLength = 400; field.setAttribute('aria-label', 'Note');
      const keep = () => { drawn.notes = ''; mind.do.editNote(text, field.value); };
      field.onkeydown = e => { if (e.key === 'Enter') keep(); };
      row.replaceChildren(field, button('Save', 'button tiny', keep)); field.focus();
    }), sure('Remove', 'button tiny plain', 'Tap again to remove', () => mind.do.removeNote(text)));
    return row;
  }) : [el('p', 'empty', 'Nothing yet. She writes things down as you talk.')])));
}
const fill = (id, value) => { const n = $(id); if (document.activeElement !== n && !n.dataset.changed && n.value !== value) n.value = value; };
function paintSettings() {
  const s = S.settings, y = S.sync, p = push.state();
  fill('s-name', s.name); fill('s-manner', s.personality || PERSONALITY); fill('s-mode', s.mode); $('s-aloud').checked = s.aloud;
  $('push-text').textContent = { on: `Reminders reach this ${NAME}, also when MahAi is closed.`, pc: 'On this PC reminders come as Windows notifications while MahAi is running. Closing the window leaves her by the clock; only Quit there stops her.', off: `Reminders can reach this ${NAME} when MahAi is closed. Their words stay locked on the way; the service only sees the times. This makes a sync code as well, if you have none.`, install: 'First put MahAi on your Home Screen: in Safari tap Share, then Add to Home Screen, and open her from there. An iPhone allows this only for apps on the Home Screen.', denied: 'Notifications are switched off for MahAi. You can allow them in the Settings app of this device, under Notifications.', none: 'This browser can\u2019t show reminders while MahAi is closed.' }[p];
  $('push-go').hidden = !['on', 'off'].includes(p); if (!$('push-go').disabled) $('push-go').textContent = p === 'on' ? 'Switch off here' : 'Switch on';
  $('pc-only').hidden = !pc; plugView?.(); $('s-office').checked = s.office;
  $('s-search-text').textContent = s.serviceKey ? `She searches with your ${s.service} key.` : `She asks Google where your Gemini key allows it, and otherwise Parallel and Exa, which need no account for light use.${S.memo.answered ? ` Last answer: ${S.memo.answered}.` : ''}`;
  $('s-search-off').hidden = !s.serviceKey;
  $('sync-off').hidden = y.on; $('sync-on').hidden = !y.on; $('sync-show').textContent = y.code; $('sync-problem').textContent = y.problem;
  $('sync-last').textContent = y.busy ? 'Syncing\u2026' : y.last ? `In step since ${low(dayName(y.last, Date.now()))}, ${hm(y.last)}.` : 'Not synced yet.';
  $('backup-last').textContent = S.memo.kept ? `Last backup from this ${NAME}: ${low(dayName(S.memo.kept, Date.now()))}, ${hm(S.memo.kept)}.` : `No backup has been made on this ${NAME} yet.`;
  once('bin', [S.bin, ymd(Date.now())], () => $('bin').replaceChildren(...(S.bin.length ? [...S.bin.slice(0, 40).map(x => el('div', 'note', el('span', '', el('b', '', `${{ note: 'Note', task: 'Task', manner: 'Her personality' }[x.what]} ${x.why}, ${low(dayName(x.at, Date.now()))}. `), x.what === 'task' ? `${x.value.title}, ${scheduleWords(x.value, Date.now())}` : clip(x.value, 200)), button('Bring back', 'button tiny plain', () => mind.do.binBack(x.id)))),
    el('p', 'row', sure('Empty this list', 'button tiny plain', 'Tap again to empty it', () => mind.do.binEmpty()))] : [el('p', 'empty', 'Nothing here.')])));
  $('count').textContent = `Requests to Gemini today, from this device: ${S.count}.`;
}
function paint() {
  if (moving.gone) return;
  S = mind.state();
  $('setup').hidden = S.ready; $('app').hidden = !S.ready;
  if (!S.ready) { $('setup-key').hidden = S.hasKey; $('setup-who').hidden = !S.hasKey; if (S.hasKey) fill('who-text', PERSONALITY); return; }
  if (!view) go('talk');
  paintTalk(); paintNext();
  if (view === 'tasks') paintTasks(); if (view === 'notes') paintNotes(); if (view === 'settings') paintSettings();
}
function go(name) {
  view = name;
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === `view-${name}`);
  for (const b of $('nav').querySelectorAll('[data-view]')) if (b.dataset.view === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  if (name === 'talk') { newest = null; if (DESK) $('say').focus(); }
  draw();
}

// ------------------------------------------------------------ taps and keys
const busy = async (form, act) => { const b = form.querySelector('.button'), words = b.textContent; b.disabled = true; b.textContent = 'One moment\u2026'; try { return await act(); } finally { b.disabled = false; b.textContent = words; } };
const submit = (id, act) => { $(id).onsubmit = e => { e.preventDefault(); act(e.target); }; };
for (const b of $('nav').querySelectorAll('[data-view]')) b.onclick = () => go(b.dataset.view);

submit('key-form', async form => { $('key-problem').textContent = ''; $('key-problem').textContent = $('key').value.trim() ? await busy(form, () => mind.do.setKey($('key').value)) : 'Paste the key first.'; });
submit('who-form', () => mind.do.begin($('who-name').value, $('who-text').value));
$('who-text').oninput = e => { e.target.dataset.changed = 1; };
submit('arrive-form', async form => { $('arrive-problem').textContent = ''; $('arrive-problem').textContent = await busy(form, () => mind.do.arrive($('arrive-code').value)); });

let attached = [], opening = 0;
function ready() { $('send').disabled = S?.thinking || opening > 0 || !($('say').value.trim() || attached.length); }
const grow = () => { const t = $('say'); t.style.height = '38px'; t.style.height = `${Math.min(170, t.scrollHeight)}px`; ready(); };
$('say').oninput = grow;
$('say').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && DESK) { e.preventDefault(); $('composer').requestSubmit(); } };
submit('composer', () => { const t = $('say'); if ($('send').disabled) return; mind.do.send(t.value, attached); attached = []; tray(); t.value = ''; grow(); });
function tray(problems = []) { // what will go with the next message
  $('tray').hidden = !(attached.length || opening || problems.length);
  $('tray').replaceChildren(...attached.map(a => {
    const c = chip(a.file.name), x = button('\u00d7', '', () => { attached = attached.filter(b => b !== a); tray(); });
    x.setAttribute('aria-label', `Leave out ${a.file.name}`); c.append(x);
    return c;
  }), ...(opening ? [el('p', 'small', 'Reading the file\u2026')] : []), ...problems.map(p => el('p', 'problem', p)));
  ready();
}
async function attach(files) {
  const problems = [];
  opening++; tray();
  for (const f of files) {
    if (attached.length >= 8) { problems.push('Eight files at a time is the most.'); break; }
    const got = await mind.do.attach(f);
    if (got.problem) problems.push(got.problem); else attached.push(got);
  }
  opening--; tray(problems);
}
$('pick').accept = pc ? `${ACCEPT},.xlsx,.xlsm,.docx,.pptx` : ACCEPT; $('add').onclick = () => $('pick').click();
$('pick').onchange = e => { const files = [...e.target.files]; e.target.value = ''; attach(files); };
$('say').onpaste = e => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); attach(files); } };
$('view-talk').ondragover = e => e.preventDefault();
$('view-talk').ondrop = e => { e.preventDefault(); attach([...e.dataTransfer.files]); };

submit('note-form', () => { mind.do.addNote($('note-text').value); $('note-text').value = ''; });

let editing = null, days = new Set();
function edit(t, dated) { // dated: an open task is about to get its date
  editing = t?.id || '';
  const later = new Date(Date.now() + 3600000);
  $('t-head').textContent = t ? 'Change task' : 'New task'; $('t-problem').textContent = '';
  $('t-kind').value = t?.kind || 'remind'; $('t-what').value = t?.what || ''; $('t-title').value = t?.title || ''; $('t-every').value = t && isOpen(t) && !dated ? 'open' : t?.every || 'once';
  $('t-date').value = t?.date && !isOpen(t) && t.date >= ymd(Date.now()) ? t.date : ymd(t ? Date.now() + DAY : +later); $('t-time').value = (t && !isOpen(t) && t.time) || `${String(later.getHours()).padStart(2, '0')}:00`;
  $('t-day').value = t?.day || 1; $('t-hours').value = t?.hours || 4; days = new Set(t?.days || [1]);
  fields(); $('task-dialog').showModal();
}
function fields() {
  const every = $('t-every').value;
  for (const p of document.querySelectorAll('[data-for]')) p.hidden = !p.dataset.for.split(' ').includes(every);
  $('t-days').hidden = every !== 'week';
  $('t-days').replaceChildren(...[1, 2, 3, 4, 5, 6, 0].map(d => { const b = button(DAY_NAMES[d], '', () => { if (!days.delete(d)) days.add(d); fields(); }); b.setAttribute('aria-pressed', days.has(d)); return b; }));
}
const plan = createPlanning({ pick: t => edit(S.tasks.find(x => x.id === t.id) || t), moved: () => mind.do.set('show', plan.view()) });
for (const b of $('t-views').children) b.onclick = () => mind.do.set('show', b.dataset.show);
$('t-back').onclick = () => { plan.move(-1); draw(); }; $('t-on').onclick = () => { plan.move(1); draw(); }; $('t-today').onclick = () => { plan.today(); draw(); };
$('t-repeats').onchange = draw; $('t-print').hidden = !DESK; $('t-print').onclick = () => print();
$('t-every').onchange = fields; $('task-new').onclick = () => edit(null); $('t-cancel').onclick = () => $('task-dialog').close();
$('task-dialog').onclick = e => { if (e.target === $('task-dialog')) $('task-dialog').close(); };
submit('task-form', () => {
  const problem = mind.do.saveTask(editing, { kind: $('t-kind').value, what: $('t-what').value, title: $('t-title').value, every: $('t-every').value, date: $('t-date').value, time: $('t-time').value, days: [...days], day: +$('t-day').value, hours: +$('t-hours').value, paused: false });
  $('t-problem').textContent = problem;
  if (!problem) $('task-dialog').close();
});

for (const id of ['s-name', 's-manner']) $(id).oninput = e => { e.target.dataset.changed = 1; $('s-saved').textContent = 'Not saved yet'; };
submit('manner-form', () => {
  const manner = $('s-manner').value.trim();
  for (const id of ['s-name', 's-manner']) delete $(id).dataset.changed;
  document.activeElement?.blur(); mind.do.set('name', $('s-name').value.trim()); mind.do.set('personality', manner === PERSONALITY ? '' : manner); $('s-saved').textContent = 'Saved';
});
$('s-original').onclick = () => { $('s-manner').value = PERSONALITY; $('s-manner').dataset.changed = 1; $('s-saved').textContent = 'Not saved yet'; };
$('s-aloud').onchange = e => mind.do.set('aloud', e.target.checked);
const plugView = pc && createPlugView({ box: $('plugins'), plugins: device.plugins, el, button, sure });
$('s-office').onchange = e => mind.do.set('office', e.target.checked);
$('s-start').onchange = async e => { e.target.checked = await pc.invoke('autostart', { on: e.target.checked }).catch(() => !e.target.checked); };
$('s-mode').onchange = e => mind.do.set('mode', e.target.value);
submit('s-key-form', async form => { if (!$('s-key').value.trim()) return; const problem = await busy(form, () => mind.do.setKey($('s-key').value)); $('s-key-state').textContent = problem || 'The new key works.'; if (!problem) $('s-key').value = ''; });
submit('s-search-form', async form => { if (!$('s-search-key').value.trim()) return; const problem = await busy(form, () => mind.do.setSearch($('s-service').value, $('s-search-key').value)); $('s-search-state').textContent = problem || 'The key works.'; if (!problem) $('s-search-key').value = ''; });
$('s-search-off').onclick = () => { mind.do.setSearch('', ''); $('s-search-state').textContent = ''; };
$('push-go').onclick = async () => {
  const b = $('push-go'), on = push.state() === 'on'; b.disabled = true; b.textContent = 'One moment\u2026'; $('push-problem').textContent = '';
  try { if (on) await push.stop(); else $('push-problem').textContent = await push.start(); } finally { b.disabled = false; draw(); }
};
$('sync-start').onclick = () => mind.do.syncStart(); $('sync-now').onclick = () => mind.do.syncNow();
submit('sync-form', () => { if (mind.do.syncJoin($('sync-code').value)) $('sync-code').value = ''; });
$('sync-buttons').append(
  sure('Change the code', 'button plain', 'Shut out all other devices?', async () => {
    const reminded = push.state() === 'on', n = $('sync-new'); n.textContent = 'One moment\u2026';
    if (reminded) await push.stop();
    const problem = await mind.do.syncRenew(), silent = reminded && !problem ? await push.start() : '';
    n.textContent = problem || `This is the new code. The old one opens nothing any more. Enter the new one on each device you want to keep.${silent ? ' Then switch the reminders on again, above.' : ''}`;
  }),
  sure('Stop here', 'button plain', 'Tap again to stop', async () => { await push.stop(); mind.do.syncStop(); }),
  sure('Erase the shared copy', 'button plain', 'Erase it for all devices?', async () => { await push.stop(); mind.do.syncErase(); }));
$('clear-row').append(sure('Clear the conversation', 'button', 'Clear it on all your devices?', () => { mind.do.clear(); go('talk'); }));

// ------------------------------------------------------------ backup
const SHARES = /iPhone|iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
submit('backup-form', async form => {
  const word = $('backup-word').value, n = $('backup-state'); n.replaceChildren();
  if (word.length < 8) return n.append('Choose a password of at least eight characters.');
  if (word !== $('backup-again').value) return n.append('The two passwords are not the same.');
  const file = await busy(form, () => mind.do.backup(word));
  form.reset();
  if (SHARES && navigator.canShare?.({ files: [file] })) { // an iPhone lets a page share only straight after a tap
    const b = button('Choose where to keep it', 'button main', async () => { try { await navigator.share({ files: [file] }); mind.do.backupKept(); n.replaceChildren('Done.'); } catch (error) { if (error.name !== 'AbortError') n.append(' That did not work. Try again.'); } });
    return n.append('The backup is ready. ', b);
  }
  const a = el('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  mind.do.backupKept(); n.append(`Saved as \u201c${file.name}\u201d with your downloads. Move it to a safe place, away from this device.`);
});
for (const [form, file, word, said] of [['restore-form', 'restore-file', 'restore-word', 'restore-state'], ['first-restore', 'first-file', 'first-word', 'first-state']]) submit(form, async f => {
  const chosen = $(file).files[0]; $(said).textContent = '';
  if (!chosen) { $(said).textContent = 'Choose the backup file first.'; return; }
  const r = await busy(f, () => mind.do.restore(chosen, $(word).value));
  $(said).textContent = r.problem || (r.messages + r.notes + r.tasks ? `Brought back: ${r.messages} messages, ${r.notes} notes, ${r.tasks} tasks.` : 'Everything in it was already here.');
  if (!r.problem) f.reset();
});

// The keyboard of an iPhone covers the page instead of making it smaller.
const fit = () => { const v = window.visualViewport, typing = v.height < innerHeight - 120; document.documentElement.style.setProperty('--tall', typing ? `${v.height}px` : ''); document.body.classList.toggle('typing-now', typing && document.activeElement === $('say')); if (typing) { scrollTo(0, 0); $('scroll').scrollTop = $('scroll').scrollHeight; } };
window.visualViewport?.addEventListener('resize', fit);

// Two copies side by side would overwrite each other's changes.
navigator.locks ? navigator.locks.request('mahai', { ifAvailable: true }, mine => mine ? (start(), new Promise(() => {})) : other()) : start();
function other() { document.body.replaceChildren(el('main', 'setup', el('h1', '', 'MahAi'), el('p', 'lead', 'She is already open in another tab or window. Close that one, then open this again.'), button('Open here', 'button main', () => location.reload()))); }
function start() {
  if (pc) {
    pc.invoke('autostart', { on: null }).then(on => { $('s-start').checked = on; }, () => {});
    window.mahaiTick = () => { mind.tick(); draw(); }; // the app calls this, also while the window is closed
    addEventListener('click', e => { const a = e.target.closest?.('a[href]'); if (a) { e.preventDefault(); pc.invoke('open_page', { url: a.href }); } });
  } else if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { type: 'module' }).catch(error => console.warn(error));
  navigator.storage?.persist?.();
  moving.start();
  const wake = () => { if (document.visibilityState === 'visible' && !moving.gone) { mind.tick(); mind.do.syncNow(); draw(); } };
  document.addEventListener('visibilitychange', wake); addEventListener('online', wake);
  setInterval(() => { if (!moving.gone) { mind.tick(); draw(); } }, 10000);
  paint(); wake();
}
