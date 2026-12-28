// Maya's sync service: lockers for records that only the user's own devices can open.
// Everything arrives encrypted (see maya/src/sync.js). This service sees a locker number, record numbers without
// meaning, sizes and times. There are no accounts, no names and no logs of what is kept.
// MahAi's devices can also leave the times of their reminders, each with its words locked. At that time the service wakes
// the devices that asked for it, through the push service of their maker, and they fetch the words (/push and /due).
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
const MOST_TIMES = 150, MOST_WORDS = 4000, MOST_DEVICES = 10, KEEP_DUE = DAY, TRIES = 5;
// Only the push services of the browsers' makers, so nobody can use this service to call other addresses.
const goodPlace = (url, test) => { try { const u = new URL(url); return url.length < 1000 && ((u.protocol === 'https:' && /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(u.hostname)) || (!!test && u.origin === test)); } catch { return false; } };
const goodTime = t => t && /^[\w-]{1,80}$/.test(t.id) && Number.isInteger(t.at) && typeof t.blob === 'string' && t.blob.length <= MOST_WORDS;
const base64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const goodRecord = r => r && /^[0-9a-f]{32}$/.test(r.id) && typeof r.blob === 'string' && r.blob && r.blob.length <= MOST_BLOB;

// One locker for each code. Nothing is written before the right device makes it.
export class Locker extends DurableObject {
  get room() { return this.ctx.storage.kv.get('room'); }
  async visit(room) { // remember the day, and forget the locker when nobody has come for over a year
    const today = Math.floor(Date.now() / DAY);
    if (room.seen === today) return;
    room.seen = today;
    this.ctx.storage.kv.put('room', room);
    await this.plan();
  }
  // One alarm serves both: the next reminder, and forgetting the locker.
  async plan() {
    const { times = [], again } = this.push || {}, next = times.find(t => !t.sent);
    await this.ctx.storage.setAlarm(Math.max(Date.now(), Math.min((this.room.seen + FORGET_AFTER) * DAY, next ? next.at : Infinity, again || Infinity)));
  }
  get push() { return this.ctx.storage.kv.get('push'); }
  set push(value) { this.ctx.storage.kv.put('push', value); }
  // body: endpoint (where to wake this device; null to stop), times (all coming reminders, instead of the ones before)
  async reminders(auth, { device, endpoint, times }) {
    const room = this.room;
    if (!room) return [404, { error: 'none' }];
    if (room.auth !== auth) return [403, { error: 'code' }];
    const push = this.push || { devices: {}, times: [] };
    if (!push.key) { // the push services know this locker by a key of its own
      const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      push.key = { open: base64url(await crypto.subtle.exportKey('raw', pair.publicKey)), own: await crypto.subtle.exportKey('jwk', pair.privateKey) };
    }
    if (endpoint === null) delete push.devices[device];
    else if (endpoint) {
      if (!push.devices[device] && Object.keys(push.devices).length >= MOST_DEVICES) return [413, { error: 'devices' }];
      push.devices[device] = { endpoint, seen: Date.now() };
    }
    if (times) {
      const now = Date.now();
      push.times = [...push.times.filter(t => t.at <= now), ...times.filter(t => t.at > now)].sort((a, b) => a.at - b.at);
    }
    this.push = push;
    await this.plan();
    return [200, { key: push.key.open }];
  }
  due(auth, { device }) { // what has come due since this device last asked
    const room = this.room, push = this.push, mine = push?.devices[device];
    if (!room) return [404, { error: 'none' }];
    if (room.auth !== auth) return [403, { error: 'code' }];
    if (!mine) return [200, { items: [] }];
    const now = Date.now(), items = push.times.filter(t => t.at > mine.seen && t.at <= now).map(({ id, at, blob }) => ({ id, at, blob }));
    mine.seen = now; this.push = push;
    return [200, { items }];
  }
  async wake() {
    const push = this.push, now = Date.now();
    if (!push) return;
    const fresh = push.times.some(t => t.at <= now && !t.sent), failed = {};
    if (fresh || (push.again && push.again <= now)) {
      const own = await crypto.subtle.importKey('jwk', push.key.own, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']), text = x => base64url(new TextEncoder().encode(JSON.stringify(x)));
      await Promise.all(Object.entries(push.devices).filter(([, d]) => fresh || d.failed).map(async ([name, d]) => {
        const words = `${text({ typ: 'JWT', alg: 'ES256' })}.${text({ aud: new URL(d.endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'https://quill.lambosoar.workers.dev' })}`;
        const signed = base64url(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, own, new TextEncoder().encode(words)));
        const status = await fetch(d.endpoint, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { Authorization: `vapid t=${words}.${signed}, k=${push.key.open}`, TTL: '43200', Urgency: 'high' } }).then(r => r.status, () => 0);
        // 404 and 410 mean that this device no longer wants them.
        failed[name] = status >= 200 && status < 300 ? 0 : status === 404 || status === 410 ? -1 : (fresh ? 0 : d.failed || 0) + 1;
      }));
    }
    const latest = this.push; // it may have changed while waiting
    if (!latest) return;
    for (const [name, n] of Object.entries(failed)) {
      const d = latest.devices[name];
      if (!d || d.endpoint !== push.devices[name].endpoint) continue;
      if (n < 0) delete latest.devices[name]; else if (n && n < TRIES) d.failed = n; else delete d.failed;
    }
    for (const t of latest.times) if (t.at <= now) t.sent = true;
    latest.times = latest.times.filter(t => t.at > now - KEEP_DUE);
    if (Object.values(latest.devices).some(d => d.failed)) latest.again = now + 60000; else delete latest.again;
    this.push = latest;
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
    return [200, { seq: last, more, items, push: Object.keys(this.push?.devices || {}).length > 0 }];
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
  async alarm() {
    const room = this.room;
    if (!room || Date.now() >= (room.seen + FORGET_AFTER) * DAY) return this.empty();
    await this.wake();
    if (this.room) await this.plan();
  }
}

export default {
  async fetch(request, { LOCKERS, PUSH_TEST }) {
    const { pathname } = new URL(request.url), locker = name => LOCKERS.get(LOCKERS.idFromName(name));
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
    if (request.method === 'GET' && pathname === '/') return new Response('Maya’s sync service is running.', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    if (request.method !== 'POST' || !['/sync', '/erase', '/push', '/due'].includes(pathname)) return reply([404, { error: 'path' }]);
    if (+request.headers.get('Content-Length') > MOST_BODY) return reply([413, { error: 'big' }]);
    let body;
    try { const text = await request.text(); if (text.length > MOST_BODY) return reply([413, { error: 'big' }]); body = JSON.parse(text); } catch { return reply([400, { error: 'form' }]); }
    const { room, device, since = 0, put = [], create } = body || {};
    if (!/^[0-9a-f]{32}$/.test(room) || !/^[0-9a-f]{16}$/.test(device) || !Number.isInteger(since) || !Array.isArray(put) || put.length > MOST_PUT || !put.every(goodRecord)) return reply([400, { error: 'form' }]);
    const auth = await hex((request.headers.get('Authorization') || '').replace(/^Bearer /, '')), mine = locker(`room ${room}`);
    if (pathname === '/erase') return reply(await mine.erase(auth));
    if (pathname === '/due') return reply(await mine.due(auth, { device }));
    if (pathname === '/push') {
      const { endpoint, times } = body;
      if ((endpoint && !goodPlace(endpoint, PUSH_TEST)) || (times && !(Array.isArray(times) && times.length <= MOST_TIMES && times.every(goodTime)))) return reply([400, { error: 'form' }]);
      return reply(await mine.reminders(auth, { device, endpoint, times: times && times.map(({ id, at, blob }) => ({ id, at, blob })) }));
    }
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
