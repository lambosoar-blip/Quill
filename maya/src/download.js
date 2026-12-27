// Model files, fetched in small pieces. The library asks for each file whole, and the biggest is 254 MB: when the
// connection went quiet, it waited for ever, and when the page closed, all of that file was lost. Here each piece is
// kept in this browser's file storage as it arrives, a silent connection is dropped and tried again, and the
// library still gets one whole file.
const PIECE = 16 * 1024 * 1024;
const SILENCE = 25000;
const TRIES = 6;
const FOLDER = 'maya-pieces';

const wait = ms => new Promise(done => setTimeout(done, ms));
// iOS cuts connections while the app is out of sight, so there is no use in trying until it is back.
const inSight = () => new Promise(done => {
  if (!document.hidden) { done(); return; }
  const look = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', look); done(); } };
  document.addEventListener('visibilitychange', look);
});
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create: true });
async function pieceName(url, start) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url)));
  return `${[...digest.slice(0, 12)].map(byte => byte.toString(16).padStart(2, '0')).join('')}-${start}`;
}
async function readPiece(name, size) {
  try {
    const file = await (await (await folder()).getFileHandle(name)).getFile();
    return file.size === size ? new Uint8Array(await file.arrayBuffer()) : null;
  } catch { return null; }
}
async function keepPiece(name, bytes) {
  // Without room for the piece the download can still finish; it only cannot be picked up again later.
  try {
    const writer = await (await (await folder()).getFileHandle(name, { create: true })).createWritable();
    await writer.write(bytes);
    await writer.close();
  } catch (error) { console.warn('A piece was not kept:', error); }
}
async function dropPieces(names) {
  try { const place = await folder(); for (const name of names) await place.removeEntry(name).catch(() => {}); } catch {}
}
/* Once a model is ready, nothing half-done is needed any more. */
export async function clearPieces() {
  try { await (await navigator.storage.getDirectory()).removeEntry(FOLDER, { recursive: true }); } catch {}
}

class Refused extends Error {}

// One request for bytes [start, end]. Gives up when nothing has arrived for a while.
async function ask(get, url, start, end, arrived) {
  const control = new AbortController();
  let timer;
  const listen = () => { clearTimeout(timer); timer = setTimeout(() => control.abort(), SILENCE); };
  listen();
  try {
    const response = await get(url, { headers: { Range: `bytes=${start}-${end}` }, signal: control.signal });
    if (response.status >= 400 && response.status < 500 && ![408, 416, 429].includes(response.status)) throw new Refused(`The model’s file could not be found (${response.status}).`);
    if (response.status !== 206) { control.abort(); throw new Error(`Answer ${response.status}`); }
    const total = Number(response.headers.get('content-range')?.split('/')[1]);
    const bytes = new Uint8Array(Number.isFinite(total) ? Math.min(end + 1, total) - start : end + 1 - start);
    let filled = 0;
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      listen();
      bytes.set(value, filled);
      filled += value.length;
      arrived(value.length);
    }
    if (filled !== bytes.length) throw new Error('The connection ended early');
    return { bytes, total };
  } finally { clearTimeout(timer); }
}
async function persist(get, url, start, end, tell) {
  for (let attempt = 1; ; attempt++) {
    await inSight();
    let counted = 0;
    try { return await ask(get, url, start, end, count => { counted += count; tell.arrived(count); }); }
    catch (error) {
      tell.arrived(-counted);
      if (error instanceof Refused) throw error;
      // Being out of sight is not the connection's fault.
      if (document.hidden) attempt = 0;
      if (attempt >= TRIES) throw new Error('The connection kept dropping. What has arrived is kept, so try again to go on from there.');
      tell.quiet();
      await wait(Math.min(1000 * 2 ** attempt, 15000));
    }
  }
}

/* The whole file as one answer, made of pieces: those kept from last time, and the rest from the network. */
export async function fetchInPieces(get, url, tell) {
  const { total } = await persist(get, url, 0, 0, tell);
  if (!Number.isFinite(total)) return get(url);
  const names = [];
  let start = 0;
  const body = new ReadableStream({
    async pull(controller) {
      try {
        if (start >= total) { controller.close(); await dropPieces(names); return; }
        const end = Math.min(start + PIECE, total) - 1;
        const name = await pieceName(url, start);
        let bytes = await readPiece(name, end + 1 - start);
        if (!bytes) {
          ({ bytes } = await persist(get, url, start, end, tell));
          await keepPiece(name, bytes);
        }
        names.push(name);
        start = end + 1;
        controller.enqueue(bytes);
      } catch (error) { controller.error(error); }
    }
  }, { highWaterMark: 0 });
  return new Response(body, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(total) } });
}

/* Keeps the screen on, because iOS stops a download when it locks. Returns a function that lets it sleep again. */
export function stayAwake() {
  let lock = null, over = false;
  const hold = async () => {
    if (over || document.hidden) return;
    try { const got = await navigator.wakeLock?.request('screen'); if (over) got?.release(); else lock = got; } catch {}
  };
  hold();
  document.addEventListener('visibilitychange', hold);
  return () => { over = true; document.removeEventListener('visibilitychange', hold); lock?.release().catch(() => {}); };
}
