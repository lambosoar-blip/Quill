// Keeps the coloured notes and Quill's texts in step between the iPhone Maya and Maya OS. Both use this file (a plain script, after
// sync.js). The rule above all others: never lose words.
//
// A note or a text is a "thing". Each device writes only records of its own about it, in a locker beside the conversation's (sync.js
// with `label`), so no device ever overwrites what another one sent. Together these records are its "lane":
//   q:<thing>:<device>         what it is: v (how many changes of each device are in it), at, t (title), and the words or the list of parts
//   q:<thing>:<device>:<slot>  one part of the words, 1,500 to 6,000 letters, so that a change in a novel sends a page and not the novel
// s: is a note, q: a text. From v a device sees what happened, whatever the clocks say: if the other version has all the changes of
// this one and more, it takes its place; if both have something that the other lacks, both are kept, the later one in its place and
// the other beside it. Both devices come to the same result by themselves. A removal is a version too, and never beats a change.
//
// An adapter tells how the things are kept here (notes.js and quill.js on the iPhone, shell/step.js in Maya OS):
//   list(known)        what there is now: { items: [{ l, m, busy, empty }], gone: [l], lost: [l] }. l is its name here, m changes when it changes
//   read(l)            { body, words, title, at, made }, or null
//   write(l, x, info)  takes over a version; l is null for a new one. { l, m, body, words }, or 'hold' while the user is in it
//   remove(l, info)    true, or 'hold'
//   same(a, b)         true: nothing to do; 'newest': the same words with another look; false
//   id(l)              the name for a new thing
//   keeps              of two texts with the same words that meet for the first time, the one here stays
/* global globalThis */
(function (root) {
'use strict';
const Sync = root.MayaSync, print = Sync.print, steady = Sync.steady, DAY = 864e5;
const LEAST = 1500, MOST = 6000, SHORT = 12000, MOST_THING = 4e6, MOST_ALL = 36e6; // bytes; the service holds 60 MB for a locker, locked

const leq = (a, b) => Object.keys(a).every(d => a[d] <= (b[d] || 0));
const both = (a, b) => { const v = { ...a }; for (const d in b) v[d] = Math.max(v[d] || 0, b[d]); return v; };
const weigh = text => { let n = text.length; for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); if (c > 127) n += c > 2047 ? 2 : 1; } return n; };

// Cuts a text where a paragraph ends, at places that the words themselves decide, so that a change moves no cut but its own.
function cut(text) {
  const out = [], ends = /<\/(?:p|h[1-6]|li|ul|ol|div|blockquote)>/g; let from = 0, a = 0;
  const upTo = b => { if (b > from) out.push(text.slice(from, b)); from = b; };
  while (a < text.length) {
    const b = ends.exec(text) ? ends.lastIndex : text.length;
    if (b - from > MOST) upTo(a);
    while (b - from > MOST) { const e = from + MOST; upTo(/[\ud800-\udbff]/.test(text[e - 1]) ? e - 1 : e); }
    if (b - from >= LEAST && parseInt(print(text.slice(a, b)).slice(0, 5), 36) % 3 === 0) upTo(b);
    a = b;
  }
  upTo(text.length);
  return out;
}
// The words of a stored text, for comparing: no looks, no spaces, and a picture as its fingerprint.
const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"' };
const words = html => String(html).replace(/<img\b[^>]*?\ssrc="([^"]*)"[^>]*>/g, (all, src) => `\u0001${print(src)}\u0001`).replace(/<[^>]*>/g, '')
  .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(nbsp|amp|lt|gt|quot));/gi, (all, n, x, e) => (e ? ENT[e.toLowerCase()] : String.fromCodePoint(+n || parseInt(x, 16) || 32))).replace(/[\s\u200b\ufeff]+/g, '');
const list = parts => (parts ? parts.split(' ').map(p => p.split('.')) : []);

// app: kinds { s, q }, on(kind), load (the state as text, or ''), save(text), shelf { get, put, clear } for the lanes' words, now, log,
// changed, tell(what happened), by ('iPhone' or 'computer'), dice, and what sync.js needs: address, hmac, lock, unlock, send.
function create(app) {
  let state = read(app.load()), have = {}, mine = {}, incoming = {}, outgoing = {}, sweep = new Set();
  let running = null, again = false, ended = null, writing = Promise.resolve(), broken = '', full = false, trouble = '', saved = '', loaded = null;
  function read(text) { let s = null; try { s = JSON.parse(text || 'null'); } catch { app.log('step: the list was damaged'); } return s && s.things ? s : { things: {}, heads: {}, log: [], code: '', dev: '', ready: false, S: null, ended: null }; }
  const things = () => state.things, heads = key => state.heads[key] || {}, name = (key, dev) => `${key}:${dev}`, kind = key => app.kinds[key[0]];
  const copyName = (by, at) => { const d = new Date(at || app.now()), two = n => String(n).padStart(2, '0'); return `${by === 'iPhone' ? 'iPhone' : 'computer'} version, ${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${two(d.getHours())}.${two(d.getMinutes())}`; };

  const sync = Sync.create({
    address: app.address, label: 'maya step ', makes: true, most: 220000, now: app.now, log: app.log, hmac: app.hmac, lock: app.lock, unlock: app.unlock, send: app.send,
    load: () => state.S, save: S => { state.S = S; keep(); }, collect: () => have, apply: arrive,
    owns: k => k.split(':')[2] === state.dev || sweep.has(k.split(':').slice(0, 3).join(':')),
    changed: () => { if (!sync) return; if (!sync.state().busy && ended) { const done = ended; ended = null; done(); } app.changed(); }
  });

  // ---- storage: the words first, then the list that says they are here. If anything fails, the list stays as it was, and it is fetched again.
  function keep() {
    writing = writing.then(async () => {
      if (broken) return;
      for (let all = { ...incoming }; Object.keys(all).length; all = { ...incoming }) {
        for (const n in all) {
          const lane = (await app.shelf.get(n)) || {}, news = all[n];
          if (incoming[n] === news) delete incoming[n];
          for (const slot in news) if (news[slot] === null) delete lane[slot]; else lane[slot] = news[slot];
          await app.shelf.put(n, Object.keys(lane).length ? lane : null);
        }
      }
      for (const n of Object.keys(outgoing)) { const lane = outgoing[n]; delete outgoing[n]; await app.shelf.put(n, lane); }
      if (Object.keys(incoming).length || Object.keys(outgoing).length) return keep(), undefined;
      const text = JSON.stringify(state), rest = text.replace(/"last":\d+/, ''); // the time alone is no reason to write
      if (rest !== saved) { await app.save(text); saved = rest; }
    }).catch(error => { full = error?.name === 'QuotaExceededError' || /full/i.test(error?.message || ''); broken = full ? 'There is no room left here, so notes and texts are not kept in step.' : 'Notes and texts could not be kept here just now. It will try again.'; app.log(`step: ${error}`); app.changed(); });
    return writing;
  }
  function arrive(changes) { // what another device sent; settle() looks at it afterwards
    for (const { k, v } of changes) {
      const [type, id, dev, slot] = k.split(':'), key = `${type}:${id}`, n = name(key, dev);
      if (!app.kinds[type] || !id || !dev || dev === state.dev) continue;
      if (slot !== undefined) (incoming[n] ||= {})[slot] = typeof v === 'string' ? v : null;
      else if (v && v.v) (state.heads[key] ||= {})[dev] = v;
      else if (state.heads[key]) delete state.heads[key][dev];
    }
  }
  async function partsOf(n) { await writing; return (await app.shelf.get(n)) || {}; }
  async function whole(key, dev, head) { // the words of a version, or null as long as a part is missing
    if (head.b !== undefined) return head.b;
    const parts = dev === state.dev ? mine[name(key, dev)] || {} : await partsOf(name(key, dev)); let text = '';
    for (const [slot, h] of list(head.parts)) { if (typeof parts[slot] !== 'string' || print(parts[slot]) !== h) return null; text += parts[slot]; }
    return print(text) === head.h ? text : null;
  }

  // ---- what this device says
  function offer() { // for sync.js
    have = {};
    for (const key in things()) {
      const lane = things()[key].lane; if (!lane) continue;
      const n = name(key, state.dev); have[n] = { v: lane, p: print(steady(lane)), t: lane.at };
      for (const [slot, h] of list(lane.parts)) have[`${n}:${slot}`] = { v: mine[n][slot], p: h, t: lane.at };
    }
  }
  function setLane(key, thing, head, text) {
    const n = name(key, state.dev);
    if (!head) { thing.lane = null; delete mine[n]; outgoing[n] = null; return; }
    let parts = {};
    if (text !== undefined && text.length <= SHORT) head.b = text;
    else if (text !== undefined) { // a part that is still the same keeps its slot, and isn't sent again
      const old = list(thing.lane?.parts), at = new Map(), used = new Set(); let next = 0;
      for (const [slot, h] of old) at.set(h, [...(at.get(h) || []), slot]);
      const now = cut(text).map(t => { const h = print(t), slot = at.get(h)?.shift(); if (slot) used.add(slot); return { t, h, slot }; });
      const free = old.map(p => p[0]).filter(s => !used.has(s));
      for (const p of now) { if (!p.slot) { p.slot = free.shift(); while (!p.slot) { const s = (next++).toString(36); if (!used.has(s) && !old.some(o => o[0] === s)) p.slot = s; } used.add(p.slot); } parts[p.slot] = p.t; }
      head.parts = now.map(p => `${p.slot}.${p.h}`).join(' '); head.h = print(text);
    }
    thing.lane = head; mine[n] = parts; thing.pub = 1; outgoing[n] = Object.keys(parts).length ? parts : null;
  }
  const size = () => { let n = 0; for (const key in state.heads) for (const d in state.heads[key]) n += state.heads[key][d].n || 0; for (const key in things()) n += things()[key].lane?.n || 0; return n; };

  async function publish() {
    for (const key of Object.keys(things())) {
      const t = things()[key], A = kind(key); if (!A || !app.on(key[0])) continue;
      if (t.out || (!t.l && !t.g)) { if (t.lane) setLane(key, t, null); continue; }
      if (t.g && !t.pub && !Object.keys(heads(key)).length) { delete things()[key]; continue; } // nobody ever heard of it
      const others = Object.values(heads(key));
      if (others.some(h => leq(t.v, h.v))) { // another device has all of it. Mine goes after a week, so that going to and fro sends little
        if (t.lane && others.some(h => leq(t.lane.v, h.v) && app.now() - h.at > 7 * DAY)) setLane(key, t, null);
      } else if (!t.lane || steady(t.lane.v) !== steady(t.v)) {
        if (t.g) { setLane(key, t, { v: { ...t.v }, g: 1, at: t.at, t: t.t, by: app.by }); continue; }
        const x = await A.read(t.l); if (!x || print(x.body) !== t.p) continue; // it has changed again just now: next time
        const n = weigh(x.body), no = n > MOST_THING ? 'big' : size() - (t.lane?.n || 0) + n > MOST_ALL ? 'full' : '';
        if (no) { if (t.no !== no) happened({ what: no, kind: key[0], title: t.t }); t.no = no; continue; }
        delete t.no;
        setLane(key, t, { v: { ...t.v }, at: t.at, t: t.t, c: t.c, n, w: t.w, by: app.by }, x.body);
      }
      // What a device left behind that has long been overtaken, such as one that is not used any more.
      for (const d in heads(key)) if (d !== state.dev && !leq(t.v, heads(key)[d].v) && leq(heads(key)[d].v, t.v) && t.lane && app.now() - heads(key)[d].at > 30 * DAY) { sweep.add(name(key, d)); outgoing[name(key, d)] = null; delete state.heads[key][d]; }
    }
    offer();
  }

  // ---- what has changed here
  const bump = t => { t.v = { ...t.v, [state.dev]: (t.v[state.dev] || 0) + 1 }; };
  const note = (t, x, m) => { t.m = m; t.p = print(x.body); t.w = print(x.words); t.t = x.title; t.c = x.made; };
  const unread = new Set(); // changed here, and still being written: nothing may be put over it
  async function look() {
    unread.clear();
    for (const type in app.kinds) {
      if (!app.on(type)) continue;
      const A = app.kinds[type], known = Object.keys(things()).filter(k => k[0] === type), now = await A.list(known.filter(k => things()[k].l).map(k => things()[k].l));
      const items = new Map(now.items.map(i => [i.l, i])), gone = new Set(now.gone || []), lost = new Set(now.lost || []);
      for (const key of known) {
        const t = things()[key], i = items.get(t.l); if (!t.l) continue;
        items.delete(t.l);
        if (t.out) { if (gone.has(t.l)) delete things()[key]; continue; }
        if (gone.has(t.l)) remove(t);
        else if (lost.has(t.l)) await restore(key, t, A);
        else if (i && i.busy && i.m !== t.m) unread.add(key);
        else if (i && !i.busy && !i.empty && i.m !== t.m) {
          const x = await A.read(t.l); if (!x) continue;
          if (print(x.body) !== t.p) { bump(t); t.at = x.at || app.now(); }
          note(t, x, i.m);
        }
      }
      for (const i of items.values()) {
        if (i.busy || i.empty) continue;
        const x = await A.read(i.l); if (!x) continue;
        const key = `${type}:${A.id(i.l)}`, old = things()[key], t = old && !old.l ? old : { v: {} };
        if (old && old.l) continue;
        bump(t); delete t.g; t.l = i.l; t.at = x.at || app.now(); note(t, x, i.m); things()[key] = t;
      }
    }
  }
  function remove(t) { bump(t); t.g = 1; t.l = null; t.at = app.now(); delete t.m; delete t.p; }
  async function restore(key, t, A) { // the storage here lost it, nobody removed it
    const all = [...(t.lane ? [[state.dev, t.lane]] : []), ...Object.entries(heads(key))].filter(([, h]) => !h.g).sort((a, b) => b[1].at - a[1].at);
    for (const [dev, h] of all) {
      const body = await whole(key, dev, h); if (body === null) continue;
      const r = await A.write(null, { body, title: h.t, at: h.at, made: h.c }, { by: h.by, id: key.slice(2), lost: t.l }); if (r === 'hold') return;
      t.l = r.l; t.v = { ...h.v }; t.at = h.at; note(t, { ...r, title: h.t, made: h.c }, r.m); app.log(`step: ${key} was missing and is back`); return;
    }
  }

  // ---- what others have changed
  function happened(x) { x.at = app.now(); state.log = [x, ...(state.log || [])].slice(0, 30); app.tell(x); }
  async function settle() {
    let moved = false;
    for (const key of Object.keys(state.heads)) {
      const A = kind(key); if (!A || !app.on(key[0])) continue;
      for (const dev of Object.keys(heads(key)).sort((a, b) => heads(key)[b].at - heads(key)[a].at)) {
        const h = heads(key)[dev], t = things()[key]; if (!h || t?.out || (t && leq(h.v, t.v))) continue;
        const body = h.g ? '' : await whole(key, dev, h); if (body === null) continue;
        try { if (await take(key, t, h, body, A)) moved = true; } catch (error) { app.log(`step: ${key}: ${error}`); }
      }
    }
    return moved;
  }
  const wait = (t, h) => { t.held = { at: h.at, by: h.by, g: h.g }; return false; };
  async function take(key, t, h, body, A) {
    const x = { body, title: h.t, at: h.at, made: h.c, w: h.w }, info = { by: h.by, id: key.slice(2) };
    if (!t) {
      if (h.g) { things()[key] = { v: { ...h.v }, g: 1, l: null, at: h.at, t: h.t, pub: 1 }; return true; }
      const twin = Object.keys(things()).find(k => { const o = things()[k]; return k[0] === key[0] && k !== key && !/~/.test(k + key) && o.l && !o.pub && !o.out && o.w === h.w && !Object.keys(heads(k)).length; });
      if (twin) { // the same words lie here already and nobody knows of them yet: one thing, not two
        t = things()[twin]; delete things()[twin]; things()[key] = t; t.v = { ...h.v }; if (A.keeps) { bump(t); return true; }
        const ours = await A.read(t.l); if (ours && await A.same(x, ours) === true) return true;
      }
      if (!t) { const r = await A.write(null, x, info); if (r === 'hold') return false; things()[key] = t = { l: r.l, v: { ...h.v }, at: h.at }; note(t, { ...r, title: h.t, made: h.c }, r.m); happened({ what: 'new', kind: key[0], title: h.t, by: h.by }); return true; }
    }
    if (unread.has(key)) return wait(t, h);
    if (leq(t.v, h.v)) { // all of ours is in it
      if (h.g) {
        if (t.l && await A.remove(t.l, info) === 'hold') return wait(t, h);
        if (t.l) happened({ what: 'gone', kind: key[0], title: t.t, by: h.by });
        t.g = 1; t.l = null; delete t.m; delete t.p;
      } else {
        const r = await A.write(t.l || null, x, info); if (r === 'hold') return wait(t, h);
        delete t.g; t.l = r.l; note(t, { ...r, title: r.title || h.t, made: h.c }, r.m);
      }
      delete t.held; t.v = { ...h.v }; t.at = h.at; t.pub = 1; return true;
    }
    // Both have changed.
    const v = both(t.v, h.v);
    if (t.g || h.g) {
      if (t.g && !h.g) { const r = await A.write(null, x, info); if (r === 'hold') return false; delete t.g; t.l = r.l; note(t, { ...r, title: h.t, made: h.c }, r.m); t.at = h.at; }
      if (!(t.g && h.g)) happened({ what: 'stays', kind: key[0], title: t.t || h.t, by: h.by });
      t.v = v; delete t.held; return true;
    }
    const ours = await A.read(t.l);
    if (!ours) { const r = await A.write(t.l, x, info); if (r === 'hold') return wait(t, h); t.l = r.l; note(t, { ...r, title: h.t, made: h.c }, r.m); t.v = v; t.at = h.at; return true; } // not here any more
    if (print(ours.body) !== t.p) return false; // being changed: next time
    const same = await A.same(x, ours), later = t.at > h.at || (t.at === h.at && t.p > print(body));
    if (same === true || (same && later)) { t.v = v; delete t.held; return true; }
    if (same) { const r = await A.write(t.l, x, info); if (r === 'hold') return wait(t, h); note(t, { ...r, title: h.t, made: h.c }, r.m); t.at = h.at; t.v = v; delete t.held; return true; }
    if (!later && A.held && A.held(t.l)) return wait(t, h);
    const lose = later ? { ...x, by: h.by } : { body: ours.body, title: t.t, at: t.at, made: t.c, by: app.by };
    const id = `${key.split('~')[0]}~${print(lose.body)}`, tag = copyName(lose.by, lose.at); let title = `${lose.title} (${tag})`; // the same on both devices
    if (!things()[id] && !Object.keys(heads(id)).length) {
      const r = await A.write(null, { ...lose, title }, { by: lose.by, copy: t.l, tag, id: id.slice(2) });
      if (r === 'hold') return false;
      title = r.title || title;
      things()[id] = { l: r.l, v: { x: 1 }, at: lose.at }; note(things()[id], { ...r, title, made: lose.made }, r.m);
    }
    if (!later) { const r = await A.write(t.l, x, info); if (r === 'hold') return true; note(t, { ...r, title: h.t, made: h.c }, r.m); t.at = h.at; }
    t.v = v; delete t.held; happened({ what: 'both', kind: key[0], title: t.t, copy: title, by: h.by });
    return true;
  }

  // ---- the round
  const trip = () => new Promise(done => { if (!sync.state().on) return done(); ended = done; sync.sync(); if (!sync.state().busy && ended === done) { ended = null; done(); } });
  function cycle() {
    if (running) { again = true; return running; }
    trouble = ''; running = (async () => {
      do {
        again = false; if (broken) break;
        loaded ||= (async () => { saved = JSON.stringify(state).replace(/"last":\d+/, ''); for (const key in things()) if (things()[key].lane) { const n = name(key, state.dev), l = (await app.shelf.get(n)) || {}; if (list(things()[key].lane.parts).every(([s, h]) => typeof l[s] === 'string' && print(l[s]) === h)) mine[n] = l; else things()[key].lane = null; } offer(); })();
        await loaded;
        if (!follow()) break;
        if (!state.ready) { await trip(); if (!sync.state().on || sync.state().problem) break; state.ready = true; }
        // What is said to others is stored here first. Otherwise, after a round that broke off, the same count could stand for two different versions.
        await look(); await settle(); await publish(); await keep(); if (broken) break; await trip(); sweep.clear();
        if (await settle()) { await publish(); await keep(); if (broken) break; await trip(); }
        await keep();
      } while (again);
    })().catch(error => { trouble = `Something went wrong here. It will try again. (${String(error?.message || error).slice(0, 120)})`; app.log(`step: ${error && error.stack || error}`); }).then(() => { running = null; app.changed(); });
    return running;
  }
  // It goes with the sync of the conversation: the same code, on and off together.
  let code = '', lastMain = 0;
  function follow() {
    const on = sync.state().on;
    if (!code) { if (on) sync.leave(); state.ready = false; keep(); return false; }
    if (on && state.code === code) return true;
    if (state.S === null && state.code === code && state.ready) { state.ended = app.now(); state.ready = false; } // ended on another device
    if (state.ended && state.code === code && lastMain < state.ended + 60000) { keep(); return false; }
    if (on) sync.leave();
    if (state.code !== code) { for (const k in things()) { const t = things()[k]; if (t.out) { t.v = {}; } else if (t.g) delete things()[k]; else { t.v = {}; t.at = t.at || 0; delete t.pub; } } }
    state.code = code; state.ended = null; state.ready = false; state.heads = {}; mine = {}; have = {}; incoming = {};
    for (const k in things()) { things()[k].lane = null; delete things()[k].held; }
    state.dev = app.dice(3).map(b => b.toString(16).padStart(2, '0')).join('');
    for (const k in things()) if (!things()[k].out && !Object.keys(things()[k].v).length) bump(things()[k]);
    writing = writing.then(() => app.shelf.clear());
    return sync.join(code, app.dice(8));
  }
  const find = (type, l) => Object.keys(things()).find(k => k[0] === type && things()[k].l === l);
  return {
    cycle, state: () => ({ ...sync.state(), problem: broken || sync.state().problem || trouble, broken: !!broken, full, ready: state.ready }),
    follow(c, last) { code = c || ''; lastMain = last || 0; },
    erase: done => sync.erase(ok => { state.ready = false; state.ended = app.now(); keep(); if (done) done(ok); }),
    // Everything about it forgotten, when the user erases what is here. Nothing counts as removed.
    async reset() { code = ''; sync.leave(); state = read(''); have = {}; mine = {}; incoming = {}; outgoing = {}; writing = writing.then(() => app.shelf.clear()); keep(); await writing; },
    // The user removed it here. Said at once, because from a missing thing alone nobody can tell whether it was removed or lost.
    removed(type, l) { const k = find(type, l); if (k) { if (things()[k].out) delete things()[k]; else remove(things()[k]); keep(); } },
    leaveOut(type, l, yes) { let k = find(type, l); if (!k && yes) { k = `${type}:${app.kinds[type].id(l)}`; things()[k] = { l, v: {} }; } if (!k) return; const t = things()[k]; if (yes) t.out = 1; else if (t.out) { delete t.out; delete t.m; delete t.p; } keep(); },
    of(type, l) { const k = find(type, l), t = k && things()[k]; return t ? { key: k, out: !!t.out, held: t.held || null, no: t.no || '', known: !!t.pub || Object.keys(heads(k)).length > 0 } : null; },
    count: type => Object.keys(things()).filter(k => k[0] === type && things()[k].l && !things()[k].out && !things()[k].no).length,
    held: type => Object.keys(things()).filter(k => k[0] === type && things()[k].held).map(k => ({ l: things()[k].l, title: things()[k].t, ...things()[k].held })),
    log: () => state.log || [], room: () => size() / MOST_ALL, flush: () => writing.then(() => writing), inside: () => state
  };
}
// Runs the rounds of `create`, and starts it again from what is stored when it can't go on. A phone puts a page to sleep in the middle of
// anything: what was being stored breaks off, or a question gets no answer any more. Until then it would stand still for as long as the page lives.
// app: as for create, without load, and with
//   open()     the state as text, from the storage, each time it starts
//   mine()     whether this window is the one that does it (may be left out)
//   still      how long nothing may move before a round counts as stuck
function keeper(app) {
  const STILL = app.still || 170000; let me = null, shown = null, round = null, fails = 0, rest = 0, begun = 0, problem = '', code = '', last = 0, asked = [];
  const over = x => x.over || (app.mine && !app.mine());
  function start(text) { // one life of the engine. When it is over, nothing it still does may reach the storage, the notes or the texts.
    const x = { over: false, beat: app.now() }; x.gone = new Promise(done => { x.end = done; });
    const safe = act => async (...a) => { if (over(x)) throw new Error('stopped'); x.beat = app.now(); const r = await act(...a); if (over(x)) throw new Error('stopped'); x.beat = app.now(); return r; };
    const all = o => { const c = { ...o }; for (const k of ['list', 'read', 'write', 'remove', 'same']) c[k] = safe((...a) => o[k](...a)); return c; }, kinds = {}; for (const k in app.kinds) kinds[k] = all(app.kinds[k]);
    x.step = create({
      ...app, kinds, load: () => text, save: safe(app.save), shelf: { get: safe(n => app.shelf.get(n)), put: safe((n, v) => app.shelf.put(n, v)), clear: safe(() => app.shelf.clear()) },
      send: (url, body, auth, done) => { if (over(x)) return; x.beat = app.now(); app.send(url, body, auth, (status, said) => { if (over(x)) return; x.beat = app.now(); done(status, said); }); },
      changed: () => { if (!x.over) app.changed(); }, tell: y => { if (!x.over) app.tell(y); }, log: l => { if (!x.over && !/stopped/.test(l)) app.log(l); }
    });
    if (code) x.step.follow(code, last);
    for (const [what, a] of asked) x.step[what](...a); // what the user did while the one before could not keep it
    return x;
  }
  function stop() { if (!me) return; me.over = true; me.end(); me = null; round = null; }
  async function ready() { if (me) return me; const text = await app.open(); return me || (me = shown = start(text || '')); }
  function failed(words, full) { problem = words; fails++; rest = fails < 3 && !full ? 0 : app.now() + Math.min(600000, 20000 * 2 ** Math.min(fails, 6)); stop(); app.changed(); if (fails === 1) setTimeout(cycle, 1000); }
  function cycle() {
    if (round && !me && app.now() - begun > STILL) round = null;
    if (round && me && app.now() - me.beat > STILL) { app.log('step: a round stood still, so it starts again'); stop(); }
    if (round) { if (me) me.step.cycle(); return round; }
    if (app.now() < rest) return Promise.resolve();
    begun = app.now(); const before = asked.length, mine = round = (async () => {
      let x; try { x = await ready(); } catch (error) { app.log(`step: ${error}`); round = null; return failed('Notes and texts could not be read here just now. It will try again.'); }
      x.beat = app.now(); x.step.follow(code, last); await Promise.race([x.step.cycle(), x.gone]); if (x.over || me !== x) return;
      if (over(x)) return stop();
      if (round === mine) round = null; const s = x.step.state();
      if (s.broken) return failed(s.problem, s.full); fails = 0; rest = 0; problem = ''; asked.splice(0, before); app.changed();
    })();
    return mine;
  }
  const tell = what => (...a) => { asked.push([what, a]); if (me) me.step[what](...a); }, see = (what, none) => (...a) => shown ? shown.step[what](...a) : none;
  const none = { on: false, code: '', last: 0, busy: false, problem: '', ready: false };
  return {
    cycle, stop, ready: async () => { await ready(); }, follow(c, l) { code = c; last = l; }, state: () => { const s = shown ? shown.step.state() : none; return { ...s, problem: problem || s.problem }; },
    // The page is back from sleep. What was under way then gets a few seconds to show that it is alive.
    wake(grace = 8000) { const x = me, since = app.now(); if (round && x) setTimeout(() => { if (me === x && round && x.beat <= since) { app.log('step: nothing moved after the sleep, so it starts again'); stop(); cycle(); } }, grace); },
    removed: tell('removed'), leaveOut: tell('leaveOut'), of: see('of', null), count: see('count', 0), held: see('held', []), log: see('log', []), room: see('room', 0),
    erase(done) { let said = false; const say = ok => { if (!said) { said = true; if (done) done(ok); } }; ready().then(x => { x.gone.then(() => say(false)); x.step.erase(say); }, () => say(false)); },
    async reset() { asked = []; stop(); code = ''; await (await ready()).step.reset(); stop(); shown = null; problem = ''; },
    flush: async () => { if (me) await me.step.flush(); }, inside: () => shown && shown.step.inside(), engine: () => me
  };
}
root.MayaStep = { create, keeper, cut, words };
})(typeof globalThis !== 'undefined' ? globalThis : this);
