// =====================================================================
// props_home.js — KIT DE MOBILIARIO MODERNO para amueblar viviendas
// (casa de 3 dormitorios + 2 departamentos). Three.js r170, sin build.
//
// Estilo "moderno cálido": roble claro, blanco, negro mate, piedra/mármol,
// textiles de lino y bouclé en arena, oliva y terracota, toques de latón, plantas.
//
// CONVENCIONES (todas las fábricas):
//  · Metros, Y arriba. Cada fábrica devuelve un THREE.Group con el origen en el
//    PISO, en el centro de la huella. El FRENTE (de donde se usa el mueble) mira
//    a +Z con rotation.y = 0 y el LARGO va sobre X. Excepciones (documentadas en
//    cada fábrica): colgantes y cortina (origen en el techo / riel), cuadro
//    (centro del cuadro, dorso en z = 0), escalera (centro del arranque) y puerta
//    (centro inferior del vano, plano medio del muro en z = 0).
//  · UV en metros (worldUV / boxMinMax / generadores propios): cada textura usa
//    repeat = 1 / (metros que representa el dibujo).
//  · Partes estáticas fusionadas por material (Batcher); piezas repetidas
//    (sillas, banquetas, libros, hojas, flecos, anillas...) con InstancedMesh.
//  · No se crean luces: las pistas van en group.userData.lights =
//    [{ type: 'point'|'rect'|'spot', pos: [x, y, z] (local), color, intensity,
//       distance, w, h, dir? }]  (dir = hacia dónde emite rect/spot).
//    Intensidades orientativas en unidades de three r170 (cd para point/spot,
//    nits para rect), en la escala de las luces ya usadas en el proyecto.
//  · group.userData.size = { w, h, d } (caja del mueble en metros).
//  · Vidrio, espejo y emisivos sin castShadow. Sin marcas ni logos.
//  · Materiales propios (roble, nogal, lino, bouclé, terciopelo, punto, lana,
//    cuero, mármol Carrara, cuarzo, granito negro, latón cepillado, cerámica,
//    gres, espejo, emisivos) con texturas PROCEDURALES de canvas (color +
//    normal + rugosidad), cacheados por M con WeakMap. Las texturas se generan
//    una sola vez por módulo y se comparten entre materiales e instancias.
//  · Muebles idénticos (mismas opciones) comparten geometría: se devuelve un
//    clon de una plantilla cacheada (no modificar la geometría devuelta).
//
// ÍNDICE (todas reciben (M, opciones) y devuelven THREE.Group):
//  Living/comedor: makeSofa, makeArmchair, makeCoffeeTable, makeTVUnit, makeRug,
//    makeFloorLamp, makeBookshelf, makeSideTable, makeDiningSet, makePendantCluster,
//    makeWallArt, makeCurtain, makeMirror.
//  Cocina: makeKitchenRun, makeKitchenIsland.
//  Dormitorio: makeBed, makeNightstand, makeWardrobe, makeDesk, makeDresser.
//  Baño: makeVanity, makeToilet, makeShower, makeBathtub.
//  Arquitectura liviana: makeStair, makeRailing, makeInteriorDoor. Plantas: makePlantModern.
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
const sstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = new THREE.Vector3(0, 1, 0);
const num = (v, d) => (Number.isFinite(+v) ? +v : d);

/** rng() determinístico con atajos (range, int, pick). */
function rnd(seed = 1) {
  const r = rng(((num(seed, 1) | 0) * 7919 + 17) >>> 0);
  r.range = (a, b) => a + (b - a) * r();
  r.int = (a, b) => a + Math.floor(r() * (b - a + 1));
  r.pick = (arr) => arr[Math.floor(r() * arr.length) % arr.length];
  return r;
}
/** Mezcla un arreglo (Fisher–Yates) con un rnd. */
function shuffle(arr, r) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}

// ---------------------------------------------------------------- colores (en sRGB, como en un editor)
const _col = new THREE.Color();
function rgbOf(c) { const h = _col.set(c).getHex(); return [(h >> 16) & 255, (h >> 8) & 255, h & 255]; }
function cssRGB(r, g, b) { const f = (v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0'); return '#' + f(r) + f(g) + f(b); }
/** Color (número, CSS o THREE.Color) → '#rrggbb'. */
function css(c) { return '#' + _col.set(c).getHexString(); }
/** Mezcla a → b (t = 0 → a). */
function mixC(a, b, t) { const A = rgbOf(a), B = rgbOf(b); return cssRGB(lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t)); }

// Paleta de acentos del estilo (textiles)
const PAL = { arena: '#cbbfae', oliva: '#7d8b6a', terracota: '#b5653d', crema: '#ece6da', carbon: '#4a4744', ocre: '#c08a4b' };

// ---------------------------------------------------------------------
// Materiales de M con respaldo (si falta una clave no se rompe la escena)
// ---------------------------------------------------------------------
const FALLBACK = {
  // clave: [color, rugosidad, metalicidad, tipo]
  aluminumGrey: [0x9ea3a8, 0.35, 0.9], blackPaint: [0x1a1a1b, 0.9, 0], chrome: [0xd4d6d9, 0.12, 1],
  concreteSmooth: [0xa8a49c, 0.85, 0], darkGlass: [0x0a0c0e, 0.05, 0, 'glass85'], glass: [0xd8ece4, 0.04, 0, 'glass'],
  microcemento: [0xb3aca2, 0.7, 0], paintWhite: [0xd6d6d1, 0.85, 0], paintWarmWhite: [0xd1c4ad, 0.85, 0],
  plasticBlack: [0x151516, 0.45, 0], plasticWhite: [0xdedcd6, 0.42, 0], rubberBlack: [0x161617, 0.9, 0],
  stainless: [0xc4c8cc, 0.3, 1], steelBlack: [0x1b1c1e, 0.5, 0.6], steelGrey: [0x70757a, 0.45, 0.8],
  woodDark: [0x4a3020, 0.55, 0], woodRustic: [0x8a5a32, 0.75, 0], woodSlats: [0xa57b4f, 0.7, 0],
  subwayTile: [0xf0eee8, 0.25, 0], terracotta: [0xb0603c, 0.85, 0], porcellanatoKitchen: [0xcfcfcc, 0.5, 0],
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
    console.warn(`[props_home] Falta M.${key}: uso un material de respaldo.`);
    _fallback.set(key, f);
  }
  return f;
}

// ---------------------------------------------------------------------
// Cachés: materiales propios por M (WeakMap), texturas por módulo y
// plantillas de muebles por M (se devuelven clones que comparten geometría).
// ---------------------------------------------------------------------
const _NOM = {};
const _kits = new WeakMap();
const mkey = (M) => (M && typeof M === 'object' ? M : _NOM);
/** Material propio cacheado por (M, clave). */
function own(M, key, make) {
  const k0 = mkey(M);
  let map = _kits.get(k0);
  if (!map) { map = new Map(); _kits.set(k0, map); }
  let m = map.get(key);
  if (!m) { m = make(); if (!m.name) m.name = key; map.set(key, m); }
  return m;
}
const _tpl = new WeakMap();
/** Arma una vez la plantilla (M, clave) y devuelve un clon (geometrías y materiales compartidos). */
function cachedProp(M, key, build) {
  const k0 = mkey(M);
  let map = _tpl.get(k0);
  if (!map) { map = new Map(); _tpl.set(k0, map); }
  let t = map.get(key);
  if (!t) { t = build(); map.set(key, t); }
  return t.clone(true);
}
const keyOf = (name, o) => name + '|' + JSON.stringify(o);
const _geoCache = new Map();
/** Geometría compartida (independiente de M) cacheada por clave. */
function geoCached(key, make) {
  let g = _geoCache.get(key);
  if (!g) { g = make(); _geoCache.set(key, g); }
  return g;
}

// ---------------------------------------------------------------------
// Canvas y texturas
// ---------------------------------------------------------------------
const hasDOM = () => typeof document !== 'undefined' && typeof document.createElement === 'function';
function newCanvas(w, h) {
  if (hasDOM()) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  return null;
}
const canDraw = () => hasDOM() || typeof OffscreenCanvas !== 'undefined';
/** CanvasTexture con repetición: repeat = 1 / metros (UV en metros). */
function mkTex(canvas, meters = 1, srgb = true, metersV = meters, repeat = true) {
  if (!canvas) return null;
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / meters, 1 / metersV); }
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
const _tex = new Map();
function texCache(key, make) {
  if (_tex.has(key)) return _tex.get(key);
  const t = canDraw() ? make() : null;
  _tex.set(key, t);
  return t;
}
const EMPTY_SET = Object.freeze({ map: null, normalMap: null, roughnessMap: null });
/** Juego de texturas { map, normalMap, roughnessMap } cacheado (vacío sin DOM). */
function texSet(key, make) { return texCache(key, make) || EMPTY_SET; }
/** Mismo juego con otra escala (clona compartiendo la imagen: una sola subida a la GPU). */
function retile(set, meters, key) {
  return texCache(key, () => {
    const out = {};
    for (const k of ['map', 'normalMap', 'roughnessMap']) {
      const t = set[k];
      if (!t) { out[k] = null; continue; }
      const c = t.clone();
      c.repeat.set(1 / meters, 1 / meters);
      c.needsUpdate = true;
      out[k] = c;
    }
    return out;
  }) || EMPTY_SET;
}
/** Canvas con píxeles escritos por fill(data, w, h) (RGBA 0..255). */
function pixCanvas(w, h, fill) {
  const c = newCanvas(w, h);
  if (!c) return null;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  fill(img.data, w, h);
  ctx.putImageData(img, 0, 0);
  return c;
}
/** Canvas dibujado con la API 2D: draw(ctx, w, h). */
function drawCanvas(w, h, draw) {
  const c = newCanvas(w, h);
  if (!c) return null;
  draw(c.getContext('2d'), w, h);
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
/** Arma el juego de texturas desde buffers: C (RGBA), H (alturas mm), R (rugosidad 0..1). */
function buildSet(w, h, meters, C, H, R) {
  const out = { map: null, normalMap: null, roughnessMap: null };
  if (C) out.map = mkTex(pixCanvas(w, h, (d) => d.set(C)), meters, true);
  if (H) out.normalMap = mkTex(normalCanvas(H, w, h, (meters * 1000) / w, (meters * 1000) / h), meters, false);
  if (R) out.roughnessMap = mkTex(roughCanvas(R, w, h), meters, false);
  return out;
}
/** Estampa un punto redondo suave (con wrap) en un buffer RGBA y opcionalmente en alturas. */
function stampDot(C, H, S, cx, cy, rad, rgb, alpha, dh = 0) {
  const e = Math.ceil(rad + 1);
  for (let dy = -e; dy <= e; dy++) for (let dx = -e; dx <= e; dx++) {
    const dd = Math.hypot(dx + 0.5 - (cx % 1), dy + 0.5 - (cy % 1)) / rad;
    if (dd >= 1) continue;
    const a = alpha * (1 - dd * dd);
    const px = (((Math.floor(cx) + dx) % S) + S) % S, py = (((Math.floor(cy) + dy) % S) + S) % S, i = py * S + px;
    C[i * 4] = lerp(C[i * 4], rgb[0], a); C[i * 4 + 1] = lerp(C[i * 4 + 1], rgb[1], a); C[i * 4 + 2] = lerp(C[i * 4 + 2], rgb[2], a);
    if (H) H[i] += dh * (1 - dd * dd);
  }
}

// =====================================================================
// TEXTURAS PROCEDURALES (se generan una sola vez, perezosamente)
// =====================================================================
const ringBand = (g) => { const f = g - Math.floor(g); return sstep(0.55, 0.85, f) * (1 - sstep(0.88, 1, f)); };

/** Madera aceitada en tablas encoladas, veta a lo largo de U (1 m). kind: 'roble' | 'nogal'. */
function woodSet(kind) {
  return texSet('madera:' + kind, () => {
    const S = 1024, mm = 1000 / S, N = S * S;
    const P = kind === 'nogal'
      ? { seed: 71, early: [112, 78, 56], late: [66, 44, 32], pore: [40, 27, 20], rough: 0.5, strip: [90, 150], ring: [2.4, 4.8], tone: 0.12 }
      : { seed: 37, early: [222, 188, 144], late: [186, 144, 98], pore: [150, 110, 74], rough: 0.56, strip: [110, 180], ring: [2.6, 6.0], tone: 0.07 };
    const FA = fbm(S, S, 2, 48, 4, P.seed, 0.55), FL = fbm(S, S, 2, 4, 3, P.seed + 1), FP = fbm(S, S, 4, 256, 2, P.seed + 2, 0.45), FM = fbm(S, S, 6, 6, 4, P.seed + 3);
    const r = rng(P.seed + 9), strips = [];
    let acc = 0;
    while (acc < 1000 - P.strip[0] * 0.5) {
      const w = lerp(P.strip[0], P.strip[1], r());
      strips.push({ y0: acc, w, tone: 1 + (r() - 0.5) * 2 * P.tone, sp: lerp(P.ring[0], P.ring[1], r()), off: r() * 40, aA: 6 + r() * 26, aX: r() * 1000, aN: r() < 0.5 ? 1 : 2 });
      acc += w;
    }
    const k = 1000 / acc;
    for (const s of strips) { s.y0 *= k; s.w *= k; }
    const C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    let si = 0;
    for (let y = 0; y < S; y++) {
      const Y = (y + 0.5) * mm;
      while (si < strips.length - 1 && Y >= strips[si].y0 + strips[si].w) si++;
      const s = strips[si], ly = Y - s.y0, edge = Math.min(ly, s.w - ly);
      for (let x = 0; x < S; x++) {
        const i = y * S + x, X = (x + 0.5) * mm;
        const across = ly + s.off + s.aA * Math.cos((TAU * s.aN * (X - s.aX)) / 1000) + (FL[i] - 0.5) * 16 + (FA[i] - 0.5) * 4;
        const late = ringBand(across / s.sp);
        const pore = sstep(0.62, 0.86, FP[i]) * (0.35 + 0.65 * late);
        const t = s.tone * (1 + (FM[i] - 0.5) * 0.12 + (FA[i] - 0.5) * 0.08) * (edge < 0.7 ? 0.93 : 1);
        const ml = late * 0.85;
        let r0 = lerp(P.early[0], P.late[0], ml) * t, g0 = lerp(P.early[1], P.late[1], ml) * t, b0 = lerp(P.early[2], P.late[2], ml) * t;
        r0 = lerp(r0, P.pore[0], pore * 0.45); g0 = lerp(g0, P.pore[1], pore * 0.45); b0 = lerp(b0, P.pore[2], pore * 0.45);
        const j = i * 4;
        C[j] = r0; C[j + 1] = g0; C[j + 2] = b0; C[j + 3] = 255;
        H[i] = late * 0.03 - pore * 0.05 + (FM[i] - 0.5) * 0.02 - (edge < 0.7 ? 0.04 : 0);
        R[i] = P.rough + late * 0.04 + pore * 0.1 + (FM[i] - 0.5) * 0.05;
      }
    }
    return buildSet(S, S, 1, C, H, R);
  });
}

/** Lino: tejido tafetán con hilos irregulares (slubs). Gris claro: se tiñe con material.color. 0,2 m. */
function linenSet() {
  return texSet('lino', () => {
    const S = 512, p = 4, N = S * S;
    const FW = fbm(S, S, S / p, 6, 1, 21), FF = fbm(S, S, 6, S / p, 1, 22), FM = fbm(S, S, 8, 8, 4, 23), FS = fbm(S, S, 4, 64, 2, 24);
    const C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    for (let y = 0; y < S; y++) {
      const fy = ((y % p) + 0.5) / p, j = (y / p) | 0;
      for (let x = 0; x < S; x++) {
        const i = y * S + x, fx = ((x % p) + 0.5) / p, ii = (x / p) | 0;
        const tw = 0.7 + 0.6 * FW[i], tf = 0.7 + 0.6 * FF[i];
        const hw = Math.sin(PI * fx) * tw, hf = Math.sin(PI * fy) * tf;
        const over = ((ii + j) & 1) === 0;
        const hg = over ? Math.max(hw, hf * 0.55) : Math.max(hf, hw * 0.55);
        const slub = over ? tw : tf;
        const lum = clamp(0.84 + (slub - 1) * 0.16 + (hg - 0.6) * 0.1 + (FM[i] - 0.5) * 0.06 + (FS[i] - 0.5) * 0.04, 0, 1);
        const q = i * 4;
        C[q] = lum * 255; C[q + 1] = lum * 251; C[q + 2] = lum * 244; C[q + 3] = 255;
        H[i] = hg * 0.22;
        R[i] = 0.82 + (1 - hg) * 0.1 + (FM[i] - 0.5) * 0.04;
      }
    }
    return buildSet(S, S, 0.2, C, H, R);
  });
}

/** Bouclé: rulos de hilo superpuestos (relieve fuerte). Claro: se tiñe. 0,14 m. */
function boucleSet() {
  return texSet('boucle', () => {
    const S = 512, N = S * S, r = rng(31);
    const FM = fbm(S, S, 16, 16, 3, 32), H = new Float32Array(N);
    for (let i = 0; i < N; i++) H[i] = FM[i] * 0.25;
    for (let k = 0; k < 3200; k++) {
      const cx = r() * S, cy = r() * S, R0 = 3.5 + r() * 4.5, wd = 1.3 + r() * 1.2, ax = 0.7 + r() * 0.6, rot = r() * PI;
      const ca = Math.cos(rot), sa = Math.sin(rot), hh = 0.7 + r() * 0.3;
      const ext = Math.ceil(R0 * Math.max(ax, 1 / ax) + wd + 1), fx = Math.floor(cx), fy = Math.floor(cy);
      for (let dy = -ext; dy <= ext; dy++) for (let dx = -ext; dx <= ext; dx++) {
        const u = (dx * ca + dy * sa) / ax, v = (-dx * sa + dy * ca) * ax;
        const dd = Math.abs(Math.hypot(u, v) - R0) / wd;
        if (dd >= 1) continue;
        const val = hh * (1 - dd * dd) * 0.75 + 0.25;
        const ii = ((((fy + dy) % S) + S) % S) * S + ((((fx + dx) % S) + S) % S);
        if (val > H[ii]) H[ii] = val;
      }
    }
    const C = new Uint8ClampedArray(N * 4), R = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const lum = clamp(0.66 + H[i] * 0.34 + (FM[i] - 0.5) * 0.05, 0, 1);
      C[i * 4] = lum * 255; C[i * 4 + 1] = lum * 252; C[i * 4 + 2] = lum * 246; C[i * 4 + 3] = 255;
      R[i] = 0.93 - H[i] * 0.06;
      H[i] *= 0.9;
    }
    return buildSet(S, S, 0.14, C, H, R);
  });
}

/** Tejido de punto grueso (manta): columnas de puntos en "V". 0,24 m. */
function knitSet() {
  return texSet('punto', () => {
    const S = 512, N = S * S, cw = 32, ch = 32;
    const FM = fbm(S, S, 8, 8, 3, 41), FS = fbm(S, S, 16, 16, 1, 42);
    const nl = Math.hypot(0.38, 1), dx0 = 0.38 / nl, dy0 = 1 / nl;
    const lobe = (u, v, cx, cy, dx, dy) => {
      const px = u - cx, py = v - cy, a = (px * dx + py * dy) / 0.62, b = (-px * dy + py * dx) / 0.25;
      const q = 1 - a * a - b * b;
      return q > 0 ? Math.sqrt(q) : 0;
    };
    const C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x, u = ((x % cw) + 0.5) / cw, v = ((y % ch) + 0.5) / ch;
      let h = 0;
      for (const oy of [-1, 0, 1]) {
        h = Math.max(h, lobe(u, v, 0.29, 0.5 + oy, dx0, dy0), lobe(u, v, 0.71, 0.5 + oy, -dx0, dy0));
      }
      h = Math.pow(h, 0.7) * (0.9 + 0.2 * FS[i]);
      const lum = clamp(0.5 + 0.5 * h + (FM[i] - 0.5) * 0.06, 0, 1);
      C[i * 4] = lum * 255; C[i * 4 + 1] = lum * 253; C[i * 4 + 2] = lum * 249; C[i * 4 + 3] = 255;
      H[i] = h * 1.6;
      R[i] = 0.95 - h * 0.05;
    }
    return buildSet(S, S, 0.24, C, H, R);
  });
}

/** Lana de alfombra: fibras y jaspeado suave. Clara: se tiñe. 0,4 m. */
function woolSet() {
  return texSet('lana', () => {
    const S = 512, N = S * S;
    const F1 = fbm(S, S, 64, 64, 2, 51), F2 = fbm(S, S, 8, 8, 4, 52), F3 = fbm(S, S, 128, 16, 1, 53);
    const C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const h = 0.45 * F1[i] + 0.35 * F2[i] + 0.2 * F3[i];
      const lum = clamp(0.8 + (h - 0.5) * 0.32, 0, 1);
      C[i * 4] = lum * 255; C[i * 4 + 1] = lum * 252; C[i * 4 + 2] = lum * 246; C[i * 4 + 3] = 255;
      H[i] = h * 1.2;
      R[i] = 0.97;
    }
    return buildSet(S, S, 0.4, C, H, R);
  });
}

/** Alfombra bereber (tipo Beni Ourain): rombos irregulares de lana oscura sobre crema. 1,2 m. */
function berberMap(lineColor) {
  return texCache('bereber:' + css(lineColor), () => {
    const S = 1024;
    const FW = fbm(S, S, 8, 8, 4, 61), FW2 = fbm(S, S, 8, 8, 4, 64), FJ = fbm(S, S, 32, 32, 2, 62), F1 = fbm(S, S, 64, 64, 2, 63);
    const L = rgbOf(lineColor), base = [239, 232, 218], a = 3, b = 2, gl = Math.hypot(a, b);
    const c = pixCanvas(S, S, (d) => {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const i = y * S + x, X = x / S, Y = y / S;
        const fA = a * X + b * Y + (FW[i] - 0.5) * 0.12, fB = a * X - b * Y + (FW2[i] - 0.5) * 0.12;
        const dA = Math.abs(fA - Math.round(fA)) * S / gl, dB = Math.abs(fB - Math.round(fB)) * S / gl;
        const wid = 11 + (FJ[i] - 0.5) * 8;
        const line = 1 - sstep(wid - 4, wid + 4, Math.min(dA, dB));
        const lum = 0.86 + (F1[i] - 0.5) * 0.2;
        const q = i * 4;
        d[q] = lerp(base[0] * lum, L[0] * (0.8 + 0.4 * F1[i]), line);
        d[q + 1] = lerp(base[1] * lum, L[1] * (0.8 + 0.4 * F1[i]), line);
        d[q + 2] = lerp(base[2] * lum, L[2] * (0.8 + 0.4 * F1[i]), line);
        d[q + 3] = 255;
      }
    });
    return mkTex(c, 1.2, true);
  });
}

/** Cuero coñac con grano y pliegues finos. 0,3 m. */
function leatherSet() {
  return texSet('cuero', () => {
    const S = 512, N = S * S;
    const F1 = fbm(S, S, 40, 40, 3, 71), F2 = fbm(S, S, 6, 6, 4, 72), F3 = fbm(S, S, 96, 96, 1, 73);
    const C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const cr = sstep(0.8, 0.96, 1 - Math.abs(2 * F1[i] - 1)), pat = F2[i] - 0.5;
      const t = (1 + pat * 0.3) * (1 - cr * 0.3);
      C[i * 4] = 140 * t; C[i * 4 + 1] = 76 * t; C[i * 4 + 2] = 40 * t; C[i * 4 + 3] = 255;
      H[i] = -cr * 0.06 + (F3[i] - 0.5) * 0.02;
      R[i] = 0.45 + cr * 0.15 + pat * 0.1;
    }
    return buildSet(S, S, 0.3, C, H, R);
  });
}

/** Mármol Carrara: blanco con nubes grises y vetas finas. 1,6 m. */
function marbleSet() {
  return texSet('marmol', () => {
    const S = 1024, N = S * S;
    const FW = fbm(S, S, 3, 3, 5, 81, 0.55), FV = fbm(S, S, 6, 6, 4, 82), FC = fbm(S, S, 4, 4, 4, 83), FF = fbm(S, S, 16, 16, 3, 84);
    const C = new Uint8ClampedArray(N * 4), R = new Float32Array(N), G = [132, 136, 142];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x, X = x / S, Y = y / S;
      const v1 = Math.abs(Math.sin(TAU * (X + 2 * Y) + (FW[i] - 0.5) * 9));
      const vein1 = (1 - sstep(0, 0.06 + 0.07 * FV[i], v1)) * sstep(0.25, 0.55, FV[i]);
      const v2 = Math.abs(Math.sin(TAU * (3 * X - Y) + (FV[i] - 0.5) * 12 + (FF[i] - 0.5) * 2));
      const vein2 = (1 - sstep(0, 0.025, v2)) * sstep(0.4, 0.65, FW[i]) * 0.75;
      const lum = 0.93 + (FC[i] - 0.5) * 0.08 + (FF[i] - 0.5) * 0.025;
      const t = clamp(vein1 * 0.85 + vein2 * 0.5 + sstep(0.55, 0.9, FC[i]) * 0.08, 0, 1);
      const q = i * 4;
      C[q] = lerp(250 * lum, G[0], t); C[q + 1] = lerp(249 * lum, G[1], t); C[q + 2] = lerp(246 * lum, G[2], t); C[q + 3] = 255;
      R[i] = 0.14 + vein1 * 0.05 + (FF[i] - 0.5) * 0.03;
    }
    return buildSet(S, S, 1.6, C, null, R);
  });
}

/** Cuarzo blanco con granitos grises finos. 0,6 m. */
function quartzSet() {
  return texSet('cuarzo', () => {
    const S = 512, N = S * S, r = rng(87);
    const FC = fbm(S, S, 4, 4, 4, 85);
    const C = new Uint8ClampedArray(N * 4), R = new Float32Array(N);
    for (let i = 0; i < N; i++) { const l = 1 + (FC[i] - 0.5) * 0.035; C[i * 4] = 241 * l; C[i * 4 + 1] = 240 * l; C[i * 4 + 2] = 236 * l; C[i * 4 + 3] = 255; R[i] = 0.17 + (FC[i] - 0.5) * 0.04; }
    for (let k = 0; k < 2600; k++) {
      const g = 120 + r() * 90, warm = r() < 0.3;
      stampDot(C, null, S, r() * S, r() * S, 0.6 + r() * 1.1, warm ? [g + 20, g + 8, g - 10] : [g, g, g + 3], 0.5 + r() * 0.45);
    }
    return buildSet(S, S, 0.6, C, null, R);
  });
}

/** Granito negro pulido con cristales y motas claras. 0,4 m. */
function graniteSet() {
  return texSet('granito', () => {
    const S = 512, N = S * S, r = rng(93);
    const F1 = fbm(S, S, 64, 64, 2, 91), F2 = fbm(S, S, 8, 8, 3, 92);
    const C = new Uint8ClampedArray(N * 4), R = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const c = sstep(0.58, 0.7, F1[i]), l = lerp(17, 44, c) * (1 + (F2[i] - 0.5) * 0.2);
      C[i * 4] = l; C[i * 4 + 1] = l; C[i * 4 + 2] = l * 1.04; C[i * 4 + 3] = 255;
      R[i] = 0.16 + c * 0.04;
    }
    for (let k = 0; k < 1500; k++) { const g = 120 + r() * 110; stampDot(C, null, S, r() * S, r() * S, 0.5 + r() * 0.9, [g, g, g], 0.6 + r() * 0.4); }
    return buildSet(S, S, 0.4, C, null, R);
  });
}

/** Latón cepillado: sólo rugosidad con rayado a lo largo de U. 0,3 m. */
function brassSet() {
  return texSet('laton', () => {
    const S = 512, N = S * S;
    const F = fbm(S, S, 1, 192, 2, 101), F2 = fbm(S, S, 4, 4, 3, 102), R = new Float32Array(N);
    for (let i = 0; i < N; i++) R[i] = 0.24 + F[i] * 0.16 + (F2[i] - 0.5) * 0.06;
    return buildSet(S, S, 0.3, null, null, R);
  });
}

/** Gres esmaltado mate con motas de hierro (macetas, jarrones, vajilla). Claro: se tiñe. 0,3 m. */
function stonewareSet() {
  return texSet('gres', () => {
    const S = 512, N = S * S, r = rng(117);
    const FM = fbm(S, S, 6, 6, 4, 115), FG = fbm(S, S, 32, 32, 2, 116);
    const C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const l = 0.93 + (FM[i] - 0.5) * 0.08 + (FG[i] - 0.5) * 0.03;
      C[i * 4] = 255 * l; C[i * 4 + 1] = 252 * l; C[i * 4 + 2] = 246 * l; C[i * 4 + 3] = 255;
      H[i] = (FM[i] - 0.5) * 0.03 + (FG[i] - 0.5) * 0.012;
      R[i] = 0.68 + (FM[i] - 0.5) * 0.12;
    }
    for (let k = 0; k < 1500; k++) stampDot(C, H, S, r() * S, r() * S, 0.5 + r() * 1.2, [92, 70, 52], 0.45 + r() * 0.5, -0.01);
    return buildSet(S, S, 0.3, C, H, R);
  });
}

/** Tierra de maceta con piedritas. 0,3 m. */
function soilSet() {
  return texSet('tierra', () => {
    const S = 256, N = S * S, r = rng(121);
    const F = fbm(S, S, 16, 16, 4, 122);
    const C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    for (let i = 0; i < N; i++) { const l = 0.75 + F[i] * 0.5; C[i * 4] = 62 * l; C[i * 4 + 1] = 47 * l; C[i * 4 + 2] = 36 * l; C[i * 4 + 3] = 255; H[i] = F[i] * 0.8; R[i] = 0.96; }
    for (let k = 0; k < 260; k++) { const g = 120 + r() * 80; stampDot(C, H, S, r() * S, r() * S, 0.8 + r() * 1.8, [g, g * 0.95, g * 0.86], 0.9, 0.8); }
    return buildSet(S, S, 0.3, C, H, R);
  });
}

/** Corteza con fisuras a lo largo de V (troncos y ramas; UV de sweep). 0,25 m. */
function barkSet() {
  return texSet('corteza', () => {
    const S = 256, N = S * S;
    const F1 = fbm(S, S, 16, 2, 4, 111), F2 = fbm(S, S, 8, 8, 3, 112);
    const C = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const f = sstep(0.55, 0.78, F1[i]), t = 1 + (F2[i] - 0.5) * 0.25;
      C[i * 4] = lerp(132, 64, f) * t; C[i * 4 + 1] = lerp(121, 56, f) * t; C[i * 4 + 2] = lerp(104, 46, f) * t; C[i * 4 + 3] = 255;
      H[i] = -f * 1.4 + F2[i] * 0.3; R[i] = 0.92;
    }
    return buildSet(S, S, 0.25, C, H, R);
  });
}

/** Lomo de libro (gris claro con filetes y bloque de título; se tiñe por instancia). UV 0..1. */
function spineTex() {
  return texCache('lomo', () => mkTex(drawCanvas(64, 256, (ctx, W, Hh) => {
    ctx.fillStyle = '#e4e4e4'; ctx.fillRect(0, 0, W, Hh);
    ctx.fillStyle = '#ffffff';
    for (const y of [0.07, 0.11, 0.89, 0.93]) ctx.fillRect(0, Hh * y, W, 3);
    ctx.fillStyle = '#bdbdbd'; ctx.fillRect(0, Hh * 0.14, W, 2); ctx.fillRect(0, Hh * 0.86, W, 2);
    ctx.fillStyle = '#ffffff';
    for (let k = 0; k < 4; k++) ctx.fillRect(W * 0.22, Hh * (0.3 + k * 0.07), W * (0.56 - (k % 2) * 0.18), 5);
    ctx.fillStyle = '#9a9a9a'; ctx.fillRect(W * 0.35, Hh * 0.78, W * 0.3, W * 0.3);
  }), 1, true, 1, false));
}

/** Pantalla de TV encendida con una imagen tenue (paisaje abstracto). UV 0..1. */
function screenTex() {
  return texCache('pantalla', () => mkTex(drawCanvas(512, 288, (ctx, W, H) => {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#20314a'); g.addColorStop(0.55, '#5a7a8c'); g.addColorStop(0.62, '#c9a27a'); g.addColorStop(1, '#2a2a30');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const sun = ctx.createRadialGradient(W * 0.68, H * 0.5, 2, W * 0.68, H * 0.5, H * 0.35);
    sun.addColorStop(0, 'rgba(255,226,180,0.95)'); sun.addColorStop(1, 'rgba(255,200,150,0)');
    ctx.fillStyle = sun; ctx.fillRect(0, 0, W, H);
    for (const [y0, col, amp] of [[0.6, '#3a4a52', 22], [0.68, '#2b3438', 16], [0.78, '#1d2226', 10]]) {
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 8) ctx.lineTo(x, H * y0 - amp * (Math.sin(x * 0.013 + y0 * 9) + 0.6 * Math.sin(x * 0.031 + y0 * 3)));
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    }
  }), 1, true, 1, false));
}

/** Anafe de inducción: vidrio negro con zonas y controles serigrafiados. UV 0..1. */
function cooktopTex() {
  return texCache('anafe', () => mkTex(drawCanvas(512, 448, (ctx, W, H) => {
    ctx.fillStyle = '#0d0d0e'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#4b4d50'; ctx.lineWidth = 2;
    for (const [x, y, r] of [[0.27, 0.32, 0.17], [0.73, 0.3, 0.13], [0.27, 0.7, 0.13], [0.73, 0.68, 0.17]]) {
      ctx.beginPath(); ctx.arc(W * x, H * y, W * r, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.arc(W * x, H * y, W * r * 0.55, 0, TAU); ctx.stroke();
    }
    ctx.fillStyle = '#6a6c70';
    for (let k = 0; k < 9; k++) ctx.fillRect(W * (0.28 + k * 0.05), H * 0.93, W * 0.022, H * 0.012);
  }), 1, true, 1, false));
}

/** Rejilla lineal de ducha: ranuras sobre acero. UV en metros (0,1 m). */
function grateTex() {
  return texCache('rejilla', () => mkTex(drawCanvas(256, 64, (ctx, W, H) => {
    ctx.fillStyle = '#cfd2d4'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#1a1b1c';
    for (let x = 6; x < W; x += 16) ctx.fillRect(x, H * 0.18, 6, H * 0.64);
  }), 0.1, true, 0.025));
}

/** Arte abstracto (cuadro) determinístico por semilla, en paleta tierra. aspect = w / h. */
function artTex(seed, aspect) {
  const W = 768, H = Math.max(96, Math.round(W / clamp(aspect, 0.25, 4)));
  return texCache(`arte:${seed}:${W}x${H}`, () => mkTex(drawCanvas(W, H, (ctx) => {
    const r = rnd(seed * 31 + 7);
    const pal = shuffle(['#d8c3a5', '#c2703d', '#8a9a5b', '#3f3a36', '#b89f7a', '#e0b589', '#6b7f86', '#a35d3a', '#efe7da', '#7a5c45'], r);
    ctx.fillStyle = '#efe8dc'; ctx.fillRect(0, 0, W, H);
    const style = r.int(0, 3), m = Math.min(W, H);
    if (style === 0) {          // arcos y sol
      const n = r.int(2, 4);
      for (let k = 0; k < n; k++) {
        const cx = W * r.range(0.2, 0.8), rr = m * r.range(0.18, 0.36), y0 = H * r.range(0.62, 0.92);
        ctx.fillStyle = pal[k]; ctx.beginPath(); ctx.moveTo(cx - rr, y0); ctx.arc(cx, y0, rr, PI, 0); ctx.lineTo(cx + rr, H); ctx.lineTo(cx - rr, H); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = pal[n]; ctx.beginPath(); ctx.arc(W * r.range(0.25, 0.75), H * r.range(0.15, 0.35), m * r.range(0.08, 0.14), 0, TAU); ctx.fill();
    } else if (style === 1) {   // recortes orgánicos
      for (let k = 0; k < 5; k++) {
        const cx = W * r.range(0.15, 0.85), cy = H * r.range(0.15, 0.85), rr = m * r.range(0.12, 0.3);
        ctx.fillStyle = pal[k]; ctx.beginPath();
        const p1 = r() * TAU, p2 = r() * TAU;
        for (let a = 0; a <= 72; a++) {
          const t = (a / 72) * TAU, q = rr * (1 + 0.22 * Math.sin(2 * t + p1) + 0.1 * Math.sin(3 * t + p2));
          if (a === 0) ctx.moveTo(cx + Math.cos(t) * q, cy + Math.sin(t) * q); else ctx.lineTo(cx + Math.cos(t) * q, cy + Math.sin(t) * q);
        }
        ctx.closePath(); ctx.fill();
      }
    } else if (style === 2) {   // trazo continuo sobre manchas
      for (let k = 0; k < 2; k++) { ctx.fillStyle = pal[k]; ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.ellipse(W * r.range(0.3, 0.7), H * r.range(0.3, 0.7), m * r.range(0.18, 0.3), m * r.range(0.14, 0.26), r() * PI, 0, TAU); ctx.fill(); }
      ctx.globalAlpha = 1; ctx.strokeStyle = '#2b2825'; ctx.lineWidth = m * 0.008; ctx.lineCap = 'round';
      ctx.beginPath(); let x = W * 0.2, y = H * 0.5; ctx.moveTo(x, y);
      for (let k = 0; k < 7; k++) { const nx = W * r.range(0.15, 0.85), ny = H * r.range(0.2, 0.8); ctx.bezierCurveTo(x + r.range(-1, 1) * m * 0.3, y + r.range(-1, 1) * m * 0.3, nx + r.range(-1, 1) * m * 0.3, ny + r.range(-1, 1) * m * 0.3, nx, ny); x = nx; y = ny; }
      ctx.stroke();
    } else {                    // campos de color (bandas que suman exactamente el alto)
      const n = r.int(2, 4), wts = [];
      for (let k = 0; k < n; k++) wts.push(r.range(0.6, 1.4));
      const tot = wts.reduce((a, b) => a + b, 0);
      let y = 0;
      for (let k = 0; k < n; k++) {
        const hh = (H * wts[k]) / tot;
        ctx.fillStyle = pal[k]; ctx.globalAlpha = 0.9; ctx.fillRect(W * 0.08, y + H * 0.03, W * 0.84, Math.max(2, hh - H * 0.06)); y += hh;
      }
      ctx.globalAlpha = 1;
    }
    // grano de papel / lienzo
    const img = ctx.getImageData(0, 0, W, H), d = img.data, rr = rng(seed + 99);
    for (let i = 0; i < d.length; i += 4) { const n = (rr() - 0.5) * 14; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    ctx.putImageData(img, 0, 0);
  }), 1, true, 1, false));
}

// ---------------------------------------------------------------- hojas (UV: u a lo ancho, v desde la base)
/** Silueta (medio ancho relativo, 0..1) de cada tipo de hoja en función de t (0 base → 1 punta). */
const LEAF_SHAPES = {
  olivo: (t) => Math.pow(Math.sin(PI * Math.pow(t, 0.85)), 0.8),
  ficus: (t) => Math.sin(PI * Math.pow(t, 1.35)) * (1 - 0.16 * Math.exp(-Math.pow((t - 0.45) / 0.12, 2))) + 0.08 * sstep(0.85, 1, t) * (1 - t) * 4,
  strelitzia: (t) => Math.pow(Math.sin(PI * Math.pow(t, 0.92)), 0.5),
  pothos: (t) => Math.sin(PI * Math.pow(t, 0.62)) * (1 - 0.1 * t) + 0.2 * (1 - sstep(0, 0.12, t)),
};
function leafTex(kind) {
  return texCache('hoja:' + kind, () => {
    const W = kind === 'olivo' ? 64 : 256, H = kind === 'strelitzia' ? 512 : 256;
    const shape = LEAF_SHAPES[kind];
    const cols = {
      olivo: ['#6f7c57', '#97a07f', '#c9cfb6'], ficus: ['#2f5a24', '#43752f', '#8fb36d'],
      strelitzia: ['#3f6b3a', '#5c8a4c', '#b9cf9a'], pothos: ['#2e5a22', '#467a30', '#cfc977'],
    }[kind];
    const c = drawCanvas(W, H, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, W, 0);
      g.addColorStop(0, cols[0]); g.addColorStop(0.5, cols[1]); g.addColorStop(1, cols[0]);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const r = rnd(kind.length * 17);
      // borde algo más oscuro siguiendo la silueta
      ctx.strokeStyle = 'rgba(20,35,15,0.35)'; ctx.lineWidth = W * 0.05;
      ctx.beginPath();
      for (let k = 0; k <= 40; k++) { const t = k / 40, y = H * (1 - t), x = W * (0.5 + 0.5 * shape(t) * 0.98); if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      for (let k = 40; k >= 0; k--) { const t = k / 40; ctx.lineTo(W * (0.5 - 0.5 * shape(t) * 0.98), H * (1 - t)); }
      ctx.stroke();
      // variegado del pothos
      if (kind === 'pothos') {
        for (let k = 0; k < 26; k++) {
          ctx.strokeStyle = `rgba(222,214,130,${0.15 + r() * 0.35})`; ctx.lineWidth = 1 + r() * 3;
          const t0 = 0.1 + r() * 0.8, y0 = H * (1 - t0), side = r() < 0.5 ? -1 : 1;
          ctx.beginPath(); ctx.moveTo(W * 0.5, y0);
          ctx.quadraticCurveTo(W * (0.5 + side * 0.2), y0 - H * 0.06, W * (0.5 + side * 0.44 * shape(Math.min(1, t0 + 0.1))), y0 - H * (0.08 + r() * 0.08));
          ctx.stroke();
        }
      }
      // nervaduras laterales
      const nv = kind === 'strelitzia' ? 70 : kind === 'olivo' ? 0 : kind === 'pothos' ? 6 : 9;
      ctx.strokeStyle = cols[2]; ctx.globalAlpha = kind === 'strelitzia' ? 0.25 : kind === 'pothos' ? 0.3 : 0.55; ctx.lineWidth = kind === 'strelitzia' ? 1 : 2;
      for (let k = 1; k <= nv; k++) {
        const t = k / (nv + 1), y = H * (1 - t);
        for (const s of [-1, 1]) {
          ctx.beginPath(); ctx.moveTo(W * 0.5, y);
          if (kind === 'strelitzia') ctx.lineTo(W * (0.5 + s * 0.5), y - H * 0.02);
          else ctx.quadraticCurveTo(W * (0.5 + s * 0.22), y - H * 0.05, W * (0.5 + s * 0.46 * shape(Math.min(1, t + 0.06))), y - H * 0.12);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      // nervio central
      ctx.strokeStyle = cols[2]; ctx.lineWidth = kind === 'olivo' ? 2 : W * 0.022;
      ctx.beginPath(); ctx.moveTo(W * 0.5, H); ctx.lineTo(W * 0.5, H * 0.02); ctx.stroke();
      // desgarros de la strelitzia (transparentes: alphaTest)
      if (kind === 'strelitzia') {
        ctx.globalCompositeOperation = 'destination-out';
        for (let k = 0; k < 9; k++) {
          const y = H * r.range(0.12, 0.9), s = r() < 0.5 ? -1 : 1, depth = r.range(0.18, 0.4);
          ctx.beginPath(); ctx.moveTo(W * (0.5 + s * 0.52), y - 3); ctx.lineTo(W * (0.5 + s * (0.5 - depth)), y - H * 0.012); ctx.lineTo(W * (0.5 + s * 0.52), y + 3); ctx.closePath(); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      }
    });
    return mkTex(c, 1, true, 1, false);
  });
}

// =====================================================================
// MATERIALES PROPIOS (cacheados por M)
// =====================================================================
const V2 = (x, y = x) => new THREE.Vector2(x, y);
/** Roble claro aceitado ('roble') o nogal ('nogal'), veta a lo largo de U. */
function woodMat(M, kind = 'roble') {
  return own(M, 'madera:' + kind, () => {
    const t = woodSet(kind);
    return new THREE.MeshStandardMaterial({
      color: t.map ? 0xffffff : (kind === 'nogal' ? 0x5c3f2c : 0xcaa57c), map: t.map, normalMap: t.normalMap, normalScale: V2(0.55),
      roughnessMap: t.roughnessMap, roughness: t.roughnessMap ? 1 : 0.58, metalness: 0,
    });
  });
}
// Telas: textura (gris claro, se tiñe con color) + sheen (brillo aterciopelado de borde).
const FAB = {
  lino: { set: linenSet, sheen: 0.55, sr: 0.7, ns: 0.7 },
  boucle: { set: boucleSet, sheen: 0.7, sr: 0.6, ns: 1.1 },
  terciopelo: { set: null, sheen: 1.0, sr: 0.3, ns: 0, rough: 0.74 },
  punto: { set: knitSet, sheen: 0.6, sr: 0.6, ns: 1.0 },
  algodon: { set: linenSet, sheen: 0.25, sr: 0.8, ns: 0.3, meters: 0.12 },
  lana: { set: woolSet, sheen: 0.7, sr: 0.7, ns: 0.9 },
};
/** Tela tapizada/textil: kind 'lino' | 'boucle' | 'terciopelo' | 'punto' | 'algodon' | 'lana'. */
function fabricMat(M, kind, color, { double = false } = {}) {
  const F = FAB[kind] || FAB.lino;
  return own(M, `tela:${kind}:${css(color)}${double ? ':2' : ''}`, () => {
    let t = F.set ? F.set() : EMPTY_SET;
    if (F.meters && t.map) t = retile(t, F.meters, `${kind}@${F.meters}`);
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(color), map: t.map, normalMap: t.normalMap, normalScale: V2(F.ns),
      roughnessMap: t.roughnessMap, roughness: t.roughnessMap ? 1 : (F.rough ?? 0.9), metalness: 0,
      sheen: F.sheen, sheenRoughness: F.sr, sheenColor: new THREE.Color(mixC(color, '#ffffff', kind === 'terciopelo' ? 0.45 : 0.3)),
      side: double ? THREE.DoubleSide : THREE.FrontSide,
    });
  });
}
/** Cuero coñac. */
function leatherMat(M) {
  return own(M, 'cuero', () => {
    const t = leatherSet();
    return new THREE.MeshPhysicalMaterial({ color: t.map ? 0xffffff : 0x8c4a26, map: t.map, normalMap: t.normalMap, normalScale: V2(0.8), roughnessMap: t.roughnessMap, roughness: t.roughnessMap ? 1 : 0.5, sheen: 0.3, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xd8a27a) });
  });
}
/** Laca lisa (frentes de muebles, carcasas). */
function lacaMat(M, color, rough = 0.45) {
  return own(M, `laca:${css(color)}:${rough}`, () => new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: rough, metalness: 0 }));
}
const BLANCO = '#eceae4', NEGRO = '#1d1d1f';
/** Piedras: 'marmol' (Carrara apomazado), 'cuarzo' (blanco), 'granito' (negro pulido). */
function stoneMat(M, kind) {
  return own(M, 'piedra:' + kind, () => {
    const t = kind === 'granito' ? graniteSet() : kind === 'cuarzo' ? quartzSet() : marbleSet();
    const fb = { granito: 0x1c1c1e, cuarzo: 0xefeee9, marmol: 0xe9e8e4 }[kind] || 0xe9e8e4;
    return new THREE.MeshStandardMaterial({ color: t.map ? 0xffffff : fb, map: t.map, roughnessMap: t.roughnessMap, roughness: t.roughnessMap ? 1 : 0.2, metalness: 0 });
  });
}
/** Latón cepillado. */
function brassMat(M) {
  return own(M, 'laton', () => {
    const t = brassSet();
    return new THREE.MeshStandardMaterial({ color: 0xcfa968, metalness: 1, roughnessMap: t.roughnessMap, roughness: t.roughnessMap ? 1 : 0.32 });
  });
}
/** Negro mate de grifería / herrajes (pintura en polvo). */
function blackMetalMat(M) { return own(M, 'negroMate', () => new THREE.MeshStandardMaterial({ color: 0x1b1b1c, roughness: 0.58, metalness: 0.25 })); }
/** Cerámica sanitaria blanca brillante. */
function ceramicMat(M) {
  return own(M, 'ceramica', () => new THREE.MeshPhysicalMaterial({ color: 0xf5f4f0, roughness: 0.14, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.06 }));
}
/** Resina mineral mate (bañera exenta, plato de ducha). */
function resinMat(M, color = '#f1f0ec') {
  return own(M, 'resina:' + css(color), () => {
    const t = stonewareSet();
    return new THREE.MeshPhysicalMaterial({ color: new THREE.Color(color), map: t.map, roughnessMap: t.roughnessMap, roughness: t.roughnessMap ? 0.75 : 0.4, clearcoat: 0.25, clearcoatRoughness: 0.4 });
  });
}
/** Gres esmaltado mate (macetas, jarrones, vajilla) del color pedido. */
function stonewareMat(M, color) {
  return own(M, 'gres:' + css(color), () => {
    const t = stonewareSet();
    return new THREE.MeshStandardMaterial({ color: new THREE.Color(color), map: t.map, normalMap: t.normalMap, normalScale: V2(0.6), roughnessMap: t.roughnessMap, roughness: t.roughnessMap ? 1 : 0.7 });
  });
}
/** Espejo (sin sombra: se usa en un lote cast:false). */
function mirrorMat(M) { return own(M, 'espejo', () => new THREE.MeshStandardMaterial({ color: 0xe3e8ea, metalness: 1, roughness: 0.03 })); }
/** Emisivo (LED, lamparitas). */
function glowMat(M, color = '#ffe2b8', intensity = 6) {
  return own(M, `luz:${css(color)}:${intensity}`, () => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(color), emissiveIntensity: intensity, roughness: 0.5 }));
}
/** Pantalla de lino retroiluminada (brilla tenue con la luz encendida). */
function shadeMat(M, color = '#efe7d8') {
  return own(M, 'pantalla:' + css(color), () => {
    const t = linenSet();
    return new THREE.MeshStandardMaterial({ color: new THREE.Color(color), map: t.map, emissive: new THREE.Color(mixC(color, '#ffcf99', 0.5)), emissiveMap: t.map, emissiveIntensity: 0.55, roughness: 0.9, side: THREE.DoubleSide });
  });
}
/** Vidrio opal (globos) encendido. */
function opalMat(M) { return own(M, 'opal', () => new THREE.MeshStandardMaterial({ color: 0xf6f2ea, emissive: 0xffdcae, emissiveIntensity: 2.2, roughness: 0.35 })); }
/** Pantalla de TV encendida (imagen tenue). */
function screenMat(M) {
  return own(M, 'pantallaTV', () => {
    const t = screenTex();
    return new THREE.MeshStandardMaterial({ color: 0x060607, roughness: 0.08, metalness: 0, emissive: t ? 0xffffff : 0x223344, emissiveMap: t, emissiveIntensity: 0.32 });
  });
}
/** Vidrio negro del anafe (serigrafía en el map). */
function cooktopMat(M) {
  return own(M, 'anafe', () => { const t = cooktopTex(); return new THREE.MeshStandardMaterial({ color: t ? 0xffffff : 0x0d0d0e, map: t, roughness: 0.07, metalness: 0 }); });
}
/** Tierra de maceta. */
function soilMat(M) { return own(M, 'tierra', () => { const t = soilSet(); return new THREE.MeshStandardMaterial({ color: t.map ? 0xffffff : 0x3e2f24, map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: t.roughnessMap ? 1 : 0.95 }); }); }
/** Corteza / tallo leñoso (tint permite usarla en el poste de musgo). */
function barkMat(M, tint = '#ffffff') {
  return own(M, 'corteza:' + css(tint), () => { const t = barkSet(); return new THREE.MeshStandardMaterial({ color: t.map ? new THREE.Color(tint) : 0x6b5d4c, map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: t.roughnessMap ? 1 : 0.9 }); });
}
/** Hojas (instanciadas, con color por instancia). */
function leafMat(M, kind) {
  return own(M, 'hoja:' + kind, () => {
    const t = leafTex(kind);
    return new THREE.MeshStandardMaterial({ color: 0xffffff, map: t, roughness: kind === 'ficus' ? 0.38 : kind === 'olivo' ? 0.7 : 0.5, side: THREE.DoubleSide, alphaTest: kind === 'strelitzia' && t ? 0.5 : 0 });
  });
}
/** Materiales de libros: lomo (texturado), tapas y hojas. */
function bookMats(M) {
  return {
    spine: own(M, 'libro:lomo', () => new THREE.MeshStandardMaterial({ color: 0xffffff, map: spineTex(), roughness: 0.7 })),
    board: own(M, 'libro:tapa', () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 })),
    pages: own(M, 'libro:hojas', () => new THREE.MeshStandardMaterial({ color: 0xeee6d4, roughness: 0.92 })),
  };
}

// =====================================================================
// GEOMETRÍA — lotes, instancias y primitivas con UV en metros
// =====================================================================
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
/**
 * Escala → rotación → traslación, horneado en la geometría. Euler en orden 'YXZ' explícito
 * (cabeceo/rolido locales y luego guiñada alrededor de la vertical). Ojo: Euler.set sin orden
 * conserva el último usado, por eso se pasa siempre.
 */
function tf(geo, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
  _q.setFromEuler(_e.set(r[0], r[1], r[2], 'YXZ'));
  _m4.compose(_p.set(p[0], p[1], p[2]), _q, _s.set(s[0], s[1], s[2]));
  return geo.applyMatrix4(_m4);
}
/** Matriz NUEVA de colocación: posición, giros (orden YXZ: guiñada, cabeceo, rolido) y escala. */
function mat4(x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), V3(sx, sy, sz));
}
const _TM = new THREE.Matrix4();
/** Matriz TEMPORAL de instancia (la copia quien la usa). */
function trs(x, y, z, ry = 0, sx = 1, sy = sx, sz = sx, rx = 0, rz = 0) {
  _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ'));
  return _TM.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
}

/** Normaliza atributos (position, normal, uv, uv1; sin índice) para poder fusionar. */
function prep(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) worldUV(g);
  if (!g.attributes.uv1) g.setAttribute('uv1', g.attributes.uv.clone());
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'uv1'].includes(k)) g.deleteAttribute(k);
  g.morphAttributes = {};
  return g;
}
/** Bolsa de geometrías por material: se fusiona para instanciar (sillas, banquetas...). */
class Bag {
  constructor() { this.map = new Map(); }
  add(geo, mat, matrix = null) {
    if (!mat) throw new Error('Bag.add: material indefinido');
    if (matrix) geo.applyMatrix4(matrix);
    const g = prep(geo);
    let l = this.map.get(mat);
    if (!l) { l = []; this.map.set(mat, l); }
    l.push(g);
    return this;
  }
  box(mat, x0, y0, z0, x1, y1, z1) { return this.add(boxMinMax(x0, y0, z0, x1, y1, z1), mat); }
  /** [[material, geometría fusionada], ...] */
  merged() {
    const out = [];
    for (const [m, l] of this.map) { const g = mergeGeometries(l, false); if (g) out.push([m, g]); }
    return out;
  }
  /** Vuelca el contenido a un Batcher aplicando (opcional) una matriz. */
  into(B, matrix = null) { for (const [m, g] of this.merged()) B.add(matrix ? g.clone().applyMatrix4(matrix) : g, m); return B; }
}
/** Un InstancedMesh por material de la bolsa, con las matrices dadas. */
function instanceBag(parent, bag, matrices, name, { cast = true } = {}) {
  if (!matrices.length) return parent;
  for (const [m, g] of bag.merged()) {
    const im = new THREE.InstancedMesh(g, m, matrices.length);
    matrices.forEach((mx, i) => im.setMatrixAt(i, mx));
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = cast && !m.transparent;
    im.receiveShadow = true;
    im.name = `${name}:${m.name || 'mat'}`;
    im.computeBoundingSphere();
    parent.add(im);
  }
  return parent;
}

// Instancer: junta instancias por (geometría, material) y crea UN InstancedMesh por par,
// con la cantidad exacta y color por instancia. this.frame (Matrix4) se antepone a cada matriz.
const _ic = new THREE.Color(), _MI = new THREE.Matrix4();
class Inst {
  constructor(name = 'objetos') { this.name = name; this.map = new Map(); this.frame = null; }
  add(geo, mat, matrix, color = null) {
    if (!geo || !mat) throw new Error('Inst.add: geometría o material indefinido');
    const key = geo.uuid + '|' + mat.uuid;
    let e = this.map.get(key);
    if (!e) { e = { geo, mat, m: [], c: [], colored: false }; this.map.set(key, e); }
    const el = (this.frame ? _MI.multiplyMatrices(this.frame, matrix) : matrix).elements;
    for (let i = 0; i < 16; i++) e.m.push(el[i]);
    if (color !== null && color !== undefined) { _ic.set(color); e.colored = true; } else _ic.setRGB(1, 1, 1);
    e.c.push(_ic.r, _ic.g, _ic.b);
    return this;
  }
  get count() { let n = 0; for (const e of this.map.values()) n += e.m.length / 16; return n; }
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
/** Caja unitaria centrada (UV 0..1 por cara) para instanciar escalada. */
const unitBox = () => geoCached('cajaUnitaria', () => new THREE.BoxGeometry(1, 1, 1));

// ---------------------------------------------------------------- primitivas
/** Desplaza y/o gira 90° (veta vertical) las UV de una geometría. */
function uvXform(g, du = 0, dv = 0, rot = false) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    let u = uv.getX(i), v = uv.getY(i);
    if (rot) { const t = u; u = v; v = -t; }
    uv.setXY(i, u + du, v + dv);
  }
  uv.needsUpdate = true;
  return g;
}
/** Caja por esquinas (UV en metros); du/dv desplazan la veta; rot = veta vertical. */
function boxG(x0, y0, z0, x1, y1, z1, du = 0, dv = 0, rot = false) {
  const g = boxMinMax(x0, y0, z0, x1, y1, z1);
  return du || dv || rot ? uvXform(g, du, dv, rot) : g;
}
/** Caja con aristas redondeadas centrada en (x, y, z), UV en metros. */
function rbox(w, h, d, r, x = 0, y = 0, z = 0, seg = 2) {
  const rr = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const g = rr > 6e-4 ? new RoundedBoxGeometry(w, h, d, seg, rr) : new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return worldUV(g);
}
function rboxMM(x0, y0, z0, x1, y1, z1, r, seg = 2) {
  return rbox(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), r, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, seg);
}
/** Cilindro vertical con base en y0 (rb abajo, rt arriba). */
function cylY(rb, rt, h, x = 0, y0 = 0, z = 0, seg = 16, open = false) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
  g.translate(x, y0 + h / 2, z);
  return worldUV(g);
}
/** Cilindro con eje X / eje Z centrado en (x, y, z). */
function cylX(r, len, x, y, z, seg = 12) { const g = new THREE.CylinderGeometry(r, r, len, seg); g.rotateZ(HPI); g.translate(x, y, z); return worldUV(g); }
function cylZ(r, len, x, y, z, seg = 12) { const g = new THREE.CylinderGeometry(r, r, len, seg); g.rotateX(HPI); g.translate(x, y, z); return worldUV(g); }
/** Cilindro (o tronco de cono) entre dos puntos: r0 en a, r1 en b. */
function cylBetween(a, b, r0, r1 = r0, seg = 10, open = false) {
  const A = a.isVector3 ? a : V3(a[0], a[1], a[2]), B = b.isVector3 ? b : V3(b[0], b[1], b[2]);
  const d = new THREE.Vector3().subVectors(B, A), len = Math.max(d.length(), 1e-4);
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, open);
  g.translate(0, len / 2, 0);
  _q.setFromUnitVectors(UP, d.normalize());
  _m4.compose(A, _q, _s.set(1, 1, 1));
  return worldUV(g.applyMatrix4(_m4));
}
/** Pata inclinada de a (piso) a b: se levanta lo justo para que el canto del extremo no atraviese el piso. */
function legBetween(a, b, r0, r1 = r0, seg = 10) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1;
  const lift = r0 * Math.sqrt(Math.max(0, 1 - (dy / L) * (dy / L)));
  return uvXform(cylBetween([a[0], a[1] + lift, a[2]], b, r0, r1, seg), 0, 0, true);
}
/** Pata cuadrada ahusada (lado s0 arriba, s1 abajo) de y0 a y1, caras planas. */
function sqLeg(x, z, y0, y1, s0, s1) {
  let g = new THREE.CylinderGeometry(s0 / Math.SQRT2, s1 / Math.SQRT2, y1 - y0, 4, 1);
  g.rotateY(PI / 4);
  g.translate(x, (y0 + y1) / 2, z);
  g = g.toNonIndexed();
  g.computeVertexNormals();
  return worldUV(g);
}
/** Toro horizontal (anillo) centrado en (x, y, z). */
function torusY(R, r, x, y, z, radial = 8, tubular = 32, arc = TAU) {
  const g = new THREE.TorusGeometry(R, r, radial, tubular, arc);
  g.rotateX(HPI);
  g.translate(x, y, z);
  return worldUV(g);
}
/** Disco horizontal mirando +Y (o -Y si down). */
function discY(r, y, x = 0, z = 0, seg = 32, down = false) {
  const g = new THREE.CircleGeometry(r, seg);
  g.rotateX(down ? HPI : -HPI);
  g.translate(x, y, z);
  return worldUV(g);
}
function sphereG(r, x, y, z, ws = 16, hs = 12) { const g = new THREE.SphereGeometry(r, ws, hs); g.translate(x, y, z); return worldUV(g); }

/** UV plana en metros según la normal (misma regla que worldUV). */
function planarUV(p, n) {
  const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
  if (ax >= ay && ax >= az) return [n.x > 0 ? -p.z : p.z, p.y];
  if (ay >= az) return [p.x, n.y > 0 ? -p.z : p.z];
  return [n.z > 0 ? p.x : -p.x, p.y];
}

/**
 * LOFT: superficie entre anillos cerrados con la misma cantidad de puntos.
 * rings: [{ pts: [Vector3...], sharp? }]. Normal = perfil × anillo: con anillos que giran de +X
 * hacia +Z (como circRing) el perfil "deja el sólido a la izquierda": si sube, la cara mira
 * afuera; si baja (interior de un cuenco), mira al hueco; si avanza hacia el eje, mira arriba.
 * sharp: arista viva en ese anillo (no se suavizan normales a través de él).
 * capStart / capEnd: tapas en abanico (anillos convexos). UV en metros (u sobre el anillo, v sobre el perfil).
 */
function loft(rings, { capStart = false, capEnd = false, flip = false } = {}) {
  const nR = rings.length, n = rings[0].pts.length;
  for (const rg of rings) if (rg.pts.length !== n) throw new Error('loft: anillos con distinta cantidad de puntos');
  const Vc = [new Float64Array(n)];
  for (let i = 1; i < nR; i++) {
    const a = new Float64Array(n);
    for (let j = 0; j < n; j++) a[j] = Vc[i - 1][j] + rings[i].pts[j].distanceTo(rings[i - 1].pts[j]);
    Vc.push(a);
  }
  const groups = [];
  let g0 = 0;
  for (let i = 1; i < nR - 1; i++) if (rings[i].sharp) { groups.push([g0, i]); g0 = i; }
  groups.push([g0, nR - 1]);
  const pos = [], nor = [], uv = [], idx = [];
  const tR = V3(), tP = V3(), nn = V3(), last = V3(0, 1, 0), sg = flip ? -1 : 1;
  for (const [a, b] of groups) {
    const base = pos.length / 3;
    for (let i = a; i <= b; i++) {
      const P = rings[i].pts, Pa = rings[Math.max(a, i - 1)].pts, Pb = rings[Math.min(b, i + 1)].pts;
      let u = 0;
      for (let j = 0; j <= n; j++) {
        const jj = j === n ? 0 : j;
        if (j > 0) u += P[jj].distanceTo(P[j - 1]);
        tR.subVectors(P[(jj + 1) % n], P[(jj + n - 1) % n]);
        tP.subVectors(Pb[jj], Pa[jj]);
        nn.crossVectors(tP, tR);
        if (nn.lengthSq() < 1e-18) nn.copy(last); else { nn.normalize().multiplyScalar(sg); last.copy(nn); }
        pos.push(P[jj].x, P[jj].y, P[jj].z); nor.push(nn.x, nn.y, nn.z); uv.push(u, Vc[i][jj]);
      }
    }
    const st = n + 1;
    for (let i = 0; i < b - a; i++) for (let j = 0; j < n; j++) {
      const A = base + i * st + j, B = A + 1, D = A + st, C = D + 1;
      if (!flip) idx.push(A, D, B, B, D, C); else idx.push(A, B, D, B, C, D);
    }
  }
  const cap = (ri, isStart) => {
    const P = rings[ri].pts, c = V3();
    for (const p of P) c.add(p);
    c.multiplyScalar(1 / n);
    const s = V3(), e1 = V3(), e2 = V3();
    for (let j = 0; j < n; j++) { e1.subVectors(P[j], c); e2.subVectors(P[(j + 1) % n], P[j]); s.add(e1.cross(e2)); }
    if (!isStart) s.negate();
    if (flip) s.negate();
    if (s.lengthSq() < 1e-18) return;
    s.normalize();
    const base = pos.length / 3;
    const puv = (p) => planarUV(p, s);
    pos.push(c.x, c.y, c.z); nor.push(s.x, s.y, s.z); uv.push(...puv(c));
    for (let j = 0; j < n; j++) { pos.push(P[j].x, P[j].y, P[j].z); nor.push(s.x, s.y, s.z); uv.push(...puv(P[j])); }
    for (let j = 0; j < n; j++) {
      const p0 = base + 1 + j, p1 = base + 1 + ((j + 1) % n);
      if (isStart !== flip) idx.push(base, p0, p1); else idx.push(p0, base, p1);
    }
  };
  if (capStart) cap(0, true);
  if (capEnd) cap(nR - 1, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
/** Anillo circular a la altura y (gira de +X hacia +Z). */
function circRing(r, y, n = 24, cx = 0, cz = 0) {
  const pts = [];
  for (let j = 0; j < n; j++) { const a = (j / n) * TAU; pts.push(V3(cx + r * Math.cos(a), y, cz + r * Math.sin(a))); }
  return pts;
}
/**
 * Anillo de rectángulo redondeado (w en X, d en Z, radio r) a la altura y. 4·(nc+1) puntos,
 * misma cantidad para cualquier r (sirve para lofts entre formas distintas). warp(p) opcional.
 */
function rrRing(w, d, r, y, nc = 6, cx = 0, cz = 0, warp = null) {
  r = clamp(r, 0.0015, Math.min(w, d) / 2 - 0.0008);
  const hx = w / 2 - r, hz = d / 2 - r, pts = [];
  for (const [ox, oz, a0] of [[hx, hz, 0], [-hx, hz, HPI], [-hx, -hz, PI], [hx, -hz, 1.5 * PI]]) {
    for (let k = 0; k <= nc; k++) {
      const a = a0 + (k / nc) * HPI, p = V3(cx + ox + r * Math.cos(a), y, cz + oz + r * Math.sin(a));
      pts.push(warp ? warp(p) : p);
    }
  }
  return pts;
}
/** Torno con UV en metros: perfil [[r, y, sharp?], ...] abajo → afuera → arriba → adentro. r = 0 en un extremo = tapa. */
function latheM(profile, seg = 24, { cx = 0, cz = 0 } = {}) {
  let prof = profile.slice(), capStart = false, capEnd = false;
  if (prof[0][0] <= 1e-4) { prof = prof.slice(1); capStart = true; }
  if (prof[prof.length - 1][0] <= 1e-4) { prof = prof.slice(0, -1); capEnd = true; }
  const rings = prof.map(([r, y, s]) => ({ pts: circRing(r, y, seg, cx, cz), sharp: !!s }));
  return loft(rings, { capStart, capEnd });
}
/** Losa de rectángulo redondeado (tapas, mesadas, estantes) con bisel; y0 = cara inferior. */
function slabRR(w, d, t, r, y0 = 0, { bevel = 0.003, nc = 6, cx = 0, cz = 0 } = {}) {
  const b = Math.min(bevel, t / 3, w / 6, d / 6);
  const R = (dw, yy) => rrRing(w - 2 * dw, d - 2 * dw, r - dw, yy, nc, cx, cz);
  const rings = b > 2e-4
    ? [{ pts: R(b, y0) }, { pts: R(0, y0 + b) }, { pts: R(0, y0 + t - b) }, { pts: R(b, y0 + t) }]
    : [{ pts: R(0, y0) }, { pts: R(0, y0 + t) }];
  return loft(rings, { capStart: true, capEnd: true });
}
/** Disco grueso (tapa redonda) con bisel. */
function roundSlab(R, t, y0 = 0, { bevel = 0.003, seg = 48, cx = 0, cz = 0 } = {}) {
  const b = Math.min(bevel, t / 3, R / 6);
  return latheM([[0, y0], [R - b, y0], [R, y0 + b], [R, y0 + t - b], [R - b, y0 + t], [0, y0 + t]], seg, { cx, cz });
}
/**
 * Prisma recto desde un polígono CONVEXO. axis 'x': puntos (z, y) extruidos en x ∈ [a0, a1];
 * 'z': puntos (x, y) extruidos en z; 'y': puntos (x, z) extruidos en y. Normales hacia afuera.
 */
function prism(poly, axis, a0, a1) {
  if (a0 > a1) { const t = a0; a0 = a1; a1 = t; }
  const n = poly.length;
  const map = axis === 'x' ? (p, s) => [s, p[1], p[0]] : axis === 'z' ? (p, s) => [p[0], p[1], s] : (p, s) => [p[0], s, p[1]];
  const ax = axis === 'x' ? [1, 0, 0] : axis === 'z' ? [0, 0, 1] : [0, 1, 0];
  let ca = 0, cb = 0;
  for (const p of poly) { ca += p[0] / n; cb += p[1] / n; }
  const cen = map([ca, cb], (a0 + a1) / 2), pos = [];
  const tri = (A, B, C, ex) => {
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * ex[0] + ny * ex[1] + nz * ex[2] < 0) pos.push(...A, ...C, ...B); else pos.push(...A, ...B, ...C);
  };
  for (let i = 1; i < n - 1; i++) {
    tri(map(poly[0], a1), map(poly[i], a1), map(poly[i + 1], a1), ax);
    tri(map(poly[0], a0), map(poly[i], a0), map(poly[i + 1], a0), [-ax[0], -ax[1], -ax[2]]);
  }
  for (let i = 0; i < n; i++) {
    const p = poly[i], q = poly[(i + 1) % n];
    const A = map(p, a0), B = map(p, a1), C = map(q, a1), D = map(q, a0);
    const ex = [(A[0] + C[0]) / 2 - cen[0], (A[1] + C[1]) / 2 - cen[1], (A[2] + C[2]) / 2 - cen[2]];
    tri(A, B, C, ex); tri(A, C, D, ex);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return worldUV(g);
}
/** Puntos de una curva suave (Catmull-Rom centrípeta) por puntos de control. */
function curvePts(ctrl, n) {
  return new THREE.CatmullRomCurve3(ctrl.map((p) => (p.isVector3 ? p : V3(p[0], p[1], p[2]))), false, 'centripetal').getPoints(n);
}
/**
 * Tubo de radio variable a lo largo de una polilínea (marcos por transporte paralelo).
 * rad: número, arreglo o función t → r. UV en metros (u alrededor, v a lo largo).
 */
function sweep(pts, rad, { radial = 8, capStart = false, capEnd = true, tile = 0.1 } = {}) {
  pts = pts.map((p) => (p.isVector3 ? p : V3(p[0], p[1], p[2])));
  const n = pts.length;
  const R = typeof rad === 'function' ? pts.map((_, i) => rad(i / (n - 1))) : Array.isArray(rad) ? rad : pts.map(() => rad);
  const T = [], N = [], B = [], S = [0];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], t = V3().subVectors(b, a);
    if (t.lengthSq() < 1e-14) t.copy(i > 0 ? T[i - 1] : UP); else t.normalize();
    T.push(t);
    if (i > 0) S.push(S[i - 1] + pts[i].distanceTo(pts[i - 1]));
  }
  const ref = Math.abs(T[0].y) < 0.95 ? V3(0, 1, 0) : V3(1, 0, 0);
  const n0 = V3().crossVectors(T[0], ref).normalize();
  N.push(n0); B.push(V3().crossVectors(T[0], n0).normalize());
  const ax = V3();
  for (let i = 1; i < n; i++) {
    const nn = N[i - 1].clone();
    ax.crossVectors(T[i - 1], T[i]);
    const sl = ax.length();
    if (sl > 1e-9) nn.applyAxisAngle(ax.divideScalar(sl), Math.acos(clamp(T[i - 1].dot(T[i]), -1, 1)));
    nn.addScaledVector(T[i], -nn.dot(T[i])).normalize();
    N.push(nn); B.push(V3().crossVectors(T[i], nn).normalize());
  }
  const around = Math.max(1, Math.round((TAU * Math.max(R[0], 0.003)) / tile)) * tile;
  const pos = [], nor = [], uv = [], idx = [], ring = radial + 1;
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1), dr = (R[i1] - R[i0]) / Math.max(1e-6, S[i1] - S[i0]);
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * TAU, c = Math.cos(th), s = Math.sin(th);
      const dx = N[i].x * c + B[i].x * s, dy = N[i].y * c + B[i].y * s, dz = N[i].z * c + B[i].z * s;
      pos.push(pts[i].x + dx * R[i], pts[i].y + dy * R[i], pts[i].z + dz * R[i]);
      const nx = dx - T[i].x * dr, ny = dy - T[i].y * dr, nz = dz - T[i].z * dr, nl = Math.hypot(nx, ny, nz) || 1;
      nor.push(nx / nl, ny / nl, nz / nl);
      uv.push((j / radial) * around, S[i]);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < radial; j++) {
    const a = i * ring + j, b = (i + 1) * ring + j, c = (i + 1) * ring + j + 1, d = i * ring + j + 1;
    idx.push(a, d, b, b, d, c);
  }
  const cap = (i, sign) => {
    const base = pos.length / 3;
    pos.push(pts[i].x, pts[i].y, pts[i].z); nor.push(T[i].x * sign, T[i].y * sign, T[i].z * sign); uv.push(0, 0);
    for (let j = 0; j <= radial; j++) {
      const k = (i * ring + j) * 3;
      pos.push(pos[k], pos[k + 1], pos[k + 2]); nor.push(T[i].x * sign, T[i].y * sign, T[i].z * sign);
      const th = (j / radial) * TAU; uv.push(Math.cos(th) * R[i], Math.sin(th) * R[i]);
    }
    for (let j = 0; j < radial; j++) { if (sign > 0) idx.push(base, base + 1 + j, base + 2 + j); else idx.push(base, base + 2 + j, base + 1 + j); }
  };
  if (capEnd && R[n - 1] > 1e-4) cap(n - 1, 1);
  if (capStart && R[0] > 1e-4) cap(0, -1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
/**
 * Superficie paramétrica (nu × nv celdas): fn(u, v) → [x, y, z], u, v ∈ [0, 1].
 * La cara frontal es la de normal ∂v × ∂u. Normales suaves; UV en metros (distancias acumuladas).
 */
function gridGeo(nu, nv, fn, { flip = false } = {}) {
  const W = nu + 1, nV = W * (nv + 1), pos = new Float32Array(nV * 3), uv = new Float32Array(nV * 2);
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const p = fn(i / nu, j / nv), k = (j * W + i) * 3;
    pos[k] = p[0]; pos[k + 1] = p[1]; pos[k + 2] = p[2];
  }
  const dist = (a, b) => Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);
  for (let j = 0; j <= nv; j++) { let acc = 0; for (let i = 0; i <= nu; i++) { const k = j * W + i; if (i > 0) acc += dist(k, k - 1); uv[k * 2] = acc; } }
  for (let i = 0; i <= nu; i++) { let acc = 0; for (let j = 0; j <= nv; j++) { const k = j * W + i; if (j > 0) acc += dist(k, k - W); uv[k * 2 + 1] = acc; } }
  const idx = [];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    if (!flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** Promedia las normales de vértices que comparten posición (suaviza costuras entre caras). */
function weldNormals(geo, eps = 1e-5) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, q = 1 / eps;
  const key = (i) => `${Math.round(pos.getX(i) * q)},${Math.round(pos.getY(i) * q)},${Math.round(pos.getZ(i) * q)}`;
  const acc = new Map(), keys = new Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = (keys[i] = key(i));
    let a = acc.get(k);
    if (!a) { a = [0, 0, 0]; acc.set(k, a); }
    a[0] += nor.getX(i); a[1] += nor.getY(i); a[2] += nor.getZ(i);
  }
  for (let i = 0; i < pos.count; i++) {
    const a = acc.get(keys[i]), l = Math.hypot(a[0], a[1], a[2]);
    if (l > 1e-6) nor.setXYZ(i, a[0] / l, a[1] / l, a[2] / l);   // si se anulan (esquinas opuestas) se deja la propia
  }
  nor.needsUpdate = true;
  return geo;
}
/** Une geometrías indexadas (mismos atributos position + uv opcional) en una sola, indexada. */
function joinIndexed(list) {
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, ov * 3);
    const ia = g.index.array;
    for (let k = 0; k < ia.length; k++) idx[oi + k] = ia[k] + ov;
    ov += g.attributes.position.count; oi += ia.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/**
 * Volumen TAPIZADO (almohadón, brazo, colchón): caja de aristas redondeadas (radio r) con las
 * caras infladas (crown = [x, y, z]: cuánto se abomba el centro de las caras ±X, ±Y, ±Z).
 * Centrado en el origen. step = paso de la grilla en las zonas planas; arc = segmentos por medio canto.
 */
function softBox(w, h, d, { r = 0.03, crown = [0, 0.01, 0], step = 0.08, arc = 2 } = {}) {
  const H = [w / 2, h / 2, d / 2];
  r = Math.max(0.002, Math.min(r, H[0] * 0.98, H[1] * 0.98, H[2] * 0.98));
  const I = H.map((v) => Math.max(0, v - r));
  const axis = (k) => {
    const s = [], In = I[k];
    for (let q = arc; q >= 1; q--) s.push(-(In + r * Math.tan((q / arc) * PI / 4)));
    if (In > 1e-4) { const m = Math.max(1, Math.round((2 * In) / step)); for (let q = 0; q <= m; q++) s.push(-In + (2 * In * q) / m); }
    else s.push(0);
    for (let q = 1; q <= arc; q++) s.push(In + r * Math.tan((q / arc) * PI / 4));
    return s;
  };
  const f = (t) => { const q = 1 - t * t; return q > 0 ? q : 0; };
  const faces = [], P = [0, 0, 0], C = [0, 0, 0], D = [0, 0, 0];
  for (let k = 0; k < 3; k++) for (const s of [1, -1]) {
    const a = (k + 1) % 3, b = (k + 2) % 3, SA = axis(a), SB = axis(b), na = SA.length, pos = [], idx = [];
    for (let jb = 0; jb < SB.length; jb++) for (let ja = 0; ja < na; ja++) {
      P[k] = s * H[k]; P[a] = SA[ja]; P[b] = SB[jb];
      for (let q = 0; q < 3; q++) { C[q] = clamp(P[q], -I[q], I[q]); D[q] = P[q] - C[q]; }
      const L = Math.hypot(D[0], D[1], D[2]) || 1;
      const X = [C[0] + (D[0] / L) * r, C[1] + (D[1] / L) * r, C[2] + (D[2] / L) * r];
      const u = [X[0] / H[0], X[1] / H[1], X[2] / H[2]];
      pos.push(X[0] + crown[0] * u[0] * Math.abs(u[0]) * f(u[1]) * f(u[2]),
        X[1] + crown[1] * u[1] * Math.abs(u[1]) * f(u[0]) * f(u[2]),
        X[2] + crown[2] * u[2] * Math.abs(u[2]) * f(u[0]) * f(u[1]));
    }
    for (let jb = 0; jb < SB.length - 1; jb++) for (let ja = 0; ja < na - 1; ja++) {
      const p00 = jb * na + ja, p10 = p00 + 1, p01 = p00 + na, p11 = p01 + 1;
      if (s > 0) idx.push(p00, p10, p11, p00, p11, p01); else idx.push(p00, p11, p10, p00, p01, p11);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    faces.push(g);
  }
  const g = joinIndexed(faces);
  g.computeVertexNormals();
  return weldNormals(g);
}
/**
 * Almohadón decorativo / almohada: dos caras (frente +Z y dorso) que se cosen en el borde,
 * con las esquinas "en punta" (ears) y el relleno abombado. Centrado; ancho w (X), alto h (Y), grosor t.
 */
function pillowGeo(w, h, t, { n = 14, ears = 0.06, puff = 0.6 } = {}) {
  return geoCached(`almohadon:${w}:${h}:${t}:${n}:${ears}:${puff}`, () => {
    const smp = [];
    for (let k = 0; k <= n; k++) smp.push(Math.sin((k / n - 0.5) * PI));
    const prof = (u, v) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.4)), puff) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(v), 2.4)), puff);
    const pos = [], idx = [];
    for (const s of [1, -1]) {
      const base = pos.length / 3;
      for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
        const u = smp[i], v = smp[j];
        pos.push(u * (w / 2) * (1 - ears * (1 - v * v)), v * (h / 2) * (1 - ears * (1 - u * u)), s * (t / 2) * prof(u, v));
      }
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const a = base + j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
        if (s > 0) idx.push(a, b, d, a, d, c); else idx.push(a, d, b, a, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return weldNormals(g);
  });
}
/** Curva una geometría en planta: z += k·x² (k > 0 lleva los extremos hacia +Z). */
function bendZ(geo, k) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + k * p.getX(i) * p.getX(i));
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return geo.index ? weldNormals(geo) : geo;
}
/** Ruido suave 2D determinístico (suma de ondas) en [-1, 1] aprox. */
function wave2(seed) {
  const r = rng(seed), W = [];
  for (let i = 0; i < 6; i++) { const a = r() * TAU, f = 0.8 + r() * 2.2 * (1 + i * 0.4); W.push([Math.cos(a) * f, Math.sin(a) * f, r() * TAU, 1 / (1 + i * 0.6)]); }
  let nrm = 0;
  for (const w of W) nrm += w[3];
  return (x, y) => { let s = 0; for (const w of W) s += w[3] * Math.sin(w[0] * x + w[1] * y + w[2]); return s / nrm; };
}
/**
 * TELA APOYADA sobre una caja (edredón, manta, cubrecama): un rectángulo "drapeado" sobre la
 * cara superior [x0, x1] × [z0, z1] a la altura top, con canto redondeado R y caída a los lados
 * (hangX, en ±X) y al pie (hangZ, en +Z). Pliegues que crecen hacia el ruedo y cascada en las
 * esquinas. Devuelve { geo, at(u, v) } (at sirve para ruedos y dobleces).
 */
function makeDrape({ x0, x1, z0, z1, top, R = 0.045, hangX = 0.3, hangZ = 0.3, folds = 0.022, wave = 0.34, puff = 0.006, seed = 1, nu = 48, nv = 40, floor = 0.015, bias = 0 }) {
  // bias ∈ [0, 1): sesga los pliegues hacia afuera (capas encimadas que no deben atravesar la de abajo)
  const r = rng(seed), ph = [r() * TAU, r() * TAU, r() * TAU], nz = wave2(seed + 5);
  const A0 = x0 - hangX, A1 = x1 + hangX, B0 = z0, B1 = z1 + hangZ, arcL = (PI * R) / 2;
  const hangMax = Math.max(hangX, hangZ, 0.05);
  const at = (u, v) => {
    const a = lerp(A0, A1, u), b = lerp(B0, B1, v);
    const qa = clamp(a, x0, x1), qb = clamp(b, z0, z1), dx = a - qa, dz = b - qb, d = Math.hypot(dx, dz);
    if (d < 1e-7) return [a, top + puff * nz(a * 3.1, b * 3.1), b];
    const ux = dx / d, uz = dz / d;
    let hor, y;
    if (d <= arcL) { const ang = d / R; hor = R * Math.sin(ang); y = top - R * (1 - Math.cos(ang)); }
    else { hor = R; y = top - R - (d - arcL); }
    const hang = sstep(arcL * 0.5, arcL + 0.1, d) * (0.45 + 0.55 * sstep(0, hangMax, d - arcL));
    const s = b * Math.abs(ux) + a * Math.abs(uz);
    const corner = Math.min(Math.abs(ux), Math.abs(uz)) * 1.41;
    const wv = Math.sin((TAU * s) / wave + ph[0]) * 0.65 + Math.sin((TAU * s) / (wave * 0.47) + ph[1]) * 0.35;
    let fold = folds * hang * (bias + (1 - bias) * wv);
    fold += folds * 1.8 * hang * corner * (bias + (1 - bias) * Math.sin(Math.atan2(uz, ux) * 8 + ph[2])) * sstep(0, 0.2, d - arcL);
    const pf = puff * (1 - sstep(0, arcL, d)) * nz(a * 3.1, b * 3.1);
    return [qa + ux * (hor + fold), Math.max(floor, y + pf), qb + uz * (hor + fold)];
  };
  return { geo: gridGeo(nu, nv, at), at };
}
/** Matriz que orienta una pieza (hoja): base en pos, eje +Z hacia dir, cara superior hacia up. */
const _ox = V3(), _oy = V3(), _oz = V3();
function orient(pos, dir, up, sx, sy, sz) {
  _oz.copy(dir).normalize();
  _ox.crossVectors(up, _oz);
  if (_ox.lengthSq() < 1e-8) _ox.crossVectors(Math.abs(_oz.x) < 0.9 ? V3(1, 0, 0) : V3(0, 0, 1), _oz);
  _ox.normalize(); _oy.crossVectors(_oz, _ox);
  return new THREE.Matrix4().makeBasis(_ox.clone().multiplyScalar(sx), _oy.clone().multiplyScalar(sy), _oz.clone().multiplyScalar(sz)).setPosition(pos);
}
// Hojas 3D: base en el origen, crecen hacia +Z (largo 1), ancho en X, cara superior +Y.
// width = medio ancho relativo al largo (ancho total ≈ 2·width·L)
const LEAF_GEO = {
  olivo: { n: 4, width: 0.1, fold: 0.16, droop: 0.06 },
  ficus: { n: 6, width: 0.34, fold: 0.1, droop: 0.12 },
  strelitzia: { n: 8, width: 0.2, fold: 0.07, droop: 0.12 },
  pothos: { n: 7, width: 0.42, fold: 0.08, droop: 0.1 },
};
function leafGeo(kind) {
  return geoCached('hoja:' + kind, () => {
    const P = LEAF_GEO[kind], shape = LEAF_SHAPES[kind], cols = [-1, -0.5, 0, 0.5, 1], pos = [], uv = [], idx = [];
    for (let i = 0; i <= P.n; i++) {
      const t = i / P.n, rel = Math.max(i === P.n ? 0.02 : 0.05, shape(t)), hw = P.width * rel, y0 = -P.droop * t * t;
      for (const c of cols) { pos.push(c * hw, y0 + P.fold * Math.abs(c) * hw, t); uv.push(0.5 + 0.5 * c * rel, t); }
    }
    for (let i = 0; i < P.n; i++) for (let k = 0; k < 4; k++) { const a = i * 5 + k, b = a + 1, c = a + 5, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });
}
/**
 * Panel ACANALADO (listones media caña verticales): x ∈ [-w/2, w/2], y ∈ [0, h], z ∈ [0, depth]
 * (las cañas sobresalen hacia +Z). Veta vertical (u a lo largo de Y).
 */
function flutedGeo(w, h, depth, pitch = 0.025) {
  const nF = Math.max(2, Math.round(w / pitch)), p = w / nF, m = 6, pos = [], nor = [], uv = [], idx = [];
  for (let f = 0; f < nF; f++) {
    const xa = -w / 2 + f * p, base = pos.length / 3;
    for (let k = 0; k <= m; k++) {
      const s = k / m, x = xa + (p / 2) * (1 - Math.cos(PI * s)), z = depth * Math.sin(PI * s);
      const nx = -depth * Math.cos(PI * s), nzv = (p / 2) * Math.sin(PI * s), nl = Math.hypot(nx, nzv) || 1;
      for (const y of [0, h]) { pos.push(x, y, z); nor.push(nx / nl, 0, nzv / nl); uv.push(y, x); }
    }
    for (let k = 0; k < m; k++) { const a = base + k * 2, b = a + 1, c = a + 2, d = a + 3; idx.push(a, c, b, b, c, d); }
    // tapas (abanico de la media caña) arriba y abajo
    for (const [y, sy] of [[0, -1], [h, 1]]) {
      const c0 = pos.length / 3;
      pos.push(xa + p / 2, y, 0); nor.push(0, sy, 0); uv.push(xa + p / 2, 0);
      for (let k = 0; k <= m; k++) { const s = k / m, x = xa + (p / 2) * (1 - Math.cos(PI * s)), z = depth * Math.sin(PI * s); pos.push(x, y, z); nor.push(0, sy, 0); uv.push(x, z); }
      for (let k = 0; k < m; k++) { if (sy > 0) idx.push(c0, c0 + 2 + k, c0 + 1 + k); else idx.push(c0, c0 + 1 + k, c0 + 2 + k); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
/** Contorno (en XY, antihorario mirado desde +Z) de un rectángulo con arco arriba: ancho w, alto h. */
function archOutline(w, h, inset = 0, n = 16) {
  const R = w / 2 - inset, yS = Math.max(inset + 0.001, h - w / 2), pts = [[-R, inset], [R, inset]];
  for (let k = 0; k <= n; k++) { const a = (k / n) * PI; pts.push([R * Math.cos(a), yS + R * Math.sin(a)]); }
  return pts;
}
/** Contorno de rectángulo redondeado en XY (antihorario desde +Z), centrado en (0, cy). */
function rrOutline(w, h, r, cy = 0, nc = 6) {
  return rrRing(w, h, r, 0, nc).map((p) => [p.x, cy - p.z]).reverse();
}
/**
 * Marco plano entre dos contornos (exterior e interior, mismos puntos) extruido de z0 a z1:
 * frente, dorso, canto exterior y canto interior con aristas vivas.
 */
function bandGeo(outer, inner, z0, z1) {
  const ring = (pts, z) => pts.map((p) => V3(p[0], p[1], z));
  return loft([{ pts: ring(outer, z0) }, { pts: ring(outer, z1), sharp: true }, { pts: ring(inner, z1), sharp: true }, { pts: ring(inner, z0), sharp: true }, { pts: ring(outer, z0) }], { flip: true });
}
/** Polígono convexo plano (abanico) en z, mirando +Z (o -Z si back). uv01: UV 0..1 de su caja. */
function fanGeo(pts, z, { back = false, uv01 = false } = {}) {
  let cx = 0, cy = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of pts) { cx += p[0]; cy += p[1]; x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  cx /= pts.length; cy /= pts.length;
  const pos = [cx, cy, z], uv = [], idx = [], n = pts.length;
  const U = (x, y) => (uv01 ? [(x - x0) / (x1 - x0 || 1), (y - y0) / (y1 - y0 || 1)] : [back ? -x : x, y]);
  uv.push(...U(cx, cy));
  for (const p of pts) { pos.push(p[0], p[1], z); uv.push(...U(p[0], p[1])); }
  for (let j = 0; j < n; j++) { const a = 1 + j, b = 1 + ((j + 1) % n); if (back) idx.push(0, b, a); else idx.push(0, a, b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// =====================================================================
// DECORACIÓN COMPARTIDA (libros, jarrones, ramas secas, lámpara de mesa)
// =====================================================================
function finish(g, ud) { g.userData = ud; return g; }
const BOOK_COLS = ['#d8cfc0', '#b9a58a', '#7d8b6a', '#5e6b73', '#b5653d', '#2f3437', '#e9e4da', '#8c6d5a', '#a3a79a', '#c9a77c', '#46505a', '#9a8f80', '#c4b8a6', '#6d7b62'];
const CERAMIC_COLS = ['#ece6da', '#c9b8a0', '#2f2d2b', '#b8714d', '#8e9481', '#d9cbb5', '#a99c88'];
/** Libro parado: base centrada en el origen del marco 'frame' (Matrix4), lomo hacia +Z. */
function addBook(I, BM, frame, tb, hb, db, color) {
  const save = I.frame, cb = 0.0025;
  I.frame = frame;
  I.add(unitBox(), BM.spine, trs(0, hb / 2, db / 2 - 0.002, 0, tb, hb, 0.004), color);
  for (const s of [-1, 1]) I.add(unitBox(), BM.board, trs(s * (tb / 2 - cb / 2), hb / 2, 0, 0, cb, hb, db - 0.003), color);
  I.add(unitBox(), BM.pages, trs(0, hb / 2, -0.002, 0, tb - 2 * cb - 0.0005, hb - 0.008, db - 0.01));
  I.frame = save;
}
/** Fila de libros parados desde x0 hasta x1 (frente en zF); el último puede ir inclinado. Devuelve el x final. */
function bookRow(I, BM, r, x0, x1, y, zF, maxH) {
  let x = x0, lastH = 0;
  while (x < x1 - 0.03) {
    const tb = r.range(0.018, 0.045), hb = Math.min(maxH - 0.01, r.range(0.18, 0.28)), db = r.range(0.14, 0.2);
    if (x + tb > x1 || hb < 0.1) break;
    addBook(I, BM, mat4(x + tb / 2, y, zF - db / 2 - r.range(0, 0.012), 0), tb, hb, db, r.pick(BOOK_COLS));
    x += tb + 0.0008; lastH = hb;
  }
  if (lastH && x1 - x > 0.09 && r() < 0.6) {      // libro apoyado en diagonal contra la fila
    const tb = 0.03, hb = Math.min(lastH, maxH - 0.02), a = r.range(0.25, 0.45), db = r.range(0.15, 0.19);
    const xb = x + hb * Math.sin(a) + (tb / 2) * Math.cos(a);
    if (xb + tb < x1) { addBook(I, BM, mat4(xb, y + (tb / 2) * Math.sin(a), zF - db / 2 - 0.005, 0, 0, a), tb, hb, db, r.pick(BOOK_COLS)); x = xb + tb; }
  }
  return x;
}
/** Pila de libros acostados centrada en (x, z) sobre y. Devuelve la altura final. */
function bookStack(I, BM, r, x, y, z, n, ry = 0) {
  let yy = y;
  const rz = new THREE.Matrix4().makeRotationZ(-HPI);
  for (let k = 0; k < n; k++) {
    const tb = r.range(0.022, 0.042), hb = r.range(0.2, 0.27), db = r.range(0.15, 0.19);
    const f = mat4(x + r.range(-0.012, 0.012), yy + tb / 2, z + r.range(-0.01, 0.01), ry + r.range(-0.12, 0.12));
    f.multiply(new THREE.Matrix4().makeTranslation(-hb / 2, 0, 0)).multiply(rz);
    addBook(I, BM, f, tb, hb, db, r.pick(BOOK_COLS));
    yy += tb;
  }
  return yy;
}
// Perfiles de jarrones / cuencos (torno, en metros): abajo → afuera → arriba → adentro.
const VASES = {
  botella: [[0, 0], [0.036, 0], [0.045, 0.012], [0.05, 0.08], [0.043, 0.16], [0.02, 0.205], [0.015, 0.26], [0.019, 0.272], [0.0125, 0.27], [0.0125, 0.215], [0, 0.205]],
  jarron: [[0, 0], [0.05, 0], [0.072, 0.035], [0.085, 0.1], [0.072, 0.168], [0.046, 0.198], [0.048, 0.214], [0.04, 0.21], [0.04, 0.15], [0, 0.135]],
  cuenco: [[0, 0], [0.04, 0], [0.072, 0.022], [0.1, 0.06], [0.108, 0.078], [0.102, 0.081], [0.093, 0.072], [0.06, 0.03], [0, 0.026]],
  cilindro: [[0, 0], [0.06, 0], [0.062, 0.01], [0.062, 0.18], [0.058, 0.185], [0.052, 0.18], [0.052, 0.03], [0, 0.025]],
};
const vaseGeo = (type) => geoCached('jarron:' + type, () => latheM(VASES[type], 24));
/** Jarrón/cuenco instanciado (gres teñido por instancia). */
function addVase(I, M, type, x, y, z, s = 1, color = '#ece6da', ry = 0) {
  I.add(vaseGeo(type), stonewareMat(M, '#ffffff'), trs(x, y, z, ry, s), color);
}
/** Ramas secas o plumas de pampa saliendo de un florero (boca en (x, y, z)). */
function driedStems(B, M, r, x, y, z, h = 0.45, pampas = false) {
  const stem = barkMat(M, '#8a7255'), plume = fabricMat(M, 'lana', '#e4d6bb');
  const n = pampas ? r.int(3, 5) : r.int(3, 6);
  for (let k = 0; k < n; k++) {
    const a = r() * TAU, lean = r.range(0.08, 0.35), L = h * r.range(0.75, 1.1);
    const tip = V3(x + Math.cos(a) * Math.sin(lean) * L, y + Math.cos(lean) * L, z + Math.sin(a) * Math.sin(lean) * L);
    const mid = V3(x + (tip.x - x) * 0.45 + r.range(-0.02, 0.02), y + (tip.y - y) * 0.5, z + (tip.z - z) * 0.45);
    const pts = curvePts([V3(x, y - 0.06, z), mid, tip], 8);
    B.add(sweep(pts, (t) => lerp(0.0032, 0.0016, t), { radial: 4 }), stem);
    if (pampas) {           // pluma: huso irregular, más ancho abajo, con la punta caída
      const dir = V3().subVectors(tip, mid).normalize(), s = r.range(0.85, 1.15);
      const pl = latheM([[0, -0.02], [0.016, 0.0], [0.034, 0.06], [0.038, 0.12], [0.03, 0.2], [0.016, 0.26], [0, 0.29]].map(([a, b]) => [a * s, b * s]), 10);
      const p = pl.attributes.position;
      for (let i = 0; i < p.count; i++) { const yy = p.getY(i); p.setX(i, p.getX(i) + 0.05 * (yy / 0.29) * (yy / 0.29)); }
      pl.computeVertexNormals();
      pl.rotateY(r() * TAU);
      _q.setFromUnitVectors(UP, dir);
      B.add(pl.applyQuaternion(_q).translate(tip.x, tip.y, tip.z), plume);
    } else {
      for (let j = 0; j < 3; j++) {           // ramitas laterales
        const p = pts[3 + j * 1], b = V3(p.x + r.range(-0.06, 0.06), p.y + r.range(0.04, 0.09), p.z + r.range(-0.06, 0.06));
        B.add(cylBetween(p, b, 0.0014, 0.0008, 4), stem);
      }
    }
  }
}
/** Lámpara de mesa (base de gres + pantalla de lino). Devuelve la posición de la lamparita. */
function tableLamp(B, FX, M, x, y, z, { color = '#c9b8a0', shade = '#efe7d8', s = 1 } = {}) {
  const base = stonewareMat(M, color), brass = brassMat(M);
  B.add(latheM([[0, 0], [0.05, 0], [0.072, 0.03], [0.08, 0.1], [0.06, 0.2], [0.022, 0.25], [0.012, 0.27], [0, 0.27]].map(([rr, yy]) => [rr * s, yy * s]), 28, { cx: x, cz: z }).translate(0, y, 0), base);
  B.add(cylY(0.006 * s, 0.006 * s, 0.1 * s, x, y + 0.27 * s, z, 8), brass);
  const y0 = y + 0.3 * s, y1 = y + 0.48 * s;
  FX.add(loft([{ pts: circRing(0.16 * s, y0, 40, x, z) }, { pts: circRing(0.14 * s, y1, 40, x, z) }]), shadeMat(M, shade));
  for (const [rr, yy] of [[0.16 * s, y0], [0.14 * s, y1]]) B.add(torusY(rr, 0.0018, x, yy, z, 4, 40), brass);
  FX.add(sphereG(0.026 * s, x, y + 0.37 * s, z, 12, 8), glowMat(M, '#ffd9a8', 8));
  return [x, y + 0.37 * s, z];
}

// =====================================================================
// LIVING / COMEDOR
// =====================================================================

/**
 * Sofá moderno de lino (brazos rectos y bajos, almohadones sueltos, patas de roble).
 * Asiento a 0,46 m, alto 0,8 m. lShape agrega un chaise (prof. ≥ 1,5 m) del lado chaiseSide:
 * 'right' = +X (a la derecha mirando el sofá de frente), 'left' = -X. El respaldo queda en -Z.
 */
export function makeSofa(M, { w = 2.4, d = 0.95, lShape = false, chaiseSide = 'right', color = '#cbbfae', seed = 1 } = {}) {
  w = clamp(num(w, 2.4), 1.3, 4.2); d = clamp(num(d, 0.95), 0.8, 1.2);
  const side = chaiseSide === 'left' ? -1 : 1, L = !!lShape;
  return cachedProp(M, keyOf('sofa', [w, d, L, side, css(color), seed]), () => {
    const r = rnd(seed), g = new THREE.Group();
    g.name = L ? 'sofaL' : 'sofa';
    const B = new Batcher(), fab = fabricMat(M, 'lino', color), oak = woodMat(M, 'roble');
    const legH = 0.11, deckY = 0.3, seatT = 0.16, armY = 0.6, aw = 0.17, bt = 0.17;
    const D = L ? Math.max(1.5, d + 0.6) : d, zb = -D / 2, zf = zb + d;
    const cw = L ? clamp(w * 0.38, 0.85, 1.05) : 0, xa = -w / 2 + aw, xb = w / 2 - aw;
    const cx0 = side > 0 ? xb - (cw - aw) : xa, cx1 = side > 0 ? xb : xa + (cw - aw);
    const up = (geo, p, rot = [0, 0, 0]) => B.add(worldUV(tf(geo, p, rot)), fab);
    // brazos (el del lado del chaise corre todo el largo)
    for (const sx of [-1, 1]) {
      const len = L && sx === side ? D : d;
      up(softBox(aw, armY - legH, len, { r: 0.05, crown: [0.008, 0.012, 0.004], step: 0.1 }), [sx * (w / 2 - aw / 2), (legH + armY) / 2, zb + len / 2]);
    }
    // tarima tapizada y respaldo
    B.add(rboxMM(xa - 0.005, legH, zb, xb + 0.005, deckY, zf, 0.02, 2), fab);
    if (L) B.add(rboxMM(cx0, legH, zf - 0.02, cx1, deckY, zb + D, 0.02, 2), fab);
    B.add(rboxMM(xa - 0.005, legH, zb, xb + 0.005, 0.7, zb + bt, 0.05, 3), fab);
    // almohadones de asiento
    const seatZ0 = zb + bt + 0.005, mainX0 = L && side < 0 ? cx1 : xa, mainX1 = L && side > 0 ? cx0 : xb;
    const nMain = clamp(Math.round((mainX1 - mainX0) / 0.78), 1, 4), cwid = (mainX1 - mainX0) / nMain;
    const seat = (x0, x1, z0, z1) => up(softBox(x1 - x0 - 0.008, seatT, z1 - z0, { r: 0.035, crown: [0.006, 0.014, 0.008], step: 0.09 }),
      [(x0 + x1) / 2 + r.range(-0.003, 0.003), deckY + seatT / 2, (z0 + z1) / 2 + r.range(-0.004, 0.004)], [0, r.range(-0.008, 0.008), 0]);
    for (let i = 0; i < nMain; i++) seat(mainX0 + i * cwid, mainX0 + (i + 1) * cwid, seatZ0, zf);
    if (L) seat(cx0, cx1, seatZ0, zb + D);
    // almohadones de respaldo (apoyados, inclinados hacia atrás)
    const back = (x0, x1) => up(softBox(x1 - x0 - 0.01, 0.36, 0.2, { r: 0.06, crown: [0.006, 0.01, 0.03], step: 0.1 }),
      [(x0 + x1) / 2, 0.62, zb + bt + 0.08], [-0.2 + r.range(-0.02, 0.02), r.range(-0.01, 0.01), 0]);
    for (let i = 0; i < nMain; i++) back(mainX0 + i * cwid, mainX0 + (i + 1) * cwid);
    if (L) back(cx0, cx1);
    // almohadones decorativos (acentos de la paleta)
    const accents = shuffle([['terciopelo', PAL.oliva], ['lino', PAL.terracota], ['boucle', PAL.crema], ['terciopelo', PAL.ocre], ['lino', PAL.carbon]], r);
    const spots = [[xa + 0.3, 0.3], [xb - 0.3, -0.3]];
    if (L) spots.push([side > 0 ? xa + 0.82 : xb - 0.82, 0.05 * side]);
    spots.forEach(([x, yaw], k) => {
      const [kind, col] = accents[k % accents.length];
      const pg = tf(pillowGeo(0.48, 0.48, 0.17).clone(), [x, deckY + seatT + 0.21, zb + bt + 0.3], [-0.26 + r.range(-0.04, 0.04), yaw + r.range(-0.08, 0.08), r.range(-0.06, 0.06)]);
      B.add(worldUV(pg), fabricMat(M, kind, col));
    });
    // patas de roble ahusadas (veta vertical)
    const lx = w / 2 - 0.07, legs = [[-lx, zb + 0.07], [lx, zb + 0.07], [-lx, zf - 0.07], [lx, zf - 0.07]];
    if (w > 2.1) legs.push([0, zb + 0.07], [0, zf - 0.07]);
    if (L) legs.push([side * lx, zb + D - 0.07], [side > 0 ? cx0 + 0.07 : cx1 - 0.07, zb + D - 0.07]);
    for (const [x, z] of legs) B.add(uvXform(sqLeg(x, z, 0, legH, 0.045, 0.034), 0, 0, true), oak);
    g.add(B.build('sofa'));
    return finish(g, { kind: 'sofa', size: { w, h: 0.8, d: D }, seatHeight: deckY + seatT, lShape: L, chaiseSide: side > 0 ? 'right' : 'left' });
  });
}

/**
 * Sillón de descanso: estructura de nogal estilo danés con almohadones de bouclé del color pedido
 * (opcional leather = true: almohadones de cuero coñac). Asiento 0,43 m.
 */
export function makeArmchair(M, { color = '#e7dfd2', seed = 2, leather = false } = {}) {
  return cachedProp(M, keyOf('sillon', [css(color), seed, !!leather]), () => {
    const r = rnd(seed), g = new THREE.Group();
    g.name = 'sillon';
    const B = new Batcher(), wal = woodMat(M, 'nogal'), fab = leather ? leatherMat(M) : fabricMat(M, 'boucle', color);
    const W = 0.74, D = 0.8, H = 0.8, xs = W / 2 - 0.035;
    for (const sx of [-1, 1]) {
      const x = sx * xs;
      B.add(legBetween([x, 0, D / 2 - 0.07], [x, 0.585, D / 2 - 0.09], 0.017, 0.021, 12), wal);         // pata delantera
      B.add(legBetween([x, 0, -D / 2 + 0.07], [x, 0.585, -D / 2 + 0.17], 0.017, 0.021, 12), wal);       // pata trasera
      B.add(rbox(0.058, 0.026, D - 0.06, 0.011, x, 0.597, 0.02), wal);                                                        // apoyabrazos
      B.add(cylBetween([x, 0.2, D / 2 - 0.075], [x, 0.2, -D / 2 + 0.1], 0.011, 0.011, 8), wal);                              // travesaño bajo
      B.add(uvXform(cylBetween([x * 0.985, 0.41, -D / 2 + 0.155], [x * 0.97, H - 0.03, -D / 2 + 0.035], 0.016, 0.014, 10), 0, 0, true), wal); // parante
    }
    B.add(rbox(W - 0.07, 0.05, 0.03, 0.008, 0, 0.3, D / 2 - 0.085), wal);
    B.add(rbox(W - 0.07, 0.05, 0.03, 0.008, 0, 0.3, -D / 2 + 0.14), wal);
    B.add(tf(rbox(W - 0.07, 0.055, 0.024, 0.008), [0, H - 0.06, -D / 2 + 0.05], [-0.35, 0, 0]), wal);
    B.add(worldUV(tf(softBox(W - 0.11, 0.12, D - 0.2, { r: 0.04, crown: [0.005, 0.016, 0.008], step: 0.09 }), [0, 0.37, 0.03])), fab);
    B.add(worldUV(tf(softBox(W - 0.12, 0.38, 0.11, { r: 0.04, crown: [0.004, 0.008, 0.022], step: 0.1 }), [0, 0.6, -D / 2 + 0.16], [-0.3 + r.range(-0.02, 0.02), 0, 0])), fab);
    g.add(B.build('sillon'));
    return finish(g, { kind: 'armchair', size: { w: W, h: H, d: D }, seatHeight: 0.43 });
  });
}

/** Mesa ratona h 0,40. style 'oak' (roble macizo con estante) | 'marble' (Carrara sobre trineos negros). Con libros y un cuenco. */
export function makeCoffeeTable(M, { w = 1.1, d = 0.6, style = 'oak' } = {}) {
  w = clamp(num(w, 1.1), 0.5, 2); d = clamp(num(d, 0.6), 0.4, 1.2);
  const marble = style === 'marble';
  return cachedProp(M, keyOf('ratona', [w, d, marble]), () => {
    const r = rnd(Math.round(w * 100 + d * 7)), g = new THREE.Group();
    g.name = 'mesaRatona';
    const B = new Batcher(), I = new Inst('ratona'), BM = bookMats(M), H = 0.4;
    if (marble) {
      B.add(slabRR(w, d, 0.025, Math.min(0.1, d * 0.2), H - 0.025, { bevel: 0.004 }), stoneMat(M, 'marmol'));
      const steel = baseMat(M, 'steelBlack'), s = 0.02;
      for (const sx of [-1, 1]) {
        const x = sx * (w / 2 - 0.12), z0 = -d / 2 + 0.07, z1 = d / 2 - 0.07;
        B.box(steel, x - s / 2, 0, z0, x + s / 2, s, z1);
        B.box(steel, x - s / 2, H - 0.025 - s, z0, x + s / 2, H - 0.025, z1);
        for (const z of [z0, z1 - s]) B.box(steel, x - s / 2, s, z, x + s / 2, H - 0.025 - s, z + s);
      }
      B.box(steel, -w / 2 + 0.12, H - 0.025 - s, -s / 2, w / 2 - 0.12, H - 0.025, s / 2);
    } else {
      const oak = woodMat(M, 'roble');
      B.add(slabRR(w, d, 0.04, 0.05, H - 0.04, { bevel: 0.005 }), oak);
      B.add(uvXform(slabRR(w - 0.13, d - 0.11, 0.02, 0.03, 0.1, { bevel: 0.003 }), 0.4, 0.2), oak);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.add(uvXform(cylBetween([sx * (w / 2 - 0.09), 0, sz * (d / 2 - 0.08)], [sx * (w / 2 - 0.09), H - 0.04, sz * (d / 2 - 0.08)], 0.021, 0.026, 14), 0, 0, true), oak);
    }
    // decoración: pila de libros + cuenco de gres
    bookStack(I, BM, r, -w * 0.22, H, -d * 0.05, 2, r.range(-0.3, 0.3));
    addVase(I, M, 'cuenco', w * 0.22, H, d * 0.02, 1.05, r.pick(CERAMIC_COLS));
    I.build(g);
    g.add(B.build('ratona'));
    return finish(g, { kind: 'coffeeTable', size: { w, h: H, d }, topY: H, style: marble ? 'marble' : 'oak' });
  });
}

/**
 * Mueble de TV bajo (h 0,48, prof. 0,42) de roble con puertas acanaladas y zócalo negro.
 * tv: true / 'wall' = TV 55" colgada (centro a 1,2 m) | 'stand' = sobre el mueble | false = sin TV.
 * La pantalla es emisiva tenue. El fondo (pared) queda en z = -0,21.
 */
export function makeTVUnit(M, { w = 2.0, tv = true } = {}) {
  w = clamp(num(w, 2), 0.9, 3.6);
  const mode = tv === false ? 'none' : tv === 'stand' ? 'stand' : 'wall';
  return cachedProp(M, keyOf('muebleTV', [w, mode]), () => {
    const r = rnd(Math.round(w * 41)), g = new THREE.Group();
    g.name = 'muebleTV';
    const B = new Batcher(), FX = new Batcher({ cast: false }), I = new Inst('muebleTV'), BM = bookMats(M);
    const oak = woodMat(M, 'roble'), D = 0.42, H = 0.48, ph = 0.06, t = 0.022;
    // cuerpo: costados, base, tapa y fondo
    B.add(boxG(-w / 2, ph, -D / 2, -w / 2 + t, H - t, D / 2 - 0.024, 0, 0, true), oak);
    B.add(boxG(w / 2 - t, ph, -D / 2, w / 2, H - t, D / 2 - 0.024, 0.3, 0, true), oak);
    B.add(uvXform(slabRR(w, D, t, 0.006, H - t, { bevel: 0.002 }), 0.2, 0.1), oak);
    B.add(boxG(-w / 2 + t, ph, -D / 2, w / 2 - t, ph + t, D / 2 - 0.024, 0.5, 0.3), oak);
    B.add(boxG(-w / 2 + t, ph + t, -D / 2, w / 2 - t, H - t, -D / 2 + 0.008, 0.6, 0.2, true), oak);
    B.box(lacaMat(M, NEGRO, 0.6), -w / 2 + 0.05, 0, -D / 2 + 0.03, w / 2 - 0.05, ph, D / 2 - 0.07);
    // puertas acanaladas (veta vertical) con tablero de respaldo
    const n = Math.max(2, Math.round((w - 0.04) / 0.5)), gap = 0.004, dw = (w - 2 * t - (n - 1) * gap) / n, dh = H - t - ph - 0.006;
    for (let k = 0; k < n; k++) {
      const x0 = -w / 2 + t + k * (dw + gap);
      B.add(boxG(x0, ph + 0.003, D / 2 - 0.024, x0 + dw, ph + 0.003 + dh, D / 2 - 0.012, 0, k * 0.4, true), oak);
      const fl = flutedGeo(dw, dh, 0.009, 0.026);
      fl.translate(x0 + dw / 2, ph + 0.003, D / 2 - 0.012);
      uvXform(fl, k * 0.53, 0.2);
      B.add(fl, oak);
    }
    const info = { kind: 'tvUnit', size: { w, h: H, d: D }, topY: H };
    // TV 55" (1,232 × 0,712 m) con pantalla emisiva tenue
    if (mode !== 'none') {
      const tvW = 1.232, tvH = 0.712, tvD = 0.026, black = baseMat(M, 'plasticBlack');
      const cy = mode === 'wall' ? 1.2 : H + 0.075 + tvH / 2, cz = mode === 'wall' ? -D / 2 + 0.04 + tvD / 2 : -D / 2 + 0.13;
      B.add(rbox(tvW, tvH, tvD, 0.004, 0, cy, cz), black);
      B.box(black, -tvW * 0.3, cy - tvH * 0.28, cz - tvD / 2 - 0.035, tvW * 0.3, cy + tvH * 0.2, cz - tvD / 2);
      const scr = new THREE.PlaneGeometry(tvW - 0.012, tvH - 0.012);
      scr.translate(0, cy, cz + tvD / 2 + 0.002);
      FX.add(scr, screenMat(M));
      if (mode === 'stand') {
        B.add(rbox(0.34, 0.012, 0.22, 0.004, 0, H + 0.006, cz + 0.01), black);
        B.box(black, -0.03, H + 0.012, cz - 0.01, 0.03, cy - tvH / 2 + 0.02, cz + 0.005);
      }
      // barra de sonido de tela negra
      B.add(rbox(0.86, 0.06, 0.09, 0.025, 0, H + 0.03, D / 2 - 0.09), fabricMat(M, 'lino', '#2b2a29'));
      info.tv = { center: [0, cy, cz], w: tvW, h: tvH, inches: 55 };
      info.size.h = cy + tvH / 2;
    }
    // decoración en los extremos: florero con ramas secas o pampa, libros y un cuenco
    const vt = r() < 0.5 ? 'botella' : 'jarron';
    addVase(I, M, vt, -w / 2 + 0.16, H, -0.02, 1.15, r.pick(CERAMIC_COLS));
    driedStems(B, M, r, -w / 2 + 0.16, H + (vt === 'botella' ? 0.27 : 0.21) * 1.15, -0.02, 0.4, r() < 0.5);
    bookStack(I, BM, r, w / 2 - 0.2, H, 0, 2, r.range(-0.2, 0.2));
    addVase(I, M, 'cuenco', w / 2 - 0.2, H + 0.06, 0, 0.7, r.pick(CERAMIC_COLS));
    I.build(g);
    g.add(B.build('muebleTV'), FX.build('muebleTV-pantalla'));
    return finish(g, info);
  });
}

/**
 * Alfombra (1,2 cm) de lana. pattern 'plain' (lisa del color, por defecto arena) |
 * 'berber' (crema con rombos del color, por defecto carbón, y flecos en los lados cortos).
 */
export function makeRug(M, { w = 2.4, d = 1.7, color, pattern = 'plain' } = {}) {
  w = clamp(num(w, 2.4), 0.4, 6); d = clamp(num(d, 1.7), 0.4, 6);
  const berber = pattern === 'berber', col = css(color ?? (berber ? '#2e2a27' : '#d2c6b2'));
  return cachedProp(M, keyOf('alfombra', [w, d, col, berber]), () => {
    const g = new THREE.Group();
    g.name = 'alfombra';
    const B = new Batcher(), t = 0.012;
    let mat;
    if (berber) {
      mat = own(M, 'alfombraBereber:' + col, () => {
        const ws = woolSet(), map = berberMap(col);
        return new THREE.MeshPhysicalMaterial({ color: map ? 0xffffff : 0xece5d6, map, normalMap: ws.normalMap, normalScale: V2(0.9), roughnessMap: ws.roughnessMap, roughness: ws.roughnessMap ? 1 : 0.95, sheen: 0.7, sheenRoughness: 0.7, sheenColor: new THREE.Color(0xfaf6ee) });
      });
    } else mat = fabricMat(M, 'lana', col);
    const geo = slabRR(w, d, t, 0.02, 0, { bevel: 0.006 });
    B.add(uvXform(geo, w / 2, d / 2), mat);
    g.add(B.build('alfombra'));
    if (berber) {
      // flecos en los lados cortos
      const I = new Inst('flecos'), long = w >= d, L = long ? d : w, n = Math.floor((L - 0.04) / 0.012), r = rnd(Math.round(w * 13 + d * 7));
      const fm = fabricMat(M, 'algodon', '#ece5d6');
      for (const s of [-1, 1]) for (let k = 0; k < n; k++) {
        const c = -L / 2 + 0.02 + k * 0.012, len = r.range(0.05, 0.075), yaw = r.range(-0.12, 0.12);
        if (long) I.add(unitBox(), fm, trs(s * (w / 2 + len / 2 - 0.004), 0.002, c, HPI + yaw, 0.004, 0.003, len));
        else I.add(unitBox(), fm, trs(c, 0.002, s * (d / 2 + len / 2 - 0.004), yaw, 0.004, 0.003, len));
      }
      I.build(g, { cast: false });
    }
    return finish(g, { kind: 'rug', size: { w, h: t, d }, pattern: berber ? 'berber' : 'plain' });
  });
}

/**
 * Lámpara de pie con pantalla de lino. Según la semilla: trípode de roble o columna de latón con
 * base de mármol. userData.lights = lamparita (point).
 */
export function makeFloorLamp(M, { seed = 3 } = {}) {
  return cachedProp(M, keyOf('lamparaPie', [seed]), () => {
    const r = rnd(seed), g = new THREE.Group();
    g.name = 'lamparaPie';
    const B = new Batcher(), FX = new Batcher({ cast: false }), brass = brassMat(M);
    const tripod = (num(seed, 3) | 0) % 2 === 1, shadeCol = r.pick(['#efe7d8', '#e7dccb', '#f2eee6']);
    let y0, y1, Rb, Rt, W;
    if (tripod) {
      const oak = woodMat(M, 'roble'), hubY = 1.18, R0 = 0.27;
      for (let k = 0; k < 3; k++) {
        const a = (k * TAU) / 3 - HPI;
        B.add(legBetween([Math.cos(a) * R0, 0, Math.sin(a) * R0], [Math.cos(a) * 0.03, hubY, Math.sin(a) * 0.03], 0.013, 0.019, 10), oak);
      }
      B.add(cylY(0.03, 0.03, 0.06, 0, hubY - 0.03, 0, 18), brass);
      B.add(cylY(0.008, 0.008, 0.2, 0, hubY + 0.03, 0, 10), brass);
      y0 = 1.24; y1 = 1.54; Rb = 0.23; Rt = 0.215; W = 2 * R0 + 0.04;
    } else {
      B.add(roundSlab(0.15, 0.03, 0, { bevel: 0.006, seg: 40 }), stoneMat(M, 'marmol'));
      B.add(cylY(0.009, 0.009, 1.34, 0, 0.03, 0, 12), brass);
      y0 = 1.3; y1 = 1.62; Rb = 0.21; Rt = 0.2; W = 0.42;
    }
    // pantalla (tambor de lino retroiluminado) con aros y crucetas de latón
    FX.add(loft([{ pts: circRing(Rb, y0, 48) }, { pts: circRing(Rt, y1, 48) }]), shadeMat(M, shadeCol));
    for (const [rr, yy] of [[Rb, y0], [Rt, y1]]) B.add(torusY(rr, 0.002, 0, yy, 0, 4, 48), brass);
    for (let k = 0; k < 3; k++) { const a = (k * TAU) / 3; B.add(cylBetween([0, y1 - 0.07, 0], [Math.cos(a) * Rt, y1, Math.sin(a) * Rt], 0.0018, 0.0018, 4), brass); }
    const ly = (y0 + y1) / 2 - 0.03;
    B.add(cylY(0.016, 0.014, 0.05, 0, ly - 0.07, 0, 12), brass);
    FX.add(sphereG(0.032, 0, ly, 0, 14, 10), glowMat(M, '#ffd9a8', 8));
    g.add(B.build('lampara'), FX.build('lampara-luz'));
    return finish(g, { kind: 'floorLamp', size: { w: W, h: y1, d: W }, variant: tripod ? 'tripod' : 'column', lights: [{ type: 'point', pos: [0, ly, 0], color: '#ffd9a8', intensity: 25, distance: 6 }] });
  });
}

/** Llena un compartimento de biblioteca: libros parados/apilados, jarrones y cuencos (instanciados). */
function fillCell(I, B, M, BM, r, x0, x1, y, maxH, zF) {
  const W = x1 - x0, typ = r.pick(['libros', 'libros', 'libros', 'pila', 'objetos']);
  if (typ === 'libros' && W > 0.15) {
    const xe = bookRow(I, BM, r, x0, x0 + W * r.range(0.45, 0.85), y, zF, maxH);
    if (x1 - xe > 0.16) addVase(I, M, r.pick(['jarron', 'cilindro', 'botella']), (xe + x1) / 2, y, zF - 0.12, r.range(0.75, 1.0), r.pick(CERAMIC_COLS), r() * TAU);
  } else if (typ === 'pila' && W > 0.3) {
    const xs = x0 + 0.16 + r() * Math.max(0, W - 0.5), top = bookStack(I, BM, r, xs, y, zF - 0.1, r.int(3, 5), r.range(-0.1, 0.1));
    if (top - y < maxH - 0.12) addVase(I, M, 'cuenco', xs, top, zF - 0.1, 0.55, r.pick(CERAMIC_COLS));
    if (x1 - (xs + 0.16) > 0.14) addVase(I, M, r.pick(['botella', 'jarron']), x1 - 0.09, y, zF - 0.12, r.range(0.7, 0.95), r.pick(CERAMIC_COLS), r() * TAU);
  } else {
    let x = x0 + 0.08;
    while (x < x1 - 0.08) {
      const type = r.pick(['jarron', 'botella', 'cilindro', 'cuenco']), s = Math.min(r.range(0.7, 1.0), (maxH - 0.02) / 0.28);
      addVase(I, M, type, x, y, zF - 0.13, s, r.pick(CERAMIC_COLS), r() * TAU);
      x += 0.15 + r() * 0.1;
    }
  }
}

/** Biblioteca de roble (prof. 0,34) con estantes cada ~0,36 m, divisores alternados, libros y objetos. */
export function makeBookshelf(M, { w = 1.2, h = 2.0 } = {}) {
  w = clamp(num(w, 1.2), 0.5, 3); h = clamp(num(h, 2), 0.6, 2.8);
  return cachedProp(M, keyOf('biblioteca', [w, h]), () => {
    const r = rnd(Math.round(w * 100 + h * 10)), g = new THREE.Group();
    g.name = 'biblioteca';
    const B = new Batcher(), I = new Inst('biblioteca'), oak = woodMat(M, 'roble'), BM = bookMats(M);
    const D = 0.34, t = 0.025, kick = 0.05, back = 0.008;
    B.add(boxG(-w / 2, 0, -D / 2, -w / 2 + t, h, D / 2, 0, 0, true), oak);
    B.add(boxG(w / 2 - t, 0, -D / 2, w / 2, h, D / 2, 0.3, 0, true), oak);
    B.add(boxG(-w / 2 + t, h - t, -D / 2, w / 2 - t, h, D / 2, 0.1, 0.2), oak);
    B.add(boxG(-w / 2 + t, kick, -D / 2, w / 2 - t, kick + t, D / 2, 0.5, 0.4), oak);
    B.box(lacaMat(M, NEGRO, 0.6), -w / 2 + t, 0, -D / 2 + 0.02, w / 2 - t, kick, D / 2 - 0.03);
    B.add(boxG(-w / 2 + t, kick + t, -D / 2, w / 2 - t, h - t, -D / 2 + back, 0.7, 0.1, true), oak);
    const inner = h - t - kick - t, n = Math.max(2, Math.round(inner / 0.36)), gap = (inner - (n - 1) * t) / n;
    for (let k = 0; k < n; k++) {
      const y0 = kick + t + k * (gap + t);
      if (k > 0) B.add(boxG(-w / 2 + t, y0 - t, -D / 2 + back, w / 2 - t, y0, D / 2 - 0.004, k * 0.37, k * 0.21), oak);
      const divs = w > 0.95 ? [((k % 2) ? 1 : -1) * w * 0.17] : [];
      for (const xd of divs) B.add(boxG(xd - t / 2, y0, -D / 2 + back, xd + t / 2, y0 + gap, D / 2 - 0.004, 0.2, k, true), oak);
      const xs = [-w / 2 + t, ...divs.flatMap((xd) => [xd - t / 2, xd + t / 2]), w / 2 - t];
      for (let c = 0; c < xs.length; c += 2) fillCell(I, B, M, BM, r, xs[c] + 0.012, xs[c + 1] - 0.012, y0, gap - 0.015, D / 2 - 0.03);
    }
    I.build(g);
    g.add(B.build('biblioteca'));
    return finish(g, { kind: 'bookshelf', size: { w, h, d: D }, shelves: n });
  });
}

/** Mesa auxiliar redonda: tapa de nogal Ø0,46 sobre trípode de acero negro, con un florero. h 0,52. */
export function makeSideTable(M) {
  return cachedProp(M, 'mesaAuxiliar', () => {
    const r = rnd(77), g = new THREE.Group();
    g.name = 'mesaAuxiliar';
    const B = new Batcher(), I = new Inst('mesaAuxiliar'), steel = baseMat(M, 'steelBlack'), H = 0.52, R = 0.23;
    B.add(roundSlab(R, 0.024, H - 0.024, { bevel: 0.004, seg: 48 }), woodMat(M, 'nogal'));
    B.add(torusY(0.15, 0.007, 0, H - 0.03, 0, 6, 40), steel);
    B.add(torusY(0.185, 0.006, 0, 0.18, 0, 6, 40), steel);
    for (let k = 0; k < 3; k++) {
      const a = (k * TAU) / 3 + PI / 6;
      B.add(legBetween([Math.cos(a) * 0.205, 0, Math.sin(a) * 0.205], [Math.cos(a) * 0.15, H - 0.03, Math.sin(a) * 0.15], 0.007, 0.009, 8), steel);
    }
    addVase(I, M, 'botella', 0.06, H, -0.04, 0.9, r.pick(['#b8714d', '#ece6da', '#8e9481']));
    driedStems(B, M, r, 0.06, H + 0.22, -0.04, 0.3, false);
    I.build(g);
    g.add(B.build('mesaAuxiliar'));
    return finish(g, { kind: 'sideTable', size: { w: 2 * R, h: H, d: 2 * R }, topY: H });
  });
}

/** Silla de comedor tapizada (fab = material del tapizado) con patas de roble, en una Bag para instanciar. Mira a +Z; asiento 0,47 m. */
function diningChairBag(M, fab) {
  const bag = new Bag(), oak = woodMat(M, 'roble');
  for (const sx of [-1, 1]) {
    bag.add(legBetween([sx * 0.205, 0, 0.19], [sx * 0.2, 0.42, 0.175], 0.014, 0.019, 10), oak);
    bag.add(legBetween([sx * 0.205, 0, -0.215], [sx * 0.2, 0.86, -0.245], 0.014, 0.019, 10), oak);
    bag.add(cylBetween([sx * 0.201, 0.16, 0.18], [sx * 0.201, 0.16, -0.22], 0.0085, 0.0085, 8), oak);
  }
  bag.add(rboxMM(-0.205, 0.385, -0.225, 0.205, 0.425, 0.2, 0.006), oak);
  bag.add(worldUV(tf(softBox(0.46, 0.06, 0.45, { r: 0.025, crown: [0.004, 0.012, 0.005], step: 0.1 }), [0, 0.44, 0])), fab);
  const bk = bendZ(softBox(0.42, 0.25, 0.045, { r: 0.02, crown: [0.002, 0.004, 0.01], step: 0.1 }), 0.6);
  bag.add(worldUV(tf(bk, [0, 0.72, -0.236], [-0.14, 0, 0])), fab);
  return bag;
}

/**
 * Comedor: mesa de roble (h 0,75) + sillas tapizadas instanciadas alrededor.
 * Rectangular w × d (sillas en los lados largos y, si sobran, en las cabeceras) o redonda
 * (round: Ø = mín(w, 1,4) con pie central). El origen es el centro de la mesa.
 */
export function makeDiningSet(M, { w = 1.8, d = 0.9, chairs = 6, round = false } = {}) {
  w = clamp(num(w, 1.8), 0.7, 3.2); d = clamp(num(d, 0.9), 0.6, 1.4); chairs = clamp(Math.round(num(chairs, 6)), 0, 12);
  return cachedProp(M, keyOf('comedor', [w, d, chairs, !!round]), () => {
    const g = new THREE.Group();
    g.name = 'comedor';
    const B = new Batcher(), oak = woodMat(M, 'roble'), H = 0.75, t = 0.035, places = [];
    let size;
    if (round) {
      const Dm = Math.min(w, 1.4), R = Dm / 2;
      chairs = Math.min(chairs, Math.floor((TAU * (R + 0.14)) / 0.56));   // capacidad sin que se toquen
      B.add(roundSlab(R, t, H - t, { bevel: 0.004, seg: 72 }), oak);
      B.add(uvXform(latheM([[0.1, 0], [0.095, 0.03], [0.07, 0.12], [0.06, H - t - 0.08], [0.085, H - t - 0.03], [0.12, H - t - 0.005], [0, H - t - 0.005]], 32), 0, 0, true), oak);
      for (const a of [PI / 4, -PI / 4]) B.add(tf(rbox(R * 1.3, 0.04, 0.075, 0.012), [0, 0.02, 0], [0, a, 0]), oak);
      for (let k = 0; k < chairs; k++) {
        const a = HPI + (k / chairs) * TAU, px = Math.cos(a) * (R + 0.14), pz = Math.sin(a) * (R + 0.14);
        places.push([px, pz, Math.atan2(-px, -pz)]);
      }
      size = { w: Dm, h: H, d: Dm };
    } else {
      B.add(slabRR(w, d, t, 0.012, H - t, { bevel: 0.004 }), oak);
      const lx = w / 2 - 0.09, lz = d / 2 - 0.08;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.add(uvXform(sqLeg(sx * lx, sz * lz, 0, H - t, 0.07, 0.048), 0, 0, true), oak);
      for (const sz of [-1, 1]) B.add(boxG(-lx + 0.03, H - t - 0.075, sz * lz - 0.011, lx - 0.03, H - t, sz * lz + 0.011, 0.3, 0.1), oak);
      for (const sx of [-1, 1]) B.add(boxG(sx * lx - 0.011, H - t - 0.075, -lz + 0.03, sx * lx + 0.011, H - t, lz - 0.03, 0.6, 0.2), oak);
      const perMax = Math.max(1, Math.floor((w - 0.25) / 0.5));
      chairs = Math.min(chairs, 2 * perMax + 2);                         // capacidad: lados largos + cabeceras
      const per = Math.min(Math.floor(chairs / 2), perMax);
      const ends = Math.min(2, chairs - 2 * per), sideN = chairs - ends, nA = Math.ceil(sideN / 2), nB = sideN - nA;
      for (const [cnt, sz] of [[nA, 1], [nB, -1]]) {
        const sp = Math.min(0.62, (w - 0.3) / Math.max(1, cnt));      // separación entre sillas del mismo lado
        for (let i = 0; i < cnt; i++) places.push([(i - (cnt - 1) / 2) * sp, sz * (d / 2 + 0.12), sz > 0 ? PI : 0]);
      }
      if (ends >= 1) places.push([w / 2 + 0.12, 0, -HPI]);
      if (ends >= 2) places.push([-w / 2 - 0.12, 0, HPI]);
      size = { w, h: H, d };
    }
    g.add(B.build('mesa'));
    instanceBag(g, diningChairBag(M, fabricMat(M, 'lino', '#d9cdb9')), places.map(([x, z, ry]) => mat4(x, 0, z, ry)), 'sillas');
    const ext = places.reduce((a, [x, z]) => [Math.max(a[0], Math.abs(x) + 0.28), Math.max(a[1], Math.abs(z) + 0.28)], [size.w / 2, size.d / 2]);
    return finish(g, { kind: 'diningSet', size, topY: H, chairs: places.length, footprint: { w: 2 * ext[0], d: 2 * ext[1] }, round: !!round });
  });
}

/**
 * Racimo de colgantes con globos de vidrio opal sobre florón de latón (en fila a lo largo de X,
 * separados 'spread', el del medio algo más bajo). ORIGEN = punto del techo; cuelga hacia -Y.
 * drop = distancia del techo al centro de los globos. userData.lights = un point por globo.
 */
export function makePendantCluster(M, { count = 3, drop = 0.9, spread = 0.5 } = {}) {
  count = clamp(Math.round(num(count, 3)), 1, 8); drop = clamp(num(drop, 0.9), 0.3, 2.5); spread = clamp(num(spread, 0.5), 0.2, 1.5);
  return cachedProp(M, keyOf('colgantes', [count, drop, spread]), () => {
    const g = new THREE.Group();
    g.name = 'colgantes';
    const B = new Batcher(), FX = new Batcher({ cast: false }), brass = brassMat(M), cord = fabricMat(M, 'lino', '#2a2826');
    const R = 0.11, span = (count - 1) * spread, lights = [];
    if (count > 1) B.add(slabRR(span + 0.16, 0.1, 0.03, 0.05, -0.03, { bevel: 0.004 }), brass);
    else B.add(roundSlab(0.065, 0.03, -0.03, { bevel: 0.004, seg: 32 }), brass);
    let lowest = 0;
    for (let k = 0; k < count; k++) {
      const x = -span / 2 + k * spread, c = (count - 1) / 2, f = count > 2 ? 1 - Math.pow((k - c) / c, 2) : 0;
      const cy = -(drop + 0.08 * f), capTop = cy + R + 0.045;
      B.add(cylY(0.0028, 0.0028, -0.03 - capTop, x, capTop, 0, 6), cord);
      B.add(latheM([[0.03, capTop - 0.05], [0.034, capTop - 0.045], [0.034, capTop - 0.01], [0.028, capTop], [0, capTop]], 24, { cx: x }), brass);
      FX.add(sphereG(R, x, cy, 0, 32, 20), opalMat(M));
      lights.push({ type: 'point', pos: [x, cy, 0], color: '#ffd9a8', intensity: 18, distance: 5 });
      lowest = Math.min(lowest, cy - R);
    }
    g.add(B.build('colgantes'), FX.build('colgantes-globos'));
    return finish(g, { kind: 'pendantCluster', size: { w: span + 2 * R, h: -lowest, d: 2 * R }, origin: 'ceiling', lights });
  });
}

/**
 * Cuadro abstracto (paleta tierra) con marco fino de roble/nogal/negro y, según la semilla,
 * paspartú. ORIGEN = centro del cuadro con el DORSO en z = 0 (apoyar contra la pared); frente +Z.
 */
export function makeWallArt(M, { w = 0.9, h = 0.6, seed = 4 } = {}) {
  w = clamp(num(w, 0.9), 0.15, 3); h = clamp(num(h, 0.6), 0.15, 3);
  return cachedProp(M, keyOf('cuadro', [w, h, seed]), () => {
    const r = rnd(seed), g = new THREE.Group();
    g.name = 'cuadro';
    const B = new Batcher(), kind = r.pick(['roble', 'negro', 'nogal']);
    const fm = kind === 'negro' ? lacaMat(M, NEGRO, 0.5) : woodMat(M, kind), fw = 0.022, fd = 0.032, pp = r() < 0.5 ? Math.min(0.06, w * 0.07) : 0;
    B.add(boxG(-w / 2, h / 2 - fw, 0, w / 2, h / 2, fd), fm);
    B.add(boxG(-w / 2, -h / 2, 0, w / 2, -h / 2 + fw, fd, 0.4), fm);
    B.add(boxG(-w / 2, -h / 2 + fw, 0, -w / 2 + fw, h / 2 - fw, fd, 0, 0, true), fm);
    B.add(boxG(w / 2 - fw, -h / 2 + fw, 0, w / 2, h / 2 - fw, fd, 0.3, 0, true), fm);
    B.box(lacaMat(M, '#3a3530', 0.9), -w / 2 + fw, -h / 2 + fw, 0, w / 2 - fw, h / 2 - fw, 0.006);
    const aw = w - 2 * fw - 2 * pp, ah = h - 2 * fw - 2 * pp, zA = 0.012;
    if (pp > 0) {
      const pm = lacaMat(M, '#f3f0ea', 0.92), ix = w / 2 - fw, iy = h / 2 - fw;
      B.box(pm, -ix, iy - pp, 0.006, ix, iy, zA + 0.002);
      B.box(pm, -ix, -iy, 0.006, ix, -iy + pp, zA + 0.002);
      B.box(pm, -ix, -iy + pp, 0.006, -ix + pp, iy - pp, zA + 0.002);
      B.box(pm, ix - pp, -iy + pp, 0.006, ix, iy - pp, zA + 0.002);
    }
    const art = new THREE.PlaneGeometry(aw, ah);
    art.translate(0, 0, zA);
    const am = own(M, `arte:${seed}:${aw.toFixed(3)}x${ah.toFixed(3)}`, () => { const t = artTex(seed, aw / ah); return new THREE.MeshStandardMaterial({ color: t ? 0xffffff : 0xc9b8a0, map: t, roughness: 0.85 }); });
    B.add(art, am);
    g.add(B.build('cuadro'));
    return finish(g, { kind: 'wallArt', size: { w, h, d: fd }, origin: 'center', frame: kind, seed });
  });
}

/**
 * Cortina de lino con pliegues ondulados, colgada de anillas en un barral negro.
 * ORIGEN = eje del barral (arriba, centro); la tela cuelga hacia -Y hasta 1,2 cm de y = -h.
 * La pared queda detrás, en z ≈ -0,1 (soportes).
 */
export function makeCurtain(M, { w = 2.0, h = 2.4, color = '#e6dfd2' } = {}) {
  w = clamp(num(w, 2), 0.4, 8); h = clamp(num(h, 2.4), 0.5, 4);
  return cachedProp(M, keyOf('cortina', [w, h, css(color)]), () => {
    const g = new THREE.Group();
    g.name = 'cortina';
    const B = new Batcher(), I = new Inst('cortina'), fab = fabricMat(M, 'lino', color, { double: true }), black = blackMetalMat(M);
    const nz = wave2(Math.round(w * 37 + h * 11)), nP = Math.max(2, Math.round(w / 0.11)), pw = w / nP, top = -0.035, bot = -h + 0.012;
    const fn = (u, v) => {
      const x0 = lerp(-w / 2, w / 2, u), y = lerp(top, bot, v);
      // pliegue ondulado: amplitud que se abre hacia el ruedo, fase y paso levemente irregulares
      const A = lerp(0.03, 0.046, v) * (1 + 0.22 * nz(x0 * 2.3, y * 0.6));
      const ph = ((x0 + w / 2) / pw) * TAU + 0.55 * nz(x0 * 0.9, 0.3) + 0.35 * v * nz(x0 * 1.7, y * 0.4);
      return [x0 + 0.006 * nz(x0 * 3, y) * v, y, A * Math.sin(ph) + 0.014 * nz(x0 * 0.8, y * 1.3) * v];
    };
    B.add(gridGeo(nP * 8, Math.max(12, Math.round(h / 0.1)), fn), fab);
    B.add(cylX(0.011, w + 0.16, 0, 0, 0, 16), black);
    for (const s of [-1, 1]) {
      B.add(sphereG(0.02, s * (w / 2 + 0.09), 0, 0, 14, 10), black);
      B.add(cylZ(0.006, 0.1, s * (w / 2 - 0.05), 0, -0.05, 8), black);
      B.add(cylZ(0.022, 0.008, s * (w / 2 - 0.05), 0, -0.1, 18), black);
    }
    const ring = geoCached('anillaCortina', () => new THREE.TorusGeometry(0.017, 0.0025, 5, 16).rotateY(HPI));
    for (let k = 0; k < nP; k++) I.add(ring, black, trs(-w / 2 + (k + 0.25) * pw, -0.004, 0));
    I.build(g, { cast: false });
    g.add(B.build('cortina'));
    return finish(g, { kind: 'curtain', size: { w: w + 0.22, h, d: 0.12 }, origin: 'rail', wallZ: -0.1 });
  });
}

/** Espejo de pie con arco superior y marco de roble, apoyado contra la pared (en -Z) a ~6°. */
export function makeMirror(M, { w = 0.8, h = 1.8 } = {}) {
  w = clamp(num(w, 0.8), 0.3, 2); h = clamp(num(h, 1.8), Math.max(0.4, w * 0.6), 2.6);
  return cachedProp(M, keyOf('espejo', [w, h]), () => {
    const g = new THREE.Group();
    g.name = 'espejoPie';
    const B = new Batcher(), FX = new Batcher({ cast: false }), oak = woodMat(M, 'roble');
    const fw = 0.035, fd = 0.028, lean = 0.1, outer = archOutline(w, h, 0, 20), inner = archOutline(w, h, fw, 20);
    B.add(bandGeo(outer, inner, 0, fd), oak);
    FX.add(fanGeo(inner, fd - 0.008), mirrorMat(M));
    B.add(fanGeo(outer, 0.002, { back: true }), lacaMat(M, '#3b342d', 0.9));
    const panel = new THREE.Group();
    panel.add(B.build('espejo'), FX.build('espejo-luna'));
    panel.rotation.x = -lean;
    const z0 = -h * Math.sin(lean), z1 = fd * Math.cos(lean);
    panel.position.z = -(z0 + z1) / 2;
    g.add(panel);
    return finish(g, { kind: 'mirror', size: { w, h: h * Math.cos(lean) + fd * Math.sin(lean), d: z1 - z0 }, lean });
  });
}

// =====================================================================
// COCINA
// =====================================================================
// 'oak-white': bajomesadas de roble, alacenas blancas, mesada y zócalo de cuarzo blanco, latón.
// 'black-oak': bajomesadas negro mate con gola, alacenas/estantes de roble, mármol Carrara, negro mate.
const KSTYLE = {
  'oak-white': { base: 'roble', upper: 'blanco', counter: 'cuarzo', splash: 'cuarzo', metal: 'laton', ct: 0.02, gola: false },
  'black-oak': { base: 'negro', upper: 'roble', counter: 'marmol', splash: 'subway', metal: 'negro', ct: 0.03, gola: true },
};
function kitMats(M, style) {
  const S = KSTYLE[style] || KSTYLE['oak-white'], oak = woodMat(M, 'roble');
  const white = lacaMat(M, BLANCO, 0.42), black = lacaMat(M, NEGRO, 0.55);
  return {
    S, oak, white, black,
    baseFront: S.base === 'roble' ? oak : black,
    upperFront: S.upper === 'roble' ? oak : white,
    carcass: S.base === 'negro' ? black : white,
    plinth: lacaMat(M, '#262627', 0.7),
    counter: stoneMat(M, S.counter),
    splash: S.splash === 'subway' ? baseMat(M, 'subwayTile') : stoneMat(M, S.splash),
    metal: S.metal === 'laton' ? brassMat(M) : blackMetalMat(M),
    glassBlack: own(M, 'vidrioNegro', () => new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.06, metalness: 0.1 })),
  };
}
/** Grifería monocomando cuello de cisne apoyada en (x, y, z); el pico apunta a +Z (alcance 0,19 m). */
function addKitchenTap(B, mat, x, y, z) {
  B.add(cylY(0.028, 0.026, 0.035, x, y, z, 24), mat);
  const H = 0.3, R = 0.095, pts = [V3(x, y + 0.03, z), V3(x, y + H, z)];
  for (let k = 1; k <= 12; k++) { const a = (k / 12) * PI; pts.push(V3(x, y + H + R * Math.sin(a), z + R - R * Math.cos(a))); }
  pts.push(V3(x, y + H - 0.05, z + 2 * R));
  B.add(sweep(pts, 0.0125, { radial: 14 }), mat);
  B.add(cylY(0.0145, 0.0145, 0.022, x, y + H - 0.072, z + 2 * R, 16), mat);
  B.add(cylBetween([x + 0.012, y + 0.12, z], [x + 0.062, y + 0.152, z], 0.007, 0.005, 10), mat);
}
/** Tirador de barra (latón/negro) horizontal (along 'x') o vertical, separado del frente zf. */
function addBarPull(B, mat, cx, cy, zf, len, vertical = false) {
  if (vertical) {
    B.add(cylY(0.006, 0.006, len, cx, cy - len / 2, zf + 0.026, 12), mat);
    for (const s of [-1, 1]) B.add(cylZ(0.0045, 0.026, cx, cy + s * (len / 2 - 0.02), zf + 0.013, 8), mat);
  } else {
    B.add(cylX(0.006, len, cx, cy, zf + 0.026, 12), mat);
    for (const s of [-1, 1]) B.add(cylZ(0.0045, 0.026, cx + s * (len / 2 - 0.02), cy, zf + 0.013, 8), mat);
  }
}
/** Pileta de acero bajo mesada: cubeta abierta (interior visible) bajo el hueco (cx, cz) de la mesada. */
function addSink(B, M, cx, cz, yTop, w = 0.5, d = 0.4, depth = 0.2) {
  const ss = baseMat(M, 'stainless'), yb = yTop - depth;
  B.add(loft([
    { pts: rrRing(w + 0.012, d + 0.012, 0.03, yTop, 6, cx, cz) },
    { pts: rrRing(w, d, 0.025, yTop - 0.004, 6, cx, cz), sharp: true },
    { pts: rrRing(w - 0.006, d - 0.006, 0.028, yb + 0.03, 6, cx, cz) },
    { pts: rrRing(w - 0.03, d - 0.03, 0.03, yb, 6, cx, cz) },
  ], { capEnd: true }), ss);
  B.add(discY(0.045, yb + 0.002, cx, cz + d * 0.22, 24), baseMat(M, 'chrome'));
  B.add(discY(0.02, yb + 0.003, cx, cz + d * 0.22, 16), baseMat(M, 'plasticBlack'));
}
/** Anafe de inducción (vidrio negro serigrafiado) apoyado sobre la mesada en (cx, y, cz). */
function addCooktop(B, M, cx, y, cz, w = 0.59, d = 0.52) {
  B.add(rbox(w, 0.006, d, 0.002, cx, y + 0.003, cz), lacaMat(M, '#0d0d0e', 0.1));
  const top = new THREE.PlaneGeometry(w - 0.004, d - 0.004);
  top.rotateX(-HPI);
  top.translate(cx, y + 0.0075, cz);
  B.add(top, cooktopMat(M));
}
/** Horno empotrado de 60 × 60: vidrio negro, tablero con perillas y display, manija de acero. Frente en zf. */
function addOven(B, FX, M, K, x0, x1, y0, zf) {
  const ss = baseMat(M, 'stainless'), y1 = y0 + 0.595;
  B.box(ss, x0, y0, zf - 0.02, x1, y1, zf);
  B.add(rboxMM(x0 + 0.008, y0 + 0.008, zf, x1 - 0.008, y0 + 0.47, zf + 0.012, 0.003), K.glassBlack);
  B.add(rboxMM(x0 + 0.008, y0 + 0.478, zf, x1 - 0.008, y1 - 0.008, zf + 0.008, 0.002), K.glassBlack);
  for (const s of [-1, 1]) B.add(cylZ(0.017, 0.02, (x0 + x1) / 2 + s * 0.2, y0 + 0.533, zf + 0.018, 20), ss);
  FX.add(boxG((x0 + x1) / 2 - 0.045, y0 + 0.52, zf + 0.0075, (x0 + x1) / 2 + 0.045, y0 + 0.545, zf + 0.0095), glowMat(M, '#ff9a3d', 2.5));
  B.add(cylX(0.009, x1 - x0 - 0.1, (x0 + x1) / 2, y0 + 0.44, zf + 0.05, 14), ss);
  for (const s of [-1, 1]) B.add(cylZ(0.006, 0.04, (x0 + x1) / 2 + s * ((x1 - x0) / 2 - 0.08), y0 + 0.44, zf + 0.03, 8), ss);
}
/** Heladera con freezer abajo (acero), de profundidad de mesada. x0..x1, frente en zf, alto H. */
function addFridge(B, M, K, x0, x1, zb, zf, H) {
  const ss = baseMat(M, 'stainless'), gap = 0.006, zd = zf - 0.05;
  B.add(rboxMM(x0 + 0.005, 0.03, zb + 0.02, x1 - 0.005, H, zd, 0.01, 2), ss);
  B.box(baseMat(M, 'plasticBlack'), x0 + 0.02, 0, zb + 0.06, x1 - 0.02, 0.03, zd - 0.02);
  B.add(rboxMM(x0 + 0.005, 0.72 + gap, zd, x1 - 0.005, H, zf, 0.008, 2), ss);
  B.add(rboxMM(x0 + 0.005, 0.03, zd, x1 - 0.005, 0.72 - gap, zf, 0.008, 2), ss);
  addBarPull(B, K.metal, x0 + 0.05, 0.72 + 0.45, zf, 0.5, true);
  addBarPull(B, K.metal, (x0 + x1) / 2, 0.64, zf, 0.4, false);
}

/**
 * Tramo de cocina lineal: bajomesadas (0,6 m) + mesada (h 0,9) con bacha y grifería, anafe de
 * inducción, horno empotrado, alacenas de 1,45 a 2,2 m con campana integrada y LED (o, con
 * uppers = false, estantes flotantes de roble y campana de chimenea). fridge = heladera con
 * freezer abajo (0,7 m, de profundidad de mesada) en el extremo +X, dentro de length (requiere
 * length ≥ 1,6). La pared queda en z = -0,31; el frente de la mesada en z = +0,31.
 * style: 'oak-white' (roble + alacenas blancas + cuarzo + latón) | 'black-oak' (negro mate con
 * gola + roble + mármol Carrara + negro). userData: counterY, sink, cooktop, modules, lights (LED).
 */
export function makeKitchenRun(M, { length = 3.2, uppers = true, sink = true, cooktop = true, oven = true, fridge = false, style = 'oak-white' } = {}) {
  const L = clamp(num(length, 3.2), 0.9, 8), st = KSTYLE[style] ? style : 'oak-white';
  return cachedProp(M, keyOf('cocina', [L, !!uppers, !!sink, !!cooktop, !!oven, !!fridge, st]), () => {
    const r = rnd(Math.round(L * 53)), g = new THREE.Group();
    g.name = 'cocina';
    const K = kitMats(M, st), S = K.S, B = new Batcher(), FX = new Batcher({ cast: false }), I = new Inst('cocina');
    const D = 0.62, zW = -D / 2, CT = 0.9, ct = S.ct, ph = 0.1, zF = D / 2 - 0.02, zD = zF - 0.019;
    const yF0 = ph + 0.004, yF1 = CT - ct - (S.gola ? 0.042 : 0.004);
    const xL = -L / 2;
    let xR = L / 2;
    const hasF = !!fridge && L >= 1.6;
    if (hasF) xR = L / 2 - 0.72;
    // ---- módulos
    const avail = xR - xL;
    let wS = sink ? 0.8 : 0, wC = cooktop || oven ? 0.6 : 0;
    if (wS + wC > avail) { wS = sink ? Math.min(0.6, avail) : 0; if (wS + wC > avail) wC = 0; }
    const rest = Math.max(0, avail - wS - wC);
    let gl, gm = 0, gr;
    if (wS && wC) { gm = Math.min(rest, Math.max(0.3, rest * 0.4)); gl = (rest - gm) * 0.45; gr = rest - gm - gl; }
    else { gl = rest * 0.5; gr = rest - gl; }
    const mods = [];
    const fill = (w, type) => {
      if (w < 0.005) return;
      if (w < 0.15) { mods.push({ type: 'relleno', w }); return; }
      const n = Math.max(1, Math.ceil(w / (type === 'cajones' ? 0.9 : 1.0) - 1e-6));
      for (let k = 0; k < n; k++) mods.push({ type, w: w / n });
    };
    fill(gl, 'puertas');
    if (wS) mods.push({ type: 'bacha', w: wS });
    fill(gm, 'cajones');
    if (wC) mods.push({ type: 'coccion', w: wC });
    fill(gr, wC ? 'cajones' : 'puertas');
    let x = xL;
    for (const m of mods) { m.x0 = x; m.x1 = x + m.w; x += m.w; }
    // ---- bajomesadas
    B.box(K.plinth, xL + 0.005, 0, zW + 0.03, xR - 0.005, ph, zD - 0.06);
    B.box(K.carcass, xL, ph, zW, xR, CT - ct, zD);
    if (S.gola) B.box(lacaMat(M, '#141415', 0.5), xL + 0.002, yF1 + 0.002, zD - 0.03, xR - 0.002, CT - ct, zD + 0.004);
    const grain = S.base === 'roble';
    const front = (x0, x1, y0, y1, k = 0) => B.add(boxG(x0 + 0.0015, y0, zD, x1 - 0.0015, y1, zF, k * 0.37, k * 0.61, grain), K.baseFront);
    let fk = 0;
    const doors = (x0, x1, y0, y1) => {
      const n = x1 - x0 > 0.62 ? 2 : 1, dw = (x1 - x0) / n;
      for (let k = 0; k < n; k++) {
        const a = x0 + k * dw, b = a + dw;
        front(a, b, y0, y1, fk++);
        if (!S.gola) { const right = n === 2 ? k === 0 : true; addBarPull(B, K.metal, right ? b - 0.04 : a + 0.04, y1 - 0.13, zF, 0.16, true); }
      }
    };
    const drawers = (x0, x1, y0, y1, n = 3) => {
      const fr = n === 3 ? [0.44, 0.32, 0.24] : n === 2 ? [0.55, 0.45] : [1], H = y1 - y0, gp = S.gola ? 0.03 : 0.003;
      let yy = y0;
      fr.forEach((f, k) => {
        const hh = H * f - (k < fr.length - 1 ? gp : 0);
        front(x0, x1, yy, yy + hh, fk++);
        if (S.gola && k < fr.length - 1) B.box(lacaMat(M, '#141415', 0.5), x0, yy + hh, zD - 0.03, x1, yy + hh + gp, zD + 0.004);
        if (!S.gola) addBarPull(B, K.metal, (x0 + x1) / 2, yy + hh - 0.05, zF, Math.min(0.32, (x1 - x0) * 0.55), false);
        yy += hh + gp;
      });
    };
    let sinkX = null, cookX = null;
    for (const m of mods) {
      if (m.type === 'puertas' || m.type === 'bacha') doors(m.x0, m.x1, yF0, yF1);
      else if (m.type === 'cajones') drawers(m.x0, m.x1, yF0, yF1);
      else if (m.type === 'relleno') front(m.x0, m.x1, yF0, yF1, fk++);
      else if (m.type === 'coccion') {
        if (oven) { addOven(B, FX, M, K, m.x0 + 0.002, m.x1 - 0.002, yF1 - 0.595, zF); drawers(m.x0, m.x1, yF0, yF1 - 0.598, 1); }
        else drawers(m.x0, m.x1, yF0, yF1);
      }
      if (m.type === 'bacha') sinkX = (m.x0 + m.x1) / 2;
      if (m.type === 'coccion') cookX = (m.x0 + m.x1) / 2;
    }
    // ---- mesada (con el hueco de la bacha) y zócalo/salpicadero
    const y0c = CT - ct, sw = 0.5, sd = 0.4, sz = 0.01;
    const top = (x0, x1, z0, z1) => B.add(boxG(x0, y0c, z0, x1, CT, z1), K.counter);
    if (sinkX !== null) {
      top(xL, sinkX - sw / 2, zW, D / 2); top(sinkX + sw / 2, xR, zW, D / 2);
      top(sinkX - sw / 2, sinkX + sw / 2, sz + sd / 2, D / 2); top(sinkX - sw / 2, sinkX + sw / 2, zW, sz - sd / 2);
      addSink(B, M, sinkX, sz, y0c, sw, sd, 0.2);
      addKitchenTap(B, K.metal, sinkX, CT, zW + 0.07);
    } else top(xL, xR, zW, D / 2);
    if (hasF) B.add(boxG(xR, 0, zW, xR + 0.02, CT, D / 2, 0, 0, true), K.counter);
    const splashTop = uppers ? 1.45 : 2.2;
    B.add(boxG(xL, CT, zW, xR, splashTop, zW + 0.012), K.splash);
    if (cookX !== null && cooktop) addCooktop(B, M, cookX, CT, 0.02);
    // ---- alacenas o estantes
    const lights = [];
    if (uppers) {
      const yU0 = 1.45, yU1 = 2.2, zU1 = 0.02, uGrain = S.upper === 'roble';
      const ufront = (x0, x1, y0, y1, k) => B.add(boxG(x0 + 0.0015, y0, zU1, x1 - 0.0015, y1, zU1 + 0.019, k * 0.41, k * 0.27, uGrain), K.upperFront);
      let runs = [], cur = null, uk = 0;
      for (const m of mods) {
        if (m.type === 'coccion' && cooktop) {           // alacena corta con campana extraíble integrada
          B.box(K.carcass, m.x0, 1.7, zW, m.x1, yU1, zU1);
          ufront(m.x0, m.x1, 1.7, yU1, uk++);
          const ss = baseMat(M, 'stainless');
          B.box(ss, m.x0 + 0.01, 1.6, zW + 0.02, m.x1 - 0.01, 1.7, zU1);
          B.box(ss, m.x0 + 0.01, 1.6, zU1, m.x1 - 0.01, 1.64, zU1 + 0.022);
          FX.add(boxG(m.x0 + 0.1, 1.5975, -0.1, m.x1 - 0.1, 1.6, 0.0), glowMat(M, '#fff1dc', 3));
          cur = null;
          continue;
        }
        B.box(K.carcass, m.x0, yU0, zW, m.x1, yU1, zU1);
        const n = m.w > 0.62 ? 2 : 1, dw = m.w / n;
        for (let k = 0; k < n; k++) ufront(m.x0 + k * dw, m.x0 + (k + 1) * dw, yU0 - 0.02, yU1, uk++);
        FX.add(boxG(m.x0 + 0.02, yU0 - 0.004, -0.03, m.x1 - 0.02, yU0, -0.015), glowMat(M, '#ffe2b8', 6));
        if (!cur) { cur = { x0: m.x0, x1: m.x1 }; runs.push(cur); } else cur.x1 = m.x1;
      }
      for (const rn of runs) lights.push({ type: 'rect', pos: [(rn.x0 + rn.x1) / 2, yU0 - 0.01, -0.02], dir: [0, -1, 0], w: rn.x1 - rn.x0 - 0.04, h: 0.06, color: '#ffe2b8', intensity: 10 });
      if (hasF) {                 // alacena baja sobre la heladera, a ras de su frente
        B.box(K.carcass, xR + 0.02, 1.95, zW, L / 2, yU1, D / 2 - 0.04);
        B.add(boxG(xR + 0.0215, 1.95, D / 2 - 0.04, L / 2 - 0.0015, yU1, D / 2 - 0.021, 0.1, 0.2, uGrain), K.upperFront);
      }
    } else {
      // estantes flotantes de roble (sin la zona de la campana) con vajilla y frascos
      const zones = [];
      const hood = cookX !== null && cooktop;
      if (hood) { zones.push([xL + 0.05, cookX - 0.42], [cookX + 0.42, xR - 0.05]); } else zones.push([xL + 0.05, xR - 0.05]);
      const plate = geoCached('plato', () => latheM([[0, 0], [0.09, 0], [0.12, 0.012], [0.135, 0.022], [0.128, 0.024], [0.11, 0.014], [0, 0.01]], 32));
      const cer = stonewareMat(M, '#ffffff');
      for (const [a, b] of zones) {
        if (b - a < 0.5) continue;
        for (const yS of [1.5, 1.86]) {
          B.add(uvXform(slabRR(b - a, 0.25, 0.04, 0.004, yS, { bevel: 0.002, cx: (a + b) / 2, cz: zW + 0.125 }), r() * 3, r() * 3), K.oak);
          let xx = a + 0.12;
          while (xx < b - 0.12) {
            const kind = r.pick(['platos', 'frascos', 'cuencos', 'nada']);
            if (kind === 'platos') { for (let k = 0; k < r.int(4, 7); k++) I.add(plate, cer, trs(xx, yS + 0.04 + k * 0.014, zW + 0.13, 0), '#f1ede6'); xx += 0.3; }
            else if (kind === 'frascos') { for (let k = 0; k < 3; k++) addVase(I, M, 'cilindro', xx + k * 0.1, yS + 0.04, zW + 0.12, 0.6 + 0.15 * k, r.pick(CERAMIC_COLS)); xx += 0.33; }
            else if (kind === 'cuencos') { for (let k = 0; k < 3; k++) addVase(I, M, 'cuenco', xx, yS + 0.04 + k * 0.035, zW + 0.12, 0.8 - k * 0.12, '#ece6da'); xx += 0.26; }
            else xx += 0.2;
          }
        }
      }
      if (hood) {                                       // campana de chimenea
        const hm = st === 'black-oak' ? lacaMat(M, NEGRO, 0.5) : baseMat(M, 'stainless');
        B.add(prism([[zW, 1.62], [0.04, 1.62], [0.04, 1.66], [zW + 0.1, 1.8], [zW, 1.8]], 'x', cookX - 0.3, cookX + 0.3), hm);
        B.box(hm, cookX - 0.13, 1.8, zW, cookX + 0.13, 2.4, zW + 0.22);
        FX.add(boxG(cookX - 0.2, 1.6175, -0.1, cookX + 0.2, 1.62, 0.0), glowMat(M, '#fff1dc', 3));
      }
    }
    if (hasF) addFridge(B, M, K, L / 2 - 0.7, L / 2, zW, D / 2, 1.9);
    // ---- objetos sobre la mesada (tabla, frascos, frutera, aceitera)
    const free = mods.filter((m) => m.type !== 'bacha' && m.type !== 'coccion' && m.w >= 0.4);
    if (free.length) {          // tabla apoyada contra el salpicadero y frascos (al lado o delante, sin tocarla)
      const m0 = free[0], wide = m0.w >= 0.78;
      B.add(tf(rbox(0.36, 0.45, 0.018, 0.012), [m0.x0 + 0.22, CT + 0.22, zW + 0.06], [-0.18, 0.05, 0]), K.oak);
      for (let k = 0; k < 3; k++) addVase(I, M, 'cilindro', m0.x0 + (wide ? 0.48 : 0.12) + k * 0.11, CT, wide ? zW + 0.13 : zW + 0.22, 0.6 + 0.15 * (2 - k), '#ece6da');
    }
    const m1 = free.length > 1 ? free[free.length - 1] : null;
    if (m1) {
      const fx = (m1.x0 + m1.x1) / 2, fz = 0.02;
      addVase(I, M, 'cuenco', fx, CT, fz, 1.6, '#c9b8a0');
      const fruit = geoCached('fruta', () => new THREE.SphereGeometry(0.038, 14, 10));
      const fm = own(M, 'fruta', () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }));
      for (let k = 0; k < 6; k++) { const a = k * 1.1 + r(), rr = k < 5 ? 0.06 : 0; I.add(fruit, fm, trs(fx + Math.cos(a) * rr, CT + 0.07 + (k < 5 ? 0 : 0.05), fz + Math.sin(a) * rr, 0, r.range(0.9, 1.1)), r.pick(['#e8902a', '#f2c230', '#b8c43a', '#e05a28'])); }
    }
    if (cookX !== null && cookX + 0.45 < xR) {
      const bm = own(M, 'vidrioVerde', () => new THREE.MeshStandardMaterial({ color: 0x2d3d22, roughness: 0.08, metalness: 0.05 }));
      I.add(vaseGeo('botella'), bm, trs(cookX + 0.38, CT, zW + 0.08, 0, 0.9));
    }
    I.build(g);
    g.add(B.build('cocina'), FX.build('cocina-luz'));
    const H = !uppers && cookX !== null && cooktop ? 2.4 : 2.2;
    return finish(g, { kind: 'kitchenRun', size: { w: L, h: H, d: D }, counterY: CT, wallZ: zW, style: st, sink: sinkX !== null ? [sinkX, CT, sz] : null, cooktop: cookX !== null && cooktop ? [cookX, CT, 0.02] : null, oven: cookX !== null && !!oven, modules: mods.map((m) => ({ type: m.type, x0: +m.x0.toFixed(3), x1: +m.x1.toFixed(3) })), lights });
  });
}

/** Banqueta de barra (asiento de roble h 0,65, patas de acero negro con aro), en una Bag para instanciar. */
function stoolBag(M, seatY = 0.65) {
  const bag = new Bag(), oak = woodMat(M, 'roble'), steel = blackMetalMat(M), yS = seatY - 0.035;
  bag.add(roundSlab(0.19, 0.035, yS, { bevel: 0.009, seg: 40 }), oak);
  for (let k = 0; k < 4; k++) {
    const a = PI / 4 + (k * PI) / 2;
    bag.add(legBetween([Math.cos(a) * 0.205, 0, Math.sin(a) * 0.205], [Math.cos(a) * 0.13, yS, Math.sin(a) * 0.13], 0.0105, 0.0105, 8), steel);
  }
  const yr = 0.24, rr = lerp(0.205, 0.13, yr / yS);
  bag.add(torusY(rr + 0.001, 0.008, 0, yr, 0, 6, 36), steel);
  bag.add(torusY(0.131, 0.008, 0, yS - 0.012, 0, 6, 36), steel);
  return bag;
}

/**
 * Isla de cocina: cajoneras hacia -Z (lado de la cocina), mesada de piedra con cascada a los
 * lados (h 0,9), respaldo acanalado de roble y voladizo de 0,3 m hacia +Z con banquetas instanciadas.
 * style como makeKitchenRun. El origen es el centro de la isla (las banquetas sobresalen hacia +Z).
 */
export function makeKitchenIsland(M, { w = 1.8, d = 0.9, stools = 3, style = 'oak-white' } = {}) {
  w = clamp(num(w, 1.8), 0.9, 4); d = clamp(num(d, 0.9), 0.6, 1.4); stools = clamp(Math.round(num(stools, 3)), 0, 8);
  const st = KSTYLE[style] ? style : 'oak-white';
  return cachedProp(M, keyOf('isla', [w, d, stools, st]), () => {
    const r = rnd(Math.round(w * 31 + d * 17)), g = new THREE.Group();
    g.name = 'islaCocina';
    const K = kitMats(M, st), S = K.S, B = new Batcher(), I = new Inst('isla');
    const CT = 0.9, ct = 0.03, ph = 0.1, zFr = -d / 2 + 0.01, zDr = zFr + 0.019, zBk = d / 2 - 0.3, xa = -w / 2 + ct, xb = w / 2 - ct;
    B.add(boxG(-w / 2, CT - ct, -d / 2, w / 2, CT, d / 2), K.counter);
    for (const s of [-1, 1]) B.add(boxG(s < 0 ? -w / 2 : xb, 0, -d / 2, s < 0 ? xa : w / 2, CT - ct, d / 2, 0.5, 0, true), K.counter);
    B.box(K.plinth, xa, 0, zDr + 0.06, xb, ph, zBk - 0.02);
    B.box(K.carcass, xa, ph, zDr, xb, CT - ct, zBk);
    const n = Math.max(2, Math.round((xb - xa) / 0.6)), mw = (xb - xa) / n, yF0 = ph + 0.004, yF1 = CT - ct - (S.gola ? 0.042 : 0.004);
    if (S.gola) B.box(lacaMat(M, '#141415', 0.5), xa, yF1 + 0.002, zDr - 0.004, xb, CT - ct, zDr + 0.03);
    const grain = S.base === 'roble';
    for (let k = 0; k < n; k++) {
      const x0 = xa + k * mw, x1 = x0 + mw, fr = [0.44, 0.32, 0.24], gp = S.gola ? 0.03 : 0.003;
      let yy = yF0;
      fr.forEach((f, j) => {
        const hh = (yF1 - yF0) * f - (j < 2 ? gp : 0);
        B.add(boxG(x0 + 0.0015, yy, zFr, x1 - 0.0015, yy + hh, zDr, k * 0.37 + j * 0.2, j * 0.5, grain), K.baseFront);
        if (!S.gola) {           // tirador de barra hacia -Z
          const len = Math.min(0.3, mw * 0.55), cx = (x0 + x1) / 2, cy = yy + hh - 0.05;
          B.add(cylX(0.006, len, cx, cy, zFr - 0.026, 12), K.metal);
          for (const s of [-1, 1]) B.add(cylZ(0.0045, 0.026, cx + s * (len / 2 - 0.02), cy, zFr - 0.013, 8), K.metal);
        } else if (j < 2) B.box(lacaMat(M, '#141415', 0.5), x0, yy + hh, zFr + 0.004, x1, yy + hh + gp, zDr + 0.03);
        yy += hh + gp;
      });
    }
    // respaldo acanalado de roble (lado de las banquetas)
    const fl = flutedGeo(xb - xa, CT - ct - 0.004, 0.009, 0.026);
    fl.translate(0, 0.002, zBk);
    B.add(uvXform(fl, 0.3, 0.1), K.oak);
    // decoración: florero con ramas y un libro de cocina
    addVase(I, M, 'jarron', -w * 0.25, CT, -0.05, 1.2, r.pick(CERAMIC_COLS));
    driedStems(B, M, r, -w * 0.25, CT + 0.24, -0.05, 0.45, false);
    bookStack(I, bookMats(M), r, w * 0.22, CT, -0.12, 1, 0.3);
    I.build(g);
    g.add(B.build('isla'));
    // banquetas
    const sp = stools ? Math.min(0.6, (w - 0.2) / stools) : 0, places = [];
    for (let k = 0; k < stools; k++) places.push(mat4((k - (stools - 1) / 2) * sp, 0, d / 2 + 0.03, r.range(-0.3, 0.3)));
    instanceBag(g, stoolBag(M, 0.65), places, 'banquetas');
    return finish(g, { kind: 'kitchenIsland', size: { w, h: CT, d }, counterY: CT, style: st, stools, stoolsZ: d / 2 + 0.03 });
  });
}

// =====================================================================
// DORMITORIO
// =====================================================================
const BED_SIZES = { queen: [1.6, 2.0], double: [1.4, 1.9], single: [0.9, 1.9] };
/** Puntos del borde de una tela drapeada: lado -X (cabeza → pie), pie (−X → +X) y lado +X (pie → cabeza). */
function drapeEdge(dr, n, { left = true, foot = true, right = true } = {}) {
  const pts = [];
  if (left) for (let k = 0; k <= n; k++) pts.push(dr.at(0, k / n));
  if (foot) for (let k = left ? 1 : 0; k <= n; k++) pts.push(dr.at(k / n, 1));
  if (right) for (let k = foot ? 1 : 0; k <= n; k++) pts.push(dr.at(1, 1 - k / n));
  return pts.map((p) => V3(p[0], p[1], p[2]));
}

/**
 * Cama con base, colchón con sábana, acolchado de lino (color) con pliegues y embozo doblado,
 * almohadas y almohadones, y manta de punto al pie (throwColor).
 * size: 'queen' 1,6 × 2,0 | 'double' 1,4 × 1,9 | 'single' 0,9 × 1,9 (colchón). headboard:
 * 'upholstered' (capitoneado en canales, base tapizada) | 'oak' (tablones de roble, bastidor con patas).
 * El cabecero va contra la pared en -Z; el pie de la cama mira a +Z.
 */
export function makeBed(M, { size = 'queen', headboard = 'upholstered', color = '#e9e4da', throwColor = '#7d8b6a', seed = 5 } = {}) {
  const sz = BED_SIZES[size] ? size : 'queen', [mw, ml] = BED_SIZES[sz], up = headboard !== 'oak';
  return cachedProp(M, keyOf('cama', [sz, up, css(color), css(throwColor), seed]), () => {
    const r = rnd(seed), g = new THREE.Group();
    g.name = 'cama';
    const B = new Batcher(), oak = woodMat(M, 'roble'), hbFab = fabricMat(M, 'lino', r.pick(['#b8a68e', '#a99c88', '#c4b49c']));
    const sheet = fabricMat(M, 'algodon', '#f3f1ec'), duvet = fabricMat(M, 'lino', color, { double: true }), throwM = fabricMat(M, 'punto', throwColor, { double: true });
    const hbT = up ? 0.09 : 0.045, fw = mw + (up ? 0.06 : 0.08), fl = ml + (up ? 0.04 : 0.06), hbW = fw + (up ? 0.1 : 0.06);
    const Ltot = hbT + fl, zHB = -Ltot / 2, zH = zHB + hbT, zFt = zH + fl;
    const baseTop = 0.31, MT = baseTop + 0.24, mz0 = zH + (fl - ml) / 2, mz1 = mz0 + ml;
    // ---- base y cabecero
    if (up) {
      B.add(rboxMM(-fw / 2, 0.06, zH, fw / 2, baseTop, zFt, 0.03, 3), hbFab);
      B.box(lacaMat(M, NEGRO, 0.7), -fw / 2 + 0.08, 0, zH + 0.06, fw / 2 - 0.08, 0.06, zFt - 0.08);
      const hbH = 1.12, n = Math.max(4, Math.round(hbW / 0.2)), cw = hbW / n;
      for (let k = 0; k < n; k++) {
        B.add(worldUV(tf(softBox(cw - 0.004, hbH - 0.01, hbT, { r: 0.035, crown: [0.003, 0.004, 0.018], step: 0.16 }), [-hbW / 2 + (k + 0.5) * cw, 0.005 + hbH / 2, zHB + hbT / 2])), hbFab);
      }
    } else {
      for (const s of [-1, 1]) B.add(rboxMM(s * fw / 2 - (s > 0 ? 0.04 : 0), 0.12, zH, s * fw / 2 + (s < 0 ? 0.04 : 0), 0.36, zFt, 0.006), oak);
      B.add(rboxMM(-fw / 2 + 0.04, 0.12, zFt - 0.04, fw / 2 - 0.04, 0.36, zFt, 0.006), oak);
      B.box(oak, -fw / 2 + 0.04, baseTop - 0.03, zH, fw / 2 - 0.04, baseTop - 0.012, zFt - 0.04);
      for (const sx of [-1, 1]) for (const zz of [zH + 0.04, zFt - 0.04]) B.add(uvXform(sqLeg(sx * (fw / 2 - 0.035), zz, 0, 0.12, 0.06, 0.045), 0, 0, true), oak);
      const hbH = 1.0, n = 5, pH = (hbH - 0.1) / n;
      for (let k = 0; k < n; k++) B.add(uvXform(rboxMM(-hbW / 2, 0.1 + k * pH + 0.002, zHB, hbW / 2, 0.1 + (k + 1) * pH - 0.002, zH, 0.004), k * 0.53, k * 0.29), oak);
      for (const s of [-1, 1]) B.add(uvXform(boxG(s * hbW / 2 - (s > 0 ? 0.05 : 0), 0, zHB, s * hbW / 2 + (s < 0 ? 0.05 : 0), 0.1, zH), 0, 0, true), oak);
    }
    // ---- colchón con sábana ajustable
    B.add(worldUV(tf(softBox(mw, 0.24, ml, { r: 0.05, crown: [0.006, 0.01, 0.006], step: 0.12 }), [0, baseTop + 0.12, (mz0 + mz1) / 2])), sheet);
    // ---- acolchado drapeado + ruedo, embozo doblado con su rollo, manta al pie
    const top = MT + 0.025, zD0 = zH + 0.55, x0 = -mw / 2 - 0.005, x1 = mw / 2 + 0.005, nu = Math.round((mw + 0.6) / 0.05);
    const dv = makeDrape({ x0, x1, z0: zD0, z1: mz1 + 0.005, top, R: 0.05, hangX: 0.3, hangZ: 0.26, folds: 0.02, wave: 0.34, puff: 0.008, seed, nu, nv: Math.round((mz1 - zD0 + 0.26) / 0.05) });
    B.add(dv.geo, duvet);
    B.add(sweep(drapeEdge(dv, 24), 0.018, { radial: 6, capStart: true, capEnd: true }), duvet);
    const fb = makeDrape({ x0, x1, z0: zD0, z1: zD0 + 0.3, top: top + 0.026, R: 0.085, hangX: 0.26, hangZ: 0, folds: 0.016, puff: 0.004, seed: seed + 1, nu, nv: 8, bias: 0.55 });
    B.add(fb.geo, duvet);
    const edge = (dr, v, dy, n = nu) => { const p = []; for (let k = 0; k <= n; k++) { const q = dr.at(k / n, v); p.push(V3(q[0], q[1] + dy, q[2])); } return p; };
    B.add(sweep(edge(fb, 0, -0.013), 0.016, { radial: 6, capStart: true, capEnd: true }), duvet);
    B.add(sweep(edge(fb, 1, -0.005), 0.007, { radial: 5, capStart: true, capEnd: true }), duvet);
    const th = makeDrape({ x0: x0 - 0.005, x1: x1 + 0.005, z0: mz1 - 0.62, z1: mz1 - 0.14, top: top + 0.032, R: 0.1, hangX: 0.36, hangZ: 0, folds: 0.028, wave: 0.28, puff: 0.004, seed: seed + 2, nu, nv: 14, bias: 0.5 });
    B.add(th.geo, throwM);
    for (const v of [0, 1]) B.add(sweep(edge(th, v, -0.004), 0.007, { radial: 5, capStart: true, capEnd: true }), throwM);
    // ---- almohadas (algodón) y almohadones decorativos
    const pxs = sz === 'single' ? [0] : [-mw / 4 + 0.02, mw / 4 - 0.02];
    for (const px of pxs) B.add(worldUV(tf(pillowGeo(0.7, 0.5, 0.15, { ears: 0.04, puff: 0.55 }).clone(), [px, MT + 0.11, zH + 0.25], [-1.15, r.range(-0.04, 0.04), r.range(-0.03, 0.03)])), sheet);
    const acc = shuffle([['terciopelo', throwColor], ['lino', PAL.terracota], ['boucle', PAL.crema], ['lino', PAL.arena]], r);
    const dxs = sz === 'single' ? [0] : [-mw / 4 + 0.06, mw / 4 - 0.06];
    dxs.forEach((px, k) => B.add(worldUV(tf(pillowGeo(0.46, 0.46, 0.16).clone(), [px, MT + 0.2, zH + 0.37], [-0.45, (k ? -1 : 1) * 0.12 + r.range(-0.05, 0.05), r.range(-0.04, 0.04)])), fabricMat(M, acc[k][0], acc[k][1])));
    if (sz !== 'single') B.add(worldUV(tf(pillowGeo(0.56, 0.3, 0.14).clone(), [0, MT + 0.14, zH + 0.49], [-0.32, r.range(-0.05, 0.05), 0])), fabricMat(M, acc[2][0], acc[2][1]));
    g.add(B.build('cama'));
    return finish(g, { kind: 'bed', size: { w: hbW, h: up ? 1.12 : 1.0, d: Ltot }, bedSize: sz, mattress: { w: mw, l: ml, top: MT }, headboard: up ? 'upholstered' : 'oak' });
  });
}

/** Mesa de luz de roble (0,5 × 0,4, h 0,52) con cajón (pomo de latón), nicho abierto y, opcional, lámpara (userData.lights). */
export function makeNightstand(M, { lamp = true } = {}) {
  return cachedProp(M, keyOf('mesaDeLuz', [!!lamp]), () => {
    const r = rnd(61), g = new THREE.Group();
    g.name = 'mesaDeLuz';
    const B = new Batcher(), FX = new Batcher({ cast: false }), I = new Inst('mesaDeLuz'), oak = woodMat(M, 'roble'), BM = bookMats(M);
    const W = 0.5, D = 0.4, H = 0.52, legH = 0.14, t = 0.018, yS = legH + 0.17;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.add(uvXform(sqLeg(sx * (W / 2 - 0.04), sz * (D / 2 - 0.04), 0, legH, 0.035, 0.026), 0, 0, true), oak);
    B.add(uvXform(slabRR(W, D, t, 0.004, H - t, { bevel: 0.002 }), 0.2, 0.3), oak);
    B.add(boxG(-W / 2, legH, -D / 2, W / 2, legH + t, D / 2, 0.6, 0.2), oak);
    B.add(boxG(-W / 2, legH + t, -D / 2, -W / 2 + t, H - t, D / 2, 0, 0, true), oak);
    B.add(boxG(W / 2 - t, legH + t, -D / 2, W / 2, H - t, D / 2, 0.4, 0, true), oak);
    B.add(boxG(-W / 2 + t, legH + t, -D / 2, W / 2 - t, H - t, -D / 2 + 0.008, 0.3, 0, true), oak);
    B.add(boxG(-W / 2 + t, yS, -D / 2 + 0.008, W / 2 - t, yS + t, D / 2 - 0.02, 0.8, 0.1), oak);
    B.add(boxG(-W / 2 + t + 0.002, yS + t + 0.003, D / 2 - 0.02, W / 2 - t - 0.002, H - t - 0.003, D / 2, 0.15, 0.45), oak);
    const brass = brassMat(M), ky = (yS + t + H - t) / 2;
    B.add(cylZ(0.006, 0.014, 0, ky, D / 2 + 0.007, 10), brass);
    B.add(sphereG(0.013, 0, ky, D / 2 + 0.019, 14, 10), brass);
    bookStack(I, BM, r, 0.04, legH + t, 0.0, 2, 0.15);
    const lights = [];
    if (lamp) {
      const p = tableLamp(B, FX, M, -0.08, H, -0.04, { color: r.pick(['#c9b8a0', '#b8714d', '#8e9481', '#ece6da']), s: 0.85 });
      lights.push({ type: 'point', pos: p, color: '#ffd9a8', intensity: 12, distance: 4 });
      addVase(I, M, 'cuenco', 0.15, H, 0.07, 0.42, '#2f2d2b');
    }
    I.build(g);
    g.add(B.build('mesaDeLuz'), FX.build('mesaDeLuz-luz'));
    return finish(g, { kind: 'nightstand', size: { w: W, h: H, d: D }, topY: H, lights });
  });
}

/**
 * Placard de roble (carcasa blanca, zócalo negro): doors 'sliding' (2 hojas corredizas en dos
 * rieles, con tirador embutido) | 'hinged' (hojas de ~0,5 m con barras de latón). Frente +Z.
 */
export function makeWardrobe(M, { w = 2.0, h = 2.4, d = 0.6, doors = 'sliding' } = {}) {
  w = clamp(num(w, 2), 0.6, 4.8); h = clamp(num(h, 2.4), 1.2, 3); d = clamp(num(d, 0.6), 0.35, 0.8);
  const sliding = doors !== 'hinged';
  return cachedProp(M, keyOf('placard', [w, h, d, sliding]), () => {
    const g = new THREE.Group();
    g.name = 'placard';
    const B = new Batcher(), oak = woodMat(M, 'roble'), white = lacaMat(M, BLANCO, 0.45), black = lacaMat(M, NEGRO, 0.7), t = 0.019, ph = 0.08;
    const zf = sliding ? d / 2 : d / 2 - 0.02;
    B.box(black, -w / 2 + 0.03, 0, -d / 2 + 0.04, w / 2 - 0.03, ph, zf - 0.06);
    B.box(white, -w / 2, 0, -d / 2, -w / 2 + t, h, zf);
    B.box(white, w / 2 - t, 0, -d / 2, w / 2, h, zf);
    B.box(white, -w / 2 + t, h - t, -d / 2, w / 2 - t, h, zf);
    B.box(white, -w / 2 + t, ph, -d / 2, w / 2 - t, ph + t, zf - (sliding ? 0.08 : 0));
    B.box(white, -w / 2 + t, ph + t, -d / 2, w / 2 - t, h - t, -d / 2 + 0.008);
    const y0 = ph + t + 0.004, y1 = h - t - 0.004;
    if (sliding) {
      const iw = w - 2 * t, dw = iw / 2 + 0.025, alu = baseMat(M, 'aluminumGrey');
      B.box(alu, -w / 2 + t, h - t - 0.035, d / 2 - 0.08, w / 2 - t, h - t, d / 2 - 0.004);
      B.box(alu, -w / 2 + t, ph + t, d / 2 - 0.08, w / 2 - t, ph + t + 0.012, d / 2 - 0.004);
      const leaves = [[-iw / 2, -iw / 2 + dw, d / 2 - 0.074, -1], [iw / 2 - dw, iw / 2, d / 2 - 0.046, 1]];
      leaves.forEach(([a, b, z0, s], k) => {
        B.add(boxG(a, y0 + 0.012, z0, b, y1 - 0.035, z0 + 0.02, k * 0.6, 0.2, true), oak);
        const xp = s < 0 ? a + 0.03 : b - 0.055;
        B.box(black, xp, (y0 + y1) / 2 - 0.22, z0 + 0.0195, xp + 0.025, (y0 + y1) / 2 + 0.22, z0 + 0.0215);
      });
    } else {
      const n = Math.max(2, Math.round(w / 0.5)), gap = 0.004, dw = (w - (n - 1) * gap) / n, brass = brassMat(M);
      for (let k = 0; k < n; k++) {
        const a = -w / 2 + k * (dw + gap), b = a + dw;
        B.add(boxG(a, y0 - t - 0.002, zf, b, h - 0.003, d / 2, k * 0.6, 0.2, true), oak);
        // de a pares: la hoja par lleva el tirador a su derecha y la impar a su izquierda (se encuentran);
        // si la cantidad es impar, la última (sola) lo lleva a la izquierda
        const right = k % 2 === 0 && k < n - 1;
        addBarPull(B, brass, right ? b - 0.035 : a + 0.035, 1.1, d / 2, 0.5, true);
      }
    }
    g.add(B.build('placard'));
    return finish(g, { kind: 'wardrobe', size: { w, h, d: sliding ? d : d + 0.035 }, doors: sliding ? 'sliding' : 'hinged' });
  });
}

/**
 * Escritorio: tapa de roble (h 0,75, prof. 0,6) sobre estructura de acero negro con cajón colgante,
 * notebook, lámpara articulada (userData.lights: spot) y taza. chair: silla tapizada del lado +Z,
 * girada hacia el escritorio.
 */
export function makeDesk(M, { w = 1.2, chair = true } = {}) {
  w = clamp(num(w, 1.2), 0.7, 2.4);
  return cachedProp(M, keyOf('escritorio', [w, !!chair]), () => {
    const r = rnd(Math.round(w * 71)), g = new THREE.Group();
    g.name = 'escritorio';
    const B = new Batcher(), FX = new Batcher({ cast: false }), I = new Inst('escritorio'), oak = woodMat(M, 'roble'), steel = baseMat(M, 'steelBlack');
    const D = 0.6, H = 0.75, t = 0.028, s = 0.03, yT = H - t;
    B.add(uvXform(slabRR(w, D, t, 0.008, yT, { bevel: 0.003 }), 0.4, 0.2), oak);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box(steel, sx * (w / 2 - 0.03) - s / 2, 0, sz * (D / 2 - 0.03) - s / 2, sx * (w / 2 - 0.03) + s / 2, yT, sz * (D / 2 - 0.03) + s / 2);
    for (const sz of [-1, 1]) B.box(steel, -w / 2 + 0.045, yT - 0.04, sz * (D / 2 - 0.03) - 0.01, w / 2 - 0.045, yT, sz * (D / 2 - 0.03) + 0.01);
    for (const sx of [-1, 1]) B.box(steel, sx * (w / 2 - 0.03) - 0.01, yT - 0.04, -D / 2 + 0.045, sx * (w / 2 - 0.03) + 0.01, yT, D / 2 - 0.045);
    // cajón colgante
    const dx1 = w / 2 - 0.06, dx0 = dx1 - Math.min(0.42, w * 0.35);
    B.add(boxG(dx0, yT - 0.11, -D / 2 + 0.06, dx1, yT - 0.04, D / 2 - 0.05, 0.3, 0.6), oak);
    B.add(boxG(dx0, yT - 0.11, D / 2 - 0.05, dx1, yT - 0.04, D / 2 - 0.032, 0.1, 0.7), oak);
    B.box(lacaMat(M, '#2a2420', 0.85), (dx0 + dx1) / 2 - 0.06, yT - 0.06, D / 2 - 0.033, (dx0 + dx1) / 2 + 0.06, yT - 0.048, D / 2 - 0.0305);
    // notebook abierta
    const alu = baseMat(M, 'aluminumGrey'), lx = -0.05, lz = 0.03;
    B.add(rbox(0.31, 0.014, 0.215, 0.005, lx, H + 0.007, lz), alu);
    const scrF = mat4(lx, H + 0.012, lz - 0.1075, 0, -0.32);   // bisagra atrás; la pantalla se reclina hacia -Z
    B.add(rbox(0.31, 0.21, 0.006, 0.004, 0, 0.105, 0).applyMatrix4(scrF), alu);
    const pane = new THREE.PlaneGeometry(0.28, 0.175);
    pane.translate(0, 0.108, 0.0045);
    FX.add(pane.applyMatrix4(scrF), screenMat(M));
    // lámpara de escritorio articulada (negra)
    const lmp = blackMetalMat(M), bx = w / 2 - 0.16, bz = -0.16, j1 = [bx, H + 0.33, bz - 0.04], hd = [bx - 0.12, H + 0.42, bz + 0.16];
    B.add(roundSlab(0.07, 0.016, H, { bevel: 0.004, seg: 28, cx: bx, cz: bz }), lmp);
    B.add(cylBetween([bx, H + 0.016, bz], j1, 0.007, 0.007, 8), lmp);
    B.add(cylBetween(j1, hd, 0.006, 0.006, 8), lmp);
    B.add(sphereG(0.012, j1[0], j1[1], j1[2], 10, 8), lmp);
    // pantalla cónica: eje hacia abajo, inclinada -0,35 rad para alumbrar hacia +Z (el usuario)
    const shade = latheM([[0.014, 0.0], [0.02, -0.01], [0.045, -0.07], [0.052, -0.1], [0.049, -0.1], [0.042, -0.072], [0.017, -0.012]], 24);
    tf(shade, [hd[0], hd[1], hd[2]], [-0.35, 0, 0]);
    B.add(shade, lmp);
    const ax = [0, -Math.cos(0.35), Math.sin(0.35)];
    FX.add(sphereG(0.018, hd[0], hd[1] + ax[1] * 0.06, hd[2] + ax[2] * 0.06, 10, 8), glowMat(M, '#fff0d8', 6));
    addVase(I, M, 'cilindro', 0.28 - w * 0.1, H, 0.12, 0.42, r.pick(CERAMIC_COLS));
    bookStack(I, bookMats(M), r, -w / 2 + 0.2, H, -0.12, 3, 0.2);
    if (chair) diningChairBag(M, leatherMat(M)).into(B, mat4(0, 0, D / 2 + 0.145, PI));   // silla tapizada en cuero coñac
    I.build(g);
    g.add(B.build('escritorio'), FX.build('escritorio-luz'));
    return finish(g, { kind: 'desk', size: { w, h: H, d: D }, topY: H, chair: !!chair, chairZ: chair ? D / 2 + 0.145 : null, lights: [{ type: 'spot', pos: [hd[0], hd[1] + ax[1] * 0.07, hd[2] + ax[2] * 0.07], dir: ax, angle: 0.6, penumbra: 0.5, color: '#fff0d8', intensity: 30, distance: 3 }] });
  });
}

/** Cómoda de roble (prof. 0,46, h 0,8) sobre patas, 3 filas de cajones (2 columnas si w ≥ 0,95) con pomos de latón. */
export function makeDresser(M, { w = 1.2 } = {}) {
  w = clamp(num(w, 1.2), 0.5, 2.4);
  return cachedProp(M, keyOf('comoda', [w]), () => {
    const r = rnd(Math.round(w * 97)), g = new THREE.Group();
    g.name = 'comoda';
    const B = new Batcher(), I = new Inst('comoda'), oak = woodMat(M, 'roble'), brass = brassMat(M);
    const D = 0.46, H = 0.8, legH = 0.14, t = 0.02;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.add(uvXform(sqLeg(sx * (w / 2 - 0.05), sz * (D / 2 - 0.05), 0, legH, 0.04, 0.028), 0, 0, true), oak);
    B.add(uvXform(slabRR(w, D, t, 0.005, H - t, { bevel: 0.003 }), 0.3, 0.1), oak);
    B.add(boxG(-w / 2, legH, -D / 2, w / 2, legH + t, D / 2 - 0.02, 0.5, 0.2), oak);
    B.add(boxG(-w / 2, legH + t, -D / 2, -w / 2 + t, H - t, D / 2 - 0.02, 0, 0, true), oak);
    B.add(boxG(w / 2 - t, legH + t, -D / 2, w / 2, H - t, D / 2 - 0.02, 0.4, 0, true), oak);
    const cols = w >= 0.95 ? 2 : 1, rows = 3, gp = 0.003, fw = (w - (cols - 1) * gp) / cols, fh = (H - t - legH - (rows - 1) * gp) / rows;
    for (let c = 0; c < cols; c++) for (let k = 0; k < rows; k++) {
      const x0 = -w / 2 + c * (fw + gp), y0 = legH + k * (fh + gp);
      B.add(boxG(x0 + 0.0015, y0 + 0.0015, D / 2 - 0.02, x0 + fw - 0.0015, y0 + fh - 0.0015, D / 2, c * 0.43 + k * 0.17, k * 0.31), oak);
      const kx = fw > 0.5 ? [x0 + fw * 0.25, x0 + fw * 0.75] : [x0 + fw / 2];
      for (const xk of kx) { B.add(cylZ(0.006, 0.014, xk, y0 + fh / 2, D / 2 + 0.007, 10), brass); B.add(sphereG(0.013, xk, y0 + fh / 2, D / 2 + 0.019, 14, 10), brass); }
    }
    addVase(I, M, 'botella', -w / 2 + 0.18, H, -0.06, 1.2, r.pick(CERAMIC_COLS));
    driedStems(B, M, r, -w / 2 + 0.18, H + 0.3, -0.06, 0.45, true);
    B.add(uvXform(slabRR(0.3, 0.2, 0.012, 0.03, H, { bevel: 0.003, cx: w / 2 - 0.25, cz: 0.02 }), 0.7, 0.3), woodMat(M, 'nogal'));
    addVase(I, M, 'cuenco', w / 2 - 0.3, H + 0.012, 0.02, 0.5, r.pick(CERAMIC_COLS));
    I.build(g);
    g.add(B.build('comoda'));
    return finish(g, { kind: 'dresser', size: { w, h: H, d: D }, topY: H });
  });
}

// =====================================================================
// BAÑO
// =====================================================================
/** Grifería de pared (latón/negro): escudo, caño horizontal hacia +Z (alcance reach) y palanca arriba. */
function addWallTap(B, mat, x, y, zw, reach = 0.18) {
  B.add(cylZ(0.03, 0.008, x, y, zw + 0.004, 24), mat);
  B.add(cylZ(0.011, reach, x, y, zw + 0.006 + reach / 2, 16), mat);
  B.add(cylY(0.0122, 0.0122, 0.014, x, y - 0.02, zw + reach - 0.006, 14), mat);
  B.add(cylZ(0.026, 0.008, x, y + 0.085, zw + 0.004, 20), mat);
  B.add(cylZ(0.01, 0.05, x, y + 0.085, zw + 0.033, 12), mat);
  B.add(cylBetween([x, y + 0.085, zw + 0.052], [x, y + 0.128, zw + 0.072], 0.0045, 0.0045, 8), mat);
}
/** Bacha de apoyo de cerámica (rectángulo blando w × d × h): pared exterior, borde fino y cuenco interior. */
function vesselGeo(w, d, h) {
  return geoCached(`bacha:${w}:${d}:${h}`, () => {
    const R = (ww, dd, y) => rrRing(ww, dd, Math.min(ww, dd) * 0.3, y, 8);
    return loft([
      { pts: R(w * 0.86, d * 0.84, 0) }, { pts: R(w * 0.93, d * 0.92, 0.015) }, { pts: R(w * 0.99, d * 0.99, h * 0.55) },
      { pts: R(w, d, h - 0.006) }, { pts: R(w - 0.006, d - 0.006, h) }, { pts: R(w - 0.016, d - 0.016, h - 0.004) },
      { pts: R(w - 0.03, d - 0.03, h * 0.6) }, { pts: R(w * 0.8, d * 0.72, h * 0.22) }, { pts: R(w * 0.55, d * 0.45, 0.016) },
    ], { capStart: true, capEnd: true });
  });
}

/**
 * Vanitory flotante de roble (prof. 0,46; mesada de granito negro a 0,78 m) con bacha(s) de apoyo,
 * grifería de pared de latón y, si mirror, espejo(s) de cápsula con LED perimetral (userData.lights:
 * un rect por espejo, mirando a +Z). double = dos bachas (w ≥ 1,1). La pared queda en z = -0,23.
 */
export function makeVanity(M, { w = 0.9, double = false, mirror = true } = {}) {
  w = clamp(num(w, 0.9), 0.5, 2.4);
  const dbl = !!double && w >= 1.1;
  return cachedProp(M, keyOf('vanitory', [w, dbl, !!mirror]), () => {
    const g = new THREE.Group();
    g.name = 'vanitory';
    const B = new Batcher(), FX = new Batcher({ cast: false }), I = new Inst('vanitory'), oak = woodMat(M, 'roble'), brass = brassMat(M);
    const D = 0.46, zw = -D / 2, yC = 0.78, ct = 0.02, y0 = 0.42, y1 = yC - ct;
    B.add(boxG(-w / 2, y0, zw, w / 2, y1, D / 2 - 0.02, 0.2, 0.1), oak);
    const cols = dbl ? 2 : 1, gp = 0.003, fw = (w - (cols - 1) * gp) / cols;
    for (let c = 0; c < cols; c++) {
      const x0 = -w / 2 + c * (fw + gp);
      B.add(boxG(x0 + 0.001, y0 + 0.002, D / 2 - 0.02, x0 + fw - 0.001, y1 - 0.004, D / 2, c * 0.5, 0.3), oak);
      B.box(lacaMat(M, '#2a2420', 0.85), x0 + 0.04, y1 - 0.032, D / 2 - 0.0005, x0 + fw - 0.04, y1 - 0.02, D / 2 + 0.0015);
    }
    B.add(slabRR(w, D, ct, 0.004, y1, { bevel: 0.002 }), stoneMat(M, 'granito'));
    const xs = dbl ? [-w / 4, w / 4] : [0], bw = Math.min(0.46, (w / cols) * 0.78), bd = 0.34, bz = zw + 0.22, lights = [];
    for (const bx of xs) {
      B.add(vesselGeo(bw, bd, 0.13).clone().translate(bx, yC, bz), ceramicMat(M));
      B.add(discY(0.022, yC + 0.0165, bx, bz, 20), baseMat(M, 'chrome'));
      addWallTap(B, brass, bx, yC + 0.25, zw, 0.19);
    }
    // dosificador de jabón de gres
    const sx = dbl ? 0 : w / 2 - 0.09;
    if (w > 0.7 || dbl) {
      addVase(I, M, 'cilindro', sx, yC, bz - 0.06, 0.55, '#2f2d2b');
      B.add(cylY(0.008, 0.008, 0.05, sx, yC + 0.1, bz - 0.06, 10), brass);
      B.add(cylBetween([sx, yC + 0.145, bz - 0.06], [sx, yC + 0.145, bz - 0.015], 0.005, 0.005, 8), brass);
    }
    if (mirror) {
      const mw = dbl ? Math.min(0.55, w / 2 - 0.1) : Math.min(0.6, w - 0.1), mh = dbl ? 0.85 : 0.9, my = 1.5;
      for (const mx of xs) {
        const outer = rrOutline(mw, mh, mw / 2 - 0.001, 0, 12).map(([a, b]) => [a + mx, b + my]);
        FX.add(fanGeo(outer, zw + 0.026), mirrorMat(M));
        const bw2 = mw * 0.27, bh2 = (mh - 0.4 * mw) / 2;     // soporte oculto detrás de la luna (no asoma por las curvas)
        B.add(rboxMM(mx - bw2, my - bh2, zw, mx + bw2, my + bh2, zw + 0.02, 0.01), lacaMat(M, '#2b2b2b', 0.8));
        const halo = rrOutline(mw + 0.012, mh + 0.012, (mw + 0.012) / 2 - 0.001, 0, 12).map(([a, b]) => [a + mx, b + my]);
        const inner = rrOutline(mw - 0.004, mh - 0.004, (mw - 0.004) / 2 - 0.001, 0, 12).map(([a, b]) => [a + mx, b + my]);
        FX.add(bandGeo(halo, inner, zw + 0.012, zw + 0.02), glowMat(M, '#fff1de', 4));
        lights.push({ type: 'rect', pos: [mx, my, zw + 0.03], dir: [0, 0, 1], w: mw, h: mh, color: '#fff1de', intensity: 4 });
      }
    }
    I.build(g);
    g.add(B.build('vanitory'), FX.build('vanitory-espejo'));
    return finish(g, { kind: 'vanity', size: { w, h: mirror ? 1.5 + 0.46 : yC + 0.13, d: D }, counterY: yC, wallZ: zw, basins: xs.length, lights });
  });
}

/** Inodoro suspendido de cerámica con tapa cerrada (asiento a 0,42 m) y placa de descarga de latón en la pared (mochila embutida). La pared queda en z = -0,27. */
export function makeToilet(M) {
  return cachedProp(M, 'inodoro', () => {
    const g = new THREE.Group();
    g.name = 'inodoro';
    const B = new Batcher(), D = 0.54, zw = -D / 2, cer = ceramicMat(M);
    // anillos horizontales en forma de huevo: dorso plano contra la pared, más angosto adelante
    const egg = (w, d, y) => rrRing(w, d, Math.min(w, d) * 0.45, y, 8, 0, zw + d / 2, (p) => { const t = clamp((p.z - zw) / d, 0, 1); p.x *= lerp(1.0, 0.8, t * t); return p; });
    B.add(loft([{ pts: egg(0.2, 0.34, 0.265) }, { pts: egg(0.28, 0.44, 0.285) }, { pts: egg(0.34, 0.51, 0.33) }, { pts: egg(0.36, 0.535, 0.385) }, { pts: egg(0.345, 0.52, 0.398) }], { capStart: true, capEnd: true }), cer);
    const seat = own(M, 'duroplast', () => new THREE.MeshPhysicalMaterial({ color: 0xf4f3ef, roughness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.1 }));
    B.add(loft([{ pts: egg(0.35, 0.515, 0.398) }, { pts: egg(0.352, 0.518, 0.408) }, { pts: egg(0.34, 0.505, 0.413) }], { capStart: true, capEnd: true }), seat);
    B.add(loft([{ pts: egg(0.345, 0.51, 0.413) }, { pts: egg(0.346, 0.512, 0.424) }, { pts: egg(0.32, 0.48, 0.432) }], { capStart: true, capEnd: true }), seat);
    for (const s of [-1, 1]) B.add(cylX(0.009, 0.04, s * 0.09, 0.418, zw + 0.045, 12), baseMat(M, 'chrome'));
    // placa de descarga doble en la pared
    const brass = brassMat(M);
    B.add(rbox(0.25, 0.165, 0.01, 0.004, 0, 1.0, zw + 0.005), brass);
    for (const s of [-1, 1]) B.add(rbox(0.105, 0.135, 0.006, 0.004, s * 0.058, 1.0, zw + 0.012), brass);
    g.add(B.build('inodoro'));
    return finish(g, { kind: 'toilet', size: { w: 0.36, h: 1.083, d: D }, seatHeight: 0.43, wallZ: zw });
  });
}

/**
 * Ducha: plato de resina mineral (3 cm) con rejilla lineal junto a la pared del fondo (-Z),
 * mampara fija de vidrio templado en el lado abierto (+Z, desde -X; hueco de paso hacia +X)
 * con perfiles y brazo estabilizador negros, flor de lluvia cuadrada negro mate, mezclador y teleducha.
 */
export function makeShower(M, { w = 0.9, d = 0.9, screen = true } = {}) {
  w = clamp(num(w, 0.9), 0.7, 2); d = clamp(num(d, 0.9), 0.7, 2);
  return cachedProp(M, keyOf('ducha', [w, d, !!screen]), () => {
    const g = new THREE.Group();
    g.name = 'ducha';
    const B = new Batcher(), FX = new Batcher({ cast: false }), black = blackMetalMat(M), zw = -d / 2, yT = 0.03;
    B.add(slabRR(w, d, yT, 0.008, 0, { bevel: 0.004 }), resinMat(M, '#e9e7e2'));
    // rejilla lineal
    const gm = own(M, 'rejilla', () => { const t = grateTex(); return new THREE.MeshStandardMaterial({ color: t ? 0xffffff : 0x9aa0a4, map: t, metalness: 0.8, roughness: 0.35 }); });
    const zg = zw + 0.07, ss = baseMat(M, 'stainless');
    // tapa de la rejilla a ras (1,5 mm sobre el plato) con su marco de acero
    B.box(gm, -w / 2 + 0.07, yT, zg - 0.025, w / 2 - 0.07, yT + 0.0015, zg + 0.025);
    for (const s of [-1, 1]) B.box(ss, -w / 2 + 0.065, yT, zg + s * 0.0275 - 0.0025, w / 2 - 0.065, yT + 0.0025, zg + s * 0.0275 + 0.0025);
    for (const s of [-1, 1]) B.box(ss, s * (w / 2 - 0.0675) - 0.0025, yT, zg - 0.03, s * (w / 2 - 0.0675) + 0.0025, yT + 0.0025, zg + 0.03);
    // mampara
    if (screen) {
      const pw = clamp(w - 0.5, 0.35, w - 0.05), zs = d / 2 - 0.04, gx0 = -w / 2 + 0.012, gx1 = -w / 2 + pw;
      FX.add(boxG(gx0, yT + 0.012, zs - 0.004, gx1, 2.0, zs + 0.004), baseMat(M, 'glass'));
      B.box(black, -w / 2, yT, zs - 0.012, -w / 2 + 0.015, 2.0, zs + 0.012);
      B.box(black, gx0, yT, zs - 0.012, gx1, yT + 0.022, zs + 0.012);
      B.add(cylBetween([gx1 - 0.05, 1.97, zs], [gx1 - 0.05, 1.97, zw], 0.007, 0.007, 10), black);
      B.add(rbox(0.04, 0.04, 0.03, 0.006, gx1 - 0.05, 1.97, zs), black);
    }
    // flor de lluvia con brazo de pared
    const hz = Math.min(zw + 0.36, 0);
    B.add(sweep([V3(0, 2.18, zw), V3(0, 2.18, hz - 0.03), V3(0, 2.17, hz), V3(0, 2.12, hz)], 0.01, { radial: 12, capEnd: true }), black);
    B.add(cylZ(0.03, 0.01, 0, 2.18, zw + 0.005, 20), black);
    B.add(rbox(0.3, 0.008, 0.3, 0.003, 0, 2.112, hz), black);
    // mezclador termostático y teleducha
    B.add(cylZ(0.075, 0.012, 0, 1.1, zw + 0.006, 32), black);
    B.add(cylBetween([0, 1.1, zw + 0.012], [0, 1.1, zw + 0.05], 0.013, 0.013, 14), black);
    B.add(cylBetween([0, 1.1, zw + 0.045], [0.07, 1.12, zw + 0.06], 0.005, 0.005, 8), black);
    const hx = Math.min(0.24, w / 2 - 0.12);
    B.add(rbox(0.035, 0.05, 0.035, 0.006, hx, 1.22, zw + 0.0175), black);
    B.add(cylBetween([hx, 1.14, zw + 0.045], [hx, 1.33, zw + 0.06], 0.012, 0.014, 12), black);
    B.add(cylBetween([hx, 1.33, zw + 0.06], [hx, 1.36, zw + 0.07], 0.035, 0.035, 20), black);
    B.add(sweep(curvePts([[0.02, 1.06, zw + 0.02], [0.06, 0.6, zw + 0.06], [hx - 0.04, 0.5, zw + 0.07], [hx, 0.8, zw + 0.06], [hx, 1.14, zw + 0.045]], 24), 0.006, { radial: 6, capStart: true }), black);
    g.add(B.build('ducha'), FX.build('ducha-vidrio'));
    return finish(g, { kind: 'shower', size: { w, h: 2.2, d }, trayTop: yT, wallZ: zw, screen: !!screen });
  });
}

/** Bañera exenta ovalada de resina mineral mate (h 0,58, prof. 0,78) con grifería de pie de latón en el extremo +X. */
export function makeBathtub(M, { w = 1.7 } = {}) {
  w = clamp(num(w, 1.7), 1.3, 2.0);
  return cachedProp(M, keyOf('banera', [w]), () => {
    const g = new THREE.Group();
    g.name = 'banera';
    const B = new Batcher(), d = 0.78, H = 0.58, tub = resinMat(M, '#f2f1ed'), brass = brassMat(M);
    const R = (ww, dd, y) => rrRing(ww, dd, Math.min(ww, dd) * 0.48, y, 10);
    B.add(loft([
      { pts: R(w * 0.86, d * 0.78, 0) }, { pts: R(w * 0.9, d * 0.84, 0.035) }, { pts: R(w * 0.97, d * 0.95, 0.3) }, { pts: R(w, d, H - 0.012) },
      { pts: R(w - 0.008, d - 0.008, H) }, { pts: R(w - 0.05, d - 0.05, H) }, { pts: R(w - 0.058, d - 0.058, H - 0.01) },
      { pts: R(w - 0.1, d - 0.11, H - 0.16) }, { pts: R(w - 0.22, d - 0.26, 0.13) }, { pts: R(w - 0.4, d - 0.44, 0.065) },
    ], { capStart: true, capEnd: true }), tub);
    B.add(discY(0.035, 0.067, -w / 2 + 0.38, 0, 20), baseMat(M, 'chrome'));
    // grifería de pie
    const tx = w / 2 + 0.1;
    B.add(roundSlab(0.045, 0.012, 0, { bevel: 0.003, seg: 24, cx: tx }), brass);
    const pts = [V3(tx, 0.01, 0), V3(tx, 0.9, 0)];
    for (let k = 1; k <= 10; k++) { const a = (k / 10) * PI; pts.push(V3(tx - 0.1 + 0.1 * Math.cos(a), 0.9 + 0.1 * Math.sin(a), 0)); }
    pts.push(V3(tx - 0.2, 0.84, 0));
    B.add(sweep(pts, 0.014, { radial: 14 }), brass);
    B.add(cylBetween([tx, 0.72, 0], [tx + 0.05, 0.75, 0], 0.006, 0.005, 8), brass);
    B.add(cylBetween([tx + 0.022, 0.5, 0.02], [tx + 0.022, 0.66, 0.02], 0.012, 0.013, 12), brass);
    B.add(cylBetween([tx + 0.022, 0.66, 0.02], [tx + 0.022, 0.685, 0.024], 0.03, 0.03, 16), brass);
    const inner = new THREE.Group();
    inner.add(B.build('banera'));
    inner.position.x = -0.065;
    g.add(inner);
    return finish(g, { kind: 'bathtub', size: { w: w + 0.13, h: H, d }, tubCenterX: -0.065, rimY: H });
  });
}

// =====================================================================
// ARQUITECTURA LIVIANA (escalera, baranda, puerta interior)
// =====================================================================
/** Referencias no serializables en userData (no enumerables: clone()/toJSON() las ignoran). */
function hidden(obj, key, value) {
  Object.defineProperty(obj, key, { value, enumerable: false, writable: true, configurable: true });
  return value;
}

/**
 * Escalera recta que SUBE HACIA -Z: el primer escalón (nariz) en z = 0 y la llegada arriba en
 * z = -run a la altura rise. ORIGEN = centro del arranque, en el piso. steps = cantidad de
 * contrahuellas (huella = run / (steps - 1)). style: 'floating-oak' (peldaños volados de roble de
 * 7 cm anclados a una zanca de chapa negra del lado 'side') | 'concrete' (losa escalonada de
 * hormigón alisado). side: lado del muro mirando hacia arriba de la escalera ('right' = +X).
 * railing: 'glass' (vidrio templado con pasamanos de roble) | 'steel' (barrotes negros) | 'none',
 * siempre del lado libre.
 */
export function makeStair(M, { width = 1.0, rise = 3.0, run = 4.2, steps = 17, style = 'floating-oak', railing = 'glass', side = 'right' } = {}) {
  width = clamp(num(width, 1), 0.6, 2.4); rise = clamp(num(rise, 3), 0.4, 6); run = clamp(num(run, 4.2), 0.3, 10); steps = clamp(Math.round(num(steps, 17)), 2, 32);
  const S = side === 'left' ? -1 : 1, conc = style === 'concrete', rail = ['glass', 'steel'].includes(railing) ? railing : 'none';
  return cachedProp(M, keyOf('escalera', [width, rise, run, steps, conc, rail, S]), () => {
    const g = new THREE.Group();
    g.name = 'escalera';
    const B = new Batcher(), FX = new Batcher({ cast: false }), oak = woodMat(M, 'roble'), black = blackMetalMat(M);
    const hR = rise / steps, gd = run / (steps - 1), kk = hR / gd, xW = (S * width) / 2, xF = -xW;
    const yN = (z) => hR - z * kk;                                    // línea de narices (z ≤ 0)
    if (!conc) {
      const tt = Math.min(0.07, hR * 0.45);
      for (let k = 1; k < steps; k++) {
        B.add(uvXform(rboxMM(-width / 2, k * hR - tt, -k * gd - 0.03, width / 2, k * hR, -(k - 1) * gd, 0.004), k * 0.37, k * 0.19), oak);
      }
      // zanca de chapa negra contra el muro
      const zA = 0.03, zC = Math.min(-0.01, (hR + 0.02 - 0.3) / kk), xs0 = xW + S * 0.001, xs1 = xW + S * 0.013;
      B.add(prism([[zA, 0], [zA, yN(zA) + 0.02], [-run, rise + 0.02], [-run, rise - 0.28], [zC, 0]], 'x', Math.min(xs0, xs1), Math.max(xs0, xs1)), black);
    } else {
      const cm = baseMat(M, 'concreteSmooth');
      for (let k = 1; k < steps; k++) {
        const zf = -(k - 1) * gd, zb = -k * gd, ys = (z) => Math.max(0, yN(z) - hR - 0.18);
        B.add(prism([[zf, ys(zf)], [zf, k * hR], [zb, k * hR], [zb, ys(zb)]], 'x', -width / 2, width / 2), cm);
      }
    }
    // baranda del lado libre
    if (rail === 'glass') {
      const xg = xF - S * 0.025, n = Math.max(1, Math.ceil(run / 1.2)), seg = run / n;
      for (let i = 0; i < n; i++) {
        const za = -i * seg - (i ? 0.006 : -0.02), zb = -(i + 1) * seg + (i < n - 1 ? 0.006 : 0);
        FX.add(prism([[za, Math.max(0.02, yN(za) - 0.12)], [za, yN(za) + 0.88], [zb, yN(zb) + 0.88], [zb, yN(zb) - 0.12]], 'x', xg - 0.006, xg + 0.006), baseMat(M, 'glass'));
      }
      for (let k = 1; k < steps; k += 2) {           // pernos separadores de latón
        const z = -(k - 0.5) * gd;
        B.add(cylX(0.012, 0.03, xF - S * 0.012, k * hR - 0.035, z, 12), brassMat(M));
      }
      B.add(cylBetween([xg, yN(0.02) + 0.9, 0.02], [xg, yN(-run) + 0.9, -run], 0.022, 0.022, 14), oak);
    } else if (rail === 'steel') {
      for (let k = 1; k < steps; k++) {
        const per = gd > 0.22 ? 2 : 1;
        for (let j = 0; j < per; j++) {
          const z = -(k - 1) * gd - (j + 0.5) * (gd / per), x = xF + S * 0.03;
          B.add(cylBetween([x, k * hR, z], [x, yN(z) + 0.9, z], 0.007, 0.007, 8), black);
        }
      }
      const x = xF + S * 0.03;
      B.add(tf(rbox(0.012, 0.05, Math.hypot(run + 0.1, (run + 0.1) * kk), 0.003), [x, (yN(0.05) + yN(-run - 0.05)) / 2 + 0.9, -run / 2], [Math.atan(kk), 0, 0]), black);
    }
    g.add(B.build('escalera'), FX.build('escalera-vidrio'));
    return finish(g, { kind: 'stair', rise, run, width, steps, riser: +hR.toFixed(4), tread: +gd.toFixed(4), side: S > 0 ? 'right' : 'left', style: conc ? 'concrete' : 'floating-oak', size: { w: width + 0.06, h: rise + (rail !== 'none' ? 0.92 : 0), d: run + 0.05 }, origin: 'start' });
  });
}

/** Baranda recta a lo largo de X (origen en el piso, centro del largo): 'glass' (zócalo de aluminio negro, vidrio y pasamanos de roble) | 'steel' (postes, pasamanos y barrotes negros). */
export function makeRailing(M, { length = 3, h = 1.0, style = 'glass' } = {}) {
  const L = clamp(num(length, 3), 0.3, 12);
  h = clamp(num(h, 1), 0.6, 1.4);
  const glass = style !== 'steel';
  return cachedProp(M, keyOf('baranda', [L, h, glass]), () => {
    const g = new THREE.Group();
    g.name = 'baranda';
    const B = new Batcher(), FX = new Batcher({ cast: false }), black = blackMetalMat(M);
    if (glass) {
      B.add(rboxMM(-L / 2, 0, -0.03, L / 2, 0.1, 0.03, 0.004), black);
      const n = Math.max(1, Math.ceil(L / 1.2)), pw = (L - (n - 1) * 0.01) / n;
      for (let i = 0; i < n; i++) { const x0 = -L / 2 + i * (pw + 0.01); FX.add(boxG(x0, 0.06, -0.006, x0 + pw, h - 0.035, 0.006), baseMat(M, 'glass')); }
      B.add(cylX(0.022, L, 0, h - 0.018, 0, 16), woodMat(M, 'roble'));
    } else {
      const n = Math.max(1, Math.ceil(L / 1.2));
      for (let i = 0; i <= n; i++) { const x = -L / 2 + 0.02 + (i * (L - 0.04)) / n; B.box(black, x - 0.02, 0, -0.02, x + 0.02, h - 0.012, 0.02); }
      B.add(rbox(L, 0.012, 0.05, 0.003, 0, h - 0.006, 0), black);
      B.box(black, -L / 2, 0.07, -0.006, L / 2, 0.1, 0.006);
      const nb = Math.max(1, Math.floor((L - 0.04) / 0.11));
      for (let i = 1; i < nb; i++) { const x = -L / 2 + 0.02 + (i * (L - 0.04)) / nb; B.box(black, x - 0.006, 0.1, -0.01, x + 0.006, h - 0.012, 0.01); }
    }
    g.add(B.build('baranda'), FX.build('baranda-vidrio'));
    return finish(g, { kind: 'railing', size: { w: L, h, d: glass ? 0.06 : 0.05 }, style: glass ? 'glass' : 'steel' });
  });
}

/**
 * Puerta interior placa con marco y contramarcos (style 'oak' | 'white'), picaporte negro mate.
 * ORIGEN = centro inferior del vano, en el plano medio del muro (espesor 0,15 m, de z = -0,075 a +0,075).
 * w × h = luz libre del marco. Bisagras en -X; abre hacia +Z un ángulo open·(π/2).
 * La hoja es el hijo 'hoja' (pivote en la bisagra): userData.setOpen(t) la reposiciona (t ∈ [0, 1]).
 */
export function makeInteriorDoor(M, { w = 0.8, h = 2.05, open = 0.5, style = 'oak' } = {}) {
  w = clamp(num(w, 0.8), 0.5, 1.4); h = clamp(num(h, 2.05), 1.8, 2.7); open = clamp(num(open, 0.5), 0, 1);
  const g = new THREE.Group();
  g.name = 'puertaInterior';
  const white = style === 'white', fm = white ? lacaMat(M, BLANCO, 0.4) : woodMat(M, 'roble'), black = blackMetalMat(M);
  const B = new Batcher(), LB = new Batcher(), jd = 0.15, jt = 0.03, cw = 0.065, ctk = 0.012, zl = 0.048, tl = 0.04;
  // marco (jambas + dintel), topes y contramarcos en ambas caras
  B.add(boxG(-w / 2 - jt, 0, -jd / 2, -w / 2, h, jd / 2, 0, 0, true), fm);
  B.add(boxG(w / 2, 0, -jd / 2, w / 2 + jt, h, jd / 2, 0.2, 0, true), fm);
  B.add(boxG(-w / 2 - jt, h, -jd / 2, w / 2 + jt, h + jt, jd / 2, 0.4, 0), fm);
  B.add(boxG(-w / 2, 0, -0.006, -w / 2 + 0.012, h, zl - tl), fm);
  B.add(boxG(w / 2 - 0.012, 0, -0.006, w / 2, h, zl - tl), fm);
  B.add(boxG(-w / 2, h - 0.012, -0.006, w / 2, h, zl - tl), fm);
  for (const s of [-1, 1]) {
    const z0 = s > 0 ? jd / 2 : -jd / 2 - ctk, z1 = z0 + ctk;
    B.add(boxG(-w / 2 - jt - cw, 0, z0, -w / 2 - jt + 0.004, h + jt + cw, z1, 0, 0, true), fm);
    B.add(boxG(w / 2 + jt - 0.004, 0, z0, w / 2 + jt + cw, h + jt + cw, z1, 0.3, 0, true), fm);
    B.add(boxG(-w / 2 - jt - cw, h + jt - 0.004, z0, w / 2 + jt + cw, h + jt + cw, z1, 0.6, 0), fm);
  }
  for (const y of [0.22, 1.0, h - 0.26]) B.add(cylY(0.007, 0.007, 0.1, -w / 2 + 0.002, y - 0.05, zl + 0.004, 10), black);
  // hoja con picaporte en ambas caras (coordenadas del pivote: x ∈ [0, lw], z ∈ [-tl, 0])
  const lw = w - 0.006, pivot = new THREE.Group();
  pivot.name = 'hoja';
  pivot.position.set(-w / 2 + 0.002, 0, zl);
  pivot.rotation.y = -open * HPI;
  LB.add(boxG(0, 0.008, -tl, lw, h - 0.003, 0, 0.1, 0.3, !white), fm);
  for (const [zf, sg] of [[0, 1], [-tl, -1]]) {
    const hx = lw - 0.065, hy = 1.0;
    LB.add(cylZ(0.026, 0.008, hx, hy, zf + sg * 0.004, 24), black);
    LB.add(cylZ(0.009, 0.05, hx, hy, zf + sg * 0.028, 12), black);
    LB.add(cylBetween([hx, hy, zf + sg * 0.05], [hx - 0.13, hy, zf + sg * 0.056], 0.0085, 0.0085, 12), black);
  }
  pivot.add(LB.build('hoja'));
  g.add(B.build('marco'), pivot);
  const ud = finish(g, { kind: 'door', size: { w: w + 2 * (jt + cw), h: h + jt + cw, d: jd + 2 * ctk }, opening: { w, h }, roughOpening: { w: +(w + 2 * jt + 0.02).toFixed(3), h: +(h + jt + 0.01).toFixed(3) }, wallThickness: jd, leafName: 'hoja', hinge: [-w / 2 + 0.002, 0, zl], openAngle: +(open * HPI).toFixed(4), style: white ? 'white' : 'oak' }).userData;
  hidden(ud, 'leaf', pivot);
  hidden(ud, 'setOpen', (t) => { const a = clamp(num(t, 0), 0, 1) * HPI; pivot.rotation.y = -a; ud.openAngle = +a.toFixed(4); });
  return g;
}

// =====================================================================
// PLANTAS EN MACETA DE CERÁMICA
// =====================================================================
const POT_COLS = { olivo: ['#2f2d2b', '#c9b8a0', '#ece6da'], ficus: ['#b8714d', '#ece6da', '#a99c88'], strelitzia: ['#ece6da', '#2f2d2b', '#8e9481'], pothos: ['#8e9481', '#c9b8a0', '#b8714d'] };
/** Perfil de maceta moderna (cilindro, cono o cuenco) con borde y fondo; devuelve { geo, rIn } (radio interior arriba). */
function potGeo(shape, pr, ph) {
  const t = 0.014;
  let prof;
  if (shape === 'cono') prof = [[0, 0.004], [pr * 0.72 - 0.01, 0], [pr * 0.72, 0.012], [pr, ph - 0.008], [pr - 0.004, ph], [pr - t, ph], [pr - t - 0.012, ph - 0.07]];
  else if (shape === 'cuenco') prof = [[0, 0.004], [pr * 0.6, 0], [pr * 0.86, 0.04], [pr, ph * 0.45], [pr * 0.98, ph - 0.012], [pr * 0.95, ph], [pr * 0.95 - t, ph], [pr * 0.95 - t - 0.006, ph - 0.07]];
  else prof = [[0, 0.004], [pr - 0.012, 0], [pr - 0.002, 0.012], [pr, 0.03], [pr, ph - 0.008], [pr - 0.004, ph], [pr - t, ph], [pr - t - 0.002, ph - 0.07]];
  return { geo: latheM(prof, 40), rIn: prof[prof.length - 2][0] - 0.004 };
}
const stemMat = (M) => own(M, 'tallo', () => new THREE.MeshStandardMaterial({ color: 0x5d7c3c, roughness: 0.6 }));
const leafTint = (r, k = 0.12) => { const l = 1 - r() * k; return cssRGB(255 * l * (1 - r() * 0.05), 255 * l, 255 * l * (1 - r() * 0.08)); };

/**
 * Planta en maceta de gres esmaltado mate. type: 'olivo' (olivo en maceta) | 'ficus' (Ficus lyrata)
 * | 'strelitzia' (ave del paraíso, hojas con desgarros) | 'pothos' (en tutor de musgo, con guías
 * colgantes). h = altura total aproximada (maceta + planta). Hojas instanciadas con color por instancia.
 */
export function makePlantModern(M, { type = 'olivo', h = 1.4, seed = 6 } = {}) {
  const T = LEAF_GEO[type] ? type : 'olivo';
  h = clamp(num(h, 1.4), 0.3, 3);
  return cachedProp(M, keyOf('planta', [T, h, seed]), () => {
    const r = rnd(seed), g = new THREE.Group();
    g.name = 'planta:' + T;
    const B = new Batcher(), I = new Inst('hojas'), lg = leafGeo(T), lm = leafMat(M, T);
    const ph = clamp(h * (T === 'pothos' ? 0.3 : 0.27), 0.16, 0.5), pr = clamp(h * (T === 'olivo' ? 0.17 : T === 'strelitzia' ? 0.18 : 0.15), 0.1, 0.34);
    const pot = potGeo(T === 'ficus' ? 'cono' : T === 'strelitzia' ? 'cuenco' : 'cilindro', pr, ph);
    B.add(pot.geo, stonewareMat(M, r.pick(POT_COLS[T])));
    const ys = ph - 0.035;
    B.add(discY(pot.rIn, ys, 0, 0, 40), soilMat(M));
    const H = h - ph, leaf = (p, dir, up, L) => I.add(lg, lm, orient(p, dir, up, L, L, L), leafTint(r));
    let crownR = pr;
    if (T === 'olivo') {
      // dos troncos trenzados → 6 ramas principales que se bifurcan → ramitas con hojas en espiral
      const bark = barkMat(M, '#ffffff'), topY = ys + H * 0.4, limbs = [], sc = clamp(H / 1.0, 0.7, 1.4);
      for (const s of [0, PI]) {
        const pts = [];
        for (let k = 0; k <= 10; k++) { const t = k / 10, a = s + t * 3.2; pts.push(V3(Math.cos(a) * 0.022 * (1 - t * 0.5), ys - 0.02 + t * (topY - ys + 0.02), Math.sin(a) * 0.022 * (1 - t * 0.5))); }
        B.add(sweep(pts, (t) => lerp(0.02, 0.013, t), { radial: 7, tile: 0.06 }), bark);
      }
      const limb = (p0, dir, L, r0, depth) => {
        const p2 = p0.clone().addScaledVector(dir, L), p1 = p0.clone().addScaledVector(dir, L * 0.5).add(V3(r.range(-0.03, 0.03), 0.025, r.range(-0.03, 0.03)));
        const bp = curvePts([p0, p1, p2], 8);
        B.add(sweep(bp, (t) => lerp(r0, r0 * 0.4, t), { radial: 5, tile: 0.06 }), bark);
        limbs.push({ bp, dir });
        crownR = Math.max(crownR, Math.hypot(p2.x, p2.z) + 0.16 * sc);
        if (depth > 0) for (const sg of [-1, 1]) {
          const d2 = dir.clone().applyAxisAngle(UP, sg * r.range(0.4, 0.8)).add(V3(0, r.range(0.05, 0.3), 0)).normalize();
          limb(bp[4], d2, L * r.range(0.5, 0.7), r0 * 0.5, depth - 1);
        }
      };
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU + r.range(-0.3, 0.3), el = r.range(0.5, 0.95);
        limb(V3(0, topY - 0.02, 0), V3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)), H * r.range(0.34, 0.45), 0.012, 1);
      }
      const leafL = 0.062 * sc, q = new THREE.Quaternion();
      for (const { bp, dir } of limbs) {
        for (let tw = 0; tw < 5; tw++) {
          const base = bp[Math.min(bp.length - 1, 3 + Math.floor(r() * (bp.length - 3)))];
          const td = dir.clone().add(V3(r.range(-0.8, 0.8), r.range(-0.15, 0.6), r.range(-0.8, 0.8))).normalize();
          const tl = r.range(0.1, 0.2) * sc, end = base.clone().addScaledVector(td, tl).add(V3(0, -0.02 * r(), 0));
          B.add(cylBetween(base, end, 0.0022, 0.0012, 4), bark);
          const nl = r.int(6, 10), side0 = V3().crossVectors(td, Math.abs(td.y) > 0.95 ? V3(1, 0, 0) : UP).normalize();
          for (let k = 0; k < nl; k++) {
            const t = (k + 1) / (nl + 1), p = base.clone().lerp(end, t);
            q.setFromAxisAngle(td, k * 2.4 + r.range(-0.4, 0.4));
            const side = side0.clone().applyQuaternion(q);
            const ld = td.clone().multiplyScalar(0.6).addScaledVector(side, 0.8).add(V3(0, r.range(-0.2, 0.25), 0)).normalize();
            const up = UP.clone().lerp(side, 0.35).normalize();
            leaf(p, ld, up, leafL * r.range(0.75, 1.15));
          }
          leaf(end, td, UP, leafL * 0.9);
        }
      }
    } else if (T === 'ficus') {
      const trunk = curvePts([[0, ys - 0.02, 0], [0.02, ys + H * 0.35, 0.01], [-0.012, ys + H * 0.7, 0.02], [0.008, ys + H * 0.96, 0]], 14);
      B.add(sweep(trunk, (t) => lerp(0.02, 0.008, t), { radial: 7, tile: 0.06 }), barkMat(M, '#b9ab98'));
      const curve = new THREE.CatmullRomCurve3(trunk), n = Math.round(26 + H * 12), sc = clamp(H / 1.1, 0.6, 1.4);
      for (let i = 0; i < n; i++) {
        const t = 0.32 + 0.68 * Math.pow(i / (n - 1), 0.85), a = i * 2.39996, p = curve.getPoint(t);
        // hojas grandes, más horizontales abajo y más erguidas en la punta, con leve giro y caída
        const L = (0.2 + 0.12 * Math.sin(PI * t) + r.range(-0.04, 0.04)) * sc;
        const dir = V3(Math.cos(a), 0.1 + t * 0.7 + r.range(-0.25, 0.2), Math.sin(a)).normalize();
        const base = p.clone().add(V3(Math.cos(a) * 0.04, r.range(-0.01, 0.02), Math.sin(a) * 0.04));
        B.add(cylBetween(p, base, 0.004, 0.003, 4), stemMat(M));
        const up = UP.clone().add(V3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(r.range(-0.45, 0.45))).normalize();
        leaf(base, dir, up, L);
        crownR = Math.max(crownR, Math.hypot(base.x + dir.x * L, base.z + dir.z * L) + 0.05);
      }
    } else if (T === 'strelitzia') {
      const n = r.int(12, 16), stem = stemMat(M);
      for (let i = 0; i < n; i++) {
        const a = i * 2.39996 + r.range(-0.2, 0.2), rr = r.range(0, pr * 0.35), lean = r.range(0.05, 0.45);
        const Lp = H * r.range(0.38, 0.66), Lb = H * r.range(0.36, 0.5);
        const p0 = V3(Math.cos(a) * rr, ys - 0.03, Math.sin(a) * rr), d = V3(Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean));
        const p2 = p0.clone().addScaledVector(d, Lp), p1 = p0.clone().addScaledVector(d, Lp * 0.5).add(V3(0, 0, 0));
        B.add(sweep([p0, p1, p2], (t) => lerp(0.009, 0.005, t), { radial: 6 }), stem);
        const bd = d.clone().add(V3(Math.cos(a) * 0.35, 0.1, Math.sin(a) * 0.35)).normalize();
        const up = V3(-Math.sin(a + r.range(-0.6, 0.6)), 0.25, Math.cos(a + r.range(-0.6, 0.6))).normalize();
        leaf(p2, bd, up, Lb);
        crownR = Math.max(crownR, Math.hypot(p2.x + bd.x * Lb, p2.z + bd.z * Lb) + 0.08);
      }
    } else {
      const poleH = H * 0.88, coir = fabricMat(M, 'lana', '#8a6a48'), stem = stemMat(M), sc = clamp(h / 1.2, 0.6, 1.4);
      B.add(cylY(0.028, 0.026, poleH + 0.05, 0, ys - 0.05, 0, 12), coir);
      const vine = [];
      for (let k = 0; k <= 60; k++) { const t = k / 60, th = t * 6.5 * PI; vine.push(V3(Math.cos(th) * 0.037, ys + t * poleH, Math.sin(th) * 0.037)); }
      B.add(sweep(vine, 0.0035, { radial: 4 }), stem);
      for (let k = 2; k < 60; k += 1) {
        if (r() < 0.2) continue;               // algunos nudos sin hoja: rompe la regularidad
        const p = vine[k].clone().add(V3(r.range(-0.01, 0.01), r.range(-0.012, 0.012), r.range(-0.01, 0.01)));
        const out = V3(p.x, 0, p.z).normalize(), sg = k % 2 ? 1 : -1;
        const dir = out.clone().add(V3(-out.z * sg * r.range(0.2, 0.8), r.range(-0.1, 0.55), out.x * sg * r.range(0.2, 0.8))).normalize();
        leaf(p, dir, out.clone().add(V3(r.range(-0.3, 0.3), r.range(0.3, 0.8), r.range(-0.3, 0.3))).normalize(), r.range(0.07, 0.115) * sc);
      }
      for (let v = 0; v < 3; v++) {            // guías colgantes por el borde de la maceta
        const a = v * 2.1 + r.range(-0.3, 0.3), c = Math.cos(a), s = Math.sin(a), R0 = pot.rIn;
        const pts = curvePts([[c * R0 * 0.6, ys, s * R0 * 0.6], [c * (pr + 0.02), ph + 0.03, s * (pr + 0.02)], [c * (pr + 0.06), ph * 0.6, s * (pr + 0.06)], [c * (pr + 0.05 + r() * 0.05), ph * r.range(0.05, 0.3), s * (pr + 0.08)]], 20);
        B.add(sweep(pts, 0.003, { radial: 4 }), stem);
        for (let k = 2; k < pts.length; k += 2) {
          const out = V3(c, -0.2, s).normalize(), sg = k % 4 ? 1 : -1;
          leaf(pts[k], V3(c - s * sg * 0.7, -0.5, s + c * sg * 0.7).normalize(), out, r.range(0.06, 0.09) * sc);
        }
      }
      crownR = Math.max(crownR, pr + 0.14);
    }
    I.build(g);
    g.add(B.build('planta'));
    return finish(g, { kind: 'plant', type: T, size: { w: +(2 * crownR).toFixed(3), h, d: +(2 * crownR).toFixed(3) }, potRadius: pr, potHeight: ph });
  });
}
