/* Cooler Inventory service worker: lets the app open without internet.
   App files: network first, so an update reaches everyone at once; the cached copy is used offline.
   Libraries from CDNs (versioned URLs): cache first.
   Firestore and sign-in traffic is never touched; Firestore keeps its own offline queue. */
const VERSION = 'ci-v15';
const BASE = new URL('./', self.location).pathname; // '/' or '/inventory/'
const SHELL = ['', 'index.html', 'app.js', 'app.js?v=15', 'config.js', 'i18n.js', 'xlsx.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'].map(f => BASE + f);
const LIBS = [
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
  'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js'
];
const CDN = /^https:\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|www\.gstatic\.com\/firebasejs|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(SHELL);
    await Promise.all(LIBS.map(u => c.add(new Request(u, { mode: 'cors' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const url = new URL(r.url);
  if (url.origin === location.origin) {
    if (url.pathname.startsWith(BASE + 'v1/')) return;
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      try {
        const res = await fetch(r, { cache: 'no-cache' }); // always check GitHub for a newer file
        if (res.ok) c.put(r.mode === 'navigate' ? BASE + 'index.html' : r, res.clone());
        return res;
      } catch (err) {
        return (await c.match(r.mode === 'navigate' ? BASE + 'index.html' : r, { ignoreSearch: true })) || Response.error();
      }
    })());
  } else if (CDN.test(r.url)) {
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      const hit = await c.match(r);
      if (hit) return hit;
      const res = await fetch(r);
      if (res.ok || res.type === 'opaque') c.put(r, res.clone());
      return res;
    })());
  }
});
