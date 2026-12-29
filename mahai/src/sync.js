// Keeps MahAi the same on two or more devices. It grew out of Maya's sync.js and uses the same service, with other keys and
// codes of its own, so the two can never be mixed up.
//
// Everything shared is a set of small records: one for each message, note and task, and one each for her personality and the
// user's name. Each has a time; the newest wins, and a removed one stays as a mark, so that it does not come back.
// Records are locked on the device with keys made from the sync code. The service never gets the code.
//
// The app gives: load/save (what this device has already shared), collect (what there is now), apply (take over changes),
// send (network), merge (see take), and four functions for locking (see locks.js).
'use strict';
var ADDRESS = 'https://quill.lambosoar.workers.dev'; // the service of sync-service/
var LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // without I, L, O and U, which are easy to misread
var RECENT = 600000; // a change this fresh may have crossed another one on its way
var MOST = 100, MOST_SIZE = 1500000;

function check(code) { var c = 11; for (var i = 0; i < 24; i++) c = (c * 3 + LETTERS.indexOf(code.charAt(i))) % 32; return LETTERS.charAt(c); }
function makeCode(bytes) { // 24 random bytes give 24 letters, 120 bits
  var code = '';
  for (var i = 0; i < 24; i++) code += LETTERS.charAt(bytes[i] & 31);
  return code + check(code);
}
function readCode(text) { // forgiving about spaces, dashes and look-alikes; '' when it can't be right
  var code = String(text || '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
  if (code.length !== 25 || /U/.test(code) || check(code) !== code.charAt(24)) return '';
  return code;
}
function showCode(code) { return code.replace(/(.{5})(?=.)/g, '$1-'); }
function plain(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9\u00c0-\u024f\u0370-\uffff]+/g, ' ').replace(/^ | $/g, ''); }
function noteKey(text) { return 'n:' + plain(text).slice(0, 400); }
// The same value must give the same text on both apps, whatever the order it was built in.
function steady(v) {
  if (Object.prototype.toString.call(v) === '[object Array]') return '[' + v.map(function (x) { return steady(x === undefined ? null : x); }).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; }).map(function (k) { return JSON.stringify(k) + ':' + steady(v[k]); }).join(',') + '}';
  return JSON.stringify(v);
}
function print(text) { // a short fingerprint, only to notice changes
  var a = 0xdeadbeef | 0, b = 0x41c6ce57 | 0;
  function times(x, y) { return ((x & 0xffff) * y + ((((x >>> 16) * y) & 0xffff) << 16)) | 0; }
  for (var i = 0; i < text.length; i++) { var c = text.charCodeAt(i); a = times(a ^ c, 40503); a ^= a >>> 13; b = times(b ^ c, 60493); b ^= b >>> 15; }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36) + text.length.toString(36);
}

function create(app) {
  var S = app.load() || null, keys = null, busy = false, again = false, problem = '';
  // S: { code, device, since, made (the locker exists), joined, last, rec: { key: { t, h, x (removed), d (to be sent), o (gone from here only),
  // m (changed here last), b (what all devices last agreed on, for records that can be merged) } } }
  function save() { app.save(S); }
  function state() { return { on: !!S, code: S ? showCode(S.code) : '', last: S ? S.last : 0, busy: busy, problem: problem, push: !!(S && S.push) }; }
  function address() { return (app.address || ADDRESS).replace(/\/$/, ''); }

  function start(code, joined, bytes) {
    S = { code: code, device: bytes.map(function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('').slice(0, 16), since: 0, made: false, joined: joined, last: 0, rec: {} };
    keys = null; problem = '';
  }
  // What has changed here since the last time.
  function compare() {
    var now = app.now(), have = app.collect(), k, r, h;
    for (k in have) {
      r = S.rec[k]; h = print(steady(have[k].v));
      if (r && r.h === h && !r.x) { delete r.o; continue; }
      // On a device that joins, what has no time of its own is older than what is in the locker.
      S.rec[k] = { t: r ? Math.max(now, r.t + 1) : have[k].t || (S.joined ? 1 : now), h: h, d: 1, m: 1 };
      if (r && r.b !== undefined) S.rec[k].b = r.b;
    }
    for (k in S.rec) if (!Object.prototype.hasOwnProperty.call(have, k)) {
      r = S.rec[k];
      if (!r.x && !r.o) S.rec[k] = { t: Math.max(now, r.t + 1), h: '', x: 1, d: 1, m: 1 };
    }
    return have;
  }
  function take(records) { // what came from the other device
    var have = compare(), changes = [];
    records.forEach(function (n) {
      if (!n || typeof n.k !== 'string' || typeof n.t !== 'number') return;
      var r = S.rec[n.k], gone = n.v === null || n.v === undefined, h = gone ? '' : print(steady(n.v));
      if (r && r.t === n.t && r.h === h) { delete r.d; return; }
      var newer = r && (r.t > n.t || (r.t === n.t && r.h > h)), both = r && r.d && !r.x && !gone && r.b !== undefined && have[n.k] && app.merge ? app.merge(n.k, r.b, have[n.k].v, n.v, newer) : null;
      if (both) { // changed here and there since they last agreed: both changes are kept where they don't touch
        h = print(steady(both.v));
        S.rec[n.k] = h === print(steady(n.v)) ? { t: n.t, h: h, b: n.v } : { t: Math.max(app.now(), r.t, n.t) + 1, h: h, b: n.v, d: 1, m: 1 };
        changes.push({ k: n.k, v: both.v, had: have[n.k].v, lost: both.lost });
        return;
      }
      if (newer) { r.d = 1; return; } // ours is newer; the service should have it
      if (gone && (!r || r.x)) { S.rec[n.k] = { t: n.t, h: '', x: 1 }; return; }
      var had = have[n.k] ? have[n.k].v : undefined, change = { k: n.k, v: gone ? null : n.v, had: had }, late = r && !r.x && had !== undefined && (r.d || (r.m && app.now() - r.t < RECENT));
      if (late) change.lost = had; // changed on both sides; the app may want to keep what lost
      S.rec[n.k] = { t: n.t, h: h }; if (gone) S.rec[n.k].x = 1;
      changes.push(change);
    });
    if (!changes.length) return;
    app.apply(changes);
    // An app may keep a value a little differently (shorter, trimmed). That is not a change to send back.
    have = app.collect();
    changes.forEach(function (c) {
      var r = S.rec[c.k];
      if (have[c.k]) { r.h = print(steady(have[c.k].v)); delete r.x; if (!r.d) agree(c.k, r, have[c.k].v); } else if (!r.x) r.o = 1;
    });
  }
  function agree(k, r, v) { if (app.merge && app.merge(k)) r.b = JSON.parse(JSON.stringify(v)); }
  function fail(text, off) { busy = false; again = false; problem = text; if (off) { S = null; keys = null; } if (S || off) save(); app.changed(); }
  function withKeys(go) {
    if (keys) return go();
    var out = {}, names = ['room', 'auth', 'enc', 'mac', 'name'], left = names.length, code = S.code.slice(0, 24);
    names.forEach(function (n) { app.hmac(null, code, 'mahai ' + n, function (h) { out[n] = h; if (--left === 0) { keys = out; go(); } }); });
  }
  function each(list, act, done) { // one after the other, without growing the stack
    var i = 0, inside = false, waiting = false;
    (function next() {
      if (inside) { waiting = true; return; }
      do { waiting = false; if (i >= list.length) return done(); inside = true; act(list[i++], next); inside = false; } while (waiting);
    })();
  }

  function sync() {
    if (!S || !address()) return;
    if (busy) { again = true; return; }
    if (app.waits && app.waits()) return;
    busy = true; again = false; app.changed();
    var mine = S;
    withKeys(function () { compare(); round([]); });

    function round(put) {
      if (S !== mine) { busy = false; return; }
      var body = { room: keys.room.slice(0, 32), device: S.device, since: S.since, put: put.map(function (p) { return { id: p.id, blob: p.blob }; }) };
      if (!S.made && !S.joined) body.create = true;
      app.send(address() + '/sync', JSON.stringify(body), keys.auth, function (status, text) {
        if (S !== mine) { busy = false; return; }
        var data = null;
        try { data = JSON.parse(text); } catch (e) { data = null; }
        if (status !== 200 || !data || !data.items) {
          if (status === 404 && data && data.error === 'none') return fail(S.made ? 'Sync was ended on another device. Everything is still here.' : 'There is no MahAi with this code.', true);
          return fail(status === 413 ? 'The sync space is full.' : status === 429 ? 'Too many new codes today. Try again tomorrow.' : status === 403 ? 'This code was not accepted.' : status ? 'The sync service has a problem (' + status + '). It will try again.' : 'No connection. It will try again.', status === 403 || (status === 429 && !S.made));
        }
        S.made = true;
        put.forEach(function (p) { var r = S.rec[p.k]; if (r && r.t === p.t) { delete r.d; if (p.v) agree(p.k, r, p.v); } });
        var records = [];
        each(data.items, function (item, next) {
          app.unlock(keys.enc, keys.mac, item.id, item.blob, function (words) {
            try { records.push(JSON.parse(words)); } catch (e) { app.log('sync: a record could not be opened'); }
            next();
          });
        }, function () {
          if (S !== mine) { busy = false; return; }
          take(records);
          S.since = data.seq; S.push = !!data.push; save();
          if (data.more) return round([]);
          pack(function (next) {
            if (next.length) return round(next);
            busy = false; problem = ''; S.last = app.now(); S.joined = false; save(); app.changed();
            if (again) sync();
          });
        });
      });
    }
    function pack(done) { // the next lot to send, locked
      var have = compare(), lot = [], size = 0, out = [];
      for (var k in S.rec) {
        var r = S.rec[k];
        if (!r.d) continue;
        if (!r.x && !have[k]) { delete r.d; continue; }
        var words = JSON.stringify({ k: k, t: r.t, v: r.x ? null : have[k].v });
        if (words.length > 60000) { delete r.d; app.log('sync: too long to share: ' + k.slice(0, 20)); continue; }
        if (lot.length >= MOST || (lot.length && size + words.length > MOST_SIZE)) break;
        size += words.length; lot.push({ k: k, t: r.t, words: words, v: r.x ? null : have[k].v });
      }
      each(lot, function (p, next) {
        app.hmac(keys.name, null, p.k, function (h) {
          p.id = h.slice(0, 32);
          app.lock(keys.enc, keys.mac, p.id, p.words, function (blob) { p.blob = blob; out.push(p); next(); });
        });
      }, function () { done(out); });
    }
  }

  return {
    state: state, sync: sync,
    begin: function (bytes, more) { start(makeCode(bytes), false, more); save(); sync(); app.changed(); },
    join: function (text, bytes) {
      var code = readCode(text);
      if (!code) { problem = 'That code is not complete, or has a wrong letter.'; app.changed(); return false; }
      start(code, true, bytes); save(); sync(); app.changed();
      return true;
    },
    leave: function () { S = null; keys = null; problem = ''; save(); app.changed(); },
    erase: function (done) { // for every device
      if (!S) return done(false);
      withKeys(function () {
        app.send(address() + '/erase', JSON.stringify({ room: keys.room.slice(0, 32), device: S.device }), keys.auth, function (status) {
          var ok = status === 200 || status === 404;
          if (ok) { S = null; keys = null; problem = ''; save(); } else problem = 'It could not be erased just now. Try again.';
          app.changed(); done(ok);
        });
      });
    },
    // What a device needs to ask the service for reminders (see push.js).
    pass: function (done) { if (!S) return done(null); withKeys(function () { done({ address: address(), room: keys.room.slice(0, 32), device: S.device, auth: keys.auth, enc: keys.enc, mac: keys.mac }); }); },
    // Gone from this device only, to make room: not a removal.
    forget: function (list) { if (S) { list.forEach(function (k) { if (S.rec[k]) S.rec[k].o = 1; }); save(); } }
  };
}
export { create, readCode, showCode, makeCode, noteKey, plain, print, steady };
