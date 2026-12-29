// A backup: one file with everything worth keeping, locked with a password of the user's own choosing.
// It never holds the keys, the sync code or attached files. Without the password nobody can open it.
import { ymd } from './words.js';

const ROUNDS = 600000; // makes guessing passwords slow
const text = new TextEncoder();
const pack = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
const unpack = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function keyFrom(password, salt, rounds) {
  const start = await crypto.subtle.importKey('raw', text.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, start, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function lockBackup(data, password) { // gives the file
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt, ROUNDS), text.encode(JSON.stringify(data)));
  const file = { about: 'A backup of MahAi. Bring it back in MahAi, with its password.', mahai: 1, rounds: ROUNDS, salt: pack(salt), iv: pack(iv), locked: pack(new Uint8Array(locked)) };
  return new File([JSON.stringify(file)], `MahAi backup ${ymd(Date.now())}.json`, { type: 'application/json' });
}
export async function openBackup(file, password) { // gives { data } or { problem }
  let f, salt, iv, locked;
  try {
    if (file.size > 2e8) throw new Error('size');
    f = JSON.parse(await file.text()); salt = unpack(f.salt); iv = unpack(f.iv); locked = unpack(f.locked);
    if (!(f.rounds >= 1000 && f.rounds <= 5e6)) throw new Error('rounds');
  } catch { return { problem: 'This is not a backup of MahAi, or it is damaged.' }; }
  if (f.mahai !== 1) return { problem: 'This backup comes from a newer MahAi. Update her first.' };
  try {
    return { data: JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt, f.rounds), locked))) };
  } catch { return { problem: 'The password is not right, or the file is damaged.' }; }
}
