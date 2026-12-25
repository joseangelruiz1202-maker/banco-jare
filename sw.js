const V = 132, F = ['./', 'index.html', 'local.js', 'core.js', 'app.js', 'manifest.json', 'novedades.json', 'marca.jpg', 'icono-180.png', 'icono-192.png', 'icono-512.png'];
// Cada versión se guarda aparte. La app usa la que dice 'jare-cfg' y solo cambia cuando la persona toca Actualizar
const cfg = () => caches.open('jare-cfg'), usada = async () => { const r = await (await cfg()).match('v'); return r ? r.text() : null };
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open('jare-' + V);
  for (const u of F) { const r = await fetch(u + '?v=' + V, { cache: 'reload' }); if (!r.ok) throw Error(u); await c.put(u, r) }
  await c.put('lista', new Response('ok')); await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  let u = await usada(); if (!u || !(await caches.has(u))) { u = 'jare-' + V; await (await cfg()).put('v', new Response(u)) }
  for (const k of await caches.keys()) if (/^jare-\d+$/.test(k) && k !== u && k !== 'jare-' + V) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const mine = e.request.url.startsWith(self.registration.scope);
  e.respondWith((async () => {
    if (mine) { const u = await usada(), r = u && await (await caches.open(u)).match(e.request.mode === 'navigate' ? 'index.html' : e.request, { ignoreSearch: true }); return r || fetch(e.request) }
    // Letra de Google: con internet la baja, sin internet usa la guardada
    const c = await caches.open('jare-letra'); try { const r = await fetch(e.request); if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r } catch { return await c.match(e.request) || Response.error() }
  })());
});
