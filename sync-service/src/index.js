// Maya's sync service: a locker for records that only the user's own devices can open.
// Everything arrives encrypted (see maya/src/sync.js). This service sees a locker number, record numbers without
// meaning, sizes and times. There are no accounts, no names and no logs of what is kept.
const MOST_PUT = 100, MOST_BLOB = 140000, MOST_BODY = 4e6, PAGE = 400;
const MOST_RECORDS = 60000, MOST_BYTES = 60e6, NEW_PER_DAY = 10, FORGET_AFTER = 400; // days without a visit
const DAY = 864e5;
const HEADERS = {
  'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '86400',
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'
};
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, 'Content-Type': 'application/json' } });
const hex = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');

let ready;
const prepare = db => ready ||= db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, auth TEXT NOT NULL, seq INTEGER NOT NULL, records INTEGER NOT NULL, bytes INTEGER NOT NULL, seen INTEGER NOT NULL) WITHOUT ROWID'),
  db.prepare('CREATE TABLE IF NOT EXISTS records (room TEXT NOT NULL, id TEXT NOT NULL, seq INTEGER NOT NULL, device TEXT NOT NULL, blob TEXT NOT NULL, PRIMARY KEY (room, id)) WITHOUT ROWID'),
  db.prepare('CREATE INDEX IF NOT EXISTS news ON records (room, seq)'),
  db.prepare('CREATE TABLE IF NOT EXISTS made (who TEXT PRIMARY KEY, day INTEGER NOT NULL, n INTEGER NOT NULL) WITHOUT ROWID')
]).catch(error => { ready = null; throw error; });

async function open(db, request, body) {
  const auth = await hex((request.headers.get('Authorization') || '').replace(/^Bearer /, ''));
  const today = Math.floor(Date.now() / DAY);
  const room = await db.prepare('SELECT * FROM rooms WHERE id = ?').bind(body.room).first();
  if (room) {
    if (room.auth !== auth) return { refused: reply(403, { error: 'code' }) };
    if (room.seen !== today) await db.prepare('UPDATE rooms SET seen = ? WHERE id = ?').bind(today, body.room).run();
    return { room };
  }
  if (!body.create) return { refused: reply(404, { error: 'none' }) };
  // A new locker. The address is kept only as a scrambled number, for one day, to stop someone filling the service.
  const who = await hex(`${today} ${request.headers.get('CF-Connecting-IP')}`);
  const made = await db.prepare('INSERT INTO made VALUES (?, ?, 1) ON CONFLICT (who) DO UPDATE SET n = n + 1 RETURNING n').bind(who, today).first();
  if (made.n > NEW_PER_DAY) return { refused: reply(429, { error: 'many' }) };
  await db.prepare('INSERT INTO rooms VALUES (?, ?, 0, 0, 0, ?)').bind(body.room, auth, today).run();
  return { room: { id: body.room, seq: 0, records: 0, bytes: 0 } };
}

async function sync(db, room, body) {
  const put = body.put || [], since = Number.isInteger(body.since) ? body.since : 0;
  if (!Array.isArray(put) || put.length > MOST_PUT || put.some(r => !r || !/^[0-9a-f]{32}$/.test(r.id) || typeof r.blob !== 'string' || !r.blob || r.blob.length > MOST_BLOB)) return reply(400, { error: 'form' });
  if (put.length) {
    const size = put.reduce((sum, r) => sum + r.blob.length, 0);
    let { records, bytes } = room;
    if (records + put.length > MOST_RECORDS || bytes + size > MOST_BYTES) { // the running count is too high after changes, so count again
      ({ records, bytes } = await db.prepare('SELECT COUNT(*) AS records, COALESCE(SUM(LENGTH(blob)), 0) AS bytes FROM records WHERE room = ?').bind(room.id).first());
      if (records + put.length > MOST_RECORDS || bytes + size > MOST_BYTES) return reply(413, { error: 'full' });
      await db.prepare('UPDATE rooms SET records = ?, bytes = ? WHERE id = ?').bind(records, bytes, room.id).run();
    }
    // One transaction, so that a reader never sees a later number before an earlier one.
    await db.batch([
      db.prepare('UPDATE rooms SET seq = seq + 1, records = records + ?, bytes = bytes + ? WHERE id = ?').bind(put.length, size, room.id),
      ...put.map(r => db.prepare('INSERT INTO records SELECT ?1, ?2, seq, ?3, ?4 FROM rooms WHERE id = ?1 ON CONFLICT (room, id) DO UPDATE SET seq = excluded.seq, device = excluded.device, blob = excluded.blob').bind(room.id, r.id, body.device, r.blob))
    ]);
  }
  const { results } = await db.prepare('SELECT id, seq, device, blob FROM records WHERE room = ? AND seq > ? ORDER BY seq LIMIT ?').bind(room.id, since, PAGE).all();
  let items = results, more = false, last = results.length ? results.at(-1).seq : since;
  if (results.length === PAGE) { // never stop in the middle of one number
    more = true; items = results.filter(r => r.seq < last); last = items.at(-1).seq;
  }
  return reply(200, { seq: last, more, items: items.filter(r => r.device !== body.device).map(({ id, blob }) => ({ id, blob })) });
}

export default {
  async fetch(request, { DB: db }) {
    const { pathname } = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
    if (request.method === 'GET' && pathname === '/') return new Response('Maya’s sync service is running.', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    if (request.method !== 'POST' || !['/sync', '/erase'].includes(pathname)) return reply(404, { error: 'path' });
    if (+request.headers.get('Content-Length') > MOST_BODY) return reply(413, { error: 'big' });
    let body;
    try { const text = await request.text(); if (text.length > MOST_BODY) return reply(413, { error: 'big' }); body = JSON.parse(text); } catch { return reply(400, { error: 'form' }); }
    if (!body || !/^[0-9a-f]{32}$/.test(body.room) || !/^[0-9a-f]{16}$/.test(body.device)) return reply(400, { error: 'form' });
    await prepare(db);
    const { room, refused } = await open(db, request, pathname === '/erase' ? { ...body, create: false } : body);
    if (refused) return refused;
    if (pathname === '/erase') {
      await db.batch([db.prepare('DELETE FROM records WHERE room = ?').bind(room.id), db.prepare('DELETE FROM rooms WHERE id = ?').bind(room.id)]);
      return reply(200, { erased: true });
    }
    return sync(db, room, body);
  },
  // Once a week: lockers that nobody has opened for over a year, and yesterday's counts, are thrown away.
  async scheduled(event, { DB: db }) {
    await prepare(db);
    const today = Math.floor(Date.now() / DAY), old = today - FORGET_AFTER;
    await db.batch([
      db.prepare('DELETE FROM records WHERE room IN (SELECT id FROM rooms WHERE seen < ?)').bind(old),
      db.prepare('DELETE FROM rooms WHERE seen < ?').bind(old), db.prepare('DELETE FROM made WHERE day < ?').bind(today)
    ]);
  }
};
