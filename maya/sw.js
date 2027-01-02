/* Keeps Maya opening offline. Bump VERSION when files change,
   Elena's and MahAi's shared ones included. It also shows reminders while she is closed.
   Elena, Elena GF, Quill, Hush and Lab share this site, so only ever touch caches whose name starts with "maya-". */
import { openDB } from './src/storage.js';
import { unlock } from '../mahai/src/locks.js';

const VERSION = 'maya-v20';
const FILES = ['./', 'index.html', 'src/main.js', 'src/storage.js', 'src/portrait.js', 'src/haiku.js', 'src/tidy.js', 'src/together.js', 'src/sync.js', 'src/step.js', 'src/instep.js', 'src/tasks.js', 'src/reminders.js', 'src/things.js', 'src/attach.js', 'src/notes.js', 'src/quill.js', 'src/look.css', 'face/portrait.webp', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png',
  '../elena/src/style.css', '../elena/src/gemini.js',
  '../mahai/src/schedule.js', '../mahai/src/words.js', '../mahai/src/locks.js'];

self.addEventListener('install', event => event.waitUntil(
  caches.open(VERSION)
    .then(cache => cache.addAll(FILES.map(file => new Request(file, { cache: 'reload' }))))
    .then(() => self.skipWaiting())
));

self.addEventListener('activate', event => event.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith('maya-') && key !== VERSION).map(key => caches.delete(key))))
    .then(() => self.clients.claim())
));

// Check the site first so updates show straight away; use the saved copy when offline.
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(new Request(request.url, { cache: 'no-cache', credentials: 'same-origin' })).then(response => {
      if (response.ok) { const copy = response.clone(); event.waitUntil(caches.open(VERSION).then(cache => cache.put(request, copy))); }
      return response;
    }).catch(() => caches.open(VERSION).then(cache => cache.match(request, { ignoreSearch: true })).then(hit => hit || Response.error()))
  );
});

async function remind() {
  const shown = [];
  try {
    const pass = (await (await openDB()).get('settings', 'pass')).value;
    const response = await fetch(`${pass.address}/due`, { method: 'POST', signal: AbortSignal.timeout(12000), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pass.auth}` }, body: JSON.stringify({ room: pass.room, device: pass.device }) });
    for (const { id, blob } of (await response.json()).items) {
      const said = await unlock(pass.enc, pass.mac, id, blob);
      if (said) shown.push({ id, ...JSON.parse(said) });
    }
  } catch (error) { console.warn(error); }
  // Apple takes the permission away from an app that is woken and shows nothing.
  if (!shown.length) shown.push({ id: 'due', title: 'Maya', text: 'A reminder is due. Open Maya to see it.' });
  await Promise.all(shown.map(s => self.registration.showNotification(s.title, { body: s.text, tag: s.id, icon: 'icons/icon-192.png' })));
}
self.addEventListener('push', event => event.waitUntil(remind()));
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => list[0] ? list[0].focus() : self.clients.openWindow('./')));
});
