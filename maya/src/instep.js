// Notes and Quill's texts in step with Maya OS, on the iPhone: where it is stored, when it runs, and what the sync panel shows.
// What it does is decided in step.js. It goes with the sync of the conversation, in a locker of its own, so that an older Maya on
// another device is not disturbed by it.
import { createStep } from './together.js';
import { openStore } from './things.js';

const DAY = 864e5, KEPT_FOR = 30 * DAY, MARK = 'maya.step.window', LEFT = 20000;

// notes, quill: what createNotes and createQuill gave. together(): the sync of the conversation. settings: { get, set }.
export async function createInStep({ notes, quill, together, settings, toast, redraw }) {
  const { use: db } = openStore('maya-step', database => { for (const store of ['lanes', 'state']) database.createObjectStore(store); database.createObjectStore('kept', { keyPath: 'id' }); });
  const at = (store, key) => db(store, 'readonly', s => s.get(key));
  const wants = { s: (await settings.get('stepNotes')) !== false, q: !!(await settings.get('stepTexts')) };
  let soon = 0, lastRun = 0, others = false, hidden = 0;
  const said = x => {
    const name = `“${String(x.title || 'Untitled').slice(0, 40)}”`, place = x.by === 'iPhone' ? 'this iPhone' : 'your computer';
    return { new: `${name} came from your computer.`, gone: `${name} was removed on your computer, so here too.`, stays: `${name} was removed on one device and changed on the other, so it stays.`, both: `${name} was changed on both devices. Both versions are kept. The other one is “${x.copy}”.`, big: `${name} is too big to travel (more than 4 MB). It stays on ${place}.`, full: `There is no room left for ${name} in the shared copy. It stays on ${place}.` }[x.what] || '';
  };
  const step = createStep({
    by: 'iPhone', kinds: { s: notes.step, q: quill.step }, on: kind => wants[kind],
    open: () => at('state', 'state'), mine: () => alone || mark()?.id === me, save: text => db('state', 'readwrite', s => s.put(text, 'state')),
    shelf: { get: n => at('lanes', n), put: (n, lane) => db('lanes', 'readwrite', s => lane ? s.put(lane, n) : s.delete(n)), clear: () => db('lanes', 'readwrite', s => s.clear()) },
    changed: () => redraw(), tell: x => { if (/both|big|full/.test(x.what)) toast(said({ ...x, by: /big|full/.test(x.what) ? 'iPhone' : x.by })); }
  });
  // Two windows with the same storage must not both do this. The one that does it leaves a mark every few seconds, as long as it can be
  // seen; when the mark is old, or the user presses something in another one, that one takes over and starts from what is stored. (A lock would stay with a window that iOS has put to sleep.)
  let alone = false; const me = crypto.randomUUID(), sign = () => { try { localStorage.setItem(MARK, JSON.stringify({ id: me, at: Date.now() })); } catch { alone = true; } }, mark = () => { try { return JSON.parse(localStorage.getItem(MARK)); } catch { return null; } };
  const claim = () => { if (mark()?.id !== me) step.stop(); sign(); others = false; };
  async function own() {
    if (alone) return true;
    const m = mark(), now = Date.now(), had = m?.id === me;
    if (m && !had && now - m.at < LEFT && m.at < now + 1000) { if (!others) { others = true; redraw(); } step.stop(); return false; }
    if (!had) step.stop();
    sign(); if (!had && !alone) { await new Promise(done => setTimeout(done, 60)); if (mark()?.id !== me) return false; }
    if (others) { others = false; redraw(); } return true;
  }
  async function run() {
    clearTimeout(soon); soon = 0; if (!await own()) return;
    const { on, code, last } = together().state(); lastRun = Date.now(); step.follow(on ? code : '', last);
    document.body.dataset.step = 'busy'; await step.cycle(); delete document.body.dataset.step; // for the tests
  }
  await step.ready(); // what the panel shows is the list as it was stored. Nothing runs by itself before this: when it fails, all of this is made anew (main.js)
  for (const k of await db('kept', 'readonly', s => s.getAll())) if (Date.now() - k.when > KEPT_FOR) db('kept', 'readwrite', s => s.delete(k.id));
  addEventListener('pagehide', () => { if (mark()?.id === me) localStorage.removeItem(MARK); });
  setInterval(() => { if (document.hidden) return; if (Date.now() - lastRun > 25000) run(); else own(); }, 5000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { hidden = Date.now(); if (soon) run(); } else { quill.lookAgain(); if (Date.now() - hidden > 1000) step.wake(); run(); } });
  return {
    run() { claim(); return run(); }, wants, log: () => step.log().map(x => ({ at: x.at, text: said(x) })).filter(x => x.text), state: step.state, count: step.count, held: step.held, elsewhere: () => others,
    wrote(now) { claim(); if (now) return run(); clearTimeout(soon); soon = setTimeout(run, 2500); },
    removed: id => step.removed('s', id),
    async want(kind, yes) { wants[kind] = yes; await settings.set(kind === 's' ? 'stepNotes' : 'stepTexts', yes); quill.lookAgain(); claim(); return run(); },
    isOut: id => !!step.of('q', id)?.out, leaveOut(id, yes) { step.leaveOut('q', id, yes); quill.lookAgain(); this.wrote(); },
    erase: () => new Promise(done => { claim(); if (step.state().on) step.erase(done); else done(true); }), reset: async () => { claim(); await step.reset(); await db('kept', 'readwrite', s => s.clear()); },
    // The version of a text that another device's took the place of, for 30 days.
    keepAside: (text, why) => db('kept', 'readwrite', s => s.put({ ...text, id: crypto.randomUUID(), why, when: Date.now() })),
    aside: async () => (await db('kept', 'readonly', s => s.getAll())).sort((a, b) => b.when - a.when), async bringBack(k) { await quill.putBack({ title: k.title, html: k.html, snippet: k.snippet, created: k.created }); await db('kept', 'readwrite', s => s.delete(k.id)); }
  };
}
