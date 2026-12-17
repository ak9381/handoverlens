// SmartSnagFix service worker: the app shell from the network first (so a deploy shows at once), the cached copy
// when offline; the hand finder (model and WASM) from the cache after its first use. Never the /public/* answers.
const SHELL = 'ssf-shell-v1';
const MODEL = 'ssf-model-v1';
const SHELL_FILES = ['/', '/app.js', '/app.css', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/apple-touch-icon.png',
  '/fonts/atkinson-hyperlegible-next-latin-wght.woff2', '/fonts/atkinson-hyperlegible-mono-latin-wght.woff2'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SHELL && k !== MODEL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/public/')) return; // the network, untouched
  if (url.pathname.startsWith('/mediapipe/')) {
    e.respondWith(caches.open(MODEL).then(async (c) => (await c.match(e.request)) ?? fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; })));
    return;
  }
  const key = url.pathname;
  if (!SHELL_FILES.includes(key) || (e.request.mode === 'navigate' && key !== '/')) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(SHELL).then((c) => c.put(key, copy)); }
    return r;
  }).catch(() => caches.match(key)));
});
