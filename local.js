// Guarda todo en este teléfono, sin servidor
window.JARE_V = 167; window.JARE_T = '14.12.2.5';
{
const KEY = 'jare:', subs = [], merge = (a, b) => { for (const k in b) a[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' ? merge(a[k], b[k]) : b[k]; return a };
const read = id => { const s = localStorage.getItem(KEY + id); return s ? JSON.parse(s) : undefined };
const snap = () => ({ docs: Object.keys(localStorage).filter(k => k.startsWith(KEY)).sort().map(k => ({ id: k.slice(KEY.length), exists: true, data: () => JSON.parse(localStorage.getItem(k)) })), metadata: { fromCache: false, hasPendingWrites: false } });
const tell = () => subs.forEach(f => f(snap()));
// Segundo guardado: una copia completa en la base de datos del teléfono, más una por día (14 días). Si lo principal aparece vacío, se recupera sola
const MIO = k => k.startsWith(KEY) || k.startsWith('banco_'), todo = () => Object.fromEntries(Object.keys(localStorage).filter(MIO).map(k => [k, localStorage.getItem(k)]));
const idb = () => new Promise((ok, no) => { const q = indexedDB.open('pvcj', 1); q.onupgradeneeded = () => q.result.createObjectStore('c'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error) });
const tr = async (mode, f) => { const b = await idb(); try { return await new Promise((ok, no) => { const t = b.transaction('c', mode), q = f(t.objectStore('c')); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error) }) } finally { b.close() } };
const hoy = () => { const d = new Date(); return 'd-' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') };
let mt, wiping = false; const mirror = async () => { clearTimeout(mt); if (wiping || !localStorage.getItem(KEY + 'cfg')) return; const x = { at: Date.now(), d: todo() }; try { await tr('readwrite', o => { o.put(x, 'ult'); o.put(x, hoy()) }); const K = (await tr('readonly', o => o.getAllKeys())).filter(k => /^d-/.test(k)).sort(); if (K.length > 14) await tr('readwrite', o => { K.slice(0, -14).forEach(k => o.delete(k)) }) } catch (e) { console.warn(e) } };
const vuelve = d => { for (const k of Object.keys(localStorage)) if (MIO(k) && !(k in d)) localStorage.removeItem(k); for (const k in d) if (MIO(k)) localStorage.setItem(k, d[k]) };
const listo = Promise.race([(async () => { if (localStorage.getItem(KEY + 'cfg')) { mirror(); return } try { const u = await tr('readonly', o => o.get('ult')); if (u?.d?.[KEY + 'cfg'] && !localStorage.getItem(KEY + 'cfg')) { vuelve(u.d); location.reload(); await new Promise(() => { }) } } catch (e) { console.warn(e) } })(), new Promise(ok => setTimeout(ok, 4000))]);
addEventListener('pagehide', mirror); document.addEventListener('visibilitychange', () => { if (document.hidden) mirror() });
const save = (id, x) => { try { localStorage.setItem(KEY + id, JSON.stringify(x)) } catch { throw { code: 'quota_exceeded' } } clearTimeout(mt); mt = setTimeout(mirror, 1200); tell() };
const doc = id => ({ get: async () => ({ exists: read(id) !== undefined, data: () => read(id) }), set: async x => save(id, x), update: async x => { const d = read(id); if (!d) throw { code: 'invalid_argument' }; save(id, merge(d, x)) } });
const down = (blob, name) => { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 6e4) };
const file = (b64, name, type) => new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, { type });
async function give(files, title) { if (navigator.canShare?.({ files })) try { await navigator.share({ files, title }); return } catch (e) { if (e.name === 'AbortError') throw { say: 'No se compartió.' } } files.forEach(f => down(f, f.name)) }
const api = { db: { collection: () => ({ doc, onSnapshot: f => { subs.push(f); setTimeout(() => f(snap())) } }) }, user: { id: async () => 'yo' }, downloads: { save: x => give([new File([x.data], x.filename, { type: /json$/.test(x.filename) ? 'application/json' : 'text/csv' })], x.filename) } };
window.claude = { use: async n => { await listo; return api[n] ?? null } };
window.JARE_LOCAL = {
  file: (u8, name, type) => give([new File([u8], name, { type })], name),
  todo, mirror, vuelve: async d => { await mirror(); await tr('readwrite', o => { o.put({ at: Date.now(), d: todo() }, 'antes') }).catch(() => { }); vuelve(d); await mirror() },
  foto: { put: (id, u) => tr('readwrite', o => o.put(u, 'foto:' + id)).then(() => navigator.storage?.persist?.()), get: id => tr('readonly', o => o.get('foto:' + id)), del: id => tr('readwrite', o => { o.delete('foto:' + id) }), todas: async () => { const K = (await tr('readonly', o => o.getAllKeys())).filter(k => k.startsWith('foto:')), R = {}; for (const k of K) R[k.slice(5)] = await tr('readonly', o => o.get(k)); return R } },
  dias: async () => { const K = (await tr('readonly', o => o.getAllKeys())).filter(k => k === 'antes' || /^d-/.test(k)); return Promise.all(K.map(async k => { const x = await tr('readonly', o => o.get(k)); return { k, at: x.at, n: Object.keys(x.d).length } })) }, dia: async k => (await tr('readonly', o => o.get(k)))?.d,
  wipe: async () => { wiping = true; clearTimeout(mt); await tr('readwrite', o => { o.clear() }).catch(() => { }) },
  share: (title, lines, img, name, extra) => give([file(img.split(',')[1], name, 'image/jpeg'), ...extra.map(x => file(x.content, x.filename, x.mimeType))], title) };
addEventListener('storage', tell); navigator.storage?.persist?.();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => { });
}
