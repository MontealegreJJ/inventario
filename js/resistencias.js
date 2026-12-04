// Código de colores de resistencias (norma IEC 60062): de colores a valor y al revés.

// d: dígito · m: multiplicador · t: tolerancia (%) · tc: coeficiente de temperatura (ppm/K)
export const COLORES = [
  { n: 'Negro', hex: '#1b1b1b', d: 0, m: 1, tc: 250 },
  { n: 'Café', hex: '#7b4a21', d: 1, m: 10, t: 1, tc: 100 },
  { n: 'Rojo', hex: '#d32f2f', d: 2, m: 100, t: 2, tc: 50 },
  { n: 'Naranja', hex: '#f57c00', d: 3, m: 1e3, t: 0.05, tc: 15 },
  { n: 'Amarillo', hex: '#fdd835', d: 4, m: 1e4, t: 0.02, tc: 25 },
  { n: 'Verde', hex: '#388e3c', d: 5, m: 1e5, t: 0.5, tc: 20 },
  { n: 'Azul', hex: '#1e88e5', d: 6, m: 1e6, t: 0.25, tc: 10 },
  { n: 'Violeta', hex: '#8e24aa', d: 7, m: 1e7, t: 0.1, tc: 5 },
  { n: 'Gris', hex: '#8d8d8d', d: 8, m: 1e8, t: 0.05, tc: 1 },
  { n: 'Blanco', hex: '#f4f4f4', d: 9, m: 1e9 },
  { n: 'Dorado', hex: '#c9a227', m: 0.1, t: 5 },
  { n: 'Plateado', hex: '#c0c0c0', m: 0.01, t: 10 },
];
const IDX = Object.fromEntries(COLORES.map((c, i) => [c.n, i]));

// Qué hace cada banda según cuántas tiene la resistencia.
export function papeles(nb) {
  const dig = nb >= 5 ? 3 : 2;
  const p = Array.from({ length: dig }, (_, i) => ({ tipo: 'd', nombre: `${i + 1}.ª banda`, que: `${['1.er', '2.º', '3.er'][i]} dígito` }));
  p.push({ tipo: 'm', nombre: `${dig + 1}.ª banda`, que: 'multiplicador' });
  if (nb >= 4) p.push({ tipo: 't', nombre: `${dig + 2}.ª banda`, que: 'tolerancia' });
  if (nb === 6) p.push({ tipo: 'tc', nombre: '6.ª banda', que: 'temperatura' });
  return p;
}

// Colores que se pueden elegir en cada tipo de banda.
export function opciones(tipo, primera = false) {
  return COLORES.map((c, i) => ({ ...c, i })).filter(c =>
    tipo === 'd' ? c.d !== undefined && !(primera && c.d === 0)
      : tipo === 'm' ? c.m !== undefined
      : tipo === 't' ? c.t !== undefined
      : c.tc !== undefined);
}

// Valor de una lista de índices de color.
export function valorDeBandas(sel, nb) {
  const pp = papeles(nb);
  let dig = '', mult = 1, tol = 20, tc = null;
  pp.forEach((p, k) => {
    const c = COLORES[sel[k]];
    if (!c) return;
    if (p.tipo === 'd') dig += c.d;
    else if (p.tipo === 'm') mult = c.m;
    else if (p.tipo === 't') tol = c.t;
    else tc = c.tc;
  });
  return { ohm: redondear(+dig * mult), tol, tc };
}

const redondear = v => +v.toPrecision(12);

// Colores para un valor en ohmios. Si no se puede exacto con esas bandas, usa el más cercano.
export function bandasDeValor(ohm, nb, tol = null) {
  if (!(ohm > 0)) return null;
  const dig = nb >= 5 ? 3 : 2;
  let e = Math.floor(Math.log10(ohm) + 1e-9) - (dig - 1);
  let mant = Math.round(ohm / 10 ** e);
  if (mant >= 10 ** dig) { mant /= 10; e += 1; }
  if (e < -2 || e > 9) return null;
  const sel = String(mant).padStart(dig, '0').split('').map(Number);
  const multIdx = e === -1 ? IDX.Dorado : e === -2 ? IDX.Plateado : e;
  const res = [...sel, multIdx];
  if (nb >= 4) res.push(COLORES.findIndex(c => c.t === (tol ?? (nb >= 5 ? 1 : 5))));
  if (nb === 6) res.push(IDX['Café']);
  const exacto = Math.abs(redondear(mant * 10 ** e) - ohm) / ohm < 1e-9;
  return { sel: res, exacto, ohm: redondear(mant * 10 ** e) };
}

// 4700 → "4,7 kΩ"
export function formatoOhm(v) {
  if (v == null || !isFinite(v)) return '—';
  const [div, u] = v >= 1e9 ? [1e9, 'GΩ'] : v >= 1e6 ? [1e6, 'MΩ'] : v >= 1e3 ? [1e3, 'kΩ'] : [1, 'Ω'];
  return `${String(+(v / div).toPrecision(4)).replace('.', ',')} ${u}`;
}

// Lo que escribe la gente: "4k7", "4,7k", "4.7 kΩ", "470", "1M", "2R2", "10 kohm".
export function ohmDeTexto(s) {
  const t = String(s || '').trim().replace(/\s+/g, '').replace(/ohm(io)?s?|Ω/gi, '');
  if (!t) return null;
  const pref = { r: 1, k: 1e3, m: 1e6, g: 1e9 };
  let m = t.match(/^(\d+)([rkmg])(\d+)$/i);
  if (m) return redondear(parseFloat(`${m[1]}.${m[3]}`) * pref[m[2].toLowerCase()]);
  m = t.match(/^(\d+(?:[.,]\d+)?)([rkmg])?$/i);
  if (m) return redondear(parseFloat(m[1].replace(',', '.')) * (m[2] ? pref[m[2].toLowerCase()] : 1));
  return null;
}

// Valor escrito en el nombre de una ficha: "Resistencia 1/2 W 1,2 kΩ" → 1200.
export function ohmDeNombre(nombre) {
  const m = String(nombre || '').match(/(\d+(?:[.,]\d+)?)\s*([kKMG])?\s*Ω/);
  if (m) return redondear(parseFloat(m[1].replace(',', '.')) * ({ k: 1e3, K: 1e3, M: 1e6, G: 1e9 }[m[2]] || 1));
  // Sin «Ω»: "Resistencia 10k", "Resistencia 4k7", "Resistencia 220 ohm".
  const t = String(nombre || '').match(/(?:^|\s)(\d+(?:[.,]\d+)?[kKMR]?\d*)(?:\s*ohm(?:io)?s?)?(?=\s|$)/i);
  return t ? ohmDeTexto(t[1]) : null;
}

// Dibujo de la resistencia con sus bandas (SVG).
export function dibujo(sel, nb) {
  const ancho = 260, x0 = 60, x1 = 200;
  const cuerpo = nb >= 5 ? '#7fb3e0' : '#e3c79a';
  const n = sel.length;
  // bandas repartidas; la de tolerancia un poco separada
  const separada = nb >= 4 ? 1 : 0;
  const paso = (x1 - x0 - 40) / Math.max(1, n - 1 + separada * 0.8);
  const xs = sel.map((_, k) => x0 + 20 + paso * k + (separada && k >= (nb === 6 ? n - 2 : n - 1) ? paso * 0.8 : 0));
  return `<svg viewBox="0 0 ${ancho} 70" class="dibujo-res" role="img" aria-label="Resistencia de ${n} bandas">
    <line x1="4" y1="35" x2="${x0}" y2="35" stroke="#9aa0a6" stroke-width="4" stroke-linecap="round"/>
    <line x1="${x1}" y1="35" x2="${ancho - 4}" y2="35" stroke="#9aa0a6" stroke-width="4" stroke-linecap="round"/>
    <rect x="${x0 - 6}" y="12" width="${x1 - x0 + 12}" height="46" rx="20" fill="${cuerpo}"/>
    ${sel.map((ci, k) => `<rect x="${xs[k] - 5}" y="12" width="10" height="46" fill="${COLORES[ci]?.hex || 'transparent'}" stroke="rgba(0,0,0,.25)" stroke-width="0.5"/>`).join('')}
  </svg>`;
}
