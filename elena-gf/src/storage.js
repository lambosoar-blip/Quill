const DB_NAME = 'elenagf-local-db';
const DB_VERSION = 2;

export function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('messages')) db.createObjectStore('messages', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('memories')) db.createObjectStore('memories', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    request.onsuccess = () => {
      const database = request.result;
      const requestFor = (store, mode, operation) => new Promise((res, rej) => {
        const tx = database.transaction(store, mode);
        const req = operation(tx.objectStore(store));
        tx.oncomplete = () => res(req?.result);
        tx.onerror = () => rej(tx.error);
        tx.onabort = () => rej(tx.error || new Error('Storage transaction aborted'));
      });
      resolve({
        getAll: store => requestFor(store, 'readonly', s => s.getAll()).then(items =>
          (items || []).sort((a,b) => (a.createdAt || 0) - (b.createdAt || 0))),
        put: (store, value) => requestFor(store, 'readwrite', s => s.put(value)),
        delete: (store, key) => requestFor(store, 'readwrite', s => s.delete(key)),
        clear: store => requestFor(store, 'readwrite', s => s.clear()),
        get: (store, key) => requestFor(store, 'readonly', s => s.get(key))
      });
    };
    request.onerror = () => reject(request.error);
  });
}
