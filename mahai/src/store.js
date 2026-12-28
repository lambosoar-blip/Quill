// What MahAi keeps on this device: a few named values in the browser's own database. They are read once and then kept at hand.
const DB = 'mahai', SHELF = 'kept';
let opening;
const open = () => opening ||= new Promise((good, bad) => {
  const ask = indexedDB.open(DB, 1);
  ask.onupgradeneeded = () => ask.result.createObjectStore(SHELF);
  ask.onsuccess = () => good(ask.result);
  ask.onerror = () => { opening = null; bad(ask.error); };
});
const act = async (mode, what) => {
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

export async function openStore(names, trouble) {
  const kept = {};
  await Promise.all(names.map(async name => { kept[name] = await peek(name); }));
  return {
    get: name => kept[name],
    set(name, value) { kept[name] = value; return act('readwrite', shelf => shelf.put(structuredClone(value), name)).catch(trouble); }
  };
}
