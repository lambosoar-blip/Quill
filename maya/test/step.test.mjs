// Notes and texts in step: pretend devices with the real sync service. `node maya/test/step.test.mjs [rounds] [seed]`, with a service as in
// tasks.test.mjs, or STEP_SERVICE=<address> for one that runs already. Every change writes a word that exists once, so at the end it is
// plain to see whether any was lost: each word must be on every device, in the thing itself or in a copy beside it.
import { createHmac, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import assert from 'node:assert';
import '../src/sync.js'; import '../src/step.js';
const SERVICE = process.env.STEP_SERVICE || 'http://127.0.0.1:8994', hex = h => Buffer.from(h, 'hex'), { MayaStep, MayaSync } = globalThis;
let seed = +process.argv[3] || 7; const dice = n => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
const clone = v => JSON.parse(JSON.stringify(v));
export function device(name, { by = 'computer', drift = 0, keeps = false, kinds = { s: true, q: true } } = {}) {
  const d = { name, online: true, sent: 0, got: 0, told: [], held: new Set(), disk: { state: '', lanes: {} }, here: { s: new Map(), q: new Map() }, gone: { s: new Set(), q: new Set() }, breakAfter: Infinity };
  const adapter = type => ({
    keeps, id: l => l,
    list: async () => ({ items: [...d.here[type]].map(([l, x]) => ({ l, m: x.m, busy: d.busy === l })), gone: [...d.gone[type]], lost: [] }),
    read: async l => { const x = d.here[type].get(l); return x ? { body: x.body, words: x.body.replace(/<[^>]+>/g, ' '), title: x.title, at: x.at, made: 1 } : null; },
    write: async (l, x, info) => { if (l && d.held.has(l)) return 'hold'; l ||= `${name}-${info.copy ? 'copy' : 'new'}-${Math.random().toString(36).slice(2)}`; d.gone[type].delete(l); const y = { body: x.body, title: x.title, at: x.at, m: Math.random() }; d.here[type].set(l, y); return { l, m: y.m, body: y.body, words: y.body.replace(/<[^>]+>/g, ' ') }; },
    remove: async l => { if (d.held.has(l)) return 'hold'; d.here[type].delete(l); return true; },
    same: async (a, b) => a.body === b.body, held: l => d.held.has(l)
  });
  const now = () => Date.now() + drift;
  const may = () => { if (d.fail > 0 && !--d.fail) throw new Error('the storage broke off'); }; d.fail = 0; // the n-th thing to be stored from now on fails
  d.make = () => { d.step?.stop(); d.step = MayaStep.keeper({
    kinds: { s: adapter('s'), q: adapter('q') }, on: k => kinds[k], by, now, log: s => { d.log = s; if (/Error/.test(s) && !/broke off/.test(s)) { console.log(name, s); d.bad = s; } }, changed() {}, tell: x => d.told.push(clone(x)), dice: n => [...randomBytes(n)], address: SERVICE,
    open: async () => d.disk.state, save: async t => { may(); d.disk.state = t; }, shelf: { get: async n => clone(d.disk.lanes[n] || null), put: async (n, v) => { may(); if (v) d.disk.lanes[n] = clone(v); else delete d.disk.lanes[n]; }, clear: async () => { d.disk.lanes = {}; } },
    hmac: (key, code, text, done) => done(createHmac('sha256', key ? hex(key) : code).update(text).digest('hex')),
    lock(enc, mac, id, words, done) { const iv = randomBytes(16), c = createCipheriv('aes-256-cbc', hex(enc), iv), b = Buffer.concat([Buffer.from([1]), iv, c.update(words), c.final()]); done(Buffer.concat([b, createHmac('sha256', hex(mac)).update(b).update(id).digest()]).toString('base64')); },
    unlock(enc, mac, id, blob, done) { const b = Buffer.from(blob, 'base64').subarray(0, -32), x = createDecipheriv('aes-256-cbc', hex(enc), b.subarray(1, 17)); done(Buffer.concat([x.update(b.subarray(17)), x.final()]).toString()); },
    send: (url, body, auth, done) => { if (!d.online) return setTimeout(() => done(0, ''), 0); d.sent += body.length; d.asked = (d.asked || 0) + 1; fetch(url, { method: 'POST', body, headers: { Authorization: `Bearer ${auth}` } }).then(async r => { const t = await r.text(); d.got += t.length; if (d.asked >= d.breakAfter) { d.asked = 0; return done(0, ''); } done(r.status, t); }, () => done(0, '')); }
  }); };
  d.make();
  d.write = (type, l, body, title = l) => { d.gone[type].delete(l); d.here[type].set(l, { body, title, at: now(), m: Math.random() }); };
  d.remove = (type, l) => { d.here[type].delete(l); d.gone[type].add(l); d.step.removed(type, l); };
  d.go = async code => { if (code) d.code = code; d.step.follow(d.code, d.last ?? now() + 1e9); await d.step.cycle(); };
  d.all = type => [...d.here[type].values()].map(x => x.body).sort();
  return d;
}
const show = (D, type) => D.map(d => `\n${d.name} ${d.step.inside().dev}\n` + Object.entries(d.step.inside().things).filter(([k]) => k[0] === type).map(([k, t]) => `  ${k} ${JSON.stringify(t.v)} ${t.g ? 'gone' : t.out ? 'out' : (d.here[type].get(t.l)?.body || '?').replace(/<p>[^w]*/, '').slice(0, 60)} at ${t.at % 1e8}`).join('\n')).join('');
const newCode = () => MayaSync.makeCode([...randomBytes(24)]);
const settle = async list => { for (let i = 0; i < 6; i++) for (const d of list) await d.go(); };
const par = (w, n = 60) => `<p>${Array.from({ length: n }, () => 'lorem ipsum dolor'.split(' ')[dice(3)]).join(' ')} ${w}</p>`;

if (process.argv[1].endsWith('step.test.mjs')) {
  const t = async (what, f) => { const at = Date.now(); await f(); console.log(`ok  ${what} (${Date.now() - at} ms)`); };
  await t('cutting keeps every letter, and a change moves only its own part', () => {
    const text = Array.from({ length: 400 }, (_, i) => par(`w${i}`)).join('') + '<p>' + 'A'.repeat(20000) + '\u{1f600}'.repeat(4000) + '</p>', a = MayaStep.cut(text); assert.equal(a.join(''), text); assert(a.every(p => p.length <= 6000 && p.length > 0));
    const b = MayaStep.cut(text.replace('w200<', 'w200 and more<')), had = new Set(a); assert(b.filter(p => !had.has(p)).length <= 6, `${b.filter(p => !had.has(p)).length} parts`);
  });
  await t('notes and texts both ways, and what both had before they met', async () => {
    const A = device('pc', { keeps: true }), B = device('phone', { by: 'iPhone' }), code = newCode();
    A.write('s', 'n1', 'milk'); B.write('s', 'n2', 'bread'); A.write('s', 'same1', 'the same words'); B.write('s', 'same2', 'the same words'); A.write('q', 'ch1', par('alpha')); await A.go(code); await B.go(code); await settle([A, B]);
    assert.deepEqual(A.all('s'), ['bread', 'milk', 'the same words']); assert.deepEqual(B.all('s'), A.all('s')); assert.deepEqual(B.all('q'), A.all('q'));
    const l = [...B.here.q.keys()][0]; B.write('q', l, par('beta')); await settle([B, A]); assert(/beta/.test(A.all('q')[0])); assert.equal(A.all('q').length, 1); assert.equal([...A.here.q.keys()][0], 'ch1');
    A.remove('s', 'n1'); await settle([A, B]); assert.deepEqual(B.all('s'), ['bread', 'the same words']); await settle([B, A]); assert.deepEqual(A.all('s'), B.all('s'));
  });
  await t('a change on both sides while apart: both are kept, on both', async () => {
    const A = device('pc', { drift: -9e6 }), B = device('phone', { by: 'iPhone' }), code = newCode(); A.write('q', 'c', par('one')); await A.go(code); await B.go(code); const l = [...B.here.q.keys()][0];
    A.write('q', 'c', par('onA')); B.write('q', l, par('onB')); await settle([A, B]);
    for (const d of [A, B]) { assert.equal(d.all('q').length, 2, d.name); assert(/onA/.test(d.all('q').join())); assert(/onB/.test(d.all('q').join())); } assert(/onB/.test(A.here.q.get('c').body)); assert(A.told.some(x => x.what === 'both') || B.told.some(x => x.what === 'both'));
  });
  await t('saved here a moment ago and still being written, changed there: nothing is put over it', async () => {
    for (const gone of [false, true]) {
      const A = device('pc'), B = device('phone', { by: 'iPhone' }), code = newCode(); A.write('q', 'c', par('one')); await A.go(code); await B.go(code); const l = [...B.here.q.keys()][0];
      A.busy = 'c'; A.write('q', 'c', par('onA')); if (gone) B.remove('q', l); else B.write('q', l, par('onB')); await settle([B, A]); assert(/onA/.test(A.here.q.get('c').body)); assert.equal(A.all('q').length, 1);
      A.busy = ''; await settle([A, B]); for (const d of [A, B]) { assert(/onA/.test(d.all('q').join())); if (!gone) assert(/onB/.test(d.all('q').join())); assert.equal(d.all('q').length, gone ? 1 : 2); }
    }
  });
  await t('removed here, changed there: it stays; open here: it waits', async () => {
    const A = device('pc'), B = device('phone', { by: 'iPhone' }), code = newCode(); A.write('q', 'c', par('one')); A.write('q', 'd', par('two')); await A.go(code); await B.go(code); const lb = [...B.here.q].find(([, x]) => /one/.test(x.body))[0], ld = [...B.here.q].find(([, x]) => /two/.test(x.body))[0];
    A.remove('q', 'c'); B.write('q', lb, par('three')); await settle([A, B]); assert.equal(A.all('q').filter(x => /three/.test(x)).length, 1); assert.equal(B.all('q').filter(x => /three/.test(x)).length, 1);
    A.held.add('d'); B.write('q', ld, par('four')); await settle([B, A]); assert(/two/.test(A.here.q.get('d').body)); assert.equal(A.step.held('q').length, 1);
    A.write('q', 'd', par('five')); await settle([A, B]); assert(/five/.test(A.here.q.get('d').body)); assert(A.all('q').some(x => /four/.test(x))); A.held.clear(); await settle([A, B]); assert.deepEqual(A.all('q'), B.all('q')); assert(/four/.test(A.all('q').join()) && /five/.test(A.all('q').join()));
  });
  await t('a novel: 900 pages once, and then only the page that changed; also over a line that breaks', async () => {
    const A = device('pc'), B = device('phone', { by: 'iPhone' }), code = newCode(), novel = Array.from({ length: 4000 }, (_, i) => par(`p${i}`)); A.write('q', 'novel', novel.join('')); A.breakAfter = 3; B.breakAfter = 2;
    await A.go(code); for (let i = 0; i < 40 && B.all('q').length < 1; i++) { await A.go(); await B.go(code); } assert.equal(B.all('q')[0], novel.join('')); A.breakAfter = B.breakAfter = Infinity; await settle([A, B]);
    console.log(`    ${novel.join('').length} letters, ${Object.keys(A.disk.lanes)[0]} in ${Object.keys(Object.values(A.disk.lanes)[0]).length} parts`);
    novel[2000] = par('changed'); A.write('q', 'novel', novel.join('')); A.sent = B.got = 0; await A.go(); await B.go(); assert.equal(B.all('q')[0], novel.join('')); console.log(`    a changed page: ${A.sent} letters sent, ${B.got} fetched`); assert(A.sent < 90000);
  });
  await t('a device that starts again, or comes back with the same code, goes on', async () => {
    const A = device('pc'), B = device('phone', { by: 'iPhone' }), code = newCode(); A.write('q', 'c', par('one', 3000)); await A.go(code); await B.go(code); A.make(); A.write('q', 'c', par('two', 3000)); await settle([A, B]); assert(/two/.test(B.all('q')[0])); assert.equal(B.all('q').length, 1);
    B.code = ''; await B.go(); const l = [...B.here.q.keys()][0]; B.write('q', l, par('three')); await B.go(code); await settle([B, A]); assert.equal(A.all('q').length, 1); assert(/three/.test(A.all('q')[0]));
    B.last = 1; await new Promise(r => A.step.erase(r)); await B.go(); await B.go(); assert.equal(B.all('q').length, 1); assert.equal(B.step.state().on, false);
  });
  await t('left out: it never leaves', async () => { const A = device('pc'), B = device('phone'), code = newCode(); A.write('q', 'secret', par('hush')); A.write('q', 'open', par('fine')); A.step.leaveOut('q', 'secret', true); await A.go(code); await B.go(code); await settle([A, B]); assert.equal(B.all('q').length, 1); A.step.leaveOut('q', 'secret', false); await settle([A, B]); assert.equal(B.all('q').length, 2); });

  const rounds = +process.argv[2] || 12; let copies = 0;
  await t(`${rounds} times chance: three devices, apart and together, broken lines, restarts, open texts, wrong clocks`, async () => {
    const now0 = Date.now(), one = async () => {
      const code = newCode(), D = [device('pc', { keeps: true, drift: dice(4) * 1e6 }), device('phone', { by: 'iPhone', drift: -dice(4) * 1e6 }), device('ipad', { by: 'iPhone' })], words = new Map(); let n = 0;
      for (const d of D) await d.go(code);
      for (let i = 0; i < 40; i++) {
        const d = D[dice(3)], type = dice(2) ? 's' : 'q', all = [...d.here[type].keys()], l = all[dice(all.length || 1)], w = `w${++n}x`;
        switch (dice(9)) {
          case 0: case 1: d.write(type, `${d.name}${n}`, dice(3) ? w : par(w, 2500)); words.set(w, type); break;
          case 2: case 3: case 4: if (l) { const x = d.here[type].get(l).body; d.write(type, l, dice(2) ? `${w} ${x}` : `${x} ${w}`); words.set(w, type); } break; // only adds
          case 8: if (l && !dice(3) && !d.held.has(l)) { for (const w of d.here[type].get(l).body.match(/w\d+x/g) || []) words.delete(w); d.remove(type, l); } break; // what the user removed may be gone
          case 5: d.online = !d.online; break;
          case 6: if (l && !dice(3)) { d.busy = d.busy ? '' : l; break; } if (l && dice(2)) d.held.has(l) ? d.held.delete(l) : d.held.add(l); break;
          case 7: d.breakAfter = dice(2) ? 2 + dice(3) : Infinity; d.asked = 0; if (!dice(3)) { if (dice(2)) await d.step.flush(); else if (d.online && d.code) { d.step.follow(d.code, now0 + 1e9); d.step.cycle(); for (let n = dice(12); n > 0; n--) await new Promise(r => setTimeout(r, 0)); } d.make(); } else if (!dice(3)) d.fail = 1 + dice(6); break; // closed in good order, or in the middle of a round; or the storage breaks off
          default: await d.go();
        }
        if (!dice(3)) await d.go();
      }
      for (const d of D) { d.online = true; d.breakAfter = Infinity; d.held.clear(); d.busy = ''; d.fail = 0; d.make(); } await settle(D); await settle(D);
      for (const d of D) { assert(!d.bad, d.bad); for (const [w, type] of words) assert(d.all(type).some(x => x.includes(w)), `${w} is lost on ${d.name}`); }
      for (const type of ['s', 'q']) for (const d of D) assert.deepEqual(d.all(type), D[0].all(type), `${type}: ${d.name} is not the same as ${D[0].name}${process.env.SHOW ? show(D, type) : ''}`);
      copies += D.flatMap(d => d.told).filter(x => x.what === 'both').length;
    };
    for (let i = 0; i < rounds; i++) await one();
  });
  console.log(`    ${copies} clashes, no word lost`); process.exit(0);
}
