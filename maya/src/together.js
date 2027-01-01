// The iPhone's side of sync.js: its locks (the same as in mac/Maya/app/main.m), its storage and its way to the service.
import './sync.js';
import './step.js';

const text = new TextEncoder(), words = new TextDecoder('utf-8', { fatal: true });
const fromHex = hex => Uint8Array.from(hex.match(/../g) || [], pair => parseInt(pair, 16));
const toHex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
const join = (...parts) => { const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all; };
const dice = count => [...crypto.getRandomValues(new Uint8Array(count))];
const signKey = bytes => crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
const lockKey = hex => crypto.subtle.importKey('raw', fromHex(hex), 'AES-CBC', false, ['encrypt', 'decrypt']);
const base64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };

async function lock(enc, mac, id, said) {
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, await lockKey(enc), text.encode(said)));
  const body = join(Uint8Array.of(1), iv, locked);
  return base64(join(body, new Uint8Array(await crypto.subtle.sign('HMAC', await signKey(fromHex(mac)), join(body, text.encode(id))))));
}
async function unlock(enc, mac, id, blob) {
  const all = Uint8Array.from(atob(blob), c => c.charCodeAt(0)), body = all.subarray(0, -32);
  if (all.length < 65 || all[0] !== 1 || !(await crypto.subtle.verify('HMAC', await signKey(fromHex(mac)), all.subarray(-32), join(body, text.encode(id))))) return null;
  return words.decode(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: body.subarray(1, 17) }, await lockKey(enc), body.subarray(17)));
}

const post = patience => (url, body, auth, done) => {
  fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` }, signal: AbortSignal.timeout(patience) })
    .then(async response => [response.status, await response.text()]).catch(() => [0, '']).then(([status, said]) => done(status, said));
};
const locks = {
  hmac: (key, code, said, done) => signKey(key ? fromHex(key) : text.encode(code)).then(k => crypto.subtle.sign('HMAC', k, text.encode(said))).then(h => done(toHex(h))),
  lock: (enc, mac, id, said, done) => { lock(enc, mac, id, said).then(done); },
  unlock: (enc, mac, id, blob, done) => { unlock(enc, mac, id, blob).catch(() => null).then(done); }
};
// The notes and Quill's texts (step.js), with more patience: a novel may take its time on a slow line.
export const createStep = app => globalThis.MayaStep.create({ ...locks, send: post(150000), now: Date.now, log: line => console.warn(line), dice, ...app });
export const { words: bareWords } = globalThis.MayaStep;
// app: collect, apply(changes), owns, waits, changed, and keep(value), which stores what has been shared.
export function createTogether(saved, { keep, ...app }) {
  const sync = globalThis.MayaSync.create({
    ...app, now: Date.now, log: line => console.warn(line), load: () => saved, save: value => keep(value && structuredClone(value)),
    ...locks, send: post(30000)
  });
  return { ...sync, begin: () => sync.begin(dice(24), dice(8)), join: code => sync.join(code, dice(8)) };
}
export const noteKey = globalThis.MayaSync.noteKey;
