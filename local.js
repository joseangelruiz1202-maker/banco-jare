// Guarda todo en este teléfono, sin servidor
window.JARE_V = 143; window.JARE_T = '14.3.1';
{
const KEY = 'jare:', subs = [], merge = (a, b) => { for (const k in b) a[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' ? merge(a[k], b[k]) : b[k]; return a };
const read = id => { const s = localStorage.getItem(KEY + id); return s ? JSON.parse(s) : undefined };
const snap = () => ({ docs: Object.keys(localStorage).filter(k => k.startsWith(KEY)).sort().map(k => ({ id: k.slice(KEY.length), exists: true, data: () => JSON.parse(localStorage.getItem(k)) })), metadata: { fromCache: false, hasPendingWrites: false } });
const tell = () => subs.forEach(f => f(snap()));
const save = (id, x) => { try { localStorage.setItem(KEY + id, JSON.stringify(x)) } catch { throw { code: 'quota_exceeded' } } tell() };
const doc = id => ({ get: async () => ({ exists: read(id) !== undefined, data: () => read(id) }), set: async x => save(id, x), update: async x => { const d = read(id); if (!d) throw { code: 'invalid_argument' }; save(id, merge(d, x)) } });
const down = (blob, name) => { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 6e4) };
const file = (b64, name, type) => new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, { type });
async function give(files, title) { if (navigator.canShare?.({ files })) try { await navigator.share({ files, title }); return } catch (e) { if (e.name === 'AbortError') throw { say: 'No se compartió.' } } files.forEach(f => down(f, f.name)) }
const api = { db: { collection: () => ({ doc, onSnapshot: f => { subs.push(f); setTimeout(() => f(snap())) } }) }, user: { id: async () => 'yo' }, downloads: { save: x => give([new File([x.data], x.filename, { type: /json$/.test(x.filename) ? 'application/json' : 'text/csv' })], x.filename) } };
window.claude = { use: async n => api[n] ?? null };
window.JARE_LOCAL = { share: (title, lines, img, name, extra) => give([file(img.split(',')[1], name, 'image/jpeg'), ...extra.map(x => file(x.content, x.filename, x.mimeType))], title) };
addEventListener('storage', tell); navigator.storage?.persist?.();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => { });
}
