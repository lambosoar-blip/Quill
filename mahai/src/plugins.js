// Plugins on the PC. They come only from MahAi's own address, where list.json says what each one is called, may use and may ask.
// A plugin runs in a closed room (a worker without her data and without a connection). Every request it wants to make passes through here,
// goes only to the address the user entered (or the one `home` list.json fixes for a service that has the same for everybody), and only if
// list.json names it as reading: `path` and, for a question with a body, what must be in it; `get: true` is for looking without a body. Files and changes always wait for the user's yes.
import { clip, trim } from './words.js';

const HOME = 'https://quill.lambosoar.workers.dev/plugins/', LEVEL = 2; // LEVEL: what this MahAi can do for a plugin
const PATIENCE = 170000;

// What runs first in the room: everything that leads out of it is taken away.
const ROOM = `(() => {
  const tell = postMessage.bind(self), waiting = new Map(); let n = 0;
  for (const name of ['indexedDB', 'caches', 'fetch', 'fetchLater', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource', 'importScripts', 'BroadcastChannel', 'Worker', 'SharedWorker', 'RTCPeerConnection', 'navigator', 'postMessage', 'cookieStore'])
    { for (let o = self; o; o = Object.getPrototypeOf(o)) { try { delete o[name]; } catch { /* stays, but is covered below */ } } try { Object.defineProperty(self, name, { value: undefined, configurable: false, writable: false }); } catch { /* gone already */ } }
  self.post = (path, headers, body) => new Promise((good, bad) => { const id = ++n; waiting.set(id, [good, bad]); tell({ ask: id, path, headers, body }); });
  self.look = (path, headers) => self.post(path, headers, null);
  self.onmessage = async ({ data: d }) => {
    if (d.answer) { const w = waiting.get(d.answer); waiting.delete(d.answer); return d.error ? w[1](new Error(d.error)) : w[0](d.value); }
    try { tell({ done: d.run, value: await (d.name === 'check' ? self.plugin.check(d.settings) : self.plugin.use(d.name, d.args, d.settings)) }); } catch (error) { tell({ done: d.run, error: error.message || 'It did not work.' }); }
  };
})();\n`;

const at = (body, path) => path.split('.').reduce((o, k) => o?.[k], body);
export const reads = (rules, path, body) => rules.some(r => !!r.get === (body === null) && new RegExp(`^(?:${r.path})$`).test(path) && Object.entries(r.body || {}).every(([k, v]) => { const x = at(body, k); return typeof x === 'string' && new RegExp(`^(?:${v})$`).test(x); }));
export function addressOf(words) { // what people paste is often the whole link of the page they are on
  words = trim(words); if (!words) return null;
  try { const u = new URL(/^https?:\/\//i.test(words) ? words : `https://${words}`); return /^https?:$/.test(u.protocol) && !u.username ? u : null; } catch { return null; }
}
const seal = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');

export function createPlugins({ invoke, store, changed }) {
  let mine = store.get('plugins') || [], list = [], problem = '', looked = 0;
  const rooms = new Map(), save = () => { store.set('plugins', mine); changed(); }, have = id => mine.find(p => p.id === id);
  const get = async name => { const r = await fetch(HOME + name, { cache: 'no-store' }); if (!r.ok) throw new Error(String(r.status)); return r.text(); };

  async function look() { // which plugins there are
    looked = Date.now();
    try { list = JSON.parse(await get('list.json')).plugins; problem = ''; } catch { problem = 'The list of plugins could not be fetched. Look again when you are connected.'; }
    changed();
  }
  async function fetched(id) {
    const about = list.find(p => p.id === id);
    if (!about) throw new Error('This plugin is no longer offered.');
    if (about.level > LEVEL) throw new Error('This plugin needs a newer MahAi.');
    let code; try { code = await get(about.file); } catch { throw new Error('The plugin could not be fetched. Try again when you are connected.'); }
    if (await seal(code) !== about.seal) throw new Error('The plugin did not arrive as it was made, so it was not added. Try again in a few minutes.');
    return { ...about, code };
  }

  function close(id, why = 'The plugin was switched off.') { const r = rooms.get(id); if (!r) return; rooms.delete(id); r.worker.terminate(); URL.revokeObjectURL(r.url); for (const w of r.runs.values()) w.bad(new Error(why)); }
  function room(p) {
    if (rooms.has(p.id)) return rooms.get(p.id);
    const url = URL.createObjectURL(new Blob([ROOM, p.code], { type: 'text/javascript' })), worker = new Worker(url), r = { url, worker, runs: new Map(), n: 0 };
    worker.onerror = e => { e.preventDefault?.(); close(p.id, 'The plugin stopped unexpectedly.'); };
    worker.onmessage = async ({ data: d }) => {
      if (d.done) { const w = r.runs.get(d.done); r.runs.delete(d.done); return d.error ? w?.bad(new Error(d.error)) : w?.good(d.value); }
      if (d.ask) { try { worker.postMessage({ answer: d.ask, value: await out(p, r, d) }); } catch (error) { worker.postMessage({ answer: d.ask, error: typeof error === 'string' ? error : error.message }); } }
    };
    rooms.set(p.id, r); return r;
  }
  async function out(p, r, { path, headers, body }) { // the one door
    path = String(path); body ??= null; const [road, asks = '', more] = path.split('?');
    if (!/^\/[\w./-]*$/.test(road) || road.includes('..') || road.startsWith('//') || more !== undefined || (asks && body !== null) || !/^[\w.~%&=,:+()$*-]*$/.test(asks) || !reads(p.reads, road, body)) throw new Error('MahAi stopped a request that is not on the list of reading requests.');
    const a = await invoke('web_post', { url: r.base + path, headers: { ...headers, 'Content-Type': 'application/json' }, body: body === null ? null : JSON.stringify(body) });
    if (a.status >= 300 && a.status < 400) { let to = ''; try { to = new URL(a.to, r.base).origin; } catch { /* no address */ } throw new Error(to && to !== r.base ? `The server sends visitors on to ${to}. If you know that address, enter it instead.` : 'The server sent the request elsewhere. Check the address.'); }
    return { status: a.status, text: a.text };
  }
  function run(p, name, args, settings) {
    const u = addressOf(p.home || settings.address);
    if (!u) return Promise.reject(new Error('The address is missing.'));
    const r = room(p), id = ++r.n; r.base = u.origin;
    return new Promise((good, bad) => {
      const alarm = setTimeout(() => close(p.id, 'It took too long.'), PATIENCE), over = f => x => { clearTimeout(alarm); f(x); };
      r.runs.set(id, { good: over(good), bad: over(bad) });
      r.worker.postMessage({ run: id, name, args, settings: { ...settings, base: u.origin, host: u.hostname } });
    });
  }
  const working = () => mine.filter(p => p.on && p.who), owner = tool => working().find(p => p.tools.some(t => t.name === tool));
  if (mine.length) look();

  return {
    state: () => ({ problem, looked, mine: mine.map(({ code, settings, ...p }) => ({ ...p, filled: Object.fromEntries(p.fields.map(f => [f.id, f.secret ? !!settings[f.id] : settings[f.id] || ''])), newer: list.find(x => x.id === p.id && x.version > p.version)?.version || 0 })), others: list.filter(p => !have(p.id)) }),
    look, owner: tool => owner(tool)?.name || '',
    tools: () => working().flatMap(p => p.tools),
    rules: () => working().map(p => `\n${p.rules}`).join(''), can: () => working().map(p => `. ${p.can}`).join(''),
    async add(id) { try { const p = await fetched(id); if (!have(id)) { mine.push({ ...p, on: true, settings: {}, who: '' }); save(); } return ''; } catch (error) { return error.message; } },
    async update(id) { try { const p = await fetched(id), old = have(id); close(id); Object.assign(old, p); save(); return ''; } catch (error) { return error.message; } },
    turn(id, on) { have(id).on = on; if (!on) close(id); save(); },
    remove(id) { close(id); mine = mine.filter(p => p.id !== id); save(); },
    async connect(id, asked) { // '' when the plugin gets an answer with these settings
      const p = have(id), settings = {};
      for (const f of p.fields) { const v = trim(asked[f.id]); settings[f.id] = v || (f.secret ? p.settings[f.id] || '' : ''); if (!settings[f.id] && f.needed) return `Fill in \u201c${f.label}\u201d.`; }
      const u = addressOf(p.home || settings.address); if (!u) return 'This address could not be read. Copy it from the browser while you are signed in.';
      if (p.who && !p.home && addressOf(p.settings.address)?.origin !== u.origin && !trim(asked.key)) return 'Enter the key again: the saved one belongs to the other address.';
      settings.address = u.origin;
      try { const r = await run(p, 'check', {}, settings); p.settings = { ...settings, found: r.found }; p.who = clip(r.who, 160); save(); return ''; } catch (error) { return error.message; }
    },
    async use(tool, args, extra) { // gives the words for MahAi; files become a card with a button
      const p = owner(tool), r = await run(p, tool, args, p.settings);
      if (typeof r === 'string') return r;
      if (r.files?.length) extra.plans.push({ id: `p${extra.plans.length}`, what: 'keep', plugin: p.name, yes: r.files.length === 1 ? 'Save the file' : `Save the ${r.files.length} files`, args: { files: r.files.slice(0, 6).map(f => ({ name: clip(f.name, 120), text: String(f.text).slice(0, 4e6) })) }, title: clip(trim(r.title), 120), lines: (r.lines || []).slice(0, 200).map(l => clip(l, 600)), state: '' });
      return String(r.text);
    },
    async keep(p) { const r = await invoke('keep_files', { files: p.args.files }); return { said: `Saved in ${r.folder}: ${r.names.join(', ')}.` }; }
  };
}
