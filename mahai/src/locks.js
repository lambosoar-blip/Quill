// Locking and unlocking with the browser's own cryptography: AES-256-CBC, then HMAC-SHA256 over the result and the record's number.
const text = new TextEncoder(), words = new TextDecoder('utf-8', { fatal: true });
const fromHex = hex => Uint8Array.from(hex.match(/../g) || [], pair => parseInt(pair, 16));
const toHex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
const join = (...parts) => { const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all; };
const base64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
const signKey = bytes => crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
const lockKey = hex => crypto.subtle.importKey('raw', fromHex(hex), 'AES-CBC', false, ['encrypt', 'decrypt']);

export const dice = count => [...crypto.getRandomValues(new Uint8Array(count))];
export const hmac = async (keyHex, code, said) => toHex(await crypto.subtle.sign('HMAC', await signKey(keyHex ? fromHex(keyHex) : text.encode(code)), text.encode(said)));
export async function lock(enc, mac, id, said) {
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const body = join(Uint8Array.of(1), iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, await lockKey(enc), text.encode(said))));
  return base64(join(body, new Uint8Array(await crypto.subtle.sign('HMAC', await signKey(fromHex(mac)), join(body, text.encode(id))))));
}
export async function unlock(enc, mac, id, blob) { // null when it was not locked with these keys
  try {
    const all = Uint8Array.from(atob(blob), c => c.charCodeAt(0)), body = all.subarray(0, -32);
    if (all.length < 65 || all[0] !== 1 || !(await crypto.subtle.verify('HMAC', await signKey(fromHex(mac)), all.subarray(-32), join(body, text.encode(id))))) return null;
    return words.decode(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: body.subarray(1, 17) }, await lockKey(enc), body.subarray(17)));
  } catch { return null; }
}
