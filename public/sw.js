// Caches the app shell so altaria opens instantly and installs as a PWA.
// API calls and audio always go to the network.
const CACHE = 'altaria-v7';
const SHELL = ['/', '/index.html', '/app.js', '/library.js', '/queue.js', '/sound.js', '/style.css', '/manifest.webmanifest',
  '/fonts/Jost-Bold.ttf', '/fonts/Anton-Regular.ttf', '/grain.png', '/room.png', '/wall.png', '/tear.png', '/icons/icon-192.png?v=2', '/icons/icon-512.png?v=2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Network first for the shell, so a deploy shows up on the next load; cache when offline.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request).then((hit) => hit ?? caches.match('/index.html'))));
});
