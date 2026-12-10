// =====================================================================
// plan2d.js — PLANOS 2D (SVG generado en el navegador, sin dependencias)
// Distribuidora de bebidas + kiosco — San Vicente, Córdoba
//
//   import * as layout from './layout.js';
//   import { createPlanView } from './plan2d.js';
//   const plano = createPlanView(document.querySelector('#plano'), {
//     layout, photos, mode: 'proposal',
//     onPhotoClick: (foto) => {}, onZoneClick: (zona, modo) => {}, onItemClick: (item) => {},
//   });
//   plano.setMode('existing');  plano.setCameraMarker(x, z, rumboRad);  plano.exportSVG();
//   plano.setOptions({ level: 1 });   // planta alta (sólo en la propuesta); 0 = planta baja
//   plano.setOptions({ dims: false }); // oculta las cotas (alias: showDims)
//
// Coordenadas: las de layout.js, en METROS. x = este (+), z = sur (+), z = 0 = línea municipal.
// En el SVG z va directo a y (y hacia abajo), así que el NORTE QUEDA ARRIBA.
// Todo lo que está antes de createPlanView() es puro (sin DOM) y se puede testear en Node.
// =====================================================================

export const COLORS = Object.freeze({
  bg: '#121315',
  wall: '#ecebe6',
  text: '#d9d6cf',
  dim: '#8f8b84',
  accent: '#f5a524',
  grass: '#5f7d4f',
  glass: '#7fc7d9',
  ink2: '#aaa59c',
  ink3: '#6f6b65',
  line: '#2b2d31',
  line2: '#3b3d42',
  curb: '#4a4c51',
  road: '#0b0c0e',
  walk: '#1a1b1e',
  block: '#17181b',
  bldg: '#1e1f23',
  itemFill: '#1f2125',
  itemLine: '#b5b0a6',
  wood: '#a47a52',
  rival: '#e0675a',
  stage2: '#b9a3e6', // Etapa 2: borde punteado, tinte y rayado de muros (lavanda, no choca con el acento)
});
const C = COLORS;
export const FONT = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
export const MODES = Object.freeze(['block', 'existing', 'proposal']);
export const MODE_INFO = Object.freeze({
  block: { title: 'M&L — La cuadra', sheet: 'U-01', short: 'La cuadra' },
  existing: { title: 'M&L — Planta estado actual (relevamiento 03/12/2026)', sheet: 'P-01', short: 'Estado actual' },
  proposal: { title: 'M&L — Planta propuesta', sheet: 'P-02', short: 'Propuesta' },
});
/** Niveles del plano: 0 = planta baja, 1 = planta alta (sólo existe en la propuesta). */
export const LEVELS = Object.freeze([0, 1]);
export const LEVEL_INFO = Object.freeze({
  1: { title: 'M&L — Planta alta propuesta (Etapa 2)', sheet: 'P-03', short: 'Planta alta' },
});
/** Rótulo de la hoja según modo y nivel. */
export const sheetInfo = (mode, level = 0) =>
  (mode === 'proposal' && level === 1 ? LEVEL_INFO[1] : MODE_INFO[mode] ?? MODE_INFO.proposal);

// Pisos: tinte base + dibujo del pattern (tamaños en metros reales)
export const FLOORS = Object.freeze({
  tileBeige: { label: 'Cerámico beige', base: '#1f1d1a', kind: 'grid', size: 0.4, op: 0.09 },
  tileRed: { label: 'Cerámico rojo', base: '#251917', kind: 'grid', size: 0.3, op: 0.1, ink: '#f0b7a8' },
  tileBrownBath: { label: 'Cerámico marrón', base: '#221c17', kind: 'grid', size: 0.2, op: 0.08 },
  calcareo: { label: 'Mosaico calcáreo', base: '#211e1a', kind: 'diamond', size: 0.2, op: 0.12 },
  carpet: { label: 'Alfombra', base: '#1e1a20', kind: 'hatch', size: 0.12, op: 0.11 },
  sidewalkTiles: { label: 'Baldosa de vereda (9 panes)', base: '#1b1c1e', kind: 'nine', size: 0.4, op: 0.075 },
  concreteFloor: { label: 'Piso de cemento', base: '#1b1c1c', kind: 'noise', size: 1.4, op: 0.13, seed: 7 },
  microcemento: { label: 'Microcemento', base: '#1e1f21', kind: 'noise', size: 1.7, op: 0.075, seed: 11 },
  porcellanatoExt: { label: 'Porcellanato exterior', base: '#1f1e1b', kind: 'grid', size: 0.6, op: 0.085 },
  porcellanatoKitchen: { label: 'Porcellanato 60×60', base: '#1b1d1f', kind: 'grid', size: 0.6, op: 0.085 },
  grass: { label: 'Pasto', base: '#151c16', kind: 'grass', size: 1.0, op: 0.6 },
  woodRustic: { label: 'Piso de madera', base: '#221b15', kind: 'planks', size: 1.2, op: 0.14, ink: '#e8c9a0' },
  pool: { label: 'Agua (pileta)', base: '#0f2a33', kind: 'noise', size: 0.9, op: 0.22, seed: 5, ink: '#5fd0e6' },
  deck: { label: 'Deck de madera', base: '#1f1a15', kind: 'planks', size: 1.0, op: 0.11, ink: '#dcc09a' },
});

// Datos que en layout.js sólo figuran en comentarios: puerta doble de la vidriera nueva.
// Planta alta: layout.js trae sólo los locales (los muros se derivan de sus contornos); las aberturas
// salen del modelo 3D (proposal.js). Cada una se ubica por coordenadas del mundo sobre la línea de un
// muro derivado: axis 'x' = muro que corre en x, en z ≈ at, tramo x [a0, a1]; axis 'z' = muro que
// corre en z, en x ≈ at, tramo z [a0, a1]. Si un local cambia y la abertura ya no cae en un muro, se ignora.
export const PLAN_HINTS = Object.freeze({
  proposal: { entrances: [{ wall: 'fachada', x0: -2.1, x1: -0.3, swing: 'S' }] },
  upper: {
    openings: [
      // departamento: ventanas al norte (dormitorio 1, baño, dormitorio 2)
      { axis: 'x', at: 9.0, a0: -4.62, a1: -2.82, type: 'window', sill: 1.15 },
      { axis: 'x', at: 9.0, a0: -1.27, a1: -0.37, type: 'window', sill: 2.0 },
      { axis: 'x', at: 9.0, a0: 1.48, a1: 3.38, type: 'window', sill: 1.15 },
      // frente a la terraza: dos paños vidriados + llegada de la escalera al porche
      { axis: 'x', at: 16.2, a0: -5.0, a1: -0.6, type: 'glass' },
      { axis: 'x', at: 16.2, a0: 0.28, a1: 4.18, type: 'glass' },
      { axis: 'x', at: 16.2, a0: 4.5, a1: 5.5, type: 'pass' },
      // puertas de los dormitorios y el baño al living, y del dormitorio 2 a su vestidor
      { axis: 'x', at: 12.6, a0: -3.1, a1: -2.3, type: 'door' },
      { axis: 'x', at: 12.6, a0: -1.2, a1: -0.5, type: 'door' },
      { axis: 'x', at: 12.6, a0: 0.9, a1: 1.7, type: 'door' },
      { axis: 'z', at: 4.4, a0: 9.85, a1: 10.65, type: 'door' },
      // dúplex: puertas-ventana de los dormitorios a la terraza, ventana del hall, puertas interiores
      { axis: 'x', at: 44.6, a0: -4.6, a1: -2.3, type: 'glass' },
      { axis: 'x', at: 44.6, a0: -0.8, a1: 0.8, type: 'window', sill: 0.65 },
      { axis: 'x', at: 44.6, a0: 2.3, a1: 4.6, type: 'glass' },
      { axis: 'z', at: -1.24, a0: 45.13, a1: 45.93, type: 'door' },
      { axis: 'z', at: 1.24, a0: 45.13, a1: 45.93, type: 'door' },
      { axis: 'x', at: 46.06, a0: -0.33, a1: 0.37, type: 'door' },
    ],
  },
});

// Locales que llevan cotas de ancho y largo (por nombre: los ids cambian entre estado actual y propuesta).
// Una zona puede forzarlo con `dims: true | false`. Se muestran desde ROOM_DIM_SMIN px/m (la vista
// general queda limpia; con un poco de zoom, o en el SVG exportado, aparecen).
export const ROOM_DIM_SMIN = 12;
export const ROOM_DIM_RE = /^(sal[oó]n|cocina|sala de hielo|living|ba[ñn]o|dormitorio|pieza|cuarto|habitaci[oó]n|estudio|casita|patio|pileta|d[uú]plex|terraza)/i;
/** Texto de la leyenda de las zonas sin fotos y del sótano (se usan en el plano y en las referencias). */
export const TXT = Object.freeze({
  unknown: 'sin fotos — a verificar',
  below: 'Sótano (bajo nivel, sin fotos)',
  stage2: 'Etapa 2',
});

// Tabiques del estado actual que desaparecen en la propuesta (layout.PROPOSAL.removedWalls los reemplaza si existe)
export const REMOVED_IN_PROPOSAL = Object.freeze(['tabBanioE', 'tabBanioO', 'tabMedio', 'tabCocVieja', 'fondoPasillo']);

// ------------------------------------------------------------------ utilidades
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** Redondeo a mm para el markup (evita "-0"). */
export const n3 = (v) => {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
};
const pt = (x, z) => `${n3(x)} ${n3(z)}`;

/** Número en formato rioplatense: 11,50 · 1.234,5 · −2,00 */
export function fmt(n, dec = 2) {
  if (!Number.isFinite(n)) return '–';
  const p = 10 ** dec;
  let v = Math.round(n * p) / p;
  if (Math.abs(v) < 0.5 / p) v = 0;
  const [i, d] = Math.abs(v).toFixed(dec).split('.');
  return (v < 0 ? '−' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (d ? ',' + d : '');
}
export const fmtM = (n, dec = 2) => `${fmt(n, dec)} m`;
export const fmtArea = (a) => `${fmt(a, 1)} m²`;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

const W_NARROW = new Set([...'iljíìïI|!.,:;\'`·']);
const W_SEMI = new Set([...'frtJ()[]{}/\\-"*°²']);
const W_WIDE = new Set([...'mwMWÆŒ%@']);
/** Ancho aproximado de un texto en "em" para Inter (sin DOM, determinístico). */
export function textWidthEm(str, { bold = false, upper = false, track = 0 } = {}) {
  let w = 0;
  let n = 0;
  for (const ch0 of String(str)) {
    const ch = upper ? ch0.toUpperCase() : ch0;
    n++;
    if (ch === ' ' || W_NARROW.has(ch)) w += 0.27;
    else if (W_SEMI.has(ch)) w += 0.37;
    else if (W_WIDE.has(ch)) w += ch === ch.toLowerCase() ? 0.84 : 0.93;
    else if (ch >= '0' && ch <= '9') w += 0.6;
    else if (ch === '—') w += 1.0;
    else if ('×+~=→–'.includes(ch)) w += 0.62;
    else if (ch !== ch.toLowerCase()) w += 0.7;
    else w += 0.56;
  }
  return w * (bold ? 1.06 : 1) + track * Math.max(0, n - 1);
}

/** Variantes de corte de un texto en 1..maxLines renglones, balanceadas por ancho. */
export function wrapOptions(text, maxLines = 3, measure = (s) => textWidthEm(s, { bold: true })) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [['']];
  const opts = [[words.join(' ')]];
  const n = words.length;
  const join = (a, b) => words.slice(a, b).join(' ');
  if (maxLines >= 2 && n >= 2) {
    let best = null;
    for (let i = 1; i < n; i++) {
      const ls = [join(0, i), join(i, n)];
      const m = Math.max(...ls.map(measure));
      if (!best || m < best.m) best = { ls, m };
    }
    opts.push(best.ls);
  }
  if (maxLines >= 3 && n >= 3) {
    let best = null;
    for (let i = 1; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const ls = [join(0, i), join(i, j), join(j, n)];
        const m = Math.max(...ls.map(measure));
        if (!best || m < best.m) best = { ls, m };
      }
    }
    opts.push(best.ls);
  }
  return opts;
}

/** PRNG determinístico (mulberry32): el loteo y los patterns salen siempre iguales. */
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rectOverlap = (a, b) =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0));
export const itemRect = (it, pad = 0) => ({
  x0: it.x - it.w / 2 - pad, x1: it.x + it.w / 2 + pad, z0: it.z - it.d / 2 - pad, z1: it.z + it.d / 2 + pad,
});
const inRect = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
export const zoneAt = (zones, x, z) => zones.find((zn) => inRect(zn, x, z)) ?? null;
const areaOf = (r) => Math.abs((r.x1 - r.x0) * (r.z1 - r.z0));
/** ¿Es un rectángulo válido {x0, x1, z0, z1} (x1 > x0, z1 > z0)? */
export const isRect = (r) => !!r && [r.x0, r.x1, r.z0, r.z1].every(Number.isFinite) && r.x1 > r.x0 && r.z1 > r.z0;
const grow = (r, d) => ({ x0: r.x0 - d, x1: r.x1 + d, z0: r.z0 - d, z1: r.z1 + d });
const bboxOf = (rs) => ({
  x0: Math.min(...rs.map((r) => r.x0)), x1: Math.max(...rs.map((r) => r.x1)),
  z0: Math.min(...rs.map((r) => r.z0)), z1: Math.max(...rs.map((r) => r.z1)),
});
const boxesHit = (a, b, m = 0) => a.x0 < b.x1 + m && a.x1 > b.x0 - m && a.z0 < b.z1 + m && a.z1 > b.z0 - m;
const q4 = (v) => Math.round(v * 1e4) / 1e4;
/** Superposición ponderada (Σ área · peso) de una caja con una lista de obstáculos {x0,x1,z0,z1,w?}. */
const overlapW = (box, obs) => {
  let ov = 0;
  for (const o of obs) ov += rectOverlap(box, o) * (o.w ?? 1);
  return ov;
};

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
/** Rumbo (grados desde el norte, horario) a punto cardinal en castellano. */
export const compass = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];

// ------------------------------------------------------------------ vista (pan / zoom)
/** Encuadre: escala (px/m) y traslación para que `b` entre en el área útil del contenedor. */
export function fitTransform(b, vw, vh, ins = {}, pad = 18) {
  const l = ins.l ?? 0, r = ins.r ?? 0, t = ins.t ?? 0, bt = ins.b ?? 0;
  const aw = Math.max(60, vw - l - r - 2 * pad);
  const ah = Math.max(60, vh - t - bt - 2 * pad);
  const bw = Math.max(1e-3, b.x1 - b.x0), bh = Math.max(1e-3, b.z1 - b.z0);
  const s = Math.min(aw / bw, ah / bh);
  return { s, tx: l + pad + (aw - bw * s) / 2 - b.x0 * s, ty: t + pad + (ah - bh * s) / 2 - b.z0 * s };
}
/** Zoom por factor f manteniendo fijo el punto de pantalla (px, py). */
export function zoomAt(v, f, px, py, sMin = 0, sMax = Infinity) {
  const s = clamp(v.s * f, sMin, sMax);
  const k = s / v.s;
  return { s, tx: px - (px - v.tx) * k, ty: py - (py - v.ty) * k };
}
/** Largo "redondo" para la barra de escala gráfica. */
export function niceScaleBar(s, maxPx = 130) {
  const steps = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];
  let len = steps[0];
  for (const L of steps) if (L * s <= maxPx) len = L;
  return { len, px: len * s };
}
/** Factor de tamaño de los marcadores de pantalla: crecen un poco al acercarse. */
export const uiFactor = (s, sRef) => clamp(1 + 0.22 * Math.log2(Math.max(1e-6, s) / Math.max(1e-6, sRef)), 0.82, 1.45);

// ------------------------------------------------------------------ rótulos con nivel de detalle
export const LH = 1.18; // interlineado (em)
export const SUBK = 0.74; // tamaño relativo del renglón de m²
/** Rótulo de zona dentro de su caja (tamaño acotado entre min y max px; si no entra, no se ve). */
function zoneLabelState(m, s) {
  const minPx = m.min ?? 9, maxPx = m.max ?? 17;
  const px = m.fs * s;
  let fs = m.fs;
  let withSub = !!m.sub;
  if (px > maxPx) fs = maxPx / s;
  else if (px < minPx) {
    fs = minPx / s;
    const fits = (lh) => (m.rot ? lh * fs <= m.bw + 1e-6 && m.lw * fs <= m.bh + 1e-6 : m.lw * fs <= m.bw + 1e-6 && lh * fs <= m.bh + 1e-6);
    if (!fits(m.lh)) {
      if (m.sub && fits(m.lhn)) withSub = false;
      else return { visible: false };
    }
  }
  const h = (withSub ? m.lh : m.lhn) * fs;
  const w = m.lw * fs;
  const hx = (m.rot ? h : w) / 2, hz = (m.rot ? w : h) / 2;
  const x = hx * 2 >= m.bw ? m.cx : clamp(m.x, m.cx - m.bw / 2 + hx, m.cx + m.bw / 2 - hx);
  const z = hz * 2 >= m.bh ? m.cz : clamp(m.z, m.cz - m.bh / 2 + hz, m.cz + m.bh / 2 - hz);
  return { visible: true, fs, withSub, x, z, rot: m.rot };
}
/**
 * Estado de un rótulo para una escala s (px/m). m = metadatos guardados en data-l.
 *  k:'z' zona (debe entrar en su caja; si no entra y tiene `co`, pasa a la llamada con línea)
 *  k:'d' cota (debe entrar en el tramo) · k:'f' libre.
 */
export function labelState(m, s) {
  if (m.k === 'z') {
    // con llamada disponible, el rótulo vuelve al local recién cuando entra a un tamaño cómodo (×1,25)
    const r = m.nz ? { visible: false } : zoneLabelState(m.co ? { ...m, min: (m.min ?? 9) * 1.25 } : m, s);
    if (r.visible || !m.co) return r;
    // llamada: el rótulo sale del local, a tamaño de pantalla acotado
    const c = m.co;
    const natural = c.fs * s;
    if (natural < (c.min ?? 8) * (c.hide ?? 0.8)) return { visible: false };
    return { visible: true, co: true, fs: clamp(natural, c.min ?? 8, c.max ?? 12) / s, withSub: !!m.sub, x: c.x, z: c.z, rot: 0 };
  }
  if (m.k === 'd') {
    if (m.smin && s < m.smin) return { visible: false };
    const px = clamp(m.fs * s, m.min ?? 8.5, m.max ?? 13);
    if (m.tw * px + 6 <= m.len * s) return { visible: true, fs: px / s, x: m.x, z: m.z, alt: false };
    if (m.alt && m.tw2 * px + 6 <= m.len * s) return { visible: true, fs: px / s, x: m.x, z: m.z, alt: true };
    return { visible: false };
  }
  const natural = m.fs * s;
  const minPx = m.min ?? 8, maxPx = m.max ?? 16;
  if (natural < minPx * (m.hide ?? 0.72)) return { visible: false };
  return { visible: true, fs: clamp(natural, minPx, maxPx) / s, x: m.x, z: m.z };
}

/** Cajitas (m) a lo largo de una línea quebrada, marcadas ln: una línea puede cruzar otra, no un texto. */
function polylineBoxes(pts, step = 0.25, r = 0.03) {
  const out = [];
  for (let i = 0; i < (pts?.length ?? 0) - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = i ? 0 : 2; k <= n; k++) { // las primeras muestras caen en el propio local
      const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
      out.push({ x0: x - r, x1: x + r, z0: z - r, z1: z + r, ln: true });
    }
  }
  return out;
}
/**
 * Caja (en metros) que ocupa un rótulo visible en el estado r = labelState(m, s); sirve para
 * descartar los que se enciman. Las cotas devuelven además su línea y las llamadas su línea guía
 * (marcadas ln: pueden cruzar otras líneas pero no textos).
 */
export function labelBox(m, r) {
  if (!r?.visible) return null;
  const fs = r.fs;
  const along = (c, half, lo, hi, rot) => (rot
    ? { x0: c.x + lo * fs, x1: c.x + hi * fs, z0: c.z - half, z1: c.z + half }
    : { x0: c.x - half, x1: c.x + half, z0: c.z + lo * fs, z1: c.z + hi * fs });
  if (m.k === 'z') {
    const w = m.lw * fs, h = (r.withSub ? m.lh : m.lhn) * fs;
    if (r.co) {
      const x0 = m.co.a === 'end' ? r.x - w : r.x;
      return [{ x0, x1: x0 + w, z0: r.z - h / 2, z1: r.z + h / 2 }, ...polylineBoxes(m.co.l)];
    }
    const rot = !!(r.rot ?? m.rot);
    const hx = (rot ? h : w) / 2, hz = (rot ? w : h) / 2;
    return { x0: r.x - hx, x1: r.x + hx, z0: r.z - hz, z1: r.z + hz };
  }
  if (m.k === 'd') {
    const tw = (r.alt ? m.tw2 : m.tw) ?? 2.5;
    const [lo, hi] = m.b ? [0.18, 1.12] : [-1.02, -0.06];   // texto arriba (o abajo) de la línea
    const rot = m.rot === -90;
    // rot -90: "arriba" del texto apunta a -x (izquierda de la línea)
    const tb = rot ? along({ x: r.x, z: r.z }, (tw * fs) / 2, lo, hi, true) : along({ x: r.x, z: r.z }, (tw * fs) / 2, lo, hi, false);
    if (!m.g) return tb;
    const half = (m.len ?? 0) / 2;
    const lb = rot ? { x0: r.x - 0.02, x1: r.x + 0.02, z0: r.z - half, z1: r.z + half } : { x0: r.x - half, x1: r.x + half, z0: r.z - 0.02, z1: r.z + 0.02 };
    return [tb, { ...lb, ln: true }];
  }
  const tw = m.tw ?? 4;
  const w = tw * fs;
  const x0 = m.a === 'e' ? -w : m.a === 's' ? 0 : -w / 2;
  const hh = (((m.n ?? 1) - 1) / 2) * LH; // medio alto extra de las notas de varios renglones
  const y0 = (-0.4 - hh) * fs, y1 = (0.55 + hh) * fs;
  // rotate(-90): (lx, ly) -> (ly, -lx) en el mundo
  if (m.rot === -90) return { x0: r.x + y0, x1: r.x + y1, z0: r.z - x0 - w, z1: r.z - x0 };
  return { x0: r.x + x0, x1: r.x + x0 + w, z0: r.z + y0, z1: r.z + y1 };
}
/** Posiciones verticales (en unidades de font-size 10) de los renglones de un rótulo de zona. */
export function zoneLineYs(n, withSub) {
  const lhu = LH * 10;
  const subH = withSub ? (SUBK * LH + 0.1) * 10 : 0;
  const top = -(n * lhu + subH) / 2;
  const ys = [];
  for (let i = 0; i < n; i++) ys.push(n3(top + lhu * (i + 0.5) + 3.6));
  const ysub = n3(top + n * lhu + 1 + (SUBK * lhu) / 2 + SUBK * 3.6);
  return { ys, ysub };
}

// ------------------------------------------------------------------ muros
const wallKey = (w) => JSON.stringify([w.a, w.b, w.t ?? 0.2, (w.openings ?? []).map((o) => [o.at, o.w, o.type])]);

/**
 * Muros de un modo. En 'proposal': EXISTING.walls, reemplazando por id los de PROPOSAL.walls,
 * sacando los tabiques que se demuelen y agregando los nuevos.
 * Devuelve { walls (con status 'existing' | 'modified' | 'new'), demolished }.
 */
export function mergeWalls(layout, mode) {
  const ex = layout?.EXISTING?.walls ?? [];
  if (mode !== 'proposal') return { walls: ex.map((w) => ({ ...w, status: 'existing' })), demolished: [] };
  const pr = layout?.PROPOSAL?.walls ?? [];
  const removed = new Set(layout?.PROPOSAL?.removedWalls ?? REMOVED_IN_PROPOSAL);
  const byId = new Map(pr.map((w) => [w.id, w]));
  const exIds = new Set(ex.map((w) => w.id));
  const walls = [];
  const demolished = [];
  for (const w of ex) {
    const rep = byId.get(w.id);
    if (rep) walls.push({ ...rep, status: wallKey(rep) === wallKey(w) ? 'existing' : 'modified' });
    else if (removed.has(w.id)) demolished.push({ ...w, status: 'demolished' });
    else walls.push({ ...w, status: 'existing' });
  }
  for (const w of pr) if (!exIds.has(w.id)) walls.push({ ...w, status: 'new' });
  return { walls, demolished };
}

/** Marco local de un muro: u = dirección a→b, n = normal (u girada 90°). */
export function wallFrame(w) {
  const [ax, az] = w.a;
  const [bx, bz] = w.b;
  const L = Math.hypot(bx - ax, bz - az) || 1e-6;
  const ux = (bx - ax) / L, uz = (bz - az) / L;
  return { ax, az, L, ux, uz, nx: -uz, nz: ux, t: w.t ?? 0.2 };
}
/** Punto a distancia s sobre el eje del muro, desplazado o según la normal. */
export const wallPt = (f, s, o) => [f.ax + f.ux * s + f.nx * o, f.az + f.uz * s + f.nz * o];

/** Tramos llenos [s0, s1] de un muro (descontando aberturas). */
export function wallSpans(w) {
  const f = wallFrame(w);
  const ops = (w.openings ?? [])
    .map((o) => ({ s0: clamp(o.at, 0, f.L), s1: clamp(o.at + o.w, 0, f.L) }))
    .sort((p, q) => p.s0 - q.s0);
  const spans = [];
  let cur = 0;
  for (const o of ops) {
    if (o.s0 - cur > 1e-3) spans.push([cur, o.s0]);
    cur = Math.max(cur, o.s1);
  }
  if (f.L - cur > 1e-3) spans.push([cur, f.L]);
  return { f, spans };
}
/** Polígonos (4 vértices, todos con el mismo sentido de giro) de los tramos llenos. */
export function wallSolidPolys(w) {
  const { f, spans } = wallSpans(w);
  const h = f.t / 2;
  return spans.map(([s0, s1]) => [wallPt(f, s0, -h), wallPt(f, s1, -h), wallPt(f, s1, h), wallPt(f, s0, h)]);
}
export const polyPath = (poly) => 'M' + poly.map(([x, z]) => pt(x, z)).join('L') + 'Z';
const polyBox = (poly) => {
  const xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
};

/**
 * Hacia dónde abre una puerta: prueba los 4 casos (lado de la normal × bisagra) muestreando el
 * cuarto de círculo de barrido y penaliza choques con equipamiento/muros, barrido fuera de
 * ambientes y (poco) abrir hacia el ambiente más grande. Devuelve { side: ±1, hinge: 0|1 }.
 */
export function doorSwing(f, s0, s1, { zones = [], items = [], walls = [] } = {}) {
  const wd = s1 - s0, h = f.t / 2;
  let best = null;
  for (const side of [1, -1]) {
    for (const hinge of [0, 1]) {
      const hs = hinge ? s1 : s0;
      let hit = 0, out = 0, cnt = 0;
      for (let i = 0; i <= 6; i++) {
        for (let j = 1; j <= 6; j++) {
          const s = s0 + (wd * i) / 6, o = (wd * j) / 6;
          if (Math.hypot(s - hs, o) > wd + 1e-6) continue;
          cnt++;
          const [x, z] = wallPt(f, s, side * (h + o));
          if (items.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1)) hit++;
          if (walls.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1)) hit++;
          if (!zones.some((r) => inRect(r, x, z))) out++;
        }
      }
      const [px, pz] = wallPt(f, (s0 + s1) / 2, side * (h + 0.3));
      const zn = zoneAt(zones, px, pz);
      const area = zn ? areaOf(zn) : 200;
      const endDist = Math.min(hs, f.L - hs);
      const openAir = !zn || !(zn.h > 0);
      const score = (hit / Math.max(1, cnt)) * 10 + (out / Math.max(1, cnt)) * 4 + area * 0.004 + endDist * 0.02 + (openAir ? 0.6 : 0);
      if (!best || score < best.score - 1e-9) best = { side, hinge, score };
    }
  }
  return best;
}

// ------------------------------------------------------------------ rótulos de zonas
/**
 * Elige corte de renglones (1–3), orientación (0° o −90°), tamaño (m) y posición del rótulo de una zona,
 * esquivando obstáculos {x0,x1,z0,z1,w?} (equipamiento, cotas, fotos...). Prueba TODAS las formas contra
 * los obstáculos: en un dormitorio con cama gana un renglón largo en la franja libre al pie de la cama,
 * aunque sin obstáculos convendrían dos renglones más grandes. frac = fracción tapada del elegido.
 */
export function fitZoneLabel(zone, name, sub, { obstacles = [], maxFs = 1.0, pad = null, minFs = 0.05 } = {}) {
  // margen contra los muros proporcional al local (en una franja angosta un margen fijo se come el lugar)
  pad ??= clamp(0.1 * Math.min(zone.x1 - zone.x0, zone.z1 - zone.z0), 0.08, 0.15);
  const bw = zone.x1 - zone.x0 - 2 * pad, bh = zone.z1 - zone.z0 - 2 * pad;
  if (bw <= 0.15 || bh <= 0.15) return null;
  obstacles = obstacles.filter((o) => rectOverlap(o, zone) > 0);
  const subW = sub ? textWidthEm(sub) * SUBK : 0;
  const shapes = [];
  for (const lines of wrapOptions(name, 3)) {
    const lw = Math.max(subW, ...lines.map((l) => textWidthEm(l, { bold: true })));
    const lhn = lines.length * LH;
    const lh = lhn + (sub ? SUBK * LH + 0.1 : 0);
    for (const rot of [0, -90]) {
      const W = rot ? bh : bw, H = rot ? bw : bh;
      const fs = Math.min(maxFs, W / lw, H / lh);
      if (fs >= minFs) shapes.push({ lines, rot, fs, lw, lh, lhn, pref: fs * (rot ? 0.78 : 1) * (1 - 0.05 * (lines.length - 1)) });
    }
  }
  if (!shapes.length) return null;
  const top = Math.max(...shapes.map((s) => s.pref));
  const cx = (zone.x0 + zone.x1) / 2, cz = (zone.z0 + zone.z1) / 2;
  const ZW = zone.x1 - zone.x0, ZH = zone.z1 - zone.z0;
  // barrido de posiciones: un paso de ~0,3 m (6 a 14 pasos por eje); sin repetir si no hay holgura
  const N = clamp(Math.round(Math.max(ZW, ZH) / 0.3), 6, 14);
  const place = (best, fs) => {
    const w = best.lw * fs, h = best.lh * fs;
    const bx = best.rot ? h : w, bz = best.rot ? w : h, A = bx * bz;
    const x0 = zone.x0 + pad + bx / 2, x1 = zone.x1 - pad - bx / 2;
    const z0 = zone.z0 + pad + bz / 2, z1 = zone.z1 - pad - bz / 2;
    const NI = x1 > x0 ? N : 0, NJ = z1 > z0 ? N : 0;
    let bp = null;
    for (let i = 0; i <= NI; i++) {
      const x = NI ? x0 + ((x1 - x0) * i) / NI : cx;
      const rx0 = x - bx / 2, rx1 = x + bx / 2;
      for (let j = 0; j <= NJ; j++) {
        const z = NJ ? z0 + ((z1 - z0) * j) / NJ : cz;
        const rz0 = z - bz / 2, rz1 = z + bz / 2;
        let ov = 0;
        for (const o of obstacles) {
          const ox = Math.min(rx1, o.x1) - Math.max(rx0, o.x0);
          if (ox <= 0) continue;
          const oz = Math.min(rz1, o.z1) - Math.max(rz0, o.z0);
          if (oz > 0) ov += ox * oz * (o.w ?? 1);
        }
        const frac = ov / A;
        const score = frac * 5 + Math.hypot((x - cx) / ZW, (z - cz) / ZH) * 0.8;
        if (!bp || score < bp.score) bp = { x, z, frac, score };
      }
    }
    return bp;
  };
  let pick = null;
  shapes.sort((a, b) => b.pref - a.pref); // las formas más grandes primero: la poda corta antes
  for (const sh of shapes) {
    for (const k of [1, 0.86, 0.74, 0.63, 0.54, 0.46]) {
      if (sh.fs * k < minFs) break;
      // tapar cuesta más que achicar; entre formas, gana la que deja el rótulo más grande
      const sizeCost = (1 - (sh.pref * k) / top) * 1.2;
      if (pick && sizeCost >= pick.sc) break; // ni sin tapar nada mejoraría lo ya elegido
      const p = place(sh, sh.fs * k);
      const sc = p.frac * 3 + sizeCost + p.score * 0.05;
      if (!pick || sc < pick.sc) pick = { ...p, sh, k, sc };
      if (p.frac < 0.01) break;
    }
  }
  const sh = pick.sh;
  return {
    k: 'z', x: pick.x, z: pick.z, rot: sh.rot, fs: sh.fs * pick.k, lines: sh.lines, sub: sub || '',
    lw: sh.lw, lh: sh.lh, lhn: sh.lhn, bw, bh, cx, cz, frac: pick.frac,
  };
}
/** Caja (m) de un rótulo de zona a su tamaño de diseño. */
export function zoneLabelBox(lab) {
  const w = lab.lw * lab.fs, h = lab.lh * lab.fs;
  const hx = (lab.rot ? h : w) / 2, hz = (lab.rot ? w : h) / 2;
  return { x0: lab.x - hx, x1: lab.x + hx, z0: lab.z - hz, z1: lab.z + hz };
}

/**
 * Llamada con línea para el rótulo de un local chico: prueba puntos alrededor del local (8 rumbos,
 * 4 distancias) y se queda con el que menos tapa. Devuelve { x, z, a, lead, box } (a = 'start' | 'end':
 * el texto sale hacia la derecha o la izquierda del hombro de la línea).
 */
export function placeCallout(zone, lines, sub, obstacles = [], { fs = 0.27, bounds = null, walls = [], rooms = [] } = {}) {
  // los locales techados vecinos pesan poco (mejor un patio o un pasillo), los muros no se cruzan si se puede
  obstacles = [...obstacles, ...rooms.map((r) => ({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, w: 0.7 }))];
  const cx = (zone.x0 + zone.x1) / 2, cz = (zone.z0 + zone.z1) / 2;
  const tw = Math.max(sub ? textWidthEm(sub) * SUBK : 0, ...lines.map((l) => textWidthEm(l, { bold: true })));
  const w = tw * fs, h = (lines.length * LH + (sub ? SUBK * LH + 0.1 : 0)) * fs;
  const dirs = [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]];
  let best = null;
  for (const [dx, dz] of dirs) {
    for (const d of [0.45, 0.9, 1.5, 2.2]) {
      const ex = dx > 0 ? zone.x1 + d : dx < 0 ? zone.x0 - d : cx;
      const ez = dz > 0 ? zone.z1 + d * 0.75 : dz < 0 ? zone.z0 - d * 0.75 : cz;
      const right = dx > 0 || (dx === 0 && cx <= (bounds ? (bounds.x0 + bounds.x1) / 2 : 0));
      const sx = ex + (right ? 0.3 : -0.3);          // hombro horizontal
      const tx = sx + (right ? 0.08 : -0.08);
      const box = { x0: right ? tx : tx - w, x1: right ? tx + w : tx, z0: ez - h / 2, z1: ez + h / 2 };
      // la línea tampoco debería cruzar rótulos ni muros: se muestrea su recorrido
      let lineHit = 0, wallHit = 0;
      for (let i = 1; i <= 8; i++) {
        const t = i / 8, px = cx + (ex - cx) * t, pz = cz + (ez - cz) * t;
        const inside = (o) => px > o.x0 && px < o.x1 && pz > o.z0 && pz < o.z1;
        for (const o of obstacles) if (o.lab && inside(o)) lineHit++;
        if (walls.some(inside)) wallHit++;
      }
      const out = bounds ? areaOf(box) - rectOverlap(box, bounds) : 0;
      const sc = (overlapW(box, obstacles) / areaOf(box)) * 10 + lineHit * 0.6 + wallHit * 0.8 + (out / areaOf(box)) * 6 + d * 0.3 + (dx && dz ? 0.2 : 0);
      if (!best || sc < best.sc) best = { sc, x: tx, z: ez, a: right ? 'start' : 'end', lead: [[cx, cz], [ex, ez], [sx, ez]], box };
    }
  }
  return best;
}

// ------------------------------------------------------------------ manzana: loteo insinuado
/**
 * Loteo determinístico de la manzana (lotes de 8–12 m de frente). Respeta el lote propio y los
 * linderos conocidos (NEIGHBORS) sobre la calle. Devuelve { lots, buildings, band }.
 */
export function blockLots(layout) {
  const B = layout?.BLOCK, L = layout?.LOT;
  if (!B || !L) return { lots: [], buildings: [], band: null };
  const NB = layout.NEIGHBORS ?? [];
  const rand = rng(52711);
  const rr = (a, b) => a + (b - a) * rand();
  const midZ = (B.z0 + B.z1) / 2;
  const depthTot = B.z1 - B.z0;
  // lotes conocidos sobre la calle
  const known = [{ x0: L.x0, x1: L.x1, depth: L.z1 - L.z0, ours: true }];
  for (const nb of NB) {
    const onFront = Math.abs(nb.z0 - B.z0) < 0.5;
    const outside = nb.x1 <= L.x0 + 0.01 || nb.x0 >= L.x1 - 0.01;
    if (!onFront || !outside) continue;
    const behind = NB.filter((o) => o !== nb && o.x0 < nb.x1 && o.x1 > nb.x0 && o.z0 < midZ && o.z1 <= midZ + 5);
    const depth = Math.min(midZ, Math.max(30, nb.z1 + 8, ...behind.map((o) => o.z1 + 1.5)));
    known.push({ x0: nb.x0, x1: nb.x1, depth, known: nb.id });
  }
  known.sort((a, b) => a.x0 - b.x0);
  const kx0 = known[0].x0, kx1 = known[known.length - 1].x1;
  const dE = clamp(B.x1 - kx1, 18, 34);
  const dW = clamp(kx0 - B.x0 - 21, 18, 34);
  const bandW = B.x0 + dW, bandE = B.x1 - dE;
  const split = (a, b) => {
    const len = b - a;
    if (len < 0.5) return [];
    if (len < 6) return [[a, b]];
    const n = Math.max(1, Math.round(len / 10));
    const ws = Array.from({ length: n }, () => rr(0.8, 1.2));
    const sum = ws.reduce((p, q) => p + q, 0);
    const out = [];
    let x = a;
    for (let i = 0; i < n; i++) {
      const w = (ws[i] / sum) * len;
      out.push([x, i === n - 1 ? b : x + w]);
      x += w;
    }
    return out;
  };
  const lots = [];
  // frente N (la calle)
  for (const [a, b] of split(bandW, Math.max(bandW, kx0))) lots.push({ side: 'N', x0: a, x1: b, z0: B.z0, z1: B.z0 + rr(32, 52) });
  for (const k of known) lots.push({ side: 'N', x0: k.x0, x1: k.x1, z0: B.z0, z1: B.z0 + k.depth, ours: !!k.ours, known: k.known });
  for (const [a, b] of split(Math.min(kx1, bandE), bandE)) lots.push({ side: 'N', x0: a, x1: b, z0: B.z0, z1: B.z0 + rr(32, 52) });
  // frente S (la calle de atrás): hasta el fondo de los lotes N que se le superponen
  const nLots = lots.filter((l) => l.side === 'N');
  for (const [a, b] of split(bandW, bandE)) {
    const over = nLots.filter((l) => l.x0 < b - 0.01 && l.x1 > a + 0.01);
    const maxN = Math.max(0, ...over.map((l) => l.z1 - B.z0));
    const d = Math.min(depthTot - maxN, rr(40, 62));
    lots.push({ side: 'S', x0: a, x1: b, z0: B.z1 - Math.max(12, d), z1: B.z1 });
  }
  // frentes E (la esquina este) y O (la esquina oeste)
  for (const [a, b] of split(B.z0, B.z1)) lots.push({ side: 'E', x0: bandE, x1: B.x1, z0: a, z1: b });
  for (const [a, b] of split(B.z0, B.z1)) lots.push({ side: 'W', x0: B.x0, x1: bandW, z0: a, z1: b });
  // edificación insinuada sobre la línea municipal (no en el lote propio ni en los conocidos)
  const buildings = [];
  for (const l of lots) {
    if (l.ours || l.known) continue;
    const bd = rr(8, 19);
    if (l.side === 'N') buildings.push({ x0: l.x0, x1: l.x1, z0: l.z0, z1: Math.min(l.z1, l.z0 + bd) });
    else if (l.side === 'S') buildings.push({ x0: l.x0, x1: l.x1, z0: Math.max(l.z0, l.z1 - bd), z1: l.z1 });
    else if (l.side === 'E') buildings.push({ x0: Math.max(l.x0, l.x1 - bd), x1: l.x1, z0: l.z0, z1: l.z1 });
    else buildings.push({ x0: l.x0, x1: Math.min(l.x1, l.x0 + bd), z0: l.z0, z1: l.z1 });
    if (rand() < 0.3) {
      const t = rr(4, 7);
      if (l.side === 'N' || l.side === 'S') {
        const zc = (l.z0 + l.z1) / 2 + rr(-4, 4);
        buildings.push({ x0: l.x0 + 0.6, x1: l.x1 - 0.6, z0: zc - t / 2, z1: zc + t / 2 });
      }
    }
  }
  return { lots, buildings, band: { bandW, bandE } };
}

/** Límites del dibujo (para encuadrar) según el modo. */
export function sceneBounds(mode, layout) {
  if (mode === 'block') {
    const B = layout.BLOCK, st = B.streets ?? {};
    const w = (k, d) => st[k]?.width ?? d;
    return { x0: B.x0 - w('W', 13.6) - 10, x1: B.x1 + w('E', 13.6) + 10, z0: B.z0 - w('N', 15.6) - 10, z1: B.z1 + w('S', 13.6) + 2 };
  }
  const L = layout.LOT, S = layout.STREET;
  const roadMid = S?.road ? (S.road.z0 + S.road.z1) / 2 : L.z0 - 7.8;
  return { x0: L.x0 - 3.3, x1: L.x1 + 2.7, z0: roadMid - 1.3, z1: L.z1 + 2.6 };
}

// ------------------------------------------------------------------ <defs>: patterns, degradados, íconos
function floorPattern(uid, key, sp) {
  const S = sp.size, op = sp.op, ink = sp.ink ?? '#ffffff', h = S / 2;
  const sw = n3(S * 0.03);
  const grid = `<path d="M${h} 0V${S}M0 ${h}H${S}" fill="none" stroke="${ink}" stroke-opacity="${op}" stroke-width="${sw}"/>`;
  let inner = '';
  let tr = '';
  if (sp.kind === 'grid') inner = grid;
  else if (sp.kind === 'diamond') {
    const a = n3(S * 0.12), b = n3(S * 0.88);
    inner = grid + `<path d="M${h} ${a}L${b} ${h}L${h} ${b}L${a} ${h}Z" fill="none" stroke="${ink}" stroke-opacity="${n3(op * 0.9)}" stroke-width="${sw}"/>` +
      `<circle cx="${h}" cy="${h}" r="${n3(S * 0.07)}" fill="${ink}" fill-opacity="${op}"/>`;
  } else if (sp.kind === 'hatch') {
    tr = ' patternTransform="rotate(45)"';
    inner = `<path d="M${h} 0V${S}" stroke="${ink}" stroke-opacity="${op}" stroke-width="${n3(S * 0.12)}"/>`;
  } else if (sp.kind === 'nine') {
    let sq = '';
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) sq += `M${n3(S * (0.12 + 0.29 * i))} ${n3(S * (0.12 + 0.29 * j))}h${n3(S * 0.18)}v${n3(S * 0.18)}h${n3(-S * 0.18)}z`;
    inner = grid.replace(`stroke-opacity="${op}"`, `stroke-opacity="${n3(op * 1.4)}"`) + `<path d="${sq}" fill="${ink}" fill-opacity="${n3(op * 0.55)}"/>`;
  } else if (sp.kind === 'planks') {
    const pw = S / 8;
    let d = '';
    for (let i = 0; i < 8; i++) {
      const y = n3(pw * i);
      const j = n3(((i * 0.37) % 1) * S);
      d += `M0 ${y}H${S}M${j} ${y}v${n3(pw)}`;
    }
    inner = `<path d="${d}" fill="none" stroke="${ink}" stroke-opacity="${op}" stroke-width="${n3(S * 0.008)}"/>`;
  } else if (sp.kind === 'noise' || sp.kind === 'grass') {
    const r = rng(sp.seed ?? 5);
    const grass = sp.kind === 'grass';
    const N = grass ? 16 : 30;
    for (let i = 0; i < N; i++) {
      const x = n3(r() * S), y = n3(r() * S);
      if (grass) inner += `<circle cx="${x}" cy="${y}" r="${n3(0.018 + r() * 0.03)}" fill="${C.grass}" fill-opacity="${n3(op * (0.4 + r() * 0.6))}"/>`;
      else inner += `<circle cx="${x}" cy="${y}" r="${n3(S * (0.004 + r() * 0.008))}" fill="${r() < 0.6 ? '#fff' : '#000'}" fill-opacity="${n3(op * (0.5 + r() * 0.5))}"/>`;
    }
  }
  return `<pattern id="${uid}-f-${key}" width="${S}" height="${S}" patternUnits="userSpaceOnUse"${tr}><rect width="${S}" height="${S}" fill="${sp.base}"/>${inner}</pattern>`;
}

const ICONS = {
  bus: '<rect x="5" y="3.5" width="14" height="14.5" rx="2.6"/><path d="M5 11h14M9 6.5h6M8 18v2.3M16 18v2.3"/><path d="M8 14.6h.01M16 14.6h.01" stroke-width="2.6"/>',
  food: '<path d="M7 3v6.5a2 2 0 0 0 4 0V3M9 3v18"/><path d="M17 21V3c-2 1.2-3 4-3 7v3h3"/>',
  basket: '<path d="M3.5 9.5h17l-1.8 9a2 2 0 0 1-2 1.6H7.3a2 2 0 0 1-2-1.6z"/><path d="M8.5 9.5 11 4M15.5 9.5 13 4M9.5 13.5v3.5M14.5 13.5v3.5"/>',
  tool: '<path d="M13 3l8 8-3 3-8-8z"/><path d="M14 10 5 19"/>',
  cross: '<path d="M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z"/>',
  gym: '<path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>',
  bottle: '<path d="M10 2.5h4M10.5 2.5v4L8.5 10v9.5a2 2 0 0 0 2 2h3a2 2 0 0 0 2-2V10l-2-3.5v-4"/><path d="M8.5 13.5h7"/>',
  pin: '<path d="M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2"/>',
};
export const POI_STYLE = Object.freeze({
  bus: { ico: 'bus', color: C.accent, label: 'Parada de colectivo' },
  food: { ico: 'food', color: '#e58f65', label: 'Comida' },
  grocery: { ico: 'basket', color: '#9cc27f', label: 'Almacén / despensa' },
  shop: { ico: 'tool', color: '#9fb0c4', label: 'Comercio' },
  gym: { ico: 'gym', color: '#b99ae0', label: 'Gimnasio' },
  rival: { ico: 'bottle', color: C.rival, label: 'Competencia (bebidas)' },
  other: { ico: 'pin', color: C.ink2, label: 'Punto de interés' },
});
export function poiStyle(p) {
  const st = POI_STYLE[p?.type] ?? POI_STYLE.other;
  if (p?.type === 'shop' && /farmac/i.test(p.name ?? '')) return { ...st, ico: 'cross', color: '#7fc79a', label: 'Farmacia' };
  if (p?.type === 'shop' && /ferret/i.test(p.name ?? '')) return { ...st, label: 'Ferretería' };
  return st;
}
/** SVG de un ícono suelto (para HTML: leyendas y listas). */
export const iconSVG = (name, color = 'currentColor', size = 16) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? ICONS.pin}</svg>`;

/** Contenido de <defs> compartido por todos los modos (ids con prefijo de instancia). */
export function defsMarkup(uid) {
  const floors = Object.entries(FLOORS).map(([k, sp]) => floorPattern(uid, k, sp)).join('');
  const hatch = (id, S, color, op, sw) =>
    `<pattern id="${uid}-${id}" width="${S}" height="${S}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M${S / 2} 0V${S}" stroke="${color}" stroke-opacity="${op}" stroke-width="${sw}"/></pattern>`;
  const radial = (id, r, color, a0, a1 = 0, mid = '') =>
    `<radialGradient id="${uid}-${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${r}" fx="0" fy="0"><stop offset="0" stop-color="${color}" stop-opacity="${a0}"/>${mid}<stop offset="1" stop-color="${color}" stop-opacity="${a1}"/></radialGradient>`;
  const icons = Object.entries(ICONS)
    .map(([k, d]) => `<symbol id="${uid}-ico-${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</symbol>`)
    .join('');
  // muros de Etapa 2: rayado lavanda sobre fondo oscuro (se distinguen de los muros blancos existentes)
  const s2w = `<pattern id="${uid}-s2w" width=".16" height=".16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
    `<rect width=".16" height=".16" fill="#2b2735"/><path d="M.08 0V.16" stroke="${C.stage2}" stroke-width=".055"/></pattern>`;
  return floors +
    hatch('hatch', 0.5, '#ffffff', 0.075, 0.03) +
    hatch('hatchL', 1.8, '#ffffff', 0.06, 0.13) +
    hatch('hatchA', 1.3, C.accent, 0.5, 0.17) +
    hatch('hatchU', 0.32, '#d9d6cf', 0.3, 0.028) +
    s2w +
    radial('cone', 1.6, '#ece8e0', 0.42, 0, `<stop offset=".72" stop-color="#ece8e0" stop-opacity=".13"/>`) +
    radial('coneH', 1.6, C.accent, 0.75, 0, `<stop offset=".72" stop-color="${C.accent}" stop-opacity=".28"/>`) +
    radial('cam', 56, C.accent, 0.62, 0, `<stop offset=".6" stop-color="${C.accent}" stop-opacity=".25"/>`) +
    icons;
}

// ------------------------------------------------------------------ primitivas de markup
const NS = ' vector-effect="non-scaling-stroke"';
const sc4 = (k) => +k.toPrecision(4);
const labelTransform = (x, z, rot, fs) => `translate(${pt(x, z)})${rot ? ` rotate(${rot})` : ''} scale(${sc4(fs / 10)})`;
const HALO = (w = 2.2, color = C.bg) => ` stroke="${color}" stroke-width="${w}" stroke-linejoin="round" paint-order="stroke"`;
const dataL = (meta) => ` data-l="${esc(JSON.stringify(meta))}"`;

/**
 * Rótulo en metros (font-size fijo 10 dentro de un grupo escalado). text puede ser un arreglo de
 * renglones (notas libres en 2 renglones, centradas en el punto).
 */
function textLabel(meta, text, { fill = C.text, weight = 500, anchor = 'middle', y = 3.6, cls = 'p2d-tl', halo = 2.2, italic = false, track = 0, attrs = '' } = {}) {
  const lines = Array.isArray(text) ? text : [text];
  // ancho (em), renglones y anclaje quedan en los metadatos para medir la caja al descartar encimados
  if (meta.k === 'f') {
    meta = { ...meta };
    meta.tw ??= Math.max(...lines.map((l) => textWidthEm(l, { bold: weight >= 600, track: track / 10 })));
    if (lines.length > 1) meta.n = lines.length;
    if (anchor !== 'middle') meta.a ??= anchor === 'start' ? 's' : 'e';
  }
  const body = lines.length > 1
    ? lines.map((l, i) => `<tspan x="0" y="${n3(y + (i - (lines.length - 1) / 2) * LH * 10)}">${esc(l)}</tspan>`).join('')
    : esc(lines[0]);
  return `<g class="${cls}"${dataL(meta)} transform="${labelTransform(meta.x, meta.z, meta.rot, meta.fs)}"${attrs}>` +
    `<text font-size="10"${lines.length > 1 ? '' : ` y="${y}"`} text-anchor="${anchor}" fill="${fill}" font-weight="${weight}"${italic ? ' font-style="italic"' : ''}` +
    `${track ? ` letter-spacing="${track}"` : ''}${halo ? HALO(halo) : ''}>${body}</text></g>`;
}
/** Línea de llamada (mundo) con un punto de tamaño de pantalla en el local. */
function leaderMarkup(pts, color = C.ink2) {
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${pt(p[0], p[1])}`).join('');
  return `<g class="p2d-lead"><path d="${d}" fill="none" stroke="${color}" stroke-width=".9" stroke-opacity=".85"${NS}/>` +
    `<g transform="translate(${pt(pts[0][0], pts[0][1])})"><g class="p2d-ui"><circle r="2.3" fill="${color}" stroke="${C.bg}" stroke-width="1"/></g></g></g>`;
}
/**
 * Rótulo de zona (nombre en 1–3 renglones + m²) a partir de fitZoneLabel(). Si lab.co trae una llamada
 * (placeCallout), el rótulo sale del local con una línea cuando no entra adentro (o siempre, con lab.nz).
 */
function zoneLabelMarkup(lab, { fill = C.text, subFill = '#9a958d', weight = 620, cls = 'p2d-zl', min, max, italic = false, prio = null, key = null, of = null } = {}) {
  const n = lab.lines.length;
  const { ys, ysub } = zoneLineYs(n, !!lab.sub);
  const meta = { k: 'z', fs: lab.fs, x: lab.x, z: lab.z, rot: lab.rot, lw: lab.lw, lh: lab.lh, lhn: lab.lhn, bw: lab.bw, bh: lab.bh, cx: lab.cx, cz: lab.cz, n, sub: lab.sub ? 1 : 0, min, max };
  meta.p = prio ?? Math.round(1000 + lab.bw * lab.bh);
  if (key) meta.key = key; // rótulo completo
  if (of) meta.of = of;    // versión corta de reserva del rótulo `of`
  const co = lab.co;
  if (co) meta.co = { x: n3(co.x), z: n3(co.z), a: co.a, fs: co.fs ?? 0.27, min: 8.5, max: 12, l: co.lead.map(([x, z]) => [n3(x), n3(z)]) };
  if (co && lab.nz) meta.nz = 1;
  const out = co && lab.nz;
  const tsp = lab.lines.map((l, i) => `<tspan x="0" y="${ys[i]}">${esc(l)}</tspan>`).join('') +
    (lab.sub ? `<tspan class="p2d-zsub" x="0" y="${ysub}" font-size="${n3(10 * SUBK)}" font-weight="500" fill="${subFill}">${esc(lab.sub)}</tspan>` : '');
  return (co ? leaderMarkup(co.lead) : '') +
    `<g class="${cls}"${dataL(meta)} transform="${out ? labelTransform(co.x, co.z, 0, meta.co.fs) : labelTransform(lab.x, lab.z, lab.rot, lab.fs)}">` +
    `<text font-size="10" text-anchor="${out ? co.a : 'middle'}" font-weight="${weight}" fill="${fill}"${italic ? ' font-style="italic"' : ''}${HALO(2.2)}>${tsp}</text></g>`;
}
/** Flecha fina de cota (tamaño de pantalla constante). deg: 0 = +x. */
const arrowUI = (x, z, deg, color = C.dim) =>
  `<g transform="translate(${pt(x, z)}) rotate(${deg})"><g class="p2d-ui"><path d="M0 0L-7 -2.3M0 0L-7 2.3" fill="none" stroke="${color}" stroke-width="1.1" stroke-linecap="round"/></g></g>`;

/**
 * Cadena de cotas. axis 'h': mide en x con la línea en z = at; 'v': mide en z con la línea en x = at.
 * pts ordenados; ref = coordenada del objeto medido (líneas de referencia); labels[i] reemplaza el texto del tramo i.
 * group: cota de un solo tramo que se muestra u oculta entera (línea, flechas y medida) según el zoom.
 */
export function dimChain({ axis, pts, at, ref = null, fs = 0.34, bold = false, minLen = 0.6, labels = null, alts = null, below = false, color = C.dim, textColor = '#a7a29a', group = false, prio = null, cls = '', smin = 0 }) {
  const H = axis === 'h';
  const P = (u, v) => (H ? [u, v] : [v, u]);
  const d = [`M${pt(...P(pts[0], at))}L${pt(...P(pts[pts.length - 1], at))}`];
  if (ref != null) {
    const dir = Math.sign(at - ref) || 1;
    for (const u of pts) d.push(`M${pt(...P(u, ref + dir * 0.12))}L${pt(...P(u, at + dir * 0.2))}`);
  }
  let marks = '';
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], len = b - a;
    if (len < minLen) continue;
    const degB = H ? 0 : 90;
    marks += arrowUI(...P(a, at), degB + 180, color) + arrowUI(...P(b, at), degB, color);
    const txt = labels?.[i] ?? fmt(len);
    const [x, z] = P((a + b) / 2, at);
    const meta = { k: 'd', x, z, rot: H ? 0 : -90, fs, len, tw: textWidthEm(txt, { bold }), min: bold ? 9.5 : 8.5, max: bold ? 14 : 12.5, p: prio ?? (bold ? 260 : 120) };
    if (below) meta.b = 1;
    if (group) meta.g = 1;
    if (smin) meta.smin = smin;
    if (alts?.[i]) Object.assign(meta, { t: txt, alt: alts[i], tw2: textWidthEm(alts[i], { bold }) });
    marks += textLabel(meta, txt, { fill: bold ? '#cdc8bf' : textColor, weight: bold ? 650 : 500, y: below ? 9.4 : -2.6, cls: 'p2d-dl', halo: 2.6 });
  }
  return `<g class="p2d-dim${cls ? ` ${cls}` : ''}"><path d="${d.join('')}" fill="none" stroke="${color}" stroke-width=".9"${NS}/>${marks}</g>`;
}

// ------------------------------------------------------------------ contexto de las plantas (calle, linderos)
function planContext(cx) {
  const { layout: Lay, uid } = cx;
  const L = Lay.LOT, S = Lay.STREET ?? {};
  const X0 = -72, X1 = 72;
  const o = [];
  o.push(`<defs><linearGradient id="${uid}-fx" gradientUnits="userSpaceOnUse" x1="${X0}" y1="0" x2="${X1}" y2="0">` +
    `<stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".28" stop-color="#fff"/><stop offset=".72" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<mask id="${uid}-mx" maskUnits="userSpaceOnUse" x="${X0}" y="-40" width="${X1 - X0}" height="170"><rect x="${X0}" y="-40" width="${X1 - X0}" height="170" fill="url(#${uid}-fx)"/></mask></defs>`);
  o.push(`<g mask="url(#${uid}-mx)">`);
  const band = (z0, z1, fill) => `<rect x="${X0}" y="${n3(z0)}" width="${X1 - X0}" height="${n3(z1 - z0)}" fill="${fill}"/>`;
  if (S.oppSidewalk) o.push(band(S.oppSidewalk.z0, S.oppSidewalk.z1, C.walk));
  if (S.road) o.push(band(S.road.z0, S.road.z1, C.road));
  if (S.sidewalk) o.push(band(S.sidewalk.z0, S.sidewalk.z1, `url(#${uid}-f-sidewalkTiles)`));
  const curbs = [S.sidewalk?.z0, S.road?.z0].filter(Number.isFinite).map((z) => `M${X0} ${n3(z)}H${X1}`).join('');
  if (curbs) o.push(`<path d="${curbs}" stroke="${C.curb}" stroke-width="1.2" fill="none"${NS}/>`);
  if (Number.isFinite(S.oppBuildingLine)) o.push(`<path d="M${X0} ${n3(S.oppBuildingLine)}H${X1}" stroke="${C.line2}" stroke-width="1" fill="none"${NS}/>`);
  // loteo vecino y edificación insinuada
  const { lots, buildings } = cx.lots;
  const near = (r) => r.x1 > X0 && r.x0 < X1 && r.z0 < L.z1 + 30;
  o.push(`<path d="${buildings.filter(near).map((b) => `M${pt(b.x0, b.z0)}H${n3(b.x1)}V${n3(b.z1)}H${n3(b.x0)}Z`).join('')}" fill="${C.bldg}" fill-opacity=".7"/>`);
  o.push(`<path d="${lots.filter((l) => near(l) && !l.ours).map((l) => `M${pt(l.x0, l.z0)}H${n3(l.x1)}V${n3(l.z1)}H${n3(l.x0)}Z`).join('')}" fill="none" stroke="${C.line}" stroke-width="1"${NS}/>`);
  // linderos conocidos (NEIGHBORS)
  for (const nb of Lay.NEIGHBORS ?? []) {
    const r = `x="${n3(nb.x0)}" y="${n3(nb.z0)}" width="${n3(nb.x1 - nb.x0)}" height="${n3(nb.z1 - nb.z0)}"`;
    o.push(`<g class="p2d-nb" data-kind="neighbor" data-id="${esc(nb.id)}"><rect ${r} fill="${C.bldg}"/><rect ${r} fill="url(#${uid}-hatch)" stroke="${C.line2}" stroke-width="1"${NS}/></g>`);
    const lab = fitZoneLabel(nb, nb.name, '', { maxFs: 0.62, pad: 0.4 });
    // linderos: prioridad baja (ceden ante cotas y rótulos del lote)
    if (lab) o.push(zoneLabelMarkup(lab, { fill: '#7d7972', weight: 500, min: 8, max: 12, italic: true, cls: 'p2d-zl p2d-nbl', prio: 40 }));
  }
  // árboles de vereda
  const zT = (S.sidewalk?.z0 ?? -3.2) + 0.55;
  for (const x of S.treesX ?? []) {
    o.push(`<g class="p2d-tree"><circle cx="${n3(x)}" cy="${n3(zT)}" r="2.3" fill="${C.grass}" fill-opacity=".13" stroke="${C.grass}" stroke-opacity=".5" stroke-width=".9"${NS}/>` +
      `<rect x="${n3(x - 0.4)}" y="${n3(zT - 0.4)}" width=".8" height=".8" fill="none" stroke="${C.line2}" stroke-width=".8"${NS}/><circle cx="${n3(x)}" cy="${n3(zT)}" r=".16" fill="#6f8f5e"/></g>`);
  }
  // nombre de la calle y sentido de circulación
  if (S.road) {
    const zm = (S.road.z0 + S.road.z1) / 2;
    const name = (S.name ?? '').toUpperCase();
    o.push(textLabel({ k: 'f', x: 0, z: zm, rot: 0, fs: 1.15, min: 9, max: 15, hide: 0, nc: 1 }, name, { fill: '#66625c', weight: 650, track: 2.4, halo: 0, cls: 'p2d-tl p2d-street' }));
    for (const ax of [-15, 15]) o.push(trafficArrow(ax, zm, 1, 0.75));
    o.push(textLabel({ k: 'f', x: 15, z: zm + 1.55, rot: 0, fs: 0.5, min: 8, max: 11, nc: 1 }, 'mano única O → E · a confirmar', { fill: C.ink3, italic: true, halo: 0, cls: 'p2d-tl p2d-street' }));
  }
  o.push('</g>');
  // línea municipal y contorno del lote
  o.push(`<path class="p2d-lotline" d="M${pt(L.x0, L.z0)}H${n3(L.x1)}V${n3(L.z1)}H${n3(L.x0)}Z" fill="none" stroke="${C.dim}" stroke-width=".9" stroke-dasharray="10 3 2 3"${NS}/>`);
  return o.join('');
}
/** Flecha de sentido de circulación sobre la calzada (en metros). dir = +1 → hacia el este. */
function trafficArrow(x, z, dir = 1, k = 1) {
  const L = 3.2 * k, hw = 0.55 * k, hl = 1.0 * k, sw = 0.2 * k;
  const a = x - (dir * L) / 2, b = x + (dir * L) / 2, c = b - dir * hl;
  return `<path class="p2d-traffic" d="M${pt(a, z - sw)}L${pt(c, z - sw)}L${pt(c, z - hw)}L${pt(b, z)}L${pt(c, z + hw)}L${pt(c, z + sw)}L${pt(a, z + sw)}Z" fill="#3c3e43"/>`;
}

// ------------------------------------------------------------------ zonas, muros y aberturas
const rectAttrs = (r) => `x="${n3(r.x0)}" y="${n3(r.z0)}" width="${n3(r.x1 - r.x0)}" height="${n3(r.z1 - r.z0)}"`;
/**
 * Pisos de las zonas. Las zonas `unknown` llevan rayado diagonal (sin fotos) y las de `stage: 2` un
 * tinte lavanda. ghost: sólo el dibujo, sin interacción (planta baja de referencia bajo la planta alta).
 */
function zonesMarkup(cx, zones, { ghost = false } = {}) {
  return zones.map((zn) => {
    const fill = FLOORS[zn.floor] ? `url(#${cx.uid}-f-${zn.floor})` : '#1c1d20';
    const r = rectAttrs(zn);
    let extra = '';
    if (zn.unknown) extra += `<rect ${r} fill="url(#${cx.uid}-hatchU)"/>`;
    if (zn.stage === 2) extra += `<rect ${r} fill="${C.stage2}" fill-opacity=".07"/>`;
    if (ghost) return `<rect ${r} fill="${fill}"/>${extra}`;
    const cls = `p2d-zone${zn.unknown ? ' p2d-unknown' : ''}${zn.stage === 2 ? ' p2d-s2' : ''}`;
    return `<g class="${cls}" data-kind="zone" data-id="${esc(zn.id)}"><rect ${r} fill="${fill}"/>${extra}` +
      `<rect class="p2d-zone-hl" ${r} fill="${C.accent}" fill-opacity="0" stroke="${C.accent}" stroke-opacity="0" stroke-width="1.6"${NS}/></g>`;
  }).join('');
}
/** Contorno punteado de las zonas de Etapa 2 (va encima de los muros, un poco hacia adentro). */
function stageMarkup(zones) {
  return zones.filter((z) => z.stage === 2).map((z) => {
    const i = Math.min(0.15, (z.x1 - z.x0) / 6, (z.z1 - z.z0) / 6);
    return `<rect class="p2d-s2-ol" ${rectAttrs(grow(z, -i))} fill="none" stroke="${C.stage2}" stroke-width="1.5" stroke-dasharray=".1 3.4" stroke-linecap="round"${NS}/>`;
  }).join('');
}

const SWING_DIR = { N: [0, -1], S: [0, 1], E: [1, 0], O: [-1, 0], W: [-1, 0] };
function doorLeaves(f, s0, s1, side, kind, h, leafArr, arcArr) {
  const one = (sh, so, wd) => {
    const H = wallPt(f, sh, side * h), E = wallPt(f, sh, side * (h + wd)), J = wallPt(f, so, side * h);
    const sweep = (E[0] - H[0]) * (J[1] - H[1]) - (E[1] - H[1]) * (J[0] - H[0]) > 0 ? 1 : 0;
    leafArr.push(`M${pt(...H)}L${pt(...E)}`);
    arcArr.push(`M${pt(...E)}A${n3(wd)} ${n3(wd)} 0 0 ${sweep} ${pt(...J)}`);
  };
  const wd = s1 - s0;
  if (kind === 'double') {
    const m = (s0 + s1) / 2;
    one(s0, m, wd / 2);
    one(s1, m, wd / 2);
  } else if (kind === 'end') one(s1, s0, wd);
  else one(s0, s1, wd);
}

/** Sentido de giro de una puerta (cacheado en cx: lo usan el dibujo y los obstáculos de los rótulos). */
function swingOf(cx, w, f, s0, s1) {
  cx.swingCache ??= new Map();
  const key = `${w.id}|${n3(s0)}|${n3(s1)}`;
  let sw = cx.swingCache.get(key);
  if (!sw) {
    sw = { ...doorSwing(f, s0, s1, cx.swingCtx) };
    if (/fachada/i.test(w.id ?? '')) sw.side = Math.sign(f.nz) || 1; // puertas de la fachada: abren hacia adentro
    cx.swingCache.set(key, sw);
  }
  return sw;
}
/** Cajas (m) barridas por las hojas de las puertas: los rótulos y cotas las esquivan. */
export function doorBoxes(cx, walls) {
  const out = [];
  for (const w of walls) {
    const f = wallFrame(w), h = f.t / 2;
    for (const o of w.openings ?? []) {
      if (o.type !== 'door' && o.type !== 'gate') continue;
      const s0 = clamp(o.at, 0, f.L), s1 = clamp(o.at + o.w, 0, f.L);
      if (s1 - s0 < 0.05) continue;
      const sw = swingOf(cx, w, f, s0, s1);
      const depth = o.type === 'gate' || s1 - s0 >= 1.5 ? (s1 - s0) / 2 : s1 - s0;
      const p = [wallPt(f, s0, sw.side * h), wallPt(f, s1, sw.side * (h + depth))];
      out.push({ x0: Math.min(p[0][0], p[1][0]), x1: Math.max(p[0][0], p[1][0]), z0: Math.min(p[0][1], p[1][1]), z1: Math.max(p[0][1], p[1][1]), w: 0.6 });
    }
  }
  return out;
}

function openingsInto(cx, w, st, labels) {
  const f = wallFrame(w), h = f.t / 2;
  const seg = (sa, oa, sb, ob) => {
    const [x1, z1] = wallPt(f, sa, oa), [x2, z2] = wallPt(f, sb, ob);
    return `M${pt(x1, z1)}L${pt(x2, z2)}`;
  };
  for (const o of w.openings ?? []) {
    const s0 = clamp(o.at, 0, f.L), s1 = clamp(o.at + o.w, 0, f.L);
    if (s1 - s0 < 0.05) continue;
    st.jamb.push(seg(s0, -h, s0, h) + seg(s1, -h, s1, h));
    if (o.type === 'glass') {
      const doors = [];
      for (const e of cx.entrances ?? []) {
        if (e.wall !== w.id) continue;
        const sa = (e.x0 - f.ax) * f.ux + ((e.z0 ?? f.az) - f.az) * f.uz;
        const sb = (e.x1 - f.ax) * f.ux + ((e.z1 ?? f.az) - f.az) * f.uz;
        const a = Math.max(s0, Math.min(sa, sb)), b = Math.min(s1, Math.max(sa, sb));
        if (b - a > 0.3) doors.push({ a, b, swing: e.swing });
      }
      doors.sort((p, q) => p.a - q.a);
      const runs = [];
      let cur = s0;
      for (const d of doors) {
        if (d.a > cur) runs.push([cur, d.a]);
        cur = Math.max(cur, d.b);
      }
      if (s1 > cur) runs.push([cur, s1]);
      for (const [a, b] of runs) {
        st.glass.push(seg(a, -h * 0.35, b, -h * 0.35) + seg(a, h * 0.35, b, h * 0.35));
        const n = Math.ceil((b - a) / 1.7 - 1e-6);
        for (let i = 1; i < n; i++) {
          const s = a + ((b - a) * i) / n;
          st.glassThin.push(seg(s, -h * 0.35, s, h * 0.35));
        }
        if (a > s0 + 1e-6) st.jamb.push(seg(a, -h * 0.7, a, h * 0.7));
        if (b < s1 - 1e-6) st.jamb.push(seg(b, -h * 0.7, b, h * 0.7));
      }
      if ((o.sill ?? 0) > 0.1) st.face.push(seg(s0, -h, s1, -h) + seg(s0, h, s1, h));
      for (const d of doors) {
        const dir = SWING_DIR[d.swing];
        const side = dir ? Math.sign(f.nx * dir[0] + f.nz * dir[1]) || 1 : 1;
        doorLeaves(f, d.a, d.b, side, 'double', h, st.leafG, st.arcG);
      }
    } else if (o.type === 'door' || o.type === 'gate') {
      const sw = swingOf(cx, w, f, s0, s1);
      const kind = o.type === 'gate' || s1 - s0 >= 1.5 ? 'double' : sw.hinge ? 'end' : 'start';
      doorLeaves(f, s0, s1, sw.side, kind, h, st.leaf, st.arc);
    } else if (o.type === 'shutter' || o.type === 'garage') {
      st.shutter.push(seg(s0, 0, s1, 0)); // cortina metálica / portón levadizo de la cochera
    } else if (o.type === 'window') {
      st.face.push(seg(s0, -h, s1, -h) + seg(s0, h, s1, h));
      st.glass.push(seg(s0, 0, s1, 0));
    } else if (o.type === 'pass' && (o.sill ?? 0) < 0.5) {
      // vano de paso a nivel de piso: hueco con el dintel en trazos (no es un pasaplatos)
      st.lintel.push(seg(s0, -h, s1, -h) + seg(s0, h, s1, h));
    } else if (o.type === 'pass') {
      st.pass.push(seg(s0, 0, s1, 0));
      st.face.push(seg(s0, -h, s1, -h) + seg(s0, h, s1, h));
      if (!labels) continue;
      const areaSide = (sd) => {
        const [px, pz] = wallPt(f, (s0 + s1) / 2, sd * (h + 0.35));
        const zn = zoneAt(cx.zones, px, pz);
        return zn ? areaOf(zn) : 0;
      };
      const side = areaSide(1) >= areaSide(-1) ? 1 : -1;
      const [x, z] = wallPt(f, (s0 + s1) / 2, side * (h + 0.3));
      const rot = Math.abs(f.uz) > Math.abs(f.ux) ? -90 : 0;
      const meta = { k: 'f', x, z, rot, fs: 0.22, min: 7.5, max: 11, hide: 0.9, p: 320, tw: textWidthEm('pasaplatos') };
      labels.push(textLabel(meta, 'pasaplatos', { fill: C.ink2, italic: true, halo: 2.4 }));
      (cx.freeBoxes ??= []).push({ ...labelBox(meta, { visible: true, fs: meta.fs, x, z }), w: 2 });
    }
  }
}

/**
 * Muros llenos (los de Etapa 2 con rayado lavanda), aberturas y demoliciones.
 * ghost: sin rótulos (planta baja de referencia).
 */
function wallsMarkup(cx, walls, demolished, { ghost = false } = {}) {
  const solidsOf = (ws) => ws.flatMap((w) => wallSolidPolys(w).map(polyPath)).join('');
  const solids = solidsOf(walls.filter((w) => w.stage !== 2));
  const solids2 = solidsOf(walls.filter((w) => w.stage === 2));
  const st = { glass: [], glassThin: [], jamb: [], face: [], leaf: [], arc: [], shutter: [], pass: [], lintel: [], leafG: [], arcG: [] };
  const labels = ghost ? null : [];
  for (const w of walls) openingsInto(cx, w, st, labels);
  const p = (d, a) => (d.length ? `<path d="${d.join('')}" fill="none"${a}${NS}/>` : '');
  const dem = demolished.length
    ? `<path class="p2d-demol" d="${demolished.flatMap((w) => wallSolidPolys({ ...w, openings: [] }).map(polyPath)).join('')}" fill="${C.wall}" fill-opacity=".05" stroke="${C.dim}" stroke-width=".9" stroke-dasharray="4 3"${NS}/>`
    : '';
  return dem + `<path class="p2d-walls" d="${solids}" fill="${C.wall}"/>` +
    (solids2 ? `<path class="p2d-walls p2d-walls-s2" d="${solids2}" fill="url(#${cx.uid}-s2w)" stroke="${C.stage2}" stroke-width=".9"${NS}/>` : '') +
    p(st.face, ` stroke="${C.wall}" stroke-opacity=".55" stroke-width=".8"`) +
    p(st.lintel, ` stroke="${C.wall}" stroke-opacity=".5" stroke-width=".8" stroke-dasharray="3 2.5"`) +
    p(st.jamb, ` stroke="${C.wall}" stroke-width="1"`) +
    p(st.glass, ` stroke="${C.glass}" stroke-width="1.2"`) +
    p(st.glassThin, ` stroke="${C.glass}" stroke-opacity=".7" stroke-width=".8"`) +
    p(st.shutter, ` stroke="${C.wall}" stroke-width="1.3" stroke-dasharray="5 3"`) +
    p(st.pass, ` stroke="${C.wall}" stroke-width="1.4" stroke-dasharray="1.5 3" stroke-linecap="round"`) +
    p(st.arc, ` stroke="${C.wall}" stroke-opacity=".5" stroke-width=".8"`) +
    p(st.leaf, ` stroke="${C.wall}" stroke-width="1.6" stroke-linecap="round"`) +
    p(st.arcG, ` stroke="${C.glass}" stroke-opacity=".6" stroke-width=".8"`) +
    p(st.leafG, ` stroke="${C.glass}" stroke-width="1.5" stroke-linecap="round"`) +
    (labels ? labels.join('') : '');
}

// ------------------------------------------------------------------ equipamiento (huellas con símbolo)
/** Marco local de un item: U = ancho paralelo al frente, V = profundidad, el frente queda en +V/2. */
export function itemFrame(it) {
  switch (it.face) {
    case 'S': return { ang: 0, U: it.w, V: it.d };
    case 'N': return { ang: 180, U: it.w, V: it.d };
    case 'E': return { ang: -90, U: it.d, V: it.w };
    case 'O':
    case 'W': return { ang: 90, U: it.d, V: it.w };
    default: return it.d > it.w ? { ang: 90, U: it.d, V: it.w } : { ang: 0, U: it.w, V: it.d };
  }
}
const FPA = `class="p2d-fp" fill="${C.itemFill}" stroke="${C.itemLine}" stroke-width="1"${NS}`;
const SYA = (c = C.dim, w = 0.8, op = 1) => `fill="none" stroke="${c}" stroke-width="${w}"${op < 1 ? ` stroke-opacity="${op}"` : ''}${NS}`;
const rect = (x, y, w, h, rx, a) => `<rect x="${n3(x)}" y="${n3(y)}" width="${n3(Math.max(0, w))}" height="${n3(Math.max(0, h))}"${rx ? ` rx="${n3(rx)}"` : ''} ${a}/>`;
const fpRect = (U, V, rx = 0.05) => rect(-U / 2, -V / 2, U, V, Math.min(rx, U / 4, V / 4), FPA);
const path = (d, a) => (d ? `<path d="${d}" ${a}/>` : '');
const L2 = (x1, y1, x2, y2) => `M${pt(x1, y1)}L${pt(x2, y2)}`;
const circ = (x, y, r, a) => `<circle cx="${n3(x)}" cy="${n3(y)}" r="${n3(r)}" ${a}/>`;
const snow = (x, y, r, c = C.glass) => {
  let d = '';
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3 + Math.PI / 2;
    d += L2(x - Math.cos(a) * r, y - Math.sin(a) * r, x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  return path(d, SYA(c, 1, 0.9));
};
const FPS = (fill = C.itemFill, stroke = C.itemLine, w = 1) => `class="p2d-fp" fill="${fill}" stroke="${stroke}" stroke-width="${w}"${NS}`;
/** Punta de flecha llena en (x, y), apuntando a deg (0 = +x), de largo `size` (m). */
function arrowHead(x, y, deg, size, color) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const P = (u, v) => pt(x + u * c - v * s, y + u * s + v * c);
  return `<path d="M${P(0, 0)}L${P(-size, -size * 0.42)}L${P(-size * 0.78, 0)}L${P(-size, size * 0.42)}Z" fill="${color}"/>`;
}
const DIR_WORLD = { N: [0, -1], S: [0, 1], E: [1, 0], O: [-1, 0], W: [-1, 0] };
/** ¿Escalera caracol? (rótulo "caracol" o spiral: true) */
export const isSpiral = (it) => !!it && (it.spiral === true || /caracol|helicoidal/i.test(it.label ?? ''));
/**
 * Sentido de subida de una escalera recta en su eje largo local (+1 / -1). El eje largo (U) apunta a
 * +x o +z del mundo (itemFrame sin `face`), así que basta el signo de la dirección en ese eje.
 */
export function stairDir(it) {
  const alongZ = (it?.d ?? 0) > (it?.w ?? 0);
  let w = DIR_WORLD[it?.face] ?? null;
  const lbl = it?.label ?? '';
  if (!w && /hacia el fondo|hacia atr[aá]s/i.test(lbl)) w = [0, 1];
  if (!w && /hacia (el frente|la calle|adelante)/i.test(lbl)) w = [0, -1];
  if (!w) return 1;
  return (alongZ ? w[1] : w[0]) < 0 ? -1 : 1;
}
/**
 * Escalera caracol vista desde arriba: círculo, poste central, 16 escalones en ~0,85 de vuelta (como
 * en el modelo 3D) y la línea de huella en arco con FLECHA DE SUBIDA; un punto marca el arranque.
 */
export function spiralGlyph(r, it = null) {
  const N = 16, span = Math.PI * 2 * 0.85, a0 = -Math.PI / 2 + (Math.PI * 2 - span) / 2 + Math.PI;
  let tr = '';
  for (let i = 0; i <= N; i++) {
    const a = a0 + (span * i) / N;
    tr += L2(Math.cos(a) * 0.1, Math.sin(a) * 0.1, Math.cos(a) * r, Math.sin(a) * r);
  }
  const ra = r * 0.62, e = 0.16;
  const A = (a) => pt(Math.cos(a) * ra, Math.sin(a) * ra);
  const a1 = a0 + span * 0.04, a2 = a0 + span - e;
  const tip = a0 + span * 0.985;
  const hit = it ? circ(0, 0, r, 'class="p2d-hit" fill="#000" fill-opacity="0"') : '';
  return hit + circ(0, 0, r, FPA) + path(tr, SYA(C.itemLine, 0.75, 0.75)) + circ(0, 0, 0.09, `fill="${C.itemLine}"`) +
    circ(Math.cos(a1) * ra, Math.sin(a1) * ra, 0.05, `fill="${C.text}"`) +
    `<path d="M${A(a1)}A${n3(ra)} ${n3(ra)} 0 ${span - e > Math.PI ? 1 : 0} 1 ${A(a2)}" fill="none" stroke="${C.text}" stroke-width="1.1"${NS}/>` +
    arrowHead(Math.cos(tip) * ra, Math.sin(tip) * ra, (tip * 180) / Math.PI + 90, Math.min(0.24, r * 0.34), C.text);
}

const ITEM_DRAW = {
  table(U, V, it) {
    const n = it.seats ?? (Number(/(\d+)\s*silla/i.exec(it.label ?? '')?.[1]) || 4);
    const cw = 0.42, cd = 0.36, g = 0.07;
    const chair = (x, y, w, h, back) => {
      let d = '';
      if (back === 'N') d = L2(x - w / 2 + 0.05, y - h / 2 + 0.07, x + w / 2 - 0.05, y - h / 2 + 0.07);
      if (back === 'S') d = L2(x - w / 2 + 0.05, y + h / 2 - 0.07, x + w / 2 - 0.05, y + h / 2 - 0.07);
      if (back === 'E') d = L2(x + w / 2 - 0.07, y - h / 2 + 0.05, x + w / 2 - 0.07, y + h / 2 - 0.05);
      if (back === 'O') d = L2(x - w / 2 + 0.07, y - h / 2 + 0.05, x - w / 2 + 0.07, y + h / 2 - 0.05);
      return rect(x - w / 2, y - h / 2, w, h, 0.06, FPS(C.itemFill, C.itemLine, 0.9)) + path(d, SYA(C.dim, 0.9));
    };
    let s = '';
    if (U >= V * 1.3 && n >= 4) {
      const per = Math.ceil(n / 2);
      for (let i = 0; i < per; i++) {
        const x = -U / 2 + (U * (i + 0.5)) / per;
        s += chair(x, -V / 2 - g - cd / 2, cw, cd, 'N');
        if (i < n - per) s += chair(x, V / 2 + g + cd / 2, cw, cd, 'S');
      }
    } else {
      const sides = n >= 4 ? ['N', 'S', 'E', 'O'] : n === 3 ? ['O', 'E', 'S'] : n === 2 ? ['O', 'E'] : ['S'];
      for (const sd of sides) {
        if (sd === 'N') s += chair(0, -V / 2 - g - cd / 2, cw, cd, 'N');
        if (sd === 'S') s += chair(0, V / 2 + g + cd / 2, cw, cd, 'S');
        if (sd === 'E') s += chair(U / 2 + g + cd / 2, 0, cd, cw, 'E');
        if (sd === 'O') s += chair(-U / 2 - g - cd / 2, 0, cd, cw, 'O');
      }
    }
    return s + fpRect(U, V, 0.06) + circ(0, 0, Math.min(U, V) * 0.12, SYA(C.dim, 0.7, 0.6));
  },
  gondola(U, V) {
    let d = L2(-U / 2, 0, U / 2, 0);
    const n = Math.max(1, Math.round(U / 1.0));
    for (let i = 1; i < n; i++) {
      const x = -U / 2 + (U * i) / n;
      d += L2(x, -V / 2, x, V / 2);
    }
    d += L2(-U / 2 + 0.08, -V / 4, U / 2 - 0.08, -V / 4) + L2(-U / 2 + 0.08, V / 4, U / 2 - 0.08, V / 4);
    return fpRect(U, V, 0.04) + path(d, SYA(C.dim, 0.8, 0.85));
  },
  fridges(U, V, it) {
    const n = /cervecera/i.test(it.label ?? '') ? 7 : Math.max(1, Math.round(U / 1.0));
    let d = '', hd = '';
    for (let i = 1; i < n; i++) {
      const x = -U / 2 + (U * i) / n;
      d += L2(x, -V / 2, x, V / 2 - 0.02);
    }
    for (let i = 0; i < n; i++) {
      const x = -U / 2 + (U * (i + 0.85)) / n;
      hd += L2(x, V / 2 - 0.22, x, V / 2 - 0.13);
    }
    const tap = /cervecera/i.test(it.label ?? '') ? circ(U / 2 - U / (2 * n), -0.05, 0.08, SYA(C.accent, 1, 0.8)) : '';
    return fpRect(U, V, 0.03) + path(d, SYA(C.dim, 0.8)) + path(L2(-U / 2 + 0.03, V / 2 - 0.07, U / 2 - 0.03, V / 2 - 0.07), SYA(C.glass, 1.3)) + path(hd, SYA(C.ink2, 1.1)) + tap;
  },
  bar(U, V, it) {
    const n = Number(/(\d+)\s*banquet/i.exec(it.label ?? '')?.[1] ?? 4);
    let s = fpRect(U, V, 0.05) + path(L2(-U / 2 + 0.05, V / 2 - 0.08, U / 2 - 0.05, V / 2 - 0.08), SYA(C.wood, 1.1));
    for (let i = 0; i < n; i++) s += circ(-U / 2 + (U * (i + 0.5)) / n, V / 2 + 0.32, 0.17, FPS(C.itemFill, C.itemLine, 0.9));
    return s;
  },
  counter(U, V) {
    return fpRect(U, V, 0.04) +
      path(L2(-U / 2 + 0.05, V / 2 - 0.1, U / 2 - 0.05, V / 2 - 0.1), SYA(C.glass, 1.2)) +
      path(L2(-U / 2 + 0.05, -V / 2 + 0.06, U / 2 - 0.05, -V / 2 + 0.06), SYA(C.dim, 0.7, 0.7)) +
      rect(U / 2 - 0.55, -V / 2 + 0.1, 0.38, 0.3, 0.03, SYA(C.ink2, 0.8));
  },
  candy(U, V) {
    let d = '';
    for (let x = -U / 2 + 0.25; x < U / 2 - 0.05; x += 0.25) d += L2(x, -V / 2 + 0.05, x, V / 2 - 0.05);
    return fpRect(U, V, 0.03) + path(d, SYA(C.dim, 0.6, 0.8)) + path(L2(-U / 2, V / 2 - 0.05, U / 2, V / 2 - 0.05), SYA(C.accent, 1, 0.6));
  },
  pallet(U, V) {
    const n = Math.max(1, Math.round(U / Math.max(V, 1.0)));
    const pw = U / n;
    let d = '';
    for (let i = 0; i < n; i++) {
      const x0 = -U / 2 + pw * i + 0.05, x1 = x0 + pw - 0.1, y0 = -V / 2 + 0.05, y1 = V / 2 - 0.05;
      d += `M${pt(x0, y0)}L${pt(x1, y1)}M${pt(x0, y1)}L${pt(x1, y0)}M${pt(x0, y0)}H${n3(x1)}V${n3(y1)}H${n3(x0)}Z`;
    }
    return fpRect(U, V, 0.02) + path(d, SYA(C.wood, 0.9, 0.9));
  },
  rack(U, V) {
    const n = Math.max(1, Math.round(U / 2.5));
    const bw = U / n;
    let d = '', up = '';
    for (let i = 0; i < n; i++) {
      const x0 = -U / 2 + bw * i + 0.12, x1 = -U / 2 + bw * (i + 1) - 0.12;
      d += `M${pt(x0, -V / 2 + 0.1)}L${pt(x1, V / 2 - 0.1)}M${pt(x0, V / 2 - 0.1)}L${pt(x1, -V / 2 + 0.1)}`;
    }
    for (let i = 0; i <= n; i++) {
      const x = clamp(-U / 2 + bw * i, -U / 2 + 0.05, U / 2 - 0.05);
      up += rect(x - 0.05, -V / 2, 0.1, 0.1, 0, `fill="${C.itemLine}"`) + rect(x - 0.05, V / 2 - 0.1, 0.1, 0.1, 0, `fill="${C.itemLine}"`);
    }
    return fpRect(U, V, 0.02) + path(d, SYA(C.dim, 0.7, 0.7)) + path(L2(-U / 2, V / 2 - 0.05, U / 2, V / 2 - 0.05), SYA(C.accent, 1.1, 0.7)) + up;
  },
  iceMachine(U, V) {
    return fpRect(U, V, 0.05) + snow(0, -0.05, Math.min(U, V) * 0.28) + path(L2(-U / 2 + 0.08, V / 2 - 0.12, U / 2 - 0.08, V / 2 - 0.12), SYA(C.dim, 0.9));
  },
  iceChest(U, V) {
    const n = Math.max(1, Math.round(U / 1.25));
    const uw = U / n;
    let s = fpRect(U, V, 0.05), d = '';
    for (let i = 0; i < n; i++) {
      const x0 = -U / 2 + uw * i;
      if (i) d += L2(x0, -V / 2, x0, V / 2);
      s += rect(x0 + 0.07, -V / 2 + 0.07, uw - 0.14, V - 0.14, 0.04, SYA(C.dim, 0.7, 0.8)) + snow(x0 + uw / 2, 0, Math.min(uw, V) * 0.18);
    }
    return s + path(d, SYA(C.itemLine, 0.9));
  },
  cookline(U, V) {
    const m = U / 3, x0 = -U / 2;
    let s = rect(-U / 2 - 0.1, -V / 2 - 0.1, U + 0.2, V + 0.2, 0, `fill="none" stroke="${C.dim}" stroke-width=".8" stroke-dasharray="4 3"${NS}`);
    s += fpRect(U, V, 0.03);
    let d = '';
    for (let k = 1; k < 6; k++) d += L2(x0 + 0.1, -V / 2 + (V * k) / 6, x0 + m - 0.1, -V / 2 + (V * k) / 6);
    s += rect(x0 + 0.06, -V / 2 + 0.06, m - 0.12, V - 0.12, 0.02, SYA(C.dim, 0.8)) + path(d, SYA(C.dim, 0.6, 0.6));
    const ax = x0 + m * 1.5, r = Math.min(m, V) * 0.17;
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const cx = ax + dx * m * 0.24, cy = dy * V * 0.24;
      s += circ(cx, cy, r, SYA(C.ink2, 0.9)) + circ(cx, cy, r * 0.45, SYA(C.dim, 0.7));
    }
    const fx = x0 + m * 2.5;
    s += rect(fx - m * 0.38, -V / 2 + 0.08, m * 0.34, V - 0.16, 0.02, SYA(C.dim, 0.8)) + rect(fx + m * 0.04, -V / 2 + 0.08, m * 0.34, V - 0.16, 0.02, SYA(C.dim, 0.8));
    return s + path(L2(x0 + m, -V / 2, x0 + m, V / 2) + L2(x0 + 2 * m, -V / 2, x0 + 2 * m, V / 2), SYA(C.itemLine, 0.8, 0.8));
  },
  counterSS(U, V, it) {
    let s = fpRect(U, V, 0.03) + rect(-U / 2 + 0.05, -V / 2 + 0.05, U - 0.1, V - 0.1, 0.02, SYA('#9fb3bf', 0.7, 0.6));
    if (/sellad|embols/i.test(it.label ?? '')) s += rect(U / 2 - 0.45, -V / 2 + 0.12, 0.3, V - 0.24, 0.03, SYA(C.ink2, 0.9));
    return s;
  },
  sink(U, V) {
    const bw = (U - 0.3) / 2, bh = V - 0.22;
    return fpRect(U, V, 0.03) + rect(-U / 2 + 0.1, -V / 2 + 0.14, bw, bh, 0.06, SYA(C.ink2, 0.9)) + rect(0.05, -V / 2 + 0.14, bw, bh, 0.06, SYA(C.ink2, 0.9)) + circ(0, -V / 2 + 0.07, 0.035, `fill="${C.ink2}"`);
  },
  fridgeSS(U, V) {
    return fpRect(U, V, 0.04) + path(L2(-U / 2 + 0.04, V / 2 - 0.08, U / 2 - 0.04, V / 2 - 0.08), SYA(C.dim, 0.9)) +
      path(L2(U / 2 - 0.14, V / 2 - 0.16, U / 2 - 0.14, V / 2 - 0.3), SYA(C.ink2, 1.4)) + snow(0, -0.06, Math.min(U, V) * 0.2);
  },
  rustic(U, V) {
    const yb0 = -V / 2, yb1 = -V / 2 + V * 0.42;
    let d = '';
    for (let y = yb0 + 0.07; y < yb1; y += 0.07) d += L2(-U / 2 + 0.02, y, U / 2 - 0.02, y);
    for (let x = -U / 2 + 0.25; x < U / 2; x += 0.25) d += L2(x, yb0, x, yb1);
    return fpRect(U, V, 0.03) + path(d, SYA('#b0705a', 0.6, 0.55)) +
      path(L2(-U / 2 + 0.04, V * 0.06, U / 2 - 0.04, V * 0.06) + L2(-U / 2 + 0.04, V * 0.32, U / 2 - 0.04, V * 0.32), SYA(C.wood, 1.2));
  },
  barrel(U, V) {
    const r = Math.min(U, V) / 2;
    return circ(0, 0, r, FPS('#241d16', C.wood, 1.1)) + circ(0, 0, r * 0.78, SYA(C.wood, 0.8, 0.7)) + circ(0, 0, r * 0.35, SYA(C.wood, 0.7, 0.5));
  },
  planter(U, V) {
    let s = rect(-U / 2, -V / 2, U, V, Math.min(0.08, V / 3), FPS('#18201a', C.grass, 1));
    const n = Math.max(2, Math.round(U / 0.45));
    for (let i = 0; i < n; i++) s += circ(-U / 2 + (U * (i + 0.5)) / n, ((i % 2) - 0.5) * V * 0.18, V * 0.3, `fill="${C.grass}" fill-opacity=".45" stroke="${C.grass}" stroke-width=".7"${NS}`);
    return s;
  },
  greenwall(U, V) {
    let s = rect(-U / 2, -V / 2, U, V, 0, FPS(C.grass, C.grass, 1));
    const n = Math.max(1, Math.round(U / 0.35));
    for (let i = 0; i < n; i++) s += circ(-U / 2 + (U * (i + 0.5)) / n, V / 2 + 0.06, 0.07, `fill="${C.grass}" fill-opacity=".55"`);
    return s;
  },
  chalk(U, V) {
    return rect(-U / 2, -V / 2, U, V, 0.03, FPS('#1b2420', C.itemLine, 1)) +
      path(L2(-U / 2 + 0.05, 0, U / 2 - 0.05, 0) + L2(-U / 2 + 0.1, -V / 4, U / 2 - 0.2, -V / 4) + L2(-U / 2 + 0.1, V / 4, U / 2 - 0.25, V / 4), SYA('#cfd8cf', 0.7, 0.6));
  },
  moto(U, V) {
    const wl = U * 0.24, ww = V * 0.16;
    return rect(-U / 2, -V / 2, U, V, 0.12, `fill="none" stroke="${C.dim}" stroke-width=".6" stroke-dasharray="2 3"${NS}`) +
      rect(-U / 2, -ww / 2, wl, ww, ww / 2, SYA(C.itemLine, 1)) + rect(U / 2 - wl, -ww / 2, wl, ww, ww / 2, SYA(C.itemLine, 1)) +
      `<ellipse cx="0" cy="0" rx="${n3(U * 0.3)}" ry="${n3(V * 0.22)}" ${FPA}/>` + path(L2(U * 0.28, -V / 2 + 0.04, U * 0.28, V / 2 - 0.04), SYA(C.itemLine, 1.3));
  },
  jack(U, V) {
    const fl = U * 0.72, fw = V * 0.28;
    return rect(-U / 2, -V / 2 + 0.02, fl, fw, 0.02, FPA) + rect(-U / 2, V / 2 - 0.02 - fw, fl, fw, 0.02, FPA) +
      rect(-U / 2 + fl, -V / 2, U * 0.14, V, 0.03, FPA) + path(L2(-U / 2 + fl + U * 0.14, 0, U / 2 - 0.07, 0), SYA(C.itemLine, 1.2)) + circ(U / 2 - 0.07, 0, 0.06, SYA(C.itemLine, 1));
  },
  screen(U, V) {
    let d = '';
    for (let x = -U / 2 + 0.12; x < U / 2 - 0.02; x += 0.12) d += L2(x, -V / 2, x, V / 2);
    let s = fpRect(U, V, 0.02) + path(d, SYA(C.wood, 0.7, 0.8));
    const n = Math.max(2, Math.round(U / 0.6));
    for (let i = 0; i < n; i++) s += circ(-U / 2 + (U * (i + 0.5)) / n, 0, V * 0.75, `fill="${C.grass}" fill-opacity=".5" stroke="${C.grass}" stroke-width=".7"${NS}`);
    return s;
  },
  gate(U, V) {
    let d = '';
    for (let x = -U / 2 + 0.1; x < U / 2 - 0.02; x += 0.1) d += L2(x, -V / 2, x, V / 2);
    return rect(-U / 2, -V / 2, U, V, 0, FPS('#2a2218', C.wood, 1)) + path(d, SYA(C.wood, 0.6, 0.7));
  },
  wallGondola(U, V) {
    let d = '';
    for (const k of [0.25, 0.5, 0.75]) d += L2(-U / 2 + 0.05, -V / 2 + V * k, U / 2 - 0.05, -V / 2 + V * k);
    const n = Math.max(1, Math.round(U / 1.0));
    for (let i = 1; i < n; i++) d += L2(-U / 2 + (U * i) / n, -V / 2, -U / 2 + (U * i) / n, V / 2);
    return fpRect(U, V, 0.03) + path(d, SYA(C.dim, 0.7, 0.8)) + path(L2(-U / 2, V / 2 - 0.04, U / 2, V / 2 - 0.04), SYA(C.accent, 1.1, 0.7));
  },
  // ---- casa: dormitorio, living, cocina, comedor, lavadero
  /** Cama: cabecera contra la pared (-V/2), almohadas, acolchado doblado; mesas de luz a los lados. */
  bed(U, V, it) {
    const two = U >= 1.15;
    const pw = two ? (U - 0.3) / 2 : U - 0.2;
    let s = '';
    if (!/sin mesas? de luz/i.test(it?.label ?? '')) {
      for (const sx of [-1, 1]) {
        const x = sx < 0 ? -U / 2 - 0.5 : U / 2 + 0.05;
        s += rect(x, -V / 2 + 0.02, 0.45, 0.4, 0.04, FPS(C.itemFill, C.itemLine, 0.9)) + circ(x + 0.225, -V / 2 + 0.22, 0.09, SYA(C.dim, 0.7, 0.8));
      }
    }
    s += fpRect(U, V, 0.06) + rect(-U / 2, -V / 2, U, 0.07, 0.02, `fill="${C.itemLine}" fill-opacity=".45"`);
    s += two
      ? rect(-U / 2 + 0.1, -V / 2 + 0.12, pw, 0.34, 0.06, SYA(C.itemLine, 0.8)) + rect(0.05, -V / 2 + 0.12, pw, 0.34, 0.06, SYA(C.itemLine, 0.8))
      : rect(-pw / 2, -V / 2 + 0.12, pw, 0.34, 0.06, SYA(C.itemLine, 0.8));
    const yf = -V / 2 + Math.min(0.64, V * 0.32), fold = Math.min(0.55, U * 0.36);
    return s + path(L2(-U / 2, yf, U / 2, yf) + L2(U / 2 - fold, yf, U / 2, yf + fold), SYA(C.dim, 0.8));
  },
  /** Placard: puertas corredizas al frente (+V/2), barral en trazos y perchas. */
  wardrobe(U, V) {
    const n = Math.max(2, Math.round(U / 0.6));
    let d = '', h = '';
    for (let i = 0; i < n; i++) {
      const y = V / 2 - (i % 2 ? 0.05 : 0.1); // hojas corredizas alternadas
      d += L2(-U / 2 + (U * i) / n + 0.03, y, -U / 2 + (U * (i + 1)) / n + (i < n - 1 ? 0.06 : -0.03), y);
    }
    for (let x = -U / 2 + 0.2; x < U / 2 - 0.1; x += 0.22) h += L2(x - 0.06, -V / 2 + 0.1, x + 0.06, V / 2 - 0.2);
    return fpRect(U, V, 0.02) + path(d, SYA(C.itemLine, 1)) + path(h, SYA(C.dim, 0.6, 0.5)) +
      path(L2(-U / 2 + 0.08, -0.04, U / 2 - 0.08, -0.04), `${SYA(C.dim, 0.8)} stroke-dasharray="3 2"`);
  },
  /**
   * Sofá: respaldo atrás (-V/2), apoyabrazos y almohadones. Si la huella es profunda (juego de living de
   * exterior) el sofá ocupa el fondo y adelante va la mesa baja; si el rótulo nombra alfombra o mesa baja,
   * se dibujan delante de la huella.
   */
  sofa(U, V, it) {
    const lbl = it?.label ?? '';
    const deep = V > 1.15;
    const sd = deep ? Math.min(0.9, V * 0.6) : V;
    const y0 = -V / 2;
    const arm = Math.min(0.16, U * 0.1), back = Math.min(0.2, sd * 0.25);
    const n = Math.max(2, Math.round((U - 2 * arm) / 0.65));
    let d = '';
    for (let i = 1; i < n; i++) {
      const x = -U / 2 + arm + ((U - 2 * arm) * i) / n;
      d += L2(x, y0 + back + 0.02, x, y0 + sd - 0.06);
    }
    let s = '';
    if (/alfombra/i.test(lbl) && !deep) s += rect(-U / 2 + 0.1, V / 2 + 0.08, U - 0.2, Math.min(1.25, U * 0.6), 0.03, `fill="${C.text}" fill-opacity=".03" stroke="${C.dim}" stroke-width=".7" stroke-dasharray="2 2.5"${NS}`);
    s += rect(-U / 2, y0, U, sd, 0.08, FPA) + rect(-U / 2 + 0.02, y0 + 0.02, U - 0.04, back, 0.05, SYA(C.itemLine, 0.8)) +
      rect(-U / 2 + 0.02, y0 + 0.02, arm, sd - 0.04, 0.05, SYA(C.itemLine, 0.8)) + rect(U / 2 - 0.02 - arm, y0 + 0.02, arm, sd - 0.04, 0.05, SYA(C.itemLine, 0.8)) + path(d, SYA(C.dim, 0.7));
    if (deep) s += rect(-U * 0.22, y0 + sd + 0.08, U * 0.44, Math.max(0.25, V - sd - 0.12), 0.04, FPS(C.itemFill, C.wood, 0.9));
    else if (/mesa (baja|ratona|de centro)/i.test(lbl)) s += rect(-U * 0.22, V / 2 + 0.35, U * 0.44, 0.5, 0.04, FPS(C.itemFill, C.wood, 0.9));
    return s;
  },
  /** Mesada de cocina contra la pared: bacha con grifería, anafe de 4 hornallas y, si se nombra, heladera. */
  kitchen(U, V, it) {
    const fr = /heladera/i.test(it?.label ?? '') ? Math.min(0.75, U * 0.28) : 0;
    const cu = U - fr, x0 = -U / 2, x1 = x0 + cu;
    let s = rect(x0, -V / 2, cu, V, 0.03, FPA);
    const bw = Math.min(0.75, cu * 0.26), bx = x0 + cu * 0.3;
    s += rect(bx - bw / 2, -V / 2 + 0.1, bw, V - 0.2, 0.06, SYA(C.ink2, 0.9)) + circ(bx, -V / 2 + 0.055, 0.03, `fill="${C.ink2}"`);
    const ax = x1 - Math.min(0.48, cu * 0.2), ay = Math.min(0.13, V * 0.21);
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) s += circ(ax + dx * 0.14, dy * ay, 0.075, SYA(C.ink2, 0.8));
    s += path(L2(x0 + 0.04, V / 2 - 0.05, x1 - 0.04, V / 2 - 0.05), SYA(C.dim, 0.6, 0.7));
    if (fr) {
      s += rect(x1 + 0.02, -V / 2, fr - 0.02, V, 0.04, FPA) + path(L2(x1 + 0.06, V / 2 - 0.07, U / 2 - 0.04, V / 2 - 0.07), SYA(C.dim, 0.9)) +
        snow(x1 + fr / 2, -0.05, Math.min(fr, V) * 0.2);
    }
    return s;
  },
  /** Mesa de comedor con sillas alrededor (redonda si el rótulo lo dice o la huella es cuadrada). */
  dining(U, V, it) {
    const lbl = it?.label ?? '';
    const round = /redond/i.test(lbl) || Math.abs(U - V) < 0.05;
    const n = it?.seats ?? (Number(/para\s*(\d+)/i.exec(lbl)?.[1] ?? /(\d+)\s*silla/i.exec(lbl)?.[1]) ||
      (round ? 4 : 2 * Math.max(1, Math.floor(U / 0.6)) + (U >= 1.4 ? 2 : 0)));
    const cw = 0.42, cd = 0.4, g = 0.05;
    // silla en coordenadas propias: asiento hacia -y (la mesa), respaldo en +y
    const chair = (x, y, deg) => `<g transform="translate(${pt(x, y)}) rotate(${n3(deg)})">` +
      rect(-cw / 2, -cd / 2, cw, cd, 0.06, FPS(C.itemFill, C.itemLine, 0.9)) + path(L2(-cw / 2 + 0.05, cd / 2 - 0.07, cw / 2 - 0.05, cd / 2 - 0.07), SYA(C.dim, 0.9)) + '</g>';
    let s = '';
    if (round) {
      const R = Math.min(U, V) / 2;
      for (let k = 0; k < n; k++) {
        const a = -Math.PI / 2 + (2 * Math.PI * k) / n;
        const rr = R + g + cd / 2 - 0.08;
        s += chair(Math.cos(a) * rr, Math.sin(a) * rr, (a * 180) / Math.PI - 90);
      }
      return s + circ(0, 0, R, FPA) + circ(0, 0, R * 0.32, SYA(C.dim, 0.7, 0.6));
    }
    // cabeceras: dos si hay 6 o más lugares y la mesa es larga; una si el número es impar
    const heads = n >= 6 && U >= 1.4 ? 2 : n % 2;
    const per = Math.ceil((n - heads) / 2);
    for (let i = 0; i < per; i++) {
      const x = -U / 2 + (U * (i + 0.5)) / per;
      s += chair(x, -V / 2 - g - cd / 2 + 0.08, 180);
      if (i < n - heads - per) s += chair(x, V / 2 + g + cd / 2 - 0.08, 0);
    }
    if (heads >= 1) s += chair(U / 2 + g + cd / 2 - 0.08, 0, -90);
    if (heads >= 2) s += chair(-U / 2 - g - cd / 2 + 0.08, 0, 90);
    return s + fpRect(U, V, 0.05) + path(L2(-U / 2 + 0.12, 0, U / 2 - 0.12, 0), `${SYA(C.dim, 0.6, 0.45)} stroke-dasharray="2 3"`);
  },
  /** Lavarropas + secarropas (o un solo lavarropas) con tambor; estante arriba en trazos si se nombra. */
  laundry(U, V, it) {
    const one = it?.type === 'washer';
    const n = one ? 1 : clamp(Math.round(U / 0.62), 1, 3);
    const mw = U / n;
    let s = '';
    for (let i = 0; i < n; i++) {
      const cx = -U / 2 + mw * (i + 0.5), w = mw - 0.04, h = V - 0.02;
      const r = Math.min(w, h) * 0.3;
      s += rect(cx - w / 2, -V / 2 + 0.01, w, h, 0.05, FPA) + path(L2(cx - w / 2 + 0.05, -V / 2 + 0.1, cx + w / 2 - 0.05, -V / 2 + 0.1), SYA(C.dim, 0.7)) +
        circ(cx, 0.05, r, SYA(C.ink2, 0.9));
      // lavarropas: puerta del tambor; secarropas: rejilla de ventilación
      s += i % 2 === 0 ? circ(cx, 0.05, r * 0.6, SYA(C.dim, 0.7, 0.8)) : path(L2(cx - r * 0.5, 0.05, cx + r * 0.5, 0.05) + L2(cx - r * 0.4, 0.05 - r * 0.35, cx + r * 0.4, 0.05 - r * 0.35) + L2(cx - r * 0.4, 0.05 + r * 0.35, cx + r * 0.4, 0.05 + r * 0.35), SYA(C.dim, 0.7, 0.8));
    }
    if (/estante/i.test(it?.label ?? '')) s += path(L2(-U / 2, -V / 2 + 0.28, U / 2, -V / 2 + 0.28), `${SYA(C.dim, 0.8)} stroke-dasharray="4 3"`);
    return s;
  },
  washer(U, V, it) {
    return ITEM_DRAW.laundry(U, V, { ...it, type: 'washer' });
  },
  /** Mueble de TV: mueble bajo con la pantalla de canto contra la pared. */
  tv(U, V) {
    const sw = Math.min(U - 0.16, 1.5);
    return fpRect(U, V, 0.03) + rect(-sw / 2, -V / 2 + 0.05, sw, 0.05, 0.01, `fill="${C.ink2}"`) +
      path(L2(-0.12, -V / 2 + 0.1, 0.12, -V / 2 + 0.1) + L2(-U / 6, -V / 2 + 0.16, -U / 6, V / 2 - 0.03) + L2(U / 6, -V / 2 + 0.16, U / 6, V / 2 - 0.03), SYA(C.dim, 0.7, 0.8));
  },
  // ---- escaleras
  /**
   * Escalera recta (huellas, línea de huella con flecha de subida y corte de la planta en zigzag; arriba
   * del corte, en trazos) o caracol (rótulo "caracol" o `spiral: true`): círculo con flecha de subida.
   * Sube hacia `face` si se da, o hacia donde diga el rótulo ("hacia el fondo" = sur), si no hacia +U.
   */
  stair(U, V, it) {
    if (isSpiral(it)) return spiralGlyph(Math.min(U, V) / 2, it);
    const dir = stairDir(it);
    const n = Math.max(3, Math.round(U / 0.27));
    const step = U / n;
    const cut = it?._full ? null : 0.42;
    let solid = '', dashed = '';
    for (let i = 1; i < n; i++) {
      const x = -U / 2 + step * i;
      const t = dir > 0 ? i / n : 1 - i / n; // fracción recorrida desde el arranque
      if (cut != null && t > cut + 1e-6) dashed += L2(x, -V / 2, x, V / 2);
      else solid += L2(x, -V / 2, x, V / 2);
    }
    let s = fpRect(U, V, 0.02) + path(solid, SYA(C.itemLine, 0.8, 0.85)) + (dashed ? path(dashed, `${SYA(C.dim, 0.7, 0.8)} stroke-dasharray="3 2.5"`) : '');
    if (cut != null) {
      const xc = dir * (-U / 2 + U * cut);
      s += path(`M${pt(xc - 0.1, -V / 2)}L${pt(xc + 0.05, -0.07)}L${pt(xc - 0.05, 0.07)}L${pt(xc + 0.1, V / 2)}`, SYA(C.itemLine, 1));
    }
    const xa = -dir * (U / 2 - step * 0.5), xb = dir * (U / 2 - step * 0.3);
    return s + circ(xa, 0, 0.055, `fill="${C.text}"`) + path(L2(xa, 0, xb - dir * 0.16, 0), SYA(C.text, 1.1)) + arrowHead(xb, 0, dir > 0 ? 0 : 180, 0.24, C.text);
  },
  // ---- negocio: fiambrería, taller
  /**
   * Fiambrería: vitrina refrigerada de frente curvo hacia el cliente (+V/2) y, contra la pared (-V/2),
   * la mesada con la cortadora (disco redondo) y la balanza. En el medio, el pasillo de quien atiende.
   */
  deli(U, V) {
    const dv = Math.min(0.95, V * 0.4), dm = Math.min(0.62, V * 0.26);
    const u = U / 2 - 0.04, yv0 = V / 2 - dv, yv1 = V / 2 - 0.17, apex = V / 2 - 0.01;
    let s = rect(-U / 2, -V / 2, U, V, 0.04, 'class="p2d-hit" fill="#000" fill-opacity="0"') +
      rect(-U / 2, -V / 2, U, V, 0.04, `fill="none" stroke="${C.dim}" stroke-width=".7" stroke-dasharray="3 3"${NS}`);
    // vitrina: frente curvo (Bézier cuadrática con el vértice en el borde de la huella)
    s += `<path d="M${pt(-u, yv0)}H${n3(u)}V${n3(yv1)}Q0 ${n3(2 * apex - yv1)} ${pt(-u, yv1)}Z" ${FPA}/>`;
    const gi = 0.09, gy1 = yv1 - 0.02, gApex = apex - gi;
    s += path(`M${pt(-u + gi, gy1)}Q0 ${n3(2 * gApex - gy1)} ${pt(u - gi, gy1)}`, SYA(C.glass, 1.2));
    const nt = Math.max(2, Math.round((2 * u - 0.3) / 0.55)), tw = (2 * u - 0.24) / nt;
    const th = Math.max(0.12, (yv1 - yv0) * 0.55);
    for (let i = 0; i < nt; i++) s += rect(-u + 0.12 + tw * i + 0.03, yv0 + 0.09, tw - 0.06, th, 0.03, SYA(C.dim, 0.7, 0.8));
    s += snow(0, (yv0 + 0.09 + th + gy1) / 2, 0.07); // refrigerada: entre las bandejas y el vidrio
    // mesada de atrás: cortadora (disco + carro) y balanza (plato + visor)
    const ym = -V / 2 + dm / 2;
    s += rect(-u, -V / 2, 2 * u, dm, 0.03, FPA);
    const xs = -u + 0.45, rb = Math.min(0.17, dm * 0.3);
    s += rect(xs - 0.25, ym - dm * 0.36, 0.42, dm * 0.72, 0.04, SYA(C.dim, 0.8)) + circ(xs + 0.05, ym, rb, SYA(C.text, 1.2)) +
      circ(xs + 0.05, ym, rb * 0.25, `fill="${C.ink2}"`) + path(L2(xs - 0.2, ym + rb + 0.02, xs + 0.12, ym + rb + 0.02), SYA(C.ink2, 1.1));
    const xb = u - 0.3;
    s += rect(xb - 0.17, ym - dm * 0.3, 0.34, dm * 0.62, 0.03, SYA(C.ink2, 0.9)) + circ(xb, ym + 0.03, Math.min(0.1, dm * 0.18), SYA(C.dim, 0.8)) +
      path(L2(xb - 0.1, ym - dm * 0.22, xb + 0.1, ym - dm * 0.22), SYA(C.accent, 1.2, 0.85));
    return s;
  },
  /** Banco de trabajo: tapa de madera, morsa en una punta y tablero de herramientas contra la pared. */
  workbench(U, V, it) {
    let s = fpRect(U, V, 0.02);
    let d = '';
    for (let y = -V / 2 + 0.16; y < V / 2 - 0.05; y += 0.12) d += L2(-U / 2 + 0.04, y, U / 2 - 0.04, y);
    s += path(d, SYA(C.wood, 0.6, 0.55)) + rect(U / 2 - 0.3, V / 2 - 0.2, 0.22, 0.24, 0.02, FPS(C.itemFill, C.ink2, 1));
    if (/herramient/i.test(it?.label ?? '')) {
      s += rect(-U / 2, -V / 2, U, 0.09, 0, `fill="${C.wood}" fill-opacity=".4"`);
      let dots = '';
      for (let x = -U / 2 + 0.1; x < U / 2 - 0.05; x += 0.1) dots += circ(x, -V / 2 + 0.045, 0.012, `fill="${C.bg}"`);
      s += dots;
    }
    return s;
  },
  /** Estantería de depósito: módulos con cajas. */
  shelf(U, V) {
    const n = Math.max(1, Math.round(U / 0.45));
    let d = '', b = '';
    for (let i = 1; i < n; i++) d += L2(-U / 2 + (U * i) / n, -V / 2, -U / 2 + (U * i) / n, V / 2);
    for (let i = 0; i < n; i++) {
      const x = -U / 2 + (U * (i + 0.5)) / n, bw = (U / n) * 0.62;
      b += rect(x - bw / 2, -V / 2 + 0.07, bw, V - 0.16, 0.02, SYA(C.dim, 0.7, 0.8));
    }
    return fpRect(U, V, 0.02) + path(d, SYA(C.itemLine, 0.8, 0.8)) + b;
  },
  /** Equipo de aire acondicionado (unidad exterior): ventilador con aspas y rejilla al frente. */
  ac(U, V) {
    const r = Math.min(U, V) * 0.34, cy = -V * 0.06;
    let bl = '';
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3;
      bl += `M${pt(Math.cos(a) * r * 0.22, cy + Math.sin(a) * r * 0.22)}Q${pt(Math.cos(a + 0.6) * r * 0.75, cy + Math.sin(a + 0.6) * r * 0.75)} ${pt(Math.cos(a + 0.3) * r * 0.95, cy + Math.sin(a + 0.3) * r * 0.95)}`;
    }
    let g = '';
    for (let x = -U / 2 + 0.1; x < U / 2 - 0.06; x += 0.08) g += L2(x, V / 2 - 0.1, x, V / 2 - 0.04);
    return fpRect(U, V, 0.03) + circ(0, cy, r, SYA(C.ink2, 0.9)) + path(bl, SYA(C.dim, 0.9)) + circ(0, cy, r * 0.12, `fill="${C.ink2}"`) + path(g, SYA(C.dim, 0.6, 0.7));
  },
  // ---- quincho, pileta y jardín
  /** Parrilla de ladrillo: hogar con hierros y brasero, campana en trazos; mesada si el rótulo la nombra. */
  grill(U, V, it) {
    const mesada = /mesada/i.test(it?.label ?? '');
    const gw = mesada ? Math.min(U * 0.58, 1.4) : U - 0.36;
    const gx0 = mesada ? -U / 2 + 0.08 : -gw / 2, gx1 = gx0 + gw - (mesada ? 0.08 : 0);
    let s = rect(gx0 - 0.1, -V / 2 - 0.08, gx1 - gx0 + 0.2, V + 0.04, 0, `fill="none" stroke="${C.dim}" stroke-width=".8" stroke-dasharray="4 3"${NS}`);
    s += rect(-U / 2, -V / 2, U, V, 0.03, FPS('#2a201b', '#b0705a', 1));
    let br = '';
    for (let y = -V / 2 + 0.07; y < V / 2; y += 0.07) br += L2(-U / 2 + 0.02, y, gx0 - 0.02, y) + (mesada ? '' : L2(gx1 + 0.02, y, U / 2 - 0.02, y));
    s += path(br, SYA('#b0705a', 0.5, 0.5));
    const iy0 = -V / 2 + 0.12, iy1 = V / 2 - 0.08;
    s += rect(gx0, iy0, gx1 - gx0, iy1 - iy0, 0.02, `fill="#141210" stroke="${C.ink2}" stroke-width=".9"${NS}`);
    let bars = '';
    for (let x = gx0 + 0.07; x < gx1 - 0.03; x += 0.065) bars += L2(x, iy0 + 0.04, x, iy1 - 0.04);
    s += path(bars, SYA(C.dim, 0.6, 0.85)) + rect(gx0 + 0.04, iy0 + 0.03, Math.min(0.3, gw * 0.22), (iy1 - iy0) * 0.45, 0.02, SYA('#d08a4a', 0.9, 0.8));
    if (mesada) s += path(L2(gx1 + 0.08, -V / 2, gx1 + 0.08, V / 2), SYA('#b0705a', 0.9)) + path(L2(gx1 + 0.12, V / 2 - 0.06, U / 2 - 0.05, V / 2 - 0.06), SYA(C.dim, 0.6, 0.7));
    return s;
  },
  /** Reposeras (respaldo y listones) con mesitas entre ellas y sombrilla (copa en trazos) si se nombran. */
  lounger(U, V, it) {
    const lbl = it?.label ?? '';
    const n = it?.count ?? (Number(/(\d+)\s*reposer/i.exec(lbl)?.[1]) || Math.max(1, Math.round(U / 1.2)));
    const pitch = U / n, lw = Math.min(0.66, pitch * 0.62), ll = Math.min(1.95, V - 0.04), y0 = -ll / 2;
    let s = rect(-U / 2, -V / 2, U, V, 0, 'class="p2d-hit" fill="#000" fill-opacity="0"');
    for (let i = 0; i < n; i++) {
      const cx = -U / 2 + pitch * (i + 0.5);
      let sl = '';
      for (let y = y0 + ll * 0.34 + 0.11; y < y0 + ll - 0.07; y += 0.11) sl += L2(cx - lw / 2 + 0.06, y, cx + lw / 2 - 0.06, y);
      s += rect(cx - lw / 2, y0, lw, ll, 0.08, FPA) + path(L2(cx - lw / 2, y0 + ll * 0.34, cx + lw / 2, y0 + ll * 0.34), SYA(C.itemLine, 0.8)) +
        path(sl, SYA(C.dim, 0.6, 0.6)) + rect(cx - lw / 2 + 0.08, y0 + 0.07, lw - 0.16, ll * 0.34 - 0.14, 0.05, SYA(C.dim, 0.7));
      if (/mesit/i.test(lbl) && i < n - 1) s += circ(cx + pitch / 2, y0 + 0.4, Math.min(0.18, (pitch - lw) * 0.36), FPS(C.itemFill, C.wood, 0.9));
    }
    if (/sombrill/i.test(lbl)) {
      const px = n > 1 ? -U / 2 + pitch : 0, py = y0 + 0.4, R = Math.min(1.1, U * 0.3);
      let rib = '';
      for (let k = 0; k < 8; k++) rib += L2(px, py, px + Math.cos((k * Math.PI) / 4) * R, py + Math.sin((k * Math.PI) / 4) * R);
      s += circ(px, py, R, `fill="${C.text}" fill-opacity=".04" stroke="${C.ink2}" stroke-width=".8" stroke-dasharray="4 3"${NS}`) +
        path(rib, SYA(C.dim, 0.6, 0.45)) + circ(px, py, 0.05, `fill="${C.ink2}"`);
    }
    return s;
  },
  /** Hamaca paraguaya: tela en forma de lente, cuerdas y los dos puntos de amarre. */
  hammock(U, V) {
    const a = U / 2 - 0.08, e = a - 0.42, bw = Math.min(V * 0.42, 0.5);
    let s = rect(-U / 2, -V / 2, U, V, 0, 'class="p2d-hit" fill="#000" fill-opacity="0"');
    s += `<path d="M${pt(-e, 0)}Q0 ${n3(-2 * bw)} ${pt(e, 0)}Q0 ${n3(2 * bw)} ${pt(-e, 0)}Z" ${FPS('#22201c', C.itemLine, 1)}/>`;
    let st = '';
    for (const k of [-0.5, 0, 0.5]) st += `M${pt(-e * 0.92, 0)}Q0 ${n3(2 * bw * k)} ${pt(e * 0.92, 0)}`;
    return s + path(st, SYA('#c9846a', 0.7, 0.75)) + path(L2(-a, 0, -e, 0) + L2(a, 0, e, 0), SYA(C.dim, 0.8)) +
      rect(-a - 0.07, -0.07, 0.14, 0.14, 0.02, FPS(C.itemFill, C.wood, 1)) + rect(a - 0.07, -0.07, 0.14, 0.14, 0.02, FPS(C.itemFill, C.wood, 1));
  },
  /** Cascadita de piedra: piedras atrás y el agua que cae hacia el frente (+V/2). */
  waterfall(U, V) {
    const r = rng(31);
    const n = Math.max(3, Math.round(U / 0.35));
    let s = rect(-U / 2, -V / 2, U, V, 0.06, 'class="p2d-hit" fill="#000" fill-opacity="0"');
    for (let i = 0; i < n; i++) {
      const cx = -U / 2 + (U * (i + 0.5)) / n, cy = -V * 0.16 + (r() - 0.5) * V * 0.18;
      s += circ(cx, cy, Math.min((U / n) * 0.56, V * 0.3) * (0.8 + r() * 0.35), FPS('#2a2824', '#9a958d', 0.9));
    }
    let wv = '';
    for (const k of [-0.28, 0, 0.28]) {
      const x = U * k, y = V * 0.08, hh = V * 0.17;
      wv += `M${pt(x, y)}q${n3(0.04)} ${n3(hh / 2)} 0 ${n3(hh)}t0 ${n3(hh)}`;
    }
    return s + path(wv, SYA(C.glass, 1, 0.85)) + path(`M${pt(-U * 0.32, V / 2 - 0.02)}Q0 ${n3(V / 2 + 0.06)} ${pt(U * 0.32, V / 2 - 0.02)}`, SYA(C.glass, 0.8, 0.6));
  },
  car(U, V) {
    const ww = U * 0.16, wh = V * 0.12;
    let s = '';
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) s += rect(sx * U * 0.32 - ww / 2, sy * (V / 2 - wh / 2) - wh / 2, ww, wh, wh / 3, `fill="#0d0e10" stroke="${C.itemLine}" stroke-width=".7"${NS}`);
    return s + rect(-U / 2, -V / 2 + 0.05, U, V - 0.1, Math.min(0.35, V / 3), FPA) +
      rect(-U * 0.12, -V / 2 + 0.18, U * 0.34, V - 0.36, 0.12, SYA(C.dim, 0.8)) + path(L2(U * 0.22, -V / 2 + 0.2, U * 0.22, V / 2 - 0.2) + L2(-U * 0.12, -V / 2 + 0.2, -U * 0.12, V / 2 - 0.2), SYA(C.glass, 1, 0.8));
  },
  liquorShelf(U, V) {
    let s = fpRect(U, V, 0.03) + path(L2(-U / 2 + 0.04, V * 0.1, U / 2 - 0.04, V * 0.1), SYA(C.wood, 1.1));
    for (let x = -U / 2 + 0.12; x < U / 2 - 0.06; x += 0.16) s += circ(x, -V * 0.12, Math.min(0.045, V * 0.18), SYA(C.ink2, 0.7, 0.8));
    return s;
  },
  _(U, V) {
    return fpRect(U, V, 0.05) + path(L2(-U / 2, -V / 2, U / 2, V / 2), SYA(C.dim, 0.7, 0.6));
  },
};

/** Tipos de equipamiento con glifo propio (los demás se dibujan como caja con diagonal). */
export const GLYPH_TYPES = Object.freeze(Object.keys(ITEM_DRAW).filter((k) => k !== '_'));
const ORIENTED = new Set(['sofa', 'wardrobe', 'kitchen', 'bed', 'wallGondola', 'counter', 'counterSS', 'sink', 'fridgeSS', 'fridges', 'candy', 'rustic',
  'deli', 'laundry', 'washer', 'grill', 'workbench', 'shelf', 'tv', 'ac', 'waterfall']);
// Las escaleras se orientan por su eje largo (face indica hacia dónde suben, ver stairDir).
const FRAME_FREE = new Set(['stair']);
const OPP = { N: 'S', S: 'N', E: 'O', O: 'E' };
/** Frente de un item sin `face`: de espaldas a la pared más cercana (la cama, con la cabecera contra la pared). */
export function inferFace(it, zones = []) {
  if (it.face) return it.face;
  if (!ORIENTED.has(it.type)) return null;
  const zn = zoneAt(zones, it.x, it.z);
  if (!zn) return null;
  const r = itemRect(it);
  const gap = { O: r.x0 - zn.x0, E: zn.x1 - r.x1, N: r.z0 - zn.z0, S: zn.z1 - r.z1 };
  const longX = it.w >= it.d;
  const c = it.type === 'bed' ? (longX ? ['O', 'E'] : ['N', 'S']) : longX ? ['N', 'S'] : ['O', 'E'];
  return OPP[gap[c[0]] <= gap[c[1]] ? c[0] : c[1]];
}
/** Marco de dibujo de un item ya resuelto (frente inferido; las escaleras van por su eje largo). */
export function itemFrameOf(it, zones = []) {
  if (FRAME_FREE.has(it.type)) return itemFrame({ ...it, face: undefined });
  const face = inferFace(it, zones);
  return itemFrame(face ? { ...it, face } : it);
}
/** Caja local {x0,x1,y0,y1} de todo lo que dibuja un glifo (sillas, mesas de luz, sombrilla, alfombra...). */
function glyphBox(it, U, V) {
  const b = { x0: -U / 2, x1: U / 2, y0: -V / 2, y1: V / 2 };
  const lbl = it.label ?? '';
  const pad = (d) => ({ x0: b.x0 - d, x1: b.x1 + d, y0: b.y0 - d, y1: b.y1 + d });
  switch (it.type) {
    case 'table': return pad(0.44);
    case 'dining': return pad(0.42);
    case 'bed': return /sin mesas? de luz/i.test(lbl) ? b : { ...b, x0: b.x0 - 0.5, x1: b.x1 + 0.5 };
    case 'bar': return { ...b, y1: b.y1 + 0.5 };
    case 'cookline': return pad(0.1);
    case 'grill': return pad(0.08);
    case 'sofa': {
      if (V <= 1.15 && /alfombra/i.test(lbl)) return { ...b, y1: b.y1 + 0.08 + Math.min(1.25, U * 0.6) };
      if (V <= 1.15 && /mesa (baja|ratona|de centro)/i.test(lbl)) return { ...b, y1: b.y1 + 0.85 };
      return b;
    }
    case 'lounger': {
      if (!/sombrill/i.test(lbl)) return b;
      const R = Math.min(1.1, U * 0.3), py = -Math.min(1.95, V - 0.04) / 2 + 0.4;
      return { ...b, y0: Math.min(b.y0, py - R), y1: Math.max(b.y1, py + R) };
    }
    default: return b;
  }
}
/** Caja del mundo que ocupa el dibujo de un item (para que rótulos y cotas no lo tapen). */
export function itemExtent(it, zones = [], pad = 0) {
  const f = itemFrameOf(it, zones);
  const b = glyphBox(it, f.U, f.V);
  const a = (f.ang * Math.PI) / 180, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
  const xs = [], zs = [];
  for (const [x, y] of [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]]) {
    xs.push(it.x + x * c - y * s);
    zs.push(it.z + x * s + y * c);
  }
  return { x0: Math.min(...xs) - pad, x1: Math.max(...xs) + pad, z0: Math.min(...zs) - pad, z1: Math.max(...zs) + pad };
}
/** Huellas de equipamiento. ghost: sin interacción (planta baja de referencia). */
function itemsMarkup(items, zones = [], { ghost = false } = {}) {
  return items.map((it) => {
    const f = itemFrameOf(it, zones);
    const draw = ITEM_DRAW[it.type] ?? ITEM_DRAW._;
    const tr = `translate(${pt(it.x, it.z)})${f.ang ? ` rotate(${f.ang})` : ''}`;
    if (ghost) return `<g transform="${tr}">${draw(f.U, f.V, it)}</g>`;
    return `<g class="p2d-item${it.stage === 2 ? ' p2d-s2' : ''}" data-kind="item" data-id="${esc(it.id)}" transform="${tr}">${draw(f.U, f.V, it)}</g>`;
  }).join('');
}
function badgesMarkup(items) {
  return items.map((it, i) =>
    `<g class="p2d-badge" data-kind="item" data-id="${esc(it.id)}" data-prio="${n3(it.w * it.d)}" data-x="${n3(it.x)}" data-z="${n3(it.z)}" data-cb="-8.5 -8.5 8.5 8.5" transform="translate(${pt(it.x, it.z)})"><g class="p2d-ui">` +
    `<circle r="7.6" fill="${C.bg}" stroke="${C.accent}" stroke-width="1.3"/><text y="3.3" font-size="9.5" font-weight="700" text-anchor="middle" fill="${C.accent}">${i + 1}</text></g></g>`).join('');
}

// ------------------------------------------------------------------ elementos del relevamiento
function canopy(x, z, r) {
  const N = 22;
  let d = '';
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const rr = r * (1 + 0.035 * Math.sin(i * 2.7));
    const p = pt(x + Math.cos(a) * rr, z + Math.sin(a) * rr);
    d += i ? `A${n3(r * 0.2)} ${n3(r * 0.2)} 0 0 1 ${p}` : `M${p}`;
  }
  return `<path d="${d}Z" fill="${C.grass}" fill-opacity=".16" stroke="${C.grass}" stroke-opacity=".8" stroke-width="1"${NS}/>` +
    circ(x, z, r * 0.55, `fill="none" stroke="${C.grass}" stroke-opacity=".35" stroke-width=".7" stroke-dasharray="3 3"${NS}`);
}
// Elementos del relevamiento que siguen en la propuesta (el horno queda en el quincho nuevo).
const PROPOSAL_FEATURES = new Set(['tree', 'signFrame', 'oven']);
function featuresMarkup(features, mode) {
  const out = [];
  const labs = [];
  const boxes = [];
  const lab = (x, z, text, { fs = 0.26, fill = C.ink2, anchor = 'middle', rot = 0, p = 300 } = {}) => {
    const meta = { k: 'f', x, z, rot, fs, min: 7.5, max: 11.5, hide: 0.9, p, tw: textWidthEm(text), a: anchor === 'start' ? 's' : anchor === 'end' ? 'e' : 'm' };
    labs.push(textLabel(meta, text, { fill, italic: true, anchor }));
    boxes.push({ ...labelBox(meta, { visible: true, fs, x, z }), w: 2 });
  };
  for (const ft of features ?? []) {
    if (mode === 'proposal' && !PROPOSAL_FEATURES.has(ft.type)) continue;
    const g = (inner) => out.push(`<g class="p2d-feat" data-kind="feature" data-id="${esc(ft.id)}">${inner}</g>`);
    if (ft.type === 'tree') {
      g(canopy(ft.x, ft.z, ft.r ?? 3) + circ(ft.x, ft.z, 0.28, `fill="#4f6b41" stroke="#87a574" stroke-width=".8"${NS}`));
      lab(ft.x, ft.z + 0.85, 'nogal', { fs: 0.4, fill: '#8fae7b', p: 340 });
    } else if (ft.type === 'fence' && ft.a && ft.b) {
      const [ax, az] = ft.a, [bx, bz] = ft.b;
      const L = Math.hypot(bx - ax, bz - az), n = Math.max(2, Math.floor(L / 0.5));
      let d = `M${pt(ax, az)}L${pt(bx, bz)}`;
      for (let i = 1; i < n; i++) {
        const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n;
        d += `M${pt(x - 0.07, z - 0.07)}L${pt(x + 0.07, z + 0.07)}M${pt(x - 0.07, z + 0.07)}L${pt(x + 0.07, z - 0.07)}`;
      }
      g(`<path d="${d}" fill="none" stroke="${C.ink2}" stroke-width=".9"${NS}/>`);
      lab(ax + 0.2, az + 0.42, 'cerco de alambre romboidal', { anchor: 'start', fill: C.ink3 });
    } else if (ft.type === 'signFrame') {
      const len = ft.w ?? 2.6;
      g(rect(ft.x - 0.07, ft.z - len / 2, 0.14, len, 0, `fill="${C.wall}" fill-opacity=".08" stroke="${C.wall}" stroke-width="1" stroke-dasharray="4 2.5"${NS}`));
      lab(ft.x + 0.3, ft.z - len / 2 + 0.35, mode === 'proposal' ? 'cartel perpendicular nuevo (estructura existente, en altura)' : 'estructura de cartel vacía (en altura)', { anchor: 'start' });
    } else if (ft.type === 'oven') {
      g(circ(ft.x, ft.z, 0.7, `fill="#2a211b" stroke="#b08a6a" stroke-width="1"${NS}`) + circ(ft.x, ft.z, 0.42, SYA('#b08a6a', 0.7, 0.6)) +
        rect(ft.x - 0.2, ft.z - 0.98, 0.4, 0.34, 0.05, SYA('#b08a6a', 0.9)));
      lab(ft.x + 1.0, ft.z + 0.1, 'horno de barro', { anchor: 'start' });
    } else if (ft.type === 'brush') {
      const r = rng(19);
      let d = '';
      for (let i = 0; i <= 12; i++) {
        const a = (i / 12) * Math.PI * 2, rr = i === 12 ? 1.1 : 0.9 + r() * 0.45;
        d += `${i ? 'L' : 'M'}${pt(ft.x + Math.cos(a) * rr * 1.25, ft.z + Math.sin(a) * rr)}`;
      }
      let s = '';
      for (let i = 0; i < 7; i++) s += L2(ft.x - 1 + r() * 0.8, ft.z - 0.6 + r() * 1.2, ft.x + 0.2 + r() * 0.8, ft.z - 0.6 + r() * 1.2);
      g(`<path d="${d}Z" fill="#26231e" stroke="#8a7a62" stroke-width=".8"${NS}/>` + path(s, SYA('#8a7a62', 0.7, 0.8)));
      lab(ft.x, ft.z + 1.55, 'pila de ramas');
    } else if (ft.type === 'gas') {
      g(circ(ft.x, ft.z, 0.1, `fill="#d2a24c"`));
      lab(ft.x, ft.z - 0.3, 'gas', { fs: 0.2 });
    } else if (ft.type === 'panel') {
      g(rect(ft.x - 0.07, ft.z - 0.22, 0.14, 0.44, 0.02, `fill="#2b2b2f" stroke="${C.ink2}" stroke-width=".8"${NS}`));
      lab(ft.x + 0.25, ft.z + 0.05, 'tablero', { fs: 0.2, anchor: 'start' });
    } else if (ft.type === 'ac') {
      g(rect(ft.x - 0.45, ft.z - 0.11, 0.9, 0.22, 0.03, `fill="#26282c" stroke="${C.ink2}" stroke-width=".8"${NS}`));
      lab(ft.x, ft.z - 0.38, 'aire split', { fs: 0.2 });
    }
  }
  return { markup: out.join(''), labels: labs.join(''), boxes };
}

// ------------------------------------------------------------------ cámaras de seguridad (propuesta)
function cctvMarkup(list) {
  return (list ?? []).filter((c) => Array.isArray(c?.pos) && Array.isArray(c?.look)).map((c) => {
    const x = c.pos[0], z = c.pos[2];
    const dx = c.look[0] - x, dz = c.look[2] - z;
    const R = clamp(Math.hypot(dx, dz), 1, 7);
    const deg = n3((Math.atan2(dx, -dz) * 180) / Math.PI);
    const a = Math.PI / 4, sx = n3(Math.sin(a) * R), sy = n3(-Math.cos(a) * R);
    return `<g class="p2d-cctv" data-kind="cctv" data-id="${esc(c.id)}" transform="translate(${pt(x, z)})">` +
      `<path class="p2d-cctv-cone" d="M0 0L${-sx} ${sy}A${n3(R)} ${n3(R)} 0 0 1 ${sx} ${sy}Z" transform="rotate(${deg})" fill="${C.glass}" fill-opacity=".06" stroke="${C.glass}" stroke-opacity=".4" stroke-width=".8" stroke-dasharray="3 3"${NS}/>` +
      `<g class="p2d-ui"><circle class="p2d-hit" r="9" fill="#000" fill-opacity="0"/><g transform="rotate(${deg})"><path d="M-2.6 -4L-4.2 -8.5H4.2L2.6 -4Z" fill="${C.glass}"/><rect x="-4" y="-4.5" width="8" height="9" rx="2" fill="${C.bg}" stroke="${C.glass}" stroke-width="1.3"/></g>` +
      `<text x="7" y="3.4" font-size="8.5" font-weight="700" fill="${C.glass}"${HALO(2.6)}>${esc(c.id)}</text></g></g>`;
  }).join('');
}

// ------------------------------------------------------------------ fotos del relevamiento
function photosMarkup(uid, photos) {
  const R = 1.6, A = Math.PI / 6;
  const sx = n3(Math.sin(A) * R), sy = n3(-Math.cos(A) * R);
  const cone = `M0 0L${-sx} ${sy}A${R} ${R} 0 0 1 ${sx} ${sy}Z`;
  return photos.filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.z)).map((p) => {
    const h = Number.isFinite(p.heading) ? p.heading : null;
    return `<g class="p2d-photo" data-kind="photo" data-id="${esc(p.id)}" transform="translate(${pt(p.x, p.z)})">` +
      (h != null ? `<path class="p2d-cone" d="${cone}" transform="rotate(${n3(h)})" fill="url(#${uid}-cone)"/>` : '') +
      `<g class="p2d-ui"><circle class="p2d-hit" r="9" fill="#000" fill-opacity="0"/><circle class="p2d-pdot" r="3.3" fill="${C.text}" stroke="${C.bg}" stroke-width="1.4"/>` +
      `<text class="p2d-photo-num" x="7" y="-6" font-size="10.5" font-weight="650" fill="${C.text}"${HALO(3)}>${esc(p.id)}</text></g></g>`;
  }).join('');
}

// ------------------------------------------------------------------ escenas: plantas
const layer = (name, inner) => `<g class="p2d-layer p2d-layer-${name}">${inner}</g>`;
const zArea = (layout, zn) => (typeof layout.zoneArea === 'function' ? layout.zoneArea(zn) : areaOf(zn));
export const shortName = (n) => String(n ?? '').split(' — ')[0].replace(/\s*\([^)]*\)/g, '').trim();

/** Cotas de las plantas: generales, cadena oeste (terraza, salón, bloques del fondo, fondo verde), lateral este y anchos. */
export function planDims(layout, zones, walls = []) {
  const L = layout.LOT;
  const front = zones.filter((z) => Math.abs(z.z0 - L.z0) < 0.05);
  const salon = zones.find((z) => z.id === 'salon') ?? null;
  const side = salon ? zones.find((z) => z !== salon && Math.abs(z.z0 - salon.z0) < 0.3 && z.x0 >= salon.x1 - 0.01) ?? null : null;
  const fondo = zones.find((z) => z.id === 'fondo') ?? null;
  const out = [];
  const boxes = [];
  const specs = [];
  const add = (spec, box) => {
    specs.push(spec);
    out.push(dimChain(spec));
    if (box) boxes.push(box);
  };
  add({ axis: 'h', pts: [L.x0, L.x1], at: L.z1 + 1.55, ref: L.z1, fs: 0.5, bold: true });
  add({ axis: 'v', pts: [L.z0, L.z1], at: L.x0 - 2.45, ref: L.x0, fs: 0.5, bold: true });
  // cadena oeste: medidas libres de cada franja (los muros transversales de lado a lado separan franjas)
  const pts = new Set([L.z0, L.z1]);
  const addR = (r) => r && pts.add(r.z0).add(r.z1);
  if (front.length) addR({ z0: Math.min(...front.map((z) => z.z0)), z1: Math.max(...front.map((z) => z.z1)) });
  addR(salon);
  addR(fondo);
  if (salon && fondo) {
    const lotW = L.x1 - L.x0;
    const cross = walls
      .filter((w) => Math.abs(w.a[1] - w.b[1]) < 1e-6 && Math.abs(w.b[0] - w.a[0]) >= 0.85 * lotW && w.a[1] > salon.z1 && w.a[1] < fondo.z0)
      .map((w) => w.a[1]);
    const bands = [salon.z1, ...cross.sort((a, b) => a - b), fondo.z0];
    for (let i = 0; i < bands.length - 1; i++) {
      const inBand = zones.filter((z) => z.z0 >= bands[i] - 0.01 && z.z1 <= bands[i + 1] + 0.01);
      if (inBand.length) pts.add(Math.min(...inBand.map((z) => z.z0))).add(Math.max(...inBand.map((z) => z.z1)));
    }
  }
  const chain = [...pts].map((v) => +v.toFixed(3)).sort((a, b) => a - b).filter((v, i, a) => i === 0 || v - a[i - 1] > 0.005);
  add({ axis: 'v', pts: chain, at: L.x0 - 1.25, ref: L.x0, minLen: 0.9 });
  if (side) add({ axis: 'v', pts: [side.z0, side.z1], at: L.x1 + 1.25, ref: L.x1 });
  if (salon) {
    const zc = salon.z0 + 0.65;
    const p = [salon.x0, salon.x1];
    if (side) p.push(side.x0, side.x1);
    p.sort((a, b) => a - b);
    add({ axis: 'h', pts: p, at: zc }, { x0: p[0], x1: p[p.length - 1], z0: zc - 0.48, z1: zc + 0.1, w: 1 });
  }
  if (front.length) {
    const p = [...new Set(front.flatMap((z) => [z.x0, z.x1]).map((v) => +v.toFixed(3)))].sort((a, b) => a - b);
    const zc = Math.max(...front.map((z) => z.z1)) - 0.5;
    add({ axis: 'h', pts: p, at: zc, below: true }, { x0: p[0], x1: p[p.length - 1], z0: zc - 0.1, z1: zc + 0.48, w: 1 });
  }
  return { markup: out.join(''), boxes, specs };
}

function busStopPlan(uid, layout) {
  const pois = layout.POIS ?? [];
  const i = pois.findIndex((p) => p.type === 'bus');
  const p = i >= 0 ? pois[i] : layout.STREET?.busStop ? { name: 'Parada de colectivo', type: 'bus', ...layout.STREET.busStop, dist: 18 } : null;
  if (!p) return '';
  return poiMarker(uid, p, i >= 0 ? i : 'bus', 'r', { big: true, compact: true });
}

// ------------------------------------------------------------------ cotas de los locales
/** ¿Lleva cotas de ancho y largo esta zona? Por nombre (ROOM_DIM_RE); `dims: true|false` en la zona lo fuerza. */
export function wantsRoomDims(zn, L = null) {
  if (!isRect(zn)) return false;
  if (typeof zn.dims === 'boolean') return zn.dims;
  if (zn.unknown || zn.stairwell) return false;
  if (L && Math.abs(zn.z0 - L.z0) < 0.05) return false; // lo que toca la línea municipal ya va en la cadena del frente
  return ROOM_DIM_RE.test(String(zn.name ?? '').trim());
}

/**
 * Cotas de ancho (eje x) y largo (eje z) de cada local, con flechas y la medida en metros ("3,30").
 * Cada una se prueba en líneas paralelas cerca de cada borde (por dentro y, con penalidad, por fuera del
 * local) y con la medida de uno u otro lado de la línea; gana la que menos tapa equipamiento, puertas,
 * rótulos y cotas ya ubicadas. Se saltea la medida que ya da otra cota DENTRO del local (p. ej. el ancho
 * del salón, que está en la cadena de anchos de arriba del salón).
 */
export function roomDims(rooms, { obstacles = [], existing = [], placed = [], walls = [], fs = 0.3, bounds = null, smin = 0 } = {}) {
  const specs = [], boxes = [];
  const taken = placed.map((b) => ({ ...b, w: 1 }));
  const covered = (axis, a, b, p0, p1) => existing.some((sp) => sp.axis === axis && sp.at > p0 && sp.at < p1 &&
    sp.pts.some((p, i) => i < sp.pts.length - 1 && Math.abs(p - a) < 0.02 && Math.abs(sp.pts[i + 1] - b) < 0.02));
  // ¿hay muro a lo largo de ese lado del local? (entonces la cota no puede ir por fuera: caería en el vecino)
  const walled = (strip, len) => overlapW(strip, walls.map((w) => ({ ...w, w: 1 }))) > 0.3 * len * Math.min(0.12, Math.abs(strip.z1 - strip.z0), Math.abs(strip.x1 - strip.x0));
  for (const R of rooms.filter(isRect)) {
    for (const axis of ['h', 'v']) {
      const H = axis === 'h';
      const a = H ? R.x0 : R.z0, b = H ? R.x1 : R.z1, len = b - a;
      const p0 = H ? R.z0 : R.x0, p1 = H ? R.z1 : R.x1, ext = p1 - p0;
      if (len < 0.9 || covered(axis, a, b, p0, p1)) continue;
      const half = (textWidthEm(fmt(len)) * fs) / 2, mid = (a + b) / 2;
      const cands = [];
      for (const k of [0.3, 0.5, 0.75, 1.05, 1.4]) {
        if (k > ext / 2 - 0.15) break;
        cands.push({ at: p0 + k, cost: k * 0.35 }, { at: p1 - k, cost: k * 0.35 });
      }
      if (!cands.length) cands.push({ at: (p0 + p1) / 2, cost: 0.6 });
      // por fuera del local, sólo de los lados abiertos (pileta, terrazas...)
      for (const [at, edge] of [[p0 - 0.5, p0], [p1 + 0.5, p1]]) {
        const lo = Math.min(at, edge), hi = Math.max(at, edge);
        const strip = H ? { x0: a, x1: b, z0: lo, z1: hi } : { x0: lo, x1: hi, z0: a, z1: b };
        if (!walled(strip, len)) cands.push({ at, cost: 1.2 });
      }
      let best = null;
      for (const c of cands) {
        for (const below of [false, true]) {
          const [lo, hi] = below ? [0.18, 1.12] : [-1.02, -0.06];
          const tb = H ? { x0: mid - half, x1: mid + half, z0: c.at + lo * fs, z1: c.at + hi * fs } : { x0: c.at + lo * fs, x1: c.at + hi * fs, z0: mid - half, z1: mid + half };
          const lb = H ? { x0: a, x1: b, z0: c.at - 0.03, z1: c.at + 0.03 } : { x0: c.at - 0.03, x1: c.at + 0.03, z0: a, z1: b };
          const tA = areaOf(tb), lA = areaOf(lb);
          let sc = c.cost + (overlapW(tb, obstacles) / tA) * 12 + (overlapW(lb, obstacles) / lA) * 1.5 +
            (overlapW(tb, taken) / tA) * 30 + (overlapW(lb, taken) / lA) * 6;
          if (bounds) sc += ((tA - rectOverlap(tb, bounds)) / tA) * 8;
          if (!best || sc < best.sc - 1e-9) best = { sc, at: c.at, below, tb, lb };
        }
      }
      specs.push({ axis, pts: [a, b], at: q4(best.at), fs, below: best.below, minLen: 0.5, group: true, prio: Math.round(110 + Math.min(40, len)), cls: 'p2d-rdim', smin });
      boxes.push({ ...best.tb, w: 1.5 }, { ...best.lb, w: 0.5 });
      taken.push({ ...best.tb, w: 1 }, { ...best.lb, w: 1 });
    }
  }
  return { specs, boxes, markup: specs.map((sp) => dimChain(sp)).join('') };
}

// ------------------------------------------------------------------ rótulos de zonas (con llamadas)
const ZONE_STYLE = { min: 9, max: 17 };
const LABEL_SREF = 30; // px/m de referencia para medir rótulos al ubicar cotas y notas
const labelStyleOf = (zn) => (zn.unknown ? { ...ZONE_STYLE, fill: '#c9c4bb', subFill: '#9a958d', weight: 560, italic: true }
  : zn.stage === 2 ? { ...ZONE_STYLE, subFill: C.stage2 } : ZONE_STYLE);
/** Rótulo mínimo (para locales donde no entra ni un renglón): sólo vive como llamada. */
function bareLabel(zn, lines, sub) {
  const lw = Math.max(sub ? textWidthEm(sub) * SUBK : 0, ...lines.map((l) => textWidthEm(l, { bold: true })));
  const lhn = lines.length * LH, lh = lhn + (sub ? SUBK * LH + 0.1 : 0);
  const cx = (zn.x0 + zn.x1) / 2, cz = (zn.z0 + zn.z1) / 2;
  return { k: 'z', x: cx, z: cz, rot: 0, fs: 0.05, lines, sub: sub || '', lw, lh, lhn, bw: Math.max(0.01, zn.x1 - zn.x0), bh: Math.max(0.01, zn.z1 - zn.z0), cx, cz, frac: 1 };
}
/**
 * Rótulos de las zonas, de la más grande a la más chica. Cada uno esquiva equipamiento, cotas, puertas,
 * los locales ANIDADOS (bajada al sótano dentro del patio, hall dentro del dormitorio, pileta en el
 * jardín...) y los rótulos ya ubicados. Si no entra a un tamaño razonable (fs < small) prueba el nombre
 * corto y, si tampoco, sale con una llamada (línea guía) a un lugar libre cercano: la llamada se usa
 * mientras el rótulo no entre en el local; con zoom suficiente vuelve adentro.
 */
export function zoneLabels(zones, { obstacles = [], walls = [], bounds = null, area = areaOf, small = 0.17 } = {}) {
  const placed = [];
  // las mismas cajas, al tamaño que tienen los rótulos cuando ya se ven las cotas (LABEL_SREF px/m):
  // con eso se ubican cotas y notas sin que el rótulo "a tamaño máximo" ocupe todo el local
  const refBoxes = [];
  const refOf = (lab) => {
    const fsr = clamp(lab.fs * LABEL_SREF, ZONE_STYLE.min, ZONE_STYLE.max) / LABEL_SREF;
    return { ...zoneLabelBox({ ...lab, fs: fsr }), w: 3, lab: true };
  };
  const out = new Map();
  const pending = [];
  const list = zones.filter(isRect);
  const order = [...list].sort((a, b) => areaOf(b) - areaOf(a));
  // llamadas sólo para locales chicos; en los demás se acepta que el texto (con su halo) pise algo de
  // equipamiento antes que sacarlo del local con una línea que cruce muros
  const tiny = (zn) => Math.min(zn.x1 - zn.x0, zn.z1 - zn.z0) < 1.3 || areaOf(zn) < 3.5;
  const ok = (lab, zn) => !!lab && lab.fs >= small && lab.frac <= (tiny(zn) ? 0.3 : 0.6);
  for (const zn of order) {
    const zA = areaOf(zn);
    const nested = list.filter((o) => o !== zn && areaOf(o) < zA && rectOverlap(o, zn) > 0.04 * areaOf(o)).map((o) => ({ ...grow(o, 0.04), w: 4 }));
    const obs = [...obstacles, ...nested, ...placed];
    const name = zn.unknown ? TXT.unknown : String(zn.name ?? zn.id ?? '');
    const sub = fmtArea(area(zn)) + (zn.stage === 2 ? ` · ${TXT.stage2}` : '');
    let lab = fitZoneLabel(zn, name, sub, { obstacles: obs, maxFs: 1.0 });
    const short = shortName(name);
    const alt = short && short !== name ? fitZoneLabel(zn, short, sub, { obstacles: obs, maxFs: 1.0 }) : null;
    if (!ok(lab, zn) && alt && (!lab || ok(alt, zn) || alt.fs > lab.fs * 1.15)) lab = alt;
    // en el local si entra bien; en los locales medianos también aunque quede chico (antes que una
    // llamada que cruce muros); los chicos que no entran van a la segunda pasada (llamada)
    if (lab && (ok(lab, zn) || (!tiny(zn) && lab.frac <= 0.6))) {
      placed.push({ ...zoneLabelBox(lab), w: 3, lab: true });
      refBoxes.push(refOf(lab));
      const sty = labelStyleOf(zn);
      const squeezed = lab.fs < small ? { ...sty, min: 8 } : sty;
      // nombre corto de reserva ("Dormitorio 2" por "Dormitorio 2 (la pieza chica)"): se ve sólo mientras
      // el completo no entra o queda tapado, si con él la letra es bastante más grande
      if (lab !== alt && alt && alt.fs > lab.fs * 1.2 && alt.frac <= 0.3) {
        const p = Math.round(1000 + lab.bw * lab.bh);
        out.set(zn, zoneLabelMarkup(lab, { ...squeezed, prio: p + 0.5, key: zn.id }) + zoneLabelMarkup(alt, { ...sty, prio: p, of: zn.id }));
      } else out.set(zn, zoneLabelMarkup(lab, squeezed));
    } else pending.push({ zn, lab, name: short || name, sub });
  }
  /**
   * Segunda pasada (después de ubicar cotas y otros textos): llamadas de los locales chicos. Esquivan
   * todo lo ya ubicado y su línea no cruza textos. Devuelve el marcado de todos los rótulos de zona.
   */
  const finish = (extra = []) => {
    for (const p of pending) {
      const inZone = !!p.lab && p.lab.frac <= 0.3;
      const lines = inZone ? p.lab.lines : wrapOptions(p.name, 2)[p.name.length > 20 ? 1 : 0] ?? [p.name];
      const base = inZone ? p.lab : bareLabel(p.zn, lines, p.sub);
      const rooms = list.filter((z) => z !== p.zn && z.h > 0);
      // las llamadas sólo se ven con zoom: los rótulos se miden a escala de referencia (no a tamaño máximo)
      const co = placeCallout(p.zn, lines, p.sub, [...obstacles, ...refBoxes, ...walls, ...extra], { bounds, walls, rooms });
      if (!co) {
        if (inZone) out.set(p.zn, zoneLabelMarkup(base, labelStyleOf(p.zn)));
        continue;
      }
      placed.push({ ...co.box, w: 3, lab: true });
      refBoxes.push({ ...co.box, w: 3, lab: true });
      out.set(p.zn, zoneLabelMarkup({ ...base, co: { ...co, fs: 0.27 }, nz: !inZone }, labelStyleOf(p.zn)));
    }
    pending.length = 0;
    return list.map((z) => out.get(z) ?? '').join('');
  };
  return { boxes: placed, refBoxes, finish };
}

// ------------------------------------------------------------------ sótano (bajo nivel)
/** Contorno en trazos de lo que está bajo nivel + rótulo junto a un borde, donde menos tape. */
function belowMarkup(list, obstacles = [], bounds = null) {
  let markup = '', labels = '';
  const boxes = [];
  for (const b of list.filter(isRect)) {
    const r = rectAttrs(b);
    markup += `<g class="p2d-below" data-kind="below" data-id="${esc(b.id ?? 'below')}">` +
      `<rect class="p2d-hit" ${r} fill="none" stroke="#000" stroke-opacity="0" stroke-width="9" pointer-events="stroke"${NS}/>` +
      `<rect ${r} fill="${C.ink2}" fill-opacity=".035" stroke="${C.ink2}" stroke-width="1.1" stroke-dasharray="8 4"${NS} pointer-events="none"/></g>`;
    const fs = 0.24, txt = TXT.below;
    // en uno o dos renglones ("Sótano" / "(bajo nivel, sin fotos)"), junto a un borde por dentro o por fuera
    const i = txt.indexOf(' (');
    const forms = [[txt], i > 0 ? [txt.slice(0, i), txt.slice(i + 1)] : null].filter(Boolean);
    const cands = [];
    for (const lines of forms) {
      const two = lines.length > 1, d = two ? 0.42 : 0.3, extra = two ? 0.15 : 0;
      for (const [z, cost] of [[b.z0 + d, 0], [b.z1 - d, 0.1], [b.z1 + d + 0.04, 0.45], [b.z0 - d - 0.04, 0.5]]) {
        cands.push({ lines, x: b.x0 + 0.15, z, a: 's', rot: 0, cost: cost + extra }, { lines, x: b.x1 - 0.15, z, a: 'e', rot: 0, cost: cost + extra + 0.05 });
      }
      for (const [x, cost] of [[b.x0 + d, 0.2], [b.x1 - d, 0.25]]) cands.push({ lines, x, z: (b.z0 + b.z1) / 2, a: 'm', rot: -90, cost: cost + extra });
    }
    let best = null;
    for (const c of cands) {
      const tw = Math.max(...c.lines.map((l) => textWidthEm(l)));
      const box = labelBox({ k: 'f', tw, a: c.a, rot: c.rot, n: c.lines.length }, { visible: true, fs, x: c.x, z: c.z });
      const A = areaOf(box);
      const sc = (overlapW(box, obstacles) / A) * 10 + c.cost + (bounds ? ((A - rectOverlap(box, bounds)) / A) * 6 : 0);
      if (!best || sc < best.sc) best = { ...c, sc, box };
    }
    boxes.push({ ...best.box, w: 3, lab: true });
    labels += textLabel({ k: 'f', x: best.x, z: best.z, rot: best.rot, fs, min: 8, max: 11.5, hide: 0.85, p: 600 },
      best.lines.length > 1 ? best.lines : best.lines[0], { fill: '#c9c4bb', italic: true, anchor: best.a === 's' ? 'start' : best.a === 'e' ? 'end' : 'middle', halo: 2.6 });
  }
  return { markup, labels, boxes };
}

/** Cajas (m) de los elementos del relevamiento, como obstáculos para rótulos y cotas. */
const featureBoxes = (feats) => feats.filter((f) => Number.isFinite(f.x)).map((f) => {
  const r = f.type === 'tree' ? (f.r ?? 3) * 0.85 : f.type === 'brush' ? 1.6 : 0.9;
  return { x0: f.x - r, x1: f.x + r, z0: f.z - r, z1: f.z + r, w: f.type === 'tree' ? 0.6 : 1 };
});

/** Planta baja (estado actual o propuesta). */
export function buildPlanScene(mode, layout, photos = [], { uid = 'p2d' } = {}) {
  const P = mode === 'proposal';
  const zones = (P ? layout.PROPOSAL?.zones : layout.EXISTING?.zones) ?? [];
  const items = P ? layout.PROPOSAL?.items ?? [] : [];
  const { walls, demolished } = mergeWalls(layout, mode);
  const wallBoxes = walls.flatMap((w) => wallSolidPolys(w).map(polyBox));
  const cx = {
    layout, uid, zones, lots: blockLots(layout), entrances: PLAN_HINTS[mode]?.entrances ?? [],
    swingCtx: { zones, items: items.map((it) => itemRect(it)), walls: wallBoxes },
  };
  const L = layout.LOT;
  const lotBox = { x0: L.x0 - 0.15, x1: L.x1 + 0.15, z0: L.z0 - 0.6, z1: L.z1 + 0.3 };
  const feats = (layout.EXISTING?.features ?? []).filter((f) => mode === 'existing' || PROPOSAL_FEATURES.has(f.type));
  const below = (layout.EXISTING?.below ?? []).filter(isRect);
  // obstáculos para cotas y rótulos
  const itemBoxes = items.map((it) => ({ ...itemExtent(it, zones, 0.05), w: 1 }));
  const doors = doorBoxes(cx, walls);
  const photoBoxes = photos.filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.z))
    .map((p) => ({ x0: p.x - 0.35, x1: p.x + 0.35, z0: p.z - 0.35, z1: p.z + 0.35, w: 0.3 }));
  const featBoxes = featureBoxes(feats);
  const wallObs = wallBoxes.map((b) => ({ ...b, w: 0.8 }));
  const wm = wallsMarkup(cx, walls, demolished);
  const fm = featuresMarkup(feats, mode);
  const notes = [...fm.boxes, ...(cx.freeBoxes ?? [])]; // rótulos de elementos y "pasaplatos"
  // orden: 1) cotas generales (fijas) · 2) rótulo del sótano · 3) rótulos de zonas · 4) cotas de locales · 5) llamadas
  const dims = planDims(layout, zones, walls);
  // el rótulo del sótano tampoco pisa muros ni locales chicos (que necesitan su lugar para el propio rótulo)
  const smallZones = zones.filter((z) => isRect(z) && areaOf(z) < 8).map((z) => ({ x0: z.x0, x1: z.x1, z0: z.z0, z1: z.z1, w: 2 }));
  const bm = belowMarkup(below, [...itemBoxes, ...dims.boxes, ...doors, ...featBoxes, ...notes, ...smallZones, ...wallBoxes.map((b) => ({ ...b, w: 1.5 }))], lotBox);
  const zl = zoneLabels(zones, {
    obstacles: [...itemBoxes, ...dims.boxes, ...photoBoxes, ...featBoxes, ...notes, ...doors, ...bm.boxes],
    walls: wallObs, bounds: lotBox, area: (z) => zArea(layout, z),
  });
  const rd = roomDims(zones.filter((z) => wantsRoomDims(z, L)), {
    obstacles: [...itemBoxes, ...doors, ...featBoxes, ...notes, ...photoBoxes.map((b) => ({ ...b, w: 0.15 })), ...wallObs, ...zl.refBoxes, ...bm.boxes],
    existing: dims.specs, placed: dims.boxes, walls: wallBoxes, bounds: lotBox, smin: ROOM_DIM_SMIN,
  });
  const zMarkup = zl.finish([...rd.boxes.map((b) => ({ ...b, lab: true })), ...bm.boxes]);
  const markup = [
    layer('context', planContext(cx)),
    layer('zones', zonesMarkup(cx, zones)),
    layer('items', itemsMarkup(items, zones)),
    layer('walls', wm),
    layer('features', fm.markup),
    layer('below', bm.markup),
    layer('stage', stageMarkup(zones)),
    layer('dims', dims.markup + rd.markup),
    layer('labels', zMarkup + fm.labels + bm.labels),
    layer('pois', busStopPlan(uid, layout)),
    layer('cctv', P ? cctvMarkup(layout.PROPOSAL?.cctv) : ''),
    layer('badges', badgesMarkup(items)),
    layer('photos', photosMarkup(uid, photos)),
  ].join('');
  return {
    mode, level: 0, markup, bounds: sceneBounds(mode, layout), zones, items, walls, demolished, features: feats, below,
    dims: [...dims.specs, ...rd.specs],
  };
}

// ------------------------------------------------------------------ planta alta (propuesta)
const UNIT_INFO = Object.freeze({
  depto: { name: 'Departamento sobre el negocio', of: 'del departamento', cap: 'DEPARTAMENTO' },
  duplex: { name: 'Dúplex del fondo — planta alta', of: 'del dúplex', cap: 'DÚPLEX' },
});
const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const dominantFloor = (rooms) => {
  const acc = new Map();
  for (const r of rooms) if (r.floor) acc.set(r.floor, (acc.get(r.floor) ?? 0) + areaOf(r));
  return [...acc].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

/**
 * Muros derivados de los contornos de los locales de una unidad (todo en ejes x/z):
 *  · exteriores: anillo de espesor tExt alrededor de la envolvente, por fuera;
 *  · tabiques: franja de espesor tPart alrededor de cada local, por fuera de él. Si dos locales están
 *    separados por menos de 2·tPart, la franja llena la separación: un solo tabique, sin duplicar, con
 *    el espesor de esa separación. Rincones de la envolvente sin local quedan como piso (p. ej. un vestidor).
 * Se resuelve en una grilla irregular (todos los bordes) y las celdas de muro se agrupan en rectángulos
 * (tramos por fila que se extienden mientras la fila siguiente repite el tramo) → muros { a, b, t }.
 */
export function deriveWalls(spaces, env = null, { tExt = 0.2, tPart = 0.12, prefix = 'm' } = {}) {
  const rooms = asList(spaces).filter(isRect);
  if (!rooms.length) return [];
  const E = isRect(env) ? env : bboxOf(rooms);
  const O = grow(E, tExt);
  const xs = [O.x0, O.x1, E.x0, E.x1], zs = [O.z0, O.z1, E.z0, E.z1];
  for (const r of rooms) {
    xs.push(r.x0, r.x1, r.x0 - tPart, r.x1 + tPart);
    zs.push(r.z0, r.z1, r.z0 - tPart, r.z1 + tPart);
  }
  const axis = (vs, lo, hi) => [...new Set(vs.map((v) => q4(clamp(v, lo, hi))))].sort((a, b) => a - b);
  const X = axis(xs, O.x0, O.x1), Z = axis(zs, O.z0, O.z1);
  const near = rooms.map((r) => grow(r, tPart));
  const inside = (r, x, z) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
  const nx = X.length - 1, nz = Z.length - 1;
  const isWall = (i, j) => {
    const x = (X[i] + X[i + 1]) / 2, z = (Z[j] + Z[j + 1]) / 2;
    if (rooms.some((r) => inside(r, x, z))) return false;
    return !inside(E, x, z) || near.some((r) => inside(r, x, z));
  };
  const rects = [];
  let open = new Map();
  for (let j = 0; j <= nz; j++) {
    const runs = new Map();
    for (let i = 0; j < nz && i < nx;) {
      if (!isWall(i, j)) { i++; continue; }
      let k = i + 1;
      while (k < nx && isWall(k, j)) k++;
      runs.set(`${i}:${k}`, [i, k]);
      i = k;
    }
    const next = new Map();
    for (const [key, [i0, i1]] of runs) {
      const r = open.get(key);
      if (r) {
        r.z1 = Z[j + 1];
        open.delete(key);
        next.set(key, r);
      } else next.set(key, { x0: X[i0], x1: X[i1], z0: Z[j], z1: Z[j + 1] });
    }
    rects.push(...open.values());
    open = next;
  }
  return rects.map((r, n) => {
    const w = r.x1 - r.x0, h = r.z1 - r.z0, horiz = w >= h;
    const cz = q4((r.z0 + r.z1) / 2), cxm = q4((r.x0 + r.x1) / 2);
    return {
      id: `${prefix}${n + 1}`, a: horiz ? [r.x0, cz] : [cxm, r.z0], b: horiz ? [r.x1, cz] : [cxm, r.z1], t: q4(horiz ? h : w),
      openings: [], derived: true,
      ext: r.x0 <= E.x0 + 1e-6 || r.x1 >= E.x1 - 1e-6 || r.z0 <= E.z0 + 1e-6 || r.z1 >= E.z1 - 1e-6,
    };
  });
}

/**
 * Ubica las aberturas de PLAN_HINTS.upper (coordenadas del mundo) en los muros derivados: el muro debe
 * correr en el mismo eje, con su eje a menos de t/2 + tol de `at` y contener el tramo [a0, a1].
 * Devuelve las que no encontraron muro (para avisar en las pruebas).
 */
export function attachOpenings(walls, hints = [], tol = 0.12) {
  const unused = [];
  for (const h of hints) {
    if (![h?.at, h?.a0, h?.a1].every(Number.isFinite) || h.a1 <= h.a0) continue;
    const alongX = h.axis !== 'z';
    let best = null;
    for (const w of walls) {
      const runsX = Math.abs(w.a[1] - w.b[1]) < 1e-6 && w.b[0] > w.a[0];
      const runsZ = Math.abs(w.a[0] - w.b[0]) < 1e-6 && w.b[1] > w.a[1];
      if (alongX ? !runsX : !runsZ) continue;
      const d = Math.abs((alongX ? w.a[1] : w.a[0]) - h.at);
      const s0 = alongX ? w.a[0] : w.a[1], s1 = alongX ? w.b[0] : w.b[1];
      if (d > w.t / 2 + tol || h.a0 < s0 - 0.02 || h.a1 > s1 + 0.02) continue;
      if (!best || d < best.d) best = { w, d, s0 };
    }
    if (!best) {
      unused.push(h);
      continue;
    }
    best.w.openings.push({ at: q4(Math.max(0, h.a0 - best.s0)), w: q4(h.a1 - h.a0), type: h.type ?? 'door', sill: h.sill ?? 0, h: h.h ?? 2.05 });
  }
  for (const w of walls) w.openings?.sort((p, q) => p.at - q.at);
  return unused;
}

/**
 * Planta alta a partir de PROPOSAL.upper: por unidad (depto, dúplex...) locales, huecos de escalera,
 * terrazas, caracoles, envolvente y muros derivados (con las aberturas de PLAN_HINTS.upper).
 */
export function upperPlan(layout) {
  const U = layout?.PROPOSAL?.upper ?? {};
  const units = [];
  for (const [key, u] of Object.entries(U)) {
    if (!u || typeof u !== 'object') continue;
    const info = UNIT_INFO[key] ?? { name: key, of: `(${key})`, cap: key.toUpperCase() };
    const base = { level: 1, unit: key, unitName: info.name, y0: u.y0, h: Number.isFinite(u.h) ? u.h : 2.7 };
    const rooms = asList(u.rooms).filter(isRect).map((r) => ({ ...r, ...base }));
    const stairs = asList(u.stairwell).filter(isRect).map((s, i) => ({
      id: `${key}-escalera${i ? i + 1 : ''}`, name: 'Hueco de la escalera', ...s, ...base, stairwell: true, floor: s.floor ?? null,
    }));
    if (!rooms.length && !stairs.length) continue;
    const env = isRect(u) ? { x0: u.x0, x1: u.x1, z0: u.z0, z1: u.z1 } : bboxOf([...rooms, ...stairs]);
    const terraces = asList(u.terrace).filter(isRect).map((t, i) => ({
      id: `${key}-terraza${i ? i + 1 : ''}`, name: `Terraza ${info.of}`, floor: t.floor ?? 'deck', ...t, ...base, h: 0, terrace: true,
    }));
    const spirals = asList(u.spiral).filter((s) => [s?.x, s?.z, s?.r].every(Number.isFinite) && s.r > 0);
    const walls = deriveWalls([...rooms, ...stairs], env, { prefix: `${key}-m` });
    units.push({ key, name: info.name, cap: info.cap, env, rooms, stairs, terraces, spirals, walls, y0: u.y0, h: u.h, floor: dominantFloor(rooms) });
  }
  const walls = units.flatMap((u) => u.walls);
  const unused = attachOpenings(walls, PLAN_HINTS.upper?.openings ?? []);
  return { units, walls, unusedHints: unused };
}
/** ¿Hay planta alta en los datos? */
export const hasUpperLevel = (layout) => upperPlan(layout).units.length > 0;

/** Barandas de una terraza: en los bordes que no apoyan contra su unidad (vidrio, como en el 3D). */
function railMarkup(t, env) {
  const tSides = [['z', t.z0, t.x0, t.x1, 1], ['z', t.z1, t.x0, t.x1, -1], ['x', t.x0, t.z0, t.z1, 1], ['x', t.x1, t.z0, t.z1, -1]];
  const eSides = [['z', env.z0, env.x0, env.x1], ['z', env.z1, env.x0, env.x1], ['x', env.x0, env.z0, env.z1], ['x', env.x1, env.z0, env.z1]];
  let d = '';
  for (const [ax, c, a, b, inw] of tSides) {
    const closed = eSides.some(([ax2, c2, a2, b2]) => ax2 === ax && Math.abs(c2 - c) < 0.25 && Math.min(b, b2) - Math.max(a, a2) > 0.3);
    if (closed) continue;
    for (const o of [0.03, 0.09]) {
      const k = c + inw * o;
      d += ax === 'z' ? L2(a + 0.03, k, b - 0.03, k) : L2(k, a + 0.03, k, b - 0.03);
    }
  }
  return d ? `<path class="p2d-rail" d="${d}" fill="none" stroke="${C.glass}" stroke-width="1" stroke-opacity=".85"${NS}/>` : '';
}

/** Cotas generales de la planta alta: lote y cadena oeste con lo que ocupa cada unidad y su terraza. */
function upperGlobalDims(layout, up) {
  const L = layout.LOT;
  const specs = [
    { axis: 'h', pts: [L.x0, L.x1], at: L.z1 + 1.55, ref: L.z1, fs: 0.5, bold: true },
    { axis: 'v', pts: [L.z0, L.z1], at: L.x0 - 2.45, ref: L.x0, fs: 0.5, bold: true },
  ];
  const pts = new Set([L.z0, L.z1]);
  for (const u of up.units) {
    pts.add(u.env.z0).add(u.env.z1);
    for (const t of u.terraces) pts.add(t.z0).add(t.z1);
  }
  const chain = [...pts].map((v) => +v.toFixed(3)).sort((a, b) => a - b).filter((v, i, a) => i === 0 || v - a[i - 1] > 0.005);
  specs.push({ axis: 'v', pts: chain, at: L.x0 - 1.25, ref: L.x0, minLen: 0.9 });
  return { specs, boxes: [], markup: specs.map((sp) => dimChain(sp)).join('') };
}

/**
 * Planta alta: departamento sobre el negocio y dúplex del fondo, con la planta baja atenuada debajo como
 * referencia (sin interacción). Mismo encuadre que la planta baja, para comparar al cambiar de nivel.
 */
export function buildUpperScene(layout, photos = [], { uid = 'p2d' } = {}) {
  void photos; // las fotos y cámaras son de planta baja: arriba no se dibujan (misma firma que buildPlanScene)
  const up = upperPlan(layout);
  const L = layout.LOT;
  const lotBox = { x0: L.x0 - 0.15, x1: L.x1 + 0.15, z0: L.z0 - 0.6, z1: L.z1 + 0.3 };
  // planta baja de referencia
  const gz = layout.PROPOSAL?.zones ?? [], gi = layout.PROPOSAL?.items ?? [];
  const g = mergeWalls(layout, 'proposal');
  const lots = blockLots(layout);
  const gcx = {
    layout, uid, zones: gz, lots, entrances: PLAN_HINTS.proposal?.entrances ?? [],
    swingCtx: { zones: gz, items: gi.map((it) => itemRect(it)), walls: g.walls.flatMap((w) => wallSolidPolys(w).map(polyBox)) },
  };
  const under = zonesMarkup(gcx, gz, { ghost: true }) + itemsMarkup(gi, gz, { ghost: true }) + wallsMarkup(gcx, g.walls, [], { ghost: true });
  // locales de la planta alta
  const rooms = up.units.flatMap((u) => u.rooms), stairs = up.units.flatMap((u) => u.stairs), terraces = up.units.flatMap((u) => u.terraces);
  const spaces = [...rooms, ...stairs, ...terraces];
  const wallBoxes = up.walls.flatMap((w) => wallSolidPolys(w).map(polyBox));
  const cx = { layout, uid, zones: spaces, lots, entrances: [], swingCtx: { zones: spaces, items: [], walls: wallBoxes } };
  const floorFill = (f) => (FLOORS[f] ? `url(#${uid}-f-${f})` : '#1c1d20');
  const envFloors = up.units.map((u) => `<rect ${rectAttrs(u.env)} fill="${floorFill(u.floor)}"/>`).join('');
  // escaleras: el tramo recto que llega a cada hueco (visto entero) y las caracoles (círculo + flecha)
  const flights = gi.filter((it) => it.type === 'stair' && !isSpiral(it) && [it.x, it.z, it.w, it.d].every(Number.isFinite) &&
    stairs.some((s) => rectOverlap(itemRect(it), s) > 0.5 * it.w * it.d));
  const spirals = up.units.flatMap((u) => u.spirals);
  const sym = flights.map((it) => {
    const f = itemFrameOf(it);
    return `<g class="p2d-upsym" transform="translate(${pt(it.x, it.z)})${f.ang ? ` rotate(${f.ang})` : ''}">${ITEM_DRAW.stair(f.U, f.V, { ...it, _full: true })}</g>`;
  }).join('') + spirals.map((sp) => `<g class="p2d-upsym" transform="translate(${pt(sp.x, sp.z)})">${spiralGlyph(sp.r)}</g>`).join('');
  const symBoxes = [...flights.map((it) => ({ ...itemRect(it), w: 2 })), ...spirals.map((sp) => ({ ...grow({ x0: sp.x, x1: sp.x, z0: sp.z, z1: sp.z }, sp.r), w: 4 }))];
  const rails = up.units.flatMap((u) => u.terraces.map((t) => railMarkup(t, u.env))).join('');
  // la copa del nogal queda por encima de la planta alta: sólo su contorno, en trazos
  const trees = (layout.EXISTING?.features ?? []).filter((f) => f.type === 'tree' && Number.isFinite(f.x))
    .map((f) => circ(f.x, f.z, f.r ?? 3, `fill="none" stroke="${C.grass}" stroke-opacity=".6" stroke-width=".9" stroke-dasharray="6 4"${NS}`)).join('');
  const doors = doorBoxes(cx, up.walls);
  const wallObs = wallBoxes.map((b) => ({ ...b, w: 0.8 }));
  const gd = upperGlobalDims(layout, up);
  // rótulo de cada unidad (nombre y nivel de piso terminado), arriba de todo lo que ocupa
  let caps = '';
  const capBoxes = [];
  for (const u of up.units) {
    const top = Math.min(u.env.z0, ...u.terraces.map((t) => t.z0));
    const txt = `${u.cap}${Number.isFinite(u.y0) ? ` · NIVEL +${fmt(u.y0)}` : ''}`;
    const meta = { k: 'f', x: u.env.x0 + 0.05, z: top - 0.62, rot: 0, fs: 0.36, min: 8.5, max: 12.5, hide: 0.8, p: 700, tw: textWidthEm(txt, { bold: true, track: 0.12 }), a: 's' };
    caps += textLabel(meta, txt, { fill: C.stage2, weight: 700, anchor: 'start', track: 1.2, halo: 2.6 });
    capBoxes.push({ ...labelBox(meta, { visible: true, fs: meta.fs, x: meta.x, z: meta.z }), w: 3 });
  }
  // rótulos de locales y terrazas (los huecos de escalera no llevan: alcanza el símbolo), luego cotas
  // de cada local que los esquivan y, al final, las llamadas de los locales chicos
  const zl = zoneLabels([...rooms, ...terraces], {
    obstacles: [...symBoxes, ...gd.boxes, ...doors, ...capBoxes], walls: wallObs, bounds: lotBox,
  });
  const rd = roomDims(spaces.filter((z) => wantsRoomDims(z)), {
    obstacles: [...symBoxes, ...doors, ...wallObs, ...capBoxes, ...zl.refBoxes], existing: gd.specs, placed: gd.boxes, walls: wallBoxes, bounds: lotBox, smin: ROOM_DIM_SMIN,
  });
  const zMarkup = zl.finish(rd.boxes.map((b) => ({ ...b, lab: true })));
  const markup = [
    layer('context', planContext(cx)),
    `<g class="p2d-layer p2d-layer-under" opacity=".3">${under}</g>`,
    layer('zones', envFloors + zonesMarkup(cx, terraces) + zonesMarkup(cx, rooms) + zonesMarkup(cx, stairs)),
    layer('stairs', sym),
    layer('walls', wallsMarkup(cx, up.walls, []) + rails),
    layer('features', trees),
    layer('dims', gd.markup + rd.markup),
    layer('labels', zMarkup + caps),
  ].join('');
  return {
    mode: 'proposal', level: 1, markup, bounds: sceneBounds('proposal', layout), zones: spaces, items: [], walls: up.walls,
    demolished: [], features: [], below: [], dims: [...gd.specs, ...rd.specs], units: up.units, unusedHints: up.unusedHints,
  };
}

// ------------------------------------------------------------------ escena: la cuadra
const chamferPath = (x0, z0, x1, z1, c) =>
  `M${pt(x0 + c, z0)}H${n3(x1 - c)}L${pt(x1, z0 + c)}V${n3(z1 - c)}L${pt(x1 - c, z1)}H${n3(x0 + c)}L${pt(x0, z1 - c)}V${n3(z0 + c)}Z`;

/** Marcador de punto de interés (tamaño de pantalla constante). place: 'r' | 'l' | 'b' | 't'. */
function poiMarker(uid, p, key, place, { big = false, arrowDeg = null, compact = false } = {}) {
  const sty = poiStyle(p);
  const r = big ? 12.5 : 10;
  const k = n3(r * 1.24), o = n3(-r * 0.62);
  const name = compact && p.type === 'bus' ? 'Parada de colectivo' : shortName(p.name);
  const dist = Number.isFinite(p.dist) ? `a ${fmt(p.dist, 0)} m` : '';
  const fsN = big ? 12 : 10.5, fsD = big ? 10.5 : 9.5, gap = big ? 13 : 11.5;
  const two = !!dist;
  let lx = 0, ly = 0, anchor = 'middle';
  if (place === 'r' || place === 'l') {
    lx = (place === 'r' ? 1 : -1) * (r + 5);
    anchor = place === 'r' ? 'start' : 'end';
    ly = two ? -2 : 4;
  } else if (place === 'b') ly = r + fsN + 2;
  else ly = -(r + 6 + (two ? gap : 0));
  // caja del rótulo en px relativa al punto (para ocultarlo si choca con otro)
  const w = Math.max(textWidthEm(name, { bold: true }) * fsN, two ? textWidthEm(dist) * fsD : 0) + 3;
  const bx0 = anchor === 'start' ? lx : anchor === 'end' ? lx - w : lx - w / 2;
  const by0 = ly - 0.8 * fsN, by1 = two ? ly + gap + 0.3 * fsD : ly + 0.3 * fsN;
  const prio = p.type === 'bus' ? 100 : p.type === 'rival' ? 80 : 50 - (p.dist ?? 0) / 10;
  const arrow = arrowDeg == null ? '' : `<g transform="rotate(${n3(arrowDeg)})"><path d="M${r + 3} -5L${r + 11} 0L${r + 3} 5Z" fill="${sty.color}"/></g>`;
  return `<g class="p2d-poi${big ? ' p2d-poi-key' : ''}" data-kind="poi" data-id="${esc(key)}" data-x="${n3(p.x)}" data-z="${n3(p.z)}" data-r="${r}" data-prio="${n3(prio)}"` +
    ` data-cb="${n3(bx0)} ${n3(by0)} ${n3(bx0 + w)} ${n3(by1)}" transform="translate(${pt(p.x, p.z)})"><g class="p2d-ui">` +
    (big ? `<circle class="p2d-pulse" r="${r}" fill="none" stroke="${sty.color}" stroke-width="2"/>` : '') + arrow +
    `<circle class="p2d-poi-bg" r="${r}" fill="${C.bg}" stroke="${sty.color}" stroke-width="${big ? 2 : 1.4}"/>` +
    `<use href="#${uid}-ico-${sty.ico}" x="${o}" y="${o}" width="${k}" height="${k}" color="${sty.color}"/>` +
    `<text class="p2d-poi-lab" x="${lx}" y="${ly}" text-anchor="${anchor}" font-size="${fsN}" font-weight="${big ? 700 : 600}" fill="${big ? sty.color : C.text}"${HALO(3.2)}>${esc(name)}` +
    (two ? `<tspan x="${lx}" dy="${gap}" font-size="${fsD}" font-weight="500" fill="${big ? sty.color : C.dim}">${esc(dist)}</tspan>` : '') +
    `</text></g></g>`;
}
/** Caja (en metros, para la escala de referencia sRef) que ocupa el rótulo de un POI en cada posición. */
function poiLabelBox(p, place, sRef, big) {
  const r = (big ? 12.5 : 10) / sRef;
  const fsN = big ? 12 : 10.5;
  const name = shortName(p.name);
  const dist = Number.isFinite(p.dist) ? `a ${fmt(p.dist, 0)} m` : '';
  const w = (Math.max(textWidthEm(name, { bold: true }) * fsN, dist ? textWidthEm(dist) * 9.5 : 0) + 6) / sRef;
  const h = (dist ? 27 : 15) / sRef;
  const g = 5 / sRef;
  if (place === 'r') return { x0: p.x + r + g, x1: p.x + r + g + w, z0: p.z - h / 2, z1: p.z + h / 2 };
  if (place === 'l') return { x0: p.x - r - g - w, x1: p.x - r - g, z0: p.z - h / 2, z1: p.z + h / 2 };
  if (place === 'b') return { x0: p.x - w / 2, x1: p.x + w / 2, z0: p.z + r + 2 / sRef, z1: p.z + r + 2 / sRef + h };
  return { x0: p.x - w / 2, x1: p.x + w / 2, z0: p.z - r - 4 / sRef - h, z1: p.z - r - 4 / sRef };
}
function choosePlace(p, sRef, big, obstacles, bounds, order = ['r', 'l', 'b', 't']) {
  let best = null;
  for (const pl of order) {
    const b = poiLabelBox(p, pl, sRef, big);
    let ov = 0;
    for (const o of obstacles) ov += rectOverlap(b, o) * (o.w ?? 1);
    const outside = areaOf(b) - rectOverlap(b, bounds);
    const sc = ov + outside * 2 + order.indexOf(pl) * 0.5;
    if (!best || sc < best.sc) best = { pl, b, sc };
  }
  return best;
}

export function buildBlockScene(layout, { uid = 'p2d', sRef = 4.2 } = {}) {
  const B = layout.BLOCK, L = layout.LOT, S = layout.STREET ?? {};
  const st = B.streets ?? {};
  const bounds = sceneBounds('block', layout);
  const c = B.chamfer ?? 4;
  const W = { N: st.N?.width ?? 15.6, E: st.E?.width ?? 13.6, S: st.S?.width ?? 13.6, W: st.W?.width ?? 13.6 };
  const R = { N: st.N?.road ?? 9.2, E: st.E?.road ?? 7.6, S: st.S?.road ?? 7.6, W: st.W?.road ?? 7.6 };
  const sw = { N: (W.N - R.N) / 2, E: (W.E - R.E) / 2, S: (W.S - R.S) / 2, W: (W.W - R.W) / 2 };
  const axis = {
    N: st.N?.axis ?? B.z0 - W.N / 2, E: st.E?.axis ?? B.x1 + W.E / 2, S: st.S?.axis ?? B.z1 + W.S / 2, W: st.W?.axis ?? B.x0 - W.W / 2,
  };
  const bw = B.x1 - B.x0, bh = B.z1 - B.z0;
  const mx = (B.x0 + B.x1) / 2, mz = (B.z0 + B.z1) / 2;
  const swAvg = (sw.N + sw.E + sw.S + sw.W) / 4;
  const ownPath = chamferPath(B.x0, B.z0, B.x1, B.z1, c);
  const walkPath = chamferPath(B.x0 - sw.W, B.z0 - sw.N, B.x1 + sw.E, B.z1 + sw.S, c + 0.586 * swAvg);
  const o = [];
  o.push(`<defs><radialGradient id="${uid}-fr" gradientUnits="userSpaceOnUse" cx="${n3(mx)}" cy="${n3(mz)}" r="150"><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
    `<mask id="${uid}-mr" maskUnits="userSpaceOnUse" x="${n3(mx - 300)}" y="${n3(mz - 300)}" width="600" height="600"><rect x="${n3(mx - 300)}" y="${n3(mz - 300)}" width="600" height="600" fill="url(#${uid}-fr)"/></mask>` +
    `<clipPath id="${uid}-cb"><path d="${ownPath}"/></clipPath></defs>`);
  // contexto: calzadas, veredas y manzanas vecinas (desvanecidas)
  let ctxBlocks = '', ctxWalks = '';
  for (const i of [-1, 0, 1]) {
    for (const j of [-1, 0, 1]) {
      if (!i && !j) continue;
      const x0 = i < 0 ? B.x0 - W.W - bw : i > 0 ? B.x1 + W.E : B.x0;
      const z0 = j < 0 ? B.z0 - W.N - bh : j > 0 ? B.z1 + W.S : B.z0;
      ctxWalks += chamferPath(x0 - swAvg, z0 - swAvg, x0 + bw + swAvg, z0 + bh + swAvg, c + 0.586 * swAvg);
      ctxBlocks += chamferPath(x0, z0, x0 + bw, z0 + bh, c);
    }
  }
  o.push(`<g mask="url(#${uid}-mr)"><rect x="${n3(mx - 300)}" y="${n3(mz - 300)}" width="600" height="600" fill="${C.road}"/>` +
    `<path d="${ctxWalks}" fill="${C.walk}" stroke="${C.curb}" stroke-width="1"${NS}/>` +
    `<path d="${ctxBlocks}" fill="${C.block}" stroke="${C.line2}" stroke-width="1"${NS}/>` +
    `<path d="${ctxBlocks}" fill="url(#${uid}-hatchL)"/></g>`);
  // la manzana: vereda, loteo, edificación, linderos y el lote propio
  const { lots, buildings } = blockLots(layout);
  o.push(`<path d="${walkPath}" fill="${C.walk}" stroke="${C.curb}" stroke-width="1.2"${NS}/>`);
  o.push(`<path d="${ownPath}" fill="${C.block}"/>`);
  o.push(`<g clip-path="url(#${uid}-cb)"><path d="${buildings.map((b) => `M${pt(b.x0, b.z0)}H${n3(b.x1)}V${n3(b.z1)}H${n3(b.x0)}Z`).join('')}" fill="${C.bldg}"/>` +
    `<path d="${lots.filter((l) => !l.ours).map((l) => `M${pt(l.x0, l.z0)}H${n3(l.x1)}V${n3(l.z1)}H${n3(l.x0)}Z`).join('')}" fill="none" stroke="${C.line2}" stroke-width=".8"${NS}/></g>`);
  o.push(`<path d="${ownPath}" fill="none" stroke="#55575d" stroke-width="1.3"${NS}/>`);
  const nbs = layout.NEIGHBORS ?? [];
  for (const nb of nbs) {
    const r = `x="${n3(nb.x0)}" y="${n3(nb.z0)}" width="${n3(nb.x1 - nb.x0)}" height="${n3(nb.z1 - nb.z0)}"`;
    o.push(`<g class="p2d-nb" data-kind="neighbor" data-id="${esc(nb.id)}"><rect ${r} fill="#26272c"/><rect ${r} fill="url(#${uid}-hatch)" stroke="#55575d" stroke-width=".9"${NS}/></g>`);
  }
  const lr = `x="${n3(L.x0)}" y="${n3(L.z0)}" width="${n3(L.x1 - L.x0)}" height="${n3(L.z1 - L.z0)}"`;
  o.push(`<g class="p2d-lot" data-kind="lot" data-id="lote"><rect ${lr} fill="${C.accent}" fill-opacity=".2"/><rect ${lr} fill="url(#${uid}-hatchA)"/>` +
    `<rect class="p2d-lot-ol" ${lr} fill="none" stroke="${C.accent}" stroke-width="2"${NS}/></g>`);
  // árboles de la vereda de la calle
  const zT = (S.sidewalk?.z0 ?? -3.2) + 0.55;
  o.push((S.treesX ?? []).map((x) => circ(x, zT, 1.7, `fill="${C.grass}" fill-opacity=".28" stroke="${C.grass}" stroke-opacity=".7" stroke-width=".8"${NS}`)).join(''));
  // ---- rótulos, cotas y puntos de interés
  const labs = [];
  const obst = [{ x0: L.x0 - 1, x1: L.x1 + 1, z0: L.z0, z1: L.z1, w: 3 }];
  const streetLab = (x, z, rot, name) => {
    labs.push(textLabel({ k: 'f', x, z, rot, fs: 3.0, min: 9, max: 15, hide: 0 }, String(name).toUpperCase(), { fill: '#6c6862', weight: 650, track: 2.4, halo: 0, cls: 'p2d-tl p2d-street' }));
    const w = textWidthEm(name, { upper: true, bold: true, track: 0.24 }) * 3.0;
    obst.push(rot ? { x0: x - 2, x1: x + 2, z0: z - w / 2, z1: z + w / 2 } : { x0: x - w / 2, x1: x + w / 2, z0: z - 2, z1: z + 2 });
  };
  streetLab(-36, axis.N, 0, st.N?.name ?? '');
  streetLab(axis.E, mz, -90, st.E?.name ?? '');
  streetLab(mx, axis.S, 0, st.S?.name ?? '');
  streetLab(axis.W, mz, -90, st.W?.name ?? '');
  // sentido de circulación de la calle (a confirmar)
  o.push(trafficArrow(14, axis.N + 1.7, 1, 1.25) + trafficArrow(31, axis.N + 1.7, 1, 1.25));
  labs.push(textLabel({ k: 'f', x: 22.5, z: axis.N - 1.9, rot: 0, fs: 1.6, min: 8, max: 11.5 }, 'mano única O → E · a confirmar', { fill: '#7b776f', italic: true, halo: 0 }));
  obst.push({ x0: 8, x1: 37, z0: axis.N - 3.4, z1: axis.N + 3 });
  // cotas a las esquinas (dato del relevamiento)
  const dE = B.distToCornerE_m, dW = B.distToCornerW_m;
  if (Number.isFinite(dE) && Number.isFinite(dW)) {
    const zc = 9;
    const lbl = [`${fmt(dW, 0)} m · esq. ${shortStreet(st.W?.name ?? '')}`, `${fmt(dE, 0)} m · esq. ${shortStreet(st.E?.name ?? '')}`];
    labs.push(dimChain({ axis: 'h', pts: [-dW, 0, dE], at: zc, ref: 0.4, fs: 2.3, labels: lbl, alts: [`${fmt(dW, 0)} m`, `${fmt(dE, 0)} m`], color: '#9a958d', textColor: '#bdb8af' }));
    obst.push({ x0: -dW, x1: dE, z0: zc - 3.2, z1: zc + 0.6 });
  }
  // "Tu local"
  const tz = (L.z0 + L.z1) / 2;
  o.push(`<path d="M${pt(L.x1 + 0.6, tz)}H${n3(L.x1 + 3)}" stroke="${C.accent}" stroke-width="1.2"${NS}/>`);
  labs.push(textLabel({ k: 'f', x: L.x1 + 3.6, z: tz - 1.0, rot: 0, fs: 3.4, min: 11, max: 18, hide: 0 }, 'Tu local', { fill: C.accent, weight: 750, anchor: 'start', halo: 3 }));
  labs.push(textLabel({ k: 'f', x: L.x1 + 3.6, z: tz + 2.4, rot: 0, fs: 1.9, min: 8.5, max: 12 }, `${fmt(L.x1 - L.x0)} × ${fmt(L.z1 - L.z0)} m · ${fmt((L.x1 - L.x0) * (L.z1 - L.z0), 0)} m²`, { fill: C.text, anchor: 'start', halo: 3 }));
  obst.push({ x0: L.x1, x1: L.x1 + 3.6 + 24, z0: tz - 4.4, z1: tz + 3.6, w: 2 });
  // linderos conocidos: nombre dentro de la huella
  const pois = layout.POIS ?? [];
  const near = pois.map((p, i) => ({ p, i })).filter(({ p }) => p.type !== 'rival' && (p.dist ?? 0) <= 125);
  for (const { p } of near) obst.push({ x0: p.x - 3, x1: p.x + 3, z0: p.z - 3, z1: p.z + 3, w: 2 });
  for (const nb of nbs) {
    const lab = fitZoneLabel(nb, shortName(nb.name), '', { maxFs: 2.2, pad: 0.6, obstacles: obst });
    if (lab) labs.push(zoneLabelMarkup(lab, { fill: '#8a867f', weight: 500, min: 8, max: 11.5, italic: true, cls: 'p2d-zl p2d-nbl', prio: 40 }));
  }
  // competencia fuera de cuadro: flecha en el borde, hacia donde está
  const inset = { x0: bounds.x0 + 7, x1: bounds.x1 - 7, z0: bounds.z0 + 6, z1: bounds.z1 - 6 };
  const marks = [];
  for (const [i, p] of pois.entries()) {
    if (p.type !== 'rival' || !Number.isFinite(p.x)) continue;
    const dx = p.x, dz = p.z;
    const tx = dx > 0 ? inset.x1 / dx : dx < 0 ? inset.x0 / dx : Infinity;
    const tz2 = dz > 0 ? inset.z1 / dz : dz < 0 ? inset.z0 / dz : Infinity;
    const t = Math.min(tx, tz2, 1);
    const q = { ...p, x: dx * t, z: dz * t };
    const deg = (Math.atan2(dz, dx) * 180) / Math.PI;
    const order = dx < 0 ? ['r', 'b', 't', 'l'] : ['l', 'b', 't', 'r'];
    const pl = choosePlace(q, sRef, false, obst, bounds, order);
    obst.push(pl.b, { x0: q.x - 3.5, x1: q.x + 3.5, z0: q.z - 3.5, z1: q.z + 3.5, w: 2 });
    marks.push(poiMarker(uid, q, i, pl.pl, { arrowDeg: deg }));
  }
  // puntos de interés cercanos (la parada primero)
  near.sort((a, b) => (a.p.type === 'bus' ? -1 : b.p.type === 'bus' ? 1 : (a.p.dist ?? 0) - (b.p.dist ?? 0)));
  for (const { p, i } of near) {
    const big = p.type === 'bus';
    if (big) o.push(`<path class="p2d-busline" d="M${pt(L.x1 + 0.4, p.z)}H${n3(p.x - 3)}" stroke="${C.accent}" stroke-width="1.6" stroke-dasharray="5 4"${NS}/>`);
    const pl = choosePlace(p, sRef, big, obst.filter((ob) => !(Math.abs(ob.x0 + 3 - p.x) < 1e-6 && Math.abs(ob.z0 + 3 - p.z) < 1e-6)), bounds, big ? ['b', 'r', 't', 'l'] : ['r', 'l', 'b', 't']);
    obst.push(pl.b);
    marks.push(poiMarker(uid, p, i, pl.pl, { big }));
  }
  const markup = [
    layer('context', o.join('')),
    layer('labels', labs.join('')),
    layer('pois', marks.join('')),
  ].join('');
  return { mode: 'block', markup, bounds, zones: [], items: [], walls: [], demolished: [], features: [], lots };
}
const shortStreet = (n) => {
  const w = String(n).trim().split(/\s+/);
  return w.length > 1 ? `${w[0][0]}. ${w.slice(1).join(' ')}` : n;
};

/** Escena completa de un modo (y nivel, en la propuesta): { markup, bounds, zones, items, ... }. */
export function buildScene(mode, layout, photos = [], opts = {}) {
  const uid = opts.uid ?? 'p2d';
  if (mode === 'block') return buildBlockScene(layout, { uid, sRef: opts.sRef });
  if (mode === 'proposal' && opts.level === 1) return buildUpperScene(layout, photos, { uid });
  return buildPlanScene(mode, layout, photos, { uid });
}

// =====================================================================
// createPlanView — vista interactiva (DOM)
// =====================================================================
let INSTANCES = 0;
const NORTH_SVG = `<svg viewBox="0 0 44 52" width="32" height="38" aria-hidden="true"><text x="22" y="11" text-anchor="middle" font-size="11" font-weight="700" fill="${C.text}" font-family="${FONT}">N</text>` +
  `<circle cx="22" cy="31" r="15" fill="rgba(18,19,21,.72)" stroke="${C.dim}"/><path d="M22 17L28.5 39L22 34.5L15.5 39Z" fill="${C.text}"/><path d="M22 17L22 34.5L15.5 39Z" fill="${C.accent}"/></svg>`;
const ICO_FIT = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
const ICO_LIST = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/></svg>';
const ICO_DIMS = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 7v10M20.5 7v10M3.5 12h17M7 9.5 3.8 12 7 14.5M17 9.5l3.2 2.5-3.2 2.5"/></svg>';
function camMarkup(uid) {
  const R = 54, A = (34 * Math.PI) / 180, sx = n3(Math.sin(A) * R), sy = n3(-Math.cos(A) * R);
  return `<g class="p2d-cam" style="display:none"><g class="p2d-ui"><path d="M0 0L${-sx} ${sy}A${R} ${R} 0 0 1 ${sx} ${sy}Z" fill="url(#${uid}-cam)"/>` +
    `<circle class="p2d-cam-pulse" r="9" fill="none" stroke="${C.accent}" stroke-width="2"/><circle r="6.5" fill="${C.accent}" stroke="${C.bg}" stroke-width="2.2"/>` +
    `<path d="M0 -3.4L2.7 1.9H-2.7Z" fill="${C.bg}"/></g></g>`;
}
/** Listas para ocultar por colisión en pantalla: números de equipamiento y rótulos de POIs. */
function collectCull(rootEl) {
  const nums = (el) => (el.getAttribute('data-cb') || '0 0 0 0').split(' ').map(Number);
  const badges = [...rootEl.querySelectorAll('.p2d-badge')].map((el) => ({ el, x: +el.dataset.x, z: +el.dataset.z, b: nums(el), prio: +el.dataset.prio || 0 }));
  badges.sort((a, b) => b.prio - a.prio);
  const pois = [];
  for (const el of rootEl.querySelectorAll('.p2d-poi')) {
    const r = +el.dataset.r || 10, x = +el.dataset.x, z = +el.dataset.z;
    pois.push({ fixed: true, x, z, b: [-r, -r, r, r], prio: 1e9 });
    const lab = el.querySelector('.p2d-poi-lab');
    if (lab) pois.push({ el: lab, x, z, b: nums(el), prio: +el.dataset.prio || 0 });
  }
  pois.sort((a, b) => b.prio - a.prio);
  return { badges, pois };
}
/** Oculta lo que choca con algo ya visible (en px). blockers: cajas fijas (p. ej. los rótulos visibles). */
function runCull(list, s, k, blockers = []) {
  const kept = [...blockers];
  for (const c of list) {
    const x = c.x * s, y = c.z * s;
    const b = { x0: x + c.b[0] * k, y0: y + c.b[1] * k, x1: x + c.b[2] * k, y1: y + c.b[3] * k };
    const hit = !c.fixed && kept.some((q) => b.x0 < q.x1 && b.x1 > q.x0 && b.y0 < q.y1 && b.y1 > q.y0);
    if (!hit) kept.push(b);
    if (c.el && c.vis !== !hit) {
      c.vis = !hit;
      c.el.classList.toggle('p2d-lod-hide', hit);
    }
  }
}
/** Rótulos de una escena (data-l) con su línea de llamada o su grupo de cota, de mayor a menor prioridad. */
function prepLabels(rootEl) {
  return [...rootEl.querySelectorAll('[data-l]')].map((el) => {
    const m = JSON.parse(el.getAttribute('data-l'));
    const prev = el.previousElementSibling;
    return { el, m, lead: m.co && prev?.classList.contains('p2d-lead') ? prev : null, grp: m.g ? el.parentNode : null };
  }).sort((a, b) => byLabelPriority(a.m, b.m));
}
/**
 * Resuelve (sin DOM) qué rótulos se ven a la escala s y cómo. `metas` debe venir de mayor a menor
 * prioridad (zonas > llamadas > notas > cotas). Con cull, un rótulo que se encima con otro ya visible se
 * oculta: así las cotas nunca tapan textos. Devuelve { states (mismo orden), kept (cajas visibles, m) }.
 */
export function resolveLabels(metas, s, cull = true) {
  const kept = [], states = [];
  const m = 2 / s; // 2 px de aire entre textos
  // dos líneas sí pueden cruzarse; una línea contra un texto se mide sin margen (es finita)
  const clash = (a, b) => !(a.ln && b.ln) && boxesHit(a, b, a.ln || b.ln ? 0 : m);
  const shown = new Set(); // rótulos completos visibles (su versión corta, `of`, no se muestra)
  for (const [i, meta] of metas.entries()) {
    let r = labelState(meta, s);
    if (meta.of && shown.has(meta.of)) r = { visible: false };
    if (cull && r.visible && !meta.nc) {
      const b = labelBox(meta, r);
      const bs = Array.isArray(b) ? b : b ? [b] : [];
      if (bs.some((x) => kept.some((q) => clash(x, q)))) r = { visible: false };
      else for (const x of bs) kept.push({ ...x, i });
    }
    if (r.visible && meta.key) shown.add(meta.key);
    states.push(r);
  }
  return { states, kept };
}
/** Orden de prioridad de los rótulos (para resolveLabels). */
export const byLabelPriority = (a, b) => (b.p ?? 300) - (a.p ?? 300);
/** Aplica resolveLabels a los elementos; devuelve las cajas de texto visibles en px (para los números). */
function layoutLabels(list, s, cull = true) {
  const { states, kept } = resolveLabels(list.map((L) => L.m), s, cull);
  list.forEach((L, i) => applyLabel(L, states[i]));
  return kept.filter((b) => !b.ln).map((b) => ({ x0: b.x0 * s, x1: b.x1 * s, y0: b.z0 * s, y1: b.z1 * s }));
}
function applyLabel(L, r) {
  const tgt = L.grp ?? L.el; // las cotas agrupadas se ocultan enteras (línea, flechas y medida)
  if (L.vis !== r.visible) {
    L.vis = r.visible;
    tgt.classList.toggle('p2d-lod-hide', !r.visible);
  }
  if (L.lead) {
    const on = !!(r.visible && r.co);
    if (L.leadOn !== on) {
      L.leadOn = on;
      L.lead.classList.toggle('p2d-lod-hide', !on);
    }
  }
  if (!r.visible) return;
  const tr = labelTransform(r.x, r.z, r.rot ?? L.m.rot, r.fs);
  if (tr !== L.tr) {
    L.tr = tr;
    L.el.setAttribute('transform', tr);
  }
  if (L.m.co) {
    const a = r.co ? L.m.co.a : 'middle';
    if (a !== L.anchor) {
      L.anchor = a;
      L.el.querySelector('text')?.setAttribute('text-anchor', a);
    }
  }
  if (L.m.k === 'z' && L.m.sub && r.withSub !== L.ws) {
    L.ws = r.withSub;
    const { ys, ysub } = zoneLineYs(L.m.n, r.withSub);
    L.el.querySelectorAll('tspan').forEach((t, i) => {
      if (i < L.m.n) t.setAttribute('y', ys[i]);
      else {
        t.setAttribute('y', ysub);
        t.style.display = r.withSub ? '' : 'none';
      }
    });
  }
  if (L.m.k === 'd' && L.m.alt && r.alt !== L.alt) {
    L.alt = r.alt;
    const t = L.el.querySelector('text');
    if (t) t.textContent = r.alt ? L.m.alt : L.m.t;
  }
}
const SYM = (inner) => `<svg viewBox="0 0 28 12" width="28" height="12" aria-hidden="true">${inner}</svg>`;

/** Símbolos de las referencias (28×12) de lo que aparece en la escena actual: panel y SVG exportado. */
function refsFor(scene, mode, level, { nCams = 1, photos = true } = {}) {
  const has = (arr, fn) => (arr ?? []).some(fn);
  const r = [
    ['Muro', `<rect x="1" y="3.5" width="26" height="5" fill="${C.wall}"/>`],
    ['Vidriera', `<path d="M1 4.5H27M1 7.5H27" stroke="${C.glass}" stroke-width="1.2"/>`],
    ['Puerta y giro', `<path d="M4 11V2" stroke="${C.wall}" stroke-width="1.5"/><path d="M4 2A9 9 0 0 1 13 11" fill="none" stroke="${C.wall}" stroke-opacity=".6"/>`],
  ];
  if (level !== 1) r.push(['Cortina metálica / portón', `<path d="M1 6H27" stroke="${C.wall}" stroke-width="1.3" stroke-dasharray="4 2.5"/>`]);
  if (has(scene?.walls, (w) => (w.openings ?? []).some((o) => o.type === 'pass' && (o.sill ?? 0) < 0.5))) {
    r.push(['Vano de paso (dintel en trazos)', `<path d="M1 3.5H27M1 8.5H27" stroke="${C.wall}" stroke-opacity=".55" stroke-dasharray="3 2"/><path d="M1 2V10M27 2V10" stroke="${C.wall}"/>`]);
  }
  if (mode === 'proposal' && level !== 1) {
    r.push(['Pasaplatos', `<path d="M1 6H27" stroke="${C.wall}" stroke-width="1.4" stroke-dasharray="1.2 2.6" stroke-linecap="round"/>`]);
    if (scene?.demolished?.length) r.push(['Tabique a demoler', `<rect x="1" y="3.5" width="26" height="5" fill="none" stroke="${C.dim}" stroke-dasharray="3 2"/>`]);
    if (nCams > 0) r.push(['Cámara de seguridad', `<path d="M14 6L25 1V11Z" fill="${C.glass}" fill-opacity=".2"/><rect x="9" y="3" width="6" height="6" rx="1.5" fill="${C.bg}" stroke="${C.glass}"/>`]);
  }
  if (has(scene?.zones, (z) => z.stage === 2) || has(scene?.walls, (w) => w.stage === 2)) {
    r.push([TXT.stage2, `<rect x="1.5" y="1.5" width="25" height="9" fill="${C.stage2}" fill-opacity=".12" stroke="${C.stage2}" stroke-width="1.4" stroke-dasharray=".1 2.6" stroke-linecap="round"/>` +
      `<path d="M4 9.5 8 2.5M8 9.5 12 2.5M12 9.5 16 2.5" stroke="${C.stage2}" stroke-width="1"/>`]);
  }
  if (has(scene?.zones, (z) => z.unknown)) {
    r.push([TXT.unknown, `<rect x="1" y="1.5" width="26" height="9" fill="#1b1c1c" stroke="${C.dim}" stroke-width=".8"/>` +
      `<path d="M1 7.5 7 1.5M5 10.5 14 1.5M12 10.5 21 1.5M19 10.5 27 2.5" stroke="#d9d6cf" stroke-opacity=".45" stroke-width=".9"/>`]);
  }
  if (scene?.below?.length) r.push([TXT.below, `<rect x="1.5" y="2" width="25" height="8" fill="none" stroke="${C.ink2}" stroke-width="1.1" stroke-dasharray="5 2.5"/>`]);
  if (has(scene?.dims, (d) => d.group)) r.push(['Cota del local (m)', `<path d="M2 3V9M26 3V9M2 6H26" stroke="${C.dim}"/><path d="M7 4 2.5 6 7 8M21 4 25.5 6 21 8" fill="none" stroke="${C.dim}"/>`]);
  if (level === 1 || has(scene?.items, (it) => it.type === 'stair')) {
    r.push(['Escalera (flecha: sube)', `<path d="M3 2V10M8 2V10M13 2V10" stroke="${C.itemLine}" stroke-width=".8"/><path d="M3 6H22" stroke="${C.text}" stroke-width="1.1"/><path d="M26 6 20.5 3.6 21.5 6 20.5 8.4Z" fill="${C.text}"/>`]);
  }
  if (level === 1) {
    r.push(['Baranda de vidrio', `<path d="M1 5H27M1 7.5H27" stroke="${C.glass}" stroke-opacity=".85"/>`]);
    r.push(['Planta baja (de referencia)', `<rect x="1" y="3.5" width="26" height="5" fill="${C.wall}" fill-opacity=".3"/>`]);
  } else if (photos) r.push(['Foto del relevamiento', `<path d="M14 9L8 1H20Z" fill="${C.text}" fill-opacity=".3"/><circle cx="14" cy="9" r="2.6" fill="${C.text}"/>`]);
  return r;
}

/**
 * Crea el panel de planos 2D dentro de `container` (que el integrador dimensiona).
 * Devuelve { setMode, getMode, getLevel, setOptions, highlightPhoto, highlightZone, highlightItem,
 *            setCameraMarker, fitView, exportSVG, destroy }.
 * options.level (0 | 1) y setOptions({ level }) eligen planta baja o alta (sólo en la propuesta);
 * options.showDims / setOptions({ dims | showDims }) muestran u ocultan las cotas.
 */
export function createPlanView(container, options = {}) {
  if (!container || typeof document === 'undefined') throw new Error('createPlanView: falta el contenedor');
  const layout = options.layout;
  if (!layout?.LOT) throw new Error('createPlanView: falta layout (import * as layout from "./layout.js")');
  const uid = `p2d${++INSTANCES}`;
  const photos = (Array.isArray(options.photos) ? options.photos : []).filter((p) => p && p.id != null);
  const photoById = new Map(photos.map((p) => [String(p.id), p]));
  const cb = { photo: options.onPhotoClick, zone: options.onZoneClick, item: options.onItemClick };
  const upperOK = hasUpperLevel(layout);
  const st = {
    mode: MODES.includes(options.mode) ? options.mode : 'proposal',
    level: upperOK && Number(options.level) === 1 ? 1 : 0,
    opts: { showPhotos: options.showPhotos !== false, showDims: options.showDims !== false && options.dims !== false, showItems: options.showItems !== false },
    view: { s: 1, tx: 0, ty: 0 }, fitS: 1, auto: true, ready: false, w: 0, h: 0, wide: null, legendOpen: null,
    hl: { photo: null, zone: null, item: null }, hoverKey: null, scene: null, labels: [], cull: { badges: [], pois: [] }, els: new Map(),
    raf: 0, anim: 0, fadeTimer: 0, lodS: null, uiK: null, uiEls: [], dragged: false, lastClick: { key: '', t: 0 }, lastTap: null, dead: false, sRefBuilt: 0,
  };
  const reduce = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const offs = [];
  const on = (el, type, fn, opt) => {
    el.addEventListener(type, fn, opt);
    offs.push(() => el.removeEventListener(type, fn, opt));
  };
  const root = document.createElement('div');
  root.className = `p2d-root p2d-narrow${upperOK ? ' p2d-has-upper' : ''}`;
  root.tabIndex = 0;
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Planos 2D del proyecto (rueda: zoom, arrastrar: mover, doble clic: encuadrar)');
  root.innerHTML =
    `<svg class="p2d-svg" xmlns="http://www.w3.org/2000/svg" role="img" font-family="${esc(FONT)}">` +
    `<style>.p2d-ui{transform:scale(var(--p2d-ui,1))}.p2d-lod-hide{display:none}</style>` +
    `<defs>${defsMarkup(uid)}</defs><g class="p2d-viewport"><g class="p2d-scene"></g><g class="p2d-camlayer">${camMarkup(uid)}</g></g></svg>` +
    `<div class="p2d-north" aria-hidden="true">${NORTH_SVG}</div>` +
    // selector de nivel (sólo se ve en la propuesta; ver CSS .p2d-mode-proposal)
    `<div class="p2d-levels" role="radiogroup" aria-label="Nivel de la planta"${upperOK ? '' : ' hidden'}>` +
    `<button type="button" class="p2d-lv" role="radio" data-level="0" aria-checked="true" tabindex="0" title="Planta baja (RePág / AvPág)">Planta baja</button>` +
    `<button type="button" class="p2d-lv" role="radio" data-level="1" aria-checked="false" tabindex="-1" title="Planta alta: departamento y dúplex (Etapa 2)">Planta alta</button></div>` +
    `<div class="p2d-controls">` +
    `<button type="button" class="p2d-btn" data-act="in" aria-label="Acercar" title="Acercar (+)">+</button>` +
    `<button type="button" class="p2d-btn" data-act="out" aria-label="Alejar" title="Alejar (−)">−</button>` +
    `<button type="button" class="p2d-btn" data-act="fit" aria-label="Encuadrar el plano" title="Encuadrar (doble clic)">${ICO_FIT}</button>` +
    `<button type="button" class="p2d-btn p2d-btn-dims" data-act="dims" aria-label="Cotas" aria-pressed="true" title="Mostrar u ocultar las cotas">${ICO_DIMS}</button>` +
    `<button type="button" class="p2d-btn p2d-btn-legend" data-act="legend" aria-label="Referencias" aria-expanded="false" title="Referencias">${ICO_LIST}</button></div>` +
    `<aside class="p2d-side"><div class="p2d-box" hidden></div><div class="p2d-panel" role="region" aria-label="Referencias del plano"></div><div class="p2d-title"></div></aside>` +
    `<div class="p2d-tip" role="tooltip" hidden></div>`;
  container.appendChild(root);
  const $ = (sel) => root.querySelector(sel);
  const svg = $('.p2d-svg'), vp = $('.p2d-viewport'), sceneG = $('.p2d-scene'), camEl = $('.p2d-cam');
  const side = $('.p2d-side'), panel = $('.p2d-panel'), box = $('.p2d-box'), titleEl = $('.p2d-title'), tip = $('.p2d-tip');
  const legendBtn = $('[data-act="legend"]'), dimsBtn = $('[data-act="dims"]'), levelsEl = $('.p2d-levels');
  // ¿el navegador aplica transform CSS a elementos SVG? (si no, se escalan por atributo)
  svg.style.setProperty('--p2d-ui', '0.5');
  let uiCss = false;
  try {
    const t = getComputedStyle(camEl.querySelector('.p2d-ui')).transform;
    uiCss = !!t && t !== 'none';
  } catch { uiCss = false; }

  // ---------------------------------------------------------------- vista
  function insets() {
    const ins = { l: 4, r: 4, t: st.mode === 'block' ? 46 : 4, b: 4 };
    const rr = root.getBoundingClientRect();
    if (!rr.width) return ins;
    const sr = side.getBoundingClientRect();
    if (st.wide) {
      if (sr.width) ins.r = Math.max(ins.r, rr.right - sr.left + 6);
    } else if (sr.height) ins.b = Math.max(ins.b, rr.bottom - sr.top + 6);
    return ins;
  }
  const fitFor = (b) => fitTransform(b, st.w, st.h, insets(), 14);
  const limits = () => [st.fitS * 0.35, Math.max(st.fitS * 30, 260)];
  function applyView() {
    st.raf = 0;
    if (st.dead) return;
    const { s, tx, ty } = st.view;
    vp.setAttribute('transform', `matrix(${s} 0 0 ${s} ${tx} ${ty})`);
    const f = uiFactor(s, st.fitS), k = f / s;
    if (k !== st.uiK) {
      st.uiK = k;
      if (uiCss) svg.style.setProperty('--p2d-ui', String(k));
      else for (const g of st.uiEls) g.setAttribute('transform', `scale(${k})`);
    }
    if (s !== st.lodS) {
      st.lodS = s;
      const labelPx = layoutLabels(st.labels, s, st.mode !== 'block');
      runCull(st.cull.badges, s, f, labelPx);
      runCull(st.cull.pois, s, f);
      updateScaleBar();
    }
  }
  const schedule = () => {
    if (!st.raf && !st.dead) st.raf = requestAnimationFrame(applyView);
  };
  function animateTo(target, ms = 320) {
    cancelAnimationFrame(st.anim);
    st.anim = 0;
    if (reduce || ms <= 0 || !st.w) {
      st.view = target;
      schedule();
      return;
    }
    const a = { ...st.view }, W = st.w / 2, H = st.h / 2;
    const ca = { x: (W - a.tx) / a.s, z: (H - a.ty) / a.s }, cbb = { x: (W - target.tx) / target.s, z: (H - target.ty) / target.s };
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms), e = 1 - (1 - t) ** 3;
      const s = Math.exp(Math.log(a.s) + (Math.log(target.s) - Math.log(a.s)) * e);
      const x = ca.x + (cbb.x - ca.x) * e, z = ca.z + (cbb.z - ca.z) * e;
      st.view = t < 1 ? { s, tx: W - x * s, ty: H - z * s } : target;
      applyView();
      st.anim = t < 1 ? requestAnimationFrame(step) : 0;
    };
    st.anim = requestAnimationFrame(step);
  }
  function fitView(animate = true) {
    if (!st.scene || !st.w || !st.h) return;
    const v = fitFor(st.scene.bounds);
    st.fitS = v.s;
    st.auto = true;
    st.uiK = null;
    if (animate) animateTo(v);
    else {
      cancelAnimationFrame(st.anim);
      st.view = v;
      schedule();
    }
  }
  function visCenter() {
    const ins = insets();
    return [(ins.l + st.w - ins.r) / 2, (ins.t + st.h - ins.b) / 2];
  }
  function zoomBy(f, px, py, animate = false) {
    if (px == null) [px, py] = visCenter();
    const v = zoomAt(st.view, f, px, py, ...limits());
    st.auto = false;
    if (animate) animateTo(v, 220);
    else {
      cancelAnimationFrame(st.anim);
      st.view = v;
      schedule();
    }
  }
  function panBy(dx, dy) {
    cancelAnimationFrame(st.anim);
    st.view = { ...st.view, tx: st.view.tx + dx, ty: st.view.ty + dy };
    st.auto = false;
    schedule();
  }
  function updateScaleBar() {
    const sb = titleEl.querySelector('.p2d-sbar'), lb = titleEl.querySelector('.p2d-sbar-l');
    if (!sb || !lb) return;
    const { len, px } = niceScaleBar(st.view.s, st.wide ? 120 : 96);
    const w = Math.max(8, Math.round(px)), q = w / 4;
    sb.setAttribute('width', String(w + 2));
    sb.setAttribute('viewBox', `0 0 ${w + 2} 10`);
    sb.innerHTML = [0, 1, 2, 3].map((i) => `<rect x="${n3(1 + i * q)}" y="2.5" width="${n3(q)}" height="5" fill="${i % 2 ? C.bg : C.text}" stroke="${C.text}" stroke-width=".8"/>`).join('');
    lb.textContent = `${fmt(len, len < 1 ? 1 : 0)} m`;
  }

  // ---------------------------------------------------------------- rótulo, recuadros y referencias
  const zArea2 = (z) => zArea(layout, z);
  const sec = (t, body, open = true) => `<details class="p2d-sec"${open ? ' open' : ''}><summary>${t}</summary>${body}</details>`;
  const row = (kind, id, lead, text, sub = '') =>
    `<button type="button" class="p2d-row" data-kind="${kind}" data-id="${esc(id)}">${lead}<span class="p2d-row-t">${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>`;
  function refsHTML(open = false) {
    const r = refsFor(st.scene, st.mode, lvl(), { nCams: (layout.PROPOSAL?.cctv ?? []).length, photos: st.opts.showPhotos && photos.length > 0 });
    return sec('Referencias del dibujo', `<ul class="p2d-refs">${r.map(([t, s]) => `<li>${SYM(s)}<span>${esc(t)}</span></li>`).join('')}</ul>`, open);
  }
  // muestra del piso en la lista; rayada si no hay fotos y con borde punteado si es de Etapa 2
  const swatch = (z) => `<span class="p2d-sw${z.unknown ? ' p2d-sw-unknown' : ''}${z.stage === 2 ? ' p2d-sw-s2' : ''}" style="background-color:${FLOORS[z.floor]?.base ?? '#1c1d20'}"></span>`;
  const zoneSub = (z) => [fmtArea(zArea2(z)), z.stage === 2 ? TXT.stage2 : '', z.unknown && !/sin fotos/i.test(z.name ?? '') ? TXT.unknown : ''].filter(Boolean).join(' · ');
  function zonesList(open) {
    const L = layout.LOT;
    const zones = st.scene.zones;
    const roofed = zones.filter((z) => z.h > 0).reduce((a, z) => a + zArea2(z), 0);
    const bl = (st.scene.below ?? []).map((b) => `<p class="p2d-note">${esc(TXT.below)}: ≈ ${fmt(b.x1 - b.x0)} × ${fmt(b.z1 - b.z0)} m${Number.isFinite(b.depth) ? `, ${fmt(b.depth)} m de profundidad estimada` : ''}.</p>`).join('');
    return sec('Ambientes', zones.map((z) => row('zone', z.id, swatch(z), z.name, zoneSub(z))).join('') + bl +
      `<p class="p2d-note">Lote ${fmt(L.x1 - L.x0)} × ${fmt(L.z1 - L.z0)} m (${fmt((L.x1 - L.x0) * (L.z1 - L.z0), 0)} m²) · techado aprox. ${fmt(roofed, 0)} m²</p>`, open);
  }
  /** Planta alta: locales agrupados por unidad, con superficies y totales. */
  function upperList() {
    return (st.scene.units ?? []).map((u) => {
      const sp = [...u.rooms, ...u.terraces, ...u.stairs];
      const cub = areaOf(u.env), ter = u.terraces.reduce((a, t) => a + areaOf(t), 0);
      return sec(`${u.name}${Number.isFinite(u.y0) ? ` · nivel +${fmt(u.y0)}` : ''}`, sp.map((z) => row('zone', z.id, swatch(z), z.name, fmtArea(areaOf(z)))).join('') +
        `<p class="p2d-note">Cubierto aprox. ${fmt(cub, 0)} m²${ter ? ` + terraza ${fmt(ter, 0)} m²` : ''} · ${esc(TXT.stage2)}</p>`, true);
    }).join('') + '<p class="p2d-note">La planta baja se ve atenuada como referencia. Las aberturas siguen el modelo 3D.</p>';
  }
  function legendHTML() {
    if (!st.scene) return '';
    if (lvl() === 1) return upperList() + refsHTML(true);
    if (st.mode === 'block') {
      const near = (layout.POIS ?? []).map((p, i) => ({ p, i })).filter(({ p }) => p.type !== 'rival' && (p.dist ?? 0) <= 125).sort((a, b) => (a.p.dist ?? 0) - (b.p.dist ?? 0));
      return sec('Cerca del local', near.map(({ p, i }) => {
        const sty = poiStyle(p);
        return row('poi', i, `<span class="p2d-ico" style="color:${sty.color}">${iconSVG(sty.ico, 'currentColor', 15)}</span>`, shortName(p.name), `${sty.label} · a ${fmt(p.dist, 0)} m`);
      }).join('') + '<p class="p2d-note">Sentido de circulación de la calle: O → E (a confirmar).</p>');
    }
    if (st.mode === 'existing') return zonesList(true) + refsHTML();
    const groups = new Map();
    st.scene.items.forEach((it, i) => {
      const near = (z) => Math.hypot(Math.max(z.x0 - it.x, 0, it.x - z.x1), Math.max(z.z0 - it.z, 0, it.z - z.z1));
      const k = (zoneAt(st.scene.zones, it.x, it.z) ?? [...st.scene.zones].sort((a, b) => near(a) - near(b))[0])?.name ?? 'Otros';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(row('item', it.id, `<span class="p2d-num">${i + 1}</span>`, it.label ?? it.id));
    });
    let eq = '';
    for (const [k, rows] of groups) eq += `<h4>${esc(k)}</h4>${rows.join('')}`;
    const cams = (layout.PROPOSAL?.cctv ?? []).map((c) => row('cctv', c.id, `<span class="p2d-num p2d-num-cam">${esc(c.id)}</span>`, c.name ?? c.id, c.type === 'dome' ? 'domo' : c.type ?? '')).join('');
    const lights = (layout.PROPOSAL?.lighting ?? []).map((l) => `<li>${esc(l.label)}</li>`).join('');
    return sec('Equipamiento', eq) + (cams ? sec(`Cámaras de seguridad (${layout.PROPOSAL.cctv.length})`, cams, false) : '') +
      (lights ? sec('Iluminación', `<ul class="p2d-ul">${lights}</ul>`, false) : '') + zonesList(false) + refsHTML();
  }
  function rivalsHTML() {
    const rv = (layout.POIS ?? []).map((p, i) => ({ p, i })).filter(({ p }) => p.type === 'rival').sort((a, b) => (a.p.dist ?? 0) - (b.p.dist ?? 0));
    if (!rv.length) return '';
    const bus = (layout.POIS ?? []).find((p) => p.type === 'bus');
    const min = rv[0].p.dist ?? 0;
    return '<div class="p2d-box-h">Competencia de bebidas en la zona</div><ul>' + rv.map(({ p, i }) =>
      `<li><button type="button" class="p2d-row p2d-row-rv" data-kind="poi" data-id="${i}"><span class="p2d-dot"></span><span class="p2d-row-t">${esc(shortName(p.name))}</span>` +
      `<b>${fmt(p.dist, 0)} m</b><i>al ${compass((Math.atan2(p.x, -p.z) * 180) / Math.PI)}</i></button></li>`).join('') +
      `</ul><div class="p2d-box-n">La más cercana está a ${fmt(min, 0)} m (≈ ${fmt(Math.round(min / 100), 0)} cuadras)${bus ? `; la parada de colectivo, a ${fmt(bus.dist, 0)} m` : ''}.</div>`;
  }
  function renderOverlays() {
    const info = sheetInfo(st.mode, lvl());
    const addr = [layout.SITE?.address, layout.SITE?.barrio, layout.SITE?.city].filter(Boolean).join(' · ');
    titleEl.innerHTML = `<div class="p2d-tb-k"><span>M&amp;L · Distribuidora de bebidas + kiosco</span><span class="p2d-tb-sheet">${info.sheet}</span></div>` +
      `<div class="p2d-tb-t">${esc(info.title)}</div>${addr ? `<div class="p2d-tb-a">${esc(addr)}</div>` : ''}` +
      `<div class="p2d-tb-s"><svg class="p2d-sbar" height="10" aria-hidden="true"></svg><span class="p2d-sbar-l"></span><span class="p2d-tb-n">Medidas aproximadas a partir de GPS y fotos</span></div>`;
    const rv = st.mode === 'block' ? rivalsHTML() : '';
    box.innerHTML = rv;
    box.hidden = !rv;
    panel.innerHTML = legendHTML();
    st.lodS = null;
  }
  function setLegend(open, refit = true) {
    st.legendOpen = !!open;
    root.classList.toggle('p2d-legend-open', st.legendOpen);
    legendBtn.setAttribute('aria-expanded', String(st.legendOpen));
    if (refit && st.auto && st.wide) fitView(true);
  }

  // ---------------------------------------------------------------- escena
  function indexEls() {
    st.els = new Map();
    const add = (el) => {
      const k = `${el.dataset.kind}:${el.dataset.id}`;
      if (!st.els.has(k)) st.els.set(k, []);
      st.els.get(k).push(el);
    };
    sceneG.querySelectorAll('[data-kind][data-id]').forEach(add);
    side.querySelectorAll('[data-kind][data-id]').forEach(add);
  }
  // nivel efectivo: la planta alta sólo existe en la propuesta
  const lvl = () => (st.mode === 'proposal' && upperOK ? st.level : 0);
  function syncLevelUI() {
    for (const b of levelsEl.querySelectorAll('[data-level]')) {
      const on = Number(b.dataset.level) === st.level;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    dimsBtn.setAttribute('aria-pressed', String(st.opts.showDims));
  }
  function renderScene() {
    const sRef = st.mode === 'block' && st.w > 0 ? fitFor(sceneBounds('block', layout)).s : 4.2;
    st.scene = buildScene(st.mode, layout, photos, { uid, sRef, level: lvl() });
    st.sRefBuilt = sRef;
    sceneG.innerHTML = st.scene.markup;
    st.labels = prepLabels(sceneG);
    st.cull = collectCull(sceneG);
    st.uiEls = uiCss ? [] : [...svg.querySelectorAll('.p2d-ui')];
    for (const m of MODES) root.classList.toggle(`p2d-mode-${m}`, m === st.mode);
    root.classList.toggle('p2d-level-1', lvl() === 1);
    syncLevelUI();
    svg.setAttribute('aria-label', sheetInfo(st.mode, lvl()).title);
    renderOverlays();
    indexEls();
    for (const k of ['photo', 'zone', 'item']) applyHL(k, false);
    st.lodS = null;
    st.uiK = null;
    st.hoverKey = null;
    hideTip();
  }
  function measure() {
    if (st.dead) return;
    const r = root.getBoundingClientRect();
    const w = Math.round(r.width), h = Math.round(r.height);
    if (!w || !h) return;
    if (st.ready && w === st.w && h === st.h) return;
    const old = { w: st.w, h: st.h };
    st.w = w;
    st.h = h;
    const wide = w >= 720;
    root.classList.toggle('p2d-xs', w < 360); // muy angosto: el selector de nivel baja una fila
    if (wide !== st.wide) {
      st.wide = wide;
      root.classList.toggle('p2d-wide', wide);
      root.classList.toggle('p2d-narrow', !wide);
      setLegend(wide, false);
    }
    if (!st.ready) {
      st.ready = true;
      renderScene();
      fitView(false);
      return;
    }
    if (st.mode === 'block' && st.sRefBuilt && Math.abs(Math.log(fitFor(st.scene.bounds).s / st.sRefBuilt)) > 0.3) renderScene();
    if (st.auto) fitView(false);
    else {
      const v = st.view;
      const cx = (old.w / 2 - v.tx) / v.s, cz = (old.h / 2 - v.ty) / v.s;
      st.view = { s: v.s, tx: w / 2 - cx * v.s, ty: h / 2 - cz * v.s };
      schedule();
    }
  }

  // ---------------------------------------------------------------- resaltados y tooltip
  const elsOf = (kind, id) => st.els.get(`${kind}:${id}`) ?? [];
  function applyHL(kind, reveal) {
    root.querySelectorAll(`.p2d-hl[data-kind="${kind}"]`).forEach((el) => {
      el.classList.remove('p2d-hl');
      if (kind === 'photo') el.querySelector('.p2d-cone')?.setAttribute('fill', `url(#${uid}-cone)`);
    });
    const id = st.hl[kind];
    if (id == null) return;
    for (const el of elsOf(kind, id)) {
      el.classList.add('p2d-hl');
      if (kind === 'photo' && el.closest('.p2d-scene')) {
        el.querySelector('.p2d-cone')?.setAttribute('fill', `url(#${uid}-coneH)`);
        el.parentNode.appendChild(el);
      }
    }
    if (reveal) revealWorld(kind, id);
  }
  function setHL(kind, id, reveal = true) {
    st.hl[kind] = id == null || id === '' ? null : String(id);
    if (st.scene) applyHL(kind, reveal);
  }
  function worldRectOf(kind, id) {
    if (kind === 'zone') return st.scene.zones.find((z) => z.id === id) ?? null;
    if (kind === 'item') {
      const it = st.scene.items.find((q) => q.id === id);
      return it ? itemRect(it, 0.6) : null;
    }
    if (kind === 'photo') {
      const p = photoById.get(id);
      return p && Number.isFinite(p.x) ? { x0: p.x - 1, x1: p.x + 1, z0: p.z - 1, z1: p.z + 1 } : null;
    }
    const el = elsOf(kind, id).find((e) => e.closest('.p2d-scene') && e.dataset.x != null);
    if (el) return { x0: +el.dataset.x - 3, x1: +el.dataset.x + 3, z0: +el.dataset.z - 3, z1: +el.dataset.z + 3 };
    const c = kind === 'cctv' ? (layout.PROPOSAL?.cctv ?? []).find((q) => q.id === id) : null;
    return c ? { x0: c.pos[0] - 1, x1: c.pos[0] + 1, z0: c.pos[2] - 1, z1: c.pos[2] + 1 } : null;
  }
  function revealWorld(kind, id) {
    const r = st.scene && st.w ? worldRectOf(kind, id) : null;
    if (!r) return;
    const ins = insets(), v = st.view;
    const inside = r.x0 * v.s + v.tx >= ins.l && r.x1 * v.s + v.tx <= st.w - ins.r && r.z0 * v.s + v.ty >= ins.t && r.z1 * v.s + v.ty <= st.h - ins.b;
    if (inside) return;
    const [vx, vy] = visCenter();
    st.auto = false;
    animateTo({ s: v.s, tx: vx - ((r.x0 + r.x1) / 2) * v.s, ty: vy - ((r.z0 + r.z1) / 2) * v.s }, 380);
  }
  function tipHTML(kind, id) {
    const sc = st.scene;
    if (kind === 'photo') {
      const p = photoById.get(id);
      if (!p) return '';
      const h = Number.isFinite(p.heading) ? `mirando al ${compass(p.heading)} (${fmt(p.heading, 0)}°)` : '';
      return `${p.thumb ? `<img class="p2d-tip-img" alt="" src="${esc(p.thumb)}">` : ''}<b>Foto ${esc(p.id)}</b><span>${esc([p.time ? `${p.time} h` : '', h].filter(Boolean).join(' · '))}</span><small>Ubicación GPS aproximada (±3 m) · clic para abrir</small>`;
    }
    if (kind === 'zone') {
      const z = sc.zones.find((q) => q.id === id);
      if (!z) return '';
      const where = z.level === 1 ? `<small>Planta alta · ${esc(z.unitName ?? '')}${Number.isFinite(z.y0) ? ` · nivel +${fmt(z.y0)} m` : ''} · ${TXT.stage2}</small>` : '';
      const tags = [z.stage === 2 ? TXT.stage2 : '', z.unknown ? `${TXT.unknown}: medidas y uso estimados` : ''].filter(Boolean).map((t) => `<small class="p2d-tip-tag">${esc(t)}</small>`).join('');
      return `<b>${esc(z.name)}</b><span>${fmtArea(zArea2(z))} · ${fmt(z.x1 - z.x0)} × ${fmt(z.z1 - z.z0)} m</span>${where}${tags}` +
        `${FLOORS[z.floor] ? `<small>Piso: ${esc(FLOORS[z.floor].label)}</small>` : ''}${z.note ? `<small>${esc(z.note)}</small>` : ''}`;
    }
    if (kind === 'below') {
      const b = (sc.below ?? []).find((q) => String(q.id ?? 'below') === id);
      return b ? `<b>${esc(TXT.below)}</b><span>≈ ${fmt(b.x1 - b.x0)} × ${fmt(b.z1 - b.z0)} m${Number.isFinite(b.depth) ? ` · ${fmt(b.depth)} m de profundidad estimada` : ''}</span><small>${esc(b.name ?? '')}</small>` : '';
    }
    if (kind === 'item') {
      const i = sc.items.findIndex((q) => q.id === id);
      const it = sc.items[i];
      if (!it) return '';
      const zn = zoneAt(sc.zones, it.x, it.z);
      return `<b><span class="p2d-num">${i + 1}</span> ${esc(it.label ?? it.id)}</b><span>${fmt(it.w)} × ${fmt(it.d)} m${zn ? ` · ${esc(zn.name)}` : ''}</span>`;
    }
    if (kind === 'cctv') {
      const c = (layout.PROPOSAL?.cctv ?? []).find((q) => q.id === id);
      return c ? `<b>Cámara ${esc(c.id)} · ${esc(c.name ?? '')}</b><span>${c.type === 'dome' ? 'Domo' : 'Bullet'} · cono de visión de 90°</span>` : '';
    }
    if (kind === 'poi') {
      const p = layout.POIS?.[+id];
      return p ? `<b>${esc(p.name)}</b><span>${esc(poiStyle(p).label)}${Number.isFinite(p.dist) ? ` · a ${fmt(p.dist, 0)} m del local` : ''}</span>` : '';
    }
    if (kind === 'neighbor') {
      const n = (layout.NEIGHBORS ?? []).find((q) => q.id === id);
      return n ? `<b>${esc(n.name)}</b><span>Lindero (relevado en las fotos)</span>` : '';
    }
    if (kind === 'feature') {
      const f = (layout.EXISTING?.features ?? []).find((q) => q.id === id);
      return f ? `<b>${esc(f.name)}</b>` : '';
    }
    if (kind === 'lot') {
      const L = layout.LOT;
      return `<b>Tu local</b><span>${esc(layout.SITE?.address ?? '')} · ${fmt(L.x1 - L.x0)} × ${fmt(L.z1 - L.z0)} m</span><small>Clic para verlo en 3D</small>`;
    }
    return '';
  }
  const hideTip = () => {
    tip.hidden = true;
  };
  function moveTip(ev) {
    const r = root.getBoundingClientRect();
    let x = ev.clientX - r.left + 14, y = ev.clientY - r.top + 16;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    if (x + tw > r.width - 6) x = ev.clientX - r.left - tw - 12;
    if (y + th > r.height - 6) y = ev.clientY - r.top - th - 12;
    tip.style.transform = `translate(${Math.round(Math.max(4, x))}px, ${Math.round(Math.max(4, y))}px)`;
  }
  function setHover(kind, id, ev) {
    const key = kind ? `${kind}:${id}` : null;
    if (key === st.hoverKey) {
      if (key && ev && !tip.hidden) moveTip(ev);
      return;
    }
    if (st.hoverKey) for (const el of st.els.get(st.hoverKey) ?? []) el.classList.remove('p2d-hover');
    st.hoverKey = key;
    if (!key) return hideTip();
    for (const el of st.els.get(key) ?? []) el.classList.add('p2d-hover');
    const html = ev ? tipHTML(kind, id) : '';
    if (!html) return hideTip();
    tip.innerHTML = html;
    tip.hidden = false;
    tip.querySelector('img')?.addEventListener('error', (e) => e.target.remove(), { once: true });
    moveTip(ev);
  }
  function activate(kind, id) {
    const key = `${kind}:${id}`, now = performance.now();
    if (key === st.lastClick.key && now - st.lastClick.t < 450) return;
    st.lastClick = { key, t: now };
    const safe = (fn, ...a) => {
      try { fn?.(...a); } catch (err) { console.error('[plan2d]', err); }
    };
    if (kind === 'photo') {
      const p = photoById.get(id);
      if (p) { setHL('photo', id, false); safe(cb.photo, p); }
    } else if (kind === 'zone') {
      const z = st.scene.zones.find((q) => q.id === id);
      // planta alta: sólo se resalta (onZoneClick lleva la cámara 3D a la planta baja y confundiría)
      if (z) { setHL('zone', id, false); if (z.level !== 1) safe(cb.zone, z, st.mode); }
    } else if (kind === 'item') {
      const it = st.scene.items.find((q) => q.id === id);
      if (it) { setHL('item', id, false); safe(cb.item, it); }
    } else if (kind === 'lot') safe(cb.zone, { id: 'lote', name: 'Tu local', ...layout.LOT }, 'block');
  }

  // ---------------------------------------------------------------- eventos
  const target = (e) => {
    const t = e.target?.closest?.('[data-kind][data-id]');
    return t && sceneG.contains(t) ? t : null;
  };
  on(svg, 'wheel', (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= r.height;
    zoomBy(clamp(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0017)), 0.5, 2), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  const ptrs = new Map();
  let drag = null, pinch = null;
  const startPinch = () => {
    const [a, b] = [...ptrs.values()];
    const r = svg.getBoundingClientRect();
    pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, c0: { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top }, v0: { ...st.view } };
  };
  on(svg, 'pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) {
      st.dragged = false;
      drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY, moved: false };
    } else if (ptrs.size === 2) {
      startPinch();
      st.dragged = true;
      for (const id of ptrs.keys()) try { svg.setPointerCapture(id); } catch { /* puntero ya liberado */ }
    }
  });
  on(svg, 'pointermove', (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p) {
      if (e.pointerType !== 'touch') {
        const t = target(e);
        setHover(t?.dataset.kind ?? null, t?.dataset.id, e);
      }
      return;
    }
    p.x = e.clientX;
    p.y = e.clientY;
    if (pinch && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()];
      const r = svg.getBoundingClientRect();
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const c = { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top };
      const v = zoomAt(pinch.v0, d / pinch.d0, pinch.c0.x, pinch.c0.y, ...limits());
      cancelAnimationFrame(st.anim);
      st.view = { s: v.s, tx: v.tx + c.x - pinch.c0.x, ty: v.ty + c.y - pinch.c0.y };
      st.auto = false;
      schedule();
      return;
    }
    if (!drag || drag.id !== e.pointerId) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 4) {
      drag.moved = true;
      st.dragged = true;
      try { svg.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
      root.classList.add('p2d-dragging');
      setHover(null);
    }
    if (drag.moved) panBy(e.clientX - drag.lx, e.clientY - drag.ly);
    drag.lx = e.clientX;
    drag.ly = e.clientY;
  });
  const up = (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = null;
    if (ptrs.size === 1) {
      const [id, p] = [...ptrs.entries()][0];
      drag = { id, x0: p.x, y0: p.y, lx: p.x, ly: p.y, moved: true };
      return;
    }
    if (ptrs.size) return;
    root.classList.remove('p2d-dragging');
    if (e.type === 'pointerup' && e.pointerType === 'touch' && drag && !drag.moved) {
      const now = performance.now(), lt = st.lastTap;
      if (lt && now - lt.t < 320 && Math.hypot(e.clientX - lt.x, e.clientY - lt.y) < 26) {
        st.lastTap = null;
        fitView();
      } else st.lastTap = { t: now, x: e.clientX, y: e.clientY };
    }
    drag = null;
  };
  on(svg, 'pointerup', up);
  on(svg, 'pointercancel', up);
  on(svg, 'pointerleave', (e) => {
    if (e.pointerType !== 'touch' && !ptrs.size) setHover(null);
  });
  on(svg, 'click', (e) => {
    if (st.dragged) {
      st.dragged = false;
      return;
    }
    const t = target(e);
    if (t) activate(t.dataset.kind, t.dataset.id);
  });
  on(svg, 'dblclick', (e) => {
    e.preventDefault();
    fitView();
  });
  on($('.p2d-controls'), 'click', (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'in') zoomBy(1.4, null, null, true);
    else if (a === 'out') zoomBy(1 / 1.4, null, null, true);
    else if (a === 'fit') fitView();
    else if (a === 'dims') setOptions({ dims: !st.opts.showDims });
    else if (a === 'legend') setLegend(!st.legendOpen);
  });
  // selector de nivel: botones tipo radio (clic, o flechas con el foco en el grupo)
  on(levelsEl, 'click', (e) => {
    const b = e.target.closest('[data-level]');
    if (b) setLevel(Number(b.dataset.level));
  });
  on(levelsEl, 'keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const lv = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? 0 : 1;
    setLevel(lv);
    levelsEl.querySelector(`[data-level="${lv}"]`)?.focus();
  });
  on(side, 'click', (e) => {
    const b = e.target.closest('.p2d-row');
    if (!b) return;
    activate(b.dataset.kind, b.dataset.id);
    if (b.dataset.kind === 'poi' || b.dataset.kind === 'cctv') setHover(b.dataset.kind, b.dataset.id, null);
    revealWorld(b.dataset.kind, b.dataset.id);
  });
  on(side, 'pointerover', (e) => {
    const b = e.target.closest('.p2d-row');
    if (b) setHover(b.dataset.kind, b.dataset.id, null);
  });
  on(side, 'pointerout', (e) => {
    const b = e.target.closest('.p2d-row');
    if (b && !b.contains(e.relatedTarget)) setHover(null);
  });
  on(root, 'keydown', (e) => {
    if (e.target.closest?.('.p2d-side, .p2d-controls, .p2d-levels')) return;
    const k = e.key;
    let used = true;
    if ((k === 'PageUp' || k === 'PageDown') && st.mode === 'proposal' && upperOK) setLevel(k === 'PageUp' ? 1 : 0);
    else if (k === '+' || k === '=') zoomBy(1.25, null, null, true);
    else if (k === '-' || k === '_') zoomBy(0.8, null, null, true);
    else if (k === '0' || k === 'Home') fitView();
    else if (k === 'ArrowLeft') panBy(60, 0);
    else if (k === 'ArrowRight') panBy(-60, 0);
    else if (k === 'ArrowUp') panBy(0, 60);
    else if (k === 'ArrowDown') panBy(0, -60);
    else if (k === 'Escape') ['photo', 'zone', 'item'].forEach((q) => setHL(q, null));
    else used = false;
    if (used) {
      e.preventDefault();
      e.stopPropagation();
    }
  });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null;
  if (ro) ro.observe(root);
  else on(window, 'resize', measure);

  // ---------------------------------------------------------------- API
  function setMode(mode) {
    if (!MODES.includes(mode) || st.dead || (mode === st.mode && st.scene)) return;
    st.mode = mode;
    if (!st.ready) return;
    clearTimeout(st.fadeTimer);
    const swap = () => {
      renderScene();
      fitView(false);
      sceneG.classList.remove('p2d-fade');
    };
    if (reduce) return swap();
    sceneG.classList.add('p2d-fade');
    st.fadeTimer = setTimeout(swap, 170);
  }
  /** Cambia de planta (0 baja, 1 alta) sin reencuadrar: así se comparan los dos niveles en el mismo lugar. */
  function setLevel(level) {
    const lv = upperOK && Number(level) === 1 ? 1 : 0;
    if (st.dead || lv === st.level) return syncLevelUI();
    st.level = lv;
    syncLevelUI();
    if (!st.ready || st.mode !== 'proposal') return;
    clearTimeout(st.fadeTimer);
    const swap = () => {
      renderScene();
      schedule();
      sceneG.classList.remove('p2d-fade');
    };
    if (reduce) return swap();
    sceneG.classList.add('p2d-fade');
    st.fadeTimer = setTimeout(swap, 150);
  }
  function applyOptions() {
    root.classList.toggle('p2d-hide-photos', !st.opts.showPhotos);
    root.classList.toggle('p2d-hide-dims', !st.opts.showDims);
    root.classList.toggle('p2d-hide-items', !st.opts.showItems);
    dimsBtn.setAttribute('aria-pressed', String(st.opts.showDims));
  }
  /** setOptions({ showPhotos, showItems, showDims | dims, level }) */
  function setOptions(o = {}) {
    if (!o || typeof o !== 'object') return;
    if (typeof o.dims === 'boolean') st.opts.showDims = o.dims;
    for (const k of ['showPhotos', 'showDims', 'showItems']) if (typeof o[k] === 'boolean') st.opts[k] = o[k];
    applyOptions();
    if (LEVELS.includes(Number(o.level)) && o.level !== null && o.level !== '') setLevel(Number(o.level)); // otros valores se ignoran
  }
  function setCameraMarker(x, z, headingRad) {
    if (st.dead) return;
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      camEl.style.display = 'none';
      return;
    }
    const deg = Number.isFinite(headingRad) ? (headingRad * 180) / Math.PI : 0;
    camEl.setAttribute('transform', `translate(${n3(x)} ${n3(z)}) rotate(${n3(deg)})`);
    if (camEl.style.display) camEl.style.display = '';
  }
  function exportSVG() {
    if (!st.scene) renderScene();
    const b = st.scene.bounds;
    // las plantas (lote largo y angosto) salen a ~2000 px de alto: así entran rótulos chicos, llamadas,
    // cotas de cada local y el rótulo del sótano; la cuadra conserva su encuadre de siempre
    const maxH = st.mode === 'block' ? 1000 : 2000;
    const s = clamp(Math.min(1100 / (b.x1 - b.x0), maxH / (b.z1 - b.z0)), 1, 80);
    const pad = 28, colW = 320;
    const dw = (b.x1 - b.x0) * s, dh = (b.z1 - b.z0) * s;
    const W = Math.round(dw + colW + pad * 3), H = Math.round(Math.max(dh + pad * 2, 640));
    const tx = pad - b.x0 * s, ty = (H - dh) / 2 - b.z0 * s;
    const clone = sceneG.cloneNode(true);
    clone.classList.remove('p2d-fade');
    // mismos rótulos, llamadas y cotas que en pantalla, resueltos para la escala de la exportación
    const labelPx = layoutLabels(prepLabels(clone), s, st.mode !== 'block');
    const cl = collectCull(clone);
    runCull(cl.badges, s, 1, labelPx);
    runCull(cl.pois, s, 1);
    const hidden = { photos: !st.opts.showPhotos, dims: !st.opts.showDims, items: !st.opts.showItems, badges: !st.opts.showItems, cctv: !st.opts.showItems };
    for (const [k, off] of Object.entries(hidden)) if (off) clone.querySelector(`.p2d-layer-${k}`)?.remove();
    clone.querySelectorAll('.p2d-lod-hide, .p2d-photo-num, .p2d-pulse, .p2d-hit').forEach((el) => el.remove());
    clone.querySelectorAll('.p2d-ui').forEach((g) => g.setAttribute('transform', `scale(${+(1 / s).toPrecision(4)})`));
    clone.querySelectorAll('[data-l]').forEach((el) => el.removeAttribute('data-l'));
    clone.querySelectorAll('.p2d-hover').forEach((el) => el.classList.remove('p2d-hover'));
    const body = new XMLSerializer().serializeToString(clone);
    // columna derecha: listado + referencias + rótulo
    const x0 = W - pad - colW;
    const level = lvl();
    const info = sheetInfo(st.mode, level);
    const lines = [];
    if (level === 1) {
      for (const u of st.scene.units ?? []) {
        lines.push(['h', `${u.name}${Number.isFinite(u.y0) ? ` · nivel +${fmt(u.y0)}` : ''}`]);
        for (const z of [...u.rooms, ...u.terraces, ...u.stairs]) lines.push(['r', `${z.name} — ${fmtArea(areaOf(z))}`]);
      }
    } else if (st.mode === 'proposal') {
      lines.push(['h', 'Equipamiento']);
      st.scene.items.forEach((it, i) => lines.push(['r', `${i + 1}. ${it.label ?? it.id}`]));
      if (layout.PROPOSAL?.cctv?.length) lines.push(['h', 'Cámaras de seguridad'], ...layout.PROPOSAL.cctv.map((c) => ['r', `${c.id} · ${c.name ?? ''}`]));
    } else if (st.mode === 'existing') {
      lines.push(['h', 'Ambientes']);
      st.scene.zones.forEach((z) => lines.push(['r', `${z.name} — ${fmtArea(zArea2(z))}${z.unknown && !/sin fotos/i.test(z.name ?? '') ? ` · ${TXT.unknown}` : ''}`]));
    } else {
      lines.push(['h', 'Competencia de bebidas en la zona']);
      (layout.POIS ?? []).filter((p) => p.type === 'rival').sort((a, c) => a.dist - c.dist).forEach((p) => lines.push(['r', `${shortName(p.name)} — ${fmt(p.dist, 0)} m`]));
      lines.push(['h', 'Cerca del local']);
      (layout.POIS ?? []).filter((p) => p.type !== 'rival' && p.dist <= 125).sort((a, c) => a.dist - c.dist).forEach((p) => lines.push(['r', `${shortName(p.name)} — ${fmt(p.dist, 0)} m`]));
    }
    // referencias arriba del rótulo, con los mismos símbolos que el panel: en dos columnas; las que
    // tienen texto largo (p. ej. el sótano) ocupan el renglón entero para no cortarse
    const refs = st.mode === 'block' ? [] : refsFor(st.scene, st.mode, level, { nCams: (layout.PROPOSAL?.cctv ?? []).length, photos: st.opts.showPhotos && photos.length > 0 });
    const slots = [];
    let row = 0, col = 0;
    for (const r of refs) {
      const wide = r[0].length > 24;
      if (wide && col) { row++; col = 0; }
      slots.push({ r, row, col });
      if (wide || col) { row++; col = 0; } else col = 1;
    }
    const refRows = row + (col ? 1 : 0);
    const refsH = refs.length ? 30 + refRows * 17 : 0;
    // rótulo: el título y la dirección se parten en renglones si no entran en el ancho de la columna
    const addr = [layout.SITE?.address, layout.SITE?.barrio, layout.SITE?.city].filter(Boolean).join(' · ');
    const wrapTxt = (t, fs, em, maxW) => {
      const out = []; let cur = '';
      // el separador « · » queda al final del renglón, no al principio
      for (const w of String(t).replace(/ · /g, '\u00a0· ').split(' ')) { const nx = cur ? `${cur} ${w}` : w; if (cur && nx.length * fs * em > maxW) { out.push(cur); cur = w; } else cur = nx; }
      if (cur) out.push(cur);
      return out;
    };
    const tLines = wrapTxt(info.title, 15, 0.58, colW - 28), aLines = addr ? wrapTxt(addr, 10.5, 0.52, colW - 28) : [];
    const tbDy = (tLines.length - 1) * 18 + Math.max(0, aLines.length - 1) * 14;
    const tbH = 150 + tbDy;
    const tbY = H - pad - tbH;
    const refY = tbY - refsH - 8;
    let refsSvg = '';
    if (refs.length) {
      refsSvg = `<text x="${x0}" y="${refY + 14}" font-size="12" font-weight="700" fill="${C.accent}">Referencias</text>`;
      for (const { r: [t, sym], row: rw, col: cl } of slots) {
        const cx0 = x0 + cl * (colW / 2), cy0 = refY + 24 + rw * 17;
        refsSvg += `<g transform="translate(${n3(cx0)} ${n3(cy0)})">${sym}</g><text x="${n3(cx0 + 34)}" y="${n3(cy0 + 9.5)}" font-size="9.5" fill="${C.text}">${esc(t)}</text>`;
      }
    }
    const maxLines = Math.floor((refY - pad - 16) / 15);
    let y = pad + 10, txt = '';
    for (const [k, t] of lines.slice(0, Math.max(0, maxLines))) {
      y += k === 'h' ? 22 : 15;
      const tt = t.length > 52 ? `${t.slice(0, 51)}…` : t;
      txt += `<text x="${x0}" y="${y}" font-size="${k === 'h' ? 12 : 10.5}" font-weight="${k === 'h' ? 700 : 400}" fill="${k === 'h' ? C.accent : C.text}">${esc(tt)}</text>`;
    }
    const sb = niceScaleBar(s, 140);
    const q = sb.px / 4;
    const bar = [0, 1, 2, 3].map((i) => `<rect x="${n3(x0 + 14 + i * q)}" y="${tbY + 104 + tbDy}" width="${n3(q)}" height="6" fill="${i % 2 ? C.bg : C.text}" stroke="${C.text}" stroke-width=".8"/>`).join('');
    const tb = `<rect x="${x0}" y="${tbY}" width="${colW}" height="${tbH}" rx="6" fill="#18191c" stroke="#3b3d42"/>` +
      `<text x="${x0 + 14}" y="${tbY + 22}" font-size="10" font-weight="700" letter-spacing="1.2" fill="${C.accent}">M&amp;L · DISTRIBUIDORA DE BEBIDAS + KIOSCO</text>` +
      `<text x="${x0 + colW - 14}" y="${tbY + 22}" font-size="10" text-anchor="end" fill="${C.dim}">${info.sheet}</text>` +
      tLines.map((t, i) => `<text x="${x0 + 14}" y="${tbY + 46 + i * 18}" font-size="15" font-weight="700" fill="${C.text}">${esc(t)}</text>`).join('') +
      aLines.map((t, i) => `<text x="${x0 + 14}" y="${tbY + 66 + (tLines.length - 1) * 18 + i * 14}" font-size="10.5" fill="${C.ink2}">${esc(t)}</text>`).join('') +
      `<text x="${x0 + 14}" y="${tbY + 86 + tbDy}" font-size="10" fill="${C.dim}">Medidas aproximadas a partir de GPS y fotos · norte arriba</text>` +
      bar + `<text x="${n3(x0 + 20 + sb.px)}" y="${tbY + 111 + tbDy}" font-size="10" fill="${C.text}">${fmt(sb.len, 0)} m</text>` +
      `<text x="${x0 + 14}" y="${tbY + 134 + tbDy}" font-size="9.5" fill="${C.ink3}">Escala gráfica · exportado del visor del proyecto</text>`;
    const north = `<g transform="translate(${pad + 8} ${pad + 4})">${NORTH_SVG.replace('<svg ', '<svg x="0" y="0" ')}</g>`;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(FONT)}">` +
      `<title>${esc(info.title)}</title><defs>${defsMarkup(uid)}<clipPath id="${uid}-xc"><rect x="${pad}" y="${pad}" width="${n3(dw)}" height="${H - 2 * pad}"/></clipPath></defs>` +
      `<rect width="${W}" height="${H}" fill="${C.bg}"/><g clip-path="url(#${uid}-xc)"><g transform="matrix(${n3(s)} 0 0 ${n3(s)} ${n3(tx)} ${n3(ty)})">${body}</g></g>` +
      north + txt + refsSvg + tb + '</svg>';
  }
  function destroy() {
    if (st.dead) return;
    st.dead = true;
    cancelAnimationFrame(st.raf);
    cancelAnimationFrame(st.anim);
    clearTimeout(st.fadeTimer);
    ro?.disconnect();
    for (const off of offs) off();
    root.remove();
  }

  applyOptions();
  measure();
  return {
    setMode,
    getMode: () => st.mode,
    getLevel: () => lvl(),
    setOptions,
    highlightPhoto: (id) => setHL('photo', id),
    highlightZone: (id) => setHL('zone', id),
    highlightItem: (id) => setHL('item', id),
    setCameraMarker,
    fitView: () => fitView(true),
    exportSVG,
    destroy,
  };
}
