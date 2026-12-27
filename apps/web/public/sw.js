/*
 * Zornavo service worker — FAQAT statik fayllar keshi (PWA asoslari).
 *
 * Keshlanadi: /_next/static/* (hash'langan JS/CSS/shriftlar — o'zgarmas), ikonkalar va demo muqovalar.
 * HECH QACHON keshlanmaydi: HTML sahifalar (shaxsiy ma'lumot bo'lishi mumkin), API javoblari, boshqa domenlar
 * (API, CDN), audio/HLS segmentlar va shifrlash kalitlari, POST va boshqa GET bo'lmagan so'rovlar.
 */
const VERSION = 'zn-static-v1';
const MAX_ENTRIES = 300;

const isStatic = (url) =>
  url.origin === self.location.origin &&
  (url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/icon.svg' ||
    url.pathname.startsWith('/covers/'));

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (!isStatic(url)) return; // brauzerning odatiy xatti-harakati
  event.respondWith(
    (async () => {
      const cache = await caches.open(VERSION);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      // Faqat muvaffaqiyatli, oddiy (opaque emas) javoblar; `no-store` hurmat qilinadi
      if (
        res.ok &&
        res.type === 'basic' &&
        !/no-store/i.test(res.headers.get('cache-control') || '')
      ) {
        event.waitUntil(cache.put(req, res.clone()).then(() => trim(cache)));
      }
      return res;
    })(),
  );
});
