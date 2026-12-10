// =====================================================================
// props_workshop.js — TALLER de service de LÍNEA BLANCA y REFRIGERACIÓN
// (técnico que repara lavarropas y aires acondicionados). Three.js r170,
// módulo ES sin build. Va en un pasillo de 2,9 m de ancho, contra una pared:
// todo es compacto y con medidas reales.
//
// EXPORTS
//  · makeWorkbench(M, { length, depth, h, seed })  banco de trabajo completo
//  · makeToolWall(M, { w, h, seed })                panel perforado con herramientas
//  · makePartsShelf(M, { w, h, d, seed })           estantería metálica de repuestos
//  · makeWasherOnRepair(M, { seed })                lavarropas desarmado sobre tarima
//  · makeSplitUnits(M, { seed })                    condensadora + evaporadora en reparación
//  · makeToolCart(M, { seed })                      carro rojo con bomba de vacío y garrafa
//
// CONVENCIONES (todas las fábricas):
//  · Metros, Y arriba. Cada fábrica devuelve un THREE.Group con el origen en
//    el PISO, en el centro de la huella. El FRENTE (de donde trabaja el
//    técnico) mira a +Z con rotation.y = 0 y el LARGO va sobre X.
//    Excepción: makeToolWall → origen en el centro del borde INFERIOR del
//    panel, dorso en z = −0,025 y cara del tablero en z = +0,025.
//  · userData.size = { w, h, d } (caja del mueble) y userData.bounds =
//    { min: [x,y,z], max: [x,y,z] } con TODO lo que sobresale (alfombra,
//    morsa, mangueras, piezas apoyadas al costado...).
//  · No se crean luces: userData.lights = [{ type: 'spot'|'point'|'rect',
//    pos: [x,y,z], target?: [x,y,z], color, distance, angle, w, h }] en
//    coordenadas locales (el formato que lee proposal.js → lightsFrom).
//  · UV en metros (boxMinMax / worldUV): repeat = 1 / (metros del dibujo).
//  · Lo estático se fusiona por material (Batcher); lo repetido (tornillos,
//    gavetas, llaves, destornilladores, capacitores, rodamientos, componentes
//    de plaquetas...) va en InstancedMesh con color por instancia.
//  · PALETA: plásticos y pinturas de colores de herramientas comparten UNA
//    textura de muestras 4×4 sin filtrado; cada pieza apunta sus UV al centro
//    de su color → todas las piezas de colores salen en 1–2 draw calls.
//  · ATLAS DE RÓTULOS: carteles, etiquetas, caras de instrumentos y la
//    plaqueta impresa viven en UNA textura de 2048×1024 dibujada en canvas.
//  · Materiales propios (cobre, latón, alambre esmaltado, cartón corrugado,
//    MDF perforado, goma antifatiga, pintura epoxi, esmalte de lavarropas,
//    aletas de aluminio, inoxidable perforado...) con texturas PROCEDURALES
//    de canvas (color + normal + rugosidad), cacheados por M con WeakMap.
//    Sin imágenes externas ni red. Sin marcas reales: rótulos genéricos.
//  · Presupuesto: < 40 draw calls y < 50 k triángulos por fábrica.
//  · Las geometrías instanciadas (tornillos, llaves, gavetas, capacitores...) y
//    las texturas son compartidas por todas las fábricas (caché del módulo):
//    no llamar dispose() sobre ellas al sacar un objeto de la escena.
// =====================================================================
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldUV, boxMinMax, Batcher, rng } from './geom.js';

// ---------------------------------------------------------------------
// Utilidades generales
// ---------------------------------------------------------------------
const PI = Math.PI, TAU = PI * 2, HPI = PI / 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** rng() determinístico con atajos (range, int, pick, chance, sign). */
function rnd(seed = 1) {
  const r = rng(((num(seed, 1) | 0) * 7919 + 17) >>> 0);
  r.range = (a, b) => a + (b - a) * r();
  r.int = (a, b) => a + Math.floor(r() * (b - a + 1));
  r.pick = (arr) => arr[Math.floor(r() * arr.length) % arr.length];
  r.chance = (p) => r() < p;
  r.sign = () => (r() < 0.5 ? -1 : 1);
  return r;
}

// ---------------------------------------------------------------- colores (sRGB, como en un editor)
const _col = new THREE.Color();
function rgbOf(c) { const h = _col.set(c).getHex(); return [(h >> 16) & 255, (h >> 8) & 255, h & 255]; }
function cssRGB(r, g, b) { const f = (v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0'); return '#' + f(r) + f(g) + f(b); }
/** f < 1 oscurece; f > 1 aclara hacia blanco. */
function shadeC(c, f) {
  const A = rgbOf(c);
  if (f <= 1) return cssRGB(A[0] * f, A[1] * f, A[2] * f);
  const t = Math.min(1, f - 1);
  return cssRGB(lerp(A[0], 255, t), lerp(A[1], 255, t), lerp(A[2], 255, t));
}

// ---------------------------------------------------------------------
// Materiales de M con respaldo (si falta una clave no se rompe la escena)
// ---------------------------------------------------------------------
const FALLBACK = {
  // clave: [color, rugosidad, metalicidad, tipo]
  aluminumGrey: [0x9ea3a8, 0.38, 0.85], blackPaint: [0x1a1a1b, 0.9, 0], chrome: [0xd4d6d9, 0.12, 1],
  concreteSmooth: [0xa8a49c, 0.85, 0], darkGlass: [0x0a0c0e, 0.05, 0, 'glass85'], glass: [0xd8ece4, 0.04, 0, 'glass'],
  paintWhite: [0xd6d6d1, 0.85, 0], plasticBlack: [0x151516, 0.45, 0], plasticWhite: [0xdedcd6, 0.42, 0],
  rubberBlack: [0x161617, 0.9, 0], stainless: [0xc4c8cc, 0.3, 1], steelBlack: [0x1b1c1e, 0.5, 0.6],
  steelGrey: [0x70757a, 0.45, 0.8], steelRusty: [0x6a4a32, 0.8, 0.3], woodDark: [0x4a3020, 0.55, 0],
  woodRustic: [0x8a5a32, 0.75, 0], woodSlats: [0xa57b4f, 0.7, 0],
};
const _fallback = new Map();
/** Material compartido de M (o uno genérico de respaldo, con aviso único). */
function baseMat(M, key) {
  const m = M ? M[key] : undefined;
  if (m && m.isMaterial) return m;
  let f = _fallback.get(key);
  if (!f) {
    const s = FALLBACK[key] || [0x888888, 0.7, 0];
    const p = { color: s[0], roughness: s[1], metalness: s[2] };
    if (s[3] === 'glass') Object.assign(p, { transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
    if (s[3] === 'glass85') Object.assign(p, { transparent: true, opacity: 0.85 });
    f = new THREE.MeshStandardMaterial(p);
    f.name = 'respaldo:' + key;
    console.warn(`[props_workshop] Falta M.${key}: uso un material de respaldo.`);
    _fallback.set(key, f);
  }
  return f;
}

// ---------------------------------------------------------------------
// Canvas y texturas (cacheadas a nivel de módulo: no dependen de M)
// ---------------------------------------------------------------------
const canDraw = () => typeof document !== 'undefined' && typeof document.createElement === 'function';
function newCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(2, w | 0); c.height = Math.max(2, h | 0); return c; }
const _tex = new Map();
/** Textura cacheada por clave; sin DOM (node) devuelve null y los materiales quedan lisos. */
function texCached(key, make) {
  if (_tex.has(key)) return _tex.get(key);
  let t = null;
  if (canDraw()) {
    try { t = make(); } catch (e) { console.warn('[props_workshop] no se pudo generar la textura', key, e); t = null; }
  }
  _tex.set(key, t);
  return t;
}
/** CanvasTexture: con repetición, repeat = 1 / metros (UV en metros). */
function mkTex(canvas, { srgb = true, mu = 1, mv = mu, repeat = true, name = '' } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.name = name;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / mu, 1 / mv); }
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
/** Canvas con píxeles escritos por fill(data, w, h) (RGBA 0..255). */
function pixCanvas(w, h, fill) {
  const c = newCanvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  fill(img.data, w, h);
  ctx.putImageData(img, 0, 0);
  return c;
}
/** Canvas dibujado con la API 2D: draw(ctx, w, h). */
function drawCanvas(w, h, draw) {
  const c = newCanvas(w, h);
  draw(c.getContext('2d'), c.width, c.height);
  return c;
}

// ---------------------------------------------------------------- ruido periódico (tileable)
function hash2(x, y, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/**
 * fbm de ruido de valor PERIÓDICO w×h normalizado a [0, 1].
 * fx, fy: celdas de la octava base a lo ancho / alto (enteros; fx ≠ fy da vetas anisótropas).
 */
function fbm(w, h, fx, fy, oct, seed, gain = 0.5) {
  const out = new Float32Array(w * h);
  const ix0 = new Int32Array(w), ix1 = new Int32Array(w), tx = new Float32Array(w);
  const r = rng(seed * 7919 + 13);
  let amp = 1;
  for (let o = 0; o < oct; o++) {
    const nx = fx << o, ny = fy << o;
    if (nx > w / 2 || ny > h / 2) break;
    const s = (seed * 131 + o * 977) | 0;
    const lat = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) lat[j * nx + i] = hash2(i, j, s);
    const sx = r() * nx, sy = r() * ny;
    for (let x = 0; x < w; x++) {
      const g = (x * nx) / w + sx, i0 = Math.floor(g), t = g - i0;
      ix0[x] = i0 % nx; ix1[x] = (i0 + 1) % nx; tx[x] = t * t * t * (t * (t * 6 - 15) + 10);
    }
    const rows = new Float32Array(ny * w);
    for (let j = 0; j < ny; j++) {
      const lj = j * nx, rj = j * w;
      for (let x = 0; x < w; x++) { const a = lat[lj + ix0[x]]; rows[rj + x] = a + (lat[lj + ix1[x]] - a) * tx[x]; }
    }
    for (let y = 0; y < h; y++) {
      const g = (y * ny) / h + sy, j0 = Math.floor(g);
      let t = g - j0; t = t * t * t * (t * (t * 6 - 15) + 10);
      const r0 = (j0 % ny) * w, r1 = ((j0 + 1) % ny) * w, row = y * w;
      for (let x = 0; x < w; x++) { const a = rows[r0 + x]; out[row + x] += amp * (a + (rows[r1 + x] - a) * t); }
    }
    amp *= gain;
  }
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < out.length; i++) { const v = out[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
  const k = mx > mn ? 1 / (mx - mn) : 0;
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - mn) * k;
  return out;
}
/**
 * Normal map (espacio tangente, convención OpenGL) desde alturas en MILÍMETROS (Sobel periódico).
 * mmX, mmY = milímetros por píxel. La fila 0 del canvas es V alto (CanvasTexture usa flipY).
 */
function normalCanvas(H, w, h, mmX, mmY) {
  return pixCanvas(w, h, (d) => {
    const kx = 1 / (8 * mmX), ky = 1 / (8 * mmY);
    for (let y = 0; y < h; y++) {
      const ym = ((y - 1 + h) % h) * w, y0 = y * w, yp = ((y + 1) % h) * w;
      for (let x = 0; x < w; x++) {
        const xm = (x - 1 + w) % w, xp = (x + 1) % w;
        const tl = H[ym + xm], tc = H[ym + x], tr = H[ym + xp], bl = H[yp + xm], bc = H[yp + x], br = H[yp + xp];
        const gx = (tr + 2 * H[y0 + xp] + br - tl - 2 * H[y0 + xm] - bl) * kx;
        const gy = (bl + 2 * bc + br - tl - 2 * tc - tr) * ky;
        const inv = 127.5 / Math.sqrt(gx * gx + gy * gy + 1);
        const i = (y0 + x) * 4;
        d[i] = 128 - gx * inv; d[i + 1] = 128 + gy * inv; d[i + 2] = 128 + inv; d[i + 3] = 255;
      }
    }
  });
}
/** Mapa de rugosidad (canal G, el que lee three) desde valores 0..1. */
function roughCanvas(R, w, h) {
  return pixCanvas(w, h, (d) => {
    for (let i = 0, n = w * h; i < n; i++) { const v = clamp(R[i], 0, 1) * 255; d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = 0; d[i * 4 + 3] = 255; }
  });
}
const NO_SET = Object.freeze({ map: null, normalMap: null, roughnessMap: null });
/** Juego { map, normalMap, roughnessMap } desde buffers: C (RGBA), H (alturas mm), R (rugosidad 0..1). */
function buildSet(w, h, mu, mv, C, H, R, name) {
  const out = { map: null, normalMap: null, roughnessMap: null };
  if (C) out.map = mkTex(pixCanvas(w, h, (d) => d.set(C)), { mu, mv, name: name + ':color' });
  if (H) out.normalMap = mkTex(normalCanvas(H, w, h, (mu * 1000) / w, (mv * 1000) / h), { srgb: false, mu, mv, name: name + ':normal' });
  if (R) out.roughnessMap = mkTex(roughCanvas(R, w, h), { srgb: false, mu, mv, name: name + ':rugosidad' });
  return out;
}
const texSet = (key, make) => texCached(key, make) || NO_SET;

// ---------------------------------------------------------------- dibujo 2D
const F_SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const F_COND = '"Arial Narrow", "Roboto Condensed", "Helvetica Neue", Arial, sans-serif';
const F_BLACK = '"Arial Black", "Helvetica Neue", Helvetica, Arial, sans-serif';
const F_MONO = '"DejaVu Sans Mono", Consolas, "Courier New", monospace';
const F_HAND = '"Marker Felt", "Segoe Print", "Bradley Hand", "Comic Sans MS", "Chalkboard SE", "Comic Neue", sans-serif';
/** Elige el tamaño de fuente para que el texto entre en maxW × maxH (px). */
function fitText(ctx, text, weight, family, maxW, maxH, minPx = 6) {
  let px = Math.max(minPx, Math.floor(maxH));
  ctx.font = `${weight} ${px}px ${family}`;
  const w = ctx.measureText(text || ' ').width;
  if (w > maxW && w > 0) px = Math.max(minPx, Math.floor((px * maxW) / w));
  ctx.font = `${weight} ${px}px ${family}`;
  return px;
}
/** Rectángulo redondeado (path). */
function rrect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
/** Grano fino sobre un rectángulo del canvas (sólo RGB, respeta el alfa). */
function grain(ctx, x, y, w, h, amount = 10, seed = 1) {
  const r = rng(seed);
  const img = ctx.getImageData(x, y, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, x, y);
}
/** Código de barras genérico. */
function barcode(ctx, x, y, w, h, seed = 3) {
  const r = rng(seed);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#151515';
  let px = x + w * 0.06;
  while (px < x + w * 0.94) { const bw = 1 + Math.floor(r() * 3); if (r() < 0.62) ctx.fillRect(px, y + h * 0.08, bw, h * 0.72); px += bw + 1 + Math.floor(r() * 2); }
}
/** Texto manuscrito (fibrón / birome): leve rotación y temblor letra por letra. */
function handText(ctx, text, x, y, px, color, seed = 1, { align = 'left', rot = 0 } = {}) {
  const r = rng(seed);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.font = `700 ${px}px ${F_HAND}`;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  const total = ctx.measureText(text).width;
  let cx = align === 'center' ? -total / 2 : align === 'right' ? -total : 0;
  for (const ch of text) {
    const w = ctx.measureText(ch).width;
    ctx.save();
    ctx.translate(cx + w / 2, (r() - 0.5) * px * 0.08);
    ctx.rotate((r() - 0.5) * 0.12);
    ctx.textAlign = 'center';
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    cx += w * (0.96 + r() * 0.08);
  }
  ctx.restore();
}

// =====================================================================
// PALETA de colores de herramientas (1 textura 4×4, sin filtrado)
// =====================================================================
const PAL = {
  rojo: '#c41f1c', rojoOscuro: '#7c1314', naranja: '#e2621b', amarillo: '#f1b512',
  verde: '#2b8a3e', azul: '#1f4e9c', celeste: '#86c2e4', negro: '#1a1b1c',
  grisOscuro: '#3b3e42', gris: '#7b7f84', grisClaro: '#c5c8ca', blanco: '#efeee9',
  crema: '#e2d6b8', marron: '#7a5434', rosa: '#e49ab4', verdeGas: '#8acb8c',
};
const PAL_KEYS = Object.keys(PAL);
const PAL_IDX = Object.fromEntries(PAL_KEYS.map((k, i) => [k, i]));
function paletteTex() {
  return texCached('paleta', () => {
    const c = drawCanvas(32, 32, (ctx) => {
      PAL_KEYS.forEach((k, i) => { ctx.fillStyle = PAL[k]; ctx.fillRect((i % 4) * 8, Math.floor(i / 4) * 8, 8, 8); });
    });
    const t = mkTex(c, { repeat: false, name: 'paleta' });
    t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.anisotropy = 1;
    return t;
  });
}
/** Apunta todas las UV de la geometría al centro de la muestra de color (constante). */
function palUV(geo, name) {
  const i = PAL_IDX[name] ?? PAL_IDX.gris;
  const u = ((i % 4) + 0.5) / 4, v = 1 - (Math.floor(i / 4) + 0.5) / 4;
  const n = geo.attributes.position.count, a = new Float32Array(n * 2);
  for (let k = 0; k < n; k++) { a[k * 2] = u; a[k * 2 + 1] = v; }
  geo.setAttribute('uv', new THREE.BufferAttribute(a, 2));
  geo.setAttribute('uv1', new THREE.BufferAttribute(a.slice(), 2));
  return geo;
}

// =====================================================================
// ATLAS DE RÓTULOS (2048 × 1024): etiquetas, caras de instrumentos, plaqueta
// =====================================================================
const ATLAS_W = 2048, ATLAS_H = 1024, APAD = 6;
/** Grano sobre la celda actual (getImageData ignora la transformación: se lee de getTransform). */
function grainHere(ctx, w, h, amount = 10, seed = 1) {
  const t = typeof ctx.getTransform === 'function' ? ctx.getTransform() : { e: 0, f: 0 };
  grain(ctx, Math.round(t.e), Math.round(t.f), w, h, amount, seed);
}
// ---------------------------------------------------------------- display de 7 segmentos
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '' };
function seg7(ctx, str, x, y, cw, ch, color, off = null) {
  const t = Math.max(1.5, cw * 0.17);
  const rect = (k, cx) => {
    const h2 = ch / 2;
    switch (k) {
      case 'a': return [cx + t, y, cw - 2 * t, t];
      case 'b': return [cx + cw - t, y + t, t, h2 - 1.5 * t];
      case 'c': return [cx + cw - t, y + h2 + 0.5 * t, t, h2 - 1.5 * t];
      case 'd': return [cx + t, y + ch - t, cw - 2 * t, t];
      case 'e': return [cx, y + h2 + 0.5 * t, t, h2 - 1.5 * t];
      case 'f': return [cx, y + t, t, h2 - 1.5 * t];
      default: return [cx + t, y + h2 - t / 2, cw - 2 * t, t];
    }
  };
  let cx = x;
  for (const s of String(str)) {
    if (s === '.') { ctx.fillStyle = color; ctx.fillRect(cx - cw * 0.24, y + ch - t * 1.2, t * 1.2, t * 1.2); continue; }
    const on = SEG[s] ?? '';
    for (const k of 'abcdefg') {
      const lit = on.includes(k);
      if (!lit && !off) continue;
      ctx.fillStyle = lit ? color : off;
      const r = rect(k, cx); ctx.fillRect(r[0], r[1], r[2], r[3]);
    }
    cx += cw * 1.3;
  }
}
// ---------------------------------------------------------------- celdas
/** Etiqueta impresa en hoja (pegada con cinta transparente en las esquinas). */
function drawPrintedLabel(ctx, w, h, title, sub, small, seed) {
  ctx.fillStyle = '#f3f1e9'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1b1b1b'; ctx.fillRect(0, 0, w, h * 0.09); ctx.fillRect(0, h * 0.94, w, h * 0.06);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#121212'; fitText(ctx, title, '900', F_BLACK, w * 0.9, h * 0.32); ctx.fillText(title, w / 2, h * 0.32);
  ctx.fillStyle = '#b3171b'; fitText(ctx, sub, '800', F_COND, w * 0.86, h * 0.25); ctx.fillText(sub, w / 2, h * 0.6);
  ctx.fillStyle = '#4a4a4a'; fitText(ctx, small, '500', F_SANS, w * 0.86, h * 0.1); ctx.fillText(small, w / 2, h * 0.82);
  ctx.fillStyle = 'rgba(236,222,170,0.45)';   // cinta transparente amarillenta
  for (const [x, y, a] of [[0, 0, -0.7], [w, 0, 0.7], [0, h, 0.7], [w, h, -0.7]]) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillRect(-34, -9, 68, 18); ctx.restore();
  }
  grainHere(ctx, w, h, 9, seed);
}
/** Tira de cinta de papel (de pintor) escrita con fibrón. */
function drawTape(ctx, w, h, text, seed, red = false) {
  const r = rng(seed);
  ctx.fillStyle = '#e4d6ad'; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 60; i++) { ctx.fillStyle = `rgba(120,96,54,${0.03 + r() * 0.05})`; ctx.fillRect(r() * w, 0, 1 + r() * 2, h); }
  ctx.fillStyle = 'rgba(80,62,34,0.28)';    // extremos rasgados
  for (let y = 0; y < h; y += 3) { const d1 = 2 + r() * 6, d2 = 2 + r() * 6; ctx.fillRect(0, y, d1, 3); ctx.fillRect(w - d2, y, d2, 3); }
  ctx.font = `700 ${Math.round(h * 0.62)}px ${F_HAND}`;
  const tw = ctx.measureText(text).width;
  const px = Math.max(8, Math.floor(h * 0.62 * Math.min(1, (w * 0.88) / Math.max(1, tw))));
  handText(ctx, text, w / 2, h * 0.54, px, red ? '#a3161a' : '#151515', seed, { align: 'center', rot: (r() - 0.5) * 0.05 });
  grainHere(ctx, w, h, 8, seed);
}
/** Faja impresa de garrafa de refrigerante (rodea medio cilindro). */
function drawGasBand(ctx, w, h, name, bg, seed) {
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.94)'; ctx.fillRect(0, h * 0.1, w, h * 0.5);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = shadeC(bg, 0.42); fitText(ctx, name, '900', F_BLACK, w * 0.6, h * 0.36); ctx.fillText(name, w * 0.4, h * 0.35);
  ctx.fillStyle = '#1b1b1b'; fitText(ctx, 'GAS REFRIGERANTE', '800', F_COND, w * 0.6, h * 0.1); ctx.fillText('GAS REFRIGERANTE', w * 0.4, h * 0.68);
  fitText(ctx, 'NO RELLENABLE · CONTENIDO NETO 11,3 kg', '600', F_COND, w * 0.8, h * 0.075); ctx.fillText('NO RELLENABLE · CONTENIDO NETO 11,3 kg', w * 0.5, h * 0.8);
  // pictograma de gas a presión (rombo rojo)
  ctx.save(); ctx.translate(w * 0.83, h * 0.35); ctx.rotate(PI / 4);
  const s = h * 0.24;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(-s / 2, -s / 2, s, s);
  ctx.strokeStyle = '#d0141a'; ctx.lineWidth = h * 0.03; ctx.strokeRect(-s / 2, -s / 2, s, s);
  ctx.rotate(-PI / 4); ctx.fillStyle = '#1b1b1b'; rrect(ctx, -s * 0.12, -s * 0.28, s * 0.24, s * 0.56, s * 0.1); ctx.fill();
  ctx.restore();
  barcode(ctx, w * 0.06, h * 0.86, w * 0.22, h * 0.12, seed);
  grainHere(ctx, w, h, 6, seed);
}
/** Panel de comandos del lavarropas (0,60 × 0,12 m); el cajón de jabón tapa el tramo izquierdo. */
function drawWasherPanel(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#e9ebec'); g.addColorStop(0.5, '#d6d9db'); g.addColorStop(1, '#c4c7c9');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillRect(0, 1, w, 2);
  const kx = w * (0.335 / 0.6), ky = h * 0.5, kr = h * 0.36;   // perilla (x = +0,035 m; el cajón tapa hasta −0,085 m)
  const progs = ['ALGODÓN', 'SINTÉTICO', 'MIXTO', 'DELICADO', 'LANA', 'RÁPIDO 15\'', 'ENJUAGUE', 'CENTRIF.', 'ECO 40°', 'BEBÉ'];
  ctx.textBaseline = 'middle';
  progs.forEach((p, i) => {
    const a = -PI * 1.18 + (i / (progs.length - 1)) * PI * 1.36;   // arco superior
    const cx = kx + Math.cos(a) * kr * 1.06, cy = ky + Math.sin(a) * kr * 0.98;
    ctx.fillStyle = '#3c4043';
    ctx.fillRect(kx + Math.cos(a) * kr * 0.95 - 1, ky + Math.sin(a) * kr * 0.8 - 1, 2, 2);
    ctx.font = `600 ${Math.round(h * 0.08)}px ${F_COND}`;
    ctx.textAlign = Math.cos(a) < -0.2 ? 'right' : Math.cos(a) > 0.2 ? 'left' : 'center';
    ctx.fillText(p, cx + Math.cos(a) * 4, cy);
  });
  ctx.fillStyle = '#e8f0f4'; ctx.beginPath(); ctx.arc(kx, ky, kr * 0.62, 0, TAU); ctx.fill();
  // display apagado + botonera
  const dx = w * (0.44 / 0.6), dw = w * (0.13 / 0.6);
  ctx.fillStyle = '#1d2326'; rrect(ctx, dx, h * 0.2, dw, h * 0.36, 4); ctx.fill();
  seg7(ctx, '-:--', dx + dw * 0.18, h * 0.27, dw * 0.13, h * 0.22, '#2a3236');
  const labels = ['TEMP', 'RPM', 'EXTRA', '▶ ❚❚'];
  labels.forEach((t, i) => {
    const bx = dx + i * (dw / 4) + 2, by = h * 0.66;
    ctx.fillStyle = '#b7babd'; rrect(ctx, bx, by, dw / 4 - 4, h * 0.2, 4); ctx.fill();
    ctx.fillStyle = '#2e3134'; ctx.textAlign = 'center';
    ctx.font = `700 ${Math.round(h * 0.075)}px ${F_COND}`; ctx.fillText(t, bx + (dw / 4 - 4) / 2, by + h * 0.1);
  });
  ctx.fillStyle = '#5d6165'; ctx.textAlign = 'left'; ctx.font = `600 ${Math.round(h * 0.09)}px ${F_SANS}`;
  ctx.fillText('8 kg · 1200 rpm', w * (0.21 / 0.6) + 6, h * 0.86);
  grainHere(ctx, w, h, 4, 41);
}
/** Cara del multímetro (dentro de la funda amarilla). */
function drawMultimeter(ctx, w, h) {
  ctx.fillStyle = '#2a2c2f'; ctx.fillRect(0, 0, w, h);
  const lx = w * 0.1, ly = h * 0.05, lw = w * 0.8, lh = h * 0.2;
  ctx.fillStyle = '#16181a'; rrect(ctx, lx - 4, ly - 4, lw + 8, lh + 8, 8); ctx.fill();
  const g = ctx.createLinearGradient(0, ly, 0, ly + lh); g.addColorStop(0, '#aab7a4'); g.addColorStop(1, '#93a08e');
  ctx.fillStyle = g; rrect(ctx, lx, ly, lw, lh, 5); ctx.fill();
  seg7(ctx, '220.4', lx + lw * 0.1, ly + lh * 0.22, lw * 0.13, lh * 0.56, '#1c211c', 'rgba(30,40,30,0.07)');
  ctx.fillStyle = '#1c211c'; ctx.font = `700 ${Math.round(lh * 0.16)}px ${F_SANS}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('AC', lx + 6, ly + lh * 0.16); ctx.fillText('V', lx + lw * 0.86, ly + lh * 0.75);
  const cx = w / 2, cy = h * 0.56, R = w * 0.36;   // selector
  ctx.strokeStyle = '#d9d9d9'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R * 0.82, 0, TAU); ctx.stroke();
  const L = ['OFF', 'V~', 'V⎓', 'mV', 'Ω', '·)))', '→|', 'µA', 'mA', 'A', 'Hz', '°C'];
  ctx.font = `700 ${Math.round(w * 0.065)}px ${F_SANS}`; ctx.textAlign = 'center';
  L.forEach((t, i) => {
    const a = -HPI + (i / L.length) * TAU;
    ctx.fillStyle = i === 0 ? '#ffffff' : i < 6 ? '#ffd400' : '#ff5a4a';
    ctx.fillText(t, cx + Math.cos(a) * R * 1.12, cy + Math.sin(a) * R * 1.12);
  });
  ctx.fillStyle = '#ffd400'; ctx.font = `800 ${Math.round(w * 0.06)}px ${F_COND}`; ctx.fillText('MULTÍMETRO DIGITAL', cx, h * 0.31);
  [['10A', '#d42a20'], ['COM', '#111111'], ['VΩmA', '#d42a20']].forEach(([t, c], i) => {   // bornes
    const jx = w * (0.2 + i * 0.3), jy = h * 0.88;
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(jx, jy, w * 0.075, 0, TAU); ctx.fill();
    ctx.fillStyle = '#050505'; ctx.beginPath(); ctx.arc(jx, jy, w * 0.035, 0, TAU); ctx.fill();
    ctx.fillStyle = '#dcdcdc'; ctx.font = `700 ${Math.round(w * 0.05)}px ${F_SANS}`; ctx.fillText(t, jx, jy - w * 0.12);
  });
}
/** Esfera de manómetro de refrigeración (baja = azul, alta = rojo). */
function drawGauge(ctx, w, h, high) {
  const cx = w / 2, cy = h / 2, R = w * 0.49;
  ctx.fillStyle = '#202224'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = high ? '#c8211f' : '#1f57b3'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
  ctx.fillStyle = '#f6f6f2'; ctx.beginPath(); ctx.arc(cx, cy, R * 0.9, 0, TAU); ctx.fill();
  const a0 = PI * 0.75, a1 = PI * 2.25, max = high ? 800 : 350, step = high ? 100 : 50;
  const arc = (r0, col, lw) => { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(cx, cy, r0, a0, a1); ctx.stroke(); };
  arc(R * 0.56, '#2e9d4a', R * 0.05); arc(R * 0.49, '#d8578a', R * 0.05); arc(R * 0.42, '#3f8fd0', R * 0.05);  // escalas de temperatura
  ctx.strokeStyle = '#151515'; ctx.fillStyle = '#151515';
  for (let v = 0; v <= max; v += step / 5) {
    const a = a0 + (v / max) * (a1 - a0), major = v % step === 0;
    ctx.lineWidth = major ? 2.2 : 1;
    const r0 = R * (major ? 0.68 : 0.74);
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * R * 0.84, cy + Math.sin(a) * R * 0.84); ctx.stroke();
    if (major) {
      ctx.font = `700 ${Math.round(R * 0.11)}px ${F_SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(v), cx + Math.cos(a) * R * 0.6, cy + Math.sin(a) * R * 0.6);
    }
  }
  ctx.font = `800 ${Math.round(R * 0.13)}px ${F_COND}`; ctx.fillStyle = high ? '#b01c1a' : '#1d4f9e';
  ctx.fillText(high ? 'ALTA' : 'BAJA', cx, cy + R * 0.3);
  ctx.font = `600 ${Math.round(R * 0.09)}px ${F_SANS}`; ctx.fillStyle = '#333'; ctx.fillText('psi · bar', cx, cy + R * 0.46);
  ctx.font = `600 ${Math.round(R * 0.075)}px ${F_SANS}`;
  ctx.fillStyle = '#2e9d4a'; ctx.fillText('R-22', cx - R * 0.28, cy - R * 0.12);
  ctx.fillStyle = '#d8578a'; ctx.fillText('R-410A', cx, cy - R * 0.22);
  ctx.fillStyle = '#3f8fd0'; ctx.fillText('R-134a', cx + R * 0.28, cy - R * 0.12);
  const av = a0 + (high ? 0.04 : 0.02) * (a1 - a0);   // aguja casi en cero (equipo sin carga)
  ctx.strokeStyle = '#111'; ctx.lineWidth = R * 0.035; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx - Math.cos(av) * R * 0.12, cy - Math.sin(av) * R * 0.12); ctx.lineTo(cx + Math.cos(av) * R * 0.8, cy + Math.sin(av) * R * 0.8); ctx.stroke();
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(cx, cy, R * 0.07, 0, TAU); ctx.fill();
}
function drawVacPumpLabel(ctx, w, h) {
  ctx.fillStyle = '#17191b'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#f1b512'; ctx.fillRect(0, 0, w, h * 0.08); ctx.fillRect(0, h * 0.92, w, h * 0.08);
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff'; fitText(ctx, 'BOMBA DE VACÍO', '900', F_BLACK, w * 0.72, h * 0.26); ctx.fillText('BOMBA DE VACÍO', w * 0.05, h * 0.3);
  ctx.fillStyle = '#f1b512'; fitText(ctx, 'DOBLE ETAPA · 5 CFM · 1/3 HP', '700', F_COND, w * 0.72, h * 0.15); ctx.fillText('DOBLE ETAPA · 5 CFM · 1/3 HP', w * 0.05, h * 0.56);
  ctx.fillStyle = '#c9c9c9'; fitText(ctx, '220 V ~ 50 Hz · ACEITE 350 ml', '500', F_SANS, w * 0.72, h * 0.1); ctx.fillText('220 V ~ 50 Hz · ACEITE 350 ml', w * 0.05, h * 0.76);
  ctx.save(); ctx.translate(w * 0.87, h * 0.5);   // triángulo de advertencia
  ctx.fillStyle = '#f1b512'; ctx.beginPath(); ctx.moveTo(0, -h * 0.3); ctx.lineTo(h * 0.3, h * 0.24); ctx.lineTo(-h * 0.3, h * 0.24); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#111'; ctx.font = `900 ${Math.round(h * 0.34)}px ${F_SANS}`; ctx.textAlign = 'center'; ctx.fillText('!', 0, h * 0.04);
  ctx.restore();
}
function drawDataPlate(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#d9dcde'); g.addColorStop(1, '#bfc3c6');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#7c8084'; ctx.lineWidth = 2; ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.fillStyle = '#16181a'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const lines = [['UNIDAD EXTERIOR — SPLIT FRÍO/CALOR', '800'], ['Capacidad: 3200 frig/h · 3500 W', '500'], ['Alimentación: 220-240 V ~ 50 Hz · 1 F', '500'],
    ['Refrigerante: R-410A · carga 0,95 kg', '500'], ['Presión máx.: 4,15 MPa / 1,5 MPa', '500'], ['N° serie: 2304-118-07', '500']];
  lines.forEach(([t, wt], i) => { fitText(ctx, t, wt, F_COND, w * 0.88, h * 0.1); ctx.fillText(t, w * 0.06, h * (0.12 + i * 0.12)); });
  barcode(ctx, w * 0.06, h * 0.82, w * 0.5, h * 0.12, 77);
  grainHere(ctx, w, h, 5, 78);
}
function drawWarn(ctx, w, h) {
  ctx.fillStyle = '#f2c200'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.moveTo(w / 2, h * 0.08); ctx.lineTo(w * 0.92, h * 0.78); ctx.lineTo(w * 0.08, h * 0.78); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f2c200'; ctx.beginPath(); ctx.moveTo(w / 2, h * 0.2); ctx.lineTo(w * 0.8, h * 0.72); ctx.lineTo(w * 0.2, h * 0.72); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#111'; ctx.beginPath();   // rayo
  ctx.moveTo(w * 0.53, h * 0.3); ctx.lineTo(w * 0.43, h * 0.52); ctx.lineTo(w * 0.51, h * 0.52); ctx.lineTo(w * 0.46, h * 0.68); ctx.lineTo(w * 0.59, h * 0.45); ctx.lineTo(w * 0.51, h * 0.45); ctx.closePath(); ctx.fill();
  ctx.font = `900 ${Math.round(h * 0.13)}px ${F_COND}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('ALTA TENSIÓN', w / 2, h * 0.89);
}
/** Plaqueta impresa (pistas, pads y serigrafía); los componentes son geometría aparte. */
function drawPCB(ctx, w, h) {
  const r = rng(91);
  ctx.fillStyle = '#1d5a35'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#2d7848'; ctx.lineCap = 'round';
  for (let i = 0; i < 70; i++) {   // pistas en ángulos rectos y a 45°
    ctx.lineWidth = r() < 0.2 ? 6 : 2.5;
    let x = r() * w, y = r() * h;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 3; k++) {
      const d = 20 + r() * 80, a = Math.floor(r() * 8) * (PI / 4);
      x = clamp(x + Math.cos(a) * d, 4, w - 4); y = clamp(y + Math.sin(a) * d, 4, h - 4); ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = '#d3d2c6'; ctx.beginPath(); ctx.arc(x, y, 3.2, 0, TAU); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(240,240,232,0.85)'; ctx.fillStyle = 'rgba(240,240,232,0.9)'; ctx.lineWidth = 1.5;
  ctx.font = `600 ${Math.round(h * 0.045)}px ${F_SANS}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  for (let i = 0; i < 18; i++) {
    const x = r() * (w - 60) + 10, y = r() * (h - 40) + 10, bw = 16 + r() * 40, bh = 10 + r() * 26;
    if (r() < 0.4) { ctx.beginPath(); ctx.arc(x + bw / 2, y + bh / 2, Math.min(bw, bh) / 2, 0, TAU); ctx.stroke(); } else ctx.strokeRect(x, y, bw, bh);
    ctx.fillText((r() < 0.5 ? 'C' : r() < 0.5 ? 'R' : 'U') + (1 + Math.floor(r() * 40)), x, y - 6);
  }
  ctx.font = `700 ${Math.round(h * 0.06)}px ${F_SANS}`; ctx.fillText('PCB-LAV 3.2  94V-0', w * 0.04, h * 0.93);
  ctx.fillStyle = '#c9c8bb';
  for (const [x, y] of [[8, 8], [w - 8, 8], [8, h - 8], [w - 8, h - 8]]) { ctx.beginPath(); ctx.arc(x, y, 6, 0, TAU); ctx.fill(); }
  ctx.fillStyle = '#0b0b0b';
  for (const [x, y] of [[8, 8], [w - 8, 8], [8, h - 8], [w - 8, h - 8]]) { ctx.beginPath(); ctx.arc(x, y, 3, 0, TAU); ctx.fill(); }
}
/** Orden de trabajo pegada al lavarropas. */
function drawWorkOrder(ctx, w, h) {
  ctx.fillStyle = '#f6f4ec'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1b1b1b'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  fitText(ctx, 'ORDEN DE TRABAJO', '900', F_COND, w * 0.58, h * 0.07); ctx.fillText('ORDEN DE TRABAJO', w * 0.05, h * 0.07);
  ctx.fillStyle = '#c0161b'; ctx.textAlign = 'right'; fitText(ctx, 'N° 0318', '800', F_MONO, w * 0.28, h * 0.055); ctx.fillText('N° 0318', w * 0.95, h * 0.07);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1b1b1b'; ctx.fillRect(w * 0.05, h * 0.115, w * 0.9, 2);
  const rows = [['Equipo:', 'Lavarropas c/frontal 8 kg'], ['Falla:', 'no centrifuga, ruido'], ['', 'golpea al girar'], ['Trabajo:', 'rodamientos + retén'], ['', '+ correa + amortig.'], ['Presup.:', 'aprobado'], ['Retira:', 'viernes 18 hs']];
  rows.forEach(([k, v], i) => {
    const y = h * (0.2 + i * 0.105);
    ctx.fillStyle = '#9aa3ad'; ctx.fillRect(w * 0.05, y + h * 0.035, w * 0.9, 1);
    ctx.fillStyle = '#333'; ctx.font = `700 ${Math.round(h * 0.04)}px ${F_SANS}`; ctx.fillText(k, w * 0.05, y);
    ctx.font = `700 ${Math.round(h * 0.055)}px ${F_HAND}`;
    const px = Math.round(h * 0.055 * Math.min(1, (w * 0.64) / Math.max(1, ctx.measureText(v).width)));
    handText(ctx, v, w * 0.3, y - 1, px, '#1f3c8c', 300 + i, { rot: -0.01 });
  });
  ctx.strokeStyle = 'rgba(120,80,40,0.25)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(w * 0.78, h * 0.86, h * 0.07, 0.4, 5.6); ctx.stroke();  // aro de café
  grainHere(ctx, w, h, 8, 92);
}
/** Tarjetita de portaetiqueta de cajón. */
function drawDrawerTag(ctx, w, h, text) {
  ctx.fillStyle = '#f4f3ee'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#151515'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  fitText(ctx, text, '800', F_COND, w * 0.86, h * 0.62); ctx.fillText(text, w / 2, h * 0.54);
}
/** Funda de capacitor de marcha (la textura rodea todo el cilindro: el texto se repite). */
function drawCapSleeve(ctx, w, h) {
  ctx.fillStyle = '#d6d8d6'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#7d8286'; ctx.fillRect(0, 0, w, h * 0.06); ctx.fillRect(0, h * 0.94, w, h * 0.06);
  ctx.fillStyle = '#1a1a1a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const cx of [w * 0.25, w * 0.75]) {
    fitText(ctx, 'CAPACITOR', '900', F_COND, w * 0.42, h * 0.18); ctx.fillText('CAPACITOR', cx, h * 0.2);
    fitText(ctx, '35+5 µF ±5%', '800', F_SANS, w * 0.42, h * 0.16); ctx.fillText('35+5 µF ±5%', cx, h * 0.42);
    fitText(ctx, '450 VAC 50/60 Hz', '600', F_SANS, w * 0.42, h * 0.12); ctx.fillText('450 VAC 50/60 Hz', cx, h * 0.62);
    fitText(ctx, '−25/+70 °C · 10.000 h', '500', F_SANS, w * 0.42, h * 0.1); ctx.fillText('−25/+70 °C · 10.000 h', cx, h * 0.8);
  }
}
function drawCompLabel(ctx, w, h) {
  ctx.fillStyle = '#111214'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#e8e8e8'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  fitText(ctx, 'COMPRESOR ROTATIVO', '900', F_COND, w * 0.85, h * 0.22); ctx.fillText('COMPRESOR ROTATIVO', w * 0.06, h * 0.22);
  fitText(ctx, 'R-410A · 220-240 V ~ 50 Hz', '600', F_SANS, w * 0.85, h * 0.14); ctx.fillText('R-410A · 220-240 V ~ 50 Hz', w * 0.06, h * 0.5);
  fitText(ctx, 'LRA 38 A · RLA 6,1 A · 1 F', '500', F_SANS, w * 0.85, h * 0.12); ctx.fillText('LRA 38 A · RLA 6,1 A · 1 F', w * 0.06, h * 0.72);
  ctx.fillStyle = '#f2c200'; ctx.fillRect(0, h * 0.9, w, h * 0.1);
}
function drawTapeCase(ctx, w, h) {
  ctx.fillStyle = '#f1b512'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#151515'; ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.36, 0, TAU); ctx.fill();
  ctx.fillStyle = '#f1b512'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  fitText(ctx, '5 m', '900', F_BLACK, w * 0.5, h * 0.26); ctx.fillText('5 m', w / 2, h * 0.46);
  ctx.fillStyle = '#e8e8e8'; fitText(ctx, '19 mm', '700', F_COND, w * 0.4, h * 0.12); ctx.fillText('19 mm', w / 2, h * 0.66);
}
function drawSolderPanel(ctx, w, h) {
  ctx.fillStyle = '#263039'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#05070a'; rrect(ctx, w * 0.2, h * 0.1, w * 0.6, h * 0.3, 5); ctx.fill();
  ctx.fillStyle = '#cfd6dc'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(h * 0.08)}px ${F_SANS}`; ctx.fillText('°C', w * 0.87, h * 0.25);
  fitText(ctx, 'ESTACIÓN DE SOLDADO 60 W', '700', F_COND, w * 0.9, h * 0.07); ctx.fillText('ESTACIÓN DE SOLDADO 60 W', w / 2, h * 0.47);
  const cx = w * 0.5, cy = h * 0.76, R = h * 0.17;
  ctx.font = `600 ${Math.round(h * 0.065)}px ${F_SANS}`;
  [200, 250, 300, 350, 400, 450].forEach((v, i) => {
    const a = PI * 0.8 + (i / 5) * PI * 1.4;
    ctx.fillText(String(v), cx + Math.cos(a) * R * 1.6, cy + Math.sin(a) * R * 1.12);
  });
  ctx.fillText('I / O', w * 0.12, h * 0.8);
}
function drawSolderDigits(ctx, w, h) {
  ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, w, h);
  seg7(ctx, '350', w * 0.12, h * 0.16, w * 0.17, h * 0.68, '#ff3b2a', 'rgba(60,10,8,0.6)');
}
function drawAcDisplay(ctx, w, h) {
  ctx.fillStyle = '#14191c'; ctx.fillRect(0, 0, w, h);
  seg7(ctx, '--', w * 0.4, h * 0.2, w * 0.08, h * 0.6, '#222a2e');
  ctx.strokeStyle = '#273035'; ctx.lineWidth = 2;
  ctx.beginPath(); for (let i = 0; i < 3; i++) { const a = (i / 3) * PI; ctx.moveTo(w * 0.15 + Math.cos(a) * 8, h / 2 + Math.sin(a) * 8); ctx.lineTo(w * 0.15 - Math.cos(a) * 8, h / 2 - Math.sin(a) * 8); } ctx.stroke();
  ctx.beginPath(); ctx.arc(w * 0.82, h / 2, 7, 0, TAU); ctx.stroke();
}
function drawOilLabel(ctx, w, h) {
  ctx.fillStyle = '#f4f4f0'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1f4e9c'; ctx.fillRect(0, 0, w, h * 0.22); ctx.fillRect(0, h * 0.86, w, h * 0.14);
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  fitText(ctx, 'ACEITE', '900', F_BLACK, w * 0.8, h * 0.18); ctx.fillText('ACEITE', w / 2, h * 0.11);
  ctx.fillStyle = '#1b1b1b'; fitText(ctx, 'PARA BOMBA DE VACÍO', '800', F_COND, w * 0.86, h * 0.16); ctx.fillText('PARA BOMBA DE VACÍO', w / 2, h * 0.38);
  fitText(ctx, 'ISO VG 68 · 1 L', '700', F_SANS, w * 0.6, h * 0.14); ctx.fillText('ISO VG 68 · 1 L', w / 2, h * 0.62);
}
function drawSprayLabel(ctx, w, h) {
  ctx.fillStyle = '#1f4e9c'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#f1b512'; ctx.fillRect(0, h * 0.35, w, h * 0.3);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff'; fitText(ctx, 'LUBRICANTE', '900', F_BLACK, w * 0.45, h * 0.18); ctx.fillText('LUBRICANTE', w * 0.25, h * 0.2);
  ctx.fillStyle = '#1b1b1b'; fitText(ctx, 'MULTIUSO', '900', F_COND, w * 0.45, h * 0.2); ctx.fillText('MULTIUSO', w * 0.25, h * 0.5);
  ctx.fillStyle = '#ffffff'; fitText(ctx, '400 ml', '700', F_SANS, w * 0.3, h * 0.13); ctx.fillText('400 ml', w * 0.25, h * 0.8);
  ctx.fillStyle = '#ffffff'; fitText(ctx, 'AFLOJA · PROTEGE', '600', F_COND, w * 0.42, h * 0.12); ctx.fillText('AFLOJA · PROTEGE', w * 0.75, h * 0.2);
}
function drawMappLabel(ctx, w, h) {
  ctx.fillStyle = '#f1b512'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#151515'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  fitText(ctx, 'GAS PARA', '900', F_COND, w * 0.44, h * 0.2); ctx.fillText('GAS PARA', w * 0.25, h * 0.16);
  fitText(ctx, 'SOPLETE', '900', F_COND, w * 0.44, h * 0.24); ctx.fillText('SOPLETE', w * 0.25, h * 0.38);
  fitText(ctx, 'ALTA TEMP. · 400 g', '600', F_SANS, w * 0.44, h * 0.1); ctx.fillText('ALTA TEMP. · 400 g', w * 0.25, h * 0.56);
  ctx.save(); ctx.translate(w * 0.25, h * 0.78); ctx.rotate(PI / 4);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(-h * 0.09, -h * 0.09, h * 0.18, h * 0.18);
  ctx.strokeStyle = '#d0141a'; ctx.lineWidth = 3; ctx.strokeRect(-h * 0.09, -h * 0.09, h * 0.18, h * 0.18);
  ctx.restore();
  ctx.fillStyle = '#d0141a'; ctx.beginPath(); ctx.ellipse(w * 0.25, h * 0.78, h * 0.035, h * 0.06, 0, 0, TAU); ctx.fill();
}
function drawCoilTag(ctx, w, h) {
  ctx.fillStyle = '#f6f6f2'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#b5561e'; ctx.fillRect(0, 0, w, h * 0.12);
  ctx.fillStyle = '#151515'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  fitText(ctx, 'CAÑO DE COBRE', '900', F_COND, w * 0.9, h * 0.26); ctx.fillText('CAÑO DE COBRE', w / 2, h * 0.36);
  fitText(ctx, 'Ø 1/4" · 15 m · RECOCIDO', '600', F_SANS, w * 0.9, h * 0.16); ctx.fillText('Ø 1/4" · 15 m · RECOCIDO', w / 2, h * 0.66);
}
function drawClampMeter(ctx, w, h) {
  ctx.fillStyle = '#2a2c2f'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#9fae9a'; rrect(ctx, w * 0.12, h * 0.06, w * 0.76, h * 0.22, 5); ctx.fill();
  seg7(ctx, '4.82', w * 0.2, h * 0.1, w * 0.12, h * 0.14, '#1c211c');
  ctx.fillStyle = '#1c211c'; ctx.font = `700 ${Math.round(h * 0.05)}px ${F_SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('A', w * 0.8, h * 0.24);
  const cx = w / 2, cy = h * 0.58, R = w * 0.3;
  ['OFF', 'A~', 'V~', 'V⎓', 'Ω', '·)))'].forEach((t, i) => {
    const a = -PI * 0.9 + (i / 5) * PI * 0.8;
    ctx.fillStyle = i ? '#f1b512' : '#ffffff'; ctx.font = `700 ${Math.round(w * 0.09)}px ${F_SANS}`;
    ctx.fillText(t, cx + Math.cos(a) * R * 1.3, cy + Math.sin(a) * R * 1.3 + R * 0.5);
  });
  ctx.fillStyle = '#f1b512'; ctx.font = `800 ${Math.round(w * 0.08)}px ${F_COND}`; ctx.fillText('PINZA AMPEROMÉTRICA', cx, h * 0.92);
}

// Tabla de celdas: [clave, ancho, alto, dibujo]
const ATLAS_DEF = [
  ['cajaRepuestos', 384, 192, (c, w, h) => drawPrintedLabel(c, w, h, 'REPUESTOS', 'LAVARROPAS', 'Bombas · correas · rodamientos · retenes', 21)],
  ['cajaCapacitores', 384, 96, (c, w, h) => drawTape(c, w, h, 'CAPACITORES', 22)],
  ['cajaCobre', 384, 96, (c, w, h) => drawTape(c, w, h, 'CAÑO COBRE 1/4"', 23)],
  ['cajaRodamientos', 384, 96, (c, w, h) => drawTape(c, w, h, 'RODAMIENTOS', 24)],
  ['cajaBombas', 384, 96, (c, w, h) => drawTape(c, w, h, 'BOMBAS DESAGOTE', 25)],
  ['cajaPlaquetas', 384, 96, (c, w, h) => drawTape(c, w, h, 'PLAQUETAS', 26)],
  ['notaAire', 384, 80, (c, w, h) => drawTape(c, w, h, 'NO ENFRÍA · REV. CAPACITOR', 27, true)],
  ['gasR22', 384, 150, (c, w, h) => drawGasBand(c, w, h, 'R-22', PAL.verdeGas, 31)],
  ['gasR410', 384, 150, (c, w, h) => drawGasBand(c, w, h, 'R-410A', PAL.rosa, 32)],
  ['gasR134', 384, 150, (c, w, h) => drawGasBand(c, w, h, 'R-134a', PAL.celeste, 33)],
  ['panelLavarropas', 512, 104, drawWasherPanel],
  ['tester', 192, 384, drawMultimeter],
  ['manoBaja', 192, 192, (c, w, h) => drawGauge(c, w, h, false)],
  ['manoAlta', 192, 192, (c, w, h) => drawGauge(c, w, h, true)],
  ['bombaVacio', 256, 112, drawVacPumpLabel],
  ['placaDatos', 256, 160, drawDataPlate],
  ['peligro', 112, 100, drawWarn],
  ['pcb', 384, 256, drawPCB],
  ['orden', 256, 320, drawWorkOrder],
  ['cajonTornillos', 160, 44, (c, w, h) => drawDrawerTag(c, w, h, 'TORNILLOS')],
  ['cajonTerminales', 160, 44, (c, w, h) => drawDrawerTag(c, w, h, 'TERMINALES')],
  ['cajonCarbones', 160, 44, (c, w, h) => drawDrawerTag(c, w, h, 'CARBONES')],
  ['capacitor', 256, 112, drawCapSleeve],
  ['compresor', 256, 112, drawCompLabel],
  ['cinta', 112, 112, drawTapeCase],
  ['soldador', 192, 128, drawSolderPanel],
  ['soldadorDisplay', 128, 48, drawSolderDigits],
  ['displayAire', 160, 40, drawAcDisplay],
  ['aceite', 192, 128, drawOilLabel],
  ['spray', 192, 128, drawSprayLabel],
  ['mapp', 192, 128, drawMappLabel],
  ['rolloCobre', 160, 80, drawCoilTag],
  ['pinzaAmp', 128, 192, drawClampMeter],
];
/** Empaquetado por estantes (se calcula una vez al cargar el módulo; es pura aritmética). */
const ATLAS = (() => {
  const list = ATLAS_DEF.map(([key, w, h, draw]) => ({ key, w, h, draw, x: 0, y: 0 }))
    .sort((a, b) => b.h - a.h || b.w - a.w);
  const cells = {};
  let x = 0, y = 0, rowH = 0;
  for (const c of list) {
    const W = c.w + 2 * APAD, H = c.h + 2 * APAD;
    if (x + W > ATLAS_W) { x = 0; y += rowH; rowH = 0; }
    c.x = x + APAD; c.y = y + APAD;
    x += W; rowH = Math.max(rowH, H);
    cells[c.key] = c;
  }
  const used = y + rowH;
  if (used > ATLAS_H) console.warn(`[props_workshop] el atlas de rótulos desborda (${used} px > ${ATLAS_H})`);
  return { list, cells, used };
})();
/** Dibuja todas las celdas y estira sus bordes sobre el margen (evita sangrado con mipmaps). */
function drawAtlas(ctx, W, H) {
  ctx.fillStyle = '#7f7f7f'; ctx.fillRect(0, 0, W, H);
  for (const c of ATLAS.list) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.beginPath(); ctx.rect(0, 0, c.w, c.h); ctx.clip();
    try { c.draw(ctx, c.w, c.h); } catch (e) { console.warn('[props_workshop] celda del atlas', c.key, e); }
    ctx.restore();
  }
  const cv = ctx.canvas;
  if (!cv) return;
  ctx.imageSmoothingEnabled = false;
  for (const c of ATLAS.list) {
    ctx.drawImage(cv, c.x, c.y, 1, c.h, c.x - APAD, c.y, APAD, c.h);
    ctx.drawImage(cv, c.x + c.w - 1, c.y, 1, c.h, c.x + c.w, c.y, APAD, c.h);
    ctx.drawImage(cv, c.x - APAD, c.y, c.w + 2 * APAD, 1, c.x - APAD, c.y - APAD, c.w + 2 * APAD, APAD);
    ctx.drawImage(cv, c.x - APAD, c.y + c.h - 1, c.w + 2 * APAD, 1, c.x - APAD, c.y + c.h, c.w + 2 * APAD, APAD);
  }
}
function makeAtlasTexture(M) {
  if (!canDraw()) return null;
  try {
    if (M && typeof M.textCanvasTexture === 'function') {
      const t = M.textCanvasTexture(drawAtlas, ATLAS_W, ATLAS_H);
      t.name = 'taller:atlas';
      return t;
    }
    return mkTex(drawCanvas(ATLAS_W, ATLAS_H, drawAtlas), { repeat: false, name: 'taller:atlas' });
  } catch (e) { console.warn('[props_workshop] atlas', e); return null; }
}
/**
 * Lleva las UV (0..1) de la geometría a una celda del atlas (opcionalmente a un sub-rectángulo
 * [u0, v0, u1, v1] de la celda, con v = 1 arriba).
 */
function atlasUV(geo, key, sub = null) {
  const c = ATLAS.cells[key];
  if (!c) throw new Error('atlasUV: celda inexistente ' + key);
  const uv = geo.attributes.uv;
  const [su0, sv0, su1, sv1] = sub || [0, 0, 1, 1];
  const a = new Float32Array(uv.count * 2);
  for (let i = 0; i < uv.count; i++) {
    const u = lerp(su0, su1, uv.getX(i)), v = lerp(sv0, sv1, uv.getY(i));
    a[i * 2] = (c.x + 0.5 + u * (c.w - 1)) / ATLAS_W;
    a[i * 2 + 1] = 1 - (c.y + 0.5 + (1 - v) * (c.h - 1)) / ATLAS_H;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(a, 2));
  geo.setAttribute('uv1', new THREE.BufferAttribute(a.slice(), 2));
  return geo;
}

// =====================================================================
// TEXTURAS PROCEDURALES de los materiales propios (una sola vez, perezosas)
// =====================================================================
/** Cobre / latón: manchas de oxidación y rayado fino (mapas compartidos). */
function metalSet() {
  return texSet('metal:cobre', () => {
    const S = 256, N = S * S, C = new Uint8ClampedArray(N * 4), R = new Float32Array(N);
    const A = fbm(S, S, 3, 24, 4, 11, 0.55), B = fbm(S, S, 5, 5, 4, 12, 0.5), Wn = fbm(S, S, 32, 32, 2, 13);
    for (let i = 0; i < N; i++) {
      const tarn = sstep(0.62, 0.92, B[i]) * 0.6;
      const v = 1 - tarn * 0.2 - (A[i] - 0.5) * 0.06;
      C[i * 4] = 255 * v; C[i * 4 + 1] = 255 * v * (1 - tarn * 0.12); C[i * 4 + 2] = 255 * v * (1 - tarn * 0.2); C[i * 4 + 3] = 255;
      R[i] = 0.2 + A[i] * 0.12 + tarn * 0.22 + (Wn[i] - 0.5) * 0.05;
    }
    return buildSet(S, S, 0.2, 0.2, C, null, R, 'cobre');
  });
}
/** Alambre de cobre esmaltado (bobinados): hilos de 0,5 mm a lo largo de U. */
function windingSet() {
  return texSet('bobinado', () => {
    const S = 128, N = S * S, nW = 32, C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    const Wb = fbm(S, S, 2, 8, 3, 21), Tn = fbm(S, S, 4, 4, 3, 22);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const f = ((y / S) * nW + (Wb[i] - 0.5) * 0.7 + 8) % 1, t = Math.abs(f * 2 - 1), c = Math.sqrt(Math.max(0, 1 - t * t));
      const sh = (0.5 + 0.5 * c) * (0.9 + Tn[i] * 0.2);
      C[i * 4] = 196 * sh; C[i * 4 + 1] = 96 * sh; C[i * 4 + 2] = 50 * sh; C[i * 4 + 3] = 255;
      H[i] = c * 0.22; R[i] = 0.24 + t * 0.4;
    }
    return buildSet(S, S, 0.016, 0.016, C, H, R, 'bobinado');
  });
}
/** Cartón corrugado kraft: moteado, fibras, manchas y las ondas que marcan el liner. */
function cardboardSet() {
  return texSet('carton', () => {
    const S = 512, N = S * S, C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    const A = fbm(S, S, 6, 6, 5, 31, 0.55), F = fbm(S, S, 96, 6, 2, 32), St = fbm(S, S, 4, 4, 4, 33);
    for (let y = 0; y < S; y++) {
      const fl = 0.5 + 0.5 * Math.cos((y / S) * TAU * 111);   // ondas de 4,5 mm
      for (let x = 0; x < S; x++) {
        const i = y * S + x, s = sstep(0.74, 0.92, St[i]);
        const v = (0.93 + A[i] * 0.12 + (F[i] - 0.5) * 0.06 + fl * 0.015) * (1 - s * 0.2);
        C[i * 4] = 176 * v; C[i * 4 + 1] = 134 * v * (1 - s * 0.04); C[i * 4 + 2] = 90 * v * (1 - s * 0.1); C[i * 4 + 3] = 255;
        H[i] = fl * 0.05 + (A[i] - 0.5) * 0.06; R[i] = 0.86 + (A[i] - 0.5) * 0.08 - s * 0.08;
      }
    }
    return buildSet(S, S, 0.5, 0.5, C, H, R, 'carton');
  });
}
/** Goma antifatiga: domos escalonados de 9 mm cada 12,5 mm, polvo en los valles. */
function antiFatigueSet() {
  return texSet('antifatiga', () => {
    const S = 256, N = S * S, n = 8, sp = S / n, R0 = sp * 0.36;
    const C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    const D = fbm(S, S, 4, 4, 4, 41), Wn = fbm(S, S, 64, 64, 1, 42);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x;
      let best = 1e9;
      const j0 = Math.floor(y / sp);
      for (let j = j0 - 1; j <= j0 + 1; j++) {
        const cy = (j + 0.5) * sp, off = (((j % 2) + 2) % 2) * sp * 0.5;
        const k = Math.round((x - off) / sp - 0.5);
        for (let kk = k - 1; kk <= k + 1; kk++) {
          const cx = (kk + 0.5) * sp + off;
          const d = Math.hypot(x - cx, y - cy);
          if (d < best) best = d;
        }
      }
      const t = clamp(best / R0, 0, 1), dome = Math.pow(Math.max(0, 1 - t * t), 0.6);
      const dust = sstep(0.4, 0.9, D[i]) * (1 - dome);
      const v = 27 + dome * 7 + dust * 22 + (Wn[i] - 0.5) * 4;
      C[i * 4] = v; C[i * 4 + 1] = v; C[i * 4 + 2] = v * 1.02; C[i * 4 + 3] = 255;
      H[i] = dome * 1.6; R[i] = 0.9 - dome * 0.2 + dust * 0.05;
    }
    return buildSet(S, S, 0.1, 0.1, C, H, R, 'antifatiga');
  });
}
/** Raya (segmento) sobre buffers con envolvimiento: color, rugosidad y altura. */
function scratch(S, C, R, H, x0, y0, x1, y1, rgb, a, rough, dh) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) + 1;
  for (let k = 0; k <= n; k++) {
    const x = ((Math.round(lerp(x0, x1, k / n)) % S) + S) % S, y = ((Math.round(lerp(y0, y1, k / n)) % S) + S) % S, i = y * S + x;
    C[i * 4] = lerp(C[i * 4], rgb[0], a); C[i * 4 + 1] = lerp(C[i * 4 + 1], rgb[1], a); C[i * 4 + 2] = lerp(C[i * 4 + 2], rgb[2], a);
    if (R) R[i] = lerp(R[i], rough, a);
    if (H) H[i] += dh;
  }
}
/** Pintura epoxi / horneada (cáscara de naranja, rayones, saltaduras y mugre). */
function paintSet(key, hex, { scratches = 50, chips = 30, grime = 0.12, seed = 51, rough = 0.36 } = {}) {
  return texSet('pintura:' + key, () => {
    const S = 512, N = S * S, C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    const base = rgbOf(hex), A = fbm(S, S, 8, 8, 4, seed, 0.5), P = fbm(S, S, 96, 96, 1, seed + 1), Gm = fbm(S, S, 3, 3, 4, seed + 2);
    for (let i = 0; i < N; i++) {
      const g = sstep(0.6, 0.95, Gm[i]) * grime, v = 1 + (A[i] - 0.5) * 0.06 - g;
      C[i * 4] = base[0] * v; C[i * 4 + 1] = base[1] * v; C[i * 4 + 2] = base[2] * v; C[i * 4 + 3] = 255;
      H[i] = (P[i] - 0.5) * 0.012; R[i] = rough + (A[i] - 0.5) * 0.05 + g * 1.6;
    }
    const r = rng(seed + 9);
    for (let k = 0; k < scratches; k++) {
      const x = r() * S, y = r() * S, a = r() * TAU, l = 8 + r() * 70;
      scratch(S, C, R, H, x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, [146, 146, 148], 0.12 + r() * 0.28, 0.52, -0.004);
    }
    for (let k = 0; k < chips; k++) {   // saltaduras: manchas irregulares de antióxido / chapa
      const cx = r() * S, cy = r() * S, rad = 1 + r() * 3.5;
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        if (Math.hypot(dx, dy * 1.3) > rad * (0.7 + r() * 0.5)) continue;
        const x = ((Math.round(cx + dx) % S) + S) % S, y = ((Math.round(cy + dy) % S) + S) % S, i = y * S + x;
        C[i * 4] = 78; C[i * 4 + 1] = 76; C[i * 4 + 2] = 74; R[i] = 0.6; H[i] -= 0.02;
      }
    }
    return buildSet(S, S, 0.5, 0.5, C, H, R, 'pintura:' + key);
  });
}
/** Mugre suave (dedos, polvo) para esmaltes y plásticos claros; 'chorreado' agrega vetas verticales. */
function grimeSet(kind) {
  return texSet('mugre:' + kind, () => {
    const S = 512, N = S * S, C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    const A = fbm(S, S, 5, 5, 5, 61), B = fbm(S, S, 24, 2, 3, 62), P = fbm(S, S, 80, 80, 1, 63);
    const streaky = kind === 'chorreado';
    for (let i = 0; i < N; i++) {
      const sm = sstep(0.62, 0.95, A[i]) * 0.07, st = streaky ? sstep(0.55, 0.9, B[i]) * 0.1 : 0, v = 1 - sm - st;
      C[i * 4] = 255 * v; C[i * 4 + 1] = 255 * v * 0.995; C[i * 4 + 2] = 255 * v * 0.982; C[i * 4 + 3] = 255;
      H[i] = (P[i] - 0.5) * 0.008; R[i] = 0.3 + sm * 1.6 + st * 1.2;
    }
    return buildSet(S, S, 0.6, 0.6, C, H, R, 'mugre:' + kind);
  });
}
/** Aletas de aluminio de serpentina (paso 1,7 mm, verticales), polvo y alguna aleta doblada. */
function finsSet() {
  return texSet('aletas', () => {
    const S = 256, N = S * S, nF = 18, C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    const D = fbm(S, S, 4, 4, 4, 71), Bn = fbm(S, S, 3, 6, 3, 72);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const bend = sstep(0.78, 0.95, Bn[i]) * 0.35;     // aletas aplastadas
      const f = ((x / S) * nF + bend + 4) % 1, edge = Math.max(0, 1 - Math.abs(f - 0.5) * 9);
      const dust = sstep(0.35, 0.95, D[i]);
      const v = lerp(112 + dust * 38, 214, edge);       // entre filos se ven las caras de las aletas (gris medio), no un hueco negro
      C[i * 4] = v; C[i * 4 + 1] = v * 1.01; C[i * 4 + 2] = v * 1.03; C[i * 4 + 3] = 255;
      H[i] = edge * 0.6; R[i] = lerp(0.6, 0.35, edge) + dust * 0.08;
    }
    return buildSet(S, S, 0.0306, 0.0306, C, H, R, 'aletas');
  });
}
/** Chapa inoxidable del tambor: perforaciones de 3 mm en tresbolillo y estampado suave. */
function drumSet() {
  return texSet('tambor', () => {
    const S = 256, N = S * S, sp = S / 5, rh = sp * 0.15;
    const C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    const Bs = fbm(S, S, 2, 48, 3, 81);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const j = Math.floor(y / sp), off = (j % 2) * sp * 0.5;
      const cy = (j + 0.5) * sp, cx = Math.round((x - off) / sp - 0.5) * sp + sp * 0.5 + off;
      let d = Math.hypot(x - cx, y - cy);
      d = Math.min(d, Math.hypot(x - (cx + sp), y - cy), Math.hypot(x - (cx - sp), y - cy));
      const hole = d < rh, bump = Math.max(0, 1 - Math.abs(d - sp * 0.33) / (sp * 0.14));
      const v = hole ? 18 : (196 + (Bs[i] - 0.5) * 22) * (1 - bump * 0.05);
      C[i * 4] = v; C[i * 4 + 1] = v * 1.01; C[i * 4 + 2] = v * 1.02; C[i * 4 + 3] = 255;
      H[i] = hole ? -0.6 : bump * 0.25; R[i] = hole ? 1 : 0.28 + (Bs[i] - 0.5) * 0.08;
    }
    return buildSet(S, S, 0.05, 0.05, C, H, R, 'tambor');
  });
}
/** Ángulo ranurado: ojales y agujeros con ALFA (las UV: u = ancho del ala 0..1, v = y / 0,076 m). */
function slottedTex() {
  return texCached('anguloRanurado', () => {
    const W = 64, Hh = 128, pmm = W / 38;
    const c = pixCanvas(W, Hh, (d) => {
      const r = rng(91);
      for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const yy = (y + 0.5) / pmm, xx = (x + 0.5 - W / 2) / pmm;   // mm
        const ds = Math.hypot(xx, Math.max(0, Math.abs(yy - 19) - 6.5));   // ojal de 9 × 22 mm
        const dh = Math.hypot(xx, yy - 57);                                // agujero de Ø 9 mm
        const slot = ds < 4.5, hole = dh < 4.6;
        const ring = !slot && !hole && (ds < 6 || dh < 6);
        const n = (r() - 0.5) * 8;
        const v = ring ? 150 + n : 176 + n;
        d[i] = v; d[i + 1] = v * 1.01; d[i + 2] = v * 1.02; d[i + 3] = slot || hole ? 0 : 255;
      }
    });
    const t = mkTex(c, { mu: 1, mv: 0.076, name: 'anguloRanurado' });
    return t;
  });
}
/** Malla de filtro (nylon) con alfa: hilos cada 1,5 mm. */
function meshTex() {
  return texCached('mallaFiltro', () => {
    const S = 128, per = 16;
    const c = pixCanvas(S, S, (d) => {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const i = (y * S + x) * 4, fx = x % per, fy = y % per;
        const on = fx < 3 || fy < 3;
        d[i] = 232; d[i + 1] = 236; d[i + 2] = 240; d[i + 3] = on ? 235 : 18;
      }
    });
    return mkTex(c, { mu: 0.012, mv: 0.012, name: 'mallaFiltro' });
  });
}
/** Normal map de un agujero del panel perforado (paso de 1" = 25,4 mm, agujero de 1/4"). */
function pegHoleNormal() {
  return texCached('perforado:normal', () => {
    const S = 64, mm = 25.4 / S, H = new Float32Array(S * S), A = fbm(S, S, 8, 8, 2, 95);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const d = Math.hypot(x + 0.5 - S / 2, y + 0.5 - S / 2) * mm;
      H[y * S + x] = d < 3.2 ? -0.8 : d < 4.2 ? -0.8 * (1 - sstep(3.2, 4.2, d)) : (A[y * S + x] - 0.5) * 0.04;
    }
    const t = mkTex(normalCanvas(H, S, S, mm, mm), { srgb: false, mu: 0.0254, mv: 0.0254, name: 'perforado:normal' });
    return t;
  });
}
/** Manchas del tablero del banco (aceite, quemaduras de soldador, lápiz, aro de mate). */
function stainTex() {
  return texCached('banco:manchas', () => {
    const W = 1024, H = 384;
    const c = drawCanvas(W, H, (ctx) => {
      const r = rng(97);
      ctx.clearRect(0, 0, W, H);
      for (let k = 0; k < 14; k++) {   // aceite
        const x = r() * W, y = r() * H, rad = 12 + r() * 46;
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, `rgba(36,22,10,${0.35 + r() * 0.3})`); g.addColorStop(0.7, 'rgba(40,26,12,0.18)'); g.addColorStop(1, 'rgba(40,26,12,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, rad, rad * (0.5 + r() * 0.5), r() * PI, 0, TAU); ctx.fill();
      }
      for (let k = 0; k < 12; k++) {   // quemaduras del soldador
        const x = W * (0.45 + r() * 0.4), y = H * (0.2 + r() * 0.6), rad = 1.5 + r() * 3;
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad * 2.2);
        g.addColorStop(0, 'rgba(10,6,4,0.95)'); g.addColorStop(0.45, 'rgba(60,32,12,0.6)'); g.addColorStop(1, 'rgba(60,32,12,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad * 2.2, 0, TAU); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(40,40,46,0.35)'; ctx.lineWidth = 1.4;   // lápiz y cuentas
      for (let k = 0; k < 9; k++) {
        const x = r() * W, y = r() * H;
        ctx.beginPath(); ctx.moveTo(x, y);
        for (let j = 0; j < 6; j++) ctx.lineTo(x + j * (6 + r() * 8), y + (r() - 0.5) * 10);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(70,40,18,0.35)'; ctx.lineWidth = 5;    // aro de taza / mate
      ctx.beginPath(); ctx.arc(W * 0.86, H * 0.3, 30, 0.3, 5.9); ctx.stroke();
      for (let k = 0; k < 3; k++) {   // gotas de pintura
        ctx.fillStyle = r() < 0.5 ? 'rgba(150,40,30,0.5)' : 'rgba(225,222,212,0.45)';
        ctx.beginPath(); ctx.arc(r() * W, r() * H, 1.5 + r() * 2.5, 0, TAU); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(235,225,205,0.22)'; ctx.lineWidth = 1;   // rayones claros
      for (let k = 0; k < 60; k++) {
        const x = r() * W, y = r() * H, a = r() * PI, l = 10 + r() * 60;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
      }
    });
    return mkTex(c, { repeat: false, name: 'banco:manchas' });
  });
}

// =====================================================================
// MATERIALES PROPIOS por M (WeakMap) — kitOf(M) devuelve un objeto perezoso
// =====================================================================
function stdMat(name, params, physical = false) {
  const p = {};
  for (const k in params) if (params[k] !== undefined && params[k] !== null) p[k] = params[k];
  const m = physical ? new THREE.MeshPhysicalMaterial(p) : new THREE.MeshStandardMaterial(p);
  m.name = name;
  return m;
}
function paletteMat(name, rough) {
  const map = paletteTex();
  return stdMat(name, { color: map ? 0xffffff : 0x8a8a8a, map, roughness: rough, metalness: 0 });
}
/** Material con un juego de texturas: si hay mapa de rugosidad, roughness es un multiplicador. */
function setMat(name, set, { color = 0xffffff, rough = 0.5, roughMul = 1, metal = 0, normalScale = 1, physical = null } = {}) {
  const p = {
    color, metalness: metal, map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap,
    roughness: set.roughnessMap ? roughMul : rough,
  };
  if (set.normalMap) p.normalScale = new THREE.Vector2(normalScale, normalScale);
  if (physical) Object.assign(p, physical);
  return stdMat(name, p, !!physical);
}
const _kits = new WeakMap();
const _noM = {};
/** Kit de materiales del taller para un M: cada propiedad se crea al primer uso y queda cacheada. */
function kitOf(M) {
  const k0 = M && typeof M === 'object' ? M : _noM;
  let K = _kits.get(k0);
  if (K) return K;
  K = {};
  const lazy = (name, make) => Object.defineProperty(K, name, {
    configurable: true, enumerable: true,
    get() { const v = make(); Object.defineProperty(K, name, { value: v, enumerable: true }); return v; },
  });
  for (const key of Object.keys(FALLBACK)) lazy(key, () => baseMat(M, key));
  // paleta e instancias con color
  lazy('pal', () => paletteMat('taller:paleta', 0.42));
  lazy('palRub', () => paletteMat('taller:paletaGoma', 0.8));
  lazy('inst', () => stdMat('taller:instancias', { color: 0xffffff, roughness: 0.45, metalness: 0 }));
  // metales
  lazy('copper', () => setMat('taller:cobre', metalSet(), { color: 0xf2b394, rough: 0.26, metal: 1 }));
  lazy('copperOld', () => setMat('taller:cobreViejo', metalSet(), { color: 0xc4805f, rough: 0.42, roughMul: 1.55, metal: 1 }));
  lazy('brass', () => setMat('taller:laton', metalSet(), { color: 0xdcb867, rough: 0.32, roughMul: 1.2, metal: 1 }));
  lazy('winding', () => setMat('taller:bobinado', windingSet(), { color: windingSet().map ? 0xffffff : 0xa8522c, rough: 0.32, metal: 0.7 }));
  // superficies
  lazy('cardboard', () => setMat('taller:carton', cardboardSet(), { color: cardboardSet().map ? 0xffffff : 0xb08658, rough: 0.88, normalScale: 0.6 }));
  lazy('antiFatigue', () => setMat('taller:antifatiga', antiFatigueSet(), { color: antiFatigueSet().map ? 0xffffff : 0x1e1e1f, rough: 0.85 }));
  lazy('redPaint', () => { const s = paintSet('rojo', '#b3161b', { seed: 51 }); return setMat('taller:pinturaRoja', s, { color: s.map ? 0xffffff : 0xb3161b, rough: 0.36 }); });
  lazy('greyPaint', () => { const s = paintSet('grisMartillado', '#5b656e', { seed: 52, rough: 0.42, scratches: 40 }); return setMat('taller:pinturaGris', s, { color: s.map ? 0xffffff : 0x5b656e, rough: 0.42 }); });
  lazy('shelfPaint', () => { const s = paintSet('grisClaro', '#aeb2b4', { seed: 53, rough: 0.5, chips: 12, grime: 0.16 }); return setMat('taller:pinturaEstante', s, { color: s.map ? 0xffffff : 0xaeb2b4, rough: 0.5 }); });
  lazy('enamel', () => setMat('taller:esmalte', grimeSet('dedos'), { color: 0xf1f1ec, rough: 0.28, roughMul: 0.9, normalScale: 0.5, physical: { clearcoat: 0.6, clearcoatRoughness: 0.12 } }));
  lazy('acWhite', () => setMat('taller:abs', grimeSet('dedos'), { color: 0xf3f3ef, rough: 0.34, roughMul: 1.05, normalScale: 0.4 }));
  lazy('acPaint', () => setMat('taller:chapaExterior', grimeSet('chorreado'), { color: 0xe4e2da, rough: 0.48, roughMul: 1.4 }));
  lazy('fins', () => setMat('taller:aletas', finsSet(), { color: finsSet().map ? 0xffffff : 0x9aa0a4, rough: 0.5, metal: 0.75 }));
  lazy('drum', () => setMat('taller:tambor', drumSet(), { color: drumSet().map ? 0xffffff : 0xb9bcbe, rough: 0.3, metal: 1 }));
  lazy('slotted', () => {
    const map = slottedTex();
    return stdMat('taller:anguloRanurado', { color: map ? 0xffffff : 0xb0b3b5, map, roughness: 0.55, metalness: 0.35, alphaTest: map ? 0.5 : 0, side: THREE.DoubleSide });
  });
  lazy('filterMesh', () => {
    const map = meshTex();
    return stdMat('taller:mallaFiltro', { color: 0xffffff, map, roughness: 0.7, transparent: true, opacity: map ? 1 : 0.5, depthWrite: false, side: THREE.DoubleSide });
  });
  lazy('stain', () => stdMat('taller:manchas', { color: 0xffffff, map: stainTex(), roughness: 0.6, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, visible: canDraw() }));
  lazy('lampGlow', () => stdMat('taller:anilloLed', { color: 0x000000, emissive: 0xf2f6ff, emissiveIntensity: 3.2, roughness: 0.4 }));
  // rótulos
  lazy('atlasTex', () => makeAtlasTexture(M));
  lazy('atlas', () => stdMat('taller:rotulos', { color: K.atlasTex ? 0xffffff : 0xd8d8d2, map: K.atlasTex, roughness: 0.55 }));
  lazy('atlasGlow', () => stdMat('taller:displays', { color: 0x050505, map: K.atlasTex, emissive: K.atlasTex ? 0xffffff : 0x401010, emissiveMap: K.atlasTex, emissiveIntensity: 1.8, roughness: 0.3 }));
  // panel perforado (uno por tamaño + diseño), ver makeToolWall
  K.pegboards = new Map();
  _kits.set(k0, K);
  return K;
}

// =====================================================================
// GEOMETRÍA: matrices, primitivas, extrusión de polígonos, tubos, instancias
// =====================================================================
const _E = new THREE.Euler(), _Q = new THREE.Quaternion(), _P = new THREE.Vector3(), _S = new THREE.Vector3(), _MT = new THREE.Matrix4();
/**
 * Matriz TRS TEMPORAL (orden 'YXZ': primero rolido/cabeceo locales y al final el rumbo en Y).
 * Ojo: devuelve siempre el mismo objeto; para guardarla (o si en el medio se crea una geometría
 * cacheada, que también usa trs) usar M4(), que la clona.
 */
function trs(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _E.set(rx, ry, rz, 'YXZ'); _Q.setFromEuler(_E); _P.set(x, y, z); _S.set(sx, sy, sz);
  return _MT.compose(_P, _Q, _S);
}
/** Igual que trs pero devuelve una matriz nueva (para usar como marco). */
const M4 = (...a) => trs(...a).clone();
/** Aplica una matriz a la geometría y la devuelve. */
function xf(geo, m) { if (m) geo.applyMatrix4(m); return geo; }
/** at(geo, x, y, z, rx, ry, rz, sx, sy, sz) = xf(geo, trs(...)). */
const at = (geo, ...a) => xf(geo, trs(...a));

// ---------------------------------------------------------------- primitivas centradas
const boxG = (w, h, d) => new THREE.BoxGeometry(w, h, d);
/** Caja con aristas redondeadas (RoundedBoxGeometry, radio acotado a la medida). */
function rboxG(w, h, d, r = 0.004, seg = 1) {
  return new RoundedBoxGeometry(w, h, d, seg, Math.max(1e-4, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)));
}
const cylG = (rt, rb, h, seg = 16, open = false, t0 = 0, tl = TAU) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open, t0, tl);
const sphG = (r, ws = 12, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
const torG = (R, r, rs = 6, ts = 24, arc = TAU) => new THREE.TorusGeometry(R, r, rs, ts, arc);
/** Torno desde pares [radio, y]. (LatheGeometry deja sin normalizar la normal del último punto: se normaliza.) */
function latheG(pts, seg = 16, p0 = 0, pl = TAU) {
  const g = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), seg, p0, pl);
  g.normalizeNormals();
  return g;
}
/** Cilindro vertical con base en y0. */
const cylY = (rb, rt, h, x, y0, z, seg = 16, open = false) => at(cylG(rt, rb, h, seg, open), x, y0 + h / 2, z);
/** Cilindro con eje X / Z centrado en (x, y, z). */
const cylX = (r, len, x, y, z, seg = 16, open = false) => at(cylG(r, r, len, seg, open), x, y, z, 0, 0, HPI);
const cylZ = (r, len, x, y, z, seg = 16, open = false) => at(cylG(r, r, len, seg, open), x, y, z, HPI, 0, 0);
const _va = new THREE.Vector3(), _vb = new THREE.Vector3(), _UP = new THREE.Vector3(0, 1, 0), _QT = new THREE.Quaternion();
function alongSegment(g, a, b, len) {
  g.translate(0, len / 2, 0);
  _QT.setFromUnitVectors(_UP, _vb.normalize());
  g.applyQuaternion(_QT);
  g.translate(a[0], a[1], a[2]);
  return g;
}
/** Cilindro entre dos puntos [x, y, z]. */
function cylBetween(a, b, r, seg = 8, open = false, r2 = r) {
  _va.set(a[0], a[1], a[2]);
  _vb.set(b[0], b[1], b[2]).sub(_va);
  const len = Math.max(1e-4, _vb.length());
  return alongSegment(new THREE.CylinderGeometry(r2, r, len, seg, 1, open), a, b, len);
}
/** Barra de sección rectangular (sx × sz) entre dos puntos. */
function boxBetween(a, b, sx, sz) {
  _va.set(a[0], a[1], a[2]);
  _vb.set(b[0], b[1], b[2]).sub(_va);
  const len = Math.max(1e-4, _vb.length());
  return alongSegment(new THREE.BoxGeometry(sx, len, sz), a, b, len);
}
/** Da vuelta las caras (para ver un cilindro desde adentro). */
function flipFaces(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i += 3) {
    for (const a of [p, n, uv]) {
      if (!a) continue;
      for (let c = 0; c < a.itemSize; c++) {
        const t = a.array[(i + 1) * a.itemSize + c];
        a.array[(i + 1) * a.itemSize + c] = a.array[(i + 2) * a.itemSize + c];
        a.array[(i + 2) * a.itemSize + c] = t;
      }
    }
  }
  if (n) for (let i = 0; i < n.array.length; i++) n.array[i] = -n.array[i];
  return g;
}
/** Escala las UV nativas (0..1) a metros: u × su, v × sv. */
function scaleUV(geo, su, sv) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  uv.needsUpdate = true;
  return geo;
}

// ---------------------------------------------------------------- extrusión de polígonos (orejas)
function earcut2(P) {
  const n = P.length, idx = [], out = [];
  for (let i = 0; i < n; i++) idx.push(i);
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (p, a, b, c) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  let guard = 0;
  while (idx.length > 3 && guard++ < 4 * n * n) {
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length];
      const a = P[i0], b = P[i1], c = P[i2];
      if (cross(a, b, c) <= 1e-14) continue;
      let ok = true;
      for (const j of idx) { if (j === i0 || j === i1 || j === i2) continue; if (inTri(P[j], a, b, c)) { ok = false; break; } }
      if (!ok) continue;
      out.push(i0, i1, i2); idx.splice(k, 1); cut = true; break;
    }
    if (!cut) { for (let k = 1; k < idx.length - 1; k++) out.push(idx[0], idx[k], idx[k + 1]); return out; }
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}
/**
 * Extruye un polígono SIMPLE del plano XY (cualquier sentido, puede ser cóncavo) entre z0 y z1.
 * Las aristas laterales se suavizan donde el quiebre es menor que smoothDeg (contornos curvos).
 */
function polyExtrude(pts, z0, z1, smoothDeg = 28) {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  const P = area >= 0 ? pts : pts.slice().reverse();
  const tris = earcut2(P);
  const pos = [], nor = [];
  const push = (x, y, z, nx, ny, nz) => { pos.push(x, y, z); nor.push(nx, ny, nz); };
  for (let t = 0; t < tris.length; t += 3) {
    const a = P[tris[t]], b = P[tris[t + 1]], c = P[tris[t + 2]];
    push(a[0], a[1], z1, 0, 0, 1); push(b[0], b[1], z1, 0, 0, 1); push(c[0], c[1], z1, 0, 0, 1);
    push(a[0], a[1], z0, 0, 0, -1); push(c[0], c[1], z0, 0, 0, -1); push(b[0], b[1], z0, 0, 0, -1);
  }
  const en = [];
  for (let i = 0; i < n; i++) {
    const p = P[i], q = P[(i + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
    en.push([dy / l, -dx / l]);
  }
  const cosT = Math.cos((smoothDeg * PI) / 180);
  const blend = (e, f) => { if (e[0] * f[0] + e[1] * f[1] <= cosT) return e; const x = e[0] + f[0], y = e[1] + f[1], l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, p = P[i], q = P[j], e = en[i];
    const np = blend(e, en[(i - 1 + n) % n]), nq = blend(e, en[j]);
    push(p[0], p[1], z0, np[0], np[1], 0); push(q[0], q[1], z0, nq[0], nq[1], 0); push(q[0], q[1], z1, nq[0], nq[1], 0);
    push(p[0], p[1], z0, np[0], np[1], 0); push(q[0], q[1], z1, nq[0], nq[1], 0); push(p[0], p[1], z1, np[0], np[1], 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
/** Puntos de un arco (centro, radio, ángulos) para armar contornos. */
function arcPts(cx, cy, r, a0, a1, n) {
  const out = [];
  for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return out;
}

// ---------------------------------------------------------------- tubos por polilínea
/**
 * Tubo a lo largo de una polilínea de Vector3 (marcos por transporte paralelo).
 * UV en metros: u = largo recorrido, v = vuelta (perímetro). caps = tapas planas en los extremos.
 */
function tubePath(pts, r, radial = 8, caps = false) {
  const n = pts.length;
  const T = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    T.push(new THREE.Vector3().subVectors(b, a).normalize());
  }
  const N = new THREE.Vector3(), Bn = new THREE.Vector3(), q = new THREE.Quaternion();
  N.crossVectors(T[0], Math.abs(T[0].y) < 0.9 ? _UP : new THREE.Vector3(1, 0, 0)).normalize();
  const pos = [], nor = [], uv = [], idx = [];
  let s = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) { q.setFromUnitVectors(T[i - 1], T[i]); N.applyQuaternion(q); s += pts[i].distanceTo(pts[i - 1]); }
    Bn.crossVectors(T[i], N).normalize();
    N.crossVectors(Bn, T[i]).normalize();
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * TAU, cs = Math.cos(a), sn = Math.sin(a);
      const nx = cs * N.x + sn * Bn.x, ny = cs * N.y + sn * Bn.y, nz = cs * N.z + sn * Bn.z;
      pos.push(pts[i].x + r * nx, pts[i].y + r * ny, pts[i].z + r * nz);
      nor.push(nx, ny, nz);
      uv.push(s, (j / radial) * TAU * r);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = (i + 1) * (radial + 1) + j;
      idx.push(a, a + 1, b, b, a + 1, b + 1);   // (N, B, T) dextrógiro → caras hacia afuera
    }
  }
  if (caps) {
    for (const [k, sg] of [[0, -1], [n - 1, 1]]) {
      const c0 = pos.length / 3;
      pos.push(pts[k].x, pts[k].y, pts[k].z); nor.push(T[k].x * sg, T[k].y * sg, T[k].z * sg); uv.push(0, 0);
      for (let j = 0; j <= radial; j++) {
        const o = (k * (radial + 1) + j) * 3;
        pos.push(pos[o], pos[o + 1], pos[o + 2]); nor.push(T[k].x * sg, T[k].y * sg, T[k].z * sg); uv.push(0, 0);
      }
      for (let j = 0; j < radial; j++) { if (sg > 0) idx.push(c0, c0 + 1 + j, c0 + 2 + j); else idx.push(c0, c0 + 2 + j, c0 + 1 + j); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
/** Marco que lleva el eje local +Y sobre el segmento a → b (origen en a). */
function alongM(a, b) {
  const A = new THREE.Vector3(a[0], a[1], a[2]), d = new THREE.Vector3(b[0], b[1], b[2]).sub(A).normalize();
  return new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(_UP, d)).setPosition(A);
}
/** Muestrea una Catmull-Rom por puntos de control [x,y,z] → Vector3[] (n tramos). */
function curvePts(ctrl, n = 32, closed = false) {
  const c = new THREE.CatmullRomCurve3(ctrl.map((p) => new THREE.Vector3(p[0], p[1], p[2])), closed, 'centripetal');
  return c.getPoints(n);
}
/** Hélice (resorte) a lo largo de Y desde (0, y0, 0). */
function helixPts(R, y0, len, turns, perTurn = 12) {
  const out = [], n = Math.max(2, Math.round(turns * perTurn));
  for (let i = 0; i <= n; i++) { const t = i / n, a = t * turns * TAU; out.push(new THREE.Vector3(Math.cos(a) * R, y0 + t * len, Math.sin(a) * R)); }
  return out;
}

// ---------------------------------------------------------------- instancias
const _ic = new THREE.Color(), _MI = new THREE.Matrix4();
/** Junta instancias por (geometría, material) y crea UN InstancedMesh por par, con color por instancia. */
class Instancer {
  constructor(name = 'instancias') { this.name = name; this.map = new Map(); }
  add(geo, mat, matrix, color = null) {
    if (!geo || !mat) throw new Error('Instancer.add: geometría o material indefinido');
    const key = geo.uuid + '|' + mat.uuid;
    let e = this.map.get(key);
    if (!e) { e = { geo, mat, m: [], c: [], colored: false }; this.map.set(key, e); }
    const el = matrix.elements;
    for (let i = 0; i < 16; i++) e.m.push(el[i]);
    if (color !== null && color !== undefined) { _ic.set(color); e.colored = true; } else _ic.setRGB(1, 1, 1);
    e.c.push(_ic.r, _ic.g, _ic.b);
    return this;
  }
  build(parent, { cast = true, receive = true } = {}) {
    for (const e of this.map.values()) {
      const n = e.m.length / 16;
      if (!n) continue;
      const im = new THREE.InstancedMesh(e.geo, e.mat, n);
      im.instanceMatrix.array.set(e.m);
      im.instanceMatrix.needsUpdate = true;
      if (e.colored) {
        for (let i = 0; i < n; i++) { _ic.setRGB(e.c[i * 3], e.c[i * 3 + 1], e.c[i * 3 + 2]); im.setColorAt(i, _ic); }
        im.instanceColor.needsUpdate = true;
      }
      im.castShadow = cast && !e.mat.transparent;
      im.receiveShadow = receive;
      im.name = `${this.name}:${e.mat.name || 'mat'}`;
      im.computeBoundingSphere();
      parent.add(im);
    }
    this.map.clear();
    return parent;
  }
}
// Geometrías compartidas (independientes de M), sobre todo para instanciar. Quedan marcadas como
// compartidas: Shop las CLONA antes de transformarlas, así nunca se modifican en el lugar.
const _geo = new Map();
function geoCached(key, make) {
  let g = _geo.get(key);
  if (!g) { g = make(); g.userData.shared = true; _geo.set(key, g); }
  return g;
}

// ---------------------------------------------------------------- "Taller": lotes por material + marcos anidados
/**
 * Acumula geometría para una fábrica: B (opaco, por material), FX (transparente / calcos) e I (instancias).
 * Los métodos aceptan una matriz local opcional; además se aplica el marco vigente (push/pop),
 * así cada sub-armado trabaja en sus propias coordenadas.
 */
class Shop {
  constructor(K, name) {
    this.K = K; this.name = name;
    this.B = new Batcher(); this.FX = new Batcher({ cast: false, receive: true }); this.I = new Instancer(name);
    this.stack = []; this.frame = null;
  }
  push(m) { this.stack.push(this.frame); this.frame = this.frame ? this.frame.clone().multiply(m) : m.clone(); return this; }
  pop() { this.frame = this.stack.pop() || null; return this; }
  /** Ejecuta fn con el marco m (relativo al vigente). */
  in(m, fn) { this.push(m); try { fn(); } finally { this.pop(); } return this; }
  _place(geo, m) {
    if (geo.userData && geo.userData.shared) { geo = geo.clone(); geo.userData = {}; }   // nunca mutar una geometría cacheada (clone() de r170 comparte userData)
    if (m) geo.applyMatrix4(m);
    if (this.frame) geo.applyMatrix4(this.frame);
    return geo;
  }
  /** Material con textura en metros: UV por proyección de caja DESPUÉS de ubicar la pieza. */
  w(geo, mat, m) { this.B.add(worldUV(this._place(geo, m)), mat); return this; }
  /** Conserva las UV propias de la geometría (tubos, cilindros con UV en metros). */
  raw(geo, mat, m) { this.B.add(this._place(geo, m), mat); return this; }
  /** Plástico de color de la paleta. */
  p(geo, color, m) { this.B.add(palUV(this._place(geo, m), color), this.K.pal); return this; }
  /** Goma de color de la paleta. */
  r(geo, color, m) { this.B.add(palUV(this._place(geo, m), color), this.K.palRub); return this; }
  /** Rótulo del atlas (UV 0..1 de la geometría → celda). glow = display encendido. */
  a(geo, key, m, sub = null, glow = false) { this.B.add(this._place(atlasUV(geo, key, sub), m), glow ? this.K.atlasGlow : this.K.atlas); return this; }
  /** Transparente / calco (sin sombra). keepUV = no recalcular UV. */
  fx(geo, mat, m, keepUV = false) { const g = this._place(geo, m); this.FX.add(keepUV ? g : worldUV(g), mat); return this; }
  /** Como w() pero corre (du, dv) las UV en metros: tablas vecinas con veta distinta. */
  wv(geo, mat, m, du = 0, dv = 0) {
    const g = worldUV(this._place(geo, m)), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + du, uv.getY(i) + dv);
    if (g.attributes.uv1) g.setAttribute('uv1', uv.clone());
    this.B.add(g, mat);
    return this;
  }
  /** Caja por esquinas (en el marco vigente). */
  box(mat, x0, y0, z0, x1, y1, z1) { return this.w(boxMinMax(x0, y0, z0, x1, y1, z1), mat); }
  /** Punto local → coordenadas del grupo (aplica el marco vigente). */
  pt(x, y, z) { const v = new THREE.Vector3(x, y, z); return this.frame ? v.applyMatrix4(this.frame) : v; }
  pbox(color, x0, y0, z0, x1, y1, z1) { return this.p(boxMinMax(x0, y0, z0, x1, y1, z1), color); }
  /** Instancia (geometría compartida) con matriz local y color opcional. */
  inst(geo, mat, m, color = null) {
    const mm = this.frame ? _MI.multiplyMatrices(this.frame, m) : m;
    this.I.add(geo, mat, mm, color);
    return this;
  }
  build(group) {
    group.add(this.B.build(this.name));
    const fx = this.FX.build(this.name + '-fx');
    if (fx.children.length) group.add(fx);
    this.I.build(group);
    return group;
  }
}

/** Caja envolvente local (incluye instancias) → { min: [x,y,z], max: [x,y,z] }. */
function computeBounds(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  const v = new THREE.Vector3(), mi = new THREE.Matrix4(), mw = new THREE.Matrix4();
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
    const g = o.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox;
    const n = o.isInstancedMesh ? o.count : 1;
    for (let k = 0; k < n; k++) {
      mw.multiplyMatrices(inv, o.matrixWorld);
      if (o.isInstancedMesh) { o.getMatrixAt(k, mi); mw.multiply(mi); }
      for (let c = 0; c < 8; c++) {
        v.set(c & 1 ? b.max.x : b.min.x, c & 2 ? b.max.y : b.min.y, c & 4 ? b.max.z : b.min.z).applyMatrix4(mw);
        mn[0] = Math.min(mn[0], v.x); mn[1] = Math.min(mn[1], v.y); mn[2] = Math.min(mn[2], v.z);
        mx[0] = Math.max(mx[0], v.x); mx[1] = Math.max(mx[1], v.y); mx[2] = Math.max(mx[2], v.z);
      }
    }
  });
  const r3 = (x) => Math.round(x * 1000) / 1000;
  return { min: mn.map(r3), max: mx.map(r3) };
}
/** Cierra una fábrica: arma las mallas y completa userData. */
function finish(group, S, ud) {
  S.build(group);
  group.userData = { ...ud };
  group.userData.bounds = computeBounds(group);
  return group;
}

// =====================================================================
// PIEZAS COMPARTIDAS (sub-armados en coordenadas locales: base en y = 0,
// frente +Z). Reciben el Shop S y se ubican con S.in(marco, () => ...).
// =====================================================================
/** Fusiona geometrías normalizando atributos (position, normal, uv). */
function mergeG(list) {
  const gs = list.map((g) => {
    const h = g.index ? g.toNonIndexed() : g;
    if (!h.attributes.normal) h.computeVertexNormals();
    if (!h.attributes.uv) worldUV(h);
    for (const k of Object.keys(h.attributes)) if (!['position', 'normal', 'uv'].includes(k)) h.deleteAttribute(k);
    return h;
  });
  return mergeGeometries(gs, false);
}
/** Cilindro hueco de pared gruesa (eje Y, centrado): caras exterior, interior y coronas. */
function hollowCyl(ri, ro, h, seg = 24) {
  const o = cylG(ro, ro, h, seg, true).toNonIndexed();
  const i = flipFaces(cylG(ri, ri, h, seg, true));
  const top = at(new THREE.RingGeometry(ri, ro, seg, 1), 0, h / 2, 0, -HPI, 0, 0).toNonIndexed();
  const bot = at(new THREE.RingGeometry(ri, ro, seg, 1), 0, -h / 2, 0, HPI, 0, 0).toNonIndexed();
  return mergeG([o, i, top, bot]);
}
// Geometrías unitarias para instanciar (base en y = 0)
const unitBoxGeo = () => geoCached('cajaUnidad', () => { const g = boxG(1, 1, 1); g.translate(0, 0.5, 0); return g; });
const unitCylGeo = () => geoCached('cilUnidad', () => { const g = cylG(1, 1, 1, 12); g.translate(0, 0.5, 0); return g; });

// ---------------------------------------------------------------- tornillería
/** Tornillo Phillips: cabeza arriba (y 0..2,2 mm) y caña hacia −Y. */
const screwGeo = () => geoCached('tornillo', () => mergeG([at(cylG(0.0034, 0.0034, 0.0022, 10), 0, 0.0011, 0), at(cylG(0.0016, 0.0013, 0.014, 6), 0, -0.007, 0)]));
/** Bulón hexagonal con arandela (eje Y, apoyado en y = 0). */
const boltGeo = () => geoCached('bulon', () => mergeG([at(cylG(0.0055, 0.0055, 0.0038, 6), 0, 0.0029, 0), at(cylG(0.0068, 0.0068, 0.001, 12), 0, 0.0005, 0)]));
/** Tornillos sueltos tirados sobre una superficie a la altura y. */
function scatterScrews(S, r, n, x0, x1, z0, z1, y, mat) {
  for (let i = 0; i < n; i++) S.inst(screwGeo(), mat, trs(r.range(x0, x1), y + 0.0034, r.range(z0, z1), r.range(-0.05, 0.05), r() * TAU, HPI - 0.13));   // cabeza apoyada, punta tocando
}

// ---------------------------------------------------------------- garrafa de refrigerante
const GAS = { r22: ['verdeGas', 'gasR22'], r410: ['rosa', 'gasR410'], r134: ['celeste', 'gasR134'] };
/** Garrafa descartable de gas refrigerante (Ø 0,245 × 0,46 m con s = 1). Faja impresa al frente. */
function gasCylinder(S, kind = 'r410', s = 1) {
  const [col, cell] = GAS[kind] || GAS.r410;
  const R = 0.1225 * s, k = s;
  S.p(hollowCyl(R * 0.8, R * 0.86, 0.05 * k, 24), col, trs(0, 0.025 * k, 0));                     // pie
  S.p(latheG([[0, 0.035 * k], [R * 0.86, 0.035 * k], [R * 0.98, 0.05 * k], [R, 0.075 * k], [R, 0.3 * k], [R * 0.96, 0.33 * k],
    [R * 0.82, 0.36 * k], [R * 0.5, 0.385 * k], [0.02 * k, 0.392 * k], [0, 0.393 * k]], 28), col);       // cuerpo
  const tl = PI * 0.9;
  S.a(cylG(R + 0.0007, R + 0.0007, 0.15 * k, 24, true, -tl / 2, tl), cell, trs(0, 0.19 * k, 0));      // faja
  S.p(hollowCyl(R * 0.52, R * 0.56, 0.085 * k, 24), col, trs(0, 0.42 * k, 0));                     // aro manija
  S.w(cylY(0.012 * k, 0.012 * k, 0.03 * k, 0, 0.385 * k, 0, 10), S.K.brass);                         // válvula
  S.p(cylY(0.022 * k, 0.022 * k, 0.012 * k, 0, 0.415 * k, 0, 14), 'negro');                          // volante
  S.w(cylX(0.006 * k, 0.03 * k, 0.018 * k, 0.402 * k, 0, 8), S.K.brass);                            // salida
  S.p(cylX(0.008 * k, 0.012 * k, 0.036 * k, 0.402 * k, 0, 8), 'amarillo');                          // tapón
  return { h: 0.465 * k, r: R };
}

// ---------------------------------------------------------------- compresor rotativo de aire acondicionado
/** Compresor rotativo con acumulador (+X), base de 3 patas con gomas. Alto ≈ 0,37 m. */
function acCompressor(S) {
  const K = S.K, lobe = [];
  for (let i = 0; i < 36; i++) { const a = (i / 36) * TAU, rr = 0.064 + 0.036 * Math.pow(Math.max(0, Math.cos(3 * a)), 2); lobe.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
  S.w(at(polyExtrude(lobe, 0, 0.004), 0, 0.03, 0, -HPI, 0, 0), K.steelBlack);                      // base
  for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU; S.r(cylY(0.011, 0.009, 0.03, Math.cos(a) * 0.088, 0, -Math.sin(a) * 0.088, 10), 'negro'); }
  S.w(latheG([[0, 0.034], [0.045, 0.036], [0.058, 0.048], [0.061, 0.07], [0.061, 0.27], [0.057, 0.29], [0.04, 0.305], [0, 0.31]], 24), K.steelBlack);
  S.a(cylG(0.0613, 0.0613, 0.06, 20, true, -0.7, 1.4), 'compresor', trs(0, 0.19, 0));
  S.w(latheG([[0, 0.1], [0.03, 0.102], [0.036, 0.115], [0.036, 0.235], [0.03, 0.25], [0.008, 0.258], [0, 0.258]], 16), K.steelBlack, trs(0.105, 0, 0));
  S.w(hollowCyl(0.036, 0.039, 0.012, 16), K.steelGrey, trs(0.105, 0.2, 0));
  S.box(K.steelGrey, 0.055, 0.194, -0.006, 0.07, 0.206, 0.006);
  S.raw(tubePath(curvePts([[0.105, 0.102, 0], [0.105, 0.075, 0], [0.09, 0.062, 0], [0.07, 0.066, 0], [0.057, 0.08, 0]], 12), 0.005, 8), K.copper);
  S.raw(tubePath(curvePts([[0.105, 0.255, 0], [0.105, 0.3, 0]], 2), 0.0048, 8, true), K.copper);
  S.raw(tubePath(curvePts([[0, 0.305, 0], [0, 0.34, 0], [-0.02, 0.36, 0], [-0.065, 0.365, 0]], 12), 0.004, 8, true), K.copper);
  S.p(rboxG(0.05, 0.03, 0.04, 0.006), 'negro', trs(-0.035, 0.27, 0.034));                         // tapa de bornes
  return { h: 0.37, w: 0.25 };
}

// ---------------------------------------------------------------- motor universal de lavarropas
/**
 * Motor de lavarropas acostado (eje X, base en y = 0): carcasa, tapas de aluminio, polea multi-V (+X),
 * tacogenerador (−X), porta-carbones, ficha y orejas de montaje.
 * open = sin la tapa +X: se ven el paquete de chapas y las cabezas de bobina (para el banco).
 */
function washerMotor(S, { open = false } = {}) {
  const K = S.K, R = 0.056, L = 0.17, yc = R;
  S.w(cylX(R, L * 0.7, 0, yc, 0, 24), K.steelGrey);
  S.w(cylX(R + 0.002, 0.012, -L * 0.2, yc, 0, 24), K.steelBlack);           // zuncho
  S.w(cylX(R + 0.002, 0.012, L * 0.2, yc, 0, 24), K.steelBlack);
  const bell = (sx) => S.w(at(latheG([[0, 0], [R * 0.96, 0], [R * 0.98, 0.012], [R * 0.78, 0.028], [R * 0.3, 0.035], [0, 0.037]], 20), sx * L * 0.35, yc, 0, 0, 0, -sx * HPI), K.aluminumGrey);
  bell(-1);
  S.p(cylX(0.022, 0.026, -L * 0.35 - 0.05, yc, 0, 16), 'negro');           // tacogenerador
  if (!open) {
    bell(1);
    S.w(cylX(0.006, 0.06, L * 0.35 + 0.05, yc, 0, 10), K.chrome);           // eje
    S.w(cylX(0.012, 0.022, L * 0.35 + 0.068, yc, 0, 16), K.aluminumGrey);   // polea
    for (let g = 0; g < 4; g++) S.w(at(torG(0.0122, 0.0018, 4, 16), L * 0.35 + 0.06 + g * 0.005, yc, 0, 0, HPI, 0), K.aluminumGrey);
  } else {
    // boca abierta: paquete de chapas (corona) y cabezas de bobina de cobre esmaltado
    S.w(at(new THREE.RingGeometry(0.031, R - 0.002, 28, 1), L * 0.35, yc, 0, 0, HPI, 0), K.steelGrey);
    S.p(at(new THREE.CircleGeometry(0.031, 20), L * 0.35 - 0.06, yc, 0, 0, HPI, 0), 'negro');
    for (const a of [HPI, -HPI]) {
      S.raw(scaleUV(at(torG(0.03, 0.011, 8, 18, PI * 0.8), L * 0.35 + 0.004, yc, 0, 0, HPI, a - PI * 0.4), 0.08, 0.07), K.winding);
    }
  }
  for (const sz of [-1, 1]) {                                               // porta-carbones
    S.p(rboxG(0.022, 0.026, 0.02, 0.003), 'negro', trs(L * 0.2, yc, sz * (R + 0.008)));
    S.w(boxMinMax(L * 0.2 - 0.003, yc + 0.013, sz * (R + 0.004) - 0.002, L * 0.2 + 0.003, yc + 0.022, sz * (R + 0.004) + 0.002), K.brass);
  }
  S.p(rboxG(0.04, 0.016, 0.026, 0.003), 'blanco', trs(-0.02, yc + R + 0.006, 0));   // ficha
  ['rojo', 'azul', 'marron', 'negro'].forEach((c, i) => S.r(cylBetween([-0.032 + i * 0.008, yc + R + 0.014, 0], [-0.034 + i * 0.008, yc + R + 0.03, -0.006], 0.0016, 6), c));
  for (const sx of [-1, 1]) S.w(boxMinMax(sx * 0.05 - 0.012, yc + R - 0.01, -0.01, sx * 0.05 + 0.012, yc + R + 0.004, 0.01), K.steelGrey);  // orejas
  return { h: 2 * R + 0.03, len: L + 0.12 };
}
/** Rotor (inducido) suelto: eje, paquete, cabezas de bobina, colector de cobre, ventilador y polea. Eje X. */
function motorRotor(S) {
  const K = S.K, yc = 0.038;
  S.w(cylX(0.006, 0.23, 0, yc, 0, 10), K.chrome);
  S.w(cylX(0.033, 0.07, -0.012, yc, 0, 20), K.steelGrey);
  for (const x of [-0.055, 0.031]) S.raw(scaleUV(cylX(0.029, 0.016, x, yc, 0, 18), 0.18, 0.016), K.winding);
  S.w(cylX(0.016, 0.026, 0.058, yc, 0, 18), K.copper);                      // colector
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; S.p(boxMinMax(0.046, yc + Math.cos(a) * 0.0161 - 0.0005, Math.sin(a) * 0.0161 - 0.0005, 0.07, yc + Math.cos(a) * 0.0161 + 0.0005, Math.sin(a) * 0.0161 + 0.0005), 'negro'); }
  S.w(cylX(0.038, 0.004, -0.072, yc, 0, 24), K.aluminumGrey);              // ventilador
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; S.w(at(boxG(0.012, 0.016, 0.002), -0.064, yc + Math.cos(a) * 0.026, Math.sin(a) * 0.026, a, 0, 0), K.aluminumGrey); }
  S.w(cylX(0.012, 0.02, 0.098, yc, 0, 14), K.aluminumGrey);
  return { h: 0.076, len: 0.23 };
}

// ---------------------------------------------------------------- bomba de desagote
/** Bomba sincrónica de desagote: voluta de plástico, tapa filtro, bobina de cobre y núcleo de chapas. */
function drainPump(S) {
  const K = S.K;
  S.p(cylX(0.034, 0.05, -0.03, 0.036, 0, 22), 'grisClaro');                     // voluta
  S.p(cylZ(0.029, 0.032, -0.03, 0.036, 0.04, 20), 'grisClaro');                   // boca del filtro
  S.p(cylZ(0.027, 0.012, -0.03, 0.036, 0.062, 16), 'gris');                       // tapa filtro
  S.p(boxMinMax(-0.034, 0.03, 0.06, -0.026, 0.042, 0.072), 'grisOscuro');         // aleta de la tapa
  S.p(cylBetween([-0.03, 0.06, -0.005], [-0.03, 0.1, -0.02], 0.011, 14), 'grisClaro'); // salida
  S.p(cylX(0.016, 0.04, -0.075, 0.036, 0, 14), 'grisClaro');                      // entrada
  S.w(boxMinMax(0.0, 0.008, -0.028, 0.03, 0.066, 0.028), K.steelGrey);            // núcleo
  S.raw(scaleUV(cylZ(0.022, 0.03, 0.045, 0.036, 0, 18), 0.14, 0.03), K.winding);  // bobina
  S.p(boxMinMax(0.03, 0.012, -0.018, 0.062, 0.06, -0.015), 'naranja');            // carrete
  S.p(boxMinMax(0.03, 0.012, 0.015, 0.062, 0.06, 0.018), 'naranja');
  S.p(boxMinMax(0.06, 0.05, -0.006, 0.072, 0.064, 0.006), 'blanco');              // ficha
  return { h: 0.11, len: 0.15 };
}

// ---------------------------------------------------------------- capacitores y rodamientos (instancias)
const capBodyGeo = () => geoCached('capCuerpo', () => mergeG([
  at(atlasUV(cylG(1, 1, 1, 18, true), 'capacitor'), 0, 0.5, 0),
  at(atlasUV(new THREE.CircleGeometry(1, 18), 'capacitor', [0, 0.96, 0.04, 1]), 0, 0, 0, HPI, 0, 0),
]));
const capTopGeo = () => geoCached('capTapa', () => mergeG([
  at(cylG(1.03, 1.03, 0.08, 18), 0, 1.04, 0),
  ...[[-0.35, -0.3], [0.35, -0.3], [-0.35, 0.3], [0.35, 0.3]].map(([x, z]) => at(boxG(0.28, 0.3, 0.06), x, 1.22, z)),
]));
/** Capacitor de marcha parado (o acostado con lie = true). r ≈ 0,02–0,03, h ≈ 0,06–0,1. */
function capacitorInst(S, x, y, z, r, h, ry = 0, lie = false) {
  const body = capBodyGeo(), top = capTopGeo();   // primero las geometrías: crearlas usa la matriz temporal de trs()
  const m = lie ? M4(x, y + r, z, 0, ry, HPI, r, h, r) : M4(x, y, z, 0, ry, 0, r, h, r);
  S.inst(body, S.K.atlas, m);
  S.inst(top, S.K.inst, m, '#ecebe6');
}
const bearingGeo = () => geoCached('rodamiento', () => hollowCyl(0.42, 1, 0.34, 24));
const bearingSealGeo = () => geoCached('reten', () => mergeG([
  at(new THREE.RingGeometry(0.52, 0.88, 24, 1), 0, 0.1705, 0, -HPI, 0, 0),
  at(new THREE.RingGeometry(0.52, 0.88, 24, 1), 0, -0.1705, 0, HPI, 0, 0),
]));
/** Rodamiento blindado (radio exterior r, ancho w) apoyado plano o parado de canto. */
function bearingInst(S, x, y, z, r, w, edge = false, ry = 0) {
  const ring = bearingGeo(), seal = bearingSealGeo();
  const m = edge ? M4(x, y + r, z, HPI, ry, 0, r, w / 0.34, r) : M4(x, y + w / 2, z, 0, ry, 0, r, w / 0.34, r);
  S.inst(ring, S.K.chrome, m);
  S.inst(seal, S.K.rubberBlack, m);
}

// ---------------------------------------------------------------- plaqueta electrónica
/** Plaqueta con pistas (atlas) y componentes instanciados. Base en y = 0, centrada. */
function pcbBoard(S, r, w = 0.2, d = 0.13) {
  const K = S.K;
  S.p(boxMinMax(-w / 2, 0, -d / 2, w / 2, 0.0016, d / 2), 'verde');
  S.a(new THREE.PlaneGeometry(w, d), 'pcb', trs(0, 0.0017, 0, -HPI, 0, 0));
  const box = unitBoxGeo(), cyl = unitCylGeo(), y = 0.0016;
  const cols = 5, rows = 3, cw = w / cols, cd = d / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const cx = -w / 2 + (i + 0.5) * cw + r.range(-0.006, 0.006), cz = -d / 2 + (j + 0.5) * cd + r.range(-0.005, 0.005);
    const k = r();
    if (k < 0.24) {         // electrolíticos
      const n = r.int(1, 3);
      for (let q = 0; q < n; q++) { const rr = r.range(0.004, 0.008); S.inst(cyl, K.inst, trs(cx + (q - (n - 1) / 2) * 0.017, y, cz, 0, 0, 0, rr, r.range(0.012, 0.024), rr), r.pick(['#1d2a5c', '#151515', '#2c2c66'])); }
    } else if (k < 0.4) S.inst(box, K.inst, trs(cx, y, cz, 0, r.pick([0, HPI]), 0, 0.019, 0.016, 0.015), r.pick(['#1b1b1b', '#2a4b9c']));   // relé
    else if (k < 0.55) S.inst(box, K.inst, trs(cx, y, cz, 0, r.pick([0, HPI]), 0, 0.02, 0.0032, 0.007), '#121212');                          // integrado
    else if (k < 0.66) S.inst(box, K.inst, trs(cx, y, cz, 0, 0, 0, 0.026, 0.009, 0.007), '#eeeee6');                                      // conector
    else if (k < 0.75) S.inst(box, K.inst, trs(cx, y, cz, 0, 0, 0, 0.03, 0.026, 0.024), '#d6ae36');                                       // transformador
    else if (k < 0.84) S.inst(box, K.inst, trs(cx, y, cz, 0, 0, 0, 0.026, 0.02, 0.0035), '#c2c6ca');                                      // disipador
    else if (k < 0.92) S.inst(box, K.inst, trs(cx, y, cz, 0, 0, 0, 0.016, 0.011, 0.01), r.pick(['#2f7d3b', '#2554a8']));                  // bornera
    else for (let q = 0; q < 4; q++) S.inst(cyl, K.inst, trs(cx - 0.012 + q * 0.008, y + 0.0013, cz, 0, 0, HPI, 0.0013, 0.007, 0.0013), '#d8c39a');  // resistencias
  }
  return { h: 0.03 };
}

// ---------------------------------------------------------------- rollo de caño de cobre
/** Rollo "pancake" de caño de cobre: vueltas visibles arriba y al costado, punta con tapón. */
function copperCoil(S, { Ro = 0.155, Ri = 0.095, h = 0.062, tube = 0.0032, ts = 28, tag = false } = {}) {
  const K = S.K, st = 2 * tube * 1.04;
  S.w(hollowCyl(Ri + tube * 0.6, Ro - tube * 0.6, h - tube * 1.6, 28), K.copperOld, trs(0, (h - tube * 1.6) / 2, 0));
  const nTop = Math.max(1, Math.floor((Ro - Ri - 2 * tube) / st) + 1);
  for (let i = 0; i < nTop; i++) {
    const rr = Ri + tube + i * st;
    S.raw(scaleUV(at(torG(rr, tube, 5, ts), 0, h - tube, 0, HPI, 0, 0), TAU * rr, TAU * tube), K.copper);
  }
  const nSide = Math.max(1, Math.floor((h - 2 * tube) / st));
  for (let j = 0; j < nSide; j++) S.raw(scaleUV(at(torG(Ro - tube, tube, 5, ts), 0, tube + j * st, 0, HPI, 0, 0), TAU * Ro, TAU * tube), K.copper);
  const a = Ro - tube, tail = [[a, h - tube, 0], [a + 0.01, h - tube, 0.05], [a + 0.012, h - tube - 0.002, 0.09]];
  S.raw(tubePath(curvePts(tail, 8), tube, 8), K.copper);
  S.p(cylBetween(tail[2], [a + 0.0125, h - tube - 0.002, 0.105], tube + 0.0012, 8), 'amarillo');
  if (tag) S.a(new THREE.PlaneGeometry(0.08, 0.04), 'rolloCobre', trs(0, h + 0.0008, (Ri + Ro) / 2 - 0.005, -HPI, 0.3, 0));
  return { h, r: Ro };
}

// ---------------------------------------------------------------- caja de cartón
/**
 * Caja de cartón corrugado (base en y = 0, centrada). Cerrada: cinta de embalar en la junta.
 * Abierta: fondo + 4 paredes + solapas volcadas hacia afuera. label = celda del atlas al frente.
 */
function cardBox(S, r, w, h, d, { label = null, lw = 0.2, lh = 0.1, open = false, tape = true } = {}) {
  const K = S.K, t = 0.004;
  if (!open) {
    S.w(rboxG(w, h, d, 0.003, 1), K.cardboard, trs(0, h / 2, 0));
    if (tape) {
      S.p(boxMinMax(-w / 2 - 0.0006, h - 0.0002, -0.024, w / 2 + 0.0006, h + 0.0006, 0.024), 'marron');
      for (const sx of [-1, 1]) S.p(boxMinMax(sx * (w / 2) - 0.0006, h - 0.06, -0.024, sx * (w / 2) + 0.0006, h, 0.024), 'marron');
    }
  } else {
    S.box(K.cardboard, -w / 2, 0, -d / 2, w / 2, t, d / 2);
    S.box(K.cardboard, -w / 2, 0, -d / 2, w / 2, h, -d / 2 + t);
    S.box(K.cardboard, -w / 2, 0, d / 2 - t, w / 2, h, d / 2);
    S.box(K.cardboard, -w / 2, 0, -d / 2 + t, -w / 2 + t, h, d / 2 - t);
    S.box(K.cardboard, w / 2 - t, 0, -d / 2 + t, w / 2, h, d / 2 - t);
    for (const sz of [-1, 1]) {   // solapas largas (bisagra a lo largo de X), abiertas hacia arriba: no tapan el rótulo
      const ph = r.range(0.3, 0.8), a = [0, h, sz * d / 2], len = d / 2 * 0.98;
      S.w(boxBetween(a, [0, h + Math.sin(ph) * len, sz * (d / 2 + Math.cos(ph) * len)], w * 0.99, t), K.cardboard);
    }
    for (const sx of [-1, 1]) {   // solapas cortas (bisagra a lo largo de Z)
      const ph = r.range(-0.2, 0.5), a = [sx * w / 2, h, 0], len = w / 2 * 0.9;
      S.w(boxBetween(a, [sx * (w / 2 + Math.cos(ph) * len), h + Math.sin(ph) * len, 0], t, d * 0.97), K.cardboard);
    }
  }
  if (label) S.a(new THREE.PlaneGeometry(lw, lh), label, trs(0, open ? Math.max(lh / 2 + 0.006, h * 0.45) : h * 0.56, d / 2 + 0.0016));
  return { h };
}

// ---------------------------------------------------------------- gaveta apilable (instancias)
/** Gaveta de plástico de frente bajo (0,105 × 0,075 × 0,16 m), base en y = 0, frente +Z. */
const binGeo = () => geoCached('gaveta', () => {
  const W = 0.105, H = 0.075, D = 0.16, t = 0.002;
  const side = [[-D / 2, 0], [D / 2, 0], [D / 2, 0.042], [D / 2 - 0.03, 0.046], [-0.02, H], [-D / 2, H]];
  const wall = (x) => at(polyExtrude(side, -t / 2, t / 2), x, 0, 0, 0, -HPI, 0);
  return mergeG([
    wall(-W / 2 + t / 2), wall(W / 2 - t / 2),
    at(boxG(W, t, D), 0, t / 2, 0),
    at(boxG(W, H, t), 0, H / 2, -D / 2 + t / 2),
    at(boxG(W, 0.042, t), 0, 0.021, D / 2 - t / 2),
    at(boxG(W * 0.7, 0.016, 0.004), 0, 0.028, D / 2 + 0.002),     // portaetiqueta
    at(boxG(0.03, 0.01, 0.012), 0, H - 0.005, -D / 2 - 0.006),       // gancho trasero
  ]);
});

// =====================================================================
// 1. BANCO DE TRABAJO
// =====================================================================
/** Morsa de banco N° 4 (mordazas de 100 mm). Origen: base sobre la tapa; mordazas hacia +Z. */
function benchVise(S, open = 0.0128) {
  const K = S.K, col = 'azul';
  S.p(cylY(0.07, 0.068, 0.016, 0, 0, -0.04, 28), col);                                 // base giratoria
  for (const sx of [-1, 1]) {
    S.p(rboxG(0.045, 0.012, 0.05, 0.004), col, trs(sx * 0.08, 0.006, -0.04));          // orejas de fijación
    S.inst(boltGeo(), K.steelBlack, trs(sx * 0.088, 0.012, -0.04));
  }
  S.p(cylY(0.052, 0.052, 0.012, 0, 0.016, -0.04, 24), 'grisOscuro');                   // plato
  S.w(cylBetween([0.045, 0.022, -0.04], [0.1, 0.03, -0.012], 0.005, 8), K.chrome);      // palanca de la traba
  S.p(rboxG(0.095, 0.07, 0.2, 0.01, 2), col, trs(0, 0.063, -0.045));                    // cuerpo
  S.p(rboxG(0.135, 0.08, 0.05, 0.008, 2), col, trs(0, 0.128, 0.045));                   // mordaza fija
  S.p(rboxG(0.075, 0.018, 0.07, 0.004, 1), col, trs(0, 0.159, -0.012));                 // yunque
  const zm = 0.076 + open;                                                               // cara de la placa móvil
  S.p(rboxG(0.135, 0.08, 0.05, 0.008, 2), col, trs(0, 0.128, zm + 0.031));              // mordaza móvil
  const sl = 0.16 + open;
  S.p(rboxG(0.06, 0.042, sl, 0.006, 1), col, trs(0, 0.064, zm + 0.04 - sl / 2));        // corredera
  S.box(K.steelGrey, -0.064, 0.118, 0.07, 0.064, 0.166, 0.076);                          // placas estriadas
  S.box(K.steelGrey, -0.064, 0.118, zm, 0.064, 0.166, zm + 0.006);
  for (const sx of [-1, 1]) for (const z of [0.0762, zm + 0.0062]) S.inst(screwGeo(), K.steelBlack, trs(sx * 0.04, 0.142, z, HPI, 0, 0));
  S.w(cylZ(0.013, 0.05, 0, 0.07, zm + 0.081, 16), K.chrome);                             // buje del husillo
  S.w(cylX(0.007, 0.24, 0, 0.07, zm + 0.097, 10), K.chrome);                             // manija
  for (const sx of [-1, 1]) S.w(at(sphG(0.012, 10, 8), sx * 0.12, 0.07, zm + 0.097), K.chrome);
  // caño de cobre de 1/2" agarrado entre las mordazas, con un extremo abocardado
  const zc = 0.076 + open / 2;
  S.w(cylX(open / 2, 0.24, -0.015, 0.146, zc, 16), K.copper);
  S.w(at(cylG(0.0098, open / 2, 0.009, 16, true), 0.1095, 0.146, zc, 0, 0, -HPI), K.copper);
  return { zFront: zm + 0.11 };
}

/** Lámpara articulada con lupa: base pesada, brazos con resortes, cabezal con lente y aro LED. */
function magnifierLamp(S, base, head, tilt) {
  const K = S.K, [bx, by, bz] = base, [hx, hy, hz] = head;
  S.p(cylY(0.085, 0.08, 0.024, bx, by, bz, 28), 'negro');                               // base de fundición
  S.p(cylY(0.03, 0.03, 0.01, bx, by + 0.024, bz, 16), 'grisOscuro');
  const P1 = [bx, by + 0.13, bz];
  S.w(cylBetween([bx, by + 0.03, bz], P1, 0.009, 12), K.chrome);                       // poste
  // cabezal (eje local Y = eje de la lente, inclinado tilt hacia el técnico)
  const HF = M4(hx, hy, hz, tilt, 0, 0);
  let E2 = null;
  S.in(HF, () => {
    S.p(hollowCyl(0.066, 0.104, 0.034, 40), 'blanco');                                  // aro de la carcasa
    S.fx(latheG([[0, -0.006], [0.066, 0], [0, 0.006]], 32), K.glass);                   // lente biconvexa
    S.raw(at(new THREE.RingGeometry(0.071, 0.099, 40, 1), 0, -0.0175, 0, HPI, 0, 0), K.lampGlow);   // aro LED (abajo)
    S.p(rboxG(0.05, 0.018, 0.03, 0.006), 'blanco', trs(0, 0, 0.115));                  // manija
    S.p(boxMinMax(-0.012, -0.012, -0.15, 0.012, 0.012, -0.1), 'negro');                // horquilla
    E2 = S.pt(0, 0.0, -0.15);
  });
  const E1 = [bx - 0.02, by + 0.52, bz + 0.025];
  const arm = (a, b) => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
    const side = new THREE.Vector3().crossVectors(d, _UP);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize().multiplyScalar(0.011);
    for (const s of [-1, 1]) S.w(cylBetween([a[0] + side.x * s, a[1] + side.y * s, a[2] + side.z * s], [b[0] + side.x * s, b[1] + side.y * s, b[2] + side.z * s], 0.0045, 8), K.chrome);
    const sa = [a[0] + d.x * 0.18, a[1] + d.y * 0.18, a[2] + d.z * 0.18];
    S.raw(xf(tubePath(helixPts(0.0065, 0, len * 0.5, 24, 6), 0.0012, 4), alongM(sa, b)), K.steelGrey);  // resorte
    S.p(cylBetween([a[0] - side.x * 1.6, a[1] - side.y * 1.6, a[2] - side.z * 1.6], [a[0] + side.x * 1.6, a[1] + side.y * 1.6, a[2] + side.z * 1.6], 0.012, 14), 'negro');  // articulación
  };
  arm(P1, E1);
  arm(E1, [E2.x, E2.y, E2.z]);
  S.p(at(cylG(0.013, 0.013, 0.04, 14), E2.x, E2.y, E2.z, 0, 0, HPI), 'negro');
  return { light: { type: 'spot', pos: [hx, hy - 0.03, hz], target: [hx, by, hz - Math.tan(tilt) * (hy - by)], color: '#eef4ff', distance: 2.2, angle: 0.7, intensity: 6 } };
}

/** Multímetro con funda amarilla, acostado (display hacia −Z). Devuelve bornes locales. */
function multimeter(S) {
  S.p(rboxG(0.092, 0.036, 0.182, 0.012, 2), 'amarillo', trs(0, 0.018, 0));
  S.p(rboxG(0.08, 0.004, 0.16, 0.002, 1), 'grisOscuro', trs(0, 0.035, 0));
  S.a(new THREE.PlaneGeometry(0.075, 0.15), 'tester', trs(0, 0.0372, 0, -HPI, 0, 0));
  const kz = -0.075 + 0.56 * 0.15;
  S.p(cylY(0.019, 0.017, 0.01, 0, 0.037, kz, 20), 'negro');                             // selector
  S.p(boxMinMax(-0.0018, 0.047, kz - 0.016, 0.0018, 0.0482, kz - 0.002), 'blanco');
  const jz = -0.075 + 0.88 * 0.15;
  return { com: [0, 0.037, jz], red: [0.0225, 0.037, jz] };
}
/** Punta de prueba acostada de a (mango) hacia b (punta), con su cable desde 'from'. */
function testProbe(S, jack, a, b, color) {
  const K = S.K, A = V3(...a), B = V3(...b), d = B.clone().sub(A).normalize();
  const from = [jack[0], jack[1] + 0.012, jack[2]];
  S.p(cylBetween(jack, from, 0.0042, 10), color);                                       // ficha banana
  const g1 = A.clone().addScaledVector(d, 0.09), g2 = A.clone().addScaledVector(d, 0.1);
  S.p(cylBetween(a, g1.toArray(), 0.0048, 12), color);                                  // mango
  S.p(cylBetween(g1.toArray(), g2.toArray(), 0.0075, 12), color);                       // guardamano
  S.w(cylBetween(g2.toArray(), b, 0.0011, 6), K.chrome);                                // punta
  const F = V3(...from), up = F.clone().add(V3(0, 0.025, 0));
  const mid = F.clone().lerp(A, 0.5); mid.y = Math.min(F.y, A.y) + 0.004;
  const back = A.clone().addScaledVector(d, -0.03);
  S.r(tubePath(curvePts([F.toArray(), up.toArray(), mid.toArray(), back.toArray(), a], 40), 0.0017, 6), color);
}
/** Estación de soldado: gabinete, panel con display encendido (350 °C) y perilla. */
function solderStation(S) {
  const K = S.K, w = 0.13, h = 0.095, d = 0.16;
  S.p(rboxG(w, h, d, 0.008, 2), 'grisOscuro', trs(0, h / 2 + 0.004, 0));
  for (const [x, z] of [[-0.05, -0.06], [0.05, -0.06], [-0.05, 0.06], [0.05, 0.06]]) S.r(cylY(0.007, 0.007, 0.004, x, 0, z, 8), 'negro');
  const yc = h / 2 + 0.004;
  S.a(new THREE.PlaneGeometry(0.12, 0.08), 'soldador', trs(0, yc, d / 2 + 0.0006));
  S.a(new THREE.PlaneGeometry(0.068, 0.022), 'soldadorDisplay', trs(0, yc + 0.02, d / 2 + 0.0012), null, true);
  S.p(cylZ(0.011, 0.012, 0, yc - 0.021, d / 2 + 0.006, 16), 'negro');
  S.p(boxMinMax(-0.0015, yc - 0.017, d / 2 + 0.012, 0.0015, yc - 0.008, d / 2 + 0.0128), 'blanco');
  S.p(rboxG(0.012, 0.008, 0.006, 0.0015), 'rojo', trs(-0.046, yc - 0.024, d / 2 + 0.002));
  S.w(cylZ(0.0065, 0.012, 0.042, yc - 0.022, d / 2 + 0.005, 10), K.steelGrey);       // ficha del lápiz
  return { plug: [0.042, yc - 0.022, d / 2 + 0.011] };
}
/** Soporte de espiral con esponja y el lápiz soldador apoyado (mango hacia el técnico). */
function ironHolder(S) {
  const K = S.K;
  S.p(rboxG(0.08, 0.022, 0.13, 0.006, 1), 'negro', trs(0, 0.011, 0));
  S.p(boxMinMax(-0.036, 0.022, 0.012, -0.004, 0.031, 0.056), 'amarillo');              // esponja
  S.w(cylY(0.018, 0.018, 0.018, 0.02, 0.022, 0.034, 14), K.brass);                      // virulana de bronce
  const a = [0, 0.04, -0.045], b = [0, 0.125, 0.04];
  S.w(cylBetween([0, 0.022, -0.05], [0, 0.045, -0.05], 0.007, 10), K.chrome);
  S.raw(xf(tubePath(helixPts(0.016, 0, 0.12, 9, 8), 0.0015, 5), alongM(a, b)), K.chrome);
  const A = V3(...a), d = V3(...b).sub(A).normalize(), p = (t) => A.clone().addScaledVector(d, t).toArray();
  S.w(cylBetween(p(0.006), p(0.03), 0.0018, 8), K.stainless);                          // punta
  S.w(cylBetween(p(0.03), p(0.09), 0.0042, 10), K.stainless);                          // vaina
  S.p(cylBetween(p(0.09), p(0.2), 0.0115, 14), 'azul');                                // mango
  S.r(cylBetween(p(0.1), p(0.15), 0.0128, 14), 'negro');                               // empuñadura
  return { cableStart: p(0.2), dir: d };
}
/** Mate con bombilla y termo (sobre la tapa, en un rincón). */
function mateSet(S, tx, tz, mx, mz, y) {
  const K = S.K;
  S.w(cylY(0.046, 0.046, 0.25, tx, y + 0.012, tz, 24), K.stainless);                   // termo
  S.p(cylY(0.047, 0.047, 0.012, tx, y, tz, 24), 'negro');
  S.p(cylY(0.04, 0.036, 0.05, tx, y + 0.262, tz, 20), 'negro');                         // tapón cebador
  S.p(boxMinMax(tx + 0.02, y + 0.29, tz - 0.008, tx + 0.05, y + 0.302, tz + 0.008), 'negro');
  S.p(latheG([[0, 0], [0.024, 0.003], [0.037, 0.022], [0.039, 0.045], [0.033, 0.07], [0.026, 0.083], [0.0275, 0.09], [0, 0.09]], 20), 'marron', trs(mx, y, mz));
  S.p(cylY(0.026, 0.026, 0.002, mx, y + 0.0885, mz, 16), 'verde');                     // yerba
  S.w(cylBetween([mx + 0.006, y + 0.05, mz], [mx + 0.03, y + 0.16, mz - 0.01], 0.0028, 8), K.chrome);  // bombilla
}

/**
 * Banco de trabajo del técnico: tapa de tablas gastadas (madera, manchas de aceite y soldador),
 * estructura de perfiles 40 × 40 pintados, cajonera colgante de 3 cajones (uno abierto), morsa con
 * un caño agarrado, lámpara articulada con lupa, multímetro con puntas, estación de soldado con
 * soporte, motor de lavarropas desarmado (estator + rotor + tapa + carbones), plaqueta sobre
 * manta de silicona, gavetas organizadoras, mate y termo, estante inferior con caja, balde y
 * alargue, y alfombra antifatiga al pie (sobresale hacia +Z: ver userData.bounds / mat).
 * Frente (técnico) +Z; el dorso (−Z) va contra la pared y no tiene nada que sobresalga.
 */
export function makeWorkbench(M, { length = 2.0, depth = 0.65, h = 0.9, seed = 1 } = {}) {
  const K = kitOf(M), r = rnd(seed);
  const L = clamp(num(length, 2), 1.5, 3.2), D = clamp(num(depth, 0.65), 0.55, 0.9), H = clamp(num(h, 0.9), 0.78, 1.05);
  const group = new THREE.Group();
  group.name = 'bancoTrabajo';
  const S = new Shop(K, 'banco'), GP = K.greyPaint, big = L >= 1.8;
  const topT = 0.04, yT = H - topT, lx = L / 2 - 0.06, lz = D / 2 - 0.05, q = 0.02;   // q = medio perfil

  // ---------------------------------------------------------------- tapa de tablas
  const nP = Math.max(3, Math.round(D / 0.16)), pw = D / nP;
  for (let i = 0; i < nP; i++) {
    const z0 = -D / 2 + i * pw;
    S.wv(rboxG(L, topT - r.range(0, 0.0012), pw - 0.003, 0.004, 1), K.woodRustic, trs(0, yT + topT / 2, z0 + pw / 2), r.range(0, 5), r.range(0, 5));
  }
  S.fx(new THREE.PlaneGeometry(L - 0.01, D - 0.01), K.stain, trs(0, H + 0.0006, 0, -HPI, 0, 0), true);

  // ---------------------------------------------------------------- estructura de perfiles
  const legsX = L > 2.3 ? [-lx, 0, lx] : [-lx, lx];
  for (const x of legsX) for (const z of [-lz, lz]) {
    S.box(GP, x - q, 0.012, z - q, x + q, yT, z + q);
    S.r(cylY(0.024, 0.024, 0.012, x, 0, z, 12), 'negro');                              // patas niveladoras
  }
  for (const z of [-lz, lz]) {
    S.box(GP, -lx + q, yT - 0.04, z - q, lx - q, yT, z + q);                              // largueros superiores
    S.box(GP, -lx + q, 0.12, z - q, lx - q, 0.16, z + q);                                 // largueros inferiores
  }
  for (const x of [-lx, lx]) {
    S.box(GP, x - q, yT - 0.04, -lz + q, x + q, yT, lz - q);
    S.box(GP, x - q, 0.12, -lz + q, x + q, 0.16, lz - q);
  }
  const ys = 0.178;                                                                       // estante inferior (tablas)
  for (let i = 0; i < 3; i++) {
    const zz0 = -lz - q + i * ((2 * lz + 2 * q) / 3);
    S.wv(boxMinMax(-lx + q + 0.002, 0.16, zz0 + 0.002, lx - q - 0.002, ys, zz0 + (2 * lz + 2 * q) / 3 - 0.002), K.woodRustic, null, r.range(0, 5), r.range(0, 5));
  }

  // ---------------------------------------------------------------- cajonera colgante (3 cajones, el del medio abierto)
  const cw = 0.46, cx1 = lx - q, cx0 = cx1 - cw, cxm = (cx0 + cx1) / 2, cyT = yT - 0.04, cyB = cyT - 0.36, czB = -lz + q, czF = lz + q;
  S.box(GP, cx0, cyB, czB, cx0 + 0.012, cyT, czF - 0.02);
  S.box(GP, cx1 - 0.012, cyB, czB, cx1, cyT, czF - 0.02);
  S.box(GP, cx0, cyB, czB, cx1, cyB + 0.012, czF - 0.02);
  S.box(GP, cx0, cyB, czB, cx1, cyT, czB + 0.01);
  const dh = [0.1, 0.11, 0.122], labels = ['cajonTornillos', 'cajonTerminales', 'cajonCarbones'];
  let yy = cyT - 0.006;
  dh.forEach((hh, i) => {
    const y1 = yy, y0 = yy - hh, ym = (y0 + y1) / 2;
    yy = y0 - 0.006;
    const open = i === 1 ? 0.15 : 0, fz = czF + open;
    S.w(rboxG(cw - 0.014, hh, 0.02, 0.004, 1), GP, trs(cxm, ym, fz - 0.01));            // frente
    S.w(rboxG(0.15, 0.012, 0.016, 0.004, 1), K.aluminumGrey, trs(cxm, ym - hh * 0.18, fz + 0.008));   // tirador
    for (const sx of [-1, 1]) S.w(boxMinMax(cxm + sx * 0.068 - 0.005, ym - hh * 0.18 - 0.006, fz, cxm + sx * 0.068 + 0.005, ym - hh * 0.18 + 0.006, fz + 0.008), K.aluminumGrey);
    S.w(boxMinMax(cxm - 0.046, y1 - 0.034, fz, cxm + 0.046, y1 - 0.01, fz + 0.0022), K.chrome);   // portaetiqueta
    S.a(new THREE.PlaneGeometry(0.086, 0.02), labels[i], trs(cxm, y1 - 0.022, fz + 0.0024));
    if (open) {
      const bz1 = fz - 0.02, bz0 = bz1 - (czF - czB - 0.06), bx0 = cx0 + 0.016, bx1 = cx1 - 0.016, by0 = y0 + 0.008, by1 = y1 - 0.012;
      S.box(GP, bx0, by0, bz0, bx1, by0 + 0.006, bz1);
      S.box(GP, bx0, by0, bz0, bx0 + 0.006, by1, bz1);
      S.box(GP, bx1 - 0.006, by0, bz0, bx1, by1, bz1);
      S.box(GP, bx0, by0, bz0, bx1, by1, bz0 + 0.006);
      for (let k = 1; k < 3; k++) S.box(GP, bx0 + k * (bx1 - bx0) / 3 - 0.002, by0, bz1 - 0.14, bx0 + k * (bx1 - bx0) / 3 + 0.002, by0 + 0.05, bz1);   // divisores
      const cols = ['#d42a20', '#2554a8', '#f1b512'];
      for (let k = 0; k < 3; k++) for (let n = 0; n < 16; n++) {     // terminales aislados de colores
        const x = bx0 + (k + 0.5) * (bx1 - bx0) / 3 + r.range(-0.05, 0.05), z = bz1 - 0.07 + r.range(-0.055, 0.055);
        S.inst(unitBoxGeo(), K.inst, trs(x, by0 + 0.006 + r.range(0, 0.008), z, r.range(-0.3, 0.3), r() * TAU, HPI, 0.0055, 0.022, 0.0055), cols[k]);
      }
      scatterScrews(S, r, 14, bx0 + 0.02, bx1 - 0.02, bz0 + 0.03, bz1 - 0.16, by0 + 0.006, K.steelGrey);
    }
  });

  // ---------------------------------------------------------------- morsa (borde delantero izquierdo)
  const vx = -L / 2 + 0.3;
  S.in(M4(vx, H, D / 2 - 0.064), () => benchVise(S));

  // ---------------------------------------------------------------- gavetas organizadoras (fondo izquierdo, 2 hileras)
  const nb = clamp(Math.floor((L * 0.34) / 0.108), 3, 8), bcols = ['#1f4e9c', '#c41f1c', '#f1b512'];
  for (let i = 0; i < nb; i++) {
    const bxp = -L / 2 + 0.085 + i * 0.108, bzp = -D / 2 + 0.1, col = bcols[i % 3];
    S.inst(binGeo(), K.inst, trs(bxp, H, bzp), col);
    S.inst(binGeo(), K.inst, trs(bxp, H + 0.0752, bzp - 0.004), bcols[(i + 1) % 3]);
    for (let k = 0; k < 7; k++) S.inst(screwGeo(), K.steelGrey, trs(bxp + r.range(-0.035, 0.035), H + 0.005, bzp + r.range(-0.02, 0.05), r.range(-0.3, 0.3), r() * TAU, HPI - 0.13));
    for (let k = 0; k < 5; k++) S.inst(unitBoxGeo(), K.inst, trs(bxp + r.range(-0.035, 0.035), H + 0.0772, bzp + r.range(-0.01, 0.05), 0, r() * TAU, HPI, 0.005, 0.02, 0.005), r.pick(['#d42a20', '#2554a8', '#f1b512', '#c9a44a']));
  }

  // ---------------------------------------------------------------- motor de lavarropas desarmado (centro izquierda)
  const mx = -L / 2 + 0.6 + (big ? 0.05 : 0);
  S.in(M4(mx, H, 0.06, 0, 0.25, 0), () => washerMotor(S, { open: true }));
  S.in(M4(mx + 0.25, H, 0.2, 0, -0.12, 0), () => motorRotor(S));
  S.w(latheG([[0, 0], [0.054, 0], [0.055, 0.012], [0.043, 0.028], [0.017, 0.035], [0, 0.037]], 20), K.aluminumGrey, trs(mx - 0.02, H, 0.21, 0, 0.4, 0));   // tapa sacada
  for (let k = 0; k < 2; k++) {                                                                 // carbones sueltos
    const x = mx + 0.13 + k * 0.03, z = 0.25 + k * 0.012;
    S.p(rboxG(0.012, 0.01, 0.022, 0.002), 'negro', trs(x, H + 0.005, z, 0, k * 0.6, 0));
    S.w(cylBetween([x, H + 0.003, z + 0.011], [x + 0.02, H + 0.0025, z + 0.03], 0.0012, 5), K.copper);
  }
  S.w(latheG([[0, 0], [0.05, 0.001], [0.066, 0.012], [0.07, 0.026], [0.067, 0.026], [0.063, 0.014], [0.048, 0.004], [0, 0.004]], 24), K.stainless, trs(mx - 0.2, H, -0.06));   // bandeja magnética
  scatterScrews(S, r, 9, mx - 0.24, mx - 0.16, -0.09, -0.03, H + 0.004, K.steelGrey);
  scatterScrews(S, r, 4, mx - 0.05, mx + 0.25, 0.2, 0.28, H, K.steelGrey);

  // ---------------------------------------------------------------- plaqueta bajo la lupa + lámpara
  const px = big ? 0.12 : 0.05, pz = -0.08, tilt = 0.4;
  S.r(rboxG(0.36, 0.004, 0.26, 0.0015), 'azul', trs(px, H + 0.002, pz + 0.02));                // manta de silicona
  S.in(M4(px, H + 0.004, pz, 0, 0.08, 0), () => pcbBoard(S, r, 0.2, 0.13));
  const lamp = magnifierLamp(S, [px + 0.26, H, -D / 2 + 0.1], [px, H + 0.33, pz + Math.tan(tilt) * 0.33], tilt);

  // ---------------------------------------------------------------- multímetro y puntas
  const mF = M4(px + 0.33, H, 0.12, 0, -0.32, 0);
  let jacks = null;
  S.in(mF, () => {
    const j = multimeter(S);
    jacks = { com: S.pt(...j.com).toArray(), red: S.pt(...j.red).toArray() };
  });
  testProbe(S, jacks.red, [px + 0.2, H + 0.0049, 0.02], [px + 0.075, H + 0.021, pz + 0.03], 'rojo');
  testProbe(S, jacks.com, [px + 0.23, H + 0.0049, 0.14], [px + 0.12, H + 0.006, 0.1], 'negro');

  // ---------------------------------------------------------------- estación de soldado, soporte y estaño
  const sx = big ? L / 2 - 0.36 : L / 2 - 0.14;
  let plug = null;
  S.in(M4(sx, H, -D / 2 + 0.13, 0, -0.15, 0), () => { const s = solderStation(S); plug = S.pt(...s.plug).toArray(); });
  let iron = null;
  S.in(M4(sx + 0.02, H, 0.1, 0, 0.35, 0), () => { const ih = ironHolder(S); iron = S.pt(...ih.cableStart); });
  S.r(tubePath(curvePts([iron.toArray(), [iron.x + 0.02, iron.y + 0.02, iron.z + 0.05], [iron.x + 0.06, H + 0.005, iron.z + 0.02], [plug[0] + 0.05, H + 0.005, plug[2] + 0.06], [plug[0] + 0.01, plug[1], plug[2] + 0.03], plug], 48), 0.0024, 6), 'negro');
  const spx = px + 0.33, spz = -0.06;                                                           // carrete de estaño
  S.p(cylY(0.03, 0.03, 0.004, spx, H, spz, 20), 'grisClaro');
  S.w(cylY(0.024, 0.024, 0.02, spx, H + 0.004, spz, 20), K.stainless);
  S.p(cylY(0.03, 0.03, 0.004, spx, H + 0.024, spz, 20), 'grisClaro');
  S.w(tubePath(curvePts([[spx + 0.024, H + 0.014, spz], [spx + 0.05, H + 0.006, spz + 0.02], [px + 0.1, H + 0.002, pz + 0.06]], 20), 0.0009, 5), K.stainless);

  // ---------------------------------------------------------------- mate y termo (rincón del fondo derecho)
  if (big) mateSet(S, L / 2 - 0.1, -D / 2 + 0.09, L / 2 - 0.2, -D / 2 + 0.24, H);

  // ---------------------------------------------------------------- estante inferior: caja con bombas viejas, balde, alargue
  S.in(M4(-L / 2 + 0.46, ys, 0.0, 0, 0.06, 0), () => {
    cardBox(S, r, 0.38, 0.2, 0.3, { open: true });
    S.in(M4(-0.08, 0.004, 0.02, 0, 0.3, 0), () => drainPump(S));
    S.in(M4(0.09, 0.004, -0.04, 0, -0.5, 0), () => drainPump(S));
  });
  S.p(latheG([[0, 0], [0.11, 0], [0.13, 0.25], [0.125, 0.25], [0.105, 0.006], [0, 0.006]], 28), 'azul', trs(big ? -0.02 : -0.08, ys, 0.02));   // balde
  S.w(at(torG(0.13, 0.0022, 5, 20, PI), big ? -0.02 : -0.08, ys + 0.25, 0.02, 0, 0, 0), K.chrome);
  for (let k = 0; k < 5; k++) S.r(at(torG(0.12 - k * 0.003, 0.0045, 5, 28), cxm, ys + 0.0045 + k * 0.0085, 0.0, HPI, 0, 0), 'naranja');   // alargue enrollado

  // ---------------------------------------------------------------- alfombra antifatiga al pie (bordes biselados amarillos)
  const mw = Math.min(0.9, L * 0.5), md = 0.6, mt = 0.014, bw = 0.035, mxc = big ? 0.05 : 0;
  const mx0 = mxc - mw / 2, mx1 = mxc + mw / 2, mz0 = D / 2 - 0.03, mz1 = mz0 + md;
  S.box(K.antiFatigue, mx0 + bw, 0, mz0 + bw, mx1 - bw, mt, mz1 - bw);
  const prof = [[0, 0], [bw, 0], [bw, mt], [0, 0.0025]];
  S.r(at(polyExtrude(prof, mx0, mx1), 0, 0, mz1, 0, HPI, 0), 'amarillo');
  S.r(at(polyExtrude(prof, -mx1, -mx0), 0, 0, mz0, 0, -HPI, 0), 'amarillo');
  S.r(at(polyExtrude(prof, mz0, mz1), mx0, 0, 0), 'amarillo');
  S.r(at(polyExtrude(prof, -mz1, -mz0), mx1, 0, 0, 0, PI, 0), 'amarillo');

  return finish(group, S, {
    type: 'workbench', size: { w: L, h: H, d: D }, topY: H, seed,
    mat: { x0: mx0, x1: mx1, z0: mz0, z1: mz1, h: mt },
    lights: [lamp.light],
  });
}

// =====================================================================
// 2. PANEL PERFORADO CON HERRAMIENTAS
// =====================================================================
const TW_ZF = 0.025;           // cara del tablero (el dorso del conjunto queda en z = −0,025)
const PEG_P = 0.0254;          // paso de la grilla de agujeros (1")
// Siluetas (coordenadas del tablero, metros): rectángulo, círculo, trazo redondeado y polígono
const silR = (x0, y0, x1, y1) => ({ t: 'r', x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) });
const silC = (x, y, r) => ({ t: 'c', x, y, r });
const silL = (x0, y0, x1, y1, r) => ({ t: 'l', x0, y0, x1, y1, r });
const silP = (pts) => ({ t: 'p', pts });

/** Gancho de alambre cromado (sale del agujero, sube apenas y termina con la punta levantada). */
function peg(S, x, y, len = 0.055) {
  const z = TW_ZF;
  S.raw(tubePath(curvePts([[x, y, z - 0.004], [x, y, z + 0.008], [x, y + 0.003, z + len * 0.6], [x, y + 0.006, z + len], [x, y + 0.014, z + len + 0.006]], 10), 0.0022, 6, true), S.K.chrome);
}

// ---------------------------------------------------------------- llaves combinadas (instancias)
/** Llave combinada de 13 mm (largo 0,17 m) en el plano XY: centro del anillo en el origen, boca abierta hacia −Y. */
const wrenchGeo = () => geoCached('llaveCombinada', () => {
  const Rh = 0.0175, yH = -0.1505, hw1 = 0.0055, hw2 = 0.0068, jw = 0.0065, phi = -HPI - 0.26;
  const yA = -Math.sqrt(0.0135 * 0.0135 - hw1 * hw1) + 0.001, yB = yH + Math.sqrt(Rh * Rh - hw2 * hw2);
  const d = [Math.cos(phi), Math.sin(phi)], p = [-Math.sin(phi), Math.cos(phi)], half = Math.asin(jw / Rh);
  const aR = Math.atan2(yB - yH, hw2), aL = Math.atan2(yB - yH, -hw2);
  const C = (a, b) => [a * p[0] + b * d[0], yH + a * p[1] + b * d[1]];
  const pts = [[hw1, yA], ...arcPts(0, yH, Rh, aR, phi + half, 12), C(jw, -0.001), C(0, -0.0035), C(-jw, -0.001), ...arcPts(0, yH, Rh, phi - half, aL - TAU, 12), [-hw1, yA]];
  return mergeG([polyExtrude(pts, -0.0022, 0.0022), at(hollowCyl(0.0075, 0.0135, 0.0062, 20), 0, 0, 0, HPI, 0, 0)]);
});
/** Juego de llaves combinadas en escala colgadas del anillo. Devuelve siluetas. */
function twWrenches(S, x0, yPeg, sizes) {
  const sil = [];
  sizes.forEach(([, L], i) => {
    const s = L / 0.17, x = x0 + i * 0.046, yc = yPeg - (0.0075 * s - 0.0022);
    peg(S, x, yPeg, 0.045);
    S.inst(wrenchGeo(), S.K.chrome, trs(x, yc, TW_ZF + 0.0065, 0, 0, 0, s, s, s));
    sil.push(silC(x, yc, 0.0135 * s), silL(x, yc - 0.01 * s, x, yc - 0.15 * s, 0.0068 * s), silC(x, yc - 0.1505 * s, 0.0175 * s));
  });
  return sil;
}

// ---------------------------------------------------------------- destornilladores (instancias) en su porta
const sdHandleGeo = () => geoCached('destHandle', () => latheG([[0.0035, 0], [0.0065, 0.004], [0.011, 0.012], [0.0135, 0.025], [0.015, 0.07], [0.0145, 0.09], [0.0115, 0.098], [0.004, 0.1], [0, 0.1004]], 12));
const sdGripGeo = () => geoCached('destGrip', () => latheG([[0.0136, 0.03], [0.0156, 0.034], [0.0159, 0.062], [0.0153, 0.068]], 12));
const sdShaftGeo = () => geoCached('destCana', () => { const g = cylG(0.0028, 0.0028, 1, 8); g.translate(0, -0.5, 0); return g; });
const sdTipGeo = () => geoCached('destPunta', () => mergeG([at(boxG(0.0058, 0.01, 0.0011), 0, -0.005, 0), at(cylG(0.0028, 0.0016, 0.004, 8), 0, 0.002, 0)]));
function twScrewdrivers(S, x0, yR, n, r) {
  const K = S.K, sil = [], step = 0.054, x1 = x0 + (n - 1) * step;
  S.box(K.steelBlack, x0 - 0.03, yR - 0.003, TW_ZF + 0.003, x1 + 0.03, yR, TW_ZF + 0.038);        // porta (fleje)
  for (const x of [x0 - 0.012, x1 + 0.012]) peg(S, x, yR - 0.0052, 0.045);
  const cols = [['rojo', 'negro'], ['amarillo', 'negro'], ['rojo', 'amarillo'], ['azul', 'negro']];
  for (let i = 0; i < n; i++) {
    const x = x0 + i * step, big = i % 3 !== 2, sc = big ? 1 : 0.8, len = big ? 0.1 + (i % 4) * 0.018 : 0.075;
    const [c1, c2] = cols[i % cols.length], m = M4(x, yR, TW_ZF + 0.02, 0, r.range(-0.4, 0.4), 0, sc, sc, sc);
    S.inst(sdHandleGeo(), K.inst, m, PAL[c1]);
    S.inst(sdGripGeo(), K.inst, m, PAL[c2]);
    S.inst(sdShaftGeo(), K.chrome, trs(x, yR, TW_ZF + 0.02, 0, 0, 0, 1, len, 1));
    S.inst(sdTipGeo(), K.chrome, trs(x, yR - len, TW_ZF + 0.02, 0, r() * PI, 0));
    sil.push(silR(x - 0.016 * sc, yR, x + 0.016 * sc, yR + 0.1 * sc), silR(x - 0.004, yR - len - 0.01, x + 0.004, yR));
  }
  return sil;
}

// ---------------------------------------------------------------- pinzas
const PLIERS = {
  universal: { jaw: [[-0.011, 0], [0.011, 0], [0.0095, -0.03], [0.0065, -0.058], [-0.0065, -0.058], [-0.0095, -0.03]], grip: 'rojo' },
  punta: { jaw: [[-0.0095, 0], [0.0095, 0], [0.0045, -0.065], [0.0018, -0.085], [-0.0018, -0.085], [-0.0045, -0.065]], grip: 'amarillo' },
  alicate: { jaw: [[-0.012, 0], [0.012, 0], [0.0115, -0.022], [0.005, -0.04], [-0.005, -0.04], [-0.0115, -0.022]], grip: 'azul' },
  pelacables: { jaw: [[-0.01, 0], [0.01, 0], [0.008, -0.05], [0.004, -0.07], [-0.004, -0.07], [-0.008, -0.05]], grip: 'naranja' },
};
/** Pinza colgada del eje (mangos arriba abiertos, mandíbulas abajo). Devuelve siluetas. */
function twPliers(S, kind, x, yp) {
  const K = S.K, P = PLIERS[kind], z = TW_ZF + 0.012;
  S.w(at(polyExtrude(P.jaw, -0.0045, 0.0045, 20), x, yp, z), K.steelGrey);
  const yMin = Math.min(...P.jaw.map((q) => q[1]));
  S.p(boxMinMax(x - 0.0004, yp + yMin + 0.004, z + 0.0045, x + 0.0004, yp - 0.002, z + 0.0052), 'negro');   // línea de cierre
  S.w(cylZ(0.0068, 0.0108, x, yp, z, 14), K.chrome);                                                         // eje
  const sil = [silP(P.jaw.map(([px, py]) => [x + px, yp + py])), silC(x, yp, 0.012)];
  for (const s of [-1, 1]) {
    const core = curvePts([[x + s * 0.003, yp + 0.004, z], [x + s * 0.008, yp + 0.03, z]], 4);
    S.w(tubePath(core, 0.0042, 8), K.steelGrey);
    const grip = curvePts([[x + s * 0.008, yp + 0.03, z], [x + s * 0.014, yp + 0.07, z], [x + s * 0.02, yp + 0.11, z], [x + s * 0.024, yp + 0.138, z]], 16);
    S.r(tubePath(grip, 0.0068, 10, true), P.grip);
    sil.push(silL(x + s * 0.004, yp + 0.005, x + s * 0.012, yp + 0.06, 0.006), silL(x + s * 0.012, yp + 0.06, x + s * 0.024, yp + 0.138, 0.0075));
  }
  peg(S, x, yp + 0.014, 0.05);
  return sil;
}

// ---------------------------------------------------------------- martillos
function twClawHammer(S, x, yH) {
  const K = S.K, z = TW_ZF + 0.008 + 0.013;
  S.w(cylX(0.0145, 0.038, x - 0.049, yH, z, 18), K.steelGrey);                          // cuello de la boca
  S.w(cylX(0.0152, 0.004, x - 0.07, yH, z, 18), K.chrome);                              // boca pulida
  S.w(rboxG(0.044, 0.035, 0.026, 0.004), K.steelGrey, trs(x - 0.008, yH, z));          // ojo
  S.w(at(polyExtrude([[0.012, 0.0165], [0.04, 0.013], [0.066, 0.004], [0.073, -0.006], [0.047, -0.002], [0.012, -0.0165]], -0.011, 0.011, 20), x, yH, z), K.steelGrey);   // uña
  S.p(rboxG(0.026, 0.2, 0.02, 0.006), 'amarillo', trs(x, yH - 0.115, z));              // mango de fibra
  S.r(rboxG(0.032, 0.115, 0.026, 0.009, 2), 'negro', trs(x, yH - 0.255, z));           // empuñadura
  for (const dx of [-0.032, 0.026]) peg(S, x + dx, yH - 0.0197, 0.05);
  return [silR(x - 0.073, yH - 0.0185, x + 0.074, yH + 0.0185), silR(x - 0.017, yH - 0.315, x + 0.017, yH)];
}
function twBallHammer(S, x, yH) {
  const K = S.K, z = TW_ZF + 0.008 + 0.012;
  S.w(cylX(0.0125, 0.07, x - 0.02, yH, z, 18), K.steelGrey);
  S.w(cylX(0.0132, 0.004, x - 0.056, yH, z, 18), K.chrome);
  S.w(at(sphG(0.0128, 14, 10), x + 0.03, yH, z), K.steelGrey);
  S.wv(rboxG(0.024, 0.29, 0.018, 0.007, 2), K.woodRustic, trs(x, yH - 0.13, z), 1.7, 0.3);   // cabo de madera
  S.p(boxMinMax(x - 0.009, yH + 0.012, z - 0.004, x + 0.009, yH + 0.0136, z + 0.004), 'grisOscuro');  // cuña
  for (const dx of [-0.03, 0.022]) peg(S, x + dx, yH - 0.0147, 0.05);
  return [silR(x - 0.059, yH - 0.016, x + 0.045, yH + 0.016), silR(x - 0.015, yH - 0.28, x + 0.015, yH)];
}

// ---------------------------------------------------------------- sierra de arco
function twHacksaw(S, x0, yb) {
  const K = S.K, z = TW_ZF + 0.008 + 0.013, xs0 = x0 + 0.02, xs1 = x0 + 0.33, top = yb + 0.085;
  const path = curvePts([[xs0 - 0.012, yb - 0.004, z], [xs0 - 0.012, top - 0.02, z], [xs0 - 0.006, top - 0.004, z], [xs0 + 0.02, top, z], [xs1 - 0.02, top, z], [xs1 + 0.006, top - 0.004, z], [xs1 + 0.012, top - 0.02, z], [xs1 + 0.012, yb + 0.02, z]], 48);
  S.p(tubePath(path, 0.006, 8, true), 'azul');
  S.w(boxMinMax(xs0 - 0.01, yb - 0.006, z - 0.00035, xs1 + 0.01, yb + 0.006, z + 0.00035), K.steelGrey);   // hoja
  S.w(boxMinMax(xs0 - 0.03, yb - 0.008, z - 0.002, xs0 - 0.012, yb + 0.008, z + 0.002), K.chrome);           // mariposa
  const hp = [[0.005, 0.03], [0.03, 0.03], [0.09, -0.02], [0.1, -0.065], [0.075, -0.075], [0.04, -0.03], [0.005, -0.012]];
  S.p(at(polyExtrude(hp, -0.013, 0.013, 24), xs1, yb, z), 'negro');
  for (const x of [x0 + 0.1, x0 + 0.25]) peg(S, x, top - 0.0082, 0.05);
  return [silL(xs0 - 0.012, yb, xs0 - 0.012, top, 0.007), silL(xs0 - 0.012, top, xs1 + 0.012, top, 0.007), silL(xs1 + 0.012, top, xs1 + 0.012, yb, 0.007),
    silR(xs0 - 0.03, yb - 0.007, xs1, yb + 0.007), silP(hp.map(([px, py]) => [xs1 + px, yb + py]))];
}

// ---------------------------------------------------------------- nivel de burbuja (40 cm)
function twLevel(S, xc, yc, len = 0.4) {
  const K = S.K, z = TW_ZF + 0.008 + 0.0125;
  S.w(rboxG(len - 0.024, 0.056, 0.025, 0.003, 1), K.aluminumGrey, trs(xc, yc, z));
  S.pbox('amarillo', xc - len / 2 + 0.02, yc - 0.02, z + 0.0125, xc + len / 2 - 0.02, yc + 0.02, z + 0.0132);
  for (const sx of [-1, 1]) S.r(rboxG(0.014, 0.06, 0.028, 0.004), 'rojo', trs(xc + sx * (len / 2 - 0.007), yc, z));
  for (const [dx, vert] of [[0, false], [-len * 0.36, true], [len * 0.36, true]]) {
    S.pbox('negro', xc + dx - 0.019, yc - 0.011, z + 0.0132, xc + dx + 0.019, yc + 0.011, z + 0.0136);
    const g = vert ? cylG(0.0052, 0.0052, 0.03, 10) : at(cylG(0.0052, 0.0052, 0.03, 10), 0, 0, 0, 0, 0, HPI);
    S.p(at(g, xc + dx, yc, z + 0.012), 'verdeGas');
    S.p(at(sphG(0.0022, 8, 6), xc + dx + (vert ? 0 : 0.001), yc + (vert ? 0.002 : 0.0035), z + 0.0172), 'blanco');   // burbuja
  }
  S.p(cylZ(0.006, 0.0008, xc + len / 2 - 0.05, yc, z + 0.0134, 14), 'negro');   // agujero para colgar
  for (const sx of [-1, 1]) peg(S, xc + sx * len * 0.35, yc - 0.0302, 0.05);
  return [silR(xc - len / 2, yc - 0.03, xc + len / 2, yc + 0.03)];
}

// ---------------------------------------------------------------- cinta métrica, corta-caños, abocardador, trincheta, pinza amperométrica
function twTapeMeasure(S, x, y) {
  const K = S.K, zc = TW_ZF + 0.004 + 0.018;
  S.p(rboxG(0.068, 0.068, 0.036, 0.013, 2), 'amarillo', trs(x, y, zc));
  S.r(cylZ(0.029, 0.003, x, y, zc + 0.017, 24), 'negro');
  S.a(new THREE.CircleGeometry(0.024, 24), 'cinta', trs(x, y, zc + 0.0188));
  S.p(rboxG(0.012, 0.018, 0.01, 0.003), 'rojo', trs(x + 0.022, y + 0.03, zc + 0.012));   // traba
  S.w(boxMinMax(x - 0.028, y - 0.04, zc - 0.006, x - 0.018, y - 0.033, zc + 0.012), K.brass);  // gancho de la cinta
  S.w(boxMinMax(x - 0.014, y - 0.02, TW_ZF + 0.002, x + 0.014, y + 0.03, TW_ZF + 0.0035), K.chrome);   // clip de cinturón
  peg(S, x, y + 0.022, 0.045);
  return [silR(x - 0.037, y - 0.037, x + 0.037, y + 0.037)];
}
function twTubeCutter(S, x, y) {
  const K = S.K, z = TW_ZF + 0.012;
  const C = [[0, 0], [0.066, 0], [0.066, 0.05], [0, 0.05], [0, 0.034], [0.05, 0.034], [0.05, 0.016], [0, 0.016]];
  S.p(at(polyExtrude(C, -0.009, 0.009, 10), x, y, z), 'naranja');
  S.p(cylX(0.0095, 0.034, x + 0.083, y + 0.025, z, 20), 'grisOscuro');                    // perilla de avance
  S.w(cylZ(0.0085, 0.0024, x + 0.043, y + 0.025, z, 18), K.chrome);                      // cuchilla
  for (const yy of [y + 0.02, y + 0.03]) S.w(cylZ(0.0035, 0.016, x + 0.008, yy, z, 10), K.chrome);   // rodillos
  peg(S, x + 0.025, y + 0.0318, 0.045);
  return [silR(x - 0.003, y - 0.003, x + 0.1, y + 0.053)];
}
function twFlaringBar(S, x0, y) {
  const K = S.K, z = TW_ZF + 0.006 + 0.006, len = 0.2;
  S.w(rboxG(len, 0.022, 0.012, 0.002), K.chrome, trs(x0 + len / 2, y + 0.0115, z));
  S.w(rboxG(len, 0.022, 0.012, 0.002), K.chrome, trs(x0 + len / 2, y - 0.0115, z));
  [0.0024, 0.0032, 0.004, 0.0048, 0.0064, 0.008].forEach((rr, i) => S.p(cylZ(rr, 0.0006, x0 + 0.03 + i * 0.027, y, z + 0.006, 14), 'negro'));
  for (const xx of [x0 + 0.008, x0 + len - 0.008]) {
    S.w(cylZ(0.003, 0.03, xx, y, z + 0.006, 8), K.steelGrey);
    S.w(boxMinMax(xx - 0.016, y - 0.003, z + 0.016, xx + 0.016, y + 0.003, z + 0.02), K.chrome);   // mariposa
  }
  for (const xx of [x0 + 0.04, x0 + len - 0.04]) peg(S, xx, y - 0.0257, 0.045);
  return [silR(x0 - 0.004, y - 0.026, x0 + len + 0.004, y + 0.026)];
}
function twFlaringYoke(S, x, y0) {
  const K = S.K, z = TW_ZF + 0.006 + 0.008;
  const U = [[-0.035, 0], [-0.024, 0], [-0.024, 0.058], [0.024, 0.058], [0.024, 0], [0.035, 0], [0.035, 0.072], [-0.035, 0.072]];
  S.w(at(polyExtrude(U, -0.008, 0.008, 10), x, y0, z), K.steelGrey);
  S.w(cylY(0.0055, 0.0055, 0.1, x, y0 + 0.012, z, 10), K.chrome);                       // husillo
  S.w(cylY(0.0055, 0.0004, 0.012, x, y0, z, 12), K.brass);                               // cono
  S.w(cylX(0.004, 0.085, x, y0 + 0.112, z, 8), K.chrome);                               // manija en T
  peg(S, x - 0.012, y0 + 0.058 - 0.0024, 0.045);
  return [silR(x - 0.038, y0 - 0.003, x + 0.038, y0 + 0.075), silL(x - 0.042, y0 + 0.112, x + 0.042, y0 + 0.112, 0.005), silL(x, y0, x, y0 + 0.112, 0.006)];
}
function twUtilityKnife(S, x, y) {
  const K = S.K, z = TW_ZF + 0.006 + 0.007;
  S.p(rboxG(0.026, 0.15, 0.014, 0.005, 1), 'amarillo', trs(x, y, z));
  S.r(rboxG(0.02, 0.07, 0.003, 0.002), 'negro', trs(x, y - 0.02, z + 0.007));
  S.p(rboxG(0.01, 0.02, 0.006, 0.002), 'negro', trs(x, y + 0.03, z + 0.008));           // botón de avance
  S.w(at(polyExtrude([[-0.006, 0], [0.006, 0], [0.006, 0.012], [-0.006, 0.02]], -0.0004, 0.0004), x, y + 0.075, z), K.chrome);   // filo
  S.p(cylZ(0.004, 0.0006, x, y - 0.06, z + 0.0072, 12), 'negro');
  peg(S, x, y - 0.0582, 0.045);
  return [silR(x - 0.015, y - 0.077, x + 0.015, y + 0.09)];
}
function twClampMeter(S, x, yPeg) {
  const z = TW_ZF + 0.006 + 0.017, jc = yPeg - 0.0173, yb = jc - 0.024 - 0.08;
  S.p(rboxG(0.066, 0.16, 0.034, 0.01, 2), 'amarillo', trs(x, yb, z));
  S.a(new THREE.PlaneGeometry(0.054, 0.081), 'pinzaAmp', trs(x, yb - 0.025, z + 0.0172));
  S.p(at(torG(0.027, 0.0075, 8, 30, TAU * 0.86), x, jc, z, 0, 0, 0.7), 'negro');        // mordazas (abertura a la derecha)
  S.p(rboxG(0.012, 0.04, 0.02, 0.004), 'negro', trs(x - 0.038, yb + 0.05, z));          // gatillo
  peg(S, x, yPeg, 0.05);
  return [silR(x - 0.034, yb - 0.081, x + 0.034, yb + 0.08), silC(x, jc, 0.036)];
}
/** Rollos de cinta en un gancho largo: aisladora negra, teflón, aluminio y PVC gris para los caños. */
function twTapeRolls(S, x, yPeg) {
  const K = S.K;
  peg(S, x, yPeg, 0.15);
  let z = TW_ZF + 0.008;
  for (const [ro, ri, wd, col] of [[0.04, 0.025, 0.05, 'grisClaro'], [0.035, 0.0245, 0.048, null], [0.026, 0.016, 0.019, 'negro'], [0.017, 0.0065, 0.012, 'blanco']]) {
    const g = at(hollowCyl(ri, ro, wd, 28), x, yPeg - (ri - 0.0022), z + wd / 2, HPI, 0, 0);
    if (col) S.p(g, col); else S.w(g, K.aluminumGrey);
    z += wd + 0.002;
  }
  return [];
}
/** Anteojos de seguridad colgados del puente. */
function twGlasses(S, x, yPeg) {
  const K = S.K, z = TW_ZF + 0.03, y = yPeg - 0.022;
  for (const sx of [-1, 1]) S.fx(rboxG(0.058, 0.042, 0.002, 0.012, 2), K.glass, trs(x + sx * 0.032, y, z));
  S.p(rboxG(0.13, 0.008, 0.006, 0.002), 'negro', trs(x, y + 0.022, z));                // puente / marco superior
  for (const sx of [-1, 1]) {
    S.p(boxMinMax(x + sx * 0.064 - 0.003, y + 0.012, z - 0.007, x + sx * 0.064 + 0.003, y + 0.026, z - 0.001), 'negro');   // bisagra
    S.p(boxBetween([x + sx * 0.064, y + 0.018, z - 0.007], [x - sx * 0.035, y + 0.006, z - 0.011], 0.004, 0.003), 'negro');  // patilla plegada
  }
  peg(S, x, yPeg, 0.05);
  return [];
}

// ---------------------------------------------------------------- manómetros (manifold) con mangueras
/** Manguera de carga: del puerto baja en U, sube, pasa por arriba del gancho y cae unos cm con su ficha. */
function chargeHose(S, port, ctrl, pegX, pegY, color, z) {
  const K = S.K, pz = TW_ZF + 0.03;
  const pts = [port, ...ctrl, [pegX - 0.012, pegY - 0.01, z], [pegX - 0.004, pegY + 0.0078, pz], [pegX + 0.006, pegY + 0.006, pz], [pegX + 0.011, pegY - 0.02, pz + 0.002]];
  S.r(tubePath(curvePts(pts, 90), 0.0055, 8), color);
  const e = pts[pts.length - 1];
  S.w(cylBetween([e[0], e[1] + 0.006, e[2]], [e[0] + 0.0005, e[1] - 0.022, e[2]], 0.0072, 12), K.chrome);   // casquillo
  S.w(cylBetween([e[0] + 0.0005, e[1] - 0.022, e[2]], [e[0] + 0.0006, e[1] - 0.038, e[2]], 0.0088, 12), K.brass);  // tuerca moleteada
}
function twManifold(S, xA, yB) {
  const K = S.K, zc = TW_ZF + 0.006 + 0.021, yP = yB + 0.11;
  S.w(rboxG(0.16, 0.05, 0.042, 0.008, 2), K.aluminumGrey, trs(xA, yB, zc));
  S.p(cylX(0.017, 0.024, xA - 0.092, yB, zc, 20), 'azul');                               // perillas
  S.p(cylX(0.017, 0.024, xA + 0.092, yB, zc, 20), 'rojo');
  S.w(cylX(0.006, 0.012, xA - 0.076, yB, zc, 10), K.chrome);
  S.w(cylX(0.006, 0.012, xA + 0.076, yB, zc, 10), K.chrome);
  S.fx(cylZ(0.009, 0.002, xA, yB, zc + 0.021, 16), K.glass);                              // visor
  S.w(at(torG(0.0095, 0.0018, 5, 16), xA, yB, zc + 0.021), K.chrome);
  for (const [sx, col, cell] of [[-1, 'azul', 'manoBaja'], [1, 'rojo', 'manoAlta']]) {    // manómetros Ø 80
    const gx = xA + sx * 0.046, gy = yB + 0.025 + 0.012 + 0.041;
    S.w(cylY(0.006, 0.006, 0.014, gx, yB + 0.024, zc, 10), K.brass);
    S.r(cylZ(0.041, 0.028, gx, gy, zc + 0.002, 32), col);
    S.a(new THREE.CircleGeometry(0.035, 32), cell, trs(gx, gy, zc + 0.0165));
    S.w(at(torG(0.0365, 0.0026, 6, 32), gx, gy, zc + 0.017), K.chrome);
    S.fx(new THREE.CircleGeometry(0.035, 32), K.glass, trs(gx, gy, zc + 0.0185));
  }
  const ports = [[-0.05, 'azul'], [0, 'amarillo'], [0.05, 'rojo']];
  for (const [dx] of ports) {
    S.w(cylY(0.0072, 0.0072, 0.008, xA + dx, yB - 0.033, zc, 6), K.brass);
    S.w(cylY(0.0056, 0.0056, 0.012, xA + dx, yB - 0.045, zc, 10), K.brass);
  }
  S.raw(tubePath(curvePts([[xA, yB + 0.024, zc], [xA, yP - 0.012, zc], [xA, yP + 0.0068, zc - 0.005], [xA, yP + 0.004, zc - 0.014], [xA, yP - 0.006, zc - 0.017]], 16), 0.0028, 6, true), K.stainless);  // gancho
  peg(S, xA, yP, 0.045);
  // mangueras (azul a la izquierda, roja a la derecha y amarilla al medio, un poco adelante)
  const y0 = yB - 0.05, zh = TW_ZF + 0.028;
  chargeHose(S, [xA - 0.05, y0, zc], [[xA - 0.062, y0 - 0.16, zh], [xA - 0.09, y0 - 0.43, zh], [xA - 0.14, y0 - 0.56, zh], [xA - 0.19, y0 - 0.48, zh], [xA - 0.205, y0 - 0.24, zh]], xA - 0.2, y0 - 0.1, 'azul', zh);
  chargeHose(S, [xA + 0.05, y0, zc], [[xA + 0.062, y0 - 0.16, zh], [xA + 0.09, y0 - 0.43, zh], [xA + 0.14, y0 - 0.56, zh], [xA + 0.19, y0 - 0.48, zh], [xA + 0.205, y0 - 0.24, zh]], xA + 0.2, y0 - 0.1, 'rojo', zh);
  chargeHose(S, [xA, y0, zc], [[xA + 0.002, y0 - 0.2, zh + 0.012], [xA - 0.012, y0 - 0.5, zh + 0.016], [xA + 0.012, y0 - 0.66, zh + 0.016], [xA + 0.04, y0 - 0.6, zh + 0.014], [xA + 0.044, y0 - 0.42, zh + 0.012]], xA + 0.04, y0 - 0.33, 'amarillo', zh + 0.012);
  for (const [px, py] of [[xA - 0.2, y0 - 0.1], [xA + 0.2, y0 - 0.1], [xA + 0.04, y0 - 0.33]]) peg(S, px, py, 0.05);
  return [silR(xA - 0.105, yB - 0.03, xA + 0.105, yB + 0.03), silC(xA - 0.046, yB + 0.078, 0.044), silC(xA + 0.046, yB + 0.078, 0.044)];
}

// ---------------------------------------------------------------- tablero: textura única (agujeros + siluetas pintadas)
/** Paso de la grilla: posiciones de los agujeros centradas en el tablero. */
function pegGrid(w, h) {
  const nx = Math.floor((w - 0.025) / PEG_P) + 1, ny = Math.floor((h - 0.025) / PEG_P) + 1;
  return { nx, ny, x0: -((nx - 1) * PEG_P) / 2, y0: (h - (ny - 1) * PEG_P) / 2 };
}
function pegboardMat(K, key, w, h, G, shapes, seed) {
  let m = K.pegboards.get(key);
  if (m) return m;
  const ppm = Math.min(640, Math.floor(2048 / Math.max(w, h)));
  const map = texCached('perforado:' + key, () => {
    const W = Math.round(w * ppm), Hh = Math.round(h * ppm);
    const c = drawCanvas(W, Hh, (ctx) => {
      const r = rng(seed * 31 + 7);
      ctx.fillStyle = '#8e6a47'; ctx.fillRect(0, 0, W, Hh);
      const tile = pixCanvas(128, 128, (d) => {      // moteado del aglomerado (periódico)
        const F = fbm(128, 128, 4, 4, 4, 101), Fi = fbm(128, 128, 32, 4, 2, 102);
        for (let i = 0; i < 128 * 128; i++) { d[i * 4] = 50; d[i * 4 + 1] = 34; d[i * 4 + 2] = 20; d[i * 4 + 3] = (F[i] * 0.16 + Fi[i] * 0.08) * 255; }
      });
      const pat = ctx.createPattern(tile, 'repeat');
      ctx.save(); ctx.scale(ppm * 0.25 / 128, ppm * 0.25 / 128); ctx.fillStyle = pat; ctx.fillRect(0, 0, W * 128 / (ppm * 0.25), Hh * 128 / (ppm * 0.25)); ctx.restore();
      for (let k = 0; k < 900; k++) {                 // fibras
        ctx.fillStyle = r() < 0.5 ? 'rgba(60,40,22,0.12)' : 'rgba(190,150,105,0.1)';
        ctx.fillRect(r() * W, r() * Hh, 2 + r() * 8, 1);
      }
      const g = ctx.createLinearGradient(0, Hh * 0.7, 0, Hh);   // mugre abajo
      g.addColorStop(0, 'rgba(40,28,16,0)'); g.addColorStop(1, 'rgba(40,28,16,0.18)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, Hh);
      const P = (x, y) => [(x + w / 2) * ppm, (h - y) * ppm];
      const pass = (color, ex) => {          // siluetas expandidas ex metros
        ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        for (const s of shapes) {
          ctx.beginPath();
          if (s.t === 'r') { const [a, b] = P(s.x0, s.y1); ctx.rect(a, b, (s.x1 - s.x0) * ppm, (s.y1 - s.y0) * ppm); ctx.lineWidth = 2 * ex * ppm; ctx.fill(); ctx.stroke(); }
          else if (s.t === 'c') { const [a, b] = P(s.x, s.y); ctx.arc(a, b, (s.r + ex) * ppm, 0, TAU); ctx.fill(); }
          else if (s.t === 'l') { const [a, b] = P(s.x0, s.y0), [c2, d2] = P(s.x1, s.y1); ctx.moveTo(a, b); ctx.lineTo(c2, d2); ctx.lineWidth = 2 * (s.r + ex) * ppm; ctx.stroke(); }
          else if (s.t === 'p') { s.pts.forEach(([x, y], i) => { const [a, b] = P(x, y); if (i) ctx.lineTo(a, b); else ctx.moveTo(a, b); }); ctx.closePath(); ctx.lineWidth = 2 * ex * ppm; ctx.fill(); ctx.stroke(); }
        }
      };
      pass('#b9b6aa', 0.0065);
      pass('#ecebe3', 0.0065 - 1.4 / ppm);
      ctx.fillStyle = '#1a130c';                      // agujeros de 1/4"
      const rh = Math.max(1.2, 0.0032 * ppm);
      for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++) {
        const [a, b] = P(G.x0 + i * PEG_P, G.y0 + j * PEG_P);
        ctx.beginPath(); ctx.arc(a, b, rh, 0, TAU); ctx.fill();
      }
    });
    const t = mkTex(c, { repeat: false, name: 'perforado:color' });
    t.repeat.set(1 / w, 1 / h); t.offset.set(0.5, 0);
    return t;
  });
  let nmap = null;
  const tile = pegHoleNormal();
  if (tile) {
    nmap = tile.clone();
    nmap.repeat.set(1 / PEG_P, 1 / PEG_P);
    nmap.offset.set(0.5 - G.x0 / PEG_P, 0.5 - G.y0 / PEG_P);
    nmap.needsUpdate = true;
  }
  m = stdMat('taller:panelPerforado', { color: map ? 0xffffff : 0x8e6a47, map, normalMap: nmap, roughness: 0.78 });
  K.pegboards.set(key, m);
  return m;
}

/**
 * Panel perforado de 1" (aglomerado de 6 mm sobre bastidor de listones) con siluetas pintadas y
 * herramientas colgadas: manómetros con mangueras roja/azul/amarilla, llaves combinadas en escala,
 * destornilladores en su porta, pinzas y alicates, martillos, sierra de arco, nivel, cinta métrica,
 * corta-caños, abocardador (barra + yugo), pinza amperométrica, trincheta, anteojos y rollos de cinta.
 * Origen: centro del borde inferior; dorso en z = −0,025 (contra la pared), frente +Z.
 * Con otras medidas las herramientas se reacomodan y se omiten las que no entran.
 */
export function makeToolWall(M, { w = 2.0, h = 1.1, seed = 2 } = {}) {
  const K = kitOf(M), r = rnd(seed);
  const W = clamp(num(w, 2), 0.6, 3.0), Hh = clamp(num(h, 1.1), 0.5, 1.6);
  const group = new THREE.Group();
  group.name = 'panelHerramientas';
  const S = new Shop(K, 'panel'), G = pegGrid(W, Hh);
  const snapX = (x) => G.x0 + Math.round((x - G.x0) / PEG_P) * PEG_P;
  const snapY = (y) => G.y0 + Math.round((y - G.y0) / PEG_P) * PEG_P;
  const kx = (W - 0.06) / 1.94;                  // las anclas del diseño de 2,0 m se escalan en X
  const X = (x) => snapX(x * kx), T = (y) => snapY(Hh - (1.1 - y)), B = (y) => snapY(y);
  // diseño: [caja ocupada (x0, y0, x1, y1), armado] — anclas arriba (T) o abajo (B)
  const tools = [
    () => { const x = X(-0.76), y = T(0.86); return [[x - 0.235, y - 0.67, x + 0.235, y + 0.135], () => twManifold(S, x, y)]; },
    () => { const x = X(-0.47), y = T(1.045); return [[x - 0.02, y - 0.23, x + 9 * 0.046 + 0.02, y + 0.012], () => twWrenches(S, x, y, [[8, 0.125], [9, 0.13], [10, 0.14], [11, 0.15], [12, 0.16], [13, 0.17], [14, 0.18], [15, 0.19], [17, 0.21], [19, 0.235]])]; },
    () => { const x = X(-0.44), y = T(0.66); return [[x - 0.035, y - 0.17, x + 7 * 0.054 + 0.035, y + 0.105], () => twScrewdrivers(S, x, y, 8, r)]; },
    ...['universal', 'punta', 'alicate', 'pelacables'].map((k, i) => () => { const x = X(-0.44 + i * 0.12), y = B(0.33); return [[x - 0.032, y - 0.09, x + 0.032, y + 0.145], () => twPliers(S, k, x, y)]; }),
    () => { const x = X(0.12), y = T(1.0); return [[x - 0.075, y - 0.32, x + 0.075, y + 0.02], () => twClawHammer(S, x, y)]; },
    () => { const x = X(0.34), y = T(1.0); return [[x - 0.06, y - 0.29, x + 0.046, y + 0.02], () => twBallHammer(S, x, y)]; },
    () => { const x = X(0.03), y = T(0.54); return [[x - 0.015, y - 0.078, x + 0.45, y + 0.095], () => twHacksaw(S, x, y)]; },
    () => { const x = X(0.26), y = B(0.2); return [[x - 0.2, y - 0.032, x + 0.2, y + 0.032], () => twLevel(S, x, y, 0.4)]; },
    () => { const x = X(0.16), y = T(0.44); return [[x - 0.042, y - 0.203, x + 0.042, y + 0.012], () => twClampMeter(S, x, y)]; },
    () => { const x = X(0.38), y = T(0.42); return [[x - 0.045, y - 0.08, x + 0.045, y + 0.02], () => twTapeRolls(S, x, y)]; },
    () => { const x = X(0.69), y = T(1.0); return [[x - 0.038, y - 0.06, x + 0.038, y + 0.016], () => twTapeMeasure(S, x, y - 0.022)]; },
    () => { const x = X(0.84), y = T(0.97); return [[x - 0.004, y - 0.002, x + 0.1, y + 0.055], () => twTubeCutter(S, x, y)]; },
    () => { const x = X(0.64), y = T(0.8); return [[x - 0.005, y - 0.03, x + 0.205, y + 0.027], () => twFlaringBar(S, x, y)]; },
    () => { const x = X(0.74), y = T(0.56); return [[x - 0.045, y - 0.004, x + 0.045, y + 0.12], () => twFlaringYoke(S, x, y)]; },
    () => { const x = X(0.9), y = T(0.6); return [[x - 0.016, y - 0.08, x + 0.016, y + 0.092], () => twUtilityKnife(S, x, y)]; },
    () => { const x = X(0.8), y = B(0.36); return [[x - 0.1, y - 0.09, x + 0.1, y + 0.012], () => twGlasses(S, x, y)]; },
  ];
  const placed = [], shapes = [];
  const inside = (b) => b[0] >= -W / 2 + 0.008 && b[2] <= W / 2 - 0.008 && b[1] >= 0.008 && b[3] <= Hh - 0.008;
  const hits = (b) => placed.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);
  for (const make of tools) {
    const [box, build] = make();
    if (!inside(box) || hits(box)) continue;
    placed.push(box);
    shapes.push(...build());
  }
  // tablero + bastidor de listones (perímetro y montante central)
  const key = `${W.toFixed(3)}|${Hh.toFixed(3)}|${seed}`;
  S.w(boxMinMax(-W / 2, 0, TW_ZF - 0.006, W / 2, Hh, TW_ZF), pegboardMat(K, key, W, Hh, G, shapes, seed));
  const zb = -0.025, zs = TW_ZF - 0.006, lw = 0.045;
  S.box(K.woodRustic, -W / 2, 0, zb, W / 2, lw, zs);
  S.box(K.woodRustic, -W / 2, Hh - lw, zb, W / 2, Hh, zs);
  S.box(K.woodRustic, -W / 2, lw, zb, -W / 2 + lw, Hh - lw, zs);
  S.box(K.woodRustic, W / 2 - lw, lw, zb, W / 2, Hh - lw, zs);
  if (W > 1.2) S.box(K.woodRustic, -lw / 2, lw, zb, lw / 2, Hh - lw, zs);
  for (const [x, y] of [[-W / 2 + 0.03, 0.03], [W / 2 - 0.03, 0.03], [-W / 2 + 0.03, Hh - 0.03], [W / 2 - 0.03, Hh - 0.03]]) {   // tornillos al muro
    S.inst(screwGeo(), K.steelGrey, trs(x, y, TW_ZF, HPI, 0, 0));
  }
  return finish(group, S, { type: 'toolWall', size: { w: W, h: Hh, d: 0.05 }, backZ: -0.025, frontZ: TW_ZF, seed, tools: placed.length, lights: [] });
}

// =====================================================================
// 3. ESTANTERÍA METÁLICA DE REPUESTOS
// =====================================================================
/**
 * Parante de ángulo ranurado 38 × 38 × 2 mm con esquina exterior en (xc, zc) y alas hacia (dx, dz).
 * UV propias: u = 0..1 a lo ancho del ala (centra los ojales), v = y en metros.
 */
function anglePost(S, xc, zc, dx, dz, H, a = 0.038, t = 0.002) {
  const uvFix = (g, axis) => {
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const broad = axis === 'x' ? Math.abs(n.getZ(i)) > 0.5 : Math.abs(n.getX(i)) > 0.5;
      const u = broad ? (axis === 'x' ? Math.abs(p.getX(i) - xc) : Math.abs(p.getZ(i) - zc)) / a : 0.04;
      uv.setXY(i, clamp(u, 0, 1), p.getY(i));
    }
    uv.needsUpdate = true;
    return g;
  };
  const fx = boxMinMax(Math.min(xc, xc + dx * a), 0.01, Math.min(zc, zc + dz * t), Math.max(xc, xc + dx * a), H, Math.max(zc, zc + dz * t));
  const fz = boxMinMax(Math.min(xc, xc + dx * t), 0.01, Math.min(zc, zc + dz * a), Math.max(xc, xc + dx * t), H, Math.max(zc, zc + dz * a));
  S.raw(uvFix(fx, 'x'), S.K.slotted);
  S.raw(uvFix(fz, 'z'), S.K.slotted);
  S.p(boxMinMax(Math.min(xc, xc + dx * a), 0, Math.min(zc, zc + dz * a), Math.max(xc, xc + dx * a), 0.012, Math.max(zc, zc + dz * a)), 'negro');   // regatón
}
/** Canasto (tambor) de lavarropas apoyado boca abajo: se ve la cruceta de aluminio y el eje. */
function washerDrum(S, R = 0.215, Hd = 0.27) {
  const K = S.K;
  S.raw(scaleUV(cylG(R, R, Hd, 36, true), TAU * R, Hd), K.drum, trs(0, Hd / 2 + 0.008, 0));
  S.raw(flipFaces(scaleUV(cylG(R - 0.0015, R - 0.0015, Hd, 36, true), TAU * R, Hd)), K.drum, trs(0, Hd / 2 + 0.008, 0));
  S.w(at(torG(R - 0.002, 0.008, 6, 40), 0, 0.008, 0, HPI, 0, 0), K.stainless);              // labio delantero
  S.w(cylY(R + 0.002, R + 0.002, 0.006, 0, Hd + 0.006, 0, 36), K.stainless);                 // fondo
  for (let i = 0; i < 3; i++) {                                                               // cruceta
    const a = (i / 3) * TAU + 0.3;
    const arm = [[0.03, -0.014], [R - 0.01, -0.024], [R - 0.004, 0], [R - 0.01, 0.024], [0.03, 0.014]];
    S.w(at(polyExtrude(arm, 0, 0.016, 15), 0, Hd + 0.012, 0, -HPI, a, 0), K.aluminumGrey);
  }
  S.w(cylY(0.04, 0.036, 0.03, 0, Hd + 0.012, 0, 20), K.aluminumGrey);                        // maza
  S.w(cylY(0.014, 0.014, 0.075, 0, Hd + 0.042, 0, 14), K.steelGrey);                         // eje
  S.w(cylY(0.022, 0.022, 0.012, 0, Hd + 0.05, 0, 16), K.chrome);                             // asiento del rodamiento
  return { h: Hd + 0.117 };
}
/** Filtro deshidratador (cobre) acostado a lo largo de X — instancias. */
const filterGeo = () => geoCached('filtroDeshidratador', () => at(latheG([[0, -0.07], [0.003, -0.07], [0.003, -0.05], [0.0095, -0.04], [0.0095, 0.04], [0.003, 0.05], [0.003, 0.07], [0, 0.07]], 12), 0, 0, 0, 0, 0, HPI));

/**
 * Estantería de ángulo ranurado (parantes con ojales recortados, estantes de chapa con pestañas y
 * bulones) cargada de repuestos: garrafas de refrigerante R-22 / R-410A / R-134a y un compresor
 * abajo; canasto de lavarropas, motores y bombas de desagote; cajas rotuladas (REPUESTOS LAVARROPAS,
 * CAPACITORES abierta, CAÑO COBRE 1/4", PLAQUETAS, BOMBAS DESAGOTE, RODAMIENTOS) y rollos de caño de
 * cobre; correas, rodamientos, plaquetas, capacitores y filtros; aislante de caños arriba y correas
 * colgadas del costado (+X). Frente +Z, dorso contra la pared.
 */
export function makePartsShelf(M, { w = 1.2, h = 2.0, d = 0.45, seed = 3 } = {}) {
  const K = kitOf(M), r = rnd(seed);
  const W = clamp(num(w, 1.2), 0.8, 2.0), Hh = clamp(num(h, 2.0), 1.3, 2.5), D = clamp(num(d, 0.45), 0.35, 0.7);
  const group = new THREE.Group();
  group.name = 'estanteriaRepuestos';
  const S = new Shop(K, 'estanteria'), SP = K.shelfPaint, a = 0.038, t = 0.002;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) anglePost(S, sx * W / 2, sz * D / 2, -sx, -sz, Hh, a, t);
  // estantes: el primer hueco es más alto (garrafas)
  const nL = clamp(Math.round((Hh - 0.14) / 0.46) + 1, 3, 6), y0 = 0.08, yTop = Hh - 0.06;
  const wts = [1.18, ...Array(nL - 2).fill(1)], sum = wts.reduce((p, q) => p + q, 0), ys = [y0];
  let acc = y0;
  for (const wt of wts) { acc += ((yTop - y0) * wt) / sum; ys.push(acc); }
  const ix0 = -W / 2 + t, ix1 = W / 2 - t, iz0 = -D / 2 + t, iz1 = D / 2 - t;
  for (const y of ys) {
    S.box(SP, ix0, y - 0.0008, iz0, ix1, y, iz1);
    S.box(SP, ix0, y - 0.03, iz1 - 0.001, ix1, y, iz1);
    S.box(SP, ix0, y - 0.03, iz0, ix1, y, iz0 + 0.001);
    S.box(SP, ix0, y - 0.03, iz0, ix0 + 0.001, y, iz1);
    S.box(SP, ix1 - 0.001, y - 0.03, iz0, ix1, y, iz1);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {      // bulones (cabeza afuera)
      const xc = sx * W / 2, zc = sz * D / 2;
      S.inst(boltGeo(), K.steelGrey, trs(xc - sx * 0.019, y - 0.015, zc, sz * HPI, 0, 0));
      S.inst(boltGeo(), K.steelGrey, trs(xc, y - 0.015, zc - sz * 0.019, 0, 0, -sx * HPI));
    }
  }
  {                                                            // cruz de San Andrés en el primer paño (por dentro del fondo)
    const yl = ys[0] + 0.01, yu = ys[1] - 0.04, xb = W / 2 - 0.03, zb = -D / 2 + 0.004;
    for (const s of [-1, 1]) S.w(boxBetween([-s * xb, yl, zb], [s * xb, yu, zb], 0.025, 0.0015), SP);
  }
  const room = (i) => (i + 1 < ys.length ? ys[i + 1] - 0.03 - ys[i] : 0.6);
  /**
   * Reparte los ítems de un estante: [ancho, prioridad, armado(x)] en el orden de exhibición.
   * Si no entran se descartan los de prioridad más baja (número mayor); el sobrante queda como
   * separación pareja entre ítems.
   */
  const row = (items) => {
    const avail = W - 0.07;
    let list = items.filter(Boolean);
    while (list.length && list.reduce((p, it) => p + it[0], 0) > avail) {
      const worst = list.reduce((a, b) => (b[1] > a[1] ? b : a));
      list = list.filter((it) => it !== worst);
    }
    const gap = (avail - list.reduce((p, it) => p + it[0], 0)) / (list.length + 1);
    let x = -avail / 2 + gap;
    for (const [wd, , build] of list) { build(x + wd / 2); x += wd + gap; }
  };
  const top = ys.length - 1;
  // ---------------- nivel 0: garrafas y compresor
  if (top > 0) row([
    room(0) > 0.47 && [0.25, 1, (x) => S.in(M4(x, ys[0], 0.02, 0, r.range(-0.4, 0.4), 0), () => gasCylinder(S, 'r22', 1))],
    room(0) > 0.47 && [0.25, 0, (x) => S.in(M4(x, ys[0], 0.0, 0, r.range(-0.4, 0.4), 0), () => gasCylinder(S, 'r410', 1))],
    room(0) > 0.4 && [0.21, 3, (x) => S.in(M4(x, ys[0], 0.04, 0, r.range(-0.3, 0.3), 0), () => gasCylinder(S, 'r134', 0.85))],
    room(0) > 0.38 && [0.26, 2, (x) => S.in(M4(x - 0.04, ys[0], -0.02, 0, -0.5, 0), () => acCompressor(S))],
  ]);
  // ---------------- nivel 1: canasto, motores y bombas de desagote
  if (top > 1) row([
    room(1) > 0.4 && D >= 0.4 && [0.45, 1, (x) => S.in(M4(x, ys[1], 0.01, 0, 0.4, 0), () => washerDrum(S))],
    [0.13, 0, (x) => S.in(M4(x, ys[1], 0.02, 0, HPI + 0.1, 0), () => washerMotor(S))],
    [0.13, 3, (x) => S.in(M4(x, ys[1], -0.01, 0, HPI - 0.15, 0), () => washerMotor(S))],
    [0.32, 2, (x) => {
      S.in(M4(x + 0.02, ys[1], -D / 2 + 0.125, 0, 0.05, 0), () => cardBox(S, r, 0.28, 0.13, 0.22, { label: 'cajaBombas', lw: 0.2, lh: 0.05 }));
      S.in(M4(x - 0.07, ys[1], D / 2 - 0.085, 0, 0.3, 0), () => drainPump(S));
      S.in(M4(x + 0.09, ys[1], D / 2 - 0.075, 0, -0.4, 0), () => drainPump(S));
    }],
  ]);
  // ---------------- nivel 2: cajas rotuladas y rollos de caño de cobre
  if (top > 2) row([
    [0.4, 0, (x) => S.in(M4(x, ys[2], -0.01, 0, 0.03, 0), () => cardBox(S, r, 0.4, Math.min(0.28, room(2) - 0.02), Math.min(0.34, D - 0.08), { label: 'cajaRepuestos', lw: 0.22, lh: 0.11 }))],
    [0.27, 1, (x) => S.in(M4(x, ys[2], 0.02, 0, -0.06, 0), () => {
      cardBox(S, r, 0.26, 0.15, 0.22, { open: true, label: 'cajaCapacitores', lw: 0.2, lh: 0.05 });
      for (let k = 0; k < 8; k++) capacitorInst(S, -0.09 + (k % 4) * 0.058, 0.004, -0.05 + Math.floor(k / 4) * 0.09, 0.022 + (k % 3) * 0.003, 0.075 + (k % 2) * 0.02, r() * TAU);
    })],
    D >= 0.34 && [0.32, 2, (x) => {
      S.in(M4(x, ys[2], 0.0, 0, 0.5, 0), () => copperCoil(S));
      S.in(M4(x + 0.005, ys[2] + 0.062, 0.005, 0, 2.1, 0), () => copperCoil(S, { tag: true }));
    }],
  ]);
  // ---------------- nivel 3: correas, rodamientos, plaquetas, capacitores y filtros
  if (top > 3) row([
    [0.29, 2, (x) => { for (let k = 0; k < 4; k++) S.w(at(torG(0.14 - k * 0.008, 0.0045, 6, 40), x, ys[3] + 0.002 + k * 0.004, 0.01 + k * 0.004, HPI, 0, 0, 1, 1, 0.45), K.rubberBlack); }],
    [0.2, 0, (x) => {
      S.in(M4(x, ys[3], -0.02, 0, 0.08, 0), () => {
        cardBox(S, r, 0.19, 0.055, 0.15, { open: true, label: 'cajaRodamientos', lw: 0.16, lh: 0.04 });
        for (let k = 0; k < 6; k++) bearingInst(S, -0.05 + (k % 3) * 0.05, 0.004, -0.035 + Math.floor(k / 3) * 0.065, 0.02 + (k % 2) * 0.006, 0.014);
      });
      for (let k = 0; k < 3; k++) bearingInst(S, x - 0.06 + k * 0.06, ys[3], D / 2 - 0.07, 0.026 - k * 0.003, 0.016, k === 1, r() * TAU);
    }],
    [0.2, 1, (x) => {
      for (let k = 0; k < 3; k++) {                                                         // plaquetas en bolsas antiestáticas
        // pivote en la arista trasera inferior: se recuestan hacia el fondo sin hundirse en el estante
        S.in(M4(x - 0.06 + k * 0.05, ys[3], -D / 2 + 0.03, -0.12, r.range(-0.06, 0.06), 0), () => S.p(rboxG(0.012, 0.2, 0.24, 0.004), k === 1 ? 'rosa' : 'grisClaro', trs(0, 0.1, 0.12)));
      }
      S.in(M4(x + 0.01, ys[3], D / 2 - 0.095, 0, 0.2, 0), () => pcbBoard(S, r, 0.16, 0.11));
    }],
    [0.16, 3, (x) => { for (let k = 0; k < 6; k++) capacitorInst(S, x - 0.05 + (k % 3) * 0.05, ys[3], -0.05 + Math.floor(k / 3) * 0.09, 0.02 + (k % 2) * 0.006, 0.07 + (k % 3) * 0.012, r() * TAU, k === 5); }],
    [0.07, 4, (x) => {
      for (let k = 0; k < 5; k++) {                                                         // filtros deshidratadores (3 + 2 encima)
        const up = k > 2, i = up ? k - 3 : k;
        S.inst(filterGeo(), K.copper, trs(x - 0.0205 + i * 0.0205 + (up ? 0.0103 : 0), ys[3] + 0.0095 + (up ? 0.0168 : 0), r.range(-0.01, 0.01), 0, HPI + r.range(-0.05, 0.05), 0));
      }
    }],
  ]);
  // ---------------- estantes extra (estanterías altas): cajas sin rotular, rollo de cobre y correas
  for (let i = 4; i < top; i++) row([
    [0.34, 0, (x) => S.in(M4(x, ys[i], 0.0, 0, r.range(-0.1, 0.1), 0), () => cardBox(S, r, 0.32, Math.min(0.22, room(i) - 0.05), Math.min(0.3, D - 0.08), {}))],
    D >= 0.34 && [0.32, 1, (x) => S.in(M4(x, ys[i], 0.0, 0, r() * TAU, 0), () => copperCoil(S))],
    [0.29, 2, (x) => { for (let k = 0; k < 3; k++) S.w(at(torG(0.13 - k * 0.01, 0.0045, 6, 40), x, ys[i] + 0.002 + k * 0.004, 0.0, HPI, 0, 0, 1, 1, 0.45), K.rubberBlack); }],
  ]);
  // ---------------- arriba: cajas y aislante de caños
  {
    const y = ys[top], tl = clamp(W - 0.07 - 0.36 - 0.32 - 0.04, 0.2, 0.5);
    row([
      [0.36, 0, (x) => S.in(M4(x, y, -0.02, 0, 0.04, 0), () => cardBox(S, r, 0.34, 0.12, Math.min(0.34, D - 0.08), { label: 'cajaCobre', lw: 0.2, lh: 0.05 }))],
      [0.32, 1, (x) => S.in(M4(x, y, 0.0, 0, -0.05, 0), () => cardBox(S, r, 0.3, 0.18, Math.min(0.26, D - 0.1), { label: 'cajaPlaquetas', lw: 0.2, lh: 0.05 }))],
      [tl, 2, (x) => {
        for (const [dz, dy] of [[0, 0], [0.035, 0], [0.07, 0], [0.0175, 0.03], [0.0525, 0.03]]) S.r(cylX(0.0175, tl, x, y + 0.0175 + dy, -0.05 + dz, 16), 'negro');
      }],
    ]);
  }
  // ---------------- correas colgadas de un gancho S en el ojal del parante delantero derecho
  const yh = ys[Math.min(ys.length - 1, 3)] - 0.08, zh = D / 2 - 0.019, xo = W / 2;
  S.raw(tubePath(curvePts([[xo - 0.004, yh + 0.012, zh], [xo + 0.004, yh + 0.022, zh], [xo + 0.011, yh + 0.008, zh], [xo + 0.01, yh - 0.012, zh], [xo + 0.004, yh - 0.02, zh]], 12), 0.0022, 6, true), K.chrome);
  for (let k = 0; k < 2; k++) {
    const x = xo + 0.012 + k * 0.007, len = 0.27 + k * 0.05, sep = 0.03 + k * 0.012, top = yh - 0.016;
    S.w(tubePath(curvePts([[x, top, zh], [x, top - 0.03, zh - sep / 2], [x, top - len, zh - sep / 2], [x, top - len - 0.022, zh], [x, top - len, zh + sep / 2], [x, top - 0.03, zh + sep / 2]], 48, true), 0.0035, 6), K.rubberBlack);
  }

  return finish(group, S, { type: 'partsShelf', size: { w: W, h: Hh, d: D }, shelves: ys.map((v) => Math.round(v * 1000) / 1000), seed, lights: [] });
}

// =====================================================================
// 4. LAVARROPAS DE CARGA FRONTAL EN REPARACIÓN
// =====================================================================
/** Placa cuadrada (lado 2·half) con un agujero circular centrado, entre z0 y z1 (seg múltiplo de 8). */
function squareHole(cx, cy, half, rh, z0, z1, seg = 48) {
  const pos = [], nor = [];
  const push = (p, z, n) => { pos.push(p[0], p[1], z); nor.push(n[0], n[1], n[2]); };
  const sq = (c) => { const k = half / Math.max(Math.abs(c[0]), Math.abs(c[1])); return [cx + c[0] * k, cy + c[1] * k]; };
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
    const c0 = [Math.cos(a0), Math.sin(a0)], c1 = [Math.cos(a1), Math.sin(a1)];
    const i0 = [cx + c0[0] * rh, cy + c0[1] * rh], i1 = [cx + c1[0] * rh, cy + c1[1] * rh], o0 = sq(c0), o1 = sq(c1);
    const F = [0, 0, 1], Bk = [0, 0, -1];
    push(i0, z1, F); push(o0, z1, F); push(o1, z1, F); push(i0, z1, F); push(o1, z1, F); push(i1, z1, F);
    push(i0, z0, Bk); push(o1, z0, Bk); push(o0, z0, Bk); push(i0, z0, Bk); push(i1, z0, Bk); push(o1, z0, Bk);
    const n0 = [-c0[0], -c0[1], 0], n1 = [-c1[0], -c1[1], 0];   // canto del agujero (normal hacia el centro)
    push(i0, z0, n0); push(i1, z1, n1); push(i1, z0, n1); push(i0, z0, n0); push(i0, z1, n0); push(i1, z1, n1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
/** Rueda giratoria de tarima (placa, horquilla, rueda de goma Ø 50 mm). Base en y = 0, placa arriba en yTop. */
function caster(S, x, z, yTop, ry = 0) {
  const K = S.K;
  S.in(M4(x, 0, z, 0, ry, 0), () => {
    S.box(K.steelGrey, -0.025, yTop - 0.004, -0.025, 0.025, yTop, 0.025);
    S.w(cylY(0.012, 0.012, 0.006, 0, yTop - 0.01, 0, 12), K.steelGrey);
    for (const sx of [-1, 1]) S.box(K.steelGrey, sx * 0.013 - 0.002, 0.018, -0.016, sx * 0.013 + 0.002, yTop - 0.01, 0.012);
    S.w(cylX(0.025, 0.018, 0, 0.025, -0.006, 20), K.rubberBlack);
    S.p(cylX(0.013, 0.02, 0, 0.025, -0.006, 14), 'grisClaro');
    S.w(cylX(0.004, 0.032, 0, 0.025, -0.006, 8), K.chrome);
  });
}
/** Correa poly-V alrededor de dos poleas coplanares (centros c1, c2 en XY, radios r1 > r2) en el plano z. */
function polyVBelt(S, c1, r1, c2, r2, z, ribs = 4) {
  const dx = c2[0] - c1[0], dy = c2[1] - c1[1], d = Math.hypot(dx, dy), u = [dx / d, dy / d], n = [-u[1], u[0]];
  const ct = (r1 - r2) / d, st = Math.sqrt(Math.max(0, 1 - ct * ct));
  const RA = [u[0] * ct + n[0] * st, u[1] * ct + n[1] * st], RB = [u[0] * ct - n[0] * st, u[1] * ct - n[1] * st];
  const aA = Math.atan2(RA[1], RA[0]), aB = Math.atan2(RB[1], RB[0]);
  // la correa abraza la polea grande por el lado opuesto a la chica y la chica por el lado opuesto a la grande
  let a1s = aA, a1e = aB; while (a1e <= a1s) a1e += TAU;
  const mid1 = (a1s + a1e) / 2, away = Math.cos(mid1) * u[0] + Math.sin(mid1) * u[1] < 0;
  if (!away) { a1s = aB; a1e = aA; while (a1e <= a1s) a1e += TAU; }
  const pts2 = [];
  for (let i = 0; i <= 28; i++) { const a = lerp(a1s, a1e, i / 28); pts2.push([c1[0] + Math.cos(a) * r1, c1[1] + Math.sin(a) * r1]); }
  for (let i = 0; i <= 12; i++) { const a = lerp(a1e, a1s + TAU, i / 12); pts2.push([c2[0] + Math.cos(a) * r2, c2[1] + Math.sin(a) * r2]); }
  pts2.push(pts2[0]);
  for (let k = 0; k < ribs; k++) {
    const zz = z + (k - (ribs - 1) / 2) * 0.0046;
    S.w(tubePath(pts2.map(([x, y]) => new THREE.Vector3(x, y, zz)), 0.0024, 6), S.K.rubberBlack);
  }
}

/**
 * Lavarropas de carga frontal blanco (0,60 × 0,85 × 0,56 m) SIN la tapa superior ni el panel trasero,
 * sobre una tarima de madera con 4 rueditas. Se ve el interior: cuba con contrapeso de hormigón,
 * resortes, amortiguadores, jabonera con su fuelle, electroválvula, presostato, la plaqueta sacada
 * apoyada sobre el contrapeso con sus cables, motor, polea grande y correa poly-V; por el ojo de
 * buey, el tambor inoxidable perforado con sus paletas. Al costado: la tapa apoyada (+X), el panel
 * trasero apoyado (−X) y en el piso una bomba, un amortiguador, la correa vieja, rodamientos oxidados
 * y tornillos. Orden de trabajo pegada en el lateral derecho. Frente (puerta) +Z.
 */
export function makeWasherOnRepair(M, { seed = 4 } = {}) {
  const K = kitOf(M), r = rnd(seed);
  const group = new THREE.Group();
  group.name = 'lavarropasReparacion';
  const S = new Shop(K, 'lavarropas'), E = K.enamel;
  // ---------------------------------------------------------------- tarima con rueditas
  const yD = 0.105;
  S.wv(boxMinMax(-0.33, 0.087, -0.31, 0.33, yD, 0.31), K.woodRustic, null, 0.4, 1.3);
  for (const z of [-0.24, 0.24]) S.w(boxMinMax(-0.33, 0.065, z - 0.03, 0.33, 0.087, z + 0.03), K.woodRustic);
  for (const [x, z] of [[-0.27, -0.24], [0.27, -0.24], [-0.27, 0.24], [0.27, 0.24]]) caster(S, x, z, 0.065, r.range(-0.6, 0.6));
  // ---------------------------------------------------------------- gabinete (sin tapa)
  const W = 0.6, Dp = 0.56, yB0 = yD + 0.015, yB1 = yB0 + 0.805, xs = W / 2, zf = Dp / 2, t = 0.008;
  for (const [x, z] of [[-0.25, -0.23], [0.25, -0.23], [-0.25, 0.23], [0.25, 0.23]]) S.p(cylY(0.018, 0.016, 0.015, x, yD, z, 12), 'negro');
  for (const sx of [-1, 1]) {
    S.box(E, sx * xs - (sx > 0 ? t : 0), yB0, -zf, sx * xs + (sx < 0 ? t : 0), yB1, zf - t);
    S.box(E, Math.min(sx * xs, sx * (xs - 0.022)), yB1 - 0.008, -zf, Math.max(sx * xs, sx * (xs - 0.022)), yB1, zf - t);   // pestaña superior
  }
  S.box(K.steelGrey, -xs + t, yB0, -zf, xs - t, yB0 + 0.012, zf - t);                          // base
  S.box(E, -xs + t, yB1 - 0.03, -zf, xs - t, yB1, -zf + 0.025);                               // travesaño trasero
  // frente con el ojo de buey (centro alineado con la cuba)
  const yC = yB0 + 0.42, half = 0.2, rh = 0.168, yP = yB1 - 0.12;
  S.w(squareHole(0, yC, half, rh, zf - t, zf), E);
  S.box(E, -xs, yB0, zf - t, xs, yC - half, zf);
  S.box(E, -xs, yC + half, zf - t, xs, yP, zf);
  S.box(E, -xs, yC - half, zf - t, -half, yC + half, zf);
  S.box(E, half, yC - half, zf - t, xs, yC + half, zf);
  S.w(rboxG(0.16, 0.085, 0.006, 0.004), E, trs(0.19, yB0 + 0.06, zf + 0.002));               // tapita del filtro
  S.p(boxMinMax(0.13, yB0 + 0.03, zf + 0.004, 0.16, yB0 + 0.036, zf + 0.0055), 'grisClaro');
  // panel de comandos (0,60 × 0,12) con jabonera, perilla y display
  S.p(rboxG(W, 0.12, 0.03, 0.006, 1), 'blanco', trs(0, yP + 0.06, zf - 0.012));
  S.a(new THREE.PlaneGeometry(W - 0.004, 0.118), 'panelLavarropas', trs(0, yP + 0.06, zf + 0.0035));
  S.p(rboxG(0.2, 0.1, 0.02, 0.006, 1), 'blanco', trs(-0.185, yP + 0.06, zf + 0.012));        // cajón de jabón
  S.p(boxMinMax(-0.25, yP + 0.03, zf + 0.022, -0.12, yP + 0.036, zf + 0.023), 'grisClaro');  // manija del cajón
  S.p(cylZ(0.026, 0.026, 0.035, yP + 0.06, zf + 0.016, 28), 'grisClaro');                   // perilla de programas (r, largo, x, y, z)
  S.p(boxMinMax(0.033, yP + 0.068, zf + 0.029, 0.037, yP + 0.083, zf + 0.0295), 'grisOscuro');
  // puerta (cerrada): aro, vidrio cóncavo, bisagra y manija
  S.in(M4(0, yC, zf, HPI, 0, 0), () => {
    S.p(latheG([[0.152, 0], [0.214, 0], [0.217, 0.018], [0.206, 0.042], [0.168, 0.05], [0.152, 0.044], [0.152, 0.0001]], 48), 'grisClaro');
    S.w(at(torG(0.186, 0.004, 6, 48), 0, 0.048, 0, HPI, 0, 0), K.chrome);
    S.fx(latheG([[0, -0.075], [0.06, -0.068], [0.11, -0.04], [0.14, 0.0], [0.152, 0.03]], 40), K.glass);
  });
  S.p(rboxG(0.03, 0.09, 0.03, 0.006), 'grisOscuro', trs(-0.218, yC, zf + 0.018));            // bisagra
  S.p(rboxG(0.028, 0.08, 0.035, 0.008), 'grisOscuro', trs(0.22, yC, zf + 0.03));             // manija
  // fuelle de goma entre el frente y la boca de la cuba
  S.in(M4(0, yC, 0, HPI, 0, 0), () => S.r(latheG([[0.168, zf - t], [0.15, zf - 0.04], [0.155, zf - 0.07], [0.172, zf - 0.11]], 40), 'grisOscuro'));
  // tambor inoxidable perforado (se ve por el vidrio) con 3 paletas
  const zt0 = -0.2, zt1 = zf - 0.11, RT = 0.236;
  S.in(M4(0, yC, (zt0 + zt1) / 2, HPI, 0, 0), () => {
    S.raw(flipFaces(scaleUV(cylG(RT, RT, zt1 - zt0, 40, true), TAU * RT, zt1 - zt0)), K.drum);
    S.w(at(torG(RT - 0.02, 0.012, 6, 40), 0, (zt1 - zt0) / 2, 0, HPI, 0, 0), K.stainless);
  });
  S.w(at(new THREE.CircleGeometry(RT, 40), 0, yC, zt0), K.drum);
  for (let i = 0; i < 3; i++) {
    const a = HPI + (i / 3) * TAU;
    // paleta: trapecio extruido a lo largo del eje; +Y local apunta hacia el centro del tambor (ángulo a + π)
    S.p(at(polyExtrude([[-0.03, 0], [0.03, 0], [0.012, 0.045], [-0.012, 0.045]], zt0, zt1 - 0.02, 20), 0, 0, 0, 0, 0, a + HPI), 'blanco', trs(Math.cos(a) * (RT - 0.002), yC + Math.sin(a) * (RT - 0.002), 0));
  }
  // cuba de plástico gris con nervios, contrapeso, resortes y amortiguadores
  const RC = 0.255, zc0 = -0.235, zc1 = zf - 0.1;
  S.in(M4(0, yC, (zc0 + zc1) / 2, HPI, 0, 0), () => {
    S.p(cylG(RC, RC, zc1 - zc0, 48, true), 'gris');
    for (const dz of [-0.14, -0.03, 0.08]) S.p(at(torG(RC, 0.007, 5, 48), 0, dz, 0, HPI, 0, 0), 'gris');
  });
  S.p(at(new THREE.RingGeometry(0.17, RC, 48, 1), 0, yC, zc1), 'gris');
  S.p(at(new THREE.CircleGeometry(RC, 48), 0, yC, zc0, 0, PI, 0), 'gris');
  S.w(rboxG(0.44, 0.09, 0.1, 0.01, 1), K.concreteSmooth, trs(0, yC + RC + 0.025, 0.13));      // contrapeso
  for (const sx of [-1, 1]) S.inst(boltGeo(), K.steelGrey, trs(sx * 0.15, yC + RC + 0.04, 0.18, HPI, 0, 0));
  for (const sx of [-1, 1]) {
    const a = [sx * 0.13, yC + Math.sqrt(RC * RC - 0.13 * 0.13) + 0.004, -0.04], b = [sx * (xs - 0.03), yB1 - 0.012, -0.04];   // de la cuba al riel
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    S.raw(xf(tubePath(helixPts(0.011, 0.014, len - 0.028, 26, 6), 0.0018, 5), alongM(a, b)), K.steelGrey);
    S.w(cylBetween(a, [a[0] + d[0] * 0.016, a[1] + d[1] * 0.016, a[2]], 0.002, 6), K.steelGrey);    // ganchos de los extremos
    S.w(cylBetween([b[0] - d[0] * 0.016, b[1] - d[1] * 0.016, b[2]], b, 0.002, 6), K.steelGrey);
    const d0 = [sx * 0.1, yC - RC + 0.01, 0.0], d1 = [sx * 0.2, yB0 + 0.015, 0.02];   // amortiguadores
    S.p(cylBetween(d0, [lerp(d0[0], d1[0], 0.55), lerp(d0[1], d1[1], 0.55), lerp(d0[2], d1[2], 0.55)], 0.016, 12), 'negro');
    S.w(cylBetween(d0, d1, 0.006, 8), K.chrome);
  }
  // jabonera con fuelle, electroválvula y presostato
  S.pbox('blanco', -0.28, yP - 0.005, 0.0, -0.08, yB1 - 0.02, zf - 0.03);
  S.r(tubePath(curvePts([[-0.18, yP - 0.005, 0.12], [-0.17, yP - 0.04, 0.13], [-0.14, yC + RC - 0.01, 0.12]], 12), 0.022, 10), 'gris');
  S.p(cylZ(0.018, 0.05, -0.2, yB1 - 0.045, -zf + 0.06, 14), 'blanco');
  S.p(rboxG(0.03, 0.035, 0.03, 0.004), 'negro', trs(-0.22, yB1 - 0.045, -zf + 0.09));
  S.p(rboxG(0.03, 0.035, 0.03, 0.004), 'azul', trs(-0.18, yB1 - 0.045, -zf + 0.09));
  S.r(tubePath(curvePts([[-0.2, yB1 - 0.045, -zf + 0.115], [-0.2, yB1 - 0.03, -0.05], [-0.19, yB1 - 0.03, 0.0]], 16), 0.008, 8), 'gris');
  S.p(cylX(0.032, 0.02, xs - t - 0.01, yB1 - 0.08, -0.12, 20), 'blanco');
  S.r(tubePath(curvePts([[xs - t - 0.02, yB1 - 0.08, -0.12], [xs - 0.05, yC, -0.15], [0.12, yC - RC + 0.02, -0.12]], 20), 0.003, 5), 'grisClaro');
  // caja de la electrónica (abierta) y la plaqueta sacada sobre el contrapeso, con sus cables
  S.pbox('grisOscuro', 0.01, yP - 0.005, zf - 0.11, 0.27, yP + 0.006, zf - 0.03);
  for (const x of [0.01, 0.262]) S.pbox('grisOscuro', x, yP + 0.006, zf - 0.11, x + 0.008, yB1 - 0.03, zf - 0.03);
  const pcbF = M4(0.05, yC + RC + 0.07, 0.13, 0, 0.12, 0);
  let pin = null;
  S.in(pcbF, () => { pcbBoard(S, r, 0.18, 0.09); pin = S.pt(0.07, 0.01, 0.02); });
  ['rojo', 'azul', 'marron', 'amarillo', 'negro'].forEach((c, i) => {
    S.r(tubePath(curvePts([[pin.x - i * 0.006, pin.y, pin.z], [pin.x + 0.03, pin.y + 0.03, pin.z + 0.02], [0.16, yP + 0.03, zf - 0.07], [0.14 + i * 0.01, yP, zf - 0.07]], 24), 0.0022, 5), c);
  });
  ['marron', 'azul', 'negro'].forEach((c, i) => {                                                 // mazo hacia atrás
    S.r(tubePath(curvePts([[0.2, yP + 0.01, zf - 0.08], [xs - 0.04, yB1 - 0.04 - i * 0.006, 0.0], [xs - 0.04, yB1 - 0.04 - i * 0.006, -0.2], [-0.15, yB1 - 0.03, -zf + 0.08]], 40), 0.0022, 5), c);
  });
  // motor bajo la cuba (polea atrás), polea grande de aluminio y correa poly-V
  const zP = -zf + 0.03, ym = yB0 + 0.01;
  S.in(M4(0, ym, zP + 0.1275, 0, HPI, 0), () => washerMotor(S));
  S.w(at(hollowCyl(0.124, 0.14, 0.022, 48), 0, yC, zP, HPI, 0, 0), K.aluminumGrey);
  for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.5; S.w(boxBetween([0, yC, zP], [Math.cos(a) * 0.126, yC + Math.sin(a) * 0.126, zP], 0.03, 0.014), K.aluminumGrey); }
  S.w(cylZ(0.032, 0.04, 0, yC, zP + 0.01, 20), K.aluminumGrey);
  S.w(cylZ(0.012, 0.03, 0, yC, zP - 0.02, 12), K.steelGrey);
  polyVBelt(S, [0, yC], 0.1425, [0, ym + 0.056], 0.0145, zP);
  // ---------------------------------------------------------------- tapa superior apoyada (+X) y panel trasero (−X)
  // la tapa (aglomerado laminado de 30 mm) se apoya con el canto superior contra el lateral (x = 0,30)
  const tA = 0.2, tx = xs + 0.03 * Math.cos(tA) + 0.57 * Math.sin(tA);
  S.in(M4(tx, 0.006, 0.02, 0, 0, tA), () => S.w(rboxG(0.03, 0.57, 0.6, 0.003), K.acWhite, trs(-0.015, 0.285, 0)));
  // panel trasero (chapa galvanizada) apoyado en el lateral izquierdo; los detalles van en su cara exterior (−X)
  const bA = -0.145, bx = -xs - 0.003 * Math.cos(bA) + 0.8 * Math.sin(bA);
  S.in(M4(bx, 0.001, 0.0, 0, 0, bA), () => {
    S.box(K.steelGrey, -0.003, 0, -0.29, 0.003, 0.8, 0.29);
    S.p(cylX(0.026, 0.004, -0.005, 0.62, 0.12, 20), 'negro');                                 // tapón del pasacable
    S.p(boxMinMax(-0.006, 0.05, -0.2, -0.003, 0.1, -0.1), 'gris');                             // gancho de manguera
    S.a(new THREE.PlaneGeometry(0.1, 0.09), 'peligro', trs(-0.0035, 0.55, -0.12, 0, -HPI, 0));
  });
  // ---------------------------------------------------------------- piezas en el piso (adelante a la derecha)
  S.in(M4(0.36, 0, 0.47, 0, -0.6, 0), () => drainPump(S));
  S.p(cylBetween([0.05, 0.018, 0.5], [0.2, 0.018, 0.56], 0.018, 12), 'negro');                // amortiguador sacado
  S.w(cylBetween([0.2, 0.018, 0.56], [0.27, 0.018, 0.585], 0.006, 8), K.chrome);
  S.w(at(torG(0.15, 0.0045, 6, 48), -0.12, 0.0022, 0.5, HPI, 0, 0, 1, 1, 0.5), K.rubberBlack);  // correa vieja
  for (let k = 0; k < 2; k++) S.w(at(hollowCyl(0.017, 0.036, 0.017, 24), 0.12 + k * 0.08, 0.0085, 0.4 + k * 0.03, 0, 0, 0), K.steelRusty);   // rodamientos viejos
  scatterScrews(S, r, 7, 0.0, 0.3, 0.38, 0.5, 0, K.steelGrey);
  // ---------------------------------------------------------------- orden de trabajo pegada en el lateral derecho
  S.a(new THREE.PlaneGeometry(0.1, 0.125), 'orden', trs(xs + 0.0008, yB1 - 0.2, 0.08, 0, HPI, 0.03));
  for (const dz of [-0.04, 0.04]) S.p(boxMinMax(xs, yB1 - 0.142, 0.08 + dz - 0.012, xs + 0.0012, yB1 - 0.13, 0.08 + dz + 0.012), 'crema');
  return finish(group, S, { type: 'washerOnRepair', size: { w: 0.66, h: yB1, d: 0.62 }, seed, lights: [] });
}

// =====================================================================
// 5. AIRE ACONDICIONADO SPLIT EN REPARACIÓN (condensadora + evaporadora)
// =====================================================================
/** Hélice de 3 palas (helicoidales, dobles: cara de presión y de succión), plano XY, eje Z. */
const fanGeo = () => geoCached('helice3', () => {
  const blade = (rot) => {
    const pos = [], idx = [], nU = 7, nV = 5, r0 = 0.05, r1 = 0.195;
    const P = (u, v, side) => {
      const r = lerp(r0, r1, u), wA = lerp(0.6, 1.1, u), th = rot + 0.28 * u + (v - 0.5) * wA, pitch = lerp(0.55, 0.3, u);
      return [Math.cos(th) * r, Math.sin(th) * r, (v - 0.5) * wA * r * Math.tan(pitch) + side * 0.0015];
    };
    for (const side of [1, -1]) {
      const base = pos.length / 3;
      for (let i = 0; i <= nU; i++) for (let j = 0; j <= nV; j++) pos.push(...P(i / nU, j / nV, side));
      for (let i = 0; i < nU; i++) for (let j = 0; j < nV; j++) {
        const a = base + i * (nV + 1) + j, b = a + nV + 1;
        if (side > 0) idx.push(a, b, a + 1, b, b + 1, a + 1); else idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  return mergeG([blade(0), blade(TAU / 3), blade((2 * TAU) / 3)]);
});
/** Ménsula de ángulo 40 × 40 apoyada en el piso contra la pared (zW): brazo vertical, horizontal y riostra. */
function floorBracket(S, xb, zW, yA, len) {
  const K = S.K, G = K.steelGrey;
  S.box(G, xb - 0.02, 0, zW, xb + 0.02, yA, zW + 0.004);                  // brazo vertical (ala contra la pared)
  S.box(G, xb - 0.002, 0, zW, xb + 0.002, yA, zW + 0.04);
  S.box(G, xb - 0.02, yA - 0.004, zW, xb + 0.02, yA, zW + len);           // brazo horizontal
  S.box(G, xb - 0.002, yA - 0.04, zW, xb + 0.002, yA, zW + len);
  S.w(boxBetween([xb, 0.03, zW + 0.03], [xb, yA - 0.035, zW + len * 0.72], 0.004, 0.03), G);   // riostra
  for (const y of [0.06, yA - 0.07]) S.inst(boltGeo(), K.steelGrey, trs(xb, y, zW + 0.004, HPI, 0, 0));   // tarugos
  for (const z of [zW + 0.1, zW + 0.34]) S.r(boxMinMax(xb - 0.022, yA, z - 0.025, xb + 0.022, yA + 0.02, z + 0.025), 'negro');   // gomas antivibratorias
}
/** Condensadora de 0,80 × 0,58 × 0,28 m: rejilla y hélice al frente, serpentina con aletas a la izquierda y
 * atrás, válvulas de servicio y bornera a la vista (tapa de válvulas sacada y apoyada arriba). Base en y = 0. */
function condenser(S, r) {
  const K = S.K, P = K.acPaint, W = 0.8, z0 = -0.14, z1 = 0.14, yb = 0.03, yt = 0.58;
  for (const x of [-0.28, 0.28]) S.box(P, x - 0.025, 0, -0.16, x + 0.025, yb, 0.16);                // patas
  S.box(P, -W / 2, yb, z0, W / 2, yb + 0.015, z1);                                                    // bandeja
  // frente con la boca del ventilador
  const fx = -0.12, fy = (yb + yt) / 2, half = 0.215, rh = 0.2, zf0 = z1 - 0.008;
  S.w(squareHole(fx, fy, half, rh, zf0, z1), P);
  S.box(P, -W / 2, yb, zf0, W / 2, fy - half, z1);
  S.box(P, -W / 2, fy + half, zf0, W / 2, yt, z1);
  S.box(P, -W / 2, fy - half, zf0, fx - half, fy + half, z1);
  S.box(P, fx + half, fy - half, zf0, W / 2, fy + half, z1);
  S.in(M4(fx, fy, z1, HPI, 0, 0), () => S.w(latheG([[rh, 0], [rh - 0.003, -0.012], [rh + 0.004, -0.04], [rh + 0.014, -0.05]], 48), P));   // tobera
  // hélice, motor y soporte
  S.p(fanGeo(), 'negro', trs(fx, fy, 0.085, 0, 0, r() * TAU));
  S.p(cylZ(0.045, 0.05, fx, fy, 0.085, 20), 'negro');
  S.p(cylZ(0.05, 0.07, fx, fy, 0.025, 20), 'grisOscuro');
  for (const dx of [-0.035, 0.035]) S.pbox('negro', fx + dx - 0.012, yb + 0.015, -0.01, fx + dx + 0.012, yt - 0.01, 0.0);
  // rejilla: aros concéntricos + rayos
  const zg = z1 + 0.012;
  for (let k = 0; k < 6; k++) S.p(at(torG(0.045 + k * 0.03, 0.0026, 4, 48), fx, fy, zg), 'negro');
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * TAU;
    S.p(boxBetween([fx + Math.cos(a) * 0.035, fy + Math.sin(a) * 0.035, zg], [fx + Math.cos(a) * 0.212, fy + Math.sin(a) * 0.212, z1 + 0.002], 0.004, 0.005), 'negro');
  }
  S.p(cylZ(0.04, 0.006, fx, fy, zg, 24), 'negro');
  // tapa superior
  S.box(P, -W / 2 - 0.006, yt, z0 - 0.006, W / 2 + 0.006, yt + 0.012, z1 + 0.006);
  // serpentina: aletas a la izquierda y atrás, curvas de cobre al frente, rejilla de alambre
  S.box(K.fins, -W / 2, yb + 0.02, z0 + 0.005, -W / 2 + 0.022, yt - 0.015, z1 - 0.02);
  S.box(K.fins, -W / 2, yb + 0.02, z0, W / 2 - 0.15, yt - 0.015, z0 + 0.022);
  S.box(K.steelGrey, -W / 2, yb + 0.02, z1 - 0.02, -W / 2 + 0.024, yt - 0.015, z1 - 0.016);
  for (let y = yb + 0.035; y < yt - 0.03; y += 0.024) S.raw(scaleUV(at(torG(0.0095, 0.0042, 4, 10, PI), -W / 2 + 0.011, y + 0.0095, z1 - 0.016, 0, -HPI, -HPI), 0.03, 0.026), K.copper);   // curvas en U
  for (let y = yb + 0.04; y < yt - 0.01; y += 0.03) S.p(cylZ(0.0018, z1 - z0 - 0.02, -W / 2 - 0.004, y, -0.01, 6), 'negro');
  for (const z of [z0 + 0.03, z1 - 0.05]) S.p(cylY(0.0018, 0.0018, yt - yb - 0.03, -W / 2 - 0.006, yb + 0.02, z, 6), 'negro');
  // lateral derecho con el hueco de servicio (tapa de válvulas sacada)
  const xr = W / 2, sz1 = -0.02, sy1 = 0.25;     // hueco de servicio: z de z0 a sz1, y de yb a sy1
  S.box(P, xr - 0.008, sy1, z0, xr, yt, z1);
  S.box(P, xr - 0.008, yb, sz1, xr, sy1, z1);
  S.pbox('grisOscuro', xr - 0.07, yb + 0.015, z0 + 0.01, xr - 0.066, sy1, sz1);                     // tabique interior
  S.pbox('grisOscuro', xr - 0.07, sy1 - 0.004, z0 + 0.01, xr - 0.008, sy1, sz1);
  for (const [yv, rv] of [[0.1, 0.008], [0.165, 0.011]]) {                                            // válvulas de servicio
    S.w(rboxG(0.032, 0.04, 0.03, 0.004), K.brass, trs(xr - 0.045, yv, -0.08));
    S.w(cylX(rv, 0.03, xr - 0.016, yv, -0.08, 14), K.brass);
    S.w(cylX(rv + 0.004, 0.014, xr - 0.003, yv, -0.08, 6), K.brass);                                 // tapón hexagonal
    S.w(cylY(0.005, 0.005, 0.022, xr - 0.045, yv + 0.02, -0.08, 10), K.brass);                       // vástago
    S.raw(tubePath(curvePts([[xr - 0.06, yv, -0.08], [xr - 0.09, yv + 0.01, -0.07], [xr - 0.12, yv + 0.06, -0.05]], 12), rv * 0.6, 8), K.copper);
  }
  S.w(cylZ(0.0045, 0.022, xr - 0.045, 0.1, -0.056, 10), K.brass);                                     // pico de servicio
  S.p(rboxG(0.02, 0.03, 0.07, 0.003), 'blanco', trs(xr - 0.02, 0.215, -0.07));                       // bornera
  ['marron', 'azul', 'amarillo', 'negro'].forEach((c, i) => S.r(tubePath(curvePts([[xr - 0.012, 0.225, -0.095 + i * 0.016], [xr - 0.03, 0.235, -0.095 + i * 0.016], [xr - 0.06, 0.24, -0.1 + i * 0.01]], 8), 0.0018, 5), c));
  S.a(new THREE.PlaneGeometry(0.12, 0.075), 'placaDatos', trs(xr + 0.0008, 0.45, 0.06, 0, HPI, 0));
  S.a(new THREE.PlaneGeometry(0.05, 0.045), 'peligro', trs(xr + 0.0008, 0.3, -0.09, 0, HPI, 0));
  // tapa de válvulas sacada, apoyada arriba con sus tornillos y un capacitor nuevo
  S.in(M4(0.22, yt + 0.012, 0.02, 0, 0.35, 0), () => {
    S.box(P, -0.07, 0, -0.06, 0.07, 0.002, 0.06);
    S.box(P, -0.07, 0, 0.058, 0.07, 0.09, 0.06);
  });
  for (let k = 0; k < 3; k++) S.inst(screwGeo(), K.steelGrey, trs(0.08 + k * 0.025, yt + 0.0146, 0.09 + k * 0.01, -0.13, r() * TAU, HPI));
  capacitorInst(S, -0.05, yt + 0.012, 0.05, 0.025, 0.09, 0.6, true);
}
/** Evaporadora (0,80 × 0,28 × 0,20 m) con el frente levantado: filtros, serpentina, salida con aleta. Origen: arista inferior trasera. */
function evaporator(S) {
  const K = S.K, A = K.acWhite, W = 0.8;
  S.w(rboxG(W, 0.26, 0.13, 0.02, 2), A, trs(0, 0.15, 0.065));                                       // chasis
  S.pbox('grisOscuro', -0.34, 0.022, 0.1, 0.34, 0.08, 0.185);                                         // boca de salida (turbina)
  S.w(rboxG(W, 0.03, 0.07, 0.012, 1), A, trs(0, 0.015, 0.165));                                     // piso de la salida
  for (const sx of [-1, 1]) S.w(rboxG(0.05, 0.27, 0.2, 0.02, 2), A, trs(sx * (W / 2 - 0.025), 0.135, 0.1));   // tapas laterales
  S.in(M4(0, 0.03, 0.19, 0.55, 0, 0), () => S.w(rboxG(0.66, 0.012, 0.065, 0.005, 1), A, trs(0, 0, 0.03)));   // aleta deflectora abierta
  S.w(at(boxG(0.7, 0.18, 0.025), 0, 0.17, 0.15, 0.18, 0, 0), K.fins);                                // serpentina (inclinada)
  {                                                                                                   // filtro izquierdo (el derecho está sacado)
    const x = -0.18;
    S.w(boxMinMax(x - 0.175, 0.09, 0.172, x + 0.175, 0.1, 0.18), A);
    S.w(boxMinMax(x - 0.175, 0.26, 0.172, x + 0.175, 0.27, 0.18), A);
    S.w(boxMinMax(x - 0.175, 0.1, 0.172, x - 0.165, 0.26, 0.18), A);
    S.w(boxMinMax(x + 0.165, 0.1, 0.172, x + 0.175, 0.26, 0.18), A);
    S.fx(new THREE.PlaneGeometry(0.33, 0.16), K.filterMesh, trs(x, 0.18, 0.176));
  }
  for (let k = 0; k < 14; k++) S.pbox('grisOscuro', -0.34 + k * 0.05, 0.2795, 0.02, -0.31 + k * 0.05, 0.2805, 0.11);   // rejilla de toma superior
  // frente levantado (bisagra arriba adelante)
  S.in(M4(0, 0.272, 0.145, -1.75, 0, 0), () => {
    S.w(rboxG(0.76, 0.19, 0.012, 0.006, 1), A, trs(0, -0.095, 0.05));
    S.a(new THREE.PlaneGeometry(0.1, 0.025), 'displayAire', trs(0.27, -0.17, 0.0568));
  });
  S.a(new THREE.PlaneGeometry(0.16, 0.034), 'notaAire', trs(W / 2 + 0.0008, 0.16, 0.11, 0, HPI, 0.06));
  return { tail: [W / 2 - 0.06, 0.05, 0.015] };   // salida de la cola de caños (atrás a la derecha)
}

/**
 * Unidad exterior (condensadora) sobre dos ménsulas de ángulo apoyadas en el piso contra la pared, y
 * unidad interior (evaporadora) apoyada contra la pared sobre un cartón, con el frente levantado,
 * un filtro sacado y la cola de caños (cobre aislado + desagote + cable) por el piso. En reparación:
 * válvulas de servicio a la vista, tapa sacada, capacitor nuevo arriba. Frente +Z; pared en z = −0,25.
 */
export function makeSplitUnits(M, { seed = 5 } = {}) {
  const K = kitOf(M), r = rnd(seed);
  const group = new THREE.Group();
  group.name = 'splitEnReparacion';
  const S = new Shop(K, 'split'), zW = -0.25, yA = 0.25, xo = -0.47, xi = 0.5;
  // ---------------------------------------------------------------- condensadora sobre ménsulas
  for (const dx of [-0.28, 0.28]) floorBracket(S, xo + dx, zW, yA, 0.42);
  S.in(M4(xo, yA + 0.02, zW + 0.2, 0, 0, 0), () => condenser(S, r));
  // ---------------------------------------------------------------- evaporadora apoyada contra la pared
  const al = 0.14, zE = zW + 0.28 * Math.sin(al) + 0.001;
  S.box(K.cardboard, xi - 0.46, 0, zW + 0.005, xi + 0.46, 0.005, zW + 0.42);                          // cartón en el piso
  let tail = null;
  S.in(M4(xi, 0.005, zE, -al, 0, 0), () => { const e = evaporator(S); tail = S.pt(...e.tail); });
  // filtro sacado, apoyado en el cartón
  S.in(M4(xi - 0.2, 0.005, zW + 0.33, 0, 0.25, 0), () => {
    S.box(K.acWhite, -0.175, 0, -0.09, 0.175, 0.008, -0.08);
    S.box(K.acWhite, -0.175, 0, 0.08, 0.175, 0.008, 0.09);
    S.box(K.acWhite, -0.175, 0, -0.08, -0.165, 0.008, 0.08);
    S.box(K.acWhite, 0.165, 0, -0.08, 0.175, 0.008, 0.08);
    S.fx(new THREE.PlaneGeometry(0.33, 0.16), K.filterMesh, trs(0, 0.004, 0, -HPI, 0, 0));
  });
  // cola: caños de cobre aislados + desagote + cable, encintados en PVC gris; sale atrás a la
  // derecha, baja al piso, corre junto al lateral y dobla hacia adelante (extremos con tapones)
  const yb = 0.026, end = [xi + 0.25, yb, zW + 0.45];
  const ctrl = [[tail.x, tail.y, tail.z], [tail.x + 0.05, tail.y - 0.015, tail.z - 0.005], [xi + 0.43, 0.03, zW + 0.06], [xi + 0.44, yb, zW + 0.28], [xi + 0.36, yb, zW + 0.42], end];
  const bundle = curvePts(ctrl, 48);
  S.p(tubePath(bundle, 0.024, 10), 'grisClaro');
  for (let k = 0; k < 7; k++) {                                                                       // vueltas de cinta
    const p = bundle[10 + k * 5], q = bundle[11 + k * 5];
    S.p(xf(at(torG(0.0246, 0.0018, 4, 16), 0, 0, 0, HPI, 0, 0), alongM(p.toArray(), q.toArray())), 'gris');
  }
  const dir = V3(end[0] - ctrl[4][0], 0, end[2] - ctrl[4][2]).normalize(), side = V3(-dir.z, 0, dir.x);
  const at2 = (off, len, y) => { const v = V3(...end).addScaledVector(side, off).addScaledVector(dir, len); return [v.x, y, v.z]; };
  for (const [off, rr, len] of [[-0.009, 0.0032, 0.08], [0.009, 0.0048, 0.1]]) {                      // caños 1/4" y 3/8"
    S.r(cylBetween(at2(off, 0, yb), at2(off, len * 0.45, 0.019), rr + 0.006, 10), 'negro');           // aislante
    S.w(cylBetween(at2(off, 0, yb), at2(off, len, 0.013), rr, 10), K.copper);
    S.w(cylBetween(at2(off, len, 0.013), at2(off, len + 0.02, 0.012), rr + 0.005, 6), K.brass);         // tuerca flare
    S.p(cylBetween(at2(off, len + 0.02, 0.012), at2(off, len + 0.035, 0.0115), rr + 0.004, 10), 'amarillo');   // tapón
  }
  S.p(tubePath(curvePts([at2(-0.024, 0, yb), at2(-0.03, 0.08, 0.014), at2(-0.04, 0.17, 0.0095)], 12), 0.0095, 8), 'gris');   // desagote
  const cb = at2(0.03, 0.14, 0.0048);
  S.r(tubePath(curvePts([at2(0.024, 0, yb), at2(0.028, 0.07, 0.008), cb], 10), 0.0045, 6), 'grisClaro');   // cable
  ['marron', 'azul', 'verde', 'negro'].forEach((c, i) => S.r(cylBetween(cb, [cb[0] + dir.x * 0.03 + side.x * (i - 1.5) * 0.004, 0.0013, cb[2] + dir.z * 0.03 + side.z * (i - 1.5) * 0.004], 0.0012, 4), c));
  return finish(group, S, { type: 'splitUnits', size: { w: 1.8, h: yA + 0.02 + 0.592, d: 0.5 }, wallZ: zW, seed, lights: [] });
}

// =====================================================================
// 6. CARRO DE HERRAMIENTAS ROJO (3 bandejas) con bomba de vacío y garrafa
// =====================================================================
/** Bandeja estampada de 0,72 × 0,40 m: fondo, paredes con esquinas redondeadas y borde enrollado. */
function cartTray(S, y0, L = 0.72, Wd = 0.4, dep = 0.07) {
  const R = S.K.redPaint, rc = 0.022, t = 0.0015, hx = L / 2, hz = Wd / 2;
  S.box(R, -hx + rc, y0, -hz, hx - rc, y0 + t, hz);
  S.box(R, -hx, y0, -hz + rc, -hx + rc, y0 + t, hz - rc);
  S.box(R, hx - rc, y0, -hz + rc, hx, y0 + t, hz - rc);
  for (const sz of [-1, 1]) S.box(R, -hx + rc, y0, sz * hz - (sz > 0 ? t : 0), hx - rc, y0 + dep, sz * hz + (sz < 0 ? t : 0));
  for (const sx of [-1, 1]) S.box(R, sx * hx - (sx > 0 ? t : 0), y0, -hz + rc, sx * hx + (sx < 0 ? t : 0), y0 + dep, hz - rc);
  for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    const cx = sx * (hx - rc), cz = sz * (hz - rc), a0 = Math.atan2(sx, sz) - PI / 4;   // cuarto de cilindro hacia afuera
    S.w(at(cylG(rc, rc, dep, 8, true, a0, HPI), cx, y0 + dep / 2, cz), R);
    S.w(at(cylG(rc, rc, t, 8, false, a0, HPI), cx, y0 + t / 2, cz), R);
    S.w(at(torG(rc, 0.006, 6, 8, HPI), cx, y0 + dep, cz, HPI, 0, Math.atan2(sz, sx) - PI / 4), R);    // borde enrollado (esquina)
  }
  for (const sz of [-1, 1]) S.w(cylX(0.006, L - 2 * rc, 0, y0 + dep, sz * hz, 10), R);
  for (const sx of [-1, 1]) S.w(cylZ(0.006, Wd - 2 * rc, sx * hx, y0 + dep, 0, 10), R);
}
/** Rueda de carro Ø 100 mm (giratoria con freno o fija). Placa arriba en yTop. */
function cartCaster(S, x, z, yTop, swivel, ry = 0) {
  const K = S.K;
  S.in(M4(x, 0, z, 0, ry, 0), () => {
    S.box(K.steelGrey, -0.035, yTop - 0.005, -0.03, 0.035, yTop, 0.03);
    if (swivel) S.w(cylY(0.026, 0.026, 0.012, 0, yTop - 0.017, 0, 16), K.steelGrey);
    const yf = swivel ? yTop - 0.017 : yTop - 0.005;
    for (const sz of [-1, 1]) S.w(boxBetween([0.01, yf, sz * 0.021], [-0.004, 0.05, sz * 0.021], 0.03, 0.004), K.steelGrey);
    S.w(cylZ(0.05, 0.032, -0.004, 0.05, 0, 24), K.rubberBlack);
    S.p(cylZ(0.026, 0.036, -0.004, 0.05, 0, 16), 'grisClaro');
    S.w(cylZ(0.006, 0.05, -0.004, 0.05, 0, 8), K.chrome);
    if (swivel) S.p(boxBetween([0.02, 0.07, 0], [0.05, 0.08, 0], 0.02, 0.012), 'naranja');   // freno
  });
}
/** Bomba de vacío de doble etapa (0,30 × 0,23 × 0,13 m) con manómetro, manija y cable. Base en y = 0. */
function vacuumPump(S) {
  const K = S.K;
  for (const [x, z] of [[-0.12, -0.05], [-0.12, 0.05], [0.12, -0.05], [0.12, 0.05]]) S.r(cylY(0.01, 0.01, 0.008, x, 0, z, 10), 'negro');
  S.w(rboxG(0.3, 0.012, 0.13, 0.004), K.steelBlack, trs(0, 0.014, 0));                     // base
  const ym = 0.02 + 0.058;
  S.w(cylX(0.058, 0.14, 0.07, ym, 0, 24), K.steelBlack);                                    // motor
  for (let k = 0; k < 5; k++) S.w(cylX(0.0615, 0.004, 0.02 + k * 0.022, ym, 0, 24), K.steelBlack);   // aletas de refrigeración
  S.p(at(latheG([[0.056, 0], [0.056, 0.012], [0.045, 0.022], [0, 0.026]], 20), 0.14, ym, 0, 0, 0, -HPI), 'negro');   // tapa del ventilador
  S.p(rboxG(0.03, 0.02, 0.04, 0.004), 'negro', trs(0.11, ym + 0.064, 0));
  S.p(rboxG(0.012, 0.008, 0.018, 0.002), 'rojo', trs(0.11, ym + 0.077, 0));                 // llave de encendido
  S.p(rboxG(0.13, 0.13, 0.12, 0.012, 2), 'amarillo', trs(-0.075, 0.02 + 0.065, 0));        // cuerpo de la bomba
  S.a(new THREE.PlaneGeometry(0.11, 0.048), 'bombaVacio', trs(-0.075, 0.1, 0.0605));
  S.p(cylZ(0.012, 0.004, -0.11, 0.045, 0.0615, 16), 'naranja');                             // visor de aceite
  S.w(at(torG(0.012, 0.0022, 4, 16), -0.11, 0.045, 0.0635), K.chrome);
  S.p(cylY(0.014, 0.014, 0.018, -0.1, 0.15, -0.03, 14), 'negro');                           // tapón de llenado
  S.p(cylY(0.01, 0.01, 0.022, -0.05, 0.15, -0.035, 12), 'negro');                           // escape
  for (const [x, rr, cap] of [[-0.11, 0.0055, 'rojo'], [-0.075, 0.008, 'negro']]) {         // bocas 1/4" y 3/8" con tapones
    S.w(cylY(rr + 0.003, rr + 0.003, 0.008, x, 0.15, 0.03, 6), K.brass);
    S.w(cylY(rr, rr, 0.014, x, 0.158, 0.03, 10), K.brass);
    S.p(cylY(rr + 0.002, rr + 0.002, 0.008, x, 0.172, 0.03, 10), cap);
  }
  S.w(cylY(0.004, 0.004, 0.025, -0.04, 0.15, 0.03, 8), K.brass);                           // manómetro de vacío
  S.r(cylZ(0.024, 0.016, -0.04, 0.198, 0.03, 20), 'azul');
  S.a(new THREE.CircleGeometry(0.02, 20), 'manoBaja', trs(-0.04, 0.198, 0.0385));
  S.p(tubePath(curvePts([[-0.125, 0.15, 0], [-0.115, 0.205, 0], [-0.06, 0.225, 0], [0.04, 0.225, 0], [0.1, 0.2, 0], [0.11, 0.14, 0]], 24), 0.009, 8, true), 'negro');   // manija
  S.r(tubePath(curvePts([[0.165, ym, 0.0], [0.2, ym - 0.03, 0.03], [0.22, 0.008, 0.06]], 12), 0.0035, 6), 'negro');   // cable
}
/** Paño de limpieza arrugado (icosaedro deformado, caras planas = pliegues). */
function ragGeo(seed) {
  return geoCached('trapo' + seed, () => {
    const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.75 + 0.35 * hash2(Math.round(x * 7), Math.round(y * 7), Math.round(z * 7) + seed);
      p.setXYZ(i, x * k * 0.11, Math.max(-0.15, y * k) * 0.035 + 0.006, z * k * 0.08);
    }
    g.computeVertexNormals();
    return g;
  });
}

/**
 * Carro de herramientas rojo de 3 bandejas (0,72 × 0,40 m, manija cromada en +X, 2 ruedas giratorias
 * con freno del lado de la manija y 2 fijas). Arriba: bomba de vacío y garrafa de R-410A; al medio:
 * maletín, lubricante en aerosol, cinta y una llave francesa; abajo: aceite para la bomba, gas para
 * soplete con su antorcha, un rollo chico de caño y trapos. Frente +Z (largo sobre X).
 */
export function makeToolCart(M, { seed = 6 } = {}) {
  const K = kitOf(M), r = rnd(seed);
  const group = new THREE.Group();
  group.name = 'carroHerramientas';
  const S = new Shop(K, 'carro'), L = 0.72, Wd = 0.4, ys = [0.13, 0.42, 0.71], ux = L / 2 - 0.02, uz = Wd / 2 - 0.02;
  for (const y of ys) cartTray(S, y, L, Wd);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    S.w(cylY(0.0125, 0.0125, ys[2] + 0.07 - ys[0], sx * ux, ys[0], sz * uz, 12), K.redPaint);   // parantes
    for (const y of ys) S.inst(boltGeo(), K.steelGrey, trs(sx * (ux + 0.0125), y + 0.035, sz * uz, 0, 0, -sx * HPI));
  }
  // manija cromada con puño
  for (const sz of [-1, 1]) S.w(tubePath(curvePts([[ux, ys[2] + 0.06, sz * uz], [ux + 0.02, ys[2] + 0.12, sz * uz], [ux + 0.08, ys[2] + 0.16, sz * uz], [ux + 0.1, ys[2] + 0.17, sz * (uz - 0.03)], [ux + 0.1, ys[2] + 0.17, 0]], 20), 0.0125, 10), K.chrome);
  S.r(cylZ(0.017, 0.26, ux + 0.1, ys[2] + 0.17, 0, 16), 'negro');
  // ruedas: giratorias con freno del lado de la manija, fijas del otro
  for (const sz of [-1, 1]) {
    cartCaster(S, ux - 0.02, sz * (uz - 0.02), ys[0], true, r.range(-0.5, 0.5));
    cartCaster(S, -ux + 0.02, sz * (uz - 0.02), ys[0], false, 0);
  }
  // ---------------- bandeja superior: bomba de vacío y garrafa
  const yT = ys[2] + 0.0015;
  S.in(M4(-0.15, yT, -0.01, 0, 0.06, 0), () => vacuumPump(S));
  S.in(M4(0.2, yT, 0.0, 0, r.range(-0.5, 0.5), 0), () => gasCylinder(S, 'r410', 0.8));
  // ---------------- bandeja del medio: maletín, aerosol, cinta, llave francesa
  const yM = ys[1] + 0.0015;
  S.p(rboxG(0.36, 0.085, 0.27, 0.012, 2), 'negro', trs(-0.13, yM + 0.0425, -0.02, 0, 0.05, 0));
  for (const dx of [-0.1, 0.1]) S.p(rboxG(0.03, 0.03, 0.012, 0.003), 'amarillo', trs(-0.13 + dx, yM + 0.055, 0.12, 0, 0.05, 0));
  S.p(tubePath(curvePts([[-0.19, yM + 0.06, 0.118], [-0.17, yM + 0.07, 0.14], [-0.09, yM + 0.07, 0.14], [-0.07, yM + 0.06, 0.118]], 10), 0.007, 6), 'negro');
  S.w(cylY(0.033, 0.033, 0.19, 0.2, yM, -0.08, 20), K.aluminumGrey);                        // aerosol
  S.a(cylG(0.0334, 0.0334, 0.12, 20, true), 'spray', trs(0.2, yM + 0.08, -0.08, 0, 0.3, 0));
  S.p(cylY(0.03, 0.027, 0.04, 0.2, yM + 0.19, -0.08, 16), 'azul');
  S.p(at(hollowCyl(0.025, 0.04, 0.05, 24), 0.27, yM + 0.04, 0.1, HPI, 0.4, 0), 'grisClaro');   // cinta PVC acostada de canto
  S.w(rboxG(0.15, 0.01, 0.022, 0.004), K.chrome, trs(0.06, yM + 0.005, 0.12, 0, 0.3, 0));   // llave francesa
  S.w(rboxG(0.045, 0.012, 0.05, 0.006), K.chrome, trs(0.06 - Math.cos(0.3) * 0.085, yM + 0.006, 0.12 + Math.sin(0.3) * 0.085, 0, 0.3, 0));
  // ---------------- bandeja inferior: aceite, gas para soplete con antorcha, rollo chico, trapos
  const yB = ys[0] + 0.0015;
  S.p(latheG([[0, 0], [0.044, 0], [0.046, 0.01], [0.046, 0.15], [0.03, 0.18], [0.016, 0.19], [0, 0.19]], 20), 'blanco', trs(-0.26, yB, -0.09));
  S.a(cylG(0.0464, 0.0464, 0.09, 20, true, -1.2, 2.4), 'aceite', trs(-0.26, yB + 0.075, -0.09));
  S.p(cylY(0.016, 0.016, 0.022, -0.26, yB + 0.19, -0.09, 14), 'azul');
  S.in(M4(0.33, yB + 0.033, 0.1, 0, 0.1, HPI), () => {           // garrafita de gas para soplete, acostada (base en +X, antorcha hacia −X)
    S.p(cylY(0.033, 0.033, 0.22, 0, 0, 0, 20), 'amarillo');
    S.a(cylG(0.0334, 0.0334, 0.12, 20, true), 'mapp', trs(0, 0.1, 0));
    S.w(cylY(0.012, 0.016, 0.03, 0, 0.22, 0, 14), K.brass);
    S.w(cylY(0.006, 0.006, 0.09, 0, 0.25, 0, 10), K.brass);                                  // antorcha
    S.w(cylY(0.009, 0.007, 0.03, 0, 0.34, 0, 12), K.stainless);
  });
  S.in(M4(-0.21, yB, 0.08, 0, 0.7, 0), () => copperCoil(S, { Ro: 0.1, Ri: 0.065, h: 0.04, tube: 0.0024, ts: 20 }));
  S.r(ragGeo(7), 'rojo', trs(0.12, yB, -0.09, 0, 0.4, 0));
  S.r(ragGeo(8), 'crema', trs(0.24, yB, -0.05, 0, -0.9, 0, 0.8, 1.2, 0.9));
  return finish(group, S, { type: 'toolCart', size: { w: L, h: ys[2] + 0.07, d: Wd }, handle: '+X', seed, lights: [] });
}
