// Cálculos del banco: sin pantalla ni base de datos.
const Core = {
  day(d) { return Math.round(Date.parse(d + 'T00:00:00Z') / 864e5) },
  str(n) { return new Date(n * 864e5).toISOString().slice(0, 10) },
  today() { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-') },
  addMonths(d, k) {
    const [y, m, x] = d.split('-').map(Number), last = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 1 + k, Math.min(x, last))).toISOString().slice(0, 10);
  },
  // Acepta 25000, 25 000, 25.000, 25,000.50 y 25.000,50
  num(s) {
    s = String(s ?? '').replace(/[^\d.,-]/g, '').replace(/[.,]+$/, '');
    const m = s.match(/[.,](\d{1,2})$/);
    const n = m ? Number(s.slice(0, m.index).replace(/[.,]/g, '') + '.' + m[1]) : Number(s.replace(/[.,]/g, ''));
    return s && isFinite(n) ? Math.round(n * 100) / 100 : NaN;
  },
  cuota(amt, rate, n) { const r = rate / 1200; return Math.ceil(r ? amt * r / (1 - (1 + r) ** -n) : amt / n) },
  // Qué lugar (cuenta o congelada) sube o baja con cada movimiento
  legs(t, loans) {
    const a = t.amt;
    switch (t.type) {
      case 'gasto': case 'sout': return [[t.acc, -a]];
      case 'sin': case 'ing': case 'sal': case 'ajuste': return [[t.acc, a]];
      case 'tras': return [[t.acc, -a], [t.to, a]];
      case 'cong': return [[t.acc, -a], [t.to, a]];
      case 'desc': return [[t.to, -a], [t.acc, a]];
      case 'pago': { const l = loans.find(l => l.id === t.loan); return l ? [[t.acc, -a], [l.src, a]] : [] }
    }
    return [];
  },
  balances(s, upTo) {
    const B = {}, r = n => Math.round(n * 100) / 100;
    for (const a of s.accs) B[a.id] = a.open;
    for (const v of s.vaults) B[v.id] = 0;
    const add = (p, x) => { if (p in B) B[p] = r(B[p] + x) };
    for (const l of s.loans) if (!upTo || l.d <= upTo) { add(l.src, -l.amt); add(l.dst, l.amt) }
    for (const t of s.tx) if (!upTo || t.d <= upTo) for (const [p, x] of Core.legs(t, s.loans)) add(p, x);
    return B;
  },
  // Interés simple diario sobre lo que falta. Un pago cubre primero interés y luego capital.
  loan(l, tx, asOf) {
    const pays = tx.filter(t => t.type === 'pago' && t.loan === l.id && t.d <= asOf).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.at - b.at);
    let bal = l.amt, int = 0, paid = 0, intPaid = 0, i = 0, closed = null;
    const covered = () => Math.min(l.n, Math.floor(paid / l.cuota + 1e-9));
    const due = () => Core.addMonths(l.d, Math.min(covered() + 1, l.n));
    let dd = Core.day(due());
    const end = Core.day(asOf);
    for (let d = Core.day(l.d); d <= end; d++) {
      if (d > Core.day(l.d) && bal > 0) int += bal * (l.rate + (d > dd ? l.mora : 0)) / 36500;
      while (i < pays.length && Core.day(pays[i].d) <= d) {
        const p = pays[i++].amt; paid += p;
        if (p >= Math.ceil(bal + int - 1e-6)) { intPaid += p - bal; bal = 0; int = 0; closed = Core.str(d) }
        else { const x = Math.min(p, int); int -= x; intPaid += x; bal -= p - x }
        dd = Core.day(due());
      }
    }
    const owed = bal > 0 ? Math.ceil(bal + int - 1e-6) : 0;
    return { bal, int, owed, paid, intPaid, closed, covered: covered(), due: due(), late: owed ? Math.max(0, end - dd) : 0, next: covered() >= l.n - 1 ? owed : Math.min(l.cuota, owed) };
  },
  // Cobros automáticos pendientes hasta hoy
  autopay(s, today, known) {
    const out = [], w = { ...s, tx: [...s.tx] };
    for (const l of s.loans.filter(l => l.auto)) for (let k = 1; k <= l.n; k++) {
      const d = Core.addMonths(l.d, k), id = l.id + '-c' + k;
      if (d > today) break;
      if (l.autoFrom && d < l.autoFrom) continue;
      if (known.has(id)) continue;
      const st = Core.loan(l, w.tx, d);
      if (!st.owed || st.covered >= k) continue;
      const amt = k === l.n ? st.owed : Math.min(l.cuota, st.owed);
      if (Core.balances(w)[l.dst] < amt || Core.loan(l, w.tx, today).owed < amt) break;
      const t = { id, type: 'pago', loan: l.id, acc: l.dst, amt, d, at: Date.now() + k, note: 'Cobro automático, cuota ' + k };
      w.tx.push(t); out.push(t);
    }
    return out;
  },
  // Remitentes exactos de cada banco: cualquier otro se ignora
  BANKS: {
    bcr: { name: 'BCR', entity: /banco de costa rica|bcr/i, from: ['bcrtarjestcta@bancobcr.com', 'mensajero@bancobcr.com', 'bcrnotificacion@bancobcr.com', 'tucan@bancobcr.com'],
      q: '(from:bcrtarjestcta@bancobcr.com) OR (from:mensajero@bancobcr.com subject:(SINPEMOVIL OR transferencia)) OR (from:BCRNotificacion@bancobcr.com subject:transacción) OR (from:tucan@bancobcr.com)' },
    bn: { name: 'Banco Nacional', entity: /banco nacional/i, from: ['bncontacto@bncr.fi.cr'],
      q: '(from:bncontacto@bncr.fi.cr subject:(voucher OR sinpe OR transferencia OR transacción))' }
  },
  bankOf(sender) { const s = String(sender || '').toLowerCase().replace(/^.*<([^>]+)>.*$/, '$1').trim(); return Object.keys(Core.BANKS).find(k => Core.BANKS[k].from.includes(s)) },
  // Colilla de pago: lo que cae en la cuenta es el total a pagar
  salary(subject, body) {
    const one = body.replace(/[*|]/g, ' ').replace(/\s+/g, ' '), amt = Core.num(one.match(/Total a pagar: ?₡? ?([\d.,]+)/i)?.[1]), f = one.match(/Emitida el (\d{2})\/(\d{2})\/(\d{4})/i);
    return { type: 'sal', amt, d: f ? f[3] + '-' + f[2] + '-' + f[1] : null, note: ('Salario ' + (subject.split(':')[1] || '').trim().toLowerCase()).trim(), review: !(amt > 0) };
  },
  // Convierte un aviso en movimiento. {skip} no es plata que se movió; {review} hay que completarlo a mano.
  mail(subject, body) {
    const t = body.replace(/\*/g, '').replace(/\|/g, ' ').replace(/[ \t\u00a0]+/g, ' '), one = t.replace(/\s+/g, ' ');
    const iso = (d, m, y) => (y.length === 2 ? '20' + y : y) + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0');
    const f = one.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/), d = f ? iso(f[1], f[2], f[3]) : null;
    const tidy = s => (s || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    const get = r => tidy(one.match(r)?.[1]);
    const words = s => tidy(s).toUpperCase().split(' ').sort().join(' ');
    const row = body.match(/\|\s*(\d{2})\/(\d{2})\/(\d{4})[^|]*\|[^|]*\|[^|]*\|\s*([\d.,]+)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/);
    if (row) {
      if (!/^aprobad/i.test(row[7])) return { skip: true };
      const r = { type: 'gasto', amt: Core.num(row[4]), note: tidy(row[6]).replace(/ CRI$/, ''), d: iso(row[1], row[2], row[3]) };
      return /colon/i.test(row[5]) ? r : { ...r, amt: NaN, usd: /dol/i.test(row[5]) ? Core.num(row[4]) : null, review: true, note: tidy(r.note + ' (' + row[4] + ' ' + (/dol/i.test(row[5]) ? 'dólares' : row[5]) + ')') };
    }
    if (/voucher/i.test(subject)) {
      const m = one.match(/TOTAL: ?([A-Z]{3}|₡) ?([\d.,]+)/), w = one.match(/ en (.+?) el (\d{1,2}) de ([a-záéíóú]+) de (\d{4})/i);
      const mm = w && ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'].indexOf(w[3].toLowerCase().replace('septiembre', 'setiembre')) + 1;
      const r = { type: 'gasto', note: tidy(w?.[1]).replace(/ CRI$/, ''), d: mm ? iso(w[2], String(mm), w[4]) : null, amt: m && /CRC|₡/.test(m[1]) ? Core.num(m[2]) : NaN };
      if (m && !(r.amt > 0)) r.note = tidy(r.note + ' (' + m[2] + ' ' + m[1] + ')');
      return r.amt > 0 && r.d && /comprobante de ?compra/i.test(one) ? r : { ...r, review: true };
    }
    const own = words(get(/Estimado ?\(a\): ?(.+?) Le informamos/i)), dest = get(/Nombre cliente destino: ?(.+?) Entidad destino/i), ent = get(/Entidad destino: ?(.+?) Monto/i);
    const amt = Core.num(one.match(/Monto(?: debitado)?: ?(?:₡|CRC)? ?([\d.,]+)/i)?.[1] || one.match(/Monto debitado ?₡ ?([\d.,]+)/i)?.[1]);
    const self = !!own && words(dest) === own, usd = /Monto[^.]{0,20}(\$|USD|d[oó]lar)/i.test(one);
    const fin = r => amt > 0 && !usd && d ? r : { ...r, amt: NaN, review: true };
    if (/debitado de su cuenta/i.test(one)) { const why = get(/Motivo: ?(.+?) Esta transacci/i); return fin({ type: 'sout', amt, d, note: tidy(dest + (why && !/^transferencia sinpe$/i.test(why) ? ', ' + why : '')), entity: self ? ent : null }) }
    if (/acreditado en su cuenta/i.test(one)) return fin({ type: /sinpe m/i.test(one) ? 'sin' : 'ing', amt, d, note: self ? 'Desde ' + ent : tidy(get(/(?:Nombre cliente origen|Descripci[oó]n): ?(.+?) (?:Entidad|Monto|Esta transacci)/i)) || 'Transferencia recibida', entity: self ? ent : null });
    if (/transferencia entre cuentas/i.test(one)) return fin({ type: 'sout', amt, d, note: get(/Cuenta destino ?CR\d{20} ?(.+?) Monto debitado/i) || 'Transferencia BCR' });
    if (/dep[oó]sito a su cuenta/i.test(one)) { const x = Core.num(one.match(/Monto[^\d]{0,25}([\d.,]+)/i)?.[1]); return x > 0 && d ? { type: 'ing', amt: x, d, note: 'Depósito en punto Tucán' } : { type: 'ing', amt: NaN, d, note: 'Depósito en punto Tucán', review: true } }
    return { review: true, type: 'gasto', amt: NaN, d, note: tidy(subject) };
  },
  // Lee el texto de un aviso del banco
  sms(s) {
    const N = '(\\d[\\d.,]*)', t = s.replace(/\s+/g, ' ');
    const m = t.match(new RegExp('(?:CRC|₡|¢|colones)\\s*' + N, 'i')) || t.match(new RegExp(N + '\\s*(?:CRC|₡|colones)', 'i'));
    const usd = !m && /USD|\$|d[oó]lares/i.test(t);
    const m2 = m || (!usd && t.match(new RegExp('monto(?: de)?:?\\s*' + N, 'i')));
    const inn = /recib|acredit|dep[oó]sito|a su favor/i.test(t), out = /sinpe|transfer|envi/i.test(t), buy = /compra|comercio|tarjeta|autorizad/i.test(t);
    const type = buy ? 'gasto' : inn ? (out ? 'sin' : 'ing') : out ? 'sout' : 'gasto';
    const who = t.match(type === 'gasto' ? /(?:comercio:?|compra en| en) ([A-ZÁÉÍÓÚÑ0-9][\wÁÉÍÓÚÑáéíóúñ&*' -]{2,40}?)(?= por| el | con | monto|[.,;]|$)/ : type === 'sout' ? / a ([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ ]{3,45}?)(?= por| el | con |[.,;]|$)/ : / de ([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ ]{3,45}?)(?= por| el | con | a su|[.,;]|$)/);
    return { type, amt: m2 ? Core.num(m2[1]) : NaN, usd, note: who ? who[1].trim() : '' };
  }
};
if (typeof module !== 'undefined') module.exports = Core;
