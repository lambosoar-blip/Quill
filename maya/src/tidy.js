// Until version 15 Maya could run models on the phone itself. What they left behind can fill gigabytes, so it is removed once.
const MAYAS_OWN = /Sandoche\/Llama-3\.2-1B-Instruct-abliterated|Akatukisatuki\/Qwen2\.5-1\.5B-abliterated|RaiseRuntimeError\/Huihui-Qwen3\.5-2B-abliterated/;
const STORE = 'tvmjs-opfs-store', DONE = 'maya.tidied';

// Elena, Hush and Lab keep their models in the same place when they are used in the same browser.
async function alone() {
  if (!indexedDB.databases) return false;
  const others = [...(await indexedDB.databases()).map(d => d.name), ...await caches.keys()];
  return others.every(name => /^(maya-|webllm\/)/.test(name));
}
async function dropOwn(folder) {
  const entries = [];
  for await (const entry of folder.entries()) entries.push(entry);
  for (const [name, handle] of entries) {
    if (handle.kind === 'directory') await dropOwn(handle);
    else if (name.endsWith('.record.json') && MAYAS_OWN.test(await (await handle.getFile()).text())) {
      await folder.removeEntry(name.replace(/record\.json$/, 'bin')).catch(() => {});
      await folder.removeEntry(name);
    }
  }
}
export async function tidy() {
  try {
    if (localStorage.getItem(DONE)) return;
    for (const name of ['starting', 'trouble', 'light']) localStorage.removeItem(`maya.${name}`);
    const all = await alone(), root = await navigator.storage?.getDirectory?.();
    if (root) {
      await root.removeEntry('maya-pieces', { recursive: true }).catch(() => {});
      if (all) await root.removeEntry(STORE, { recursive: true }).catch(() => {});
      else { const store = await root.getDirectoryHandle(STORE).catch(() => null); if (store) await dropOwn(store); }
    }
    for (const name of (await caches.keys()).filter(n => n.startsWith('webllm/'))) {
      if (all) { await caches.delete(name); continue; }
      const cache = await caches.open(name);
      for (const request of await cache.keys()) if (MAYAS_OWN.test(request.url)) await cache.delete(request);
    }
    localStorage.setItem(DONE, '1');
  } catch (error) { console.warn('Tidying:', error); }
}
