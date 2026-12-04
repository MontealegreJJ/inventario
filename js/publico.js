// Página para personas de afuera: ven lo disponible y piden prestado.
// No entran a la base de datos: todo pasa por la función "publico" con el enlace.
import { CONFIG } from './config.js';
import { coincideBusqueda } from './normalize.js';
import { ico } from './icons.js';

const SIGLA = {
  'Resistencias': 'R', 'Capacitores': 'C', 'Diodos y LEDs': 'D', 'Transistores': 'Q', 'Circuitos integrados': 'IC',
  'Microcontroladores': 'MCU', 'Sensores': 'SEN', 'Módulos': 'MOD', 'Motores y actuadores': 'M', 'Fuentes y baterías': 'PWR',
  'Cables y conectores': 'J', 'Neumática': 'PN', 'Herramientas': 'HT', 'Mecánica y tornillería': 'MEC', 'Otros': '··',
  'Interruptores y relés': 'SW', 'Sonido': 'SPK', 'Protoboards y PCB': 'PCB', 'Insumos y materiales': 'INS',
};
const ORDEN = Object.keys(SIGLA);
const token = decodeURIComponent(location.hash.replace(/^#/, '')).trim();
const P = {
  items: [], q: '', cat: '', pedido: new Map(), enviado: null,
  nombre: localStorage.getItem('pub-nombre') || '', contacto: localStorage.getItem('pub-contacto') || '', mensaje: '',
};

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const porId = id => P.items.find(x => x.id === id);

function toast(msg, tipo = '') {
  const t = document.createElement('div');
  t.className = `toast ${tipo}`;
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), tipo === 'error' ? 6000 : 3500);
}

async function api(body) {
  if (!CONFIG.SUPABASE_URL) return demo(body);
  let r;
  try {
    r = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/publico`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CONFIG.SUPABASE_ANON_KEY },
      body: JSON.stringify({ token, ...body }),
    });
  } catch { throw new Error('No se pudo conectar. Revisa tu internet e intenta de nuevo.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Algo falló. Intenta de nuevo en un momento.');
  return d;
}

// Modo demo: usa los datos de prueba guardados en este navegador.
async function demo(body) {
  await new Promise(r => setTimeout(r, 400));
  const db = JSON.parse(localStorage.getItem('inv-demo-datos') || '{}');
  if (!(db.public_links || []).some(l => l.token === token && l.active)) throw new Error('Este enlace ya no está activo. Pídele uno nuevo al grupo.');
  const prest = id => (db.loans || []).filter(l => l.component_id === id && !l.returned_at).reduce((s, l) => s + l.quantity, 0);
  if (body.accion !== 'pedir') {
    return { items: (db.components || []).map(c => ({ id: c.id, name: c.name, category: c.category, disponibles: Math.max(0, c.quantity - prest(c.id)), photo_url: c.photo_url, notes: c.notes }))
      .filter(c => c.disponibles > 0).sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true })) };
  }
  const ahora = new Date().toISOString();
  const filas = body.items.map(x => {
    const c = db.components.find(y => y.id === x.component_id);
    return { id: crypto.randomUUID(), component_id: c.id, component_name: c.name, quantity: x.quantity, requester_name: body.nombre, requester_contact: body.contacto,
      message: body.mensaje, status: 'pendiente', handled_by: null, handled_at: null, loan_id: null, link_token: token, created_at: ahora };
  });
  db.loan_requests = [...(db.loan_requests || []), ...filas];
  const a = { id: crypto.randomUUID(), kind: 'solicitud', component_id: filas.length === 1 ? filas[0].component_id : null, component_name: filas.length === 1 ? filas[0].component_name : null,
    actor_email: null, actor_name: `${body.nombre} (de afuera)`, detail: `pide prestado: ${filas.map(f => `${f.quantity} × ${f.component_name}`).join(', ')}`, created_at: ahora };
  db.activity = [...(db.activity || []), a];
  localStorage.setItem('inv-demo-datos', JSON.stringify(db));
  const bc = 'BroadcastChannel' in self ? new BroadcastChannel('inv-demo') : null;
  bc?.postMessage({ table: 'loan_requests', eventType: 'INSERT', new: filas[0] });
  bc?.postMessage({ table: 'activity', eventType: 'INSERT', new: a });
  return { ok: true };
}

// ------------------------------------------------------------ pantalla
async function iniciar() {
  $('#titulo').textContent = CONFIG.NOMBRE_GRUPO || 'Inventario';
  if (!token) { error('Este enlace está incompleto. Pídele al grupo que te lo vuelva a enviar.'); return; }
  try {
    P.items = (await api({ accion: 'ver' })).items;
  } catch (e) { error(e.message); return; }
  pintar();
}

function error(msg) {
  $('#vista').innerHTML = `<div class="tarjeta vacio"><div class="grande">${ico('enlace')}</div><p><b>${esc(msg)}</b></p></div>`;
}

function pintar() {
  if (P.enviado) {
    $('#vista').innerHTML = `<div class="tarjeta vacio"><div class="grande">${ico('check')}</div>
      <p><b>¡Listo! El grupo recibió tu solicitud.</b></p>
      <p class="suave">Te van a escribir a <b>${esc(P.enviado)}</b> para cuadrar cuándo y dónde recogerlo. Cuídalo y devuélvelo a tiempo.</p>
      <button class="btn acento" id="otra">Pedir algo más</button></div>`;
    $('#otra').onclick = () => { P.enviado = null; pintar(); };
    $('#barra-pedido').classList.add('oculto');
    return;
  }
  const cats = [...new Set(P.items.map(c => c.category))].sort((a, b) => ORDEN.indexOf(a) - ORDEN.indexOf(b));
  $('#vista').innerHTML = `
    <div class="tarjeta" style="margin-bottom:12px">
      <b>Esto es lo que el grupo tiene disponible para prestar.</b>
      <p class="suave peq" style="margin-bottom:0">Busca lo que necesitas, toca «Pedir» y al final deja tu nombre y tu celular. El grupo revisa la solicitud y te contacta para entregártelo.</p>
    </div>
    <div class="buscador">
      <input id="q" type="search" placeholder="¿Qué necesitas? Ej: servo, sensor, 10k…" value="${esc(P.q)}" autocomplete="off" enterkeyhint="search">
      ${cats.length > 1 ? `<div class="chips">${['', ...cats].map(c => `<button class="chip ${P.cat === c ? 'activo' : ''}" data-cat="${esc(c)}">${c ? esc(c) : 'Todas'}</button>`).join('')}</div>` : ''}
    </div>
    <div id="lista"></div>
    <h3 id="pedido">Tu solicitud</h3>
    <div id="form-cont"></div>`;
  $('#q').oninput = e => { P.q = e.target.value; pintarLista(); };
  document.querySelectorAll('.chip').forEach(b => b.onclick = () => { P.cat = b.dataset.cat; pintar(); });
  pintarLista();
  pintarForm();
}

function fila(c) {
  const n = P.pedido.get(c.id);
  return `<div class="comp pub ${n ? 'elegido' : ''}">
    <div class="thumb">${c.photo_url ? `<img src="${esc(c.photo_url)}" alt="" loading="lazy">` : `<span class="sigla">${SIGLA[c.category] || '··'}</span>`}</div>
    <div class="crece"><div class="nombre">${esc(c.name)}</div><div class="sub"><span>${esc(c.category)}</span><span>${c.disponibles} disponible${c.disponibles === 1 ? '' : 's'}</span></div></div>
    <div class="lado">${n
      ? `<div class="paso"><button data-menos="${c.id}" aria-label="Menos">${ico('menos')}</button><b>${n}</b><button data-mas="${c.id}" aria-label="Más" ${n >= c.disponibles ? 'disabled' : ''}>${ico('mas')}</button></div>`
      : `<button class="btn chico acento" data-pedir="${c.id}">Pedir</button>`}</div>
  </div>`;
}

function pintarLista() {
  const cont = $('#lista');
  const q = P.q.trim();
  let l = P.items.filter(c => !P.cat || c.category === P.cat);
  if (q) l = l.map(c => [c, coincideBusqueda({ ...c, aliases: [] }, q)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  cont.innerHTML = l.length
    ? `<div class="resumen">${q ? `${l.length} resultado${l.length === 1 ? '' : 's'}` : `${l.length} cosas disponibles`}</div><div class="lista">${l.map(fila).join('')}</div>`
    : `<div class="tarjeta vacio"><p class="suave">${P.items.length ? `No hay «${esc(q)}» disponible ahora.` : 'Ahora mismo no hay nada disponible.'}</p></div>`;
}

function cambiar(id, delta) {
  const c = porId(id);
  const n = Math.min(c.disponibles, (P.pedido.get(id) || 0) + delta);
  if (n > 0) P.pedido.set(id, n); else P.pedido.delete(id);
  pintarLista();
  pintarForm();
}

function pintarForm() {
  const cont = $('#form-cont');
  const elegidos = [...P.pedido].map(([id, n]) => ({ c: porId(id), n })).filter(x => x.c);
  const total = elegidos.length;
  const barra = $('#barra-pedido');
  barra.classList.toggle('oculto', !total);
  $('#ir-pedido').textContent = `Ver mi solicitud (${total})`;
  if (!total) { cont.innerHTML = '<p class="suave peq">Todavía no has elegido nada. Toca «Pedir» en lo que necesites.</p>'; return; }
  cont.innerHTML = `<form id="f-pub" class="tarjeta" novalidate>
      <div class="lista">${elegidos.map(({ c, n }) => `<div class="fila entre"><span>${n} × ${esc(c.name)}</span>
        <button type="button" class="btn chico" data-quitar="${c.id}" aria-label="Quitar">${ico('x')}</button></div>`).join('')}</div>
      <label for="pb-nombre">Tu nombre</label>
      <input id="pb-nombre" class="campo" maxlength="80" autocomplete="name" placeholder="Ej: Laura Gómez, Instrumentación" value="${esc(P.nombre)}">
      <label for="pb-contacto">Tu celular o correo</label>
      <input id="pb-contacto" class="campo" maxlength="80" autocomplete="tel" inputmode="tel" placeholder="Para que te escriban" value="${esc(P.contacto)}">
      <label for="pb-mensaje">¿Para qué y hasta cuándo? <span class="suave">(opcional)</span></label>
      <input id="pb-mensaje" class="campo" maxlength="300" placeholder="Ej: para la práctica del viernes, lo devuelvo el lunes" value="${esc(P.mensaje)}">
      <input id="pb-sitio" name="sitio" tabindex="-1" autocomplete="off" class="trampa" aria-hidden="true">
      <p class="error" id="pb-error"></p>
      <div class="botones"><button class="btn prim ancho" id="pb-enviar">Enviar solicitud</button></div>
      <p class="ayuda">Tu nombre y contacto solo los ve el grupo, para poder entregarte lo que pides.</p>
    </form>`;
  for (const k of ['nombre', 'contacto', 'mensaje']) $(`#pb-${k}`).oninput = e => { P[k] = e.target.value; };
  $('#f-pub').onsubmit = enviar;
}

async function enviar(e) {
  e.preventDefault();
  const err = $('#pb-error'), boton = $('#pb-enviar');
  err.textContent = '';
  const nombre = P.nombre.trim(), contacto = P.contacto.trim();
  if (nombre.length < 2) { err.textContent = 'Escribe tu nombre.'; $('#pb-nombre').focus(); return; }
  if (contacto.replace(/\D/g, '').length < 7 && !/\S+@\S+\.\S+/.test(contacto)) { err.textContent = 'Escribe tu celular o tu correo para que te puedan contactar.'; $('#pb-contacto').focus(); return; }
  boton.disabled = true; boton.textContent = 'Enviando…';
  try {
    await api({ accion: 'pedir', nombre, contacto, mensaje: P.mensaje.trim(), sitio: $('#pb-sitio').value,
      items: [...P.pedido].map(([component_id, quantity]) => ({ component_id, quantity })) });
    localStorage.setItem('pub-nombre', nombre);
    localStorage.setItem('pub-contacto', contacto);
    P.enviado = contacto; P.pedido.clear(); P.mensaje = '';
    window.scrollTo(0, 0);
    pintar();
    api({ accion: 'ver' }).then(d => { P.items = d.items; }).catch(() => {});
  } catch (ex) {
    err.textContent = ex.message;
    boton.disabled = false; boton.textContent = 'Enviar solicitud';
  }
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-pedir], [data-mas], [data-menos], [data-quitar]');
  if (!b) return;
  if (b.dataset.pedir) cambiar(b.dataset.pedir, 1);
  else if (b.dataset.mas) cambiar(b.dataset.mas, 1);
  else if (b.dataset.menos) cambiar(b.dataset.menos, -1);
  else if (b.dataset.quitar) { P.pedido.delete(b.dataset.quitar); pintarLista(); pintarForm(); }
});
$('#ir-pedido').onclick = () => $('#pedido')?.scrollIntoView({ behavior: 'smooth' });
window.addEventListener('hashchange', () => location.reload());

iniciar();
