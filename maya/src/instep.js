// Notes and Quill's texts in step with Maya OS, on the iPhone: where it is stored, when it runs, and what the sync panel shows.
// What it does is decided in step.js. It goes with the sync of the conversation, in a locker of its own, so that an older Maya on
// another device is not disturbed by it.
import { createStep } from './together.js';

const DAY = 864e5, KEPT_FOR = 30 * DAY;
function openIt() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('maya-step', 1);
    request.onupgradeneeded = () => { for (const store of ['lanes', 'state']) request.result.createObjectStore(store); request.result.createObjectStore('kept', { keyPath: 'id' }); };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result; database.onversionchange = () => database.close();
      resolve((store, mode, act) => new Promise((done, fail) => {
        const tx = database.transaction(store, mode), asked = act(tx.objectStore(store));
        tx.oncomplete = () => done(asked?.result); tx.onerror = tx.onabort = () => fail(tx.error || new Error('The storage refused.'));
      }));
    };
  });
}

// notes, quill: what createNotes and createQuill gave. together(): the sync of the conversation. settings: { get, set }.
export async function createInStep({ notes, quill, together, settings, toast, redraw }) {
  const db = await openIt(), at = (store, key) => db(store, 'readonly', s => s.get(key));
  const wants = { s: (await settings.get('stepNotes')) !== false, q: !!(await settings.get('stepTexts')) };
  let first = (await at('state', 'state')) || '', soon = 0, mine = !navigator.locks, asking = false, lastRun = 0;
  const said = x => {
    const name = `“${String(x.title || 'Untitled').slice(0, 40)}”`, place = x.by === 'iPhone' ? 'this iPhone' : 'your computer';
    return { new: `${name} came from your computer.`, gone: `${name} was removed on your computer, so here too.`, stays: `${name} was removed on one device and changed on the other, so it stays.`, both: `${name} was changed on both devices. Both versions are kept. The other one is “${x.copy}”.`, big: `${name} is too big to travel (more than 4 MB). It stays on ${place}.`, full: `There is no room left for ${name} in the shared copy. It stays on ${place}.` }[x.what] || '';
  };
  const step = createStep({
    by: 'iPhone', kinds: { s: notes.step, q: quill.step }, on: kind => wants[kind],
    load: () => first, save: text => db('state', 'readwrite', s => s.put(text, 'state')),
    shelf: { get: n => at('lanes', n), put: (n, lane) => db('lanes', 'readwrite', s => lane ? s.put(lane, n) : s.delete(n)), clear: () => db('lanes', 'readwrite', s => s.clear()) },
    changed: () => redraw(), tell: x => { if (/both|big|full/.test(x.what)) toast(said({ ...x, by: /big|full/.test(x.what) ? 'iPhone' : x.by })); }
  });
  first = '';
  // Two windows with the same storage must not both do this. The one that has the lock does it, for as long as it is open.
  const own = () => { if (mine || asking) return; asking = true; navigator.locks.request('maya-step', { ifAvailable: true }, lock => { asking = false; if (!lock) return; mine = true; return new Promise(() => {}); }); };
  own();
  async function run() {
    clearTimeout(soon); soon = 0; if (!mine) { own(); await new Promise(done => setTimeout(done, 60)); if (!mine) return; }
    const { on, code, last } = together().state(); lastRun = Date.now(); step.follow(on ? code : '', last);
    document.body.dataset.step = 'busy'; await step.cycle(); delete document.body.dataset.step; // for the tests
  }
  setInterval(() => { if (!document.hidden && Date.now() - lastRun > 25000) run(); }, 5000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (soon) run(); } else { quill.lookAgain(); run(); } });
  for (const k of await db('kept', 'readonly', s => s.getAll())) if (Date.now() - k.when > KEPT_FOR) db('kept', 'readwrite', s => s.delete(k.id));
  return {
    run, wants, log: () => step.log().map(x => ({ at: x.at, text: said(x) })).filter(x => x.text), state: step.state, count: step.count, held: step.held, elsewhere: () => !mine,
    wrote(now) { if (now) return run(); clearTimeout(soon); soon = setTimeout(run, 2500); },
    removed: id => step.removed('s', id),
    async want(kind, yes) { wants[kind] = yes; await settings.set(kind === 's' ? 'stepNotes' : 'stepTexts', yes); quill.lookAgain(); return run(); },
    isOut: id => !!step.of('q', id)?.out, leaveOut(id, yes) { step.leaveOut('q', id, yes); quill.lookAgain(); this.wrote(); },
    erase: () => new Promise(done => { if (step.state().on) step.erase(done); else done(true); }), reset: async () => { await step.reset(); await db('kept', 'readwrite', s => s.clear()); },
    // The version of a text that another device's took the place of, for 30 days.
    keepAside: (text, why) => db('kept', 'readwrite', s => s.put({ ...text, id: crypto.randomUUID(), why, when: Date.now() })),
    aside: async () => (await db('kept', 'readonly', s => s.getAll())).sort((a, b) => b.when - a.when), async bringBack(k) { await quill.putBack({ title: k.title, html: k.html, snippet: k.snippet, created: k.created }); await db('kept', 'readwrite', s => s.delete(k.id)); }
  };
}
