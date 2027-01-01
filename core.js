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
      case 'prs': return t.to ? [[t.acc, -a], [t.to, a]] : [[t.acc, -a]];
      case 'abo': return t.to ? [[t.acc, a], [t.to, -a]] : [[t.acc, a]];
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
  // ---- Préstamos a personas: cuotas iguales por semana, quincena o mes ----
  prFechas(f1, freq, n) {
    if (n === 1) return [f1];
    if (freq === 'mes') return Array.from({ length: n }, (_, k) => Core.addMonths(f1, k));
    if (freq === 'sem') return Array.from({ length: n }, (_, k) => Core.str(Core.day(f1) + 7 * k));
    // Quincena: el mismo día y 15 días después dentro del mes (15 y 30, 1 y 16, 10 y 25)
    let y = +f1.slice(0, 4), m = +f1.slice(5, 7), d = +f1.slice(8), D = d >= 30 ? 15 : d > 15 ? d - 15 : d, h = d > 15 ? 1 : 0; const L = [];
    while (L.length < n) { const last = new Date(y, m, 0).getDate(); L.push(y + '-' + String(m).padStart(2, '0') + '-' + String(Math.min(last, h ? D + 15 : D)).padStart(2, '0')); if (h) { h = 0; if (++m > 12) { m = 1; y++ } } else h = 1 }
    return L;
  },
  // Reparte el total en cuotas; la última ajusta. Devuelve la tasa diaria y la tasa anual efectiva real
  prPlan(amt, extra, freq, n, d, f1) {
    const tot = amt + extra, cuota = Math.ceil(tot / n - 1e-9), ult = Math.round((tot - cuota * (n - 1)) * 100) / 100, F = Core.prFechas(f1, freq, n), D = F.map(x => Core.day(x) - Core.day(d)); if (!(ult > 0) || !(D[0] > 0)) return null;
    const c = k => k === n - 1 ? ult : cuota;
    const saldo = r => { let b = amt, i = 0, p = 0; D.forEach((x, k) => { i += b * r * (x - p); p = x; const q = c(k), z = Math.min(q, i); i -= z; b -= q - z }); return b + i };
    let r = 0, ea = 0; if (extra > 0) { let a = 0, b = 1; for (let k = 0; k < 90; k++) { r = (a + b) / 2; saldo(r) > 0 ? b = r : a = r } a = 0; b = 1; while (D.reduce((s, x, k) => s + c(k) * (1 + b) ** (-x / 365), 0) > amt && b < 1e6) b *= 2; for (let k = 0; k < 90; k++) { ea = (a + b) / 2; D.reduce((s, x, k) => s + c(k) * (1 + ea) ** (-x / 365), 0) > amt ? a = ea : b = ea } }
    return { tot, cuota, ult, F, r, ea: ea * 100 };
  },
  // Cómo va un préstamo: cada abono paga primero la mora, luego el interés de los días corridos y luego el capital.
  // La mora (p.mora, puntos anuales extra) corre por día desde el día siguiente al vencimiento, solo sobre el capital atrasado
  prEstado(p, abonos, asOf) {
    const A = [...abonos].sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.at - b.at).filter(t => t.d <= asOf), c2 = x => Math.round(x * 100) / 100, L = [], F = Core.prFechas(p.f1, p.freq, p.n), FD = F.map(x => Core.day(x)), m = (p.mora || 0) / 36500, due = k => k >= p.n ? p.tot : p.cuota * k;
    const B = []; { let b = p.amt, i = 0, q = Core.day(p.d); FD.forEach((x, k) => { i += b * p.r * (x - q); q = x; const c = due(k + 1) - due(k), z = Math.min(c, i); i -= z; b = Math.max(0, b - c + z); B.push(k === p.n - 1 ? 0 : b) }) }
    let bal = p.amt, i = 0, mo = 0, last = Core.day(p.d), paid = 0, ip = 0, mp = 0, cov = 0;
    const capM = x => { let k = -1; while (k + 1 < p.n && FD[k + 1] < x) k++; return k >= 0 && cov <= k ? Math.max(0, bal - B[k]) : 0 };
    const run = x => { while (last < x) { let e = x; for (const f of FD) if (f > last && f < e) e = f; i += bal * p.r * (e - last); mo += capM(last + 1) * m * (e - last); last = e } };
    for (const t of A) {
      run(Core.day(t.d)); const antes = Math.ceil(bal + i + mo - .01), fin = bal + i + mo - t.amt < .5, zm = Math.min(t.amt, mo), z = fin ? Math.max(0, t.amt - zm - bal) : Math.min(t.amt - zm, i);
      mo -= zm; i -= z; bal -= t.amt - zm - z; ip += z; mp += zm; paid += t.amt; if (fin) { bal = 0; i = 0; mo = 0 }
      while (cov < p.n && paid - mp >= due(cov + 1) - .01) cov++;
      L.push({ id: t.id, d: t.d, at: t.at, amt: t.amt, mor: c2(zm), int: c2(z), cap: c2(t.amt - zm - z), antes, queda: Math.max(0, Math.ceil(bal + i + mo - .01)) });
    }
    const hoy = Core.day(asOf); run(hoy); const owed = bal + i + mo < .5 ? 0 : Math.ceil(bal + i + mo - .01), pc = paid - mp;
    const venc = F.filter(x => x <= asOf).length, atr = owed ? F.slice(cov).filter(x => x < asOf).length : 0, exig = owed && due(venc) - pc > .01 ? Math.min(owed, venc === p.n ? owed : Math.ceil(due(venc) - pc + mo - .01)) : 0, prox = owed ? F[Math.min(cov, p.n - 1)] : null, monto = owed ? (cov >= p.n - 1 ? owed : Math.min(owed, Math.ceil(due(cov + 1) - pc + mo - .01))) : 0, cm = owed ? capM(hoy + 1) : 0;
    // Cerrado por un arreglo o dado por perdido: ya no se cobra por aquí
    if (p.cer && asOf >= p.cer) return { owed: 0, bal: 0, int: 0, mor: 0, paid: c2(paid), ip: c2(ip), mp: c2(mp), cov, atr: 0, exig: 0, prox: null, monto: 0, dia: 0, dias: 0, L, F, cer: true, cap: c2(bal), deuda: owed };
    return { owed, bal: c2(bal), int: c2(i), mor: c2(mo), paid: c2(paid), ip: c2(ip), mp: c2(mp), cov, atr, exig, prox, monto, dia: c2(bal * p.r + cm * m), dias: atr ? hoy - FD[cov] : 0, L, F };
  },
  // Quién abona: la cédula en el detalle es segura; el nombre solo sirve para preguntar
  quienAbona(txt, C) {
    const t = txt.replace(/[*|]/g, ' ').replace(/\s+/g, ' '), nz = x => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), det = [...t.matchAll(/(?:motivo|descripci[oó]n|detalle|concepto|raz[oó]n)\s*(?:abono)?\s*:?\s*(.+?)(?= Esta transacci| Para m[aá]s| Importante| Fecha | Monto |$)/gi)].map(m => m[1]).join(' ; ') || t;
    const N = [...det.matchAll(/(?<!\d)([1-9])[- ]?(\d{4})[- ]?(\d{4})(?!\d)|(?<!\d)(\d{11,12})(?!\d)/g)].map(m => m[4] || m[1] + m[2] + m[3]), z = C.map(c => ({ ...c, c9: c.ced }));
    const a = z.filter(c => N.includes(c.ced)); if (a.length === 1) return { id: a[0].id, ced: true };
    const w = new Set(nz(t).split(/[^a-zñ]+/)), b = z.filter(c => { const n = nz(c.nom).split(/\s+/)[0], p = nz(c.ape).split(/\s+/); return n && p.length && w.has(n) && p.slice(0, 2).every(x => w.has(x)) }); return b.length === 1 ? { id: b[0].id, ced: false } : null;
  },
  // Días de atraso con que pagó cada cuota: 0 = a tiempo. open = todavía la debe
  prDemoras(p, abonos, asOf) {
    const cer = p.cer && p.cer <= asOf; if (cer) asOf = p.cer;
    const e = Core.prEstado(p, abonos, asOf), D = []; let c = 0; const H = e.L.map(l => ({ d: l.d, c: c += l.amt - l.mor, fin: !l.queda }));
    for (let k = 0; k < p.n; k++) { const due = k === p.n - 1 ? p.tot : p.cuota * (k + 1), h = H.find(h => h.c >= due - .01 || h.fin), v = Core.day(e.F[k]); if (h) { const x = Math.max(0, Core.day(h.d) - v); if (x > 1) h.tarde = true; if (x || !h.tarde) D.push({ x, open: false }) } else if (e.F[k] < asOf) D.push({ x: Core.day(asOf) - v, open: !cer }) }
    return D;
  },
  // Calificación con el historial propio: P = [{p, abonos}]. lim0 = límite para quien no tiene historial
  califica(P, asOf, lim0) {
    const D = P.flatMap(q => Core.prDemoras(q.p, q.abonos, asOf)), n = D.length, at = Math.max(0, ...D.filter(d => d.open).map(d => d.x)), peor = Math.max(0, ...D.map(d => d.x)), bien = D.filter(d => d.x <= 1).length, prom = n ? Math.round(D.reduce((a, d) => a + d.x, 0) / n) : 0;
    const val = x => x <= 1 ? 1 : x <= 7 ? .7 : x <= 15 ? .4 : x <= 30 ? .15 : 0, pts = n ? Math.round(100 * D.reduce((a, d) => a + val(d.x), 0) / n) : 0, rotas = P.reduce((a, q) => a + (q.rotas || 0), 0), inc = P.some(q => q.p.inc), E = P.map(q => ({ p: q.p, e: Core.prEstado(q.p, q.abonos, asOf) })), top = Math.max(0, ...E.filter(x => !x.e.owed && !x.p.cer && !x.p.arr).map(x => x.p.amt)), debe = E.reduce((a, x) => a + x.e.owed, 0);
    const pf = Math.max(0, pts - 10 * rotas);
    let k = at > 1 ? 'm' : inc ? 'r' : n < 2 && !at ? 'n' : pf < 45 ? 'r' : pf < 70 ? 'c' : pf >= 90 && top ? 'e' : 'b';
    const lim = k === 'r' || k === 'm' || at ? 0 : k === 'n' ? lim0 : k === 'c' ? Math.min(lim0, top ? top / 2 : lim0) : Math.max(lim0, top * (k === 'e' ? 1.5 : 1.2));
    return { k, n, pts: pf, rotas, inc, at, peor, bien, prom, top, debe, lim: Math.floor(lim / 1000) * 1000, disp: Math.max(0, Math.floor((lim - debe) / 1000) * 1000) };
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
    return { type: 'sal', amt, d: f ? f[3] + '-' + f[2] + '-' + f[1] : null, note: ('Salario ' + (subject.split(':')[1] || '').trim().toLowerCase().replace(/\bi+\b/g, x => x.toUpperCase())).trim(), review: !(amt > 0) };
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
    if (/debitado de su cuenta/i.test(one)) { const why = get(/Motivo: ?(.+?) Esta transacci/i); return fin({ type: 'sout', via: /sinpe m/i.test(one) ? null : 'tr', amt, d, note: tidy(dest + (why && !/^transferencia sinpe$/i.test(why) ? ', ' + why : '')), entity: self ? ent : null }) }
    if (/acreditado en su cuenta/i.test(one)) return fin({ type: /sinpe m/i.test(one) ? 'sin' : 'ing', via: /sinpe m/i.test(one) ? null : 'tr', amt, d, note: self ? 'Desde ' + ent : tidy((dest && !/^transferencia/i.test(dest) ? dest + ', ' : '') + get(/(?:Nombre cliente origen|Descripci[oó]n): ?(.+?) (?:Entidad|Monto|Esta transacci)/i)) || 'Transferencia recibida', entity: self ? ent : null });
    if (/transferencia entre cuentas/i.test(one)) return fin({ type: 'sout', via: 'tr', amt, d, note: get(/Cuenta destino ?CR\d{20} ?(.+?) Monto debitado/i) || 'Transferencia BCR' });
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
/*V391*/
