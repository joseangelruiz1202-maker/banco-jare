const V = 212, F = ['./', 'index.html', 'local.js', 'core.js', 'app.js', 'manifest.json', 'novedades.json', 'logo.webp', 'logo-v.webp', 'icono-180.png', 'icono-192.png', 'icono-512.png'];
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
  await caches.delete('jare-letra');
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const mine = e.request.url.startsWith(self.registration.scope);
  if (!mine) return;   // lo único de afuera es la conexión con el correo, y es opcional
  e.respondWith((async () => {
    const u = await usada(), r = u && await (await caches.open(u)).match(e.request.mode === 'navigate' ? 'index.html' : e.request, { ignoreSearch: true });
    return r || fetch(e.request);
  })());
});

// Aviso de correo: llega cifrado y solo se abre aquí
self.addEventListener('push', e => { let d = {}; try { d = e.data.json() } catch { } e.waitUntil(self.registration.showNotification(d.t || 'Mi correo', { body: d.b || 'Tenés correo nuevo', icon: 'icono-192.png', badge: 'icono-192.png', tag: d.i || undefined, data: d.i || '' })) });
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil((async () => { const L = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); if (L[0]) { L[0].postMessage({ cor: 1 }); return L[0].focus() } return self.clients.openWindow('./?c=1') })()) });
