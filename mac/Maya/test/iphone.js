// For mac.sh: a pretend sync service and a pretend iPhone with its own locks, to see that the Mac's fit.
//   node iphone.js serve <port>      node iphone.js join <address> <code>
const crypto = require('crypto'), hex = h => Buffer.from(h, 'hex'), [what, where, code] = process.argv.slice(2);
if (what === 'serve') {
  const kept = new Map(); let seq = 0;
  require('http').createServer((q, r) => {
    let text = ''; q.on('data', d => { text += d; }).on('end', () => {
      const b = JSON.parse(text); if (b.put.length) seq++;
      b.put.forEach(p => kept.set(p.id, { ...p, seq, device: b.device }));
      r.end(JSON.stringify({ seq, more: false, items: [...kept.values()].filter(x => x.seq > b.since && x.device !== b.device) }));
    });
  }).listen(+where, '127.0.0.1');
} else {
  require('../../../maya/src/sync.js');
  const sign = (key, ...parts) => { const h = crypto.createHmac('sha256', key); parts.forEach(p => h.update(p)); return h.digest(); };
  const things = { 'm:phone1': { from: 'me', text: 'From the iPhone, with é and 🎷', at: Date.now() }, 'n:likes the double bass': 'Likes the double bass' };
  const phone = globalThis.MayaSync.create({
    address: where, now: Date.now, load: () => null, save() {}, log: console.log, owns: () => true,
    changed() { const s = phone && phone.state(); if (s && !s.busy && s.last) console.log(JSON.stringify(things)); },
    collect: () => Object.fromEntries(Object.entries(things).map(([k, v]) => [k, { v }])),
    apply: list => list.forEach(c => { if (c.v === null) delete things[c.k]; else things[c.k] = c.v; }),
    hmac: (key, c, text, done) => done(sign(key ? hex(key) : c, text).toString('hex')),
    lock(enc, mac, id, words, done) { const iv = crypto.randomBytes(16), c = crypto.createCipheriv('aes-256-cbc', hex(enc), iv), b = Buffer.concat([Buffer.from([1]), iv, c.update(words), c.final()]); done(Buffer.concat([b, sign(hex(mac), b, id)]).toString('base64')); },
    unlock(enc, mac, id, blob, done) { const all = Buffer.from(blob, 'base64'), b = all.subarray(0, -32); if (!sign(hex(mac), b, id).equals(all.subarray(-32))) return done(null); const d = crypto.createDecipheriv('aes-256-cbc', hex(enc), b.subarray(1, 17)); done(Buffer.concat([d.update(b.subarray(17)), d.final()]).toString()); },
    send: (url, body, auth, done) => fetch(url, { method: 'POST', body, headers: { Authorization: 'Bearer ' + auth } }).then(async r => done(r.status, await r.text()))
  });
  if (!phone.join(code, [...crypto.randomBytes(8)])) process.exit(1);
}
