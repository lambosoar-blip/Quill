// What MahAi keeps on this device: a few named values in the browser's own database. They are read once and then kept at hand.
const DB = 'mahai', SHELF = 'kept';
let opening, ended = false;
const open = () => opening ||= new Promise((good, bad) => {
  const ask = indexedDB.open(DB, 1);
  ask.onupgradeneeded = () => ask.result.createObjectStore(SHELF);
  ask.onsuccess = () => { ask.result.onversionchange = () => { ask.result.close(); opening = null; }; good(ask.result); }; // makes way when the data is to be removed
  ask.onerror = () => { opening = null; bad(ask.error); };
});
const act = async (mode, what) => {
  if (ended) return new Promise(() => {});
  const db = await open();
  return new Promise((good, bad) => {
    const deal = db.transaction(SHELF, mode), ask = what(deal.objectStore(SHELF));
    deal.oncomplete = () => good(ask.result);
    deal.onerror = deal.onabort = () => bad(deal.error);
  });
};
export const peek = name => act('readonly', shelf => shelf.get(name)); // straight from the database
export const put = (name, value) => act('readwrite', shelf => shelf.put(value, name));
export const drop = name => act('readwrite', shelf => shelf.delete(name));
export async function wipe() { // everything, for good; nothing is written afterwards
  await act('readwrite', shelf => shelf.clear());
  ended = true; (await open()).close(); indexedDB.deleteDatabase(DB);
}


// What opens other doors is locked before it is written down: the keys, the plugins' connections and the sync code.
// On the PC Windows does it (vault.rs); elsewhere a key that the browser never hands out, so a copy of the database is no use alone.
const LOCKED = ['settings', 'plugins', 'sync', 'pass'], LOCK = 'lock';
const words = new TextEncoder(), pc = globalThis.__TAURI_INTERNALS__;
let lockKey;
const myKey = make => lockKey ||= peek(LOCK).then(async k => k || (make ? (k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']), await put(LOCK, k), k) : null)).catch(error => { lockKey = null; throw error; });
async function shut(value) {
  const said = JSON.stringify(value);
  if (pc) return { locked: await pc.invoke('seal', { text: said }) };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { locked: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await myKey(true), words.encode(said))), iv };
}
async function unlocked(v) {
  if (!v?.locked) return v;
  return JSON.parse(pc ? await pc.invoke('unseal', { sealed: v.locked }) : new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: v.iv }, await myKey(false), v.locked)));
}
export const kept = async name => unlocked(await peek(name)); // one value, for the service worker

export async function openStore(names, trouble) {
  const have = {}, last = new Map();
  const write = (name, value) => { // one after the other, so that an older value never lands on a newer one
    const copy = structuredClone(value), go = async () => put(name, LOCKED.includes(name) && copy != null ? await shut(copy).catch(error => { console.warn('not locked:', error); return copy; }) : copy);
    const turn = (last.get(name) || Promise.resolve()).then(go);
    last.set(name, turn.catch(() => {}));
    return turn.catch(trouble);
  };
  await Promise.all(names.map(async name => {
    const raw = await peek(name);
    try { have[name] = await unlocked(raw); } catch (error) { console.error(`${name} could not be unlocked`, error); } // from another PC or user: she asks again
    if (LOCKED.includes(name) && raw != null && !raw.locked) await write(name, raw); // from before this existed
  }));
  return { get: name => have[name], set(name, value) { have[name] = value; return write(name, value); } };
}
