// sw.js - percubaan sahaja (skop /cuba-checklist/). Rangkaian dahulu supaya versi baharu terus nampak; cache bila tiada line.
const CACHE = 'cuba-checklist-__VERSI__';
const FAIL = __SENARAI__;
self.addEventListener('install', (e) => e.waitUntil((async () => { const c = await caches.open(CACHE); await Promise.all(FAIL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))); await self.skipWaiting(); })()));
self.addEventListener('activate', (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('cuba-checklist-') && k !== CACHE) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || /^\/(api|auth|public\/api)\//.test(u.pathname)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try { const r = await fetch(e.request); if (r.ok && r.type === 'basic') c.put(e.request, r.clone()); return r; } catch { return (await c.match(e.request, { ignoreSearch: true })) || Response.error(); }
  })());
});
