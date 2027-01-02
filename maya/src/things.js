// Notes, and what was attached to the conversation. They have a database of their own: the conversation's keeps its number, so a
// Maya from before this existed, or one that is still open in another tab, can always open hers.
const NAME = 'maya-things';

// A store that outlives the phone's sleep: iOS can cut the connection to the storage, or never answer, while the page is put aside.
// Then it is opened again, once for each question. `use(store, mode, act)` gives what the request in `act` gave.
export function openStore(name, upgrade, patience = 12000) {
  let base = null;
  const timely = (what, promise) => { let t; return Promise.race([promise, new Promise((_, no) => { t = setTimeout(() => no(new Error(`The storage did not answer (${what}).`)), patience); })]).finally(() => clearTimeout(t)); };
  const open = () => base ||= timely('open', new Promise((done, fail) => {
    const request = indexedDB.open(name, 1); request.onupgradeneeded = () => upgrade(request.result); request.onerror = () => fail(request.error);
    request.onsuccess = () => { const database = request.result; database.onversionchange = () => { database.close(); base = null; }; database.onclose = () => { base = null; }; done(database); };
  })).catch(error => { base = null; throw error; });
  const once = async (store, mode, act) => {
    const database = await open();
    return timely(store, new Promise((done, fail) => { const tx = database.transaction(store, mode), asked = act(tx.objectStore(store)); tx.oncomplete = () => done(asked?.result); tx.onerror = tx.onabort = () => fail(tx.error || new Error('The storage refused.')); }));
  };
  return { open, use: async (store, mode, act) => {
    try { return await once(store, mode, act); } catch (error) {
      if (error?.name === 'QuotaExceededError') throw error;
      const was = base; base = null; was?.then(d => d.close()).catch(() => {}); return once(store, mode, act);
    }
  } };
}

export function openThings() {
  const { open, use } = openStore(NAME, database => { for (const store of ['notes', 'files']) database.createObjectStore(store, { keyPath: 'id' }); }, 30000); // photos take longer
  return open().then(() => ({
    all: store => use(store, 'readonly', s => s.getAll()), keys: store => use(store, 'readonly', s => s.getAllKeys()), get: (store, id) => use(store, 'readonly', s => s.get(id)),
    put: (store, value) => use(store, 'readwrite', s => s.put(value)), delete: (store, id) => use(store, 'readwrite', s => s.delete(id)), clear: store => use(store, 'readwrite', s => s.clear())
  }));
}

export function toBase64(bytes) {
  const all = new Uint8Array(bytes); let text = '';
  for (let i = 0; i < all.length; i += 32768) text += String.fromCharCode(...all.subarray(i, i + 32768));
  return btoa(text);
}
export const fromBase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer;
