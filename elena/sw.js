/* Keeps Elena opening offline (the models themselves are kept by the page). Bump VERSION when files change.
   Quill, Hush and Lab share this site, so only ever touch caches whose name starts with "elena-". */
const VERSION = 'elena-v7';
const FILES = ['./', 'index.html', 'src/main.js', 'src/face.js', 'src/gemini.js', 'src/deepseek.js', 'face/portrait.webp', 'face/moves.webp', 'src/style.css', 'src/storage.js', 'vendor/web-llm.js',
  'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png'];

self.addEventListener('install', event => event.waitUntil(
  caches.open(VERSION)
    .then(cache => cache.addAll(FILES.map(file => new Request(file, { cache: 'reload' }))))
    .then(() => self.skipWaiting())
));

self.addEventListener('activate', event => event.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith('elena-') && key !== VERSION).map(key => caches.delete(key))))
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
