// Calculadoras de electrónica (aparte de la de resistencias por colores).
// Cada una pinta su panel dentro de "el" y recalcula al escribir.
// ctx: { S, esc, tarjetaComp, disponibles, R }
import * as R from './resistencias.js';

// ---------------------------------------------------------------- números
// Acepta coma o punto decimal: "3,3" → 3.3. Vacío → null.
export function num(s) {
  const t = String(s ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}
const f = (n, dec = 2) => n.toLocaleString('es-CO', { maximumFractionDigits: dec });
// Con 3 cifras significativas.
const sig = n => f(Number(n.toPrecision(3)), 6);
export const voltios = v => `${sig(v)} V`;
export const amperios = a => (Math.abs(a) < 1 ? `${sig(a * 1000)} mA` : `${sig(a)} A`);
export const vatios = w => (Math.abs(w) < 1 ? `${sig(w * 1000)} mW` : `${sig(w)} W`);
export const ohmios = o => R.formatoOhm(Number(o.toPrecision(3)));

// ---------------------------------------------------------------- serie E12
export const E12 = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
export const valoresE12 = (desde = 10, hasta = 1e6) => {
  const xs = [];
  for (let d = 1; d <= 1e6; d *= 10) for (const m of E12) { const v = Math.round(m * d * 100) / 100; if (v >= desde && v <= hasta) xs.push(v); }
  return xs;
};
// Valor comercial igual o más grande (para limitar corriente, siempre hacia arriba).
export function e12Arriba(ohm) {
  return valoresE12(1, 1e7).find(v => v >= ohm * 0.999) ?? null;
}
// Potencia comercial de resistencia que aguanta con margen (el doble).
const POTENCIAS = [[0.125, '1/8 W'], [0.25, '1/4 W'], [0.5, '1/2 W'], [1, '1 W'], [2, '2 W'], [5, '5 W'], [10, '10 W']];
export const potenciaComercial = w => (POTENCIAS.find(([p]) => p >= w * 2) || [null, 'más de 10 W (mejor otro circuito)'])[1];

// ---------------------------------------------------------------- LED
export const LEDS = [
  { n: 'Rojo', vf: 2.0, c: '#e5484d' }, { n: 'Amarillo', vf: 2.1, c: '#f5c518' }, { n: 'Naranja', vf: 2.1, c: '#f08a24' },
  { n: 'Verde', vf: 2.2, c: '#30a46c' }, { n: 'Azul', vf: 3.1, c: '#3e63dd' }, { n: 'Blanco', vf: 3.1, c: '#e8e8e8' },
  { n: 'Infrarrojo', vf: 1.3, c: '#7a2e2e' },
];
export function led(vs, vf, ma, cuantos = 1) {
  const vled = vf * cuantos;
  if (!(vs > 0) || !(vf > 0) || !(ma > 0)) return null;
  if (vled >= vs) return { error: `Con ${voltios(vs)} no alcanza: ${cuantos > 1 ? `los ${cuantos} LED en serie necesitan` : 'el LED necesita'} ${voltios(vled)}. Usa una fuente de más voltaje${cuantos > 1 ? ' o menos LED en serie' : ''}.` };
  const i = ma / 1000;
  const r = (vs - vled) / i;
  const rc = e12Arriba(r);
  const ireal = (vs - vled) / rc;
  const p = ireal * ireal * rc;
  return { r, rc, ireal, p, pot: potenciaComercial(p) };
}

// ---------------------------------------------------------------- Ohm
// datos: { v, i (A), r, p } con al menos dos; usa los dos últimos que escribió.
export function ohm(d, orden) {
  const dos = orden.filter(k => d[k] != null && d[k] > 0).slice(-2);
  if (dos.length < 2) return null;
  const k = dos.sort().join('');
  let { v, i, r, p } = Object.fromEntries(dos.map(x => [x, d[x]]));
  switch (k) {
    case 'iv': r = v / i; p = v * i; break;
    case 'rv': i = v / r; p = v * i; break;
    case 'pv': i = p / v; r = v / i; break;
    case 'ir': v = i * r; p = v * i; break;
    case 'ip': v = p / i; r = v / i; break;
    case 'pr': v = Math.sqrt(p * r); i = v / r; break;
    default: return null;
  }
  return { v, i, r, p, usados: dos };
}

// ---------------------------------------------------------------- divisor
export const vout = (vin, r1, r2) => vin * r2 / (r1 + r2);
// Mejor par (R1 arriba, R2 abajo) para sacar "meta" desde "vin" con los valores dados.
export function mejorPar(vin, meta, valores, maxR = 1e6, minR = 1e3) {
  let mejor = null;
  for (const r1 of valores) for (const r2 of valores) {
    const tot = r1 + r2;
    if (tot < minR || tot > maxR) continue;
    const vo = vout(vin, r1, r2);
    const err = Math.abs(vo - meta) / meta;
    // Ante el mismo error, prefiere resistencias de 1k a 100k (ni mucha corriente ni mucho ruido).
    const castigo = (tot < 2e3 || tot > 2e5) ? 0.0005 : 0;
    if (!mejor || err + castigo < mejor.score) mejor = { r1, r2, vo, err, score: err + castigo };
  }
  return mejor;
}

// ---------------------------------------------------------------- capacitores
export const TOLERANCIAS_CAP = {
  B: '±0,1 pF', C: '±0,25 pF', D: '±0,5 pF', F: '±1 %', G: '±2 %', J: '±5 %', K: '±10 %', M: '±20 %', Z: '+80 % / −20 %',
};
// "104", "104K", "4R7", "2A104J" → { pf, tol }
export function capDeCodigo(texto) {
  const t = String(texto || '').trim().toUpperCase().replace(/\s/g, '');
  let m = t.match(/^(?:\d[A-Z])?(\d)R(\d)([BCDFGJKMZ])?$/);
  if (m) return { pf: Number(`${m[1]}.${m[2]}`), tol: m[3] || null };
  m = t.match(/^(?:\d[A-Z])?(\d{2})(\d)([BCDFGJKMZ])?$/);
  if (m) {
    const mult = +m[2];
    if (mult > 6 && mult < 8) return null;
    // 8 y 9 son ×0,01 y ×0,1 en el código EIA.
    const factor = mult === 8 ? 0.01 : mult === 9 ? 0.1 : 10 ** mult;
    return { pf: +m[1] * factor, tol: m[3] || null };
  }
  m = t.match(/^(\d{1,2})([BCDFGJKMZ])?$/);   // "22" = 22 pF
  if (m) return { pf: +m[1], tol: m[2] || null };
  return null;
}
// "100n", "0,1u", "10uF", "4.7 nF", "22p", "1000µF" → pF
export function capDeTexto(texto) {
  const t = String(texto || '').trim().replace(',', '.').replace(/\s/g, '').replace(/µ/g, 'u').replace(/f$/i, '');
  let m = t.match(/^(\d+(?:\.\d+)?)([pnum])$/i);
  if (m) return +m[1] * { p: 1, n: 1e3, u: 1e6, m: 1e9 }[m[2].toLowerCase()];
  m = t.match(/^(\d+)([pnu])(\d+)$/i);          // "4n7" = 4,7 nF
  if (m) return Number(`${m[1]}.${m[3]}`) * { p: 1, n: 1e3, u: 1e6 }[m[2].toLowerCase()];
  return null;
}
export function codigoDeCap(pf) {
  if (!(pf > 0)) return null;
  if (pf < 10) return Number.isInteger(pf) ? String(pf) : String(Math.round(pf * 10) / 10).replace('.', 'R');
  let mult = 0, x = pf;
  while (x >= 100 && mult < 9) { x /= 10; mult++; }
  const dos = Math.round(x);
  if (dos >= 100) { mult++; return `${Math.round(dos / 10)}${mult}`; }
  return mult === 0 ? String(dos) : `${dos}${mult}`;
}
export function formatoCap(pf) {
  if (pf >= 1e6) return `${f(pf / 1e6, 3)} µF`;
  if (pf >= 1e3) return `${f(pf / 1e3, 3)} nF`;
  return `${f(pf, 3)} pF`;
}
// Valor que tiene un capacitor del inventario, según su nombre ("Capacitor 104", "100nF", "10uF 25V").
export function capDeNombre(nombre) {
  const t = String(nombre || '');
  const m1 = t.match(/(\d+(?:[.,]\d+)?)\s*([pnuµ])\s*F/i);
  if (m1) return capDeTexto(m1[1] + m1[2]);
  const m2 = t.match(/(\d+[pnu]\d+)/i);
  if (m2) return capDeTexto(m2[1]);
  const m3 = t.match(/(?:^|[^\dA-Za-z.,])(\d{3})(?:[JKM])?(?:[^\d.,]|$)/);
  if (m3) return capDeCodigo(m3[1])?.pf ?? null;
  return null;
}

// ---------------------------------------------------------------- batería
export const BATERIAS = [
  { n: 'Pila AA', mah: 2000 }, { n: 'Pila AAA', mah: 1000 }, { n: '9 V', mah: 500 }, { n: '18650', mah: 2600 },
  { n: 'LiPo 1000', mah: 1000 }, { n: 'CR2032', mah: 220 }, { n: 'Power bank', mah: 10000 },
];
export const CONSUMOS = [
  { n: 'Arduino Uno', ma: 50 }, { n: 'ESP32 con WiFi', ma: 120 }, { n: 'LED', ma: 20 }, { n: 'Servo SG90 moviéndose', ma: 250 },
];
export function duracionTexto(h) {
  if (h < 1) return `${Math.round(h * 60)} minutos`;
  if (h < 48) return `${f(h, 1)} horas`;
  return `${f(h / 24, 1)} días`;
}
