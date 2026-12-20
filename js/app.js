import { store, DEMO_MIEMBROS } from './store.js';
import { CONFIG } from './config.js';
import { normalizeKey, parecidos, coincideBusqueda } from './normalize.js';
import { ico } from './icons.js';
import * as R from './resistencias.js';
import * as C from './calculadoras.js';

const CATEGORIAS = [
  'Resistencias', 'Capacitores', 'Diodos y LEDs', 'Transistores', 'Circuitos integrados',
  'Microcontroladores', 'Sensores', 'Módulos', 'Interruptores y relés', 'Sonido', 'Motores y actuadores',
  'Fuentes y baterías', 'Cables y conectores', 'Protoboards y PCB', 'Neumática', 'Herramientas',
  'Mecánica y tornillería', 'Insumos y materiales', 'Otros',
];
// Siglas tipo designador electrónico para las fichas sin foto.
const SIGLA_CAT = {
  'Resistencias': 'R', 'Capacitores': 'C', 'Diodos y LEDs': 'D', 'Transistores': 'Q',
  'Circuitos integrados': 'IC', 'Microcontroladores': 'MCU', 'Sensores': 'SEN', 'Módulos': 'MOD',
  'Motores y actuadores': 'M', 'Fuentes y baterías': 'PWR', 'Cables y conectores': 'J',
  'Neumática': 'PN', 'Herramientas': 'HT', 'Mecánica y tornillería': 'MEC', 'Otros': '··',
  'Interruptores y relés': 'SW', 'Sonido': 'SPK', 'Protoboards y PCB': 'PCB', 'Insumos y materiales': 'INS',
};
const ICONO_NOV = {
  nuevo: 'nuevo', sumo: 'mas', saco: 'menos', edito: 'editar', elimino: 'basura', prestamo: 'prestamo',
  devolucion: 'devolver', observacion: 'mensaje', caja: 'caja', foto: 'camara',
  compra: 'carrito', solicitud: 'prestamo', enlace: 'enlace',
  vencido: 'alerta', recordatorio: 'campana', apartado: 'nota', revision: 'check', ficha: 'libro',
};
// Categorías que tienen hoja de datos (datasheet): a esas se les puede armar la ficha técnica.
const CATS_FICHA = ['Circuitos integrados', 'Transistores', 'Diodos y LEDs', 'Microcontroladores', 'Sensores', 'Módulos',
  'Interruptores y relés', 'Sonido', 'Motores y actuadores', 'Fuentes y baterías', 'Capacitores', 'Resistencias', 'Neumática'];

const S = {
  me: null, members: [], components: [], boxes: [], loans: [], activity: [], observations: [], projects: [],
  shopping: [], loan_requests: [], public_links: [], fichas: {}, generandoFicha: new Set(),
  analizando: null,
  q: '', cat: '', loanTab: 'activos', installEvt: null,
  calc: { nb: 4, sel: [1, 0, 2, 10] }, fichaRevisada: new Set(), calcTab: 'res',
  reservations: [], revision: null, gastosMes: null, lote: null, fichasIds: null, cv: {},
};

// ------------------------------------------------------------ utilidades
const $ = (sel, r = document) => r.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uuid = () => crypto.randomUUID();
const ahora = () => new Date().toISOString();
const compById = id => S.components.find(c => c.id === id);
const cajaPorNum = n => S.boxes.find(b => b.number === n);
const prestadas = id => S.loans.filter(l => l.component_id === id && !l.returned_at).reduce((s, l) => s + l.quantity, 0);
const apartadas = id => S.reservations.filter(r => r.component_id === id && !r.released_at).reduce((s, r) => s + r.quantity, 0);
const apartadoPara = (pid, cid) => S.reservations.filter(r => r.project_id === pid && r.component_id === cid && !r.released_at).reduce((s, r) => s + r.quantity, 0);
// Libres: ni prestados ni apartados. En la caja: todo lo que no está prestado.
const disponibles = c => Math.max(0, c.quantity - prestadas(c.id) - apartadas(c.id));
const enCaja = c => Math.max(0, c.quantity - prestadas(c.id));
const hoy = () => new Date().toLocaleDateString('en-CA');
const pesos = n => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n || 0);
// Categorías a las que se les arma la ficha sola (resistencias y capacitores ya dicen todo en el nombre).
const CATS_LOTE = CATS_FICHA.filter(c => !['Resistencias', 'Capacitores'].includes(c));
const iniciales = n => (n || '?').trim().split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase();
const nombreCaja = n => (n ? `Caja ${n}` : 'Sin caja');

function hace(iso) {
  const d = (new Date(iso) - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  const tabla = [[60, 'second'], [3600, 'minute', 60], [86400, 'hour', 3600], [604800, 'day', 86400], [2629800, 'week', 604800], [31557600, 'month', 2629800], [Infinity, 'year', 31557600]];
  for (const [lim, u, div = 1] of tabla) if (Math.abs(d) < lim) return rtf.format(Math.round(d / div), u);
}
const fecha = iso => new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });

function toast(msg, tipo = '') {
  const t = document.createElement('div');
  t.className = `toast ${tipo}`;
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), tipo === 'error' ? 5000 : 3500);
}
async function intentar(fn) {
  try { return await fn(); } catch (e) { console.error(e); toast(e.message || String(e), 'error'); throw e; }
}

// Pregunta con botones. opciones: [{ valor, texto, clase }]. Devuelve el valor elegido o null.
function preguntar(titulo, html, opciones) {
  const d = $('#dialogo');
  d.className = '';
  d.innerHTML = `<h3>${esc(titulo)}</h3><div>${html}</div><div class="botones">${opciones.map((o, i) =>
    `<button class="btn ${o.clase || ''}" data-i="${i}">${esc(o.texto)}</button>`).join('')}
    <button class="btn" data-i="-1">Cancelar</button></div>`;
  return new Promise(res => {
    d.onclick = e => {
      const b = e.target.closest('[data-i]');
      if (e.target === d) { d.close(); res(null); }
      if (!b) return;
      d.close();
      const i = +b.dataset.i;
      res(i < 0 ? null : opciones[i].valor);
    };
    d.oncancel = () => res(null);
    d.showModal();
  });
}

function verFoto(url) {
  const d = $('#dialogo');
  d.className = 'foto';
  d.innerHTML = `<img src="${esc(url)}" alt="Foto">`;
  d.onclick = () => d.close();
  d.showModal();
}

// Reduce la foto a ~1000 px JPEG para que suba rápido y no ocupe espacio.
async function comprimir(file, max = 1000, calidad = 0.75) {
  let img;
  try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    img = await new Promise((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('No se pudo leer la foto.'));
      i.src = URL.createObjectURL(file);
    });
  }
  const esc_ = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * esc_); c.height = Math.round(img.height * esc_);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise(res => c.toBlob(res, 'image/jpeg', calidad));
}

// Deja constancia en "Novedades" y avisa a los demás.
async function registrar(kind, comp, detail) {
  const a = await store.insert('activity', {
    id: uuid(), kind, component_id: comp?.id ?? null, component_name: comp?.name ?? comp?.component_name ?? null,
    actor_email: S.me.email, actor_name: S.me.name, detail,
  });
  store.notify(a.id);
}

// Igual que registrar, pero para después de mover cantidades: si falla, no muestra error,
// porque la persona volvería a guardar y las unidades se contarían dos veces.
const anotar = (...a) => registrar(...a).catch(e => console.warn('novedades', e));

// Botones de foto de una ficha (componente o caja): se guarda apenas se elige.
const botonesFoto = tiene => `<div class="botones foto-botones">
      <button class="btn chico" data-action="cambiar-foto" data-fuente="camara">${ico('camara')} ${tiene ? 'Tomar otra foto' : 'Tomar foto'}</button>
      <button class="btn chico" data-action="cambiar-foto" data-fuente="galeria">${ico('galeria')} Elegir de la galería</button>
    </div>
    <input type="file" accept="image/*" capture="environment" id="foto-camara" hidden>
    <input type="file" accept="image/*" id="foto-galeria" hidden>`;

const subirFoto = async (carpeta, f) => store.uploadPhoto(carpeta, await comprimir(f, store.mode === 'demo' ? 700 : 1000));

function conectarBotonesFoto(carpeta, guardar) {
  const subir = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    toast('Subiendo foto…');
    await intentar(async () => {
      await guardar(await subirFoto(carpeta, f));
      toast('Foto guardada');
    });
  };
  $('#foto-camara').onchange = subir;
  $('#foto-galeria').onchange = subir;
}

// Selector de foto dentro de un formulario: se guarda al enviar el formulario.
const selectorFoto = () => `<div class="botones foto-botones">
          <button type="button" class="btn" data-fuente="camara">${ico('camara')} Tomar foto</button>
          <button type="button" class="btn" data-fuente="galeria">${ico('galeria')} Galería</button>
        </div>
        <input id="f-foto-camara" type="file" accept="image/*" capture="environment" hidden>
        <input id="f-foto-galeria" type="file" accept="image/*" hidden>
        <div id="f-foto-caja" class="foto-elegida oculto">
          <img id="f-foto-prev" class="foto-prev" alt="Foto elegida">
          <button type="button" class="btn chico peligro" id="f-foto-quitar">${ico('x')} Quitar foto</button>
        </div>`;

// `actual` es la foto que ya tenía. Devuelve { nueva: archivo o null, quitada: bool }.
function conectarSelectorFoto(raiz, actual = null) {
  const est = { nueva: null, quitada: false };
  const img = $('#f-foto-prev', raiz);
  let temporal = null;
  const mostrar = url => {
    if (temporal) { URL.revokeObjectURL(temporal); temporal = null; }
    if (url) img.src = url; else img.removeAttribute('src');
    $('#f-foto-caja', raiz).classList.toggle('oculto', !url);
    $('.foto-botones [data-fuente="camara"]', raiz).lastChild.textContent = url ? ' Tomar otra' : ' Tomar foto';
  };
  for (const fuente of ['camara', 'galeria']) {
    const inp = $(`#f-foto-${fuente}`, raiz);
    $(`.foto-botones [data-fuente="${fuente}"]`, raiz).onclick = () => inp.click();
    inp.onchange = () => {
      const f = inp.files[0];
      inp.value = '';
      if (!f) return;
      est.nueva = f;
      const url = URL.createObjectURL(f);
      mostrar(url);
      temporal = url;
    };
  }
  $('#f-foto-quitar', raiz).onclick = () => { est.nueva = null; est.quitada = !!actual; mostrar(null); };
  mostrar(actual);
  return est;
}

async function asegurarCaja(n) {
  if (!n || cajaPorNum(n)) return;
  await store.insert('boxes', { number: n, description: '' });
  S.boxes = await store.list('boxes');
}

// ------------------------------------------------------------ arranque
async function boot() {
  $('#titulo-app').textContent = CONFIG.NOMBRE_GRUPO || 'Inventario';
  registrarSW();
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installEvt = e; });
  try {
    await store.init();
  } catch (e) {
    $('#vista').innerHTML = `<div class="tarjeta vacio"><div class="grande">${ico('nube')}</div><p>No se pudo conectar. Revisa tu internet y vuelve a abrir la app.</p><p class="peq suave">${esc(e.message)}</p></div>`;
    return;
  }
  store.onChange(cambioRemoto);
  try { S.me = await store.session(); } catch (e) { toast(e.message, 'error'); }
  if (S.me) await entrar(); else pantallaAcceso();
}

async function cargarTodo() {
  const [members, components, boxes, loans, activity, observations] = await Promise.all(
    [store.members(), ...['components', 'boxes', 'loans', 'activity', 'observations'].map(t => store.list(t))]);
  Object.assign(S, { members, components, boxes, loans, activity, observations });
  const [projects, shopping, loan_requests, public_links, reservations] = await Promise.all(
    ['projects', 'shopping', 'loan_requests', 'public_links', 'reservations'].map(t => store.list(t).catch(() => [])));
  Object.assign(S, { projects, shopping, loan_requests, public_links, reservations });
}

// ¿Hay que comprar más? Agotado sin mínimo, o menos del mínimo que pusieron.
const bajoMinimo = c => (c.min_quantity == null ? c.quantity === 0 : c.quantity < c.min_quantity);
const porComprar = () => S.shopping.filter(s => !s.bought_at);
const solicitudesPendientes = () => S.loan_requests.filter(r => r.status === 'pendiente');

async function entrar() {
  document.body.classList.remove('sin-sesion');
  $('#vista').innerHTML = '<p class="centro suave">Cargando…</p>';
  try { await cargarTodo(); } catch (e) { toast(e.message, 'error'); }
  const modo = $('#modo');
  modo.textContent = store.mode === 'demo' ? 'MODO DEMO' : `${S.components.length} componentes`;
  modo.classList.toggle('demo', store.mode === 'demo');
  $('#btn-yo').textContent = iniciales(S.me.name);
  render();
  if (store.mode === 'nube' && 'Notification' in window && Notification.permission === 'granted') activarPush(true);
  avisarVencidos().catch(e => console.warn('vencidos', e));
}

function pantallaAcceso(error = '', elegido = localStorage.getItem('inv-ultimo-nombre') || '') {
  document.body.classList.add('sin-sesion');
  const demo = store.mode === 'demo';
  const nombres = (CONFIG.USUARIOS || []).map(u => u.name);
  const claveCorreo = n => `inv-correo-${n}`;
  const correoGuardado = elegido ? localStorage.getItem(claveCorreo(elegido)) || '' : '';
  $('#vista').innerHTML = `
    <div class="acceso tarjeta">
      <img src="icons/icon-192.png" class="logo-grande" alt="">
      <h2 class="centro">${esc(CONFIG.NOMBRE_GRUPO || 'Inventario')}</h2>
      <p class="suave centro" style="margin-top:-2px">${demo ? 'Modo demo: no pide contraseña.' : '¿Quién eres?'}</p>
      <div class="usuarios-demo">${nombres.map(n =>
        `<button type="button" class="btn ${n === elegido && !demo ? 'prim' : ''}" data-action="${demo ? 'entrar-demo' : 'elegir-usuario'}" data-nombre="${esc(n)}">${esc(n)}</button>`).join('')}</div>
      ${!demo && elegido ? `
        <form id="form-acceso">
          <label for="a-email">Correo de ${esc(elegido.split(' ')[0])}</label>
          <input id="a-email" class="campo" type="email" autocomplete="username" inputmode="email" required value="${esc(correoGuardado)}" placeholder="tu correo de la universidad">
          <label for="a-pass">Contraseña</label>
          <input id="a-pass" class="campo" type="password" autocomplete="current-password" required>
          ${error ? `<p class="error">${esc(error)}</p>` : ''}
          <div class="botones"><button class="btn prim ancho">Entrar</button></div>
          ${correoGuardado ? '' : '<p class="ayuda">El correo solo se pide la primera vez; luego este celular lo recuerda.</p>'}
        </form>` : ''}
      <p class="ayuda centro">Solo los integrantes del grupo pueden entrar.</p>
    </div>`;
  const f = $('#form-acceso');
  if (f) {
    (correoGuardado ? $('#a-pass') : $('#a-email')).focus();
    f.onsubmit = async e => {
      e.preventDefault();
      const correo = $('#a-email').value.trim().toLowerCase();
      const b = f.querySelector('button'); b.disabled = true; b.textContent = 'Entrando…';
      try {
        S.me = await store.signIn(correo, $('#a-pass').value);
        localStorage.setItem(claveCorreo(elegido), correo);
        localStorage.setItem('inv-ultimo-nombre', elegido);
        await entrar();
      } catch (err) { pantallaAcceso(err.message, elegido); }
    };
  }
}

// Llegó un cambio (de otro miembro o de esta misma pestaña).
const pendientes = new Set();
let temporizador = null;
function cambioRemoto(table, p) {
  if (!S.me || !(table in S)) return;
  pendientes.add(table);
  clearTimeout(temporizador);
  temporizador = setTimeout(async () => {
    const tablas = [...pendientes]; pendientes.clear();
    try {
      for (const t of tablas) S[t] = await store.list(t);
    } catch (e) { console.error(e); }
    if (document.activeElement?.matches('#p-idea, #p-idea2, #calc-valor, #rev-n, .calc-panel input')) { pintarBadge(); return; }
    if (!$('#sheet').classList.contains('oculto') && tablas.every(t => t === 'activity')) { pintarBadge(); return; }
    render();
  }, 150);
  if (table === 'activity' && p?.eventType === 'INSERT' && p.new && p.new.actor_email !== S.me.email) {
    toast(`${p.new.actor_name} ${p.new.detail}`);
    if (store.mode === 'demo') notificacionLocal(p.new);
  }
}

async function notificacionLocal(a) {
  if (!('Notification' in window) || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
  const reg = await navigator.serviceWorker?.getRegistration();
  reg?.showNotification(a.component_name || 'Inventario', { body: `${a.actor_name} ${a.detail}`, icon: 'icons/icon-192.png', tag: a.id });
}

// ------------------------------------------------------------ navegación
function ruta() {
  const h = location.hash.replace(/^#/, '') || 'inventario';
  const [vista, ...resto] = h.split('/');
  return { vista, arg: decodeURIComponent(resto.join('/')) };
}

function render() {
  if (!S.me) return;
  const { vista, arg } = ruta();
  const tab = { comp: 'inventario', caja: 'cajas', proyecto: 'proyectos', compras: 'inventario', calculadora: 'inventario', revisar: 'cajas' }[vista] || vista;
  $('.btn-ia').classList.toggle('activo', tab === 'proyectos');
  document.querySelectorAll('.tabs a').forEach(a => a.classList.toggle('activo', a.dataset.tab === tab));
  document.documentElement.style.setProperty('--barra-alto', $('.barra').offsetHeight + 'px');
  const v = $('#vista');
  const vistas = { inventario: vistaInventario, comp: vistaComponente, cajas: vistaCajas, caja: vistaCaja, prestamos: vistaPrestamos, novedades: vistaNovedades, proyectos: vistaProyectos, proyecto: vistaProyecto,
    compras: vistaCompras, calculadora: vistaCalculadora, revisar: vistaRevisar };
  (vistas[vista] || vistaInventario)(v, arg);
  if (store.mode === 'nube') $('#modo').textContent = `${S.components.length} componentes`;
  pintarBadge();
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

function claveVisto() { return `inv-visto-${S.me?.email}`; }
function pintarBadge() {
  const visto = localStorage.getItem(claveVisto()) || '';
  const n = S.activity.filter(a => a.created_at > visto && a.actor_email !== S.me.email).length;
  const b = $('#badge');
  b.textContent = n > 99 ? '99+' : n;
  b.classList.toggle('oculto', !n || ruta().vista === 'novedades');
  const pr = $('#badge-pr'), np = solicitudesPendientes().length;
  if (pr) { pr.textContent = np; pr.classList.toggle('oculto', !np); }
}

// ------------------------------------------------------------ vista: inventario / buscar
function tarjetaComp(c) {
  const disp = disponibles(c), prest = prestadas(c.id);
  return `<button class="comp" data-go="comp/${c.id}">
    <div class="thumb">${c.photo_url ? `<img src="${esc(c.photo_url)}" alt="" loading="lazy">` : `<span class="sigla">${SIGLA_CAT[c.category] || '··'}</span>`}</div>
    <div class="crece">
      <div class="nombre">${esc(c.name)}</div>
      <div class="sub"><span>${esc(c.category)}</span>${c.quantity === 0 ? '<span class="etq agotado">Agotado</span>' : bajoMinimo(c) ? '<span class="etq prestado">Quedan pocos</span>' : ''}${prest ? `<span class="etq prestado">${prest} prestado${prest > 1 ? 's' : ''}</span>` : ''}${apartadas(c.id) ? `<span class="etq ext">${apartadas(c.id)} apartado${apartadas(c.id) > 1 ? 's' : ''}</span>` : ''}</div>
    </div>
    <div class="lado">
      <span class="caja-pill ${c.box ? '' : 'sin'}">${nombreCaja(c.box)}</span>
      <span class="qty">${disp === c.quantity ? `${c.quantity} u.` : `${disp} de ${c.quantity} u.`}</span>
    </div>
  </button>`;
}

function vistaInventario(v) {
  const cats = [...new Set(S.components.map(c => c.category))].sort((a, b) => CATEGORIAS.indexOf(a) - CATEGORIAS.indexOf(b));
  const instalable = !matchMedia('(display-mode: standalone)').matches && !navigator.standalone && !localStorage.getItem('inv-no-instalar');
  const pedirAvisos = 'Notification' in window && Notification.permission === 'default';
  v.innerHTML = `
    <div class="buscador">
      <input id="q" type="search" placeholder="¿Qué buscas? Ej: lm358, servo, 10k…" value="${esc(S.q)}" autocomplete="off" enterkeyhint="search">
      ${cats.length > 1 ? `<div class="chips">${['', ...cats].map(c =>
        `<button class="chip ${S.cat === c ? 'activo' : ''}" data-action="cat" data-cat="${esc(c)}">${c ? esc(c) : 'Todas'}</button>`).join('')}</div>` : ''}
    </div>
    ${instalable ? `<div class="tarjeta instalar"><span class="ico-caja">${ico('movil')}</span><div class="crece peq"><b>Instálala en tu celular</b><div class="suave">Para abrirla como app y recibir avisos.</div></div><button class="btn chico acento" data-action="instalar">Cómo</button><button class="cerrar-x" data-action="no-instalar" aria-label="Ocultar">${ico('x')}</button></div>` : ''}
    ${pedirAvisos ? `<div class="tarjeta instalar"><span class="ico-caja">${ico('campana')}</span><div class="crece peq"><b>Activa los avisos</b><div class="suave">Para enterarte cuando alguien agregue, saque o preste algo.</div></div><button class="btn chico acento" data-action="activar-push">Activar</button></div>` : ''}
    ${!S.q && !S.cat ? avisoVencidos() : ''}
    ${!S.q && !S.cat ? atajos() : ''}
    ${!S.q && !S.cat ? `<a class="tarjeta instalar enlace-ia" href="#proyectos"><span class="ico-caja">${ico('ia')}</span><div class="crece peq"><b>¿Tienes un proyecto?</b><div class="suave">La IA revisa si les alcanza con lo que hay o qué falta comprar.</div></div>${ico('sig')}</a>` : ''}
    <div id="lista"></div>`;
  const q = $('#q');
  q.oninput = () => { S.q = q.value; pintarLista(); };
  pintarLista();
}

// ------------------------------------------------------------ préstamos vencidos
const vencidos = () => S.loans.filter(l => !l.returned_at && l.due_at && l.due_at < hoy());
const diasDe = l => Math.max(0, Math.round((new Date(hoy()) - new Date(l.due_at)) / 864e5));

function avisoVencidos() {
  const vs = vencidos();
  if (!vs.length) return '';
  const l = vs[0];
  return `<a class="tarjeta instalar vencidos" href="#prestamos"><span class="ico-caja">${ico('alerta')}</span>
    <div class="crece peq"><b>${vs.length === 1 ? '1 préstamo vencido' : `${vs.length} préstamos vencidos`}</b>
    <div class="suave">${esc(l.borrower_name)} debía devolver ${esc(l.component_name)}${diasDe(l) ? ` hace ${diasDe(l)} día${diasDe(l) === 1 ? '' : 's'}` : ' hoy'}${vs.length > 1 ? ' y más' : ''}.</div></div>${ico('sig')}</a>`;
}

// Una vez al día (desde el primer celular que abra la app) avisa a todos de los
// préstamos vencidos. Cada préstamo se recuerda como máximo cada 3 días.
async function avisarVencidos() {
  const clave = `inv-vencidos-${hoy()}`;
  if (localStorage.getItem(clave) || !S.me) return;
  localStorage.setItem(clave, '1');
  const hace3 = new Date(Date.now() - 3 * 864e5).toISOString();
  for (const l of vencidos()) {
    const ya = S.activity.some(a => (a.kind === 'vencido' || a.kind === 'recordatorio') && a.component_id === l.component_id
      && a.detail.includes(l.borrower_name) && a.created_at > hace3);
    if (ya) continue;
    const d = diasDe(l);
    const a = await store.insert('activity', {
      id: uuid(), kind: 'vencido', component_id: l.component_id, component_name: l.component_name,
      actor_email: S.me.email, actor_name: 'Recordatorio:',
      detail: `${l.borrower_name} debía devolver ${l.quantity} × ${l.component_name} el ${fecha(l.due_at + 'T12:00:00')}${d ? ` (hace ${d} día${d === 1 ? '' : 's'})` : ''}.`,
    });
    store.notify(a.id);
  }
}

function mensajeRecordatorio(l) {
  return `Hola ${l.borrower_name.split(/[ (]/)[0]}, te escribimos del grupo del inventario: tienes prestado ${l.quantity} × ${l.component_name} desde el ${fecha(l.lent_at)}${l.due_at ? ` y quedamos en que lo devolvías el ${fecha(l.due_at + 'T12:00:00')}` : ''}. ¿Lo puedes devolver pronto? ¡Gracias!`;
}

async function recordar(l) {
  if (l.borrower_kind === 'externo') {
    const link = enlaceContacto(l.borrower_contact);
    const texto = mensajeRecordatorio(l);
    if (link?.startsWith('https://wa.me/')) window.open(`${link}?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
    else if (link?.startsWith('mailto:')) location.href = `${link}?subject=${encodeURIComponent('Préstamo del inventario')}&body=${encodeURIComponent(texto)}`;
    else {
      try { await navigator.clipboard.writeText(texto); toast('Mensaje copiado: pégalo donde le escribes.'); }
      catch { toast('No tiene celular ni correo registrado.', 'error'); return; }
    }
    await registrar('recordatorio', { id: l.component_id, name: l.component_name }, `le escribió a ${l.borrower_name} para que devuelva ${l.quantity} × ${l.component_name}`).catch(() => {});
    return;
  }
  await intentar(() => registrar('recordatorio', { id: l.component_id, name: l.component_name },
    `le recuerda a ${l.borrower_name} que devuelva ${l.quantity} × ${l.component_name}${l.due_at ? ` (era para el ${fecha(l.due_at + 'T12:00:00')})` : ''}`));
  toast(`Listo: a ${l.borrower_name.split(' ')[0]} le llega el aviso en el celular.`);
}

// Accesos rápidos del inicio: lista de compras y calculadora.
function atajos() {
  const pend = porComprar().length, acaban = sugerenciasCompra().length;
  return `<div class="atajos">
    <a class="tarjeta atajo" href="#compras"><span class="ico-caja">${ico('carrito')}</span>
      <span class="crece"><b>Lista de compras</b><span class="peq suave">${pend ? `${pend} por comprar` : 'Nada pendiente'}${acaban ? ` · ${acaban} se acaba${acaban === 1 ? '' : 'n'}` : ''}</span></span></a>
    <a class="tarjeta atajo" href="#calculadora"><span class="ico-caja">${ico('resistencia')}</span>
      <span class="crece"><b>Calculadoras</b><span class="peq suave">Resistencias, LED, Ohm…</span></span></a>
  </div>`;
}

function pintarLista() {
  const cont = $('#lista');
  if (!cont) return;
  const q = S.q.trim();
  let lista = S.components.filter(c => !S.cat || c.category === S.cat);
  if (q) lista = lista.map(c => [c, coincideBusqueda(c, q)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  else lista.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));

  if (!S.components.length) {
    cont.innerHTML = `<div class="tarjeta vacio"><div class="grande">${ico('caja')}</div><p><b>Todavía no hay nada registrado.</b></p><p class="suave">Empieza por una caja: saca todo, registra cada componente con el botón + y anota el número de la caja.</p><button class="btn acento" data-action="nuevo">${ico('mas')} Agregar el primero</button></div>`;
    return;
  }
  const unidades = lista.reduce((s, c) => s + c.quantity, 0);
  cont.innerHTML = lista.length
    ? `<div class="resumen">${q ? `${lista.length} resultado${lista.length > 1 ? 's' : ''} para «${esc(q)}»` : `${lista.length} componentes · ${unidades} unidades`}</div>
       <div class="lista">${lista.map(tarjetaComp).join('')}</div>`
    : `<div class="tarjeta vacio"><div class="grande">${ico('carrito')}</div><p><b>No tienen «${esc(q)}» registrado.</b></p>
       <p class="suave">Si lo encuentras en alguna caja, agrégalo. Si no, ese sí toca comprarlo.</p>
       <button class="btn acento" data-action="nuevo" data-nombre="${esc(q)}">${ico('mas')} Agregar «${esc(q)}»</button></div>`;
}

// ------------------------------------------------------------ vista: componente
function vistaComponente(v, id) {
  const c = compById(id);
  if (!c) { v.innerHTML = `<a class="volver" href="#inventario">${ico('atras')} Volver</a><div class="tarjeta vacio"><p>Este componente ya no existe (lo eliminaron).</p></div>`; return; }
  const caja = cajaPorNum(c.box);
  const activos = S.loans.filter(l => l.component_id === c.id && !l.returned_at);
  const obs = S.observations.filter(o => o.component_id === c.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const disp = disponibles(c), apart = apartadas(c.id);
  v.innerHTML = `
    <a class="volver" href="#inventario">${ico('atras')} Volver</a>
    <h2 style="margin-bottom:10px">${esc(c.name)}</h2>
    ${c.aliases?.length ? `<div class="alias">También escrito como: ${c.aliases.map(esc).join(', ')}</div>` : ''}
    <div class="foto-grande" data-action="${c.photo_url ? 'ver-foto' : 'cambiar-foto'}" data-fuente="camara" data-id="${c.id}">
      ${c.photo_url ? `<img src="${esc(c.photo_url)}" alt="Foto de ${esc(c.name)}">` : `<div class="agregar-foto"><span class="ico-grande">${ico('camara')}</span>Toca para tomarle una foto</div>`}
    </div>
    ${botonesFoto(c.photo_url)}

    <a class="ubicacion ${c.box ? '' : 'sin'}" href="${c.box ? `#caja/${c.box}` : '#cajas'}">
      ${iconoCaja(caja)}
      <div class="crece"><div class="peq">Está guardado en</div><div class="num">${nombreCaja(c.box)}</div>
      ${caja?.description ? `<div class="peq">${esc(caja.description)}</div>` : ''}</div>${ico('sig')}
    </a>

    <div class="cantidades ${apart ? 'cuatro' : ''}">
      <div><b>${c.quantity}</b><span>en total</span></div>
      <div><b>${disp}</b><span>${apart ? 'libres' : 'en la caja'}</span></div>
      ${apart ? `<div><b>${apart}</b><span>apartados</span></div>` : ''}
      <div><b>${prestadas(c.id)}</b><span>prestados</span></div>
    </div>
    ${bajoMinimo(c) ? `<div class="aviso amarillo">${ico('carrito')} <span class="crece">${c.quantity === 0 ? '<b>Se acabó.</b>' : `<b>Quedan pocos:</b> el mínimo es ${c.min_quantity}.`}
      ${porComprar().some(s => s.component_id === c.id) ? ' Ya está en la lista de compras.' : ''}</span>
      ${porComprar().some(s => s.component_id === c.id) ? `<a class="btn chico" href="#compras">Ver lista</a>` : `<button class="btn chico" data-action="sugerencia-compra" data-id="${c.id}">${ico('mas')} A la lista</button>`}</div>` : ''}
    <div class="botones">
      <button class="btn" data-action="ajustar" data-modo="saco" data-id="${c.id}" ${disp ? '' : 'disabled'}>${ico('menos')} Saqué / gasté</button>
      <button class="btn" data-action="ajustar" data-modo="sumo" data-id="${c.id}">${ico('mas')} Agregué más</button>
    </div>
    <div class="botones" style="margin-top:8px">
      <button class="btn acento" data-action="prestar" data-id="${c.id}" ${disp ? '' : 'disabled'}>${ico('prestamo')} Prestar</button>
      <button class="btn" data-action="apartar" data-id="${c.id}" ${disp ? '' : 'disabled'}>${ico('nota')} Apartar</button>
    </div>

    ${activos.length ? `<h3>Quién lo tiene ahora</h3><div class="lista">${activos.map(tarjetaPrestamo).join('')}</div>` : ''}
    ${apart ? `<h3>Apartados</h3><div class="lista">${S.reservations.filter(r => r.component_id === c.id && !r.released_at).map(tarjetaApartado).join('')}</div>` : ''}

    ${c.notes ? `<h3>Descripción</h3><div class="tarjeta" style="white-space:pre-wrap">${esc(c.notes)}</div>` : ''}

    ${seccionTecnica(c)}

    <h3>Observaciones</h3>
    <div class="lista">${obs.map(o => `<div class="obs"><div style="white-space:pre-wrap">${esc(o.text)}</div>
      <div class="meta fila entre"><span>${esc(o.author)} · ${hace(o.created_at)}</span>
      ${o.author === S.me.name ? `<button class="btn chico peligro" data-action="borrar-obs" data-id="${o.id}" style="min-height:26px;padding:0 8px">Borrar</button>` : ''}</div></div>`).join('') || '<p class="suave peq">Nadie ha dejado observaciones. Ej: "uno está quemado", "faltan los cables".</p>'}</div>
    <form id="form-obs" class="fila" style="margin-top:8px">
      <input class="campo crece" id="obs-texto" placeholder="Escribe una observación…" maxlength="500">
      <button class="btn prim">Enviar</button>
    </form>

    <div class="botones" style="margin-top:22px">
      <button class="btn" data-action="editar" data-id="${c.id}">${ico('editar')} Editar</button>
      <button class="btn peligro" data-action="eliminar" data-id="${c.id}">${ico('basura')} Eliminar</button>
    </div>
    <p class="peq suave centro">Registrado por ${esc(c.created_by || '—')} ${c.created_at ? hace(c.created_at) : ''}${c.updated_by && c.updated_at !== c.created_at ? ` · último cambio: ${esc(c.updated_by)} ${hace(c.updated_at)}` : ''}</p>`;

  $('#form-obs').onsubmit = async e => {
    e.preventDefault();
    const texto = $('#obs-texto').value.trim();
    if (!texto) return;
    await intentar(async () => {
      await store.insert('observations', { id: uuid(), component_id: c.id, author: S.me.name, text: texto });
      await registrar('observacion', c, `comentó en ${c.name}: "${texto.slice(0, 90)}${texto.length > 90 ? '…' : ''}"`);
    });
  };
  cargarFicha(c);
  conectarBotonesFoto(c.id, async url => {
    const vieja = c.photo_url;
    await store.update('components', c.id, { photo_url: url, updated_by: S.me.name, updated_at: ahora() });
    if (vieja) store.removePhoto(vieja).catch(() => {});
    await registrar('foto', c, `${vieja ? 'cambió' : 'agregó'} la foto de ${c.name}`);
  });
}

// ------------------------------------------------------------ ficha técnica
const esPrecision = c => /1\s*%|precisi/i.test(`${c.name} ${(c.aliases || []).join(' ')}`);
const enlaceDatasheet = t => `https://www.google.com/search?q=${encodeURIComponent(`${t} datasheet pdf`)}`;

// Resistencias: sus colores. Lo que tiene hoja de datos: la ficha técnica.
function seccionTecnica(c) {
  if (c.category === 'Resistencias') {
    const ohm = R.ohmDeNombre(c.name);
    if (!ohm) return '';
    const nb = esPrecision(c) ? 5 : 4;
    const b = R.bandasDeValor(ohm, nb);
    if (!b) return '';
    return `<h3>Código de colores</h3>
      <a class="tarjeta colores-comp" href="#calculadora" data-action="calc-desde" data-ohm="${ohm}" data-nb="${nb}">
        ${R.dibujo(b.sel, nb)}
        <div class="peq">${b.sel.map(i => R.COLORES[i].n).join(' · ')}</div>
        <div class="peq suave">${nb} bandas${nb === 5 ? ' (precisión)' : ''} · toca para abrir la calculadora</div></a>`;
  }
  if (!CATS_FICHA.includes(c.category)) return '';
  return `<h3>Ficha técnica</h3><div id="ficha">${S.fichaRevisada.has(c.id) || S.fichas[c.id] ? htmlFicha(c) : '<p class="suave peq">Cargando…</p>'}</div>`;
}

async function cargarFicha(c) {
  if (c.category === 'Resistencias' || !CATS_FICHA.includes(c.category) || S.fichas[c.id]) return;
  try {
    const f = await store.ficha(c.id);
    if (f) S.fichas[c.id] = f;
  } catch (e) { console.warn('ficha', e); }
  S.fichaRevisada.add(c.id);
  const cont = $('#ficha');
  if (cont && ruta().arg === c.id) cont.innerHTML = htmlFicha(c);
}

function htmlFicha(c) {
  const f = S.fichas[c.id], d = f?.data;
  const generando = S.generandoFicha.has(c.id);
  const buscar = enlaceDatasheet(d?.buscar || c.name);
  if (!d) return `<div class="tarjeta">
      <p style="margin-top:0">Pines, voltajes, para qué sirve y qué cuidar. La IA lo resume del datasheet una sola vez y queda guardado para todos.</p>
      <p class="error" id="ficha-error"></p>
      <div class="botones">
        <button class="btn acento" data-action="generar-ficha" data-id="${c.id}" ${generando ? 'disabled' : ''}>${ico('libro')} ${generando ? 'Armando la ficha… (unos segundos)' : 'Ver ficha técnica'}</button>
        <a class="btn" href="${buscar}" target="_blank" rel="noopener">${ico('externo')} Buscar datasheet (PDF)</a>
      </div></div>`;
  const lista = xs => `<ul class="dudas">${xs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  return `<div class="tarjeta ficha">
      ${d.referencia && d.referencia !== c.name ? `<div class="peq suave">Referencia: <b>${esc(d.referencia)}</b></div>` : ''}
      <p style="margin-top:4px">${esc(d.resumen)}</p>
      ${d.especificaciones?.length ? `<table class="tabla-ficha"><tbody>${d.especificaciones.map(e => `<tr><th>${esc(e.nombre)}</th><td>${esc(e.valor)}</td></tr>`).join('')}</tbody></table>` : ''}
      ${d.pines?.length ? `<h4>Pines</h4><table class="tabla-ficha pines"><thead><tr><th>Pin</th><th>Nombre</th><th>Para qué</th></tr></thead><tbody>${d.pines.map(p => `<tr><td>${esc(p.pin)}</td><td><b>${esc(p.nombre)}</b></td><td>${esc(p.funcion)}</td></tr>`).join('')}</tbody></table>` : ''}
      ${d.uso_tipico?.length ? `<h4>Se usa para</h4>${lista(d.uso_tipico)}` : ''}
      ${d.cuidados?.length ? `<h4>${ico('alerta')} Cuidado con</h4>${lista(d.cuidados)}` : ''}
      <p class="ayuda">${d.confianza === 'baja' ? '<b>Ojo: la IA no está segura de qué referencia exacta es.</b> ' : ''}La armó una IA a partir de lo que sabe del datasheet: antes de conectar algo delicado, confirma en el datasheet oficial.</p>
      <p class="error" id="ficha-error"></p>
      <div class="botones">
        <a class="btn chico" href="${buscar}" target="_blank" rel="noopener">${ico('externo')} Datasheet oficial (PDF)</a>
        <button class="btn chico" data-action="generar-ficha" data-id="${c.id}" ${generando ? 'disabled' : ''}>${generando ? 'Rehaciendo…' : 'Rehacer ficha'}</button>
      </div>
      <p class="peq suave" style="margin-bottom:0">Ficha armada ${hace(f.updated_at)}${f.model ? ` · ${esc(f.model)}` : ''}</p></div>`;
}

async function generarFicha(id) {
  const c = compById(id);
  if (!c || S.generandoFicha.has(id)) return;
  S.generandoFicha.add(id);
  const pintar = () => { const cont = $('#ficha'); if (cont && ruta().arg === id) cont.innerHTML = htmlFicha(c); };
  pintar();
  try {
    S.fichas[id] = await store.generarFicha(id);
    S.generandoFicha.delete(id);
    pintar();
  } catch (e) {
    S.generandoFicha.delete(id);
    pintar();
    const err = $('#ficha-error');
    if (err && ruta().arg === id) err.textContent = e.message; else toast(e.message, 'error');
  }
}

// ------------------------------------------------------------ vista: cajas
// Foto de la caja en pequeño, o el ícono si no tiene.
const iconoCaja = b => `<span class="ico-ubic">${b?.photo_url ? `<img src="${esc(b.photo_url)}" alt="">` : ico('caja')}</span>`;

function vistaCajas(v) {
  const sinCaja = S.components.filter(c => !c.box);
  v.innerHTML = `
    <div class="fila entre"><h2>Cajas</h2><button class="btn chico acento" data-action="nueva-caja">${ico('mas')} Nueva caja</button></div>
    ${S.boxes.length ? `<div class="rejilla">${S.boxes.map(b => {
      const comps = S.components.filter(c => c.box === b.number);
      return `<button class="tarjeta caja-card" data-go="caja/${b.number}">
        ${b.photo_url ? `<img class="caja-foto" src="${esc(b.photo_url)}" alt="Foto de la caja ${b.number}" loading="lazy">` : ''}
        <span class="num">${b.number}</span>
        <span class="desc">${esc(b.description) || '<i>Sin descripción</i>'}</span>
        <span class="peq">${comps.length} componente${comps.length === 1 ? '' : 's'}${b.reviewed_at ? ` · revisada ${hace(b.reviewed_at)}` : ''}</span></button>`;
    }).join('')}</div>` : `<div class="tarjeta vacio"><div class="grande">${ico('caja')}</div><p>No hay cajas todavía.</p><p class="suave">Numeren físicamente las cajas (marcador o etiqueta) y créenlas aquí. También se crean solas al registrar un componente con un número de caja nuevo.</p></div>`}
    ${sinCaja.length ? `<h3>Sin caja asignada (${sinCaja.length})</h3><div class="lista">${sinCaja.map(tarjetaComp).join('')}</div>` : ''}`;
}

function vistaCaja(v, arg) {
  const n = +arg;
  const b = cajaPorNum(n);
  const comps = S.components.filter(c => c.box === n).sort((a, z) => a.name.localeCompare(z.name, 'es', { numeric: true }));
  v.innerHTML = `
    <a class="volver" href="#cajas">${ico('atras')} Todas las cajas</a>
    <div class="ubicacion"><span class="ico-ubic">${ico('caja')}</span><div class="crece"><div class="num">Caja ${n}</div>
      <div class="peq">${esc(b?.description || '')}</div></div></div>
    ${b ? `<div class="foto-grande de-caja" data-action="${b.photo_url ? 'ver-foto' : 'cambiar-foto'}" data-fuente="camara" data-n="${n}">
      ${b.photo_url ? `<img src="${esc(b.photo_url)}" alt="Foto de la caja ${n}">` : `<div class="agregar-foto"><span class="ico-grande">${ico('camara')}</span>Toca para tomarle una foto a la caja</div>`}
    </div>
    ${botonesFoto(b.photo_url)}` : ''}
    ${b ? `<div class="botones"><button class="btn chico" data-action="editar-caja" data-n="${n}">${ico('editar')} Editar caja</button>
      <button class="btn chico" data-action="nuevo" data-caja="${n}">${ico('mas')} Agregar a esta caja</button></div>
      ${comps.length ? `<div class="tarjeta fila revisar-caja"><span class="ico-caja">${ico('check')}</span><div class="crece peq"><b>Revisar esta caja</b>
        <div class="suave">${b.reviewed_at ? `Última revisión ${hace(b.reviewed_at)} (${esc(b.reviewed_by || '—')}).` : 'Nunca se ha revisado.'} Cuenten lo que hay, uno por uno.</div></div>
        <button class="btn chico acento" data-action="revisar-caja" data-n="${n}">Empezar</button></div>` : ''}` : '<p class="suave">Esta caja no existe.</p>'}
    <h3>Contenido (${comps.length})</h3>
    <div class="lista">${comps.map(tarjetaComp).join('') || '<p class="suave">La caja está vacía.</p>'}</div>`;
  if (b) conectarBotonesFoto(`caja-${n}`, async url => {
    const vieja = b.photo_url;
    await store.update('boxes', n, { photo_url: url });
    if (vieja) store.removePhoto(vieja).catch(() => {});
    await registrar('caja', null, `${vieja ? 'cambió' : 'agregó'} la foto de la caja ${n}`);
  });
}

// ------------------------------------------------------------ vista: proyectos con IA
// Cruza la lista de la IA con el inventario de este momento.
// La IA a veces cita el número interno del componente ("ref 74"), que aquí no sirve.
const sinRef = s => String(s ?? '').replace(/\s*\(refs?\.?\s*\d+\)|\s+refs?\.?\s*\d+/gi, '');
function estadoProyecto(p) {
  const r = p.result || {};
  const partes = (r.tengo || []).map(t => {
    const c = compById(t.component_id);
    const hay = c ? disponibles(c) + apartadoPara(p.id, c.id) : 0;
    const apartado = c ? apartadoPara(p.id, c.id) : 0;
    return { ...t, c, hay, apartado, faltan: Math.max(0, t.cantidad - hay) };
  });
  const comprar = [
    ...partes.filter(t => t.faltan).map(t => ({
      nombre: t.c?.name || t.nombre, cantidad: t.faltan, para_que: t.para_que, obligatorio: true, component_id: t.c?.id || null,
      especificacion: !t.c ? 'Ya no está en el inventario.' : `Se necesitan ${t.cantidad} y hay ${t.hay} en la caja.${prestadas(t.c.id) ? ` Hay ${prestadas(t.c.id)} prestadas: si las devuelven, puede que no toque comprar.` : ''}`,
    })),
    ...(r.comprar || []),
  ];
  return { partes, comprar, obligatorios: comprar.filter(x => x.obligatorio), opcionales: comprar.filter(x => !x.obligatorio) };
}
const etiquetaProyecto = e => e.obligatorios.length
  ? `<span class="etq prestado">Falta comprar ${e.obligatorios.length}</span>`
  : '<span class="etq ok">Alcanza</span>';

function vistaProyectos(v) {
  v.innerHTML = `
    <h2>Proyectos con IA</h2>
    <form id="form-proy" class="tarjeta">
      <label for="p-idea" style="margin-top:0">¿Qué quieres hacer?</label>
      <textarea id="p-idea" class="campo" maxlength="4000" rows="5" placeholder="Ej: un carro que siga una línea negra, con dos motores y batería recargable">${esc(localStorage.getItem('inv-idea') || '')}</textarea>
      <p class="error" id="p-error"></p>
      <div class="botones"><button class="btn prim ancho" id="p-enviar">${ico('ia')} Revisar si nos alcanza</button></div>
      <p class="ayuda">Entre más detalles escribas, mejor. A Gemini (Google) se le envía la idea, los componentes y sus observaciones; nunca correos, contraseñas ni a quién le prestaron. La IA se puede equivocar: revisa la lista antes de comprar.</p>
    </form>
    ${S.projects.length ? `<h3>Proyectos revisados</h3><div class="lista">${S.projects.map(p => `<a class="comp" href="#proyecto/${p.id}">
      <span class="thumb">${ico('ia')}</span>
      <div class="crece"><div class="nombre">${esc(p.title)}</div><div class="sub">${esc(p.created_by || '')} · ${hace(p.updated_at || p.created_at)}</div></div>
      ${etiquetaProyecto(estadoProyecto(p))}</a>`).join('')}</div>` : ''}`;
  const idea = $('#p-idea');
  idea.oninput = () => localStorage.setItem('inv-idea', idea.value);
  pintarAnalizando();
  $('#form-proy').onsubmit = e => {
    e.preventDefault();
    const texto = idea.value.trim();
    if (texto.length < 10) { $('#p-error').textContent = 'Cuenta un poco más sobre el proyecto.'; return; }
    analizar(texto);
  };
}

// Mientras la IA responde, los botones quedan bloqueados aunque la pantalla se refresque.
function pintarAnalizando() {
  for (const b of document.querySelectorAll('#p-enviar, #p-otra')) {
    b.disabled = !!S.analizando;
    if (S.analizando) {
      const seg = Math.round((Date.now() - S.analizando) / 1000);
      b.textContent = `La IA está revisando… ${seg} s${seg < 40 ? ' (suele tardar 15 a 40 s)' : ' (ya casi)'}`;
    }
  }
}

async function analizar(texto, id = null) {
  if (S.analizando) return;
  S.analizando = Date.now();
  if ($('#p-error')) $('#p-error').textContent = '';
  pintarAnalizando();
  const reloj = setInterval(pintarAnalizando, 1000);
  try {
    const p = await store.analizarProyecto(texto, id);
    S.projects = [p, ...S.projects.filter(x => x.id !== p.id)];
    if (!id) localStorage.removeItem('inv-idea');
    S.analizando = null;
    if (location.hash === `#proyecto/${p.id}`) render(); else location.hash = `proyecto/${p.id}`;
    toast('La IA terminó de revisar');
  } catch (ex) {
    S.analizando = null;
    render();
    const err = $('#p-error');
    if (err) err.textContent = ex.message; else toast(ex.message, 'error');
  } finally { clearInterval(reloj); }
}

function vistaProyecto(v, id) {
  const p = S.projects.find(x => x.id === id);
  if (!p) { v.innerHTML = `<a class="volver" href="#proyectos">${ico('atras')} Proyectos</a><p class="suave">Este proyecto ya no existe.</p>`; return; }
  const e = estadoProyecto(p);
  const compra = x => `<div class="tarjeta compra"><div class="fila entre"><b>${esc(x.nombre)}</b><span class="qty">× ${x.cantidad}</span></div>
    <div class="peq suave">${esc(sinRef(x.para_que))}</div>${x.especificacion ? `<div class="peq">${esc(sinRef(x.especificacion))}</div>` : ''}</div>`;
  v.innerHTML = `
    <a class="volver" href="#proyectos">${ico('atras')} Proyectos</a>
    <h2>${esc(p.title)}</h2>
    <div class="aviso ${e.obligatorios.length ? 'amarillo' : 'verde'}" style="margin-top:0">${ico(e.obligatorios.length ? 'carrito' : 'check')}
      <b>${e.obligatorios.length ? `Todavía no alcanza: falta comprar ${e.obligatorios.length === 1 ? '1 cosa' : `${e.obligatorios.length} cosas`}.` : 'Alcanza con lo que tienen.'}</b>${e.opcionales.length ? ` Hay ${e.opcionales.length} ${e.opcionales.length === 1 ? 'compra opcional' : 'compras opcionales'}.` : ''}</div>
    <p style="white-space:pre-wrap">${esc(sinRef(p.result?.resumen))}</p>

    ${e.obligatorios.length ? `<h3>Falta comprar (${e.obligatorios.length})</h3><div class="lista">${e.obligatorios.map(compra).join('')}</div>` : ''}
    ${e.opcionales.length ? `<h3>Opcional (${e.opcionales.length})</h3><div class="lista">${e.opcionales.map(compra).join('')}</div>` : ''}
    ${e.comprar.length ? `<div class="botones"><button class="btn acento" data-action="proyecto-a-lista" data-id="${p.id}">${ico('carrito')} Pasar a la lista de compras</button>
      <button class="btn" data-action="compartir-compras" data-id="${p.id}">${ico('compartir')} Compartir</button></div>` : ''}

    <h3>Lo que ya tienen (${e.partes.filter(t => t.hay).length})</h3>
    ${botonesApartarProyecto(p, e)}
    <div class="lista">${e.partes.filter(t => t.hay).map(t => `<a class="comp" href="#comp/${t.component_id}">
      <span class="thumb">${t.c.photo_url ? `<img src="${esc(t.c.photo_url)}" alt="" loading="lazy">` : `<span class="sigla">${SIGLA_CAT[t.c.category] || '··'}</span>`}</span>
      <div class="crece"><div class="nombre">${esc(t.c.name)}</div><div class="sub">${esc(sinRef(t.para_que))}</div>${t.nota ? `<div class="sub nota-ia">${esc(sinRef(t.nota))}</div>` : ''}</div>
      <div class="lado"><span class="caja-pill ${t.c.box ? '' : 'sin'}">${nombreCaja(t.c.box)}</span><span class="qty">${t.faltan ? `necesita ${t.cantidad}, hay ${t.hay}` : `usa ${t.cantidad} de ${t.hay}`}</span>${t.apartado ? `<span class="etq ext">${t.apartado} apartado${t.apartado > 1 ? 's' : ''}</span>` : ''}</div></a>`).join('') || '<p class="suave">Nada del inventario sirve para este proyecto.</p>'}</div>

    ${p.result?.dudas?.length ? `<h3>La IA pregunta</h3><div class="tarjeta"><ul class="dudas">${p.result.dudas.map(d => `<li>${esc(sinRef(d))}</li>`).join('')}</ul></div>` : ''}

    <h3>Tu idea</h3>
    <textarea id="p-idea2" class="campo" maxlength="4000" rows="5">${esc(p.description)}</textarea>
    <p class="error" id="p-error"></p>
    <div class="botones">
      <button class="btn acento" id="p-otra">${ico('ia')} Volver a revisar</button>
      <button class="btn peligro" data-action="borrar-proyecto" data-id="${p.id}">${ico('basura')} Eliminar</button>
    </div>
    <p class="ayuda">Responde las preguntas o cambia la idea aquí y toca «Volver a revisar». Las cantidades se comparan con lo que hay ahora en las cajas. La IA se puede equivocar: revisa la lista antes de comprar.</p>
    ${/lite/.test(p.model || '') ? '<p class="ayuda">Los modelos principales de Gemini estaban ocupados y respondió uno más sencillo. Más tarde puedes volver a revisar para una lista mejor.</p>' : ''}
    <p class="peq suave centro">Revisado ${hace(p.updated_at || p.created_at)} · ${esc(p.model || '')}</p>`;
  pintarAnalizando();
  $('#p-otra').onclick = () => {
    const texto = $('#p-idea2').value.trim();
    if (texto.length < 10) { $('#p-error').textContent = 'Cuenta un poco más sobre el proyecto.'; return; }
    analizar(texto, p.id);
  };
}

async function compartirCompras(p) {
  const e = estadoProyecto(p);
  const linea = x => `- ${x.cantidad} × ${x.nombre}${x.especificacion ? ` (${sinRef(x.especificacion)})` : ''}`;
  const text = [`Compras para: ${p.title}`, ...e.obligatorios.map(linea), ...(e.opcionales.length ? ['', 'Opcional:', ...e.opcionales.map(linea)] : [])].join('\n');
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast('Lista copiada'); }
  } catch (ex) { if (ex.name !== 'AbortError') toast('No se pudo compartir la lista.', 'error'); }
}

// ------------------------------------------------------------ vista: lista de compras
// Componentes que se acabaron o bajaron del mínimo y que aún no están en la lista.
function sugerenciasCompra() {
  const enLista = new Set(porComprar().map(x => x.component_id).filter(Boolean));
  return S.components.filter(c => bajoMinimo(c) && !enLista.has(c.id))
    .sort((a, b) => a.quantity - b.quantity || a.name.localeCompare(b.name, 'es'));
}
// Cuántos pedir para volver a tener el mínimo (o 1 si no tiene mínimo).
const faltaParaMinimo = c => Math.max(1, (c.min_quantity ?? 0) - c.quantity);

function vistaCompras(v) {
  const pend = porComprar();
  const sug = sugerenciasCompra();
  v.innerHTML = `
    <a class="volver" href="#inventario">${ico('atras')} Volver</a>
    <div class="fila entre"><h2>Lista de compras</h2><button class="btn chico acento" data-action="agregar-compra">${ico('mas')} Agregar</button></div>
    <div class="lista">${pend.map(x => {
      const c = compById(x.component_id);
      return `<div class="tarjeta compra">
        <div class="fila entre"><b>${c ? `<a href="#comp/${c.id}">${esc(x.name)}</a>` : esc(x.name)}</b><span class="qty">× ${x.quantity}</span></div>
        ${x.notes ? `<div class="peq">${esc(x.notes)}</div>` : ''}
        <div class="peq suave">${c ? `Hay ${c.quantity} en la ${nombreCaja(c.box).toLowerCase()} · ` : ''}lo anotó ${esc(x.added_by || '—')} ${hace(x.created_at)}</div>
        <div class="botones" style="margin-top:6px">
          <button class="btn chico prim" data-action="comprado" data-id="${x.id}">${ico('check')} Ya lo compré</button>
          <button class="btn chico" data-action="editar-compra" data-id="${x.id}">${ico('editar')}</button>
          <button class="btn chico peligro" data-action="quitar-compra" data-id="${x.id}" aria-label="Quitar de la lista">${ico('basura')}</button>
        </div></div>`;
    }).join('') || `<div class="tarjeta vacio"><div class="grande">${ico('carrito')}</div><p class="suave">No hay nada pendiente por comprar.</p></div>`}</div>
    ${pend.length ? `<div class="botones"><button class="btn" data-action="compartir-lista">${ico('compartir')} Compartir la lista</button></div>` : ''}

    ${sug.length ? `<h3>Se están acabando (${sug.length})</h3>
      <div class="lista">${sug.map(c => `<div class="tarjeta fila">
        <div class="crece"><a href="#comp/${c.id}"><b>${esc(c.name)}</b></a>
          <div class="peq suave">${c.quantity === 0 ? 'Se acabó' : `Quedan ${c.quantity}, el mínimo es ${c.min_quantity}`} · ${nombreCaja(c.box)}</div></div>
        <button class="btn chico" data-action="sugerencia-compra" data-id="${c.id}">${ico('mas')} A la lista</button></div>`).join('')}</div>` : ''}
    <p class="ayuda">Aquí salen solos los que se acaban. Para que avise antes, edita el componente y llena «Avisar cuando queden menos de». Si algo no se va a volver a comprar, ponle 0.</p>

    ${seccionGastos()}`;
}

// ------------------------------------------------------------ gastos del mes
const mesDe = iso => new Date(iso).toLocaleDateString('en-CA').slice(0, 7);
const nombreMes = m => { const [y, n] = m.split('-').map(Number); return new Date(y, n - 1, 1).toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }); };
const precioDe = t => { const d = String(t ?? '').replace(/\D/g, ''); return d ? Number(d) : null; };

// Cuentas del mes: cuánto puso cada uno y quién le debe a quién para quedar parejos.
function cuentasMes(mes) {
  const compras = S.shopping.filter(x => x.bought_at && mesDe(x.bought_at) === mes).sort((a, b) => b.bought_at.localeCompare(a.bought_at));
  const nombres = S.members.map(m => m.name);
  const conPrecio = compras.filter(x => x.price != null && nombres.includes(x.paid_by));
  const total = conPrecio.reduce((s, x) => s + Number(x.price), 0);
  const cuota = nombres.length ? total / nombres.length : 0;
  const personas = nombres.map(n => {
    const puso = conPrecio.filter(x => x.paid_by === n).reduce((s, x) => s + Number(x.price), 0);
    return { n, puso, saldo: puso - cuota };
  });
  // Los que pusieron menos le pagan a los que pusieron más (con el menor número de pagos).
  const deben = personas.filter(x => x.saldo < -0.5).map(x => ({ n: x.n, v: -x.saldo })).sort((a, b) => b.v - a.v);
  const reciben = personas.filter(x => x.saldo > 0.5).map(x => ({ n: x.n, v: x.saldo })).sort((a, b) => b.v - a.v);
  const pagos = [];
  for (let i = 0, j = 0; i < deben.length && j < reciben.length;) {
    const v = Math.min(deben[i].v, reciben[j].v);
    if (Math.round(v) > 0) pagos.push({ de: deben[i].n, a: reciben[j].n, v: Math.round(v) });
    deben[i].v -= v; reciben[j].v -= v;
    if (deben[i].v < 0.5) i++;
    if (reciben[j].v < 0.5) j++;
  }
  return { compras, total, cuota, personas, pagos, sinPrecio: compras.filter(x => x.price == null).length };
}

function seccionGastos() {
  const hechas = S.shopping.filter(x => x.bought_at);
  if (!hechas.length) return '';
  const meses = [...new Set([mesDe(ahora()), ...hechas.map(x => mesDe(x.bought_at))])].sort().reverse();
  if (!meses.includes(S.gastosMes)) S.gastosMes = meses[0];
  const k = cuentasMes(S.gastosMes);
  const max = Math.max(1, ...k.personas.map(x => x.puso));
  return `<h3>Gastos</h3>
    ${meses.length > 1 ? `<select class="campo" data-cambio="gastos-mes" style="margin-bottom:8px">${meses.map(m => `<option value="${m}" ${m === S.gastosMes ? 'selected' : ''}>${nombreMes(m)}</option>`).join('')}</select>` : ''}
    <div class="tarjeta gastos">
      <div class="fila entre"><span>Total de ${nombreMes(S.gastosMes)}</span><b class="total">${pesos(k.total)}</b></div>
      ${k.total ? `${k.personas.map(x => `<div class="persona"><div class="fila entre peq"><span>${esc(x.n)}</span><span>${pesos(x.puso)}</span></div>
        <div class="barra-gasto"><span style="width:${(x.puso / max * 100).toFixed(1)}%"></span></div></div>`).join('')}
      <div class="cuentas">${k.pagos.length
        ? `Para quedar parejos (${pesos(k.cuota)} cada uno):<br>${k.pagos.map(x => `<b>${esc(x.de)}</b> le debe <b>${pesos(x.v)}</b> a <b>${esc(x.a)}</b>`).join('<br>')}`
        : `${ico('check')} Están parejos: cada uno puso ${pesos(k.cuota)}.`}</div>
      <div class="botones" style="margin-top:8px"><button class="btn chico" data-action="compartir-gastos">${ico('compartir')} Compartir las cuentas</button></div>`
      : '<p class="suave peq" style="margin:6px 0 0">Todavía no hay precios este mes. Al marcar «Ya lo compré» se pregunta cuánto costó y quién pagó.</p>'}
    </div>
    ${k.compras.length ? `<div class="lista" style="margin-top:8px">${k.compras.map(x => `<div class="tarjeta peq comprado">
      <div class="crece"><div>${x.quantity} × ${esc(x.name)}</div>
        <div class="suave">${x.price != null ? `${pesos(x.price)} · pagó ${esc(x.paid_by || '—')}` : 'sin precio'}${x.store ? ` · ${esc(x.store)}` : ''} · ${hace(x.bought_at)}</div></div>
      <button class="btn chico" data-action="precio-compra" data-id="${x.id}" aria-label="Editar precio">${x.price != null ? ico('editar') : '$'}</button></div>`).join('')}</div>` : ''}
    ${k.sinPrecio ? `<p class="ayuda">${k.sinPrecio === 1 ? 'Una compra no tiene' : `${k.sinPrecio} compras no tienen`} precio: no cuenta${k.sinPrecio === 1 ? '' : 'n'} en las cuentas. Si algo no era para el grupo, déjalo sin precio.</p>` : ''}`;
}

function textoGastos() {
  const k = cuentasMes(S.gastosMes);
  return [`Gastos del inventario — ${nombreMes(S.gastosMes)}`, `Total: ${pesos(k.total)} (${pesos(k.cuota)} cada uno)`, '',
    ...k.personas.map(x => `${x.n} puso ${pesos(x.puso)}`), '',
    ...(k.pagos.length ? k.pagos.map(x => `${x.de} le debe ${pesos(x.v)} a ${x.a}`) : ['Estamos parejos.'])].join('\n');
}

const tiendas = () => [...new Set(S.shopping.map(x => x.store).filter(Boolean))].slice(0, 20);

function formCompra(x = null, preset = {}) {
  const raiz = abrirHoja(`
    <h2>${x ? 'Editar' : 'Agregar a la lista de compras'}</h2>
    <form id="f-compra">
      <label for="co-nombre">¿Qué hay que comprar?</label>
      <input id="co-nombre" class="campo" required maxlength="120" autocomplete="off" placeholder="Ej: pilas AA, servo MG996R" value="${esc(x?.name ?? preset.nombre ?? '')}">
      <div class="ayuda" id="co-ya"></div>
      <label for="co-n">Cantidad</label>
      <input id="co-n" class="campo" type="number" inputmode="numeric" min="1" value="${x?.quantity ?? preset.cantidad ?? 1}">
      <label for="co-notas">Detalles <span class="suave">(opcional)</span></label>
      <input id="co-notas" class="campo" maxlength="300" placeholder="Ej: de 5 V, la de la tienda de la 19" value="${esc(x?.notes ?? preset.notas ?? '')}">
      <p class="error" id="co-error"></p>
      <div class="botones"><button type="button" class="btn" data-action="cerrar">Cancelar</button><button class="btn prim">Guardar</button></div>
    </form>`);
  const nombre = $('#co-nombre', raiz);
  let vinculado = x?.component_id ?? preset.component_id ?? null;
  const pintar = () => {
    if (!x && !preset.component_id) vinculado = parecidos(nombre.value, S.components).find(p => p.exacto)?.comp.id || null;
    const c = compById(vinculado);
    $('#co-ya', raiz).textContent = c ? `Es «${c.name}»: hay ${c.quantity} en la ${nombreCaja(c.box).toLowerCase()}. Al comprarlo se puede sumar ahí.` : '';
  };
  nombre.oninput = pintar;
  pintar();
  if (!x) setTimeout(() => nombre.focus(), 50);
  $('#f-compra', raiz).onsubmit = async e => {
    e.preventDefault();
    const name = nombre.value.trim().replace(/\s+/g, ' ');
    const quantity = Math.max(1, parseInt($('#co-n', raiz).value, 10) || 1);
    const notes = $('#co-notas', raiz).value.trim();
    if (!name) { $('#co-error', raiz).textContent = 'Escribe qué hay que comprar.'; return; }
    try {
      if (x) await store.update('shopping', x.id, { name, quantity, notes, component_id: vinculado });
      else await agregarCompra({ name, quantity, notes, component_id: vinculado });
      cerrarHoja();
    } catch (ex) { $('#co-error', raiz).textContent = ex.message; }
  };
}

async function agregarCompra(item, avisar = true) {
  const fila = await store.insert('shopping', { id: uuid(), added_by: S.me.name, bought_by: null, bought_at: null, ...item });
  if (avisar) {
    await registrar('compra', { id: item.component_id, name: item.name }, `anotó en la lista de compras: ${item.quantity} × ${item.name}`);
    toast('Agregado a la lista de compras');
  }
  return fila;
}

// Marca como comprado (o corrige el precio de algo ya comprado).
function marcarComprado(x, soloPrecio = false) {
  const c = soloPrecio ? null : compById(x.component_id);
  const raiz = abrirHoja(`
    <h2>${soloPrecio ? 'Precio de la compra' : 'Ya lo compré'}</h2>
    <p style="margin-top:-6px">${x.quantity} × <b>${esc(x.name)}</b></p>
    <form id="f-cpr">
      <div class="dos">
        <div><label for="cp-precio">¿Cuánto costó todo?</label><input id="cp-precio" class="campo" inputmode="numeric" autocomplete="off" placeholder="Ej: 12.000" value="${x.price != null ? Number(x.price).toLocaleString('es-CO') : ''}"></div>
        <div><label for="cp-quien">¿Quién pagó?</label><select id="cp-quien" class="campo">${S.members.map(m => `<option ${(x.paid_by || S.me.name) === m.name ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
      </div>
      <label for="cp-tienda">¿Dónde? <span class="suave">(opcional)</span></label>
      <input id="cp-tienda" class="campo" maxlength="80" list="cp-tiendas" autocomplete="off" placeholder="Ej: la tienda de la 19, MercadoLibre" value="${esc(x.store || '')}">
      <datalist id="cp-tiendas">${tiendas().map(t => `<option value="${esc(t)}">`).join('')}</datalist>
      ${c ? `<label class="marca"><input type="checkbox" id="cp-sumar" checked> <span>Ya lo guardé en la ${nombreCaja(c.box).toLowerCase()}: sumar ${x.quantity} a los ${c.quantity} que hay</span></label>` : ''}
      <p class="ayuda">El precio es opcional; con él se arman las cuentas del mes (quién ha puesto cuánto). Si no era para el grupo, déjalo vacío.</p>
      <p class="error" id="cp-error"></p>
      <div class="botones"><button type="button" class="btn" data-action="cerrar">Cancelar</button><button class="btn prim">${ico('check')} ${soloPrecio ? 'Guardar' : 'Listo'}</button></div>
    </form>`);
  const precio = $('#cp-precio', raiz);
  precio.oninput = () => { const n = precioDe(precio.value); precio.value = n != null ? n.toLocaleString('es-CO') : ''; };
  if (!soloPrecio) setTimeout(() => precio.focus(), 50);
  $('#f-cpr', raiz).onsubmit = async e => {
    e.preventDefault();
    const price = precioDe(precio.value);
    const datos = { price, paid_by: price != null ? $('#cp-quien', raiz).value : null, store: $('#cp-tienda', raiz).value.trim() || null };
    const sumar = $('#cp-sumar', raiz)?.checked;
    const cuanto = price != null ? ` por ${pesos(price)}${datos.paid_by !== S.me.name ? ` (pagó ${datos.paid_by})` : ''}` : '';
    try {
      if (soloPrecio) {
        await store.update('shopping', x.id, datos);
        await registrar('compra', { id: x.component_id, name: x.name }, `anotó el precio de ${x.quantity} × ${x.name}: ${price != null ? pesos(price) : 'sin precio'}`);
      } else {
        await store.update('shopping', x.id, { ...datos, bought_by: S.me.name, bought_at: ahora() });
        if (sumar) {
          const { quantity: q } = await store.ajustarCantidad(c.id, x.quantity, S.me.name);
          await anotar('sumo', c, `compró ${x.quantity} × ${c.name}${cuanto} (ahora hay ${q}) — caja ${c.box ?? '—'}`);
        } else await registrar('compra', { id: x.component_id, name: x.name }, `compró ${x.quantity} × ${x.name}${cuanto}`);
      }
      cerrarHoja();
      toast(soloPrecio ? 'Precio guardado' : 'Listo, marcado como comprado');
    } catch (ex) { $('#cp-error', raiz).textContent = ex.message; }
  };
}

async function compartirTexto(text) {
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast('Copiado'); }
  } catch (ex) { if (ex.name !== 'AbortError') toast('No se pudo compartir.', 'error'); }
}

async function proyectoALista(p) {
  const e = estadoProyecto(p);
  const ya = new Set(porComprar().map(x => normalizeKey(x.name)));
  const nuevos = xs => xs.filter(x => !ya.has(normalizeKey(x.nombre)));
  const obl = nuevos(e.obligatorios), opc = nuevos(e.opcionales);
  if (!obl.length && !opc.length) { toast('Todo eso ya está en la lista de compras.'); return; }
  const opciones = [];
  if (obl.length) opciones.push({ valor: 'obl', texto: `Lo que falta (${obl.length})`, clase: 'prim' });
  if (opc.length) opciones.push({ valor: 'todo', texto: `Todo, también lo opcional (${obl.length + opc.length})` });
  const r = await preguntar('¿Qué paso a la lista?', `Se agregan a la lista de compras del grupo, con la nota «${esc(p.title)}».`, opciones);
  if (!r) return;
  const items = r === 'todo' ? [...obl, ...opc] : obl;
  await intentar(async () => {
    for (const x of items) {
      const notas = [p.title, x.especificacion && !x.component_id ? sinRef(x.especificacion) : ''].filter(Boolean).join(' — ').slice(0, 300);
      await agregarCompra({ name: x.nombre.slice(0, 120), quantity: x.cantidad, notes: notas, component_id: x.component_id || null }, false);
    }
    await registrar('compra', null, `pasó ${items.length} cosa${items.length === 1 ? '' : 's'} del proyecto «${p.title}» a la lista de compras`);
    toast('Agregado a la lista de compras');
    location.hash = 'compras';
  });
}

// ------------------------------------------------------------ vista: calculadoras
const CALCS = [['res', 'Resistencias'], ['led', 'LED'], ['ohm', 'Ley de Ohm'], ['div', 'Divisor'], ['cap', 'Capacitores'], ['bat', 'Batería']];

function vistaCalculadora(v) {
  v.innerHTML = `
    <a class="volver" href="#inventario">${ico('atras')} Volver</a>
    <h2>Calculadoras</h2>
    <div class="chips calc-tabs">${CALCS.map(([k, t]) => `<button class="chip ${S.calcTab === k ? 'activo' : ''}" data-action="calc-tab" data-t="${k}">${t}</button>`).join('')}</div>
    <div class="calc-panel" id="calc-panel"></div>`;
  const fn = { res: calcResistencias, led: calcLed, ohm: calcOhm, div: calcDivisor, cap: calcCap, bat: calcBateria }[S.calcTab] || calcResistencias;
  fn($('#calc-panel'));
}

// Campo de una calculadora: lo escrito se guarda en S.cv para que no se borre al refrescar.
const cIn = (id, label, ph, extra = '') => `<div><label for="${id}">${label}</label><input id="${id}" class="campo" inputmode="decimal" autocomplete="off" placeholder="${ph}" value="${esc(S.cv[id] ?? '')}" ${extra}></div>`;
const cChips = (k, items, texto, valor) => `<div class="chips calc-preset">${items.map(x => `<button class="chip" data-action="calc-set" data-k="${k}" data-v="${valor(x)}">${texto(x)}</button>`).join('')}</div>`;
const pct = x => `${(x * 100).toLocaleString('es-CO', { maximumFractionDigits: 1 })} %`;

// ¿Hay resistencias de ese valor en el inventario?
function tienenResistencia(ohm, el) {
  const tienen = S.components.filter(c => c.category === 'Resistencias' && Math.abs((R.ohmDeNombre(c.name) || -1) - ohm) < ohm * 1e-6);
  el.innerHTML = `<h3>¿La tienen?</h3>${tienen.length
    ? `<div class="lista">${tienen.map(tarjetaComp).join('')}</div>`
    : `<p class="suave">No hay resistencias de ${R.formatoOhm(ohm)} registradas.</p>
       <button class="btn chico" data-action="agregar-compra" data-nombre="Resistencia ${R.formatoOhm(ohm)}">${ico('carrito')} Anotar en la lista de compras</button>`}`;
}

function calcResistencias(p) {
  p.innerHTML = `
    <div class="segmento">${[3, 4, 5, 6].map(n => `<button class="${S.calc.nb === n ? 'activo' : ''}" data-action="calc-nb" data-nb="${n}">${n} bandas</button>`).join('')}</div>
    <div class="tarjeta centro calc-res" id="calc-res"></div>
    <div id="calc-bandas"></div>
    <h3>Al revés: ¿qué colores tiene?</h3>
    <input id="calc-valor" class="campo" placeholder="Escribe el valor. Ej: 4k7, 220, 1M, 2,2k" autocomplete="off" inputmode="text">
    <p class="ayuda" id="calc-aviso"></p>
    <div id="calc-tienen"></div>`;
  $('#calc-valor').oninput = e => {
    const ohm = R.ohmDeTexto(e.target.value);
    const aviso = $('#calc-aviso');
    if (!e.target.value.trim()) { aviso.textContent = ''; return; }
    if (!ohm) { aviso.textContent = 'No entendí ese valor. Prueba así: 470, 4k7, 4,7k o 1M.'; return; }
    const b = R.bandasDeValor(ohm, S.calc.nb, R.valorDeBandas(S.calc.sel, S.calc.nb).tol);
    if (!b) { aviso.textContent = 'Ese valor no se puede marcar con colores.'; return; }
    S.calc.sel = b.sel;
    aviso.textContent = b.exacto ? '' : `Con ${S.calc.nb} bandas no sale exacto ${R.formatoOhm(ohm)}: lo más cercano es ${R.formatoOhm(b.ohm)}.${S.calc.nb < 5 ? ' Prueba con 5 bandas.' : ''}`;
    pintarCalc();
  };
  pintarCalc();
}

function pintarCalc() {
  const { nb, sel } = S.calc;
  const pp = R.papeles(nb);
  const { ohm, tol, tc } = R.valorDeBandas(sel, nb);
  $('#calc-res').innerHTML = `${R.dibujo(sel, nb)}
    <div class="valor-res">${R.formatoOhm(ohm)} <span>±${String(tol).replace('.', ',')} %</span></div>
    <div class="peq suave">Entre ${R.formatoOhm(ohm * (1 - tol / 100))} y ${R.formatoOhm(ohm * (1 + tol / 100))}${tc != null ? ` · ${tc} ppm/°C` : ''}</div>`;
  $('#calc-bandas').innerHTML = pp.map((p, k) => {
    const ops = R.opciones(p.tipo, k === 0);
    const actual = R.COLORES[sel[k]];
    return `<div class="banda"><div class="peq"><b>${p.nombre}</b> <span class="suave">(${p.que})</span>: ${actual ? esc(actual.n) : '—'}</div>
      <div class="colores">${ops.map(o => `<button class="color ${o.i === sel[k] ? 'activo' : ''}" style="--c:${o.hex}" data-action="calc-color" data-b="${k}" data-c="${o.i}" title="${o.n}" aria-label="${o.n}"></button>`).join('')}</div></div>`;
  }).join('');
  tienenResistencia(ohm, $('#calc-tienen'));
}

// Al cambiar el número de bandas se conserva el valor.
function calcCambiarBandas(nb) {
  const { ohm, tol } = R.valorDeBandas(S.calc.sel, S.calc.nb);
  const b = R.bandasDeValor(ohm, nb, S.calc.nb >= 4 && nb >= 4 ? tol : null);
  S.calc = { nb, sel: b?.sel || R.bandasDeValor(1000, nb).sel };
  render();
}

function calcLed(p) {
  S.cv.led_vs ??= '5'; S.cv.led_vf ??= '2'; S.cv.led_ma ??= '20'; S.cv.led_n ??= '1';
  p.innerHTML = `
    <p class="ayuda" style="margin-top:0">¿Qué resistencia ponerle a un LED para que no se queme? Toca el color o escribe el voltaje de su hoja de datos.</p>
    ${cChips('led_vf', C.LEDS, l => `<span class="punto" style="--c:${l.c}"></span>${l.n}`, l => l.vf)}
    <div class="dos">
      ${cIn('led_vs', 'Voltaje de la fuente (V)', 'Ej: 5')}
      ${cIn('led_vf', 'Voltaje del LED (V)', 'Ej: 2')}
      ${cIn('led_ma', 'Corriente (mA)', 'Ej: 20')}
      ${cIn('led_n', 'LED en serie', '1', 'inputmode="numeric"')}
    </div>
    <div class="tarjeta centro calc-res" id="led-res"></div>
    <p class="ayuda">20 mA es lo normal; los LED de alto brillo se ven bien con 5 a 10 mA. En un pin del ESP32 no pases de 12 mA.</p>
    <div id="calc-tienen"></div>`;
  const calcular = () => {
    const out = $('#led-res', p), tien = $('#calc-tienen', p);
    const r = C.led(C.num(S.cv.led_vs), C.num(S.cv.led_vf), C.num(S.cv.led_ma), Math.max(1, Math.round(C.num(S.cv.led_n) || 1)));
    tien.innerHTML = '';
    if (!r) { out.innerHTML = '<p class="suave" style="margin:0">Llena los tres datos de arriba.</p>'; return; }
    if (r.error) { out.innerHTML = `<p class="error" style="margin:0">${esc(r.error)}</p>`; return; }
    const b = R.bandasDeValor(r.rc, 4);
    out.innerHTML = `${b ? R.dibujo(b.sel, 4) : ''}<div class="peq suave">Pon una resistencia de</div>
      <div class="valor-res">${C.ohmios(r.rc)}</div>
      ${Math.abs(r.rc - r.r) > r.r * 0.01 ? `<div class="peq">La cuenta da ${C.ohmios(r.r)}; se usa la comercial que sigue para no pasarse de corriente.</div>` : ''}
      <div class="peq suave">Pasan ${C.amperios(r.ireal)} · la resistencia calienta ${C.vatios(r.p)} → sirve una de ${r.pot}</div>`;
    tienenResistencia(r.rc, tien);
  };
  p.oninput = e => { if (e.target.id) S.cv[e.target.id] = e.target.value; calcular(); };
  calcular();
}

const OHM = [['v', 'Voltaje', 'V', 'Ej: 5'], ['i', 'Corriente', 'mA', 'Ej: 20'], ['r', 'Resistencia', 'Ω', 'Ej: 220 o 4k7'], ['p', 'Potencia', 'W', 'Ej: 0,25']];
function calcOhm(p) {
  S.cv.ohm_orden ??= [];
  p.innerHTML = `
    <p class="ayuda" style="margin-top:0">Escribe <b>dos</b> de los cuatro datos y salen los otros dos. V = I × R y P = V × I.</p>
    <div class="dos">${OHM.map(([k, n, u, ph]) => cIn('ohm_' + k, `${n} (${u})`, ph, k === 'r' ? 'inputmode="text"' : '')).join('')}</div>
    <div class="tarjeta calc-res" id="ohm-res"></div>
    <div class="botones"><button class="btn chico" data-action="calc-limpiar" data-pre="ohm_">Borrar todo</button></div>`;
  const leer = k => {
    const t = S.cv['ohm_' + k];
    if (!String(t ?? '').trim()) return null;
    if (k === 'r') return R.ohmDeTexto(t) || NaN;
    const n = C.num(t);
    return k === 'i' && Number.isFinite(n) ? n / 1000 : n;
  };
  const calcular = () => {
    const d = Object.fromEntries(OHM.map(([k]) => [k, leer(k)]));
    const out = $('#ohm-res', p);
    const malos = OHM.filter(([k]) => Number.isNaN(d[k]) || d[k] === 0);
    if (malos.length) { out.innerHTML = `<p class="error" style="margin:0">No entendí «${esc(malos[0][1].toLowerCase())}». Usa números, ej: 3,3 o 4k7.</p>`; return; }
    const res = C.ohm(d, S.cv.ohm_orden);
    if (!res) { out.innerHTML = '<p class="suave" style="margin:0">Faltan datos: escribe dos.</p>'; return; }
    const llenos = OHM.filter(([k]) => d[k] != null).length;
    const nombre = k => OHM.find(x => x[0] === k)[1].toLowerCase();
    const fmt = { v: C.voltios, i: C.amperios, r: C.ohmios, p: C.vatios };
    out.innerHTML = `<div class="ohm-grid">${OHM.map(([k, n]) => `<div class="${res.usados.includes(k) ? '' : 'calculado'}"><span>${n}</span><b>${fmt[k](res[k])}</b></div>`).join('')}</div>
      ${llenos > 2 ? `<p class="ayuda" style="margin-bottom:0">Escribiste más de dos: se usaron los dos últimos (${nombre(res.usados[0])} y ${nombre(res.usados[1])}).</p>` : ''}
      ${!res.usados.includes('p') ? `<p class="peq suave" style="margin-bottom:0">Si es una resistencia, que sea de ${C.potenciaComercial(res.p)} o más.</p>` : ''}`;
  };
  p.oninput = e => {
    const id = e.target.id;
    if (!id) return;
    S.cv[id] = e.target.value;
    const k = id.slice(4);
    S.cv.ohm_orden = S.cv.ohm_orden.filter(x => x !== k);
    if (e.target.value.trim()) S.cv.ohm_orden.push(k);
    calcular();
  };
  calcular();
}

// Resistencias que tienen libres: { ohm, comps }.
function resistenciasLibres() {
  const m = new Map();
  for (const c of S.components) {
    if (c.category !== 'Resistencias' || !disponibles(c)) continue;
    const o = R.ohmDeNombre(c.name);
    if (!o) continue;
    const k = Number(o.toPrecision(6));
    m.set(k, [...(m.get(k) || []), c]);
  }
  return m;
}

function calcDivisor(p) {
  S.cv.div_modo ??= 'sal'; S.cv.div_vin ??= '5';
  const sal = S.cv.div_modo === 'sal';
  p.innerHTML = `
    <div class="segmento"><button class="${sal ? 'activo' : ''}" data-action="calc-set" data-k="div_modo" data-v="sal">¿Cuánto sale?</button><button class="${sal ? '' : 'activo'}" data-action="calc-set" data-k="div_modo" data-v="buscar">¿Qué resistencias uso?</button></div>
    <div class="divisor-dibujo">Entrada ─ <b>R1</b> ─┬─ <b>Salida</b><br><span class="espacio">Entrada ─ R1 ─</span>└─ <b>R2</b> ─ GND</div>
    <div class="dos">
      ${cIn('div_vin', 'Voltaje de entrada (V)', 'Ej: 5')}
      ${sal ? `${cIn('div_r1', 'R1, la de arriba (Ω)', 'Ej: 10k', 'inputmode="text"')}${cIn('div_r2', 'R2, la de abajo (Ω)', 'Ej: 20k', 'inputmode="text"')}`
        : cIn('div_meta', 'Voltaje que quiero (V)', 'Ej: 3,3')}
    </div>
    <div class="tarjeta calc-res" id="div-res"></div>
    <p class="ayuda">Un divisor sirve para señales (ej: bajar 5 V a 3,3 V para un pin del ESP32 o medir una batería). No sirve para alimentar motores ni módulos: el voltaje se cae apenas consumen.</p>`;
  const calcular = () => {
    const out = $('#div-res', p);
    const vin = C.num(S.cv.div_vin);
    if (!(vin > 0)) { out.innerHTML = '<p class="suave" style="margin:0">Escribe el voltaje de entrada.</p>'; return; }
    if (sal) {
      const r1 = R.ohmDeTexto(S.cv.div_r1 || ''), r2 = R.ohmDeTexto(S.cv.div_r2 || '');
      if (!r1 || !r2) { out.innerHTML = '<p class="suave" style="margin:0">Escribe R1 y R2. Ej: 10k y 20k.</p>'; return; }
      const vo = C.vout(vin, r1, r2), i = vin / (r1 + r2);
      out.innerHTML = `<div class="centro"><div class="peq suave">Salida</div><div class="valor-res">${C.voltios(vo)}</div>
        <div class="peq suave">Por el divisor pasan ${C.amperios(i)} · R1 calienta ${C.vatios(i * i * r1)}, R2 ${C.vatios(i * i * r2)}</div></div>`;
      return;
    }
    const meta = C.num(S.cv.div_meta);
    if (!(meta > 0)) { out.innerHTML = '<p class="suave" style="margin:0">Escribe el voltaje que quieres a la salida.</p>'; return; }
    if (meta >= vin) { out.innerHTML = '<p class="error" style="margin:0">Un divisor solo puede dar menos voltaje que la entrada.</p>'; return; }
    const libres = resistenciasLibres();
    const tienen = C.mejorPar(vin, meta, [...libres.keys()]);
    const e12 = C.mejorPar(vin, meta, C.valoresE12(100, 1e6));
    const dondeEsta = o => { const cs = libres.get(Number(o.toPrecision(6))) || []; return cs.length ? ` <span class="caja-pill">${nombreCaja(cs[0].box)}</span>` : ''; };
    const par = (x, conCaja) => `<div class="par-res"><span>R1 = <b>${C.ohmios(x.r1)}</b>${conCaja ? dondeEsta(x.r1) : ''}</span><span>R2 = <b>${C.ohmios(x.r2)}</b>${conCaja ? dondeEsta(x.r2) : ''}</span></div>
      <div class="peq suave">Da ${C.voltios(x.vo)} (${x.err < 0.0005 ? 'exacto' : `se pasa por ${pct(x.err)}`})</div>`;
    out.innerHTML = `
      <div><b>Con las que tienen</b>${tienen && tienen.err < 0.05 ? par(tienen, true)
        : `<p class="suave peq" style="margin:4px 0 0">${libres.size ? 'Con las que hay libres no sale algo cercano.' : 'No hay resistencias libres registradas.'}</p>`}</div>
      ${e12 ? `<div style="margin-top:10px"><b>Con valores comunes (para comprar)</b>${par(e12, false)}</div>` : ''}`;
  };
  p.oninput = e => { if (e.target.id) S.cv[e.target.id] = e.target.value; calcular(); };
  calcular();
}

function calcCap(p) {
  p.innerHTML = `
    <p class="ayuda" style="margin-top:0">Los capacitores pequeños traen un código de 3 números: los dos primeros son el valor y el tercero cuántos ceros, en picofaradios. Ej: 104 = 10 + 0000 pF = 100 nF.</p>
    <div class="dos">
      ${cIn('cap_cod', 'Código impreso', 'Ej: 104, 473J, 4R7', 'inputmode="text"')}
      ${cIn('cap_val', 'O el valor', 'Ej: 100n, 0,1u, 22p', 'inputmode="text"')}
    </div>
    <div class="tarjeta centro calc-res" id="cap-res"></div>
    <div id="cap-tienen"></div>
    <h3>Letra de tolerancia</h3>
    <div class="tarjeta peq tolerancias">${Object.entries(C.TOLERANCIAS_CAP).map(([l, t]) => `<span><b>${l}</b> ${t}</span>`).join('')}</div>
    <p class="ayuda">Los electrolíticos (los cilindros) traen el valor escrito, ej: 100 µF 25 V. Tienen polaridad: la franja marca el negativo. Nunca los pongas en un voltaje mayor al que dicen.</p>`;
  const calcular = () => {
    const out = $('#cap-res', p), tien = $('#cap-tienen', p);
    tien.innerHTML = '';
    const desdeCodigo = S.cv.cap_ult !== 'cap_val';
    const texto = (desdeCodigo ? S.cv.cap_cod : S.cv.cap_val) || '';
    if (!texto.trim()) { out.innerHTML = '<p class="suave" style="margin:0">Escribe el código o el valor.</p>'; return; }
    const cod = desdeCodigo ? C.capDeCodigo(texto) : null;
    const pf = desdeCodigo ? cod?.pf : C.capDeTexto(texto);
    if (!(pf > 0)) { out.innerHTML = `<p class="error" style="margin:0">${desdeCodigo ? 'No entendí ese código. Ej: 104, 222, 473J, 4R7.' : 'No entendí ese valor. Ej: 100n, 0,1u, 4n7, 22p.'}</p>`; return; }
    const codigo = C.codigoDeCap(pf);
    const otras = pf >= 1e6 ? [] : pf >= 1e3
      ? [`${(pf / 1e6).toLocaleString('es-CO', { maximumSignificantDigits: 3 })} µF`, `${pf.toLocaleString('es-CO', { maximumSignificantDigits: 6 })} pF`]
      : pf >= 100 ? [`${(pf / 1e3).toLocaleString('es-CO', { maximumSignificantDigits: 3 })} nF`] : [];
    out.innerHTML = `<div class="valor-res">${C.formatoCap(pf)}</div>
      ${otras.length ? `<div class="peq suave">= ${otras.join(' = ')}</div>` : ''}
      <div class="peq">Código: <b>${codigo}</b>${cod?.tol ? ` · letra ${cod.tol}: ${C.TOLERANCIAS_CAP[cod.tol]}` : ''}</div>
      ${pf >= 1e6 ? '<div class="peq suave">De 1 µF para arriba casi siempre es electrolítico (con polaridad).</div>' : ''}`;
    const tienen = S.components.filter(c => c.category === 'Capacitores' && Math.abs((C.capDeNombre(c.name) || -1) - pf) < pf * 1e-3);
    tien.innerHTML = `<h3>¿Lo tienen?</h3>${tienen.length ? `<div class="lista">${tienen.map(tarjetaComp).join('')}</div>`
      : `<p class="suave">No hay capacitores de ${C.formatoCap(pf)} registrados${S.components.some(c => c.category === 'Capacitores') ? ' (se buscan por el código o el valor en el nombre, ej: «Capacitor 104» o «100nF»)' : ''}.</p>
        <button class="btn chico" data-action="agregar-compra" data-nombre="Capacitor ${codigo} (${C.formatoCap(pf)})">${ico('carrito')} Anotar en la lista de compras</button>`}`;
  };
  p.oninput = e => { if (!e.target.id) return; S.cv[e.target.id] = e.target.value; S.cv.cap_ult = e.target.id; calcular(); };
  calcular();
}

function calcBateria(p) {
  p.innerHTML = `
    <p class="ayuda" style="margin-top:0">¿Cuánto dura una batería? Se cuenta solo el 80 % de lo que dice, que es lo que rinde de verdad.</p>
    <label>Batería</label>
    ${cChips('bat_mah', C.BATERIAS, b => `${b.n} · ${b.mah.toLocaleString('es-CO')}`, b => b.mah)}
    <label>Lo que consume <span class="suave">(aproximado)</span></label>
    ${cChips('bat_ma', C.CONSUMOS, x => `${x.n} · ${x.ma} mA`, x => x.ma)}
    <div class="dos">
      ${cIn('bat_mah', 'Capacidad (mAh)', 'Ej: 2000')}
      ${cIn('bat_ma', 'Consumo (mA)', 'Ej: 120')}
    </div>
    ${cIn('bat_carga', 'Corriente del cargador (mA) <span class="suave">(opcional)</span>', 'Ej: 1000')}
    <div class="tarjeta centro calc-res" id="bat-res"></div>
    <p class="ayuda">Si hay varias cosas conectadas, suma lo que consume cada una. Los motores y servos consumen mucho más al arrancar.</p>`;
  const calcular = () => {
    const out = $('#bat-res', p);
    const mah = C.num(S.cv.bat_mah), ma = C.num(S.cv.bat_ma), carga = C.num(S.cv.bat_carga);
    if (!(mah > 0) || !(ma > 0)) { out.innerHTML = '<p class="suave" style="margin:0">Escribe la capacidad y el consumo.</p>'; return; }
    const h = mah * 0.8 / ma;
    out.innerHTML = `<div class="peq suave">Dura más o menos</div><div class="valor-res">${C.duracionTexto(h)}</div>
      ${carga > 0 ? `<div class="peq">Cargarla toma unas ${C.duracionTexto(mah / carga * 1.2)}.</div>` : ''}`;
  };
  p.oninput = e => { if (e.target.id) S.cv[e.target.id] = e.target.value; calcular(); };
  calcular();
}

// ------------------------------------------------------------ apartados
function tarjetaApartado(r) {
  const c = compById(r.component_id);
  const p = S.projects.find(x => x.id === r.project_id);
  return `<div class="tarjeta prestamo-card apartado">
    <div class="fila entre envolver"><span class="quien">${r.quantity} × ${c ? `<a href="#comp/${c.id}">${esc(r.component_name)}</a>` : esc(r.component_name)}</span>${c ? `<span class="caja-pill ${c.box ? '' : 'sin'}">${nombreCaja(c.box)}</span>` : ''}</div>
    ${p ? `<div class="peq">${ico('ia')} Para <a href="#proyecto/${p.id}">${esc(p.title)}</a></div>` : ''}
    ${r.reason ? `<div class="peq">${ico('nota')} ${esc(r.reason)}</div>` : ''}
    <div class="peq suave">Lo apartó ${esc(r.reserved_by || '—')} ${hace(r.created_at)}</div>
    <div class="botones" style="margin-top:4px">
      <button class="btn chico prim" data-action="apartado-usado" data-id="${r.id}">${ico('check')} Ya lo usé</button>
      <button class="btn chico" data-action="apartado-soltar" data-id="${r.id}">Soltar</button></div>
  </div>`;
}

function formApartar(c) {
  const disp = disponibles(c);
  const raiz = abrirHoja(`
    <h2>Apartar: ${esc(c.name)}</h2>
    <p class="suave" style="margin-top:-6px">Se quedan en la ${nombreCaja(c.box).toLowerCase()}, pero nadie más los puede prestar ni sacar. Hay ${disp} libre${disp === 1 ? '' : 's'}.</p>
    <form id="f-ap">
      <label for="ap-n">¿Cuántos?</label>
      <input id="ap-n" class="campo" type="number" inputmode="numeric" min="1" max="${disp}" value="1" required>
      ${S.projects.length ? `<label for="ap-p">¿Para qué proyecto? <span class="suave">(opcional)</span></label>
        <select id="ap-p" class="campo"><option value="">Ninguno</option>${S.projects.map(p => `<option value="${p.id}">${esc(p.title)}</option>`).join('')}</select>` : ''}
      <label for="ap-para">¿Para qué? <span class="suave">(opcional)</span></label>
      <input id="ap-para" class="campo" maxlength="200" placeholder="Ej: la práctica del jueves, el robot de Mabel">
      <p class="error" id="ap-error"></p>
      <div class="botones"><button type="button" class="btn" data-action="cerrar">Cancelar</button><button class="btn prim">${ico('nota')} Apartar</button></div>
    </form>`);
  $('#f-ap', raiz).onsubmit = async e => {
    e.preventDefault();
    const n = parseInt($('#ap-n', raiz).value, 10);
    const libres = disponibles(compById(c.id) || c);
    if (!(n > 0)) return;
    if (n > libres) { $('#ap-error', raiz).textContent = `Solo hay ${libres} libre${libres === 1 ? '' : 's'}.`; return; }
    try {
      await apartar(c, n, $('#ap-p', raiz)?.value || null, $('#ap-para', raiz).value.trim());
      cerrarHoja();
      toast('Apartado: sigue en la caja, pero ya no está libre.');
    } catch (ex) { $('#ap-error', raiz).textContent = ex.message; }
  };
}

async function apartar(c, n, projectId, reason, avisar = true) {
  const p = S.projects.find(x => x.id === projectId);
  const fila = await store.insert('reservations', { id: uuid(), component_id: c.id, component_name: c.name, quantity: n, project_id: projectId || null, reason: reason || '', reserved_by: S.me.name });
  if (!S.reservations.some(r => r.id === fila.id)) S.reservations = [fila, ...S.reservations];
  if (avisar) await registrar('apartado', c, `apartó ${n} × ${c.name}${p ? ` para «${p.title}»` : ''}${reason ? ` — ${reason}` : ''} (sigue en la caja ${c.box ?? '—'})`);
}

async function soltarApartado(r, kind) {
  const c = compById(r.component_id);
  if (kind === 'usado') {
    const q = Math.max(0, (c?.quantity ?? 0) - r.quantity);
    const ok = await preguntar('¿Ya lo usaron?', `${r.quantity} × <b>${esc(r.component_name)}</b> salen del inventario${c ? `: quedan ${q} en total` : ''}.<br><br>Si no lo usaron y sigue en la caja, mejor toca «Soltar».`,
      [{ valor: true, texto: 'Sí, ya lo usamos', clase: 'prim' }]);
    if (!ok) return;
    await intentar(async () => {
      await store.update('reservations', r.id, { released_at: ahora(), release_kind: 'usado' });
      if (c) {
        const { quantity: nq } = await store.ajustarCantidad(c.id, -r.quantity, S.me.name, false);
        await anotar('saco', c, `usó ${r.quantity} × ${c.name} que estaban apartados (quedan ${nq})${nq === 0 ? ' · ¡SE ACABÓ!' : ''}`);
      }
      toast('Listo, descontado del inventario');
    });
    return;
  }
  const ok = await preguntar('¿Soltar lo apartado?', `${r.quantity} × <b>${esc(r.component_name)}</b> vuelven a estar libres para todos. No cambia nada en la caja.`,
    [{ valor: true, texto: 'Sí, soltar', clase: 'prim' }]);
  if (!ok) return;
  await intentar(async () => {
    await store.update('reservations', r.id, { released_at: ahora(), release_kind: 'soltado' });
    await registrar('apartado', { id: r.component_id, name: r.component_name }, `soltó ${r.quantity} × ${r.component_name} que estaban apartados: ya están libres`);
    toast('Listo, ya están libres');
  });
}

// En un proyecto: apartar todo lo que ya tienen (lo que alcance) o soltarlo.
function planApartar(p) {
  const plan = new Map();
  for (const t of estadoProyecto(p).partes) {
    if (!t.c) continue;
    const libres = disponibles(t.c) - (plan.get(t.c.id) || 0);
    const n = Math.min(t.cantidad - apartadoPara(p.id, t.c.id) - (plan.get(t.c.id) || 0), libres);
    if (n > 0) plan.set(t.c.id, (plan.get(t.c.id) || 0) + n);
  }
  return plan;
}

function botonesApartarProyecto(p) {
  const plan = planApartar(p);
  const ya = S.reservations.filter(r => r.project_id === p.id && !r.released_at);
  if (!plan.size && !ya.length) return '';
  return `<div class="botones" style="margin:0 0 10px">
    ${plan.size ? `<button class="btn chico" data-action="apartar-proyecto" data-id="${p.id}">${ico('nota')} Apartar lo que hay (${plan.size})</button>` : ''}
    ${ya.length ? `<button class="btn chico" data-action="soltar-proyecto" data-id="${p.id}">Soltar lo apartado (${ya.length})</button>` : ''}</div>`;
}

async function apartarProyecto(p) {
  const plan = planApartar(p);
  if (!plan.size) { toast('No hay nada libre para apartar.'); return; }
  const lista = [...plan].map(([id, n]) => `${n} × ${esc(compById(id).name)} <span class="suave">(${nombreCaja(compById(id).box).toLowerCase()})</span>`).join('<br>');
  const ok = await preguntar('¿Apartar para este proyecto?', `Se quedan en sus cajas, pero nadie más los podrá prestar ni sacar:<br><br>${lista}`, [{ valor: true, texto: 'Sí, apartar', clase: 'prim' }]);
  if (!ok) return;
  await intentar(async () => {
    for (const [id, n] of plan) await apartar(compById(id), n, p.id, '', false);
    await registrar('apartado', null, `apartó ${plan.size} componente${plan.size === 1 ? '' : 's'} para el proyecto «${p.title}»`);
    toast('Apartado para el proyecto');
    render();
  });
}

async function soltarProyecto(p) {
  const ya = S.reservations.filter(r => r.project_id === p.id && !r.released_at);
  const ok = await preguntar('¿Soltar lo apartado?', `${ya.map(r => `${r.quantity} × ${esc(r.component_name)}`).join('<br>')}<br><br>Vuelven a estar libres para todos. No cambia nada en las cajas.`,
    [{ valor: true, texto: 'Sí, soltar todo', clase: 'prim' }]);
  if (!ok) return;
  await intentar(async () => {
    for (const r of ya) await store.update('reservations', r.id, { released_at: ahora(), release_kind: 'soltado' });
    await registrar('apartado', null, `soltó lo que estaba apartado para el proyecto «${p.title}»`);
    toast('Listo, ya están libres');
  });
}

// ------------------------------------------------------------ vista: revisar una caja
// Se cuenta uno por uno lo que hay en la caja; al final se guardan solo las diferencias.
function empezarRevision(n) {
  const ids = S.components.filter(c => c.box === n).sort((a, z) => a.name.localeCompare(z.name, 'es', { numeric: true })).map(c => c.id);
  S.revision = { n, ids, i: 0, conteo: {}, esperado: {} };
}

function vistaRevisar(v, arg) {
  const n = +arg;
  if (!cajaPorNum(n)) { v.innerHTML = `<a class="volver" href="#cajas">${ico('atras')} Todas las cajas</a><p class="suave">Esta caja no existe.</p>`; return; }
  if (S.revision?.n !== n) empezarRevision(n);
  const R_ = S.revision;
  R_.ids = R_.ids.filter(id => compById(id));
  const total = R_.ids.length;
  const volver = `<a class="volver" href="#caja/${n}">${ico('atras')} Caja ${n}</a>`;
  if (!total) { v.innerHTML = `${volver}<p class="suave">Esta caja está vacía.</p>`; return; }
  const barra = `<div class="progreso"><span style="width:${(Math.min(R_.i, total) / total * 100).toFixed(1)}%"></span></div>`;
  if (R_.i >= total) { v.innerHTML = `${volver}<h2>Revisión de la caja ${n}</h2>${barra}${resumenRevision()}`; return; }
  const c = compById(R_.ids[R_.i]);
  const esperado = enCaja(c), pres = prestadas(c.id), apart = apartadas(c.id);
  const ya = R_.conteo[c.id];
  v.innerHTML = `${volver}
    <div class="fila entre"><h2>Revisando la caja ${n}</h2><span class="qty">${R_.i + 1} de ${total}</span></div>
    ${barra}
    <div class="tarjeta revisar">
      ${c.photo_url ? `<img class="foto-rev" src="${esc(c.photo_url)}" alt="" data-action="ver-foto" data-id="${c.id}">` : `<span class="thumb grande-rev"><span class="sigla">${SIGLA_CAT[c.category] || '··'}</span></span>`}
      <div class="nombre-rev">${esc(c.name)}</div>
      <div class="peq suave">${esc(c.category)}${c.notes ? ` · ${esc(c.notes)}` : ''}</div>
      <div class="esperado">Deberían estar <b>${esperado}</b></div>
      ${pres || apart ? `<div class="peq suave">${pres ? `(${pres} prestado${pres === 1 ? '' : 's'}: esos no cuentan)` : ''}${apart ? ` · incluye ${apart} apartado${apart === 1 ? '' : 's'}` : ''}</div>` : ''}
      ${ya != null && ya !== 'saltado' ? `<div class="peq">Ya lo contaste: ${ya}</div>` : ''}
      <div class="botones columna">
        <button class="btn prim" data-action="rev-ok">${ico('check')} Sí, hay ${esperado}</button>
        <button class="btn" data-action="rev-otra">Hay otra cantidad</button>
        <div id="rev-otra" class="oculto"><div class="fila"><input id="rev-n" class="campo" type="number" inputmode="numeric" min="0" placeholder="¿Cuántos hay?"><button class="btn acento" data-action="rev-guardar-n">Listo</button></div></div>
        <button class="btn peligro" data-action="rev-no">No está (hay 0)</button>
      </div>
      <div class="fila entre" style="margin-top:8px">
        <button class="btn chico" data-action="rev-ant" ${R_.i ? '' : 'disabled'}>${ico('atras')} Anterior</button>
        <button class="btn chico" data-action="rev-saltar">Saltar ${ico('sig')}</button>
      </div>
    </div>
    <p class="ayuda">Cuenta lo que hay físicamente en la caja. Nada se cambia hasta que toques «Guardar» al final.</p>`;
}

// Se compara con lo que se esperaba al contar: lo que alguien saque después no es un error del conteo.
function revisionCambios() {
  const R_ = S.revision;
  return R_.ids.map(id => compById(id)).filter(c => c && typeof R_.conteo[c.id] === 'number' && R_.conteo[c.id] !== R_.esperado[c.id])
    .map(c => ({ c, antes: R_.esperado[c.id], ahora: R_.conteo[c.id] }));
}

function resumenRevision() {
  const R_ = S.revision;
  const cambios = revisionCambios();
  const vals = R_.ids.map(id => R_.conteo[id]);
  const bien = R_.ids.filter(id => typeof R_.conteo[id] === 'number' && !cambios.some(x => x.c.id === id)).length;
  const saltados = vals.filter(x => x == null || x === 'saltado').length;
  return `<div class="aviso ${cambios.length ? 'amarillo' : 'verde'}" style="margin-top:12px">${ico(cambios.length ? 'alerta' : 'check')}
      <b>${cambios.length ? `${cambios.length} con otra cantidad` : 'Todo está como debía'}</b> · ${bien} bien${saltados ? ` · ${saltados} sin revisar` : ''}</div>
    ${cambios.length ? `<h3>Lo que cambia</h3><div class="lista">${cambios.map(x => `<div class="tarjeta peq fila entre">
      <span class="crece">${esc(x.c.name)}</span><span>${x.antes} → <b>${x.ahora}</b> <span class="${x.ahora < x.antes ? 'error' : 'ok-txt'}">(${x.ahora > x.antes ? '+' : ''}${x.ahora - x.antes})</span></span></div>`).join('')}</div>
      ${cambios.some(x => x.ahora < apartadas(x.c.id)) ? `<p class="ayuda">${ico('alerta')} Hay menos de lo que estaba apartado: revisen los apartados en Préstamos.</p>` : ''}` : ''}
    <div class="botones">
      <button class="btn prim" data-action="rev-fin">${ico('check')} ${cambios.length ? 'Guardar cambios' : 'Marcar como revisada'}</button>
      <button class="btn" data-action="rev-ant">${ico('atras')} Volver al último</button>
      <a class="btn" href="#caja/${R_.n}">Salir sin guardar</a>
    </div>
    <p class="ayuda">Al guardar, se suma o se resta la diferencia que encontraste. Lo que saltaste no se toca.</p>`;
}

function contar(valor) {
  const R_ = S.revision;
  const id = R_.ids[R_.i];
  R_.conteo[id] = valor;
  R_.esperado[id] = enCaja(compById(id));
  R_.i++;
  render();
  window.scrollTo(0, 0);
}

async function terminarRevision() {
  const R_ = S.revision;
  const cambios = revisionCambios();
  await intentar(async () => {
    for (const x of cambios) {
      if (!compById(x.c.id)) continue;
      await store.ajustarCantidad(x.c.id, x.ahora - x.antes, S.me.name, false);
      R_.esperado[x.c.id] = x.ahora;   // si algo falla más adelante, no se aplica dos veces
    }
    await store.update('boxes', R_.n, { reviewed_at: ahora(), reviewed_by: S.me.name });
    const det = cambios.slice(0, 6).map(x => `${x.c.name}: ${x.antes} → ${x.ahora}`).join('; ');
    await registrar('revision', null, cambios.length
      ? `revisó la caja ${R_.n} y corrigió ${cambios.length}: ${det}${cambios.length > 6 ? '…' : ''}`
      : `revisó la caja ${R_.n}: todo estaba bien`);
    const n = R_.n;
    S.revision = null;
    toast(cambios.length ? 'Cantidades corregidas' : 'Caja marcada como revisada');
    location.hash = `caja/${n}`;
  });
}

// ------------------------------------------------------------ fichas técnicas en lote
const paraFicha = () => S.components.filter(c => CATS_LOTE.includes(c.category));

async function pintarLote() {
  const el = $('#lote-fichas');
  if (!el) return;
  if (!S.fichasIds) {
    try { S.fichasIds = new Set(await store.fichasHechas()); } catch (e) { el.innerHTML = `<p class="error" style="margin:0">${esc(e.message)}</p>`; return; }
    if (!$('#lote-fichas')) return;
  }
  const todos = paraFicha();
  const hechas = todos.filter(c => S.fichasIds.has(c.id)).length;
  const faltan = todos.length - hechas;
  const L = S.lote;
  el.innerHTML = `<p style="margin-top:0"><b>${hechas} de ${todos.length}</b> componentes tienen ficha técnica (pines, voltajes y cuidados). Las resistencias y capacitores no la necesitan.</p>
    <div class="progreso"><span style="width:${todos.length ? (hechas / todos.length * 100).toFixed(1) : 0}%"></span></div>
    ${L?.corriendo ? `<p class="peq">Armando… van ${L.hechas} de ${L.total}${L.fallas ? ` (${L.fallas} no se pudieron)` : ''}. Puedes cerrar esto: sigue mientras la app esté abierta.</p>
      <button class="btn ancho" data-action="lote-parar">Parar</button>`
      : `${L?.mensaje ? `<p class="peq ${L.error ? 'error' : ''}">${esc(L.mensaje)}</p>` : ''}
      ${faltan ? `<button class="btn acento ancho" data-action="lote-fichas">${ico('ia')} Armar las que faltan (${faltan})</button>
        <p class="ayuda" style="margin-bottom:0">La IA arma una por una (unos segundos cada una). Si se llega al límite gratis de Gemini, para sola y se sigue otro día.</p>` : `<p class="peq" style="margin-bottom:0">${ico('check')} Ya están todas.</p>`}`}`;
}

async function loteFichas() {
  if (S.lote?.corriendo) return;
  if (!S.fichasIds) S.fichasIds = new Set(await store.fichasHechas());
  const cola = paraFicha().filter(c => !S.fichasIds.has(c.id)).map(c => c.id);
  S.lote = { corriendo: true, parar: false, total: cola.length, hechas: 0, fallas: 0 };
  pintarLote();
  for (const id of cola) {
    if (S.lote.parar) break;
    if (!compById(id)) continue;
    try {
      const f = await store.generarFicha(id);
      S.fichas[id] = f; S.fichasIds.add(id);
      S.lote.hechas++;
    } catch (e) {
      if (/límite|saturado|clave|sesión|miembros/i.test(e.message)) { S.lote.error = true; S.lote.mensaje = e.message; break; }
      S.lote.fallas++;
    }
    pintarLote();
  }
  const L = S.lote;
  L.corriendo = false;
  if (!L.mensaje) L.mensaje = `${L.parar ? 'Se paró' : 'Terminó'}: ${L.hechas} ficha${L.hechas === 1 ? '' : 's'} nueva${L.hechas === 1 ? '' : 's'}${L.fallas ? `, ${L.fallas} no se pudieron` : ''}.`;
  if (L.hechas) await registrar('ficha', null, `armó con la IA ${L.hechas} ficha${L.hechas === 1 ? '' : 's'} técnica${L.hechas === 1 ? '' : 's'}`).catch(() => {});
  toast(L.mensaje, L.error ? 'error' : '');
  pintarLote();
}

// ------------------------------------------------------------ vista: préstamos
function tarjetaPrestamo(l) {
  const vencido = !l.returned_at && l.due_at && l.due_at < hoy();
  const c = compById(l.component_id);
  return `<div class="tarjeta prestamo-card ${vencido ? 'vencido' : ''}">
    <div class="fila entre envolver">
      <span class="quien">${esc(l.borrower_name)}</span>
      <span class="etq ${l.borrower_kind === 'externo' ? 'ext' : 'ok'}">${l.borrower_kind === 'externo' ? 'Externo' : 'Del grupo'}</span>
    </div>
    <div>${l.quantity} × ${c ? `<a href="#comp/${c.id}">${esc(l.component_name)}</a>` : esc(l.component_name)} <span class="suave peq">· su lugar: ${nombreCaja(l.box)}</span></div>
    ${l.borrower_contact ? `<div class="peq">${ico('tel')} ${esc(l.borrower_contact)}</div>` : ''}
    <div class="peq suave">Prestado por ${esc(l.lent_by)} el ${fecha(l.lent_at)} (${hace(l.lent_at)})</div>
    ${l.due_at && !l.returned_at ? `<div class="peq ${vencido ? 'error' : ''}" style="margin:0">${vencido ? ico('alerta') + ' Debía devolverlo' : 'Devuelve'} el ${fecha(l.due_at + 'T12:00:00')}</div>` : ''}
    ${l.notes ? `<div class="peq">${ico('nota')} ${esc(l.notes)}</div>` : ''}
    ${l.returned_at ? `<div class="peq"><span class="etq ok">Devuelto ${fecha(l.returned_at)}</span></div>`
      : `<div class="botones" style="margin-top:4px"><button class="btn chico prim" data-action="devolver" data-id="${l.id}">${ico('devolver')} Ya lo devolvió</button>
        ${l.borrower_name !== S.me.name ? `<button class="btn chico ${vencido ? 'peligro' : ''}" data-action="recordar" data-id="${l.id}">${ico('campana')} Recordarle</button>` : ''}</div>`}
  </div>`;
}

function vistaPrestamos(v) {
  const activos = S.loans.filter(l => !l.returned_at).sort((a, b) => (a.due_at || '9').localeCompare(b.due_at || '9'));
  const devueltos = S.loans.filter(l => l.returned_at).sort((a, b) => b.returned_at.localeCompare(a.returned_at));
  const pend = solicitudesPendientes();
  const hayEnlace = S.loan_requests.length || S.public_links.length;
  if (S.loanTab === 'solicitudes' && !hayEnlace) S.loanTab = 'activos';
  const aparts = S.reservations.filter(r => !r.released_at);
  const seg = (tab, texto) => `<button class="${S.loanTab === tab ? 'activo' : ''}" data-action="loan-tab" data-tab="${tab}">${texto}</button>`;
  let cuerpo;
  if (S.loanTab === 'apartados') {
    cuerpo = aparts.map(tarjetaApartado).join('') || `<div class="tarjeta vacio"><div class="grande">${ico('nota')}</div><p class="suave">No hay nada apartado. Se aparta desde un componente o desde un proyecto, para que nadie más lo saque.</p></div>`;
  } else if (S.loanTab === 'solicitudes') {
    const atendidas = S.loan_requests.filter(r => r.status !== 'pendiente').slice(0, 20);
    cuerpo = `${pend.map(tarjetaSolicitud).join('') || `<div class="tarjeta vacio"><div class="grande">${ico('enlace')}</div><p class="suave">No hay solicitudes esperando. Las personas de afuera piden con el enlace que se crea en tu perfil (arriba a la derecha).</p></div>`}
      ${atendidas.length ? `<h3>Ya respondidas</h3>${atendidas.map(tarjetaSolicitud).join('')}` : ''}`;
  } else {
    const lista = S.loanTab === 'activos' ? activos : devueltos;
    cuerpo = lista.map(tarjetaPrestamo).join('') ||
      `<div class="tarjeta vacio"><div class="grande">${ico('prestamo')}</div><p class="suave">${S.loanTab === 'activos' ? 'Nadie tiene nada prestado. Todo está en sus cajas.' : 'Aún no hay préstamos devueltos.'}</p></div>`;
  }
  v.innerHTML = `
    <div class="fila entre"><h2>Préstamos</h2><button class="btn chico acento" data-action="prestar">${ico('mas')} Prestar</button></div>
    ${pend.length && S.loanTab !== 'solicitudes' ? `<button class="aviso azul ancho-total" data-action="loan-tab" data-tab="solicitudes">${ico('enlace')} <span class="crece"><b>${pend.length === 1 ? '1 persona pide' : `${pend.length} solicitudes piden`} algo prestado.</b> Toca para responder.</span>${ico('sig')}</button>` : ''}
    <div class="segmento">
      ${seg('activos', `Prestados (${activos.length})`)}
      ${aparts.length || S.loanTab === 'apartados' ? seg('apartados', `Apartados (${aparts.length})`) : ''}
      ${hayEnlace ? seg('solicitudes', `Solicitudes${pend.length ? ` (${pend.length})` : ''}`) : ''}
      ${seg('devueltos', `Historial (${devueltos.length})`)}
    </div>
    <div class="lista" style="margin-top:12px">${cuerpo}</div>`;
}

// Enlace directo a WhatsApp si el contacto parece un celular de Colombia.
function enlaceContacto(t) {
  const d = String(t || '').replace(/\D/g, '');
  if (/^3\d{9}$/.test(d)) return `https://wa.me/57${d}`;
  if (/^573\d{9}$/.test(d)) return `https://wa.me/${d}`;
  if (/^\S+@\S+\.\S+$/.test(String(t).trim())) return `mailto:${String(t).trim()}`;
  return null;
}

function tarjetaSolicitud(r) {
  const c = compById(r.component_id);
  const disp = c ? disponibles(c) : 0;
  const link = enlaceContacto(r.requester_contact);
  const estado = { pendiente: '<span class="etq prestado">Esperando</span>', aprobada: '<span class="etq ok">Prestado</span>', rechazada: '<span class="etq agotado">No se prestó</span>' }[r.status];
  return `<div class="tarjeta prestamo-card ${r.status === 'pendiente' ? 'solicitud' : ''}">
    <div class="fila entre envolver"><span class="quien">${esc(r.requester_name)}</span>${estado}</div>
    <div>${r.status === 'pendiente' ? 'Pide' : 'Pidió'} ${r.quantity} × ${c ? `<a href="#comp/${c.id}">${esc(c.name)}</a>` : esc(r.component_name)}${r.status === 'pendiente' ? ` <span class="suave peq">· ${c ? `hay ${disp} en la ${nombreCaja(c.box).toLowerCase()}` : 'ya no está en el inventario'}</span>` : ''}</div>
    <div class="peq">${ico('tel')} ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">${esc(r.requester_contact)}</a>` : esc(r.requester_contact)}</div>
    ${r.message ? `<div class="peq">${ico('mensaje')} ${esc(r.message)}</div>` : ''}
    <div class="peq suave">Lo pidió ${hace(r.created_at)}${r.handled_by ? ` · respondió ${esc(r.handled_by)}` : ''}</div>
    ${r.status === 'pendiente' ? `<div class="botones" style="margin-top:6px">
      <button class="btn chico prim" data-action="aprobar-solicitud" data-id="${r.id}" ${c && disp ? '' : 'disabled'}>${ico('check')} Prestar</button>
      <button class="btn chico" data-action="rechazar-solicitud" data-id="${r.id}">No se puede</button></div>` : ''}
  </div>`;
}

function formAprobar(r) {
  const c = compById(r.component_id);
  if (!c) { toast('Ese componente ya no está en el inventario.', 'error'); return; }
  const disp = disponibles(c);
  const raiz = abrirHoja(`
    <h2>Prestar a ${esc(r.requester_name)}</h2>
    <p class="suave">${esc(c.name)} · ${nombreCaja(c.box)} · hay ${disp} disponible${disp === 1 ? '' : 's'}.</p>
    <form id="f-apr">
      <div class="dos">
        <div><label for="apr-n">Cantidad</label><input id="apr-n" class="campo" type="number" inputmode="numeric" min="1" max="${disp}" value="${Math.min(r.quantity, disp)}"></div>
        <div><label for="apr-hasta">Devolver antes de <span class="suave">(opcional)</span></label><input id="apr-hasta" class="campo" type="date"></div>
      </div>
      <label for="apr-notas">Nota <span class="suave">(opcional)</span></label>
      <input id="apr-notas" class="campo" maxlength="200" value="${esc(r.message)}">
      <p class="ayuda">Queda registrado como préstamo externo con su contacto: ${esc(r.requester_contact)}.</p>
      <p class="error" id="apr-error"></p>
      <div class="botones"><button type="button" class="btn" data-action="cerrar">Cancelar</button><button class="btn prim">Registrar préstamo</button></div>
    </form>`);
  $('#f-apr', raiz).onsubmit = async e => {
    e.preventDefault();
    const err = $('#apr-error', raiz);
    const actual = compById(c.id) || c;
    const n = parseInt($('#apr-n', raiz).value, 10);
    if (!(n > 0)) { err.textContent = 'La cantidad debe ser al menos 1.'; return; }
    if (n > disponibles(actual)) { err.textContent = `Solo hay ${disponibles(actual)} disponibles.`; return; }
    try {
      const l = await store.insert('loans', {
        id: uuid(), component_id: c.id, component_name: c.name, box: c.box, quantity: n,
        borrower_kind: 'externo', borrower_name: r.requester_name, borrower_contact: r.requester_contact,
        lent_by: S.me.name, lent_at: ahora(), due_at: $('#apr-hasta', raiz).value || null,
        returned_at: null, notes: $('#apr-notas', raiz).value.trim(),
      });
      await store.update('loan_requests', r.id, { status: 'aprobada', handled_by: S.me.name, handled_at: ahora(), loan_id: l.id });
      await registrar('prestamo', c, `prestó ${n} × ${c.name} a ${r.requester_name} (lo pidió por el enlace) — sale de la caja ${c.box ?? '—'}`);
      cerrarHoja();
      toast('Préstamo registrado. Avísale que puede recogerlo.');
    } catch (ex) { err.textContent = ex.message; }
  };
}

// ------------------------------------------------------------ vista: novedades
function vistaNovedades(v) {
  const visto = localStorage.getItem(claveVisto()) || '';
  const notifOk = 'Notification' in window && Notification.permission === 'granted';
  v.innerHTML = `
    <h2>Novedades</h2>
    ${!notifOk ? `<div class="tarjeta fila" style="margin-bottom:10px"><span class="ico-caja">${ico('campana')}</span><div class="crece peq">Activa los avisos para enterarte cuando alguien agregue, saque o preste algo.</div><button class="btn chico acento" data-action="activar-push">Activar</button></div>` : ''}
    <div class="lista">${S.activity.map(a => `
      <${a.component_id && compById(a.component_id) ? `a href="#comp/${a.component_id}" style="color:inherit;text-decoration:none"` : 'div'} class="tarjeta nov ${a.created_at > visto && a.actor_email !== S.me.email ? 'nueva' : ''}">
        <span class="ico">${ico(ICONO_NOV[a.kind] || 'nuevo')}</span>
        <div class="crece"><div><b>${esc(a.actor_name)}</b> ${esc(a.detail)}</div><div class="cuando">${hace(a.created_at)} · ${fecha(a.created_at)}</div></div>
      </${a.component_id && compById(a.component_id) ? 'a' : 'div'}>`).join('') || '<p class="suave">Todavía no ha pasado nada.</p>'}</div>`;
  if (S.activity[0]) localStorage.setItem(claveVisto(), S.activity[0].created_at);
}

// ------------------------------------------------------------ hoja (modal)
function abrirHoja(html) {
  $('#sheet-cuerpo').innerHTML = html;
  $('#sheet').classList.remove('oculto');
  document.body.style.overflow = 'hidden';
  document.activeElement?.blur?.();
  return $('#sheet-cuerpo');
}
function cerrarHoja() {
  $('#sheet').classList.add('oculto');
  document.body.style.overflow = '';
  render();
}

function selectorCaja(actual) {
  return `<input id="f-caja" class="campo" type="number" inputmode="numeric" min="1" placeholder="Número de la caja" value="${actual ?? ''}" required>
    ${S.boxes.length ? `<div class="cajas-rapidas">${S.boxes.map(b => `<button type="button" data-caja="${b.number}" class="${b.number === actual ? 'activo' : ''}" title="${esc(b.description)}">${b.number}</button>`).join('')}</div>` : ''}
    <div class="ayuda" id="f-caja-desc"></div>`;
}
function conectarSelectorCaja(raiz) {
  const inp = $('#f-caja', raiz), desc = $('#f-caja-desc', raiz);
  const pintar = () => {
    const n = +inp.value, b = cajaPorNum(n);
    raiz.querySelectorAll('.cajas-rapidas button').forEach(x => x.classList.toggle('activo', +x.dataset.caja === n));
    desc.textContent = !n ? '' : b ? (b.description || `Caja ${n}`) : `La caja ${n} no existe aún: se creará al guardar.`;
  };
  raiz.querySelectorAll('.cajas-rapidas button').forEach(x => x.onclick = () => { inp.value = x.dataset.caja; pintar(); });
  inp.oninput = pintar;
  pintar();
}

// Formulario para agregar o editar un componente.
function formComponente(c = null, preset = {}) {
  const editando = !!c;
  const raiz = abrirHoja(`
    <h2>${editando ? 'Editar componente' : 'Agregar componente'}</h2>
    <form id="f-comp" novalidate>
      <label for="f-nombre">Nombre o referencia</label>
      <input id="f-nombre" class="campo" required maxlength="120" autocomplete="off" placeholder="Ej: LM358, Arduino Nano, resistencia 220" value="${esc(c?.name ?? preset.nombre ?? '')}">
      <div id="f-parecidos"></div>
      <div class="dos">
        <div>
          <label for="f-cant">Cantidad</label>
          <input id="f-cant" class="campo" type="number" inputmode="numeric" min="0" value="${c?.quantity ?? 1}" required>
        </div>
        <div>
          <label for="f-cat">Categoría</label>
          <select id="f-cat" class="campo">${(c?.category ?? preset.categoria) ? '' : '<option value="" selected disabled>Elige una…</option>'}${CATEGORIAS.map(x => `<option ${x === (c?.category ?? preset.categoria) ? 'selected' : ''}>${x}</option>`).join('')}
            ${c && !CATEGORIAS.includes(c.category) ? `<option selected>${esc(c.category)}</option>` : ''}</select>
        </div>
      </div>
      <label for="f-caja">¿En qué caja queda?</label>
      ${selectorCaja(c?.box ?? (preset.caja ? +preset.caja : undefined))}
      <label for="f-min">Avisar cuando queden menos de <span class="suave">(opcional)</span></label>
      <input id="f-min" class="campo" type="number" inputmode="numeric" min="0" placeholder="Ej: 5" value="${c?.min_quantity ?? ''}">
      <p class="ayuda">Si quedan menos, sale en la lista de compras. Vacío: solo avisa cuando se acabe. 0: nunca avisa.</p>
      <label for="f-notas">Descripción <span class="suave">(opcional)</span></label>
      <textarea id="f-notas" class="campo" maxlength="1000" placeholder="Ej: amplificador operacional, encapsulado DIP-8">${esc(c?.notes ?? '')}</textarea>
      ${editando ? '' : `<label>Foto <span class="suave">(opcional)</span></label>
        ${selectorFoto()}`}
      <p class="error" id="f-error"></p>
      <div class="botones">
        <button type="button" class="btn" data-action="cerrar">Cancelar</button>
        <button class="btn prim" id="f-guardar">${editando ? 'Guardar cambios' : 'Guardar'}</button>
      </div>
    </form>`);
  conectarSelectorCaja(raiz);
  const nombre = $('#f-nombre', raiz);
  if (!editando) setTimeout(() => nombre.focus(), 50);
  let destino = null;      // componente existente al que se sumará
  const otros = () => S.components.filter(x => x.id !== c?.id);

  const pintarParecidos = () => {
    const caja = $('#f-parecidos', raiz);
    destino = null;
    const ps = parecidos(nombre.value, otros());
    if (!ps.length) { caja.innerHTML = ''; return; }
    const exacto = ps.find(p => p.exacto);
    if (exacto) {
      destino = exacto.comp;
      if (!editando) {   // completa caja y categoría con las del que ya existe
        const cj = $('#f-caja', raiz);
        if (!cj.value && exacto.comp.box) { cj.value = exacto.comp.box; cj.dispatchEvent(new Event('input')); }
        const cat = $('#f-cat', raiz);
        if ([...cat.options].some(o => o.value === exacto.comp.category)) cat.value = exacto.comp.category;
      }
      caja.innerHTML = editando
        ? `<div class="aviso amarillo">${ico('alerta')} Ya existe <b>${esc(exacto.comp.name)}</b> en ${nombreCaja(exacto.comp.box)}. No puedes ponerle este nombre; si son el mismo, suma las unidades en ese y elimina este.</div>`
        : `<div class="aviso amarillo">${ico('alerta')} <b>Ya lo tienen:</b> ${esc(exacto.comp.name)} — <b>${nombreCaja(exacto.comp.box)}</b>, ${exacto.comp.quantity} u.<br>Al guardar, se <b>suman</b> las unidades a ese mismo (no se crea otro).</div>`;
      return;
    }
    caja.innerHTML = `<div class="aviso azul"><b>¿Es alguno de estos?</b> Ya están registrados:
      ${ps.map(p => `<div class="parecido"><span>${esc(p.comp.name)} <span class="suave peq">· ${nombreCaja(p.comp.box)} · ${p.comp.quantity} u.</span></span>
        ${editando ? `<a class="btn chico" href="#comp/${p.comp.id}" data-action="cerrar-ir">Ver</a>` : `<button type="button" class="btn chico" data-elegir="${p.comp.id}">Es este</button>`}</div>`).join('')}</div>`;
    caja.querySelectorAll('[data-elegir]').forEach(b => b.onclick = () => {
      destino = compById(b.dataset.elegir);
      caja.innerHTML = `<div class="aviso amarillo">${ico('check')} Se sumará a <b>${esc(destino.name)}</b> (${nombreCaja(destino.box)}). <button type="button" class="btn chico" id="f-deshacer">No, es otro</button></div>`;
      $('#f-deshacer', raiz).onclick = () => { pintarParecidos(); destino = null; caja.dataset.ignorar = '1'; caja.innerHTML = ''; };
    });
  };
  nombre.oninput = () => { delete $('#f-parecidos', raiz).dataset.ignorar; pintarParecidos(); };
  pintarParecidos();

  const fotoSel = editando ? null : conectarSelectorFoto(raiz);

  $('#f-comp', raiz).onsubmit = async e => {
    e.preventDefault();
    const err = $('#f-error', raiz);
    err.textContent = '';
    const datos = {
      name: nombre.value.trim().replace(/\s+/g, ' '),
      quantity: Math.max(0, parseInt($('#f-cant', raiz).value, 10) || 0),
      category: $('#f-cat', raiz).value,
      box: parseInt($('#f-caja', raiz).value, 10) || null,
      notes: $('#f-notas', raiz).value.trim(),
    };
    // El mínimo solo se envía si tiene algo (o si antes tenía), para no tocar lo que no cambió.
    const minTxt = $('#f-min', raiz).value.trim();
    const min = minTxt === '' ? null : Math.max(0, parseInt(minTxt, 10) || 0);
    if (min !== null || c?.min_quantity != null) datos.min_quantity = min;
    const key = normalizeKey(datos.name);
    if (!key) { err.textContent = 'Escribe el nombre del componente.'; return; }
    if (!datos.box) { err.textContent = 'Indica el número de la caja donde lo vas a guardar.'; return; }
    if (!datos.category && !destino) { err.textContent = 'Elige la categoría (si no encaja en ninguna, elige «Otros»).'; $('#f-cat', raiz).focus(); return; }
    const boton = $('#f-guardar', raiz);
    boton.disabled = true;
    try {
      if (editando) await guardarEdicion(c, datos, key);
      else {
        // ¿Hay uno casi igual que no se eligió? Preguntar antes de crear otro.
        if (!destino && !$('#f-parecidos', raiz).dataset.ignorar) {
          const casi = parecidos(datos.name, S.components).filter(p => p.score >= 0.85)[0];
          if (casi) {
            const r = await preguntar('¿Es el mismo componente?',
              `Escribiste <b>${esc(datos.name)}</b> y ya existe <b>${esc(casi.comp.name)}</b> en ${nombreCaja(casi.comp.box)}.`,
              [{ valor: 'sumar', texto: `Sí, sumar a ${casi.comp.name}`, clase: 'prim' }, { valor: 'nuevo', texto: 'No, es otro distinto' }]);
            if (!r) { boton.disabled = false; return; }
            if (r === 'sumar') destino = casi.comp;
          }
        }
        const foto = fotoSel?.nueva;
        if (destino) await sumarA(compById(destino.id) || destino, datos, foto);
        else await crear(datos, key, foto);
      }
      cerrarHoja();
    } catch (ex) {
      err.textContent = ex.message;
      boton.disabled = false;
    }
  };
}

async function crear(datos, key, foto) {
  await asegurarCaja(datos.box);
  const id = uuid();
  let photo_url = null;
  if (foto) {
    toast('Subiendo foto…');
    try { photo_url = await store.uploadPhoto(id, await comprimir(foto, store.mode === 'demo' ? 700 : 1000)); }
    catch (e) { toast('No se pudo subir la foto; el componente se guarda sin ella.', 'error'); }
  }
  const c = await store.insert('components', {
    id, ...datos, key, aliases: [], photo_url,
    created_by: S.me.name, updated_by: S.me.name, created_at: ahora(), updated_at: ahora(),
  });
  await registrar('nuevo', c, `agregó ${c.quantity} × ${c.name} en la caja ${c.box}`);
  // La ficha técnica se arma sola, sin esperar.
  if (CATS_LOTE.includes(c.category)) store.generarFicha(c.id).then(f => { S.fichas[c.id] = f; S.fichasIds?.add(c.id); }).catch(() => {});
  toast(`Guardado en la caja ${c.box}`);
}

async function sumarA(dest, datos, foto) {
  let box = dest.box;
  if (dest.box && datos.box !== dest.box) {
    const r = await preguntar('¿Dónde quedan?',
      `<b>${esc(dest.name)}</b> ya está en la <b>caja ${dest.box}</b> y elegiste la <b>caja ${datos.box}</b>. Para encontrarlo fácil conviene tenerlo todo junto.`,
      [{ valor: dest.box, texto: `Todo en la caja ${dest.box}`, clase: 'prim' }, { valor: datos.box, texto: `Mover todo a la caja ${datos.box}` }]);
    if (r === null) throw new Error('Cancelado: no se guardó nada.');
    box = r;
  } else if (!dest.box) box = datos.box;
  await asegurarCaja(box);
  const escrito = datos.name;
  const yaEsta = [dest.name, ...(dest.aliases || [])].some(n => n.toLowerCase() === escrito.toLowerCase());
  const patch = {
    box,
    aliases: yaEsta ? dest.aliases || [] : [...(dest.aliases || []), escrito],
    updated_by: S.me.name, updated_at: ahora(),
  };
  if (foto && !dest.photo_url) {
    try { patch.photo_url = await store.uploadPhoto(dest.id, await comprimir(foto, store.mode === 'demo' ? 700 : 1000)); } catch { /* sin foto */ }
  }
  await store.update('components', dest.id, patch);
  if (datos.notes) await store.insert('observations', { id: uuid(), component_id: dest.id, author: S.me.name, text: datos.notes });
  const c = await store.ajustarCantidad(dest.id, datos.quantity, S.me.name);
  await anotar('sumo', c, `agregó ${datos.quantity} × ${c.name} (ahora hay ${c.quantity}) — caja ${c.box}${box !== dest.box && dest.box ? `, movido desde la caja ${dest.box}` : ''}`);
  toast(`Sumado a ${c.name}: ahora hay ${c.quantity}`);
}

async function guardarEdicion(c, datos, key) {
  const choque = S.components.find(x => x.key === key && x.id !== c.id);
  if (choque) throw new Error(`Ya existe "${choque.name}" en ${nombreCaja(choque.box)}. Usa ese en vez de crear un nombre repetido.`);
  if (datos.quantity < prestadas(c.id)) throw new Error(`Hay ${prestadas(c.id)} prestados: la cantidad total no puede ser menor.`);
  if (datos.quantity < prestadas(c.id) + apartadas(c.id)) throw new Error(`Hay ${apartadas(c.id)} apartados${prestadas(c.id) ? ` y ${prestadas(c.id)} prestados` : ''}: primero suelta lo apartado o pon una cantidad mayor.`);
  await asegurarCaja(datos.box);
  const cambios = [];
  if (datos.name !== c.name) cambios.push(`renombró "${c.name}" a "${datos.name}"`);
  if (datos.box !== c.box) cambios.push(`lo movió de la ${nombreCaja(c.box).toLowerCase()} a la caja ${datos.box}`);
  if (datos.quantity !== c.quantity) cambios.push(`cambió la cantidad de ${c.quantity} a ${datos.quantity} (${datos.quantity > c.quantity ? '+' : ''}${datos.quantity - c.quantity})`);
  if (datos.category !== c.category) cambios.push(`categoría: ${datos.category}`);
  if (datos.notes !== c.notes) cambios.push('actualizó la descripción');
  if ('min_quantity' in datos && datos.min_quantity !== (c.min_quantity ?? null))
    cambios.push(datos.min_quantity == null ? 'quitó el mínimo' : `mínimo: ${datos.min_quantity}`);
  if (!cambios.length) return;
  const aliases = datos.name !== c.name && normalizeKey(c.name) === key
    ? [...new Set([...(c.aliases || []), c.name])] : c.aliases;
  // La cantidad va aparte y de última: solo la diferencia con lo que mostraba el formulario.
  const { quantity, ...resto } = datos;
  let nuevo = await store.update('components', c.id, { ...resto, key, aliases, updated_by: S.me.name, updated_at: ahora() });
  if (quantity !== c.quantity) nuevo = await store.ajustarCantidad(c.id, quantity - c.quantity, S.me.name);
  await anotar('edito', nuevo, `editó ${nuevo.name}: ${cambios.join(', ')}`);
  toast('Cambios guardados');
}

function formAjustar(c, modo) {
  const saco = modo === 'saco';
  const disp = disponibles(c);
  const raiz = abrirHoja(`
    <h2>${saco ? 'Saqué / gasté' : 'Agregué más'}: ${esc(c.name)}</h2>
    <p class="suave">Hay ${c.quantity} en total${disp !== c.quantity ? `, ${disp} libres en la caja` : ''}.${apartadas(c.id) && saco ? ` Lo apartado se descuenta con «Ya lo usé» en el apartado.` : ''}</p>
    <form id="f-aj">
      <label for="aj-n">¿Cuántos?</label>
      <input id="aj-n" class="campo" type="number" inputmode="numeric" min="1" ${saco ? `max="${disp}"` : ''} value="1" required>
      <label for="aj-motivo">${saco ? '¿Para qué? (opcional)' : 'Nota (opcional)'}</label>
      <input id="aj-motivo" class="campo" maxlength="200" placeholder="${saco ? 'Ej: se usó en el proyecto de control, se quemó…' : 'Ej: compra de noviembre'}">
      ${saco ? '<p class="ayuda">Si es para prestarlo a alguien, mejor usa "Prestar": así queda registrado quién lo tiene.</p>' : ''}
      <p class="error" id="aj-error"></p>
      <div class="botones"><button type="button" class="btn" data-action="cerrar">Cancelar</button><button class="btn prim">Guardar</button></div>
    </form>`);
  $('#f-aj', raiz).onsubmit = async e => {
    e.preventDefault();
    const n = parseInt($('#aj-n', raiz).value, 10);
    const motivo = $('#aj-motivo', raiz).value.trim();
    if (!(n > 0)) return;
    if (saco && n > disp) { $('#aj-error', raiz).textContent = `Solo hay ${disp} libres en la caja.`; return; }
    try {
      const { quantity: q } = await store.ajustarCantidad(c.id, saco ? -n : n, S.me.name);
      await anotar(saco ? 'saco' : 'sumo', c, saco
        ? `sacó ${n} × ${c.name} de la caja ${c.box ?? '—'} (quedan ${q})${motivo ? ` — ${motivo}` : ''}${q === 0 ? ' · ¡SE ACABÓ!' : ''}`
        : `agregó ${n} × ${c.name} (ahora hay ${q}) — caja ${c.box ?? '—'}${motivo ? ` — ${motivo}` : ''}`);
      cerrarHoja();
      toast(q === 0 ? 'Quedó en 0: aparecerá como agotado.' : `Ahora hay ${q}`);
    } catch (ex) { $('#aj-error', raiz).textContent = ex.message; }
  };
}

function formPrestamo(compId = null) {
  let elegido = compId ? compById(compId) : null;
  let tipo = 'miembro';
  const raiz = abrirHoja(`
    <h2>Prestar</h2>
    <form id="f-pr" novalidate>
      <label for="pr-buscar">Componente</label>
      <div id="pr-comp"></div>
      <div class="dos">
        <div><label for="pr-n">Cantidad</label><input id="pr-n" class="campo" type="number" inputmode="numeric" min="1" value="1"></div>
        <div><label for="pr-hasta">Devolver antes de <span class="suave">(opcional)</span></label><input id="pr-hasta" class="campo" type="date"></div>
      </div>
      <label>¿Quién se lo lleva?</label>
      <div class="segmento"><button type="button" data-tipo="miembro" class="activo">Alguien del grupo</button><button type="button" data-tipo="externo">Alguien externo</button></div>
      <div id="pr-miembro">
        <select id="pr-quien" class="campo" style="margin-top:8px">${S.members.map(m => `<option value="${esc(m.name)}" ${m.email === S.me.email ? 'selected' : ''}>${esc(m.name)}${m.email === S.me.email ? ' (yo)' : ''}</option>`).join('')}</select>
      </div>
      <div id="pr-externo" class="oculto">
        <input id="pr-nombre" class="campo" style="margin-top:8px" maxlength="80" placeholder="Nombre de quien se lo lleva">
        <input id="pr-contacto" class="campo" style="margin-top:8px" maxlength="80" placeholder="Celular o correo (para cobrarlo)">
      </div>
      <label for="pr-notas">Nota <span class="suave">(opcional)</span></label>
      <input id="pr-notas" class="campo" maxlength="200" placeholder="Ej: para el proyecto de Control">
      <p class="error" id="pr-error"></p>
      <div class="botones"><button type="button" class="btn" data-action="cerrar">Cancelar</button><button class="btn prim">Registrar préstamo</button></div>
    </form>`);

  const pintarComp = () => {
    const cont = $('#pr-comp', raiz);
    if (elegido) {
      const d = disponibles(elegido);
      cont.innerHTML = `<div class="aviso azul fila entre"><span><b>${esc(elegido.name)}</b><br><span class="peq">${nombreCaja(elegido.box)} · ${d} disponible${d === 1 ? '' : 's'}</span></span>
        ${compId ? '' : '<button type="button" class="btn chico" id="pr-cambiar">Cambiar</button>'}</div>`;
      $('#pr-n', raiz).max = d;
      const b = $('#pr-cambiar', raiz);
      if (b) b.onclick = () => { elegido = null; pintarComp(); };
      return;
    }
    cont.innerHTML = `<input id="pr-buscar" class="campo" placeholder="Busca el componente…" autocomplete="off"><div class="opciones-comp" id="pr-ops"></div>`;
    const inp = $('#pr-buscar', raiz);
    const ops = () => {
      const q = inp.value.trim();
      let l = S.components.filter(c => disponibles(c) > 0);
      if (q) l = l.map(c => [c, coincideBusqueda(c, q)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).map(x => x[0]);
      $('#pr-ops', raiz).innerHTML = l.slice(0, 8).map(c => `<button type="button" data-id="${c.id}">${esc(c.name)} <span class="suave peq">· ${nombreCaja(c.box)} · ${disponibles(c)} disp.</span></button>`).join('') || '<p class="suave peq">No hay coincidencias con unidades disponibles.</p>';
      raiz.querySelectorAll('#pr-ops button').forEach(b => b.onclick = () => { elegido = compById(b.dataset.id); pintarComp(); });
    };
    inp.oninput = ops;
    ops();
  };
  pintarComp();

  raiz.querySelectorAll('[data-tipo]').forEach(b => b.onclick = () => {
    tipo = b.dataset.tipo;
    raiz.querySelectorAll('[data-tipo]').forEach(x => x.classList.toggle('activo', x === b));
    $('#pr-miembro', raiz).classList.toggle('oculto', tipo !== 'miembro');
    $('#pr-externo', raiz).classList.toggle('oculto', tipo !== 'externo');
  });

  $('#f-pr', raiz).onsubmit = async e => {
    e.preventDefault();
    const err = $('#pr-error', raiz);
    err.textContent = '';
    if (!elegido) { err.textContent = 'Elige el componente que vas a prestar.'; return; }
    const c = compById(elegido.id) || elegido;
    const n = parseInt($('#pr-n', raiz).value, 10);
    if (!(n > 0)) { err.textContent = 'La cantidad debe ser al menos 1.'; return; }
    if (n > disponibles(c)) { err.textContent = `Solo hay ${disponibles(c)} disponibles.`; return; }
    const quien = tipo === 'miembro' ? $('#pr-quien', raiz).value : $('#pr-nombre', raiz).value.trim();
    if (!quien) { err.textContent = 'Escribe el nombre de quien se lo lleva.'; return; }
    try {
      await store.insert('loans', {
        id: uuid(), component_id: c.id, component_name: c.name, box: c.box, quantity: n,
        borrower_kind: tipo, borrower_name: quien,
        borrower_contact: tipo === 'externo' ? $('#pr-contacto', raiz).value.trim() : '',
        lent_by: S.me.name, lent_at: ahora(), due_at: $('#pr-hasta', raiz).value || null,
        returned_at: null, notes: $('#pr-notas', raiz).value.trim(),
      });
      const yo = quien === S.me.name;
      await registrar('prestamo', c, yo
        ? `se llevó ${n} × ${c.name} de la caja ${c.box ?? '—'}`
        : `prestó ${n} × ${c.name} a ${quien}${tipo === 'externo' ? ' (externo)' : ''} — sale de la caja ${c.box ?? '—'}`);
      cerrarHoja();
      toast('Préstamo registrado');
    } catch (ex) { err.textContent = ex.message; }
  };
}

function formCaja(b = null) {
  const raiz = abrirHoja(`
    <h2>${b ? `Editar caja ${b.number}` : 'Nueva caja'}</h2>
    <form id="f-caja-form">
      <label for="cj-n">Número</label>
      <input id="cj-n" class="campo" type="number" inputmode="numeric" min="1" required value="${b?.number ?? (Math.max(0, ...S.boxes.map(x => x.number)) + 1)}">
      <label for="cj-d">¿Qué hay o dónde está? <span class="suave">(opcional)</span></label>
      <input id="cj-d" class="campo" maxlength="140" placeholder="Ej: caja roja, estante de arriba — sensores" value="${esc(b?.description ?? '')}">
      <label>Foto de la caja <span class="suave">(opcional)</span></label>
      ${selectorFoto()}
      <p class="error" id="cj-error"></p>
      <div class="botones">
        ${b ? '<button type="button" class="btn peligro" id="cj-borrar">Eliminar caja</button>' : ''}
        <button type="button" class="btn" data-action="cerrar">Cancelar</button><button class="btn prim" id="cj-guardar">Guardar</button>
      </div>
    </form>`);
  const fotoSel = conectarSelectorFoto(raiz, b?.photo_url);
  $('#f-caja-form', raiz).onsubmit = async e => {
    e.preventDefault();
    const number = parseInt($('#cj-n', raiz).value, 10);
    const description = $('#cj-d', raiz).value.trim();
    if (!(number > 0)) return;
    const err = $('#cj-error', raiz), boton = $('#cj-guardar', raiz);
    err.textContent = '';
    if (number !== b?.number && cajaPorNum(number)) { err.textContent = `Ya existe la caja ${number}.`; return; }
    boton.disabled = true;
    try {
      const vieja = b?.photo_url;
      const datos = { number, description };
      if (fotoSel.nueva) { toast('Subiendo foto…'); datos.photo_url = await subirFoto(`caja-${number}`, fotoSel.nueva); }
      else if (fotoSel.quitada) datos.photo_url = null;
      if (b) {
        const antes = b.number;
        await store.update('boxes', antes, datos);
        if ('photo_url' in datos) {
          if (vieja) store.removePhoto(vieja).catch(() => {});
          await registrar('caja', null, `${!datos.photo_url ? 'quitó' : vieja ? 'cambió' : 'agregó'} la foto de la caja ${number}`);
        }
        if (number !== antes) await registrar('caja', null, `cambió el número de la caja ${antes} a ${number}`);
        cerrarHoja();
        location.hash = `caja/${number}`;
      } else {
        await store.insert('boxes', datos);
        await registrar('caja', null, `creó la caja ${number}${description ? ` (${description})` : ''}`);
        cerrarHoja();
      }
    } catch (ex) { err.textContent = ex.message; boton.disabled = false; }
  };
  const borrar = $('#cj-borrar', raiz);
  if (borrar) borrar.onclick = async () => {
    const n = S.components.filter(c => c.box === b.number).length;
    const r = await preguntar(`¿Eliminar la caja ${b.number}?`,
      n ? `Tiene <b>${n} componentes</b>. No se borran: quedarán en "Sin caja" hasta que les asignes otra.` : 'La caja está vacía.',
      [{ valor: true, texto: 'Sí, eliminar la caja', clase: 'peligro' }]);
    if (!r) return;
    try {
      await store.remove('boxes', b.number);
      if (b.photo_url) store.removePhoto(b.photo_url).catch(() => {});
      await registrar('caja', null, `eliminó la caja ${b.number}${n ? ` (${n} componentes quedaron sin caja)` : ''}`);
      cerrarHoja();
      location.hash = 'cajas';
    } catch (ex) { $('#cj-error', raiz).textContent = ex.message; }
  };
}

function hojaAjustes() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const instalada = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const permiso = 'Notification' in window ? Notification.permission : 'no';
  abrirHoja(`
    <h2>${esc(S.me.name)}</h2>
    <p class="suave" style="margin-top:-8px">Integrante del grupo${store.mode === 'demo' ? ' · modo demo' : ''}</p>

    <h3>Avisos</h3>
    <div class="tarjeta">
      ${permiso === 'granted' ? '<p style="margin:0">' + ico('check') + ' Los avisos están activados en este dispositivo.</p>'
        : permiso === 'denied' ? '<p style="margin:0">Bloqueaste los avisos. Actívalos desde los ajustes del navegador para este sitio.</p>'
        : permiso === 'no' ? `<p style="margin:0">Este navegador no permite avisos${ios && !instalada ? '. En iPhone primero instala la app (abajo) y ábrela desde el ícono.' : '.'}</p>`
        : '<p style="margin-top:0">Recibe un aviso cada vez que alguien agregue, saque o preste algo.</p><button class="btn acento ancho" data-action="activar-push">' + ico('campana') + ' Activar avisos</button>'}
    </div>

    <h3>Instalar en el celular</h3>
    <div class="tarjeta peq">
      ${instalada ? ico('check') + ' Ya estás usando la app instalada.'
        : S.installEvt ? '<button class="btn prim ancho" data-action="instalar">' + ico('movil') + ' Instalar app</button>'
        : ios ? 'En iPhone: abre este enlace en <b>Safari</b>, toca el botón <b>Compartir</b> (cuadro con flecha) → <b>Agregar a pantalla de inicio</b>.'
        : 'En Android: abre el menú <b>⋮</b> de Chrome → <b>Instalar app</b> (o "Agregar a la pantalla principal").'}
    </div>

    <h3>Enlace para personas de afuera</h3>
    ${seccionEnlace()}

    <h3>Fichas técnicas</h3>
    <div class="tarjeta peq" id="lote-fichas"><p class="suave" style="margin:0">Contando…</p></div>

    <h3>Datos</h3>
    <div class="botones" style="margin-top:0">
      <button class="btn" data-action="exportar">${ico('descargar')} Descargar inventario (Excel/CSV)</button>
    </div>

    <div class="botones">
      ${store.mode === 'demo' ? '<button class="btn" data-action="reiniciar-demo">Reiniciar datos de prueba</button>' : ''}
      <button class="btn peligro" data-action="salir">Cerrar sesión</button>
      <button class="btn prim" data-action="cerrar">Listo</button>
    </div>`);
  pintarLote();
}

// ------------------------------------------------------------ enlace público
const enlaceActivo = () => S.public_links.find(l => l.active);
const urlPublica = token => `${new URL('publico.html', location.href).href.split('#')[0]}#${token}`;

function seccionEnlace() {
  const l = enlaceActivo();
  if (!l) return `<div class="tarjeta peq">
      <p style="margin-top:0">Crea un enlace para compañeros o profesores: con él ven lo que hay disponible y piden prestado. <b>No pueden cambiar nada</b>, no ven las cajas ni quién tiene qué. Las solicitudes llegan a «Préstamos».</p>
      <button class="btn acento ancho" data-action="crear-enlace">${ico('enlace')} Crear enlace</button></div>`;
  return `<div class="tarjeta peq">
      <p style="margin-top:0">${ico('check')} Enlace activo (lo creó ${esc(l.created_by || '—')} ${hace(l.created_at)}). Quien lo tenga ve lo disponible y puede pedir prestado.</p>
      <input class="campo" readonly value="${esc(urlPublica(l.token))}" onclick="this.select()">
      <div class="botones">
        <button class="btn prim" data-action="compartir-enlace">${ico('compartir')} Compartir</button>
        <button class="btn" data-action="copiar-enlace">${ico('copiar')} Copiar</button>
        <button class="btn peligro" data-action="desactivar-enlace">Desactivar</button>
      </div></div>`;
}

function nuevoToken() {
  const b = crypto.getRandomValues(new Uint8Array(15));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ------------------------------------------------------------ notificaciones push
function b64aBytes(b64) {
  const s = (b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
}
async function activarPush(silencioso = false) {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) {
    if (!silencioso) toast('Este navegador no permite avisos. En iPhone, instala primero la app en la pantalla de inicio.', 'error');
    return;
  }
  const permiso = silencioso ? Notification.permission : await Notification.requestPermission();
  if (permiso !== 'granted') { if (!silencioso) toast('No se dieron permisos para avisos.', 'error'); return; }
  if (store.mode === 'demo') { if (!silencioso) toast('Avisos activados (en demo solo llegan entre pestañas de este equipo).'); render(); return; }
  if (!CONFIG.VAPID_PUBLIC_KEY || !('PushManager' in window)) {
    if (!silencioso) toast('Avisos dentro de la app activados. (Falta configurar la clave para avisos con la app cerrada.)');
    return;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64aBytes(CONFIG.VAPID_PUBLIC_KEY) });
    await store.upsert('push_subscriptions', { endpoint: sub.endpoint, user_email: S.me.email, subscription: sub.toJSON() });
    if (!silencioso) { toast('Avisos activados en este dispositivo'); render(); }
  } catch (e) {
    console.error(e);
    if (!silencioso) toast('No se pudieron activar los avisos: ' + e.message, 'error');
  }
}

function registrarSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW', e));
  navigator.serviceWorker.addEventListener('message', e => { if (e.data?.ir) location.hash = e.data.ir; });
}

function exportarCSV() {
  const filas = [['Componente', 'Otros nombres', 'Categoría', 'Caja', 'Descripción caja', 'Total', 'En caja', 'Apartados', 'Prestados', 'Quién lo tiene', 'Descripción', 'Registrado por']];
  for (const c of [...S.components].sort((a, b) => (a.box || 0) - (b.box || 0) || a.name.localeCompare(b.name, 'es'))) {
    const pres = S.loans.filter(l => l.component_id === c.id && !l.returned_at);
    filas.push([c.name, (c.aliases || []).join(' / '), c.category, c.box ?? '', cajaPorNum(c.box)?.description ?? '', c.quantity, enCaja(c),
      apartadas(c.id), prestadas(c.id), pres.map(l => `${l.borrower_name} (${l.quantity})`).join(' / '), c.notes, c.created_by ?? '']);
  }
  const csv = '﻿' + filas.map(f => f.map(x => `"${String(x ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `inventario-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ------------------------------------------------------------ acciones (clics)
const acciones = {
  cerrar: cerrarHoja,
  'cerrar-ir': () => { $('#sheet').classList.add('oculto'); document.body.style.overflow = ''; },
  nuevo: el => formComponente(null, { nombre: el.dataset.nombre, caja: el.dataset.caja }),
  editar: el => formComponente(compById(el.dataset.id)),
  ajustar: el => formAjustar(compById(el.dataset.id), el.dataset.modo),
  prestar: el => formPrestamo(el.dataset.id || null),
  'nueva-caja': () => formCaja(),
  'editar-caja': el => formCaja(cajaPorNum(+el.dataset.n)),
  ajustes: hojaAjustes,
  cat: el => { S.cat = el.dataset.cat; render(); },
  'loan-tab': el => { S.loanTab = el.dataset.tab; render(); },
  'ver-foto': el => verFoto((el.dataset.n ? cajaPorNum(+el.dataset.n) : compById(el.dataset.id))?.photo_url),
  'cambiar-foto': el => $(el.dataset.fuente === 'galeria' ? '#foto-galeria' : '#foto-camara')?.click(),
  'compartir-compras': el => compartirCompras(S.projects.find(p => p.id === el.dataset.id)),
  'proyecto-a-lista': el => proyectoALista(S.projects.find(p => p.id === el.dataset.id)),
  'agregar-compra': el => formCompra(null, { nombre: el.dataset.nombre }),
  'editar-compra': el => formCompra(S.shopping.find(x => x.id === el.dataset.id)),
  'sugerencia-compra': async el => {
    const c = compById(el.dataset.id);
    await intentar(() => agregarCompra({ name: c.name, quantity: faltaParaMinimo(c), notes: '', component_id: c.id }));
  },
  comprado: el => marcarComprado(S.shopping.find(x => x.id === el.dataset.id)),
  'quitar-compra': async el => {
    const x = S.shopping.find(y => y.id === el.dataset.id);
    const r = await preguntar('¿Quitar de la lista?', `${x.quantity} × <b>${esc(x.name)}</b> sale de la lista de compras (no se compró).`, [{ valor: true, texto: 'Sí, quitar', clase: 'peligro' }]);
    if (r) await intentar(() => store.remove('shopping', x.id));
  },
  'compartir-lista': () => compartirTexto(['Lista de compras:', ...porComprar().map(x => `- ${x.quantity} × ${x.name}${x.notes ? ` (${x.notes})` : ''}`)].join('\n')),
  'calc-nb': el => calcCambiarBandas(+el.dataset.nb),
  'calc-tab': el => { S.calcTab = el.dataset.t; render(); },
  'calc-set': el => { S.cv[el.dataset.k] = el.dataset.v; render(); },
  'calc-limpiar': el => { for (const k of Object.keys(S.cv)) if (k.startsWith(el.dataset.pre)) delete S.cv[k]; render(); },
  'precio-compra': el => marcarComprado(S.shopping.find(x => x.id === el.dataset.id), true),
  'compartir-gastos': () => compartirTexto(textoGastos()),
  recordar: el => recordar(S.loans.find(x => x.id === el.dataset.id)),
  apartar: el => formApartar(compById(el.dataset.id)),
  'apartado-usado': el => soltarApartado(S.reservations.find(x => x.id === el.dataset.id), 'usado'),
  'apartado-soltar': el => soltarApartado(S.reservations.find(x => x.id === el.dataset.id), 'soltado'),
  'apartar-proyecto': el => apartarProyecto(S.projects.find(p => p.id === el.dataset.id)),
  'soltar-proyecto': el => soltarProyecto(S.projects.find(p => p.id === el.dataset.id)),
  'revisar-caja': el => { empezarRevision(+el.dataset.n); location.hash = `revisar/${el.dataset.n}`; },
  'rev-ok': () => contar(enCaja(compById(S.revision.ids[S.revision.i]))),
  'rev-no': () => contar(0),
  'rev-saltar': () => contar('saltado'),
  'rev-otra': () => { $('#rev-otra').classList.remove('oculto'); $('#rev-n').focus(); },
  'rev-guardar-n': () => {
    const n = parseInt($('#rev-n').value, 10);
    if (!(n >= 0)) { toast('Escribe cuántos hay (0 o más).', 'error'); return; }
    contar(n);
  },
  'rev-ant': () => { S.revision.i = Math.max(0, S.revision.i - 1); render(); },
  'rev-fin': () => terminarRevision(),
  'lote-fichas': () => loteFichas().catch(e => { toast(e.message, 'error'); if (S.lote) S.lote.corriendo = false; pintarLote(); }),
  'lote-parar': () => { if (S.lote) S.lote.parar = true; toast('Se para después de la que está armando.'); },
  'calc-color': el => { S.calc.sel[+el.dataset.b] = +el.dataset.c; pintarCalc(); },
  'calc-desde': el => {
    const nb = +el.dataset.nb, b = R.bandasDeValor(+el.dataset.ohm, nb);
    if (b) S.calc = { nb, sel: b.sel };
    S.calcTab = 'res';
    location.hash = 'calculadora';
  },
  'generar-ficha': el => generarFicha(el.dataset.id),
  'aprobar-solicitud': el => formAprobar(S.loan_requests.find(r => r.id === el.dataset.id)),
  'rechazar-solicitud': async el => {
    const r = S.loan_requests.find(x => x.id === el.dataset.id);
    const ok = await preguntar('¿No se le puede prestar?', `${esc(r.requester_name)} pidió ${r.quantity} × <b>${esc(r.component_name)}</b>. Queda marcada como «no se prestó». Avísale por su contacto: ${esc(r.requester_contact)}.`,
      [{ valor: true, texto: 'Sí, no se puede', clase: 'peligro' }]);
    if (!ok) return;
    await intentar(async () => {
      await store.update('loan_requests', r.id, { status: 'rechazada', handled_by: S.me.name, handled_at: ahora() });
      await registrar('solicitud', { id: r.component_id, name: r.component_name }, `respondió que no se le puede prestar ${r.component_name} a ${r.requester_name}`);
    });
  },
  'crear-enlace': async () => {
    await intentar(async () => {
      await store.insert('public_links', { token: nuevoToken(), active: true, created_by: S.me.name });
      S.public_links = await store.list('public_links');
      await registrar('enlace', null, 'creó un enlace para que personas de afuera vean lo disponible y pidan prestado');
    });
    hojaAjustes();
  },
  'compartir-enlace': () => compartirTexto(`Mira lo que tenemos en el inventario de componentes y pide prestado aquí: ${urlPublica(enlaceActivo().token)}`),
  'copiar-enlace': async () => {
    try { await navigator.clipboard.writeText(urlPublica(enlaceActivo().token)); toast('Enlace copiado'); }
    catch { toast('No se pudo copiar: mantén presionado el enlace y cópialo.', 'error'); }
  },
  'desactivar-enlace': async () => {
    const r = await preguntar('¿Desactivar el enlace?', 'Quien lo tenga ya no podrá ver el inventario ni pedir prestado. Después puedes crear uno nuevo (será otro enlace distinto).',
      [{ valor: true, texto: 'Sí, desactivar', clase: 'peligro' }]);
    if (!r) return;
    await intentar(async () => {
      await store.update('public_links', enlaceActivo().token, { active: false });
      S.public_links = await store.list('public_links');
      await registrar('enlace', null, 'desactivó el enlace para personas de afuera');
    });
    hojaAjustes();
  },
  'borrar-proyecto': async el => {
    const r = await preguntar('¿Eliminar este proyecto?', 'Se borra la revisión de la IA. Los componentes no se tocan (lo que estaba apartado para él queda libre).', [{ valor: true, texto: 'Sí, eliminar', clase: 'peligro' }]);
    if (!r) return;
    for (const a of S.reservations.filter(x => x.project_id === el.dataset.id && !x.released_at))
      await store.update('reservations', a.id, { released_at: ahora(), release_kind: 'soltado' }).catch(() => {});
    await intentar(() => store.remove('projects', el.dataset.id));
    S.projects = S.projects.filter(p => p.id !== el.dataset.id);
    location.hash = 'proyectos';
  },
  'activar-push': () => activarPush(false),
  exportar: exportarCSV,
  'no-instalar': () => { localStorage.setItem('inv-no-instalar', '1'); render(); },
  instalar: async () => {
    if (S.installEvt) { S.installEvt.prompt(); await S.installEvt.userChoice; S.installEvt = null; render(); }
    else hojaAjustes();
  },
  'elegir-usuario': el => pantallaAcceso('', el.dataset.nombre),
  'entrar-demo': async el => { S.me = await store.signIn(DEMO_MIEMBROS.find(m => m.name === el.dataset.nombre).email); await entrar(); },
  salir: async () => {
    const r = await preguntar('¿Cerrar sesión?', 'Tendrás que volver a entrar con tu contraseña.', [{ valor: true, texto: 'Cerrar sesión', clase: 'peligro' }]);
    if (!r) return;
    await store.signOut(); S.me = null;
    $('#sheet').classList.add('oculto'); document.body.style.overflow = '';
    location.hash = '';
    pantallaAcceso();
  },
  'reiniciar-demo': async () => {
    const r = await preguntar('¿Reiniciar la demo?', 'Se borran los datos de prueba y vuelven los de ejemplo.', [{ valor: true, texto: 'Reiniciar', clase: 'peligro' }]);
    if (!r) return;
    localStorage.removeItem('inv-demo-datos');
    location.reload();
  },
  eliminar: async el => {
    const c = compById(el.dataset.id);
    const pres = prestadas(c.id);
    const r = await preguntar(`¿Eliminar ${c.name}?`,
      `Se borra la ficha completa (${c.quantity} u. en ${nombreCaja(c.box).toLowerCase()}), con sus observaciones y foto.${pres ? `<br><br>${ico('alerta')} Hay <b>${pres} prestados</b>; el registro del préstamo se conserva.` : ''}<br><br>Si solo se gastaron, mejor usa <b>"Saqué / gasté"</b> para dejarlo en 0 y que se sepa que se acabó.`,
      [{ valor: true, texto: 'Sí, eliminar', clase: 'peligro' }]);
    if (!r) return;
    await intentar(async () => {
      await store.remove('components', c.id);
      if (c.photo_url) store.removePhoto(c.photo_url).catch(() => {});
      await registrar('elimino', { id: null, name: c.name }, `eliminó ${c.name} (${c.quantity} u.) de la ${nombreCaja(c.box).toLowerCase()}`);
      location.hash = 'inventario';
      toast('Eliminado');
    });
  },
  'borrar-obs': async el => {
    const r = await preguntar('¿Borrar la observación?', '', [{ valor: true, texto: 'Borrar', clase: 'peligro' }]);
    if (r) await intentar(() => store.remove('observations', el.dataset.id));
  },
  devolver: async el => {
    const l = S.loans.find(x => x.id === el.dataset.id);
    const r = await preguntar('¿Ya lo devolvió?', `${esc(l.borrower_name)} devuelve ${l.quantity} × <b>${esc(l.component_name)}</b>.<br>Guárdalo de nuevo en la <b>${nombreCaja(l.box).toLowerCase()}</b>.`,
      [{ valor: true, texto: 'Sí, ya está en su caja', clase: 'prim' }]);
    if (!r) return;
    await intentar(async () => {
      await store.update('loans', l.id, { returned_at: ahora() });
      await registrar('devolucion', { id: l.component_id, name: l.component_name },
        `registró que ${l.borrower_name} devolvió ${l.quantity} × ${l.component_name} — vuelve a la ${nombreCaja(l.box).toLowerCase()}`);
      toast('Devolución registrada');
    });
  },
};

document.addEventListener('click', e => {
  const go = e.target.closest('[data-go]');
  if (go) { location.hash = go.dataset.go; return; }
  const a = e.target.closest('[data-action]');
  if (a && acciones[a.dataset.action]) {
    if (a.tagName === 'A' && a.dataset.action !== 'cerrar-ir') e.preventDefault();
    acciones[a.dataset.action](a);
  }
});
document.addEventListener('change', e => {
  if (e.target.dataset?.cambio === 'gastos-mes') { S.gastosMes = e.target.value; render(); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'rev-n') { e.preventDefault(); acciones['rev-guardar-n'](); return; } if (e.key === 'Escape' && !$('#sheet').classList.contains('oculto')) cerrarHoja(); });

boot();
