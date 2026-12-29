/* Keeps MahAi opening offline, and shows reminders while she is closed. Bump VERSION when files change.
   Quill, Maya and the others share this site, so only ever touch caches whose name starts with "mahai-". */
import { kept } from './src/store.js';
import { unlock } from './src/locks.js';

const VERSION = 'mahai-v8';
const FILES = ['./', 'src/app.js', 'src/mind.js', 'src/google.js', 'src/search.js', 'src/sync.js', 'src/locks.js', 'src/store.js', 'src/words.js', 'src/files.js', 'src/office.js', 'src/plugins.js', 'src/plugview.js', 'src/audit.js', 'src/ooxml.js', 'src/schedule.js', 'src/plan.js', 'src/planning.js', 'src/planning.css', 'src/rich.js', 'src/push.js', 'src/backup.js', 'src/move.js', 'src/look.css',
  'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png'];

self.addEventListener('install', event => event.waitUntil(
  caches.open(VERSION).then(cache => cache.addAll(FILES.map(file => new Request(file, { cache: 'reload' })))).then(() => self.skipWaiting())
));
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('mahai-') && key !== VERSION).map(key => caches.delete(key)))).then(() => self.clients.claim())
));

// Check the site first so updates show straight away; use the saved copy when offline.
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(new Request(request.url, { cache: 'no-cache', credentials: 'same-origin' })).then(response => {
    if (response.ok) { const copy = response.clone(); event.waitUntil(caches.open(VERSION).then(cache => cache.put(request.url, copy))); }
    return response;
  }).catch(async () => (await caches.match(request.url, { ignoreSearch: true })) || (request.mode === 'navigate' ? caches.match('./') : Response.error())));
});

async function remind() {
  const shown = [];
  try {
    const pass = await kept('pass');
    const response = await fetch(`${pass.address}/due`, { method: 'POST', signal: AbortSignal.timeout(12000), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pass.auth}` }, body: JSON.stringify({ room: pass.room, device: pass.device }) });
    for (const { id, blob } of (await response.json()).items) {
      const said = await unlock(pass.enc, pass.mac, id, blob);
      if (said) shown.push({ id, ...JSON.parse(said) });
    }
  } catch (error) { console.warn(error); }
  // Apple takes the permission away from an app that is woken and shows nothing.
  if (!shown.length) shown.push({ id: 'due', title: 'MahAi', text: 'A reminder is due. Open MahAi to see it.' });
  await Promise.all(shown.map(s => self.registration.showNotification(s.title, { body: s.text, tag: s.id, icon: 'icons/icon-192.png' })));
}
self.addEventListener('push', event => event.waitUntil(remind()));
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => list[0] ? list[0].focus() : self.clients.openWindow('./')));
});
