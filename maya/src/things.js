// Notes, and what was attached to the conversation. They have a database of their own: the conversation's keeps its number, so a
// Maya from before this existed, or one that is still open in another tab, can always open hers.
const NAME = 'maya-things';

export function openThings() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => { for (const store of ['notes', 'files']) request.result.createObjectStore(store, { keyPath: 'id' }); };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      const run = (store, mode, act) => new Promise((done, fail) => {
        const tx = database.transaction(store, mode), asked = act(tx.objectStore(store));
        tx.oncomplete = () => done(asked?.result);
        tx.onerror = tx.onabort = () => fail(tx.error || new Error('The storage refused.'));
      });
      resolve({
        all: store => run(store, 'readonly', s => s.getAll()), keys: store => run(store, 'readonly', s => s.getAllKeys()), get: (store, id) => run(store, 'readonly', s => s.get(id)),
        put: (store, value) => run(store, 'readwrite', s => s.put(value)), delete: (store, id) => run(store, 'readwrite', s => s.delete(id)), clear: store => run(store, 'readwrite', s => s.clear())
      });
    };
  });
}

export function toBase64(bytes) {
  const all = new Uint8Array(bytes); let text = '';
  for (let i = 0; i < all.length; i += 32768) text += String.fromCharCode(...all.subarray(i, i + 32768));
  return btoa(text);
}
export const fromBase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer;
