// Maya's sync service: lockers for records that only the user's own devices can open.
// Everything arrives encrypted (see maya/src/sync.js). This service sees a locker number, record numbers without
// meaning, sizes and times. There are no accounts, no names and no logs of what is kept.
import { DurableObject } from 'cloudflare:workers';

const MOST_PUT = 100, MOST_BLOB = 140000, MOST_BODY = 4e6, PAGE = 400, PAGE_BYTES = 4e6;
const MOST_RECORDS = 60000, MOST_BYTES = 60e6, NEW_PER_DAY = 10, FORGET_AFTER = 400; // days without a visit
const DAY = 864e5;
const HEADERS = {
  'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '86400',
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'
};
const reply = ([status, body]) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, 'Content-Type': 'application/json' } });
const hex = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');
const goodRecord = r => r && /^[0-9a-f]{32}$/.test(r.id) && typeof r.blob === 'string' && r.blob && r.blob.length <= MOST_BLOB;

// One locker for each code. Nothing is written before the right device makes it.
export class Locker extends DurableObject {
  get room() { return this.ctx.storage.kv.get('room'); }
  async visit(room) { // remember the day, and forget the locker when nobody has come for over a year
    const today = Math.floor(Date.now() / DAY);
    if (room.seen === today) return;
    room.seen = today;
    this.ctx.storage.kv.put('room', room);
    await this.ctx.storage.setAlarm(Date.now() + FORGET_AFTER * DAY);
  }
  async make(auth) {
    if (this.room) return;
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, device TEXT NOT NULL, blob TEXT NOT NULL) WITHOUT ROWID');
    this.ctx.storage.sql.exec('CREATE INDEX IF NOT EXISTS news ON records (seq)');
    await this.visit({ auth, seq: 0, records: 0, bytes: 0, seen: 0 });
  }
  async sync(auth, { device, since, put }) {
    const room = this.room, sql = this.ctx.storage.sql;
    if (!room) return [404, { error: 'none' }];
    if (room.auth !== auth) return [403, { error: 'code' }];
    await this.visit(room);
    if (put.length) {
      const size = put.reduce((sum, r) => sum + r.blob.length, 0), full = () => room.records + put.length > MOST_RECORDS || room.bytes + size > MOST_BYTES;
      if (full()) Object.assign(room, sql.exec('SELECT COUNT(*) AS records, COALESCE(SUM(LENGTH(blob)), 0) AS bytes FROM records').one()); // the running count is too high after changes
      if (full()) return [413, { error: 'full' }];
      room.seq++; room.records += put.length; room.bytes += size;
      this.ctx.storage.transactionSync(() => {
        for (const r of put) sql.exec('INSERT INTO records VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET seq = excluded.seq, device = excluded.device, blob = excluded.blob', r.id, room.seq, device, r.blob);
        this.ctx.storage.kv.put('room', room);
      });
    }
    const items = [];
    let last = since, count = 0, bytes = 0, more = false;
    for (const r of sql.exec('SELECT id, seq, device, blob FROM records WHERE seq > ? ORDER BY seq', since)) {
      if (r.seq !== last && (count >= PAGE || bytes >= PAGE_BYTES)) { more = true; break; } // never stop in the middle of one number
      last = r.seq; count++; bytes += r.blob.length;
      if (r.device !== device) items.push({ id: r.id, blob: r.blob });
    }
    return [200, { seq: last, more, items }];
  }
  async erase(auth) {
    const room = this.room;
    if (!room) return [404, { error: 'none' }];
    if (room.auth !== auth) return [403, { error: 'code' }];
    await this.empty();
    return [200, { erased: true }];
  }
  async count() { // for the lockers that only count new codes, one for each address and day
    const n = (this.ctx.storage.kv.get('n') || 0) + 1;
    this.ctx.storage.kv.put('n', n);
    if (n === 1) await this.ctx.storage.setAlarm(Date.now() + DAY);
    return n;
  }
  async empty() { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); }
  async alarm() { await this.empty(); }
}

export default {
  async fetch(request, { LOCKERS }) {
    const { pathname } = new URL(request.url), locker = name => LOCKERS.get(LOCKERS.idFromName(name));
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
    if (request.method === 'GET' && pathname === '/') return new Response('Maya’s sync service is running.', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    if (request.method !== 'POST' || !['/sync', '/erase'].includes(pathname)) return reply([404, { error: 'path' }]);
    if (+request.headers.get('Content-Length') > MOST_BODY) return reply([413, { error: 'big' }]);
    let body;
    try { const text = await request.text(); if (text.length > MOST_BODY) return reply([413, { error: 'big' }]); body = JSON.parse(text); } catch { return reply([400, { error: 'form' }]); }
    const { room, device, since = 0, put = [], create } = body || {};
    if (!/^[0-9a-f]{32}$/.test(room) || !/^[0-9a-f]{16}$/.test(device) || !Number.isInteger(since) || !Array.isArray(put) || put.length > MOST_PUT || !put.every(goodRecord)) return reply([400, { error: 'form' }]);
    const auth = await hex((request.headers.get('Authorization') || '').replace(/^Bearer /, '')), mine = locker(`room ${room}`);
    if (pathname === '/erase') return reply(await mine.erase(auth));
    let answer = await mine.sync(auth, { device, since, put });
    if (answer[0] === 404 && create) {
      // A new locker. The address is used only as a scrambled number, for one day, to stop someone filling the service.
      const who = await hex(`${Math.floor(Date.now() / DAY)} ${request.headers.get('CF-Connecting-IP')}`);
      if (await locker(`made ${who}`).count() > NEW_PER_DAY) return reply([429, { error: 'many' }]);
      await mine.make(auth);
      answer = await mine.sync(auth, { device, since, put });
    }
    return reply(answer);
  }
};
