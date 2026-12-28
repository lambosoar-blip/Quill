// Two pretend devices and the real service, run on this computer by wrangler. `npm test`
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createHmac, createCipheriv, createDecipheriv, createPublicKey, verify, randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import assert from 'node:assert';
import '../../maya/src/sync.js';
const { MayaSync } = globalThis, AT = 'http://127.0.0.1:8799';
rmSync('.wrangler', { recursive: true, force: true });
const server = spawn('npx', ['wrangler', 'dev', '--port', '8799', '--local', '--var', 'PUSH_TEST:http://127.0.0.1:8797'], { stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
let out = ''; server.stdout.on('data', d => { out += d; }); server.stderr.on('data', d => { out += d; });
const stop = code => { try { process.kill(-server.pid); } catch {} process.exit(code); };
for (let i = 0; ; i++) { try { if ((await fetch(AT)).ok) break; } catch {} if (i > 90) { console.log(out); stop(1); } await new Promise(r => setTimeout(r, 500)); }

export const locks = {
  hmac: (key, code, text, done) => done(createHmac('sha256', code != null ? code : Buffer.from(key, 'hex')).update(text).digest('hex')),
  lock(enc, mac, id, words, done) {
    const iv = randomBytes(16), c = createCipheriv('aes-256-cbc', Buffer.from(enc, 'hex'), iv), body = Buffer.concat([Buffer.from([1]), iv, c.update(words, 'utf8'), c.final()]);
    done(Buffer.concat([body, createHmac('sha256', Buffer.from(mac, 'hex')).update(body).update(id).digest()]).toString('base64'));
  },
  unlock(enc, mac, id, blob, done) {
    const all = Buffer.from(blob, 'base64'), body = all.subarray(0, -32);
    if (!createHmac('sha256', Buffer.from(mac, 'hex')).update(body).update(id).digest().equals(all.subarray(-32))) return done(null);
    const d = createDecipheriv('aes-256-cbc', Buffer.from(enc, 'hex'), body.subarray(1, 17)); done(Buffer.concat([d.update(body.subarray(17)), d.final()]).toString('utf8'));
  }
};
let clock = 1000000;
const wire = [];
function device(things = {}, owns = () => true) {
  const d = { things, kept: null, online: true };
  d.app = MayaSync.create({ address: AT, ...locks, now: () => ++clock, load: () => d.kept, save: s => { d.kept = s && JSON.parse(JSON.stringify(s)); }, log: console.log, changed() {}, owns,
    collect: () => Object.fromEntries(Object.entries(d.things).filter(([k]) => owns(k)).map(([k, v]) => [k, typeof v === 'object' && v.t ? v : { v }])),
    apply: list => list.forEach(c => { if (c.v === null) delete d.things[c.k]; else d.things[c.k] = c.v; }),
    send: (url, body, auth, done) => { if (!d.online) return done(0, ''); wire.push(body); fetch(url, { method: 'POST', body, headers: { Authorization: `Bearer ${auth}` } }).then(async r => done(r.status, await r.text()), () => done(0, '')); } });
  d.sync = async () => { d.app.sync(); while (d.app.state().busy) await new Promise(r => setTimeout(r, 5)); };
  d.settle = async () => { while (d.app.state().busy) await new Promise(r => setTimeout(r, 5)); };
  return d;
}
const bytes = n => [...randomBytes(n)];
const pair = async (a, b) => { a.app.begin(bytes(24), bytes(8)); await a.settle(); const code = a.app.state().code; b.app.join(code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o'), bytes(8)); await b.settle(); await a.sync(); return code; };
const tests = {
  async 'two devices become one, and the joining one keeps what only it had'() {
    const a = device({ 'm:1': 'hello', 'p:personality': 'dry' }), b = device({ 'm:2': 'phone talk', 'p:personality': 'old' });
    await pair(a, b);
    assert.deepEqual(a.things, { 'm:1': 'hello', 'm:2': 'phone talk', 'p:personality': 'dry' }); assert.deepEqual(b.things, a.things);
  },
  async 'changes and removals travel, and do not come back'() {
    const a = device({ x: '1', y: '2' }), b = device(); await pair(a, b);
    b.things.x = 'changed'; delete a.things.y; await a.sync(); await b.sync(); await a.sync(); await b.sync();
    assert.deepEqual(a.things, { x: 'changed' }); assert.deepEqual(b.things, a.things);
  },
  async 'both write while apart: the later one wins on both'() {
    const a = device({ x: '1' }), b = device(); await pair(a, b);
    a.online = false; a.things.x = 'first'; await a.sync(); b.things.x = 'second'; await b.sync();
    assert(/No connection/.test(a.app.state().problem)); a.online = true; await a.sync(); await b.sync(); await a.sync();
    assert.equal(a.things.x, 'second'); assert.equal(b.things.x, 'second');
  },
  async 'many records, in several lots'() {
    const a = device(Object.fromEntries(Array.from({ length: 950 }, (_, i) => ['m:' + i, 'words ' + i]))), b = device(); await pair(a, b);
    assert.equal(Object.keys(b.things).length, 950);
    const before = wire.length; await a.sync(); await b.sync(); assert(wire.length - before <= 2, 'quiet when nothing changed');
  },
  async 'the service sees no words'() {
    const a = device({ 'm:1': 'a very private sentence' }), b = device(); const from = wire.length, code = await pair(a, b);
    const seen = wire.slice(from).join('') + out; assert(!/private|m:1/.test(seen)); assert(!seen.includes(code.replace(/-/g, '').slice(0, 10)));
  },
  async 'an app keeps what it cannot change, and never removes it'() {
    const a = device({ 'k:1': 'task', 'm:1': 'x' }), b = device({}, k => k[0] === 'm'); await pair(a, b);
    assert.equal(b.things['k:1'], 'task'); await b.sync(); await a.sync(); assert.equal(a.things['k:1'], 'task');
  },
  async 'lost files are fetched again instead of removed everywhere'() {
    const a = device({ x: '1', y: '2' }), b = device(); await pair(a, b);
    b.things = {}; b.app.refetch(bytes(8)); await b.sync(); await a.sync(); assert.deepEqual(b.things, { x: '1', y: '2' }); assert.deepEqual(a.things, b.things);
  },
  async 'making room on one device is not a removal'() {
    const a = device({ x: '1', y: '2' }), b = device(); await pair(a, b);
    a.app.forget(['x']); delete a.things.x; await a.sync(); await b.sync(); assert.equal(b.things.x, '1');
  },
  async 'wrong codes'() {
    const a = device(); assert(!a.app.join('ABC', bytes(8))); const good = MayaSync.makeCode(bytes(24));
    assert(!MayaSync.readCode((good[0] === '5' ? '6' : '5') + good.slice(1)));
    a.app.join(good, bytes(8)); await a.settle(); assert(/no Maya/.test(a.app.state().problem)); assert(!a.app.state().on);
  },
  async 'erasing ends it for all, and nothing is lost on the devices'() {
    const a = device({ x: '1' }), b = device(); const code = await pair(a, b);
    await new Promise(r => a.app.erase(r)); await b.sync(); assert(/ended/.test(b.app.state().problem)); assert(!b.app.state().on); assert.equal(b.things.x, '1');
    const c = device(); c.app.join(code, bytes(8)); await c.settle(); assert(!c.app.state().on);
  },
  async 'strangers and nonsense are turned away'() {
    const post = (path, body, auth = 'x') => fetch(AT + path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { Authorization: 'Bearer ' + auth } }).then(r => r.status);
    const room = randomBytes(16).toString('hex'), me = { room, device: '0'.repeat(16), since: 0, put: [] };
    assert.equal(await post('/sync', '{'), 400); assert.equal(await post('/sync', { ...me, create: true }, 'mine'), 200); assert.equal(await post('/sync', me, 'other'), 403); assert.equal(await post('/erase', me, 'other'), 403);
    assert.equal(await post('/sync', { ...me, put: [{ id: "x' OR 1", blob: 'a' }] }, 'mine'), 400);
    // MahAi's reminders, in the same locker.
    const say = (path, body, auth = 'mine') => fetch(AT + path, { method: 'POST', body: JSON.stringify({ ...me, ...body }), headers: { Authorization: 'Bearer ' + auth } }).then(async r => [r.status, await r.json()]);
    const got = []; let answer = 500;
    const maker = createServer((q, r) => { got.push(q); r.writeHead(answer); r.end(); }).listen(8797);
    try {
      assert.equal((await say('/push', { endpoint: 'https://example.com/x' }))[0], 400); assert.equal((await say('/push', { endpoint: 'https://push.apple.com.example.com/x' }))[0], 400);
      assert.equal((await say('/push', {}, 'other'))[0], 403); assert.equal((await say('/due', {}, 'other'))[0], 403); assert.equal((await say('/sync', {}))[1].push, false);
      const [, { key }] = await say('/push', { endpoint: 'http://127.0.0.1:8797/phone' }), at = Date.now() + 1500; assert.equal((await say('/sync', {}))[1].push, true);
      await say('/push', { times: [{ id: 'a', at, blob: 'locked a' }, { id: 'later', at: at + 9e6, blob: 'locked b' }] });
      assert.deepEqual((await say('/due', {}))[1].items, []);
      for (let i = 0; i < 60 && !got.length; i++) await new Promise(r => setTimeout(r, 100));
      assert.equal(got.length, 1); assert(Date.now() - at < 2500, 'on time');
      const [, token, k] = /^vapid t=(.*), k=(.*)$/.exec(got[0].headers.authorization), [head, claims, mark] = token.split('.'), raw = Buffer.from(k, 'base64url'); assert.equal(k, key);
      const open = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
      assert(verify('sha256', Buffer.from(`${head}.${claims}`), { key: open, dsaEncoding: 'ieee-p1363' }, Buffer.from(mark, 'base64url')), 'signed'); assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).aud, 'http://127.0.0.1:8797');
      assert.deepEqual((await say('/due', {}))[1].items, [{ id: 'a', at, blob: 'locked a' }]); assert.deepEqual((await say('/due', {}))[1].items, []);
      answer = 410; const soon = Date.now() + 800; await say('/push', { times: [{ id: 'c', at: soon, blob: 'x' }] });
      for (let i = 0; i < 60 && got.length < 2; i++) await new Promise(r => setTimeout(r, 100));
      await new Promise(r => setTimeout(r, 400)); assert.equal(got.length, 2); assert.equal((await say('/sync', {}))[1].push, false, 'a device that is gone is forgotten');
    } finally { maker.close(); }
    let last; for (let i = 0; i < 12; i++) last = await post('/sync', { ...me, room: randomBytes(16).toString('hex'), create: true }); assert.equal(last, 429);
  }
};
let bad = 0;
for (const [name, test] of Object.entries(tests)) { try { await test(); console.log('ok   ' + name); } catch (e) { bad++; console.log('FAIL ' + name + '\n' + e.stack); } }
if (bad) console.log(out.slice(-1500));
stop(bad ? 1 : 0);
