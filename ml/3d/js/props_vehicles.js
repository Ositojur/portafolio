// =====================================================================
// props_vehicles.js — Vehículos realistas para el render de la casa/negocio
// (Córdoba, Argentina): una SUV mediana genérica (línea 2018) y un utilitario
// compacto tipo furgón/"van" familiar. Three.js r170, sin build.
//
// PROPIEDAD INTELECTUAL: son vehículos GENÉRICOS. Se respetan medidas y tipología
// de cada segmento, pero NO hay logos, emblemas, nombres de marca ni el diseño
// exacto de ningún modelo real.
//
// CONVENCIONES
//  · Metros, Y arriba. Cada fábrica devuelve un THREE.Group con origen en el PISO, en el centro
//    de la huella. FRENTE hacia +Z con rotation.y = 0 (largo sobre Z, ancho sobre X). Lado +X =
//    lado izquierdo del vehículo (el del conductor en Argentina: ahí va el volante); -X = derecho.
//  · Carrocería: "loft" de secciones transversales (planos z = cte) generadas por funciones de la
//    silueta lateral, del redondeo en planta de frente/cola y de la sección (caída del habitáculo,
//    línea de hombro, zócalos, pasos de rueda). Vidrios, burletes, cromados y revestimientos salen
//    del mismo loft (mapa de materiales por banda, con límites curvos exactos): sin costuras.
//  · Detalles (ópticas, parrilla, espejos, manijas, barras, juntas de puertas, paragolpes del
//    utilitario) se apoyan sobre la superficie analítica del loft con un pequeño despegue.
//  · Estático fusionado por material (Batcher): 25 draw calls por vehículo (< 45) y < 90k triángulos.
//  · Las 4 ruedas son InstancedMesh (neumático + llanta [+ taza]) manejadas por 4 Object3D "proxy":
//    userData.wheels. Girar wheel.rotation.x (eje X local = eje de la rueda) hace girar la rueda;
//    se sincroniza sola en cada updateMatrixWorld (o a mano con userData.syncWheels()).
//    Para avanzar d metros hacia +Z: wheel.rotation.x += d / userData.wheelRadius.
//    Las ruedas apoyan en y = 0 (5 mm de aplastamiento de la huella). Discos y pinzas son fijos.
//  · userData: { kind, type, length, width, widthMirrors, height, wheelBase, track, wheelRadius,
//    lightsOn, plate, lights } + (no enumerables) wheels, wheelMeshes, syncWheels, plates, setPlate(text).
//    Object3D.clone() no copia lo no enumerable ni la sincronización: crear cada vehículo con su
//    fábrica (es barato: comparte geometrías y materiales).
//  · No se crean luces: userData.lights = [{ type: 'spot'|'point', name, pos, target, dir, angle,
//    penumbra, color, intensity, distance, on }] en coordenadas locales (faros y ópticas traseras).
//  · Materiales propios cacheados por M (WeakMap); texturas procedurales por módulo (sin imágenes
//    externas ni red); geometrías cacheadas por tipo (no modificar ni liberar la geometría devuelta).
// =====================================================================
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldUV, Batcher, rng } from './geom.js';

// ---------------------------------------------------------------- utilidades
const PI = Math.PI, TAU = PI * 2, HPI = PI / 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const hasDOM = () => typeof document !== 'undefined' && typeof document.createElement === 'function';

/** Interpolación cúbica monótona (Fritsch–Carlson) por puntos [[x, y], ...] (x creciente). */
function mcurve(pts) {
  const n = pts.length, xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  if (n === 1) return () => ys[0];
  const d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const k = (lo + hi) >> 1; if (xs[k] > x) hi = k; else lo = k; }
    const h = xs[hi] - xs[lo], t = (x - xs[lo]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[lo] + (t3 - 2 * t2 + t) * h * m[lo] + (-2 * t3 + 3 * t2) * ys[hi] + (t3 - t2) * h * m[hi];
  };
}

/** Raíz por bisección de f en [a, b] (f(a) y f(b) de distinto signo; si no, el extremo más cercano a 0). */
function root(f, a, b, it = 44) {
  let fa = f(a), fb = f(b);
  if (fa === 0) return a; if (fb === 0) return b;
  if (fa * fb > 0) return Math.abs(fa) < Math.abs(fb) ? a : b;
  for (let k = 0; k < it; k++) {
    const m = (a + b) / 2, fm = f(m);
    if (fm === 0) return m;
    if (fa * fm < 0) { b = m; fb = fm; } else { a = m; fa = fm; }
  }
  return (a + b) / 2;
}

/** Spline Catmull-Rom centrípeta CERRADA en 2D: [[u, v], ...] → puntos densos. */
function catmullClosed(P, seg = 24) {
  const n = P.length, out = [];
  const dd = (a, b) => Math.max(1e-4, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    const d0 = dd(p0, p1), d1 = dd(p1, p2), d2 = dd(p2, p3);
    const tan = (k) => {
      const t1 = (p1[k] - p0[k]) / d0 - (p2[k] - p0[k]) / (d0 + d1) + (p2[k] - p1[k]) / d1;
      const t2 = (p2[k] - p1[k]) / d1 - (p3[k] - p1[k]) / (d1 + d2) + (p3[k] - p2[k]) / d2;
      return [t1 * d1, t2 * d1];
    };
    const [a0, a1] = tan(0), [b0, b1] = tan(1);
    for (let s = 0; s < seg; s++) {
      const t = s / seg, t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
      out.push([h00 * p1[0] + h10 * a0 + h01 * p2[0] + h11 * a1, h00 * p1[1] + h10 * b0 + h01 * p2[1] + h11 * b1]);
    }
  }
  return out;
}

/** Muestreo adaptativo de y = fn(x) entre x0 y x1 (subdivide donde la curva cambia rápido). */
function sampleFn(fn, x0, x1, tol = 0.006, maxDepth = 9) {
  const out = [[x0, fn(x0)]];
  const rec = (xa, ya, xb, yb, d) => {
    const xm = (xa + xb) / 2, ym = fn(xm);
    if (d < maxDepth && (Math.abs(yb - ya) > tol || Math.abs(ym - (ya + yb) / 2) > tol * 0.15 || (d < 2 && Math.abs(xb - xa) > 0.08))) {
      rec(xa, ya, xm, ym, d + 1); rec(xm, ym, xb, yb, d + 1);
    } else out.push([xb, yb]);
  };
  rec(x0, out[0][1], x1, fn(x1), 0);
  return out;
}
/** Polilínea → función de arco: at(s) = [x, y] interpolado; .len = largo total. */
function arcOf(pl) {
  const S = [0];
  for (let i = 1; i < pl.length; i++) S.push(S[i - 1] + Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]));
  const len = S[S.length - 1];
  const at = (s) => {
    if (s <= 0) return pl[0].slice();
    if (s >= len) return pl[pl.length - 1].slice();
    let lo = 0, hi = S.length - 1;
    while (hi - lo > 1) { const k = (lo + hi) >> 1; if (S[k] > s) hi = k; else lo = k; }
    const t = (s - S[lo]) / Math.max(1e-12, S[hi] - S[lo]);
    return [lerp(pl[lo][0], pl[hi][0], t), lerp(pl[lo][1], pl[hi][1], t)];
  };
  return { at, len };
}

// ---------------------------------------------------------------- materiales de M (con respaldo)
const FALLBACK = {
  chrome: [0xd4d6d9, 0.12, 1], plasticBlack: [0x151516, 0.45, 0], plasticWhite: [0xdedcd6, 0.42, 0],
  rubberBlack: [0x161617, 0.9, 0], aluminumGrey: [0x8e9398, 0.38, 0.85], steelBlack: [0x1b1c1e, 0.5, 0.6],
  steelGrey: [0x70757a, 0.45, 0.8],
};
const _fallback = new Map();
function base(M, key) {
  const m = M ? M[key] : undefined;
  if (m && m.isMaterial) return m;
  let f = _fallback.get(key);
  if (!f) {
    const s = FALLBACK[key] || [0x888888, 0.6, 0];
    f = new THREE.MeshStandardMaterial({ color: s[0], roughness: s[1], metalness: s[2] });
    f.name = 'respaldo:' + key;
    _fallback.set(key, f);
  }
  return f;
}
// Materiales propios por M (WeakMap) → Map(clave → material).
const _NOM = {};
const _kits = new WeakMap();
function own(M, key, make) {
  const k0 = M && typeof M === 'object' ? M : _NOM;
  let map = _kits.get(k0);
  if (!map) { map = new Map(); _kits.set(k0, map); }
  let m = map.get(key);
  if (!m) { m = make(); if (!m.name) m.name = key; map.set(key, m); }
  return m;
}

// ---------------------------------------------------------------- texturas procedurales (canvas)
const _tex = new Map();
function texCache(key, make) {
  if (_tex.has(key)) return _tex.get(key);
  const t = hasDOM() ? make() : null;
  _tex.set(key, t);
  return t;
}
function newCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function pixTex(w, h, fill, { srgb = false, repeat = true } = {}) {
  const c = newCanvas(w, h), ctx = c.getContext('2d'), img = ctx.createImageData(w, h);
  fill(img.data, w, h);
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
function hash2(x, y, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** Ruido de valor periódico (w×h, celdas c) con octavas, en [0, 1]. */
function noiseField(w, h, c, oct, seed) {
  const out = new Float32Array(w * h);
  let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const n = c << o, s = seed * 31 + o * 101;
    for (let y = 0; y < h; y++) {
      const gy = (y / h) * n, j0 = Math.floor(gy), ty = gy - j0, sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < w; x++) {
        const gx = (x / w) * n, i0 = Math.floor(gx), tx = gx - i0, sx = tx * tx * (3 - 2 * tx);
        const i1 = (i0 + 1) % n, j1 = (j0 + 1) % n;
        const a = hash2(i0 % n, j0 % n, s), b = hash2(i1, j0 % n, s), cc = hash2(i0 % n, j1, s), d = hash2(i1, j1, s);
        out[y * w + x] += amp * lerp(lerp(a, b, sx), lerp(cc, d, sx), sy);
      }
    }
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}
/** Normal map (OpenGL, espacio tangente) desde alturas H (periódico). k = pendiente por unidad de altura/píxel. */
function normalTex(H, w, h, k, wrapV = true) {
  return pixTex(w, h, (d) => {
    for (let y = 0; y < h; y++) {
      const ym = wrapV ? (y - 1 + h) % h : Math.max(0, y - 1), yp = wrapV ? (y + 1) % h : Math.min(h - 1, y + 1);
      for (let x = 0; x < w; x++) {
        const xm = (x - 1 + w) % w, xp = (x + 1) % w;
        const gx = (H[y * w + xp] - H[y * w + xm]) * k, gy = (H[yp * w + x] - H[ym * w + x]) * k;
        const inv = 127.5 / Math.sqrt(gx * gx + gy * gy + 1), i = (y * w + x) * 4;
        d[i] = 128 - gx * inv; d[i + 1] = 128 + gy * inv; d[i + 2] = 128 + inv; d[i + 3] = 255;
      }
    }
  });
}
/** Escamas metálicas: inclinación aleatoria por celdita (pintura metalizada). Tesela de 0,12 m. */
const flakeTex = () => texCache('flakes', () => {
  const S = 256;
  const t = pixTex(S, S, (d) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const cx = x >> 1, cy = y >> 1, r1 = hash2(cx, cy, 7), r2 = hash2(cx, cy, 13), r3 = hash2(cx, cy, 29);
      const tilt = r3 < 0.35 ? 0.05 : 0.55 * r3;
      const a = r1 * TAU, nx = Math.cos(a) * tilt, ny = Math.sin(a) * tilt, inv = 127.5 / Math.sqrt(nx * nx + ny * ny + 1);
      const i = (y * S + x) * 4;
      d[i] = 128 + nx * inv; d[i + 1] = 128 + ny * inv; d[i + 2] = 128 + inv; d[i + 3] = 255;
    }
  });
  t.repeat.set(1 / 0.12, 1 / 0.12);
  return t;
});
/** Grano de plástico texturado (revestimientos, paragolpes). Tesela de 0,10 m. */
const grainTex = () => texCache('grano', () => {
  const S = 256, H = noiseField(S, S, 16, 3, 5), F = noiseField(S, S, 64, 2, 9);
  for (let i = 0; i < H.length; i++) H[i] = H[i] * 0.6 + F[i] * 0.4;
  const t = normalTex(H, S, S, 9);
  t.repeat.set(10, 10);
  return t;
});
/** Panal hexagonal (tomas de aire / rejillas). Tesela de 0,05 m. */
const hexTex = () => texCache('panal', () => {
  const W = 256, Hh = 222, H = new Float32Array(W * Hh);
  const cw = W / 8, ch = Hh / 4; // 8 × 4 celdas (proporción hexagonal aproximada)
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    let best = 1e9;
    for (let j = -1; j <= 4; j++) for (let i = -1; i <= 8; i++) {
      const px = (i + (j & 1) * 0.5) * cw, py = (j + 0.5) * ch, dx = x - px, dy = y - py;
      const dd = Math.max(Math.abs(dx) * 0.866 + Math.abs(dy) * 0.5, Math.abs(dy)) / (ch * 0.58);
      if (dd < best) best = dd;
    }
    H[y * W + x] = best < 0.8 ? 0 : sstep(0.8, 0.95, best);
  }
  const t = normalTex(H, W, Hh, 6);
  t.repeat.set(20, 20);
  return t;
});
/**
 * Dibujo del neumático (normal map). u = vuelta (se repite 'reps' veces), v = perfil de
 * talón a talón; [v0, v1] = banda de rodamiento. Tacos con surcos laterales en V y laminillas;
 * flanco liso con anillos finos (sin textos ni marcas).
 */
function treadTex(v0, v1, key) {
  return texCache('dibujo:' + key, () => {
    const W = 512, Hh = 256, H = new Float32Array(W * Hh);
    for (let y = 0; y < Hh; y++) {
      const v = 1 - (y + 0.5) / Hh; // la fila 0 del canvas es v = 1 (flipY)
      const inTread = v > v0 && v < v1, tv = (v - (v0 + v1) / 2) / ((v1 - v0) / 2); // -1..1
      for (let x = 0; x < W; x++) {
        const u = (x + 0.5) / W;
        let h = 1;
        if (inTread) {
          const ph = u * 6 + Math.abs(tv) * 0.55;                 // 6 pasos por tesela, en V
          const f = ph - Math.floor(ph);
          if (Math.abs(tv) > 0.62) { if (f < 0.11) h = 0.15; }     // surcos de hombro anchos
          else if (f < 0.05) h = 0.2;                               // surcos laterales
          const sp = u * 18 + tv * 0.9, fs = sp - Math.floor(sp);   // laminillas
          if (Math.abs(tv) < 0.62 && fs < 0.035) h = Math.min(h, 0.55);
        } else {
          const side = v < v0 ? (v0 - v) / v0 : (v - v1) / (1 - v1); // 0 junto a la banda → 1 en el talón
          h = 0.5 + 0.06 * Math.sin(side * 70) * sstep(0.25, 0.4, side) * (1 - sstep(0.72, 0.8, side));
          if (side < 0.12) { const ph = u * 6, f = ph - Math.floor(ph); h -= f < 0.08 ? 0.3 * (1 - side / 0.12) : 0; }
          if (side > 0.84 && side < 0.9) h += 0.25;                 // reborde protector de llanta
        }
        H[y * W + x] = h;
      }
    }
    return normalTex(H, W, Hh, 5, false);
  });
}

// ---------------------------------------------------------------- materiales propios
const isLight = (hex) => { const c = new THREE.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.55; };
/** Pintura de carrocería: metalizada (MeshPhysical, clearcoat 1 / 0,05, metalness 0,6 + escamas)
 *  o sólida si el color es muy claro (los blancos de flota son lisos, no metalizados). */
function paintMat(M, color) {
  const c = new THREE.Color(color), hex = '#' + c.getHexString(), metallic = !isLight(hex);
  return own(M, 'pintura:' + hex, () => {
    const fl = metallic ? flakeTex() : null;
    const m = new THREE.MeshPhysicalMaterial({
      color: c, metalness: metallic ? 0.6 : 0.0, roughness: metallic ? 0.34 : 0.26,
      clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.0,
    });
    if (fl) { m.normalMap = fl; m.normalScale = new THREE.Vector2(0.22, 0.22); }
    m.name = 'pintura' + (metallic ? 'Metal' : 'Solida') + hex;
    return m;
  });
}
const physical = (p) => () => new THREE.MeshPhysicalMaterial(p);
const standard = (p) => () => new THREE.MeshStandardMaterial(p);
const OFF = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };
/** Juego de materiales del vehículo (lightsOn cambia sólo los emisivos). */
function vehicleMats(M, { color, lightsOn, seatTone = 0 }) {
  const grain = grainTex(), hexN = hexTex();
  const withN = (m, t, s) => { if (t) { m.normalMap = t; m.normalScale = new THREE.Vector2(s, s); } return m; };
  const on = !!lightsOn;
  return {
    paint: paintMat(M, color),
    clad: own(M, 'revestimiento', () => withN(new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.82, metalness: 0 }), grain, 0.35)),
    bumperGrey: own(M, 'paragolpesGris', () => withN(new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.8, metalness: 0 }), grain, 0.4)),
    mesh: own(M, 'rejillaPanal', () => withN(new THREE.MeshStandardMaterial({ color: 0x0d0e0f, roughness: 0.6, metalness: 0.2, ...OFF }), hexN, 0.9)),
    blackGloss: own(M, 'negroPiano', physical({ color: 0x050506, roughness: 0.14, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.06 })),
    gap: own(M, 'juntaPuerta', standard({ color: 0x020202, roughness: 0.95, metalness: 0, ...OFF })),
    chrome: base(M, 'chrome'),
    alu: base(M, 'aluminumGrey'),
    rubber: base(M, 'rubberBlack'),
    glassClear: own(M, 'vidrioClaro', physical({ color: 0x24333a, roughness: 0.03, metalness: 0, ior: 1.52, transparent: true, opacity: 0.5, envMapIntensity: 2.2, depthWrite: false })),
    glassTint: own(M, 'vidrioPolarizado', physical({ color: 0x07090b, roughness: 0.03, metalness: 0, ior: 1.52, transparent: true, opacity: 0.82, envMapIntensity: 1.8, depthWrite: false })),
    lens: own(M, 'micaOptica', physical({ color: 0xffffff, roughness: 0.02, metalness: 0, ior: 1.49, transparent: true, opacity: 0.16, envMapIntensity: 2.6, depthWrite: false })),
    housing: own(M, 'carcasaOptica', standard({ color: 0x1b1d20, roughness: 0.28, metalness: 0.75 })),
    led: on ? own(M, 'ledBlanco:on', standard({ color: 0xffffff, emissive: 0xeef4ff, emissiveIntensity: 6, roughness: 0.3 }))
      : own(M, 'ledBlanco:off', standard({ color: 0xd6dbe0, roughness: 0.2, metalness: 0.15 })),
    tail: on ? own(M, 'ledRojo:on', standard({ color: 0x2a0000, emissive: 0xff1608, emissiveIntensity: 4, roughness: 0.25 }))
      : own(M, 'ledRojo:off', physical({ color: 0x8c0e0a, roughness: 0.16, clearcoat: 0.7, clearcoatRoughness: 0.05 })),
    redLens: own(M, 'micaRoja', physical({ color: 0x3d0504, roughness: 0.1, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.04 })),
    amber: own(M, 'micaAmbar', physical({ color: 0xb8650f, roughness: 0.12, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.05 })),
    interior: own(M, 'interiorAuto', standard({ color: 0x1c1d1f, roughness: 0.86 })),
    seat: seatTone ? own(M, 'tapizadoGris', standard({ color: 0x5c5850, roughness: 0.92 })) : own(M, 'tapizadoNegro', standard({ color: 0x232427, roughness: 0.9 })),
    headliner: own(M, 'tapizadoTecho', standard({ color: 0x8f8c85, roughness: 0.95 })),
    disc: own(M, 'discoFreno', standard({ color: 0x5f6164, metalness: 0.85, roughness: 0.4 })),
    caliper: own(M, 'pinzaFreno', physical({ color: 0x2e3033, metalness: 0.3, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.1 })),
  };
}

// =====================================================================
// PATENTE ARGENTINA (formato MERCOSUR)
// =====================================================================
const PLATE_W = 0.40, PLATE_H = 0.13, PLATE_T = 0.003;
const PLATE_FONT = '"Arial Narrow","Roboto Condensed","Liberation Sans Narrow","Nimbus Sans Narrow","Helvetica Neue",Arial,sans-serif';

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}
/** Texto comprimido horizontalmente para entrar en 'maxW' (tipografía condensada). */
function fitText(ctx, text, cx, cy, maxW, squeeze = 1) {
  const tw = Math.max(1, ctx.measureText(text).width);
  const sx = Math.min(squeeze, maxW / tw);
  ctx.save(); ctx.translate(cx, cy); ctx.scale(sx, 1); ctx.fillText(text, 0, 0); ctx.restore();
}
/** Dibuja la patente: fondo blanco con ondas de seguridad tenues, franja azul con la leyenda,
 *  banderita celeste-blanca genérica, caracteres negros condensados y borde negro.
 *  mask = true: sólo relieve (caracteres y borde) en blanco sobre negro, para el normal map. */
function drawPlate(ctx, w, h, text, mask = false) {
  const r = h * 0.07, bh = h * 0.235, lw = h * 0.032;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  roundRectPath(ctx, 1, 1, w - 2, h - 2, r); ctx.clip();
  ctx.fillStyle = mask ? '#000' : '#f6f6f2'; ctx.fillRect(0, 0, w, h);
  if (!mask) {
    ctx.strokeStyle = 'rgba(96,124,168,0.11)'; ctx.lineWidth = Math.max(1, h * 0.008);
    for (let k = 0; k < 10; k++) {
      ctx.beginPath();
      for (let x = 0; x <= w; x += 4) { const y = bh + h * 0.06 + k * h * 0.072 + Math.sin((x / w) * TAU * 2.5 + k * 0.9) * h * 0.022; if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
    }
    ctx.fillStyle = '#0f3d99'; ctx.fillRect(0, 0, w, bh);
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.round(bh * 0.6)}px Arial,Helvetica,sans-serif`;
    fitText(ctx, 'REPÚBLICA ARGENTINA', w / 2, bh * 0.54, w * 0.6);
    // banderita genérica (franjas celeste-blanca-celeste con un sol simple)
    const fw = w * 0.075, fh = bh * 0.62, fx = w * 0.885, fy = (bh - fh) / 2;
    ctx.fillStyle = '#75aadb'; ctx.fillRect(fx, fy, fw, fh);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(fx, fy + fh / 3, fw, fh / 3);
    ctx.fillStyle = '#e8a90c'; ctx.beginPath(); ctx.arc(fx + fw / 2, fy + fh / 2, fh * 0.11, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1; ctx.strokeRect(fx, fy, fw, fh);
  }
  ctx.fillStyle = mask ? '#fff' : '#111214'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.round(h * 0.6)}px ${PLATE_FONT}`;
  fitText(ctx, String(text || '').toUpperCase(), w / 2, bh + (h - bh) * 0.52, w * 0.86, 0.9);
  ctx.restore();
  ctx.strokeStyle = mask ? '#fff' : '#121314'; ctx.lineWidth = lw;
  roundRectPath(ctx, lw / 2 + 1, lw / 2 + 1, w - lw - 2, h - lw - 2, r); ctx.stroke();
}
/** Relieve de la chapa estampada: máscara → desenfoque → normal map. */
function embossInto(maskCanvas, tex) {
  const w = maskCanvas.width, h = maskCanvas.height;
  const src = maskCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  let H = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) H[i] = src[i * 4] / 255;
  const blur = (A, horiz) => {
    const B = new Float32Array(w * h), R = 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let k = -R; k <= R; k++) { const xx = horiz ? clamp(x + k, 0, w - 1) : x, yy = horiz ? y : clamp(y + k, 0, h - 1); s += A[yy * w + xx]; n++; }
      B[y * w + x] = s / n;
    }
    return B;
  };
  H = blur(blur(H, true), false);
  const ctx = tex.image.getContext('2d'), img = ctx.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = (H[y * w + Math.min(w - 1, x + 1)] - H[y * w + Math.max(0, x - 1)]) * 2.2;
    const gy = (H[Math.min(h - 1, y + 1) * w + x] - H[Math.max(0, y - 1) * w + x]) * 2.2;
    const inv = 127.5 / Math.sqrt(gx * gx + gy * gy + 1), i = (y * w + x) * 4;
    d[i] = 128 - gx * inv; d[i + 1] = 128 + gy * inv; d[i + 2] = 128 + inv; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  tex.needsUpdate = true;
}
let _plateGeo = null;
/** Geometría compartida: chapa de 0,40 × 0,13 × 0,003 m, dorso en z = 0, cara impresa hacia +Z. */
function plateGeometry() {
  if (_plateGeo) return _plateGeo;
  const g = new THREE.BoxGeometry(PLATE_W, PLATE_H, PLATE_T).translate(0, 0, PLATE_T / 2);
  const uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) if (n.getZ(i) < 0.5) uv.setXY(i, 0.004, 0.5); // cantos y dorso: borde negro
  g.setAttribute('uv1', uv.clone());
  _plateGeo = g;
  return g;
}

/**
 * Patente argentina MERCOSUR de 0,40 × 0,13 m (Mesh). Centrada en X/Y, dorso en z = 0 y
 * cara impresa mirando a +Z. userData.setText(text) redibuja la chapa (y su relieve).
 * front: sólo informativo (delantera / trasera usan el mismo formato).
 */
export function makePlateAR(text = 'AC 318 PL', { front = true } = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.18, alphaTest: 0.5 });
  mat.name = 'patenteAR';
  const m = new THREE.Mesh(plateGeometry(), mat);
  m.name = front ? 'patenteDelantera' : 'patenteTrasera';
  m.castShadow = false; m.receiveShadow = true;
  let canvas = null, maskC = null, tex = null, ntex = null;
  if (hasDOM()) {
    const W = 512, H = Math.round(512 * PLATE_H / PLATE_W);
    canvas = newCanvas(W, H); maskC = newCanvas(W, H);
    maskC.getContext('2d', { willReadFrequently: true }); // el relieve se lee con getImageData
    tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    ntex = new THREE.CanvasTexture(newCanvas(W, H)); ntex.colorSpace = THREE.NoColorSpace;
    mat.map = tex; mat.normalMap = ntex; mat.normalScale = new THREE.Vector2(0.6, 0.6);
  }
  const setText = (t) => {
    m.userData.text = String(t == null ? '' : t);
    if (!canvas) return m;
    drawPlate(canvas.getContext('2d'), canvas.width, canvas.height, m.userData.text, false);
    drawPlate(maskC.getContext('2d'), maskC.width, maskC.height, m.userData.text, true);
    tex.needsUpdate = true;
    embossInto(maskC, ntex);
    return m;
  };
  m.userData = { kind: 'plateAR', front: !!front, text: '', size: { w: PLATE_W, h: PLATE_H, t: PLATE_T } };
  Object.defineProperty(m.userData, 'setText', { value: setText, enumerable: false, writable: true, configurable: true });
  setText(text);
  return m;
}

// =====================================================================
// MOTOR DE CARROCERÍA: silueta lateral + secciones + loft con mapa de materiales
// =====================================================================

/** Silueta lateral cerrada por puntos de control [z, y] (spline). Devuelve tablas:
 *  upper(z)/lower(z) = alto superior/inferior en el eje del vehículo; faceF(y)/faceR(y) =
 *  z más adelantado / más atrasado a la altura y. upperExt/lowerExt se prolongan más allá
 *  de las puntas (se cruzan en la "nariz") para cerrar las secciones extremas. */
function makeSilhouette(ctrl) {
  const pts = catmullClosed(ctrl, 30);
  let iMax = 0, iMin = 0;
  for (let i = 1; i < pts.length; i++) { if (pts[i][0] > pts[iMax][0]) iMax = i; if (pts[i][0] < pts[iMin][0]) iMin = i; }
  const zMax = pts[iMax][0], zMin = pts[iMin][0], yNoseF = pts[iMax][1], yNoseR = pts[iMin][1];
  const res = 0.001, nz = Math.floor((zMax - zMin) / res) + 2, ny = Math.floor(2.6 / res) + 2;
  const up = new Float32Array(nz).fill(-1e9), lo = new Float32Array(nz).fill(1e9);
  const fz = new Float32Array(ny).fill(-1e9), rz = new Float32Array(ny).fill(1e9);
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const z0 = Math.min(a[0], b[0]), z1 = Math.max(a[0], b[0]);
    for (let k = Math.max(0, Math.ceil((z0 - zMin) / res)); k <= Math.min(nz - 1, Math.floor((z1 - zMin) / res)); k++) {
      const zz = zMin + k * res, t = b[0] !== a[0] ? (zz - a[0]) / (b[0] - a[0]) : 0.5, y = lerp(a[1], b[1], t);
      if (y > up[k]) up[k] = y; if (y < lo[k]) lo[k] = y;
    }
    const y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    for (let k = Math.max(0, Math.ceil(y0 / res)); k <= Math.min(ny - 1, Math.floor(y1 / res)); k++) {
      const yy = k * res, t = b[1] !== a[1] ? (yy - a[1]) / (b[1] - a[1]) : 0.5, z = lerp(a[0], b[0], t);
      if (z > fz[k]) fz[k] = z; if (z < rz[k]) rz[k] = z;
    }
  }
  // puntas exactas y celdas vacías (rellenar con la vecina válida)
  up[0] = lo[0] = yNoseR; up[nz - 1] = lo[nz - 1] = yNoseF;
  for (let k = 1; k < nz; k++) { if (up[k] < -1e8) up[k] = up[k - 1]; if (lo[k] > 1e8) lo[k] = lo[k - 1]; }
  const tab = (A, x0, step) => (x) => {
    const f = (x - x0) / step, i = clamp(Math.floor(f), 0, A.length - 2), t = clamp(f - i, 0, 1);
    return A[i] + (A[i + 1] - A[i]) * t;
  };
  const upper = tab(up, zMin, res), lower = tab(lo, zMin, res), K = 6;
  return {
    zMin, zMax, yNoseF, yNoseR, upper, lower,
    upperExt: (zz) => (zz > zMax ? yNoseF - K * (zz - zMax) : zz < zMin ? yNoseR - K * (zMin - zz) : upper(zz)),
    lowerExt: (zz) => (zz > zMax ? yNoseF + K * (zz - zMax) : zz < zMin ? yNoseR + K * (zMin - zz) : lower(zz)),
    faceF: tab(fz, 0, res), faceR: tab(rz, 0, res),
  };
}

// Filas con nombre de cada media sección (lado +X), del centro inferior al centro del techo.
const ROW = {
  BC: 0, B1: 1, B2: 2, WI: 3, WO: 4, W2: 5, BF0: 6, BF1: 7, BF2: 8, LIP: 9, CL: 10, CLP: 11,
  D1: 12, D2: 13, SHL: 14, SH: 15, BL: 16, G0: 17, G1: 18, G2: 19, TF0: 20, TF1: 21, TF2: 22,
  T1: 23, T2: 24, T3: 25, T4: 26, T5: 27, TC: 28,
};
const J = 29;
const TOP_FR = [0.12, 0.27, 0.45, 0.65, 0.84, 1.0];

/**
 * Carrocería paramétrica. D define (todo en metros):
 *  sil (silueta), recF(x)/recR(x) (retroceso en planta del frente/cola), recess(z, x) (mezcla),
 *  crown(z, x) (comba lateral del techo/capot), Xs(z, y) (semiancho del costado a la altura y),
 *  xWell (pared interna del paso de rueda), sill(z) (borde inferior del zócalo), axles [{ z, R, top, base, p }],
 *  hClad(z) (alto del revestimiento sobre el borde inferior), cladOff(z) (resalto del revestimiento),
 *  ySh(z) (quiebre del hombro), yBelt(z) (línea de cintura), rT(z)/rB(z) (empalmes superior/inferior).
 */
function makeBody(D) {
  const sil = D.sil;
  const archEdge = (z) => {
    let y = -1;
    for (const a of D.axles) {
      const dz = Math.abs(z - a.z);
      if (dz < a.R) { const e = a.base + (a.top - a.base) * Math.pow(1 - Math.pow(dz / a.R, a.p), 1 / a.p); if (e > y) y = e; }
    }
    return y;
  };
  const edge = (z) => Math.max(D.sill(z), archEdge(z));
  // el escalón del zócalo / paso de rueda sólo existe entre los extremos de los arcos
  const zA = Math.min(...D.axles.map((a) => a.z - a.R)) - 0.03, zB = Math.max(...D.axles.map((a) => a.z + a.R)) + 0.03;
  const edgeW = (z) => sstep(zA - 0.06, zA, z) * (1 - sstep(zB, zB + 0.06, z));
  const Ybot0 = (z, x) => sil.lowerExt(z + D.recess(z, x));
  const Ybot = (z, x) => { const y0 = Ybot0(z, x); return x >= D.xWell ? Math.max(y0, lerp(y0, edge(z), edgeW(z))) : y0; };
  const Ytop = (z, x) => sil.upperExt(z + D.recess(z, x)) - D.crown(z, x);
  const Xs = D.Xs;

  /**
   * Media sección en z: Float64Array(J·2) con [x, y] por fila. Contorno = pieza inferior (piso /
   * paso de rueda / cara baja del paragolpes) → costado → pieza superior (techo / parabrisas / capot /
   * cara alta). Donde la cara recorta al costado, sus tramos empinados ("costado virtual") reciben las
   * filas del costado por altura: así las filas no saltan entre estaciones vecinas.
   */
  function section(z) {
    const P = new Float64Array(J * 2);
    const set = (j, p) => { P[j * 2] = p[0]; P[j * 2 + 1] = p[1]; };
    const pt = (j) => [P[j * 2], P[j * 2 + 1]];
    // ---- esquinas: inferior (costado ∩ piso) y superior (la raíz MÁS ALTA de hT)
    const yB0 = root((y) => y - Ybot(z, Xs(z, y)), -0.5, 2.6);
    const hT = (y) => Ytop(z, Xs(z, y)) - y;
    let yPos = -1;
    for (let y = yB0 + 0.003; y < 2.6; y += 0.015) if (hT(y) > 0.002) yPos = y;
    const side = yPos > 0;
    let xB, yB, xT, yT;
    if (side) { yB = yB0; xB = Xs(z, yB); yT = root(hT, yPos, Math.min(2.6, yPos + 0.015)); xT = Xs(z, yT); }
    else { // sin costado ("lente"): las caras superior e inferior se juntan en la punta
      const f = (x) => Ytop(z, x) - Ybot(z, x);
      if (f(0) <= 0) { const y = (Ytop(z, 0) + Ybot(z, 0)) / 2; for (let j = 0; j < J; j++) set(j, [0, y]); return P; }
      xB = xT = root(f, 0, 1.3); yB = yT = (Ytop(z, xB) + Ybot(z, xB)) / 2;
    }
    const hS = yT - yB, fade = side ? sstep(0.004, 0.06, hS) : 0;
    // ---- arcos de las piezas superior (esquina → eje) e inferior (eje → esquina)
    const Tpl = xT > 1e-5 ? sampleFn((x) => Ytop(z, x), xT, 0) : [[0, yT], [0, yT]];
    const Bpl = xB > 1e-5 ? sampleFn((x) => (x >= xB ? yB : Ybot(z, x)), 0, xB) : [[0, yB], [0, yB]];
    const T = arcOf(Tpl), Bt = arcOf(Bpl);
    const steep = (pl, from, dir) => { // largo del tramo empinado desde un extremo
      let acc = 0;
      for (let k = from; dir > 0 ? k < pl.length - 1 : k > 0; k += dir) {
        const q = pl[k + dir], p = pl[k], dx = Math.abs(q[0] - p[0]), dy = dir > 0 ? q[1] - p[1] : p[1] - q[1];
        if (dy < 0.84 * dx) break;
        acc += Math.hypot(dx, dy);
      }
      return acc;
    };
    let sV = steep(Tpl, 0, 1), sW = steep(Bpl, Bpl.length - 1, -1);
    const extT = !side || sV > 0.006, extB = !side || sW > 0.006;
    if (!extT) sV = 0;
    if (!extB) sW = 0;
    const rt = !extT ? Math.min(D.rT(z), hS * 0.4) : 0, rb = !extB ? Math.min(D.rB(z), hS * 0.3) : 0;
    const onT = (y) => (sV <= 1e-6 ? T.at(0) : T.at(root((s2) => T.at(s2)[1] - y, 0, sV, 30)));
    const onB = (y) => (sW <= 1e-6 ? Bt.at(Bt.len) : Bt.at(root((s2) => Bt.at(s2)[1] - y, Bt.len - sW, Bt.len, 30)));
    const yTop = extT ? T.at(sV)[1] : yT - rt, yBot = extB ? Bt.at(Bt.len - sW)[1] : yB + rb;
    // ---- pieza superior: empalme + filas por largo de arco
    const eT = extT ? Math.min(0.012, (T.len - sV) * 0.12) : 0;
    const sT0 = extT ? sV + eT : Math.min(rt, T.len * 0.4), TF2 = T.at(sT0);
    for (let k = 0; k < TOP_FR.length; k++) set(ROW.T1 + k, T.at(sT0 + (T.len - sT0) * TOP_FR[k]));
    set(ROW.TC, [0, T.at(T.len)[1]]);
    // ---- pieza inferior. Entre ruedas: piso → pared del paso de rueda (WI/WO) → techo del paso.
    //      En los voladizos (sin escalón): filas repartidas por largo de arco.
    const w = edgeW(z), eB = extB ? Math.min(0.012, (Bt.len - sW) * 0.12) : 0;
    const sEnd = extB ? Bt.len - sW - eB : Math.max(0, Bt.len - rb), BF0 = Bt.at(sEnd);
    const xWa = clamp(Math.min(D.xWell, xB - rb - 0.006), 0, xB);
    const byArc = (f) => Bt.at(sEnd * f)[0];
    const xs = [0, lerp(byArc(0.35), xWa * 0.36, w), lerp(byArc(0.58), xWa * 0.7, w), lerp(byArc(0.74), xWa, w)];
    for (let k = 0; k < 4; k++) set(ROW.BC + k, [xs[k], Ybot0(z, xs[k])]);
    set(ROW.WO, [xs[3], Ybot(z, xs[3])]);
    const Cl = arcOf(BF0[0] - xs[3] > 1e-5 ? sampleFn((x) => (x >= xB ? yB : Ybot(z, x)), xs[3], BF0[0]) : [[xs[3], Ybot(z, xs[3])], BF0]);
    set(ROW.W2, Cl.at(Cl.len * 0.5)); set(ROW.BF0, BF0);
    // ---- costado (real o virtual): filas a alturas con nombre, crecientes, dentro de [yBot, yTop]
    const ya = yBot, yb = yTop, tg = new Array(J).fill(0);
    const ysh = D.ySh(z), ybl = D.yBelt(z);
    tg[ROW.BF2] = ya; tg[ROW.LIP] = ya + 0.012; tg[ROW.CL] = yB + D.hClad(z, yB); tg[ROW.CLP] = tg[ROW.CL] + 0.0015;
    tg[ROW.SHL] = ysh - 0.035; tg[ROW.SH] = ysh;
    tg[ROW.D1] = lerp(tg[ROW.CLP], tg[ROW.SHL], 0.4); tg[ROW.D2] = lerp(tg[ROW.CLP], tg[ROW.SHL], 0.75);
    tg[ROW.BL] = ybl; tg[ROW.G0] = ybl + 0.02; tg[ROW.G2] = yb - 0.02; tg[ROW.G1] = (tg[ROW.G0] + tg[ROW.G2]) / 2; tg[ROW.TF0] = yb;
    const eps = Math.max(0, Math.min(0.0012, (yb - ya) / 16));
    let prev = ya - eps;
    for (let j = ROW.BF2; j <= ROW.TF0; j++) { const v = Math.max(j === ROW.BF2 ? ya : tg[j], prev + eps); tg[j] = v; prev = v; }
    let nxt = yb + eps;
    for (let j = ROW.TF0; j >= ROW.BF2; j--) { if (tg[j] > nxt - eps) tg[j] = nxt - eps; nxt = tg[j]; }
    const off = D.cladOff(z) * fade;
    for (let j = ROW.BF2; j <= ROW.TF0; j++) {
      const y = clamp(tg[j], ya, yb);
      if (y < yB) { set(j, onB(y)); continue; }
      if (!side || y > yT) { set(j, onT(y)); continue; }
      let x = Xs(z, y);
      if (j === ROW.BF2 || j === ROW.LIP || j === ROW.CL) x += off;
      set(j, [x, y]);
    }
    // ---- empalmes: Bézier cuadrática en esquinas reales; sobre el arco si hay tramo virtual
    const q = (a, c, b2) => [0.25 * a[0] + 0.5 * c[0] + 0.25 * b2[0], 0.25 * a[1] + 0.5 * c[1] + 0.25 * b2[1]];
    set(ROW.BF1, extB ? Bt.at(sEnd + eB * 0.5) : q(BF0, [xB, yB], pt(ROW.BF2)));
    set(ROW.TF2, TF2);
    set(ROW.TF1, extT ? T.at(sV + eT * 0.5) : q(pt(ROW.TF0), [xT, yT], TF2));
    return P;
  }
  return { D, sil, section, Ytop, Ybot, Ybot0, Xs, edge, archEdge, edgeW };
}

/** Estaciones (z) del loft: base cada 10 cm + adaptativas por curvatura de la silueta (también
 *  desplazada por el retroceso en planta, así las esquinas del frente/cola quedan bien resueltas),
 *  arcos de rueda (más densas en los extremos verticales), puntas y estaciones forzadas. */
function stationList(body, forced = []) {
  const { sil, D } = body, zs = [];
  for (let z = sil.zMin; z <= sil.zMax; z += 0.1) zs.push(z);
  const walk = (fn, z0, z1, dAng, dLen) => {
    let zl = z0, yl = fn(z0), ang = null, acc = 0, zp = z0, yp = yl;
    for (let z = z0 + 0.001; z <= z1; z += 0.001) {
      const y = fn(z), a = Math.atan2(y - yp, z - zp);
      if (ang === null) ang = a;
      acc += Math.hypot(z - zp, y - yp);
      if (Math.abs(a - ang) >= dAng || acc >= dLen) { zs.push(z); ang = a; acc = 0; zl = z; yl = y; }
      zp = z; yp = y;
    }
  };
  const dA = (6 * PI) / 180;
  walk(sil.upper, sil.zMin, sil.zMax, dA, 0.1);
  walk(sil.lower, sil.zMin, sil.zMax, dA * 1.6, 0.2);
  for (const x of [0.5, 0.72, 0.84]) {
    walk((z) => body.Ytop(z, x), sil.zMax - 0.5, sil.zMax, dA, 0.08);
    walk((z) => body.Ytop(z, x), sil.zMin, sil.zMin + 0.5, dA, 0.08);
    walk((z) => body.Ybot0(z, x), sil.zMax - 0.45, sil.zMax, dA * 1.6, 0.1);
    walk((z) => body.Ybot0(z, x), sil.zMin, sil.zMin + 0.45, dA * 1.6, 0.1);
  }
  for (const a of D.axles) {
    for (let k = -12; k <= 12; k++) zs.push(a.z + a.R * Math.sin((k / 12) * HPI));
    for (const s of [-1, 1]) zs.push(a.z + s * (a.R - 0.003), a.z + s * (a.R + 0.006));
  }
  for (let k = 1; k <= 8; k++) { const d = 0.05 * (k / 8) ** 2; zs.push(sil.zMax - d, sil.zMin + d); }
  const all = zs.map((z) => [z, false]).concat(forced.map((z) => [z, true]));
  all.push([sil.zMin, true], [sil.zMax, true]);
  all.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [z, f] of all) {
    if (z < sil.zMin || z > sil.zMax) continue;
    const last = out[out.length - 1];
    if (!last || z - last[0] > (f || last[1] ? 0.0015 : 0.004)) out.push([z, f]);
    else if (f && !last[1]) out[out.length - 1] = [z, f];
  }
  return out.map((o) => o[0]);
}

/** Recorta un polígono (vértices = [x,y,z,nx,ny,nz,u,v]) por la isolínea f = c → [debajo, encima]. */
function clipPoly(poly, f, c) {
  const A = [], Af = [], B = [], Bf = [], n = poly.length;
  for (let k = 0; k < n; k++) {
    const p = poly[k], q = poly[(k + 1) % n], fp = f[k], fq = f[(k + 1) % n];
    if (fp <= c) { A.push(p); Af.push(fp); }
    if (fp >= c) { B.push(p); Bf.push(fp); }
    if ((fp < c && fq > c) || (fp > c && fq < c)) {
      const t = (c - fp) / (fq - fp), m = p.map((v, i) => v + (q[i] - v) * t), l = Math.hypot(m[3], m[4], m[5]) || 1;
      m[3] /= l; m[4] /= l; m[5] /= l;
      A.push(m); Af.push(c); B.push(m); Bf.push(c);
    }
  }
  return [A.length >= 3 ? { poly: A, f: Af } : null, B.length >= 3 ? { poly: B, f: Bf } : null];
}

/**
 * Piel del loft (ambos lados). matFn(j, zc, side, yc, fc) → clave de material o null (sin cara);
 * creases = filas con quiebre (normales separadas a cada lado); inner = { t, fn } genera el forro
 * interior (desplazado hacia adentro, caras hacia adentro); cut = { from, to, field(x, y, z), values }
 * recorta los triángulos de las bandas [from, to] por las isolíneas field = values (límites curvos
 * exactos, sin escalones) y pasa a matFn el valor del campo (fc) de cada pedazo.
 * Devuelve Map(clave → BufferGeometry no indexada con position/normal/uv).
 */
function buildLoft(body, stations0, matFn, { creases = [], inner = null, cut = null } = {}) {
  const stations = stations0, S = stations.map((z) => body.section(z));
  const n = stations.length;
  const C = new Set(creases);
  const bandLo = [], bandHi = [];
  for (let j = 0; j < J - 1; j++) {
    let lo = j; while (lo > 0 && !C.has(lo)) lo--;
    let hi = j + 1; while (hi < J - 1 && !C.has(hi)) hi++;
    bandLo.push(lo); bandHi.push(hi);
  }
  const X = (i, j) => S[i][j * 2], Y = (i, j) => S[i][j * 2 + 1];
  // punto de la fila j (j < 0 o j > J-1: fila espejada del otro lado del eje)
  const PP = (i, j) => {
    if (j < 0) return [-X(i, -j), Y(i, -j), stations[i]];
    if (j > J - 1) { const k = 2 * (J - 1) - j; return [-X(i, k), Y(i, k), stations[i]]; }
    return [X(i, j), Y(i, j), stations[i]];
  };
  const cache = new Map();
  const normal = (i, j, lo, hi) => {
    const key = (i * J + j) * J * 64 + lo * 64 + hi;
    let v = cache.get(key);
    if (v) return v;
    let dj = null, di = null;
    for (let w = 1; w <= 4 && !dj; w++) {
      const jm = j - w < lo ? (lo === 0 ? j - w : lo) : j - w, jp = j + w > hi ? (hi === J - 1 ? j + w : hi) : j + w;
      const a = PP(i, jm), b = PP(i, jp), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      if (Math.hypot(d[0], d[1], d[2]) > 1e-7) dj = d;
    }
    for (let w = 1; w <= 5 && !di; w++) {
      const a = PP(Math.max(0, i - w), j), b = PP(Math.min(n - 1, i + w), j), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      if (Math.hypot(d[0], d[1], d[2]) > 1e-7) di = d;
    }
    let nx = 0, ny = 0, nz = 0;
    if (dj && di) { nx = dj[1] * di[2] - dj[2] * di[1]; ny = dj[2] * di[0] - dj[0] * di[2]; nz = dj[0] * di[1] - dj[1] * di[0]; }
    let l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) { nx = X(i, j); ny = Y(i, j) - 0.8; nz = i === 0 ? -0.6 : i === n - 1 ? 0.6 : 0; l = Math.hypot(nx, ny, nz) || 1; }
    v = [nx / l, ny / l, nz / l];
    cache.set(key, v);
    return v;
  };
  // UV en metros: u = distancia a lo largo de las estaciones, v = arco de la sección
  const U = new Float64Array(n * J), Vv = new Float64Array(n * J);
  for (let i = 0; i < n; i++) for (let j = 0; j < J; j++) {
    if (i > 0) U[i * J + j] = U[(i - 1) * J + j] + Math.hypot(X(i, j) - X(i - 1, j), Y(i, j) - Y(i - 1, j), stations[i] - stations[i - 1]);
    if (j > 0) Vv[i * J + j] = Vv[i * J + j - 1] + Math.hypot(X(i, j) - X(i, j - 1), Y(i, j) - Y(i, j - 1));
  }
  const out = new Map();
  const bucket = (k) => { let b = out.get(k); if (!b) { b = { p: [], n: [], u: [] }; out.set(k, b); } return b; };
  const tri = (b, A, B, Cc) => {
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = Cc[0] - A[0], vy = Cc[1] - A[1], vz = Cc[2] - A[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-16) return;
    for (const V of [A, B, Cc]) { b.p.push(V[0], V[1], V[2]); b.n.push(V[3], V[4], V[5]); b.u.push(V[6], V[7]); }
  };
  const emit = (poly, key) => { const b = bucket(key); for (let k = 1; k < poly.length - 1; k++) tri(b, poly[0], poly[k], poly[k + 1]); };
  const TR = { 1: [[0, 1, 3], [1, 2, 3]], '-1': [[0, 3, 1], [1, 3, 2]] };
  for (let i = 0; i < n - 1; i++) {
    const zc = (stations[i] + stations[i + 1]) / 2;
    for (let j = 0; j < J - 1; j++) {
      const yc = (Y(i, j) + Y(i, j + 1) + Y(i + 1, j) + Y(i + 1, j + 1)) / 4;
      const lo = bandLo[j], hi = bandHi[j];
      const ids = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
      const useCut = cut && j >= cut.from && j <= cut.to;
      const F = useCut ? ids.map(([a, b]) => cut.field(X(a, b), Y(a, b), stations[a])) : null;
      const fc = F ? (F[0] + F[1] + F[2] + F[3]) / 4 : undefined;
      const cuts = F ? cut.values.filter((c) => c > Math.min(...F) && c < Math.max(...F)) : [];
      for (const side of [1, -1]) {
        const V = ids.map(([a, b]) => { const nn = normal(a, b, lo, hi); return [side * X(a, b), Y(a, b), stations[a], side * nn[0], nn[1], nn[2], U[a * J + b], Vv[a * J + b]]; });
        for (const t of TR[side]) {
          let pieces = [{ poly: t.map((k) => V[k]), f: F ? t.map((k) => F[k]) : null }];
          for (const c of cuts) {
            const nx = [];
            for (const pc of pieces) { const [A, B] = clipPoly(pc.poly, pc.f, c); if (A) nx.push(A); if (B) nx.push(B); }
            pieces = nx;
          }
          for (const pc of pieces) {
            const key = matFn(j, zc, side, yc, pc.f ? pc.f.reduce((s, v) => s + v, 0) / pc.f.length : undefined);
            if (key) emit(pc.poly, key);
          }
        }
        const ik = inner ? inner.fn(j, zc, side, yc, fc) : null;
        if (ik) {
          const t = inner.t;
          const Vi = ids.map(([a, b]) => { const nn = normal(a, b, 0, J - 1); return [side * (X(a, b) - nn[0] * t), Y(a, b) - nn[1] * t, stations[a] - nn[2] * t, -side * nn[0], -nn[1], -nn[2], U[a * J + b], Vv[a * J + b]]; });
          const bk = bucket(ik), T = side > 0 ? [[0, 3, 1], [1, 3, 2]] : [[0, 1, 3], [1, 2, 3]];
          for (const [a0, b0, c0] of T) { // descarta astillas plegadas por el desplazamiento hacia adentro
            const A = Vi[a0], Bv = Vi[b0], Cv = Vi[c0];
            const ux = Bv[0] - A[0], uy = Bv[1] - A[1], uz = Bv[2] - A[2], vx = Cv[0] - A[0], vy = Cv[1] - A[1], vz = Cv[2] - A[2];
            const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
            if (fx * (A[3] + Bv[3] + Cv[3]) + fy * (A[4] + Bv[4] + Cv[4]) + fz * (A[5] + Bv[5] + Cv[5]) > 0) tri(bk, A, Bv, Cv);
          }
        }
      }
    }
  }
  const geos = new Map();
  for (const [k, b] of out) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2));
    geos.set(k, g);
  }
  return geos;
}

// ---------------------------------------------------------------- muestreo de la superficie analítica
/** Puntos y normales sobre la carrocería para apoyar detalles (con despegue 'off' en metros). */
function surfaceOf(body) {
  const { D, sil } = body, e = 0.0015;
  const sideP = (z, y, side = 1, off = 0) => {
    const x = D.Xs(z, y), dxdy = (D.Xs(z, y + e) - D.Xs(z, y - e)) / (2 * e), dxdz = (D.Xs(z + e, y) - D.Xs(z - e, y)) / (2 * e);
    const nn = V3(1, -dxdy, -dxdz).normalize(), p = V3(x, y, z).addScaledVector(nn, off);
    if (side < 0) { p.x = -p.x; nn.x = -nn.x; }
    return { p, n: nn };
  };
  const topP = (z, x, off = 0) => {
    const ax = Math.abs(x), sg = x < 0 ? -1 : 1;
    const y = body.Ytop(z, ax), dydx = sg * (body.Ytop(z, ax + e) - body.Ytop(z, Math.abs(ax - e))) / (ax < e ? ax + e : 2 * e);
    const dydz = (body.Ytop(z + e, ax) - body.Ytop(z - e, ax)) / (2 * e);
    const nn = V3(-dydx, 1, -dydz).normalize();
    return { p: V3(x, y, z).addScaledVector(nn, off), n: nn };
  };
  // z de la cara frontal (end = 1) o trasera (end = -1) en (x, y), invirtiendo EXACTAMENTE las mismas
  // funciones que genera el loft (Ytop arriba de la "nariz" local, Ybot debajo).
  // (la búsqueda arranca en el voladizo, más allá de los pasos de rueda: ahí Ytop/Ybot son monótonas)
  const zOF = Math.max(...D.axles.map((a) => a.z + a.R)) + 0.005, zOR = Math.min(...D.axles.map((a) => a.z - a.R)) - 0.005;
  const faceZ = (end, x, y) => {
    const zE = end > 0 ? sil.zMax + 0.03 : sil.zMin - 0.03, zA = end > 0 ? Math.max(zOF, sil.zMax - 0.75) : Math.min(zOR, sil.zMin + 0.75);
    const zn = root((z) => body.Ytop(z, x) - body.Ybot(z, x), zA, zE, 24);
    return y >= body.Ytop(zn, x) ? root((z) => body.Ytop(z, x) - y, zA, zn, 24) : root((z) => body.Ybot(z, x) - y, zA, zn, 24);
  };
  // Contorno en planta a la altura y: del eje (s = 0) hacia +X por el frente (end = 1) o la cola
  // (end = -1) y luego a lo largo del costado. Permite bandas que "envuelven" las esquinas.
  // Se cachea cada 4 mm de altura y se interpola entre los dos más cercanos.
  const plans = new Map();
  const planQ = (end, k) => {
    const key = end * 100000 + k;
    let pl = plans.get(key);
    if (pl) return pl;
    const y = k * 0.004, zf = (x) => faceZ(end, x, y);
    const xJ = root((x) => x - D.Xs(zf(x), y), 0, 1.25, 22), zJ = zf(xJ), pts = [];
    for (let i = 0; i <= 30; i++) { const x = xJ * (1 - (1 - i / 30) ** 2); pts.push([x, zf(x)]); }
    let sJ = 0;
    for (let i = 1; i < pts.length; i++) sJ += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    for (let i = 1; i <= 24; i++) { const z = zJ - end * 1.6 * (i / 24) ** 1.4; pts.push([D.Xs(z, y), z]); }
    pl = arcOf(pts); pl.xJ = xJ; pl.sJ = sJ; pl.zJ = zJ;
    plans.set(key, pl);
    return pl;
  };
  const planAt = (end, s, y) => {
    const f = y / 0.004, k = Math.floor(f), t = f - k, a = planQ(end, k).at(s), b = planQ(end, k + 1).at(s);
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  };
  /** Largo de arco (en planta, a la altura y) desde el eje hasta la unión cara ↔ costado. */
  const sJunction = (end, y) => planQ(end, Math.round(y / 0.004)).sJ;
  /** Largo de arco hasta el extremo del paso de rueda (menos 'gap'), a la altura y: alcance de bandas envolventes. */
  const sToArch = (end, y, gap = 0.015) => {
    const pl = planQ(end, Math.round(y / 0.004)), zArch = end > 0 ? zOF : zOR;
    return pl.sJ + Math.max(0, Math.abs(pl.zJ - zArch) - gap);
  };
  /** Punto en coordenadas "desenvueltas" (s, y) del frente/cola; side = ±1 elige el lado. */
  const wrapP = (end, s, y, off = 0, side = 1) => {
    const f = (ss, yy) => { const q = planAt(end, Math.max(0, ss), yy); return V3(q[0], yy, q[1]); };
    const p = f(s, y), ds = f(s + e, y).sub(f(s - e, y)), dy = f(s, y + 0.002).sub(f(s, y - 0.002));
    const nn = new THREE.Vector3().crossVectors(ds, dy).normalize();
    if (nn.z * end + nn.x * 0.25 < 0) nn.negate();
    p.addScaledVector(nn, off);
    if (side < 0) { p.x = -p.x; nn.x = -nn.x; }
    return { p, n: nn };
  };
  return { sideP, topP, wrapP, sJunction, sToArch, faceZ };
}

// ---------------------------------------------------------------- utilidades de geometría
const _C0 = V3(0, 0.75, 0);
/** Grilla (nu × nv) sobre una superficie: f(u, v) → Vector3. Normales por diferencias, orientadas
 *  según ref (Vector3 fijo o función p → dirección "afuera"; por defecto desde el centro del auto). */
function gridGeo(nu, nv, f, { ref = null, us = 1, vs = 1 } = {}) {
  const P = [];
  for (let iv = 0; iv <= nv; iv++) for (let iu = 0; iu <= nu; iu++) P.push(f(iu / nu, iv / nv));
  const id = (iu, iv) => iv * (nu + 1) + iu;
  const N = P.map((p, k) => {
    const iu = k % (nu + 1), iv = Math.floor(k / (nu + 1));
    const du = P[id(Math.min(nu, iu + 1), iv)].clone().sub(P[id(Math.max(0, iu - 1), iv)]);
    const dv = P[id(iu, Math.min(nv, iv + 1))].clone().sub(P[id(iu, Math.max(0, iv - 1))]);
    const nn = new THREE.Vector3().crossVectors(du, dv);
    return nn.lengthSq() > 1e-18 ? nn.normalize() : null;
  });
  const mid = id(Math.floor(nu / 2), Math.floor(nv / 2));
  const fb = N.find((q) => q) || V3(0, 1, 0);
  for (let k = 0; k < N.length; k++) if (!N[k]) N[k] = fb.clone();
  const r = ref ? (ref.isVector3 ? ref : ref(P[mid])) : P[mid].clone().sub(_C0);
  const sg = N[mid].dot(r) < 0 ? -1 : 1;
  const pos = [], nor = [], uv = [], idx = [];
  P.forEach((p, k) => { pos.push(p.x, p.y, p.z); nor.push(N[k].x * sg, N[k].y * sg, N[k].z * sg); uv.push(((k % (nu + 1)) / nu) * us, (Math.floor(k / (nu + 1)) / nv) * vs); });
  for (let iv = 0; iv < nv; iv++) for (let iu = 0; iu < nu; iu++) {
    const a = id(iu, iv), b = id(iu + 1, iv), c = id(iu + 1, iv + 1), d = id(iu, iv + 1);
    if (sg > 0) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
/** Cinta de ancho w apoyada sobre la superficie a lo largo de path = [{ p, n }]. */
function ribbonGeo(path, w, off = 0.0006) {
  const m = path.length;
  return gridGeo(m - 1, 1, (u, v) => {
    const i = Math.round(u * (m - 1)), a = path[Math.max(0, i - 1)].p, b = path[Math.min(m - 1, i + 1)].p;
    const t = b.clone().sub(a).normalize(), nn = path[i].n, bb = new THREE.Vector3().crossVectors(nn, t).normalize();
    return path[i].p.clone().addScaledVector(nn, off).addScaledVector(bb, (v - 0.5) * w);
  }, { ref: (p) => path[Math.floor(m / 2)].n });
}
/** Extrusión de una sección poligonal convexa (CCW en el plano (b, n)) a lo largo de path = [{ p, n }].
 *  b = n × t. Caras planas por lado de la sección y tapas en los extremos. */
function extrudeGeo(path, sec, { caps = true } = {}) {
  const m = path.length, k = sec.length, F = [];
  for (let i = 0; i < m; i++) {
    const a = path[Math.max(0, i - 1)].p, b = path[Math.min(m - 1, i + 1)].p;
    const t = b.clone().sub(a).normalize(), nn = path[i].n.clone();
    nn.addScaledVector(t, -nn.dot(t)).normalize();
    F.push({ p: path[i].p, t, n: nn, b: new THREE.Vector3().crossVectors(nn, t).normalize() });
  }
  const at = (f, s) => f.p.clone().addScaledVector(f.b, s[0]).addScaledVector(f.n, s[1]);
  const pos = [], nor = [];
  const push = (v, q) => { pos.push(v.x, v.y, v.z); nor.push(q.x, q.y, q.z); };
  for (let e = 0; e < k; e++) {
    const s0 = sec[e], s1 = sec[(e + 1) % k], eb = s1[0] - s0[0], en = s1[1] - s0[1], el = Math.hypot(eb, en) || 1;
    for (let i = 0; i < m - 1; i++) {
      const f0 = F[i], f1 = F[i + 1];
      const n0 = f0.b.clone().multiplyScalar(en / el).addScaledVector(f0.n, -eb / el), n1 = f1.b.clone().multiplyScalar(en / el).addScaledVector(f1.n, -eb / el);
      const A = at(f0, s0), B = at(f0, s1), Cc = at(f1, s1), Dd = at(f1, s0);
      push(A, n0); push(B, n0); push(Dd, n1); push(B, n0); push(Cc, n1); push(Dd, n1);
    }
  }
  if (caps) for (const [f, sg] of [[F[0], -1], [F[m - 1], 1]]) {
    const c = sec.reduce((acc, s) => [acc[0] + s[0] / k, acc[1] + s[1] / k], [0, 0]), q = f.t.clone().multiplyScalar(sg);
    for (let e = 0; e < k; e++) {
      const A = at(f, c), B = at(f, sec[e]), Cc = at(f, sec[(e + 1) % k]);
      if (sg > 0) { push(A, q); push(B, q); push(Cc, q); } else { push(A, q); push(Cc, q); push(B, q); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return worldUV(g);
}
/** Sección rectangular con chaflanes: ancho w, alto h (de 0 a h sobre la superficie), chaflán c. */
function rectSec(w, h, c = 0.003, y0 = 0) {
  const a = w / 2; c = Math.min(c, a * 0.45, h * 0.45);
  return [[-a + c, y0], [a - c, y0], [a, y0 + c], [a, y0 + h - c], [a - c, y0 + h], [-a + c, y0 + h], [-a, y0 + h - c], [-a, y0 + c]];
}
const rbox = (w, h, d, r, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.max(1e-4, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)));
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _eu = new THREE.Euler(), _sc = new THREE.Vector3();
/** Escala → rotación (Euler XYZ) → traslación. */
function tf(geo, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
  _q.setFromEuler(_eu.set(r[0], r[1], r[2]));
  _m4.compose(V3(p[0], p[1], p[2]), _q, _sc.set(s[0], s[1], s[2]));
  return geo.applyMatrix4(_m4);
}
/** Orienta una geometría local (X = lateral, Y = normal, Z = tangente) sobre un punto de la superficie. */
function placeOn(geo, p, nrm, tan) {
  const nn = nrm.clone().normalize();
  let t = tan.clone().addScaledVector(nn, -tan.dot(nn));
  if (t.lengthSq() < 1e-8) { t = (Math.abs(nn.y) < 0.9 ? V3(0, 1, 0) : V3(0, 0, 1)); t.addScaledVector(nn, -t.dot(nn)); }
  t.normalize();
  const b = new THREE.Vector3().crossVectors(nn, t);
  return geo.applyMatrix4(new THREE.Matrix4().makeBasis(b, nn, t).setPosition(p));
}

// =====================================================================
// RUEDAS — geometría local: eje = X, cara exterior hacia +X, centro en el origen.
// Punto (r, θ, a) → (a, r·cosθ, r·sinθ): θ = 0 arriba, θ = -90° hacia atrás (-Z).
// =====================================================================
const _wheelGeo = new Map();
const wheelCached = (key, make) => { let g = _wheelGeo.get(key); if (!g) { g = make(); _wheelGeo.set(key, g); } return g; };
const rP = (r, th, a) => V3(a, r * Math.cos(th), r * Math.sin(th));

/** Torno alrededor del eje X: perfil [[r, a], ...] (el orden define la cara visible). */
function latheX(profile, seg, phi0 = 0, phiLen = TAU) {
  const g = new THREE.LatheGeometry(profile.map(([r, a]) => new THREE.Vector2(Math.max(r, 1e-5), a)), seg, phi0, phiLen);
  g.rotateZ(-HPI);
  return g;
}
/** Pinta una geometría con color de vértice constante (gris = factor sobre el color del material). */
function tint(g, v) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3).fill(v);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
/** Fusiona conservando position/normal/uv/color (sin índice). */
function mergeAll(list, withColor = false) {
  const keep = withColor ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal', 'uv'];
  const geos = list.map((g0) => {
    const g = g0.index ? g0.toNonIndexed() : g0;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) worldUV(g);
    if (withColor && !g.attributes.color) tint(g, 1);
    for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k);
    return g;
  });
  const out = mergeGeometries(geos, false);
  if (!out) throw new Error('props_vehicles: mergeGeometries falló');
  return out;
}

/** Neumático: perfil con flancos abombados, hombros y 4 surcos circunferenciales reales;
 *  el dibujo lateral (tacos, laminillas) va en el normal map. UV: u = vueltas, v = perfil. */
function tireGeo(R, W, rimR, seg = 44) {
  return wheelCached(`cubierta:${R}:${W}:${rimR}`, () => {
    const h = W / 2, sw = R - rimR, P = [];
    P.push([rimR + 0.003, -h * 0.80], [rimR + 0.012, -h * 0.9], [rimR + sw * 0.32, -h * 0.985], [rimR + sw * 0.58, -h * 1.0],
      [rimR + sw * 0.8, -h * 0.965], [R - 0.024, -h * 0.9], [R - 0.009, -h * 0.81], [R - 0.002, -h * 0.72]);
    const iT0 = P.length;
    P.push([R, -h * 0.66]);
    for (const c of [-0.44, -0.14, 0.14, 0.44]) P.push([R, h * (c - 0.06)], [R - 0.009, h * (c - 0.035)], [R - 0.009, h * (c + 0.035)], [R, h * (c + 0.06)]);
    P.push([R, h * 0.66]);
    const iT1 = P.length - 1;
    P.push([R - 0.002, h * 0.72], [R - 0.009, h * 0.81], [R - 0.024, h * 0.9], [rimR + sw * 0.8, h * 0.965], [rimR + sw * 0.58, h * 1.0],
      [rimR + sw * 0.32, h * 0.985], [rimR + 0.012, h * 0.9], [rimR + 0.003, h * 0.8]);
    const g = latheX(P, seg);
    // v por largo de arco del perfil; u en vueltas del dibujo (24 repeticiones por vuelta)
    const S = [0];
    for (let j = 1; j < P.length; j++) S.push(S[j - 1] + Math.hypot(P[j][0] - P[j - 1][0], P[j][1] - P[j - 1][1]));
    const L = S[S.length - 1], uv = g.attributes.uv, np = P.length;
    for (let k = 0; k < uv.count; k++) { const i = Math.floor(k / np), j = k % np; uv.setXY(k, (i / seg) * 24, S[j] / L); }
    g.userData.band = [S[iT0] / L, S[iT1] / L];
    return g;
  });
}
function tireMat(M, geo, key) {
  const [v0, v1] = geo.userData.band;
  return own(M, 'neumatico:' + key, () => {
    const m = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9, metalness: 0 });
    const t = treadTex(v0, v1, key);
    if (t) { m.normalMap = t; m.normalScale = new THREE.Vector2(1.1, 1.1); }
    return m;
  });
}
/** Rayo sobre la cara de la llanta: centro angular th(r), semiancho w(r) (m), cara aF(r), profundidad dep. */
function spokeGeos(r0, r1, th, w, aF, dep, nr = 7, cFace = 1, cSide = 0.33) {
  const at = (r, s, da = 0) => { const half = w(r) / (2 * r); return rP(r, th(r) + s * half, aF(r) + da); };
  const out = [];
  out.push(tint(gridGeo(nr, 2, (u, v) => { const r = lerp(r0, r1, u), s = v * 2 - 1; return at(r, s, 0.0025 * (1 - s * s)); }, { ref: V3(1, 0, 0) }), cFace));
  for (const s of [-1, 1]) {
    const mid = rP((r0 + r1) / 2, th((r0 + r1) / 2), 0), dir = rP((r0 + r1) / 2, th((r0 + r1) / 2) + s * 0.3, 0).sub(mid);
    out.push(tint(gridGeo(nr, 1, (u, v) => at(lerp(r0, r1, u), s, -dep * v), { ref: dir }), cSide));
  }
  return out;
}
/** Llanta de aleación 18": 5 rayos dobles en V (caras diamantadas claras, fondos grafito),
 *  aro con pestaña, maza con 5 tuercas y tapa central lisa. Material con vertexColors. */
function alloyGeo(rimR) {
  return wheelCached('aleacion:' + rimR, () => {
    const parts = [], r0 = 0.074, r1 = rimR - 0.016;
    parts.push(tint(latheX([[rimR + 0.008, 0.084], [rimR + 0.011, 0.094], [rimR + 0.006, 0.101], [rimR - 0.008, 0.103]], 48), 1));
    parts.push(tint(latheX([[rimR - 0.008, 0.103], [rimR - 0.016, 0.098], [rimR - 0.02, 0.08], [rimR - 0.024, 0.02], [rimR - 0.03, -0.04], [rimR - 0.025, -0.09], [rimR - 0.018, -0.105]], 48), 0.3));
    const aF = (r) => 0.05 + 0.046 * Math.pow(clamp((r - r0) / (r1 - r0), 0, 1), 1.35);
    for (let k = 0; k < 5; k++) {
      const c = (k / 5) * TAU;
      for (const s of [-1, 1]) {
        const th = (r) => c + s * (0.012 / r + 0.055 * (r - r0) / (r1 - r0));
        const w = (r) => lerp(0.026, 0.019, (r - r0) / (r1 - r0));
        parts.push(...spokeGeos(r0 - 0.004, r1 + 0.004, th, w, aF, 0.03));
      }
    }
    // maza: disco, tuercas y tapa central (sin logo)
    parts.push(tint(latheX([[r0 + 0.004, 0.03], [r0 + 0.002, 0.048], [0.06, 0.051], [0.034, 0.052], [0.033, 0.056]], 30), 0.33));
    parts.push(tint(latheX([[0.033, 0.056], [0.03, 0.06]], 30), 0.95));
    parts.push(tint(latheX([[0.03, 0.06], [0.001, 0.061]], 30), 0.16));
    for (let k = 0; k < 5; k++) {
      const th = (k / 5) * TAU + TAU / 10;
      const nut = new THREE.CylinderGeometry(0.0085, 0.0095, 0.014, 6).rotateZ(-HPI);
      const c = rP(0.056, th, 0.057);
      parts.push(tint(nut.translate(c.x, c.y, c.z), 0.75));
    }
    return mergeAll(parts, true);
  });
}
/** Llanta de chapa 15" (aro y cara estampada oscuros) — queda casi toda tapada por la taza. */
function steelWheelGeo(rimR) {
  return wheelCached('chapa:' + rimR, () => mergeAll([
    latheX([[rimR + 0.006, 0.07], [rimR + 0.009, 0.08], [rimR + 0.003, 0.086], [rimR - 0.01, 0.084], [rimR - 0.016, 0.07], [rimR - 0.02, 0.0], [rimR - 0.025, -0.05], [rimR - 0.018, -0.09]], 48),
    latheX([[rimR - 0.02, 0.0], [rimR - 0.035, 0.02], [0.12, 0.03], [0.09, 0.045], [0.06, 0.046], [0.001, 0.047]], 36),
  ]));
}
/** Taza (embellecedor) plástica plateada genérica: aro, 8 rayos trapezoidales, ventilaciones y domo. */
function hubcapGeo(rimR) {
  return wheelCached('taza:' + rimR, () => {
    const R1 = rimR - 0.004, parts = [];
    parts.push(latheX([[R1 - 0.002, 0.066], [R1, 0.075], [R1 - 0.006, 0.083], [R1 - 0.03, 0.088], [R1 - 0.042, 0.086]], 56));
    const aF = (r) => 0.086 + 0.016 * (1 - (r - 0.062) / (R1 - 0.042 - 0.062));
    for (let k = 0; k < 8; k++) {
      const c = (k / 8) * TAU;
      parts.push(...spokeGeos(0.062, R1 - 0.04, () => c, (r) => lerp(0.05, 0.034, (r - 0.062) / 0.1), aF, 0.022, 5, 1, 0.85));
    }
    parts.push(latheX([[0.068, 0.096], [0.064, 0.103], [0.045, 0.108], [0.001, 0.11]], 36));
    return mergeAll(parts);
  });
}
/** Disco de freno (fijo: es simétrico, no hace falta que gire) en coordenadas del vehículo. */
function discGeo(c, side, rDisc = 0.168) {
  return new THREE.CylinderGeometry(rDisc, rDisc, 0.026, 40).rotateZ(-HPI).translate(c.x - side * 0.006, c.y, c.z);
}
/** Pinza de freno (fija) sobre el disco, arriba-atrás de la rueda, del lado 'side'. */
function caliperGeo(c, side, rDisc = 0.168) {
  const ri = rDisc - 0.05, ro = rDisc + 0.026, a0 = -0.048, a1 = 0.024, span = 0.85;
  const prof = [[ri + 0.01, a0], [ro - 0.01, a0], [ro, a0 + 0.012], [ro, a1 - 0.01], [ro - 0.012, a1], [ri + 0.008, a1], [ri, a1 - 0.012], [ri, a0 + 0.01]];
  const th0 = side > 0 ? -HPI * 0.62 : HPI * 0.62;
  const loop = [...prof, prof[0]];
  const body = new THREE.LatheGeometry(loop.map(([r, a]) => new THREE.Vector2(r, a)), 10, th0 - span / 2, span).rotateZ(-HPI);
  const caps = [];
  for (const [ph, sg] of [[th0 - span / 2, -1], [th0 + span / 2, 1]]) {
    const pts = prof.map(([r, a]) => V3(a, r * Math.sin(ph + HPI), r * Math.cos(ph + HPI)));
    caps.push(gridGeo(prof.length - 1, 1, (u, v) => { const i = Math.round(u * (prof.length - 1)); return v < 0.5 ? pts[i].clone() : pts.reduce((s, p) => s.add(p), V3()).divideScalar(pts.length); }, { ref: (p) => V3(0, Math.cos(ph + HPI + HPI), Math.sin(ph + HPI + HPI)).multiplyScalar(-sg) }));
  }
  const g = mergeAll([body, ...caps]);
  if (side < 0) g.rotateY(PI);
  return g.translate(c.x, c.y, c.z);
}

/** Ruedas instanciadas (una InstancedMesh por pieza) manejadas por 4 Object3D proxy.
 *  wheels = [{ x, y, z, side }]; parts = [{ geo, mat, name }]. */
function addWheels(g, parts, wheels) {
  const n = wheels.length;
  const proxies = wheels.map((w, k) => {
    const o = new THREE.Object3D();
    o.name = 'rueda' + (w.z > 0 ? 'Delantera' : 'Trasera') + (w.side > 0 ? 'Izq' : 'Der');
    o.position.set(w.x, w.y, w.z);
    g.add(o);
    return o;
  });
  const flips = wheels.map((w) => (w.side < 0 ? new THREE.Matrix4().makeRotationY(PI) : new THREE.Matrix4()));
  const ims = parts.map(({ geo, mat, name }) => {
    const im = new THREE.InstancedMesh(geo, mat, n);
    im.name = name; im.castShadow = true; im.receiveShadow = true;
    g.add(im);
    return im;
  });
  const last = new Float64Array(16 * n).fill(NaN), m = new THREE.Matrix4();
  const sync = () => {
    let any = false;
    for (let k = 0; k < n; k++) {
      const o = proxies[k];
      o.updateMatrix();
      const e = o.matrix.elements;
      let ch = false;
      for (let q = 0; q < 16; q++) if (e[q] !== last[k * 16 + q]) { ch = true; break; }
      if (!ch) continue;
      any = true;
      for (let q = 0; q < 16; q++) last[k * 16 + q] = e[q];
      m.multiplyMatrices(o.matrix, flips[k]);
      for (const im of ims) im.setMatrixAt(k, m);
    }
    if (any) for (const im of ims) im.instanceMatrix.needsUpdate = true;
  };
  sync();
  const umw = g.updateMatrixWorld;
  g.updateMatrixWorld = function (force) { sync(); return umw.call(this, force); };
  return { proxies, ims, sync };
}

// =====================================================================
// ARMADO: kit por vehículo (cuerpo + superficie + piezas por clave de material)
// =====================================================================
function makeKit(body) {
  const S = surfaceOf(body);
  const W = (end, s, y, off = 0) => (s >= 0 ? S.wrapP(end, s, y, off, 1) : S.wrapP(end, -s, y, off, -1));
  return { body, S, W, parts: new Map() };
}
function put(kit, key, geo) { let a = kit.parts.get(key); if (!a) kit.parts.set(key, (a = [])); a.push(geo); return geo; }
/** Densifica una polilínea 2D (paso máximo 'step'). */
function dens(pts, step = 0.01) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 1; k <= n; k++) out.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]);
  }
  return out;
}
/** Cintas sobre la carrocería: lateral [z, y], superior [z, x] o envolvente frente/cola [s, y]. */
const sideRibbon = (kit, side, pts, w, key, off = 0.0007) => put(kit, key, ribbonGeo(dens(pts, 0.025).map(([z, y]) => kit.S.sideP(z, y, side)), w, off));
const topRibbon = (kit, pts, w, key, off = 0.0007) => put(kit, key, ribbonGeo(dens(pts, 0.025).map(([z, x]) => kit.S.topP(z, x)), w, off));
const wrapRibbon = (kit, end, pts, w, key, off = 0.0007) => put(kit, key, ribbonGeo(dens(pts, 0.02).map(([s, y]) => kit.W(end, s, y)), w, off));
/** Contorno rectangular redondeado en coordenadas 2D (para tapas, marcos, ventanillas). */
function roundRectPts(cx, cy, w, h, r, n = 4) {
  const pts = [], a = w / 2 - r, b = h / 2 - r;
  for (const [qx, qy, a0] of [[1, 1, 0], [-1, 1, HPI], [-1, -1, PI], [1, -1, 1.5 * PI]]) {
    for (let k = 0; k <= n; k++) { const t = a0 + (k / n) * HPI; pts.push([cx + qx * a + r * Math.cos(t), cy + qy * b + r * Math.sin(t)]); }
  }
  pts.push(pts[0]);
  return pts;
}
/** Parche sobre la banda envolvente (s, y): f devuelve el despegue en (u, v). */
function wrapPatch(kit, end, s0, s1, yLo, yHi, off, key, nu = 8, nv = 2) {
  const sm = (s0 + s1) / 2, ym = (yLo(0.5) + yHi(0.5)) / 2, ref = kit.W(end, sm, ym).n;
  const at = (u, v, o) => kit.W(end, lerp(s0, s1, u), lerp(yLo(u), yHi(u), v), o).p;
  put(kit, key, gridGeo(nu, nv, (u, v) => at(u, v, typeof off === 'function' ? off(u, v) : off), { ref }));
  return at;
}
/** Óptica: carcasa (fondo), mica abombada y pared perimetral. Devuelve lensOff(u, v): despegue de la
 *  mica en (u, v) (para apoyar guías LED, sectores de giro, etc. justo encima de ella). */
function lamp(kit, end, s0, s1, yLo, yHi, { bulge = 0.008, nu = 14, nv = 4, body = 'housing', lens = 'lens', lift = 0.002 } = {}) {
  const at = wrapPatch(kit, end, s0, s1, yLo, yHi, lift, body, nu, nv);
  const lensOff = (u, v) => lift + 0.0025 + bulge * Math.pow(Math.sin(PI * clamp(u, 0, 1)), 0.5) * Math.pow(Math.sin(PI * clamp(v, 0, 1)), 0.7);
  wrapPatch(kit, end, s0, s1, yLo, yHi, lensOff, lens, nu, nv);
  const loop = [];
  for (let i = 0; i <= nu; i++) loop.push([i / nu, 0]);
  for (let j = 1; j <= nv; j++) loop.push([1, j / nv]);
  for (let i = nu - 1; i >= 0; i--) loop.push([i / nu, 1]);
  for (let j = nv - 1; j >= 0; j--) loop.push([0, j / nv]);
  const c = at(0.5, 0.5, 0), m = loop.length - 1;
  put(kit, body, gridGeo(m, 1, (u, v) => { const q = loop[Math.round(u * m)]; return at(q[0], q[1], v * (lift + 0.0025)); }, { ref: (p) => p.clone().sub(c) }));
  return lensOff;
}
/** Sub-parche de una óptica: rango [ua, ub] × [va, vb] de su parametrización (u a lo largo, v a lo alto). */
function lampSub(kit, end, s0, s1, yLo, yHi, ua, ub, va, vb, off, key, nu = 8, nv = 1) {
  const U = (u) => lerp(ua, ub, u);
  // off: número fijo o { lens: lensOff, extra } para apoyarse sobre la mica abombada
  const o = typeof off === 'number' ? off : (u, v) => off.lens(U(u), lerp(va, vb, v)) + (off.extra ?? 0.0012);
  return wrapPatch(kit, end, lerp(s0, s1, ua), lerp(s0, s1, ub), (u) => lerp(yLo(U(u)), yHi(U(u)), va), (u) => lerp(yLo(U(u)), yHi(U(u)), vb), o, key, nu, nv);
}
/** Barra (sección rectangular) a lo largo de una polilínea de la banda envolvente. */
const wrapBar = (kit, end, pts, w, h, key, lift = 0.0015) => put(kit, key, extrudeGeo(dens(pts, 0.02).map(([s, y]) => { const q = kit.W(end, s, y, lift); return { p: q.p, n: q.n }; }), rectSec(w, h, Math.min(w, h) * 0.3)));
/** Coloca una pieza local (X = lateral, Y = normal, Z = tangente) sobre un punto con normal. */
const onSurf = (kit, key, geo, q, tan, lift = 0) => put(kit, key, placeOn(geo, q.p.clone().addScaledVector(q.n, lift), q.n, tan));

/** Espejo retrovisor montado en la puerta: carcasa superelipsoidal afinada hacia adentro con
 *  dorso plano (espejo), soporte y repetidor de giro. z/y = centro de la carcasa. */
function mirror(kit, side, { z, y, xIn, xOut, h, d, cap, arm = 'clad' }) {
  const len = xOut - xIn, g = new THREE.SphereGeometry(1, 28, 18), pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), yy = pos.getY(i), zz = pos.getZ(i);
    const e = 0.55, sp = (v) => Math.sign(v) * Math.pow(Math.abs(v), e);
    x = sp(x); yy = sp(yy); zz = sp(zz);
    const t = (x + 1) / 2, k = lerp(0.6, 1, sstep(0, 0.6, t));          // afinado hacia el interior
    yy = yy * k - (1 - k) * 0.25; zz = zz * lerp(0.7, 1, sstep(0, 0.5, t));
    if (zz < -0.55) zz = -0.55 + (zz + 0.55) * 0.04;                     // dorso plano
    pos.setXYZ(i, side * x * len / 2, yy * h / 2, zz * d / 2);
  }
  if (side < 0) g.index.array.reverse();
  g.computeVertexNormals();
  const place = (geo) => tf(geo, [side * (xIn + len / 2), y, z], [0, side * 0.1, 0]);
  put(kit, cap, worldUV(place(g)));
  put(kit, 'chrome', place(new THREE.CircleGeometry(1, 28).scale(len / 2 * 0.78, h / 2 * 0.62, 1).rotateY(PI).translate(side * len * 0.06, 0.01, -0.55 * d / 2 - 0.0015)));
  const q = kit.S.sideP(z + 0.01, y - h * 0.32, side), x0 = Math.abs(q.p.x) - 0.006, x1 = xIn + 0.035;
  put(kit, arm, tf(rbox(x1 - x0, 0.034, d * 0.62, 0.01), [side * (x0 + x1) / 2, y - h * 0.3, z + 0.006], [0, 0, side * 0.12]));
  put(kit, 'amber', place(rbox(len * 0.4, 0.007, 0.02, 0.003).translate(side * len * 0.24, -h * 0.3, d * 0.36)));
}
/** Manija de puerta (rasante, con hueco oscuro detrás). */
function handle(kit, side, z, y, key, { len = 0.17, hh = 0.03 } = {}) {
  const q = kit.S.sideP(z, y, side);
  const pocket = gridGeo(6, 2, (u, v) => kit.S.sideP(z + (u - 0.5) * (len + 0.03), y + (v - 0.5) * (hh + 0.022) * Math.sin(PI * clamp(u, 0.04, 0.96)) ** 0.3, side, 0.0009).p, { ref: q.n });
  put(kit, 'gap', pocket);
  onSurf(kit, key, rbox(hh, 0.026, len, 0.011), q, V3(0, 0, 1), 0.018);
}
/** Limpiaparabrisas apoyado sobre el parabrisas: tramos [x0, x1] a la altura de la base (zBase(x)). */
function wipers(kit, zBase, spans, key = 'clad') {
  for (const [x0, x1] of spans) {
    const path = []; for (let k = 0; k <= 16; k++) { const x = lerp(x0, x1, k / 16), q = kit.S.topP(zBase(x), x); path.push(q); }
    put(kit, key, extrudeGeo(path.map((q) => ({ p: q.p.clone().addScaledVector(q.n, 0.007), n: q.n })), rectSec(0.016, 0.009, 0.003)));
    put(kit, 'rubber', extrudeGeo(path.map((q) => ({ p: q.p.clone().addScaledVector(q.n, 0.001), n: q.n })), rectSec(0.006, 0.007, 0.002)));
    const pv = kit.S.topP(zBase(x0) + 0.02, x0);
    onSurf(kit, key, new THREE.CylinderGeometry(0.014, 0.017, 0.025, 12).translate(0, 0.012, 0), pv, V3(1, 0, 0));
  }
}
/** Orienta una patente (cara +Z) sobre un punto de la carrocería con normal n (arriba ≈ +Y). */
function placePlate(plate, q, lift = 0.006) {
  const nn = q.n.clone().normalize(), xa = new THREE.Vector3().crossVectors(V3(0, 1, 0), nn).normalize(), ya = new THREE.Vector3().crossVectors(nn, xa);
  plate.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xa, ya, nn));
  plate.position.copy(q.p).addScaledVector(nn, lift);
  return plate;
}
/** Portapatente oscuro (marco) detrás de la patente. */
function plateHolder(kit, q, key = 'clad') {
  const nn = q.n.clone().normalize(), xa = new THREE.Vector3().crossVectors(V3(0, 1, 0), nn).normalize(), ya = new THREE.Vector3().crossVectors(nn, xa);
  const g = rbox(PLATE_W + 0.025, PLATE_H + 0.022, 0.008, 0.004).translate(0, 0, 0.002);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(xa, ya, nn).setPosition(q.p));
  put(kit, key, g);
}

// ---------------------------------------------------------------- interior (se ve a través de los vidrios)
const rb1 = (w, h, d, r) => rbox(w, h, d, r, 1);
/** Butaca: almohadón, respaldo reclinado, cabezal y laterales. (x, y = alto del almohadón, z = H-point). */
function seat(kit, x, y, z, { w = 0.5, back = 0.66, key = 'seat', recline = 0.3 } = {}) {
  put(kit, key, tf(rb1(w, 0.13, 0.5, 0.05), [x, y - 0.065, z + 0.04], [0.06, 0, 0]));
  put(kit, key, tf(rb1(w * 0.92, back, 0.13, 0.05), [x, y + back / 2 - 0.02, z - 0.24], [-recline, 0, 0]));
  for (const s of [-1, 1]) put(kit, key, tf(rb1(0.07, back * 0.6, 0.15, 0.03), [x + s * w * 0.45, y + back * 0.3, z - 0.2], [-recline, 0, 0]));
  put(kit, key, tf(rb1(0.26, 0.19, 0.1, 0.045), [x, y + back / 2 - 0.02 + (back / 2 + 0.1) * Math.cos(recline), z - 0.24 - (back / 2 + 0.1) * Math.sin(recline)], [-recline * 0.8, 0, 0]));
}
/** Asiento trasero corrido con 3 cabezales. */
function bench(kit, y, z, w, { key = 'seat', back = 0.6 } = {}) {
  put(kit, key, tf(rb1(w, 0.14, 0.5, 0.05), [0, y - 0.07, z + 0.03], [0.05, 0, 0]));
  put(kit, key, tf(rb1(w, back, 0.13, 0.05), [0, y + back / 2 - 0.02, z - 0.24], [-0.25, 0, 0]));
  for (const x of [-w * 0.33, 0, w * 0.33]) put(kit, key, tf(rb1(0.24, 0.17, 0.09, 0.04), [x, y + back / 2 - 0.02 + (back / 2 + 0.08) * Math.cos(0.25), z - 0.24 - (back / 2 + 0.08) * Math.sin(0.25)], [-0.2, 0, 0]));
}
/** Tablero, consola, pantalla y volante (del lado +X). zw = base del parabrisas, yb = cintura. */
function dashboard(kit, zw, yb, wIn, { xs = 0.37 } = {}) {
  put(kit, 'interior', tf(rb1(wIn * 2, 0.3, 0.42, 0.06), [0, yb - 0.16, zw - 0.2], [0.12, 0, 0]));
  put(kit, 'interior', tf(rb1(wIn * 2 - 0.04, 0.05, 0.3, 0.02), [0, yb - 0.005, zw - 0.12], [-0.25, 0, 0]));
  put(kit, 'interior', tf(rb1(0.34, 0.08, 0.16, 0.03), [xs, yb + 0.03, zw - 0.36], [0.1, 0, 0]));
  put(kit, 'blackGloss', tf(rb1(0.24, 0.15, 0.022, 0.008), [0, yb + 0.06, zw - 0.36], [-0.25, 0, 0]));
  put(kit, 'interior', rb1(0.22, 0.26, 0.62, 0.04).translate(0, yb - 0.5, zw - 0.62));
  // volante: aro, 3 rayos y maza, inclinado hacia el conductor
  const c = V3(xs, yb - 0.06, zw - 0.52), tilt = 0.45, parts = [];
  parts.push(new THREE.TorusGeometry(0.185, 0.017, 8, 32));
  for (const a of [0, PI, -HPI]) parts.push(rb1(0.17, 0.03, 0.02, 0.008).translate(0.085, 0, 0).rotateZ(a));
  parts.push(new THREE.CylinderGeometry(0.055, 0.06, 0.05, 16).rotateX(HPI));
  parts.push(new THREE.CylinderGeometry(0.03, 0.035, 0.3, 10).rotateX(HPI).translate(0, 0, 0.16));
  for (const p of parts) put(kit, 'interior', tf(p, [c.x, c.y, c.z], [tilt, 0, 0]));
}

// =====================================================================
// ENSAMBLE COMÚN
// =====================================================================
const _tplCache = new Map();
/** Garantiza winding coherente con las normales (no indexada): las astillas que quedaron al revés en
 *  las transiciones del loft se invierten (cubren el hueco en lugar de quedar como cara trasera). */
function fixWinding(g) {
  const p = g.attributes.position.array, n = g.attributes.normal.array, extra = ['uv', 'uv1'].map((k) => g.attributes[k]).filter(Boolean);
  for (let t = 0; t < p.length; t += 9) {
    const ax = p[t + 3] - p[t], ay = p[t + 4] - p[t + 1], az = p[t + 5] - p[t + 2], bx = p[t + 6] - p[t], by = p[t + 7] - p[t + 1], bz = p[t + 8] - p[t + 2];
    const fx = ay * bz - az * by, fy = az * bx - ax * bz, fz = ax * by - ay * bx;
    if (fx * (n[t] + n[t + 3] + n[t + 6]) + fy * (n[t + 1] + n[t + 4] + n[t + 7]) + fz * (n[t + 2] + n[t + 5] + n[t + 8]) >= 0) continue;
    for (const arr of [p, n]) for (let c = 0; c < 3; c++) { const v = arr[t + 3 + c]; arr[t + 3 + c] = arr[t + 6 + c]; arr[t + 6 + c] = v; }
    const i = t / 3;
    for (const at of extra) for (let c = 0; c < at.itemSize; c++) { const a = at.array, q = (i + 1) * at.itemSize + c, r = (i + 2) * at.itemSize + c, v = a[q]; a[q] = a[r]; a[r] = v; }
  }
  return g;
}
/** Fusiona las piezas por clave de material (usa el Batcher con materiales "comodín"). */
function mergeParts(parts) {
  const B = new Batcher(), ph = new Map();
  for (const [k, list] of parts) { const m = new THREE.MeshBasicMaterial(); m.name = k; ph.set(m, k); for (const g of list) B.add(g, m); }
  const out = new Map();
  for (const me of B.build('tmp').children) out.set(ph.get(me.material), fixWinding(me.geometry));
  return out;
}
/** Redondeo de esquina en planta: 0 hasta xe - rc, cuarto de círculo de radio rc que termina tangente en xe. */
const corner = (x, xe, rc) => { const x0 = xe - rc; if (x <= x0) return 0; const u = (x - x0) / rc; return u < 1 ? rc * (1 - Math.sqrt(1 - u * u)) : rc + (x - xe) * 20; };
const archZone = (z, axles, a, b) => { let w = 0; for (const ax of axles) w = Math.max(w, 1 - sstep(a, b, Math.abs(z - ax.z))); return w; };
/** Arma el Group del vehículo con la plantilla cacheada, materiales, ruedas, patentes y userData. */
function finishVehicle(name, tpl, mats, M, { plate, lightsOn, wheelParts, kind }) {
  const g = new THREE.Group(); g.name = name;
  const B = new THREE.Group(); B.name = name + ':carroceria'; g.add(B);
  for (const [key, geo] of tpl.geos) {
    const m = mats[key];
    if (!m) throw new Error('props_vehicles: falta el material ' + key);
    const me = new THREE.Mesh(geo, m);
    me.name = name + ':' + key; me.castShadow = !m.transparent; me.receiveShadow = true;
    B.add(me);
  }
  const W = addWheels(g, wheelParts, tpl.wheels);
  const plates = tpl.platePoses.map((q, k) => { const p = makePlateAR(plate, { front: k === 0 }); placePlate(p, q, 0.009); g.add(p); return p; });
  const ud = {
    kind: 'vehicle', type: kind, length: tpl.dim.L, width: tpl.dim.W, widthMirrors: tpl.dim.WM, height: tpl.dim.H,
    wheelBase: tpl.dim.WB, track: tpl.dim.TRACK, wheelRadius: tpl.dim.R, lightsOn: !!lightsOn, plate: String(plate),
    lights: tpl.lights.map((h) => { const o = { ...h, on: !!lightsOn }; for (const k of ['pos', 'target', 'dir']) if (h[k]) o[k] = h[k].slice(); return o; }),
  };
  const hide = (k, v) => Object.defineProperty(ud, k, { value: v, enumerable: false, writable: true, configurable: true });
  hide('wheels', W.proxies);
  hide('wheelMeshes', W.ims);
  hide('syncWheels', W.sync);
  hide('plates', plates);
  hide('setPlate', (t) => { ud.plate = String(t); for (const p of plates) p.userData.setText(t); return g; });
  g.userData = ud;
  return g;
}

// =====================================================================
// SUV MEDIANA GENÉRICA (línea 2018): 4,49 × 1,84 (2,10 con espejos) × 1,64 m,
// entre ejes 2,68, voladizo delantero 0,90, neumáticos 235/55 R18 (Ø ≈ 0,71 m).
// =====================================================================
const SUV_DIM = { L: 4.49, W: 1.84, WM: 2.10, H: 1.64, WB: 2.68, FO: 0.90, R: 0.354, TW: 0.235, RIM: 0.2286, TRACK: 1.58 };
const SUVZ = {
  cowl0: 0.905, cowl1: 0.965, ws0: 0.085, sail: [0.56, 0.7], fGlass: [-0.215, 0.56], bPil: [-0.295, -0.215],
  rGlass: [-1.105, -0.295], cPil: [-1.16, -1.105], qGlass: [-1.64, -1.16], rw0: -2.165, rw1: -1.925, pano: [-1.05, -0.02],
};
function suvBody() {
  const zF = 2.245, zFA = zF - SUV_DIM.FO, zRA = zFA - SUV_DIM.WB;
  const sil = makeSilhouette([
    [2.245, 0.5], [2.24, 0.585], [2.226, 0.68], [2.205, 0.775], [2.18, 0.855], [2.152, 0.915], [2.118, 0.952], [2.075, 0.972],
    [1.95, 0.988], [1.7, 1.008], [1.4, 1.032], [1.12, 1.056], [0.965, 1.07], [0.885, 1.1], [0.7, 1.215], [0.45, 1.365],
    [0.25, 1.485], [0.12, 1.556], [0.0, 1.59], [-0.2, 1.603], [-0.6, 1.607], [-1.0, 1.603], [-1.4, 1.592], [-1.7, 1.578],
    [-1.86, 1.566], [-1.93, 1.55], [-1.99, 1.505], [-2.06, 1.39], [-2.12, 1.255], [-2.158, 1.14], [-2.176, 1.06], [-2.19, 0.94],
    [-2.202, 0.82], [-2.214, 0.7], [-2.232, 0.6], [-2.245, 0.5], [-2.24, 0.42], [-2.22, 0.35], [-2.17, 0.31], [-2.05, 0.29],
    [-1.85, 0.262], [-1.2, 0.215], [0.0, 0.203], [1.1, 0.212], [1.75, 0.245], [2.0, 0.27], [2.12, 0.3], [2.19, 0.35], [2.228, 0.42],
  ]);
  const recF = (x) => 0.10 * (x / 0.92) ** 2 + corner(x, 0.896, 0.27);
  const recR = (x) => 0.06 * (x / 0.92) ** 2 + corner(x, 0.894, 0.2);
  const recW = (x) => 0.13 * (x / 0.75) ** 2, recRW = (x) => 0.08 * (x / 0.75) ** 2;
  const recess = (z, x) => {
    const wF = sstep(0.8, 1.02, z), wW = sstep(-0.25, 0.1, z) * (1 - wF);
    const wR = 1 - sstep(-2.2, -1.98, z), wRW = (1 - sstep(-1.85, -1.62, z)) * (1 - wR);
    return wF * recF(x) + wW * recW(x) - wRW * recRW(x) - wR * recR(x);
  };
  const crown = (z, x) => (0.035 * (sstep(-1.95, -1.75, z) - sstep(-0.05, 0.2, z)) + 0.016 * sstep(1.0, 1.25, z) * (1 - sstep(1.9, 2.1, z))) * (x / 0.75) ** 2;
  const ySh = mcurve([[-2.25, 1.0], [-1.9, 1.02], [-1.0, 1.0], [0.0, 0.987], [0.9, 0.977], [1.6, 0.957], [2.0, 0.935], [2.25, 0.905]]);
  const yBelt = mcurve([[-2.25, 1.12], [-1.9, 1.125], [-1.2, 1.105], [-0.3, 1.085], [0.6, 1.068], [0.9, 1.06], [1.4, 1.03], [2.0, 0.99], [2.25, 0.97]]);
  const axles = [{ z: zFA, R: 0.43, top: 0.79, base: 0.29, p: 2.3 }, { z: zRA, R: 0.43, top: 0.79, base: 0.29, p: 2.3 }];
  const wSh = (z) => 0.898 - 0.012 * sstep(1.6, 2.25, z) - 0.016 * (1 - sstep(-2.25, -1.7, z));
  const wBelt = (z) => 0.856 - 0.02 * (1 - sstep(-2.2, -1.6, z)) - 0.012 * sstep(0.6, 1.0, z);
  const Xs = (z, y) => {
    const ys = ySh(z), yb = Math.max(yBelt(z), ys + 0.03), ws = wSh(z), wb = Math.min(wBelt(z), ws - 0.01);
    let x;
    if (y <= ys) { const t = clamp((ys - y) / (ys - 0.25), 0, 1.6); x = ws - 0.028 * Math.pow(t, 1.8); }
    else if (y <= yb) { const t = (y - ys) / (yb - ys); x = ws - (ws - wb) * (0.3 * t + 0.7 * t * t); }
    else { const t = y - yb; x = wb - t * 0.37 - 0.022 * t * t; }
    return x + 0.012 * archZone(z, axles, 0.4, 0.7) * sstep(0.36, 0.58, y) * (1 - sstep(0.8, 0.94, y));
  };
  const hClad = (z, yB) => {
    const over = clamp(sstep(1.7, 1.8, z) + (1 - sstep(-1.79, -1.69, z)), 0, 1);
    return lerp(lerp(0.11, 0.065, archZone(z, axles, 0.36, 0.44)), Math.max(0, 0.5 - yB), over);
  };
  const rT = (z) => lerp(lerp(0.05, 0.035, sstep(0.0, 0.3, z)), 0.022, sstep(0.9, 1.05, z)) * (1 - 0.35 * sstep(1.9, 2.1, z)) * (z < -1.9 ? 0.7 : 1);
  return makeBody({ sil, recF, recR, recess, crown, Xs, xWell: 0.6, sill: () => 0.29, axles, hClad, cladOff: () => 0.01, ySh, yBelt, rT, rB: () => 0.025, zFA, zRA });
}
/** Mapa de materiales de la SUV por banda de filas (j) y posición longitudinal (z). */
function suvMatFn(Z, pano) {
  const R = ROW, fr = 0.016, dloA = Z.qGlass[0], dloB = Z.sail[1];
  const sideGlass = (z) => {
    if (z > Z.sail[0] && z < Z.sail[1]) return 'blackGloss';
    for (const [a, b, k] of [[Z.fGlass[0], Z.fGlass[1], 'glassClear'], [Z.rGlass[0], Z.rGlass[1], 'glassTint'], [Z.qGlass[0], Z.qGlass[1], 'glassTint']]) {
      if (z > a && z < b) return z < a + fr || z > b - fr ? 'blackGloss' : k;
    }
    if ((z >= Z.bPil[0] && z <= Z.bPil[1]) || (z >= Z.cPil[0] && z <= Z.cPil[1])) return 'blackGloss';
    return null;
  };
  return (j, z, side, y, f) => {
    if (j <= R.CL) return 'clad';
    if (j < R.BL) return 'paint';
    if (j === R.BL) return z > dloA - 0.01 && z < dloB ? 'chrome' : 'paint';
    if (j === R.G0 || j === R.G1) return sideGlass(z) || 'paint';
    if (j === R.G2) return z > dloA - 0.01 && z < Z.sail[0] + 0.02 ? 'chrome' : z >= Z.sail[0] && z < dloB ? 'blackGloss' : 'paint';
    if (j < R.TF2) return 'paint';
    z = f === undefined ? z : f; // pieza superior: coordenada de perfil (isolíneas curvas exactas)
    if (z > Z.cowl0 && z < Z.cowl1) return 'clad';
    if (z > Z.ws0 && z <= Z.cowl0) return j === R.TF2 || z < Z.ws0 + 0.03 || z > Z.cowl0 - 0.035 ? 'blackGloss' : 'glassClear';
    if (z > Z.rw0 && z < Z.rw1) return j === R.TF2 || z < Z.rw0 + 0.03 || z > Z.rw1 - 0.03 ? 'blackGloss' : 'glassTint';
    if (pano && z > Z.pano[0] && z < Z.pano[1] && j >= R.T1) return j === R.T1 || z < Z.pano[0] + 0.03 || z > Z.pano[1] - 0.03 ? 'blackGloss' : 'glassTint';
    return 'paint';
  };
}

const latheY = (profile, seg = 20) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-5), y)), seg);
const alloyMat = (M) => own(M, 'llantaAleacion', physical({ color: 0xdadde0, metalness: 1, roughness: 0.24, vertexColors: true, clearcoat: 0.5, clearcoatRoughness: 0.12 }));
/** Isolínea de la coordenada de perfil: z en el que la pieza superior alcanza zz a la distancia x. */
const zAtProfile = (D, zz, x) => root((z) => z + D.recess(z, x) - zz, -3, 3);

/** Plantilla (geometrías fusionadas por material + datos) de la SUV. pano: techo panorámico. */
function suvTemplate(pano) {
  const body = suvBody(), D = body.D, kit = makeKit(body), Z = SUVZ, S = kit.S, W = kit.W, dim = SUV_DIM;
  const mat = suvMatFn(Z, pano);
  const cutVals = [Z.ws0, Z.ws0 + 0.03, Z.cowl0 - 0.035, Z.cowl0, Z.cowl1, Z.rw0, Z.rw0 + 0.03, Z.rw1 - 0.03, Z.rw1];
  if (pano) cutVals.push(Z.pano[0], Z.pano[0] + 0.03, Z.pano[1] - 0.03, Z.pano[1]);
  const forced = [...Z.sail, ...Z.fGlass, ...Z.bPil, ...Z.rGlass, ...Z.cPil, ...Z.qGlass, Z.qGlass[0] - 0.01, Z.sail[0] + 0.02];
  for (const g of [Z.fGlass, Z.rGlass, Z.qGlass]) forced.push(g[0] + 0.016, g[1] - 0.016);
  const inner = {
    t: 0.03,
    fn: (j, z, side, y, f) => {
      if (z > 0.86 || z < -2.12 || j < ROW.CLP) return null;
      const k = mat(j, z, side, y, f);
      return !k || k.startsWith('glass') ? null : j >= ROW.TF2 ? 'headliner' : 'interior';
    },
  };
  const loft = buildLoft(body, stationList(body, forced), mat, {
    creases: [ROW.WI, ROW.WO, ROW.CL, ROW.CLP, ROW.SH, ROW.BL], inner,
    cut: { from: ROW.TF2, to: ROW.TC - 1, field: (x, y, z) => z + D.recess(z, x), values: cutVals },
  });
  for (const [k, g] of loft) put(kit, k, g);
  const yB = D.yBelt, ySh = D.ySh;

  // ---------------- frente: faros LED alargados, parrilla de barras horizontales, toma inferior
  const lights = [];
  for (const sd of [1, -1]) {
    const s0 = sd * 0.46, s1 = sd * 1.02, yLo = (u) => lerp(0.836, 0.862, u), yHi = (u) => lerp(0.905, 0.884, u);
    const L = lamp(kit, 1, s0, s1, yLo, yHi, { bulge: 0.009, nu: 18, nv: 4, body: 'blackGloss' });
    put(kit, 'blackGloss', ribbonGeo(dens([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], 0.04).map(([u, v]) => { return W(1, lerp(s0, s1, u), lerp(yLo(u), yHi(u), v), L(u, v) - 0.0015); }), 0.006, 0.0006));
    lampSub(kit, 1, s0, s1, yLo, yHi, 0.16, 0.97, 0.6, 0.9, 0.0029, 'chrome', 10, 1);   // reflector superior
    lampSub(kit, 1, s0, s1, yLo, yHi, 0.04, 0.97, 0.13, 0.27, 0.0035, 'led', 14, 1);    // guía de luz diurna
    lampSub(kit, 1, s0, s1, yLo, yHi, 0.92, 0.97, 0.27, 0.62, 0.0035, 'led', 1, 2);     // remate en "L"
    for (const u of [0.3, 0.46]) {
      const q = W(1, lerp(s0, s1, u), lerp(yLo(u), yHi(u), 0.52), 0.0024);
      onSurf(kit, 'chrome', latheY([[0.021, 0.0005], [0.02, 0.0034], [0.0135, 0.005]], 18), q, V3(0, 1, 0));
      onSurf(kit, 'blackGloss', latheY([[0.0135, 0.0046], [0.008, 0.0068], [0.001, 0.0073]], 14), q, V3(0, 1, 0));
    }
    const hp = W(1, sd * 0.66, 0.868, 0.03).p;
    lights.push({ type: 'spot', name: 'faro', pos: hp.toArray(), target: [hp.x + sd * 0.25, 0.1, hp.z + 12], dir: [0, -0.06, 1], angle: 0.42, penumbra: 0.55, color: '#f3f7ff', intensity: 120, distance: 30 });
  }
  wrapPatch(kit, 1, -0.43, 0.43, () => 0.668, () => 0.878, 0.0015, 'mesh', 16, 3);
  wrapRibbon(kit, 1, roundRectPts(0, 0.773, 0.86, 0.21, 0.03), 0.016, 'blackGloss', 0.0035);
  for (const y of [0.712, 0.756, 0.8]) wrapBar(kit, 1, [[-0.42, y], [0.42, y]], 0.011, 0.012, 'blackGloss');
  wrapBar(kit, 1, [[-0.55, 0.846], [0.55, 0.846]], 0.012, 0.014, 'chrome');
  wrapPatch(kit, 1, -0.4, 0.4, () => 0.335, () => 0.462, 0.0015, 'mesh', 12, 3);
  wrapRibbon(kit, 1, roundRectPts(0, 0.3985, 0.8, 0.127, 0.025), 0.012, 'blackGloss', 0.003);
  for (const sd of [1, -1]) {
    lamp(kit, 1, sd * 0.56, sd * 0.75, () => 0.392, () => 0.43, { bulge: 0.004, nu: 6, nv: 2 });
    wrapRibbon(kit, 1, [[sd * 0.575, 0.411], [sd * 0.735, 0.414]], 0.007, 'led', 0.0042);
  }
  wrapPatch(kit, 1, -0.34, 0.34, () => 0.296, () => 0.33, 0.004, 'alu', 10, 1);
  const qPF = W(1, 0, 0.555, 0.0);
  plateHolder(kit, qPF);

  // ---------------- juntas (capot, paragolpes, puertas, portón) y tapa de combustible
  for (const sd of [1, -1]) {
    const z0 = zAtProfile(D, Z.cowl1 + 0.006, 0.7);
    topRibbon(kit, [[z0, sd * 0.7], [1.4, sd * 0.705], [1.8, sd * 0.7], [2.06, sd * 0.69]], 0.005, 'gap');
  }
  wrapRibbon(kit, 1, [[-0.7, 0.93], [0.7, 0.93]], 0.005, 'gap');
  for (const sd of [1, -1]) {
    sideRibbon(kit, sd, [[1.88, 0.84], [1.83, 0.7], [1.81, 0.53]], 0.005, 'gap');
    sideRibbon(kit, sd, [[0.705, yB(0.705) - 0.004], [0.74, 0.7], [0.765, 0.405]], 0.005, 'gap');
    sideRibbon(kit, sd, [[-0.252, yB(-0.252) - 0.004], [-0.256, 0.405]], 0.005, 'gap');
    sideRibbon(kit, sd, [[-1.128, yB(-1.128) - 0.004], [-1.13, 0.83]], 0.005, 'gap');
    sideRibbon(kit, sd, [[-1.97, 0.88], [-1.94, 0.7], [-1.93, 0.53]], 0.005, 'gap');
    handle(kit, sd, -0.03, ySh(-0.03) - 0.035, 'paint');
    handle(kit, sd, -0.93, ySh(-0.93) - 0.035, 'paint');
    mirror(kit, sd, { z: 0.6, y: 1.13, xIn: 0.86, xOut: 1.05, h: 0.135, d: 0.1, cap: 'paint' });
  }
  sideRibbon(kit, -1, roundRectPts(-1.62, 0.93, 0.16, 0.16, 0.03), 0.004, 'gap');
  wrapRibbon(kit, -1, [[0.6, 1.12], [0.6, 0.665], [-0.6, 0.665], [-0.6, 1.12]], 0.005, 'gap');

  // ---------------- cola: ópticas partidas (carrocería + portón), patente, cromado, limpialuneta
  for (const sd of [1, -1]) {
    { // óptica exterior (en la carrocería, envuelve la esquina): mica roja, guías LED y giro ámbar
      const s0 = sd * 0.6, s1 = sd * 1.0, yLo = (u) => lerp(0.918, 0.906, u), yHi = (u) => lerp(1.004, 1.03, u);
      const L = lamp(kit, -1, s0, s1, yLo, yHi, { bulge: 0.006, nu: 14, nv: 4, lens: 'redLens' });
      lampSub(kit, -1, s0, s1, yLo, yHi, 0.04, 0.97, 0.78, 0.86, { lens: L }, 'tail', 14, 1);
      lampSub(kit, -1, s0, s1, yLo, yHi, 0.04, 0.95, 0.16, 0.23, { lens: L }, 'tail', 14, 1);
      lampSub(kit, -1, s0, s1, yLo, yHi, 0.68, 0.9, 0.36, 0.64, { lens: L }, 'amber', 4, 1);
    }
    { // óptica interior (en el portón) con sector de marcha atrás
      const s0 = sd * 0.31, s1 = sd * 0.585, yLo = () => 0.93, yHi = (u) => lerp(0.996, 1.0, u);
      const L = lamp(kit, -1, s0, s1, yLo, yHi, { bulge: 0.005, nu: 8, nv: 3, lens: 'redLens' });
      lampSub(kit, -1, s0, s1, yLo, yHi, 0.05, 0.97, 0.76, 0.86, { lens: L }, 'tail', 8, 1);
      lampSub(kit, -1, s0, s1, yLo, yHi, 0.08, 0.24, 0.22, 0.62, { lens: L }, 'housing', 2, 1);
    }
    wrapPatch(kit, -1, sd * 0.7, sd * 0.86, () => 0.402, () => 0.42, 0.002, 'redLens', 4, 1);
    const tp = W(-1, sd * 0.78, 0.97, 0.03).p;
    lights.push({ type: 'point', name: 'luzTrasera', pos: tp.toArray(), color: '#ff2010', intensity: 3, distance: 2.5 });
  }
  const qPR = W(-1, 0, 0.79, 0.0);
  plateHolder(kit, qPR);
  wrapBar(kit, -1, [[-0.26, 0.89], [0.26, 0.89]], 0.014, 0.004, 'chrome');
  put(kit, 'chrome', new THREE.CylinderGeometry(0.036, 0.036, 0.1, 18, 1, true).rotateX(HPI).translate(0.46, 0.302, -2.15));
  put(kit, 'gap', new THREE.CircleGeometry(0.034, 18).rotateY(PI).translate(0.46, 0.302, -2.17));
  { // limpialuneta sobre la luneta
    const path = []; for (let k = 0; k <= 12; k++) { const x = lerp(-0.02, 0.34, k / 12); path.push(S.topP(zAtProfile(D, Z.rw0 + 0.045, Math.abs(x)), x)); }
    put(kit, 'clad', extrudeGeo(path.map((q) => ({ p: q.p.clone().addScaledVector(q.n, 0.006), n: q.n })), rectSec(0.013, 0.008, 0.003)));
    put(kit, 'rubber', extrudeGeo(path.map((q) => ({ p: q.p.clone().addScaledVector(q.n, 0.001), n: q.n })), rectSec(0.006, 0.006, 0.002)));
    onSurf(kit, 'clad', new THREE.CylinderGeometry(0.016, 0.019, 0.022, 12).translate(0, 0.011, 0), path[0], V3(1, 0, 0));
  }
  { // alerón sobre la luneta con tercera luz de freno
    const zs = -1.905, path = [];
    for (let k = 0; k <= 16; k++) { const x = lerp(-0.64, 0.64, k / 16); path.push({ p: V3(x, body.Ytop(zs, Math.abs(x)) - 0.006, zs), n: V3(0, 1, 0) }); }
    put(kit, 'paint', extrudeGeo(path, [[-0.07, 0.0], [-0.06, -0.012], [0.09, -0.028], [0.1, -0.018], [0.0, 0.006]]));
    put(kit, 'tail', rbox(0.3, 0.006, 0.014, 0.002).translate(0, body.Ytop(zs, 0) - 0.033, zs - 0.088));
  }

  // ---------------- techo: barras longitudinales, antena aleta; limpiaparabrisas
  for (const sd of [1, -1]) {
    const x = sd * 0.585, path = [];
    for (let k = 0; k <= 24; k++) { const q = S.topP(lerp(-0.06, -1.78, k / 24), x); path.push({ p: q.p.clone().addScaledVector(q.n, 0.034), n: q.n }); }
    put(kit, 'alu', extrudeGeo(path, rectSec(0.026, 0.02, 0.006)));
    for (const z of [-0.09, -0.93, -1.75]) onSurf(kit, 'clad', rbox(0.03, 0.044, 0.085, 0.01), S.topP(z, x), V3(0, 0, 1), 0.022);
  }
  put(kit, 'paint', gridGeo(10, 6, (u, v) => {
    const z = lerp(-1.56, -1.75, u), h = 0.064 * Math.pow(Math.sin(HPI * u), 0.8) * (1 - 0.25 * u) * Math.pow(1 - u, 0.12);
    const w = 0.032 * (1 - 0.5 * u) * Math.pow(Math.sin(PI * Math.min(1, u * 1.15)), 0.35), a = PI * v;
    return V3(w * Math.cos(a), body.Ytop(z, 0) - 0.002 + h * Math.pow(Math.sin(a), 0.8), z);
  }, { ref: (p) => V3(p.x, 1, 0) }));
  wipers(kit, (x) => zAtProfile(D, Z.cowl0 - 0.04, Math.abs(x)), [[-0.04, 0.6], [-0.68, -0.1]]);

  // ---------------- interior visible
  dashboard(kit, 0.88, 1.06, 0.72);
  for (const sd of [1, -1]) seat(kit, sd * 0.37, 0.7, -0.02);
  bench(kit, 0.69, -0.92, 1.32);
  put(kit, 'interior', new THREE.BoxGeometry(1.56, 0.04, 2.9).translate(0, 0.38, -0.7));
  put(kit, 'interior', new THREE.BoxGeometry(1.5, 0.04, 0.8).translate(0, 0.68, -1.72));

  // ---------------- frenos (fijos) y posiciones de ruedas
  const wy = dim.R - 0.005, wx = dim.TRACK / 2, wheels = [];
  for (const z of [D.zFA, D.zRA]) for (const sd of [1, -1]) {
    const c = V3(sd * wx, wy, z);
    put(kit, 'disc', discGeo(c, sd));
    put(kit, 'caliper', caliperGeo(c, sd));
    wheels.push({ x: c.x, y: wy, z, side: sd });
  }
  return { geos: mergeParts(kit.parts), wheels, lights, platePoses: [qPF, qPR], dim };
}

/**
 * SUV mediana genérica (línea 2018): 4,49 × 1,84 m (2,10 con espejos) × 1,64 m (con barras),
 * entre ejes 2,68 m, voladizo delantero 0,90 m, ruedas 235/55 R18 (Ø ≈ 0,71 m).
 * Pintura metalizada con clearcoat (blancos: pintura sólida). seed impar → techo panorámico oscuro;
 * el seed también elige el tapizado. lightsOn: ópticas emisivas (faros LED, guías traseras, tercera luz).
 */
export function makeSUV(M, { color = '#3c4248', plate = 'AC 318 PL', seed = 1, lightsOn = false } = {}) {
  const sd = Number.isFinite(+seed) ? Math.floor(+seed) : 1, r = rng((Math.abs(sd) * 7919 + 11) >>> 0);
  const pano = Math.abs(sd) % 2 === 1, key = 'suv:' + (pano ? 'pano' : 'liso');
  let tpl = _tplCache.get(key);
  if (!tpl) { tpl = suvTemplate(pano); _tplCache.set(key, tpl); }
  const mats = vehicleMats(M, { color, lightsOn, seatTone: r() < 0.5 ? 1 : 0 });
  const tg = tireGeo(SUV_DIM.R, SUV_DIM.TW, SUV_DIM.RIM);
  const g = finishVehicle('suv', tpl, mats, M, {
    plate, lightsOn, kind: 'suv',
    wheelParts: [{ geo: tg, mat: tireMat(M, tg, 'suv'), name: 'suv:neumaticos' }, { geo: alloyGeo(SUV_DIM.RIM), mat: alloyMat(M), name: 'suv:llantas' }],
  });
  g.userData.panoramicRoof = pano;
  return g;
}

// =====================================================================
// UTILITARIO COMPACTO GENÉRICO (furgón / "van" familiar de reparto chico):
// 4,28 × 1,83 (2,08 con espejos) × 1,80 m, entre ejes 2,70, neumáticos 195/65 R15 (Ø ≈ 0,63 m),
// puertas corredizas a ambos lados y portones traseros de 2 hojas (asimétricos).
// =====================================================================
const VAN_DIM = { L: 4.28, W: 1.83, WM: 2.08, H: 1.8, WB: 2.7, FO: 0.86, R: 0.317, TW: 0.195, RIM: 0.1905, TRACK: 1.52 };
const VANZ = { cowl0: 1.315, cowl1: 1.375, ws0: 0.43, fGlass: [0.245, 1.0], bPil: [0.17, 0.245], sFrame: [0.1, 0.17], sGlass: [-0.57, 0.1], split: -0.1 };
function vanBody() {
  const zF = 2.14, zFA = zF - VAN_DIM.FO, zRA = zFA - VAN_DIM.WB;
  const sil = makeSilhouette([
    [2.14, 0.6], [2.134, 0.67], [2.12, 0.74], [2.098, 0.81], [2.068, 0.87], [2.03, 0.925], [1.985, 0.962], [1.93, 0.985],
    [1.8, 1.012], [1.62, 1.045], [1.46, 1.075], [1.37, 1.098], [1.31, 1.13], [1.12, 1.27], [0.9, 1.43], [0.68, 1.585],
    [0.53, 1.685], [0.42, 1.745], [0.28, 1.783], [0.05, 1.8], [-0.6, 1.803], [-1.4, 1.8], [-1.88, 1.795], [-2.02, 1.782],
    [-2.085, 1.755], [-2.105, 1.7], [-2.114, 1.55], [-2.12, 1.3], [-2.124, 1.12], [-2.123, 0.9], [-2.121, 0.7], [-2.119, 0.6],
    [-2.113, 0.5], [-2.1, 0.42], [-2.08, 0.36], [-2.045, 0.322], [-1.98, 0.303], [-1.88, 0.293], [-1.4, 0.21],
    [-0.6, 0.18], [0.4, 0.175], [1.2, 0.185], [1.7, 0.235], [1.95, 0.28], [2.06, 0.325], [2.11, 0.39], [2.133, 0.48],
  ]);
  const recF = (x) => 0.07 * (x / 0.9) ** 2 + corner(x, 0.908, 0.24);
  const recR = (x) => 0.025 * (x / 0.9) ** 2 + corner(x, 0.908, 0.1);
  const recW = (x) => 0.1 * (x / 0.75) ** 2;
  const recess = (z, x) => {
    const wF = sstep(1.2, 1.4, z), wW = sstep(0.25, 0.5, z) * (1 - wF), wR = 1 - sstep(-2.1, -1.95, z);
    return wF * recF(x) + wW * recW(x) - wR * recR(x);
  };
  const crown = (z, x) => (0.03 * (sstep(-2.08, -1.95, z) - sstep(0.3, 0.5, z)) + 0.02 * sstep(1.4, 1.55, z) * (1 - sstep(1.85, 2.0, z))) * (x / 0.75) ** 2;
  const ySh = mcurve([[-2.14, 0.99], [-1.0, 0.995], [0.5, 0.985], [1.2, 0.965], [1.7, 0.94], [2.14, 0.9]]);
  const yBelt = mcurve([[-2.14, 1.055], [-1.0, 1.062], [0.2, 1.07], [1.0, 1.078], [1.4, 1.06], [2.14, 1.0]]);
  const axles = [{ z: zFA, R: 0.39, top: VAN_DIM.R - 0.005 + 0.39, base: 0.33, p: 2.2 }, { z: zRA, R: 0.39, top: VAN_DIM.R - 0.005 + 0.39, base: 0.33, p: 2.2 }];
  const Xs = (z, y) => {
    const ys = ySh(z), yb = Math.max(yBelt(z), ys + 0.03), ws = 0.905 - 0.01 * sstep(1.7, 2.14, z), wb = Math.min(0.889, ws - 0.008);
    let x;
    if (y <= ys) { const t = clamp((ys - y) / (ys - 0.28), 0, 1.6); x = ws - 0.02 * Math.pow(t, 1.8); }
    else if (y <= yb) { const t = (y - ys) / (yb - ys); x = ws - (ws - wb) * (0.3 * t + 0.7 * t * t); }
    else { const t = y - yb; x = wb - t * 0.15 - 0.03 * t * t; }
    return x + 0.006 * archZone(z, axles, 0.36, 0.62) * sstep(0.34, 0.52, y) * (1 - sstep(0.74, 0.86, y));
  };
  // paragolpes: cáscaras aparte (gris texturado) que sobresalen; debajo, el loft queda oscuro
  const over = (z) => sstep(1.63, 1.7, z), rear = (z) => 1 - sstep(-1.84, -1.77, z);
  const hClad = (z, yB) => lerp(0.022, Math.max(0, 0.6 - yB), over(z));
  const rT = (z) => lerp(lerp(0.075, 0.05, sstep(0.35, 0.55, z)), 0.03, sstep(1.3, 1.42, z)) * (1 - 0.4 * sstep(1.9, 2.05, z)) * (z < -2.0 ? 0.8 : 1);
  return makeBody({ sil, recF, recR, recess, crown, Xs, xWell: 0.585, sill: () => 0.33, axles, hClad, cladOff: () => 0.002, ySh, yBelt, rT, rB: () => 0.025, zFA, zRA, over, rear });
}
/** z de la base del parante A: donde el costado vidriado (G0 → TF0) se reduce a ~1,5 cm. */
function aPillarBase(body, z0, z1) {
  for (let z = z0; z <= z1; z += 0.005) { const s = body.section(z); if (s[ROW.TF0 * 2 + 1] - s[ROW.G0 * 2 + 1] < 0.015) return z; }
  return z1;
}
function vanMatFn(Z, D, aBase) {
  const R = ROW, fr = 0.016, sail0 = Z.fGlass[1];
  const glass = (z) => {
    if (z > sail0 && z < aBase) return 'frame';
    if (z > Z.fGlass[0] && z < Z.fGlass[1]) return z < Z.fGlass[0] + fr || z > Z.fGlass[1] - fr ? 'frame' : 'glassClear';
    if (z > Z.sGlass[0] && z < Z.sGlass[1]) return z < Z.sGlass[0] + fr || z > Z.sGlass[1] - fr ? 'frame' : 'glassTint';
    if ((z >= Z.bPil[0] && z <= Z.bPil[1]) || (z >= Z.sFrame[0] && z <= Z.sFrame[1])) return 'frame';
    return null;
  };
  return (j, z, side, y, f) => {
    if (j <= R.CL) return (D.rear(z) > 0.5 || D.over(z) > 0.5) && y > 0.56 ? 'paint' : 'clad';
    if (j < R.BL) return 'paint';
    const g = glass(z);
    if (j === R.BL || j === R.G2) return g ? 'blackGloss' : 'paint';
    if (j === R.G0 || j === R.G1) return g ? (g === 'frame' ? 'blackGloss' : g) : 'paint';
    if (j < R.TF2) return 'paint';
    z = f === undefined ? z : f;
    if (z > Z.cowl0 && z < Z.cowl1) return 'clad';
    if (z > Z.ws0 && z <= Z.cowl0) return j === R.TF2 || z < Z.ws0 + 0.03 || z > Z.cowl0 - 0.035 ? 'blackGloss' : 'glassClear';
    return 'paint';
  };
}
/** Parche sobre el costado: z ∈ [z0, z1], y ∈ [y0, y1] con despegue 'off'. */
function sidePatch(kit, side, z0, z1, y0, y1, off, key, nu = 8, nv = 1) {
  const q0 = kit.S.sideP((z0 + z1) / 2, (y0 + y1) / 2, side);
  put(kit, key, gridGeo(nu, nv, (u, v) => kit.S.sideP(lerp(z0, z1, u), lerp(y0, y1, v), side, off).p, { ref: q0.n }));
}
/** Cáscara de paragolpes sobre la banda envolvente (end = 1 frente, -1 cola): de -sE a sE (arco en
 *  planta, llega hasta los pasos de rueda), de yA a yT, sobresaliendo 'o' (bombé hacia el centro).
 *  Con cantos superior/inferior y tapas laterales. Devuelve off(y): despegue de su cara a la altura y. */
function bumperShell(kit, end, sE, yA, yT, o, key = 'bumperGrey') {
  const at = (s, y, off) => kit.W(end, s, y, off).p, prof = (v) => o * (0.55 + 0.45 * Math.sin(PI * clamp(v * 1.15, 0, 1)));
  const ref = V3(0, 0, end);
  put(kit, key, gridGeo(44, 6, (u, v) => at(lerp(-sE, sE, u), lerp(yA, yT, v), prof(v)), { ref }));
  put(kit, key, gridGeo(44, 1, (u, v) => at(lerp(-sE, sE, u), yT, prof(1) * (1 - v)), { ref: V3(0, 1, 0) }));
  put(kit, key, gridGeo(44, 1, (u, v) => at(lerp(-sE, sE, u), yA, prof(0) * v), { ref: V3(0, -1, 0) }));
  for (const sg of [-1, 1]) {
    const c = kit.W(end, sg * sE, (yA + yT) / 2).p;
    put(kit, key, gridGeo(6, 1, (u, v) => at(sg * sE, lerp(yA, yT, u), prof(u) * v), { ref: kit.W(end, sg * (sE + 0.01), (yA + yT) / 2).p.sub(c) }));
  }
  const off = (y) => prof((y - yA) / (yT - yA));
  wrapRibbon(kit, end, [[-sE + 0.02, yT - 0.045], [sE - 0.02, yT - 0.045]], 0.006, 'clad', off(yT - 0.045) + 0.0012);
  return off;
}

function vanTemplate() {
  const body = vanBody(), D = body.D, kit = makeKit(body), Z = VANZ, S = kit.S, W = kit.W, dim = VAN_DIM;
  const aBase = aPillarBase(body, 0.9, 1.4);
  const mat = vanMatFn(Z, D, aBase);
  const forced = [...Z.fGlass, ...Z.bPil, ...Z.sFrame, ...Z.sGlass, aBase, Z.fGlass[0] + 0.016, Z.fGlass[1] - 0.016, Z.sGlass[0] + 0.016, Z.sGlass[1] - 0.016];
  const inner = {
    t: 0.03,
    fn: (j, z, side, y, f) => {
      if (z > aBase - 0.02 || z < -2.07 || j < ROW.CLP) return null;
      const k = mat(j, z, side, y, f);
      return !k || k.startsWith('glass') ? null : j >= ROW.TF2 ? 'headliner' : 'interior';
    },
  };
  const loft = buildLoft(body, stationList(body, forced), mat, {
    creases: [ROW.WI, ROW.WO, ROW.CL, ROW.CLP, ROW.SH, ROW.BL], inner,
    cut: { from: ROW.TF2, to: ROW.TC - 1, field: (x, y, z) => z + D.recess(z, x), values: [Z.ws0, Z.ws0 + 0.03, Z.cowl0 - 0.035, Z.cowl0, Z.cowl1] },
  });
  for (const [k, g] of loft) put(kit, k, g);
  const yB = D.yBelt, lights = [];

  // ---------------- frente: ópticas grandes envolventes, rejilla superior, paragolpes gris con toma y antinieblas
  for (const sd of [1, -1]) {
    const s0 = sd * 0.3, s1 = sd * 0.98, yLo = (u) => lerp(0.8, 0.836, u), yHi = (u) => lerp(0.938, 0.922, u);
    const L = lamp(kit, 1, s0, s1, yLo, yHi, { bulge: 0.012, nu: 16, nv: 5, body: 'housing' });
    wrapRibbon(kit, 1, dens([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], 0.04).map(([u, v]) => [lerp(s0, s1, u), lerp(yLo(u), yHi(u), v)]), 0.007, 'blackGloss', 0.003);
    lampSub(kit, 1, s0, s1, yLo, yHi, 0.08, 0.62, 0.3, 0.92, 0.003, 'chrome', 8, 2);    // reflector principal
    lampSub(kit, 1, s0, s1, yLo, yHi, 0.8, 0.96, 0.25, 0.85, { lens: L, extra: -0.004 }, 'amber', 3, 2); // giro
    lampSub(kit, 1, s0, s1, yLo, yHi, 0.06, 0.78, 0.1, 0.22, 0.0036, 'led', 12, 1);     // luz diurna
    const q = W(1, lerp(s0, s1, 0.3), lerp(yLo(0.3), yHi(0.3), 0.6), 0.0032);
    onSurf(kit, 'chrome', latheY([[0.03, 0.0005], [0.028, 0.004], [0.019, 0.0058]], 20), q, V3(0, 1, 0));
    onSurf(kit, 'blackGloss', latheY([[0.019, 0.005], [0.011, 0.0078], [0.001, 0.0084]], 16), q, V3(0, 1, 0));
    const hp = W(1, sd * 0.6, 0.87, 0.03).p;
    lights.push({ type: 'spot', name: 'faro', pos: hp.toArray(), target: [hp.x + sd * 0.25, 0.1, hp.z + 12], dir: [0, -0.06, 1], angle: 0.45, penumbra: 0.55, color: '#fff6e8', intensity: 110, distance: 28 });
  }
  wrapPatch(kit, 1, -0.3, 0.3, () => 0.836, () => 0.908, 0.0015, 'mesh', 10, 2);
  wrapRibbon(kit, 1, roundRectPts(0, 0.872, 0.6, 0.072, 0.02), 0.012, 'blackGloss', 0.003);
  wrapBar(kit, 1, [[-0.31, 0.872], [0.31, 0.872]], 0.012, 0.01, 'alu');
  const fb = bumperShell(kit, 1, S.sToArch(1, 0.45), 0.3, 0.628, 0.024);
  wrapPatch(kit, 1, -0.46, 0.46, () => 0.345, () => 0.455, (u, v) => fb(0.4) + 0.0015, 'mesh', 12, 2);
  wrapRibbon(kit, 1, roundRectPts(0, 0.4, 0.92, 0.11, 0.025), 0.012, 'clad', fb(0.4) + 0.003);
  for (const sd of [1, -1]) {
    const q = W(1, sd * 0.68, 0.41, fb(0.41));
    onSurf(kit, 'clad', latheY([[0.052, 0.0], [0.05, 0.006], [0.04, 0.008]], 24), q, V3(0, 1, 0));
    onSurf(kit, 'chrome', latheY([[0.04, 0.0075], [0.03, 0.006], [0.001, 0.004]], 20), q, V3(0, 1, 0));
    onSurf(kit, 'lens', latheY([[0.04, 0.008], [0.025, 0.012], [0.001, 0.013]], 20), q, V3(0, 1, 0));
  }
  const qPF = W(1, 0, 0.525, fb(0.525));
  plateHolder(kit, qPF);
  // juntas: capot, borde superior de los paragolpes, puertas, corrediza y tapa de combustible
  for (const sd of [1, -1]) {
    const z0 = zAtProfile(D, Z.cowl1 + 0.006, 0.7);
    topRibbon(kit, [[z0, sd * 0.7], [1.6, sd * 0.705], [1.9, sd * 0.695]], 0.005, 'gap');
  }
  wrapRibbon(kit, 1, [[-0.72, 0.952], [0.72, 0.952]], 0.005, 'gap');
  bumperShell(kit, -1, S.sToArch(-1, 0.45), 0.33, 0.645, 0.024);
  for (const sd of [1, -1]) {
    sideRibbon(kit, sd, [[aBase - 0.006, yB(aBase) - 0.004], [aBase - 0.02, 0.8], [1.04, 0.745], [0.95, 0.66], [0.905, 0.52], [0.895, 0.37]], 0.005, 'gap');
    sideRibbon(kit, sd, [[0.205, yB(0.205) - 0.004], [0.205, 0.365]], 0.005, 'gap');
    sideRibbon(kit, sd, [[0.14, 1.705], [0.14, 0.355], [-0.635, 0.355], [-0.635, 1.705], [0.14, 1.705]], 0.005, 'gap');
    sidePatch(kit, sd, -1.98, -0.64, 1.01, 1.038, 0.002, 'clad', 12, 1);          // riel de la corrediza
    sidePatch(kit, sd, -1.97, -0.65, 1.021, 1.027, 0.0028, 'gap', 12, 1);
    const strip = []; for (let k = 0; k <= 20; k++) strip.push(S.sideP(lerp(0.85, -1.0, k / 20), 0.527, sd));
    put(kit, 'bumperGrey', extrudeGeo(strip, rectSec(0.1, 0.011, 0.004)));   // bandas laterales de protección
    handle(kit, sd, 0.33, 1.0, 'clad', { len: 0.16 });
    handle(kit, sd, 0.07, 1.0, 'clad', { len: 0.15 });
    mirror(kit, sd, { z: 1.03, y: 1.17, xIn: 0.87, xOut: 1.04, h: 0.2, d: 0.11, cap: 'clad' });
  }
  sideRibbon(kit, -1, roundRectPts(-1.62, 0.92, 0.15, 0.15, 0.03), 0.004, 'gap');

  // ---------------- cola: portones de 2 hojas (vidrios, bisagras, manija), ópticas verticales, patente
  const sp = Z.split, sx = 0.742, yD0 = 0.66, yD1 = 1.718;
  wrapRibbon(kit, -1, [[-sx, yD0], [-sx, yD1], [sx, yD1], [sx, yD0], [-sx, yD0]], 0.005, 'gap');
  wrapRibbon(kit, -1, [[sp, yD0], [sp, yD1]], 0.005, 'gap');
  for (const [a, b] of [[sp + 0.06, sx - 0.06], [-sx + 0.06, sp - 0.06]]) {
    wrapPatch(kit, -1, a, b, () => 1.13, () => 1.64, 0.0028, 'glassTint', 8, 2);
    wrapRibbon(kit, -1, roundRectPts((a + b) / 2, 1.385, b - a + 0.012, 0.522, 0.035), 0.018, 'blackGloss', 0.0032);
  }
  for (const sd of [1, -1]) for (const y of [0.84, 1.5]) onSurf(kit, 'clad', rbox(0.05, 0.018, 0.1, 0.006), W(-1, sd * 0.722, y), V3(0, 1, 0), 0.009);
  onSurf(kit, 'clad', rbox(0.028, 0.026, 0.15, 0.01), W(-1, sp - 0.11, 1.0), V3(1, 0, 0), 0.013);
  wrapPatch(kit, -1, -0.12, 0.12, () => 1.692, () => 1.706, 0.004, 'tail', 4, 1);
  const sJ = Math.min(S.sJunction(-1, 0.8), S.sJunction(-1, 1.0), S.sJunction(-1, 1.2)) - 0.025;
  for (const sd of [1, -1]) {
    const s1 = sd * sJ, s0 = s1 - sd * 0.17, yLo = () => 0.77, yHi = () => 1.2;
    const L = lamp(kit, -1, s0, s1, yLo, yHi, { bulge: 0.007, nu: 5, nv: 12, lens: 'redLens', lift: 0.006 });
    lampSub(kit, -1, s0, s1, yLo, yHi, 0.1, 0.9, 0.6, 0.77, { lens: L }, 'amber', 2, 1);
    lampSub(kit, -1, s0, s1, yLo, yHi, 0.12, 0.88, 0.13, 0.27, { lens: L }, 'housing', 2, 1);
    for (const v of [0.36, 0.86]) lampSub(kit, -1, s0, s1, yLo, yHi, 0.12, 0.88, v, v + 0.04, { lens: L }, 'tail', 3, 1);
    wrapPatch(kit, -1, sd * 0.66, sd * 0.82, () => 0.432, () => 0.447, 0.0255, 'redLens', 4, 1);
    const tp = W(-1, sd * 0.86, 1.0, 0.03).p;
    lights.push({ type: 'point', name: 'luzTrasera', pos: tp.toArray(), color: '#ff2010', intensity: 3, distance: 2.5 });
  }
  { // limpialuneta en el portón derecho (horizontal, sobre el borde inferior del vidrio)
    const path = []; for (let k = 0; k <= 10; k++) { const q = W(-1, lerp(-0.66, -0.16, k / 10), 1.16); path.push(q); }
    put(kit, 'clad', extrudeGeo(path.map((q) => ({ p: q.p.clone().addScaledVector(q.n, 0.007), n: q.n })), rectSec(0.013, 0.008, 0.003)));
    put(kit, 'rubber', extrudeGeo(path.map((q) => ({ p: q.p.clone().addScaledVector(q.n, 0.0025), n: q.n })), rectSec(0.006, 0.005, 0.002)));
  }
  const qPR = W(-1, 0, 0.5, 0.024);
  plateHolder(kit, qPR);

  // ---------------- techo: antena de varilla; limpiaparabrisas
  { const q = S.topP(0.3, 0);
    onSurf(kit, 'clad', rbox(0.03, 0.022, 0.055, 0.008), q, V3(0, 0, 1), 0.01);
    put(kit, 'clad', new THREE.CylinderGeometry(0.0025, 0.0035, 0.26, 6).translate(0, 0.13, 0).rotateX(-0.5).translate(q.p.x, q.p.y + 0.018, q.p.z)); }
  wipers(kit, (x) => zAtProfile(D, Z.cowl0 - 0.04, Math.abs(x)), [[-0.06, 0.62], [-0.7, -0.12]]);

  // ---------------- interior visible: tablero, volante, butacas, asiento trasero y piso de carga
  dashboard(kit, 1.28, 1.08, 0.72);
  for (const sd of [1, -1]) seat(kit, sd * 0.37, 0.74, 0.4, { back: 0.68 });
  bench(kit, 0.72, -0.42, 1.36);
  put(kit, 'interior', new THREE.BoxGeometry(1.6, 0.04, 3.0).translate(0, 0.42, -0.35));
  put(kit, 'interior', new THREE.BoxGeometry(1.56, 0.04, 1.25).translate(0, 0.55, -1.42));

  const wy = dim.R - 0.005, wx = dim.TRACK / 2, wheels = [];
  for (const z of [D.zFA, D.zRA]) for (const sd of [1, -1]) wheels.push({ x: sd * wx, y: wy, z, side: sd });
  return { geos: mergeParts(kit.parts), wheels, lights, platePoses: [qPF, qPR], dim };
}

/**
 * Utilitario compacto genérico (furgón / "van" familiar de reparto chico): 4,28 × 1,83 m (2,08 con
 * espejos) × 1,80 m, entre ejes 2,70 m, ruedas 195/65 R15 (Ø ≈ 0,63 m) con llanta de chapa y taza.
 * Puertas corredizas con riel a ambos lados, portones traseros de 2 hojas con bisagras, paragolpes
 * y bandas laterales de plástico gris texturado, espejos grandes. Blanco = pintura sólida con clearcoat.
 */
export function makeVan(M, { color = '#f2f2f0', plate = 'AG 207 TR', seed = 2, lightsOn = false } = {}) {
  const sd = Number.isFinite(+seed) ? Math.floor(+seed) : 2, r = rng((Math.abs(sd) * 7919 + 23) >>> 0);
  let tpl = _tplCache.get('van');
  if (!tpl) { tpl = vanTemplate(); _tplCache.set('van', tpl); }
  const mats = vehicleMats(M, { color, lightsOn, seatTone: r() < 0.5 ? 1 : 0 });
  const tg = tireGeo(VAN_DIM.R, VAN_DIM.TW, VAN_DIM.RIM);
  const steel = own(M, 'llantaChapa', standard({ color: 0x2a2c2f, metalness: 0.55, roughness: 0.5 }));
  const cap = own(M, 'tazaPlateada', physical({ color: 0xb9bdc1, metalness: 0.65, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.1 }));
  return finishVehicle('van', tpl, mats, M, {
    plate, lightsOn, kind: 'van',
    wheelParts: [
      { geo: tg, mat: tireMat(M, tg, 'van'), name: 'van:neumaticos' },
      { geo: steelWheelGeo(VAN_DIM.RIM), mat: steel, name: 'van:llantas' },
      { geo: hubcapGeo(VAN_DIM.RIM), mat: cap, name: 'van:tazas' },
    ],
  });
}
