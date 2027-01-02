const V = 402, F = ['./', 'index.html', 'local.js', 'core.js', 'app.js', 'manifest.json', 'novedades.json', 'logo.webp', 'logo-v.webp', 'icono-180.png', 'icono-pv.png', 'guia-icono.html', 'manifest-m.json', 'logo-h.webp', 'logo-oficial.webp', 'fondo-pv.webp', 'icono-192.png', 'icono-512.png'];
const SELLO = ['./', 'index.html', 'local.js', 'core.js', 'app.js', 'novedades.json'];
// Cada versión se guarda aparte. La app usa la que dice 'jare-cfg' y solo cambia cuando la persona toca Actualizar
const cfg = () => caches.open('jare-cfg'), usada = async () => { const r = await (await cfg()).match('v'); return r ? r.text() : null };
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open('jare-' + V);
  // Cada archivo trae su número. Si el servidor todavía da uno viejo, espera y lo vuelve a pedir: nunca quedan mezclados
  // Baja todo a la vez y sigue donde quedó: lo que ya bajó completo de esta versión no se vuelve a pedir
  // Un archivo que se queda pegado se corta a los 25 segundos y se pide otra vez. Si falta espacio, se borran las versiones viejas que ya no se usan
  const pide = async (u, i) => { const a = new AbortController(), t = setTimeout(() => a.abort(), 25000); try { const r = await fetch(u + '?v=' + V + (i ? '-' + i : ''), { cache: 'reload', signal: a.signal }); if (!r.ok) return null; const b = await r.arrayBuffer(); return new Response(b, { headers: { 'Content-Type': r.headers.get('Content-Type') || '' } }) } catch { return null } finally { clearTimeout(t) } };
  const mete = async (u, r) => { try { await c.put(u, r.clone()) } catch (e) { const us = await usada(); for (const k of await caches.keys()) if (/^jare-\d+$/.test(k) && k !== us && k !== 'jare-' + V) await caches.delete(k); await c.put(u, r) } };
  const uno = async u => { if (await c.match(u)) return; const se = SELLO.includes(u); for (let i = 0; i < (se ? 6 : 3); i++) { if (i) await new Promise(z => setTimeout(z, 3000)); const r = await pide(u, i); if (!r) continue; if (se) { const t = await r.clone().text(); if (!(u === 'novedades.json' ? (x => { try { return JSON.parse(x).v === V } catch { return false } })(t) : new RegExp('V(?: = )?' + V + '\\b').test(t))) continue } return mete(u, r) }
    // Un logo o un fondo que no bajó no detiene la actualización: se usa el que ya está en el teléfono
    if (!se) { const us = await usada(), r = us && await (await caches.open(us)).match(u); if (r) return mete(u, r) } throw Error(u) };
  const G = [...F]; await Promise.all([0, 1, 2, 3, 4].map(async () => { while (G.length) await uno(G.shift()) }));
  await c.put('lista', new Response('ok')); await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  let u = await usada(); if (!u || !(await caches.has(u))) { u = 'jare-' + V; await (await cfg()).put('v', new Response(u)) }
  // Guarda la que se usa y las más nuevas: el botón Actualizar puede estar esperando una de esas
  const nu = +u.slice(5), L = (await caches.keys()).filter(k => /^jare-\d+$/.test(k)).sort((a, b) => b.slice(5) - a.slice(5)); let q = 0; for (const k of L) if (k !== u && (+k.slice(5) < nu || ++q > 4)) await caches.delete(k);
  await caches.delete('jare-letra');
  await self.clients.claim();
  // Un Safari con una versión vieja tapaba la página del ícono nuevo: al llegar esta versión, se vuelve a abrir sola
  for (const w of await self.clients.matchAll({ type: 'window' })) if (/guia-icono/.test(w.url)) w.navigate(w.url).catch(() => { });
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (/[?&](nc=|v=\d+-p)/.test(e.request.url)) return;   // preguntas al servidor por la última versión: nunca se contestan con lo guardado
  const mine = e.request.url.startsWith(self.registration.scope);
  if (!mine || /\/(?:guia[\w-]*\.(?:mp4|jpg)|videos\.json)(\?|$)/.test(e.request.url)) return;   // lo único de afuera es la conexión con el correo, y es opcional
  e.respondWith((async () => {
    const u = await usada(), r = u && await (await caches.open(u)).match(e.request.mode === 'navigate' ? /guia-icono/.test(e.request.url) ? 'guia-icono.html' : 'index.html' : e.request, { ignoreSearch: true });
    return r || fetch(e.request);
  })());
});

// El número del ícono sube uno con cada aviso que llega. Al abrir la app se pone el real
const suma = async () => { try { const c = await cfg(), r = await c.match('n'), n = r ? +await r.text() : 0; if (n < 0 || !self.navigator.setAppBadge) return; await c.put('n', new Response(String(n + 1))); await self.navigator.setAppBadge(n + 1) } catch { } };
// Aviso de correo: llega cifrado y solo se abre aquí
self.addEventListener('push', e => { let d = {}; try { d = e.data.json() } catch { } e.waitUntil(Promise.all([suma(), self.registration.showNotification(d.t || 'Mi correo', { body: d.b || 'Tenés correo nuevo', icon: 'icono-192.png', badge: 'icono-192.png', tag: d.i || undefined, data: d.i || '' })])) });
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil((async () => { const L = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); if (L[0]) { L[0].postMessage({ cor: 1 }); return L[0].focus() } return self.clients.openWindow('./?c=1') })()) });
