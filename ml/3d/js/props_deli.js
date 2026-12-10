// =====================================================================
// props_deli.js — fábricas 3D de la FIAMBRERÍA (mostrador de fiambres)
// para el render del kiosco / distribuidora de bebidas (Córdoba, AR).
// Three.js r170, sin build (import map a three@0.170.0).
//
// Exporta (todas devuelven un THREE.Group):
//   makeDeliCase          vitrina refrigerada de vidrio curvo, llena de fiambres y quesos
//   makeSlicer            cortadora de fiambre a gravedad (cuchilla y carro animables)
//   makeDeliScale         balanza electrónica con impresora de etiquetas y display doble
//   makeDeliBackCounter   mesada de acero inoxidable del fiambrero (cortadora, balanza, etc.)
//   makeHangingCuredMeats barral con salames, chorizos secos, bondiolas y jamones crudos
//   makeDeliPriceBoard    cartel de precios de pared (negro mate con marco de madera)
//   makeDeliCounterSet    conjunto: vitrina(s) + pasillo del empleado + mesada trasera
//
// CONVENCIONES (iguales a props_store.js):
//  · Metros, Y arriba. Origen en el PISO, en el centro de la huella (lo que va
//    apoyado sobre una mesada o colgado: origen en su propia base).
//  · FRENTE = lado del CLIENTE = +Z con rotation.y = 0; el LARGO va sobre X.
//    El empleado trabaja del lado −Z. En la mesada trasera el frente (+Z) es el
//    lado por donde se para el empleado (la mesada va contra la pared, en −Z).
//  · UV en metros en las piezas que usan materiales de M. Fiambres y quesos usan
//    un ATLAS procedural propio (canvas 2048² de color + 1024² con relieve en R y
//    rugosidad en G), cacheado por M en un WeakMap: todos los productos de una
//    fábrica salen en UNA sola llamada de dibujo.
//  · Repetidos (fetas, aceitunas) => InstancedMesh; lo estático => Batcher por material.
//  · No se agregan luces: pistas en group.userData.lights = [{ type: 'point'|'rect'|'spot',
//    pos: [x,y,z] (local), color: '#hex', intensity, distance, w, h (rect),
//    target: [x,y,z] (spot / rect: hacia dónde apunta; para rect usar lookAt) }].
//  · Vidrio y acrílico sin sombra. Sin marcas ni logos reales.
// =====================================================================
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { worldUV, boxMinMax, Batcher, rng } from './geom.js';

// =====================================================================
// 0. UTILIDADES
// =====================================================================
const PI = Math.PI;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const frac = (x) => x - Math.floor(x);
const spow = (c, e) => Math.sign(c) * Math.pow(Math.abs(c), e);   // potencia con signo (superelipses)

/** rng() determinístico con atajos. */
function rnd(seed) {
  const r = rng(seed);
  r.range = (a, b) => a + (b - a) * r();
  r.int = (a, b) => a + Math.floor(r() * (b - a + 1));
  r.pick = (arr) => arr[Math.floor(r() * arr.length) % arr.length];
  r.chance = (p) => r() < p;
  return r;
}

// ---------------------------------------------------------------------
// M con respaldo: si falta una clave se usa un material genérico (aviso
// único) para que un nombre faltante no rompa toda la escena.
// ---------------------------------------------------------------------
const FALLBACK = {
  stainless: [0xc4c8cc, 0.3, 1.0], chrome: [0xf2f2f2, 0.06, 1.0], aluminumGrey: [0xb4b8bc, 0.35, 0.9],
  steelBlack: [0x1c1c1e, 0.5, 0.6], steelGrey: [0x70757a, 0.45, 0.8], chapaNegra: [0x151517, 0.4, 0.55],
  plasticBlack: [0x161616, 0.45, 0], plasticWhite: [0xf0f0ee, 0.42, 0], rubberBlack: [0x121212, 0.92, 0],
  blackPaint: [0x161616, 0.55, 0.1], woodSlats: [0xa57b4f, 0.72, 0], woodDark: [0x3e2617, 0.6, 0], woodRustic: [0x8a5a32, 0.78, 0],
};
const _fallback = new Map();
function fallbackMat(key) {
  let m = _fallback.get(key);
  if (m) return m;
  const s = FALLBACK[key];
  m = new THREE.MeshStandardMaterial({ color: s[0], roughness: s[1], metalness: s[2] });
  m.name = 'respaldo:' + key;
  console.warn(`[props_deli] Falta M.${key}: uso un material de respaldo.`);
  _fallback.set(key, m);
  return m;
}
const _safe = new WeakMap();
const _proxies = new WeakSet();
function safeM(M) {
  if (M && _proxies.has(M)) return M;
  const src = M && typeof M === 'object' ? M : {};
  let p = _safe.get(src);
  if (p) return p;
  p = new Proxy(src, {
    get(t, k) {
      const v = Reflect.get(t, k);
      if (v !== undefined && v !== null) return typeof v === 'function' ? v.bind(t) : v;
      if (typeof k === 'string' && Object.prototype.hasOwnProperty.call(FALLBACK, k)) return fallbackMat(k);
      return v;
    },
  });
  _safe.set(src, p);
  _proxies.add(p);
  return p;
}

// ---------------------------------------------------------------------
// Cachés: materiales y texturas POR M (WeakMap: si se recrea M se recrean),
// geometrías compartidas a nivel de módulo (no dependen del renderer).
// ---------------------------------------------------------------------
const _perM = new WeakMap();
function once(M, key, make) {
  let s = _perM.get(M);
  if (!s) { s = new Map(); _perM.set(M, s); }
  let v = s.get(key);
  if (v === undefined) { v = make(); s.set(key, v); }
  return v;
}
const _geo = new Map();
function cachedGeo(key, make) {
  let g = _geo.get(key);
  if (!g) { g = make(); _geo.set(key, g); }
  return g;
}

// ---------------------------------------------------------------------
// Canvas -> textura (M.textCanvasTexture la registra para M.dispose())
// ---------------------------------------------------------------------
function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(w));
  c.height = Math.max(2, Math.round(h));
  return c;
}
function canvasTex(M, w, h, draw, { srgb = true } = {}) {
  let tex;
  if (typeof M.textCanvasTexture === 'function') tex = M.textCanvasTexture(draw, w, h);
  else {
    const c = newCanvas(w, h);
    draw(c.getContext('2d'), c.width, c.height);
    tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 8;
  }
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
const F_SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const F_COND = '"Arial Narrow", "Roboto Condensed", "Helvetica Neue", Arial, sans-serif';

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

// ---------------------------------------------------------------------
// Ruido de valor periódico (fbm) precalculado en tablas 256² y muestreado
// en forma bilineal: barato para pintar texturas por píxel. Hay UNA tabla por
// escala (base, octavas); la semilla sólo desplaza el muestreo, así la caché
// queda acotada aunque cada pieza use una semilla distinta.
// ---------------------------------------------------------------------
const NT = 256, NM = NT - 1;
const _tiles = new Map();
function noiseTile(seed, base = 8, oct = 4) {
  const key = base + ':' + oct;
  let d = _tiles.get(key);
  if (!d) { d = fbmTable(base, oct); _tiles.set(key, d); }
  return { d, ou: frac(seed * 0.6180339887), ov: frac(seed * 0.7548776662) };
}
function fbmTable(base, oct) {
  const r = rng(base * 7919 + oct * 31 + 17);
  const t = new Float32Array(NT * NT);
  let amp = 1, tot = 0;
  for (let o = 0, f = base; o < oct; o++, f *= 2) {
    const g = new Float32Array(f * f);
    for (let i = 0; i < g.length; i++) g[i] = r();
    for (let y = 0; y < NT; y++) {
      const fy = (y / NT) * f, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      const ra = (y0 % f) * f, rb = ((y0 + 1) % f) * f;
      for (let x = 0; x < NT; x++) {
        const fx = (x / NT) * f, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const ca = x0 % f, cb = (x0 + 1) % f;
        const a = g[ra + ca] + (g[ra + cb] - g[ra + ca]) * sx;
        const b = g[rb + ca] + (g[rb + cb] - g[rb + ca]) * sx;
        t[y * NT + x] += (a + (b - a) * sy) * amp;
      }
    }
    tot += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < t.length; i++) t[i] /= tot;
  return t;
}
/** Muestreo bilineal periódico (u, v en "tiles") de una tabla de noiseTile(). */
function nz(T, u, v) {
  const t = T.d, x = (u + T.ou) * NT - 0.5, y = (v + T.ov) * NT - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const xa = x0 & NM, xb = (x0 + 1) & NM, ya = (y0 & NM) * NT, yb = ((y0 + 1) & NM) * NT;
  const a = t[ya + xa] + (t[ya + xb] - t[ya + xa]) * fx;
  const b = t[yb + xa] + (t[yb + xb] - t[yb + xa]) * fx;
  return a + (b - a) * fy;
}
/** Recorre los píxeles de un rectángulo [x, y, w, h] del canvas: fn(u, v, rgb) con v hacia ARRIBA (como la UV). */
function pixels(ctx, R, fn) {
  const [x0, y0, w, h] = R;
  const img = ctx.getImageData(x0, y0, w, h), d = img.data, o = [0, 0, 0];
  for (let py = 0; py < h; py++) {
    const v = 1 - (py + 0.5) / h;
    for (let px = 0; px < w; px++) {
      const i = (py * w + px) * 4;
      o[0] = d[i]; o[1] = d[i + 1]; o[2] = d[i + 2];
      fn((px + 0.5) / w, v, o);
      d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2]; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, x0, y0);
}

// =====================================================================
// 1. ATLAS DE FIAMBRES Y QUESOS
//    Celdas en píxeles [x, y, ancho, alto] (origen arriba a la izquierda).
//    Caras de corte: UV POLAR (centro = 0,5; borde de la pieza = radio 1),
//    así la tripa / corteza pintada en el borde coincide con la silueta.
//    Pieles: u = alrededor, v = a lo largo.
// =====================================================================
const ATLAS = 2048;
const CELL = {
  jamonCut: [0, 0, 512, 512], paletaCut: [512, 0, 512, 512], salameCut: [1024, 0, 512, 512], mortaCut: [1536, 0, 512, 512],
  jamonSkin: [0, 512, 512, 256], salameSkin: [0, 768, 512, 256],
  mortaSkin: [512, 512, 512, 256], bondiolaSkin: [512, 768, 512, 256],
  crudoSkin: [1024, 512, 512, 256], caroyaSkin: [1024, 768, 512, 256],
  bondiolaCut: [1536, 512, 256, 256], maqCut: [1792, 512, 256, 256], maqRind: [1536, 768, 256, 256], cremosoCut: [1792, 768, 256, 256],
  cremosoRind: [0, 1024, 256, 256], reggCut: [256, 1024, 256, 256], reggRind: [512, 1024, 256, 256], chorizoSkin: [768, 1024, 256, 256],
  paper: [1024, 1024, 256, 256], carton: [1280, 1024, 256, 256], board: [1536, 1024, 256, 256], olive: [1792, 1024, 256, 256],
  twine: [0, 1280, 256, 256], bag: [256, 1280, 256, 256], foam: [512, 1280, 256, 256], waxRed: [768, 1280, 256, 256],
  pategrasCut: [1024, 1280, 256, 256], paletaSkin: [1280, 1280, 256, 256], white: [1536, 1280, 256, 256], paperRoll: [1792, 1280, 256, 256],
};
/** Carteles de precio (pinches): 16 celdas de 256×128. */
const TAGS = ['JAMÓN COCIDO', 'PALETA COCIDA', 'SALAME MILÁN', 'MORTADELA', 'BONDIOLA', 'QUESO DE MÁQUINA', 'QUESO CREMOSO', 'QUESO REGGIANITO',
  'ACEITUNAS', 'QUESO PATEGRÁS', 'JAMÓN CRUDO', 'SALAMÍN', 'LOMO AHUMADO', 'PANCETA', 'QUESO AZUL', 'SALCHICHÓN'];
TAGS.forEach((_, i) => { CELL['tag' + i] = [(i % 8) * 256, 1536 + Math.floor(i / 8) * 128, 256, 128]; });
const TAG = { jamon: 0, paleta: 1, salame: 2, mortadela: 3, bondiola: 4, maquina: 5, cremoso: 6, reggianito: 7, aceitunas: 8, pategras: 9 };
/** Por celda: [rugosidad, relieve (0 = plano)]. */
const PBR = {
  jamonCut: [0.36, 0.45], paletaCut: [0.38, 0.5], salameCut: [0.42, 0.8], mortaCut: [0.34, 0.5],
  jamonSkin: [0.45, 0.35], salameSkin: [0.78, 0.7], mortaSkin: [0.3, 0.1], bondiolaSkin: [0.62, 0.65],
  crudoSkin: [0.55, 0.5], caroyaSkin: [0.8, 0.75], bondiolaCut: [0.38, 0.6], maqCut: [0.5, 0.35],
  maqRind: [0.34, 0.12], cremosoCut: [0.55, 0.3], cremosoRind: [0.5, 0.25], reggCut: [0.7, 0.6],
  reggRind: [0.72, 0.4], chorizoSkin: [0.55, 0.8], paper: [0.55, 0.06], carton: [0.88, 0.2],
  board: [0.62, 0.15], olive: [0.2, 0.1], twine: [0.92, 0.6], bag: [0.42, 0.04], foam: [0.85, 0.12],
  waxRed: [0.26, 0.1], pategrasCut: [0.52, 0.35], paletaSkin: [0.5, 0.4], white: [0.6, 0], paperRoll: [0.7, 0.3],
};
const PBR_TAG = [0.5, 0];
const INSET = 4;   // px de margen: evita sangrado entre celdas con el mipmapping
const FULL = { u0: 0, v0: 0, u1: 1, v1: 1 };
/** Rectángulo UV (u0, v0, u1, v1) de una celda del atlas. */
function cellUV(name) {
  const r = CELL[name];
  if (!r) throw new Error('[props_deli] celda de atlas desconocida: ' + name);
  return { u0: (r[0] + INSET) / ATLAS, u1: (r[0] + r[2] - INSET) / ATLAS, v0: 1 - (r[1] + r[3] - INSET) / ATLAS, v1: 1 - (r[1] + INSET) / ATLAS };
}
/** Sub-rectángulo de una celda (fracciones 0..1). */
function subCell(c, a0, b0, a1, b1) {
  const du = c.u1 - c.u0, dv = c.v1 - c.v0;
  return { u0: c.u0 + a0 * du, v0: c.v0 + b0 * dv, u1: c.u0 + a1 * du, v1: c.v0 + b1 * dv };
}

// ---------------------------------------------------------------- pintores
function cellBox(R) { const [x, y, w, h] = R; return { x, y, w, h, cx: x + w / 2, cy: y + h / 2, k: w / 256 }; }
/** Puntos al azar (elipses) dentro de la elipse inscripta (radio f) o de toda la celda (f = 0). */
function scatter(ctx, R, n, rMin, rMax, style, r, f = 0, el = 0.35) {
  const c = cellBox(R);
  for (let i = 0; i < n; i++) {
    let px, py;
    if (f > 0) { const a = r() * TAU, d = Math.sqrt(r()) * f * 0.5; px = c.cx + Math.cos(a) * d * c.w; py = c.cy + Math.sin(a) * d * c.h; }
    else { px = c.x + r() * c.w; py = c.y + r() * c.h; }
    const rad = (rMin + r() * (rMax - rMin)) * c.k;
    ctx.fillStyle = typeof style === 'function' ? style(r) : style;
    ctx.beginPath();
    ctx.ellipse(px, py, rad * (1 - el + r() * el * 2), rad * (1 - el + r() * el * 2), r() * PI, 0, TAU);
    ctx.fill();
  }
}
function clipEllipse(ctx, R, f) {
  const c = cellBox(R);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(c.cx, c.cy, (c.w * f) / 2, (c.h * f) / 2, 0, 0, TAU);
  ctx.clip();
}

/**
 * Cara de corte de jamón cocido / paleta: músculos (Voronoi deformado) con costuras suaves,
 * marmoleo leve, capa de grasa SÓLO en un arco (arriba, como en la pieza real) y piel cocida fina.
 */
function paintHamCut(ctx, R, seed, paleta) {
  const T1 = noiseTile(seed, 4, 4), T2 = noiseTile(seed + 7, 14, 3), T3 = noiseTile(seed + 3, 56, 2);
  const r = rng(seed), P = [], nP = paleta ? 8 : 6;
  for (let i = 0; i < nP; i++) { const a = r() * TAU, d = 0.1 + Math.sqrt(r()) * 0.62; P.push([Math.cos(a) * d, Math.sin(a) * d, 0.95 + r() * 0.1]); }
  const meat = paleta ? [224, 140, 128] : [238, 170, 158];                  // rosa del jamón ≈ #e8a59a
  const fat = paleta ? [242, 224, 212] : [244, 220, 210], crust = paleta ? [188, 120, 92] : [214, 152, 124];
  const capA = PI / 2 + (r() - 0.5) * 1.2, capW = paleta ? 1.9 : 1.3, capT = paleta ? 0.13 : 0.08;   // arco de grasa: centro, semiancho, espesor
  pixels(ctx, R, (u, v, o) => {
    const x = u * 2 - 1, y = v * 2 - 1, rr = Math.sqrt(x * x + y * y);
    const n1 = nz(T1, u, v), n2 = nz(T2, u, v), n3 = nz(T3, u, v);
    const wx = x + (n1 - 0.5) * 0.3, wy = y + (nz(T1, u + 0.37, v + 0.61) - 0.5) * 0.3;
    let d1 = 9, d2 = 9, k = 0;
    for (let i = 0; i < nP; i++) {
      const dx = wx - P[i][0], dy = wy - P[i][1], dd = dx * dx + dy * dy;
      if (dd < d1) { d2 = d1; d1 = dd; k = i; } else if (dd < d2) d2 = dd;
    }
    const e = Math.sqrt(d2) - Math.sqrt(d1);
    const seam = (1 - smooth(0.002, paleta ? 0.03 : 0.022, e)) * (0.16 + 0.34 * smooth(0.3, 0.7, nz(T2, u * 0.5 + 0.2, v * 0.5)));
    const marb = paleta ? smooth(0.6, 0.7, n2 * 0.75 + n3 * 0.25) * 0.55 : smooth(0.72, 0.8, n2 * 0.8 + n3 * 0.2) * 0.3;
    const tone = P[k][2] * (0.975 + (n2 - 0.5) * 0.08) * (1 - 0.07 * smooth(0.5, 0.8, n1));
    let cr = meat[0] * tone, cg = meat[1] * tone, cb = meat[2] * tone;
    const fm = Math.max(seam, marb);
    cr = lerp(cr, fat[0], fm); cg = lerp(cg, fat[1], fm); cb = lerp(cb, fat[2], fm);
    const da = Math.abs(frac((Math.atan2(y, x) - capA) / TAU + 0.5) - 0.5) * TAU;   // distancia angular al centro del arco
    const ct = capT * smooth(capW, capW * 0.35, da) * (0.8 + 0.4 * n1);
    if (ct > 0.004) {
      const fk = smooth(0.972 - ct - 0.01, 0.972 - ct + 0.004, rr);
      cr = lerp(cr, fat[0] * (0.97 + n3 * 0.05), fk); cg = lerp(cg, fat[1] * (0.96 + n3 * 0.05), fk); cb = lerp(cb, fat[2] * (0.95 + n3 * 0.05), fk);
    }
    const sk = smooth(0.962, 0.982, rr), cs = 0.9 + n2 * 0.18;
    cr = lerp(cr, crust[0] * cs, sk); cg = lerp(cg, crust[1] * cs, sk); cb = lerp(cb, crust[2] * cs, sk);
    const g = (n3 - 0.5) * 8;
    o[0] = cr + g; o[1] = cg + g; o[2] = cb + g;
  });
  clipEllipse(ctx, R, 0.9);   // pintitas de grasa / gelatina
  scatter(ctx, R, paleta ? 70 : 30, 0.6, 1.8, 'rgba(248,232,224,0.55)', rng(seed + 9), 0.88);
  ctx.restore();
}
/** Salame tipo milán: rojo oscuro, grasa picada fina, pimienta y tripa con flor blanca. */
function paintSalameCut(ctx, R, seed) {
  const T1 = noiseTile(seed, 6, 4), T2 = noiseTile(seed + 5, 40, 2);
  pixels(ctx, R, (u, v, o) => {
    const x = u * 2 - 1, y = v * 2 - 1, rr = Math.sqrt(x * x + y * y);
    const n = nz(T1, u, v), f = nz(T2, u, v);
    const t = 0.8 + (n - 0.5) * 0.4 + (f - 0.5) * 0.3;
    let cr = 148 * t, cg = 42 * t, cb = 46 * t;
    const cas = smooth(0.955, 0.972, rr), bloom = smooth(0.5, 0.62, f);
    cr = lerp(cr, lerp(82, 222, bloom), cas); cg = lerp(cg, lerp(36, 214, bloom), cas); cb = lerp(cb, lerp(30, 200, bloom), cas);
    o[0] = cr; o[1] = cg; o[2] = cb;
  });
  const r = rng(seed + 11);
  clipEllipse(ctx, R, 0.95);
  scatter(ctx, R, 900, 0.7, 3.4, (q) => { const c = 205 + q() * 45; return `rgba(${c | 0},${(c * (0.72 + q() * 0.12)) | 0},${(c * (0.68 + q() * 0.1)) | 0},${(0.6 + q() * 0.4).toFixed(2)})`; }, r, 0.95);
  scatter(ctx, R, 90, 0.5, 1.5, 'rgba(28,14,12,0.85)', r, 0.94, 0.15);
  ctx.restore();
}
/** Mortadela: rosa pálido, dados de grasa, grasa fina, pimienta en grano y tripa roja. */
function paintMortaCut(ctx, R, seed) {
  const T1 = noiseTile(seed, 4, 4), T2 = noiseTile(seed + 9, 32, 2);
  pixels(ctx, R, (u, v, o) => {
    const x = u * 2 - 1, y = v * 2 - 1, rr = Math.sqrt(x * x + y * y);
    const n = nz(T1, u, v), f = nz(T2, u, v);
    const t = 0.97 + (n - 0.5) * 0.12 + (f - 0.5) * 0.06;
    let cr = 240 * t, cg = 166 * t, cb = 160 * t;
    const cas = smooth(0.975, 0.988, rr);
    cr = lerp(cr, 176, cas); cg = lerp(cg, 44, cas); cb = lerp(cb, 36, cas);
    o[0] = cr; o[1] = cg; o[2] = cb;
  });
  const r = rng(seed + 3), c = cellBox(R);
  clipEllipse(ctx, R, 0.965);
  for (let i = 0; i < 64; i++) {
    const a = r() * TAU, d = Math.sqrt(r()) * 0.46, s = (5.5 + r() * 6.5) * c.k;
    ctx.save();
    ctx.translate(c.cx + Math.cos(a) * d * c.w, c.cy + Math.sin(a) * d * c.h);
    ctx.rotate(r() * PI);
    ctx.fillStyle = 'rgba(236,196,190,0.55)'; rrect(ctx, -s * 0.62, -s * 0.55, s * 1.24, s * 1.1, s * 0.35); ctx.fill();
    ctx.fillStyle = `rgb(250,${(240 + r() * 10) | 0},${(232 + r() * 12) | 0})`; rrect(ctx, -s / 2, -s * 0.45, s, s * 0.9, s * 0.3); ctx.fill();
    ctx.restore();
  }
  scatter(ctx, R, 260, 0.4, 1.2, 'rgba(250,236,230,0.5)', r, 0.95);
  scatter(ctx, R, 22, 1.4, 2.1, 'rgba(34,24,20,0.92)', r, 0.9, 0.1);
  ctx.restore();
}
/** Bondiola: bordó con vetas de grasa (isolíneas de ruido) y borde con pimienta. */
function paintBondiolaCut(ctx, R, seed) {
  const T1 = noiseTile(seed, 5, 4), T2 = noiseTile(seed + 4, 28, 3);
  pixels(ctx, R, (u, v, o) => {
    const x = u * 2 - 1, y = v * 2 - 1, rr = Math.sqrt(x * x + y * y);
    const n = nz(T1, u, v), f = nz(T2, u, v);
    const vein = 1 - smooth(0, 0.035, Math.abs(nz(T1, u * 1.7 + f * 0.25, v * 1.7) - 0.5));
    const t = 0.86 + (n - 0.5) * 0.35;
    let cr = 150 * t, cg = 46 * t, cb = 50 * t;
    const vk = vein * smooth(0.3, 0.6, f) * 0.85;
    cr = lerp(cr, 236, vk); cg = lerp(cg, 206, vk); cb = lerp(cb, 196, vk);
    const cas = smooth(0.93, 0.96, rr), pep = f > 0.66 ? 0.45 : 1;
    cr = lerp(cr, 72 * pep, cas); cg = lerp(cg, 34 * pep, cas); cb = lerp(cb, 26 * pep, cas);
    o[0] = cr; o[1] = cg; o[2] = cb;
  });
}
/** Corte de queso genérico: pasta, ojos (o rajitas), cristales y corteza en el borde. */
function paintCheeseCut(ctx, R, seed, o) {
  const T = noiseTile(seed, 6, 4), G = noiseTile(seed + 2, 64, 2);
  pixels(ctx, R, (u, v, c) => {
    const x = u * 2 - 1, y = v * 2 - 1, rr = Math.sqrt(x * x + y * y);
    const n = nz(T, u, v), g = nz(G, u, v);
    const t = 1 + (n - 0.5) * 0.08 + (g - 0.5) * o.grain + (1 - smooth(0, 0.9, rr)) * 0.02;
    let cr = o.base[0] * t, cg = o.base[1] * t, cb = o.base[2] * t;
    const rim = smooth(1 - o.rimW - 0.012, 1 - o.rimW + 0.006, rr);
    cr = lerp(cr, o.rim[0], rim); cg = lerp(cg, o.rim[1], rim); cb = lerp(cb, o.rim[2], rim);
    c[0] = cr; c[1] = cg; c[2] = cb;
  });
  const r = rng(seed + 1), b = cellBox(R);
  clipEllipse(ctx, R, 1 - o.rimW - 0.03);
  for (let i = 0; i < o.holes; i++) {
    const a = r() * TAU, d = Math.sqrt(r()) * 0.43;
    const hr = (o.holeR[0] + r() * (o.holeR[1] - o.holeR[0])) * b.k, el = o.slit ? 0.3 + r() * 0.3 : 0.78 + r() * 0.25;
    ctx.save();
    ctx.translate(b.cx + Math.cos(a) * d * b.w, b.cy + Math.sin(a) * d * b.h);
    ctx.rotate(o.slit ? r() * PI : 0);
    ctx.fillStyle = o.holeCol; ctx.beginPath(); ctx.ellipse(0, 0, hr, hr * el, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,250,228,0.4)'; ctx.beginPath(); ctx.ellipse(0, hr * el * 0.3, hr * 0.8, hr * el * 0.55, 0, 0, PI); ctx.fill();
    ctx.restore();
  }
  if (o.crystals) {
    scatter(ctx, R, 160, 0.3, 0.9, 'rgba(255,250,228,0.7)', r, 0.9);
    scatter(ctx, R, 90, 0.4, 1.2, 'rgba(196,160,98,0.35)', r, 0.9);
  }
  ctx.restore();
}
/** Superficie lisa con variación (cortezas, ceras, plásticos). */
function paintSurface(ctx, R, seed, base, { vari = 0.1, fine = 0.06, lines = 0, freq = 6 } = {}) {
  const T1 = noiseTile(seed, freq, 4), T2 = noiseTile(seed + 1, 48, 2);
  pixels(ctx, R, (u, v, o) => {
    const n = nz(T1, u, v), f = nz(T2, u, v);
    let t = 1 + (n - 0.5) * vari * 2 + (f - 0.5) * fine * 2;
    if (lines) t *= 1 - lines * (1 - smooth(0, 0.12, Math.abs(frac(v * 16 + n * 0.6) - 0.5) * 2));
    o[0] = base[0] * t; o[1] = base[1] * t; o[2] = base[2] * t;
  });
}
/** Exterior del jamón cocido / paleta: tostado, zonas de grasa e impronta de la red. */
function paintJamonSkin(ctx, R, seed, paleta) {
  const T1 = noiseTile(seed, 4, 4), T2 = noiseTile(seed + 2, 16, 3);
  const base = paleta ? [196, 128, 102] : [214, 158, 138];
  pixels(ctx, R, (u, v, o) => {
    const n = nz(T1, u, v), f = nz(T2, u, v);
    const brown = smooth(0.52, 0.68, n), fat = smooth(0.6, 0.72, f) * (1 - brown);
    const t = 0.94 + f * 0.1;
    let cr = base[0] * t, cg = base[1] * t, cb = base[2] * t;
    cr = lerp(cr, 168, brown * 0.7); cg = lerp(cg, 104, brown * 0.7); cb = lerp(cb, 78, brown * 0.7);
    cr = lerp(cr, 242, fat * 0.6); cg = lerp(cg, 222, fat * 0.6); cb = lerp(cb, 210, fat * 0.6);
    const s1 = frac(u * 14 + v * 7), s2 = frac(u * 14 - v * 7);
    const net = Math.max(1 - smooth(0, 0.05, Math.min(s1, 1 - s1)), 1 - smooth(0, 0.05, Math.min(s2, 1 - s2)));
    const k = 1 - net * 0.13;
    o[0] = cr * k; o[1] = cg * k; o[2] = cb * k;
  });
}
/** Tripa de salame: flor blanca en manchas, polvillo, arrugas; caroya = con hilo atado. */
function paintSalameSkin(ctx, R, seed, caroya) {
  const T1 = noiseTile(seed, 6, 4), T2 = noiseTile(seed + 3, 32, 3), T3 = noiseTile(seed + 8, 3, 3);
  pixels(ctx, R, (u, v, o) => {
    const n = nz(T1, u, v), f = nz(T2, u, v), g = nz(T3, u, v);
    const t = 0.85 + n * 0.3;
    let cr = 108 * t, cg = 46 * t, cb = 38 * t;
    const bloom = smooth(caroya ? 0.44 : 0.52, caroya ? 0.6 : 0.66, g * 0.65 + f * 0.35);
    const w = clamp(bloom * 0.85 + smooth(0.55, 0.75, f) * (caroya ? 0.35 : 0.2), 0, 1);
    cr = lerp(cr, 226, w); cg = lerp(cg, 220, w); cb = lerp(cb, 206, w);
    const wr = 1 - smooth(0, 0.08, Math.abs(nz(T2, u * 0.5, v * 3) - 0.5));
    cr *= 1 - wr * 0.25; cg *= 1 - wr * 0.25; cb *= 1 - wr * 0.25;
    if (caroya) {   // atado tipo Colonia Caroya: 2 hilos a lo largo y vueltas levemente inclinadas
      const lu = Math.abs(frac(u * 2 + 0.25) - 0.5) * 2, lv = Math.abs(frac(v * 6.5 + 0.08 * Math.sin(u * TAU)) - 0.5) * 2;
      const tw = Math.max(smooth(0.955, 0.985, lu), smooth(0.93, 0.975, lv)) * (0.85 + 0.15 * f);
      const edge = Math.max(smooth(0.9, 0.955, lu), smooth(0.88, 0.93, lv)) * (1 - tw) * 0.35;
      cr = lerp(cr * (1 - edge), 218, tw); cg = lerp(cg * (1 - edge), 200, tw); cb = lerp(cb * (1 - edge), 156, tw);
    }
    o[0] = cr; o[1] = cg; o[2] = cb;
  });
}
/** Tripa plástica roja de mortadela con reflejos e impresión genérica a lo largo. */
function paintMortaSkin(ctx, R, seed) {
  const T = noiseTile(seed, 8, 3);
  pixels(ctx, R, (u, v, o) => {
    const n = nz(T, u, v), band = 0.92 + 0.16 * Math.pow(Math.abs(Math.sin(u * PI * 3)), 6);
    o[0] = 186 * band * (0.95 + n * 0.1); o[1] = 48 * band; o[2] = 36 * band;
  });
  const c = cellBox(R);
  ctx.save();
  ctx.fillStyle = 'rgba(255,240,220,0.5)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(c.w * 0.045)}px ${F_COND}`;
  for (let i = 0; i < 3; i++) {
    ctx.save(); ctx.translate(c.x + c.w * (i + 0.5) / 3, c.cy); ctx.rotate(-PI / 2);
    ctx.fillText('MORTADELA', 0, 0); ctx.restore();
  }
  ctx.restore();
}
/** Bondiola curada: bordó oscuro con pimienta y pimentón, red elástica fina en rombos. */
function paintBondiolaSkin(ctx, R, seed) {
  const T1 = noiseTile(seed, 6, 4), T2 = noiseTile(seed + 6, 40, 2);
  pixels(ctx, R, (u, v, o) => {
    const n = nz(T1, u, v), f = nz(T2, u, v), t = 0.75 + n * 0.4;
    let cr = 94 * t, cg = 36 * t, cb = 28 * t;
    if (f > 0.64) { cr *= 0.4; cg *= 0.4; cb *= 0.4; } else if (f < 0.3) { cr = lerp(cr, 152, 0.35); cg = lerp(cg, 52, 0.35); cb = lerp(cb, 30, 0.35); }
    const wr = 1 - smooth(0, 0.07, Math.abs(nz(T1, u * 0.6, v * 2.5) - 0.5));
    cr *= 1 - wr * 0.2; cg *= 1 - wr * 0.2; cb *= 1 - wr * 0.2;
    const s1 = frac(u * 10 + v * 6), s2 = frac(u * 10 - v * 6);
    const net = Math.max(1 - smooth(0.008, 0.03, Math.min(s1, 1 - s1)), 1 - smooth(0.008, 0.03, Math.min(s2, 1 - s2))) * 0.75;
    o[0] = lerp(cr, 214, net); o[1] = lerp(cg, 190, net); o[2] = lerp(cb, 160, net);
  });
}
/** Jamón crudo (u alrededor, v de abajo hacia la pezuña): corteza dorada, "cara" magra hacia u = 0,5, hilo y pezuña. */
function paintCrudoSkin(ctx, R, seed) {
  const T1 = noiseTile(seed, 5, 4), T2 = noiseTile(seed + 5, 24, 3);
  pixels(ctx, R, (u, v, o) => {
    const n = nz(T1, u, v), f = nz(T2, u, v), t = 0.85 + n * 0.25;
    let cr = 206 * t, cg = 160 * t, cb = 92 * t;
    const dark = smooth(0.55, 0.7, n * 0.6 + f * 0.4) * 0.6;
    cr = lerp(cr, 128, dark); cg = lerp(cg, 82, dark); cb = lerp(cb, 40, dark);
    // "cara": óvalo irregular de magro con margen de grasa amarillenta que se funde en la corteza
    const du = (u - 0.5) / 0.15, dv = (v - 0.38) / 0.32, d = Math.sqrt(du * du + dv * dv) + (n - 0.5) * 0.3 + (f - 0.5) * 0.12;
    const face = 1 - smooth(0.9, 0.97, d), rim = smooth(0.62, 0.86, d) * face * 0.85;
    const vein = 1 - smooth(0, 0.05, Math.abs(nz(T2, u * 2, v * 2 + f * 0.2) - 0.5));
    const ft = 0.85 + f * 0.3;
    let fr = lerp(136 * ft, 226, vein * 0.5), fg = lerp(46 * ft, 196, vein * 0.5), fb = lerp(36 * ft, 170, vein * 0.5);
    fr = lerp(fr, 232, rim); fg = lerp(fg, 204, rim); fb = lerp(fb, 148, rim);
    cr = lerp(cr, fr, face); cg = lerp(cg, fg, face); cb = lerp(cb, fb, face);
    const twine = smooth(0.83, 0.84, v) * (1 - smooth(0.895, 0.905, v)) * smooth(0.25, 0.6, Math.abs(frac(v * 110) - 0.5) * 2);
    cr = lerp(cr, 212, twine); cg = lerp(cg, 192, twine); cb = lerp(cb, 146, twine);
    const hoof = smooth(0.9, 0.915, v);
    cr = lerp(cr, 46 + n * 20, hoof); cg = lerp(cg, 38 + n * 16, hoof); cb = lerp(cb, 32 + n * 12, hoof);
    o[0] = cr; o[1] = cg; o[2] = cb;
  });
}
/** Chorizo seco: rojo pimentón, motitas, flor blanca y arrugas. */
function paintChorizoSkin(ctx, R, seed) {
  const T1 = noiseTile(seed, 6, 4), T2 = noiseTile(seed + 2, 48, 2);
  pixels(ctx, R, (u, v, o) => {
    const n = nz(T1, u, v), f = nz(T2, u, v), t = 0.8 + n * 0.4;
    let cr = 128 * t, cg = 40 * t, cb = 22 * t;
    if (f > 0.63) { cr = lerp(cr, 182, 0.6); cg = lerp(cg, 70, 0.6); cb = lerp(cb, 32, 0.6); }
    const wb = smooth(0.62, 0.72, nz(T1, u * 2 + 0.3, v * 2)) * 0.45;
    cr = lerp(cr, 214, wb); cg = lerp(cg, 204, wb); cb = lerp(cb, 192, wb);
    const wr = 1 - smooth(0, 0.07, Math.abs(nz(T2, u * 0.4, v * 2.5) - 0.5));
    o[0] = cr * (1 - wr * 0.3); o[1] = cg * (1 - wr * 0.3); o[2] = cb * (1 - wr * 0.3);
  });
}
/** Papel de fiambrería (parafinado, con fibras). */
function paintPaper(ctx, R, seed) {
  paintSurface(ctx, R, seed, [246, 244, 236], { vari: 0.02, fine: 0.02, freq: 10 });
  const c = cellBox(R), r = rng(seed);
  ctx.strokeStyle = 'rgba(176,170,152,0.13)'; ctx.lineWidth = 1;
  for (let i = 0; i < 70; i++) {
    const x = c.x + r() * c.w, y = c.y + r() * c.h, a = r() * PI, l = (4 + r() * 10) * c.k;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
}
/** Cartón corrugado kraft con sello genérico. */
function paintCarton(ctx, R, seed) {
  const T = noiseTile(seed, 6, 3);
  pixels(ctx, R, (u, v, o) => {
    const n = nz(T, u, v), corr = 1 - 0.05 * smooth(0.6, 1, Math.abs(frac(u * 38) - 0.5) * 2), t = (0.92 + n * 0.16) * corr;
    o[0] = 184 * t; o[1] = 142 * t; o[2] = 94 * t;
  });
  const c = cellBox(R);
  ctx.save();
  ctx.translate(c.cx, c.cy); ctx.rotate(-0.06);
  ctx.strokeStyle = 'rgba(64,42,26,0.55)'; ctx.lineWidth = 3 * c.k; ctx.strokeRect(-c.w * 0.34, -c.h * 0.13, c.w * 0.68, c.h * 0.26);
  ctx.fillStyle = 'rgba(64,42,26,0.6)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  fitText(ctx, 'FIAMBRES', '800', F_COND, c.w * 0.6, c.h * 0.17);
  ctx.fillText('FIAMBRES', 0, 0);
  ctx.restore();
}
/** Tabla de picar de polietileno blanco con rayas de cuchillo. */
function paintBoard(ctx, R, seed) {
  paintSurface(ctx, R, seed, [238, 238, 232], { vari: 0.02, fine: 0.03 });
  const c = cellBox(R), r = rng(seed);
  for (let i = 0; i < 6; i++) {
    const x = c.x + r() * c.w, y = c.y + r() * c.h, rad = (20 + r() * 40) * c.k;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(214,150,140,0.08)'); g.addColorStop(1, 'rgba(214,150,140,0)');
    ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  ctx.lineWidth = 1;
  for (let i = 0; i < 140; i++) {
    const x = c.x + r() * c.w, y = c.y + r() * c.h, a = r() * PI, l = (6 + r() * 30) * c.k;
    ctx.strokeStyle = `rgba(140,140,132,${(0.08 + r() * 0.16).toFixed(2)})`;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
}
/** Aceituna (casi blanca: se tiñe por instancia) con moteado y polos más oscuros. */
function paintOlive(ctx, R, seed) {
  const T = noiseTile(seed, 8, 3), G = noiseTile(seed + 1, 64, 2);
  pixels(ctx, R, (u, v, o) => {
    const n = nz(T, u, v), g = nz(G, u, v), pole = smooth(0.12, 0, Math.min(v, 1 - v)) * 0.35;
    const t = (0.9 + n * 0.16 - (g > 0.7 ? 0.12 : 0)) * (1 - pole);
    o[0] = 236 * t; o[1] = 236 * t; o[2] = 228 * t;
  });
}
/** Bolsas camiseta apiladas: blanco con arrugas e impresión genérica. */
function paintBag(ctx, R, seed) {
  paintSurface(ctx, R, seed, [240, 242, 240], { vari: 0.03, fine: 0.02, lines: 0.05 });
  const c = cellBox(R);
  ctx.fillStyle = 'rgba(30,80,160,0.75)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  fitText(ctx, 'GRACIAS POR SU COMPRA', '700', F_SANS, c.w * 0.8, c.h * 0.08);
  ctx.fillText('GRACIAS POR SU COMPRA', c.cx, c.cy);
}
/** Bandeja de telgopor: perlitas. */
function paintFoam(ctx, R, seed) {
  paintSurface(ctx, R, seed, [241, 241, 236], { vari: 0.02, fine: 0.04 });
  scatter(ctx, R, 900, 0.6, 1.4, 'rgba(255,255,255,0.35)', rng(seed + 5));
  scatter(ctx, R, 500, 0.5, 1.0, 'rgba(200,200,192,0.25)', rng(seed + 6));
}
/** Extremo del rollo de papel: anillos concéntricos y canuto de cartón (UV polar). */
function paintPaperRoll(ctx, R, seed) {
  const T = noiseTile(seed, 8, 2);
  pixels(ctx, R, (u, v, o) => {
    const x = u * 2 - 1, y = v * 2 - 1, rr = Math.sqrt(x * x + y * y), n = nz(T, u, v);
    let t = 0.93 + 0.07 * Math.abs(Math.sin(rr * 160 + n * 3)), cr = 240 * t, cg = 238 * t, cb = 230 * t;
    if (rr < 0.36) { cr = 168; cg = 128; cb = 84; }
    if (rr < 0.28) { cr = 52; cg = 40; cb = 30; }
    o[0] = cr; o[1] = cg; o[2] = cb;
  });
}
/** Cartelito de precio tipo pinche. */
function paintTag(ctx, R, text) {
  const c = cellBox(R);
  ctx.fillStyle = '#fbfaf5'; ctx.fillRect(c.x, c.y, c.w, c.h);
  ctx.fillStyle = '#c8102e'; ctx.fillRect(c.x, c.y, c.w, c.h * 0.16);
  ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 2; ctx.strokeRect(c.x + 1, c.y + 1, c.w - 2, c.h - 2);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#141414';
  fitText(ctx, text, '800', F_COND, c.w * 0.88, c.h * 0.3);
  ctx.fillText(text, c.cx, c.y + c.h * 0.44);
  ctx.fillStyle = '#c8102e';
  fitText(ctx, '$/kg', '900', F_SANS, c.w * 0.5, c.h * 0.3);
  ctx.fillText('$/kg', c.cx, c.y + c.h * 0.77);
}
/** Pinta el atlas completo (cada pintor recortado a su celda). */
function paintAtlas(ctx, W, H) {
  ctx.fillStyle = '#d8d2c8';
  ctx.fillRect(0, 0, W, H);
  const k = W / ATLAS;
  if (k !== 1) ctx.scale(k, k);   // por si M.textCanvasTexture entrega otro tamaño
  const run = (name, fn) => {
    const R = CELL[name];
    ctx.save(); ctx.beginPath(); ctx.rect(R[0], R[1], R[2], R[3]); ctx.clip();
    fn(R);
    ctx.restore();
  };
  run('jamonCut', (R) => paintHamCut(ctx, R, 101, false));
  run('paletaCut', (R) => paintHamCut(ctx, R, 102, true));
  run('salameCut', (R) => paintSalameCut(ctx, R, 103));
  run('mortaCut', (R) => paintMortaCut(ctx, R, 104));
  run('jamonSkin', (R) => paintJamonSkin(ctx, R, 105, false));
  run('paletaSkin', (R) => paintJamonSkin(ctx, R, 106, true));
  run('salameSkin', (R) => paintSalameSkin(ctx, R, 107, false));
  run('caroyaSkin', (R) => paintSalameSkin(ctx, R, 108, true));
  run('mortaSkin', (R) => paintMortaSkin(ctx, R, 109));
  run('bondiolaSkin', (R) => paintBondiolaSkin(ctx, R, 110));
  run('crudoSkin', (R) => paintCrudoSkin(ctx, R, 111));
  run('bondiolaCut', (R) => paintBondiolaCut(ctx, R, 112));
  run('maqCut', (R) => paintCheeseCut(ctx, R, 113, { base: [242, 201, 76], grain: 0.04, holes: 8, holeR: [1.5, 4], holeCol: 'rgba(196,148,40,0.85)', rim: [226, 166, 44], rimW: 0.04 }));
  run('maqRind', (R) => paintSurface(ctx, R, 114, [232, 182, 62], { vari: 0.05, fine: 0.03 }));
  run('cremosoCut', (R) => paintCheeseCut(ctx, R, 115, { base: [246, 233, 190], grain: 0.03, holes: 7, holeR: [2, 5], slit: true, holeCol: 'rgba(206,186,130,0.75)', rim: [236, 212, 140], rimW: 0.03 }));
  run('cremosoRind', (R) => paintSurface(ctx, R, 116, [238, 214, 148], { vari: 0.06, fine: 0.04, lines: 0.03 }));
  run('reggCut', (R) => paintCheeseCut(ctx, R, 117, { base: [238, 218, 160], grain: 0.22, holes: 0, holeR: [1, 1], holeCol: '#000', rim: [62, 44, 30], rimW: 0.07, crystals: true }));
  run('reggRind', (R) => paintSurface(ctx, R, 118, [76, 56, 40], { vari: 0.12, fine: 0.1 }));
  run('pategrasCut', (R) => paintCheeseCut(ctx, R, 119, { base: [240, 204, 92], grain: 0.04, holes: 20, holeR: [1.4, 3], holeCol: 'rgba(196,150,52,0.85)', rim: [178, 34, 26], rimW: 0.035 }));
  run('waxRed', (R) => paintSurface(ctx, R, 120, [182, 36, 28], { vari: 0.05, fine: 0.02 }));
  run('chorizoSkin', (R) => paintChorizoSkin(ctx, R, 121));
  run('paper', (R) => paintPaper(ctx, R, 122));
  run('carton', (R) => paintCarton(ctx, R, 123));
  run('board', (R) => paintBoard(ctx, R, 124));
  run('olive', (R) => paintOlive(ctx, R, 125));
  run('twine', (R) => paintSurface(ctx, R, 126, [206, 184, 138], { vari: 0.08, fine: 0.12, lines: 0.12, freq: 12 }));
  run('bag', (R) => paintBag(ctx, R, 127));
  run('foam', (R) => paintFoam(ctx, R, 128));
  run('white', (R) => { ctx.fillStyle = '#f6f6f2'; ctx.fillRect(R[0], R[1], R[2], R[3]); });
  run('paperRoll', (R) => paintPaperRoll(ctx, R, 129));
  TAGS.forEach((t, i) => run('tag' + i, (R) => paintTag(ctx, R, t)));
}
/** Mapa de datos (1024²): R = relieve (luminancia × relieve de la celda), G = rugosidad. */
function buildDataMap(M, colorCanvas) {
  const S = ATLAS / 2, k = S / ATLAS;
  return canvasTex(M, S, S, (ctx, W, H) => {
    ctx.drawImage(colorCanvas, 0, 0, W, H);
    const img = ctx.getImageData(0, 0, W, H), d = img.data;
    const id = new Uint8Array(W * H), params = [[0.6, 0.15]];
    const kk = (k * W) / S;
    for (const name in CELL) {
      const [x, y, w, h] = CELL[name];
      params.push(PBR[name] || (name.startsWith('tag') ? PBR_TAG : [0.6, 0.15]));
      const v = params.length - 1;
      const x0 = Math.floor(x * kk), x1 = Math.floor((x + w) * kk), y0 = Math.floor(y * kk), y1 = Math.floor((y + h) * kk);
      for (let yy = y0; yy < y1; yy++) id.fill(v, yy * W + x0, yy * W + x1);
    }
    const T = noiseTile(77, 32, 3);
    for (let i = 0, p = 0; i < W * H; i++, p += 4) {
      const prm = params[id[i]];
      const lum = 0.3 * d[p] + 0.59 * d[p + 1] + 0.11 * d[p + 2];
      const nn = T.d[((i % W) & NM) + ((((i / W) | 0) & NM) * NT)];
      d[p] = 128 + (lum - 128) * prm[1];
      d[p + 1] = clamp(prm[0] * 255 + (nn - 0.5) * 22, 6, 255);
      d[p + 2] = 0;
      d[p + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, { srgb: false });
}
/** Material único de todos los fiambres, quesos, papeles y carteles (por M). */
function deliAtlas(M) {
  return once(M, 'atlas', () => {
    const map = canvasTex(M, ATLAS, ATLAS, paintAtlas);
    const data = buildDataMap(M, map.image);
    const m = new THREE.MeshStandardMaterial({ map, roughnessMap: data, bumpMap: data, bumpScale: 0.6, roughness: 1, metalness: 0 });
    m.name = 'fiambreria:atlas';
    return m;
  });
}

// =====================================================================
// 2. OTROS MATERIALES PROPIOS (cacheados por M)
// =====================================================================
/** Vidrio curvo / templado de la vitrina (transparente, sin escribir profundidad). */
function glassMat(M) {
  return once(M, 'vidrio', () => {
    const m = new THREE.MeshPhysicalMaterial({ color: 0xeef6f3, metalness: 0, roughness: 0.03, ior: 1.52, transparent: true, opacity: 0.13, envMapIntensity: 1.7, side: THREE.DoubleSide, depthWrite: false });
    m.name = 'fiambreria:vidrioCurvo';
    return m;
  });
}
/** Acrílico de las puertas corredizas (un poco más mate y visible que el vidrio). */
function acrylicMat(M) {
  return once(M, 'acrilico', () => {
    const m = new THREE.MeshStandardMaterial({ color: 0xf2f6f6, metalness: 0, roughness: 0.08, transparent: true, opacity: 0.2, envMapIntensity: 1.3, side: THREE.DoubleSide, depthWrite: false });
    m.name = 'fiambreria:acrilico';
    return m;
  });
}
/** Tira LED fría de la vitrina (emisivo: userData.glow para apagarla/encenderla). */
function ledMat(M) {
  return once(M, 'led', () => {
    const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xeaf2ff, emissiveIntensity: 4.5, roughness: 0.4, metalness: 0 });
    m.name = 'fiambreria:ledFrio';
    return m;
  });
}
/** Pintura del cuerpo (usa M.paint si existe: limpia, sin desgaste). */
function bodyPaint(M, hex, rough = 0.38) {
  return once(M, 'pintura:' + hex + ':' + rough, () => {
    if (typeof M.paint === 'function') {
      try { const m = M.paint(hex, { weathered: false, roughness: rough }); if (m && m.isMaterial) return m; } catch (e) { /* respaldo abajo */ }
    }
    const m = new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: 0.1 });
    m.name = 'fiambreria:pintura:' + hex;
    return m;
  });
}

// =====================================================================
// 3. INSTANCER (InstancedMesh por geometría + material, color por instancia)
// =====================================================================
const _ic = new THREE.Color();
class Instancer {
  constructor(name = 'fetas') { this.name = name; this.map = new Map(); }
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
      im.castShadow = cast;
      im.receiveShadow = receive;
      im.name = `${this.name}:${e.geo.userData.name || 'geo'}`;
      im.computeBoundingSphere();
      parent.add(im);
    }
    this.map.clear();
    return parent;
  }
}
const _M = new THREE.Matrix4(), _M2 = new THREE.Matrix4(), _MR = new THREE.Matrix4();
const _Q = new THREE.Quaternion(), _E = new THREE.Euler(), _P = new THREE.Vector3(), _S = new THREE.Vector3();
/** Matriz temporal: posición, giro (orden YXZ: guiñada, cabeceo, rolido) y escala. Usar en el acto. */
function trs(x, y, z, ry = 0, sx = 1, sy = sx, sz = sx, rx = 0, rz = 0) {
  _E.set(rx, ry, rz, 'YXZ');
  _Q.setFromEuler(_E);
  _P.set(x, y, z);
  _S.set(sx, sy, sz);
  return _M.compose(_P, _Q, _S);
}
/** Como trs, pero antes gira la pieza sobre su propia normal (spin): cambia el dibujo sin cambiar la inclinación. */
function trsSpin(x, y, z, ry, rz, spin) {
  return _M2.multiplyMatrices(trs(x, y, z, ry, 1, 1, 1, 0, rz), _MR.makeRotationY(spin));
}
/** Matriz nueva (posición + giro YXZ). */
function mat4(x, y, z, ry = 0, rx = 0, rz = 0) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1));
}

// =====================================================================
// 4. GEOMETRÍA
// =====================================================================
function xf(geo, m) { if (m) geo.applyMatrix4(m); return geo; }
/** Cilindro vertical con base en y0 (rBot abajo, rTop arriba), UV en metros. */
function cylY(rBot, rTop, h, x, y0, z, seg = 12, open = false) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
  g.translate(x, y0 + h / 2, z);
  return worldUV(g);
}
/** Cilindro con eje X centrado en (x, y, z). */
function cylX(r, len, x, y, z, seg = 12) {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateZ(PI / 2);
  g.translate(x, y, z);
  return worldUV(g);
}
/** Cilindro con eje Z centrado en (x, y, z). */
function cylZ(r, len, x, y, z, seg = 12) {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateX(PI / 2);
  g.translate(x, y, z);
  return worldUV(g);
}
const _va = new THREE.Vector3(), _vb = new THREE.Vector3(), _UP = new THREE.Vector3(0, 1, 0), _QT = new THREE.Quaternion();
function alongSegment(g, a, len) {
  g.translate(0, len / 2, 0);
  _QT.setFromUnitVectors(_UP, _vb.normalize());
  g.applyQuaternion(_QT);
  g.translate(a[0], a[1], a[2]);
  return g;
}
/** Cilindro entre dos puntos [x,y,z] (UV en metros). */
function cylBetween(a, b, r, seg = 8) {
  _va.set(a[0], a[1], a[2]);
  _vb.set(b[0], b[1], b[2]).sub(_va);
  const len = Math.max(1e-4, _vb.length());
  return worldUV(alongSegment(new THREE.CylinderGeometry(r, r, len, seg), a, len));
}
/** Cilindro abierto entre dos puntos con UV 0..1 dentro de una celda del atlas (hilos). */
function cylCell(a, b, r, cell, seg = 5) {
  _va.set(a[0], a[1], a[2]);
  _vb.set(b[0], b[1], b[2]).sub(_va);
  const len = Math.max(1e-4, _vb.length());
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
  mapUV(g, cell);
  return alongSegment(g, a, len);
}
/** Barra de sección rectangular (sx × sz) entre dos puntos. */
function boxBetween(a, b, sx, sz) {
  _va.set(a[0], a[1], a[2]);
  _vb.set(b[0], b[1], b[2]).sub(_va);
  const len = Math.max(1e-4, _vb.length());
  return worldUV(alongSegment(new THREE.BoxGeometry(sx, len, sz), a, len));
}
/** Caja redondeada (RoundedBoxGeometry) centrada en (cx, cy, cz), UV en metros. */
function rbox(w, h, d, cx, cy, cz, radius, segs = 2) {
  const g = new RoundedBoxGeometry(w, h, d, segs, Math.min(radius, w / 2, h / 2, d / 2) * 0.999);
  g.translate(cx, cy, cz);
  return worldUV(g);
}
function sphereAt(r, x, y, z, ws = 12, hs = 8) {
  const g = new THREE.SphereGeometry(r, ws, hs);
  g.translate(x, y, z);
  return worldUV(g);
}
/** Lleva las UV 0..1 de una geometría a una celda del atlas. */
function mapUV(g, c) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, c.u0 + uv.getX(i) * (c.u1 - c.u0), c.v0 + uv.getY(i) * (c.v1 - c.v0));
  uv.needsUpdate = true;
  return g;
}
/** Caja por esquinas con UV 0..1 por cara dentro de celdas: cells = { px, nx, py, ny, pz, nz, all }. */
function boxCells(x0, y0, z0, x1, y1, z1, cells) {
  const g = new THREE.BoxGeometry(Math.max(1e-4, x1 - x0), Math.max(1e-4, y1 - y0), Math.max(1e-4, z1 - z0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const keys = ['px', 'nx', 'py', 'ny', 'pz', 'nz'], uv = g.attributes.uv;   // orden de caras de BoxGeometry
  for (let f = 0; f < 6; f++) {
    const c = cells[keys[f]] || cells.all;
    for (let i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, c.u0 + uv.getX(i) * (c.u1 - c.u0), c.v0 + uv.getY(i) * (c.v1 - c.v0));
  }
  return g;
}
/** Rectángulo horizontal (mira a +Y), UV en metros. */
function quadY(x0, z0, x1, z1, y) {
  const g = new THREE.PlaneGeometry(Math.abs(x1 - x0), Math.abs(z1 - z0));
  g.rotateX(-PI / 2);
  g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  return worldUV(g);
}
/** Panel con UV 0..1 mirando +Z, centrado en (x, y, z). */
function panelZ(w, h, x, y, z) {
  const g = new THREE.PlaneGeometry(w, h);
  g.translate(x, y, z);
  return g;
}
/** Cuadrilátero p00 → p10 → p11 → p01 con UV (0,0) (1,0) (1,1) (0,1) dentro de la celda. */
function quadGeo(p00, p10, p11, p01, cell = FULL) {
  const n = new THREE.Vector3().subVectors(new THREE.Vector3(...p10), new THREE.Vector3(...p00))
    .cross(new THREE.Vector3().subVectors(new THREE.Vector3(...p01), new THREE.Vector3(...p00))).normalize();
  const pos = [...p00, ...p10, ...p11, ...p00, ...p11, ...p01];
  const U = (s, t) => [cell.u0 + s * (cell.u1 - cell.u0), cell.v0 + t * (cell.v1 - cell.v0)];
  const uv = [...U(0, 0), ...U(1, 0), ...U(1, 1), ...U(0, 0), ...U(1, 1), ...U(0, 1)];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
/** Polígono plano CONVEXO en el plano x = cte (puntos [z, y]); normal +X; UV (z, y) en metros. */
function polyX(poly, x) {
  const n = poly.length;
  let cz = 0, cy = 0;
  for (const p of poly) { cz += p[0] / n; cy += p[1] / n; }
  const pos = [], nor = [], uv = [];
  for (let i = 0; i < n; i++) {
    let a = poly[i], b = poly[(i + 1) % n];
    if ((a[1] - cy) * (b[0] - cz) - (a[0] - cz) * (b[1] - cy) < 0) { const t = a; a = b; b = t; }
    pos.push(x, cy, cz, x, a[1], a[0], x, b[1], b[0]);
    nor.push(1, 0, 0, 1, 0, 0, 1, 0, 0);
    uv.push(cz, cy, a[0], a[1], b[0], b[1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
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
  const cen = map([ca, cb], (a0 + a1) / 2);
  const pos = [];
  const tri = (A, B, C, ex) => {
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
    const vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nzz = ux * vy - uy * vx;
    if (nx * ex[0] + ny * ex[1] + nzz * ex[2] < 0) pos.push(...A, ...C, ...B); else pos.push(...A, ...B, ...C);
  };
  for (let i = 1; i < n - 1; i++) {
    tri(map(poly[0], a1), map(poly[i], a1), map(poly[i + 1], a1), ax);
    tri(map(poly[0], a0), map(poly[i], a0), map(poly[i + 1], a0), [-ax[0], -ax[1], -ax[2]]);
  }
  for (let i = 0; i < n; i++) {
    const p = poly[i], q = poly[(i + 1) % n];
    const A = map(p, a0), B = map(p, a1), C = map(q, a1), D = map(q, a0);
    const ex = [(A[0] + C[0]) / 2 - cen[0], (A[1] + C[1]) / 2 - cen[1], (A[2] + C[2]) / 2 - cen[2]];
    tri(A, B, C, ex);
    tri(A, C, D, ex);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return worldUV(g);
}
/** Tubo a lo largo de una polilínea de Vector3 (marcos por transporte paralelo), UV en metros. */
function tubePath(pts, r, radial = 6) {
  const n = pts.length, T = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    T.push(new THREE.Vector3().subVectors(b, a).normalize());
  }
  const N = new THREE.Vector3(), Bn = new THREE.Vector3(), q = new THREE.Quaternion();
  N.crossVectors(T[0], Math.abs(T[0].y) < 0.9 ? _UP : new THREE.Vector3(1, 0, 0)).normalize();
  const pos = [], nor = [], idx = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) { q.setFromUnitVectors(T[i - 1], T[i]); N.applyQuaternion(q); }
    Bn.crossVectors(T[i], N).normalize();
    N.crossVectors(Bn, T[i]).normalize();
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * TAU, cs = Math.cos(a), sn = Math.sin(a);
      const nx = cs * N.x + sn * Bn.x, ny = cs * N.y + sn * Bn.y, nzz = cs * N.z + sn * Bn.z;
      pos.push(pts[i].x + r * nx, pts[i].y + r * ny, pts[i].z + r * nzz);
      nor.push(nx, ny, nzz);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = (i + 1) * (radial + 1) + j;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return worldUV(g);
}
/** Anillo plano (corona) mirando +Y a la altura y, UV en metros. */
function annulusGeo(r0, r1, y, seg = 48) {
  const pos = [], nor = [], uv = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * TAU, b = ((i + 1) / seg) * TAU;
    const p = (r, t) => [r * Math.sin(t), y, r * Math.cos(t)];
    const A = p(r0, a), B = p(r1, a), C = p(r1, b), D = p(r0, b);
    pos.push(...A, ...B, ...C, ...A, ...C, ...D);
    for (let k = 0; k < 6; k++) nor.push(0, 1, 0);
    for (const P of [A, B, C, A, C, D]) uv.push(P[0], -P[2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
/** Sector de anillo SÓLIDO en el plano XZ (radios r0..r1, alturas y0..y1, ángulo desde +Z hacia +X). */
function ringSector(r0, r1, y0, y1, th0, thLen, seg = 32) {
  const pos = [], nor = [];
  const P = (r, y, t) => [r * Math.sin(t), y, r * Math.cos(t)];
  const R = (t, s = 1) => [s * Math.sin(t), 0, s * Math.cos(t)];
  const quad = (a, b, c, d, na, nb, nc, nd) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); nor.push(...na, ...nb, ...nc, ...na, ...nc, ...nd); };
  for (let i = 0; i < seg; i++) {
    const a = th0 + (i / seg) * thLen, b = th0 + ((i + 1) / seg) * thLen;
    quad(P(r1, y0, a), P(r1, y0, b), P(r1, y1, b), P(r1, y1, a), R(a), R(b), R(b), R(a));                         // exterior
    quad(P(r0, y0, b), P(r0, y0, a), P(r0, y1, a), P(r0, y1, b), R(b, -1), R(a, -1), R(a, -1), R(b, -1));         // interior
    const up = [0, 1, 0], dn = [0, -1, 0];
    quad(P(r1, y1, a), P(r1, y1, b), P(r0, y1, b), P(r0, y1, a), up, up, up, up);
    quad(P(r0, y0, a), P(r0, y0, b), P(r1, y0, b), P(r1, y0, a), dn, dn, dn, dn);
  }
  const t0 = th0, t1 = th0 + thLen;
  const n0 = [-Math.cos(t0), 0, Math.sin(t0)], n1 = [Math.cos(t1), 0, -Math.sin(t1)];
  quad(P(r0, y0, t0), P(r1, y0, t0), P(r1, y1, t0), P(r0, y1, t0), n0, n0, n0, n0);
  quad(P(r1, y0, t1), P(r0, y0, t1), P(r0, y1, t1), P(r1, y1, t1), n1, n1, n1, n1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return worldUV(g);
}

// ------------------------------------------- superficies paramétricas (productos)
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3(), _pp = new THREE.Vector3(), _du = new THREE.Vector3(), _dv = new THREE.Vector3(), _nn = new THREE.Vector3();
/**
 * Superficie paramétrica (u, v) ∈ [0,1]²: fn(u, v, out: Vector3). Normales por diferencias centrales
 * sobre la función (sin costuras) o normalFn(u, v, p, out). UV = (u, v) o uvFn(u, v) → [s, t], dentro de la celda.
 */
function paramSurface(fn, nu, nv, cell, { uvFn = null, flip = false, closedU = false, normalFn = null } = {}) {
  const nVert = (nu + 1) * (nv + 1);
  const pos = new Float32Array(nVert * 3), nor = new Float32Array(nVert * 3), uvs = new Float32Array(nVert * 2);
  const e = 1e-3, cu = cell.u1 - cell.u0, cv = cell.v1 - cell.v0;
  let p = 0, q = 0;
  for (let j = 0; j <= nv; j++) {
    const v = j / nv;
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      fn(u, v, _pp);
      if (normalFn) normalFn(u, v, _pp, _nn);
      else {
        fn(closedU ? u - e : Math.max(0, u - e), v, _pa); fn(closedU ? u + e : Math.min(1, u + e), v, _pb); _du.subVectors(_pb, _pa);
        fn(u, Math.max(0, v - e), _pa); fn(u, Math.min(1, v + e), _pb); _dv.subVectors(_pb, _pa);
        _nn.crossVectors(_du, _dv);
        if (_nn.lengthSq() < 1e-18) {   // polo (radio 0): normal = alejándose del centro del anillo vecino
          const vn = v < 0.5 ? Math.min(1, v + 0.03) : Math.max(0, v - 0.03);
          _pa.set(0, 0, 0);
          for (let k = 0; k < 8; k++) { fn(k / 8, vn, _pb); _pa.add(_pb); }
          _nn.copy(_pp).sub(_pa.multiplyScalar(1 / 8));
          if (_nn.lengthSq() < 1e-18) _nn.set(0, 1, 0);
        }
        _nn.normalize();
        if (flip) _nn.negate();
      }
      pos[p] = _pp.x; pos[p + 1] = _pp.y; pos[p + 2] = _pp.z;
      nor[p] = _nn.x; nor[p + 1] = _nn.y; nor[p + 2] = _nn.z;
      p += 3;
      let s = u, t = v;
      if (uvFn) { const st = uvFn(u, v); s = st[0]; t = st[1]; }
      uvs[q] = cell.u0 + s * cu; uvs[q + 1] = cell.v0 + t * cv;
      q += 2;
    }
  }
  const idx = [];
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return g;
}
/** Une varias geometrías (position, normal, uv) en una sola no indexada (para instanciar). */
function concat(parts, name = '') {
  const list = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2);
  let o = 0;
  for (const g of list) {
    if (!g.attributes.normal) g.computeVertexNormals();
    P.set(g.attributes.position.array, o * 3);
    N.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) U.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  out.userData.name = name;
  return out;
}
/**
 * Tapa plana en abanico sobre un anillo de puntos (Vector3), con la normal dada.
 * UV polar por defecto (vértice i del anillo en el ángulo 2π·i/n; centro = 0,5) o uvAt(i, p) → [s, t].
 */
function capGeo(ring, normal, cell, { uvAt = null } = {}) {
  const n = ring.length, c = new THREE.Vector3();
  for (const p of ring) c.add(p);
  c.multiplyScalar(1 / n);
  const pos = [], nor = [], uv = [];
  const cu = cell.u1 - cell.u0, cv = cell.v1 - cell.v0;
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), cr = new THREE.Vector3();
  const polar = (i) => { const t = (i / n) * TAU; return [0.5 + 0.5 * Math.cos(t), 0.5 + 0.5 * Math.sin(t)]; };
  const uc = uvAt ? uvAt(-1, c) : [0.5, 0.5];
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    const ua = uvAt ? uvAt(i, a) : polar(i), ub = uvAt ? uvAt((i + 1) % n, b) : polar(i + 1);
    e1.subVectors(a, c); e2.subVectors(b, c); cr.crossVectors(e1, e2);
    const ok = cr.dot(normal) >= 0;
    const P1 = ok ? a : b, P2 = ok ? b : a, U1 = ok ? ua : ub, U2 = ok ? ub : ua;
    pos.push(c.x, c.y, c.z, P1.x, P1.y, P1.z, P2.x, P2.y, P2.z);
    for (let k = 0; k < 3; k++) nor.push(normal.x, normal.y, normal.z);
    uv.push(cell.u0 + uc[0] * cu, cell.v0 + uc[1] * cv, cell.u0 + U1[0] * cu, cell.v0 + U1[1] * cv, cell.u0 + U2[0] * cu, cell.v0 + U2[1] * cv);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
/**
 * "Pan" de fiambre acostado a lo largo de Z: sección superelipse (ancho w, alto h, exponente n),
 * base aplanada en y = 0 (flat), extremo trasero redondeado (round) o cortado (back = celda) y
 * cara de corte delantera (+Z) con UV polar. z ∈ [−len/2, len/2]. Devuelve las partes.
 */
function loafParts({ len, w, h, n = 2.2, flat = 0.2, round = 0.45, taper = 0.05, wob = 0, seed = 1, skin, cut, back = null, nu = 28, nv = 10 }) {
  const a = w / 2, b = h / (2 - flat), yc = h - b, e = 2 / n;
  const rl = back ? 0 : Math.min(len * 0.45, round * Math.min(w, h));
  const T = wob ? noiseTile(seed, 3, 2) : null;
  const fn = (u, v, out) => {
    const th = TAU * u, t = v * len;
    let s = 1 - taper * (1 - v);
    if (rl > 0 && t < rl) { const q = 1 - t / rl; s *= Math.sqrt(Math.max(0, 1 - q * q)); }
    if (T) s *= 1 + (nz(T, u, v * 0.35 + 0.1) - 0.5) * wob;
    out.set(a * s * spow(Math.cos(th), e), Math.max(0, yc + b * s * spow(Math.sin(th), e)), t - len / 2);
  };
  const ringAt = (v) => { const ring = []; for (let i = 0; i < nu; i++) { const p = new THREE.Vector3(); fn(i / nu, v, p); ring.push(p); } return ring; };
  const parts = [paramSurface(fn, nu, nv, skin, { closedU: true }), capGeo(ringAt(1), new THREE.Vector3(0, 0, 1), cut)];
  if (back) parts.push(capGeo(ringAt(0), new THREE.Vector3(0, 0, -1), back));
  return parts;
}
/**
 * Embutido a lo largo de una curva plana (XY): curve(v) → [cx, cy, tx, ty] (tangente unitaria).
 * Radio R con extremos redondeados (superelipse de exponente m) y sección achatada en Z (squash).
 */
function sausageGeo({ curve, R, m = 4, squash = 1, nu = 14, nv = 20, skin, wob = 0, seed = 1, vRep = 1 }) {
  const T = wob ? noiseTile(seed, 4, 2) : null;
  return paramSurface((u, v, out) => {
    const c = curve(v), th = TAU * u;
    let r = R * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * v - 1), m)), 1 / m);
    if (T) r *= 1 + (nz(T, u, v * vRep) - 0.5) * wob;
    const ct = Math.cos(th);
    out.set(c[0] - c[3] * r * ct, c[1] + c[2] * r * ct, r * squash * Math.sin(th));
  }, nu, nv, skin, { closedU: true });
}
/** Perfil por polilínea [[r, y], ...] parametrizado por longitud de arco: v → [r, y]. */
function polyProfile(pts) {
  const L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const tot = L[L.length - 1];
  return (v) => {
    const s = clamp(v, 0, 1) * tot;
    let i = 1;
    while (i < L.length - 1 && L[i] < s) i++;
    const t = (s - L[i - 1]) / Math.max(1e-9, L[i] - L[i - 1]);
    return [lerp(pts[i - 1][0], pts[i][0], t), lerp(pts[i - 1][1], pts[i][1], t)];
  };
}
/** Perfil de horma: base, canto redondeado (e), costado algo abombado (bulge), canto y tapa. De abajo hacia arriba. */
function wheelProfile(R, H, e = 0.012, bulge = 0.004) {
  const pts = [[0, 0], [R - e, 0]];
  for (let k = 1; k <= 4; k++) { const a = (k / 4) * (PI / 2); pts.push([R - e + e * Math.sin(a), e - e * Math.cos(a)]); }
  for (let k = 1; k < 6; k++) { const y = e + ((H - 2 * e) * k) / 6; pts.push([R + bulge * Math.sin((PI * y) / H), y]); }
  for (let k = 0; k <= 4; k++) { const a = (k / 4) * (PI / 2); pts.push([R - e + e * Math.cos(a), H - e + e * Math.sin(a)]); }
  pts.push([0, H]);
  return polyProfile(pts);
}
/** Sólido de revolución alrededor de Y: prof(v) → [r, y] de abajo hacia arriba; φ desde +Z hacia +X. */
function revolveGeo({ prof, phi0 = 0, phiLen = TAU, nu = 32, nv = 18, cell, ex = 1, ez = 1, off = null }) {
  return paramSurface((u, v, out) => {
    const p = prof(v), ph = phi0 + u * phiLen, o = off ? off(v) : null;
    out.set((o ? o[0] : 0) + p[0] * Math.sin(ph) * ex, p[1], (o ? o[1] : 0) + p[0] * Math.cos(ph) * ez);
  }, nu, nv, cell, { closedU: phiLen >= TAU - 1e-6 });
}
/** Horma (con una cuña sacada de ancho `gap` centrada en +Z) o cuña sola (span < 2π). */
function wheelParts({ R, H, e = 0.012, bulge = 0.004, phi0 = 0, span = TAU, rind, cut, nu = 36 }) {
  const prof = wheelProfile(R, H, e, bulge);
  const parts = [revolveGeo({ prof, phi0, phiLen: span, nu, nv: 18, cell: rind })];
  if (span < TAU - 1e-6) {
    const inner = subCell(cut, 0.16, 0.16, 0.84, 0.84);
    for (const [ph, sgn] of [[phi0, -1], [phi0 + span, 1]]) {
      const ring = [];
      for (let k = 0; k <= 22; k++) { const p = prof(k / 22); ring.push(new THREE.Vector3(p[0] * Math.sin(ph), p[1], p[0] * Math.cos(ph))); }
      const nrm = new THREE.Vector3(Math.cos(ph) * sgn, 0, -Math.sin(ph) * sgn);
      parts.push(capGeo(ring, nrm, inner, { uvAt: (i, p) => [Math.hypot(p.x, p.z) / R, p.y / H] }));
    }
  }
  return parts;
}
/** Caja de listón con la UV ajustada a UNA tabla de la textura M.woodSlats (veta vertical, sin la junta). */
function slatGeo(x0, y0, z0, x1, y1, z1, j, du) {
  const g = boxMinMax(x0, y0, z0, x1, y1, z1);
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
  const band = 0.085 * j + 0.0158, wB = 0.052;   // la textura repite tabla 70 mm + junta 15 mm (período 85 mm)
  for (let i = 0; i < uv.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i));
    let b;
    if (ay > 0.5) b = band + wB * 0.5;
    else if (ax > 0.5) b = band + wB * (0.15 + (0.7 * (z - z0)) / Math.max(1e-4, z1 - z0));
    else b = band + (wB * (x - x0)) / Math.max(1e-4, x1 - x0);
    uv.setXY(i, y + du, b);
  }
  uv.needsUpdate = true;
  return g;
}

// =====================================================================
// 5. PRODUCTOS (geometrías de fetas compartidas + armado en bandejas)
// =====================================================================
const LOAF = {
  jamon: { w: 0.175, h: 0.13, n: 2.6, flat: 0.32, round: 0.55, taper: 0.1, skin: 'jamonSkin', cut: 'jamonCut' },
  paleta: { w: 0.16, h: 0.115, n: 2.3, flat: 0.3, round: 0.6, taper: 0.12, wob: 0.14, skin: 'paletaSkin', cut: 'paletaCut' },
  salame: { w: 0.068, h: 0.068, n: 2, flat: 0.06, round: 0.5, taper: 0.02, skin: 'salameSkin', cut: 'salameCut', nu: 20, nv: 8 },
  mortadela: { w: 0.165, h: 0.165, n: 2, flat: 0.1, round: 0.32, taper: 0.03, skin: 'mortaSkin', cut: 'mortaCut', nu: 32 },
  bondiola: { w: 0.095, h: 0.085, n: 2.3, flat: 0.15, round: 0.6, taper: 0.08, wob: 0.12, skin: 'bondiolaSkin', cut: 'bondiolaCut', nu: 22 },
  maquina: { w: 0.11, h: 0.105, n: 7, flat: 0.02, round: 0, taper: 0, skin: 'maqRind', cut: 'maqCut', back: 'maqRind', nu: 32, nv: 4 },
};
const WEDGE = {
  reggianito: { R: 0.12, H: 0.075, span: 0.8, e: 0.01, bulge: 0.003, rind: 'reggRind', cut: 'reggCut' },
  pategras: { R: 0.11, H: 0.07, span: 0.72, e: 0.008, bulge: 0.004, rind: 'waxRed', cut: 'pategrasCut' },
  cremoso: { R: 0.105, H: 0.07, span: 0.85, e: 0.016, bulge: 0.006, rind: 'cremosoRind', cut: 'cremosoCut' },
};
/** Fetas (para instanciar): ovaladas / redondas con caída, o cuadradas (queso). Centradas, acostadas en XZ. */
const SLICE = {
  jamon: { a: 0.095, b: 0.062, t: 0.0018, drape: 0.004, cell: 'jamonCut', seg: 22, rings: 2 },
  morta: { a: 0.072, b: 0.072, t: 0.0022, drape: 0.005, cell: 'mortaCut', seg: 24, rings: 2 },
  salame: { a: 0.033, b: 0.033, t: 0.0028, drape: 0, cell: 'salameCut', seg: 16, rings: 1 },
};
function sliceGeo(kind) {
  return cachedGeo('feta:' + kind, () => {
    if (kind === 'queso') {
      const top = subCell(cellUV('maqCut'), 0.24, 0.24, 0.76, 0.76);
      const g = boxCells(-0.045, -0.0015, -0.045, 0.045, 0.0015, 0.045, { py: top, ny: top, all: cellUV('maqRind') });
      g.userData.name = 'feta-queso';
      return g;
    }
    const { a, b, t, drape, cell, seg, rings } = SLICE[kind];
    const cuv = cellUV(cell);
    const D = (x, z) => drape * (-0.55 * (x / a) * (x / a) + 0.25 * Math.sin((2.4 * x) / a + 0.6) * (1 - (z / b) * (z / b)));
    const nrm = (p, out, s) => {
      const e = 1e-4;
      out.set(-(D(p.x + e, p.z) - D(p.x - e, p.z)) / (2 * e), 1, -(D(p.x, p.z + e) - D(p.x, p.z - e)) / (2 * e)).normalize().multiplyScalar(s);
    };
    const polarUV = (u, v) => [0.5 + 0.5 * v * Math.cos(TAU * u), 0.5 + 0.5 * v * Math.sin(TAU * u)];
    const face = (y0, flip) => paramSurface((u, v, o) => {
      const x = a * v * Math.cos(TAU * u), z = b * v * Math.sin(TAU * u);
      o.set(x, y0 + D(x, z), z);
    }, seg, rings, cuv, { closedU: true, flip, uvFn: polarUV, normalFn: (u, v, p, out) => nrm(p, out, flip ? -1 : 1) });
    const edge = paramSurface((u, v, o) => {
      const x = a * Math.cos(TAU * u), z = b * Math.sin(TAU * u);
      o.set(x, lerp(-t / 2, t / 2, v) + D(x, z), z);
    }, seg, 1, cuv, {
      closedU: true, flip: true, uvFn: (u) => [0.5 + 0.49 * Math.cos(TAU * u), 0.5 + 0.49 * Math.sin(TAU * u)],
      normalFn: (u, v, p, out) => out.set(Math.cos(TAU * u) / a, 0, Math.sin(TAU * u) / b).normalize(),
    });
    return concat([face(t / 2, false), face(-t / 2, true), edge], 'feta-' + kind);
  });
}
/** Aceituna (eje largo en X), UV en la celda 'olive' (se tiñe por instancia). */
function oliveGeo() {
  return cachedGeo('aceituna', () => {
    const g = new THREE.SphereGeometry(0.0105, 7, 5);
    g.scale(0.8, 1, 0.8);
    g.rotateZ(PI / 2);
    mapUV(g, cellUV('olive'));
    g.userData.name = 'aceituna';
    return g;
  });
}
/** Hoja de papel de fiambrería apenas arrugada (centrada, apoyada en y = 0). */
function paperSheet(w, d, seed, cell) {
  const T = noiseTile(seed, 3, 3);
  return paramSurface((u, v, o) => {
    const edge = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2;
    const y = (nz(T, u, v) - 0.5) * 0.003 + smooth(0.75, 1, edge) * 0.004 * nz(T, u + 0.5, v);
    o.set((u - 0.5) * w, Math.max(0, y) + 0.0007, (0.5 - v) * d);
  }, 6, 5, cell);
}

/**
 * Bandeja con pestaña y reborde (fondo en y). Con `cell` usa UV 0..1 dentro de esa celda del atlas
 * (obligatorio si mat es el material del atlas: las UV en metros caerían en otras celdas).
 */
function addTray(S, mat, x0, z0, x1, z1, y, lip = 0.022, t = 0.0015, cell = null) {
  const bx = cell ? (a, b, c, d, e, f) => S.add(boxCells(a, b, c, d, e, f, { all: cell }), mat) : (a, b, c, d, e, f) => S.box(mat, a, b, c, d, e, f);
  bx(x0, y, z0, x1, y + t, z1);
  bx(x0, y, z0, x1, y + lip, z0 + t);
  bx(x0, y, z1 - t, x1, y + lip, z1);
  bx(x0, y, z0 + t, x0 + t, y + lip, z1 - t);
  bx(x1 - t, y, z0 + t, x1, y + lip, z1 - t);
  const r = 0.004, yr = y + lip - 0.003;   // reborde
  bx(x0 - r, yr, z0 - r, x1 + r, y + lip, z0 + 0.002);
  bx(x0 - r, yr, z1 - 0.002, x1 + r, y + lip, z1 + r);
  bx(x0 - r, yr, z0 + 0.002, x0 + 0.002, y + lip, z1 - 0.002);
  bx(x1 - 0.002, yr, z0 + 0.002, x1 + r, y + lip, z1 - 0.002);
}
/** Pieza tipo "pan" (jamón, salame, etc.) acostada con la cara de corte hacia +Z (girada ry). */
function addLoaf(P, kind, x, y, z, ry, len, over = {}) {
  const s = { ...LOAF[kind], ...over };
  const parts = loafParts({ ...s, len, seed: P.rand.int(1, 9999), skin: cellUV(s.skin), cut: cellUV(s.cut), back: s.back ? cellUV(s.back) : null });
  const m = mat4(x, y, z, ry);
  for (const g of parts) P.A.add(g.applyMatrix4(m), P.atlas);
  return s;
}
/** Cartelito de precio tipo pinche clavado en (x, y0, z), mirando a +Z (girado ry). */
function addTag(P, idx, x, y0, z, ry = 0, hgt = 0.07, tilt = 0.28) {
  const tw = 0.082, th = 0.041;
  const card = boxCells(-tw / 2, 0, -0.0008, tw / 2, th, 0.0008, { pz: cellUV('tag' + idx), all: cellUV('white') });
  P.A.add(xf(card, mat4(x, y0 + hgt, z, ry, -tilt)), P.atlas);
  P.S.add(cylBetween([x, y0 - 0.025, z], [x, y0 + hgt + 0.004, z], 0.0011, 5), P.ss);
}
/** Fetas en abanico sobre papel (jamón / mortadela). */
function addFan(P, kind, cx, y, zc, w, d) {
  const r = P.rand, S = SLICE[kind];
  const pw = Math.min(w - 0.03, 0.3), pd = Math.min(d - 0.02, 0.23);
  P.A.add(xf(paperSheet(pw, pd, r.int(1, 999), cellUV('paper')), mat4(cx, y, zc, r.range(-0.08, 0.08))), P.atlas);
  const fit = clamp((w - 0.04) / 0.31, 0.55, 1);                           // bandejas angostas: abanico más cerrado
  const n = kind === 'morta' ? 7 : 9, spread = (kind === 'morta' ? 1.5 : 1.8) * fit;
  const cd = S.a * 0.95, pivZ = zc - pd * 0.42;
  const geo = sliceGeo(kind), round = S.a === S.b;
  for (let i = 0; i < n; i++) {
    const a = ((n > 1 ? i / (n - 1) : 0.5) - 0.5) * spread + r.range(-0.04, 0.04);
    const yy = y + 0.003 + S.t / 2 + S.drape * 0.6 + i * 0.0024;
    // fetas redondas: giro propio al azar (cambia el dibujo); ovaladas: eje largo radial
    P.I.add(geo, P.atlas, trsSpin(cx + Math.sin(a) * cd, yy, pivZ + Math.cos(a) * cd, a - PI / 2, r.range(-0.02, 0.02), round ? r() * TAU : 0));
  }
}
/** Fetas en hilera (tejas) sobre papel: salame o queso. Cada feta apoya su lado +X en el papel. */
function addShingle(P, kind, cx, y, zc, w, d) {
  const r = P.rand;
  const pw = Math.min(w - 0.03, 0.3), pd = Math.min(d - 0.02, 0.23);
  P.A.add(xf(paperSheet(pw, pd, r.int(1, 999), cellUV('paper')), mat4(cx, y, zc, r.range(-0.06, 0.06))), P.atlas);
  const queso = kind === 'queso', size = queso ? 0.09 : SLICE.salame.a * 2, t = queso ? 0.003 : SLICE.salame.t;
  // paso · sen(inclinación) > espesor  =>  las fetas no se cruzan (cada una apoya sobre la anterior)
  const step = size * (queso ? 0.42 : 0.55), tilt = 0.12, n = Math.max(2, Math.floor((pw - 0.02 - size) / step) + 1);
  const yc = y + 0.0025 + (size / 2) * Math.sin(tilt) + t / 2;
  const geo = sliceGeo(kind);
  for (let row = 0; row < 2; row++) {
    const z = zc + (row - 0.5) * pd * 0.48, x0 = cx - (step * (n - 1)) / 2;
    for (let i = 0; i < n; i++) P.I.add(geo, P.atlas, trsSpin(x0 + i * step, yc, z + r.range(-0.003, 0.003), r.range(-0.04, 0.04), -tilt, queso ? 0 : r() * TAU));
  }
}
/** Fuente de acero con aceitunas verdes y negras en montículo. */
function addOlives(P, cx, y, zc, w, d) {
  const r = P.rand, bw = Math.min(w - 0.05, 0.2), bd = Math.min(d - 0.05, 0.14), bh = 0.042, t = 0.0015;
  const x0 = cx - bw / 2, x1 = cx + bw / 2, z0 = zc - bd / 2, z1 = zc + bd / 2;
  P.S.box(P.ss, x0, y, z0, x1, y + t, z1);
  P.S.box(P.ss, x0, y, z0, x1, y + bh, z0 + t); P.S.box(P.ss, x0, y, z1 - t, x1, y + bh, z1);
  P.S.box(P.ss, x0, y, z0, x0 + t, y + bh, z1); P.S.box(P.ss, x1 - t, y, z0, x1, y + bh, z1);
  const g = oliveGeo(), cols = [0x5f6b22, 0x6b7628, 0x55601c, 0x3b2a2c, 0x2b1f24];
  const sp = 0.02;
  for (let layer = 0; layer < 3; layer++) {
    const sh = 0.012 + layer * 0.024;
    for (let xx = x0 + sh; xx <= x1 - sh + 1e-6; xx += sp) {
      for (let zz = z0 + sh; zz <= z1 - sh + 1e-6; zz += sp * 0.86) {
        if (layer > 0 && r() < 0.12) continue;
        P.I.add(g, P.atlas, trs(xx + (layer % 2) * sp * 0.5 + r.range(-0.003, 0.003), y + t + 0.0085 + layer * 0.0145, zz + r.range(-0.003, 0.003), r() * TAU, 1, 1, 1, r.range(-0.3, 0.3)), r.pick(cols));
      }
    }
  }
  return y + t + 0.0085 + 2 * 0.0145;
}
/** Cuñas de queso con la punta hacia el cliente (+Z), sobre papel. */
function addWedges(P, cx, y, zc, w, d, list) {
  const r = P.rand;
  P.A.add(xf(paperSheet(Math.min(w - 0.03, 0.3), Math.min(d - 0.02, 0.23), r.int(1, 999), cellUV('paper')), mat4(cx, y, zc, r.range(-0.06, 0.06))), P.atlas);
  const spacing = Math.min(0.095, (w - 0.08) / Math.max(1, list.length - 1));
  list.forEach((kind, i) => {
    const s = WEDGE[kind];
    const parts = wheelParts({ R: s.R, H: s.H, e: s.e, bulge: s.bulge, phi0: PI - s.span / 2, span: s.span, rind: cellUV(s.rind), cut: cellUV(s.cut), nu: 6 });
    const m = mat4(cx + (i - (list.length - 1) / 2) * spacing, y + 0.001, zc + s.R / 2 - 0.01, r.range(-0.3, 0.3));
    for (const g of parts) P.A.add(g.applyMatrix4(m), P.atlas);
  });
}
/** Horma con una cuña sacada (abertura hacia +Z). */
function addWheel(P, x, y, z, s, gap, ry = 0) {
  const parts = wheelParts({ R: s.R, H: s.H, e: s.e, bulge: s.bulge, phi0: gap / 2, span: TAU - gap, rind: cellUV(s.rind), cut: cellUV(s.cut), nu: 36 });
  const m = mat4(x, y, z, ry);
  for (const g of parts) P.A.add(g.applyMatrix4(m), P.atlas);
}

/** Qué va en cada par de bandejas (atrás: pieza entera con pinche; adelante: fetas, aceitunas o cuñas). */
const SLOT = {
  jamon(P, cx, w, y, b0, b1, f0, f1) {
    const zc = (b0 + b1) / 2, len = Math.min(0.25, b1 - b0 - 0.03);
    const s = addLoaf(P, 'jamon', cx + P.rand.range(-0.015, 0.015), y, zc, P.rand.range(-0.1, 0.1), len);
    addTag(P, TAG.jamon, cx + 0.03, y + s.h - 0.012, zc + len * 0.25);
    addFan(P, 'jamon', cx, y, (f0 + f1) / 2, w, f1 - f0);
  },
  paleta(P, cx, w, y, b0, b1, f0, f1) {
    const zc = (b0 + b1) / 2, len = Math.min(0.22, b1 - b0 - 0.04);
    const s = addLoaf(P, 'paleta', cx, y, zc, P.rand.range(-0.15, 0.15), len);
    addTag(P, TAG.paleta, cx - 0.03, y + s.h - 0.012, zc + len * 0.25);
    const top = addOlives(P, cx, y, (f0 + f1) / 2, w, f1 - f0);
    addTag(P, TAG.aceitunas, cx + 0.06, top - 0.01, (f0 + f1) / 2 - 0.03, 0, 0.05);
  },
  salame(P, cx, w, y, b0, b1, f0, f1) {
    const zc = (b0 + b1) / 2, len = Math.min(0.24, b1 - b0 - 0.03), n = w > 0.3 ? 3 : 2, sp = 0.08;
    for (let i = 0; i < n; i++) {
      const l = i === Math.floor(n / 2) ? len * 0.7 : len;
      addLoaf(P, 'salame', cx + (i - (n - 1) / 2) * sp, y, zc + (len - l) / 2 + P.rand.range(-0.01, 0.01), P.rand.range(-0.05, 0.05), l);
    }
    addTag(P, TAG.salame, cx, y + LOAF.salame.h - 0.01, zc + len * 0.2);
    addShingle(P, 'salame', cx, y, (f0 + f1) / 2, w, f1 - f0);
  },
  mortadela(P, cx, w, y, b0, b1, f0, f1) {
    const zc = (b0 + b1) / 2, len = Math.min(0.22, b1 - b0 - 0.04);
    const both = P.extraBondiola && w > 0.29, xm = both ? cx - 0.06 : cx;     // sin bandeja propia, la bondiola va al lado
    const s = addLoaf(P, 'mortadela', xm, y, zc, P.rand.range(-0.08, 0.08), len, both ? { w: 0.15, h: 0.15 } : {});
    P.S.add(cylZ(0.006, 0.018, xm, y + s.h / 2, zc - len / 2 - 0.004, 8), P.ss);   // grapa de la punta
    addTag(P, TAG.mortadela, xm + 0.035, y + s.h - 0.01, zc + len * 0.25);
    if (both) {
      const lb = Math.min(0.22, b1 - b0 - 0.04);
      addLoaf(P, 'bondiola', cx + 0.08, y, zc, P.rand.range(-0.06, 0.06), lb);
      addTag(P, TAG.bondiola, cx + 0.08, y + LOAF.bondiola.h - 0.01, zc + lb * 0.2, 0, 0.11);
    }
    addFan(P, 'morta', cx, y, (f0 + f1) / 2, w, f1 - f0);
  },
  bondiola(P, cx, w, y, b0, b1, f0, f1) {
    const zc = (b0 + b1) / 2, len = Math.min(0.25, b1 - b0 - 0.03);
    addLoaf(P, 'bondiola', cx - 0.055, y, zc, P.rand.range(-0.12, 0.02), len);
    addLoaf(P, 'bondiola', cx + 0.06, y, zc - 0.01, P.rand.range(-0.02, 0.14), len * 0.8);
    addTag(P, TAG.bondiola, cx - 0.05, y + LOAF.bondiola.h - 0.01, zc + len * 0.25);
    addWedges(P, cx, y, (f0 + f1) / 2, w, f1 - f0, ['reggianito', 'pategras', 'reggianito']);
    addTag(P, TAG.reggianito, cx + 0.1, y + 0.05, (f0 + f1) / 2 - 0.04, 0, 0.05);
  },
  maquina(P, cx, w, y, b0, b1, f0, f1) {
    const zc = (b0 + b1) / 2, len = Math.min(0.2, b1 - b0 - 0.05);
    addLoaf(P, 'maquina', cx - 0.03, y, zc, P.rand.range(-0.08, 0.08), len);
    addTag(P, TAG.maquina, cx - 0.03, y + LOAF.maquina.h - 0.01, zc + len * 0.25);
    addShingle(P, 'queso', cx, y, (f0 + f1) / 2, w, f1 - f0);
  },
  cremoso(P, cx, w, y, b0, b1, f0, f1) {
    const zc = (b0 + b1) / 2, s = { R: Math.min(0.11, (b1 - b0) / 2 - 0.02), H: 0.085, e: 0.018, bulge: 0.006, rind: 'cremosoRind', cut: 'cremosoCut' };
    addWheel(P, cx, y, zc, s, 0.9, P.rand.range(-0.1, 0.1));
    addTag(P, TAG.cremoso, cx - 0.05, y + s.H - 0.008, zc - 0.02);
    // sin bandeja de bondiola, las cuñas de reggianito y pategrás vienen acá
    addWedges(P, cx, y, (f0 + f1) / 2, w, f1 - f0, P.mixedWedges ? ['reggianito', 'cremoso', 'pategras'] : ['cremoso', 'cremoso']);
    if (P.mixedWedges) addTag(P, TAG.reggianito, cx - 0.085, y + 0.045, (f0 + f1) / 2 - 0.04, 0, 0.05);
  },
};
/**
 * Elige los productos según la cantidad de bandejas (fiambres a la izquierda, quesos a la derecha).
 * Con 6 bandejas (vitrina de 2,4 m) entra todo: la bondiola comparte bandeja con la mortadela y
 * las cuñas de reggianito/pategrás van junto a las de cremoso.
 */
function pickSlots(n) {
  const order = ['jamon', 'paleta', 'mortadela', 'salame', 'bondiola', 'maquina', 'cremoso'];
  const prio = ['jamon', 'salame', 'maquina', 'mortadela', 'cremoso', 'paleta', 'bondiola'];
  const chosen = prio.slice(0, Math.min(n, 7)).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  for (let i = 7; i < n; i++) chosen.push(order[i % 7]);
  return chosen;
}

// =====================================================================
// 6. VITRINA REFRIGERADA DE VIDRIO CURVO
// =====================================================================
/**
 * Vitrina de fiambrería de vidrio curvo (largo sobre X, cliente en +Z, empleado en −Z).
 * userData: { size: {w,h,d}, lights: [rect LED], glow: material emisivo del LED,
 *             deckY, ledgeY, transparent: [mallas de vidrio/acrílico] }.
 */
export function makeDeliCase(M, { length = 2.4, h = 1.28, d = 0.95, seed = 21 } = {}) {
  M = safeM(M);
  const L = Math.max(0.9, length), H = clamp(h, 1.1, 1.6), D = clamp(d, 0.75, 1.25);
  const rand = rnd(seed);
  const group = new THREE.Group();
  group.name = 'vitrinaFiambreria';
  const B = new Batcher(), FX = new Batcher({ cast: false, receive: false }), A = new Batcher();
  const I = new Instancer('vitrina-fetas');
  const atlas = deliAtlas(M), glass = glassMat(M), acr = acrylicMat(M), led = ledMat(M);
  const ss = M.stainless, blk = M.plasticBlack, alu = M.aluminumGrey, wood = M.woodSlats;

  // ---- cotas del perfil (corte en Z-Y)
  const xL = -L / 2, xR = L / 2, zF = D / 2, zB = -D / 2;
  const kickH = 0.11, kickIn = 0.055, tE = 0.035;                      // zócalo y cabeceras
  const yDeck = clamp(H - 0.43, 0.72, 1.05);                           // piso de exhibición (~0,85)
  const yRail = yDeck + 0.02, yLedge = yDeck + 0.07, yTop = H - 0.03;
  const zGlass = zF - 0.04, zRear = zB + 0.235;                        // pie del vidrio / plano de las puertas
  const Rz = clamp((zGlass - zRear) * 0.55, 0.28, 0.5), Ry = yTop - yRail, zArc = zGlass - Rz;
  const xi0 = xL + tE, xi1 = xR - tE, xg0 = xL + tE / 2, xg1 = xR - tE / 2;
  const arc = (t) => { const a = (t * PI) / 2; return [zArc + Rz * Math.cos(a), yRail + Ry * Math.sin(a)]; };   // [z, y]
  const tL = (2 / PI) * Math.asin(clamp((yLedge - yRail) / Ry, 0, 1));                                       // arco a la altura de la mesada

  // ---- base: zócalo negro rehundido + cabeceras con canto redondeado (el vidrio curvo se embute en ellas)
  B.box(blk, xL + kickIn, 0, zB + kickIn, xR - kickIn, kickH, zF - kickIn);
  for (const xc of [xL + tE / 2, xR - tE / 2]) B.add(rbox(tE, yLedge - kickH, D, xc, (kickH + yLedge) / 2, 0, 0.012), blk);
  // frente: fondo negro, listones de roble verticales, zócalo de acero y paragolpes redondeado
  const yS0 = kickH + 0.022, yS1 = yRail - 0.045;
  B.box(blk, xi0, kickH, zF - 0.05, xi1, yS1, zF - 0.026);
  B.box(ss, xi0, kickH, zF - 0.03, xi1, yS0, zF - 0.004);
  const pitch = 0.085, sw = 0.07;
  const nS = Math.max(1, Math.floor((xi1 - xi0 - 0.012 + (pitch - sw)) / pitch));
  const m0 = (xi1 - xi0 - (nS * pitch - (pitch - sw))) / 2;
  for (let k = 0; k < nS; k++) {
    const x0 = xi0 + m0 + k * pitch;
    B.add(slatGeo(x0, yS0, zF - 0.026, x0 + sw, yS1, zF - 0.008, rand.int(0, 11), rand.range(0, 3)), wood);
  }
  B.box(ss, xi0, yS1, zF - 0.05, xi1, yRail, zF - 0.0225);
  B.add(cylX(0.0225, xi1 - xi0, 0, yRail - 0.0225, zF - 0.0225, 18), ss);

  // ---- interior: piso de acero, rejilla de retorno de aire, canal del vidrio, contrafrente
  B.box(ss, xi0, yDeck - 0.02, zRear, xi1, yDeck, zGlass + 0.004);
  B.box(blk, xi0, yDeck, zGlass - 0.07, xi1, yDeck + 0.003, zGlass - 0.012);
  for (let x = xi0 + 0.03; x < xi1 - 0.05; x += 0.04) B.box(ss, x, yDeck + 0.003, zGlass - 0.064, x + 0.02, yDeck + 0.0036, zGlass - 0.018);
  B.box(alu, xi0, yRail - 0.008, zGlass - 0.012, xi1, yRail + 0.01, zGlass + 0.012);
  B.box(ss, xi0, yDeck - 0.02, zRear - 0.016, xi1, yLedge - 0.025, zRear);
  // ---- lado empleado: mesada de servicio con canto redondeado y reserva con puertas
  // (3 mm por encima del canto de las cabeceras: sin caras coplanares que parpadeen)
  B.box(ss, xL, yLedge - 0.027, zB + 0.015, xR, yLedge + 0.003, zRear + 0.016);
  B.add(cylX(0.015, L, 0, yLedge - 0.012, zB + 0.015, 16), ss);
  const zR = zB + 0.017;                                                     // frente de la reserva (rehundido bajo la mesada)
  B.box(ss, xi0, kickH, zR, xi1, yLedge - 0.026, zR + 0.02);
  const nRes = Math.max(1, Math.round((xi1 - xi0) / 0.8)), rw = (xi1 - xi0) / nRes;
  for (let k = 0; k < nRes; k++) {
    const a = xi0 + k * rw;
    if (k > 0) B.box(blk, a - 0.002, kickH + 0.02, zR - 0.001, a + 0.002, yLedge - 0.05, zR + 0.001);
    B.box(alu, a + rw * 0.3, yLedge - 0.1, zR - 0.016, a + rw * 0.7, yLedge - 0.085, zR - 0.006);
    for (const xx of [a + rw * 0.3 + 0.01, a + rw * 0.7 - 0.01]) B.box(alu, xx - 0.006, yLedge - 0.1, zR - 0.006, xx + 0.006, yLedge - 0.085, zR);
  }
  for (let i = 0; i < 6; i++) { const y = kickH + 0.03 + i * 0.022; B.box(blk, xi0 + 0.06, y, zR - 0.002, xi0 + 0.42, y + 0.01, zR + 0.001); }   // rejilla del equipo de frío

  // ---- puertas corredizas de acrílico entre la mesada y el cabezal
  B.box(alu, xi0, yLedge, zRear - 0.024, xi1, yLedge + 0.012, zRear + 0.004);
  const yD0 = yLedge + 0.013, yD1 = yTop - 0.063;
  const nBay = Math.max(1, Math.round((xi1 - xi0) / 1.2)), bw = (xi1 - xi0) / nBay;
  for (let k = 0; k < nBay; k++) {
    const a = xi0 + k * bw, pw = bw / 2 + 0.02;
    const open = rand() < 0.55 ? rand.range(0.05, Math.max(0.06, bw / 2 - 0.1)) : 0;
    for (const [px0, pz] of [[a + open, -0.017], [a + bw - pw, -0.007]]) {
      const x0 = clamp(px0, a, a + bw - pw), x1 = x0 + pw;
      FX.box(acr, x0, yD0, zRear + pz - 0.003, x1, yD1, zRear + pz + 0.003);
      const hx = pz < -0.01 ? x1 - 0.014 : x0 + 0.002;   // perfil-manija del lado del empleado
      B.box(alu, hx, yD0, zRear + pz - 0.009, hx + 0.012, yD1, zRear + pz - 0.003);
    }
  }
  // ---- cabezal trasero, perfil superior delantero y tira LED
  B.box(alu, xL, yTop - 0.062, zRear - 0.03, xR, H, zRear + 0.022);
  B.box(alu, xg0, yTop - 0.016, zArc - 0.013, xg1, yTop + 0.006, zArc + 0.013);
  FX.box(led, xi0 + 0.04, yTop - 0.019, zArc - 0.007, xi1 - 0.04, yTop - 0.016, zArc + 0.007);

  // ---- vidrios (sin sombra): frente curvo, techo y laterales con perfiles
  FX.add(paramSurface((u, v, o) => { const p = arc(v); o.set(lerp(xg0, xg1, u), p[1], p[0]); }, 1, 28, FULL), glass);
  FX.add(quadY(xg0, zRear - 0.028, xg1, zArc, yTop), glass);
  const yG0 = yLedge - 0.004, side = [[arc(tL)[0], yG0]];                       // vidrio lateral: desde el canto de la cabecera
  for (let i = 1; i <= 16; i++) side.push(arc(lerp(tL, 1, i / 16)));
  side.push([zRear - 0.028, yTop], [zRear - 0.028, yG0]);
  for (const x of [xg0, xg1]) {
    FX.add(polyX(side, x), glass);
    for (let i = 0; i < 16; i++) { const p = arc(lerp(tL, 1, i / 16)), q = arc(lerp(tL, 1, (i + 1) / 16)); B.add(boxBetween([x, p[1], p[0]], [x, q[1], q[0]], 0.024, 0.014), alu); }
    B.add(boxBetween([x, yTop, zArc], [x, yTop, zRear - 0.03], 0.024, 0.014), alu);
  }

  // ---- bandejas y productos (atrás: piezas con pinche; adelante: fetas, aceitunas, cuñas)
  const px0 = xi0 + 0.025, px1 = xi1 - 0.025;
  const nSlot = Math.max(1, Math.round((px1 - px0) / 0.335)), sW = (px1 - px0) / nSlot;   // 2,4 m → 7 bandejas · 2,05 m → 6
  const zb0 = zRear + 0.03, zf1 = zGlass - 0.075, zMid = lerp(zb0, zf1, 0.53), yT = yDeck + 0.0005;
  const kinds = pickSlots(nSlot);
  const P = { A, S: B, I, atlas, rand, ss, extraBondiola: !kinds.includes('bondiola'), mixedWedges: !kinds.includes('bondiola') };
  kinds.forEach((kind, k) => {
    const x0 = px0 + k * sW + 0.008, x1 = px0 + (k + 1) * sW - 0.008;
    addTray(B, ss, x0, zb0, x1, zMid - 0.008, yT);
    addTray(B, ss, x0, zMid + 0.008, x1, zf1, yT);
    SLOT[kind](P, (x0 + x1) / 2, x1 - x0, yT + 0.0015, zb0 + 0.005, zMid - 0.013, zMid + 0.013, zf1 - 0.005);
  });

  const fx = FX.build('vitrina-vidrio');
  group.add(B.build('vitrina'), A.build('vitrina-fiambres'), fx);
  I.build(group);
  const transparent = [];
  fx.traverse((o) => { if (o.isMesh && o.material.transparent) transparent.push(o); });
  group.userData = {
    type: 'deliCase', size: { w: L, h: H, d: D }, deckY: yDeck, ledgeY: yLedge,
    glow: led, transparent,
    lights: [{ type: 'rect', pos: [0, yTop - 0.022, zArc], w: Math.max(0.2, xi1 - xi0 - 0.1), h: 0.035, color: '#e8f0ff', intensity: 30, distance: 1.2, target: [0, yDeck, zArc + 0.25] }],
  };
  return group;
}

// =====================================================================
// 7. CORTADORA DE FIAMBRE A GRAVEDAD
// =====================================================================
/**
 * Cortadora profesional (cuchilla Ø 300 mm), operario en +Z. Huella 0,62 × 0,50 m, alto ~0,46.
 * userData.blade: Object3D que gira con blade.rotation.y (su Y local es el eje de la cuchilla).
 * userData.carriage: Object3D que se desplaza: carriage.position = carriageHome + carriageAxis · s,
 * con s ∈ [0, carriageTravel] (carrera de corte).
 */
export function makeSlicer(M, { seed = 22 } = {}) {
  M = safeM(M);
  const rand = rnd(seed);
  const group = new THREE.Group();
  group.name = 'cortadoraFiambre';
  const paint = bodyPaint(M, rand() < 0.75 ? '#b3141c' : '#ecebe6', 0.36);
  const alu = M.aluminumGrey, chrome = M.chrome, ss = M.stainless, blk = M.plasticBlack, atlas = deliAtlas(M);
  const B = new Batcher();
  const BETA = 0.38, RB = 0.15;                                       // inclinación del plano de la cuchilla y radio
  const C = new THREE.Vector3(-0.07, 0.245, -0.06);                   // centro de la cuchilla
  const N = new THREE.Vector3(0, Math.sin(BETA), Math.cos(BETA));     // eje de la cuchilla (hacia el operario)
  const pivM = new THREE.Matrix4().makeRotationX(PI / 2 - BETA).setPosition(C.x, C.y, C.z);   // cuchilla en el plano XZ local, eje = Y
  const trayM = new THREE.Matrix4().makeRotationX(-BETA).setPosition(C.x, C.y, C.z);         // x: X · y: arriba en el plano · z: eje

  // ---- base con patas de goma
  for (const [px, pz] of [[-0.25, -0.19], [0.25, -0.19], [-0.25, 0.17], [0.25, 0.17]]) B.add(cylY(0.024, 0.02, 0.018, px, 0, pz, 12), blk);
  B.add(rbox(0.58, 0.075, 0.46, 0, 0.0555, -0.008, 0.022), paint);
  // ---- cuerpo del motor detrás de la cuchilla (inclinado con ella)
  B.add(xf(rbox(0.32, 0.085, 0.31, 0.03, -0.055, 0.035, 0.03), pivM), paint);
  // ---- protector de la cuchilla (abierto abajo, donde corta), tapa central y afilador
  B.add(xf(ringSector(RB + 0.002, RB + 0.012, -0.016, 0.012, PI / 3, (4 * PI) / 3, 40), pivM), alu);
  B.add(xf(ringSector(RB - 0.012, RB + 0.012, 0.008, 0.013, PI / 3, (4 * PI) / 3, 40), pivM), alu);
  B.add(xf(cylY(0.079, 0.072, 0.014, 0, 0.004, 0, 32), pivM), alu);
  B.add(xf(cylY(0.02, 0.017, 0.022, 0, 0.018, 0, 16), pivM), blk);
  B.add(xf(rbox(0.09, 0.06, 0.05, 0, 0, -(RB + 0.033), 0.012), pivM), alu);
  B.add(xf(cylBetween([0, 0, -(RB + 0.057)], [0, 0, -(RB + 0.078)], 0.011, 12), pivM), blk);
  // ---- plato regulador de espesor (a la derecha de la cuchilla, apenas delante de su plano)
  B.add(xf(boxMinMax(RB + 0.006, 0.003, -0.05, RB + 0.17, 0.009, 0.135), pivM), alu);
  // ---- guía del carro, soportes y perilla graduada de espesor
  B.add(cylX(0.009, 0.56, 0, 0.112, 0.15, 14), chrome);
  for (const s of [-1, 1]) B.box(paint, s * 0.28 - 0.012, 0.093, 0.13, s * 0.28 + 0.012, 0.125, 0.17);
  B.add(cylZ(0.04, 0.006, -0.17, 0.056, 0.225, 28), alu);
  B.add(cylZ(0.031, 0.022, -0.17, 0.056, 0.239, 24), blk);
  B.box(alu, -0.172, 0.074, 0.25, -0.168, 0.082, 0.2515);           // marca de la perilla
  group.add(B.build('cortadora'));

  // ---- cuchilla (gira): disco pulido, bisel satinado y tornillos
  const pivot = new THREE.Group();
  pivot.name = 'cortadora-eje';
  pivot.position.copy(C);
  pivot.rotation.x = PI / 2 - BETA;
  const blade = new THREE.Group();
  blade.name = 'cuchilla';
  const BB = new Batcher();
  BB.add(cylY(RB, RB, 0.003, 0, -0.0015, 0, 64), chrome);
  BB.add(annulusGeo(RB - 0.016, RB - 0.001, 0.0016, 64), ss);
  for (let k = 0; k < 3; k++) { const a = (k * TAU) / 3 + 0.3; BB.add(cylY(0.0065, 0.0065, 0.004, Math.sin(a) * 0.094, 0.001, Math.cos(a) * 0.094, 10), ss); }
  blade.add(BB.build('cuchilla'));
  pivot.add(blade);
  group.add(pivot);

  // ---- carro (se desplaza sobre la guía) con el producto apoyado contra el plato regulador
  const carriage = new THREE.Group();
  carriage.name = 'carro';
  const CB = new Batcher();
  const T = (g) => xf(g, trayM);
  const prodLen = 0.19, xp = 0.2;                                    // producto: largo y centro (x relativo a la cuchilla)
  CB.add(T(boxMinMax(0.1, -0.118, 0.006, 0.3, -0.111, 0.235)), alu);  // bandeja inclinada
  CB.add(T(boxMinMax(0.3, -0.118, 0.006, 0.308, -0.03, 0.235)), alu); // pared lateral
  CB.add(T(cylBetween([0.27, -0.035, 0.02], [0.27, -0.035, 0.232], 0.0055, 10)), alu);   // varilla del empujador
  CB.add(T(boxMinMax(0.262, -0.111, 0.014, 0.278, -0.03, 0.026)), alu);
  CB.add(T(boxMinMax(0.262, -0.111, 0.226, 0.278, -0.03, 0.238)), alu);
  const zP = 0.01 + prodLen + 0.004;
  CB.add(T(boxMinMax(0.25, -0.05, zP, 0.29, -0.02, zP + 0.026)), alu);                  // carrito del empujador
  CB.add(T(boxMinMax(xp - 0.03, -0.1, zP, 0.27, -0.045, zP + 0.01)), alu);              // placa que empuja
  CB.add(T(cylBetween([0.27, -0.02, zP + 0.013], [0.27, 0.018, zP + 0.013], 0.013, 14)), blk);
  CB.add(T(cylBetween([xp, -0.114, 0.232], [xp, -0.114, 0.26], 0.007, 10)), alu);       // manija del carro
  CB.add(T(cylBetween([xp, -0.114, 0.255], [xp, -0.114, 0.285], 0.017, 16)), blk);
  CB.box(alu, 0.07, 0.099, 0.128, 0.19, 0.126, 0.172);                                  // corredera sobre la guía
  CB.box(alu, 0.115, 0.126, 0.138, 0.145, 0.207, 0.162);                                // columna hasta la bandeja
  const ham = rand() < 0.35;
  const parts = loafParts({ ...(ham ? { ...LOAF.jamon, w: 0.12, h: 0.1 } : LOAF.salame), len: prodLen, seed: seed + 5, skin: cellUV(ham ? 'jamonSkin' : 'salameSkin'), cut: cellUV(ham ? 'jamonCut' : 'salameCut') });
  const pm = new THREE.Matrix4().makeRotationY(PI).setPosition(xp, -0.111, 0.01 + prodLen / 2);   // corte hacia la cuchilla
  for (const g of parts) CB.add(T(xf(g, pm)), atlas);
  carriage.add(CB.build('carro'));
  group.add(carriage);

  group.userData = {
    type: 'slicer', size: { w: 0.62, h: 0.46, d: 0.5 }, product: ham ? 'jamon' : 'salame',
    blade, bladeAxis: N.clone(), bladeCenter: C.clone(),
    carriage, carriageAxis: new THREE.Vector3(-1, 0, 0), carriageTravel: 0.3, carriageHome: carriage.position.clone(),
    lights: [],
  };
  return group;
}

// =====================================================================
// 8. BALANZA ELECTRÓNICA CON IMPRESORA DE ETIQUETAS
// =====================================================================
const SEG7 = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '' };
/** Dígito de 7 segmentos (con segmentos apagados tenues y punto decimal). */
function seg7(ctx, x, y, w, h, ch, dp, on, off) {
  const t = w * 0.18, g = t * 0.14, sl = 0.1;
  const P = (px, py) => [x + px + (h - py) * sl, y + py];
  const hs = (yy) => [P(t / 2 + g, yy), P(t + g, yy - t / 2), P(w - t - g, yy - t / 2), P(w - t / 2 - g, yy), P(w - t - g, yy + t / 2), P(t + g, yy + t / 2)];
  const vs = (xx, y0, y1) => [P(xx, y0 + g), P(xx + t / 2, y0 + t / 2 + g), P(xx + t / 2, y1 - t / 2 - g), P(xx, y1 - g), P(xx - t / 2, y1 - t / 2 - g), P(xx - t / 2, y0 + t / 2 + g)];
  const S = { a: hs(t / 2), g: hs(h / 2), d: hs(h - t / 2), f: vs(t / 2, t / 2, h / 2), b: vs(w - t / 2, t / 2, h / 2), e: vs(t / 2, h / 2, h - t / 2), c: vs(w - t / 2, h / 2, h - t / 2) };
  const lit = SEG7[ch] || '';
  const draw = (pts) => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath(); ctx.fill(); };
  ctx.shadowBlur = 0;
  ctx.fillStyle = off;
  for (const k of 'abcdefg') if (!lit.includes(k)) draw(S[k]);
  ctx.shadowColor = on; ctx.shadowBlur = t * 0.9; ctx.fillStyle = on;
  for (const k of 'abcdefg') if (lit.includes(k)) draw(S[k]);
  const dpP = P(w + t * 0.45, h - t / 2);
  ctx.fillStyle = dp ? on : off; ctx.shadowBlur = dp ? t * 0.9 : 0;
  ctx.beginPath(); ctx.arc(dpP[0], dpP[1], t * 0.5, 0, TAU); ctx.fill();
  ctx.shadowBlur = 0;
}
/** Número → dígitos alineados a la derecha en n posiciones (baja decimales si no entra). */
function fmtDigits(v, dec, n) {
  for (let dd = dec; dd >= 0; dd--) {
    const s = Math.max(0, v).toFixed(dd), out = [];
    for (const ch of s) { if (ch === '.') { if (out.length) out[out.length - 1].dp = true; } else out.push({ ch, dp: false }); }
    if (out.length <= n) { while (out.length < n) out.unshift({ ch: ' ', dp: false }); return out; }
  }
  return Array.from({ length: n }, () => ({ ch: '-', dp: false }));
}
/** Display de la balanza: PESO / PRECIO / IMPORTE con dígitos de 7 segmentos emisivos. */
function drawScaleDisplay(ctx, W, H, kg, price) {
  const total = kg * price;
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#040706'; ctx.fillRect(0, 0, W, H);
  const gr = ctx.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, 'rgba(255,255,255,0.05)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.02)');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
  const green = '#3cff7a', red = '#ff4a32';
  const fields = [
    { label: 'PESO kg', d: fmtDigits(kg, 3, 5), col: green, off: 'rgba(60,255,122,0.07)', w: 0.29 },
    { label: 'PRECIO $/kg', d: fmtDigits(price, 0, 6), col: green, off: 'rgba(60,255,122,0.07)', w: 0.32 },
    { label: 'IMPORTE $', d: fmtDigits(total, 2, 7), col: red, off: 'rgba(255,74,50,0.07)', w: 0.39 },
  ];
  let x = W * 0.012;
  for (const f of fields) {
    const fw = W * f.w - W * 0.012;
    ctx.fillStyle = 'rgba(150,170,160,0.8)'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.font = `600 ${Math.round(H * 0.13)}px ${F_SANS}`;
    ctx.fillText(f.label, x + fw * 0.04, H * 0.07);
    const n = f.d.length, dh = H * 0.56, dw = Math.min(dh * 0.5, (fw * 0.9) / n / 1.25), step = dw * 1.25;
    const x0 = x + fw - step * n - fw * 0.02;
    for (let i = 0; i < n; i++) seg7(ctx, x0 + i * step, H * 0.32, dw, dh, f.d[i].ch, f.d[i].dp, f.col, f.off);
    x += W * f.w;
    if (x < W * 0.99) { ctx.fillStyle = 'rgba(120,140,130,0.25)'; ctx.fillRect(x - W * 0.008, H * 0.1, 2, H * 0.8); }
  }
}
/** Teclado de PLU + numérico (textura estática, cacheada por M). */
function keypadMat(M) {
  return once(M, 'teclado', () => {
    const tex = canvasTex(M, 512, 256, (ctx, W, H) => {
      ctx.fillStyle = '#34383b'; ctx.fillRect(0, 0, W, H);
      const plu = ['JAMÓN', 'PALETA', 'CRUDO', 'SALAME', 'MORTAD.', 'BONDIOLA', 'MÁQUINA', 'CREMOSO', 'REGGIAN.', 'PATEGRÁS', 'AZUL', 'P. SALUT',
        'ACEITUNA', 'LOMO', 'PANCETA', 'SALCHICH.', 'MATAMBRE', 'ARROLL.', 'PICADA', 'PATÉ', 'LEBERW.', 'SALAMÍN', 'QUESO R.', 'VARIOS'];
      const key = (x, y, w, h, fill, label, col, px) => {
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; rrect(ctx, x + 1, y + 2, w, h, 4); ctx.fill();
        ctx.fillStyle = fill; rrect(ctx, x, y, w, h, 4); ctx.fill();
        ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        fitText(ctx, label, '700', F_COND, w * 0.86, px);
        ctx.fillText(label, x + w / 2, y + h / 2 + 1);
      };
      const kw = 50, kh = 44, g = 5, x0 = 10, y0 = 12;
      plu.forEach((p, i) => key(x0 + (i % 6) * (kw + g), y0 + Math.floor(i / 6) * (kh + g), kw, kh, '#dfe2e4', p, '#1d1f21', 13));
      const nums = ['7', '8', '9', '4', '5', '6', '1', '2', '3', 'C', '0', '.'];
      const nx = x0 + 6 * (kw + g) + 12;
      nums.forEach((p, i) => key(nx + (i % 3) * (40 + g), y0 + Math.floor(i / 3) * (kh + g), 40, kh, p === 'C' ? '#d9534f' : '#f2f2f0', p, p === 'C' ? '#fff' : '#1d1f21', 26));
      const fx = nx + 3 * (40 + g) + 6;
      [['TARA', '#5b7fa6'], ['CERO', '#7d8790'], ['X', '#7d8790'], ['IMPR.', '#4f9a5b']].forEach(([p, c], i) => key(fx, y0 + i * (kh + g), W - fx - 8, kh, c, p, '#fff', 15));
    });
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0 });
    m.name = 'balanza:teclado';
    return m;
  });
}
/**
 * Balanza comercial con impresora de etiquetas: cliente en +Z, empleado (teclado) en −Z.
 * userData.setWeight(kg, precio) redibuja los dos displays (misma textura).
 */
export function makeDeliScale(M, { seed = 23 } = {}) {
  M = safeM(M);
  const rand = rnd(seed);
  const group = new THREE.Group();
  group.name = 'balanzaFiambreria';
  const B = new Batcher(), DB = new Batcher({ cast: false });
  const body = M.plasticWhite, blk = M.plasticBlack, ss = M.stainless;
  const W = 0.455, Dp = 0.44, yF = 0.012, yB = yF + 0.09;
  const bx0 = -W / 2, bx1 = bx0 + 0.34, cx = (bx0 + bx1) / 2, px0 = bx1 + 0.005, px1 = W / 2, z0 = -Dp / 2, z1 = Dp / 2;
  // ---- cuerpo, pies, plato de acero
  for (const [x, z] of [[bx0 + 0.04, z0 + 0.04], [bx1 - 0.04, z0 + 0.04], [bx0 + 0.04, z1 - 0.04], [bx1 - 0.04, z1 - 0.04], [px1 - 0.03, z0 + 0.06], [px1 - 0.03, z1 - 0.14]]) B.add(cylY(0.016, 0.013, yF, x, 0, z, 10), blk);
  B.add(rbox(0.34, 0.09, Dp, cx, yF + 0.045, 0, 0.016), body);
  B.box(blk, cx - 0.05, yB, z1 - 0.18, cx + 0.05, yB + 0.012, z1 - 0.08);
  B.add(rbox(0.32, 0.012, 0.25, cx, yB + 0.018, z1 - 0.135, 0.004), ss);
  // ---- teclado inclinado hacia el empleado (−Z)
  const kz0 = z0 + 0.012, kz1 = z0 + 0.15, ky0 = yB + 0.018, ky1 = yB + 0.045;
  B.add(prism([[kz0, yB - 0.004], [kz1, yB - 0.004], [kz1, ky1], [kz0, ky0]], 'x', bx0 + 0.008, bx1 - 0.008), body);
  const ky = (z) => lerp(ky0, ky1, (z - kz0) / (kz1 - kz0)) + 0.0012;
  const ka = kz0 + 0.008, kb = kz1 - 0.008;
  B.add(quadGeo([bx1 - 0.02, ky(ka), ka], [bx0 + 0.02, ky(ka), ka], [bx0 + 0.02, ky(kb), kb], [bx1 - 0.02, ky(kb), kb]), keypadMat(M));
  // ---- columna y cabezal con display doble
  const hz0 = -0.0805, hz1 = -0.0305, hy = 0.44;
  B.box(body, cx - 0.0225, yB, -0.068, cx + 0.0225, hy - 0.04, -0.043);
  B.add(rbox(0.3, 0.085, hz1 - hz0, cx, hy, (hz0 + hz1) / 2, 0.012), body);
  B.box(blk, cx - 0.143, hy - 0.034, hz1 - 0.001, cx + 0.143, hy + 0.034, hz1 + 0.0008);   // ventanas negras
  B.box(blk, cx - 0.143, hy - 0.034, hz0 - 0.0008, cx + 0.143, hy + 0.034, hz0 + 0.001);
  // display: canvas propio (setWeight lo redibuja), emisivo
  let kgNow = [0.25, 0.35, 0.5, 0.18][rand.int(0, 3)], priceNow = [18900, 12500, 9800, 21400][rand.int(0, 3)];
  const tex = canvasTex(M, 1024, 224, (ctx, w, h) => drawScaleDisplay(ctx, w, h, kgNow, priceNow));
  const dispM = new THREE.MeshStandardMaterial({ color: 0x050505, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.6, roughness: 0.22, metalness: 0 });
  dispM.name = 'balanza:display';
  DB.add(panelZ(0.27, 0.059, cx, hy, hz1 + 0.0012), dispM);
  const back = panelZ(0.27, 0.059, 0, 0, 0);
  back.rotateY(PI);
  back.translate(cx, hy, hz0 - 0.0012);
  DB.add(back, dispM);
  // ---- impresora de etiquetas (lado +X) con etiqueta saliendo hacia el empleado
  B.add(rbox(px1 - px0, 0.135, 0.3, (px0 + px1) / 2, yF + 0.0675, z0 + 0.17, 0.012), body);
  B.box(blk, px0 + 0.008, yF + 0.133, z0 + 0.04, px1 - 0.008, yF + 0.138, z0 + 0.29);
  B.box(blk, px0 + 0.015, yF + 0.088, z0 + 0.016, px1 - 0.015, yF + 0.1, z0 + 0.024);
  B.box(body, px0 + 0.022, yF + 0.091, z0 - 0.006, px1 - 0.022, yF + 0.0925, z0 + 0.02);   // etiqueta impresa asomando
  group.add(B.build('balanza'), DB.build('balanza-display'));
  group.userData = {
    type: 'scale', size: { w: W, h: hy + 0.0425, d: Dp + 0.012 }, display: dispM,
    displayCenter: new THREE.Vector3(cx, hy, hz1), lights: [],
    get weight() { return kgNow; }, get price() { return priceNow; },
    setWeight(kg = 0, precio = priceNow) {
      kgNow = Math.max(0, +kg || 0);
      priceNow = Math.max(0, +precio || 0);
      const c = tex.image;
      drawScaleDisplay(c.getContext('2d'), c.width, c.height, kgNow, priceNow);
      tex.needsUpdate = true;
      return { kg: kgNow, precio: priceNow, total: kgNow * priceNow };
    },
  };
  return group;
}

// =====================================================================
// 9. MESADA DE TRABAJO (lado empleado)
// =====================================================================
/**
 * Mesada de acero inoxidable contra la pared (−Z); el fiambrero se para en +Z.
 * userData: { size, topY, slicer, scale, workPoint: [x,0,z], points: { slicer, board, scale } }.
 */
export function makeDeliBackCounter(M, { length = 2.6, depth = 0.65, h = 0.9, seed = 24 } = {}) {
  M = safeM(M);
  const L = Math.max(1.4, length), D = clamp(depth, 0.55, 0.9), Hh = clamp(h, 0.8, 1.0);
  const rand = rnd(seed);
  const group = new THREE.Group();
  group.name = 'mesadaFiambrero';
  const B = new Batcher(), A = new Batcher(), I = new Instancer('mesada-fetas');
  const ss = M.stainless, blk = M.plasticBlack, atlas = deliAtlas(M);
  const xL = -L / 2, xR = L / 2, zF = D / 2, zB = -D / 2;
  const P = { A, S: B, I, atlas, rand, ss };
  // ---- tapa, canto, zócalo sanitario (salpicadero), patas, estante y zócalo inferior
  B.box(ss, xL, Hh - 0.04, zB, xR, Hh, zF);
  B.box(ss, xL, Hh - 0.055, zF - 0.012, xR, Hh - 0.04, zF);
  B.box(ss, xL, Hh - 0.055, zB, xL + 0.012, Hh - 0.04, zF);
  B.box(ss, xR - 0.012, Hh - 0.055, zB, xR, Hh - 0.04, zF);
  B.box(ss, xL, Hh, zB, xR, Hh + 0.12, zB + 0.012);
  B.box(ss, xL, Hh + 0.12, zB, xR, Hh + 0.126, zB + 0.03);
  const legX = [xL + 0.045, xR - 0.045];
  if (L > 1.8) legX.push(0);
  if (L > 3.0) legX.push(-L / 4, L / 4);
  for (const x of legX) {
    for (const z of [zB + 0.045, zF - 0.045]) { B.add(cylY(0.024, 0.016, 0.04, x, 0, z, 10), ss); B.add(cylY(0.02, 0.02, Hh - 0.095, x, 0.04, z, 12), ss); }
  }
  B.box(ss, xL + 0.025, 0.16, zB + 0.025, xR - 0.025, 0.18, zF - 0.025);
  B.box(ss, xL + 0.025, 0.14, zF - 0.037, xR - 0.025, 0.186, zF - 0.025);   // borde levantado del estante
  B.box(ss, xL + 0.07, 0.0, zF - 0.1, xR - 0.07, 0.14, zF - 0.088);
  // ---- cortadora (izquierda) y balanza (derecha, girada: teclado y display del empleado hacia +Z)
  const slicer = makeSlicer(M, { seed: seed + 1 });
  const xs = xL + 0.4;
  slicer.position.set(xs, Hh, -0.02);
  const scale = makeDeliScale(M, { seed: seed + 2 });
  const xsc = xR - 0.42;
  scale.position.set(xsc, Hh, 0);
  scale.rotation.y = PI;
  group.add(slicer, scale);
  // ---- tramo libre entre la cortadora y la balanza: tabla (con el rollo detrás), después telgopor y bolsas.
  //      Con mesadas cortas se omite lo que no entra (nada se superpone).
  const knife = (x, y, z, ry) => {
    const m = mat4(x, y, z, ry);
    B.add(xf(prism([[0, -0.016], [0.2, -0.016], [0.236, -0.002], [0.2, 0.016], [0, 0.016]], 'y', 0, 0.0016), m), ss);
    B.add(xf(rbox(0.12, 0.018, 0.026, -0.062, 0.009, 0, 0.006), m), blk);
    for (const rx of [-0.03, -0.08]) B.add(xf(cylY(0.0035, 0.0035, 0.019, rx, -0.0002, 0, 8), m), ss);
  };
  let cur = xs + 0.33, bcx = null;
  const lim = xsc - 0.25;
  if (lim - cur >= 0.36) {
    const bw = Math.min(0.5, lim - cur - 0.04), bx0 = cur + 0.02, bx1 = bx0 + bw, bz0 = -0.06, bz1 = 0.26, yb = Hh + 0.02;
    bcx = (bx0 + bx1) / 2;
    A.add(boxCells(bx0, Hh, bz0, bx1, yb, bz1, { py: cellUV('board'), all: subCell(cellUV('board'), 0.1, 0.1, 0.2, 0.2) }), atlas);
    addLoaf(P, 'maquina', bx0 + 0.13, yb, 0.08, 0.5, 0.1);                       // trozo de queso de máquina
    if (bw >= 0.44) {   // fetas recién cortadas, en tejas (paso · sen 0,1 > espesor: no se cruzan)
      const qs = sliceGeo('queso');
      for (let i = 0; i < 3; i++) I.add(qs, atlas, trs(bx0 + 0.29 + i * 0.035, yb + 0.0022 + 0.045 * Math.sin(0.1), 0.12, 0.1, 1, 1, 1, 0, -0.1));
    }
    knife(bx0 + 0.21, yb + 0.0002, 0.2, -0.25);
    knife(bx1 + 0.04, Hh + 0.0002, zF - 0.06, rand.range(-0.06, 0.1));       // cuchilla larga de fiambre, al frente
    // rollo de papel de fiambrería en soporte con cuchilla dentada, detrás de la tabla
    const rcx = bcx, rz = zB + 0.12, ry = Hh + 0.08, rR = 0.055, rL = Math.min(0.42, bw - 0.06);
    const roll = new THREE.CylinderGeometry(rR, rR, rL, 28);
    roll.rotateZ(PI / 2);
    const uv = roll.attributes.uv, nr = roll.attributes.normal, side = cellUV('paper'), cap = cellUV('paperRoll');
    for (let i = 0; i < uv.count; i++) { const c = Math.abs(nr.getX(i)) > 0.9 ? cap : side; uv.setXY(i, c.u0 + uv.getX(i) * (c.u1 - c.u0), c.v0 + uv.getY(i) * (c.v1 - c.v0)); }
    roll.translate(rcx, ry, rz);
    A.add(roll, atlas);
    for (const s of [-1, 1]) B.box(ss, rcx + s * (rL / 2 + 0.008) - 0.004, Hh, rz - 0.07, rcx + s * (rL / 2 + 0.008) + 0.004, ry + 0.035, rz + 0.085);
    B.add(cylX(0.007, rL + 0.03, rcx, ry, rz, 10), ss);
    B.box(ss, rcx - rL / 2 - 0.012, Hh, rz - 0.07, rcx + rL / 2 + 0.012, Hh + 0.012, rz + 0.085);
    B.box(ss, rcx - rL / 2, ry - 0.045, rz + 0.07, rcx + rL / 2, ry - 0.033, rz + 0.085);
    A.add(quadGeo([rcx - rL / 2 + 0.01, ry - 0.033, rz + 0.08], [rcx + rL / 2 - 0.01, ry - 0.033, rz + 0.08], [rcx + rL / 2 - 0.01, Hh + 0.013, rz + 0.14], [rcx - rL / 2 + 0.01, Hh + 0.013, rz + 0.14], subCell(side, 0, 0, 1, 0.5)), atlas);
    cur = bx1 + 0.03;
  }
  if (lim - cur >= 0.3) {   // bandejas de telgopor apiladas (atrás) y pila de bolsas (adelante)
    const tx = cur + 0.15, foam = cellUV('foam');
    A.add(boxCells(tx - 0.11, Hh, -0.25, tx + 0.11, Hh + 0.045, -0.1, { all: foam }), atlas);
    addTray(A, atlas, tx - 0.11, -0.25, tx + 0.11, -0.1, Hh + 0.045, 0.016, 0.003, foam);
    A.add(boxCells(tx - 0.14, Hh, -0.03, tx + 0.14, Hh + 0.026, 0.19, { py: cellUV('bag'), all: subCell(cellUV('bag'), 0.05, 0.05, 0.3, 0.3) }), atlas);
  }
  // ---- estante inferior: cajas de cartón desde la izquierda, hormas desde la derecha (sin encimar)
  const carton = cellUV('carton'), yS = 0.18, used = [];
  const fits = (a, b) => a >= xL + 0.05 && b <= xR - 0.05 && used.every(([p, q]) => b + 0.05 <= p || a - 0.05 >= q);
  let lx = xL + 0.06;
  for (const [w, d, hh, z] of [[0.4, 0.3, 0.28, -0.02], [0.34, 0.24, 0.22, 0]]) {
    if (!fits(lx, lx + w)) break;
    A.add(xf(boxCells(-w / 2, 0, -d / 2, w / 2, hh, d / 2, { all: carton }), mat4(lx + w / 2, yS, z, rand.range(-0.08, 0.08))), atlas);
    used.push([lx, lx + w]);
    lx += w + 0.06;
  }
  let rx = xR - 0.06;
  if (fits(rx - 0.25, rx)) {   // horma de cremoso
    for (const g of wheelParts({ R: 0.12, H: 0.09, e: 0.018, bulge: 0.006, rind: cellUV('cremosoRind'), cut: cellUV('cremosoCut'), nu: 32 })) A.add(g.applyMatrix4(mat4(rx - 0.125, yS, -0.02, 0)), atlas);
    used.push([rx - 0.25, rx]);
    rx -= 0.31;
  }
  if (fits(rx - 0.27, rx)) {   // dos hormas de pategrás apiladas
    for (let k = 0; k < 2; k++) {
      for (const g of wheelParts({ R: 0.13, H: 0.1, e: 0.012, bulge: 0.004, rind: cellUV('waxRed'), cut: cellUV('pategrasCut'), nu: 32 })) A.add(g.applyMatrix4(mat4(rx - 0.135, yS + k * 0.1, 0.02, k * 0.7)), atlas);
    }
    used.push([rx - 0.27, rx]);
  }

  group.add(B.build('mesada'), A.build('mesada-insumos'));
  I.build(group);
  const zw = zF + 0.33, xw = bcx === null ? (xs + xsc) / 2 : (xs + bcx) / 2;
  group.userData = {
    type: 'deliBackCounter', size: { w: L, h: Hh + Math.max(0.126, scale.userData.size.h, slicer.userData.size.h), d: D }, topY: Hh,
    slicer, scale, workPoint: [xw, 0, zw],
    points: { slicer: [xs, 0, zw], board: [bcx === null ? xw : bcx, 0, zw], scale: [xsc, 0, zw] },
    lights: [],
  };
  return group;
}

// =====================================================================
// 10. FIAMBRES COLGADOS (barral contra la pared trasera)
// =====================================================================
const HANG_W = { crudo: 0.27, bondiola: 0.13, salame: 0.11, salamin: 0.08, chorizo: 0.14 };
/** Secuencia de piezas que entra en el largo útil (jamones crudos hacia el centro). */
function planHanging(L, rand) {
  const usable = L - 0.16;
  const nCrudo = L >= 2.2 ? 2 : L >= 1.1 ? 1 : 0;
  const pool = ['salame', 'chorizo', 'salamin', 'bondiola', 'salame', 'chorizo', 'salamin', 'salame', 'bondiola'];
  const off = rand.int(0, pool.length - 1);
  const list = [];
  let used = nCrudo * HANG_W.crudo + Math.max(0, nCrudo) * 0.02;
  for (let i = 0; ; i++) {
    const k = pool[(i + off) % pool.length];
    if (used + HANG_W[k] + 0.02 > usable) break;
    list.push(k);
    used += HANG_W[k] + 0.02;
    if (i > 40) break;
  }
  if (nCrudo === 1) list.splice(Math.floor(list.length / 2), 0, 'crudo');
  else if (nCrudo === 2) { list.splice(Math.floor(list.length / 3), 0, 'crudo'); list.splice(Math.floor((2 * list.length) / 3) + 1, 0, 'crudo'); }
  if (!list.length) list.push('salame');
  let tot = 0;
  for (const k of list) tot += HANG_W[k];
  const gap = (usable - tot) / list.length;
  let x = -usable / 2;
  return list.map((k) => { const c = x + gap / 2 + HANG_W[k] / 2; x += HANG_W[k] + gap; return { kind: k, x: c }; });
}
/**
 * Barral de acero con salames (tipo Colonia Caroya), chorizos secos, bondiolas y jamones crudos
 * colgando de ganchos S con hilo. Origen en el PISO, barral a 2,0 m; la pared queda en z = −0,15.
 */
export function makeHangingCuredMeats(M, { length = 1.6, seed = 25 } = {}) {
  M = safeM(M);
  const L = Math.max(0.5, length), rand = rnd(seed);
  const group = new THREE.Group();
  group.name = 'fiambresColgados';
  const B = new Batcher(), A = new Batcher();
  const atlas = deliAtlas(M), chrome = M.chrome, iron = M.steelBlack, ss = M.stainless, twine = cellUV('twine');
  const yBar = 2.0, zWall = -0.15, rBar = 0.0125;
  // ---- barral, punteras y soportes a la pared
  B.add(cylX(rBar, L, 0, yBar, 0, 18), chrome);
  for (const s of [-1, 1]) {
    B.add(sphereAt(0.017, (s * L) / 2, yBar, 0, 12, 8), chrome);
    const bx = s * (L / 2 - 0.1);
    B.box(iron, bx - 0.03, yBar - 0.07, zWall, bx + 0.03, yBar + 0.05, zWall + 0.008);
    B.add(cylZ(0.009, -zWall - 0.008, bx, yBar, (zWall + 0.008) / 2, 10), iron);
    B.add(cylBetween([bx, yBar - 0.062, zWall + 0.008], [bx, yBar - 0.01, -0.025], 0.006, 8), iron);
    B.add(cylX(0.02, 0.03, bx, yBar, 0, 16), iron);
    for (const yy of [yBar - 0.055, yBar + 0.035]) B.add(cylZ(0.006, 0.006, bx, yy, zWall + 0.011, 8), ss);
  }
  // ---- piezas colgadas
  const rU = rBar + 0.004, rL = 0.011;
  for (const it of planHanging(L, rand)) {
    const x = it.x;
    // gancho S: arriba abraza el barral, abajo curva hacia atrás
    const pts = [];
    for (let i = 0; i <= 9; i++) { const a = ((215 - (i * 220) / 9) * PI) / 180; pts.push(new THREE.Vector3(x, yBar + rU * Math.sin(a), rU * Math.cos(a))); }
    const yS = yBar - 0.058, zS = rU - rL;
    for (let i = 0; i <= 8; i++) { const a = (-(i * 200) / 8 * PI) / 180; pts.push(new THREE.Vector3(x, yS + rL * Math.sin(a), zS + rL * Math.cos(a))); }
    B.add(tubePath(pts, 0.0024, 6), ss);
    const yH = yS - rL, zH = zS;                                   // fondo del gancho
    const str = rand.range(0.03, 0.07), top = yH - str;
    const strand = (dx) => A.add(cylCell([x, yH, zH], [x + dx, top + 0.006, 0], 0.0014, twine), atlas);
    if (it.kind === 'crudo') {
      const Hc = 0.6;
      const prof = polyProfile([[0, 0], [0.05, 0.012], [0.085, 0.045], [0.108, 0.1], [0.118, 0.17], [0.116, 0.24], [0.104, 0.31], [0.082, 0.37], [0.058, 0.42],
        [0.04, 0.46], [0.033, 0.5], [0.031, 0.53], [0.034, 0.545], [0.031, 0.575], [0.022, 0.595], [0, Hc]]);
      const g = revolveGeo({ prof, phi0: -PI, phiLen: TAU, nu: 28, nv: 26, cell: cellUV('crudoSkin'), ex: 1, ez: 0.72, off: (v) => [-0.015 * smooth(0.3, 0.8, v), 0.012 * smooth(0.3, 0.9, v)] });
      A.add(g.applyMatrix4(mat4(x, top - Hc, 0, rand.range(-0.15, 0.15))), atlas);
      strand(-0.004); strand(0.004);
    } else if (it.kind === 'chorizo') {
      const rA = 0.034, leg = rand.range(0.15, 0.2), yc = top - rA;
      const len = 2 * leg + PI * rA;
      const curve = (v) => {
        const s = v * len;
        if (s < leg) { const k = (leg - s) / leg; return [x - rA - 0.02 * k * k, yc - (leg - s), 0.12 * k, 1]; }
        if (s < leg + PI * rA) { const ph = PI - (s - leg) / rA; return [x + rA * Math.cos(ph), yc + rA * Math.sin(ph), Math.sin(ph), -Math.cos(ph)]; }
        const k = (s - leg - PI * rA) / leg;
        return [x + rA + 0.02 * k * k, yc - (s - leg - PI * rA), 0.12 * k, -1];
      };
      const fixed = (v) => { const c = curve(v), l = Math.hypot(c[2], c[3]); return [c[0], c[1], c[2] / l, c[3] / l]; };
      A.add(sausageGeo({ curve: fixed, R: 0.014, m: 6, nu: 10, nv: 30, skin: cellUV('chorizoSkin'), wob: 0.12, seed: rand.int(1, 999), vRep: 4 }), atlas);
      A.add(cylCell([x, yH, zH], [x, top + 0.004, 0], 0.0014, twine), atlas);
    } else {
      const spec = it.kind === 'bondiola' ? { R: 0.046, len: rand.range(0.25, 0.3), m: 3, skin: 'bondiolaSkin', squash: 0.92 }
        : it.kind === 'salamin' ? { R: rand.range(0.02, 0.024), len: rand.range(0.38, 0.46), m: 5, skin: 'salameSkin', squash: 1 }
          : { R: rand.range(0.03, 0.037), len: rand.range(0.3, 0.38), m: 5, skin: rand() < 0.6 ? 'caroyaSkin' : 'salameSkin', squash: 1 };
      const bend = rand.range(-0.025, 0.025), len = spec.len;
      const curve = (v) => { const tx = bend * PI * Math.cos(PI * v), ty = -len, l = Math.hypot(tx, ty); return [x + bend * Math.sin(PI * v), top - v * len, tx / l, ty / l]; };
      A.add(sausageGeo({ curve, R: spec.R, m: spec.m, squash: spec.squash, nu: 14, nv: 16, skin: cellUV(spec.skin), wob: 0.06, seed: rand.int(1, 999) }), atlas);
      strand(-spec.R * 0.35); strand(spec.R * 0.35);
    }
  }
  group.add(B.build('barral'), A.build('barral-fiambres'));
  group.userData = {
    type: 'hangingMeats', size: { w: L + 0.04, h: yBar + 0.05, d: 0.3 }, barY: yBar, wallZ: zWall,
    lights: [{ type: 'spot', pos: [0, 2.95, 0.9], target: [0, 1.65, 0], color: '#ffdcb4', intensity: 14, distance: 4, angle: 0.6, penumbra: 0.7 }],
  };
  return group;
}

// =====================================================================
// 11. CARTEL DE PRECIOS DE PARED
// =====================================================================
/** Fondo negro mate apenas desparejo (canvas chico ampliado con suavizado: barato) + viñeteado. */
function boardBackground(ctx, W, H) {
  const sw = 192, sh = Math.max(16, Math.round((sw * H) / W)), T = noiseTile(31, 8, 3), r = rng(4242);
  const small = newCanvas(sw, sh), sc = small.getContext('2d'), img = sc.getImageData(0, 0, sw, sh), d = img.data;
  for (let y = 0, i = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++, i += 4) {
      const n = 20 + (nz(T, (x / sw) * 2, (y / sh) * 2) - 0.5) * 16 + (r() - 0.5) * 4;
      d[i] = n; d[i + 1] = n; d[i + 2] = n; d[i + 3] = 255;
    }
  }
  sc.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(small, 0, 0, W, H);
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.2, W / 2, H / 2, Math.hypot(W, H) / 2);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}
function drawPriceBoard(ctx, W, H, title, lines) {
  boardBackground(ctx, W, H);
  const m = W * 0.06;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#f4f1ea';
  const ttl = String(title || '').toUpperCase();
  const tPx = fitText(ctx, ttl || ' ', '800', F_COND, W - 2 * m, H * 0.13);
  try { ctx.letterSpacing = Math.round(tPx * 0.12) + 'px'; } catch (e) { /* sin letterSpacing */ }
  ctx.fillText(ttl, W / 2, H * 0.13);
  try { ctx.letterSpacing = '0px'; } catch (e) { /* idem */ }
  const ly = H * 0.13 + tPx * 0.72;
  ctx.fillStyle = 'rgba(244,241,234,0.85)';
  ctx.fillRect(W * 0.2, ly, W * 0.6, Math.max(2, H * 0.004));
  ctx.save(); ctx.translate(W / 2, ly + Math.max(1, H * 0.002)); ctx.rotate(PI / 4);
  const dm = H * 0.014; ctx.fillStyle = '#141414'; ctx.fillRect(-dm * 1.6, -dm * 1.6, dm * 3.2, dm * 3.2);
  ctx.fillStyle = '#f4f1ea'; ctx.fillRect(-dm, -dm, dm * 2, dm * 2); ctx.restore();
  ctx.fillStyle = 'rgba(214,208,196,0.8)';
  fitText(ctx, 'QUESOS · FIAMBRES · PICADAS', '600', F_SANS, W * 0.6, H * 0.04);
  ctx.fillText('QUESOS · FIAMBRES · PICADAS', W / 2, ly + H * 0.06);
  const L = (lines || []).map((l) => (Array.isArray(l) ? [String(l[0] ?? ''), String(l[1] ?? '')] : [String(l), '']));
  const y0 = ly + H * 0.12, y1 = H * 0.9;
  if (L.length) {
    const lh = Math.min(H * 0.12, (y1 - y0) / L.length);
    const px = Math.max(10, Math.floor(lh * 0.5));
    L.forEach(([name, price], i) => {
      const y = y0 + lh * (i + 0.5);
      ctx.textBaseline = 'middle';
      ctx.font = `500 ${px}px ${F_SANS}`; ctx.textAlign = 'left'; ctx.fillStyle = '#f4f1ea';
      const nW = Math.min(ctx.measureText(name).width, W * 0.62);
      ctx.fillText(name, m, y, W * 0.62);
      ctx.font = `800 ${px}px ${F_SANS}`; ctx.textAlign = 'right';
      const pW = ctx.measureText(price).width;
      ctx.fillText(price, W - m, y);
      ctx.fillStyle = 'rgba(244,241,234,0.45)';
      const a = m + nW + px * 0.4, b = W - m - pW - px * 0.4;
      for (let x = a; x < b; x += px * 0.42) ctx.fillRect(x, y + px * 0.22, Math.max(2, px * 0.09), Math.max(2, px * 0.09));
    });
  }
  ctx.fillStyle = 'rgba(200,196,186,0.6)'; ctx.textAlign = 'center';
  fitText(ctx, 'Precios por kilo · Consulte por cortes y picadas', 'italic 400', F_SANS, W * 0.7, H * 0.032);
  ctx.fillText('Precios por kilo · Consulte por cortes y picadas', W / 2, H * 0.955);
}
/**
 * Cartel de precios de pared: tipografía blanca sobre negro mate con marco de madera.
 * Origen en el centro del borde inferior, centrado en profundidad (la pared queda en z = −d/2).
 * userData.setText(title, lines) redibuja el cartel.
 */
export function makeDeliPriceBoard(M, { w = 1.6, h = 0.9, title = 'FIAMBRERÍA', lines = [['Jamón cocido', '$ x kg'], ['Salame milán', '$ x kg'], ['Queso de máquina', '$ x kg'], ['Mortadela', '$ x kg'], ['Picada para 2', '$']] } = {}) {
  M = safeM(M);
  const Wd = Math.max(0.3, w), Hd = Math.max(0.2, h);
  const group = new THREE.Group();
  group.name = 'cartelPrecios';
  const B = new Batcher();
  const wood = M.woodDark, fr = 0.045, dz = 0.03;
  const bw = Wd - 2 * fr, bh = Hd - 2 * fr;
  const Wp = 2048, Hp = clamp(Math.round((Wp * bh) / bw / 4) * 4, 256, 2048);
  let curTitle = title, curLines = lines;
  const tex = canvasTex(M, Wp, Hp, (ctx, cw, ch) => drawPriceBoard(ctx, cw, ch, curTitle, curLines));
  const boardM = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.86, metalness: 0 });
  boardM.name = 'cartel:precios';
  // marco (veta vertical en los parantes)
  B.box(wood, -Wd / 2, 0, -dz / 2, -Wd / 2 + fr, Hd, dz / 2);
  B.box(wood, Wd / 2 - fr, 0, -dz / 2, Wd / 2, Hd, dz / 2);
  B.box(wood, -Wd / 2 + fr, Hd - fr, -dz / 2, Wd / 2 - fr, Hd, dz / 2);
  B.box(wood, -Wd / 2 + fr, 0, -dz / 2, Wd / 2 - fr, fr, dz / 2);
  B.box(M.blackPaint, -Wd / 2 + fr, fr, -dz / 2 + 0.002, Wd / 2 - fr, Hd - fr, dz / 2 - 0.012);
  B.add(panelZ(bw, bh, 0, Hd / 2, dz / 2 - 0.0115), boardM);
  group.add(B.build('cartelPrecios'));
  group.userData = {
    type: 'priceBoard', size: { w: Wd, h: Hd, d: dz }, depth: dz,
    lights: [{ type: 'spot', pos: [0, Hd + 0.45, 0.65], target: [0, Hd / 2, 0], color: '#ffe4c4', intensity: 8, distance: 3, angle: 0.55, penumbra: 0.6 }],
    setText(newTitle = curTitle, newLines = curLines) {
      curTitle = newTitle; curLines = newLines;
      const c = tex.image;
      drawPriceBoard(c.getContext('2d'), c.width, c.height, curTitle, curLines);
      tex.needsUpdate = true;
    },
  };
  return group;
}

// =====================================================================
// 12. CONJUNTO LISTO PARA UBICAR
// =====================================================================
/** Mostrador de cobro (mismo frente que la vitrina) con balanza hacia el cliente. Uso interno. */
function makeCobroCounter(M, { length = 0.8, depth = 0.7, h = 1.0, seed = 1 } = {}) {
  const rand = rnd(seed);
  const group = new THREE.Group();
  group.name = 'mostradorCobro';
  const B = new Batcher();
  const ss = M.stainless, blk = M.plasticBlack, wood = M.woodSlats;
  const L = length, D = depth, xL = -L / 2, xR = L / 2, zF = D / 2, zB = -D / 2;
  const kickH = 0.11, kickIn = 0.055, tE = 0.035, xi1 = xR - tE;
  B.box(blk, xL, 0, zB + kickIn, xR - kickIn, kickH, zF - kickIn);
  B.add(rbox(tE, h - 0.04 - kickH, D, xR - tE / 2, (kickH + h - 0.04) / 2, 0, 0.012), blk);   // cabecera exterior
  const yS0 = kickH + 0.022, yS1 = h - 0.045;
  B.box(blk, xL, kickH, zF - 0.05, xi1, yS1, zF - 0.026);
  B.box(ss, xL, kickH, zF - 0.03, xi1, yS0, zF - 0.004);
  const pitch = 0.085, sw = 0.07, nS = Math.max(1, Math.floor((xi1 - xL - 0.012 + (pitch - sw)) / pitch));
  const m0 = (xi1 - xL - (nS * pitch - (pitch - sw))) / 2;
  for (let k = 0; k < nS; k++) { const x0 = xL + m0 + k * pitch; B.add(slatGeo(x0, yS0, zF - 0.026, x0 + sw, yS1, zF - 0.008, rand.int(0, 11), rand.range(0, 3)), wood); }
  B.box(ss, xL, yS1, zB, xR, h, zF - 0.0225);                                    // tapa
  B.add(cylX(0.0225, L, 0, h - 0.0225, zF - 0.0225, 18), ss);
  B.box(ss, xL, kickH, zB, xi1, yS1, zB + 0.02);                                 // espalda (lado empleado)
  B.box(blk, xL + 0.04, 0.5, zB - 0.002, xi1 - 0.04, 0.505, zB + 0.001);
  const scale = makeDeliScale(M, { seed: seed + 5 });
  scale.position.set(-0.02, h, 0.0);
  group.add(B.build('mostradorCobro'), scale);
  group.userData = { type: 'cobroCounter', size: { w: L, h: h + scale.userData.size.h, d: D }, topY: h, scale, lights: [] };
  return group;
}
/** Punto local de un hijo expresado en el sistema del padre. */
function toParent(obj, p) {
  obj.updateMatrix();
  const v = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(obj.matrix);
  return [v.x, v.y, v.z];
}
/**
 * Conjunto de fiambrería: vitrina(s) al frente (+Z) a lo largo de `length`, pasillo del empleado
 * de `gap` m y mesada trasera contra la pared (−Z). Huella d = 0,95 + gap + 0,65.
 * Si length > 2,6: vitrina + mostrador de cobro con balanza (≤ 3,6 m) o dos vitrinas + cobro.
 * userData: { size, lights, slicer, scale, scales, workPoint, customerPoint, servePoint, transparent,
 *             anchors: { wallZ, hangingMeats: { pos, length }, priceBoard: { pos, maxW } } }.
 */
export function makeDeliCounterSet(M, { length = 3.2, gap = 1.05, seed = 26 } = {}) {
  M = safeM(M);
  const L = Math.max(1.4, length), G = clamp(gap, 0.6, 2.0);   // 1,4 m = mínimo de la mesada trasera
  const dCase = 0.95, dBack = 0.65, Dt = dCase + G + dBack;
  const zFront = Dt / 2, zCase = zFront - dCase / 2, zBack = -Dt / 2 + dBack / 2;
  const group = new THREE.Group();
  group.name = 'fiambreria';
  let plan;
  if (L <= 2.6) plan = [['case', L]];
  else if (L <= 3.6) { const c = clamp(L - 2.4, 0.7, 1.0); plan = [['case', L - c], ['cobro', c]]; }
  else { const c = 0.8, each = (L - c) / 2; plan = [['case', each], ['case', each], ['cobro', c]]; }
  const lights = [], transparent = [], scales = [];
  let x = -L / 2, cobro = null, hMax = 0;
  const caseX = [];
  plan.forEach(([kind, len], i) => {
    const cx = x + len / 2;
    if (kind === 'case') {
      const g = makeDeliCase(M, { length: len, d: dCase, seed: seed + i * 7 });
      g.position.set(cx, 0, zCase);
      group.add(g);
      for (const l of g.userData.lights) {
        const c = { ...l, pos: toParent(g, l.pos) };
        if (l.target) c.target = toParent(g, l.target);
        lights.push(c);
      }
      transparent.push(...g.userData.transparent);
      hMax = Math.max(hMax, g.userData.size.h);
      caseX.push(cx);
    } else {
      cobro = makeCobroCounter(M, { length: len, depth: 0.7, h: 1.0, seed: seed + 11 });
      cobro.position.set(cx, 0, zFront - 0.35);
      group.add(cobro);
      scales.push(cobro.userData.scale);
      hMax = Math.max(hMax, cobro.userData.size.h);
    }
    x += len;
  });
  const back = makeDeliBackCounter(M, { length: L, depth: dBack, h: 0.9, seed: seed + 3 });
  back.position.set(0, 0, zBack);
  group.add(back);
  scales.push(back.userData.scale);
  hMax = Math.max(hMax, back.userData.size.h);
  const bu = back.userData;
  // anclajes sugeridos en la pared trasera: fiambres colgados entre la cortadora y la balanza, cartel arriba
  const sl = bu.points.slicer[0] + 0.33, sr = bu.points.scale[0] - 0.25;
  const wallZ = -Dt / 2;
  group.userData = {
    type: 'deliSet', size: { w: L, h: hMax, d: Dt }, lights, transparent,
    slicer: bu.slicer, scale: cobro ? cobro.userData.scale : bu.scale, scales,
    workPoint: toParent(back, bu.workPoint),
    servePoint: cobro ? [cobro.position.x, 0, zFront - 1.02] : [caseX[0], 0, zFront - dCase - 0.35],
    customerPoint: [caseX[0] + (cobro ? 0.3 : 0), 0, zFront + 0.45],
    anchors: {
      wallZ,
      hangingMeats: { pos: [(sl + sr) / 2, 0, wallZ + 0.15], length: clamp(sr - sl, 0.5, 1.6) },
      priceBoard: { pos: [0, 2.12, wallZ + 0.015], maxW: Math.max(0.6, L - 0.3) },
    },
  };
  return group;
}
