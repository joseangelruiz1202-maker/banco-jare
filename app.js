{
const LOCAL = !!window.JARE_LOCAL;
const $ = i => document.getElementById(i), hot = window.claude?.hot;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const money = n => (n < 0 ? '−' : '') + '₡' + Math.abs(n).toLocaleString('es-CR', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2, useGrouping: 'always' }).replace(/[\s\u00a0\u202f]/g, '\u202f');
const fecha = (d, o = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(d + 'T12:00:00').toLocaleDateString('es-CR', o);
const T = { gasto: 'Compra', sin: 'SINPE recibido', sout: 'SINPE enviado', ing: 'Otro ingreso', sal: 'Salario', tras: 'Entre mis cuentas', cong: 'Congelado', desc: 'Descongelado', pago: 'Pago de préstamo', ajuste: 'Ajuste de saldo', loan: 'Préstamo' };
const CATS = ['Comida', 'Súper', 'Transporte', 'Casa', 'Servicios', 'Salud', 'Ropa', 'Ocio', 'Deudas', 'Otros'];
const S = { ready: false, cfg: null, accs: [], vaults: [], loans: [], bills: [], cons: [], citas: [], cards: [], cobros: [], tx: [], months: new Set(), known: new Set() };
let col = null, dl = null, tab = 'inicio', dlg = null, queue = Promise.resolve(), tt;
const nid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const name = id => (S.accs.find(a => a.id === id) || S.vaults.find(v => v.id === id))?.name || 'Cuenta';
const phys = (a, B) => S.vaults.reduce((x, v) => v.acc === a ? x + B[v.id] : x, B[a]);

/* ---------- Guardar ---------- */
const slow = p => new Promise((ok, no) => { const t = setTimeout(() => no({ code: 'timeout' }), 20000); p.then(v => { clearTimeout(t); ok(v) }, e => { clearTimeout(t); no(e) }) });
const run = f => { const p = queue.then(() => slow(f())); queue = p.catch(() => {}); return p };
const put = (id, data) => run(() => col.doc(id).set(data));
// Los movimientos van juntos por mes; el mes donde se guardó queda en t.m
const putTx = t => run(async () => {
  const { id, m = 'm-' + Core.today().slice(0, 7), ...x } = t, ref = col.doc(m), body = { k: 'mes', tx: { [id]: { del: false, to: null, cat: null, note: '', loan: null, ...x } } };
  if (S.months.has(m) || (await ref.get()).exists) await ref.update(body); else await ref.set(body);
});
const fail = e => e?.code === 'timeout' ? 'La conexión está lenta. Podés tocar el botón otra vez: no se repite.' : e?.code === 'quota_exceeded' ? 'No queda espacio para guardar.' : 'No se guardó. Revisá la conexión y probá otra vez.';
function toast(msg, undo) {
  clearTimeout(tt); const el = $('toast'); if (S.cfg && !openGate) return; el.textContent = '';
  const s = document.createElement('span'); s.textContent = msg; el.append(s);
  if (undo) { const b = document.createElement('button'); b.textContent = 'Deshacer'; b.onclick = () => { el.hidden = true; undo().catch(e => toast(fail(e))) }; el.append(b) }
  el.hidden = false; tt = setTimeout(() => el.hidden = true, undo ? 7000 : 3500);
}
// Ninguna congelada puede quedar en negativo
const vaultOk = next => { const B = Core.balances({ ...S, ...next }); return S.vaults.every(v => B[v.id] >= 0) };

/* ---------- Entrada ---------- */
// La contraseña nunca se guarda: solo una huella con sal que no permite recuperarla
// Face ID o huella: el teléfono revisa la cara o el dedo; JARE solo recibe si pasó o no
const FK = 'banco_face', faceGet = () => { try { return localStorage[FK] } catch { } }, rnd = n => crypto.getRandomValues(new Uint8Array(n));
let faceOK = false; try { PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then(x => { faceOK = x; const c = $('gface'); if (c) c.hidden = !x }) } catch { }
const faceErr = e => e?.name === 'NotAllowedError' ? 'No se completó. Probá otra vez o usá tu contraseña.' : 'Tu teléfono no dejó usar Face ID. Revisá que esté activado el Llavero de iCloud en Ajustes, o usá tu contraseña.';
async function faceOn() {
  const name = S.cfg.lock?.user || 'JARE', c = await navigator.credentials.create({ publicKey: { challenge: rnd(32), rp: { name: 'Banco JARE' }, user: { id: rnd(16), name, displayName: name }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' }, timeout: 60000 } });
  localStorage[FK] = btoa(String.fromCharCode(...new Uint8Array(c.rawId)));
}
async function faceIn(signal) {
  const id = Uint8Array.from(atob(faceGet()), c => c.charCodeAt(0)), c = await navigator.credentials.get({ publicKey: { challenge: rnd(32), allowCredentials: [{ type: 'public-key', id, transports: ['internal'] }], userVerification: 'required', timeout: 60000 }, signal });
  if (!(new Uint8Array(c.response.authenticatorData)[32] & 4)) throw { name: 'NotAllowedError' };
}
const logGet = () => { try { return JSON.parse(localStorage.banco_log) || [] } catch { return [] } };
const logAdd = (m, ok) => { try { localStorage.banco_log = JSON.stringify([{ at: Date.now(), m, ok }, ...logGet()].slice(0, 200)) } catch { } };
const logBad = () => { try { return logGet().filter(x => !x.ok && x.at > (+localStorage.banco_logv || 0)).length } catch { return 0 } };
let faceAc = null, noAuto = false, lastTouch = Date.now();
const GQ = [['sinpe', '', 'SINPE', 'M7 3h10v18H7zM11 18h2M10 8h4M12 6v4'], ['tx', 'gasto', 'Compra', 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2'], ['quin', '', 'Pagos', 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6'], ['fx', '', 'Dólar', 'M12 3v18M16 7.500C15.500 6 14 5.500 12 5.500c-2.500 0-4 1.200-4 3.200 0 4.300 8 2.300 8 6.600 0 2-1.500 3.200-4 3.200-2.200 0-3.700-.7-4-2.500'], ['cal', '', 'Citas', 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4']];
const ic = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
let openGate = false, gateMode = '', tries = 0, waitTo = 0, resume = null, hiddenAt = 0;
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u))), un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function digest(pass, salt, it) { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass.normalize('NFC')), 'PBKDF2', false, ['deriveBits']); return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: un64(salt), iterations: it }, k, 256)) }
async function makeLock(user, pass) { const salt = b64(crypto.getRandomValues(new Uint8Array(16))), it = 310000; return { user, salt, it, hash: await digest(pass, salt, it) } }
const pwd = (id, l, ac) => `<label class="pw">${l}<input id="${id}" type="password" autocomplete="${ac}" autocapitalize="none" maxlength="100"><button type="button" data-see="${id}">Mostrar</button></label>`;
const checkNew = (p, q) => p.length < 8 ? 'La contraseña necesita al menos 8 caracteres.' : p !== q ? 'Las dos contraseñas no son iguales.' : '';
// Lo que se pidió antes de entrar se abre después, cuando ya no falta el reporte
function goOn() { if (!resume || dlg || (must() && resume.f !== 'reporte')) return; const r = resume; resume = null; try { open(r.f, r.a || undefined, r.v) } catch { } }
function forgot() {
  faceAc?.abort(); const back = () => { gateMode = ''; noAuto = true; drawGate() }, hd = '<img class="marca" src="marca.jpg" alt="Banco JARE">';
  if (faceGet()) {
    $('gate').innerHTML = hd + `<div><h1>Poné una contraseña nueva</h1><p class="mut">Tu usuario es ${esc(S.cfg.lock.user)}. Primero confirmá que sos vos.</p></div><p class="err" id="gerr" role="alert"></p><form id="gform"><button type="button" class="btn" id="gck">Confirmar con Face ID</button><div id="gnew" hidden>${pwd('g-pass', 'Contraseña nueva', 'new-password')}${pwd('g-pass2', 'Repetí la contraseña', 'new-password')}<button class="btn" id="gok">Guardar y entrar</button></div></form><button type="button" class="lnk" id="gback">Volver</button>`;
    let ok = false;
    $('gck').onclick = async () => { $('gerr').textContent = ''; try { await faceIn(); ok = true; $('gck').hidden = true; $('gnew').hidden = false } catch (e) { $('gerr').textContent = faceErr(e) } };
    $('gform').onsubmit = async e => { e.preventDefault(); if (!ok || $('gok').disabled) return; const b = checkNew($('g-pass').value, $('g-pass2').value); $('gerr').textContent = b; if (b) return; $('gok').disabled = true; try { const lock = await makeLock(S.cfg.lock.user, $('g-pass').value); await run(() => col.doc('cfg').update({ lock })); tries = 0; waitTo = 0; logAdd('Contraseña nueva con Face ID', true); gateEnter() } catch (x) { $('gerr').textContent = fail(x); $('gok').disabled = false } };
  } else {
    $('gate').innerHTML = hd + `<div><h1>¿Olvidaste tu contraseña?</h1></div><form id="gform"><p>Buscala primero en la app <b>Contraseñas</b> de tu iPhone.</p><p>Banco JARE no guarda tu contraseña en ningún lado, por eso nadie te la puede decir.</p><p>Si no aparece, podés empezar de cero y después recuperar tus movimientos con tu copia de seguridad.</p><label>Para borrar todo de este teléfono, escribí BORRAR<input id="g-wipe" autocomplete="off" autocapitalize="characters" maxlength="10"></label><p class="err" id="gerr" role="alert"></p><button class="btn alt" id="gok">Borrar todo y empezar de cero</button></form><button type="button" class="lnk" id="gback">Volver</button>`;
    $('gform').onsubmit = e => { e.preventDefault(); if ($('g-wipe').value.trim().toUpperCase() !== 'BORRAR') { $('gerr').textContent = 'Escribí BORRAR para confirmar.'; return } for (const k of Object.keys(localStorage)) if (k.startsWith('jare:') || k.startsWith('banco_')) delete localStorage[k]; location.reload() };
  }
  $('gback').onclick = back; scrollTo(0, 0);
}
let gateEnter = () => { };
function drawGate() {
  const m = S.cfg.lock ? 'in' : 'new'; if (gateMode === m) return; gateMode = m;
  const usr = `<label>Usuario<input id="g-user" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="40"></label>`;
  $('gate').innerHTML = '<img class="marca" src="marca.jpg" alt="Banco JARE, tu respaldo financiero">' + (m === 'in' ? `<h1>Hola, ${esc(S.cfg.me || S.cfg.lock.user)}</h1>${faceGet() ? `<div class="fp"><button type="button" class="btn" id="gface">${ic('M4 8V5.500A1.500 1.500 0 0 1 5.500 4H8M16 4h2.500A1.500 1.500 0 0 1 20 5.500V8M20 16v2.500a1.500 1.500 0 0 1-1.500 1.500H16M8 20H5.500A1.500 1.500 0 0 1 4 18.500V16M9 9.500v1M15 9.500v1M9 14.500c1.700 1.500 4.300 1.500 6 0')}Entrar con Face ID</button><div class="fl"><button type="button" id="gfoff">Quitar Face ID</button><button type="button" id="gshow">Entrar con contraseña</button></div></div>` : ''}<p class="err" id="gerr" role="alert"></p><form id="gform"${faceGet() ? ' hidden' : ''}>${usr}${pwd('g-pass', 'Contraseña', 'current-password')}<button class="btn${faceGet() ? ' alt' : ''}" id="gok">Entrar</button></form><button type="button" class="lnk" id="gforgot">¿Olvidaste tu contraseña?</button><div id="gq">${GQ.map(([f, a, t, d], i) => `<button type="button" data-g="${i}">${ic(d)}${t}</button>`).join('')}</div>`
    : `<div><h1>Creá tu acceso</h1><p class="mut">Lo vas a usar cada vez que abrás la app.</p></div><form id="gform">${usr}${pwd('g-pass', 'Contraseña nueva', 'new-password')}${pwd('g-pass2', 'Repetí la contraseña', 'new-password')}<button type="button" class="btn alt" id="gcopy">Copiar usuario y contraseña</button><p class="s mut">Guardala en la app Contraseñas de tu iPhone. En el siguiente paso activás Face ID o la huella.</p><p class="err" id="gerr" role="alert"></p><button class="btn" id="gok">Crear acceso</button></form>`);
  if (m === 'in') try { $('g-user').value = localStorage.banco_user || '' } catch { }
  const enter = () => { faceAc?.abort(); faceAc = null; noAuto = false; lastTouch = Date.now(); openGate = true; gateMode = ''; $('gate').innerHTML = ''; render(); goOn(); nag(); readMail() };
  $('gate').oninput = () => { const x = $('gerr'); if (x) x.textContent = '' };
gateEnter = enter;
  if (m === 'in') {
    const face = async auto => { faceAc?.abort(); const ac = faceAc = new AbortController(); $('gerr').textContent = ''; try { await faceIn(ac.signal); if (faceAc !== ac || openGate) return; tries = 0; logAdd('Face ID', true); enter() } catch (e) { if (faceAc === ac && !auto && $('gerr')) logAdd('Face ID', false); if (faceAc === ac && !auto && $('gerr')) $('gerr').textContent = faceErr(e) } };
    if (faceGet()) {
      $('gface').onclick = () => face(false); $('gshow').onclick = () => { $('gform').hidden = !$('gform').hidden; if (!$('gform').hidden) $('g-pass').focus() };
      $('gfoff').onclick = () => { faceAc?.abort(); delete localStorage[FK]; gateMode = ''; drawGate(); $('gerr').textContent = 'Face ID quedó apagado. Entrá con tu contraseña.' };
      if (!noAuto) setTimeout(() => { if (!openGate && !document.hidden && $('gface') && !faceAc) face(true) }, 1300);
    }
    $('gforgot').onclick = forgot;
    document.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { const [f, a, t] = GQ[b.dataset.g]; resume = { f, a }; if (faceGet()) face(false); else $('gerr').textContent = 'Entrá para abrir ' + t + '.' });
  }
  // Después de entrar con contraseña, ofrece Face ID una sola vez
  const offer = () => { let no; try { no = localStorage.banco_faceno } catch { } if (!faceOK || faceGet() || no) return enter(); gateMode = 'in';
    $('gate').innerHTML = '<img class="marca" src="marca.jpg" alt="Banco JARE"><div><h1>Entrá con tu cara o tu huella</h1><p class="mut">La próxima vez no vas a tener que escribir la contraseña.</p></div><form id="gform"><p class="err" id="gerr" role="alert"></p><button type="button" class="btn" id="gfon">Activar Face ID o huella</button><div style="height:12px"></div><button type="button" class="btn alt" id="gfno">Ahora no</button></form>'; scrollTo(0, 0);
    $('gform').onsubmit = e => e.preventDefault(); $('gfno').onclick = () => { try { localStorage.banco_faceno = 1 } catch { } enter() };
    $('gfon').onclick = async e => { const b = e.target; b.disabled = true; $('gerr').textContent = ''; try { await faceOn(); enter() } catch (x) { $('gerr').textContent = faceErr(x); b.disabled = false } } };
  $('gform').onsubmit = async e => {
    e.preventDefault(); const u = $('g-user').value.trim().toLowerCase(), p = $('g-pass').value, er = $('gerr'), b = $('gok'); er.textContent = ''; if (b.disabled) return;
    if (!col) { er.textContent = 'Esperá un momento, está conectando.'; return }
    b.disabled = true;
    try {
      if (m === 'new') { const bad = u.length < 3 ? 'El usuario necesita al menos 3 letras.' : checkNew(p, $('g-pass2').value); if (bad) { er.textContent = bad; return } const lock = await makeLock(u, p); await run(() => col.doc('cfg').update({ lock })) }
      else {
        if (Date.now() < waitTo) { er.textContent = 'Demasiados intentos. Esperá ' + Math.ceil((waitTo - Date.now()) / 1000) + ' segundos.'; return }
        const k = S.cfg.lock, good = await digest(p, k.salt, k.it) === k.hash && u === k.user;
        if (!good) { if (++tries % 5 === 0) waitTo = Date.now() + 3e4; logAdd('Contraseña', false); er.textContent = 'Usuario o contraseña incorrectos.'; $('g-pass').value = ''; return }
      }
      tries = 0; logAdd(m === 'new' ? 'Acceso creado' : 'Contraseña', true); try { localStorage.banco_user = u } catch { }
      if (m === 'new') try { delete localStorage[FK]; delete localStorage.banco_faceno } catch { }
      offer();
    } catch (x) { console.error(x); er.textContent = fail(x) } finally { b.disabled = false }
  };
}
function lockNow(manual) { if (!S.cfg?.lock) return; faceAc?.abort(); faceAc = null; noAuto = !!manual; resume = null; openGate = false; gateMode = ''; backQ = false; if ($('dlg').open) $('dlg').close(); $('toast').hidden = true; render() }

/* ---------- Pantallas ---------- */
const sign = t => t.type === 'loan' || t.type === 'tras' || t.type === 'cong' || t.type === 'desc' ? 0 : t.type === 'ajuste' ? Math.sign(t.amt) : ['sin', 'ing', 'sal'].includes(t.type) ? 1 : -1;
const allTx = () => [...S.tx, ...S.loans.map(l => ({ id: l.id, type: 'loan', amt: l.amt, acc: l.dst, to: l.src, d: l.d, at: l.at, note: l.name }))].sort((a, b) => a.d < b.d ? 1 : a.d > b.d ? -1 : b.at - a.at);
const row = t => {
  const s = sign(t), where = t.type === 'loan' || t.type === 'desc' ? name(t.to) + ' → ' + name(t.acc) : t.to ? name(t.acc) + ' → ' + name(t.to) : name(t.acc);
  return `<button class="row" data-f="ver" data-a="${esc(t.id)}"><span><b>${esc(t.note || T[t.type])}</b><small>${esc([T[t.type], t.cat, where].filter(Boolean).join(', '))}</small></span><span class="n ${s > 0 ? 'pos' : s < 0 ? 'neg' : ''}">${s > 0 ? '+' : s < 0 ? '−' : ''}${money(Math.abs(t.amt))}</span></button>`;
};
const byDay = L => { const g = []; for (const t of L) g.at(-1)?.d === t.d ? g.at(-1).l.push(t) : g.push({ d: t.d, l: [t] }); return g.map(x => `<p class="day">${esc(fecha(x.d, { weekday: 'long', day: 'numeric', month: 'long' }))}</p><div class="box">${x.l.map(row).join('')}</div>`).join('') };

function render() {
  const shut = !!S.cfg && !openGate; $('gate').hidden = !shut;
  if (shut) { drawGate(); for (const v of ['v-inicio', 'v-graf', 'v-menu', 'v-mov', 'v-cta', 'v-plan', 'v-pre', 'v-con', 'cfg', 'outb', 'askb']) $(v).hidden = true; $('hi').textContent = ''; $('foto').hidden = true; document.querySelector('header .logo').hidden = false; document.querySelector('nav').hidden = true; $('bank').textContent = S.cfg.name; return }
  $('v-inicio').hidden = false;
  for (const v of ['inicio', 'graf', 'menu', 'mov', 'cta', 'plan', 'pre', 'con']) $('v-' + v).hidden = v !== tab || (!S.cfg && v !== 'inicio');
  document.querySelectorAll('nav button').forEach(b => b.dataset.t === (tab === 'cta' ? 'inicio' : tab === 'con' || tab === 'pre' ? 'menu' : tab) ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  document.querySelector('nav').hidden = !S.cfg; $('cfg').hidden = $('outb').hidden = $('askb').hidden = !S.cfg;
  $('setup').hidden = !(S.ready && !S.cfg); $('home').hidden = !S.cfg;
  if (!S.cfg) return;
  $('bank').textContent = S.cfg.name;
  const B = Core.balances(S), td = Core.today(), ice = S.vaults.reduce((x, v) => x + B[v.id], 0);
  const L = S.loans.map(l => ({ l, st: Core.loan(l, S.tx, td) })), debt = L.reduce((x, o) => x + o.st.owed, 0);
  if (tab === 'inicio') {
    $('total').textContent = money(S.accs.reduce((x, a) => x + B[a.id], ice));
    const next = L.filter(o => o.st.owed).sort((a, b) => a.st.due < b.st.due ? -1 : 1)[0];
    const bk = id => Core.BANKS[S.cfg.mail?.banks?.[id]]?.name || '', chip = '<svg viewBox="0 0 44 34" aria-hidden="true"><rect x=".5" y=".5" width="43" height="33" rx="7" fill="#d5d7dc" stroke="#7d8189"/><path d="M0 12h14v10H0M44 12H30v10h14M14 0v34M30 0v34" fill="none" stroke="#7d8189"/></svg>';
    $('stack').innerHTML = S.accs.map((a, i) => `<button class="pc p${i % 3}" data-c="${esc(a.id)}"><span class="top"><span><strong>${esc(a.name)}</strong><small>${esc(bk(a.id) || 'Disponible')}</small></span><span class="n">${money(B[a.id])}</span></span></button>`).join('')
      + `<button class="pc pi" data-c="ice"><svg viewBox="0 0 360 204" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0h150L84 92 0 60z" fill="#e6f6fa"/><path d="M150 0h130l-60 74L84 92z" fill="#c9eaf2"/><path d="M280 0h80v128L220 74z" fill="#b9e1ec"/><path d="M84 92l136-18 34 130H40z" fill="#9bd0df"/><path d="M220 74l140 54v76H254z" fill="#82bfd0"/></svg><span class="top"><span><strong>${envs().length ? 'Congelado y sobres' : 'Congelado'}</strong><small>${S.vaults.length ? 'Guardado, no se gasta' : 'Tocá para verlo'}</small></span><span class="n">${money(ice)}</span></span><span class="bot">${chip}<span>${esc(S.cfg.name)}</span></span></button>`
      + (debt ? `<button class="debt" style="margin-inline:0;width:100%" data-t="pre"><span>Le debés a tu banco<small>${next.st.late ? 'Atrasado ' + next.st.late + (next.st.late === 1 ? ' día' : ' días') : 'Próxima cuota: ' + esc(fecha(next.st.due, { day: 'numeric', month: 'short' }))}</small></span><span class="n">${money(debt)}</span></button>` : '');
    $('atj').hidden = !S.cfg.mail || !!S.cfg.mail.sms || !Object.values(S.cfg.mail.banks).includes('bn');
    const R = S.cfg.rep, due = late(), nx = R && new Date(R.at + EVERY); $('rep').className = due ? 'due' : ''; $('rept').textContent = due ? 'Te toca reportar' : 'Reporte al día';
    $('reps').textContent = !R ? 'Escribí el saldo de tus dos bancos' : (due ? 'Último a las ' + hour(R.at) : (conOn() ? 'Próximo mañana a las ' : 'Próximo a las ') + (conOn() || nx.getHours() >= 22 || nx.getHours() < 7 ? '7:00 a. m.' : hour(nx))) ; $('repg').textContent = 'Reportar';
    const ls = S.accs.map(x => loose(x.id)).filter(Boolean); $('exp').innerHTML = ls.map(t => `<button class="row" data-f="exp" data-a="${esc(t.id)}"><span><b>${t.amt < 0 ? 'Salieron' : 'Entraron'} ${money(Math.abs(t.amt))} sin explicar</b><small>${esc(name(t.acc))}</small></span><span class="go">Explicar</span></button>`).join('');
    const low = S.cfg.low > 0 ? S.accs.filter(x => B[x.id] < S.cfg.low) : [];
    $('alr').innerHTML = low.map(x => `<button class="row" data-f="cuenta" data-a="${esc(x.id)}"><span><b>Saldo bajo en ${esc(x.name)}</b><small>Queda menos de ${money(S.cfg.low)}</small></span><span class="n" style="color:var(--cop)">${money(B[x.id])}</span></button>`).join('') + (logBad() ? rowb('accesos', '', logBad() === 1 ? 'Alguien intentó entrar y falló' : logBad() + ' intentos fallidos de entrar', 'Revisá si fuiste vos', 'Ver') : '') + (upd ? rowb('nueva', '', 'Nueva versión ' + verTxt(upd.v), 'Actualizala cuando querás', 'Ver') : '') + (spGet() ? rowb('sinpe2', '', '¿Enviaste el SINPE a ' + spGet().to + '?', 'Falta confirmar si salió', money(spGet().amt)) : '') + (LOCAL && !conOn() ? rowb('auto', '', 'Conectá tus bancos', 'Para que JARE anote sola', 'Conectar') : '') + (LOCAL && S.tx.length > 4 && Date.now() - bkpAt() > 6048e5 ? '<button class="row" data-f="copia"><span><b>Hacé tu copia de seguridad</b><small>Si perdés el teléfono, con ella recuperás todo</small></span><span class="go">Hacerla</span></button>' : '') + dups().map(g => `<button class="row" data-f="dup" data-a="${esc(g.at(-1).id)}"><span><b>¿Cobro doble?</b><small>${esc(g[0].note)}, ${g.length} veces ${money(g[0].amt)}</small></span><span class="go">Revisar</span></button>`).join('');
    $('soon').innerHTML = billList().filter(o => !o.paid && !o.later && o.left <= (o.b.freq === 'ano' ? 15 : 3) && billOpen(o.b)).map(billRow).join('') + citaRows(td, Core.str(Core.day(td) + 3)) + cardDue().filter(o => Core.day(o.due) - Core.day(td) <= 3).map(o => rowb('cardv', o.c.id, 'Pagá la tarjeta ' + o.c.name, 'Vence el ' + fecha(o.due, { day: 'numeric', month: 'long' }), money(o.owed))).join('') + S.vaults.filter(v => v.rate && !v.paid && v.until <= td).map(v => rowb('cdpok', v.id, 'Venció tu certificado ' + v.name, 'Cobrá la plata y el interés', 'Cobrar')).join('') + L.filter(o => o.st.owed && o.st.late).map(o => rowb('pay', o.l.id, 'Cuota atrasada de ' + o.l.name, 'Venció el ' + fecha(o.st.due, { day: 'numeric', month: 'long' }), money(o.st.next))).join('');
    const M = S.cfg.mail; if (LOCAL) { $('mailt').textContent = 'Tus bancos'; $('mailst').textContent = M ? S.accs.map(x => bk(x.id)).filter(Boolean).join(' y ') || 'Sin escoger' : 'Escogé de qué banco es cada cuenta'; $('mailgo').textContent = M ? 'Cambiar' : 'Escoger'; $('mailnow').hidden = $('atj').hidden = true } else { $('mailt').textContent = M ? M.addr : 'Leer avisos de mi Gmail';
    $('mailst').textContent = !M ? 'Tocá para activarlo' : mailMsg || 'Activado'; $('mailgo').textContent = M ? 'Cambiar' : 'Activar'; $('mailnow').hidden = !M; }
    $('pend').innerHTML = pend.length ? `<p class="day">${pend.length === 1 ? 'Un aviso' : pend.length + ' avisos'} por revisar</p>` + pend.map(p => `<button class="row" data-f="rev" data-a="${esc(p.id)}"><span><b>${esc(p.note)}</b><small>${esc(T[p.type] + ', ' + fecha(p.d))}</small></span><span class="n">${p.amt > 0 ? money(p.amt) : 'Falta monto'}</span></button>`).join('') : '';
    const av = $('avs').querySelectorAll('button.row'); $('bell').hidden = !av.length; if (av.length) { $('bellt').textContent = av[0].querySelector('b').textContent; $('bells').textContent = av.length === 1 ? av[0].querySelector('small').textContent : 'Y ' + (av.length - 1) + (av.length === 2 ? ' aviso más' : ' avisos más') }
    let ph = ''; try { ph = localStorage.banco_foto || '' } catch { } $('hi').textContent = 'Hola, ' + (S.cfg.me || S.cfg.lock?.user || ''); $('foto').hidden = !ph; document.querySelector('header .logo').hidden = !!ph; if (ph && $('foto').src !== ph) $('foto').src = ph;
    $('last').innerHTML = allTx().slice(0, 8).map(row).join('') || '<p class="mut" style="padding:18px">Todavía no hay movimientos. Registrá tu primera compra o SINPE arriba.</p>';
  }
  if (dlg?.f === 'reporte') F.reporte.live();
  if (tab === 'mov') renderMov();
  if (tab === 'graf') renderGraf();
  if (tab === 'plan') renderPlan(B, L);
  if (tab === 'cta') renderOne(B);
  if (tab === 'pre') $('loans').innerHTML = L.sort((a, b) => (!a.st.owed - !b.st.owed) || b.l.at - a.l.at).map(({ l, st }) => st.owed ? `<article class="card l"><h3>${esc(l.name)}</h3><div class="n">${money(st.owed)}</div><p class="s">Para cancelarlo hoy. ${money(Math.round(st.bal))} de capital y ${money(st.owed - Math.round(st.bal))} de interés.</p>
<div class="bar"><i style="width:${Math.max(0, Math.min(100, 100 - st.bal / l.amt * 100))}%"></i></div>
${st.late ? `<p class="late">La cuota venció el ${esc(fecha(st.due))}. ${l.mora ? 'Está corriendo mora.' : ''}</p>` : ''}
<div class="kv"><span>Próxima cuota<b>${money(st.next)}</b></span><span>Se cobra<b>${esc(fecha(st.due))}</b></span><span>Cuotas cubiertas<b>${st.covered} de ${l.n}</b></span><span>Interés anual<b>${l.rate}%${l.mora ? ' + ' + l.mora + '% de mora' : ''}</b></span><span>Interés pagado<b>${money(Math.round(st.intPaid))}</b></span><span>Cobro automático<b>${l.auto ? 'Sí, de ' + esc(name(l.dst)) : 'No'}</b></span></div>
<div class="acts"><button data-f="pay" data-a="${esc(l.id)}">Pagar</button><button class="g" data-auto="${esc(l.id)}">${l.auto ? 'Quitar' : 'Activar'} cobro automático</button><button class="g" data-f="tabla" data-a="${esc(l.id)}">Tabla de cuotas</button></div></article>`
    : `<article class="card off"><h3>${esc(l.name)}</h3><p class="s">Cancelado${st.closed ? ' el ' + esc(fecha(st.closed)) : ''}. Pediste ${money(l.amt)} y pagaste ${money(Math.round(st.intPaid))} de interés a tu banco.</p></article>`).join('')
    || '<div class="card l"><h3>Prestate a vos mismo, en serio</h3><p>Sacás plata de una cuenta congelada o de una de tus cuentas y la devolvés en cuotas con intereses. El interés vuelve a donde salió la plata, así que tu ahorro crece.</p></div>';
  if (tab === 'con') $('vaults').innerHTML = S.vaults.filter(v => !v.env && !v.rate).map(v => {
    const out = L.filter(o => o.l.src === v.id), lent = out.reduce((x, o) => x + o.st.bal, 0), win = out.reduce((x, o) => x + o.st.intPaid, 0), open = !v.until || v.until <= td;
    return `<article class="card v"><h3>${esc(v.name)}</h3><div class="n">${money(B[v.id])}</div><p class="s">${v.until ? (open ? 'Se liberó el ' : 'Congelada hasta el ') + esc(fecha(v.until)) : 'Sin fecha, la abrís cuando querás'}. La plata está en ${esc(name(v.acc))}.</p>
${v.goal ? `<div class="bar"><i style="width:${Math.min(100, B[v.id] / v.goal * 100)}%"></i></div><p class="s">Meta: ${money(v.goal)}</p>` : ''}
${lent || win ? `<div class="kv"><span>Prestado<b>${money(Math.round(lent))}</b></span><span>Interés ganado<b>${money(Math.round(win))}</b></span></div>` : ''}
<div class="acts" style="margin-top:12px"><button data-f="freeze" data-a="${esc(v.id)}">Congelar más</button><button class="g" data-c="${esc(v.id)}">Movimientos</button>${B[v.id] > 0 ? (open ? `<button class="g" data-f="melt" data-a="${esc(v.id)}">Descongelar</button>` : '') + `<button class="g" data-f="loan" data-a="${esc(v.id)}">Pedir prestado</button>` : ''}<button class="g" data-f="vault" data-a="${esc(v.id)}">Editar</button></div></article>`;
  }).join('') || '<div class="card v"><h3>Plata que no se toca</h3><p>Creá una cuenta congelada con fecha. Antes de ese día solo podés sacar plata pidiéndola prestada con intereses.</p></div>';
}
// Pagos: cada mes, cada quincena o una sola vez. El id del pago lleva el periodo, para no repetirse
const billOpen = b => debt(b) !== 0;
const occ = (b, ym) => { const [y, m] = ym.split('-').map(Number), last = new Date(y, m, 0).getDate(), p = 'b-' + b.id + '-', on = n => ym + '-' + String(Math.min(n, last)).padStart(2, '0');
  const L = b.freq === 'ano' ? (b.date.slice(5, 7) === ym.slice(5) && ym >= b.date.slice(0, 7) ? [[on(+b.date.slice(8)), p + ym.replace('-', '')]] : []) : b.freq === 'una' ? (b.date.startsWith(ym) ? [[b.date, p + 'u']] : []) : b.freq === 'quin' ? [[on(((b.day - 1) % 15) + 1), p + ym.replace('-', '') + 'a'], [on(((b.day - 1) % 15) + 16), p + ym.replace('-', '') + 'b']] : [[on(b.day), p + ym.replace('-', '')]];
  return L.map(([due, pid]) => ({ b, due, pid, paid: S.tx.some(t => t.id === pid), left: Core.day(due) - Core.day(Core.today()) })) };
// Del mes pasado solo lo atrasado; lo que venció antes de anotarlo no se cobra
const billList = () => { const mm = Core.today().slice(0, 7), at = k => Core.addMonths(mm + '-01', k).slice(0, 7);
  return S.bills.flatMap(b => { const ok = o => o.paid || o.due >= dayOf(b.at), old = b.freq === 'una' ? S.bills.length && b.date < mm ? occ(b, b.date.slice(0, 7)) : [] : occ(b, at(-1)); const L = [...old.filter(o => !o.paid && ok(o)), ...occ(b, mm).filter(ok)]; return L.length ? L : b.freq === 'una' ? (b.date > mm ? occ(b, b.date.slice(0, 7)).map(o => ({ ...o, later: true })) : []) : b.freq === 'ano' ? Array.from({ length: 24 }, (_, i) => occ(b, at(i + 1))).filter(x => x.length).slice(0, 1).flat().map(o => ({ ...o, later: true })) : occ(b, at(1)).slice(0, 1).map(o => ({ ...o, later: true })) }).sort((x, y) => x.paid - y.paid || (x.due < y.due ? -1 : 1)) };
const coming = () => { const mm = Core.today().slice(0, 7), n = Core.addMonths(mm + '-01', 1).slice(0, 7), L = billList().filter(o => !o.paid && billOpen(o.b)); for (const b of S.bills) if (billOpen(b)) for (const o of occ(b, n)) if (!o.paid && !L.some(x => x.pid === o.pid)) L.push(o); return L };
// Quincena: del 1 al 15 y del 16 a fin de mes
const quin = () => { const td = Core.today(), ym = td.slice(0, 7), a = +td.slice(8) <= 15, last = new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate(); return { k: ym + (a ? 'a' : 'b'), from: ym + (a ? '-01' : '-16'), to: ym + '-' + (a ? '15' : last) } };
const quinTxt = q => 'Del ' + +q.from.slice(8) + ' al ' + +q.to.slice(8) + ' de ' + fecha(q.to, { month: 'long' });
const quinPays = () => { const q = quin(); return [...cardDue().filter(o => o.due <= q.to).map(o => ({ d: o.due, n: 'Tarjeta ' + o.c.name, x: o.owed })), ...coming().filter(o => o.due <= q.to).map(o => ({ d: o.due, n: o.b.name, x: o.b.amt })), ...S.loans.map(l => ({ l, st: Core.loan(l, S.tx, Core.today()) })).filter(o => o.st.owed && o.st.due <= q.to).map(o => ({ d: o.st.due, n: 'Cuota de ' + o.l.name, x: o.st.next }))].sort((x, y) => x.d < y.d ? -1 : 1) };
// Dos compras iguales el mismo día en el mismo lugar: puede ser un cobro doble
const dups = () => { const lim = Core.str(Core.day(Core.today()) - 7), g = {}; for (const t of S.tx) if (t.type === 'gasto' && t.note && !t.ok && t.d >= lim) (g[[t.acc, t.d, t.amt, t.note.toLowerCase().trim()].join('|')] ||= []).push(t); return Object.values(g).filter(x => x.length > 1).map(x => x.sort((p, q) => p.at - q.at)) };
const debt = b => b.debt > 0 ? Math.max(0, Math.round((b.debt - S.tx.filter(t => t.id.startsWith('b-' + b.id + '-')).reduce((x, t) => x + t.amt, 0)) * 100) / 100) : null;
// Gasto diario promedio de los últimos 30 días, sin los pagos fijos. Pide al menos una semana de historia
function pace() { const td = Core.day(Core.today()), G = S.tx.filter(t => t.type === 'gasto' && !t.id.startsWith('b-') && Core.day(t.d) > td - 30); if (!G.length) return null; const span = td - Math.min(...G.map(t => Core.day(t.d))) + 1; return span < 7 ? null : G.reduce((x, t) => x + t.amt, 0) / span }
// Redondeo: cada compra aparta el vuelto en una congelada de la misma cuenta
async function round(t, gone) {
  const R = S.cfg.round, v = R && S.vaults.find(v => v.id === R.v), id = 'r-' + t.id, old = S.tx.find(x => x.id === id);
  let x = !gone && v && t.type === 'gasto' && t.acc === v.acc ? Math.round((Math.ceil(t.amt / R.step) * R.step - t.amt) * 100) / 100 : 0;
  if (!old && (!x || gone || Core.balances(S)[t.acc] - x < 0)) return; if (old && gone !== true && !R) return;
  if (old && !x && Core.balances(S)[old.to] < old.amt) return;
  await putTx({ ...(old || { id, at: Date.now() }), type: 'cong', acc: old?.acc || t.acc, to: old?.to || v.id, amt: x || old.amt, note: 'Vuelto de ' + (t.note || 'compra'), d: t.d, del: !x });
}
// Parte del salario se congela sola al registrarse
async function payday(t, gone) {
  const R = S.cfg.sal, v = R && S.vaults.find(v => v.id === R.v), id = 's-' + t.id, old = S.tx.find(x => x.id === id);
  const x = !gone && v && t.type === 'sal' && t.acc === v.acc ? Math.floor(t.amt * R.pct / 100) : 0;
  if ((!old && !x) || (old && !gone && !R) || (old && !x && Core.balances(S)[old.to] < old.amt)) return;
  await putTx({ ...(old || { id, at: Date.now() }), type: 'cong', acc: old?.acc || t.acc, to: old?.to || v.id, amt: x || old.amt, note: 'Ahorro del salario', d: t.d, del: !x });
}
const billRow = o => { const f = esc(fecha(o.due, { day: 'numeric', month: 'short' })), D = debt(o.b); return `<button class="row" data-f="${o.paid || o.later ? 'bill' : 'paybill'}" data-a="${esc(o.paid || o.later ? o.b.id : o.pid)}"><span><b>${esc(o.b.name)}</b><small>${o.paid ? 'Pagado' + (o.b.freq === 'quin' ? ', ' + f : ' este mes') : o.left < 0 ? 'Venció el ' + f : o.left === 0 ? 'Vence hoy' : o.left === 1 ? 'Vence mañana' : 'Vence el ' + f}${D === null ? '' : D ? '. Debés ' + money(D) : '. Deuda cancelada'}</small></span><span class="n ${o.paid ? 'pos' : ''}">${money(o.b.amt)}</span></button>` };
function renderPlan(B, L) {
  const bl = billList(), dt = S.bills.reduce((x, b) => x + (debt(b) || 0), 0), mm = Core.today().slice(0, 7), end = mm + '-31', open = bl.filter(o => !o.paid && !o.later && billOpen(o.b)).reduce((x, o) => x + o.b.amt, 0), cu = L.filter(o => o.st.owed && o.st.due <= end).reduce((x, o) => x + o.st.next, 0) + cardDue().filter(o => o.due <= end).reduce((x, o) => x + o.owed, 0);
  $('free').textContent = money(S.accs.reduce((x, a) => x + B[a.id], 0) - open - cu); $('freeh').textContent = 'Lo disponible menos ' + money(open) + ' de pagos fijos' + (cu ? ' y ' + money(cu) + ' de cuotas y tarjetas' : '') + ' que faltan este mes.' + (dt ? ' Deudas en total: ' + money(dt) + '.' : '');
  const free = S.accs.reduce((x, a) => x + B[a.id], 0) - open - cu, pc = pace(), dl_ = new Date(+mm.slice(0, 4), +mm.slice(5), 0).getDate() - +Core.today().slice(8), pj = pc === null ? null : Math.round(free - pc * dl_);
  $('proj').innerHTML = pj === null ? '<span class="mut s">Con una semana de compras te muestro cómo vas a cerrar el mes.</span>' : `A este ritmo cerrás el mes con <b class="n">${money(pj)}</b>. <span class="mut s">Gastás ${money(Math.round(pc))} por día.</span>`;
  $('bills').innerHTML = bl.map(billRow).join('') || '<p class="mut" style="padding:18px">Agregá alquiler, luz, internet, préstamos o suscripciones, con el día en que vencen.</p>';
  const td = Core.day(Core.today()), ev = [];
  for (const o of coming()) ev.push([o.due, o.b.name, o.b.amt]);
  for (const o of L) if (o.st.owed) ev.push([o.st.due, 'Cuota de ' + o.l.name, o.st.next]);
  for (const o of cardDue()) ev.push([o.due, 'Tarjeta ' + o.c.name, o.owed]);
  for (const c of S.citas) ev.push([c.d, c.name + (c.h ? ', ' + c.h : ''), null]);
  for (const v of S.vaults) if (v.until) ev.push([v.until, 'Se libera ' + v.name, null]);
  const qp = quinPays(), qd = S.cfg.quin?.k === quin().k; $('qt').textContent = quinTxt(quin()); $('qn').textContent = money(qp.reduce((x, p) => x + p.x, 0)); $('qs').textContent = !qp.length ? 'No quedan pagos en esta quincena.' : (qp.length === 1 ? 'Un pago' : qp.length + ' pagos') + ' por hacer.' + (qd ? (LOCAL ? ' Ya los revisaste el ' : ' Te mandé el correo el ') + fecha(dayOf(S.cfg.quin.at), { day: 'numeric', month: 'long' }) + '.' : '');
  $('agenda').innerHTML = ev.filter(e => Core.day(e[0]) <= td + 30 && (e[2] !== null || Core.day(e[0]) >= td)).sort((x, y) => x[0] < y[0] ? -1 : 1).map(e => `<div class="row"><span><b>${esc(e[1])}</b><small>${esc(fecha(e[0], { weekday: 'long', day: 'numeric', month: 'long' }))}${Core.day(e[0]) < td ? ', atrasado' : ''}</small></span><span class="n">${e[2] === null ? '' : money(e[2])}</span></div>`).join('') || '<p class="mut" style="padding:18px">No hay pagos ni fechas en los próximos 30 días.</p>';
  const sp = {}; S.tx.filter(t => t.type === 'gasto' && t.d.startsWith(mm)).forEach(t => sp[t.cat || 'Otros'] = (sp[t.cat || 'Otros'] || 0) + t.amt); const bu = S.cfg.budget || {};
  $('buds').innerHTML = CATS.filter(c => bu[c] > 0).map(c => { const s = sp[c] || 0, r = bu[c] - s; return `<div class="bg ${r < 0 ? 'over' : ''}"><span>${esc(c)}<b class="n">${r < 0 ? 'Te pasaste ' + money(-r) : 'Quedan ' + money(r)}</b></span><div class="bar"><i style="width:${Math.min(100, s / bu[c] * 100)}%"></i></div></div>` }).join('') || '<p class="mut" style="padding:18px">Ponele un límite mensual a cada categoría y mirá cuánto te queda.</p>';
}
// Historial de un solo lugar: una cuenta, una congelada o todo lo congelado ('ice')
let one = null;
const inOne = p => one === 'ice' ? S.vaults.some(v => v.id === p) : p === one;
function ledger() {
  const loans = S.loans.map(l => ({ t: { id: l.id, type: 'loan', amt: l.amt, acc: l.dst, to: l.src, d: l.d, at: l.at, note: l.name }, legs: [[l.src, -l.amt], [l.dst, l.amt]] }));
  const all = [...S.tx.map(t => ({ t, legs: Core.legs(t, S.loans) })), ...loans].map(e => ({ ...e, x: Math.round(e.legs.reduce((s, [p, x]) => inOne(p) ? s + x : s, 0) * 100) / 100, hit: e.legs.some(l => inOne(l[0])) })).filter(e => e.hit).sort((p, q) => p.t.d < q.t.d ? -1 : p.t.d > q.t.d ? 1 : p.t.at - q.t.at);
  const open = S.accs.find(a => a.id === one)?.open || 0; let s = open; for (const e of all) e.s = s = Math.round((s + e.x) * 100) / 100;
  return { all, open };
}
const oneName = () => one === 'ice' ? 'Congelado' : name(one);
const other = e => { const o = e.legs.find(l => !inOne(l[0]))?.[0]; return o ? (e.x < 0 ? 'Hacia ' : 'Desde ') + name(o) : '' };
function oneView() {
  const { all, open } = ledger(), now = Core.today().slice(0, 7), ms = [...new Set([now, ...all.map(e => e.t.d.slice(0, 7))])].sort().reverse();
  opts($('am'), [['', 'Todo'], ...ms.map(m => [m, fecha(m + '-01', { month: 'long', year: 'numeric' })])]);
  const m = $('am').value, L = all.filter(e => e.t.d.startsWith(m)), before = m ? all.filter(e => e.t.d < m).at(-1)?.s ?? open : open;
  return { all, open, m, L, before, inn: L.reduce((s, e) => e.x > 0 ? s + e.x : s, 0), out: L.reduce((s, e) => e.x < 0 ? s - e.x : s, 0), end: L.at(-1)?.s ?? before };
}
function renderOne(B) {
  const isAcc = S.accs.findIndex(a => a.id === one), v = S.vaults.find(v => v.id === one); if (isAcc < 0 && !v && one !== 'ice') { tab = 'inicio'; return render() }
  const w = oneView(), bal = one === 'ice' ? S.vaults.reduce((s, v) => s + B[v.id], 0) : B[one], bank = Core.BANKS[S.cfg.mail?.banks?.[one]]?.name, fr = isAcc >= 0 ? Math.round((phys(one, B) - B[one]) * 100) / 100 : 0;
  $('aone').innerHTML = `<div class="pc one ${isAcc >= 0 ? 'p' + isAcc % 3 : 'pi'}"><span><strong>${esc(oneName())}</strong><small>${esc(isAcc >= 0 ? bank || 'Cuenta' : v ? 'Guardada en ' + name(v.acc) : 'Todas tus congeladas')}</small></span><span><small>${isAcc >= 0 ? 'Disponible' : 'Congelado'}</small><span class="n">${money(bal)}</span>${fr ? `<small>Además, ${money(fr)} congelado en este banco</small>` : ''}</span></div>`;
  const I = { gasto: 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2', sin: 'M12 4v12M7 11l5 5 5-5M5 20h14', tras: 'M4 9h15l-4-4M20 15H5l4 4', cuad: 'M5 12l4.500 4.500L19 7', ice: 'M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9' }, bt = (attr, ic, t) => `<button ${attr}><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${I[ic]}"/></svg></i>${t}</button>`;
  $('abtn').innerHTML = isAcc >= 0 ? bt('data-n="gasto"', 'gasto', 'Compra') + bt('data-n="sin"', 'sin', 'SINPE entró') + bt('data-n="tras"', 'tras', 'Mover') + bt(`data-f="cuenta" data-a="${esc(one)}"`, 'cuad', 'Cuadrar') : bt(v ? `data-f="freeze" data-a="${esc(one)}"` : 'data-t="con"', 'ice', v ? 'Congelar más' : 'Mis congeladas');
  $('asum').innerHTML = `<div>Entró<div class="n" style="padding:0;color:var(--pos)">${money(w.inn)}</div></div><div>Salió<div class="n" style="padding:0">${money(w.out)}</div></div>`;
  const nz = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), q = nz($('aq').value.trim()), g = [];
  for (const e of [...w.L].reverse()) { if (q && !nz([e.t.note, e.t.cat, T[e.t.type], e.t.amt, other(e)].join(' ')).includes(q)) continue; g.at(-1)?.d === e.t.d ? g.at(-1).l.push(e) : g.push({ d: e.t.d, l: [e] }) }
  $('alist').innerHTML = g.map(x => `<p class="day">${esc(fecha(x.d, { weekday: 'long', day: 'numeric', month: 'long' }))}</p><div class="box">${x.l.map(e => `<button class="row" data-f="ver" data-a="${esc(e.t.id)}"><span><b>${esc(e.t.note || T[e.t.type])}</b><small>${esc([T[e.t.type], e.t.cat, other(e)].filter(Boolean).join(', '))}</small></span><span><span class="n ${e.x > 0 ? 'pos' : ''}" style="display:block;text-align:right">${e.x > 0 ? '+' : e.x < 0 ? '−' : ''}${money(Math.abs(e.x))}</span><small class="sl">Saldo <span class="n" style="font-size:13px">${money(e.s)}</span></small></span></button>`).join('')}</div>`).join('') || `<p class="in mut" style="padding-top:18px">${q ? 'No encontré movimientos con eso.' : 'Esta cuenta no tiene movimientos ' + (w.m ? 'en este mes.' : 'todavía.')}</p>`;
}
function opts(sel, list) {
  const key = JSON.stringify(list); if (sel.dataset.k === key) return;
  const v = sel.value; sel.dataset.k = key; sel.innerHTML = list.map(([a, b]) => `<option value="${esc(a)}">${esc(b)}</option>`).join('');
  if (list.some(x => x[0] === v)) sel.value = v;
}
function renderMov() {
  const all = allTx(), now = Core.today().slice(0, 7), ms = [...new Set([now, ...all.map(t => t.d.slice(0, 7))])].sort().reverse();
  opts($('fm'), ms.map(m => [m, fecha(m + '-01', { month: 'long', year: 'numeric' })])); opts($('fa'), [['', 'Todas las cuentas'], ...S.accs.map(a => [a.id, a.name])]);
  const m = $('fm').value, a = $('fa').value, nz = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), q = nz($('q').value.trim());
  const base = all.filter(t => t.d.startsWith(m) && (!a || t.acc === a || t.to === a));
  const L = base.filter(t => !q || nz([t.note, t.cat, T[t.type], t.amt].join(' ')).includes(q));
  const sum = f => base.filter(f).reduce((x, t) => x + t.amt, 0);
  $('msum').innerHTML = `<div>Entró<div class="n">${money(sum(t => ['sin', 'ing', 'sal'].includes(t.type)))}</div></div><div>Salió<div class="n">${money(sum(t => ['gasto', 'sout'].includes(t.type)))}</div></div>`;
  const pm = Core.addMonths(m + '-01', -1).slice(0, 7), cut = m === now ? Core.today().slice(8) : '31', out = (mm, c) => all.filter(t => ['gasto', 'sout'].includes(t.type) && t.d.startsWith(mm) && t.d.slice(8) <= c && (!a || t.acc === a)).reduce((x, t) => x + t.amt, 0), p0 = out(pm, cut), p1 = out(m, cut);
  $('cmp').textContent = !p0 ? '' : p1 === p0 ? 'Igual que el mes anterior a esta fecha.' : 'Llevás ' + money(Math.abs(p1 - p0)) + (p1 > p0 ? ' más' : ' menos') + ' que el mes anterior a esta fecha.';
  const six = Array.from({ length: 6 }, (_, i) => Core.addMonths(now + '-01', i - 5).slice(0, 7)).map(k => { const z = all.filter(t => t.d.startsWith(k) && (!a || t.acc === a)), q = f => z.filter(t => f.includes(t.type)).reduce((x, t) => x + t.amt, 0); return [k, q(['sin', 'ing', 'sal']), q(['gasto', 'sout'])] }).filter(x => x[1] || x[2]), mx = Math.max(1, ...six.flatMap(x => [x[1], x[2]]));
  $('six').innerHTML = q || six.length < 2 ? '' : six.map(x => `<div class="mo"><span>${esc(fecha(x[0] + '-01', { month: 'short' }))}</span><div><i style="width:${x[1] / mx * 100}%"></i><span class="n">+${money(x[1])}</span><i class="o" style="width:${x[2] / mx * 100}%"></i><span class="n">−${money(x[2])}</span></div></div>`).join('');
  const C = {}; base.filter(t => t.type === 'gasto').forEach(t => C[t.cat || 'Otros'] = (C[t.cat || 'Otros'] || 0) + t.amt);
  const cs = Object.entries(C).sort((x, y) => y[1] - x[1]);
  $('cats').innerHTML = q ? '' : cs.map(([c, n]) => `<div class="cat"><span>${esc(c)}</span><i style="width:${n / cs[0][1] * 100}%"></i><b>${money(n)}</b></div>`).join('');
  $('list').innerHTML = byDay(L) || '<p class="in mut">No hay movimientos aquí.</p>';
}

/* ---------- Formularios ---------- */
const inp = (id, l, v = '', x = '') => `<label>${l}<input id="f-${id}" value="${esc(v)}" autocomplete="off" ${x}></label>`;
const amtI = (v = '', l = 'Monto') => inp('amt', l, v, 'inputmode="decimal" placeholder="₡0"');
const sel = (id, l, list, v) => `<label>${l}<select id="f-${id}">${list.map(([a, b]) => `<option value="${esc(a)}"${a === v ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select></label>`;
const accL = () => S.accs.map(a => [a.id, a.name]);
const end = (ok, x = '') => `<p class="err" id="err" role="alert"></p><div class="end"><button type="button" class="btn alt" data-x>Cerrar</button>${x}${ok ? `<button class="btn" id="ok">${ok}</button>` : ''}</div>`;
const V = id => $('f-' + id)?.value.trim() ?? '', bad = m => { throw { say: m } };
const need = (id = 'amt') => { const n = Core.num(V(id)); return n > 0 ? n : bad('Escribí un monto mayor a cero.') };
const needInt = () => { const n = need(); return n % 1 ? bad('En préstamos usá colones enteros.') : n };
const needDate = () => { const d = V('d'); return !d ? bad('Elegí la fecha.') : d > Core.today() ? bad('La fecha no puede ser futura.') : d };
const F = {
  setup: { html: () => `<h2>Tus dos cuentas</h2>${inp('bank', 'Nombre de tu banco', S.cfg?.name || 'Mi banco', 'maxlength="30"')}${[0, 1].map(i => `<div class="two">${inp('n' + i, 'Cuenta ' + (i + 1), '', 'maxlength="24" placeholder="Ej. ' + ['Sueldo', 'Ahorros'][i] + '"')}${inp('s' + i, 'Saldo de hoy', '', 'inputmode="decimal" placeholder="₡0"')}</div>`).join('')}<p class="s mut">No hace falta poner números de cuenta ni claves.</p>${end('Abrir mi banco')}`,
    async save() { if (S.cfg) return; const accs = [0, 1].map(i => ({ id: 'a' + (i + 1), name: V('n' + i) || bad('Poné un nombre a cada cuenta.'), open: V('s' + i) ? Core.num(V('s' + i)) : 0 })); if (accs.some(a => isNaN(a.open))) bad('Revisá los saldos.'); await put('cfg', { k: 'cfg', name: V('bank') || 'Mi banco', accs, d: Core.today() }) } },
  cfg: { html: () => { const o = (at, t, x) => `<button type="button" class="row" ${at}><span><b>${t}</b><small>${x}</small></span><span class="go">›</span></button>`; return `<h2>Ajustes</h2><div class="box" style="margin:0;background:var(--pan2)">${o('data-f="perfil"', 'Mi perfil', 'Nombre y foto') + o('data-f="nombres"', 'Mis cuentas', 'Nombre del banco y de cada cuenta') + o('data-f="mail"', 'Mis bancos', 'De qué banco es cada cuenta') + (LOCAL ? o('data-f="auto"', 'Conexión automática', conOn() ? 'Conectada a tu correo' : 'Que anote sola tus compras') : '') + o('data-f="segur"', 'Seguridad', 'Contraseña, Face ID y entradas') + o('data-f="reglas"', 'Alertas y ahorro', 'Saldo bajo y ahorro automático') + o('data-f="copia"', 'Copia de seguridad', 'Guardar o recuperar') + (LOCAL ? o('data-f="nueva"', upd ? 'Actualizar la app' : 'Versión ' + verTxt(VER), upd ? 'Hay una nueva versión' : 'Estás al día') : '')}</div>${end('', '<button type="button" class="btn alt" id="lock">Salir</button>')}` }, async save() { } },
  perfil: { html: () => `<h2>Mi perfil</h2>${inp('me', 'Tu nombre', S.cfg.me || '', 'maxlength="30" placeholder="Cómo querés que te salude"')}<label>Tu foto (solo queda en este teléfono)<input type="file" id="pfoto" accept="image/*"></label>${(() => { try { return localStorage.banco_foto } catch { } })() ? '<button type="button" class="btn alt" id="nofoto">Quitar foto</button>' : ''}${end('Guardar')}`,
    async save() { const fl = $('pfoto').files[0]; if (fl) try { const im = await createImageBitmap(fl), z = Math.min(im.width, im.height), c = document.createElement('canvas'); c.width = c.height = 160; c.getContext('2d').drawImage(im, (im.width - z) / 2, (im.height - z) / 2, z, z, 0, 0, 160, 160); localStorage.banco_foto = c.toDataURL('image/jpeg', .85) } catch { bad('No pude leer esa foto. Probá con otra.') } await put('cfg', { ...S.cfg, me: V('me') }); return 'Perfil guardado' } },
  nombres: { html: () => `<h2>Mis cuentas</h2>${inp('bank', 'Nombre de tu banco', S.cfg.name, 'maxlength="30"')}${S.accs.map((a, i) => inp('n' + i, 'Cuenta ' + (i + 1), a.name, 'maxlength="24"')).join('')}${end('Guardar')}`,
    async save() { await put('cfg', { ...S.cfg, name: V('bank') || 'Mi banco', accs: S.accs.map((a, i) => ({ ...a, name: V('n' + i) || a.name })) }); return 'Nombres guardados' } },
  reporte: { html() { const B = Core.balances(S), r = S.cfg.rep; return `<h2>Reporte de saldos</h2><p class="mut">Abrí la app de cada banco y escribí el saldo que ves ahora.${r ? ' Último reporte a las ' + esc(hour(r.at)) : ''}</p>${S.accs.map((x, i) => `<div class="rp">${inp('r' + i, esc([x.name, Core.BANKS[S.cfg.mail?.banks?.[x.id]]?.name].filter(Boolean).join(', ')), '', 'inputmode="decimal" placeholder="₡0"')}<p class="s" id="rd${i}">JARE tiene ${money(phys(x.id, B))}</p></div>`).join('')}${fxOk() ? '' : `<div class="rp"><p><b>Tipo de cambio del dólar</b></p><div class="two">${inp('fc', 'Compra', '', 'inputmode="decimal" placeholder="₡0"')}${inp('fv', 'Venta', '', 'inputmode="decimal" placeholder="₡0"')}</div><p class="s mut">Solo una vez al día. Miralo en la app del BCR${r?.fx ? '. El último fue ' + money(r.fx.c) + ' y ' + money(r.fx.v) : ''}.</p></div>`}${must() ? '<p class="s mut">Tenés que enviar este reporte para usar JARE.</p>' : ''}${end('Enviar reporte').replace('>Cerrar<', must() ? '>Salir<' : '>Cerrar<')}` },
    live() { const B = Core.balances(S); S.accs.forEach((x, i) => { const p = phys(x.id, B), n = Core.num(V('r' + i)), d = Math.round((n - p) * 100) / 100; $('rd' + i).textContent = isNaN(n) ? 'JARE tiene ' + money(p) : !d ? 'Calza exacto' : !S.cfg.rep ? 'Se guarda como saldo inicial' : d < 0 ? 'Salieron ' + money(-d) + ' que no has registrado' : 'Entraron ' + money(d) + ' que no has registrado' }) },
    async save() { const B = Core.balances(S), first = !S.cfg.rep?.at, real = {}, todo = [];
      S.accs.forEach((x, i) => { const n = Core.num(V('r' + i)); if (isNaN(n)) bad('Falta el saldo de ' + x.name + '.'); real[x.id] = n; const d = Math.round((n - phys(x.id, B)) * 100) / 100; if (d) todo.push([x.id, d]) });
      let fx = S.cfg.rep?.fx; if (!fxOk()) { const c = Core.num(V('fc')), v = Core.num(V('fv')); if (!(c > 0)) bad('Falta el tipo de cambio de compra.'); if (!(v > 0)) bad('Falta el tipo de cambio de venta.'); if (c < 100 || v > 2000) bad('Revisá el tipo de cambio. Va en colones por un dólar.'); if (v < c) bad('La venta no puede ser menor que la compra. Revisá si los pusiste al revés.'); fx = { c, v, d: Core.today() } }
      if (first) for (const [acc, amt] of todo) await putTx({ id: nid(), type: 'ajuste', acc, amt, note: 'Saldo inicial', d: Core.today(), at: Date.now() }); else await settle(todo.map(([p, d]) => [p, -d]));
      await run(() => col.doc('cfg').update({ rep: { at: Date.now(), real, fx }, usd: fx.v, fxh: { [fx.d]: { c: fx.c, v: fx.v } } })); tab = tab === 'cta' ? 'cta' : 'inicio'; return first || !todo.length ? 'Reporte enviado. Todo calza.' : 'Reporte enviado. Falta explicar ' + (todo.length === 1 ? 'una diferencia.' : 'dos diferencias.') } },
  exp: { html(a) { const t = S.tx.find(t => t.id === a), out = t.amt < 0, other = S.accs.find(x => x.id !== t.acc), bn = S.cfg.mail?.banks?.[t.acc] === 'bn'; return `<h2>${out ? 'Salieron' : 'Entraron'} ${money(Math.abs(t.amt))}</h2><p class="mut">En ${esc(name(t.acc))}. Contá qué fue. Si fueron varios movimientos, registralos uno por uno.</p>${sel('type', '¿Qué fue?', (out ? ['gasto', 'sout', 'tras'] : ['sin', 'sal', 'ing', 'tras']).map(k => [k, k === 'tras' ? (out ? 'Lo pasé a ' : 'Vino de ') + (other?.name || 'otra cuenta') : T[k]]), out ? 'gasto' : bn ? 'sin' : 'ing')}${amtI(Math.abs(t.amt))}<div id="wcat">${sel('cat', 'Categoría', CATS.map(c => [c, c]), 'Comida')}</div>${inp('note', 'Detalle', '', 'maxlength="80" placeholder="Dónde, de quién o para qué"')}${end('Guardar')}` },
    live() { $('wcat').hidden = V('type') !== 'gasto' },
    async save(a) { const t = S.tx.find(t => t.id === a), amt = need(), type = V('type'), out = t.amt < 0, other = S.accs.find(x => x.id !== t.acc)?.id; if (amt > Math.abs(t.amt)) bad('Solo falta explicar ' + money(Math.abs(t.amt)) + '.');
      const n = { id: dlg.id ||= nid(), type, amt, acc: type === 'tras' && !out ? other : t.acc, to: type === 'tras' ? (out ? other : t.acc) : null, cat: type === 'gasto' ? V('cat') : null, note: V('note'), d: Core.today(), at: Date.now() };
      await putTx(n); await settle(Core.legs(n, S.loans)); return 'Guardado: ' + T[type] + ' de ' + money(amt) } },
  mail: { html() { if (LOCAL) { const m = S.cfg.mail || {}, B = [['', 'Otro banco'], ...Object.entries(Core.BANKS).map(([k, b]) => [k, b.name])]; return `<h2>Tus bancos</h2>${S.accs.map((x, i) => sel('b' + i, esc(x.name) + ' es del banco', B, m.banks?.[x.id] || '')).join('')}${end('Guardar')}` } const m = S.cfg.mail || {}, B = [['', 'No leer avisos'], ...Object.entries(Core.BANKS).map(([k, b]) => [k, b.name])]; return `<h2>Leer avisos de mi Gmail</h2><p class="s mut">JARE solo lee los avisos del BCR y del Banco Nacional, tu colilla y los SINPE que te reenvía tu iPhone. No envía, borra ni cambia correos.</p>${inp('mail', 'Tu Gmail', m.addr || '', 'type="email" inputmode="email" autocapitalize="none" maxlength="120" placeholder="nombre@gmail.com"')}${S.accs.map((x, i) => sel('b' + i, esc(x.name) + ' es del banco', B, m.banks?.[x.id] || '')).join('')}${inp('pay', 'Correo que manda tu colilla de salario (opcional)', m.pay || '', 'type="email" inputmode="email" autocapitalize="none" maxlength="120"')}${m.since ? '' : sel('since', 'Desde cuándo', [['now', 'Solo avisos nuevos, desde ahora'], ['month', 'También los de este mes']], 'now')}${sel('mode', 'Cuando llegue un aviso', [['auto', 'Guardarlo solo'], ['ask', 'Mostrármelo antes de guardar']], m.mode || 'auto')}<p class="s mut" id="mhint"></p>${end('Guardar y leer')}` },
    live() { if (LOCAL) return; $('mhint').textContent = V('since') === 'month' ? 'Después de traer los del mes, cuadrá el saldo de cada cuenta.' : '' },
    async save() { if (LOCAL) { const banks = {}; S.accs.forEach((x, i) => banks[x.id] = V('b' + i)); await put('cfg', { ...S.cfg, mail: { banks } }); return 'Bancos guardados' } const addr = V('mail').toLowerCase(), m = S.cfg.mail || {}; if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) bad('Revisá tu correo, por ejemplo nombre@gmail.com.');
      const banks = {}; S.accs.forEach((x, i) => banks[x.id] = V('b' + i)); const used = Object.values(banks).filter(Boolean);
      if (!used.length) bad('Elegí el banco de al menos una cuenta.'); if (new Set(used).size < used.length) bad('Cada cuenta tiene que ser de un banco distinto.');
      const since = m.since || (V('since') === 'month' ? new Date(Core.today().slice(0, 7) + '-01T00:00:00').getTime() : Date.now());
      const pay = V('pay').toLowerCase(); if (pay && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pay)) bad('Revisá el correo de la colilla.');
      const mail = { addr, pay, sms: !!m.sms, banks, mode: V('mode'), since, last: m.last && JSON.stringify(m.banks) === JSON.stringify(banks) ? m.last : null };
      await put('cfg', { ...S.cfg, mail }); setTimeout(() => readMail(true), 300) } },
  atajo: { html: () => `<h2>SINPE que te llegan al Nacional</h2><p class="mut">El Banco Nacional no avisa por correo cuando recibís un SINPE. Si te llega un SMS, tu iPhone puede reenviarlo a tu Gmail y JARE lo registra.</p><ol><li>Agregá tu Gmail en la app Mail del iPhone.</li><li>Abrí <b>Atajos</b>, entrá a <b>Automatización</b> y tocá <b>+</b>.</li><li>Elegí <b>Mensaje</b>. En “El mensaje contiene” poné <b>SINPE</b> y marcá <b>Ejecutar inmediatamente</b>.</li><li>Creá una automatización vacía y agregá la acción <b>Enviar correo</b>.</li><li>En el contenido poné <b>Entrada del atajo</b>. En destinatario, <b>${esc(S.cfg.mail.addr)}</b>. En asunto, <b>JARE</b>.</li><li>Quitá la opción de mostrar el correo antes de enviarlo.</li></ol><p class="s mut">No reenviés mensajes con códigos o claves.</p>${end('Ya lo hice')}`,
    async save() { await run(() => col.doc('cfg').update({ mail: { sms: true } })); return 'Listo. El próximo SINPE debería entrar solo.' } },
  rev: { html(a) { const p = pend.find(p => p.id === a); return `<h2>Aviso del banco</h2><p>${esc(p.note)}</p>${p.review ? `<p class="s mut">${p.amt > 0 ? 'Calculado con la venta del dólar de tu último reporte. Corregilo si tu banco rebajó otro monto.' : 'Escribí el monto que se rebajó en colones.'}</p>` : ''}${sel('type', 'Tipo', ['gasto', 'sin', 'sout', 'sal', 'ing', 'tras'].map(k => [k, T[k]]), p.type)}${amtI(p.amt > 0 ? p.amt : '')}<div class="two">${sel('acc', '<span id="lacc">Cuenta</span>', accL(), p.acc)}<div id="wto">${sel('to', 'Hacia', accL(), p.to || S.accs.find(x => x.id !== p.acc)?.id)}</div><div id="wcat">${sel('cat', 'Categoría', CATS.map(c => [c, c]), p.cat || 'Otros')}</div></div>${inp('note', 'Detalle', p.note, 'maxlength="80"')}${inp('d', 'Fecha', p.d, 'type="date"')}${end('Guardar', '<button type="button" class="btn alt" id="del">Ignorar</button>')}` },
    live() { F.tx.live() },
    async save(a) { const p = pend.find(p => p.id === a), type = V('type'), t = { id: a, type, amt: need(), acc: V('acc'), to: type === 'tras' ? V('to') : null, cat: type === 'gasto' ? V('cat') : null, note: V('note'), d: needDate(), at: p.at }; if (t.to === t.acc) bad('Elegí dos cuentas distintas.'); if (LOCAL) await addMsg(t); else { await putTx(t); if (p.at < (S.cfg.rep?.at || 0)) await settle(Core.legs(t, S.loans)) } pend = pend.filter(x => x !== p); return 'Guardado: ' + money(t.amt) },
    async del(a) { const p = pend.find(p => p.id === a); await putTx({ id: a, type: p.type, amt: p.amt > 0 ? p.amt : 0, acc: p.acc, note: p.note, d: p.d, at: p.at, del: true }); pend = pend.filter(x => x !== p) } },
  clave: { html: () => `<h2>Cambiar contraseña</h2><p class="mut">Usuario: ${esc(S.cfg.lock.user)}</p>${pwd('p-old', 'Contraseña actual', 'current-password')}${pwd('p-new', 'Contraseña nueva', 'new-password')}${pwd('p-new2', 'Repetí la nueva', 'new-password')}${end('Cambiar')}`,
    async save() { const k = S.cfg.lock; if (await digest($('p-old').value, k.salt, k.it) !== k.hash) bad('La contraseña actual no es correcta.'); const e = checkNew($('p-new').value, $('p-new2').value); if (e) bad(e); const lock = await makeLock(k.user, $('p-new').value); await run(() => col.doc('cfg').update({ lock })); return 'Contraseña cambiada' } },
  dup: { html(a) { const g = dups().find(g => g.some(t => t.id === a)); return `<h2>¿Cobro doble?</h2><p>${esc(g[0].note)}, ${g.length} veces ${money(g[0].amt)} el ${esc(fecha(g[0].d))}.</p><p class="mut">Miralo en tu banco. Si solo lo cobró una vez, borrá el repetido.</p>${end('Son compras distintas', '<button type="button" class="btn alt" id="del">Borrar el repetido</button>')}` },
    async save(a) { for (const t of dups().find(g => g.some(t => t.id === a)) || []) await putTx({ ...t, ok: true }); return 'Listo, no te aviso más de estas' },
    async del(a) { const t = S.tx.find(t => t.id === a); await putTx({ ...t, del: true }); await round(t, true); toast('Repetido borrado', () => putTx(t)) } },
  reglas: { html() { const R = S.cfg.round || {}; return `<h2>Alertas y ahorro</h2>${inp('low', 'Avisarme si una cuenta baja de', S.cfg.low || '', 'inputmode="decimal" placeholder="₡0"')}${S.vaults.length ? sel('step', 'Redondear cada compra y congelar el vuelto', [['0', 'No redondear'], ['100', 'A los ₡100'], ['500', 'A los ₡500'], ['1000', 'A los ₡1 000']], String(R.step || 0)) + sel('v', 'Guardar el vuelto en', S.vaults.map(v => [v.id, v.name + ', de ' + name(v.acc)]), R.v) + '<p class="s mut">Solo redondea compras hechas con la misma cuenta donde está esa plata.</p>' + `<div class="two">${inp('pct', 'Congelar del salario %', S.cfg.sal?.pct || '', 'inputmode="numeric" placeholder="Ej. 10"')}${sel('sv', 'Guardarlo en', S.vaults.map(v => [v.id, v.name + ', de ' + name(v.acc)]), S.cfg.sal?.v)}</div>` : '<p class="s mut">Para ahorrar el vuelto de cada compra, primero creá una cuenta congelada.</p>'}${end('Guardar')}` },
    async save() { const pct = V('pct') ? Core.num(V('pct')) : 0; if (!(pct >= 0 && pct <= 90)) bad('El porcentaje va de 0 a 90.'); const step = +V('step') || 0, low = V('low') ? need('low') : null; await put('cfg', { ...S.cfg, low, round: step ? { step, v: V('v') } : null, sal: pct ? { pct, v: V('sv') } : null }); return 'Reglas guardadas' } },
  revision: { html() { const B = Core.balances(S), ids = new Set(S.accs.map(a => a.id)), vs = new Set(S.vaults.map(v => v.id)), rs = [
      ['Todos los movimientos tienen monto, fecha y cuenta', S.tx.every(t => isFinite(t.amt) && (t.type === 'ajuste' || t.amt > 0) && /^\d{4}-\d\d-\d\d$/.test(t.d) && ids.has(t.acc))],
      ['Ninguna cuenta congelada está en negativo', S.vaults.every(v => B[v.id] >= 0)], ['Cada préstamo y cada traslado tiene origen y destino', S.loans.every(l => (ids.has(l.src) || vs.has(l.src)) && ids.has(l.dst)) && S.tx.every(t => !['tras', 'cong', 'desc'].includes(t.type) || ids.has(t.to) || vs.has(t.to)) && S.tx.every(t => t.type !== 'pago' || S.loans.some(l => l.id === t.loan))],
      ['No hay posibles cobros dobles', !dups().length], ['No hay diferencias sin explicar', !S.accs.some(x => loose(x.id))], ['No hay avisos del banco por revisar', !pend.length], ['El reporte está al día', !late()], ['Ninguna cuenta está en negativo', S.accs.every(x => B[x.id] >= 0)]]; const bad = rs.filter(r => !r[1]).length;
      return `<h2>${bad ? (bad === 1 ? 'Hay una cosa' : 'Hay ' + bad + ' cosas') + ' por atender' : 'Todo en orden'}</h2><div class="box" style="margin:0">${rs.map(r => `<div class="row"><span><b>${r[0]}</b></span><span class="${r[1] ? 'pos' : ''}" style="${r[1] ? '' : 'color:var(--cop)'}">${r[1] ? 'Bien' : 'Revisar'}</span></div>`).join('')}</div><p class="s mut">Revisado: movimientos ${S.tx.length}, préstamos ${S.loans.length}, congeladas ${S.vaults.length}.</p>${end('')}` }, async save() { } },
  copia: { html: () => `<h2>Copia de seguridad</h2><p class="mut">${LOCAL ? 'Tus datos están solo en este teléfono. Hacé una copia cada semana y guardala en Archivos o en iCloud.' : 'Tus datos ya se guardan solos. Esta copia es un respaldo extra que podés guardar en Archivos.'} No incluye tu contraseña.</p>${dl ? '<button type="button" class="btn alt" id="bkp">Descargar copia</button>' : '<p class="s mut">Para descargar la copia, abrí JARE en el navegador.</p>'}<label>Recuperar desde una copia<input type="file" id="bkfile" accept=".json,application/json"></label><p class="s mut">Solo agrega lo que falte. No borra ni cambia lo que ya tenés.</p>${end('Recuperar')}`,
    async save() { const f = $('bkfile').files[0]; if (!f) bad('Escogé el archivo de la copia.'); let j; try { j = JSON.parse(await f.text()) } catch { bad('Ese archivo no es una copia de JARE.') } if (j?.app !== 'JARE' || !j.docs || typeof j.docs !== 'object') bad('Ese archivo no es una copia de JARE.');
      let n = 0; for (const [id, x] of Object.entries(j.docs)) { if (!/^[\w-]{1,80}$/.test(id) || !['vault', 'loan', 'bill', 'con', 'cita', 'card', 'cobro', 'mes'].includes(x?.k)) continue; const cur = raw[id];
        if (!cur) { await put(id, x); n += x.k === 'mes' ? Object.keys(x.tx || {}).length : 1 } else if (x.k === 'mes') { const tx = Object.fromEntries(Object.entries(x.tx || {}).filter(([i]) => !S.known.has(i))), c = Object.keys(tx).length; if (c) { await run(() => col.doc(id).update({ tx })); n += c } } }
      return n ? 'Recuperé ' + n + (n === 1 ? ' dato' : ' datos') : 'No faltaba nada' } },
  estado: { html() { const w = oneView(); return `<h2>Estado de cuenta</h2><p class="mut">${esc(oneName())}, ${esc(w.m ? fecha(w.m + '-01', { month: 'long', year: 'numeric' }) : 'todos los movimientos')}</p><div class="box" style="margin:0;background:var(--pan2)">${[['Saldo al empezar', w.before], ['Entró', w.inn], ['Salió', w.out], ['Saldo final', w.end]].map(([t, n]) => `<div class="row"><span>${t}</span><span class="n">${money(n)}</span></div>`).join('')}</div><p class="s mut">${LOCAL ? 'Podés mandarla por correo o WhatsApp. Lleva' : 'Te llega'} una imagen con los movimientos y un archivo para Excel. Para otro mes, cambialo antes en la lista.</p>${end(w.L.length ? (LOCAL ? 'Compartir' : 'Mandarme el correo') : '')}` },
    async save() { await stateMail(); return LOCAL ? 'Estado de cuenta listo' : 'Te mandé el estado de cuenta' } },
  budget: { html: () => `<h2>Presupuesto del mes</h2><p class="mut">Dejá en blanco lo que no querés limitar.</p><div class="two">${CATS.map((c, i) => inp('c' + i, esc(c), S.cfg.budget?.[c] || '', 'inputmode="decimal" placeholder="₡0"')).join('')}</div>${end('Guardar')}`,
    async save() { const budget = {}; CATS.forEach((c, i) => { const v = V('c' + i); if (v) { const n = Core.num(v); if (!(n >= 0)) bad('Revisá el monto de ' + c + '.'); budget[c] = n } }); await put('cfg', { ...S.cfg, budget }); return 'Presupuesto guardado' } },
  bill: { html(a) { const b = S.bills.find(b => b.id === a); return `<h2>${b ? 'Editar pago' : 'Nuevo pago'}</h2>${inp('note', 'Nombre', b?.name || '', 'maxlength="40" placeholder="Ej. Internet"')}${amtI(b?.amt || '')}${sel('freq', '¿Cada cuánto?', [['mes', 'Cada mes'], ['quin', 'Cada quincena'], ['ano', 'Cada año'], ['una', 'Una sola vez']], b?.freq || 'mes')}<div class="two"><div id="wday">${inp('day', '<span id="lday">Día en que vence</span>', b?.day || '', 'inputmode="numeric" placeholder="1 a 31"')}</div><div id="wdate">${inp('date', 'Fecha en que vence', b?.date || '', 'type="date"')}</div>${inp('ref', 'Contrato o recibo', b?.ref || '', 'maxlength="30" placeholder="Opcional"')}${sel('acc', 'Se paga de', accL(), b?.acc)}${sel('cat', 'Categoría', CATS.map(c => [c, c]), b?.cat || 'Servicios')}${inp('debt', 'Si es deuda, total que debés', b?.debt || '', 'inputmode="decimal" placeholder="Opcional"')}</div><p class="s mut" id="apt"></p>${end('Guardar', b ? '<button type="button" class="btn alt" id="del">Borrar</button>' : '')}` },
    live() { const k = V('freq'), dt = k === 'una' || k === 'ano'; $('wday').hidden = dt; $('wdate').hidden = !dt; const x = Core.num(V('amt')), q = dt && V('date') ? Math.floor((Core.day(V('date')) - Core.day(Core.today())) / 15) : 0; $('apt').textContent = x > 0 && q > 1 ? 'Si apartás ' + money(Math.ceil(x / q)) + ' cada quincena, llegás con la plata completa.' : ''; $('lday').textContent = k === 'quin' ? 'Primer día, de 1 a 15' : 'Día en que vence' },
    async save(a) { const b = S.bills.find(b => b.id === a), freq = V('freq'), one1 = freq === 'una' || freq === 'ano', day = +V('day'), date = V('date'); if (!V('note')) bad('Poné un nombre.'); const amt = need(); if (one1 ? !date : !(Number.isInteger(day) && day >= 1 && day <= (freq === 'quin' ? 15 : 31))) bad(one1 ? 'Escogé la fecha.' : freq === 'quin' ? 'El primer día va de 1 a 15. El segundo cae 15 días después.' : 'El día va de 1 a 31.'); if (/^\d{15,16}$/.test(V('ref').replace(/[\s-]/g, ''))) bad('Eso parece un número de tarjeta. Poné solo el contrato o recibo.'); await put(a || (dlg.id ||= 'f' + nid()), { k: 'bill', ref: V('ref'), name: V('note'), amt, freq, day: one1 ? null : day, date: one1 ? date : null, debt: V('debt') ? need('debt') : null, acc: V('acc'), cat: V('cat'), at: b?.at || (one1 && date < Core.today() ? new Date(date + 'T12:00').getTime() : Date.now()) }); return 'Pago guardado' },
    async del(a) { const { id, ...x } = S.bills.find(b => b.id === a); await put(id, { ...x, del: true }); toast('Pago borrado', () => put(id, x)) } },
  paybill: { html(a) { const o = billList().find(o => o.pid === a), b = o.b; return `<h2>${esc(b.name)}</h2><p class="mut">Vence el ${esc(fecha(o.due))}. </p><div class="end">${b.ref ? `<button type="button" class="btn alt" data-tel="${esc(b.ref)}">Copiar contrato</button>` : ''}<button type="button" class="btn alt" data-tel="${esc(String(b.amt))}">Copiar monto</button></div><p class="s mut">Pagalo en la app de tu banco, en pago de servicios, y volvé a marcarlo.</p>${amtI(b.amt)}<div class="two">${sel('acc', 'Pagado desde', accL(), b.acc)}${inp('d', 'Fecha', Core.today(), 'type="date"')}</div>${end('Ya lo pagué', `<button type="button" class="btn alt" data-f="bill" data-a="${esc(b.id)}">Editar</button>`)}` },
    async save(a) { const b = billList().find(o => o.pid === a).b, amt = need(), d = needDate(); await putTx({ id: a, type: 'gasto', amt, acc: V('acc'), cat: b.cat, note: b.name, d, at: Date.now() }); return 'Pagado: ' + b.name } },
  quin: { html() { const L = quinPays(), M = LOCAL || S.cfg.mail; return `<h2>¿Qué tenés que pagar esta quincena?</h2><p class="mut">${esc(quinTxt(quin()))}</p>${L.length ? `<div class="box" style="margin:0;background:var(--pan2)">${L.map(p => `<div class="row"><span><b>${esc(p.n)}</b><small>${p.d < Core.today() ? 'Venció' : 'Vence'} el ${esc(fecha(p.d, { day: 'numeric', month: 'long' }))}</small></span><span class="n">${money(p.x)}</span></div>`).join('')}</div><p>Total: <b class="n">${money(L.reduce((x, p) => x + p.x, 0))}</b></p>` : '<p>Todavía no hay pagos anotados. Agregá luz, internet, alquiler, tarjetas o préstamos.</p>'}<button type="button" class="btn alt" id="addpay">Agregar un pago</button>${L.length && !M ? '<p class="s mut">Para mandarte el correo, primero activá tu Gmail en Inicio.</p>' : ''}${end(L.length ? (LOCAL ? 'Compartir imagen' : M ? 'Mandarme el correo' : 'Listo') : 'No tengo pagos').replace('>Cerrar<', '>Después<')}` },
    async save() { const L = quinPays(), M = LOCAL || S.cfg.mail, sent = L.length > 0 && !!M; if (sent) await quinMail(L); await run(() => col.doc('cfg').update({ quin: { k: quin().k, at: Date.now(), sent } })); return sent ? (LOCAL ? 'Imagen lista' : 'Te mandé el correo con tus pagos') : 'Listo, quedó anotado' } },
  sms: { html: () => `<h2>Pegar aviso del banco</h2><label>Copiá todo el correo del banco, o la lista que te da Claude, y pegalo aquí<textarea id="f-txt" rows="5"></textarea></label>${end('Leer')}`,
    async save() { const t = V('txt'); if (!t) bad('Pegá el mensaje primero.'); if (bankLogin(t)) { open('accesos'); return 'keep' } const Z = parseMsg(t); if (Z === 'no') bad('El banco no aprobó esa compra, no hay nada que anotar.'); if (Z?.length === 1 && S.known.has(Z[0].id) && S.tx.some(x => x.id === Z[0].id)) bad('Ese aviso ya está anotado.'); if (Z?.length) { imp = Z; open('imp'); return 'keep' }
      const r = Core.sms(t); open('tx', r.type, { amt: r.amt ? String(r.amt) : '', note: r.note }); $('err').textContent = r.usd ? 'El aviso está en dólares. Escribí el monto en colones.' : r.amt ? '' : 'No encontré el monto. Escribilo vos.'; return 'keep' } },
  tx: { html(a) { const e = S.tx.find(t => t.id === a), t = e || { type: a || 'gasto', d: Core.today(), acc: defAcc(a) || (() => { try { return localStorage.banco_acc } catch { } })() || S.accs[0].id };
      return `<h2>${e ? 'Editar movimiento' : 'Nuevo movimiento'}</h2>${sel('type', 'Tipo', ['gasto', 'sin', 'sout', 'sal', 'ing', 'tras'].map(k => [k, T[k]]), t.type)}${amtI(e ? e.amt : '')}<div class="two">${sel('acc', '<span id="lacc">Cuenta</span>', accL(), t.acc)}<div id="wto">${sel('to', 'Hacia', accL(), t.to || S.accs.find(x => x.id !== t.acc)?.id)}</div><div id="wcat">${sel('cat', 'Categoría', CATS.map(c => [c, c]), t.cat || 'Comida')}</div></div>${e ? '' : '<div class="chips" id="fav"></div>'}${inp('note', 'Detalle', t.note || '', 'maxlength="80" placeholder="Dónde, de quién o para qué"')}${inp('d', 'Fecha', t.d, 'type="date"')}${end('Guardar')}` },
    live(ev) { const k = V('type'); if (ev?.target.id === 'f-type' && dlg.f === 'tx' && !S.tx.some(t => t.id === dlg.a)) { const d = defAcc(k); if (d) { $('f-acc').value = d; if (V('to') === d) $('f-to').value = S.accs.find(x => x.id !== d)?.id } } $('wto').hidden = k !== 'tras'; $('wcat').hidden = k !== 'gasto'; $('lacc').textContent = k === 'tras' ? 'Desde' : 'Cuenta'; if ($('fav') && $('fav').dataset.k !== k) { $('fav').dataset.k = k; const g = {}; for (const t of S.tx) if (t.type === k && t.note) (g[t.note.trim().toLowerCase()] ||= []).push(t); $('fav').innerHTML = (k === 'sin' || k === 'sout' ? S.cons.map(c => { delete g[c.name.trim().toLowerCase()]; return `<button type="button" data-con="${esc(c.id)}">${esc(c.name)}</button>` }).join('') : '') + Object.values(g).filter(x => x.length > 1).sort((x, y) => y.length - x.length).slice(0, 4).map(x => { const t = x.sort((p, q) => q.at - p.at)[0]; return `<button type="button" data-fav="${esc(t.id)}">${esc(t.note)}</button>` }).join('') } },
    async save(a) { const e = S.tx.find(t => t.id === a), type = V('type'), t = { id: e?.id || (dlg.id ||= nid()), type, amt: need(), acc: V('acc'), to: type === 'tras' ? V('to') : null, cat: type === 'gasto' ? V('cat') : null, note: V('note'), d: needDate(), at: e?.at || Date.now(), ...(e && { m: e.m }) };
      if (t.to === t.acc) bad('Elegí dos cuentas distintas.'); const L = e ? [] : Core.legs(t, S.loans), hit = L.length === 1 && loose(t.acc)?.amt === L[0][1]; await putTx(t); if (hit) await settle(L); if (e || type === 'gasto') await round(t); if (e || type === 'sal') await payday(t); try { if (type === 'gasto' || type === 'sout') localStorage.banco_acc = t.acc } catch { } return 'Guardado: ' + T[type] + ' de ' + money(t.amt) } },
  ver: { html(a) { const t = allTx().find(t => t.id === a), own = ['gasto', 'sin', 'sout', 'sal', 'ing', 'tras'].includes(t.type); return `<h2>${esc(t.note || T[t.type])}</h2><p class="n" style="font-size:34px">${money(t.amt)}</p><p>${esc(T[t.type])}, ${esc(fecha(t.d))}</p>${t.type === 'loan' ? '<p class="s mut">Si lo borrás, también se quitan sus pagos.</p>' : ''}<button type="button" class="btn alt" data-share="${esc(t.id)}">Compartir registro</button>${end(own ? 'Editar' : '', '<button type="button" class="btn alt" id="del">Borrar</button>')}` },
    async save(a) { open('tx', a); return 'keep' },
    async del(a) { const l = S.loans.find(l => l.id === a), t = S.tx.find(t => t.id === a);
      if (!vaultOk(l ? { loans: S.loans.filter(x => x !== l) } : { tx: S.tx.filter(x => x !== t) })) bad('No se puede borrar: una cuenta congelada quedaría en negativo.');
      if (l) { const { id, ...x } = l; await put(id, { ...x, del: true }); toast('Préstamo borrado', () => put(id, x)) }
      else { await putTx({ ...t, del: true }); await round(t, true); await payday(t, true); toast('Movimiento borrado', async () => { await putTx(t); await round(t); await payday(t) }) } } },
  cuenta: { html(a) { const B = Core.balances(S), p = phys(a, B); return `<h2>${esc(name(a))}</h2><div class="calc"><p>En el banco real debería haber</p><p class="n" style="font-size:32px">${money(p)}</p><p class="s">${money(B[a])} disponible y ${money(p - B[a])} congelado</p></div>${amtI('', '¿No calza? Escribí el saldo real')}${end('Cuadrar saldo')}` },
    async save(a) { const r = Core.num(V('amt')); if (isNaN(r)) bad('Escribí el saldo que ves en tu banco.'); const x = Math.round((r - phys(a, Core.balances(S))) * 100) / 100; if (!x) return 'El saldo ya calza'; await putTx({ id: dlg.id ||= nid(), type: 'ajuste', acc: a, amt: x, d: Core.today(), at: Date.now() }); return 'Saldo cuadrado: ' + (x > 0 ? '+' : '') + money(x) } },
  vault: { html(a) { const v = S.vaults.find(v => v.id === a); return `<h2>${v ? 'Editar congelada' : 'Nueva cuenta congelada'}</h2>${inp('note', 'Nombre', v?.name || '', 'maxlength="30" placeholder="Ej. Emergencias"')}${v ? '' : sel('acc', 'Sale de', accL()) + amtI('', 'Cuánto congelar')}${v?.until > Core.today() ? `<p class="s mut">Congelada hasta el ${esc(fecha(v.until))}. Podés alargar la fecha, no acortarla.</p>` : ''}${inp('until', 'Congelada hasta (opcional)', v?.until || '', 'type="date"')}${inp('goal', 'Meta (opcional)', v?.goal || '', 'inputmode="decimal" placeholder="₡0"')}${end('Guardar')}` },
    async save(a) { const v = S.vaults.find(v => v.id === a), nm = V('note') || bad('Poné un nombre.'), until = V('until') || null, goal = V('goal') ? need('goal') : null;
      if (v?.until > Core.today() && !(until >= v.until)) bad('Mientras esté congelada solo podés alargar la fecha.');
      if (!v && until && until <= Core.today()) bad('La fecha tiene que ser futura.');
      if (v) { const { id, ...x } = v; await put(id, { ...x, name: nm, until, goal }); return 'Guardada' }
      const amt = V('amt') ? need() : 0, acc = V('acc'); if (amt > Core.balances(S)[acc]) bad('No hay tanto disponible en ' + name(acc) + '.');
      const id = dlg.id ||= 'v' + nid(); await put(id, { k: 'vault', name: nm, acc, until, goal, at: Date.now() });
      if (amt) await putTx({ id: id + '-i', type: 'cong', acc, to: id, amt, note: nm, d: Core.today(), at: Date.now() }); return 'Cuenta congelada creada' } },
  freeze: { html(a) { const v = S.vaults.find(v => v.id === a); return `<h2>${v.env ? 'Poner plata en' : 'Congelar en'} ${esc(v.name)}</h2><p>Disponible en ${esc(name(v.acc))}: <b>${money(Core.balances(S)[v.acc])}</b></p>${amtI()}${end(v.env ? 'Poner' : 'Congelar')}` },
    async save(a) { const v = S.vaults.find(v => v.id === a), amt = need(); if (amt > Core.balances(S)[v.acc]) bad('No hay tanto disponible.'); await putTx({ id: dlg.id ||= nid(), type: 'cong', acc: v.acc, to: a, amt, note: v.name, d: Core.today(), at: Date.now() }); return money(amt) + (v.env ? ' en ' + v.name : ' congelados') } },
  melt: { html(a) { const v = S.vaults.find(v => v.id === a); return `<h2>${v.env ? 'Sacar de' : 'Descongelar'} ${esc(v.name)}</h2><p>Vuelve a ${esc(name(v.acc))}. Hay <b>${money(Core.balances(S)[a])}</b></p>${amtI()}${end(v.env ? 'Sacar' : 'Descongelar')}` },
    async save(a) { const v = S.vaults.find(v => v.id === a), amt = need(); if (v.until > Core.today()) bad('Todavía está congelada.'); if (amt > Core.balances(S)[a]) bad('No hay tanto en esta cuenta.'); await putTx({ id: dlg.id ||= nid(), type: 'desc', acc: v.acc, to: a, amt, note: v.name, d: Core.today(), at: Date.now() }); return money(amt) + ' disponibles' } },
  loan: { html(a) { const B = Core.balances(S); return `<h2>Pedirle a tu banco</h2>${inp('note', '¿Para qué?', '', 'maxlength="40" placeholder="Ej. Arreglar la moto"')}${amtI()}<div class="two">${sel('src', 'La plata sale de', [...S.vaults, ...S.accs].map(x => [x.id, x.name + ' (' + money(B[x.id]) + ')']), a)}${sel('acc', 'Y entra a', accL(), S.accs.find(x => x.id !== a)?.id)}${inp('rate', 'Interés anual %', '24', 'inputmode="decimal"')}${inp('n', 'Cuotas mensuales', '6', 'inputmode="numeric"')}</div>${inp('mora', 'Mora: interés anual extra si te atrasás %', '12', 'inputmode="decimal"')}<label class="ck"><input type="checkbox" id="f-auto" checked>Cobrarme la cuota automáticamente</label><div class="calc" id="calc"></div>${end('Pedir préstamo')}` },
    live() { const a = Core.num(V('amt')), r = V('rate') ? Core.num(V('rate')) : 0, n = +V('n'); if (!(a > 0 && r >= 0 && n >= 1)) { $('calc').textContent = 'Escribí el monto para ver la cuota.'; return } const c = Core.cuota(a, r, n); $('calc').innerHTML = `<p>Pagás ${n} ${n === 1 ? 'cuota' : 'cuotas'} de</p><p class="n" style="font-size:30px">${money(c)}</p><p class="s">Interés aproximado: ${money(Math.max(0, Math.round(c * n - a)))}. Primera cuota: ${esc(fecha(Core.addMonths(Core.today(), 1)))}.</p>` },
    async save() { const amt = needInt(), src = V('src'), dst = V('acc'), rate = V('rate') ? Core.num(V('rate')) : 0, mora = V('mora') ? Core.num(V('mora')) : 0, n = +V('n');
      if (src === dst) bad('La plata tiene que salir de un lugar y entrar a otro.'); if (amt > Core.balances(S)[src]) bad('No hay tanto en ' + name(src) + '.'); if (!(rate >= 0 && rate <= 100 && mora >= 0 && mora <= 100)) bad('El interés va de 0 a 100% anual.'); if (!(Number.isInteger(n) && n >= 1 && n <= 60)) bad('Las cuotas van de 1 a 60.');
      const id = dlg.id ||= 'l' + nid(), from = S.vaults.find(v => v.id === src)?.acc || src; await put(id, { k: 'loan', name: V('note') || 'Préstamo', src, dst, amt, rate, mora, n, cuota: Core.cuota(amt, rate, n), auto: $('f-auto').checked, d: Core.today(), at: Date.now() }); tab = 'pre'; return from !== dst ? `Listo. Pasá ${money(amt)} de ${name(from)} a ${name(dst)} en tu banco real.` : 'Préstamo aprobado: ' + money(amt) } },
  pay: { html(a) { const l = S.loans.find(l => l.id === a), st = Core.loan(l, S.tx, Core.today()); return `<h2>Pagar ${esc(l.name)}</h2><div class="end"><button type="button" class="btn alt" data-v="${st.next}">Cuota ${money(st.next)}</button><button type="button" class="btn alt" data-v="${st.owed}">Todo ${money(st.owed)}</button></div>${amtI(st.next)}${sel('acc', 'Pagar desde', accL().filter(x => x[0] !== l.src), l.dst)}${end('Pagar')}` },
    async save(a) { const l = S.loans.find(l => l.id === a), st = Core.loan(l, S.tx, Core.today()), amt = needInt(), acc = V('acc'); if (amt > st.owed) bad('Solo debés ' + money(st.owed) + '.'); if (amt > Core.balances(S)[acc]) bad('No hay tanto disponible en ' + name(acc) + '.');
      const to = S.vaults.find(v => v.id === l.src)?.acc || l.src; await putTx({ id: dlg.id ||= nid(), type: 'pago', loan: a, acc, amt, note: l.name, d: Core.today(), at: Date.now() }); return to !== acc ? `Pago registrado. Pasá ${money(amt)} de ${name(acc)} a ${name(to)} en tu banco real.` : 'Pago registrado: ' + money(amt) } }
};
/* ---------- SINPE por la app del banco: JARE copia los datos, el banco mueve la plata ---------- */
const SP = 'banco_sp', spGet = () => { try { return JSON.parse(localStorage[SP]) } catch { return null } }, spDel = () => { delete localStorage[SP] };
Object.assign(F, {
  sinpe: { html(a) { const C = [...S.cons].sort((x, y) => nz(x.name) < nz(y.name) ? -1 : 1); return `<h2>Enviar SINPE</h2>${C.length ? sel('con', 'Para', [...C.map(c => [c.id, c.name + ', ' + tel(c.tel)]), ['', 'Otro número']], a || C[0].id) : ''}<div id="wtel">${inp('tel', 'Teléfono', '', 'type="tel" inputmode="tel" maxlength="16" placeholder="8888-8888"')}</div>${amtI()}${sel('acc', 'Sale de', S.accs.map(x => [x.id, [x.name, Core.BANKS[S.cfg.mail?.banks?.[x.id]]?.name].filter(Boolean).join(', ')]), defAcc('sout') || S.accs[0].id)}${inp('note', 'Detalle', '', 'maxlength="60" placeholder="Para qué es"')}${end('Continuar')}<button type="button" class="lnk" data-go="tx|sout|">Solo anotar uno que ya hice</button>` },
    live() { $('wtel').hidden = !!V('con') },
    async save() { const c = S.cons.find(c => c.id === V('con')), t = c ? c.tel : V('tel').replace(/\D/g, '').replace(/^506(?=\d{8}$)/, ''), amt = need(), acc = V('acc'); if (!/^[2-9]\d{7}$/.test(t)) bad('El teléfono lleva 8 números.'); if (amt > Core.balances(S)[acc]) bad('No hay tanto disponible en ' + name(acc) + '.');
      localStorage[SP] = JSON.stringify({ id: nid(), to: c?.name || tel(t), tel: t, amt, acc, note: V('note'), at: Date.now() }); open('sinpe2'); return 'keep' } },
  sinpe2: { html() { const p = spGet(); if (!p) return `<h2>SINPE</h2><p class="mut">No hay ningún SINPE pendiente.</p>${end('')}`; const bk = Core.BANKS[S.cfg.mail?.banks?.[p.acc]]?.name; return `<h2>Hacelo en tu banco</h2><div class="calc"><p>Para ${esc(p.to)}</p><p class="n" style="font-size:36px">${money(p.amt)}</p><p>${esc(tel(p.tel))}</p><p class="s">Sale de ${esc([name(p.acc), bk].filter(Boolean).join(', '))}</p></div><div class="end"><button type="button" class="btn" data-tel="${esc(p.tel)}">Copiar número</button><button type="button" class="btn alt" data-tel="${esc(String(p.amt))}">Copiar monto</button></div><ol><li>Abrí la app ${bk ? 'del ' + esc(bk) : 'de tu banco'} y entrá a SINPE Móvil.</li><li>Pegá el número y el monto, y revisá el nombre que sale.</li><li>Volvé aquí cuando el banco te confirme.</li></ol><p><b>¿Ya salió?</b></p>${end('Sí, salió', '<button type="button" class="btn alt" id="del">No lo hice</button>')}` },
    async save() { const p = spGet(); if (!p) return; await putTx({ id: p.id, type: 'sout', amt: p.amt, acc: p.acc, note: p.to + (p.note ? ', ' + p.note : ''), d: dayOf(p.at), at: p.at }); spDel(); return 'Anotado: ' + money(p.amt) + ' para ' + p.to },
    async del() { spDel(); toast('No se anotó nada') } },
  segur: { html: () => `<h2>Seguridad</h2>${listB(rowb('clave', '', 'Cambiar contraseña', 'Usuario: ' + S.cfg.lock.user, '›') + rowb('accesos', '', 'Registro de entradas', 'Quién entró y quién lo intentó', '›') + rowb('revision', '', 'Revisar JARE', 'Que todo calce', '›'))}${faceOK ? `<button type="button" class="btn alt" id="faceb">${faceGet() ? 'Quitar Face ID' : 'Activar Face ID'}</button>` : ''}${end('')}`, async save() { } },
  accesos: { html() { const L = logGet(), n = L.filter(x => !x.ok && x.at > Date.now() - 30 * 864e5).length; try { localStorage.banco_logv = Date.now() } catch { } return `<h2>Registro de entradas</h2><p class="mut">${n ? (n === 1 ? 'Un intento fallido' : n + ' intentos fallidos') + ' en los últimos 30 días.' : 'Sin intentos fallidos en los últimos 30 días.'} Si ves algo que no fuiste vos, cambiá tu contraseña.</p>${L.length ? listB(L.slice(0, 40).map(x => `<div class="row"><span><b>${esc(x.m)}</b><small>${esc(fecha(dayOf(x.at), { weekday: 'long', day: 'numeric', month: 'long' }))}, ${esc(hour(x.at))}</small></span><span class="${x.ok ? 'pos' : ''}" style="${x.ok ? '' : 'color:var(--cop)'}">${x.ok ? 'Entró' : 'Falló'}</span></div>`).join('')) : '<p class="mut">Desde ahora anoto cada entrada.</p>'}${end('')}` }, async save() { } }
});

/* ---------- Versión nueva: se instala solo si la persona quiere ---------- */
// 131 se muestra 13.1 y 140 se muestra 14
const verTxt = v => v > 100 ? String(v / 10) : String(v);
let upd = null; const VER = window.JARE_V || 0, updLater = () => { try { return localStorage.banco_upd } catch { } };
async function lookUpd() {
  if (!LOCAL || !window.caches || !VER) return;
  try { const n = Math.max(0, ...(await caches.keys()).map(k => +(/^jare-(\d+)$/.exec(k)?.[1] || 0))); if (n <= VER) return; const c = await caches.open('jare-' + n); if (!await c.match('lista')) return;
    const nov = await (await c.match('novedades.json'))?.json().catch(() => null); if (upd?.v === n) return; upd = { v: n, n: nov?.n || [] }; if (openGate) { if (tab === 'inicio') render(); if (!dlg) nag() } } catch { }
}
async function checkUpd() { try { const g = await navigator.serviceWorker?.getRegistration(); await g?.update(); const w = g?.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'activated') lookUpd() }) } catch { } await lookUpd() }
if (LOCAL) { setTimeout(checkUpd, 4000); setInterval(checkUpd, 36e5); document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpd() }) }
Object.assign(F, { nueva: { html: () => { try { if (upd) localStorage.banco_upd = upd.v + '|' + Core.today() } catch { } return upd ? `<h2>Nueva versión ${verTxt(upd.v)}</h2>${upd.n.length ? `<ul style="margin:0;padding-left:20px;display:grid;gap:8px">${upd.n.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}<p>Tus datos, tu contraseña y Face ID quedan igual.</p><p class="s mut">Si escogés Después, seguís usando la app como está. La encontrás en Ajustes.</p>${end('Actualizar ahora').replace('>Cerrar<', '>Después<')}` : `<h2>Estás al día</h2><p class="mut">Tenés la versión ${verTxt(VER)} de Banco JARE.</p>${end('')}` },
  async save() { if (!upd) return; const u = 'jare-' + upd.v; if (!await (await caches.open(u)).match('lista')) bad('No terminó de descargar. Probá otra vez en un momento.'); await queue; await (await caches.open('jare-cfg')).put('v', new Response(u)); location.reload(); return 'keep' } } });
/* ---------- Leer avisos del banco, cobrar y pagar ---------- */
// Anota en el registro una entrada a la app del banco. Devuelve si el texto era eso
function bankLogin(text) {
  const t = text.replace(/\s+/g, ' '), lg = /inicio de sesi[oó]n (exitoso|fallido|no exitoso)|ha iniciado una sesi[oó]n/i.exec(t); if (!lg) return false;
  const w = /(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\D{1,12}(\d{1,2}):(\d{2})(?::\d{2})? ?([ap])?/i.exec(t); if (!w) return false;
  let h = +w[4]; if (/p/i.test(w[6] || '') && h < 12) h += 12; if (/a/i.test(w[6] || '') && h === 12) h = 0;
  const at = new Date(+(w[3].length === 2 ? '20' + w[3] : w[3]), +w[2] - 1, +w[1], h, +w[5]).getTime(), m = /nacional|bncr|BN M/i.test(t) ? 'Banco Nacional' : /bcr/i.test(t) ? 'BCR Móvil' : 'Banco', L = logGet();
  if (!L.some(x => x.at === at && x.m === m)) try { localStorage.banco_log = JSON.stringify([...L, { at, m, ok: !/fallido|no exitoso/i.test(lg[1] || '') }].sort((a, b) => b.at - a.at).slice(0, 300)) } catch { }
  return true;
}
/* ---------- Conexión automática: un lector en el Gmail de la persona entrega los avisos a JARE ---------- */
const GS = "// Banco JARE: lee solo los avisos de tus bancos en tu Gmail. No manda, no borra ni cambia correos.\nvar CLAVE = '@CLAVE@';\nvar DE = @DE@;\nfunction salida(x) { return ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON); }\nfunction doGet() { return ContentService.createTextOutput('El lector de Banco JARE funciona.'); }\nfunction limpio(h) {\n  return h.replace(/<(style|script|head|title)[\\s\\S]*?<\\/\\1>/gi, ' ').replace(/<!--[\\s\\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')\n    .replace(/&nbsp;|&#160;/gi, ' ').replace(/\\s+/g, ' ').trim().slice(0, 6000);\n}\nfunction doPost(e) {\n  try {\n    var p = JSON.parse(e.postData.contents);\n    if (p.k !== CLAVE) return salida({ error: 'clave' });\n    var desde = Math.max(Number(p.desde) || 0, Date.now() - 62 * 864e5), o = Math.max(0, Number(p.o) || 0), L = [];\n    var hilos = GmailApp.search('{' + DE.map(function (d) { return 'from:' + d; }).join(' ') + '} after:' + Math.floor(desde / 1000), o, 20);\n    hilos.forEach(function (h) {\n      h.getMessages().forEach(function (m) {\n        var de = m.getFrom().toLowerCase().replace(/^.*<([^>]+)>.*$/, '$1').trim(), t = m.getDate().getTime();\n        if (DE.indexOf(de) < 0 || t < desde) return;\n        L.push({ id: m.getId(), t: t, de: de, a: m.getSubject(), x: limpio(m.getBody()) });\n      });\n    });\n    return salida({ L: L, sigue: hilos.length === 20 ? o + 20 : null });\n  } catch (x) { return salida({ error: String(x).slice(0, 200) }); }\n}\n";
const conGet = () => { try { return JSON.parse(localStorage.banco_con) || {} } catch { return {} } }, conSet = x => { localStorage.banco_con = JSON.stringify({ ...conGet(), ...x }) }, conOn = () => !!conGet().url;
const conErr = e => e?.say || (e === 'clave' ? 'La clave no coincide. Copiá el código otra vez y volvé a publicarlo.' : 'No pude conectar. Revisá que en “Quién tiene acceso” diga Cualquier persona y que tengás internet.');
const plain = h => { const e = document.createElement('textarea'); e.innerHTML = h; return e.value.replace(/[\u200b\u00a0]/g, ' ').replace(/\s+/g, ' ').trim() };
let conBusy = false, conLast = 0;
async function conAsk(o, desde) {
  const c = conGet(), ac = new AbortController(), tm = setTimeout(() => ac.abort(), 90000);
  try { const q = await fetch(c.url, { method: 'POST', body: JSON.stringify({ k: c.key, desde, o }), credentials: 'omit', signal: ac.signal }), j = JSON.parse(await q.text()); if (j.error) throw j.error; if (!Array.isArray(j.L)) throw 'formato'; return j } finally { clearTimeout(tm) }
}
async function conRead(force) {
  if (!conOn() || conBusy || !openGate || !S.ready || !col || (!force && Date.now() - conLast < 12e4)) return 0;
  conBusy = true; conLast = Date.now(); let n = 0;
  try {
    const c = conGet(), t0 = Date.now(), desde = c.last ? Math.min(c.last - 2 * 864e5, c.pmin || Infinity) : new Date(Core.today().slice(0, 7) + '-01T00:00:00').getTime(), M = []; let o = 0;
    do { const j = await conAsk(o, desde); M.push(...j.L); o = j.sigue } while (o && M.length < 1500);
    const seen = new Set(c.seen || []), used = new Set(), P = [...pend];
    for (const m of M.sort((a, b) => a.t - b.t)) {
      if (seen.has(m.id)) continue; const x = plain(m.x), subj = plain(m.a); let ok = true;
      if (/sesi[oó]n/i.test(subj)) bankLogin(x);
      else if (c.pay && m.de === c.pay) { if (/colilla/i.test(subj)) { const y = Core.salary(subj, x), acc = accOf('bcr') || S.accs[0].id; if (y.amt > 0) n += await conSave({ id: 'x-' + m.id, type: 'sal', amt: y.amt, note: y.note, d: y.d || dayOf(m.t), at: m.t, acc, to: null }, used) } }
      else if (!/estado de cuenta|dispositivo|condiciones|matr[ií]cula/i.test(subj)) {
        const Z = parseMsg(x); if (Z && Z !== 'no') for (const { bank, bank2, ...t } of Z) { const acc = accOf(bank), to = t.type === 'tras' ? accOf(bank2) : null; if (acc && (t.type !== 'tras' || (to && to !== acc))) n += await conSave({ ...t, acc, to }, used) }
        else if (!Z && Core.bankOf(m.de)) { const us = /(\d{2})\/(\d{2})\/(\d{4}) [\d:]+ \d{4,} \d{6,} ([\d.,]+) D[OÓ]LAR\S*(?: (?:USA|EE\.?UU\.?|ESTADOS UNIDOS|AMERICANO))? (.+?) Aprobad/i.exec(x), y = us ? { type: 'gasto', amt: Math.round(Core.num(us[4]) * (S.cfg.usd || 0)), note: (us[5] + ' ($' + us[4] + ')').slice(0, 80), d: us[3] + '-' + us[2] + '-' + us[1] } : Core.mail(subj, x), acc = accOf(Core.bankOf(m.de)); if (acc && !y.skip && !P.some(p => p.id === 'x-' + m.id) && !S.known.has('x-' + m.id) && /transacci|voucher|sinpe|transferencia|dep[oó]sito/i.test(subj)) P.push({ id: 'x-' + m.id, type: y.type, amt: y.amt > 0 ? y.amt : 0, note: y.note || subj, d: y.d || dayOf(m.t), at: m.t, acc, to: null, cat: null }); if (P.some(p => p.id === 'x-' + m.id)) ok = false }
      }
      if (ok) seen.add(m.id);
    }
    pend = P.filter(p => !S.known.has(p.id)); conSet({ pmin: pend.length ? Math.min(...pend.map(p => p.at)) : 0, last: t0, seen: [...seen].slice(-1500), err: '', n }); if (n && !dlg) toast(n === 1 ? 'Un movimiento nuevo de tu correo' : n + ' movimientos nuevos de tu correo'); render(); return n;
  } catch (e) { console.warn(e); conSet({ err: conErr(e) }); if (force) throw { say: conErr(e) }; return 0 } finally { conBusy = false }
}
async function conSave(t, used) {
  if (S.known.has(t.id)) return 0; const tw = S.tx.find(x => !x.id.startsWith('x-') && !used.has(x.id) && x.type === t.type && x.acc === t.acc && x.amt === t.amt && x.d === t.d); if (tw) { used.add(tw.id); return 0 }
  const full = { ...t, cat: t.type === 'gasto' ? guess(t.note) : null }; await addMsg(full); if (t.at >= firstAt(t.acc)) { if (t.type === 'gasto') await round(full); if (t.type === 'sal') await payday(full) } return 1;
}
Object.assign(F, {
  auto: { html() { const c = conGet(); if (!c.key) conSet({ key: b64(crypto.getRandomValues(new Uint8Array(24))).replace(/\W/g, '') });
      if (c.url) return `<h2>Conexión automática</h2><div class="calc"><p>${c.err ? esc(c.err) : c.last ? 'Conectada. Última revisión: ' + esc(hour(c.last)) : 'Conectada'}</p></div><p class="mut">Cada vez que abrís JARE, lee sola los avisos del BCR y del Nacional y anota compras, SINPE, traslados y entradas a tu banco.</p>${end('Revisar', '<button type="button" class="btn alt" id="del">Desconectar</button>')}`;
      if (!S.accs.some(a => S.cfg.mail?.banks?.[a.id])) return `<h2>Conexión automática</h2><p>Primero decime de qué banco es cada cuenta.</p><button type="button" class="btn" data-f="mail">Escoger mis bancos</button>${end('')}`;
      return `<h2>Conexión automática</h2><p class="mut">Se hace una sola vez, con tu Gmail. Queda en tu cuenta de Google y no pasa por nadie más.</p>${inp('pay', 'Correo que te manda la colilla (opcional)', c.pay || '', 'type="email" inputmode="email" autocapitalize="none" maxlength="120"')}<button type="button" class="btn" id="cgs">1. Copiar el código</button><a class="btn alt" style="text-align:center;text-decoration:none" href="https://script.google.com/create" target="_blank" rel="noopener">2. Abrir Google Apps Script</a><ol start="3"><li>Borrá lo que haya, pegá el código y guardalo.</li><li>Tocá <b>Implementar</b>, <b>Nueva implementación</b> y escogé <b>Aplicación web</b>.</li><li>En “Ejecutar como” dejá <b>Yo</b>. En “Quién tiene acceso” poné <b>Cualquier persona</b>.</li><li>Dale permiso a tu cuenta y copiá la dirección que termina en <b>/exec</b>.</li></ol>${inp('url', '7. Pegala aquí', '', 'type="url" inputmode="url" autocapitalize="none" placeholder="https://script.google.com/…/exec"')}${end('Conectar')}` },
    async save() { if (conOn()) { const n = await conRead(true); open('auto'); toast(n ? n + (n === 1 ? ' movimiento nuevo' : ' movimientos nuevos') : 'No hay avisos nuevos'); return 'keep' }
      const u = V('url'), y = V('pay').toLowerCase(); if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,}\/exec$/.test(u)) bad('La dirección empieza con https://script.google.com y termina en /exec.'); if (y !== (conGet().pay || '')) bad('Cambiaste el correo de la colilla. Copiá el código otra vez y publicalo de nuevo.'); conSet({ url: u, last: 0, seen: [] }); $('ok').textContent = 'Leyendo tu correo…'; let n; try { n = await conRead(true) } catch (e) { conSet({ url: '' }); $('ok').textContent = 'Conectar'; throw e } open('auto'); toast(n + (n === 1 ? ' movimiento anotado solo' : ' movimientos anotados solos')); return 'keep' },
    async del() { conSet({ url: '', key: '', last: 0, err: '' }); toast('Conexión apagada') } }
});
let imp = [];
const accOf = b => S.accs.find(a => S.cfg.mail?.banks?.[a.id] === b)?.id || null, IMPT = ['gasto', 'sin', 'sout', 'ing', 'sal', 'tras'];
// Devuelve la lista de movimientos, 'no' si fue rechazada o null si no reconoce el texto
function parseMsg(text) {
  const L = [], one = text.replace(/\*/g, '').replace(/\|/g, m => /^\s*JARE\|/m.test(text) ? m : ' ').replace(/[ \t\u00a0]+/g, ' ');
  if (/^\s*JARE\|/m.test(text)) { for (const l of text.split('\n')) { const [k, type, d, h, amt, note, ref, bank] = l.trim().split('|'); if (k === 'JARE' && IMPT.includes(type) && /^\d{4}-\d\d-\d\d$/.test(d) && +amt > 0 && /^[\w-]{3,60}$/.test(ref || '')) L.push({ id: 'x-' + ref, type, amt: +amt, note: (note || '').slice(0, 80), d, at: new Date(d + 'T' + (/^\d\d:\d\d$/.test(h) ? h : '12:00') + ':00').getTime(), bank }) } return L.length ? L : null }
  const t = one.replace(/\s+/g, ' '); let no = 0;
  for (const m of t.matchAll(/(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})(?::\d{2})? (\d{4,}) (\d{6,}) ([\d.,]+) (COLON(?: COSTA RICA)?|D[OÓ]LAR\S*(?: (?:USA|EE\.?UU\.?|ESTADOS UNIDOS|AMERICANO))?) (.+?) (Aprobad[ao]|Rechazad[ao]|Denegad[ao]|Reversad[ao]|Anulad[ao])/gi)) { if (!/^aprob/i.test(m[11])) { no++; continue } if (!/^colon/i.test(m[9])) return null; L.push({ id: 'x-' + m[7], type: 'gasto', amt: Core.num(m[8]), note: m[10].replace(/ CRI$/, '').slice(0, 80), d: m[3] + '-' + m[2] + '-' + m[1], at: new Date(+m[3], m[2] - 1, +m[1], +m[4], +m[5]).getTime(), bank: 'bcr' }) }
  if (L.length || no) return L.length ? L : 'no';
  const v = /comprobante de ?compra/i.test(t); if (!v && !/debitado de su cuenta|acreditado en su cuenta|transferencia entre cuentas/i.test(t)) return null;
  const x = Core.mail(v ? 'Voucher Digital' : '', one); if (x.review || x.skip || !(x.amt > 0) || !x.d) return null; const eb = x.entity && Object.keys(Core.BANKS).find(b => Core.BANKS[b].entity.test(x.entity)), my = v ? 'bn' : 'bcr', tr = eb && eb !== my;
  const hm = /(\d{1,2}):(\d{2})(?::\d{2})? ?([ap])?/i.exec(t.slice(Math.max(0, t.search(/\d{1,2}\/\d{1,2}\/\d{4}/)))), ref = (/(?:referencia|\bREF|Documento):? ?(\d{8,})/i.exec(t) || [])[1]; let h = hm ? +hm[1] : 12; if (hm?.[3] && /p/i.test(hm[3]) && h < 12) h += 12; if (hm?.[3] && /a/i.test(hm[3]) && h === 12) h = 0;
  return [{ id: 'x-' + (ref || [x.d, x.type, x.amt].join('-').replace(/\W/g, '-')), type: tr ? 'tras' : x.type, amt: x.amt, note: x.note, d: x.d, at: new Date(x.d + 'T' + String(h).padStart(2, '0') + ':' + (hm ? hm[2] : '00') + ':00').getTime(), bank: tr && x.type !== 'sout' ? eb : my, bank2: tr ? (x.type === 'sout' ? eb : my) : null }];
}
const iniOf = acc => S.tx.find(t => t.type === 'ajuste' && t.note === 'Saldo inicial' && t.acc === acc);
// Lo anterior al primer reporte ya estaba dentro del saldo: se anota sin cambiarlo
const firstAt = acc => iniOf(acc)?.first || iniOf(acc)?.at || (S.cfg.rep0 || S.cfg.rep?.at || 0);
async function addMsg(t) {
  const legs = Core.legs(t, S.loans);
  if (t.at < firstAt(t.acc)) for (const [acc, x] of legs) { if (!S.accs.some(a => a.id === acc)) continue; const o = iniOf(acc), first = firstAt(acc); await putTx({ ...(o || { id: 'ini-' + acc, type: 'ajuste', acc, note: 'Saldo inicial', amt: 0 }), amt: Math.round(((o?.amt || 0) - x) * 100) / 100, first, d: !o || t.d < o.d ? t.d : o.d, at: Math.min(o?.at ?? t.at, t.at - 1) }) }
  await putTx(t); if (t.at >= firstAt(t.acc) && t.at < (S.cfg.rep?.at || 0)) await settle(legs);
}
const impNew = () => imp.filter(x => !S.tx.some(t => t.id === x.id)), impAcc = x => accOf(x.bank);
const same = x => S.tx.some(t => t.type === x.type && t.amt === x.amt && t.d === x.d && !t.id.startsWith('x-'));
Object.assign(F, {
  imp: { html() { const L = impNew(), old = imp.length - L.length, need1 = [...new Set(L.filter(x => !impAcc(x)).map(x => x.bank || ''))]; if (!L.length) return `<h2>Ya estaban</h2><p class="mut">Todos esos movimientos ya están anotados.</p>${end('')}`;
      return `<h2>${L.length === 1 ? 'Un movimiento' : L.length + ' movimientos'}</h2>${old ? `<p class="s mut">${old === 1 ? 'Otro ya estaba anotado.' : 'Otros ' + old + ' ya estaban anotados.'}</p>` : ''}${need1.map(b => sel('b-' + b, 'Cuenta del ' + (Core.BANKS[b]?.name || 'banco'), accL(), b === 'bn' ? S.accs.at(-1).id : S.accs[0].id)).join('')}<div class="box" style="margin:0;background:var(--pan2);max-height:46vh;overflow-y:auto">${L.map(x => `<label class="row ck" ><input type="checkbox" data-im="${esc(x.id)}" ${same(x) ? '' : 'checked'}><span style="flex:1"><b>${esc(x.note || T[x.type])}</b><small>${esc([T[x.type], fecha(x.d, { day: 'numeric', month: 'short' }), same(x) && 'parece que ya lo anotaste'].filter(Boolean).join(', '))}</small></span><span class="n">${money(x.amt)}</span></label>`).join('')}</div><p class="s mut">Lo anterior a tu primer reporte se anota sin cambiar tu saldo, porque ya estaba rebajado.</p>${end('Anotar')}` },
    async save() { const on = new Set([...document.querySelectorAll('[data-im]')].filter(e => e.checked).map(e => e.dataset.im)), L = impNew().filter(x => on.has(x.id)).sort((a, b) => a.at - b.at); if (!L.length) bad('Marcá al menos uno.'); const by = Object.fromEntries([...new Set(L.map(x => x.bank || ''))].map(b => [b, accOf(b) || V('b-' + b)])); let n = 0;
      for (const { bank, bank2, ...x } of L) { const acc = by[bank || '']; await addMsg({ ...x, acc, to: x.type === 'tras' ? (accOf(bank2) !== acc && accOf(bank2)) || S.accs.find(a => a.id !== acc).id : null, cat: x.type === 'gasto' ? guess(x.note) : null }); n++ } imp = []; return n === 1 ? 'Movimiento anotado' : n + ' movimientos anotados' } },
  cobros: { html() { const L = S.cobros.filter(c => !c.paid); return `<h2>Recibir plata</h2>${L.length ? `<p>Te deben <b class="n">${money(L.reduce((x, c) => x + c.amt, 0))}</b></p>${listB(L.sort((a, b) => a.at - b.at).map(c => rowb('cobro', c.id, c.name, (c.note ? c.note + ', ' : '') + 'desde el ' + fecha(dayOf(c.at), { day: 'numeric', month: 'short' }), money(c.amt))).join(''))}` : '<p class="mut">Pedile a alguien que te pague por SINPE. JARE escribe el mensaje, lo mandás por WhatsApp y queda anotado quién te debe.</p>'}<button type="button" class="btn" data-f="cobrar">Hacer un cobro</button><button type="button" class="btn alt" data-f="recibir">Mi cuenta para recibir</button>${end('')}` }, async save() { } },
  cobrar: { html() { return `<h2>Hacer un cobro</h2>${S.cons.length ? `<div class="chips">${S.cons.slice(0, 6).map(c => `<button type="button" data-con="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div>` : ''}${inp('note', '¿A quién le cobrás?', '', 'maxlength="40"')}${amtI()}${inp('why', '¿Por qué? (opcional)', '', 'maxlength="60" placeholder="Ej. La mitad de la cena"')}${inp('tel', 'Tu número de SINPE', S.cfg.tel ? tel(S.cfg.tel) : '', 'type="tel" inputmode="tel" maxlength="16" placeholder="8888-8888"')}${end('Guardar y compartir')}` },
    async save() { const nm = V('note') || bad('Poné a quién le cobrás.'), amt = need(), t = V('tel').replace(/\D/g, '').replace(/^506(?=\d{8}$)/, ''); if (!/^[2-9]\d{7}$/.test(t)) bad('Tu número de SINPE lleva 8 números.'); if (t !== S.cfg.tel) await put('cfg', { ...S.cfg, tel: t }); const id = dlg.id ||= 'k' + nid(); await put(id, { k: 'cobro', name: nm, amt, note: V('why'), at: Date.now() }); open('cobro', id); return 'keep' } },
  cobro: { html(a) { const c = S.cobros.find(c => c.id === a); return `<h2>${esc(c.name)} te debe</h2><p class="n" style="font-size:36px">${money(c.amt)}</p>${c.note ? `<p class="mut">${esc(c.note)}</p>` : ''}<div class="calc"><p id="cbt">${esc(cobTxt(c))}</p></div><button type="button" class="btn" id="cbs">Compartir por WhatsApp o mensaje</button>${sel('acc', 'Cuando te pague, entra a', accL(), defAcc('sin') || S.accs[0].id)}${end('Ya me pagó', '<button type="button" class="btn alt" id="del">Borrar</button>')}` },
    async save(a) { const { id, ...c } = S.cobros.find(c => c.id === a); await putTx({ id: a + '-p', type: 'sin', amt: c.amt, acc: V('acc'), note: c.name + (c.note ? ', ' + c.note : ''), d: Core.today(), at: Date.now() }); await put(id, { ...c, paid: Date.now() }); return c.name + ' te pagó ' + money(c.amt) },
    async del(a) { const { id, ...c } = S.cobros.find(c => c.id === a); await put(id, { ...c, del: true }); toast('Cobro borrado', () => put(id, c)) } }
});
// Tu cuenta real para recibir depósitos. Queda solo en este teléfono, fuera de la copia de seguridad
const ibGet = () => { try { return JSON.parse(localStorage.banco_iban) || {} } catch { return {} } };
const ibFmt = x => x.replace(/(.{4})(?=.)/g, '$1 ');
const ibOk = x => /^CR\d{20}$/.test(x) && [...(x.slice(4) + '1227' + x.slice(2, 4))].reduce((a, d) => (a * 10 + +d) % 97, 0) === 1;
Object.assign(F, {
  recibir: { html() { const I = ibGet(), L = S.accs.filter(a => I[a.id]); return `<h2>Mi cuenta</h2>${S.cfg.tel ? `<div class="calc"><p>SINPE Móvil</p><p class="n" style="font-size:28px">${esc(tel(S.cfg.tel))}</p></div><button type="button" class="btn alt" data-tel="${esc(S.cfg.tel)}">Copiar SINPE</button>` : ''}${L.map(a => `<div class="calc"><p>${esc([a.name, Core.BANKS[S.cfg.mail?.banks?.[a.id]]?.name].filter(Boolean).join(', '))}</p><p class="n" style="font-size:17px">${esc(ibFmt(I[a.id]))}</p></div><div class="end"><button type="button" class="btn alt" data-tel="${esc(I[a.id])}">Copiar cuenta</button><button type="button" class="btn" data-ibs="${esc(a.id)}">Compartir</button></div>`).join('') || (S.cfg.tel ? '' : '<p class="mut">Guardá aquí tu número de SINPE y tu cuenta IBAN. Los compartís con un toque y la plata te cae en tu banco.</p>')}<button type="button" class="btn alt" data-f="misdatos">${L.length || S.cfg.tel ? 'Cambiar mis datos' : 'Poner mis datos'}</button><p class="s mut">Cuando te depositen, pegá el aviso del banco o anotalo como SINPE entró.</p>${end('')}` }, async save() { } },
  misdatos: { html() { const I = ibGet(); return `<h2>Mis datos para recibir</h2>${inp('tel', 'Tu número de SINPE', S.cfg.tel ? tel(S.cfg.tel) : '', 'type="tel" inputmode="tel" maxlength="16" placeholder="8888-8888"')}${S.accs.map((a, i) => inp('ib' + i, 'IBAN de ' + esc(a.name), I[a.id] ? ibFmt(I[a.id]) : '', 'autocapitalize="characters" spellcheck="false" maxlength="34" placeholder="CR y 20 números"')).join('')}<p class="s mut">El IBAN lo ves en la app de tu banco. Solo sirve para recibir y queda en este teléfono. Nunca pongás claves.</p>${end('Guardar')}` },
    async save() { const t = V('tel').replace(/\D/g, '').replace(/^506(?=\d{8}$)/, ''), I = {}; if (t && !/^[2-9]\d{7}$/.test(t)) bad('El número de SINPE lleva 8 números.'); S.accs.forEach((a, i) => { const x = V('ib' + i).toUpperCase().replace(/[\s-]/g, ''); if (!x) return; if (!ibOk(x)) bad('El IBAN de ' + a.name + ' no es válido. Copialo de la app de tu banco.'); I[a.id] = x }); localStorage.banco_iban = JSON.stringify(I); if (t !== (S.cfg.tel || '')) await put('cfg', { ...S.cfg, tel: t || null }); open('recibir'); return 'keep' } }
});
const cobTxt = c => 'Hola, ' + c.name + '. Me podés pagar ' + money(c.amt).replace(/\u202f/g, ' ') + (c.note ? ' (' + c.note + ')' : '') + ' por SINPE Móvil al ' + tel(S.cfg.tel || '') + '. ¡Gracias!';
/* ---------- Gráficos ---------- */
const CIN = '#338ced', COUT = '#e76624', CCAT = { Comida: '#338ced', 'Súper': '#e76624', Transporte: '#00a888', Casa: '#d28e05', Servicios: '#e24d8b', Salud: '#0aac23', Ropa: '#9887ef', Ocio: '#eb6263', Deudas: '#c3cbe0', Otros: '#7f8db3' };
const KIN = ['sin', 'ing', 'sal'], KOUT = ['gasto', 'sout'], PERS = [['7', '7 días'], ['q', 'Quincena'], ['m', 'Mes'], ['6', '6 meses'], ['a', 'Año']];
let gPer = 'm'; try { gPer = localStorage.banco_per || 'm' } catch { }
const corto = n => { const a = Math.abs(n), f = (x, d) => x.toLocaleString('es-CR', { maximumFractionDigits: d }).replace(/[\s\u00a0\u202f]/g, ' '); return (n < 0 ? '−' : '') + (a >= 1e6 ? f(a / 1e6, 1) + ' M' : a >= 1e3 ? f(a / 1e3, a < 1e4 ? 1 : 0) + ' mil' : f(a, 0)) };
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
// Tramos del periodo y el periodo anterior del mismo largo
function gRange() {
  const td = Core.today(), dn = Core.day(td), mm = td.slice(0, 7), B = [], sh = d => fecha(d, { day: 'numeric', month: 'short' }).replace('.', '');
  let from, prev;
  if (gPer === '7' || gPer === 'q') { from = gPer === '7' ? Core.str(dn - 6) : quin().from; for (let k = Core.day(from); k <= dn; k++) B.push({ a: Core.str(k), b: Core.str(k), n: gPer === '7' ? fecha(Core.str(k), { weekday: 'short' }).replace('.', '') : String(+Core.str(k).slice(8)), l: fecha(Core.str(k), { weekday: 'long', day: 'numeric', month: 'long' }) }) }
  else if (gPer === 'm') { from = mm + '-01'; const last = +td.slice(8); for (let k = 1; k <= last; k += 7) { const a = mm + '-' + String(k).padStart(2, '0'), b = mm + '-' + String(Math.min(k + 6, last)).padStart(2, '0'); B.push({ a, b, n: +a.slice(8) + (a === b ? '' : '-' + +b.slice(8)), l: 'Del ' + sh(a) + ' al ' + sh(b) }) } }
  else { const n = gPer === '6' ? 6 : +td.slice(5, 7); for (let k = n - 1; k >= 0; k--) { const m = Core.addMonths(mm + '-01', -k).slice(0, 7); B.push({ a: m + '-01', b: m + '-31', n: fecha(m + '-01', { month: 'short' }).replace('.', ''), l: fecha(m + '-01', { month: 'long', year: 'numeric' }) }) } from = B[0].a }
  const len = dn - Core.day(from) + 1;
  if (gPer === 'm') { const p = Core.addMonths(from, -1); prev = [p, p.slice(0, 7) + '-' + td.slice(8)] } else prev = [Core.str(Core.day(from) - len), Core.str(Core.day(from) - 1)];
  return { from, to: td, B, prev, len };
}
const inR = (a, b) => S.tx.filter(t => t.d >= a && t.d <= b);
const ticks = mx => { const p = 10 ** Math.floor(Math.log10(mx || 1)), st = [1, 2, 2.5, 5, 10].map(x => x * p / 2).find(x => mx / x <= 4) || p * 5, o = []; for (let v = 0; v <= mx + st * .999; v += st) o.push(v); return o };
const bar4 = (x, y, w, h) => { const q = Math.min(4, h, w / 2); return `M${x} ${y + h}V${y + q}Q${x} ${y} ${x + q} ${y}H${x + w - q}Q${x + w} ${y} ${x + w} ${y + q}V${y + h}Z` };
function gBars(B, D) {
  const W = 360, H = 210, L = 54, bt = H - 22, tk = ticks(Math.max(...D.flat())), mx = tk.at(-1) || 1, y = v => bt - v / mx * (bt - 10), sl = (W - L) / B.length, w = Math.min(18, (sl - 6) / 2 - 1), ev = Math.ceil(B.length / 8);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Entradas y salidas">${tk.map(v => `<path d="M${L} ${y(v)}H${W}" stroke="#2c4278"/><text class="amt" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${corto(v)}</text>`).join('')}${B.map((b, i) => { const c = L + sl * (i + .5), [a, o] = D[i]; return `${a ? `<path d="${bar4(c - w - 1, y(a), w, bt - y(a))}" fill="${CIN}"/>` : ''}${o ? `<path d="${bar4(c + 1, y(o), w, bt - y(o))}" fill="${COUT}"/>` : ''}${i % ev === 0 ? `<text x="${c}" y="${H - 5}" text-anchor="middle">${esc(b.n)}</text>` : ''}<rect x="${L + sl * i}" y="0" width="${sl}" height="${H}" fill="transparent" data-tip="${esc(b.l + ': entró ' + money(a) + ', salió ' + money(o))}"/>` }).join('')}</svg>`;
}
function gLine(P) {
  const W = 360, H = 200, L = 54, bt = H - 22, vs = P.map(p => p.v); let lo = Math.min(...vs), hi = Math.max(...vs); if (hi - lo < Math.max(1000, hi * .02)) { lo -= Math.max(500, hi * .1); hi += Math.max(500, hi * .1) }
  const p10 = 10 ** Math.floor(Math.log10(hi - lo)), st = [.5, 1, 2, 5].map(x => x * p10).find(x => (hi - lo) / x <= 4), tk = []; for (let v = Math.floor(lo / st) * st; v < hi + st * .999; v += st) tk.push(v);
  const y = v => bt - (v - tk[0]) / (tk.at(-1) - tk[0]) * (bt - 14), x = i => P.length < 2 ? (L + W) / 2 : L + 6 + (W - L - 14) * i / (P.length - 1), sl = (W - L) / P.length, e = P.length - 1;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Tu plata en el tiempo">${tk.map(v => `<path d="M${L} ${y(v)}H${W}" stroke="#2c4278"/><text class="amt" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${corto(v)}</text>`).join('')}<path d="M${P.map((p, i) => x(i).toFixed(1) + ' ' + y(p.v).toFixed(1)).join('L')}" fill="none" stroke="${CIN}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(e)}" cy="${y(P[e].v)}" r="5" fill="${CIN}" stroke="#0f1f43" stroke-width="2"/><text x="${L}" y="${H - 5}">${esc(P[0].n)}</text><text x="${W}" y="${H - 5}" text-anchor="end">${esc(P[e].n)}</text>${P.map((p, i) => `<rect x="${L + sl * i}" y="0" width="${sl}" height="${H}" fill="transparent" data-tip="${esc(p.l + ': tenías ' + money(p.v))}"/>`).join('')}</svg>`;
}
function gDonut(R, tot) {
  let a = -Math.PI / 2; const pt = (r, t) => (80 + r * Math.cos(t)).toFixed(2) + ' ' + (80 + r * Math.sin(t)).toFixed(2);
  return `<svg viewBox="0 0 160 160" role="img" aria-label="Gastos por categoría">${R.map(([c, n]) => { const w = n / tot * Math.PI * 2, b = a + Math.min(w, Math.PI * 2 - .001), big = w > Math.PI ? 1 : 0, d = `M${pt(76, a)}A76 76 0 ${big} 1 ${pt(76, b)}L${pt(50, b)}A50 50 0 ${big} 0 ${pt(50, a)}Z`; a = b; return `<path d="${d}" fill="${CCAT[c] || CCAT.Otros}" stroke="#0f1f43" stroke-width="${R.length > 1 ? 2 : 0}" data-tip="${esc(c + ': ' + money(n) + ', ' + pct(n, tot) + '%')}"/>` }).join('')}<text x="80" y="74" text-anchor="middle">Gastaste</text><text class="amt big" x="80" y="94" text-anchor="middle">₡${corto(tot)}</text></svg>`;
}
const hbar = (n, x, mx, col, extra = '') => `<div class="hb"><span>${esc(n)}</span><b class="n">${money(x)}</b><i><u style="width:${Math.max(1, x / mx * 100)}%;background:${col}"></u></i>${extra}</div>`;
const byCat = L => { const C = {}; for (const t of L) if (t.type === 'gasto') C[CCAT[t.cat] ? t.cat : 'Otros'] = (C[CCAT[t.cat] ? t.cat : 'Otros'] || 0) + t.amt; return C };
// Consejos sacados solo de lo anotado
function tips(R) {
  const L = inR(R.from, R.to), P = inR(...R.prev), I = sumT(L, KIN), O = sumT(L, KOUT), po = sumT(P, KOUT), C = byCat(L), PC = byCat(P), T = [], add = (s, t, d) => T.push({ s, t, d }), B = Core.balances(S);
  if (I > 0) { const q = I - O, k = pct(q, I); q < 0 ? add(2, 'Gastás más de lo que entra', 'Entraron ' + money(I) + ' y salieron ' + money(O) + '. Te pasaste ' + money(-q) + '.') : k >= 20 ? add(0, 'Te está quedando plata', 'De cada ₡100 que entran te quedan ₡' + k + '.') : add(1, 'Te queda poco', 'De cada ₡100 que entran te quedan ₡' + k + '.') } else if (O > 0) add(1, 'Solo hay salidas', 'Salieron ' + money(O) + ' y no hay entradas anotadas en este periodo.');
  if (po > 0) { const k = pct(O - po, po); if (k > 15) add(2, 'Subió el gasto', 'Llevás ' + money(O - po) + ' más que en el periodo anterior, ' + k + '% más.'); else if (k < -10) add(0, 'Bajó el gasto', 'Llevás ' + money(po - O) + ' menos que en el periodo anterior.') }
  const g = Object.entries(C).sort((a, b) => b[1] - a[1]), G = g.reduce((x, c) => x + c[1], 0); if (g[0] && g.length > 1 && pct(g[0][1], G) >= 40) add(1, 'Mucho en ' + g[0][0].toLowerCase(), 'Se lleva ' + pct(g[0][1], G) + '% de tus gastos: ' + money(g[0][1]) + '.');
  const up = Object.entries(C).filter(([c, n]) => PC[c] > 0 && n > PC[c] * 1.3 && n - PC[c] > 5000).sort((a, b) => b[1] - PC[b[0]] - a[1] + PC[a[0]])[0]; if (up) add(1, up[0] + ' va en aumento', money(up[1] - PC[up[0]]) + ' más que en el periodo anterior.');
  const hm = L.filter(t => t.type === 'gasto' && t.amt <= 3000 && !t.id.startsWith('b-')); if (hm.length >= 5) add(1, 'Compras pequeñas', hm.length + ' compras de ₡3 000 o menos suman ' + money(sumT(hm, ['gasto'])) + '.');
  const bu = S.cfg.budget || {}, mc = byCat(inR(R.to.slice(0, 7) + '-01', R.to)); for (const c in bu) if (bu[c] > 0 && (mc[c] || 0) > bu[c]) add(2, 'Te pasaste en ' + c.toLowerCase(), money(mc[c] - bu[c]) + ' sobre tu límite del mes.');
  for (const c of S.cards) { const o = owedCard(c); if (o > c.limit * .3) add(2, 'Tarjeta ' + c.name + ' cargada', 'Usás ' + pct(o, c.limit) + '% del límite. Si no la pagás completa, el banco te cobra intereses.') }
  const cd = cdps().filter(v => !v.paid); if (cd.length) add(0, 'Tus certificados te dan', money(cd.reduce((x, v) => x + cdpInt(v), 0)) + ' de interés cuando venzan.');
  const li = S.loans.reduce((x, l) => x + Core.loan(l, S.tx, R.to).intPaid, 0); if (li >= 1) add(0, 'Te pagaste interés a vos', money(Math.round(li)) + ' que volvieron a tus cuentas.');
  const ice = S.vaults.reduce((x, v) => x + B[v.id], 0), all = S.accs.reduce((x, a) => x + B[a.id], ice); if (all > 0) ice > 0 ? add(0, 'Tenés plata apartada', pct(ice, all) + '% de tu plata está en sobres, congelada o en certificados.') : add(1, 'No tenés nada apartado', 'Un sobre o una congelada te ayuda a no gastarlo todo.');
  const se = S.tx.filter(t => t.type === 'ajuste' && t.note === SE && t.amt < 0).reduce((x, t) => x - t.amt, 0); if (se) add(2, 'Hay plata sin explicar', money(se) + ' salieron y no sabés en qué.');
  return T.sort((a, b) => b.s - a.s);
}
function renderGraf() {
  const R = gRange(), L = inR(R.from, R.to), I = sumT(L, KIN), O = sumT(L, KOUT), n0 = '<p class="mut" style="padding:24px 0">No hay movimientos en este periodo.</p>', tip = 'Tocá el gráfico para ver el detalle.';
  $('gper').innerHTML = PERS.map(([k, t]) => `<button data-per="${k}" aria-pressed="${k === gPer}">${t}</button>`).join('');
  const D = R.B.map(b => { const z = inR(b.a, b.b); return [sumT(z, KIN), sumT(z, KOUT)] });
  $('g0').innerHTML = `<div class="g3"><div>Entró<b class="n">${money(I)}</b></div><div>Salió<b class="n">${money(O)}</b></div><div>${I >= O ? 'Te quedó' : 'Te faltó'}<b class="n">${money(Math.abs(I - O))}</b></div></div><div class="gc"><p class="lg"><i style="background:${CIN}"></i>Entró<i style="background:${COUT}"></i>Salió</p>${I || O ? gBars(R.B, D) + `<p class="tip">${tip}</p>` : n0}</div>`;
  const C = byCat(L), tot = Object.values(C).reduce((x, y) => x + y, 0), sl = Object.keys(CCAT).filter(c => C[c]).map(c => [c, C[c]]), top = [...sl].sort((a, b) => b[1] - a[1]), M = {}; for (const t of L) if (t.type === 'gasto' && t.note) (M[nz(t.note)] ||= { n: t.note, x: 0, c: 0 }, M[nz(t.note)].x += t.amt, M[nz(t.note)].c++);
  const pl = Object.values(M).sort((a, b) => b.x - a.x).slice(0, innerHeight < 720 ? 1 : 4);
  $('g1').innerHTML = tot ? `<div class="gc"><div class="gd">${gDonut(sl, tot)}<div>${top.slice(0, 6).map(([c, n]) => `<p><i style="background:${CCAT[c]}"></i><span>${esc(c)}</span><b class="n">${pct(n, tot)}%</b></p>`).join('')}${top.length > 6 ? `<p class="mut s">y ${top.length - 6} más</p>` : ''}</div></div><p class="tip">${tip}</p></div>${pl.length ? `<div class="gc"><h3>Dónde más gastaste</h3>${pl.map(p => hbar(p.n + (p.c > 1 ? ', ' + p.c + ' veces' : ''), p.x, pl[0].x, '#f3cb68')).join('')}</div>` : ''}` : n0;
  const st = Math.max(1, Math.ceil(R.len / 45)), P = [], f0 = Math.max(Core.day(R.from), Math.min(...S.accs.map(a => firstAt(a.id) ? Core.day(dayOf(firstAt(a.id))) : Core.day(R.to)))); for (let k = f0; k <= Core.day(R.to); k += st) { const d = Core.str(k + st > Core.day(R.to) ? Core.day(R.to) : k), b = Core.balances(S, d); P.push({ v: Object.values(b).reduce((x, y) => x + y, 0), n: fecha(d, { day: 'numeric', month: 'short' }).replace('.', ''), l: fecha(d, { day: 'numeric', month: 'long' }) }) }
  const ty = [['Compras', t => t.type === 'gasto' && !t.id.startsWith('b-') && !t.card && t.cat !== 'Deudas'], ['Pagos fijos', t => t.id.startsWith('b-') && t.cat !== 'Deudas'], ['SINPE enviados', t => t.type === 'sout'], ['Tarjetas y deudas', t => t.type === 'gasto' && (t.card || t.cat === 'Deudas')]].map(([n, f]) => [n, L.filter(f).reduce((x, t) => x + t.amt, 0)]), ti = [['Salario', 'sal'], ['SINPE recibidos', 'sin'], ['Otras entradas', 'ing']].map(([n, k]) => [n, sumT(L, [k])]).filter(x => x[1]);
  $('g2').innerHTML = `<div class="gc"><h3>Tu plata en el tiempo</h3>${P.length > 1 ? gLine(P) + `<p class="tip">${tip}</p>${f0 > Core.day(R.from) ? '<p class="s mut">Empieza en tu primer reporte de saldos.</p>' : ''}` : '<p class="mut" style="padding:16px 0">Mañana vas a ver aquí cómo se mueve tu saldo. Necesito al menos dos días desde tu primer reporte.</p>'}</div>`;
  const row = (A, t, c) => { const mx = Math.max(...A.map(x => x[1])); return mx > 0 ? `<div class="gc"><h3>${t}</h3>${A.filter(x => x[1]).map(x => hbar(x[0], x[1], mx, c)).join('')}</div>` : '' };
  $('g3').innerHTML = row(ti, 'De dónde entra', CIN) + row(ty, 'A dónde sale', COUT) || n0;
  const N = ['Bien', 'Cuidado', 'Ojo'], ico = ['M5 12l4.500 4.500L19 7', 'M12 5v9M12 18v.5', 'M6 6l12 12M18 6L6 18'], cl = ['var(--pos)', 'var(--ice)', 'var(--neg)'];
  $('g4').innerHTML = `<div class="box">${tips(R).slice(0, innerHeight < 720 ? 4 : 5).map(t => `<div class="row"><span style="color:${cl[t.s]};flex:none;width:58px;font-size:13px;font-weight:600;text-align:center">${ic(ico[t.s]).replace('<svg', '<svg width="20" style="display:block;margin:0 auto 2px"')}${N[t.s]}</span><span style="flex:1"><b>${esc(t.t)}</b><small>${esc(t.d)}</small></span></div>`).join('') || '<p class="mut" style="padding:18px">Anotá compras y entradas para darte consejos.</p>'}</div><p class="s mut in" style="padding-top:10px">Sale de lo que anotaste en JARE. No es asesoría financiera.</p>`;
}
$('v-graf').addEventListener('click', e => { const t = e.target.closest('[data-tip]'); if (t) { const c = t.closest('.gc'); c.querySelector('.tip').textContent = t.dataset.tip; c.querySelectorAll('.sel').forEach(x => x.classList.remove('sel')); t.classList.add('sel') } });
/* ---------- Avisos, cuentas, tarjetas, sobres y certificados ---------- */
const rowb = (f, a, t, x, g) => `<button type="button" class="row" data-f="${f}" data-a="${esc(a)}"><span><b>${esc(t)}</b><small>${esc(x)}</small></span><span class="${/₡/.test(g) ? 'n' : 'go'}">${esc(g)}</span></button>`;
const listB = h => `<div class="box" style="margin:0;background:var(--pan2)">${h}</div>`;
const envs = () => S.vaults.filter(v => v.env && !v.off), cdps = () => S.vaults.filter(v => v.rate);
const cardTx = c => [...Object.entries(c.tx || {}).filter(([, t]) => !t.del).map(([id, t]) => ({ ...t, id })), ...S.tx.filter(t => t.card === c.id).map(t => ({ ...t, amt: -t.amt, pay: true }))].sort((a, b) => a.d < b.d ? 1 : a.d > b.d ? -1 : b.at - a.at);
const owedCard = c => Math.max(0, Math.round((c.open + cardTx(c).reduce((x, t) => x + t.amt, 0)) * 100) / 100);
// Próximo día de pago de cada tarjeta que tiene saldo
const cardDue = () => S.cards.map(c => { const td = Core.today(), on = ym => ym + '-' + String(Math.min(c.pay, new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate())).padStart(2, '0'), a = on(td.slice(0, 7)); return { c, owed: owedCard(c), due: a >= td ? a : on(Core.addMonths(td.slice(0, 7) + '-01', 1).slice(0, 7)) } }).filter(o => o.owed > 0);
const cdpInt = v => Math.round(v.amt * v.rate / 100 * v.months / 12);
Object.assign(F, {
  avisos: { html: () => `<h2>Avisos</h2>${['pend', 'exp', 'alr', 'soon'].map(i => $(i).innerHTML).filter(Boolean).map(listB).join('') || '<p class="mut">No tenés avisos.</p>'}${end('')}`, async save() { } },
  cards: { html() { const mm = Core.today().slice(0, 7); return `<h2>Tarjetas</h2><h3>Débito</h3>${listB(S.accs.map(a => { const L = S.tx.filter(t => t.type === 'gasto' && t.acc === a.id && t.d.startsWith(mm)); return `<button type="button" class="row" data-c="${esc(a.id)}"><span><b>${esc(a.name)}</b><small>${L.length === 1 ? 'Una compra' : L.length + ' compras'} este mes</small></span><span class="n">${money(sumT(L, ['gasto']))}</span></button>` }).join(''))}<h3>Crédito</h3>${S.cards.length ? listB(S.cards.map(c => rowb('cardv', c.id, c.name, 'Disponible ' + money(c.limit - owedCard(c)), money(owedCard(c)))).join('')) : '<p class="mut">Agregá tu tarjeta de crédito para saber cuánto debés, cuánto te queda y cuándo pagarla.</p>'}<button type="button" class="btn" data-f="card">Agregar tarjeta de crédito</button>${end('')}` }, async save() { } },
  card: { html(a) { const c = S.cards.find(c => c.id === a); return `<h2>${c ? 'Editar tarjeta' : 'Nueva tarjeta de crédito'}</h2>${inp('note', 'Nombre', c?.name || '', 'maxlength="30" placeholder="Ej. Visa"')}<p class="s mut">No pongás el número de la tarjeta.</p><div class="two">${inp('lim', 'Límite', c?.limit || '', 'inputmode="decimal" placeholder="₡0"')}${c ? '' : inp('op', 'Lo que debés hoy', '', 'inputmode="decimal" placeholder="₡0"')}${inp('cut', 'Día de corte', c?.cut || '', 'inputmode="numeric" placeholder="1 a 31"')}${inp('pd', 'Día de pago', c?.pay || '', 'inputmode="numeric" placeholder="1 a 31"')}</div>${end('Guardar', c ? '<button type="button" class="btn alt" id="del">Borrar</button>' : '')}` },
    async save(a) { const c = S.cards.find(c => c.id === a), nm = V('note') || bad('Poné un nombre.'), limit = need('lim'), op = c ? c.open : V('op') ? Core.num(V('op')) : 0, dia = (i, t) => { const n = +V(i); return Number.isInteger(n) && n >= 1 && n <= 31 ? n : bad('El día de ' + t + ' va de 1 a 31.') }, cut = dia('cut', 'corte'), pay = dia('pd', 'pago'); if (/\d{6}/.test(nm.replace(/[\s-]/g, ''))) bad('Poné solo un nombre, sin el número de la tarjeta.'); if (!(op >= 0)) bad('Revisá lo que debés hoy.'); const { id, ...old } = c || {}, k = a || (dlg.id ||= 't' + nid()); await put(k, { tx: {}, at: Date.now(), ...old, k: 'card', name: nm, limit, open: op, cut, pay }); open('cardv', k); return 'keep' },
    async del(a) { const { id, ...x } = S.cards.find(c => c.id === a); await put(id, { ...x, del: true }); toast('Tarjeta borrada', () => put(id, x)) } },
  cardv: { html(a) { const c = S.cards.find(c => c.id === a), o = owedCard(c), D = cardDue().find(x => x.c === c), L = cardTx(c); return `<h2>${esc(c.name)}</h2><div class="calc"><p>Debés</p><p class="n" style="font-size:32px">${money(o)}</p><div class="bar"><i style="width:${Math.min(100, o / c.limit * 100)}%"></i></div><p class="s">${o > c.limit ? 'Te pasaste del límite por ' + money(o - c.limit) : 'Te quedan ' + money(c.limit - o) + ' de ' + money(c.limit)}</p><p class="s">Corte: día ${c.cut}. ${D ? 'Pagala antes del ' + esc(fecha(D.due, { day: 'numeric', month: 'long' })) : 'Pago: día ' + c.pay}</p></div><div class="end"><button type="button" class="btn" data-f="cardbuy" data-a="${esc(a)}">Compra</button><button type="button" class="btn alt" data-f="cardpay" data-a="${esc(a)}">Pagar tarjeta</button></div>${L.length ? listB(L.slice(0, 30).map(t => `<div class="row"><span><b>${esc(t.pay ? 'Pago' : t.note || 'Compra')}</b><small>${esc(fecha(t.d))}</small></span><span style="display:flex;align-items:center;gap:8px"><span class="n ${t.pay ? 'pos' : ''}">${t.pay ? '−' : ''}${money(Math.abs(t.amt))}</span>${t.pay ? '' : `<button type="button" data-cdel="${esc(a)}|${esc(t.id)}" aria-label="Borrar compra" style="width:32px;color:var(--mut)">${ic('M6 6l12 12M18 6L6 18')}</button>`}</span></div>`).join('')) : ''}${end('Editar')}` }, async save(a) { open('card', a); return 'keep' } },
  cardbuy: { html(a) { const c = S.cards.find(c => c.id === a); return `<h2>Compra con ${esc(c.name)}</h2>${amtI()}${inp('note', 'Detalle', '', 'maxlength="80" placeholder="Dónde o para qué"')}${inp('d', 'Fecha', Core.today(), 'type="date"')}<p class="s mut">No rebaja tus cuentas hasta que pagués la tarjeta.</p>${end('Guardar')}` },
    async save(a) { const amt = need(), d = needDate(), i = dlg.id ||= nid(); await run(() => col.doc(a).update({ tx: { [i]: { amt, note: V('note'), d, at: Date.now(), del: false } } })); open('cardv', a); return 'keep' } },
  cardpay: { html(a) { const c = S.cards.find(c => c.id === a), o = owedCard(c); return `<h2>Pagar ${esc(c.name)}</h2><p>Debés <b>${money(o)}</b></p>${amtI(o || '')}<div class="two">${sel('acc', 'Pagado desde', accL())}${inp('d', 'Fecha', Core.today(), 'type="date"')}</div><p class="s mut">Hacé el pago en tu banco y anotalo aquí.</p>${end('Ya la pagué')}` },
    async save(a) { const c = S.cards.find(c => c.id === a), amt = need(), d = needDate(); if (amt > owedCard(c)) bad('Solo debés ' + money(owedCard(c)) + '.'); await putTx({ id: dlg.id ||= nid(), type: 'gasto', amt, acc: V('acc'), cat: 'Deudas', note: 'Pago de tarjeta ' + c.name, d, at: Date.now(), card: a }); return 'Pago anotado: ' + money(amt) } },
  sobres: { html() { const B = Core.balances(S), E = envs(); return `<h2>Sobres</h2>${E.length ? listB(E.map(v => rowb('sobv', v.id, v.name, v.goal ? 'Meta ' + money(v.goal) : 'En ' + name(v.acc), money(B[v.id]))).join('')) : '<p class="mut">Apartá plata para algo, como regalos, gasolina o la U. Sigue en tu banco, pero ya no cuenta como disponible.</p>'}<button type="button" class="btn" data-f="sobre">Crear sobre</button>${end('')}` }, async save() { } },
  sobre: { html(a) { const v = S.vaults.find(v => v.id === a); return `<h2>${v ? 'Editar sobre' : 'Nuevo sobre'}</h2>${inp('note', 'Nombre', v?.name || '', 'maxlength="30" placeholder="Ej. Regalos"')}${v ? '' : sel('acc', 'La plata sale de', accL()) + amtI('', 'Cuánto poner (opcional)')}${inp('goal', 'Meta (opcional)', v?.goal || '', 'inputmode="decimal" placeholder="₡0"')}${end('Guardar', v ? '<button type="button" class="btn alt" id="del">Quitar</button>' : '')}` },
    async save(a) { const v = S.vaults.find(v => v.id === a), nm = V('note') || bad('Poné un nombre.'), goal = V('goal') ? need('goal') : null; if (v) { const { id, ...x } = v; await put(id, { ...x, name: nm, goal }); open('sobv', a); return 'keep' }
      const amt = V('amt') ? need() : 0, acc = V('acc'); if (amt > Core.balances(S)[acc]) bad('No hay tanto disponible en ' + name(acc) + '.'); const id = dlg.id ||= 'v' + nid(); await put(id, { k: 'vault', env: true, name: nm, acc, until: null, goal, at: Date.now() }); if (amt) await putTx({ id: id + '-i', type: 'cong', acc, to: id, amt, note: nm, d: Core.today(), at: Date.now() }); return 'Sobre creado' },
    async del(a) { if (Core.balances(S)[a]) bad('Primero sacá la plata del sobre.'); const { id, ...x } = S.vaults.find(v => v.id === a); await put(id, { ...x, off: true }); toast('Sobre quitado', () => put(id, x)) } },
  sobv: { html(a) { const v = S.vaults.find(v => v.id === a), b = Core.balances(S)[a]; return `<h2>${esc(v.name)}</h2><div class="calc"><p>En el sobre</p><p class="n" style="font-size:32px">${money(b)}</p>${v.goal ? `<div class="bar"><i style="width:${Math.min(100, b / v.goal * 100)}%"></i></div><p class="s">${b >= v.goal ? 'Llegaste a la meta' : 'Faltan ' + money(v.goal - b) + ' para la meta'}</p>` : ''}</div><div class="end"><button type="button" class="btn" data-f="sobgas" data-a="${esc(a)}">Gastar</button><button type="button" class="btn alt" data-f="freeze" data-a="${esc(a)}">Poner</button><button type="button" class="btn alt" data-f="melt" data-a="${esc(a)}">Sacar</button></div><button type="button" class="btn alt" data-c="${esc(a)}">Movimientos</button>${end('Editar')}` }, async save(a) { open('sobre', a); return 'keep' } },
  sobgas: { html(a) { const v = S.vaults.find(v => v.id === a); return `<h2>Gastar de ${esc(v.name)}</h2><p>Hay <b>${money(Core.balances(S)[a])}</b></p>${amtI()}${sel('cat', 'Categoría', CATS.map(c => [c, c]), 'Otros')}${inp('note', 'Detalle', '', 'maxlength="80" placeholder="Dónde o para qué"')}${end('Guardar')}` },
    async save(a) { const v = S.vaults.find(v => v.id === a), amt = need(), i = dlg.id ||= nid(); if (amt > Core.balances(S)[a] && !S.known.has(i + '-s')) bad('No hay tanto en este sobre.'); if (!S.known.has(i + '-s')) await putTx({ id: i + '-s', type: 'desc', acc: v.acc, to: a, amt, note: v.name, d: Core.today(), at: Date.now() }); await putTx({ id: i, type: 'gasto', amt, acc: v.acc, cat: V('cat'), note: V('note') || v.name, d: Core.today(), at: Date.now() + 1 }); return 'Gastaste ' + money(amt) + ' de ' + v.name } },
  cdps: { html() { const C = cdps(); return `<h2>Certificados a plazo</h2>${C.length ? listB(C.map(v => v.paid || v.until > Core.today() ? `<div class="row"><span><b>${esc(v.name)}</b><small>${v.paid ? 'Cobrado' : 'Vence el ' + esc(fecha(v.until))}</small></span><span style="text-align:right"><span class="n">${money(v.amt)}</span><small class="pos">+${money(cdpInt(v))}</small></span></div>` : rowb('cdpok', v.id, v.name, 'Ya venció', 'Cobrar')).join('')) : '<p class="mut">Anotá aquí los certificados que abrás en tu banco. Ves cuánto vas a ganar y te avisa cuando vencen.</p>'}<button type="button" class="btn" data-f="cdp">Nuevo certificado</button>${end('')}` }, async save() { } },
  cdp: { html: () => `<h2>Nuevo certificado</h2>${inp('note', 'Nombre', '', 'maxlength="30" placeholder="Ej. Ahorro a 6 meses"')}${sel('acc', 'Sale de', accL())}${amtI()}<div class="two">${inp('n', 'Meses', '6', 'inputmode="numeric"')}${inp('rate', 'Interés anual %', '', 'inputmode="decimal" placeholder="El que te dé tu banco"')}</div><div class="calc" id="calc"></div><p class="s mut">Usá el interés neto, ya sin el impuesto. La plata queda congelada hasta que venza.</p>${end('Guardar')}`,
    live() { const amt = Core.num(V('amt')), rate = Core.num(V('rate')), months = +V('n'); $('calc').innerHTML = amt > 0 && rate > 0 && months >= 1 ? `<p>Ganás</p><p class="n" style="font-size:30px">${money(cdpInt({ amt, rate, months }))}</p><p class="s">El ${esc(fecha(Core.addMonths(Core.today(), Math.min(120, Math.floor(months)))))} recibís ${money(amt + cdpInt({ amt, rate, months }))}</p>` : 'Llená los datos para ver cuánto ganás.' },
    async save() { const amt = need(), acc = V('acc'), rate = Core.num(V('rate')), months = +V('n'); if (!(rate > 0 && rate <= 50)) bad('Escribí el interés anual que te da tu banco.'); if (!(Number.isInteger(months) && months >= 1 && months <= 120)) bad('Los meses van de 1 a 120.'); if (amt > Core.balances(S)[acc]) bad('No hay tanto disponible en ' + name(acc) + '.'); const id = dlg.id ||= 'v' + nid(), nm = V('note') || 'Certificado'; await put(id, { k: 'vault', name: nm, acc, until: Core.addMonths(Core.today(), months), goal: null, rate, months, amt, at: Date.now() }); await putTx({ id: id + '-i', type: 'cong', acc, to: id, amt, note: nm, d: Core.today(), at: Date.now() }); return 'Certificado guardado' } },
  cdpok: { html(a) { const v = S.vaults.find(v => v.id === a); return `<h2>Cobrar ${esc(v.name)}</h2><p class="mut">Tocá Cobrar cuando tu banco ya te haya depositado la plata en ${esc(name(v.acc))}.</p>${amtI(cdpInt(v), 'Interés que te depositaron')}${end('Cobrar')}` },
    async save(a) { const v = S.vaults.find(v => v.id === a), x = Core.num(V('amt')), b = Core.balances(S)[a]; if (!(x >= 0)) bad('Revisá el interés.'); if (b > 0) await putTx({ id: a + '-f', type: 'desc', acc: v.acc, to: a, amt: b, note: v.name, d: Core.today(), at: Date.now() }); if (x) await putTx({ id: a + '-g', type: 'ing', acc: v.acc, amt: x, note: 'Interés de ' + v.name, d: Core.today(), at: Date.now() + 1 }); await run(() => col.doc(a).update({ paid: true })); return 'Cobraste ' + money(b + x) } }
});
/* ---------- Contactos, dólar, calendario, tabla de cuotas y preguntas ---------- */
const nz = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const usd = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tel = t => t.slice(0, 4) + '-' + t.slice(4);
const redraw = () => { $('form').innerHTML = F[dlg.f].html(dlg.a); F[dlg.f].live?.() };
const citaRows = (a, b) => S.citas.filter(c => c.d >= a && c.d <= b).sort((x, y) => (x.d + x.h < y.d + y.h ? -1 : 1)).map(c => `<button class="row" type="button" data-f="cita" data-a="${esc(c.id)}"><span><b>${esc(c.name)}</b><small>${c.d === Core.today() ? 'Hoy' : esc(fecha(c.d, { weekday: 'long', day: 'numeric', month: 'long' }))}${c.h ? ', ' + esc(c.h) : ''}</small></span><span class="go">Ver</span></button>`).join('');
const ofCon = c => S.tx.filter(t => (t.type === 'sin' || t.type === 'sout') && (' ' + nz(t.note).replace(/,/g, ' ') + ' ').includes(' ' + nz(c.name) + ' '));
const sumT = (L, k) => Math.round(L.filter(t => k.includes(t.type)).reduce((x, t) => x + t.amt, 0) * 100) / 100;
let calM = '', calD = '';
// Todo lo que cae en un día
function dayEv(d) {
  const ym = d.slice(0, 7), E = [];
  for (const c of S.citas) if (c.d === d) E.push({ n: c.name, s: c.h || 'Recordatorio', f: 'cita', a: c.id });
  for (const b of S.bills) if (billOpen(b)) for (const o of occ(b, ym)) if (o.due === d && (o.paid || o.due >= dayOf(b.at))) E.push({ n: b.name, s: o.paid ? 'Pagado' : 'Pago pendiente', x: b.amt, f: 'bill', a: b.id });
  for (const o of cardDue()) if (o.due === d) E.push({ n: 'Tarjeta ' + o.c.name, s: 'Pago de tarjeta', x: o.owed, f: 'cardv', a: o.c.id });
  for (const l of S.loans) { const st = Core.loan(l, S.tx, Core.today()); if (st.owed && st.due === d) E.push({ n: 'Cuota de ' + l.name, s: 'Préstamo', x: st.next, f: 'pay', a: l.id }) }
  for (const v of S.vaults) if (v.until === d) E.push({ n: 'Se libera ' + v.name, s: 'Congelada' });
  return E;
}
Object.assign(F, {
  cons: { html: () => `<h2>Contactos SINPE</h2>${S.cons.length ? `<div class="box" style="margin:0;background:var(--pan2)">${[...S.cons].sort((a, b) => nz(a.name) < nz(b.name) ? -1 : 1).map(c => `<button type="button" class="row" data-f="conv" data-a="${esc(c.id)}"><span><b>${esc(c.name)}</b><small>${esc(tel(c.tel))}</small></span><span class="go">Ver</span></button>`).join('')}</div>` : '<p class="mut">Guardá a la gente que te manda o a la que le mandás SINPE. Después los escogés con un toque y ves cuánto se han pasado.</p>'}<button type="button" class="btn" data-f="con">Agregar contacto</button>${end('')}`, async save() { } },
  con: { html(a) { const c = S.cons.find(c => c.id === a); return `<h2>${c ? 'Editar contacto' : 'Nuevo contacto'}</h2>${inp('note', 'Nombre', c?.name || '', 'maxlength="40" placeholder="Ej. Mamá"')}${inp('tel', 'Teléfono SINPE', c ? tel(c.tel) : '', 'type="tel" inputmode="tel" maxlength="16" placeholder="8888-8888"')}${end('Guardar', c ? '<button type="button" class="btn alt" id="del">Borrar</button>' : '')}` },
    async save(a) { const nm = V('note') || bad('Poné el nombre.'), t = V('tel').replace(/\D/g, '').replace(/^506(?=\d{8}$)/, ''), c = S.cons.find(c => c.id === a); if (!/^[2-9]\d{7}$/.test(t)) bad('El teléfono lleva 8 números.'); if (S.cons.some(x => x.id !== a && x.tel === t)) bad('Ese teléfono ya está guardado.'); await put(a || (dlg.id ||= 'c' + nid()), { k: 'con', name: nm, tel: t, at: c?.at || Date.now() }); open('cons'); return 'keep' },
    async del(a) { const { id, ...x } = S.cons.find(c => c.id === a); await put(id, { ...x, del: true }); toast('Contacto borrado', () => put(id, x)) } },
  conv: { html(a) { const c = S.cons.find(c => c.id === a), L = ofCon(c), M = L.filter(t => t.d.startsWith(Core.today().slice(0, 7))), box = (t, K) => `<div class="row"><span>${t}</span><span class="n">${money(K)}</span></div>`; return `<h2>${esc(c.name)}</h2><p class="n" style="font-size:24px">${esc(tel(c.tel))}</p><button type="button" class="btn" data-f="sinpe" data-a="${esc(c.id)}">Enviarle SINPE</button><div class="end"><button type="button" class="btn alt" data-go="tx|sout|${esc(c.id)}">Ya le mandé</button><button type="button" class="btn alt" data-go="tx|sin|${esc(c.id)}">Me mandó</button></div><div class="box" style="margin:0;background:var(--pan2)">${box('Le mandaste este mes', sumT(M, ['sout'])) + box('Te mandó este mes', sumT(M, ['sin'])) + box('Le has mandado en total', sumT(L, ['sout'])) + box('Te ha mandado en total', sumT(L, ['sin']))}</div><button type="button" class="btn alt" data-tel="${esc(c.tel)}">Copiar número para pegarlo en tu banco</button>${end('Editar')}` }, async save(a) { open('con', a); return 'keep' } },
  fx: { html() { const f = S.cfg.rep?.fx, H = Object.entries(S.cfg.fxh || {}).sort((a, b) => a[0] < b[0] ? 1 : -1).slice(0, 7); return `<h2>Dólar</h2>${f ? `<p class="mut">${f.d === Core.today() ? 'Hoy' : 'Del ' + esc(fecha(f.d))}: compra ${money(f.c)}, venta ${money(f.v)}</p>${inp('us', 'Dólares', '', 'inputmode="decimal" placeholder="$0"')}<div class="calc" id="uc"></div>${inp('cr', 'Colones', '', 'inputmode="decimal" placeholder="₡0"')}<div class="calc" id="cc"></div>` : '<p class="mut">Escribí el tipo de cambio en tu próximo reporte y aquí te hago la cuenta.</p>'}${H.length > 1 ? `<div class="box" style="margin:0;background:var(--pan2)">${H.map(([d, x], i) => { const p = H[i + 1]?.[1], q = p ? Math.round((x.v - p.v) * 100) / 100 : 0; return `<div class="row"><span><b>${esc(fecha(d, { day: 'numeric', month: 'long' }))}</b><small>${!p ? '' : q ? (q > 0 ? 'Subió ' : 'Bajó ') + money(Math.abs(q)) : 'Igual'}</small></span><span class="n">${money(x.c)} / ${money(x.v)}</span></div>` }).join('')}</div>` : ''}${end('')}` },
    live() { const f = S.cfg.rep?.fx; if (!f) return; const u = Core.num(V('us')), c = Core.num(V('cr')), R = n => money(Math.round(n)); $('uc').innerHTML = u > 0 ? `<p>Para comprarlos pagás <b>${R(u * f.v)}</b></p><p>Si los vendés recibís <b>${R(u * f.c)}</b></p>` : 'Escribí cuántos dólares.'; $('cc').innerHTML = c > 0 ? `<p>Te alcanza para comprar <b>${usd(Math.floor(c / f.v * 100) / 100)}</b></p>` : 'Escribí cuántos colones.' }, async save() { } },
  cal: { html() { const td = Core.today(); if (!calM) { calM = td.slice(0, 7); calD = td } const n = new Date(+calM.slice(0, 4), +calM.slice(5), 0).getDate(), gap = (new Date(calM + '-01T12:00:00').getDay() + 6) % 7, E = dayEv(calD), G = S.tx.filter(t => t.d === calD), out = sumT(G, ['gasto', 'sout']), inn = sumT(G, ['sin', 'ing', 'sal']);
      return `<div class="calh"><button type="button" data-mon="-1" aria-label="Mes anterior">${ic('M15 5l-7 7 7 7')}</button><h2>${esc(fecha(calM + '-01', { month: 'long', year: 'numeric' }))}</h2><button type="button" data-mon="1" aria-label="Mes siguiente">${ic('M9 5l7 7-7 7')}</button></div><div class="calg">${['L', 'K', 'M', 'J', 'V', 'S', 'D'].map(x => `<span>${x}</span>`).join('')}${'<span></span>'.repeat(gap)}${Array.from({ length: n }, (_, i) => { const d = calM + '-' + String(i + 1).padStart(2, '0'), k = dayEv(d).length, t = S.tx.some(t => t.d === d); return `<button type="button" data-day="${d}" class="${d === calD ? 'on' : ''}${d === td ? ' td' : ''}"${d === calD ? ' aria-current="date"' : ''} aria-label="${esc(fecha(d, { day: 'numeric', month: 'long' }))}${k ? ', con pendientes' : ''}">${i + 1}<i class="${k ? 'k' : t ? 't' : ''}"></i></button>` }).join('')}</div><p class="s mut"><b>${esc(fecha(calD, { weekday: 'long', day: 'numeric', month: 'long' }))}</b>${out || inn ? '. ' + [inn && 'Entró ' + money(inn), out && 'salió ' + money(out)].filter(Boolean).join(', ') : ''}</p>${E.length ? `<div class="box" style="margin:0;background:var(--pan2)">${E.map(e => `<${e.f ? 'button type="button" data-f="' + e.f + '" data-a="' + esc(e.a) + '"' : 'div'} class="row"><span><b>${esc(e.n)}</b><small>${esc(e.s)}</small></span><span class="n">${e.x ? money(e.x) : ''}</span></${e.f ? 'button' : 'div'}>`).join('')}</div>` : '<p class="mut">No hay pagos ni recordatorios este día.</p>'}<button type="button" class="btn" data-f="cita">Agregar recordatorio</button>${end('')}` }, async save() { } },
  cita: { html(a) { const c = S.citas.find(c => c.id === a); return `<h2>${c ? 'Editar recordatorio' : 'Nuevo recordatorio'}</h2>${inp('note', '¿Qué es?', c?.name || '', 'maxlength="60" placeholder="Ej. Cita en el banco"')}<div class="two">${inp('d', 'Fecha', c?.d || (calD > Core.today() ? calD : Core.today()), 'type="date"')}${inp('h', 'Hora (opcional)', c?.h || '', 'type="time"')}</div><p class="s mut">Aparece en Inicio desde 3 días antes.</p>${end('Guardar', c ? '<button type="button" class="btn alt" id="del">Borrar</button>' : '')}` },
    async save(a) { const nm = V('note') || bad('Escribí qué es.'), d = V('d') || bad('Escogé la fecha.'), c = S.citas.find(c => c.id === a); await put(a || (dlg.id ||= 'q' + nid()), { k: 'cita', name: nm, d, h: V('h'), at: c?.at || Date.now() }); calM = d.slice(0, 7); calD = d; return 'Recordatorio guardado' },
    async del(a) { const { id, ...x } = S.citas.find(c => c.id === a); await put(id, { ...x, del: true }); toast('Recordatorio borrado', () => put(id, x)) } },
  tabla: { html(a) { const l = S.loans.find(l => l.id === a), st = Core.loan(l, S.tx, Core.today()), R = []; let bal = st.bal, d = st.due, k = st.covered + 1, ti = 0; let prev = Core.day(Core.today()), extra = st.int;
      while (bal > 0.5 && R.length < 72) { const dd = Math.max(Core.day(d), prev), i = bal * l.rate / 36500 * (dd - prev) + extra; extra = 0; const pay = k >= l.n ? Math.ceil(bal + i - 1e-6) : Math.min(l.cuota, Math.ceil(bal + i - 1e-6)); if (pay <= i && k < l.n) { extra = i - pay } bal = Math.max(0, bal - Math.max(0, pay - i)); ti += Math.min(i, pay); R.push([k, d, pay, bal]); prev = dd; k++; d = Core.addMonths(l.d, k) }
      return `<h2>Cuotas de ${esc(l.name)}</h2><p class="mut">Así queda si pagás cada cuota en su fecha. Te faltan ${money(Math.round(ti))} de interés.</p><div class="box" style="margin:0;background:var(--pan2)">${R.map(([k, d, p, b]) => `<div class="row"><span><b>Cuota ${k}</b><small>${esc(fecha(d))}</small></span><span style="text-align:right"><span class="n">${money(p)}</span><small>Quedan ${money(Math.round(b))}</small></span></div>`).join('')}</div>${end('Pagar')}` }, async save(a) { open('pay', a); return 'keep' } },
  ask: { html: () => `<h2>Preguntale a JARE</h2>${inp('q', 'Escribí o dictá tu pregunta', '', 'maxlength="120" enterkeyhint="search" placeholder="Ej. ¿Cuánto gasté en comida este mes?"')}<div class="calc" id="ans" hidden></div><div class="end" id="talkw" hidden><button type="button" class="btn alt" id="talk">Escuchar</button></div><div class="chips">${['¿Cuánto tengo?', '¿Cuánto gasté hoy?', '¿En qué gasto más?', '¿Qué tengo que pagar?', '¿Cuánto debo?', '¿Cuánto puedo gastar?', '¿Cuánto me entró por SINPE?', '¿A cómo está el dólar?'].map(q => `<button type="button" data-q="${q}">${q}</button>`).join('')}</div>${end('Preguntar')}`,
    async save() { const q = V('q'); if (!q) bad('Escribí tu pregunta.'); $('ans').textContent = answer(q); $('ans').hidden = false; $('talkw').hidden = !('speechSynthesis' in window); return 'keep' } }
});
// Responde solo con los datos guardados en este teléfono
function answer(text) {
  const q = ' ' + nz(text).replace(/[¿?¡!.,;:]+(?=\s|$)|[¿¡]/g, ' ').replace(/\s+/g, ' ') + ' ', has = r => r.test(q), td = Core.today(), dn = Core.day(td), B = Core.balances(S), mm = td.slice(0, 7);
  const per = has(/ ayer /) ? [Core.str(dn - 1), Core.str(dn - 1), 'ayer'] : has(/ hoy /) ? [td, td, 'hoy'] : has(/semana/) ? [Core.str(dn - 6), td, 'en los últimos 7 días'] : has(/quincena/) ? [quin().from, quin().to, 'en esta quincena'] : has(/mes pasado|mes anterior/) ? (() => { const p = Core.addMonths(mm + '-01', -1).slice(0, 7); return [p + '-01', p + '-31', 'el mes pasado'] })() : has(/ ano /) ? [td.slice(0, 4) + '-01-01', td, 'este año'] : has(/en total|siempre/) ? ['0', '9', 'en total'] : [mm + '-01', mm + '-31', 'este mes'];
  const In = S.tx.filter(t => t.d >= per[0] && t.d <= per[1]), L = S.loans.map(l => ({ l, st: Core.loan(l, S.tx, td) })).filter(o => o.st.owed), acc = S.accs.find(a => q.includes(' ' + nz(a.name) + ' ') || (S.cfg.mail?.banks?.[a.id] === 'bcr' && has(/ bcr | costa rica /)) || (S.cfg.mail?.banks?.[a.id] === 'bn' && has(/ bn | nacional /)));
  if (has(/dolar|\$/)) { const f = S.cfg.rep?.fx, n = Core.num((q.match(/\d[\d.,]*/) || [''])[0]); if (!f) return 'Todavía no has anotado el tipo de cambio.'; return (n > 0 ? 'Comprar ' + usd(n) + ' te cuesta ' + money(Math.round(n * f.v)) + '. Si los vendés recibís ' + money(Math.round(n * f.c)) + '.\n' : '') + 'Compra ' + money(f.c) + ', venta ' + money(f.v) + ', anotado el ' + fecha(f.d, { day: 'numeric', month: 'long' }) + '.' }
  if (has(/tarjeta/)) return S.cards.length ? S.cards.map(c => 'Tarjeta ' + c.name + ': debés ' + money(owedCard(c)) + ', te quedan ' + money(Math.max(0, c.limit - owedCard(c))) + ' de límite').join('\n') : 'No tenés tarjetas de crédito guardadas.';
  if (has(/ sobres? /)) return envs().length ? envs().map(v => v.name + ': ' + money(B[v.id])).join('\n') : 'No tenés sobres.';
  if (has(/puedo gastar|libre|alcanza|sobra/)) { const open = billList().filter(o => !o.paid && !o.later && billOpen(o.b)).reduce((x, o) => x + o.b.amt, 0), cu = L.filter(o => o.st.due <= mm + '-31').reduce((x, o) => x + o.st.next, 0) + cardDue().filter(o => o.due <= mm + '-31').reduce((x, o) => x + o.owed, 0), fr = S.accs.reduce((x, a) => x + B[a.id], 0) - open - cu; return fr > 0 ? 'Podés gastar ' + money(fr) + ' de aquí a fin de mes. Ya resté ' + money(open + cu) + ' de pagos y cuotas.' : 'Este mes no te queda libre. Te faltan ' + money(-fr) + ' para cubrir los pagos y cuotas.' }
  const cd = S.cards.filter(c => owedCard(c)).map(c => 'Tarjeta ' + c.name + ': ' + money(owedCard(c))).join('\n'); if (has(/ debo |deuda/) && cd && !L.length) return 'Debés de tarjetas:\n' + cd;
  if (has(/ debo |deuda|prestamo|cuota/)) return L.length ? 'Le debés ' + money(L.reduce((x, o) => x + o.st.owed, 0)) + ' a tu banco.\n' + L.map(o => o.l.name + ': ' + money(o.st.owed) + ', próxima cuota ' + money(o.st.next) + ' el ' + fecha(o.st.due, { day: 'numeric', month: 'long' })).join('\n') + (cd ? '\n' + cd : '') : 'No le debés nada a tu banco.';
  if (has(/ pagar | pagos? |vence/) && !has(/ pague |cuanto gast/)) { const P = quinPays(); return P.length ? 'En esta quincena te falta pagar ' + money(P.reduce((x, p) => x + p.x, 0)) + '.\n' + P.map(p => p.n + ': ' + money(p.x) + ', ' + fecha(p.d, { day: 'numeric', month: 'long' })).join('\n') : 'No te quedan pagos en esta quincena.' }
  if (has(/ citas? |recordatorio|calendario/)) { const C = S.citas.filter(c => c.d >= td).sort((a, b) => a.d < b.d ? -1 : 1).slice(0, 5); return C.length ? C.map(c => c.name + ': ' + fecha(c.d, { weekday: 'long', day: 'numeric', month: 'long' }) + (c.h ? ', ' + c.h : '')).join('\n') : 'No tenés recordatorios pendientes.' }
  const spend = has(/gast|compr|pague|salio|salieron|mande|envi/), cat = CATS.find(c => q.includes(' ' + nz(c) + ' '));
  const stop = new Set('cuanto cuanta cuantos cuantas gaste gasto gastado gastos he en el la los las de del un una por que me te mi mis a al con y hoy ayer semana mes pasado pasada anterior este esta esa ese ano quincena sinpe sinpes recibi recibido entro entraron entrado mande mandado envie enviado pague pagado compre compras compra salio salieron total mas cual cuales fue fueron es hay para plata dinero tengo saldo cuenta ultimo ultimos ultima dia dias siempre salario ingresos ingreso gane se han le lo hice cuando mandaron mando enviaron envio pasaron paso'.split(' ')), kw = q.trim().split(' ').filter(w => w.length > 2 && !stop.has(w) && !(cat && nz(cat) === w) && !(acc && (nz(acc.name).split(' ').includes(w) || ['bcr', 'nacional', 'banco', 'costa', 'rica'].includes(w))));
  const pick = K => In.filter(t => K.includes(t.type) && (!cat || (t.cat || 'Otros') === cat) && (!acc || t.acc === acc.id) && kw.every(w => nz(t.note).includes(w))), tot = (K, verb) => { const R = pick(K); if (!R.length) return 'No encontré nada ' + (kw.length ? 'con “' + kw.join(' ') + '” ' : '') + per[2] + '.'; return verb + ' ' + money(sumT(R, K)) + (cat ? ' en ' + cat.toLowerCase() : '') + (kw.length ? ' con “' + kw.join(' ') + '”' : '') + (acc ? ', en ' + acc.name : '') + ' ' + per[2] + ', en ' + (R.length === 1 ? 'un movimiento.' : R.length + ' movimientos.') };
  if (has(/ mas /) && has(/gast|compr/)) { const C = {}; for (const t of In) if (t.type === 'gasto') C[t.cat || 'Otros'] = (C[t.cat || 'Otros'] || 0) + t.amt; const R = Object.entries(C).sort((a, b) => b[1] - a[1]).slice(0, 3), top = In.filter(t => t.type === 'gasto').sort((a, b) => b.amt - a.amt)[0]; return R.length ? 'Donde más gastaste ' + per[2] + ':\n' + R.map(([c, n]) => c + ': ' + money(n)).join('\n') + '\nTu compra más grande: ' + money(top.amt) + (top.note ? ' en ' + top.note : '') + '.' : 'No tenés compras ' + per[2] + '.' }
  if (has(/ me (mand|envi|pas[ao])/)) return tot(['sin'], 'Te mandaron');
  if (has(/sinpe/)) return spend && !has(/ me (mand|envi)/) ? tot(['sout'], 'Mandaste') : tot(['sin'], 'Te entraron');
  if (has(/salario|sueldo|colilla/)) { const t = S.tx.filter(t => t.type === 'sal').sort((a, b) => a.d < b.d ? 1 : -1)[0]; return t ? 'Tu último salario fue de ' + money(t.amt) + ', el ' + fecha(t.d, { day: 'numeric', month: 'long' }) + '.' : 'Todavía no hay salarios registrados.' }
  if (spend) return tot(has(/ mande | envi/) ? ['sout'] : cat || has(/compr/) ? ['gasto'] : ['gasto', 'sout'], has(/ mande | envi/) ? 'Mandaste' : 'Gastaste');
  if (has(/ entr|recibi|ingres| gane /)) return tot(['sin', 'ing', 'sal'], 'Te entraron');
  if (has(/congel|ahorr/) && !acc) { let v = S.vaults; v = v.filter(y => !y.env); return v.length ? 'Tenés ' + money(v.reduce((x, y) => x + B[y.id], 0)) + ' congelados.\n' + v.map(y => y.name + ': ' + money(B[y.id])).join('\n') : 'No tenés cuentas congeladas.' }
  if (has(/tengo|saldo|queda|plata|dinero/) || acc) { if (acc) return 'En ' + acc.name + ' tenés ' + money(B[acc.id]) + ' disponibles.'; const ice = S.vaults.reduce((x, y) => x + B[y.id], 0); return 'Tenés ' + money(S.accs.reduce((x, a) => x + B[a.id], 0) + ice) + ' en total.\n' + S.accs.map(a => a.name + ': ' + money(B[a.id])).join('\n') + (ice ? '\nCongelado: ' + money(ice) : '') }
  if (kw.length) { const R = S.tx.filter(t => kw.every(w => nz(t.note).includes(w))).sort((a, b) => a.d < b.d ? 1 : -1); if (R.length) return 'Encontré ' + (R.length === 1 ? 'un movimiento' : R.length + ' movimientos') + ' con “' + kw.join(' ') + '”.\n' + R.slice(0, 5).map(t => fecha(t.d) + ': ' + T[t.type] + ' de ' + money(t.amt)).join('\n') }
  return 'No entendí esa pregunta. Podés preguntarme cuánto tenés, en qué gastaste, qué tenés que pagar, cuánto debés o a cómo está el dólar.';
}
// Es un registro propio: la imagen lo dice claro para que nadie la confunda con un comprobante del banco
async function shareTx(id) {
  const t = allTx().find(t => t.id === id); if (!t) return;
  try { const img = await pic({ title: 'Registro personal', sub: T[t.type] + ', ' + fecha(t.d, { day: 'numeric', month: 'long', year: 'numeric' }), big: money(Math.abs(t.amt)), rows: [{ d: t.d, n: t.note || T[t.type], sub: name(t.acc) + (t.cat ? ', ' + t.cat : ''), amt: '' }], foot: 'Apunte propio. No es un comprobante bancario.' }); await mailMe('Registro personal', [T[t.type] + ' de ' + money(t.amt)], img, 'Registro.jpg'); if ($('err')) $('err').textContent = '' }
  catch (e) { if ($('err')) $('err').textContent = e?.say || 'No se pudo compartir.' }
}
const bkpAt = () => { try { return +localStorage.banco_bkp || Math.min(...S.tx.map(t => t.at)) } catch { return Date.now() } };
const defAcc = k => { const b = S.cfg.mail?.banks || {}, by = x => Object.keys(b).find(i => b[i] === x); return (k === 'sin' && by('bn')) || ((k === 'sal' || k === 'tras') && by('bcr')) || null };
const dayOf = ms => { const d = new Date(ms); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-') };
/* Reporte cada 2 horas, de 7 a. m. a 10 p. m. */
const EVERY = 72e5, SE = 'Sin explicar', hour = t => new Date(t).toLocaleTimeString('es-CR', { hour: 'numeric', minute: '2-digit' });
const late = () => { const h = new Date().getHours(); return !!S.cfg && h >= 7 && h < 22 && (conOn() && S.cfg.rep?.at ? dayOf(S.cfg.rep.at) !== Core.today() : Date.now() - (S.cfg.rep?.at || 0) >= EVERY) };
// Sin reporte vigente, con el dólar incluido, no se puede usar la app
const fxOk = () => S.cfg.rep?.fx?.d === Core.today();   // el dólar se pide una vez al día
const must = () => !!S.cfg && openGate && (!S.cfg.rep?.fx || late());
const loose = acc => S.tx.find(t => t.type === 'ajuste' && t.note === SE && t.acc === acc);
// Resta de lo "sin explicar" el efecto de movimientos que ya estaban dentro del saldo reportado
async function settle(legs) {
  const by = {}; for (const [p, x] of legs) if (S.accs.some(a => a.id === p)) by[p] = (by[p] || 0) + x;
  for (const acc in by) { const t = loose(acc), amt = Math.round(((t?.amt || 0) - by[acc]) * 100) / 100; if (t || amt) await putTx({ ...(t || { id: nid(), type: 'ajuste', acc, note: SE, d: Core.today(), at: Date.now() }), amt, del: !amt }) }
}
const vals = () => Object.fromEntries([...$('form').querySelectorAll('[id^=f-]')].map(e => [e.id.slice(2), e.type === 'checkbox' ? e.checked : e.value]));
function open(f, a, v) {
  if (f === 'sinpe' && spGet()) f = 'sinpe2';   // primero se aclara el que quedó pendiente
  dlg = { f, a }; $('form').innerHTML = F[f].html(a);
  for (const k in v || {}) { const e = $('f-' + k); if (e) e.type === 'checkbox' ? e.checked = v[k] : e.value = v[k] }
  F[f].live?.(); if (!$('dlg').open) $('dlg').showModal(); $('dlg').scrollTop = 0;
}
const subtab = b => { const [v, n] = b.dataset.s.split(':'); document.querySelectorAll(`[data-s^="${v}:"]`).forEach(x => x.setAttribute('aria-pressed', x === b)); document.querySelectorAll(`#v-${v} [data-p]`).forEach(x => x.hidden = x.dataset.p !== n); scrollTo(0, 0) };
const close = () => $('dlg').close();
$('dlg').addEventListener('cancel', e => { if (dlg?.f === 'reporte' && must()) e.preventDefault() });
async function act(fn) {
  const me = dlg, b = $('ok'), d = $('del'); if (me.busy) return; me.busy = true; $('err').textContent = ''; for (const x of [b, d]) if (x) x.disabled = true;
  try { const r = await fn(me.a); if (r === 'keep') return; if (dlg === me) close(); if (r) toast(r); render() }
  catch (e) { if (!e?.say) console.error(e); if (dlg === me) $('err').textContent = e?.say || fail(e) }
  finally { me.busy = false; for (const x of [b, d]) if (x) x.disabled = false }
}
$('form').addEventListener('submit', e => { e.preventDefault(); if (dlg) act(a => F[dlg.f].save(a)) });
$('form').addEventListener('input', e => F[dlg.f].live?.(e));
$('dlg').addEventListener('close', () => { dlg = null; $('form').innerHTML = ''; if (openGate) render(); setTimeout(() => { if (dlg || !openGate) return; if (backQ) { backQ = false; open('quin') } else { goOn(); nag() } }) });
$('dlg').addEventListener('click', e => { if (e.target === $('dlg') && !(dlg?.f === 'reporte' && must())) close() });
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.s) subtab(b);
  else if (d.t) { if (d.u) subtab(document.querySelector(`[data-s="${d.u}"]`)); if ($('dlg').open) close(); tab = d.t; render(); scrollTo(0, 0) }
  else if (d.c) { if ($('dlg').open) close(); one = d.c; tab = 'cta'; $('aq').value = ''; render(); scrollTo(0, 0) }
  else if (d.n) open('tx', d.n, { acc: one, to: S.accs.find(x => x.id !== one)?.id });
  else if (b.id === 'back') { tab = 'inicio'; render(); scrollTo(0, 0) }
  else if (b.id === 'amail') open('estado');
  else if (d.f) { if (d.f === 'cal') calM = ''; if (col) open(d.f, d.a) }
  else if ('x' in d) { if (dlg?.f === 'reporte' && must()) lockNow(true); else close() }
  else if (d.v) $('f-amt').value = d.v;
  else if (b.id === 'del') act(F[dlg.f].del);
  else if (b.id === 'cfg') open('cfg');
  else if (d.see) { const i = $(d.see), s = i.type === 'password'; i.type = s ? 'text' : 'password'; b.textContent = s ? 'Ocultar' : 'Mostrar' }
  else if (d.fav) { const t = S.tx.find(t => t.id === d.fav); if (t) { $('f-note').value = t.note; $('f-acc').value = t.acc; if (t.cat) $('f-cat').value = t.cat; if (!$('f-amt').value) $('f-amt').value = t.amt } }
  else if (b.id === 'march') { const m = S.bills.find(x => nz(x.name).includes('marchamo')), y = +Core.today().slice(0, 4); if (m) open('bill', m.id); else open('bill', '', { note: 'Marchamo', freq: 'ano', date: y + '-12-31', cat: 'Transporte' }) }
  else if (b.id === 'cgs') { const y = V('pay').toLowerCase(); if (y && !/^[^\s@"'\\]+@[^\s@"'\\]+\.[a-z]{2,}$/.test(y)) { $('err').textContent = 'Revisá el correo de la colilla.'; return } conSet({ pay: y }); $('err').textContent = ''; const de = [...Object.values(Core.BANKS).flatMap(k => k.from), ...(y ? [y] : [])]; navigator.clipboard.writeText(GS.replace('@CLAVE@', conGet().key).replace('@DE@', JSON.stringify(de))).then(() => b.textContent = '1. Código copiado', () => $('err').textContent = 'No se pudo copiar.') }
  else if (b.id === 'cbs' || d.ibs) { const x = d.ibs ? 'Cuenta IBAN: ' + ibGet()[d.ibs] + (Core.BANKS[S.cfg.mail?.banks?.[d.ibs]] ? '\nBanco: ' + Core.BANKS[S.cfg.mail.banks[d.ibs]].name : '') + (S.cfg.tel ? '\nSINPE Móvil: ' + tel(S.cfg.tel) : '') : $('cbt').textContent; (navigator.share ? navigator.share({ text: x }) : navigator.clipboard.writeText(x).then(() => { b.textContent = 'Copiado' })).catch(() => { }) }
  else if (d.per) { gPer = d.per; try { localStorage.banco_per = gPer } catch { } renderGraf() }
  else if (d.con) $('f-note').value = S.cons.find(c => c.id === d.con)?.name || '';
  else if (d.day) { calD = d.day; redraw() }
  else if (d.mon) { calM = Core.addMonths(calM + '-01', +d.mon).slice(0, 7); calD = calM === Core.today().slice(0, 7) ? Core.today() : calM + '-01'; redraw() }
  else if (d.q) { $('f-q').value = d.q; F.ask.save() }
  else if (d.tel) navigator.clipboard.writeText(d.tel).then(() => b.textContent = 'Copiado', () => $('err').textContent = 'No se pudo copiar.');
  else if (d.go) { const [f, a, n] = d.go.split('|'); open(f, a || undefined, n ? { note: S.cons.find(c => c.id === n)?.name } : {}) }
  else if (b.id === 'talk') { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance($('ans').textContent.replace(/₡([\d\u202f]+)/g, (_, n) => n.replace(/\u202f/g, '') + ' colones')); u.lang = 'es-CR'; speechSynthesis.speak(u) }
  else if (d.cdel) { const [cid, tid] = d.cdel.split('|'), set = v => run(() => col.doc(cid).update({ tx: { [tid]: { del: v } } })); set(true).then(() => { open('cardv', cid); toast('Compra borrada', () => set(false)) }, e => $('err').textContent = fail(e)) }
  else if (b.id === 'nofoto') { delete localStorage.banco_foto; b.hidden = true; render() }
  else if (d.share) shareTx(d.share);
  else if (b.id === 'addpay') { open('bill'); backQ = true }
  else if (b.id === 'lock' || b.id === 'outb') lockNow(true);
  else if (b.id === 'faceb') { if (faceGet()) { delete localStorage[FK]; b.textContent = 'Activar Face ID' } else faceOn().then(() => { b.textContent = 'Quitar Face ID'; $('err').textContent = '' }, x => $('err').textContent = faceErr(x)) }
  else if (b.id === 'bkp') { const docs = structuredClone(raw); if (docs.cfg) delete docs.cfg.lock; dl.save({ filename: 'Copia JARE ' + Core.today() + '.json', data: JSON.stringify({ app: 'JARE', v: 1, d: Core.today(), docs }) }).then(() => { try { localStorage.banco_bkp = Date.now() } catch { } $('err').textContent = 'Copia lista. Guardala fuera del teléfono.'; if (tab === 'inicio') render() }, () => { $('err').textContent = 'No se descargó la copia.' }) }
  else if (b.id === 'gcopy') { const u = $('g-user').value.trim(), p = $('g-pass').value; if (!u || !p) $('gerr').textContent = 'Escribí primero el usuario y la contraseña.'; else navigator.clipboard.writeText(u + '\n' + p).then(() => b.textContent = 'Copiado, guardalo ahora', () => $('gerr').textContent = 'No se pudo copiar. Tocá Mostrar y copiala a mano.') }
  else if (b.id === 'eye') { const h = document.body.classList.toggle('hide'); b.setAttribute('aria-pressed', h); try { localStorage.banco_hide = h ? '1' : '' } catch { } }
  else if (b.id === 'mailnow') readMail(true);
  else if (d.auto) { const { id, ...x } = S.loans.find(l => l.id === d.auto); b.disabled = true; put(id, { ...x, auto: !x.auto, autoFrom: Core.today() }).then(() => toast(x.auto ? 'Cobro automático apagado' : 'Cobro automático activado'), e => { b.disabled = false; toast(fail(e)) }) }
});
for (const i of ['q', 'fm', 'fa']) $(i).addEventListener('input', renderMov);
for (const i of ['aq', 'am']) $(i).addEventListener('input', () => renderOne(Core.balances(S)));
$('csv').onclick = async () => {
  const c = x => '"' + String(x ?? '').replace(/^([=+@-])/, "'$1").replace(/"/g, '""') + '"';
  const data = '\ufeff' + [['Fecha', 'Tipo', 'Detalle', 'Categoría', 'Cuenta', 'Otra cuenta', 'Monto'].map(c).join(','), ...allTx().map(t => [t.d, T[t.type], t.note, t.cat, name(t.acc), t.to ? name(t.to) : ''].map(c).join(',') + ',' + (sign(t) < 0 ? -Math.abs(t.amt) : t.amt))].join('\r\n');
  try { await dl.save({ filename: 'movimientos.csv', data }) } catch { toast('No se descargó el archivo') }
};

/* ---------- Correo de la quincena ---------- */
async function pic({ title, sub, big, rows: L, foot }) {
  const F = '"Hanken Grotesk", system-ui, sans-serif', W = 1080, H = 700 + L.length * 132 + 190, c = document.createElement('canvas'), g = c.getContext('2d');
  try { await Promise.all([300, 500, 600].map(w => document.fonts.load(w + ' 40px "Hanken Grotesk"'))) } catch { }
  c.width = W; c.height = H; g.fillStyle = '#07122b'; g.fillRect(0, 0, W, H);
  const T = (s, x, y, w, z, col, al = 'left', max) => { g.font = w + ' ' + z + 'px ' + F; g.fillStyle = col; g.textAlign = al; while (max && g.measureText(s).width > max && z > 22) g.font = w + ' ' + --z + 'px ' + F; if (max && g.measureText(s).width > max) { while (g.measureText(s + '…').width > max) s = s.slice(0, -1); s += '…' } g.fillText(s, x, y) };
  const poly = (P, f) => { g.fillStyle = f; g.beginPath(); P.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill() };
  // Tarjeta de hielo con el total
  g.save(); g.beginPath(); g.roundRect(60, 60, 960, 560, 52); g.clip(); g.fillStyle = '#a9d9e6'; g.fillRect(60, 60, 960, 560);
  poly([[60, 60], [470, 60], [300, 330], [60, 240]], '#e6f6fa'); poly([[470, 60], [830, 60], [660, 280], [300, 330]], '#c9eaf2'); poly([[830, 60], [1020, 60], [1020, 420], [660, 280]], '#b9e1ec'); poly([[300, 330], [660, 280], [760, 620], [180, 620]], '#9bd0df'); poly([[660, 280], [1020, 420], [1020, 620], [760, 620]], '#82bfd0'); g.restore();
  const logo = document.querySelector('header .logo'); try { await logo.decode(); g.save(); g.beginPath(); g.roundRect(108, 108, 96, 96, 26); g.clip(); g.drawImage(logo, 108, 108, 96, 96); g.restore() } catch { }
  T(S.cfg.name, 228, 171, 600, 44, '#0d2229', 'left', 720); T(title, 108, 348, 600, 58, '#0d2229', 'left', 860); T(sub, 108, 402, 500, 36, '#0d2229', 'left', 860); T(big, 108, 552, 300, 132, '#0d2229', 'left', 860);
  L.forEach((p, i) => { const y = 668 + i * 132, late = !!p.warn, line = p.warn || p.sub; g.fillStyle = '#12234a'; g.beginPath(); g.roundRect(60, y, 960, 116, 30); g.fill(); g.fillStyle = late ? '#eab09b' : '#f4f4f6'; g.beginPath(); g.roundRect(76, y + 14, 96, 88, 22); g.fill();
    T(String(+p.d.slice(8)), 124, y + 60, 600, 44, '#07122b', 'center'); T(fecha(p.d, { month: 'short' }).replace('.', ''), 124, y + 90, 500, 25, '#07122b', 'center'); T(p.amt, 988, p.right ? y + 56 : y + 72, 500, p.right ? 40 : 44, p.col || '#f4f4f6', 'right'); const w = g.measureText(p.amt).width; if (p.right) T(p.right, 988, y + 92, 500, 25, '#a9b6d3', 'right'); T(p.n, 200, line ? y + 56 : y + 72, 500, 40, '#f4f4f6', 'left', 760 - w); if (line) T(line, 200, y + 92, 500, 27, late ? '#eab09b' : '#a9b6d3', 'left', 500) });
  T(foot, W / 2, H - 82, 500, 34, '#a9b6d3', 'center', 940); return c.toDataURL('image/jpeg', L.length > 12 ? .8 : .9);
}
const quinPic = L => pic({ title: 'Pagos de la quincena', sub: quinTxt(quin()), big: money(L.reduce((x, p) => x + p.x, 0)), rows: L.map(p => ({ d: p.d, n: p.n, amt: money(p.x), warn: p.d < Core.today() ? 'Atrasado' : '' })), foot: 'Cuando pagués cada uno, marcalo en ' + S.cfg.name + '.' });
// Solo a la dirección del dueño, guardada en sus ajustes
async function mailMe(subject, lines, img, file, extra = []) {
  const M = S.cfg.mail; if (LOCAL) return window.JARE_LOCAL.share(subject, lines, img, file, extra); const mcp = await window.claude.use('mcp'); if (!M) throw { say: 'Primero activá tu Gmail en Inicio.' }; if (!mcp) throw { say: 'No se pudo compartir.' };
  try { await mcp.callTool('Gmail', 'send_message', { to: [M.addr], subject, body: lines.join('\n'), htmlBody: `<div style="text-align:center"><img src="cid:att0" width="540" style="max-width:100%;height:auto" alt="${esc(lines.join('. '))}"></div>`, attachments: [{ filename: file, mimeType: 'image/jpeg', inline: true, content: img.split(',')[1] }, ...extra] }, { cache: false }) }
  catch (e) { console.error(e); throw { say: MAILERR[e?.code]?.replace('leer', 'usar').replace('Tocá Buscar para intentarlo', 'Tocá el botón para intentarlo') || 'No se pudo mandar el correo. Probá otra vez.' } }
}
async function quinMail(L) {
  const q = quinTxt(quin()); await mailMe('Tus pagos de la quincena: ' + q.toLowerCase(), [q, ...L.map(p => fecha(p.d, { day: 'numeric', month: 'long' }) + ': ' + p.n + ', ' + money(p.x)), 'Total: ' + money(L.reduce((x, p) => x + p.x, 0))], await quinPic(L), 'Pagos de la quincena.jpg');
}
async function stateMail() {
  const w = oneView(), per = w.m ? fecha(w.m + '-01', { month: 'long', year: 'numeric' }) : 'todos los movimientos', R = [...w.L].reverse(), top = R.slice(0, 25), cell = x => '"' + String(x ?? '').replace(/^([=+@-])/, "'$1").replace(/"/g, '""') + '"';
  const img = await pic({ title: oneName(), sub: 'Estado de cuenta, ' + per + '. Entró ' + money(w.inn) + ', salió ' + money(w.out), big: money(w.end), rows: top.map(e => ({ d: e.t.d, n: e.t.note || T[e.t.type], sub: [T[e.t.type], other(e)].filter(Boolean).join(', '), amt: (e.x > 0 ? '+' : e.x < 0 ? '−' : '') + money(Math.abs(e.x)), col: e.x > 0 ? '#9fdcc0' : '#f4f4f6', right: 'Saldo ' + money(e.s) })), foot: R.length > 25 ? 'Aquí van los últimos 25. Los ' + R.length + ' están en el archivo adjunto.' : 'Saldo al empezar: ' + money(w.before) });
  const csv = '\ufeff' + [['Fecha', 'Detalle', 'Tipo', 'Categoría', 'Otra cuenta', 'Monto', 'Saldo'].map(cell).join(','), ...w.L.map(e => [e.t.d, e.t.note, T[e.t.type], e.t.cat, other(e)].map(cell).join(',') + ',' + e.x + ',' + e.s)].join('\r\n'), u = new TextEncoder().encode(csv); let bin = ''; for (let i = 0; i < u.length; i += 8192) bin += String.fromCharCode(...u.subarray(i, i + 8192));
  await mailMe('Estado de cuenta: ' + oneName() + ', ' + per, [oneName() + ', ' + per, 'Saldo al empezar: ' + money(w.before), 'Entró: ' + money(w.inn), 'Salió: ' + money(w.out), 'Saldo final: ' + money(w.end)], img, 'Estado de cuenta.jpg', [{ filename: 'Movimientos ' + (w.m || 'todos') + '.csv', mimeType: 'text/csv', content: btoa(bin) }]);
}

/* ---------- Gmail ---------- */
let pend = [], mailMsg = '', reading = false, lastRead = 0;
const say = m => { mailMsg = m; if (tab === 'inicio') render() };
const payload = r => { let p = r.payload ?? r.structuredContent; if (p === undefined) p = r.content?.find(x => x.type === 'text')?.text; return typeof p === 'string' ? JSON.parse(p) : p || {} };
const html2text = s => { const d = new DOMParser().parseFromString(s, 'text/html'); d.querySelectorAll('style,script,head').forEach(e => e.remove()); d.querySelectorAll('td,th,p,tr,br,div').forEach(e => e.append(' ')); d.querySelectorAll('br').forEach(e => e.replaceWith(' ')); return d.body.textContent };
const MAILERR = {};
async function readMail(force) {
  if (LOCAL) return conRead(force).catch(() => { });
  const M = S.cfg?.mail; if (LOCAL || !openGate || !M || !M.since || reading || !S.ready || (!force && Date.now() - lastRead < 12e4)) return;
  reading = true; lastRead = Date.now(); say('Buscando avisos…');
  try {
    const mcp = await window.claude.use('mcp'); if (!mcp) { say(''); return }
    const call = async (tool, input) => payload(await mcp.callTool('Gmail', tool, input, { cache: false }));
    const byBank = Object.fromEntries(Object.entries(M.banks).filter(x => x[1]).map(([a, b]) => [b, a]));
    // Un día de margen: Gmail corta por día; la hora exacta se revisa abajo
    const from = Core.str(Core.day(M.last || (d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'))(new Date(M.since))) - 1).replace(/-/g, '/');
    const query = '(' + Object.keys(byBank).map(b => Core.BANKS[b].q).concat(`(from:${M.addr} subject:JARE)`, M.pay ? `(from:${M.pay} subject:colilla)` : []).join(' OR ') + ') after:' + from;
    const threads = []; let page;
    do { const r = await call('search_threads', { query, pageSize: 50, view: 'THREAD_VIEW_MINIMAL', ...(page && { pageToken: page }) }); threads.push(...(r.threads || [])); page = r.nextPageToken } while (page && threads.length < 500);
    const fresh = m => !S.known.has('g' + m.id) && +m.internalDate >= M.since;
    const todo = threads.filter(t => (t.messageCount || 0) > (t.messages || []).length || (t.messages || []).some(fresh));
    const found = [], used = new Set(); let failed = 0;
    for (const [i, t] of todo.entries()) {
      if (todo.length > 5) say('Leyendo avisos, ' + (i + 1) + ' de ' + todo.length);
      let full; try { full = await call('get_thread', { threadId: t.id, messageFormat: 'PLAIN_TEXT' }) } catch (e) { if (MAILERR[e?.code]) throw e; failed++; continue }
      for (const m of full.messages || []) {
        const from = String(m.sender || '').toLowerCase(), own = from === M.addr && /^\s*jare\s*$/i.test(m.subject || ''), pay = !!M.pay && from === M.pay && /colilla/i.test(m.subject || '');
        const bank = Core.bankOf(from), acc = own ? byBank.bn || S.accs[0].id : pay ? byBank.bcr || S.accs[0].id : byBank[bank]; if (!acc || !fresh(m) || /sesi[oó]n|estado de cuenta|dispositivo|comprobaci[oó]n/i.test(m.subject)) continue;
        try {
          let body = m.plaintextBody || '';
          if (!own && body.length < 60) body = html2text((await call('get_message', { messageId: m.id, messageFormat: 'FULL_CONTENT' })).htmlBody || '');
          let x;
          if (own) { const r = Core.sms(body); if (!(r.amt > 0) && !r.usd) continue; x = { type: r.type === 'gasto' ? 'sin' : r.type === 'ing' ? 'sin' : r.type, amt: r.amt, note: r.note || 'SINPE', review: r.usd || !/recib|acredit|envi|transfer/i.test(body) } }
          else x = pay ? Core.salary(m.subject || '', body) : Core.mail(m.subject || '', body);
          const at = +m.internalDate, dt = new Date(at);
          if (x.skip) continue;
          const fx = x.usd > 0 && S.cfg.usd > 0; if (fx) x.amt = Math.round(x.usd * S.cfg.usd);
          const p = { id: 'g' + m.id, type: x.type, amt: x.amt, acc, to: null, cat: x.type === 'gasto' ? guess(x.note) : null, note: x.note || 'Aviso del banco', d: x.d || [dt.getFullYear(), String(dt.getMonth() + 1).padStart(2, '0'), String(dt.getDate()).padStart(2, '0')].join('-'), at, review: !!x.review };
          if (x.entity) { const other = Object.keys(byBank).find(b => b !== bank && Core.BANKS[b].entity.test(x.entity)); if (other) { p.type = 'tras'; if (x.type === 'sout') p.to = byBank[other]; else { p.acc = byBank[other]; p.to = acc } } }
          found.push(p);
        } catch (e) { if (MAILERR[e?.code]) throw e; failed++ }
      }
    }
    found.sort((a, b) => a.at - b.at);
    let saved = 0; const ask = [], inside = [];
    for (const p of found) {
      // Lo que ya anotaste a mano ese día, con igual monto y cuenta, no se repite
      const twin = S.tx.find(t => !t.id.startsWith('g') && !used.has(t.id) && t.type === p.type && t.acc === p.acc && t.amt === p.amt && t.d === p.d); if (twin) { used.add(twin.id); continue }
      const { review, ...t } = p;
      if (review || M.mode === 'ask') ask.push(p); else { await putTx(t); if (t.type === 'gasto') await round(t); if (t.type === 'sal') await payday(t); saved++; if (t.at < (S.cfg.rep?.at || 0)) inside.push(...Core.legs(t, S.loans)) }
    }
    if (inside.length) await settle(inside);
    pend = ask;
    const td = Core.today(), last = failed || page ? M.last : ask.reduce((d, p) => p.d < d ? p.d : d, td);
    if (last !== M.last) await run(() => col.doc('cfg').update({ mail: { last } }));
    const h = new Date().toLocaleTimeString('es-CR', { hour: 'numeric', minute: '2-digit' });
    say((saved ? saved + (saved === 1 ? ' movimiento nuevo. ' : ' movimientos nuevos. ') : '') + (failed ? failed + ' avisos no se pudieron leer, se intentará otra vez. ' : '') + 'Revisado a las ' + h);
  } catch (e) { console.error(e); say(MAILERR[e?.code] || 'No se pudo leer Gmail. Tocá Buscar para probar otra vez.') } finally { reading = false }
}
const guess = n => { const k = n.toLowerCase().trim(), t = S.tx.filter(t => t.type === 'gasto' && t.cat && (t.note || '').toLowerCase().trim() === k).sort((a, b) => b.at - a.at)[0]; return t ? t.cat : guess0(n) };
const guess0 = n => /super|súper|mini|abasteced|pulper|walmart|pali|maxi|automercado|megasuper/i.test(n) ? 'Súper' : /servicentro|gasolin|estacion|uber|didi|parqueo/i.test(n) ? 'Transporte' : /resta|soda|pizza|burger|mcdonald|kfc|cafe|panader/i.test(n) ? 'Comida' : /farmacia|clinica|hospital/i.test(n) ? 'Salud' : /kolbi|claro|liberty|cnfl|netflix|spotify|apple|google/i.test(n) ? 'Servicios' : /tienda|zapat|moda|ropa/i.test(n) ? 'Ropa' : /cine|bar |juego|estadio/i.test(n) ? 'Ocio' : /ferreter|epa |construplaza/i.test(n) ? 'Casa' : 'Otros';

/* ---------- Datos ---------- */
try { if (localStorage.banco_hide) { document.body.classList.add('hide'); $('eye').setAttribute('aria-pressed', 'true') } } catch { }
const nag = () => { nag0(); if (upd && !dlg && openGate && S.ready && !must() && !backQ && !resume && updLater() !== upd.v + '|' + Core.today()) open('nueva') };
const nag0 = () => { if (!S.ready || !col || !openGate) return; if (must()) { if (dlg?.f !== 'reporte') open('reporte'); return } if (dlg || backQ || S.cfg.quin?.k === quin().k) return; let seen; try { seen = localStorage.banco_quin } catch { } seen ||= askedQ; if (seen === Core.today()) return; askedQ = Core.today(); try { localStorage.banco_quin = askedQ } catch { } open('quin') };
let askedQ = '', backQ = false;
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => lastTouch = Date.now(), { passive: true });
setInterval(() => { if (openGate && !document.hidden) conRead() }, 3e5);
setInterval(() => { if (openGate && Date.now() - lastTouch > 3e5) { lockNow(true); return } if (S.ready && S.cfg && tab === 'inicio' && !document.hidden) render(); if (!dlg) nag() }, 6e4);
let charging = false;
async function charge() {
  if (charging || !S.cfg) return; charging = true;
  try { const L = Core.autopay(S, Core.today(), S.known); for (const t of L) await putTx(t); if (L.length) toast(L.length === 1 ? 'Tu banco cobró una cuota de ' + money(L[0].amt) : 'Tu banco cobró ' + L.length + ' cuotas') }
  catch (e) { console.error(e); toast('No se pudo registrar un cobro automático') } finally { charging = false }
}
let raw = {};
function take(snap) {
  raw = Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
  const n = { cfg: null, vaults: [], loans: [], bills: [], cons: [], citas: [], cards: [], cobros: [], tx: [], months: new Set(), known: new Set() };
  for (const d of snap.docs) { const x = d.data();
    if (x.k === 'cfg') n.cfg = x;
    else if (x.k === 'vault') n.vaults.push({ ...x, id: d.id });
    else if (x.k === 'loan') { if (!x.del) n.loans.push({ ...x, id: d.id }) }
    else if (x.k === 'bill') { if (!x.del) n.bills.push({ ...x, id: d.id }) }
    else if (x.k === 'con') { if (!x.del) n.cons.push({ ...x, id: d.id }) }
    else if (x.k === 'card') { if (!x.del) n.cards.push({ ...x, id: d.id }) }
    else if (x.k === 'cobro') { if (!x.del) n.cobros.push({ ...x, id: d.id }) }
    else if (x.k === 'cita') { if (!x.del) n.citas.push({ ...x, id: d.id }) }
    else if (x.k === 'mes') { n.months.add(d.id); for (const id in x.tx) { n.known.add(id); if (!x.tx[id].del) n.tx.push({ ...x.tx[id], id, m: d.id }) } }
  }
  n.vaults.sort((a, b) => a.at - b.at); Object.assign(S, n, { accs: n.cfg?.accs || [] });
  if (!snap.metadata.fromCache) S.ready = true;
}
async function start(d = {}) {
  if (d.tab && d.tab !== 'cta') tab = d.tab;
  const note = m => { $('note').textContent = m; $('note').hidden = !m };
  const tm = setTimeout(() => note('Está tardando en conectar. Lo que ves puede no estar al día.'), 10000);
  const db = await window.claude?.use?.('db'), user = await window.claude?.use?.('user'), uid = await user?.id();
  if (!db || !uid) { clearTimeout(tm); note('No se pudo abrir tu banco. Cerrá la app y abrila otra vez.'); return }
  window.claude.use('downloads').then(x => { dl = x; $('csv').hidden = !x });
  let first = true;
  const c = db.collection('data/users/' + uid);
  c.onSnapshot(s => {
    take(s); if (S.ready) { col = c; clearTimeout(tm); note('') }
    $('saved').textContent = s.metadata.hasPendingWrites ? 'Guardando…' : s.metadata.fromCache ? 'Conectando…' : LOCAL ? '' : 'Todo guardado en tu cuenta';
    render();
    if (first && S.ready) { first = false; if (d.dlg && F[d.dlg.f]) resume = d.dlg }
    if (!s.metadata.fromCache && !s.metadata.hasPendingWrites) charge();
  }, e => { console.error(e); clearTimeout(tm); col = null; note('Se perdió la conexión con tu banco. Cerrá y abrí la página.') });
  let day = Core.today();
  document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = Date.now(); else { if (hiddenAt && Date.now() - hiddenAt > 3e5) lockNow(); if (openGate) { nag(); readMail() } } if (!document.hidden && day !== Core.today() && S.ready) { day = Core.today(); render(); charge() } });
}
hot?.snapshot(() => ({ tab, dlg: dlg && { f: dlg.f, a: dlg.a, v: vals() } }));
hot?.ready ? hot.ready(start) : start(hot?.data ?? {});
}
