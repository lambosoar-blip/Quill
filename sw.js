/* Keeps Quill working offline. Bump VERSION when files change. */
var VERSION = 'quill-v4';
// The proofreader's engine is big and rarely changes, so it lives in its own cache.
var HARPER = 'harper-3.2.0';
var HARPER_FILES = ['vendor/harper/index.js', 'vendor/harper/BinaryModule-DMhzYB6c.js', 'vendor/harper/harper_wasm_bg.wasm'];
var FILES = ['./', 'index.html', 'style.css', 'app.js', 'proof.js', 'docx.js', 'manifest.webmanifest',
  'vendor/jszip.min.js', 'vendor/mammoth.browser.min.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })); })
    .then(function () {
      // fetch the proofreader once; a failure here must not stop Quill from updating
      return caches.open(HARPER).then(function (c) {
        return Promise.all(HARPER_FILES.map(function (f) {
          return c.match(f).then(function (hit) { return hit || c.add(f); });
        }));
      }).catch(function () {});
    })
    .then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return (k.indexOf('quill-') === 0 && k !== VERSION) || (k.indexOf('harper-') === 0 && k !== HARPER); }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// Serve from the cache straight away, refresh the cache in the background.
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.url.indexOf('/vendor/harper/') > 0) {
    e.respondWith(caches.open(HARPER).then(function (cache) {
      return cache.match(req, { ignoreSearch: true }).then(function (hit) {
        return hit || fetch(req).then(function (res) { if (res && res.ok) cache.put(req, res.clone()); return res; });
      });
    }));
    return;
  }
  e.respondWith(caches.open(VERSION).then(function (cache) {
    return cache.match(req, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    });
  }));
});
