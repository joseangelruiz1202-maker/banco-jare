const V = 'jare-4', F = ['./', 'index.html', 'local.js', 'core.js', 'app.js', 'manifest.json', 'marca.jpg', 'icono-180.png', 'icono-192.png', 'icono-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(F)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
// Primero la red, para recibir mejoras; sin internet, lo guardado
self.addEventListener('fetch', e => { if (e.request.method === 'GET') e.respondWith((e.request.url.startsWith(self.location.origin) ? fetch(e.request.url, { cache: 'no-cache' }) : fetch(e.request)).then(r => { if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(V).then(k => k.put(e.request, c)) } return r }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error()))) });
