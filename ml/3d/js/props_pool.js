// =====================================================================
// props_pool.js — Pileta de natación moderna y equipamiento de jardín para el
// render hiperrealista del fondo (Córdoba, Argentina: jardín con un nogal grande,
// medianeras de ladrillo encalado y de bloque).
//
// CONVENCIONES (las mismas que props_outdoor.js)
//  · Metros, Y arriba. Cada fábrica devuelve un THREE.Group con origen en el PISO
//    (y = 0 = nivel del césped), en el centro de la huella, con el frente hacia +Z
//    (rotation.y = 0) y el largo sobre X. UV en metros.
//  · No se crean luces: userData.lights = [{ type: 'point'|'spot'|'rect', pos: [x,y,z]
//    (local), color, intensity, distance, decay, angle, penumbra, target, day, night }]
//    para que el integrador las registre (engine.addLight, con day/night como factores).
//  · userData.size = { w, h, d }. Si algo se mueve: userData.update(tSegundos).
//  · Emisivos nocturnos (luces de la pileta, balizas, spots, cáusticas de día): se
//    encienden/apagan solos leyendo scene.environmentIntensity; userData.night = 0..1
//    fuerza el estado (null = automático).
//  · Materiales propios (venecitas, borde atérmico, lapacho, teca, agua, telas…) con
//    texturas procedurales en canvas (normal map generado desde la altura), cacheados
//    por M con WeakMap. Las texturas se generan una sola vez y recién cuando se usan.
//    Nada de imágenes externas ni red.
//  · Batcher propio (Bin) por material para lo estático (conserva colores de vértice:
//    tono por tabla / pieza); InstancedMesh para lo repetido (tornillos, hojas, matas).
//
// EXPORTS
//  makePool · makeDeck · makeSunLounger · makeParasol · makeOutdoorLounge · makePergola ·
//  makeBollardLight · makeGardenSpot · makeHedge · makeTallGrasses · makeSteppingStones ·
//  makeOutdoorShower · makeWaterfall · makeHammock · makeHammockStand · makeSideTable
// =====================================================================
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldUV, mesh, rng } from './geom.js';

const PI = Math.PI, TAU = Math.PI * 2;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V3(0, 1, 0);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const fract = (x) => x - Math.floor(x);
const num = (v, def) => (typeof v === 'number' && Number.isFinite(v) ? v : def);
const WHITE = new THREE.Color(1, 1, 1); // sólo lectura

// ------------------------------------------------------------------ colores
// Variación de tono (multiplicadores lineales): k = brillo, warm > 0 = más cálido.
function tone(base, k = 1, warm = 0) {
  const c = base && base.isColor ? base : new THREE.Color(base);
  return new THREE.Color(Math.max(0, c.r * k * (1 + warm)), Math.max(0, c.g * k), Math.max(0, c.b * k * (1 - warm)));
}
function mixColor(a, b, t) { return new THREE.Color(lerp(a.r, b.r, t), lerp(a.g, b.g, t), lerp(a.b, b.b, t)); }
// Color de un parámetro del usuario ('#rrggbb', número o Color); si es inválido usa el de respaldo.
function safeColor(v, def) {
  try { if (v && v.isColor) return v.clone(); if (typeof v === 'number' || (typeof v === 'string' && v)) return new THREE.Color(v); } catch (e) { /* respaldo */ }
  return new THREE.Color(def);
}

// ------------------------------------------------------------------ materiales
// Material de M con respaldo (si materials.js no define la clave, no rompe la escena).
const _fallback = new Map();
function mat(M, key, hex = 0x8a8a8a, params = {}) {
  const m = M ? M[key] : undefined;
  if (m && m.isMaterial) return m;
  let f = _fallback.get(key);
  if (!f) {
    f = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.7, ...params });
    f.name = key + ':respaldo';
    _fallback.set(key, f);
  }
  return f;
}
// Materiales propios cacheados por M (WeakMap: si M se descarta, se liberan con él).
const _own = new WeakMap();
const _noM = {};
function own(M, key, make) {
  const k0 = M && typeof M === 'object' ? M : _noM;
  let map = _own.get(k0);
  if (!map) { map = new Map(); _own.set(k0, map); }
  let m = map.get(key);
  if (!m) { m = make(); if (m && !m.name) m.name = key; map.set(key, m); }
  return m;
}
// Calidad: si las texturas de M son de 512 px (calidad 'low'), las propias se generan a la mitad.
function hiQ(M) {
  const img = M && M.grass && M.grass.map && M.grass.map.image;
  return !(img && img.width > 0 && img.width < 1024);
}
// Factor de noche 0..1: userData.night lo fuerza; si no, se deduce del ambiente de la escena
// (engine.js: envDay 0,7 · envNight 0,05; adentro de día baja a ~0,32 y sigue contando como día).
function nightOf(ud, scene) {
  const f = ud ? ud.night : null;
  if (typeof f === 'number' && Number.isFinite(f)) return clamp(f, 0, 1);
  const e = scene && typeof scene.environmentIntensity === 'number' ? scene.environmentIntensity : 1;
  return 1 - sstep(0.12, 0.3, e);
}
// Engancha el encendido nocturno a las mallas marcadas con userData.emiBase (sobrevive a clone()).
function attachNight(g) {
  g.traverse((o) => {
    if (!o.isMesh || !o.userData || typeof o.userData.emiBase !== 'number') return;
    const base = o.userData.emiBase, m = o.material;
    o.onBeforeRender = (renderer, scene) => { m.emissiveIntensity = base * nightOf(g.userData, scene); };
  });
  return g;
}

// ------------------------------------------------------------------ texturas: infraestructura
const canDraw = () => typeof document !== 'undefined' && typeof document.createElement === 'function';
const _tex = new Map();
// Caché de texturas a nivel de módulo (no dependen de M). Sin DOM (node) devuelve null.
function texCached(key, make) {
  if (_tex.has(key)) return _tex.get(key);
  let t = null;
  if (canDraw()) {
    try { t = make(); } catch (e) { console.warn('props_pool: no se pudo generar la textura', key, e); t = null; }
  }
  _tex.set(key, t);
  return t;
}
function canvasOf(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function texOfCanvas(c, { srgb = true, mu = 1, mv = mu, repeat = true, name = '' } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.name = name;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  t.repeat.set(1 / mu, 1 / mv);
  t.anisotropy = 8;
  return t;
}
// Textura desde un buffer RGBA (Uint8ClampedArray w·h·4). mu/mv = metros que representa (UV en metros).
function bufTex(w, h, rgba, opts = {}) {
  const c = canvasOf(w, h), ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  img.data.set(rgba);
  ctx.putImageData(img, 0, 0);
  return texOfCanvas(c, opts);
}
// Textura de un canal (gris) desde un buffer 0..1 (roughness: three lo lee del canal G).
function grayTex(w, h, V, opts = {}) {
  const a = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, n = w * h; i < n; i++) { const v = V[i] * 255; a[i * 4] = v; a[i * 4 + 1] = v; a[i * 4 + 2] = v; a[i * 4 + 3] = 255; }
  return bufTex(w, h, a, { ...opts, srgb: false });
}

// ------------------------------------------------------------------ ruido periódico (tileable)
function hash2(x, y, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/**
 * fbm de value-noise PERIÓDICO de w×h normalizado a [0,1]. fx, fy = celdas de la octava base
 * (fx ≠ fy da ruido anisótropo: fx chico y fy grande = vetas a lo largo de U).
 */
function fbm(w, h, fx, fy, oct, seed, gain = 0.5) {
  const out = new Float32Array(w * h);
  const ix0 = new Int32Array(w), ix1 = new Int32Array(w), tx = new Float32Array(w);
  let amp = 1;
  for (let o = 0; o < oct; o++) {
    const nx = fx << o, ny = fy << o;
    if (nx > w / 2 || ny > h / 2) break;
    const s = (seed * 131 + o * 977) | 0;
    const lat = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) lat[j * nx + i] = hash2(i, j, s);
    const sx = hash2(o, 11, s) * nx, sy = hash2(o, 13, s) * ny; // corrimiento por octava (no alinear grillas)
    for (let x = 0; x < w; x++) {
      const gg = (x * nx) / w + sx, i0 = Math.floor(gg), t = gg - i0;
      ix0[x] = i0 % nx; ix1[x] = (i0 + 1) % nx;
      tx[x] = t * t * t * (t * (t * 6 - 15) + 10);
    }
    const rows = new Float32Array(ny * w);
    for (let j = 0; j < ny; j++) {
      const lj = j * nx, rj = j * w;
      for (let x = 0; x < w; x++) { const a = lat[lj + ix0[x]]; rows[rj + x] = a + (lat[lj + ix1[x]] - a) * tx[x]; }
    }
    for (let y = 0; y < h; y++) {
      const gg = (y * ny) / h + sy, j0 = Math.floor(gg);
      let t = gg - j0; t = t * t * t * (t * (t * 6 - 15) + 10);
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
 * Normal map (espacio tangente, convención OpenGL) desde alturas en MILÍMETROS con Sobel periódico.
 * mmX / mmY = milímetros por píxel. El canvas tiene la fila 0 arriba (V alto): CanvasTexture usa flipY.
 */
function heightToNormal(H, w, h, mmX, mmY) {
  const out = new Uint8ClampedArray(w * h * 4);
  const kx = 1 / (8 * mmX), ky = 1 / (8 * mmY);
  for (let y = 0; y < h; y++) {
    const ym = ((y - 1 + h) % h) * w, y0 = y * w, yp = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const xm = x === 0 ? w - 1 : x - 1, xp = x === w - 1 ? 0 : x + 1;
      const tl = H[ym + xm], tc = H[ym + x], tr = H[ym + xp], bl = H[yp + xm], bc = H[yp + x], br = H[yp + xp];
      const gx = (tr + 2 * H[y0 + xp] + br - tl - 2 * H[y0 + xm] - bl) * kx; // dh/dx
      const gy = (bl + 2 * bc + br - tl - 2 * tc - tr) * ky;                 // dh/dy (y del canvas hacia abajo)
      const inv = 1 / Math.sqrt(gx * gx + gy * gy + 1), i = (y0 + x) * 4;
      out[i] = 127.5 * (1 - gx * inv);     // n.x = -dh/du
      out[i + 1] = 127.5 * (1 + gy * inv); // n.y = -dh/dv = +dh/dy
      out[i + 2] = 127.5 * (1 + inv);
      out[i + 3] = 255;
    }
  }
  return out;
}
// Banda de leño tardío (0..1) para una coordenada transversal a la veta (en anillos).
function ring(g) { const f = g - Math.floor(g); return sstep(0.55, 0.85, f) * (1 - sstep(0.9, 1, f)); }

// ------------------------------------------------------------------ geometría
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3();
// Escala → rotación (Euler XYZ) → traslación aplicadas a una geometría.
function tf(geo, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
  _q.setFromEuler(_e.set(r[0], r[1], r[2]));
  _m4.compose(_p.set(p[0], p[1], p[2]), _q, _s.set(s[0], s[1], s[2]));
  return geo.applyMatrix4(_m4);
}
// Matriz de ubicación (también para instancias).
function mtx(px, py, pz, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(V3(px, py, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V3(sx, sy, sz));
}
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
// Caja por esquinas mínima y máxima.
const boxMM = (x0, y0, z0, x1, y1, z1) =>
  box(Math.max(1e-4, Math.abs(x1 - x0)), Math.max(1e-4, Math.abs(y1 - y0)), Math.max(1e-4, Math.abs(z1 - z0)), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
// Caja con aristas redondeadas (no indexada).
function rbox(w, h, d, r, x = 0, y = 0, z = 0, seg = 1) {
  const g = new RoundedBoxGeometry(w, h, d, seg, Math.max(1e-4, Math.min(r, w / 2, h / 2, d / 2)));
  return g.translate(x, y, z);
}
// Cilindro vertical entre y0 e y1.
function cylY(rTop, rBot, y0, y1, seg = 16, x = 0, z = 0, open = false) {
  return new THREE.CylinderGeometry(rTop, rBot, Math.max(1e-4, y1 - y0), seg, 1, open).translate(x, (y0 + y1) / 2, z);
}
// Torno: perfil [[r, y], ...] recorrido dejando el sólido a la izquierda (abajo → afuera → arriba → adentro).
function lathe(profile, seg = 16) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0), y)), seg);
  const n = g.attributes.normal; // LatheGeometry deja alguna fila sin normalizar
  for (let i = 0; i < n.count; i++) { const x = n.getX(i), y = n.getY(i), z = n.getZ(i), l = Math.hypot(x, y, z) || 1; n.setXYZ(i, x / l, y / l, z / l); }
  return g;
}
// Disco horizontal mirando a +Y (abanico).
function disc(r, seg = 12, y = 0) {
  const pos = [0, y, 0], nor = [0, 1, 0], uv = [0, 0], idx = [];
  for (let i = 0; i <= seg; i++) { const a = (i / seg) * TAU; pos.push(Math.cos(a) * r, y, -Math.sin(a) * r); nor.push(0, 1, 0); uv.push(Math.cos(a) * r, Math.sin(a) * r); }
  for (let i = 1; i <= seg; i++) idx.push(0, i, i + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
const vec = (a) => (a.isVector3 ? a : V3(a[0], a[1], a[2]));
// Cilindro (o tronco de cono) entre dos puntos.
function cylBetween(a, b, r0, r1 = r0, radial = 8) {
  const A = vec(a), Bv = vec(b), d = new THREE.Vector3().subVectors(Bv, A);
  const len = Math.max(d.length(), 1e-4);
  const g = new THREE.CylinderGeometry(r1, r0, len, radial, 1, false).translate(0, len / 2, 0);
  _q.setFromUnitVectors(UP, d.normalize());
  return g.applyMatrix4(_m4.compose(A, _q, _s.set(1, 1, 1)));
}
// Barra prismática entre dos puntos, sección w × t; 'side' orienta el ancho.
function barBetween(a, b, w, t, side = UP) {
  const A = vec(a), Bv = vec(b), dir = new THREE.Vector3().subVectors(Bv, A);
  const len = Math.max(dir.length(), 1e-4); dir.normalize();
  let sx = new THREE.Vector3().crossVectors(side, dir);
  if (sx.lengthSq() < 1e-8) sx = new THREE.Vector3().crossVectors(Math.abs(dir.x) < 0.9 ? V3(1, 0, 0) : V3(0, 0, 1), dir);
  sx.normalize();
  const sz = new THREE.Vector3().crossVectors(sx, dir).normalize();
  const g = new THREE.BoxGeometry(w, len, t).translate(0, len / 2, 0);
  return g.applyMatrix4(new THREE.Matrix4().makeBasis(sx, dir, sz).setPosition(A));
}
// Puntos de una Catmull–Rom centrípeta que pasa por los puntos de control ('seg' tramos por segmento).
function crPts(ctrl, seg = 8) {
  const P = ctrl.map(vec);
  if (P.length < 3) return P.map((p) => p.clone());
  const n = P.length, ext = [P[0].clone().multiplyScalar(2).sub(P[1]), ...P, P[n - 1].clone().multiplyScalar(2).sub(P[n - 2])];
  const out = [];
  const knot = (t, a, b) => t + Math.max(1e-4, Math.sqrt(a.distanceTo(b)));
  for (let i = 1; i < ext.length - 2; i++) {
    const p0 = ext[i - 1], p1 = ext[i], p2 = ext[i + 1], p3 = ext[i + 2];
    const t0 = 0, t1 = knot(t0, p0, p1), t2 = knot(t1, p1, p2), t3 = knot(t2, p2, p3);
    const L = (pa, pb, ta, tb, t) => pa.clone().multiplyScalar((tb - t) / (tb - ta)).addScaledVector(pb, (t - ta) / (tb - ta));
    for (let s = 0; s < seg; s++) {
      const t = lerp(t1, t2, s / seg);
      const A1 = L(p0, p1, t0, t1, t), A2 = L(p1, p2, t1, t2, t), A3 = L(p2, p3, t2, t3, t);
      const B1 = L(A1, A2, t0, t2, t), B2 = L(A2, A3, t1, t3, t);
      out.push(L(B1, B2, t1, t2, t));
    }
  }
  out.push(P[n - 1].clone());
  return out;
}
// Tubo de radio constante a lo largo de una polilínea (marcos por transporte paralelo), con tapas.
function tubePath(pts, rad, radial = 10, caps = true) {
  const n = pts.length, T = [], N = [], S = [0];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const t = new THREE.Vector3().subVectors(b, a);
    if (t.lengthSq() < 1e-12) t.copy(i > 0 ? T[i - 1] : UP); else t.normalize();
    T.push(t);
    if (i > 0) S.push(S[i - 1] + pts[i].distanceTo(pts[i - 1]));
  }
  const ref = Math.abs(T[0].y) < 0.95 ? V3(0, 1, 0) : V3(1, 0, 0);
  N.push(new THREE.Vector3().crossVectors(T[0], ref).normalize());
  const ax = new THREE.Vector3();
  for (let i = 1; i < n; i++) {
    const nn = N[i - 1].clone();
    ax.crossVectors(T[i - 1], T[i]);
    const sl = ax.length();
    if (sl > 1e-9) nn.applyAxisAngle(ax.divideScalar(sl), Math.acos(clamp(T[i - 1].dot(T[i]), -1, 1)));
    nn.addScaledVector(T[i], -nn.dot(T[i])).normalize();
    N.push(nn);
  }
  const pos = [], nor = [], uv = [], idx = [], ring = radial + 1, circ = TAU * rad;
  for (let i = 0; i < n; i++) {
    const B = new THREE.Vector3().crossVectors(T[i], N[i]);
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * TAU, c = Math.cos(th), s = Math.sin(th);
      const dx = N[i].x * c + B.x * s, dy = N[i].y * c + B.y * s, dz = N[i].z * c + B.z * s;
      pos.push(pts[i].x + dx * rad, pts[i].y + dy * rad, pts[i].z + dz * rad);
      nor.push(dx, dy, dz);
      uv.push((j / radial) * circ, S[i]);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < radial; j++) {
    const a = i * ring + j, b = (i + 1) * ring + j, c = (i + 1) * ring + j + 1, d = i * ring + j + 1;
    idx.push(a, d, b, b, d, c);
  }
  const cap = (i, sign) => {
    const base = pos.length / 3, tx = T[i].x * sign, ty = T[i].y * sign, tz = T[i].z * sign;
    pos.push(pts[i].x, pts[i].y, pts[i].z); nor.push(tx, ty, tz); uv.push(0, 0);
    for (let j = 0; j <= radial; j++) { const k = (i * ring + j) * 3; pos.push(pos[k], pos[k + 1], pos[k + 2]); nor.push(tx, ty, tz); uv.push(0, 0); }
    for (let j = 0; j < radial; j++) { if (sign > 0) idx.push(base, base + 1 + j, base + 2 + j); else idx.push(base, base + 2 + j, base + 1 + j); }
  };
  if (caps) { cap(n - 1, 1); cap(0, -1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
// Ruido suave determinístico (suma de ondas) en [-1, 1] aprox.
function noise3(seed) {
  const r = rng(seed), W = [];
  for (let i = 0; i < 8; i++) {
    const d = V3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize();
    W.push([d.x, d.y, d.z, 1.4 * Math.pow(1.9, i % 4) * (0.8 + 0.4 * r()), r() * TAU, 1 / (1 + (i % 4))]);
  }
  let norm = 0; for (const w of W) norm += w[5];
  norm *= 0.55;
  return (x, y, z) => { let s = 0; for (const w of W) s += w[5] * Math.sin(w[3] * (w[0] * x + w[1] * y + w[2] * z) + w[4]); return clamp(s / norm, -1, 1); };
}
// Color de vértice constante (para fusionar piezas de distinto tono en una sola malla).
function tint(geo, color) {
  const c = color && color.isColor ? color : new THREE.Color(color);
  const n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
// Fusiona conservando position/normal/uv (+color). Si todas están indexadas mantiene el índice.
function mergeKeep(geos, withColor = false) {
  const keep = withColor ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal', 'uv'];
  const allIdx = geos.every((g) => g.index !== null);
  const list = geos.map((g0) => {
    const g = allIdx || !g0.index ? g0 : g0.toNonIndexed();
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (withColor && !g.attributes.color) tint(g, WHITE);
    for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k);
    g.morphAttributes = {};
    return g;
  });
  const out = list.length === 1 ? list[0] : mergeGeometries(list, false);
  if (!out) throw new Error('props_pool: mergeGeometries falló');
  return out;
}
/**
 * Batcher por material que conserva colores de vértice (tono por tabla/pieza en materiales con
 * vertexColors). add(geo, material, color, keepUV): sin keepUV recalcula UV en metros (worldUV).
 */
class Bin {
  constructor() { this.map = new Map(); }
  add(geo, material, color = null, keepUV = false) {
    if (!material) throw new Error('props_pool: material indefinido');
    if (!geo.attributes.normal) geo.computeVertexNormals();
    if (!keepUV || !geo.attributes.uv) worldUV(geo);
    if (material.vertexColors && (color || !geo.attributes.color)) tint(geo, color || WHITE);
    let list = this.map.get(material);
    if (!list) { list = []; this.map.set(material, list); }
    list.push(geo);
    return geo;
  }
  build(parent, name, { cast = true, receive = true } = {}) {
    const out = [];
    for (const [m, geos] of this.map) {
      const me = mesh(mergeKeep(geos, !!m.vertexColors), m, { cast: cast && !m.transparent, receive, name: `${name}:${m.name || 'mat'}` });
      parent.add(me); out.push(me);
    }
    this.map.clear();
    return out;
  }
}
/**
 * Constructor de mallas a mano (triángulos sueltos con normal, UV y color por vértice).
 * Cada triángulo se orienta solo según la normal de referencia (no importa el sentido en que se pasen).
 */
class GB {
  constructor() { this.P = []; this.N = []; this.T = []; this.C = []; }
  _v(p, n, t, c) { this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.T.push(t[0], t[1]); this.C.push(c.r, c.g, c.b); }
  tri(a, b, c, na, nb, nc, ta, tb, tc, col, nr = null) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const r = nr || [na[0] + nb[0] + nc[0], na[1] + nb[1] + nc[1], na[2] + nb[2] + nc[2]];
    this._v(a, na, ta, col);
    if (fx * r[0] + fy * r[1] + fz * r[2] < 0) { this._v(c, nc, tc, col); this._v(b, nb, tb, col); }
    else { this._v(b, nb, tb, col); this._v(c, nc, tc, col); }
  }
  // Cuadrilátero convexo a-b-c-d (en orden de recorrido); n y t: normales y UV por vértice.
  quad(p, n, t, col) {
    const nr = [n[0][0] + n[1][0] + n[2][0] + n[3][0], n[0][1] + n[1][1] + n[2][1] + n[3][1], n[0][2] + n[1][2] + n[2][2] + n[3][2]];
    this.tri(p[0], p[1], p[2], n[0], n[1], n[2], t[0], t[1], t[2], col, nr);
    this.tri(p[0], p[2], p[3], n[0], n[2], n[3], t[0], t[2], t[3], col, nr);
  }
  get empty() { return this.P.length === 0; }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.T, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    return g;
  }
}
// InstancedMesh con matrices (y colores opcionales). Devuelve null si no hay instancias.
function instanced(geo, material, mats, cols = null, { cast = true, receive = true, name = '' } = {}) {
  const n = mats.length;
  if (!n) return null;
  const im = new THREE.InstancedMesh(geo, material, n);
  for (let i = 0; i < n; i++) im.setMatrixAt(i, mats[i]);
  if (cols) for (let i = 0; i < n; i++) im.setColorAt(i, cols[i]);
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.castShadow = cast; im.receiveShadow = receive; im.name = name;
  im.computeBoundingSphere();
  return im;
}
/**
 * Pieza de madera con la veta (U de la textura) a lo largo de su eje mayor: se arma sobre X,
 * se le asignan UV en metros y recién después se orienta.
 *  'x': (largo, alto, ancho) → X = largo, Y = alto, Z = ancho
 *  'z': (largo, alto, ancho) → Z = largo, Y = alto, X = ancho
 *  'y': (largo, a, b)        → Y = largo, X = a, Z = b
 */
function woodPiece(len, a, b, axis = 'x', rad = 0.004, off = null) {
  const g = rad > 0 ? rbox(len, a, b, rad, 0, 0, 0, 1) : new THREE.BoxGeometry(len, a, b); // rad = 0: pieza oculta, sin bisel (12 triángulos)
  worldUV(g, 1, off || { u: 0, v: 0 });
  if (axis === 'z') g.rotateY(PI / 2);
  else if (axis === 'y') g.rotateZ(PI / 2);
  return g;
}
// Almohadón decorativo "inflado": frente y dorso que se unen en la costura; esquinas pellizcadas.
// Cara en el plano XY mirando a +Z, espesor T a lo largo de Z.
function pillowGeo(W, H, T, n = 8) {
  const pos = [], idx = [];
  const grid = (sgn) => {
    const base = pos.length / 3;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const u = (i / n) * 2 - 1, v = (j / n) * 2 - 1;
      const puff = Math.sqrt(Math.max(0, (1 - u ** 4) * (1 - v ** 4)));
      pos.push(u * (W / 2) * (1 - 0.08 * v * v), v * (H / 2) * (1 - 0.08 * u * u), sgn * (T / 2) * puff);
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = base + j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
      if (sgn > 0) idx.push(a, b, d, a, d, c); else idx.push(a, d, b, a, c, d);
    }
  };
  grid(1); grid(-1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ caché de props
// Props deterministas idénticos comparten geometrías y materiales: se arma una plantilla y se
// devuelven clones (userData se clona aparte: los Vector3 como Vector3 y las funciones por referencia).
const _tpl = new WeakMap();
function cached(M, key, build) {
  const k0 = M && typeof M === 'object' ? M : _noM;
  let map = _tpl.get(k0);
  if (!map) { map = new Map(); _tpl.set(k0, map); }
  let t = map.get(key);
  if (!t) { t = build(); map.set(key, t); }
  const ud = t.userData; t.userData = {};
  const g = t.clone(true);
  t.userData = ud;
  g.userData = cloneUD(ud);
  return g;
}
function cloneUD(v) {
  if (v === null || typeof v !== 'object') return v;
  if (v.isVector3 || v.isVector2 || v.isColor || v.isQuaternion || v.isEuler) return v.clone();
  if (Array.isArray(v)) return v.map(cloneUD);
  const o = {};
  for (const k of Object.keys(v)) o[k] = cloneUD(v[k]);
  return o;
}
const keyOf = (name, o) => name + '|' + JSON.stringify(o);
// Referencias no serializables en userData (Object3D): no enumerables, así clone()/toJSON() no fallan.
function hidden(obj, key, value) {
  Object.defineProperty(obj, key, { value, enumerable: false, writable: true, configurable: true });
  return value;
}

// =====================================================================
// TEXTURAS PROCEDURALES
// =====================================================================

/**
 * Venecitas de vidrio 20×20 mm con junta de 3 mm (pastina gris claro), mezcla de turquesas.
 * 20 × 20 piezas = 0,46 m. Cada pieza con leve inclinación (destellos distintos), canto redondeado
 * y borde un poco más claro (el vidrio deja ver la pastina). Roughness: vidrio 0,07 / junta 0,88.
 */
function genMosaic(S) {
  const w = S, h = S, N = w * h, NT = 20, MOD = 23, TILE = 20, J = 3, SIZE = NT * MOD, mm = SIZE / w;
  const PAL = [[58, 176, 196], [40, 154, 184], [86, 194, 206], [30, 138, 170], [114, 206, 214], [50, 166, 192], [22, 120, 156], [150, 220, 224]];
  const WG = [0.22, 0.2, 0.15, 0.12, 0.1, 0.1, 0.06, 0.05];
  const nt = NT * NT, pk = new Uint8Array(nt), br = new Float32Array(nt), tx = new Float32Array(nt), ty = new Float32Array(nt);
  for (let i = 0; i < nt; i++) {
    let q = hash2(i, 3, 71), k = 0;
    while (k < WG.length - 1 && q > WG[k]) { q -= WG[k]; k++; }
    pk[i] = k; br[i] = 0.92 + 0.16 * hash2(i, 5, 72);
    tx[i] = (hash2(i, 7, 73) - 0.5) * 0.016; ty[i] = (hash2(i, 9, 74) - 0.5) * 0.016;
  }
  const F = fbm(w, h, 4, 4, 4, 91), G = fbm(w, h, 32, 32, 2, 92);
  const col = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
  for (let y = 0; y < h; y++) {
    const Y = (y + 0.5) * mm, cy = Math.floor(Y / MOD), ly = Y - cy * MOD - J / 2;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, X = (x + 0.5) * mm, cx = Math.floor(X / MOD), lx = X - cx * MOD - J / 2;
      const id = (cy % NT) * NT + (cx % NT), e = Math.min(lx, TILE - lx, ly, TILE - ly); // mm al borde (< 0: junta)
      const cover = clamp(e / mm + 0.5, 0, 1), p = PAL[pk[id]], f = F[i], gg = G[i];
      const lit = br[id] * (1 + (gg - 0.5) * 0.07) * (1.07 - 0.07 * sstep(0, 2.5, e));
      const gr = 0.84 + (f - 0.5) * 0.1;
      col[i * 4] = lerp(214 * gr, p[0] * lit, cover);
      col[i * 4 + 1] = lerp(216 * gr, p[1] * lit, cover);
      col[i * 4 + 2] = lerp(206 * gr, p[2] * lit, cover);
      col[i * 4 + 3] = 255;
      const top = (lx - TILE / 2) * tx[id] + (ly - TILE / 2) * ty[id] - 0.7 * (1 - sstep(0, 1.1, e));
      H[i] = lerp(-1.3 + (f - 0.5) * 0.25, top, cover);
      R[i] = lerp(0.88, 0.07 + (gg - 0.5) * 0.05, cover);
    }
  }
  const o = { mu: SIZE / 1000 };
  return {
    map: bufTex(w, h, col, { ...o, name: 'venecitas:map' }),
    normalMap: bufTex(w, h, heightToNormal(H, w, h, mm, mm), { ...o, srgb: false, name: 'venecitas:normal' }),
    roughnessMap: grayTex(w, h, R, { ...o, name: 'venecitas:rough' }),
  };
}

/**
 * Normal del agua: suma de ondas con vectores de onda enteros (tileable) que van con el viento
 * (+U ± 70°), de 9 cm a 80 cm de longitud, pendiente 0,035–0,065 cada una, + rizos finos. 2,4 m.
 */
function genWaterNormal(S) {
  const w = S, h = S, L = 2400, mm = L / w, r = rng(5150);
  const H = new Float32Array(w * h);
  const su = new Float32Array(w), cu = new Float32Array(w), sv = new Float32Array(h), cv = new Float32Array(h);
  for (let k = 0; k < 30; k++) {
    let kx = 0, ky = 0;
    while (kx === 0 && ky === 0) {
      const ang = 0.35 + (r() - 0.5) * 3.4, mag = 3 + Math.pow(r(), 1.5) * 24; // casi isótropo, leve viento a +U
      kx = Math.round(Math.cos(ang) * mag); ky = Math.round(Math.sin(ang) * mag);
    }
    const lam = L / Math.hypot(kx, ky), amp = ((0.035 + 0.03 * r()) * lam) / TAU, ph = r() * TAU;
    for (let x = 0; x < w; x++) { const a = (TAU * kx * x) / w + ph; su[x] = Math.sin(a); cu[x] = Math.cos(a); }
    for (let y = 0; y < h; y++) { const a = (TAU * ky * y) / h; sv[y] = Math.sin(a); cv[y] = Math.cos(a); }
    // sin(A + B) separable: una multiplicación por píxel y por onda
    for (let y = 0; y < h; y++) { const row = y * w, s = sv[y], c = cv[y]; for (let x = 0; x < w; x++) H[row + x] += amp * (su[x] * c + cu[x] * s); }
  }
  const F = fbm(w, h, 24, 24, 3, 515);
  for (let i = 0; i < w * h; i++) H[i] += (F[i] - 0.5) * 0.6;
  return bufTex(w, h, heightToNormal(H, w, h, mm, mm), { srgb: false, mu: L / 1000, name: 'agua:normal' });
}

/**
 * Cáusticas: red de líneas brillantes (bordes de Voronoi deformados con ruido) en gris, 1,1 m.
 * En el shader del fondo se combinan dos muestras deformadas por el normal map del agua.
 */
function genCaustics(S) {
  const w = S, n = 8, cell = w / n, r = rng(6161);
  const px = new Float32Array(n * n), py = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { px[j * n + i] = i + 0.12 + 0.76 * r(); py[j * n + i] = j + 0.12 + 0.76 * r(); }
  const WX = fbm(w, w, 3, 3, 3, 616), WY = fbm(w, w, 3, 3, 3, 617), FI = fbm(w, w, 2, 2, 3, 618);
  const out = new Uint8ClampedArray(w * w * 4);
  const wrap = (v) => ((v % n) + n) % n;
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const qx = (x + 0.5) / cell + (WX[i] - 0.5) * 0.7, qy = (y + 0.5) / cell + (WY[i] - 0.5) * 0.7;
    const ci = Math.floor(qx), cj = Math.floor(qy);
    let d1 = 9, d2 = 9;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = ci + di, jj = cj + dj, wi = wrap(ii), wj = wrap(jj), k = wj * n + wi;
      const dx = qx - (px[k] + ii - wi), dy = qy - (py[k] + jj - wj), dd = dx * dx + dy * dy;
      if (dd < d1) { d2 = d1; d1 = dd; } else if (dd < d2) d2 = dd;
    }
    const e = Math.sqrt(d2) - Math.sqrt(d1);
    const v = clamp(Math.exp(-e / 0.075) * (0.7 + 0.6 * FI[i]), 0, 1);
    const b = 255 * (0.06 + 0.94 * v);
    out[i * 4] = b; out[i * 4 + 1] = b; out[i * 4 + 2] = b; out[i * 4 + 3] = 255;
  }
  return bufTex(w, w, out, { srgb: false, mu: 1.1, name: 'causticas' });
}

/**
 * Piedra atérmica símil travertino: crema con manchas suaves, bandas de sedimento a lo largo de U,
 * grano de arena y poros alargados. Roughness alta (no calienta ni resbala). 0,8 m.
 */
function genStone(S) {
  const w = S, h = S, N = w * h, L = 800, mm = L / w, r = rng(7272);
  const F1 = fbm(w, h, 3, 3, 5, 721), F2 = fbm(w, h, 1, 10, 4, 722), G = fbm(w, h, 64, 64, 2, 723);
  const D = new Float32Array(N);
  for (let k = 0; k < 1400; k++) {
    const cxp = r() * w, cyp = r() * h, ax = (0.6 + Math.pow(r(), 2.2) * 5.5) / mm, ay = ax * (0.15 + 0.3 * r()), dep = 0.2 + 0.4 * r();
    for (let yy = Math.floor(cyp - ay - 1); yy <= Math.ceil(cyp + ay + 1); yy++) {
      for (let xx = Math.floor(cxp - ax - 1); xx <= Math.ceil(cxp + ax + 1); xx++) {
        const qx = (xx + 0.5 - cxp) / ax, qy = (yy + 0.5 - cyp) / ay, q = qx * qx + qy * qy;
        if (q >= 1) continue;
        const i = (((yy % h) + h) % h) * w + (((xx % w) + w) % w), v = dep * (1 - q);
        if (v > D[i]) D[i] = v;
      }
    }
  }
  const col = new Uint8ClampedArray(N * 4), Hh = new Float32Array(N), R = new Float32Array(N);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, band = F2[i] - 0.5, mott = F1[i] - 0.5, gr = G[i] - 0.5, wn = hash2(x, y, 99);
    const pore = clamp(D[i] / 0.5, 0, 1), speck = wn > 0.985 ? 0.86 : wn < 0.01 ? 1.06 : 1;
    const k = (1 + mott * 0.1 + band * 0.07 + gr * 0.05) * speck;
    col[i * 4] = 226 * k * (1 + band * 0.03) * (1 - pore * 0.15);
    col[i * 4 + 1] = 216 * k * (1 - pore * 0.17);
    col[i * 4 + 2] = 196 * k * (1 - band * 0.04) * (1 - pore * 0.2);
    col[i * 4 + 3] = 255;
    Hh[i] = mott * 0.35 + gr * 0.08 - D[i];
    R[i] = 0.78 + gr * 0.08 + pore * 0.12;
  }
  const o = { mu: L / 1000 };
  return {
    map: bufTex(w, h, col, { ...o, name: 'atermico:map' }),
    normalMap: bufTex(w, h, heightToNormal(Hh, w, h, mm, mm), { ...o, srgb: false, name: 'atermico:normal' }),
    roughnessMap: grayTex(w, h, R, { ...o, name: 'atermico:rough' }),
  };
}

/**
 * Maderas duras con la veta a lo largo de U (cantidad entera de anillos: tileable en ambos sentidos).
 *  lapacho: castaño rojizo-oliva de grano muy fino (deck) · teca: miel dorada con vetas oscuras (muebles).
 */
const WOODS = {
  lapacho: { w: 2048, h: 512, mu: 3.2, mv: 0.8, early: [150, 86, 54], late: [104, 54, 34], ring: 3.2, rough: 0.52, seed: 33, streak: 0.15 },
  teca: { w: 1024, h: 256, mu: 1.6, mv: 0.4, early: [178, 124, 74], late: [138, 88, 48], ring: 4.5, rough: 0.58, seed: 44, streak: 0.55 },
};
function genWood(kind, half) {
  const P = WOODS[kind] || WOODS.lapacho;
  const w = half ? P.w >> 1 : P.w, h = half ? P.h >> 1 : P.h, N = w * h;
  const mmU = (P.mu * 1000) / w, mmV = (P.mv * 1000) / h, nR = Math.round((P.mv * 1000) / P.ring);
  const FA = fbm(w, h, 2, 24, 4, P.seed), FL = fbm(w, h, 2, 3, 4, P.seed + 1), FR = fbm(w, h, 1, 6, 3, P.seed + 2);
  const FP = fbm(w, h, Math.min(w >> 1, 256), Math.min(h >> 1, 128), 1, P.seed + 3), FS = fbm(w, h, 1, 32, 3, P.seed + 4);
  const col = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
  for (let y = 0; y < h; y++) {
    const yv = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const late = ring(yv * nR + ((FA[i] - 0.5) * 5 + (FL[i] - 0.5) * 22) / P.ring);
      const rib = (FR[i] - 0.5) * 0.16;                    // jaspeado por fibra entrelazada
      const pore = sstep(0.62, 0.8, FP[i]) * 0.5;          // poros (rayitas a lo largo de la veta)
      const streak = P.streak * sstep(0.74, 0.86, FS[i]);  // vetas minerales oscuras
      const t = (1 + rib) * (1 - pore * 0.22) * (1 - streak * 0.35), m = late * 0.85;
      col[i * 4] = lerp(P.early[0], P.late[0], m) * t;
      col[i * 4 + 1] = lerp(P.early[1], P.late[1], m) * t;
      col[i * 4 + 2] = lerp(P.early[2], P.late[2], m) * t;
      col[i * 4 + 3] = 255;
      H[i] = late * 0.05 + (FA[i] - 0.5) * 0.05 - pore * 0.05;
      R[i] = P.rough + late * 0.03 + pore * 0.06 - rib * 0.05;
    }
  }
  const o = { mu: P.mu, mv: P.mv };
  return {
    map: bufTex(w, h, col, { ...o, name: kind + ':map' }),
    normalMap: bufTex(w, h, heightToNormal(H, w, h, mmU, mmV), { ...o, srgb: false, name: kind + ':normal' }),
    roughnessMap: grayTex(w, h, R, { ...o, name: kind + ':rough' }),
  };
}

/** Tela de exterior (acrílico teñido): tafetán de hilos de 1 mm, en gris (el color va por vértice). 64 mm. */
function genFabric() {
  const w = 256, h = 256, L = 64, mm = L / w, N = w * h;
  const F = fbm(w, h, 16, 16, 3, 881), GX = fbm(w, h, 64, 4, 2, 882), GY = fbm(w, h, 4, 64, 2, 883);
  const col = new Uint8ClampedArray(N * 4), H = new Float32Array(N);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, X = (x + 0.5) * mm, Y = (y + 0.5) * mm;
    const ci = Math.floor(X), cj = Math.floor(Y), fx = X - ci, fy = Y - cj;
    const warp = Math.sin(PI * fx), weft = Math.sin(PI * fy);
    const over = ((ci + cj) & 1) === 0;
    const top = over ? warp * (0.78 + 0.22 * Math.cos(TAU * (fy - 0.5))) : weft * (0.78 + 0.22 * Math.cos(TAU * (fx - 0.5)));
    const hh = Math.max(top, 0.5 * (over ? weft : warp));
    H[i] = 0.12 * hh + (F[i] - 0.5) * 0.03;
    const v = 255 * (0.86 + 0.1 * hh) * (1 + (GX[i] - 0.5) * 0.05 + (GY[i] - 0.5) * 0.05);
    col[i * 4] = v; col[i * 4 + 1] = v; col[i * 4 + 2] = v; col[i * 4 + 3] = 255;
  }
  const o = { mu: L / 1000 };
  return { map: bufTex(w, h, col, { ...o, name: 'tela:map' }), normalMap: bufTex(w, h, heightToNormal(H, w, h, mm, mm), { ...o, srgb: false, name: 'tela:normal' }) };
}

/** Alfombra de exterior 3,0 × 2,5 m (dibujo completo, no repite): arena con guarda carbón y ribete. */
function genRug() {
  const w = 1024, h = 1024, LX = 3000, LZ = 2500, N = w * h;
  const F = fbm(w, h, 6, 6, 4, 991), G = fbm(w, h, 128, 128, 1, 992);
  const col = new Uint8ClampedArray(N * 4);
  for (let y = 0; y < h; y++) {
    const V = ((y + 0.5) / h) * LZ;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, U = ((x + 0.5) / w) * LX, e = Math.min(U, LX - U, V, LZ - V);
      const band = sstep(66, 72, e) * (1 - sstep(186, 192, e)), line = sstep(226, 231, e) * (1 - sstep(242, 247, e));
      const bind = 1 - sstep(13, 18, e), k = 1 + (F[i] - 0.5) * 0.07 + (G[i] - 0.5) * 0.06;
      const dk = Math.max(band, line);
      col[i * 4] = lerp(lerp(201, 70, dk), 54, bind) * k;
      col[i * 4 + 1] = lerp(lerp(189, 68, dk), 52, bind) * k;
      col[i * 4 + 2] = lerp(lerp(166, 63, dk), 49, bind) * k;
      col[i * 4 + 3] = 255;
    }
  }
  return bufTex(w, h, col, { mu: LX / 1000, mv: LZ / 1000, name: 'alfombra:map' });
}

/** Laja (piedra partida tipo San Luis): gris-beige con manchas de óxido y escalones de lajeado. 0,7 m. */
function genFlagstone(S) {
  const w = S, h = S, N = w * h, L = 700, mm = L / w;
  const F = fbm(w, h, 4, 4, 5, 1201), FB = fbm(w, h, 2, 2, 4, 1202), G = fbm(w, h, 48, 48, 2, 1203), ST = fbm(w, h, 3, 3, 4, 1204);
  const col = new Uint8ClampedArray(N * 4), H = new Float32Array(N), R = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const f5 = F[i] * 5, q = Math.floor(f5), edge = sstep(0.82, 0.98, f5 - q);
    const rust = sstep(0.62, 0.85, ST[i]) * 0.32, k = (0.88 + 0.24 * FB[i]) * (1 + (G[i] - 0.5) * 0.12) * (1 + edge * 0.08);
    col[i * 4] = lerp(150, 166, rust) * k;
    col[i * 4 + 1] = lerp(146, 138, rust) * k;
    col[i * 4 + 2] = lerp(136, 106, rust) * k;
    col[i * 4 + 3] = 255;
    H[i] = q * 0.9 + (f5 - q) * 0.25 + (G[i] - 0.5) * 0.15;
    R[i] = 0.8 + (G[i] - 0.5) * 0.08 - edge * 0.05;
  }
  const o = { mu: L / 1000 };
  return {
    map: bufTex(w, h, col, { ...o, name: 'laja:map' }),
    normalMap: bufTex(w, h, heightToNormal(H, w, h, mm, mm), { ...o, srgb: false, name: 'laja:normal' }),
    roughnessMap: grayTex(w, h, R, { ...o, name: 'laja:rough' }),
  };
}

/** Granito gris mara (base de la sombrilla): gris medio con granos negros y blancos, apomazado. 0,3 m. */
function genGranite() {
  const w = 256, h = 256, N = w * h, mm = 300 / w;
  const F = fbm(w, h, 4, 4, 3, 1301), B = fbm(w, h, 40, 40, 1, 1302), Wt = fbm(w, h, 48, 48, 1, 1303);
  const col = new Uint8ClampedArray(N * 4), H = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const blk = sstep(0.68, 0.74, B[i]), wht = sstep(0.74, 0.8, Wt[i]);
    const v = lerp(lerp(124 + (F[i] - 0.5) * 18, 34, blk), 212, wht * (1 - blk));
    col[i * 4] = v; col[i * 4 + 1] = v * 0.995; col[i * 4 + 2] = v * 0.985; col[i * 4 + 3] = 255;
    H[i] = (wht - blk) * 0.02;
  }
  const o = { mu: 0.3 };
  return { map: bufTex(w, h, col, { ...o, name: 'granito:map' }), normalMap: bufTex(w, h, heightToNormal(H, w, h, mm, mm), { ...o, srgb: false, name: 'granito:normal' }) };
}

// Dibuja a la vez en un lienzo de color (fondo oscuro: los mipmaps no ensucian los bordes) y en uno
// de alfa (blanco = opaco). draw(ctx, esAlfa) se llama para cada lienzo con el mismo azar.
function dualCanvas(w, h, bg, draw) {
  const cc = canvasOf(w, h), ca = canvasOf(w, h), xc = cc.getContext('2d'), xa = ca.getContext('2d');
  xc.fillStyle = bg; xc.fillRect(0, 0, w, h);
  xa.fillStyle = '#000'; xa.fillRect(0, 0, w, h);
  draw(xc, false); draw(xa, true);
  return { map: texOfCanvas(cc, { repeat: false }), alphaMap: texOfCanvas(ca, { srgb: false, repeat: false }) };
}
/** Tarjeta de hojas de ligustro (ramita con ~22 hojas ovaladas) para el cerco vivo. */
function genLeafCard() {
  return dualCanvas(256, 256, '#20361a', (ctx, alpha) => {
    const r = rng(4242);
    ctx.lineCap = 'round';
    ctx.strokeStyle = alpha ? '#fff' : '#4a3d2a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(128, 252); ctx.quadraticCurveTo(116, 140, 132, 20); ctx.stroke();
    for (let k = 0; k < 22; k++) {
      const t = 0.08 + 0.88 * (k / 21), py = 250 - t * 228, px = 128 + Math.sin(t * 3) * 6;
      const side = k % 2 ? 1 : -1, ang = -PI / 2 + side * (0.6 + r() * 0.7) + (r() - 0.5) * 0.3;
      const len = 34 + r() * 26, wid = 11 + r() * 6, hue = 94 + r() * 16, lig = 20 + r() * 13;
      ctx.save();
      ctx.translate(px + Math.cos(ang) * len * 0.55, py + Math.sin(ang) * len * 0.55); ctx.rotate(ang);
      ctx.beginPath(); ctx.ellipse(0, 0, len / 2, wid / 2, 0, 0, TAU);
      if (alpha) ctx.fillStyle = '#fff';
      else {
        const gr = ctx.createLinearGradient(0, -wid / 2, 0, wid / 2);
        gr.addColorStop(0, `hsl(${hue.toFixed(0)},44%,${(lig + 9).toFixed(0)}%)`);
        gr.addColorStop(1, `hsl(${(hue + 5).toFixed(0)},52%,${(lig - 5).toFixed(0)}%)`);
        ctx.fillStyle = gr;
      }
      ctx.fill();
      if (!alpha) { ctx.strokeStyle = 'rgba(160,190,120,0.45)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-len / 2 + 2, 0); ctx.lineTo(len / 2 - 3, 0); ctx.stroke(); }
      ctx.restore();
    }
  });
}
/**
 * Tela de hamaca paraguaya: rayas a lo largo (U) con los colores pedidos y franjas crudas finas,
 * trama gruesa de algodón (hilos de 2 mm) y bordes con guarda. Representa la hamaca entera (2,3 × 1,5 m).
 */
function genHammockCloth(colors) {
  const w = 1024, h = 512, LU = 2300, LV = 1500, N = w * h;
  const cols = colors.map((c) => safeColor(c, '#c0392b')).map((c) => {
    const s = c.clone(); // a sRGB 0..255 para el canvas
    const f = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
    return [f(s.r), f(s.g), f(s.b)];
  });
  const cream = [226, 214, 188], F = fbm(w, h, 8, 8, 3, 1401);
  // franjas a lo ancho (V): bandas de color de ~9 cm separadas por filetes crudos de 1,2 cm
  const bands = []; let v = 0, k = 0;
  while (v < LV) { const bw = 70 + 40 * hash2(k, 1, 1402); bands.push([v, v + bw, cols[k % cols.length]]); v += bw + 12; k++; }
  const col = new Uint8ClampedArray(N * 4), H = new Float32Array(N), mmU = LU / w, mmV = LV / h;
  for (let y = 0; y < h; y++) {
    const V = (y + 0.5) * mmV;
    let c = cream;
    for (const b of bands) if (V >= b[0] && V < b[1]) { c = b[2]; break; }
    const edge = Math.min(V, LV - V) < 40 ? 0.82 : 1; // guarda más tupida en los bordes
    for (let x = 0; x < w; x++) {
      const i = y * w + x, U = (x + 0.5) * mmU;
      const tu = Math.sin(PI * fract(U / 2)), tv = Math.sin(PI * fract(V / 2)), over = ((Math.floor(U / 2) + Math.floor(V / 2)) & 1) === 0;
      const hh = over ? tu : tv, k2 = (0.8 + 0.2 * hh) * (1 + (F[i] - 0.5) * 0.08) * edge;
      col[i * 4] = c[0] * k2; col[i * 4 + 1] = c[1] * k2; col[i * 4 + 2] = c[2] * k2; col[i * 4 + 3] = 255;
      H[i] = 0.35 * hh;
    }
  }
  return {
    map: bufTex(w, h, col, { mu: LU / 1000, mv: LV / 1000, repeat: false, name: 'hamaca:map' }),
    normalMap: bufTex(w, h, heightToNormal(H, w, h, mmU, mmV), { mu: LU / 1000, mv: LV / 1000, srgb: false, repeat: false, name: 'hamaca:normal' }),
  };
}
/** Flecos de macramé: hilos colgantes con nudos (alfa). Tira de 0,5 m × 0,22 m, repite a lo largo (U). */
function genFringe() {
  return dualCanvas(256, 128, '#cfc2a4', (ctx, alpha) => {
    const r = rng(1501);
    ctx.lineCap = 'round';
    ctx.fillStyle = alpha ? '#fff' : '#e2d6ba';
    ctx.fillRect(0, 0, 256, 14); // galón de donde nacen los flecos
    for (let k = 0; k < 32; k++) {
      const x = k * 8 + 4 + (r() - 0.5) * 2, len = 92 + r() * 30, sway = (r() - 0.5) * 6;
      ctx.strokeStyle = alpha ? '#fff' : `rgb(${200 + (r() * 30) | 0},${188 + (r() * 26) | 0},${158 + (r() * 24) | 0})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(x, 12); ctx.quadraticCurveTo(x + sway, 12 + len / 2, x + sway * 0.6, 12 + len); ctx.stroke();
      if (k % 2 === 0) { ctx.beginPath(); ctx.ellipse(x + 4, 34 + r() * 6, 5, 4, 0, 0, TAU); ctx.fillStyle = alpha ? '#fff' : '#d8ccae'; ctx.fill(); }
    }
  });
}
/**
 * Lámina de agua que cae: hilos verticales brillantes (a lo largo de V) con huecos; el mismo dibujo
 * sirve de color y de alfa (canal G). 0,6 m de ancho × 1,2 m de caída; se desplaza en V para animar.
 */
function genWaterSheet() {
  const w = 256, h = 512, N = w * h;
  const A = fbm(w, h, 48, 2, 3, 1601), B = fbm(w, h, 24, 6, 3, 1602), C = fbm(w, h, 96, 3, 2, 1603);
  const col = new Uint8ClampedArray(N * 4);
  for (let i = 0; i < N; i++) {
    const streak = sstep(0.35, 0.8, A[i] * 0.6 + C[i] * 0.4), body = B[i];
    const v = 255 * clamp(0.42 + body * 0.22 + streak * 0.42, 0, 1);
    col[i * 4] = v; col[i * 4 + 1] = v; col[i * 4 + 2] = v; col[i * 4 + 3] = 255;
  }
  return bufTex(w, h, col, { mu: 0.6, mv: 1.2, srgb: false, name: 'cascada:lamina' });
}
/** Espuma al pie de la cascada: burbujas y manchas blancas sobre alfa (tileable). 0,5 m. */
function genFoam() {
  const w = 256, h = 256, N = w * h;
  const A = fbm(w, h, 8, 8, 4, 1701), B = fbm(w, h, 32, 32, 2, 1702);
  const col = new Uint8ClampedArray(N * 4);
  for (let i = 0; i < N; i++) {
    const v = clamp(sstep(0.42, 0.75, A[i]) * (0.6 + 0.6 * B[i]), 0, 1) * 255;
    col[i * 4] = v; col[i * 4 + 1] = v; col[i * 4 + 2] = v; col[i * 4 + 3] = 255;
  }
  return bufTex(w, h, col, { mu: 0.5, srgb: false, name: 'cascada:espuma' });
}

// =====================================================================
// MATERIALES PROPIOS (cacheados por M)
// =====================================================================
const mosaicSet = (M) => { const S = hiQ(M) ? 1024 : 512; return texCached('venecitas:' + S, () => genMosaic(S)); };
const stoneSet = (M) => { const S = hiQ(M) ? 1024 : 512; return texCached('atermico:' + S, () => genStone(S)); };
const woodSet = (M, kind) => { const hi = hiQ(M); return texCached(`madera:${kind}:${hi ? 1 : 0}`, () => genWood(kind, !hi)); };
const fabricSet = () => texCached('tela', genFabric);
const waterNormal = () => texCached('agua:normal', () => genWaterNormal(512));
const causticsTex = () => texCached('causticas', () => genCaustics(512));

// MeshStandardMaterial desde un set de texturas (o color liso si no hay DOM / textura).
function stdMat(T, params, fallbackColor) {
  return new THREE.MeshStandardMaterial({
    color: T ? 0xffffff : fallbackColor, map: T ? T.map : null, normalMap: T && T.normalMap ? T.normalMap : null,
    roughnessMap: T && T.roughnessMap ? T.roughnessMap : null, roughness: T && T.roughnessMap ? 1 : 0.6, metalness: 0, ...params,
  });
}
const vasoMat = (M) => own(M, 'pileta:vaso', () => stdMat(mosaicSet(M), { vertexColors: true }, 0x52b8c8));
const bordeMat = (M) => own(M, 'pileta:borde', () => stdMat(stoneSet(M), { vertexColors: true }, 0xe0d6c4));
const woodMat = (M, kind) => own(M, 'madera:' + kind, () => stdMat(woodSet(M, kind), { vertexColors: true }, kind === 'teca' ? 0xa8743f : 0x7a4128));
const aluMat = (M) => own(M, 'aluAntracita', () => new THREE.MeshStandardMaterial({ color: 0x3a3c3f, metalness: 0.35, roughness: 0.42 }));
const lensMat = (M) => own(M, 'pileta:lente', () => new THREE.MeshStandardMaterial({ color: 0xdde6e8, roughness: 0.15, metalness: 0, emissive: 0xd2efff, emissiveIntensity: 0 }));
const lajaMat = (M) => own(M, 'laja', () => { const S = hiQ(M) ? 512 : 256; return stdMat(texCached('laja:' + S, () => genFlagstone(S)), { vertexColors: true }, 0x9a9488); });
const graniteMat = (M) => own(M, 'granito', () => stdMat(texCached('granito', genGranite), { roughness: 0.45 }, 0x7c7c7a));
const grassMat = (M) => own(M, 'gramineas', () => new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
// Tela de exterior (almohadones, lona): el color va por vértice; brillo de "sheen" de tela.
function fabricMat(M, double = false) {
  return own(M, double ? 'tela:lona' : 'tela:almohadon', () => {
    const T = fabricSet();
    return new THREE.MeshPhysicalMaterial({
      color: 0xffffff, map: T ? T.map : null, normalMap: T ? T.normalMap : null, normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.9, metalness: 0, sheen: 0.45, sheenRoughness: 0.8, sheenColor: new THREE.Color(0xffffff),
      vertexColors: true, side: double ? THREE.DoubleSide : THREE.FrontSide,
    });
  });
}
// Emisivo que se enciende de noche (la intensidad la fija attachNight / onBeforeRender).
const nightEmissive = (M, key, color, hex) => own(M, key, () => new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0, emissive: hex, emissiveIntensity: 0 }));

// ---- fondo de la pileta: venecitas + cáusticas animadas (dos muestras deformadas por el normal del agua)
const EM_LINE = 'vec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );';
const EM_CAUS = [
  'vec4 emissiveColor;',
  '{',
  '  vec2 cw = texture2D( uCausWarp, vEmissiveMapUv * uCausB.x + uCausB.yz ).xy * 2.0 - 1.0;',
  '  float cA = texture2D( emissiveMap, vEmissiveMapUv + cw * uCausB.w ).r;',
  '  float cB = texture2D( emissiveMap, mat2( 0.82, 0.57, -0.57, 0.82 ) * vEmissiveMapUv * 1.29 + uCausA.xy - cw * uCausB.w ).r;',
  '  float cc = sqrt( cA * cB ) * 1.5 + cA * 0.15;', // media geométrica: red orgánica que se transforma (no se desliza)
  '  emissiveColor = vec4( vec3( cc ), 1.0 );',
  '}',
].join('\n');
const CAUS_K = 0.14; // intensidad de las cáusticas a pleno sol (sutil)
function fondoMat(M) {
  return own(M, 'pileta:fondo', () => {
    const T = mosaicSet(M), CA = causticsTex(), WN = waterNormal();
    const m = stdMat(T, { vertexColors: true, emissive: CA ? 0xbdf3ff : 0x000000, emissiveIntensity: CA ? CAUS_K : 0, emissiveMap: CA || null }, 0x52b8c8);
    // causA.xy: corrimiento de la 2.ª muestra · causB: (escala, corrimiento x, y) del oleaje que deforma y amplitud
    const U = { causA: { value: new THREE.Vector4(0, 0, 0, 0) }, causB: { value: new THREE.Vector4(0.3, 0, 0, 0.05) }, causWarp: { value: WN } };
    m.userData.U = U;
    if (CA && WN) {
      m.onBeforeCompile = (sh) => {
        const chunk = THREE.ShaderChunk && THREE.ShaderChunk.emissivemap_fragment;
        if (!chunk || chunk.indexOf(EM_LINE) < 0) return; // otra versión de three: queda una sola capa (igual se anima)
        sh.uniforms.uCausA = U.causA; sh.uniforms.uCausB = U.causB; sh.uniforms.uCausWarp = U.causWarp;
        sh.fragmentShader = 'uniform vec4 uCausA;\nuniform vec4 uCausB;\nuniform sampler2D uCausWarp;\n' +
          sh.fragmentShader.replace('#include <emissivemap_fragment>', chunk.replace(EM_LINE, EM_CAUS));
      };
      m.customProgramCacheKey = () => 'props_pool:fondo:causticas:v1';
    }
    return m;
  });
}
// ---- agua: MeshPhysicalMaterial con transmisión (los reflejos vienen del envMap de la escena),
// normal map en DOS capas que se desplazan en direcciones distintas (onBeforeCompile) y espesor
// variable según la profundidad (thicknessMap por uv1: la zona honda se ve más turquesa).
const NM_LINE = 'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;';
const NM_TWO = NM_LINE + '\n{\n  vec2 uvB = mat2( 0.8, 0.6, -0.6, 0.8 ) * vNormalMapUv * uWaveB.x + uWaveB.zw;\n' +
  '  vec3 nB = texture2D( normalMap, uvB ).xyz * 2.0 - 1.0;\n  mapN = vec3( mapN.xy + nB.xy * uWaveB.y, mapN.z * nB.z );\n}';
function waterMat(M, key, thick) {
  return own(M, 'pileta:agua:' + key, () => {
    const N = waterNormal();
    const m = new THREE.MeshPhysicalMaterial({
      color: 0xd2f4ee, metalness: 0, roughness: 0.045, transmission: 0.95, ior: 1.33, thickness: 0.62,
      attenuationColor: new THREE.Color(0x5ec8c4), attenuationDistance: 2.4, specularIntensity: 1,
      normalMap: N || null, normalScale: new THREE.Vector2(0.42, 0.42), envMapIntensity: 1,
    });
    if (thick) m.thicknessMap = thick;
    const U = { waveB: { value: new THREE.Vector4(1.37, 0.8, 0, 0) } };
    m.userData.U = U;
    if (N) {
      m.onBeforeCompile = (sh) => {
        const chunk = THREE.ShaderChunk && THREE.ShaderChunk.normal_fragment_maps;
        if (!chunk || chunk.indexOf(NM_LINE) < 0) return; // otra versión de three: una sola capa
        sh.uniforms.uWaveB = U.waveB;
        sh.fragmentShader = 'uniform vec4 uWaveB;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', chunk.replace(NM_LINE, NM_TWO));
      };
      m.customProgramCacheKey = () => 'props_pool:agua:2capas:v1';
    }
    return m;
  });
}

// =====================================================================
// PILETA ENTERRADA
// =====================================================================

/**
 * Pileta enterrada de hormigón revestida en venecitas turquesa. El espejo de agua mide w × d
 * (de pared a pared); el vaso baja bajo y = 0 con fondo plano en la zona baja (-X), pendiente y
 * zona honda (+X): depthShallow → depthDeep medidos desde y = 0. Borde atérmico de ancho `coping`
 * apoyado en y = 0 (3 cm de espesor, nariz redondeada que sobresale 3 cm sobre el agua, piezas de
 * ~50 cm con ingletes en las esquinas). Escalera romana (centro de la cabecera baja), de esquina
 * (rincón -X/+Z) o ninguna (escalera de acero en la cabecera honda). Skimmer, retornos, rejilla de
 * fondo y 2–4 luces subacuáticas en la pared -Z (miran a +Z). Agua en y = -0,08 animada.
 *
 * userData: hole {x0,z0,x1,z1} (rectángulo exterior del borde: recortar el césped), waterY,
 * copingTop, lights (spots subacuáticos, sólo de noche), update(t), night (null = automático),
 * noAO (oculto: [agua], para sacarla del GTAO como los vidrios).
 * Huella total (w + 2·coping) × (d + 2·coping).
 */
export function makePool(M, { w = 7.0, d = 3.5, depthShallow = 1.1, depthDeep = 1.6, coping = 0.4, steps = 'roman', seed = 31 } = {}) {
  w = clamp(num(w, 7), 2.5, 30); d = clamp(num(d, 3.5), 1.6, 15);
  const ds = clamp(num(depthShallow, 1.1), 0.5, 3), dd = clamp(num(depthDeep, 1.6), ds, 4);
  const C = clamp(num(coping, 0.4), 0.15, 1.5);
  const kind = steps === 'corner' || steps === 'none' ? steps : 'roman';
  const r = rng(num(seed, 31));
  const g = new THREE.Group(); g.name = 'pileta';
  const hw = w / 2, hd = d / 2;
  const WY = -0.08, T = 0.03, NOSE = 0.03, BAND = -0.13; // agua, espesor y nariz del borde, guarda de la línea de agua
  const vaso = vasoMat(M), fondo = fondoMat(M);
  const BANDC = new THREE.Color(0.5, 0.62, 0.72), NOSC = new THREE.Color(0.36, 0.5, 0.64);
  const up = [0, 1, 0], uvT = (p) => [p[0], -p[2]];

  // ---- escalones: pedadas cada ~28 cm (la última llega al fondo de la zona baja)
  const nT = clamp(Math.round(ds / 0.28) - 1, 2, 5), rise = ds / (nT + 1), tyk = (k) => -rise * k;
  const radii = [], legs = [];
  let reach = 0.6;
  if (kind === 'roman') {
    const Rmax = Math.min(hd - 0.3, 0.45 + 0.27 * nT, w * 0.25);
    const run = clamp((Rmax - 0.4) / Math.max(1, nT - 1), 0.16, 0.3);
    for (let k = 1; k <= nT; k++) radii.push(Math.max(0.25, Rmax - (nT - k) * run));
    reach = Rmax + 0.35;
  } else if (kind === 'corner') {
    const Lmax = Math.min(d - 0.5, w * 0.3, 0.9 + 0.3 * (nT - 1));
    const run = clamp((Lmax - 0.5) / Math.max(1, nT - 1), 0.16, 0.3);
    for (let k = 1; k <= nT; k++) legs.push(Math.max(0.3, Lmax - (nT - k) * run));
    reach = Lmax + 0.35;
  }
  // ---- perfil del fondo: plano bajo (-X), pendiente, plano hondo (+X)
  let xa = -hw + Math.max(reach, 0.28 * w), xb = hw - Math.max(1.3, 0.24 * w);
  if (xb - xa < 0.2 * w) { xa = -hw + 0.4 * w; xb = -hw + 0.7 * w; }
  const yF = (x) => (x <= xa ? -ds : x >= xb ? -dd : lerp(-ds, -dd, (x - xa) / (xb - xa)));
  const XS = [-hw, xa, xb, hw];

  // ---- vaso: paredes (guarda más oscura en la línea de agua) y fondo
  const GW = new GB(), GF = new GB();
  for (const sz of [-1, 1]) {
    const z = sz * hd, n = [0, 0, -sz];
    for (let i = 0; i < 3; i++) {
      const x0 = XS[i], x1 = XS[i + 1];
      if (x1 - x0 < 1e-4) continue;
      const q1 = [[x0, 0, z], [x1, 0, z], [x1, BAND, z], [x0, BAND, z]], q2 = [[x0, BAND, z], [x1, BAND, z], [x1, yF(x1), z], [x0, yF(x0), z]];
      GW.quad(q1, [n, n, n, n], q1.map((p) => [p[0], p[1]]), BANDC);
      GW.quad(q2, [n, n, n, n], q2.map((p) => [p[0], p[1]]), WHITE);
    }
  }
  for (const sx of [-1, 1]) {
    const x = sx * hw, n = [-sx, 0, 0], yb = yF(x);
    const q1 = [[x, 0, -hd], [x, 0, hd], [x, BAND, hd], [x, BAND, -hd]], q2 = [[x, BAND, -hd], [x, BAND, hd], [x, yb, hd], [x, yb, -hd]];
    GW.quad(q1, [n, n, n, n], q1.map((p) => [p[2], p[1]]), BANDC);
    GW.quad(q2, [n, n, n, n], q2.map((p) => [p[2], p[1]]), WHITE);
  }
  for (let i = 0; i < 3; i++) {
    const x0 = XS[i], x1 = XS[i + 1];
    if (x1 - x0 < 1e-4) continue;
    const y0 = yF(x0), y1 = yF(x1), sl = (y1 - y0) / (x1 - x0), nl = Math.hypot(sl, 1), n = [-sl / nl, 1 / nl, 0];
    const q = [[x0, y0, -hd], [x1, y1, -hd], [x1, y1, hd], [x0, y0, hd]];
    GF.quad(q, [n, n, n, n], q.map(uvT), WHITE);
  }
  // ---- escalera romana: semicírculos concéntricos contra la cabecera baja (borde de seguridad oscuro)
  if (kind === 'roman') {
    const SEG = 28, cx = -hw;
    const P = (rad, c, s, y) => [cx + rad * c, y, rad * s];
    for (let k = 1; k <= nT; k++) {
      const rk = radii[k - 1], rp = k > 1 ? radii[k - 2] : 0, yk = tyk(k), yb = k < nT ? tyk(k + 1) : yF(cx + rk) - 0.02;
      const rn = Math.max(rp, rk - 0.05);
      for (let s = 0; s < SEG; s++) {
        const a0 = -PI / 2 + (PI * s) / SEG, a1 = -PI / 2 + (PI * (s + 1)) / SEG;
        const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        if (rn > rp + 1e-4) { const q = [P(rp, c0, s0, yk), P(rn, c0, s0, yk), P(rn, c1, s1, yk), P(rp, c1, s1, yk)]; GF.quad(q, [up, up, up, up], q.map(uvT), WHITE); }
        const qn = [P(rn, c0, s0, yk), P(rk, c0, s0, yk), P(rk, c1, s1, yk), P(rn, c1, s1, yk)];
        GF.quad(qn, [up, up, up, up], qn.map(uvT), NOSC);
        const n0 = [c0, 0, s0], n1 = [c1, 0, s1];
        GW.quad([P(rk, c0, s0, yk), P(rk, c1, s1, yk), P(rk, c1, s1, yb), P(rk, c0, s0, yb)], [n0, n1, n1, n0],
          [[rk * a0, yk], [rk * a1, yk], [rk * a1, yb], [rk * a0, yb]], WHITE);
      }
    }
  }
  // ---- escalera de esquina (rincón -X / +Z): pedadas triangulares a 45°
  if (kind === 'corner') {
    const cx = -hw, cz = hd, NS = 0.05 * Math.SQRT2, nr = [Math.SQRT1_2, 0, -Math.SQRT1_2];
    for (let k = 1; k <= nT; k++) {
      const L = legs[k - 1], Lp = k > 1 ? legs[k - 2] : 0, yk = tyk(k), yb = k < nT ? tyk(k + 1) : yF(cx + L) - 0.02, Ln = Math.max(Lp, L - NS);
      const trap = (l0, l1) => [[cx + l0, yk, cz], [cx + l1, yk, cz], [cx, yk, cz - l1], [cx, yk, cz - l0]];
      if (Ln > Lp + 1e-4) { const q = trap(Lp, Ln); GF.quad(q, [up, up, up, up], q.map(uvT), WHITE); }
      const qn = trap(Ln, L);
      GF.quad(qn, [up, up, up, up], qn.map(uvT), NOSC);
      const D = L * Math.SQRT2;
      GW.quad([[cx + L, yk, cz], [cx, yk, cz - L], [cx, yb, cz - L], [cx + L, yb, cz]], [nr, nr, nr, nr], [[0, yk], [D, yk], [D, yb], [0, yb]], WHITE);
    }
  }
  const wallMesh = mesh(GW.geo(), vaso, { cast: true, receive: true, name: 'pileta:vaso' });
  const floorMesh = mesh(GF.geo(), fondo, { cast: false, receive: true, name: 'pileta:fondo' });
  g.add(wallMesh, floorMesh);

  // ---- borde atérmico: perfil (a = 0 en la punta de la nariz, crece hacia afuera) extruido por lado
  const A = C + NOSE, rn = T / 2, ch = 0.0035;
  const prof = []; // tramos [a0, y0, a1, y1, na0, ny0, na1, ny1]
  const seg = (a0, y0, a1, y1, n0, n1) => prof.push([a0, y0, a1, y1, n0[0], n0[1], n1[0], n1[1]]);
  seg(A, 0, A, T - ch, [1, 0], [1, 0]);
  seg(A, T - ch, A - ch, T, [Math.SQRT1_2, Math.SQRT1_2], [Math.SQRT1_2, Math.SQRT1_2]);
  seg(A - ch, T, rn, T, [0, 1], [0, 1]);
  for (let k = 0; k < 6; k++) { // nariz: media caña de radio T/2
    const t0 = PI / 2 + (PI * k) / 6, t1 = PI / 2 + (PI * (k + 1)) / 6;
    seg(rn + rn * Math.cos(t0), T / 2 + rn * Math.sin(t0), rn + rn * Math.cos(t1), T / 2 + rn * Math.sin(t1), [Math.cos(t0), Math.sin(t0)], [Math.cos(t1), Math.sin(t1)]);
  }
  seg(rn, 0, A, 0, [0, -1], [0, -1]);
  const arcV = []; let acc = 0;
  for (const s of prof) { arcV.push(acc); acc += Math.hypot(s[2] - s[0], s[3] - s[1]); }
  // cada lado: o = hacia afuera del agua, u = a lo largo, c0 = distancia del centro a la línea de la nariz
  const SIDES = [
    { ox: 0, oz: 1, ux: 1, uz: 0, c0: hd - NOSE, half: hw - NOSE },
    { ox: 0, oz: -1, ux: -1, uz: 0, c0: hd - NOSE, half: hw - NOSE },
    { ox: 1, oz: 0, ux: 0, uz: -1, c0: hw - NOSE, half: hd - NOSE },
    { ox: -1, oz: 0, ux: 0, uz: 1, c0: hw - NOSE, half: hd - NOSE },
  ];
  const GC = new GB(), GAP = 0.004, MG = GAP * Math.SQRT1_2;
  const piece = (S, s0, s1, uo, vo, col) => {
    const W = (s, a, y) => [S.ux * s + S.ox * (S.c0 + a), y, S.uz * s + S.oz * (S.c0 + a)];
    const Nw = (na, ny) => [S.ox * na, ny, S.oz * na];
    prof.forEach((q, k) => {
      const [a0, y0, a1, y1, na0, ny0, na1, ny1] = q, v0 = arcV[k] + vo, v1 = v0 + Math.hypot(a1 - a0, y1 - y0);
      const n0 = Nw(na0, ny0), n1 = Nw(na1, ny1);
      GC.quad([W(s0(a0), a0, y0), W(s1(a0), a0, y0), W(s1(a1), a1, y1), W(s0(a1), a1, y1)], [n0, n0, n1, n1],
        [[s0(a0) + uo, v0], [s1(a0) + uo, v0], [s1(a1) + uo, v1], [s0(a1) + uo, v1]], col);
    });
    // tapas (rectas o en inglete a 45°): abanico sobre el contorno convexo del perfil
    for (const [sf, sign] of [[s0, -1], [s1, 1]]) {
      const ring = prof.map((q) => W(sf(q[0]), q[0], q[1]));
      const e1 = [ring[1][0] - ring[0][0], ring[1][1] - ring[0][1], ring[1][2] - ring[0][2]];
      const e2 = [ring[2][0] - ring[0][0], ring[2][1] - ring[0][1], ring[2][2] - ring[0][2]];
      let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      if ((nx * S.ux + nz * S.uz) * sign < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const nn = [nx, ny, nz], tu = (q) => [q[0] + uo, q[1] + vo];
      for (let k = 1; k < ring.length - 1; k++) GC.tri(ring[0], ring[k], ring[k + 1], nn, nn, nn, tu(prof[0]), tu(prof[k]), tu(prof[k + 1]), col, nn);
    }
  };
  for (const S of SIDES) {
    // piezas de ~50 cm medidas sobre la línea media; las de las puntas van en inglete
    const Lc = 2 * S.half + A;
    const n = Math.max(2, Math.min(Math.round(Lc / 0.5), Math.floor(Lc / (A / 2 + 0.15))));
    for (let p = 0; p < n; p++) {
      const c0 = -Lc / 2 + (p * Lc) / n, c1 = -Lc / 2 + ((p + 1) * Lc) / n;
      const s0 = p === 0 ? (a) => -(S.half + a) + MG : () => c0 + GAP / 2;
      const s1 = p === n - 1 ? (a) => S.half + a - MG : () => c1 - GAP / 2;
      piece(S, s0, s1, r() * 3, r() * 3, tone(WHITE, 0.94 + 0.1 * r(), (r() - 0.5) * 0.04));
    }
  }
  // cama de mortero bajo el borde (es lo que se ve por las juntas)
  const BEDC = new THREE.Color(0.42, 0.41, 0.39), bed = [];
  for (const sz of [-1, 1]) bed.push(boxMM(-hw - C, -0.025, sz > 0 ? hd : -hd - C, hw + C, 0, sz > 0 ? hd + C : -hd));
  for (const sx of [-1, 1]) bed.push(boxMM(sx > 0 ? hw : -hw - C, -0.025, -hd, sx > 0 ? hw + C : -hw, 0, hd));
  for (const b of bed) { worldUV(b); tint(b, BEDC); }
  g.add(mesh(mergeKeep([GC.geo(), ...bed], true), bordeMat(M), { cast: true, receive: true, name: 'pileta:borde' }));

  // ---- accesorios: luces subacuáticas (pared -Z, miran a +Z), skimmer (+X), retornos (+Z), rejilla, escalera
  const ACC = new Bin(), LENS = [], lights = [];
  const steel = mat(M, 'stainless', 0xb9bcbf, { metalness: 1, roughness: 0.3 });
  const white = mat(M, 'plasticWhite', 0xe8e6e0, { roughness: 0.45 });
  const dark = mat(M, 'plasticBlack', 0x161617, { roughness: 0.5 });
  const nL = clamp(Math.round(w / 3.2), 2, 4), yL = WY - 0.38;
  for (let i = 0; i < nL; i++) {
    const x = -hw + ((i + 0.5) * w) / nL, z = -hd;
    ACC.add(tf(lathe([[0.096, 0], [0.13, 0], [0.132, 0.004], [0.126, 0.01], [0.11, 0.013], [0.097, 0.012]], 32), [x, yL, z], [PI / 2, 0, 0]), steel);
    LENS.push(tf(lathe([[0.099, 0.003], [0.099, 0.007], [0.085, 0.011], [0.05, 0.0135], [0, 0.0145]], 32), [x, yL, z], [PI / 2, 0, 0]));
    lights.push({ type: 'spot', pos: [x, yL, z + 0.06], target: [x, yF(x) + 0.15, Math.min(hd * 0.3, hd - 0.3)], color: '#cdeeff', intensity: 14,
      distance: Math.max(6, d * 2.2), angle: 1.0, penumbra: 0.75, decay: 2, castShadow: false, day: 0, night: 1, name: 'luzPileta' });
  }
  // skimmer: boca con marco blanco a la altura del agua y tapa redonda en el borde
  const zs = -hd + Math.min(0.65, d * 0.2);
  for (const q of [[-0.025, 0, -0.135, 0.135], [-0.18, -0.155, -0.135, 0.135], [-0.155, -0.025, -0.135, -0.11], [-0.155, -0.025, 0.11, 0.135]]) {
    ACC.add(boxMM(hw - 0.007, q[0], zs + q[2], hw, q[1], zs + q[3]), white);
  }
  ACC.add(boxMM(hw - 0.0035, -0.155, zs - 0.11, hw, -0.025, zs + 0.11), dark);
  ACC.add(cylY(0.115, 0.115, T - 0.002, T + 0.003, 28, hw + 0.24, zs), white);
  // retornos (boquillas orientables) en la pared +Z
  const ret = [[0.045, 0], [0.046, 0.003], [0.04, 0.007], [0.026, 0.01], [0.024, 0.012], [0.02, 0.02], [0.012, 0.026], [0.0085, 0.027]];
  for (const x of [-hw + Math.max(Math.min(1.8, w * 0.28), kind === 'corner' ? reach : 0), hw - Math.min(2.2, w * 0.3)]) {
    ACC.add(tf(lathe(ret, 20), [x, WY - 0.3, hd], [-PI / 2, 0, 0]), white);
    ACC.add(tf(disc(0.0085, 12, 0.0272), [x, WY - 0.3, hd], [-PI / 2, 0, 0]), dark);
  }
  // rejilla de fondo en la zona honda
  const xd = hw - Math.min(0.65, w * 0.1), yd = yF(xd);
  ACC.add(boxMM(xd - 0.12, yd, -0.12, xd + 0.12, yd + 0.008, 0.12), white);
  for (let k = -2; k <= 2; k++) ACC.add(boxMM(xd - 0.085, yd + 0.008, k * 0.035 - 0.006, xd + 0.085, yd + 0.0095, k * 0.035 + 0.006), dark);
  // sin escalones: escalera de acero inoxidable en la cabecera honda
  let hTop = T;
  if (kind === 'none') {
    const zl = clamp(hd - 0.75, -hd + 0.5, hd - 0.4);
    for (const dz of [-0.24, 0.24]) {
      const z = zl + dz;
      const path = crPts([[hw + 0.3, T - 0.02, z], [hw + 0.3, 0.55, z], [hw + 0.25, 0.78, z], [hw + 0.08, 0.88, z], [hw - 0.07, 0.78, z],
        [hw - 0.13, 0.55, z], [hw - 0.14, 0, z], [hw - 0.14, -0.95, z], [hw - 0.1, -1.08, z], [hw - 0.03, -1.12, z]], 6);
      ACC.add(tubePath(path, 0.0215, 12), steel);
      ACC.add(cylY(0.04, 0.04, T, T + 0.006, 20, hw + 0.3, z), steel);
      ACC.add(new THREE.CylinderGeometry(0.02, 0.02, 0.025, 10).rotateZ(PI / 2).translate(hw - 0.0125, -1.12, z), dark);
    }
    for (const yy of [-0.2, -0.48, -0.76]) ACC.add(boxMM(hw - 0.155, yy - 0.01, zl - 0.22, hw - 0.075, yy + 0.01, zl + 0.22), steel);
    hTop = 0.9;
  }
  ACC.build(g, 'pileta:accesorios');
  const lensMesh = mesh(mergeKeep(LENS), lensMat(M), { cast: false, receive: false, name: 'pileta:luces' });
  g.add(lensMesh);

  // ---- agua: plano w × d en y = -0,08 (uv en metros; uv1 = posición a lo largo de X para el espesor)
  const dims = `${w.toFixed(3)}:${d.toFixed(3)}:${ds}:${dd}:${xa.toFixed(3)}:${xb.toFixed(3)}`;
  const thick = texCached('pileta:espesor:' + dims, () => {
    const n = 128, a = new Uint8ClampedArray(n * 4 * 4);
    for (let j = 0; j < 4; j++) for (let i = 0; i < n; i++) {
      const x = -hw + ((i + 0.5) / n) * w, v = 255 * clamp((WY - yF(x)) / (WY + dd), 0, 1), k = (j * n + i) * 4;
      a[k] = v; a[k + 1] = v; a[k + 2] = v; a[k + 3] = 255;
    }
    const t = bufTex(n, 4, a, { srgb: false, repeat: false, name: 'pileta:espesor' });
    t.channel = 1;
    return t;
  });
  const waterM = waterMat(M, dims, thick);
  const wg = new THREE.PlaneGeometry(w, d, 1, 1).rotateX(-PI / 2).translate(0, WY, 0);
  {
    const p = wg.attributes.position, n = p.count, uv = new Float32Array(n * 2), uv1 = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const x = p.getX(i), z = p.getZ(i); uv[i * 2] = x; uv[i * 2 + 1] = -z; uv1[i * 2] = (x + hw) / w; uv1[i * 2 + 1] = 0.5; }
    wg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    wg.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
  }
  const water = mesh(wg, waterM, { cast: false, receive: true, name: 'pileta:agua' });
  g.add(water);

  // ---- día / noche automáticos: lentes encendidas de noche, cáusticas sólo con sol
  lensMesh.onBeforeRender = (rd, scene) => { lensMesh.material.emissiveIntensity = 7.5 * nightOf(g.userData, scene); };
  floorMesh.onBeforeRender = (rd, scene) => { if (fondo.emissiveMap) fondo.emissiveIntensity = CAUS_K * (1 - nightOf(g.userData, scene)); };
  // ---- animación: dos capas de oleaje y cáusticas que se deforman con el mismo oleaje
  const WN = waterM.normalMap, CA = fondo.emissiveMap, UA = waterM.userData.U, UF = fondo.userData.U;
  const update = (t) => {
    const s = num(t, 0);
    if (WN) WN.offset.set(fract(s * 0.0125), fract(s * 0.0071));
    UA.waveB.value.set(1.37, 0.8, fract(-s * 0.0093), fract(s * 0.0151));
    if (CA) CA.offset.set(fract(s * 0.0105), fract(-s * 0.0064));
    UF.causA.value.set(fract(-s * 0.0087), fract(s * 0.0113), 0, 0);
    UF.causB.value.set(0.3, fract(s * 0.011), fract(-s * 0.0083), 0.05);
  };
  update(0);
  g.userData = {
    kind: 'pool', size: { w: w + 2 * C, h: hTop, d: d + 2 * C },
    hole: { x0: -hw - C, z0: -hd - C, x1: hw + C, z1: hd + C },
    waterY: WY, copingTop: T, copingWidth: C, depthShallow: ds, depthDeep: dd, steps: kind,
    water: { w, d, y: WY }, lights, night: null, update,
  };
  hidden(g.userData, 'noAO', [water]);
  hidden(g.userData, 'waterMesh', water);
  return g;
}

// =====================================================================
// DECK, REPOSERA, SOMBRILLA
// =====================================================================

/**
 * Deck de lapacho: tablas de 22 mm × ~12 cm a lo largo de X con 5 mm de separación (tono distinto por
 * tabla), uniones de testa escalonadas sobre las vigas si el largo supera 4,2 m, vigas de 2×4" cada
 * ≤ 45 cm, frentín perimetral y cabezas de tornillo de acero inoxidable (InstancedMesh).
 * Origen en el piso (centro); superficie a y = h.
 */
export function makeDeck(M, { w = 4, d = 3, h = 0.12, seed = 32 } = {}) {
  const W = clamp(num(w, 4), 0.4, 30), D = clamp(num(d, 3), 0.3, 30), Hh = clamp(num(h, 0.12), 0.03, 1.2), sd = num(seed, 32);
  return cached(M, keyOf('deck', { W, D, Hh, sd }), () => {
    const g = new THREE.Group(); g.name = 'deck';
    const r = rng(sd), wood = woodMat(M, 'lapacho'), B = new Bin();
    const BT = 0.022, GAP = 0.005, MAXL = 4.2, END = 0.003, yB = Hh - BT;
    const n = Math.max(1, Math.round((D + GAP) / (0.12 + GAP))), bw = (D - (n - 1) * GAP) / n;
    const tb = () => tone(WHITE, 0.82 + 0.3 * r(), (r() - 0.5) * 0.09);
    const off = () => ({ u: r() * 3.2, v: r() * 0.8 });
    // vigas (a lo largo de Z) — se ven por las juntas: tono oscuro
    const nj = Math.max(2, Math.ceil((W - 0.12) / 0.45) + 1), jx = [];
    for (let k = 0; k < nj; k++) jx.push(-W / 2 + 0.06 + (k * (W - 0.12)) / (nj - 1));
    if (yB > 0.02) for (const x of jx) B.add(woodPiece(D - 0.06, yB - 0.002, 0.045, 'z', 0, off()).translate(x, (yB - 0.002) / 2, 0), wood, tone(WHITE, 0.42), true);
    // frentín perimetral (oculta la estructura), 1 cm adentro del vuelo de las tablas
    if (yB > 0.03) {
      const fh = yB - 0.004;
      for (const sz of [-1, 1]) B.add(woodPiece(W - 0.02, fh, 0.02, 'x', 0.003, off()).translate(0, fh / 2, sz * (D / 2 - 0.02)), wood, tb(), true);
      for (const sx of [-1, 1]) B.add(woodPiece(D - 0.08, fh, 0.02, 'z', 0.003, off()).translate(sx * (W / 2 - 0.02), fh / 2, 0), wood, tb(), true);
    }
    // tablas (con uniones de testa sobre vigas, alternadas fila a fila)
    const screws = [];
    for (let i = 0; i < n; i++) {
      const z = -D / 2 + bw / 2 + i * (bw + GAP), cuts = [-W / 2];
      if (W > MAXL) {
        let x0 = -W / 2, guard = 0;
        const shift = (i % 3) * 0.9;
        while (W / 2 - x0 > MAXL && guard++ < 20) {
          let best = null;
          for (const x of jx) if (x > x0 + 0.6 && x - x0 <= MAXL - shift) best = x;
          if (best === null) for (const x of jx) if (x > x0 + 0.6 && x - x0 <= MAXL) best = x;
          if (best === null) best = Math.min(x0 + MAXL, W / 2);
          cuts.push(best); x0 = best;
        }
      }
      cuts.push(W / 2);
      for (let p = 0; p < cuts.length - 1; p++) {
        const a = cuts[p] + (p ? END / 2 : 0), b = cuts[p + 1] - (p < cuts.length - 2 ? END / 2 : 0);
        if (b - a < 0.05) continue;
        B.add(woodPiece(b - a, BT, bw, 'x', 0.003, off()).translate((a + b) / 2, yB + BT / 2, z), wood, tb(), true);
        for (const x of jx) if (x > a + 0.025 && x < b - 0.025) for (const s of [-1, 1]) screws.push(mtx(x, Hh + 0.0004, z + s * (bw / 2 - 0.022)));
      }
    }
    B.build(g, 'deck');
    const sg = disc(0.0042, 5);
    const im = instanced(sg, mat(M, 'stainless', 0xb9bcbf, { metalness: 1, roughness: 0.35 }), screws, null, { cast: false, receive: true, name: 'deck:tornillos' });
    if (im) g.add(im);
    g.userData = { kind: 'deck', size: { w: W, h: Hh, d: D }, top: Hh, boards: n };
    return g;
  });
}

/**
 * Reposera moderna: bastidor y cama de tablillas de teca, patas y ruedas de aluminio antracita,
 * respaldo reclinado a ~38° con puntal, colchoneta de dos piezas (color `color`) y almohadilla.
 * Pies hacia +Z, cabecera (con ruedas) en -Z. userData.seatY = altura del asiento.
 */
export function makeSunLounger(M, { seed = 33, color = '#efe9df' } = {}) {
  const sd = num(seed, 33), cc = safeColor(color, '#efe9df');
  return cached(M, keyOf('lounger', { sd, c: cc.getHexString() }), () => {
    const g = new THREE.Group(); g.name = 'reposera';
    const r = rng(sd), teak = woodMat(M, 'teca'), alu = aluMat(M), rub = mat(M, 'rubberBlack', 0x161617, { roughness: 0.9 }), fab = fabricMat(M);
    const B = new Bin();
    const L = 1.96, W = 0.68, zF = L / 2, zH = -L / 2, y0 = 0.235, y1 = 0.305, ALPHA = 0.66, HZ = -0.2;
    const wt = () => tone(WHITE, 0.9 + 0.18 * r(), (r() - 0.5) * 0.06);
    const off = () => ({ u: r() * 1.6, v: r() * 0.4 });
    const wood = (geo, x, y, z) => B.add(geo.translate(x, y, z), teak, wt(), true);
    // bastidor de teca: largueros, cabezales y tablillas de la cama
    for (const sx of [-1, 1]) wood(woodPiece(L, y1 - y0, 0.035, 'z', 0.005, off()), sx * (W / 2 - 0.0175), (y0 + y1) / 2, 0);
    for (const z of [zF - 0.02, zH + 0.02]) wood(woodPiece(W - 0.07, 0.06, 0.03, 'x', 0.004, off()), 0, y0 + 0.032, z);
    for (let z = HZ + 0.04; z < zF - 0.06; z += 0.075) wood(woodPiece(W - 0.074, 0.016, 0.05, 'x', 0.004, off()), 0, y1 - 0.012, z);
    // respaldo: se arma con la bisagra en el origen (se extiende hacia -Z) y se gira ALPHA sobre X
    const back = new THREE.Matrix4().compose(V3(0, y1, HZ), new THREE.Quaternion().setFromEuler(new THREE.Euler(ALPHA, 0, 0)), V3(1, 1, 1));
    const bwood = (geo, x, y, z) => B.add(geo.translate(x, y, z).applyMatrix4(back), teak, wt(), true);
    for (const sx of [-1, 1]) bwood(woodPiece(0.76, 0.04, 0.03, 'z', 0.004, off()), sx * (W / 2 - 0.06), -0.02, -0.38);
    bwood(woodPiece(W - 0.15, 0.04, 0.045, 'x', 0.004, off()), 0, -0.02, -0.74);
    for (let k = 0; k < 8; k++) bwood(woodPiece(W - 0.15, 0.014, 0.05, 'x', 0.004, off()), 0, 0.007, -0.06 - k * 0.083);
    // puntal del respaldo y travesaño donde apoya
    B.add(box(W - 0.07, 0.025, 0.03, 0, y0 + 0.0125, -0.62), alu);
    B.add(cylBetween(V3(0, -0.045, -0.45).applyMatrix4(back), V3(0, y0 + 0.02, -0.62), 0.009, 0.009, 8), alu);
    // patas de los pies con travesaño y regatones; ruedas en la cabecera
    for (const sx of [-1, 1]) {
      B.add(box(0.04, y0, 0.045, sx * (W / 2 - 0.04), y0 / 2 + 0.006, zF - 0.13), alu);
      B.add(box(0.046, 0.012, 0.05, sx * (W / 2 - 0.04), 0.006, zF - 0.13), rub);
      const xw = sx * (W / 2 + 0.02), zw = zH + 0.11, yw = 0.075;
      B.add(new THREE.CylinderGeometry(yw, yw, 0.032, 20).rotateZ(PI / 2).translate(xw, yw, zw), rub);
      B.add(new THREE.CylinderGeometry(0.034, 0.034, 0.036, 16).rotateZ(PI / 2).translate(xw, yw, zw), alu);
      B.add(box(0.012, y0 - yw + 0.02, 0.05, sx * (W / 2 - 0.0175), (y0 + yw) / 2, zw), alu);
      B.add(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 8).rotateZ(PI / 2).translate(sx * (W / 2 + 0.002), yw, zw), alu);
    }
    B.add(box(W - 0.12, 0.03, 0.025, 0, 0.11, zF - 0.13), alu);
    // colchoneta (asiento + respaldo) y almohadilla
    const seatLen = zF - 0.02 - HZ;
    B.add(rbox(0.62, 0.065, seatLen, 0.028, 0, y1 + 0.0325, HZ + seatLen / 2, 2), fab, cc);
    B.add(rbox(0.6, 0.06, 0.74, 0.026, 0, 0.044, -0.39, 2).applyMatrix4(back), fab, cc);
    B.add(rbox(0.42, 0.075, 0.17, 0.034, 0, 0.112, -0.62, 2).applyMatrix4(back), fab, tone(cc, 0.97));
    B.build(g, 'reposera');
    g.userData = { kind: 'sunLounger', size: { w: W + 0.09, h: 0.85, d: L }, seatY: y1 + 0.065 };
    return g;
  });
}

/**
 * Sombrilla de mástil central con base cuadrada de granito: 8 varillas, lona con comba entre
 * varillas, faldón corto y chimenea de ventilación. open = false: lona plegada y atada al mástil.
 */
export function makeParasol(M, { r = 1.4, open = true, color = '#e8e1d3' } = {}) {
  const R = clamp(num(r, 1.4), 0.6, 2.5), isOpen = open !== false, cc = safeColor(color, '#e8e1d3');
  return cached(M, keyOf('parasol', { R, isOpen, c: cc.getHexString() }), () => {
    const g = new THREE.Group(); g.name = 'sombrilla';
    const fab = fabricMat(M, true), alu = aluMat(M), B = new Bin();
    const yA = 2.56, NR = 8;
    // base de granito con buje y mástil
    B.add(rbox(0.5, 0.085, 0.5, 0.012, 0, 0.0425, 0, 1), graniteMat(M));
    B.add(cylY(0.032, 0.036, 0.085, 0.2, 16), alu);
    B.add(cylY(0.019, 0.019, 0.2, yA + 0.04, 14), alu);
    let hTop = yA + 0.16, wTot = 2 * R;
    if (isOpen) {
      const drop = 0.12 + 0.2 * R, sag = 0.03 * R, RING = 6, AS = 4, VH = 0.11;
      const ribY = (rho) => yA - drop * Math.pow(rho / R, 1.12);
      for (let k = 0; k < NR; k++) {
        const t0 = (k / NR) * TAU, t1 = ((k + 1) / NR) * TAU;
        const d0x = Math.cos(t0), d0z = Math.sin(t0), d1x = Math.cos(t1), d1z = Math.sin(t1);
        // paño entre dos varillas (cuerda recta en planta, comba hacia abajo)
        const pos = [], idx = [];
        for (let i = 0; i <= RING; i++) {
          const rho = (R * i) / RING;
          for (let j = 0; j <= AS; j++) {
            const f = j / AS;
            pos.push(lerp(d0x, d1x, f) * rho, ribY(rho) - sag * Math.sin(PI * f) * (rho / R), lerp(d0z, d1z, f) * rho);
          }
        }
        for (let i = 0; i < RING; i++) for (let j = 0; j < AS; j++) {
          const a = i * (AS + 1) + j, b = a + AS + 1;
          idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
        // faldón: tira vertical colgando del borde
        const base = pos.length / 3;
        for (let j = 0; j <= AS; j++) {
          const f = j / AS, px = lerp(d0x, d1x, f) * R, pz = lerp(d0z, d1z, f) * R, yTop = ribY(R) - sag * Math.sin(PI * f);
          pos.push(px, yTop, pz, px * 1.01, yTop - VH, pz * 1.01);
        }
        for (let j = 0; j < AS; j++) { const a = base + j * 2; idx.push(a, a + 2, a + 1, a + 2, a + 3, a + 1); }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        B.add(geo, fab, cc);
        // varilla bajo la lona y tensor desde el corredor
        const rib = [0.04, 0.3 * R, 0.62 * R, R].map((rho) => V3(d0x * rho, ribY(rho) - 0.014, d0z * rho));
        for (let s = 0; s < rib.length - 1; s++) B.add(barBetween(rib[s], rib[s + 1], 0.012, 0.008, V3(-d0z, 0, d0x)), alu);
        const rs = 0.45 * R;
        B.add(cylBetween(V3(d0x * 0.028, 1.98, d0z * 0.028), V3(d0x * rs, ribY(rs) - 0.02, d0z * rs), 0.0055, 0.0055, 6), alu);
      }
      // chimenea de ventilación, cubo superior, corredor y remate
      B.add(lathe([[0.2, yA + 0.035], [0.12, yA + 0.075], [0, yA + 0.11]], 8), fab, cc);
      B.add(cylY(0.032, 0.026, yA - 0.07, yA - 0.01, 16), alu);
      B.add(cylY(0.028, 0.028, 1.93, 2.03, 16), alu);
      B.add(lathe([[0, yA + 0.105], [0.018, yA + 0.12], [0.02, yA + 0.14], [0, yA + 0.16]], 12), alu);
    } else {
      // lona plegada: 8 pliegues alrededor del mástil, con cinta de cierre
      const prof = [[0.024, 2.56], [0.055, 2.46], [0.078, 2.24], [0.086, 1.98], [0.072, 1.66], [0.046, 1.4], [0.02, 1.28]];
      const SEGA = 32, pos = [], idx = [];
      for (let i = 0; i < prof.length; i++) for (let j = 0; j <= SEGA; j++) {
        const th = (j / SEGA) * TAU, rr = prof[i][0] * (1 + 0.24 * Math.cos(8 * th));
        pos.push(Math.cos(th) * rr, prof[i][1], Math.sin(th) * rr);
      }
      for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < SEGA; j++) {
        const a = i * (SEGA + 1) + j, b = a + SEGA + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      B.add(geo, fab, cc);
      B.add(lathe([[0.096, 1.8], [0.104, 1.805], [0.104, 1.835], [0.096, 1.84]], 24), fab, tone(cc, 0.72));
      B.add(lathe([[0, 2.56], [0.02, 2.57], [0.02, 2.59], [0, 2.6]], 12), alu);
      hTop = 2.6; wTot = 0.5;
    }
    B.build(g, 'sombrilla');
    g.userData = { kind: 'parasol', size: { w: wTot, h: hTop, d: wTot }, open: isOpen, radius: R };
    return g;
  });
}

// ---------------------------------------------------------------- living exterior
// Módulo de asientos de teca (sofá de n cuerpos o sillón): brazos-pata con tablillas, almohadones
// de asiento y respaldo. Frente +Z, centrado en X, fondo en -D/2; 'place' lo ubica en el conjunto.
function seatingUnit(B, mats, n, place, r, cc) {
  const { teak, fab } = mats;
  const SW = 0.66, AR = 0.075, W = n * SW + 2 * AR, D = 0.86;
  const wt = () => tone(WHITE, 0.88 + 0.2 * r(), (r() - 0.5) * 0.06);
  const off = () => ({ u: r() * 1.6, v: r() * 0.4 });
  const wood = (geo, x, y, z) => B.add(geo.translate(x, y, z).applyMatrix4(place), teak, wt(), true);
  const soft = (geo, col) => B.add(geo.applyMatrix4(place), fab, col);
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 - AR / 2);
    wood(woodPiece(0.6, AR, 0.06, 'y', 0.006, off()), x, 0.3, D / 2 - 0.03);
    wood(woodPiece(0.72, AR, 0.06, 'y', 0.006, off()), x, 0.36, -D / 2 + 0.03);
    wood(woodPiece(D - 0.06, 0.035, AR + 0.01, 'z', 0.006, off()), x, 0.6175, 0.03);
    for (const y of [0.18, 0.31, 0.44]) wood(woodPiece(D - 0.12, 0.06, 0.022, 'z', 0.004, off()), x, y, 0);
  }
  for (const sz of [-1, 1]) wood(woodPiece(W - 2 * AR, 0.1, 0.035, 'x', 0.004, off()), 0, 0.17, sz * (D / 2 - 0.035));
  B.add(worldUV(box(W - 2 * AR, 0.02, D - 0.07, 0, 0.235, 0)).applyMatrix4(place), teak, wt(), true); // tabla de asiento (oculta): caja simple
  for (const y of [0.36, 0.66]) wood(woodPiece(W - 2 * AR, 0.07, 0.03, 'x', 0.004, off()), 0, y, -D / 2 + 0.03);
  for (let i = 0; i < n; i++) {
    const x = -W / 2 + AR + SW / 2 + i * SW;
    soft(rbox(SW - 0.014, 0.15, D - 0.2, 0.045, x, 0.32, 0.05, 2), tone(cc, 0.98 + 0.04 * r()));
    soft(tf(rbox(SW - 0.014, 0.42, 0.15, 0.05, 0, 0, 0, 2), [x, 0.51, -D / 2 + 0.115], [-0.16, 0, 0]), tone(cc, 0.98 + 0.04 * r()));
  }
  return { W, D };
}

/**
 * Juego de living exterior sobre alfombra (huella ~3,3 × 2,5 m): sofá de 3 cuerpos contra el fondo
 * (mira a +Z), dos sillones enfrentados a los lados, mesa ratona de teca y almohadones de colores.
 */
export function makeOutdoorLounge(M, { seed = 34 } = {}) {
  const sd = num(seed, 34);
  return cached(M, keyOf('lounge', { sd }), () => {
    const g = new THREE.Group(); g.name = 'livingExterior';
    const r = rng(sd), teak = woodMat(M, 'teca'), fab = fabricMat(M), B = new Bin();
    const cc = new THREE.Color('#e9e3d6');
    const ACC = ['#b4603f', '#7d7a4b', '#c49a4a', '#58697a', '#a8584a'].map((c) => new THREE.Color(c));
    const mats = { teak, fab };
    const sofa = mtx(0, 0, -0.82);
    const s = seatingUnit(B, mats, 3, sofa, r, cc);
    seatingUnit(B, mats, 1, mtx(-1.22, 0, 0.3, 0, PI / 2, 0), r, cc);
    seatingUnit(B, mats, 1, mtx(1.22, 0, 0.3, 0, -PI / 2, 0), r, cc);
    // almohadones decorativos apoyados en los respaldos del sofá y de los sillones
    const pil = (m4, x, ang, col) => B.add(tf(pillowGeo(0.45, 0.45, 0.14), [x, 0.6, -0.235], [-0.3, 0, ang]).applyMatrix4(m4), fab, col);
    const k0 = Math.floor(r() * ACC.length);
    pil(sofa, -s.W / 2 + 0.42, 0.1, ACC[k0 % 5]); pil(sofa, -s.W / 2 + 0.72, -0.06, ACC[(k0 + 1) % 5]);
    pil(sofa, s.W / 2 - 0.45, -0.12, ACC[k0 % 5]);
    pil(mtx(-1.22, 0, 0.3, 0, PI / 2, 0), 0.02, 0.08, ACC[(k0 + 2) % 5]);
    pil(mtx(1.22, 0, 0.3, 0, -PI / 2, 0), -0.02, -0.1, ACC[(k0 + 3) % 5]);
    // mesa ratona de teca: patas, bastidor, tapa de tablillas y estante bajo
    const wt = () => tone(WHITE, 0.88 + 0.2 * r(), (r() - 0.5) * 0.06), off = () => ({ u: r() * 1.6, v: r() * 0.4 });
    const TW = 0.9, TD = 0.6, TH = 0.38, tz = 0.22;
    const tw = (geo, x, y, z) => B.add(geo.translate(x, y, z + tz), teak, wt(), true);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) tw(woodPiece(TH - 0.022, 0.05, 0.05, 'y', 0.005, off()), sx * (TW / 2 - 0.04), (TH - 0.022) / 2, sz * (TD / 2 - 0.04));
    for (const sz of [-1, 1]) tw(woodPiece(TW - 0.13, 0.06, 0.025, 'x', 0.004, off()), 0, TH - 0.052, sz * (TD / 2 - 0.04));
    for (const sx of [-1, 1]) tw(woodPiece(TD - 0.13, 0.06, 0.025, 'z', 0.004, off()), sx * (TW / 2 - 0.04), TH - 0.052, 0);
    const ns = 8, gp = 0.006, sw = (TD - (ns - 1) * gp) / ns;
    for (let i = 0; i < ns; i++) tw(woodPiece(TW, 0.022, sw, 'x', 0.003, off()), 0, TH - 0.011, -TD / 2 + sw / 2 + i * (sw + gp));
    for (let i = 0; i < 5; i++) tw(woodPiece(TW - 0.1, 0.018, 0.07, 'x', 0, off()), 0, 0.09, -TD / 2 + 0.1 + i * 0.1);
    for (const sz of [-1, 1]) tw(woodPiece(TW - 0.1, 0.03, 0.025, 'x', 0, off()), 0, 0.065, sz * (TD / 2 - 0.04));
    // alfombra de exterior 3,0 × 2,5 (dibujo con guarda) con trama
    const rugM = own(M, 'alfombraExt', () => {
      const T = texCached('alfombra', genRug), F = fabricSet();
      let nm = null;
      if (F) { nm = F.normalMap.clone(); nm.repeat.set(1 / 0.24, 1 / 0.24); nm.needsUpdate = true; }
      return new THREE.MeshStandardMaterial({ color: T ? 0xffffff : 0xbfb39a, map: T, normalMap: nm, normalScale: new THREE.Vector2(1.3, 1.3), roughness: 0.96, metalness: 0 });
    });
    const rug = worldUV(box(3.0, 0.008, 2.5, 0, 0.004, -0.1), 1, { u: 1.5, v: 1.15 });
    B.add(rug, rugM, null, true);
    const meshes = B.build(g, 'living');
    // centrar la huella en el origen (XZ)
    const bb = new THREE.Box3();
    for (const m of meshes) { m.geometry.computeBoundingBox(); bb.union(m.geometry.boundingBox); }
    const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
    for (const m of meshes) { m.geometry.translate(-cx, 0, -cz); m.geometry.computeBoundingBox(); m.geometry.computeBoundingSphere(); }
    g.userData = { kind: 'outdoorLounge', size: { w: bb.max.x - bb.min.x, h: bb.max.y, d: bb.max.z - bb.min.z } };
    return g;
  });
}

// =====================================================================
// PÉRGOLA E ILUMINACIÓN DE JARDÍN
// =====================================================================

/**
 * Pérgola de caños negros 100×100 con vigas 80×180 y parasoles de teca (a lo largo de Z) cada 14 cm.
 * userData.lightAnchors: Vector3 locales bajo las vigas (vuelta perimetral) para guirnaldas;
 * userData.stringPath: zigzag sugerido entre las dos vigas largas (para makeStringLights).
 */
export function makePergola(M, { w = 4, d = 3, h = 2.6, slats = true } = {}) {
  const W = clamp(num(w, 4), 1.2, 12), D = clamp(num(d, 3), 1.2, 8), H = clamp(num(h, 2.6), 2, 4.5), sl = slats !== false;
  return cached(M, keyOf('pergola', { W, D, H, sl }), () => {
    const g = new THREE.Group(); g.name = 'pergola';
    const steel = mat(M, 'steelBlack', 0x1b1c1e, { metalness: 0.5, roughness: 0.5 }), teak = woodMat(M, 'teca'), r = rng(77);
    const B = new Bin();
    const P = 0.1, BH = 0.18, BT = 0.08, SH = sl ? 0.095 : 0, yTop = H - SH, yB0 = yTop - BH;
    const px = W / 2 - P / 2, pz = D / 2 - P / 2;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      B.add(boxMM(sx * px - P / 2, 0.012, sz * pz - P / 2, sx * px + P / 2, yB0, sz * pz + P / 2), steel);
      B.add(boxMM(sx * px - 0.1, 0, sz * pz - 0.1, sx * px + 0.1, 0.012, sz * pz + 0.1), steel);
    }
    for (const sz of [-1, 1]) B.add(boxMM(-W / 2, yB0, sz * pz - BT / 2, W / 2, yTop, sz * pz + BT / 2), steel);
    for (const sx of [-1, 1]) B.add(boxMM(sx * px - BT / 2, yB0 + 0.02, -pz + BT / 2, sx * px + BT / 2, yTop - 0.02, pz - BT / 2), steel);
    if (sl) {
      const n = Math.max(2, Math.floor((W - 0.1) / 0.14) + 1), sp = (W - 0.1) / (n - 1);
      for (let i = 0; i < n; i++) {
        B.add(woodPiece(D + 0.1, SH, 0.045, 'z', 0.004, { u: r() * 1.6, v: r() * 0.4 }).translate(-W / 2 + 0.05 + i * sp, yTop + SH / 2, 0),
          teak, tone(WHITE, 0.88 + 0.2 * r(), (r() - 0.5) * 0.06), true);
      }
    }
    B.build(g, 'pergola');
    const ya = yB0 - 0.02;
    const lightAnchors = [V3(-px, ya, -pz), V3(0, ya, -pz), V3(px, ya, -pz), V3(px, ya, pz), V3(0, ya, pz), V3(-px, ya, pz)];
    const stringPath = [];
    for (let k = 0; k <= 4; k++) stringPath.push(V3(lerp(-px, px, k / 4), ya, k % 2 ? pz : -pz));
    g.userData = { kind: 'pergola', size: { w: W, h: H, d: D }, lightAnchors, stringPath, beamY: yB0 };
    return g;
  });
}

/**
 * Baliza de jardín: cilindro de aluminio negro Ø 11 cm con difusor opal (se enciende de noche),
 * parantes y sombrerete. userData.lights: puntual cálida a la altura del difusor.
 */
export function makeBollardLight(M, { h = 0.6 } = {}) {
  const H = clamp(num(h, 0.6), 0.3, 1.2);
  return attachNight(cached(M, keyOf('bollard', { H }), () => {
    const g = new THREE.Group(); g.name = 'baliza';
    const body = mat(M, 'steelBlack', 0x1b1c1e, { metalness: 0.5, roughness: 0.5 }), B = new Bin();
    const R0 = 0.055, wTop = H - 0.03, w0 = H - 0.15;
    B.add(cylY(0.07, 0.075, 0, 0.012, 24), body);
    B.add(cylY(R0, R0, 0.012, w0, 24), body);
    for (let k = 0; k < 4; k++) { const a = (k * PI) / 2 + PI / 4; B.add(box(0.012, wTop - w0, 0.012, Math.cos(a) * (R0 - 0.006), (w0 + wTop) / 2, Math.sin(a) * (R0 - 0.006)), body); }
    B.add(lathe([[0, wTop], [R0 + 0.006, wTop], [R0 + 0.008, wTop + 0.004], [R0 + 0.008, H - 0.006], [R0 + 0.002, H], [0, H]], 28), body);
    B.build(g, 'baliza');
    const em = mesh(cylY(R0 - 0.008, R0 - 0.008, w0, wTop, 24), nightEmissive(M, 'baliza:emisor', 0xf3efe6, 0xffc98f), { cast: false, receive: false, name: 'baliza:difusor' });
    em.userData.emiBase = 3.2;
    g.add(em);
    g.userData = {
      kind: 'bollard', size: { w: 0.15, h: H, d: 0.15 }, night: null,
      lights: [{ type: 'point', pos: [0, (w0 + wTop) / 2, 0], color: '#ffc98f', intensity: 2.4, distance: 3.5, decay: 2, day: 0, night: 1 }],
    };
    return g;
  }));
}

/**
 * Spot de jardín de estaca (para iluminar el nogal desde abajo): cabezal negro con aletas, inclinado
 * `tilt` rad desde la vertical hacia -Z (girar el grupo para apuntar). userData.lights: spot con target.
 */
export function makeGardenSpot(M, { tilt = 0.22 } = {}) {
  const TL = clamp(num(tilt, 0.22), 0, 1.2);
  return attachNight(cached(M, keyOf('gardenSpot', { TL }), () => {
    const g = new THREE.Group(); g.name = 'spotJardin';
    const body = mat(M, 'steelBlack', 0x1b1c1e, { metalness: 0.5, roughness: 0.5 }), B = new Bin();
    B.add(cylY(0.03, 0.035, 0, 0.01, 16), body);          // arandela al ras del piso (la estaca va enterrada)
    B.add(cylY(0.011, 0.012, 0.01, 0.07, 12), body);
    B.add(lathe([[0, 0.062], [0.018, 0.066], [0.022, 0.08], [0.018, 0.094], [0, 0.098]], 14), body);
    const piv = V3(0, 0.08, 0), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-TL, 0, 0)), dir = UP.clone().applyQuaternion(q);
    const place = new THREE.Matrix4().compose(piv.clone().addScaledVector(dir, 0.012), q, V3(1, 1, 1));
    const head = [lathe([[0, 0], [0.03, 0], [0.033, 0.01], [0.033, 0.13], [0.03, 0.135], [0.026, 0.135], [0.026, 0.124]], 20)];
    for (const y of [0.03, 0.05, 0.07]) head.push(cylY(0.038, 0.038, y, y + 0.006, 20));
    for (const hg of head) B.add(hg.applyMatrix4(place), body);
    B.build(g, 'spot');
    const lens = mesh(disc(0.026, 20, 0.124).applyMatrix4(place), nightEmissive(M, 'spot:emisor', 0xe8e4da, 0xffd7a0), { cast: false, receive: false, name: 'spot:lente' });
    lens.userData.emiBase = 6;
    g.add(lens);
    const lp = V3(0, 0.124, 0).applyMatrix4(place), tp = lp.clone().addScaledVector(dir, 6);
    g.userData = {
      kind: 'gardenSpot', size: { w: 0.08, h: +(lp.y + 0.02).toFixed(3), d: 0.08 }, aim: [dir.x, dir.y, dir.z], night: null,
      lights: [{ type: 'spot', pos: [lp.x, lp.y, lp.z], target: [tp.x, tp.y, tp.z], color: '#ffd7a0', intensity: 45, distance: 14, angle: 0.42, penumbra: 0.55, decay: 1.6, day: 0, night: 1 }],
    };
    return g;
  }));
}

// =====================================================================
// VEGETACIÓN
// =====================================================================

/**
 * Cerco vivo de ligustro podado: volumen de caja con aristas redondeadas (base recta), leve talud y
 * ruido de poda (material del follaje de M con sombreado por vértice) + tarjetas de hojas instanciadas
 * que rompen la silueta. Largo w sobre X, alto h, espesor d (Z).
 */
export function makeHedge(M, { w = 3, h = 1.2, d = 0.6, seed = 35 } = {}) {
  const W = clamp(num(w, 3), 0.3, 30), H = clamp(num(h, 1.2), 0.25, 4), D = clamp(num(d, 0.6), 0.2, 3), sd = num(seed, 35);
  return cached(M, keyOf('hedge', { W, H, D, sd }), () => {
    const g = new THREE.Group(); g.name = 'cercoVivo';
    const r = rng(sd), nz = noise3(sd + 5), hx = W / 2, hz = D / 2, R = Math.min(0.15, D * 0.3, H * 0.3);
    // forma: proyección sobre una caja redondeada + talud + desplazamiento de poda a lo largo de la normal
    const shape = (x, y, z) => {
      const qx = clamp(x, -hx + R, hx - R), qy = clamp(y, 0, H - R), qz = clamp(z, -hz + R, hz - R);
      let nx = x - qx, ny = y - qy, nzz = z - qz;
      const l = Math.hypot(nx, ny, nzz);
      if (l < 1e-9) { nx = 0; ny = 1; nzz = 0; } else { nx /= l; ny /= l; nzz /= l; }
      const tap = 1 - 0.08 * clamp(y / H, 0, 1);
      const px = qx + nx * R, py = qy + ny * R, pz = (qz + nzz * R) * tap;
      const dsp = 0.02 * nz(px * 2.3, py * 2.3, pz * 2.3) + 0.01 * nz(px * 7.1 + 3.3, py * 7.1, pz * 7.1) - 0.006;
      return [px + nx * dsp, py + ny * dsp, pz + nzz * dsp, nx, ny, nzz];
    };
    const gc = (a, b, i, n) => (i === 0 ? a : i === n ? b : a + ((b - a) * i) / n); // extremos exactos (costuras sin grietas)
    const nu = Math.max(2, Math.round(W / 0.09)), nv = Math.max(2, Math.round(H / 0.09)), nw = Math.max(2, Math.round(D / 0.09));
    const pos = [], uv = [], col = [], idx = [];
    const face = (n1, n2, f) => { // f(i, j) → [x, y, z, u, v]; recorrido con U × V hacia afuera
      const base = pos.length / 3;
      for (let j = 0; j <= n2; j++) for (let i = 0; i <= n1; i++) {
        const [x, y, z, u, v] = f(i, j), s = shape(x, y, z);
        pos.push(s[0], s[1], s[2]); uv.push(u, v);
        const k = (0.5 + 0.42 * sstep(-0.05, H * 0.9, s[1])) * (0.86 + 0.2 * (nz(s[0] * 4, s[1] * 4, s[2] * 4) * 0.5 + 0.5));
        col.push(k, k * 1.02, k * 0.96); // sombreado: más oscuro abajo y en los huecos del ruido
      }
      for (let j = 0; j < n2; j++) for (let i = 0; i < n1; i++) { const a = base + j * (n1 + 1) + i, b = a + 1, c = a + n1 + 1, e = c + 1; idx.push(a, b, e, a, e, c); }
    };
    face(nu, nv, (i, j) => { const x = gc(-hx, hx, i, nu), y = gc(0, H, j, nv); return [x, y, hz, x, y]; });      // +Z
    face(nu, nv, (i, j) => { const x = gc(hx, -hx, i, nu), y = gc(0, H, j, nv); return [x, y, -hz, -x, y]; });    // -Z
    face(nw, nv, (i, j) => { const z = gc(hz, -hz, i, nw), y = gc(0, H, j, nv); return [hx, y, z, -z, y]; });     // +X
    face(nw, nv, (i, j) => { const z = gc(-hz, hz, i, nw), y = gc(0, H, j, nv); return [-hx, y, z, z, y]; });     // -X
    face(nu, nw, (i, j) => { const x = gc(-hx, hx, i, nu), z = gc(hz, -hz, j, nw); return [x, H, z, x, -z]; });   // arriba
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    // promediar normales en las costuras entre caras (vértices repetidos en la misma posición)
    {
      const p = geo.attributes.position, n = geo.attributes.normal, acc = new Map();
      const key = (i) => `${Math.round(p.getX(i) * 1e5)},${Math.round(p.getY(i) * 1e5)},${Math.round(p.getZ(i) * 1e5)}`;
      for (let i = 0; i < p.count; i++) { const k = key(i); const a = acc.get(k) || [0, 0, 0]; a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i); acc.set(k, a); }
      for (let i = 0; i < p.count; i++) { const a = acc.get(key(i)), l = Math.hypot(a[0], a[1], a[2]) || 1; n.setXYZ(i, a[0] / l, a[1] / l, a[2] / l); }
    }
    const bodyM = own(M, 'cerco:cuerpo', () => {
      const f = M && M.foliage && M.foliage.map ? M.foliage.map : null;
      return new THREE.MeshStandardMaterial({ map: f, color: f ? 0xffffff : 0x40632c, vertexColors: true, roughness: 0.9, metalness: 0 });
    });
    g.add(mesh(geo, bodyM, { name: 'cerco:volumen' }));
    // hojas: tarjetas sobre la superficie, repartidas por área (sin la franja pegada al suelo)
    const leafM = own(M, 'cerco:hojas', () => {
      const T = texCached('hojas', genLeafCard);
      return new THREE.MeshStandardMaterial({ map: T ? T.map : null, alphaMap: T ? T.alphaMap : null, alphaTest: T ? 0.45 : 0, side: THREE.DoubleSide, roughness: 0.62, metalness: 0, color: T ? 0xffffff : 0x3d6a2c });
    });
    const faces = [[W * H, (u, v) => [lerp(-hx, hx, u), v * H, hz]], [W * H, (u, v) => [lerp(-hx, hx, u), v * H, -hz]],
      [D * H, (u, v) => [hx, v * H, lerp(-hz, hz, u)]], [D * H, (u, v) => [-hx, v * H, lerp(-hz, hz, u)]], [W * D, (u, v) => [lerp(-hx, hx, u), H, lerp(-hz, hz, v)]]];
    const area = faces.reduce((s, f) => s + f[0], 0), N = Math.round(area * 125), mats = [], cols = [];
    const nn = V3(), t1 = V3(), t2 = V3(), rv = V3(), leafBase = new THREE.Color('#ffffff');
    for (let k = 0; k < N; k++) {
      let q = r() * area, f = faces[0];
      for (const ff of faces) { if (q < ff[0]) { f = ff; break; } q -= ff[0]; }
      const [x, y, z] = f[1](r(), r());
      if (y < 0.09) continue; // que las tarjetas no se metan en el césped
      const s = shape(x, y, z);
      nn.set(s[3] + (r() - 0.5) * 0.9, s[4] + (r() - 0.5) * 0.9, s[5] + (r() - 0.5) * 0.9).normalize();
      rv.set(r() - 0.5, r() - 0.5, r() - 0.5);
      t1.crossVectors(nn, rv); if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0); t1.normalize();
      t2.crossVectors(nn, t1).normalize();
      const sc = 0.1 + 0.07 * r();
      mats.push(new THREE.Matrix4().makeBasis(t1.clone().multiplyScalar(sc), t2.clone().multiplyScalar(sc), nn.clone()).setPosition(s[0] + s[3] * 0.012, s[1] + s[4] * 0.012, s[2] + s[5] * 0.012));
      const kk = (0.62 + 0.38 * sstep(0, H, s[1])) * (0.85 + 0.3 * r());
      cols.push(tone(leafBase, kk, (r() - 0.5) * 0.1 + (s[4] > 0.7 ? 0.05 : 0)));
    }
    const im = instanced(new THREE.PlaneGeometry(1, 1), leafM, mats, cols, { name: 'cerco:hojas' });
    if (im) g.add(im);
    g.userData = { kind: 'hedge', size: { w: W, h: H, d: D }, leaves: mats.length };
    return g;
  });
}

// Mata de gramínea ornamental (tipo Pennisetum): hojas arqueadas verde → pajizo y plumas en varas.
function grassClumpGeo(seed, Hc) {
  const r = rng(seed), parts = [];
  const cBase = new THREE.Color('#33502a'), cMid = new THREE.Color('#6d8b40'), cTip = new THREE.Color('#cdbd8c');
  for (let b = 0; b < 36; b++) {
    const a = r() * TAU, el = 1.1 + r() * 0.4, len = Hc * (0.5 + 0.45 * r()), wid = 0.007 + r() * 0.004;
    const bx = Math.cos(a) * 0.035 * r(), bz = Math.sin(a) * 0.035 * r(), ca = Math.cos(a), sa = Math.sin(a), ce = Math.cos(el), se = Math.sin(el);
    const n = 4, pos = [], col = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, ww = wid * (1 - 0.9 * t), horiz = len * (ce * t + 0.16 * t * t), vert = len * (se * t - 0.2 * t * t);
      const px = bx + ca * horiz, pz = bz + sa * horiz;
      pos.push(px - sa * ww, vert, pz + ca * ww, px + sa * ww, vert, pz - ca * ww);
      const c = t < 0.55 ? mixColor(cBase, cMid, t / 0.55) : mixColor(cMid, cTip, (t - 0.55) / 0.45);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    for (let i = 0; i < n; i++) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    bg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    bg.setIndex(idx);
    bg.computeVertexNormals();
    parts.push(bg);
  }
  for (let p = 0; p < 8; p++) {
    const a = r() * TAU, el = 1.2 + r() * 0.28, len = Hc * (0.85 + 0.25 * r());
    const top = V3(Math.cos(a) * Math.cos(el) * len, Math.sin(el) * len, Math.sin(a) * Math.cos(el) * len);
    parts.push(tint(cylBetween(V3(0, 0, 0), top, 0.002, 0.0015, 3), new THREE.Color('#7d8a4a')));
    const pl = lathe([[0, 0], [0.012, 0.025], [0.016, 0.07], [0.011, 0.12], [0, 0.14]], 5);
    _q.setFromUnitVectors(UP, top.clone().normalize());
    pl.applyQuaternion(_q).translate(top.x, top.y, top.z);
    parts.push(tint(pl, tone(new THREE.Color('#cbb894'), 0.9 + 0.2 * r())));
  }
  return mergeKeep(parts, true);
}

/**
 * Cantero de gramíneas ornamentales (~1 m): matas instanciadas en tresbolillo sobre mantillo, con
 * borde de chapa corten. w × d en planta (largo sobre X).
 */
export function makeTallGrasses(M, { w = 2, d = 0.6, seed = 37 } = {}) {
  const W = clamp(num(w, 2), 0.3, 20), D = clamp(num(d, 0.6), 0.2, 5), sd = num(seed, 37);
  return cached(M, keyOf('grasses', { W, D, sd }), () => {
    const g = new THREE.Group(); g.name = 'gramineas';
    const r = rng(sd), B = new Bin();
    B.add(box(W + 0.12, 0.02, D + 0.12, 0, 0.01, 0), mat(M, 'dirt', 0x5a4632));
    const corten = mat(M, 'steelRusty', 0x7a4a2e);
    for (const sz of [-1, 1]) B.add(box(W + 0.13, 0.07, 0.004, 0, 0.025, sz * (D / 2 + 0.063)), corten);
    for (const sx of [-1, 1]) B.add(box(0.004, 0.07, D + 0.13, sx * (W / 2 + 0.063), 0.025, 0), corten);
    B.build(g, 'cantero', { cast: false });
    const rows = Math.max(1, Math.round(D / 0.32)), colsN = Math.max(1, Math.round(W / 0.34)), mats = [], cols = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < colsN; i++) {
      const x = -W / 2 + ((i + 0.5 + (j % 2 ? 0.25 : -0.25) * (colsN > 1 ? 1 : 0)) * W) / colsN + (r() - 0.5) * 0.06;
      const z = -D / 2 + ((j + 0.5) * D) / rows + (r() - 0.5) * 0.05;
      mats.push(mtx(clamp(x, -W / 2 + 0.05, W / 2 - 0.05), 0.018, z, 0, r() * TAU, 0, 0.8 + r() * 0.35));
      cols.push(tone(WHITE, 0.88 + 0.22 * r(), (r() - 0.5) * 0.08));
    }
    const im = instanced(grassClumpGeo(sd, 1.0), grassMat(M), mats, cols, { name: 'gramineas:matas' });
    if (im) g.add(im);
    g.userData = { kind: 'tallGrasses', size: { w: W + 0.13, h: 1.15, d: D + 0.13 }, clumps: mats.length };
    return g;
  });
}

// =====================================================================
// SENDA DE LAJAS Y DUCHA
// =====================================================================

// Laja partida: contorno poligonal irregular (6–8 vértices sobre una superelipse a × b, con lados
// rectos), tapa apenas abombada, canto biselado y faldón enterrado 3 cm. Geometría indexada (normales
// suaves); UV planas en metros; tono por piedra.
function stoneGeo(cx, cz, ang, a, b, r, col) {
  const NS = 24, ca = Math.cos(ang), sa = Math.sin(ang), ph = r() * TAU;
  const sup = (th) => { const c = Math.abs(Math.cos(th)), s = Math.abs(Math.sin(th)); return Math.pow(Math.pow(c / a, 4) + Math.pow(s / b, 4), -0.25); };
  const nC = 6 + Math.floor(r() * 3), C = [];
  for (let k = 0; k < nC; k++) { const th = ((k + (r() - 0.5) * 0.6) / nC) * TAU, rr = sup(th) * (0.86 + 0.22 * r()); C.push([Math.cos(th) * rr, -Math.sin(th) * rr]); }
  // contorno: NS puntos repartidos sobre los lados según su largo (orden angular creciente)
  const len = C.map((p, k) => Math.hypot(C[(k + 1) % nC][0] - p[0], C[(k + 1) % nC][1] - p[1])), per = len.reduce((s, v) => s + v, 0), O = [];
  let acc = 0;
  for (let k = 0; k < nC; k++) {
    const p = C[k], q = C[(k + 1) % nC], m = k === nC - 1 ? NS - O.length : Math.max(1, Math.round(((acc + len[k]) / per) * NS) - O.length);
    for (let i = 0; i < m; i++) O.push([lerp(p[0], q[0], i / m), lerp(p[1], q[1], i / m)]);
    acc += len[k];
  }
  const RINGS = [[0.55, 0.017], [0.9, 0.013], [1.0, 0.006], [1.03, -0.03]]; // [fracción del contorno, altura]
  const uo = r() * 2, vo = r() * 2, pos = [cx, 0.0185, cz], uv = [cx + uo, -cz + vo], idx = [];
  for (const [f, y] of RINGS) {
    for (let j = 0; j < NS; j++) {
      const lx = O[j][0] * f, lz = O[j][1] * f, x = cx + lx * ca - lz * sa, z = cz + lx * sa + lz * ca;
      const bump = y > 0.01 ? 0.0015 * Math.sin((j / NS) * TAU * 3 + ph) : 0;
      pos.push(x, y + bump, z); uv.push(x + uo, -z + vo);
    }
  }
  for (let j = 0; j < NS; j++) idx.push(0, 1 + j, 1 + ((j + 1) % NS));
  for (let k = 0; k < RINGS.length - 1; k++) for (let j = 0; j < NS; j++) {
    const a0 = 1 + k * NS + j, b0 = 1 + k * NS + ((j + 1) % NS), c0 = a0 + NS, d0 = b0 + NS;
    idx.push(a0, c0, d0, a0, d0, b0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return tint(g, col);
}

/**
 * Senda de lajas sobre el césped. points = polilínea [[x, z], ...] en coordenadas locales; las lajas
 * (≈ size de ancho, 78 % de largo en el sentido de la marcha) se reparten cada ~65 cm a lo largo de
 * ella, con giro y corrimiento leves. Sobresalen 1,5 cm del césped. Origen = piso.
 */
export function makeSteppingStones(M, { points = [[0, 0], [0, 1.2]], size = 0.6, seed = 36 } = {}) {
  const pts = (Array.isArray(points) && points.length ? points : [[0, 0]]).map((p) => [num(p && p[0], 0), num(p && p[1], 0)]);
  const S = clamp(num(size, 0.6), 0.2, 1.5), sd = num(seed, 36);
  return cached(M, keyOf('stones', { pts, S, sd }), () => {
    const g = new THREE.Group(); g.name = 'sendaLajas';
    const r = rng(sd), cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const Lt = cum[cum.length - 1], along = S * 0.78, step = Math.max(S * 1.05, along + 0.14);
    const n = Lt < 1e-6 ? 1 : Math.max(2, Math.round(Lt / step) + 1), geos = [];
    for (let k = 0; k < n; k++) {
      const s = n === 1 ? 0 : (k * Lt) / (n - 1);
      let i = 1;
      while (i < pts.length - 1 && cum[i] < s) i++;
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[Math.min(pts.length - 1, i)], seg = Math.max(1e-6, (cum[i] || 0) - (cum[i - 1] || 0));
      const t = pts.length > 1 ? clamp((s - (cum[i - 1] || 0)) / seg, 0, 1) : 0;
      const tx = p1[0] - p0[0], tz = p1[1] - p0[1], tl = Math.hypot(tx, tz) || 1;
      const x = lerp(p0[0], p1[0], t) + (-tz / tl) * (r() - 0.5) * 0.06, z = lerp(p0[1], p1[1], t) + (tx / tl) * (r() - 0.5) * 0.06;
      const ang = Math.atan2(tz, tx) + (r() - 0.5) * 0.35; // eje local X = sentido de la marcha
      const col = tone(WHITE, 0.82 + 0.3 * r(), (r() - 0.5) * 0.14);
      geos.push(stoneGeo(x, z, ang, (along / 2) * (0.92 + 0.16 * r()), (S / 2) * (0.92 + 0.14 * r()), r, col));
    }
    const geo = mergeKeep(geos, true);
    g.add(mesh(geo, lajaMat(M), { cast: false, receive: true, name: 'lajas' }));
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    g.userData = { kind: 'steppingStones', size: { w: bb.max.x - bb.min.x, h: 0.02, d: bb.max.z - bb.min.z }, count: n };
    return g;
  });
}

/**
 * Ducha de jardín: columna de acero negro con brazo curvo y flor de lluvia Ø 25 cm, mezcladora con
 * palanca y canilla lavapiés, sobre una tarima de lapacho de 0,9 × 0,9 con juntas de desagote.
 * El usuario se para del lado +Z mirando a la columna (atrás, en -Z).
 */
export function makeOutdoorShower(M) {
  return cached(M, 'shower', () => {
    const g = new THREE.Group(); g.name = 'duchaJardin';
    const wood = woodMat(M, 'lapacho'), steel = mat(M, 'steelBlack', 0x1b1c1e, { metalness: 0.5, roughness: 0.5 }), r = rng(38), B = new Bin();
    const PW = 0.9, PH = 0.075, BT = 0.022, GAP = 0.008;
    const off = () => ({ u: r() * 3.2, v: r() * 0.8 }), tb = () => tone(WHITE, 0.84 + 0.26 * r(), (r() - 0.5) * 0.08);
    for (const x of [-0.38, 0, 0.38]) B.add(woodPiece(PW - 0.04, PH - BT, 0.045, 'z', 0, off()).translate(x, (PH - BT) / 2, 0), wood, tone(WHITE, 0.5), true);
    const n = 6, bw = (PW - (n - 1) * GAP) / n;
    for (let i = 0; i < n; i++) B.add(woodPiece(PW, BT, bw, 'x', 0.003, off()).translate(0, PH - BT / 2, -PW / 2 + bw / 2 + i * (bw + GAP)), wood, tb(), true);
    const zc = -PW / 2 + 0.1, top = 2.12;
    B.add(cylY(0.05, 0.055, PH, PH + 0.012, 20, 0, zc), steel);
    B.add(cylY(0.022, 0.022, PH, top, 16, 0, zc), steel);
    B.add(tubePath(crPts([[0, top - 0.05, zc], [0, top + 0.06, zc + 0.02], [0, top + 0.1, zc + 0.12], [0, top + 0.1, zc + 0.4]], 10), 0.016, 12), steel);
    const hz = zc + 0.4;
    B.add(cylY(0.125, 0.125, top + 0.06, top + 0.074, 32, 0, hz), steel);
    B.add(cylY(0.018, 0.018, top + 0.074, top + 0.1, 12, 0, hz), steel);
    // mezcladora con palanca y canilla lavapiés
    B.add(new THREE.CylinderGeometry(0.03, 0.03, 0.07, 16).rotateX(PI / 2).translate(0, 1.05, zc + 0.05), steel);
    B.add(tf(box(0.014, 0.11, 0.014), [0, 1.1, zc + 0.095], [0.55, 0, 0]), steel);
    B.add(tubePath(crPts([[0, 0.42, zc], [0, 0.43, zc + 0.08], [0, 0.4, zc + 0.13]], 8), 0.009, 10), steel);
    B.add(new THREE.CylinderGeometry(0.018, 0.018, 0.03, 12).rotateX(PI / 2).translate(0, 0.47, zc + 0.03), steel);
    B.build(g, 'ducha');
    g.userData = { kind: 'outdoorShower', size: { w: PW, h: top + 0.1, d: PW }, headPosition: V3(0, top + 0.06, hz) };
    return g;
  });
}

// =====================================================================
// CASCADA, HAMACA PARAGUAYA Y MESITA
// =====================================================================
// Lámina que cae y espuma: transparentes, el mismo dibujo da color y alfa (un solo offset para animar).
const sheetMat = (M) => own(M, 'cascada:lamina', () => {
  const T = texCached('cascada:lamina', genWaterSheet);
  return new THREE.MeshStandardMaterial({ color: 0xe8fbff, map: T, alphaMap: T, transparent: true, opacity: T ? 0.92 : 0.55, roughness: 0.06, metalness: 0,
    envMapIntensity: 1.5, side: THREE.DoubleSide, depthWrite: false, emissive: 0xa8e4f5, emissiveIntensity: 0, vertexColors: true });
});
const foamMat = (M) => own(M, 'cascada:espuma', () => {
  const T = texCached('cascada:espuma', genFoam);
  return new THREE.MeshStandardMaterial({ color: 0xf4fbfc, map: T, alphaMap: T, transparent: true, opacity: T ? 0.95 : 0.4, roughness: 0.75, metalness: 0,
    depthWrite: false, side: THREE.DoubleSide, vertexColors: true });
});
// Color RGBA por vértice (blanco) con alfa = fn(i): three multiplica la opacidad por el alfa del vértice.
function rgbaAttr(geo, alphaOf) {
  const n = geo.attributes.position.count, a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { a[i * 4] = 1; a[i * 4 + 1] = 1; a[i * 4 + 2] = 1; a[i * 4 + 3] = clamp(alphaOf(i), 0, 1); }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 4));
  return geo;
}

/**
 * Cascadita para un extremo de la pileta: muro bajo (w × h, 40 cm de espesor) de lajas apiladas con
 * juntas y labio de laja ('stone'), o muro liso de microcemento con remate atérmico y pico de acero
 * inoxidable tipo scupper ('modern'). Del labio sale una lámina de agua con trayectoria balística que
 * cae hasta y = -0,08 (~0,6 m hacia +Z), con espuma y salpicadura al pie.
 * Origen = centro del pie del muro sobre el borde de la pileta, en y = 0 (el mismo nivel que el origen
 * de makePool: la espuma queda justo sobre su agua); el muro ocupa z ∈ [-0,4, 0].
 * userData: update(t) (lámina que baja y espuma que deriva), lights (LED lineal bajo el labio, de noche),
 * spout { y, z, width }, landingZ, night.
 */
export function makeWaterfall(M, { w = 1.6, h = 1.1, style = 'stone', seed = 39 } = {}) {
  const W = clamp(num(w, 1.6), 0.5, 6), H = clamp(num(h, 1.1), 0.4, 3), modern = style === 'modern', sd = num(seed, 39);
  return attachNight(cached(M, keyOf('waterfall', { W, H, modern, sd }), () => {
    const g = new THREE.Group(); g.name = 'cascada';
    const r = rng(sd), B = new Bin(), WD = 0.4, WY = -0.08;
    const yl = H - (modern ? 0.24 : 0.17), zl = modern ? 0.17 : 0.12, sw = modern ? Math.min(W * 0.45, 0.6) : Math.min(W - 0.3, 0.9), v0 = modern ? 1.35 : 1.15;
    if (modern) {
      const steel = mat(M, 'stainless', 0xb9bcbf, { metalness: 1, roughness: 0.3 });
      B.add(rbox(W, H - 0.04, WD, 0.01, 0, (H - 0.04) / 2, -WD / 2, 1), mat(M, 'microcemento', 0x4b4c4f));
      B.add(rbox(W + 0.04, 0.04, WD + 0.04, 0.006, 0, H - 0.02, -WD / 2, 1), bordeMat(M), tone(WHITE, 0.97));
      // pico rectangular de acero: piso (labio), techo, laterales y fondo oscuro de la boca
      const x0 = -sw / 2 - 0.012, x1 = sw / 2 + 0.012;
      B.add(boxMM(x0, yl - 0.012, -0.04, x1, yl, zl), steel);
      B.add(boxMM(x0, yl + 0.036, -0.04, x1, yl + 0.048, zl), steel);
      for (const sx of [-1, 1]) B.add(boxMM(sx > 0 ? sw / 2 : x0, yl, -0.04, sx > 0 ? x1 : -sw / 2, yl + 0.036, zl), steel);
      B.add(boxMM(-sw / 2, yl, -0.045, sw / 2, yl + 0.036, -0.03), mat(M, 'plasticBlack', 0x161617));
    } else {
      const lj = lajaMat(M), slab = (x0, y0, z0, x1, y1, z1) => B.add(boxMM(x0, y0, z0, x1, y1, z1), lj, tone(WHITE, 0.72 + 0.4 * r(), (r() - 0.5) * 0.16));
      B.add(box(W - 0.04, H - 0.05, WD - 0.04, 0, (H - 0.05) / 2, -WD / 2), lj, tone(WHITE, 0.32)); // núcleo: lo que se ve en las juntas
      // hiladas de lajas: frente y dorso a lo largo de X, costados (entre ambos) a lo largo de Z
      for (let y = 0; y < H - 0.1;) {
        const th = Math.min(0.04 + r() * 0.05, H - 0.06 - y), y0 = y + 0.003, y1 = y + th - 0.003;
        for (const zf of [0, -WD]) {
          for (let x = -W / 2; x < W / 2 - 0.02;) {
            const L = Math.min(W / 2 - x, 0.14 + r() * 0.3), p = 0.004 + r() * 0.018, s = zf === 0 ? 1 : -1;
            slab(x + 0.004, y0, zf - s * 0.08 + s * p, x + L - 0.004, y1, zf + s * p);
            x += L;
          }
        }
        for (const sx of [-1, 1]) {
          for (let z = -WD + 0.08; z < -0.1;) {
            const L = Math.min(-0.08 - z, 0.12 + r() * 0.2), p = 0.004 + r() * 0.015;
            slab(sx > 0 ? W / 2 - 0.08 + p : -W / 2 - p, y0, z + 0.004, sx > 0 ? W / 2 + p : -W / 2 + 0.08 - p, y1, z + L - 0.004);
            z += L;
          }
        }
        y += th;
      }
      // coronamiento de lajas grandes y labio saliente por donde vierte el agua
      for (let x = -W / 2 - 0.03; x < W / 2 + 0.02;) {
        const L = Math.min(W / 2 + 0.03 - x, 0.35 + r() * 0.3);
        slab(x + 0.003, H - 0.055, -WD - 0.03, x + L - 0.003, H, 0.03);
        x += L;
      }
      slab(-sw / 2 - 0.05, yl - 0.04, -0.16, sw / 2 + 0.05, yl, zl);
    }
    B.build(g, 'cascada');
    // lámina: trayectoria balística desde el labio (z = zl, y = yl) hasta el agua; se angosta y los
    // bordes se adelantan un poco al caer. UV: u = x, v = -(recorrido) en metros.
    const tF = Math.sqrt((2 * (yl - WY)) / 9.81), NSG = 16, NX = 6, pos = [], uv = [], al = [], idx = [];
    let s = 0, pz = zl, py = yl;
    for (let i = 0; i <= NSG; i++) {
      const t = (i / NSG) * tF, z = zl + v0 * t, y = yl - 4.905 * t * t, k = i / NSG;
      s += Math.hypot(z - pz, y - py); pz = z; py = y;
      const half = (sw / 2) * (1 - 0.08 * k);
      for (let j = 0; j <= NX; j++) {
        const f = (j / NX) * 2 - 1, x = f * half;
        pos.push(x, Math.max(WY, y - 0.02 * f * f * k), z - 0.012 * f * f * k); uv.push(x, -s);
        al.push((1 - 0.4 * Math.pow(k, 1.5)) * (1 - 0.55 * Math.pow(Math.abs(f), 6))); // lámina continua arriba, se abre abajo
      }
    }
    for (let i = 0; i < NSG; i++) for (let j = 0; j < NX; j++) { const a = i * (NX + 1) + j, b = a + NX + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    // película de agua sobre el labio (continúa la misma textura)
    const fb = pos.length / 3, zBack = modern ? -0.03 : -0.12, yF = yl + 0.002;
    for (const z of [zBack, zl]) for (const x of [-sw / 2, sw / 2]) { pos.push(x, yF, z); uv.push(x, zl - z); al.push(0.85); }
    idx.push(fb, fb + 2, fb + 1, fb + 1, fb + 2, fb + 3);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    sg.setIndex(idx);
    sg.computeVertexNormals();
    rgbaAttr(sg, (i) => al[i]);
    const sheet = mesh(sg, sheetMat(M), { cast: false, receive: false, name: 'cascada:lamina' });
    sheet.userData.emiBase = 0.9; // de noche la ilumina el LED del labio
    sheet.renderOrder = 2;
    g.add(sheet);
    // espuma al pie (elipse sobre el agua) y salpicadura (dos tarjetas verticales cruzadas)
    const zL = zl + v0 * tF, fx = sw / 2 + 0.18, fz = 0.3, fg = disc(1, 24, 0);
    fg.scale(fx, 1, fz).translate(0, WY + 0.004, zL + 0.04);
    worldUV(fg);
    rgbaAttr(fg, (i) => (i === 0 ? 1 : 0)); // espuma densa en el centro que se desvanece hacia el borde
    const sp1 = new THREE.PlaneGeometry(sw + 0.1, 0.13).translate(0, WY + 0.065, zL);
    const sp2 = new THREE.PlaneGeometry(sw * 0.8, 0.1).rotateY(0.35).translate(0, WY + 0.05, zL + 0.05);
    for (const sp of [sp1, sp2]) { worldUV(sp); const p = sp.attributes.position; rgbaAttr(sp, (i) => (p.getY(i) < WY + 0.03 ? 0.9 : 0)); }
    const foam = mesh(mergeKeep([fg, sp1, sp2], true), foamMat(M), { cast: false, receive: false, name: 'cascada:espuma' });
    foam.renderOrder = 3;
    g.add(foam);
    const ST = sheet.material.map, FT = foam.material.map;
    g.userData = {
      kind: 'waterfall', size: { w: W, h: H, d: WD + zL + fz }, style: modern ? 'modern' : 'stone', night: null,
      spout: { y: yl, z: zl, width: sw }, landingZ: zL, waterY: WY,
      lights: [{ type: 'rect', pos: [0, yl - 0.03, zl - 0.03], width: sw, height: 0.025, target: [0, WY, zL], color: '#cfeeff', intensity: 10, day: 0, night: 1 }],
      // la lámina baja a ~2,3 m/s y la espuma deriva lentamente (texturas compartidas)
      update: (t) => {
        const tt = num(t, 0);
        if (ST) ST.offset.set(0, fract(tt * 1.9));
        if (FT) FT.offset.set(fract(tt * 0.031), fract(-tt * 0.067));
      },
    };
    return g;
  }));
}

const HAMMOCK_COLORS = ['#c0392b', '#f1c40f', '#27ae60', '#2980b9', '#8e44ad'];
// Balanceo: rota el pivote (eje de los anclajes, en y = 1,7) — se re-engancha en cada clon.
function bindHammock(g) {
  let piv = null;
  g.traverse((o) => { if (o.name === 'hamaca:pivote') piv = o; });
  if (piv) g.userData.update = (t) => { piv.rotation.x = num(g.userData.swing, 0) * Math.sin((TAU * num(t, 0)) / 1.9); };
  return g;
}

/**
 * Hamaca paraguaya de algodón tejido a rayas (colores `colors`, a lo largo), con flecos de macramé en
 * los bordes y cordones (brazos) que se juntan en una gaza en cada anclaje. Anclajes en x = ±span/2,
 * y = 1,7 m; origen = punto medio entre ellos, en el piso. La tela cuelga en catenaria (sag = flecha
 * del centro respecto de las cabeceras), se abre en el medio como un canoa y pliega cerca de los
 * extremos. userData.update(t): balanceo suave (userData.swing rad, 0 = quieta).
 */
export function makeHammock(M, { span = 3.2, sag = 0.55, colors = HAMMOCK_COLORS, seed = 40 } = {}) {
  const SP = clamp(num(span, 3.2), 1.6, 6), SG = clamp(num(sag, 0.55), 0.1, 1.1), sd = num(seed, 40);
  const cols = (Array.isArray(colors) && colors.length ? colors : HAMMOCK_COLORS).slice(0, 12).map((c) => '#' + safeColor(c, '#c0392b').getHexString());
  return bindHammock(cached(M, keyOf('hammock', { SP, SG, cols, sd }), () => {
    const g = new THREE.Group(); g.name = 'hamaca';
    const piv = new THREE.Group(); piv.name = 'hamaca:pivote'; piv.position.set(0, 1.7, 0); g.add(piv);
    const r = rng(sd), AY = 1.7, ax = SP / 2, Lc = clamp(ax - 0.55, 0.45, 1.3), yE = AY - 0.45, Wm = 0.86;
    const ca = 1.4, chA = Math.cosh(ca) - 1, ph = r() * TAU;
    const yc = (s) => yE - (SG * (Math.cosh(ca) - Math.cosh(ca * s))) / chA;
    const halfW = (s) => 0.07 + (Wm / 2 - 0.07) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(s), 2.2)), 0.85);
    // punto de la tela (s: a lo largo -1..1, t: a lo ancho -1..1), relativo al pivote
    const P = (s, t) => {
      const fold = 0.018 * Math.pow(Math.abs(s), 3) * Math.sin(t * PI * 5 + s * 2 + ph);
      return [s * Lc, yc(s) + 0.3 * (1 - s * s) * t * t + fold - AY, t * halfW(s)];
    };
    const key = cols.join(',');
    const clothM = own(M, 'hamaca:' + key, () => {
      const T = texCached('hamaca:' + key, () => genHammockCloth(cols));
      return new THREE.MeshPhysicalMaterial({ color: T ? 0xffffff : cols[0], map: T ? T.map : null, normalMap: T ? T.normalMap : null, normalScale: new THREE.Vector2(0.8, 0.8),
        roughness: 0.92, metalness: 0, sheen: 0.4, sheenRoughness: 0.8, sheenColor: new THREE.Color(0xffffff), side: THREE.DoubleSide });
    });
    const fringeM = own(M, 'hamaca:flecos', () => {
      const T = texCached('hamaca:flecos', genFringe);
      if (T) for (const t of [T.map, T.alphaMap]) { t.wrapS = THREE.RepeatWrapping; t.repeat.set(2, 1); t.needsUpdate = true; }
      return new THREE.MeshStandardMaterial({ color: T ? 0xffffff : 0xd8ccae, map: T ? T.map : null, alphaMap: T ? T.alphaMap : null, alphaTest: T ? 0.4 : 0, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
    });
    const cordM = own(M, 'cordel', () => new THREE.MeshStandardMaterial({ color: 0xd8ccb0, roughness: 0.95, metalness: 0 }));
    // tela: grilla 44 × 16 (UV: la textura cubre la hamaca entera, 2,3 × 1,5 m)
    const NS = 44, NT = 16, pos = [], uv = [], idx = [];
    for (let i = 0; i <= NS; i++) for (let j = 0; j <= NT; j++) {
      const s = (i / NS) * 2 - 1, t = (j / NT) * 2 - 1;
      pos.push(...P(s, t)); uv.push(((s + 1) / 2) * 2.3, ((t + 1) / 2) * 1.5);
    }
    for (let i = 0; i < NS; i++) for (let j = 0; j < NT; j++) { const a = i * (NT + 1) + j, b = a + NT + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    cg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    cg.setIndex(idx);
    cg.computeVertexNormals();
    piv.add(mesh(cg, clothM, { name: 'hamaca:tela' }));
    // flecos: tiras que cuelgan 21 cm de cada borde (de s = -0,86 a 0,86)
    const fpos = [], fuv = [], fidx = [], NF = 30;
    for (const sgn of [-1, 1]) {
      const base = fpos.length / 3;
      let u = 0, prev = null;
      for (let i = 0; i <= NF; i++) {
        const s = -0.86 + (1.72 * i) / NF, p = P(s, sgn);
        if (prev) u += Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
        prev = p;
        fpos.push(p[0], p[1], p[2], p[0], p[1] - 0.21, p[2] + sgn * 0.03 * (1 - s * s));
        fuv.push(u, 1, u, 0);
      }
      for (let i = 0; i < NF; i++) { const a = base + i * 2; fidx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fpos, 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute(fuv, 2));
    fg.setIndex(fidx);
    fg.computeVertexNormals();
    piv.add(mesh(fg, fringeM, { name: 'hamaca:flecos' }));
    // cabeceras (dobladillo), brazos de cordón hasta la gaza y gaza del anclaje
    const CB = new Bin();
    for (const sx of [-1, 1]) {
      const head = [], ring = V3(sx * (ax - 0.07), -0.04, 0);
      for (let j = 0; j <= 10; j++) head.push(V3(...P(sx, (j / 10) * 2 - 1)));
      CB.add(tubePath(head, 0.012, 8), cordM);
      for (let k = 0; k < 14; k++) CB.add(cylBetween(V3(...P(sx, (k / 13) * 2 - 1)), ring, 0.0028, 0.0028, 5), cordM);
      CB.add(cylBetween(ring, V3(sx * ax, 0, 0), 0.009, 0.009, 8), cordM);
      const loop = [];
      for (let k = 0; k <= 16; k++) { const a = (k / 16) * TAU; loop.push(V3(sx * ax + Math.cos(a) * 0.03, 0.02 + Math.sin(a) * 0.03, 0)); }
      CB.add(tubePath(loop, 0.006, 6, false), cordM);
    }
    CB.build(piv, 'hamaca:cordones');
    g.userData = { kind: 'hammock', size: { w: SP, h: 1.76, d: Wm + 0.1 }, anchors: [[-ax, AY, 0], [ax, AY, 0]], lowY: +(yE - SG).toFixed(3), swing: 0.03 };
    return g;
  }));
}

/**
 * Soporte de madera curvo para hamaca (para el pasto, lejos de los árboles): arco laminado de teca de
 * dos láminas en forma de medialuna (las puntas se curvan hacia adentro y arriba), apoyado en dos pies
 * transversales; de cada punta cuelga un gancho negro con la hamaca paraguaya (makeHammock).
 * Largo total ≈ span sobre X. userData.update(t) = balanceo de la hamaca.
 */
export function makeHammockStand(M, { span = 3.4, seed = 41 } = {}) {
  const SP = clamp(num(span, 3.4), 2.4, 6), sd = num(seed, 41);
  return bindHammock(cached(M, keyOf('hammockStand', { SP, sd }), () => {
    const g = new THREE.Group(); g.name = 'soporteHamaca';
    const teak = woodMat(M, 'teca'), steel = mat(M, 'steelBlack', 0x1b1c1e, { metalness: 0.5, roughness: 0.5 }), r = rng(sd), B = new Bin();
    const a = SP / 2 + 0.02, yC = 1.25, b = yC - 0.15, th = 0.61, HN = 0.11;
    const curve = [];
    for (let i = 0; i <= 56; i++) { const an = PI - th + (i / 56) * (PI + 2 * th); curve.push(V3(a * Math.cos(an), yC + b * Math.sin(an), 0)); }
    // barrido de sección rectangular de una curva plana (XY): HN en el plano, wz a lo largo de Z
    const sweepRect = (pts, wz, zc, col) => {
      const G = new GB(), n = pts.length, S = [0], T = [], N = [];
      for (let i = 0; i < n; i++) {
        const p0 = pts[Math.max(0, i - 1)], p1 = pts[Math.min(n - 1, i + 1)], t = V3().subVectors(p1, p0).normalize();
        T.push(t); N.push(V3(-t.y, t.x, 0));
        if (i) S.push(S[i - 1] + pts[i].distanceTo(pts[i - 1]));
      }
      const C = (i, sn, sz) => [pts[i].x + N[i].x * sn * HN / 2, pts[i].y + N[i].y * sn * HN / 2, zc + sz * wz / 2];
      for (let i = 0; i < n - 1; i++) {
        const j = i + 1, nI = [N[i].x, N[i].y, 0], nJ = [N[j].x, N[j].y, 0], mI = [-N[i].x, -N[i].y, 0], mJ = [-N[j].x, -N[j].y, 0];
        G.quad([C(i, 1, -1), C(j, 1, -1), C(j, 1, 1), C(i, 1, 1)], [nI, nJ, nJ, nI], [[S[i], 0], [S[j], 0], [S[j], wz], [S[i], wz]], col);
        G.quad([C(i, -1, -1), C(j, -1, -1), C(j, -1, 1), C(i, -1, 1)], [mI, mJ, mJ, mI], [[S[i], 0.2], [S[j], 0.2], [S[j], 0.2 + wz], [S[i], 0.2 + wz]], col);
        for (const sz of [-1, 1]) {
          const nz = [0, 0, sz];
          G.quad([C(i, -1, sz), C(j, -1, sz), C(j, 1, sz), C(i, 1, sz)], [nz, nz, nz, nz], [[S[i], 0.4], [S[j], 0.4], [S[j], 0.4 + HN], [S[i], 0.4 + HN]], col);
        }
      }
      for (const [i, sg] of [[0, -1], [n - 1, 1]]) {
        const nc = [T[i].x * sg, T[i].y * sg, 0];
        G.quad([C(i, -1, -1), C(i, 1, -1), C(i, 1, 1), C(i, -1, 1)], [nc, nc, nc, nc], [[0, 0], [HN, 0], [HN, wz], [0, wz]], col);
      }
      return G.geo();
    };
    for (const zc of [-0.0205, 0.0205]) B.add(sweepRect(curve, 0.039, zc, tone(WHITE, 0.92 + 0.12 * r(), (r() - 0.5) * 0.05)), teak, null, true);
    // pies transversales con taco de apoyo bajo el arco
    for (const sx of [-1, 1]) {
      const x = sx * 0.55, ya = yC - b * Math.sqrt(Math.max(0, 1 - (x / a) ** 2)) - HN / 2;
      B.add(woodPiece(0.9, 0.09, 0.08, 'z', 0.008, { u: r(), v: r() }).translate(x, 0.045, 0), teak, tone(WHITE, 0.9), true);
      B.add(box(0.07, ya - 0.08 + 0.02, 0.09, x, (0.08 + ya + 0.02) / 2, 0), teak, tone(WHITE, 0.85));
      for (const sz of [-1, 1]) B.add(box(0.07, 0.012, 0.06, x, 0.006, sz * 0.4), mat(M, 'rubberBlack', 0x161617));
    }
    // ganchos: varilla + argolla colgando de cada punta hasta y = 1,7 (anclaje de la hamaca)
    const hx = a * Math.cos(th), tipY = yC + b * Math.sin(th);
    for (const sx of [-1, 1]) {
      B.add(cylBetween(V3(sx * hx, tipY - HN / 2 + 0.01, 0), V3(sx * hx, 1.735, 0), 0.006, 0.006, 8), steel);
      const loop = [];
      for (let k = 0; k <= 16; k++) { const an = (k / 16) * TAU; loop.push(V3(sx * hx + Math.cos(an) * 0.022, 1.715 + Math.sin(an) * 0.022, 0)); }
      B.add(tubePath(loop, 0.005, 6, false), steel);
    }
    B.build(g, 'soporteHamaca');
    const ham = makeHammock(M, { span: 2 * hx, sag: 0.5, seed: sd + 1 });
    g.add(ham);
    g.userData = { kind: 'hammockStand', size: { w: 2 * a + 0.06, h: tipY + HN / 2, d: 0.9 }, anchors: [[-hx, 1.7, 0], [hx, 1.7, 0]], swing: 0.03 };
    return g;
  }));
}

/**
 * Mesita baja de exterior (para dejar un vaso junto a reposeras o hamacas): 'wood' (tapa redonda de teca
 * con canto redondeado y tres patas cónicas abiertas), 'concrete' (tambor de fibrocemento con cintura)
 * o 'metal' (bandeja de acero pintado con borde y patas de varilla con aro). Tapa a y = h.
 */
export function makeSideTable(M, { r = 0.25, h = 0.45, style = 'wood' } = {}) {
  const R = clamp(num(r, 0.25), 0.12, 0.6), H = clamp(num(h, 0.45), 0.25, 0.9), st = style === 'concrete' || style === 'metal' ? style : 'wood';
  return cached(M, keyOf('sideTable', { R, H, st }), () => {
    const g = new THREE.Group(); g.name = 'mesita';
    const B = new Bin(), legs = (mt, r0, r1, y1, rad, col) => {
      for (let k = 0; k < 3; k++) {
        const an = (k * TAU) / 3 + PI / 6, c = Math.cos(an), s = Math.sin(an);
        B.add(cylBetween(V3(c * r1, 0, s * r1), V3(c * r0, y1, s * r0), rad, rad * 0.75, 10), mt, col);
      }
    };
    if (st === 'wood') {
      const teak = woodMat(M, 'teca'), t = 0.026;
      B.add(lathe([[0, H - t], [R - 0.008, H - t], [R, H - t + 0.008], [R, H - 0.006], [R - 0.006, H], [0, H]], 40), teak, tone(WHITE, 1.02));
      legs(teak, R * 0.55, R * 0.82, H - t + 0.002, 0.019, tone(WHITE, 0.9));
      const yb = 0.13, rb = R * 0.82 - (R * 0.27 * yb) / (H - t);
      for (let k = 0; k < 3; k++) { // travesaños bajos entre patas
        const a0 = (k * TAU) / 3 + PI / 6, a1 = a0 + TAU / 3;
        B.add(cylBetween(V3(Math.cos(a0) * rb, yb, Math.sin(a0) * rb), V3(Math.cos(a1) * rb, yb, Math.sin(a1) * rb), 0.009, 0.009, 8), teak, tone(WHITE, 0.9));
      }
    } else if (st === 'concrete') {
      B.add(lathe([[0, 0], [R * 0.78, 0], [R * 0.8, 0.01], [R * 0.62, H * 0.3], [R * 0.48, H * 0.55], [R * 0.6, H * 0.8], [R * 0.97, H - 0.035],
        [R, H - 0.02], [R * 0.99, H - 0.004], [R * 0.95, H], [0, H]], 40), mat(M, 'concreteSmooth', 0xa9a59d));
    } else {
      const paint = own(M, 'aceroPintado', () => new THREE.MeshStandardMaterial({ color: 0x2a2b2d, metalness: 0.25, roughness: 0.55 }));
      B.add(lathe([[0, H - 0.012], [R - 0.004, H - 0.012], [R, H - 0.008], [R, H + 0.022], [R - 0.004, H + 0.025], [R - 0.008, H + 0.022], [R - 0.008, H - 0.004], [0, H - 0.004]], 40), paint);
      legs(paint, R * 0.62, R * 0.86, H - 0.01, 0.008);
      const ring = [], yr = 0.1, rr = R * 0.86 - (R * 0.24 * yr) / (H - 0.01);
      for (let k = 0; k <= 36; k++) { const an = (k / 36) * TAU; ring.push(V3(Math.cos(an) * rr, yr, Math.sin(an) * rr)); }
      B.add(tubePath(ring, 0.006, 6, false), paint);
    }
    B.build(g, 'mesita');
    g.userData = { kind: 'sideTable', size: { w: 2 * R, h: st === 'metal' ? H + 0.025 : H, d: 2 * R }, topY: st === 'metal' ? H - 0.004 : H, style: st };
    return g;
  });
}
