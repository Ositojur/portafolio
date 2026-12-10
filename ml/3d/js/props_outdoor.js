// =====================================================================
// props_outdoor.js — Fábricas de props 3D para la distribuidora + kiosco
// (la calle del frente, barrio San Vicente, Córdoba): mobiliario de terraza,
// iluminación decorativa, vegetación, vehículos, personas y equipamiento urbano.
//
// CONVENCIONES
//  · Metros, Y arriba. Cada fábrica devuelve un THREE.Group con origen en el PISO,
//    en el centro de la huella, con el frente hacia +Z (rotation.y = 0).
//  · Vehículos: largo sobre X y frente hacia +X (la calle corre paralela a X).
//  · Lámparas/equipos de techo: origen en el punto de cuelgue; cuelgan hacia -Y.
//  · No se crean luces: las posiciones útiles se exponen en userData.
//  · Aleatoriedad determinística con rng(seed). UV en metros (worldUV) en piezas texturadas.
//  · Props idénticos (mismas opciones) comparten geometrías y materiales (caché interna).
// =====================================================================
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldUV, mesh, Batcher, rng } from './geom.js';

const PI = Math.PI, TAU = Math.PI * 2;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const UP = new THREE.Vector3(0, 1, 0);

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
// Materiales propios, cacheados a nivel de módulo.
const _own = new Map();
function own(key, make) {
  let m = _own.get(key);
  if (!m) { m = make(); if (!m.name) m.name = key; _own.set(key, m); }
  return m;
}
const std = (key, params) => own(key, () => new THREE.MeshStandardMaterial(params));

// Color con variación HSL interpretada en sRGB (como en un editor de imágenes).
const _hslT = { h: 0, s: 0, l: 0 };
function hsl(base, dh = 0, ds = 0, dl = 0, target = new THREE.Color()) {
  target.set(base);
  target.getHSL(_hslT, THREE.SRGBColorSpace);
  return target.setHSL(_hslT.h + dh, clamp(_hslT.s + ds, 0, 1), clamp(_hslT.l + dl, 0, 1), THREE.SRGBColorSpace);
}

// ------------------------------------------------------------------ canvas
function canvas2d(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function texFrom(c, { srgb = true, repeat = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4;
  return t;
}

// ------------------------------------------------------------------ geometría
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3();

// Aplica escala → rotación (Euler XYZ) → traslación a una geometría.
function tf(geo, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
  _q.setFromEuler(_e.set(r[0], r[1], r[2]));
  _m4.compose(_p.set(p[0], p[1], p[2]), _q, _s.set(s[0], s[1], s[2]));
  return geo.applyMatrix4(_m4);
}
// Matriz de instancia.
function mtx(px, py, pz, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx, order = 'XYZ') {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(px, py, pz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, order)),
    new THREE.Vector3(sx, sy, sz));
}
// Caja centrada en (x, y, z).
function box(w, h, d, x = 0, y = 0, z = 0) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}
// Caja con aristas redondeadas (no indexada).
function rbox(w, h, d, r, x = 0, y = 0, z = 0, seg = 1) {
  const g = new RoundedBoxGeometry(w, h, d, seg, Math.max(1e-4, Math.min(r, w / 2, h / 2, d / 2)));
  return g.translate(x, y, z);
}
// Torno: perfil [[r, y], ...] recorrido dejando el sólido a la izquierda (abajo → afuera → arriba → adentro).
function lathe(profile, seg = 16, phiStart = 0, phiLen = TAU) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0), y)), seg, phiStart, phiLen);
  g.normalizeNormals(); // LatheGeometry deja sin normalizar la última fila
  return g;
}
// Cilindro (o tronco de cono) entre dos puntos, r0 en a y r1 en b.
function cylBetween(a, b, r0, r1 = r0, radial = 8, open = false) {
  const A = a.isVector3 ? a : V3(a[0], a[1], a[2]), B = b.isVector3 ? b : V3(b[0], b[1], b[2]);
  const d = new THREE.Vector3().subVectors(B, A);
  const len = Math.max(d.length(), 1e-4);
  const g = new THREE.CylinderGeometry(r1, r0, len, radial, 1, open);
  g.translate(0, len / 2, 0);
  _q.setFromUnitVectors(UP, d.normalize());
  _m4.compose(A, _q, _s.set(1, 1, 1));
  return g.applyMatrix4(_m4);
}
// Barra prismática (caja) entre dos puntos, sección w × t; 'side' orienta el ancho.
function barBetween(a, b, w, t, side = UP) {
  const A = a.isVector3 ? a : V3(a[0], a[1], a[2]), B = b.isVector3 ? b : V3(b[0], b[1], b[2]);
  const dir = new THREE.Vector3().subVectors(B, A); const len = Math.max(dir.length(), 1e-4); dir.normalize();
  let sx = new THREE.Vector3().crossVectors(side, dir);
  if (sx.lengthSq() < 1e-8) sx = new THREE.Vector3().crossVectors(Math.abs(dir.x) < 0.9 ? V3(1, 0, 0) : V3(0, 0, 1), dir);
  sx.normalize();
  const sz = new THREE.Vector3().crossVectors(sx, dir).normalize();
  const g = new THREE.BoxGeometry(w, len, t).translate(0, len / 2, 0);
  _m4.makeBasis(sx, dir, sz).setPosition(A);
  return g.applyMatrix4(_m4);
}

// Tubo de radio variable a lo largo de una polilínea (marcos por transporte paralelo).
// rad: array de radios o función t→r. UV en metros: u alrededor (vueltas enteras de 'tile'
// para que la textura no tenga costura), v a lo largo. radMod(i, θ) permite lóbulos (raíces).
function sweep(pts, rad, { radial = 8, capStart = false, capEnd = true, tile = 0.4, radMod = null, v0 = 0, ell = null } = {}) {
  const n = pts.length;
  const R = typeof rad === 'function' ? pts.map((_, i) => rad(i / (n - 1))) : Array.isArray(rad) ? rad : pts.map(() => rad);
  const T = [], N = [], B = [], S = [0];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const t = new THREE.Vector3().subVectors(b, a);
    if (t.lengthSq() < 1e-12) t.copy(i > 0 ? T[i - 1] : UP); else t.normalize();
    T.push(t);
    if (i > 0) S.push(S[i - 1] + pts[i].distanceTo(pts[i - 1]));
  }
  const ref = Math.abs(T[0].y) < 0.95 ? V3(0, 1, 0) : V3(1, 0, 0);
  const n0 = new THREE.Vector3().crossVectors(T[0], ref).normalize();
  N.push(n0); B.push(new THREE.Vector3().crossVectors(T[0], n0).normalize());
  const ax = new THREE.Vector3();
  for (let i = 1; i < n; i++) {
    const nn = N[i - 1].clone();
    ax.crossVectors(T[i - 1], T[i]);
    const sl = ax.length();
    if (sl > 1e-9) nn.applyAxisAngle(ax.divideScalar(sl), Math.acos(clamp(T[i - 1].dot(T[i]), -1, 1)));
    nn.addScaledVector(T[i], -nn.dot(T[i])).normalize();
    N.push(nn); B.push(new THREE.Vector3().crossVectors(T[i], nn).normalize());
  }
  const around = Math.max(1, Math.round((TAU * Math.max(R[0], 0.004)) / tile)) * tile;
  const pos = [], nor = [], uv = [], idx = [];
  const ring = radial + 1;
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
    const dr = (R[i1] - R[i0]) / Math.max(1e-6, S[i1] - S[i0]);
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * TAU, c = Math.cos(th), s = Math.sin(th);
      const ea = ell ? ell[0] : 1, eb = ell ? ell[1] : 1;
      const dx = N[i].x * c * ea + B[i].x * s * eb, dy = N[i].y * c * ea + B[i].y * s * eb, dz = N[i].z * c * ea + B[i].z * s * eb;
      const r = R[i] * (radMod ? radMod(i, th) : 1);
      pos.push(pts[i].x + dx * r, pts[i].y + dy * r, pts[i].z + dz * r);
      const ex = N[i].x * c / ea + B[i].x * s / eb, ey = N[i].y * c / ea + B[i].y * s / eb, ez = N[i].z * c / ea + B[i].z * s / eb;
      const nx = ex - T[i].x * dr, ny = ey - T[i].y * dr, nz = ez - T[i].z * dr;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nor.push(nx / nl, ny / nl, nz / nl);
      uv.push((j / radial) * around, v0 + S[i]);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * ring + j, b = (i + 1) * ring + j, c = (i + 1) * ring + j + 1, d = i * ring + j + 1;
      idx.push(a, d, b, b, d, c);
    }
  }
  const cap = (i, sign) => {
    const base = pos.length / 3;
    pos.push(pts[i].x, pts[i].y, pts[i].z); nor.push(T[i].x * sign, T[i].y * sign, T[i].z * sign); uv.push(0, 0);
    for (let j = 0; j <= radial; j++) {
      const k = (i * ring + j) * 3;
      pos.push(pos[k], pos[k + 1], pos[k + 2]); nor.push(T[i].x * sign, T[i].y * sign, T[i].z * sign);
      const th = (j / radial) * TAU; uv.push(Math.cos(th) * R[i], Math.sin(th) * R[i]);
    }
    for (let j = 0; j < radial; j++) {
      if (sign > 0) idx.push(base, base + 1 + j, base + 2 + j);
      else idx.push(base, base + 2 + j, base + 1 + j);
    }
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
// Puntos de una curva suave por puntos de control.
function curvePts(ctrl, n) {
  return new THREE.CatmullRomCurve3(ctrl.map((p) => (p.isVector3 ? p : V3(p[0], p[1], p[2]))), false, 'centripetal').getPoints(n);
}

// Ruido suave determinístico (suma de ondas) en [-1, 1] aprox.
function noise3(seed) {
  const r = rng(seed); const W = [];
  for (let i = 0; i < 8; i++) {
    const d = V3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize();
    W.push([d.x, d.y, d.z, 1.4 * Math.pow(1.9, i % 4) * (0.8 + 0.4 * r()), r() * TAU, 1 / (1 + (i % 4))]);
  }
  let norm = 0; for (const w of W) norm += w[5];
  norm *= 0.55;
  return (x, y, z) => {
    let s = 0;
    for (const w of W) s += w[5] * Math.sin(w[3] * (w[0] * x + w[1] * y + w[2] * z) + w[4]);
    return clamp(s / norm, -1, 1);
  };
}

// Pinta una geometría con un color de vértice constante (para fusionar piezas de distinto tono).
function tint(geo, color) {
  const c = color.isColor ? color : new THREE.Color(color);
  const n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
// Fusiona conservando position/normal/uv (+color). Si todas están indexadas, mantiene el índice.
function mergeKeep(geos, withColor = false) {
  const keep = withColor ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal', 'uv'];
  const allIndexed = geos.every((g) => g.index !== null);
  const list = geos.map((g0) => {
    const g = allIndexed || !g0.index ? g0 : g0.toNonIndexed();
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (withColor && !g.attributes.color) tint(g, 0xffffff);
    for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k);
    g.morphAttributes = {};
    return g;
  });
  const out = mergeGeometries(list, false);
  if (!out) throw new Error('props_outdoor: mergeGeometries falló');
  return out;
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
  return im;
}
// Agrega al grupo un InstancedMesh (si existe).
function addInst(group, im) { if (im) group.add(im); return im; }

// ------------------------------------------------------------------ caché de props
// Props deterministas idénticos comparten geometrías/materiales: se arma una plantilla
// y se devuelven clones (los Vector3 de userData se clonan como Vector3, no como JSON).
const _tpl = new WeakMap();
const _noM = {};
function cached(M, key, build) {
  const k0 = M || _noM;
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
// Referencias no serializables (Object3D, funciones) en userData: no enumerables,
// así Object3D.clone()/toJSON() no intentan serializarlas.
function hidden(obj, key, value) {
  Object.defineProperty(obj, key, { value, enumerable: false, writable: true, configurable: true });
  return value;
}
// Batcher con UV en metros por defecto (worldUV) y opción de desplazar la veta.
function addUV(b, geo, material, off = null) {
  worldUV(geo, 1, off || { u: 0, v: 0 });
  b.add(geo, material);
  return b;
}

// =====================================================================
// MOBILIARIO DE TERRAZA
// =====================================================================

/**
 * Mesa de bar: tapa de tablones de madera (3 cm) sobre base de hierro negro.
 * base: 'cross' (pie central con cruz y regatones) | 'legs' (4 patas finas con bastidor).
 * Origen en el piso, centro de la mesa; la tapa queda a la altura h.
 */
export function makeTable(M, { size = 0.7, round = false, h = 0.75, top = 'woodDark', base = 'cross' } = {}) {
  return cached(M, keyOf('table', { size, round, h, top, base }), () => {
    const g = new THREE.Group(); g.name = 'mesa';
    const B = new Batcher();
    const wood = mat(M, top, 0x4a3020), iron = mat(M, 'steelBlack', 0x18191b), rubber = mat(M, 'rubberBlack', 0x161616);
    const t = 0.03, y1 = h, y0 = h - t;
    if (round) {
      // tapa redonda con canto suavizado (perfil de torno: abajo → canto → arriba)
      const r = size / 2;
      addUV(B, lathe([[0, y0], [r - 0.008, y0], [r - 0.002, y0 + 0.002], [r, y0 + 0.008], [r, y1 - 0.008], [r - 0.002, y1 - 0.002], [r - 0.008, y1], [0, y1]], 48), wood);
    } else {
      // 5 tablones con juntas de 4 mm; cada uno con la veta desplazada
      const n = 5, gap = 0.004, pw = (size - gap * (n - 1)) / n;
      for (let i = 0; i < n; i++) {
        const z = -size / 2 + pw / 2 + i * (pw + gap);
        addUV(B, rbox(size, t, pw, 0.004, 0, y0 + t / 2, z), wood, { u: i * 0.37, v: i * 0.61 });
      }
      // travesaños bajo los tablones
      for (const x of [-size * 0.3, size * 0.3]) addUV(B, box(0.05, 0.022, size - 0.06, x, y0 - 0.011, 0), wood);
    }
    const yU = y0 - (round ? 0 : 0.022);
    if (base === 'legs') {
      // 4 patas de caño cuadrado 30 mm + bastidor perimetral
      const s = (round ? size * 0.62 : size) / 2 - 0.05, ap = 0.07;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        B.add(box(0.03, yU - 0.012, 0.03, sx * s, (yU - 0.012) / 2 + 0.012, sz * s), iron);
        B.add(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 10).translate(sx * s, 0.006, sz * s), rubber);
      }
      for (const sz of [-1, 1]) B.add(box(2 * s, ap, 0.02, 0, yU - ap / 2, sz * s), iron);
      for (const sx of [-1, 1]) B.add(box(0.02, ap, 2 * s, sx * s, yU - ap / 2, 0), iron);
    } else {
      // pie central: columna, araña bajo la tapa, cruz al piso con regatones
      const span = Math.min(size * 0.82, 0.62);
      B.add(new THREE.CylinderGeometry(0.032, 0.036, yU - 0.06, 20).translate(0, 0.03 + (yU - 0.06) / 2, 0), iron);
      B.add(new THREE.CylinderGeometry(0.055, 0.06, 0.035, 20).translate(0, 0.0475, 0), iron);
      for (const a of [PI / 4, -PI / 4]) {
        B.add(tf(box(span, 0.03, 0.05), [0, 0.029, 0], [0, a, 0]), iron);
        B.add(tf(box(span * 0.72, 0.012, 0.04), [0, yU - 0.006, 0], [0, a, 0]), iron);
      }
      for (let k = 0; k < 4; k++) {
        const a = PI / 4 + k * PI / 2, rr = span / 2 - 0.03;
        B.add(new THREE.CylinderGeometry(0.02, 0.022, 0.014, 12).translate(Math.cos(a) * rr, 0.007, Math.sin(a) * rr), rubber);
      }
      B.add(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 20).translate(0, yU - 0.017, 0), iron);
    }
    g.add(B.build('mesa'));
    g.userData = { kind: 'table', top: h, size };
    return g;
  });
}

/**
 * Silla de exterior: caño negro + asiento y respaldo de listones de madera (M.woodRustic).
 * style: 'bistro' (caño redondo, respaldo curvo inclinado) | 'industrial' (caño cuadrado, respaldo recto).
 * Asiento a 0,45 m; el que se sienta mira hacia +Z (respaldo en -Z).
 */
export function makeChair(M, { style = 'bistro', seed = 1 } = {}) {
  return cached(M, keyOf('chair', { style, seed }), () => {
    const g = new THREE.Group(); g.name = 'silla';
    const B = new Batcher();
    const r = rng(seed);
    const wood = mat(M, 'woodRustic', 0x8a6440), iron = mat(M, 'steelBlack', 0x18191b), rubber = mat(M, 'rubberBlack', 0x161616);
    const SY = 0.45, W = 0.42, D = 0.42;
    const xs = W / 2 - 0.02;
    const off = () => ({ u: r() * 3, v: r() * 3 });
    if (style === 'industrial') {
      const tb = 0.022;
      for (const sx of [-1, 1]) {
        // patas delanteras y traseras (las traseras siguen como parantes del respaldo)
        B.add(box(tb, SY - 0.02, tb, sx * xs, (SY - 0.02) / 2, D / 2 - 0.03), iron);
        B.add(box(tb, 0.86, tb, sx * xs, 0.43, -D / 2 + 0.03), iron);
        B.add(box(tb, tb, D - 0.06, sx * xs, SY - 0.032, 0), iron);
        B.add(box(tb * 0.8, tb * 0.8, D - 0.06, sx * xs, 0.17, 0), iron);
        for (const z of [D / 2 - 0.03, -D / 2 + 0.03]) B.add(box(tb + 0.004, 0.01, tb + 0.004, sx * xs, 0.005, z), rubber);
      }
      B.add(box(2 * xs, tb, tb, 0, SY - 0.032, D / 2 - 0.03), iron);
      B.add(box(2 * xs, tb, tb, 0, SY - 0.032, -D / 2 + 0.03), iron);
      for (let i = 0; i < 4; i++) {
        const z = -D / 2 + 0.06 + i * 0.1;
        addUV(B, rbox(W, 0.02, 0.088, 0.004, 0, SY - 0.01, z), wood, off());
      }
      for (const y of [0.64, 0.78]) addUV(B, rbox(W - 0.01, 0.09, 0.02, 0.004, 0, y, -D / 2 + 0.03 + 0.021), wood, off());
    } else {
      const tr = 0.011;
      const tube = (pts, rad = tr, radial = 8) => B.add(sweep(pts, rad, { radial, capStart: true, capEnd: true }), iron);
      for (const sx of [-1, 1]) {
        const x = sx * xs;
        // pata trasera + parante del respaldo, inclinado hacia atrás
        tube(curvePts([[x + sx * 0.012, 0.0, -0.225], [x, SY - 0.03, -0.175], [x, 0.62, -0.195], [x - sx * 0.004, 0.86, -0.262]], 16));
        // pata delantera levemente abierta
        tube([V3(x + sx * 0.014, 0.0, D / 2 - 0.005), V3(x, SY - 0.03, D / 2 - 0.035)]);
        // larguero lateral del asiento y travesaño bajo
        tube([V3(x, SY - 0.03, D / 2 - 0.035), V3(x, SY - 0.03, -0.175)], tr * 0.9, 6);
        tube([V3(x + sx * 0.008, 0.17, D / 2 - 0.02), V3(x + sx * 0.007, 0.17, -0.2)], tr * 0.8, 6);
        // regatones
        for (const z of [D / 2 - 0.005, -0.225]) B.add(new THREE.CylinderGeometry(0.013, 0.014, 0.012, 10).translate(x + sx * 0.013, 0.006, z), rubber);
      }
      tube([V3(-xs, SY - 0.03, D / 2 - 0.035), V3(xs, SY - 0.03, D / 2 - 0.035)], tr * 0.9, 6);
      tube([V3(-xs, SY - 0.03, -0.175), V3(xs, SY - 0.03, -0.175)], tr * 0.9, 6);
      tube([V3(-xs - 0.01, 0.17, -0.2), V3(xs + 0.01, 0.17, -0.2)], tr * 0.8, 6);
      // listones del asiento (a lo ancho)
      const n = 5, gap = 0.01, sw = (D - gap * (n - 1)) / n;
      for (let i = 0; i < n; i++) {
        const z = -D / 2 + sw / 2 + i * (sw + gap) + 0.012;
        addUV(B, rbox(W + 0.01, 0.018, sw, 0.005, 0, SY - 0.009, z), wood, off());
      }
      // listones del respaldo: curvados (abrazan la espalda) e inclinados como los parantes
      for (const [yc, zc] of [[0.635, -0.2], [0.725, -0.222], [0.815, -0.245]]) {
        const sl = new THREE.BoxGeometry(2 * xs + 0.03, 0.058, 0.016, 10, 1, 1);
        const p = sl.attributes.position;
        for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setZ(i, p.getZ(i) + (x * x) / (2 * 0.62)); }
        sl.computeVertexNormals();
        tf(sl, [0, yc, zc + 0.02 - (xs * xs) / (2 * 0.62)], [-0.26, 0, 0]);
        addUV(B, sl, wood, off());
      }
    }
    g.add(B.build('silla'));
    g.userData = { kind: 'chair', seatHeight: SY };
    return g;
  });
}

/** Banqueta alta negra con asiento redondo de madera y aro apoyapiés. Asiento a la altura h. */
export function makeBarStool(M, { h = 0.75 } = {}) {
  return cached(M, keyOf('stool', { h }), () => {
    const g = new THREE.Group(); g.name = 'banqueta';
    const B = new Batcher();
    const wood = mat(M, 'woodDark', 0x4a3020), iron = mat(M, 'steelBlack', 0x18191b), rubber = mat(M, 'rubberBlack', 0x161616);
    const rs = 0.175, t = 0.036, y0 = h - t;
    addUV(B, lathe([[0, y0], [rs - 0.012, y0], [rs - 0.003, y0 + 0.004], [rs, y0 + 0.014], [rs, h - 0.01], [rs - 0.004, h - 0.002], [rs - 0.016, h], [0, h + 0.002]], 40), wood);
    const rTop = 0.115, rBot = 0.205, ys = y0 - 0.02;
    const radAt = (y) => lerp(rBot, rTop, y / ys);
    for (let k = 0; k < 4; k++) {
      const a = PI / 4 + k * PI / 2, c = Math.cos(a), s = Math.sin(a);
      B.add(cylBetween([c * rBot, 0.012, s * rBot], [c * rTop, ys, s * rTop], 0.012, 0.012, 8), iron);
      B.add(new THREE.CylinderGeometry(0.016, 0.017, 0.014, 10).translate(c * rBot, 0.007, s * rBot), rubber);
    }
    // aro bajo el asiento y aro apoyapiés
    B.add(new THREE.TorusGeometry(rTop + 0.004, 0.009, 6, 28).rotateX(PI / 2).translate(0, ys - 0.004, 0), iron);
    const yf = Math.min(0.3, h * 0.38);
    B.add(new THREE.TorusGeometry(radAt(yf) + 0.006, 0.0105, 6, 32).rotateX(PI / 2).translate(0, yf, 0), iron);
    B.add(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 20).translate(0, y0 - 0.006, 0), iron);
    g.add(B.build('banqueta'));
    g.userData = { kind: 'stool', seatHeight: h };
    return g;
  });
}

/**
 * Barra alta amurada: tapa de madera gruesa (5 cm) sobre ménsulas negras.
 * Largo sobre X; la pared queda en z = -depth/2 y los usuarios en +Z. Incluye apoyapiés de caño.
 */
export function makeHighBar(M, { length = 3.8, depth = 0.4, h = 1.05, top = 'woodDark', footrest = true } = {}) {
  return cached(M, keyOf('highbar', { length, depth, h, top, footrest }), () => {
    const g = new THREE.Group(); g.name = 'barraAlta';
    const B = new Batcher();
    const wood = mat(M, top, 0x4a3020), iron = mat(M, 'steelBlack', 0x18191b);
    const L = length, D = depth, t = 0.05, zw = -D / 2;
    // tapa en 2 tablones encolados (junta apenas visible)
    const half = (D - 0.002) / 2;
    addUV(B, rbox(L, t, half, 0.006, 0, h - t / 2, zw + half / 2), wood, { u: 0.2, v: 0.1 });
    addUV(B, rbox(L, t, half, 0.006, 0, h - t / 2, zw + half * 1.5 + 0.002), wood, { u: 1.3, v: 0.7 });
    // ménsulas triangulares de planchuela cada ~0,9 m
    const n = Math.max(2, Math.ceil((L - 0.3) / 0.9) + 1);
    const yb = h - t, arm = D * 0.78, legH = 0.32;
    for (let i = 0; i < n; i++) {
      const x = -L / 2 + 0.15 + (i * (L - 0.3)) / (n - 1);
      B.add(box(0.006, legH, 0.04, x, yb - legH / 2, zw + 0.02), iron);
      B.add(box(0.006, 0.04, arm, x, yb - 0.02, zw + arm / 2), iron);
      B.add(barBetween(V3(x, yb - legH + 0.02, zw + 0.03), V3(x, yb - 0.035, zw + arm * 0.72), 0.006, 0.032, V3(1, 0, 0)), iron);
      for (const yy of [yb - legH + 0.05, yb - 0.06]) B.add(new THREE.CylinderGeometry(0.008, 0.008, 0.012, 8).rotateX(PI / 2).translate(x, yy, zw + 0.006), iron);
    }
    if (footrest) {
      // apoyapiés de caño 1½" amurado con soportes
      const yr = 0.24, zr = zw + 0.2;
      B.add(cylBetween([-L / 2 + 0.12, yr, zr], [L / 2 - 0.12, yr, zr], 0.019, 0.019, 12), iron);
      const m = Math.max(2, Math.ceil(L / 1.4) + 1);
      for (let i = 0; i < m; i++) {
        const x = -L / 2 + 0.25 + (i * (L - 0.5)) / (m - 1);
        B.add(cylBetween([x, yr, zw], [x, yr, zr], 0.011, 0.011, 8), iron);
        B.add(new THREE.CylinderGeometry(0.035, 0.035, 0.008, 14).rotateX(PI / 2).translate(x, yr, zw + 0.004), iron);
      }
    }
    g.add(B.build('barra'));
    g.userData = { kind: 'highBar', top: h, wallZ: zw };
    return g;
  });
}

// =====================================================================
// VEGETACIÓN — texturas procedurales (canvas), hojas 3D y copas
// =====================================================================
const _tex = new Map();
function cachedTex(key, make) {
  if (_tex.has(key)) return _tex.get(key);
  const t = make();
  _tex.set(key, t);
  return t;
}
const css = (h, s, l, a = 1) => `hsla(${h.toFixed(1)},${clamp(s, 0, 100).toFixed(1)}%,${clamp(l, 0, 100).toFixed(1)}%,${a})`;

// Dibuja a la vez en un lienzo de color (fondo verde oscuro: los mipmaps no ensucian los bordes)
// y en uno de alfa (blanco = hoja). Devuelve { map, alphaMap } o null si no hay DOM.
function dualCanvas(w, h, bg, draw) {
  const cc = canvas2d(w, h), ca = canvas2d(w, h);
  if (!cc || !ca) return null;
  const xc = cc.getContext('2d'), xa = ca.getContext('2d');
  xc.fillStyle = bg; xc.fillRect(0, 0, w, h);
  xa.fillStyle = '#000'; xa.fillRect(0, 0, w, h);
  const pen = {
    xc,
    fill(path, style) {
      xc.save(); path(xc); xc.fillStyle = style; xc.fill(); xc.restore();
      xa.save(); path(xa); xa.fillStyle = '#fff'; xa.fill(); xa.restore();
    },
    stroke(path, style, width, alpha = true) {
      xc.save(); path(xc); xc.strokeStyle = style; xc.lineWidth = width; xc.lineCap = 'round'; xc.lineJoin = 'round'; xc.stroke(); xc.restore();
      if (alpha) { xa.save(); path(xa); xa.strokeStyle = '#fff'; xa.lineWidth = width; xa.lineCap = 'round'; xa.lineJoin = 'round'; xa.stroke(); xa.restore(); }
    },
    hole(path) { xa.save(); path(xa); xa.fillStyle = '#000'; xa.fill(); xa.restore(); },
  };
  draw(pen);
  return { map: texFrom(cc, { repeat: false }), alphaMap: texFrom(ca, { srgb: false, repeat: false }), canvas: cc };
}
// Trazado de hoja: base en (x, y), punta a 'len' en la dirección 'ang'.
function leafPath(x, y, ang, len, wid, tip = 0.6) {
  return (ctx) => {
    ctx.translate(x, y); ctx.rotate(ang);
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * 0.22, -wid, len * tip, -wid * 0.95, len, 0);
    ctx.bezierCurveTo(len * tip, wid * 0.95, len * 0.22, wid, 0, 0);
    ctx.closePath();
  };
}
function leafFill(pen, x, y, ang, len, wid, hue, sat, lig, tip = 0.6) {
  const gr = pen.xc.createLinearGradient(0, -wid, 0, wid);
  gr.addColorStop(0, css(hue - 2, sat - 4, lig + 9));
  gr.addColorStop(0.5, css(hue, sat, lig));
  gr.addColorStop(1, css(hue + 4, sat + 6, lig - 8));
  pen.fill(leafPath(x, y, ang, len, wid, tip), gr);
  pen.stroke((ctx) => { ctx.translate(x, y); ctx.rotate(ang); ctx.beginPath(); ctx.moveTo(len * 0.05, 0); ctx.lineTo(len * 0.82, 0); },
    css(hue - 8, sat - 12, lig + 13), Math.max(0.7, wid * 0.11), false);
}
// Ramita con hojas opuestas (ligustro, olivo).
function paintTwig(pen, r, x, y, ang, steps, stepLen, L) {
  let a = ang; const pts = [];
  for (let i = 0; i < steps; i++) { pts.push([x, y, a]); a += (r() - 0.5) * 0.32; x += Math.cos(a) * stepLen; y += Math.sin(a) * stepLen; }
  pts.push([x, y, a]);
  pen.stroke((ctx) => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (const p of pts) ctx.lineTo(p[0], p[1]); }, '#5a4936', L.twig || 2);
  for (let i = 1; i < pts.length; i++) {
    const [px, py, pa] = pts[i];
    for (const sg of [-1, 1]) {
      const under = L.under && r() < L.under;
      leafFill(pen, px, py, pa + sg * (L.spread + (r() - 0.5) * 0.45), L.len * (0.75 + 0.45 * r()), L.wid * (0.8 + 0.4 * r()),
        under ? L.uHue : L.hue + (r() - 0.5) * 8, under ? L.uSat : L.sat + (r() - 0.5) * 10, under ? L.uLig + (r() - 0.5) * 8 : L.lig + (r() - 0.5) * 12, L.tip);
    }
  }
  leafFill(pen, x, y, a, L.len * 0.85, L.wid * 0.9, L.hue, L.sat, L.lig + 4, L.tip);
  return pts;
}
// Hoja compuesta pinnada (fresno, nogal).
function paintCompound(pen, r, x, y, ang, rachis, pairs, L) {
  const ex = x + Math.cos(ang) * rachis, ey = y + Math.sin(ang) * rachis;
  const bend = (r() - 0.5) * 0.25 * rachis;
  const mx = (x + ex) / 2 - Math.sin(ang) * bend, my = (y + ey) / 2 + Math.cos(ang) * bend;
  pen.stroke((ctx) => { ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(mx, my, ex, ey); }, '#5d6b33', 1.6);
  for (let i = 1; i <= pairs; i++) {
    const t = 0.2 + 0.72 * (i / pairs), it = 1 - t;
    const px = it * it * x + 2 * it * t * mx + t * t * ex, py = it * it * y + 2 * it * t * my + t * t * ey;
    for (const sg of [-1, 1]) {
      leafFill(pen, px, py, ang + sg * (1.0 + (r() - 0.5) * 0.35), L.len * (0.78 + 0.25 * t + (r() - 0.5) * 0.15), L.wid * (0.85 + 0.3 * r()),
        L.hue + (r() - 0.5) * 8, L.sat + (r() - 0.5) * 10, L.lig + (r() - 0.5) * 12, L.tip);
    }
  }
  leafFill(pen, ex, ey, ang + (r() - 0.5) * 0.2, L.len * 1.05, L.wid, L.hue, L.sat, L.lig + 3, L.tip);
}
// Atlas 2×2 de ramitas con hojas para tarjetas de follaje.
const ATLAS = {
  ligustro: { bg: '#1f3316', seed: 101, draw(pen, cx, cy, C, r) {
    const L = { len: C * 0.13, wid: C * 0.05, spread: 0.95, hue: 100, sat: 42, lig: 24, tip: 0.55, twig: 2 };
    const pts = paintTwig(pen, r, cx + (r() - 0.5) * 20, cy + C * 0.46, -PI / 2 + (r() - 0.5) * 0.3, 7, C * 0.1, L);
    for (const k of [2, 4]) { const p = pts[k]; paintTwig(pen, r, p[0], p[1], p[2] + (k === 2 ? -0.75 : 0.8), 4, C * 0.085, L); }
    paintTwig(pen, r, pts[3][0], pts[3][1], pts[3][2] + 0.7, 3, C * 0.08, L);
  } },
  fresno: { bg: '#2a4119', seed: 202, draw(pen, cx, cy, C, r) {
    const L = { len: C * 0.15, wid: C * 0.043, hue: 92, sat: 48, lig: 30, tip: 0.66 };
    const bx = cx + (r() - 0.5) * 16, by = cy + C * 0.44;
    pen.stroke((ctx) => { ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(cx, cy + C * 0.05); }, '#5a4a38', 2.6);
    const n = 4 + Math.floor(r() * 2);
    for (let i = 0; i < n; i++) paintCompound(pen, r, cx, cy + C * 0.05, -PI / 2 + (i - (n - 1) / 2) * 0.72 + (r() - 0.5) * 0.2, C * (0.34 + r() * 0.08), 3, L);
  } },
  nogal: { bg: '#24401a', seed: 303, draw(pen, cx, cy, C, r) {
    const L = { len: C * 0.2, wid: C * 0.075, hue: 92, sat: 42, lig: 28, tip: 0.6 };
    const n = 3 + Math.floor(r() * 2);
    pen.stroke((ctx) => { ctx.beginPath(); ctx.moveTo(cx, cy + C * 0.46); ctx.lineTo(cx, cy + C * 0.1); }, '#5a4a38', 3);
    for (let i = 0; i < n; i++) paintCompound(pen, r, cx, cy + C * 0.1, -PI / 2 + (i - (n - 1) / 2) * 0.85 + (r() - 0.5) * 0.2, C * (0.36 + r() * 0.06), 2, L);
  } },
  olivo: { bg: '#3a4530', seed: 404, draw(pen, cx, cy, C, r) {
    const L = { len: C * 0.15, wid: C * 0.026, spread: 0.55, hue: 82, sat: 18, lig: 32, tip: 0.7, twig: 1.6, under: 0.3, uHue: 75, uSat: 10, uLig: 58 };
    const pts = paintTwig(pen, r, cx + (r() - 0.5) * 20, cy + C * 0.46, -PI / 2 + (r() - 0.5) * 0.3, 8, C * 0.095, L);
    for (const k of [2, 3, 5]) { const p = pts[k]; paintTwig(pen, r, p[0], p[1], p[2] + (k % 2 ? 0.8 : -0.8), 4, C * 0.085, L); }
  } },
};
function leafAtlas(kind) {
  const P = ATLAS[kind] || ATLAS.ligustro;
  return cachedTex('atlas:' + kind, () => dualCanvas(512, 512, P.bg, (pen) => {
    const r = rng(P.seed);
    for (let cell = 0; cell < 4; cell++) P.draw(pen, (cell % 2) * 256 + 128, Math.floor(cell / 2) * 256 + 128, 256, r);
  }));
}
// Hoja de costilla de Adán (con calados) y fronde de helecho.
function monsteraTex() {
  return cachedTex('monstera', () => dualCanvas(256, 256, '#1d3a17', (pen) => {
    const r = rng(77);
    const outline = (ctx) => {
      ctx.beginPath(); ctx.moveTo(128, 236);
      ctx.bezierCurveTo(60, 250, 4, 190, 10, 120); ctx.bezierCurveTo(14, 50, 70, 8, 128, 8);
      ctx.bezierCurveTo(186, 8, 242, 50, 246, 120); ctx.bezierCurveTo(252, 190, 196, 250, 128, 236); ctx.closePath();
    };
    const gr = pen.xc.createRadialGradient(128, 150, 10, 128, 130, 140);
    gr.addColorStop(0, '#3f7a2c'); gr.addColorStop(1, '#24521c');
    pen.fill(outline, gr);
    for (let i = 0; i < 9; i++) {
      const a = -PI / 2 + (i - 4) * 0.33;
      pen.stroke((ctx) => { ctx.beginPath(); ctx.moveTo(128, 200); ctx.lineTo(128 + Math.cos(a) * 125, 200 + Math.sin(a) * 125 * 0.95); }, 'rgba(120,170,80,0.55)', 1.6, false);
    }
    pen.stroke((ctx) => { ctx.beginPath(); ctx.moveTo(128, 236); ctx.lineTo(128, 14); }, '#5f9a3e', 3, false);
    // cortes desde el margen y agujeros junto al nervio
    for (const sg of [-1, 1]) for (let i = 0; i < 6; i++) {
      const t = 0.15 + i * 0.13, a = -PI / 2 + sg * (0.35 + t * 1.6);
      const ox = 128 + Math.cos(a) * 140, oy = 128 + Math.sin(a) * 125;
      const ix = 128 + Math.cos(a) * (55 + r() * 18), iy = 128 + Math.sin(a) * (50 + r() * 15);
      const nx = -Math.sin(a), ny = Math.cos(a);
      pen.hole((ctx) => { ctx.beginPath(); ctx.moveTo(ox - nx * 9, oy - ny * 9); ctx.lineTo(ix, iy); ctx.lineTo(ox + nx * 9, oy + ny * 9); ctx.closePath(); });
      if (i % 2 === 0) pen.hole((ctx) => { ctx.beginPath(); ctx.ellipse(128 + Math.cos(a) * 34, 128 + Math.sin(a) * 32, 11, 5, a, 0, TAU); });
    }
  }));
}
function fernTex() {
  return cachedTex('fern', () => dualCanvas(128, 512, '#24461a', (pen) => {
    const r = rng(55);
    pen.stroke((ctx) => { ctx.beginPath(); ctx.moveTo(64, 510); ctx.quadraticCurveTo(60, 260, 64, 6); }, '#4f7a2a', 3);
    for (let i = 0; i < 44; i++) {
      const t = i / 43, y = 502 - t * 494;
      const len = 60 * Math.sin(PI * (0.1 + 0.88 * t)) * (1 - 0.3 * t) + 7;
      for (const sg of [-1, 1]) leafFill(pen, 64, y + sg * 2.5, (sg < 0 ? PI : 0) - sg * 0.28, len, 7.5, 102 + (r() - 0.5) * 10, 50, 29 + (r() - 0.5) * 9, 0.62);
    }
  }));
}

// Material de tarjetas de follaje (color + alfa, colores por vértice).
function foliageMat(kind) {
  return own('fol:' + kind, () => {
    const t = leafAtlas(kind);
    return new THREE.MeshStandardMaterial({ map: t ? t.map : null, alphaMap: t ? t.alphaMap : null, alphaTest: t ? 0.42 : 0, vertexColors: true, roughness: 0.78, metalness: 0, side: THREE.FrontSide });
  });
}
// Volumen interior: la misma lámina de hojas, opaca y repetida (lee como follaje en sombra, no como bola lisa).
function innerFoliageMat(kind) {
  return own('fol:interior:' + kind, () => {
    const t = leafAtlas(kind);
    return new THREE.MeshStandardMaterial({ map: t ? texFrom(t.canvas) : null, color: t ? 0xffffff : 0x2a4020, vertexColors: true, roughness: 1, metalness: 0 });
  });
}

/**
 * Copa de follaje: racimos de tarjetas (cada tarjeta con ambas caras → normales "de volumen"
 * hacia afuera de la copa, sombreado suave y oclusión falsa por color de vértice) + volumen interior
 * oscuro (icosaedros con ruido) que evita ver el cielo a través de la copa.
 */
function buildCrown({ clusters, kind, cardSize, density = 1, center, radii, seed, hue = 0.2, inner = 0.62, innerColor = '#24361a', dark = 0.45 }) {
  const r = rng(seed), nz = noise3(seed + 7);
  const pos = [], nor = [], uv = [], col = [], idx = [];
  const c0 = new THREE.Color(), nrm = V3(), cn = V3(), tA = V3(), tB = V3(), nn = V3(), p = V3();
  const ymin = center.y - radii.y;
  const inners = [];
  for (const cl of clusters) {
    const nCards = Math.max(3, Math.round(density * 12 * (cl.r * cl.r) / (cardSize * cardSize)));
    for (let k = 0; k < nCards; k++) {
      const th = TAU * r(), ph = Math.acos(2 * r() - 1), rad = cl.r * (0.42 + 0.58 * Math.pow(r(), 0.55));
      p.set(Math.sin(ph) * Math.cos(th), Math.cos(ph) * 0.9, Math.sin(ph) * Math.sin(th)).multiplyScalar(rad).add(cl.c);
      nrm.set((p.x - center.x) / radii.x, (p.y - center.y) / radii.y, (p.z - center.z) / radii.z);
      const e = nrm.length(); nrm.normalize();
      cn.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize().addScaledVector(nrm, 0.9).normalize();
      tA.crossVectors(cn, Math.abs(cn.y) < 0.9 ? UP : V3(1, 0, 0)).normalize().applyAxisAngle(cn, r() * TAU);
      tB.crossVectors(cn, tA);
      const s = cardSize * (0.72 + 0.56 * r()) * 0.5;
      nn.copy(nrm).multiplyScalar(0.8).addScaledVector(cn, 0.2).normalize();
      const ao = dark + (1 - dark) * smooth((e - 0.3) / 0.7);
      const low = 0.55 + 0.45 * smooth((p.y - ymin) / (1.6 * radii.y));
      c0.setHSL(hue + (r() - 0.5) * 0.08, 0.1 + r() * 0.2, 0.74 + r() * 0.17 + nz(p.x * 0.6, p.y * 0.6, p.z * 0.6) * 0.05, THREE.SRGBColorSpace).multiplyScalar(ao * low);
      const cell = Math.floor(r() * 4), u0 = (cell % 2) * 0.5, v0 = Math.floor(cell / 2) * 0.5;
      const b0 = pos.length / 3;
      for (const [a, b, uu, vv] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) {
        pos.push(p.x + (tA.x * a + tB.x * b) * s, p.y + (tA.y * a + tB.y * b) * s, p.z + (tA.z * a + tB.z * b) * s);
        nor.push(nn.x, nn.y, nn.z);
        uv.push(u0 + uu * 0.5, v0 + vv * 0.5);
        col.push(c0.r, c0.g, c0.b);
      }
      idx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3, b0, b0 + 2, b0 + 1, b0, b0 + 3, b0 + 2);
    }
    if (inner > 0) {
      const ig = new THREE.IcosahedronGeometry(cl.r * inner, 1);
      const ip = ig.attributes.position, iu = ig.attributes.uv;
      for (let i = 0; i < iu.count; i++) iu.setXY(i, iu.getX(i) * 3, iu.getY(i) * 1.5);
      for (let i = 0; i < ip.count; i++) {
        p.fromBufferAttribute(ip, i);
        const f = 1 + 0.28 * nz(p.x * 3 + cl.c.x, p.y * 3 + cl.c.y, p.z * 3 + cl.c.z);
        ip.setXYZ(i, p.x * f + cl.c.x, p.y * f * 0.9 + cl.c.y, p.z * f + cl.c.z);
      }
      nrm.set((cl.c.x - center.x) / radii.x, (cl.c.y - center.y) / radii.y, (cl.c.z - center.z) / radii.z);
      const ao = 0.55 + 0.45 * smooth((nrm.length() - 0.2) / 0.8);
      const gl = ao * (0.85 + 0.15 * r());
      inners.push(tint(ig, hsl(innerColor, (r() - 0.5) * 0.03, -0.4, 0.45).multiplyScalar(gl)));
    }
  }
  const out = [];
  if (pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    out.push(mesh(g, foliageMat(kind), { name: 'follaje' }));
  }
  if (inners.length) out.push(mesh(mergeKeep(inners, true), innerFoliageMat(kind), { name: 'follajeInterior' }));
  return out;
}

// Hojas 3D (base en el origen, crecen hacia +Z, cara superior +Y; largo 1, ancho relativo).
const LEAF_SHAPES = {
  heart: (t) => Math.sin(PI * Math.pow(t, 0.7)) * (1 - 0.12 * t),
  oval: (t) => Math.pow(Math.sin(PI * t), 0.75),
  lance: (t) => Math.pow(Math.sin(PI * t), 1.15),
  fiddle: (t) => Math.sin(PI * Math.pow(t, 1.45)) * (1 - 0.18 * Math.exp(-Math.pow((t - 0.42) / 0.12, 2))),
  blade: (t) => 1 - t * t,
};
const _leafGeo = new Map();
function leafGeo(kind = 'oval', { n = 4, width = 0.45, fold = 0.22, droop = 0.18 } = {}) {
  const key = [kind, n, width, fold, droop].join('|');
  let g = _leafGeo.get(key);
  if (g) return g;
  const shape = LEAF_SHAPES[kind] || LEAF_SHAPES.oval;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, w = width * (i === n ? 0.03 : Math.max(0.06, shape(t))), y = -droop * t * t;
    pos.push(-w, y + fold * w, t, 0, y, t, w, y + fold * w, t);
    uv.push(0.5 - w, t, 0.5, t, 0.5 + w, t);
  }
  for (let i = 0; i < n; i++) { const a = i * 3; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  _leafGeo.set(key, g);
  return g;
}
// Matriz que orienta una hoja: base en pos, eje +Z hacia dir, cara superior hacia 'up'.
const _ox = V3(), _oy = V3(), _oz = V3();
function orient(pos, dir, up, sx, sy, sz) {
  _oz.copy(dir).normalize();
  _ox.crossVectors(up, _oz);
  if (_ox.lengthSq() < 1e-8) _ox.crossVectors(Math.abs(_oz.x) < 0.9 ? V3(1, 0, 0) : V3(0, 0, 1), _oz);
  _ox.normalize(); _oy.crossVectors(_oz, _ox);
  return new THREE.Matrix4().makeBasis(_ox.multiplyScalar(sx), _oy.multiplyScalar(sy), _oz.multiplyScalar(sz)).setPosition(pos);
}
const leafMat = (key, color, rough = 0.6) => std('hoja:' + key, { color, roughness: rough, metalness: 0, side: THREE.DoubleSide });
const stemMat = () => std('tallo', { color: 0x4f6b2c, roughness: 0.8 });

// Macetas: 'terracota' (cono con collarín) o 'negra' (cilíndrica moderna). Devuelve geometrías.
function potParts(M, style, rTop, h) {
  const out = [];
  if (style === 'negra') {
    const rb = rTop * 0.86, t = 0.012;
    out.push([lathe([[0, 0.004], [rb - 0.01, 0], [rb, 0.01], [rTop, h - 0.004], [rTop - 0.003, h], [rTop - t, h], [rb - t + 0.004, 0.05], [0, 0.05]], 28), mat(M, 'plasticBlack', 0x1a1a1a)]);
  } else {
    const rb = rTop * 0.72, ch = h * 0.17, t = 0.014;
    out.push([lathe([[0, 0.002], [rb - 0.008, 0], [rb, 0.01], [rTop - 0.012, h - ch], [rTop + 0.006, h - ch + 0.004], [rTop + 0.01, h - 0.01], [rTop + 0.004, h], [rTop - t, h], [rTop - t - 0.004, h - ch], [rb - t, 0.04], [0, 0.04]], 28), mat(M, 'terracotta', 0xb2603a)]);
  }
  return out;
}
const soilGeo = (r, y) => new THREE.CircleGeometry(r, 20).rotateX(-PI / 2).translate(0, y, 0);

// ---------------------------------------------------------------- macetero bajo
/**
 * Macetero bajo y largo con gramíneas ornamentales (con plumas), lavandas y arbustos redondeados.
 * finish: 'steel' (chapa negra con borde de madera) | 'concrete' (hormigón alisado con borde de madera).
 * Largo sobre X, frente +Z.
 */
export function makePlanter(M, { w = 3.0, d = 0.4, h = 0.45, seed = 2, finish = 'steel' } = {}) {
  return cached(M, keyOf('planter', { w, d, h, seed, finish }), () => {
    const g = new THREE.Group(); g.name = 'macetero';
    const B = new Batcher();
    const r = rng(seed);
    const shell = finish === 'concrete' ? mat(M, 'concreteSmooth', 0xa8a49c) : mat(M, 'chapaNegra', 0x1c1d1f);
    const wood = mat(M, 'woodRustic', 0x8a6440), soil = mat(M, 'dirt', 0x5a4632);
    const t = finish === 'concrete' ? 0.05 : 0.02, cap = 0.075, ch = 0.03, hb = h - ch;
    addUV(B, box(w, hb, t, 0, hb / 2, d / 2 - t / 2), shell);
    addUV(B, box(w, hb, t, 0, hb / 2, -d / 2 + t / 2), shell);
    addUV(B, box(t, hb, d - 2 * t, -w / 2 + t / 2, hb / 2, 0), shell);
    addUV(B, box(t, hb, d - 2 * t, w / 2 - t / 2, hb / 2, 0), shell);
    if (finish !== 'concrete') addUV(B, box(w - 0.04, 0.02, d - 0.04, 0, 0.01, 0), shell);
    // borde de madera (tapajuntas) con esquinas a inglete simuladas
    addUV(B, rbox(w + 0.01, ch, cap, 0.006, 0, h - ch / 2, d / 2 - cap / 2 + 0.005), wood, { u: 0.3, v: 0.1 });
    addUV(B, rbox(w + 0.01, ch, cap, 0.006, 0, h - ch / 2, -d / 2 + cap / 2 - 0.005), wood, { u: 1.1, v: 0.5 });
    addUV(B, rbox(cap, ch, d - 2 * cap + 0.012, 0.006, -w / 2 + cap / 2 - 0.005, h - ch / 2, 0), wood, { u: 2.1, v: 0.2 });
    addUV(B, rbox(cap, ch, d - 2 * cap + 0.012, 0.006, w / 2 - cap / 2 + 0.005, h - ch / 2, 0), wood, { u: 0.7, v: 0.9 });
    const ys = h - 0.06;
    addUV(B, box(w - 2 * t, 0.02, d - 2 * t, 0, ys - 0.01, 0), soil);
    g.add(B.build('macetero'));
    // plantas: ritmo arbusto · lavanda · gramínea · lavanda · gramínea … arbusto
    const grass = [], lav = [], shrubs = [], gCol = [], lCol = [];
    const n = Math.max(3, Math.round((w - 0.3) / 0.3));
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.2 + ((w - 0.4) * i) / (n - 1) + (r() - 0.5) * 0.06;
      const z = (r() - 0.5) * (d - 0.16) * 0.5;
      const kind = (i === 0 || i === n - 1) ? 'shrub' : (i % 2 ? 'lav' : 'grass');
      if (kind === 'shrub') shrubs.push(V3(x, ys, z));
      else if (kind === 'lav') { lav.push(mtx(x, ys, z, 0, r() * TAU, 0, 0.85 + r() * 0.3)); lCol.push(hsl('#ffffff', 0, 0, -r() * 0.12)); }
      else { grass.push(mtx(x, ys, z, 0, r() * TAU, 0, 0.8 + r() * 0.35)); gCol.push(hsl('#ffffff', 0, 0, -r() * 0.15)); }
    }
    addInst(g, instanced(grassClumpGeo(seed), grassMat(), grass, gCol, { name: 'gramineas' }));
    addInst(g, instanced(lavenderGeo(seed + 1), grassMat(), lav, lCol, { name: 'lavandas' }));
    shrubs.forEach((c, i) => {
      const cc = c.clone().add(V3(0, 0.16, 0));
      for (const m of buildCrown({ clusters: [{ c: cc, r: 0.17 }], kind: 'ligustro', cardSize: 0.15, density: 1.8, center: cc, radii: V3(0.2, 0.18, 0.2), seed: seed + 3 + i, hue: 0.22, inner: 0.8, dark: 0.55 })) g.add(m);
    });
    g.userData = { kind: 'planter', soilY: ys };
    return g;
  });
}
const grassMat = () => std('gramineas', { color: 0xffffff, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
// Mata de gramínea (tipo Pennisetum) con hojas arqueadas y plumas; colores por vértice.
function grassClumpGeo(seed) {
  return cachedTex('grass' + (seed % 3), () => {
    const r = rng(500 + (seed % 3)), parts = [];
    const cBase = new THREE.Color('#2f4a1c'), cMid = new THREE.Color('#5d7f34'), cTip = new THREE.Color('#b9ab6c');
    const blade = (a, el, len, wid, base) => {
      const n = 5, pos = [], col = [], idx = [];
      const dir = V3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
      const side = V3(-Math.sin(a), 0, Math.cos(a));
      for (let i = 0; i <= n; i++) {
        const t = i / n, w = wid * (1 - t * 0.92);
        const p = base.clone().addScaledVector(dir, len * t);
        p.y -= len * 0.55 * t * t * Math.cos(el);
        p.addScaledVector(V3(Math.cos(a), 0, Math.sin(a)), len * 0.25 * t * t);
        pos.push(p.x - side.x * w, p.y, p.z - side.z * w, p.x + side.x * w, p.y, p.z + side.z * w);
        const c = t < 0.5 ? cBase.clone().lerp(cMid, t * 2) : cMid.clone().lerp(cTip, (t - 0.5) * 2 * 0.8);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
      for (let i = 0; i < n; i++) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      bg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      bg.setIndex(idx); bg.computeVertexNormals();
      parts.push(bg);
    };
    for (let i = 0; i < 34; i++) {
      const a = r() * TAU, el = 0.95 + r() * 0.5;
      blade(a, el, 0.38 + r() * 0.28, 0.006 + r() * 0.003, V3(Math.cos(a) * 0.03 * r(), 0, Math.sin(a) * 0.03 * r()));
    }
    // plumas en tallos finos
    for (let i = 0; i < 9; i++) {
      const a = r() * TAU, el = 1.15 + r() * 0.3, len = 0.5 + r() * 0.2;
      const top = V3(Math.cos(a) * Math.cos(el) * len, Math.sin(el) * len, Math.sin(a) * Math.cos(el) * len);
      parts.push(tint(cylBetween(V3(0, 0, 0), top, 0.002, 0.0015, 3), new THREE.Color('#7d8a4a')));
      const dir = top.clone().normalize();
      const pl = lathe([[0, 0], [0.007, 0.025], [0.009, 0.07], [0.006, 0.12], [0, 0.14]], 6);
      _q.setFromUnitVectors(UP, dir); pl.applyQuaternion(_q).translate(top.x, top.y, top.z);
      parts.push(tint(pl, hsl('#c7b48e', 0, 0, (r() - 0.5) * 0.1)));
    }
    return mergeKeep(parts, true);
  });
}
// Mata de lavanda: hojas grises cortas + varas con espigas violetas.
function lavenderGeo(seed) {
  return cachedTex('lav' + (seed % 3), () => {
    const r = rng(600 + (seed % 3)), parts = [];
    const cLeaf = new THREE.Color('#6f7f5c'), cStem = new THREE.Color('#7f8a5e'), cFl = new THREE.Color('#6a4fa3');
    for (let i = 0; i < 26; i++) {
      const a = r() * TAU, el = 0.7 + r() * 0.7, len = 0.1 + r() * 0.08;
      const lg = leafGeo('blade', { n: 2, width: 0.06, fold: 0, droop: 0.15 }).clone();
      lg.applyMatrix4(orient(V3(Math.cos(a) * 0.04, 0.01, Math.sin(a) * 0.04), V3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)), UP, len * 0.9, len, len));
      parts.push(tint(lg, hsl(cLeaf, 0, 0, (r() - 0.5) * 0.1)));
    }
    for (let i = 0; i < 17; i++) {
      const a = r() * TAU, el = 1.2 + r() * 0.3, len = 0.3 + r() * 0.12;
      const top = V3(Math.cos(a) * Math.cos(el) * len, Math.sin(el) * len, Math.sin(a) * Math.cos(el) * len);
      parts.push(tint(cylBetween(V3(0, 0.02, 0), top, 0.0022, 0.0018, 3), cStem));
      const dir = top.clone().normalize();
      const sp = lathe([[0, 0], [0.008, 0.01], [0.009, 0.035], [0.006, 0.06], [0, 0.075]], 5);
      _q.setFromUnitVectors(UP, dir); sp.applyQuaternion(_q).translate(top.x, top.y, top.z);
      parts.push(tint(sp, hsl(cFl, (r() - 0.5) * 0.03, 0, (r() - 0.5) * 0.1)));
    }
    return mergeKeep(parts, true);
  });
}

// ---------------------------------------------------------------- planta en maceta
/**
 * Planta en maceta. type: 'monstera' | 'ficus' (lira) | 'olivo' | 'helecho' | 'cactus'.
 * h = altura total aproximada (maceta + planta). Maceta de terracota o negra según el tipo/semilla.
 */
export function makePottedPlant(M, { type = 'monstera', h = 1.2, seed = 3, pot } = {}) {
  return cached(M, keyOf('potted', { type, h, seed, pot }), () => {
    const g = new THREE.Group(); g.name = 'planta:' + type;
    const r = rng(seed);
    const style = pot || ((type === 'cactus' || type === 'olivo' || (type === 'helecho' && r() < 0.5)) ? 'terracota' : 'negra');
    const K = { monstera: [0.27, 0.16], ficus: [0.24, 0.13], olivo: [0.26, 0.15], helecho: [0.4, 0.2], cactus: [0.26, 0.13] }[type] || [0.27, 0.15];
    const ph = clamp(h * K[0], 0.16, 0.45), pr = clamp(h * K[1], 0.1, 0.26);
    const B = new Batcher();
    for (const [geo, m] of potParts(M, style, pr, ph)) addUV(B, geo, m);
    const ys = ph - 0.035;
    addUV(B, soilGeo(pr - 0.012, ys), mat(M, 'dirt', 0x5a4632));
    g.add(B.build('maceta'));
    const top = h - ph;
    if (type === 'monstera') buildMonstera(g, r, ys, top, pr);
    else if (type === 'ficus') buildFicus(g, r, ys, top, pr);
    else if (type === 'olivo') buildOlive(g, r, ys, top, seed);
    else if (type === 'helecho') buildFern(g, r, ys, top, pr);
    else buildCactus(g, r, ys, top, pr);
    g.userData = { kind: 'pottedPlant', type, potRadius: pr, potHeight: ph };
    return g;
  });
}
function buildMonstera(g, r, ys, H, pr) {
  const t = monsteraTex();
  const lm = own('monstera', () => new THREE.MeshStandardMaterial({ map: t ? t.map : null, alphaMap: t ? t.alphaMap : null, alphaTest: t ? 0.5 : 0, color: t ? 0xffffff : 0x2f5a25, roughness: 0.55, side: THREE.DoubleSide }));
  const stems = [], leaves = [];
  const n = 7 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + r() * 0.3, out = 0.2 + 0.8 * (i / n), size = (0.36 + 0.2 * r()) * clamp(H / 0.85, 0.6, 1.4);
    const tipH = ys + H * (0.62 + 0.36 * (1 - out));
    const reach = pr * 0.3 + H * 0.26 * out;
    const p0 = V3(Math.cos(a) * 0.02, ys, Math.sin(a) * 0.02);
    const p2 = V3(Math.cos(a) * reach, tipH, Math.sin(a) * reach);
    const p1 = V3(Math.cos(a) * reach * 0.35, lerp(ys, tipH, 0.75), Math.sin(a) * reach * 0.35);
    stems.push(sweep(curvePts([p0, p1, p2], 8), (u) => lerp(0.008, 0.005, u), { radial: 5 }));
    // hoja: plano subdividido curvado, base en el extremo del pecíolo
    const lg = new THREE.PlaneGeometry(1, 1, 4, 4);
    const pp = lg.attributes.position;
    for (let k = 0; k < pp.count; k++) {
      const x = pp.getX(k), y = pp.getY(k) + 0.5;
      pp.setXYZ(k, x, y, 0.22 * x * x + 0.12 * y * y);
    }
    lg.computeVertexNormals();
    const dir = V3(Math.cos(a) * 0.62, -0.78 + 0.3 * r(), Math.sin(a) * 0.62).normalize();
    // la hoja cuelga del pecíolo hacia afuera, con la cara mirando afuera-arriba
    const m = orient(p2, dir, V3(Math.cos(a), 0.55, Math.sin(a)).normalize(), size, size, size);
    const fix = new THREE.Matrix4().makeRotationX(PI / 2 - 0.25);
    lg.applyMatrix4(fix).applyMatrix4(m);
    leaves.push(lg);
  }
  g.add(mesh(mergeKeep(stems), std('peciolo', { color: 0x557a32, roughness: 0.7 }), { name: 'peciolos' }));
  g.add(mesh(mergeKeep(leaves), lm, { name: 'hojas' }));
}
function buildFicus(g, r, ys, H, pr) {
  const trunk = curvePts([[0, ys, 0], [0.02, ys + H * 0.35, 0.01], [-0.01, ys + H * 0.7, 0.02], [0.01, ys + H * 0.98, 0]], 10);
  g.add(mesh(sweep(trunk, (u) => lerp(0.018, 0.008, u), { radial: 6 }), std('ficusTronco', { color: 0x6b5a48, roughness: 0.85 }), { name: 'tronco' }));
  const curve = new THREE.CatmullRomCurve3(trunk);
  const mats = [], cols = [];
  const n = 34 + Math.floor(r() * 8);
  for (let i = 0; i < n; i++) {
    const t = 0.4 + 0.6 * Math.pow(i / n, 0.8), a = i * 2.39996;
    const p = curve.getPoint(t);
    const len = (0.24 + 0.12 * r()) * (1 - 0.3 * (t - 0.3)) * clamp(H / 1.1, 0.6, 1.3);
    const dir = V3(Math.cos(a), 0.75 - t * 0.55 + (r() - 0.5) * 0.4, Math.sin(a)).normalize();
    mats.push(orient(p, dir, UP, len * 0.95, len, len));
    cols.push(hsl('#2e5a22', (r() - 0.5) * 0.03, (r() - 0.5) * 0.1, (r() - 0.5) * 0.08));
  }
  addInst(g, instanced(leafGeo('fiddle', { n: 5, width: 0.6, fold: 0.14, droop: 0.2 }), leafMat('ficus', 0xffffff, 0.42), mats, cols, { name: 'hojas' }));
}
function buildOlive(g, r, ys, H, seed) {
  const bark = barkMat('olivo');
  const parts = [], tips = [];
  const trunk = curvePts([[0, ys, 0], [0.03, ys + H * 0.18, 0.02], [-0.02, ys + H * 0.35, 0.03], [0.01, ys + H * 0.48, 0]], 10);
  parts.push(sweep(trunk, (u) => lerp(0.035, 0.022, u), { radial: 7, tile: 0.2 }));
  const top = trunk[trunk.length - 1];
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7 + r(), el = 0.5 + r() * 0.5, L = H * (0.25 + r() * 0.12);
    const end = top.clone().add(V3(Math.cos(a) * Math.cos(el) * L, Math.sin(el) * L, Math.sin(a) * Math.cos(el) * L));
    const mid = top.clone().lerp(end, 0.5).add(V3((r() - 0.5) * 0.05, 0.03, (r() - 0.5) * 0.05));
    parts.push(sweep(curvePts([top, mid, end], 6), (u) => lerp(0.016, 0.006, u), { radial: 5, tile: 0.2 }));
    tips.push(end);
  }
  g.add(mesh(mergeKeep(parts), bark, { name: 'ramas' }));
  const cy = ys + H * 0.72, R = H * 0.33;
  for (const m of buildCrown({ clusters: tips.map((c) => ({ c, r: H * 0.17 })).concat([{ c: V3(0, cy + H * 0.05, 0), r: H * 0.18 }]), kind: 'olivo', cardSize: H * 0.17, density: 1.7, center: V3(0, cy, 0), radii: V3(R, R * 0.8, R), seed: seed + 9, hue: 0.2, inner: 0.45, innerColor: '#3d4a2c', dark: 0.55 })) g.add(m);
}
function buildFern(g, r, ys, H, pr) {
  const t = fernTex();
  const fm = own('helecho', () => new THREE.MeshStandardMaterial({ map: t ? t.map : null, alphaMap: t ? t.alphaMap : null, alphaTest: t ? 0.45 : 0, color: t ? 0xffffff : 0x3f6f2a, roughness: 0.7, side: THREE.DoubleSide }));
  const fronds = [];
  const n = 44 + Math.floor(r() * 10);
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + r() * 0.2, rise = 1.1 + r() * 1.1, len = (0.32 + r() * 0.22) * clamp(H / 0.45, 0.6, 1.5), wid = 0.1 + r() * 0.035;
    const seg = 7, pos = [], uv = [], idx = [];
    const dir = V3(Math.cos(a), 0, Math.sin(a)), side = V3(-Math.sin(a), 0, Math.cos(a));
    for (let k = 0; k <= seg; k++) {
      const u = k / seg;
      const p = V3(0, ys + 0.01, 0).addScaledVector(dir, 0.03 + len * u * 0.8).add(V3(0, len * (rise * u - (rise + 0.5) * u * u) * 0.75, 0));
      p.y = Math.max(p.y, 0.04 + 0.05 * u);
      const tw = 0.3 * u;
      for (const sg of [-1, 1]) {
        const w = wid * 0.5 * sg;
        pos.push(p.x + side.x * w, p.y + w * tw, p.z + side.z * w);
        uv.push(sg < 0 ? 0 : 1, u);
      }
    }
    for (let k = 0; k < seg; k++) { const q = k * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    fg.setIndex(idx); fg.computeVertexNormals();
    fronds.push(fg);
  }
  g.add(mesh(mergeKeep(fronds), fm, { name: 'frondes' }));
}
function buildCactus(g, r, ys, H, pr) {
  const ribs = 8;
  const cm = std('cactus', { color: 0xffffff, vertexColors: true, roughness: 0.6 });
  const parts = [], areoles = [];
  const column = (pts, rad) => {
    const geo = sweep(pts, rad, { radial: ribs * 4, capEnd: false, radMod: (i, th) => 1 - 0.14 * Math.pow(0.5 - 0.5 * Math.cos(ribs * th), 1.5) });
    // cúpula redondeada en la punta
    const last = pts[pts.length - 1], dir = last.clone().sub(pts[pts.length - 2]).normalize();
    const rt = typeof rad === 'function' ? rad(1) : rad;
    const dome = new THREE.SphereGeometry(rt * 0.93, ribs * 2, 6, 0, TAU, 0, PI / 2);
    _q.setFromUnitVectors(UP, dir); dome.applyQuaternion(_q).translate(last.x, last.y, last.z);
    const pa = geo.attributes.position, nrm = geo.attributes.normal, c = new Float32Array(pa.count * 3), ring = ribs * 4 + 1;
    for (let i = 0; i < pa.count; i++) {
      const j = i % (ribs * 4 + 1), th = (j / (ribs * 4)) * TAU, ridge = 0.5 + 0.5 * Math.cos(ribs * th);
      const col = hsl('#3f6a33', 0, 0, -0.05 + ridge * 0.07);
      c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    parts.push(geo, tint(dome, hsl('#3f6a33', 0, 0, 0.02)));
    // aréolas sobre las aristas (vértices de cresta del propio barrido)
    const rings = pa.count / ring;
    for (let i = 1; i < rings - 1; i++) {
      for (let j = 0; j < ribs; j++) {
        const k = i * ring + j * 4;
        areoles.push(mtx(pa.getX(k) + nrm.getX(k) * 0.002, pa.getY(k) + nrm.getY(k) * 0.002, pa.getZ(k) + nrm.getZ(k) * 0.002, r() * 3, r() * 3, 0, 0.0045));
      }
    }
  };
  const top = ys + H;
  const main = curvePts([[0, ys - 0.02, 0], [0.01, ys + H * 0.4, 0], [-0.01, top - H * 0.05, 0.01]], 12);
  column(main, (u) => lerp(pr * 0.48, pr * 0.42, u));
  const arms = 1 + Math.floor(r() * 2.5);
  for (let i = 0; i < arms; i++) {
    const a = r() * TAU, y0 = ys + H * (0.3 + 0.25 * r()), out = pr * (0.9 + 0.5 * r()), hh = H * (0.25 + 0.25 * r());
    const pts = curvePts([[Math.cos(a) * pr * 0.3, y0, Math.sin(a) * pr * 0.3], [Math.cos(a) * out, y0 + 0.04, Math.sin(a) * out], [Math.cos(a) * out * 1.05, y0 + hh, Math.sin(a) * out * 1.05]], 10);
    column(pts, (u) => lerp(pr * 0.32, pr * 0.3, u));
  }
  g.add(mesh(mergeKeep(parts, true), cm, { name: 'cactus' }));
  addInst(g, instanced(new THREE.OctahedronGeometry(1, 0), std('areola', { color: 0xe8e2cc, roughness: 0.9 }), areoles, null, { cast: false, name: 'areolas' }));
}

// ---------------------------------------------------------------- planta colgante (potus)
/**
 * Potus colgante en maceta colgada de 3 cordones. Origen en el gancho; todo cuelga hacia -Y.
 * drop = extensión total aproximada bajo el gancho (las guías más largas llegan a -drop).
 */
export function makeHangingPlant(M, { seed = 4, drop = 0.8 } = {}) {
  return cached(M, keyOf('hanging', { seed, drop }), () => {
    const g = new THREE.Group(); g.name = 'potusColgante';
    const r = rng(seed);
    const cordL = clamp(drop * 0.4, 0.22, 0.45), pr = 0.1, ph = 0.13;
    const yRim = -cordL, yBot = yRim - ph;
    const B = new Batcher();
    const potM = mat(M, 'plasticWhite', 0xeeeeea);
    addUV(B, lathe([[0, yBot + 0.002], [pr * 0.7, yBot], [pr * 0.78, yBot + 0.008], [pr, yRim - 0.012], [pr + 0.008, yRim - 0.006], [pr + 0.008, yRim], [pr - 0.008, yRim], [pr * 0.72, yBot + 0.03], [0, yBot + 0.03]], 24), potM);
    addUV(B, soilGeo(pr - 0.01, yRim - 0.02), mat(M, 'dirt', 0x5a4632));
    const cord = std('yute', { color: 0xa08a64, roughness: 1 });
    for (let k = 0; k < 3; k++) {
      const a = k * TAU / 3 + 0.3;
      B.add(cylBetween([0, -0.03, 0], [Math.cos(a) * (pr + 0.006), yRim + 0.004, Math.sin(a) * (pr + 0.006)], 0.0025, 0.0025, 4), cord);
    }
    B.add(new THREE.TorusGeometry(0.018, 0.003, 6, 16).translate(0, -0.02, 0), mat(M, 'steelBlack', 0x18191b));
    B.add(new THREE.CylinderGeometry(0.006, 0.006, 0.014, 8).translate(0, -0.007, 0), mat(M, 'steelBlack', 0x18191b));
    g.add(B.build('maceta'));
    // guías: salen del borde, se abren y caen
    const stems = [], mats = [], cols = [];
    const nV = 7 + Math.floor(r() * 4);
    const addLeaf = (p, dir, size, up = UP) => {
      mats.push(orient(p, dir, up, size * 0.95, size, size));
      cols.push(r() < 0.25 ? hsl('#6d8f3a', (r() - 0.5) * 0.02, 0, (r() - 0.5) * 0.1) : hsl('#2f6a28', (r() - 0.5) * 0.03, (r() - 0.5) * 0.1, (r() - 0.5) * 0.1));
    };
    for (let i = 0; i < nV; i++) {
      const a = (i / nV) * TAU + r() * 0.5, len = (drop - cordL - 0.02) * (0.45 + 0.55 * r()) + 0.12;
      const o = V3(Math.cos(a), 0, Math.sin(a));
      const p0 = V3(o.x * (pr - 0.02), yRim + 0.01, o.z * (pr - 0.02));
      const ctrl = [p0, p0.clone().addScaledVector(o, 0.06).add(V3(0, 0.02, 0)), p0.clone().addScaledVector(o, 0.1 + r() * 0.04).add(V3(0, -0.08, 0))];
      let y = ctrl[2].y, x = ctrl[2].x, z = ctrl[2].z;
      while (y > yRim - len) { y -= 0.1; x += o.x * 0.012 + (r() - 0.5) * 0.03; z += o.z * 0.012 + (r() - 0.5) * 0.03; ctrl.push(V3(x, y, z)); }
      const pts = curvePts(ctrl, ctrl.length * 3);
      stems.push(sweep(pts, 0.0024, { radial: 4 }));
      const curve = new THREE.CatmullRomCurve3(pts);
      const nL = Math.floor(curve.getLength() / 0.05);
      for (let k = 1; k <= nL; k++) {
        const t = k / (nL + 0.5), p = curve.getPointAt(t), tg = curve.getTangentAt(t);
        const sd = (k % 2 ? 1 : -1);
        const outw = V3(p.x, 0, p.z).normalize();
        const dir = outw.clone().multiplyScalar(0.8).addScaledVector(V3(-tg.z, 0, tg.x).normalize(), sd * 0.6).add(V3(0, -0.2 + 0.4 * r(), 0)).normalize();
        addLeaf(p, dir, (0.065 + 0.03 * r()) * (1 - 0.35 * t), outw.clone().add(V3(0, 0.4, 0)).normalize());
      }
    }
    // mata de hojas sobre la tierra
    for (let k = 0; k < 16; k++) {
      const a = r() * TAU, rr = r() * pr * 0.8;
      addLeaf(V3(Math.cos(a) * rr, yRim - 0.01, Math.sin(a) * rr), V3(Math.cos(a) * 0.7, 0.6 + r() * 0.4, Math.sin(a) * 0.7), 0.07 + 0.03 * r());
    }
    g.add(mesh(mergeKeep(stems), stemMat(), { name: 'guias' }));
    addInst(g, instanced(leafGeo('heart', { n: 4, width: 0.62, fold: 0.15, droop: 0.12 }), leafMat('potus', 0xffffff, 0.5), mats, cols, { name: 'hojasPotus' }));
    g.userData = { kind: 'hangingPlant', drop };
    return g;
  });
}

// ---------------------------------------------------------------- jardín vertical
/**
 * Jardín vertical: bastidor negro, fondo de fieltro y vegetación densa y variada (bolsillos
 * de plantas: filodendro/potus, hojas lanceoladas, hojitas chicas, matas tipo carex, flores).
 * Largo sobre X (w), alto h, frente +Z; espesor del bastidor ~0,15 (z ∈ [-0,075, 0,075]).
 */
export function makeGreenWall(M, { w = 4.8, h = 2.3, seed = 5 } = {}) {
  return cached(M, keyOf('greenwall', { w, h, seed }), () => {
    const g = new THREE.Group(); g.name = 'jardinVertical';
    const r = rng(seed), nz = noise3(seed);
    const B = new Batcher();
    const frame = mat(M, 'steelBlack', 0x18191b), zb = -0.075, zf = 0.075, fw = 0.05;
    addUV(B, box(w, h, 0.03, 0, h / 2, zb + 0.015), std('fieltro', { color: 0x1e2a16, roughness: 1 }));
    addUV(B, box(w + 2 * fw, fw, zf - zb, 0, h + fw / 2, 0), frame);
    addUV(B, box(fw, h + fw, zf - zb, -w / 2 - fw / 2, (h + fw) / 2, 0), frame);
    addUV(B, box(fw, h + fw, zf - zb, w / 2 + fw / 2, (h + fw) / 2, 0), frame);
    // bandeja de goteo inferior
    addUV(B, box(w + 2 * fw, 0.08, 0.16, 0, 0.04, 0.005), frame);
    g.add(B.build('bastidor'));
    // tipos de planta: [forma, largo, ancho, color base, variación, hojas por bolsillo]
    const types = [
      { k: 'heart', len: [0.15, 0.27], wid: 0.62, col: '#2c5e24', dl: 0.12, n: [6, 9], w: 0.3 },
      { k: 'heart', len: [0.1, 0.17], wid: 0.6, col: '#6b9a3a', dl: 0.1, n: [7, 10], w: 0.12 },
      { k: 'lance', len: [0.2, 0.32], wid: 0.24, col: '#2f5a26', dl: 0.1, n: [6, 9], w: 0.2 },
      { k: 'oval', len: [0.07, 0.11], wid: 0.42, col: '#3e6b2c', dl: 0.14, n: [11, 16], w: 0.16 },
      { k: 'oval', len: [0.06, 0.1], wid: 0.45, col: '#6a3a52', dl: 0.08, n: [9, 13], w: 0.07 },
      { k: 'blade', len: [0.26, 0.42], wid: 0.035, col: '#2a4a20', dl: 0.08, n: [10, 14], w: 0.15 },
    ];
    const pick = () => { let x = r() * types.reduce((a, t) => a + t.w, 0); for (const t of types) { x -= t.w; if (x <= 0) return t; } return types[0]; };
    const buckets = types.map(() => ({ mats: [], cols: [] }));
    const flowers = [], fCols = [];
    const step = 0.2;
    const nx = Math.round(w / step), ny = Math.round(h / step);
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const cx = -w / 2 + (ix + 0.5 + (iy % 2) * 0.5 - 0.25) * (w / nx) + (r() - 0.5) * 0.15, cy = 0.26 + (iy + 0.5) * ((h - 0.3) / ny) + (r() - 0.5) * 0.13;
        // parches: el ruido agrupa especies vecinas
        const T = nz(cx * 0.9, cy * 0.9, 0) > 0.35 && r() < 0.7 ? types[3] : pick();
        const ti = types.indexOf(T), bk = buckets[ti];
        const n = T.n[0] + Math.floor(r() * (T.n[1] - T.n[0]));
        for (let k = 0; k < n; k++) {
          const a = r() * TAU, sp = 0.75 + r() * 0.35;
          const dir = V3(Math.cos(a) * sp, Math.sin(a) * sp * 0.8 - (T.k === 'blade' ? 0.8 : 0.35), 0.3 + r() * 0.45).normalize();
          const len = lerp(T.len[0], T.len[1], r());
          const p = V3(cx + Math.cos(a) * 0.03 * r(), cy + Math.sin(a) * 0.03 * r(), zb + 0.04 + r() * 0.045);
          bk.mats.push(orient(p, dir, V3(0, 0.45, 1).normalize(), len, len, len));
          bk.cols.push(hsl(T.col, (r() - 0.5) * 0.04, (r() - 0.5) * 0.12, (r() - 0.5) * T.dl * 2));
        }
        if (r() < 0.08) {
          const fc = ['#e0457a', '#f2f0e6', '#f0b43a', '#c13a3a'][Math.floor(r() * 4)];
          for (let k = 0; k < 5; k++) { flowers.push(mtx(cx + (r() - 0.5) * 0.08, cy + (r() - 0.5) * 0.08, zb + 0.1 + r() * 0.05, r() * 3, r() * 3, r() * 3, 0.012 + r() * 0.008)); fCols.push(hsl(fc, 0, 0, (r() - 0.5) * 0.1)); }
        }
      }
    }
    types.forEach((T, i) => {
      const geo = leafGeo(T.k, T.k === 'blade' ? { n: 3, width: T.wid, fold: 0, droop: 0.35 } : { n: 3, width: T.wid, fold: 0.2, droop: 0.15 });
      addInst(g, instanced(geo, leafMat('muro' + i, 0xffffff, T.k === 'lance' ? 0.4 : 0.6), buckets[i].mats, buckets[i].cols, { name: 'hojas' + i }));
    });
    addInst(g, instanced(new THREE.IcosahedronGeometry(1, 0), std('flores', { color: 0xffffff, roughness: 0.7 }), flowers, fCols, { cast: false, name: 'flores' }));
    g.userData = { kind: 'greenWall', w, h };
    return g;
  });
}

// ---------------------------------------------------------------- enredadera
/**
 * Enredadera (tipo uña de gato) sobre un muro: plano XY, frente +Z, origen en el piso al centro.
 * Crecimiento aleatorio desde el pie del muro, con ramificación, hojas en pares y flores amarillas.
 */
export function makeVines(M, { w = 3, h = 2.4, density = 1, seed = 6 } = {}) {
  return cached(M, keyOf('vines', { w, h, density, seed }), () => {
    const g = new THREE.Group(); g.name = 'enredadera';
    const r = rng(seed);
    const stems = [], leaves = [], lCols = [], flowers = [], fCols = [];
    const cell = 0.07, occ = new Map();
    const occKey = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell);
    const roots = Math.max(2, Math.round(w * 2.4 * density));
    const maxLeaves = Math.round(240 * w * h * density);
    const queue = [];
    for (let i = 0; i < roots; i++) queue.push({ p: V3(-w / 2 + (i + 0.5) * (w / roots) + (r() - 0.5) * 0.3, 0.02, 0.012), d: V3((r() - 0.5) * 0.6, 1, 0).normalize(), len: h * (0.55 + 0.6 * r()), depth: 0 });
    let guard = 0;
    while (queue.length && guard++ < 900 && leaves.length < maxLeaves) {
      const s = queue.shift();
      const pts = [s.p.clone()];
      let p = s.p.clone(), d = s.d.clone(), L = 0;
      while (L < s.len && leaves.length < maxLeaves) {
        d.x += (r() - 0.5) * 0.8; d.y += 0.045 + (r() - 0.5) * 0.3; d.z = 0; d.normalize();
        p = p.clone().addScaledVector(d, 0.06); p.z = 0.01 + 0.006 * Math.sin(L * 9);
        if (p.x < -w / 2 || p.x > w / 2 || p.y > h - 0.02 || p.y < 0) break;
        pts.push(p); L += 0.06;
        // par de hojas en el nudo + hojas de relleno alrededor (forman un manto, no una guirnalda)
        for (let e = 0; e < 4; e++) {
          const q = e < 2 ? p.clone() : p.clone().add(V3((r() - 0.5) * 0.2, (r() - 0.5) * 0.15, 0.008 + r() * 0.02));
          const k = occKey(q.x, q.y), c = occ.get(k) || 0;
          if (c >= 3 || q.x < -w / 2 || q.x > w / 2 || q.y > h || q.y < 0.02) continue;
          occ.set(k, c + 1);
          const a = e < 2 ? Math.atan2(d.x * (e ? 1 : -1), -d.y * (e ? 1 : -1)) : r() * TAU;
          const dir = V3(Math.cos(a) * 0.8, Math.sin(a) * 0.6 - 0.45, 0.45 + r() * 0.4).normalize();
          const size = 0.055 + r() * 0.035;
          leaves.push(orient(q, dir, V3(0, 0.3, 1).normalize(), size * 0.9, size, size));
          lCols.push(hsl('#3b6a2a', (r() - 0.5) * 0.04, (r() - 0.5) * 0.1, (r() - 0.5) * 0.12));
        }
        if (r() < 0.035 * density) {
          for (let f = 0; f < 2 + Math.floor(r() * 2); f++) {
            const fd = V3((r() - 0.5) * 0.8, (r() - 0.5) * 0.6, 1).normalize();
            _q.setFromUnitVectors(UP, fd);
            const fp = p.clone().add(V3((r() - 0.5) * 0.04, (r() - 0.5) * 0.04, 0.01));
            flowers.push(new THREE.Matrix4().compose(fp, _q.clone(), V3(1, 1, 1).multiplyScalar(0.8 + r() * 0.4)));
            fCols.push(hsl('#f2c21a', (r() - 0.5) * 0.02, 0, (r() - 0.5) * 0.08));
          }
        }
        if (s.depth < 4 && r() < 0.13 * (0.6 + 0.4 * density)) {
          const sg = r() < 0.5 ? -1 : 1;
          queue.push({ p: p.clone(), d: V3(d.x + sg * (0.8 + r() * 0.6), d.y * 0.6, 0).normalize(), len: (s.len - L) * (0.5 + 0.5 * r()) + 0.3, depth: s.depth + 1 });
        }
      }
      const sp = pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1);
      if (sp.length > 1) stems.push(sweep(sp, (u) => lerp(0.006 - s.depth * 0.001, 0.002, u), { radial: 4 }));
    }
    if (stems.length) g.add(mesh(mergeKeep(stems), std('tallo:enredadera', { color: 0x5b4a33, roughness: 0.9 }), { name: 'tallos' }));
    addInst(g, instanced(leafGeo('lance', { n: 2, width: 0.34, fold: 0.18, droop: 0.15 }), leafMat('enredadera', 0xffffff, 0.55), leaves, lCols, { name: 'hojas' }));
    // flor tubular (trompeta) amarilla
    const fl = lathe([[0.003, 0], [0.006, 0.012], [0.009, 0.03], [0.018, 0.042], [0.02, 0.046]], 7);
    addInst(g, instanced(fl, std('flor:amarilla', { color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide }), flowers, fCols, { cast: false, name: 'flores' }));
    g.userData = { kind: 'vines', w, h };
    return g;
  });
}

// =====================================================================
// ILUMINACIÓN DECORATIVA Y EQUIPOS DE TECHO (sin luces reales: ver userData)
// =====================================================================

// Puntos de una catenaria (aprox. parabólica) entre a y b con flecha 'sag' a mitad de vano.
function catenaryPts(a, b, sag, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(V3(lerp(a.x, b.x, t), lerp(a.y, b.y, t) - 4 * sag * t * (1 - t), lerp(a.z, b.z, t)));
  }
  return pts;
}
// Material emisivo derivado de uno de M con otro color (cacheado por color).
function tintedEmissive(base, color) {
  return own('emisivo:' + base.uuid + ':' + color, () => {
    const m = base.clone();
    if (m.emissive) m.emissive.set(color); else if (m.color) m.color.set(color);
    return m;
  });
}

/**
 * Guirnalda de lamparitas: cable negro con catenaria entre puntos consecutivos (coordenadas del
 * grupo padre; el grupo devuelto tiene origen 0), portalámparas y lamparitas emisivas instanciadas.
 * userData.bulbs = Vector3[] (centros), userData.lightAnchors = Vector3[] (~1 cada 2,5 m).
 */
export function makeStringLights(M, { points = [[0, 3, 0], [4, 3, 0]], sag = 0.3, spacing = 0.45, color = '#ffb46b', seed = 7 } = {}) {
  const g = new THREE.Group(); g.name = 'guirnalda';
  const r = rng(seed);
  const P = points.map((p) => (p.isVector3 ? p.clone() : V3(p[0], p[1], p[2])));
  const cable = mat(M, 'plasticBlack', 0x1a1a1a);
  const base = mat(M, 'bulbWarm', 0xffb46b, { emissive: 0xffb46b, emissiveIntensity: 3 });
  const bulbM = String(color).toLowerCase() === '#ffb46b' ? base : tintedEmissive(base, color);
  const cables = [], mats = [], bulbs = [], anchors = [];
  const SOCK = 0.042, BR = 0.024;
  let toNext = spacing * 0.5, total = 0, nextAnchor = 1.25;
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i], b = P[i + 1], span = a.distanceTo(b);
    if (span < 1e-3) continue;
    const s = Math.min(sag, span * 0.45);
    const pts = catenaryPts(a, b, s, Math.max(10, Math.ceil(span / 0.15)));
    cables.push(sweep(pts, 0.0035, { radial: 5, capEnd: false }));
    // recorrido por longitud de arco
    for (let k = 1; k < pts.length; k++) {
      const p0 = pts[k - 1], p1 = pts[k], seg = p0.distanceTo(p1);
      let d = 0;
      while (toNext <= seg - d) {
        d += toNext; toNext = spacing;
        const p = p0.clone().lerp(p1, d / seg);
        const sw = (r() - 0.5) * 0.25, tw = r() * TAU;
        const m = new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(sw, tw, (r() - 0.5) * 0.2)), V3(1, 1, 1));
        mats.push(m);
        bulbs.push(V3(0, -SOCK - BR, 0).applyMatrix4(m));
      }
      toNext -= seg - d;
      // anclas de luz real cada ~2,5 m
      const before = total; total += seg;
      while (nextAnchor <= total) { anchors.push(p0.clone().lerp(p1, (nextAnchor - before) / seg).add(V3(0, -SOCK - BR, 0))); nextAnchor += 2.5; }
    }
  }
  if (!anchors.length && P.length > 1) anchors.push(P[0].clone().lerp(P[P.length - 1], 0.5).add(V3(0, -sag - SOCK, 0)));
  if (cables.length) g.add(mesh(mergeKeep(cables), cable, { cast: false, name: 'cable' }));
  const sock = lathe([[0, -SOCK], [0.0105, -SOCK], [0.0115, -SOCK + 0.006], [0.011, -0.008], [0.006, 0], [0, 0.002]], 8);
  addInst(g, instanced(sock, cable, mats, null, { cast: false, name: 'portalamparas' }));
  // lamparita globo (G45) bajo el portalámparas
  const y0 = -SOCK;
  const bulb = lathe([[0, y0 - 2 * BR - 0.006], [BR * 0.55, y0 - 2 * BR - 0.003], [BR * 0.95, y0 - BR * 1.45], [BR, y0 - BR * 0.95], [BR * 0.8, y0 - BR * 0.35], [0.0085, y0 - 0.004], [0.008, y0 + 0.001], [0, y0 + 0.001]], 10);
  addInst(g, instanced(bulb, bulbM, mats, null, { cast: false, receive: false, name: 'lamparitas' }));
  g.userData = { kind: 'stringLights', bulbs, lightAnchors: anchors, color, length: total };
  return g;
}

/**
 * Colgante Edison: florón, cable textil, portalámparas, lamparita con filamento visible y pantalla:
 * 'cage' (jaula de alambre negro), 'dome' (campana metálica negra) o 'bare' (sola).
 * Origen en el techo; cuelga hacia -Y. userData.bulbOffset = centro de la lamparita (local).
 */
export function makePendantLamp(M, { cord = 0.9, shade = 'cage', seed = 8 } = {}) {
  return cached(M, keyOf('pendant', { cord, shade, seed }), () => {
    const g = new THREE.Group(); g.name = 'colgante';
    const r = rng(seed);
    const B = new Batcher({ cast: true });
    const black = mat(M, 'steelBlack', 0x18191b);
    const brass = own('bronce', () => new THREE.MeshStandardMaterial({ color: 0xb08a4a, metalness: 1, roughness: 0.35 }));
    const textile = std('cableTextil', { color: 0x161412, roughness: 1 });
    // florón
    B.add(lathe([[0, -0.026], [0.046, -0.025], [0.055, -0.01], [0.056, 0], [0, 0]], 24), black);
    // cable textil
    const yS = -cord;
    B.add(new THREE.CylinderGeometry(0.0032, 0.0032, cord - 0.03, 6).translate(0, -0.026 - (cord - 0.03) / 2, 0), textile);
    // portalámparas de bronce con anillos
    const sH = 0.07;
    B.add(lathe([[0, yS - sH], [0.0185, yS - sH], [0.0195, yS - sH + 0.006], [0.0175, yS - sH + 0.01], [0.0175, yS - 0.02], [0.0195, yS - 0.016], [0.0195, yS - 0.008], [0.009, yS], [0, yS + 0.001]], 18), brass);
    // lamparita ST64 (vidrio ámbar translúcido + filamento emisivo)
    const yb = yS - sH, L = 0.14, R = 0.032;
    const glass = own('vidrioEdison', () => new THREE.MeshStandardMaterial({ color: 0xffc98a, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.32, emissive: 0xff9a40, emissiveIntensity: 0.35, depthWrite: false }));
    const prof = [[0, yb - L], [R * 0.45, yb - L + 0.004], [R * 0.85, yb - L + 0.018], [R, yb - L + 0.045], [R * 0.93, yb - L + 0.075], [R * 0.6, yb - 0.035], [0.0135, yb - 0.012], [0.0135, yb], [0, yb]];
    const glassGeo = lathe(prof, 20);
    g.add(B.build('colgante'));
    g.add(mesh(glassGeo, glass, { cast: false, receive: false, name: 'vidrio' }));
    // filamento: lazos verticales (emisivo fuerte) y soportes
    const fil = [], sup = [], yc = yb - L * 0.55;
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TAU + r() * 0.2, ca = Math.cos(a) * 0.011, sa = Math.sin(a) * 0.011;
      fil.push(sweep(curvePts([[ca * 0.3, yb - 0.03, sa * 0.3], [ca, yc + 0.02, sa], [ca * 1.1, yc - 0.03, sa * 1.1], [ca * 0.4, yc - 0.045, sa * 0.4]], 10), 0.0007, { radial: 3 }));
    }
    sup.push(cylBetween([0, yb - 0.004, 0], [0, yc - 0.045, 0], 0.0012, 0.0012, 4));
    const filM = mat(M, 'bulbWarm', 0xffb46b, { emissive: 0xffb46b, emissiveIntensity: 4 });
    g.add(mesh(mergeKeep(fil), filM, { cast: false, receive: false, name: 'filamento' }));
    g.add(mesh(mergeKeep(sup), std('soporteFilamento', { color: 0x777777, metalness: 1, roughness: 0.4 }), { cast: false, name: 'soporte' }));
    // pantalla
    const S = new Batcher();
    if (shade === 'cage') {
      const rc = R + 0.012, wires = [];
      const n = 8, rot = r() * 0.5;
      for (let k = 0; k < n; k++) {
        const a = rot + (k / n) * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const pts = [[0.024, yb + 0.004], [rc * 0.8, yb - 0.02], [rc, yb - 0.06], [rc * 0.98, yb - 0.1], [rc * 0.6, yb - L - 0.008], [0.004, yb - L - 0.014]].map(([rr, y]) => V3(ca * rr, y, sa * rr));
        wires.push(sweep(curvePts(pts, 12), 0.0011, { radial: 3 }));
      }
      for (const [rr, y] of [[0.024, yb + 0.004], [rc, yb - 0.06], [rc * 0.95, yb - 0.11]]) wires.push(new THREE.TorusGeometry(rr, 0.0014, 4, 24).rotateX(PI / 2).translate(0, y, 0));
      for (const w of wires) S.add(w, black);
    } else if (shade === 'dome') {
      // campana: cara exterior negra (borde→arriba) e interior blanca (arriba→borde)
      // campana clásica (cuenco invertido): sube vertical junto al portalámparas y se abre hacia el borde
      const top = yS - 0.02, H = 0.17, Rr = 0.16, outer = [], inner = [];
      const shape = [[0.024, 0], [0.04, -0.008], [0.07, -0.022], [0.1, -0.045], [0.125, -0.075], [0.143, -0.105], [0.153, -0.135], [0.158, -0.16], [0.16, -0.17]];
      for (const [rr, y] of shape) { outer.push([rr * Rr / 0.16, top + y * H / 0.17]); inner.push([rr * Rr / 0.16 - 0.0018, top + y * H / 0.17 - 0.0015]); }
      S.add(lathe(outer.slice().reverse(), 32), black);
      S.add(lathe(inner, 32), mat(M, 'paintWhite', 0xf0efe9));
      S.add(new THREE.TorusGeometry(Rr - 0.0009, 0.0016, 4, 40).rotateX(PI / 2).translate(0, outer[outer.length - 1][1], 0), black);
    }
    if (shade !== 'bare') g.add(S.build('pantalla'));
    g.userData = { kind: 'pendant', bulbOffset: V3(0, yb - L * 0.55, 0), shade };
    return g;
  });
}

/** Ventilador de techo blanco de 3 palas (como los existentes). Origen en el techo; cuelga 'drop'.
 *  El rotor (palas) es el hijo 'rotor': rotarlo en Y para animar (userData.rotor). */
export function makeCeilingFan(M, { drop = 0.35 } = {}) {
  const g = new THREE.Group(); g.name = 'ventilador';
  const white = mat(M, 'plasticWhite', 0xeeeeea), metal = mat(M, 'paintWhite', 0xf0efe9);
  const B = new Batcher();
  const yM = -drop;
  B.add(lathe([[0, -0.07], [0.03, -0.07], [0.07, -0.03], [0.078, -0.004], [0.078, 0], [0, 0]], 24), white);
  B.add(new THREE.CylinderGeometry(0.011, 0.011, Math.max(0.02, drop - 0.16), 10).translate(0, -0.065 - Math.max(0.02, drop - 0.16) / 2, 0), metal);
  // carcasa del motor
  B.add(lathe([[0, yM], [0.05, yM + 0.002], [0.085, yM + 0.025], [0.1, yM + 0.06], [0.095, yM + 0.09], [0.06, yM + 0.12], [0.02, yM + 0.135], [0, yM + 0.137]], 28), white);
  g.add(B.build('ventilador'));
  const rotor = new THREE.Group(); rotor.name = 'rotor';
  const R = new Batcher();
  R.add(lathe([[0, yM - 0.035], [0.035, yM - 0.03], [0.062, yM - 0.012], [0.066, yM + 0.002], [0, yM + 0.002]], 24), white);
  for (let k = 0; k < 3; k++) {
    const a = (k * TAU) / 3;
    // brazo (planchuela) y pala con paso de 12°
    const arm = box(0.16, 0.008, 0.035).translate(0.15, 0, 0);
    tf(arm, [0, yM + 0.025, 0], [0, a, -0.05]);
    R.add(arm, metal);
    const bl = new THREE.BoxGeometry(0.56, 0.006, 1, 8, 1, 1);
    const p = bl.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i) + 0.28, w = lerp(0.095, 0.125, x / 0.56); p.setXYZ(i, x, p.getY(i), p.getZ(i) * w); }
    bl.computeVertexNormals();
    tf(bl, [0.2, 0, 0], [0.21, 0, 0]);
    tf(bl, [0, yM + 0.02, 0], [0, a, -0.06]);
    R.add(bl, white);
  }
  rotor.add(R.build('palas'));
  g.add(rotor);
  g.userData = { kind: 'ceilingFan', diameter: 2 * 0.76 };
  hidden(g.userData, 'rotor', rotor);
  return g;
}

/** Unidad interior de aire split blanca 0,9 × 0,3 × 0,22. Origen: centro de la cara trasera
 *  (apoyada en la pared); frente +Z. */
export function makeSplitAC(M) {
  return cached(M, 'splitAC', () => {
    const g = new THREE.Group(); g.name = 'splitAC';
    const B = new Batcher();
    const white = mat(M, 'plasticWhite', 0xeeeeea), dark = std('plasticoGrisOscuro', { color: 0x3a3d40, roughness: 0.6 });
    const W = 0.9, H = 0.3, D = 0.22;
    B.add(rbox(W, H, D - 0.01, 0.035, 0, 0, (D - 0.01) / 2, 2), white);
    // frente levemente abombado
    const fp = new THREE.BoxGeometry(W - 0.03, 0.2, 0.012, 12, 6, 1);
    const p = fp.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + 0.008 * Math.cos((p.getY(i) / 0.2) * PI) + 0.006 * Math.cos((p.getX(i) / W) * PI));
    fp.computeVertexNormals();
    B.add(fp.translate(0, 0.035, D - 0.004), white);
    // salida de aire inferior con aleta
    B.add(box(W - 0.1, 0.045, 0.07, 0, -H / 2 + 0.04, D - 0.04), dark);
    B.add(tf(box(W - 0.12, 0.004, 0.06), [0, -H / 2 + 0.018, D - 0.002], [0.55, 0, 0]), white);
    // rejilla superior de toma
    for (let i = 0; i < 14; i++) B.add(box(W - 0.08, 0.004, 0.006, 0, H / 2 + 0.0015, 0.03 + i * 0.011), dark);
    // visor con display
    B.add(rbox(0.07, 0.022, 0.004, 0.003, W / 2 - 0.12, -0.035, D + 0.0045), std('visorAC', { color: 0x0e1115, roughness: 0.2 }));
    g.add(B.build('split'));
    const led = mesh(box(0.012, 0.006, 0.002, W / 2 - 0.1, -0.035, D + 0.0068), mat(M, 'screenBlue', 0x3a7aff, { emissive: 0x3a7aff, emissiveIntensity: 1.5 }), { cast: false, receive: false, name: 'display' });
    g.add(led);
    g.userData = { kind: 'splitAC', outlet: V3(0, -H / 2 + 0.03, D) };
    return g;
  });
}

/** Luminaria fluorescente vieja de 2 tubos T8 (canal de chapa esmaltada). Origen en el techo.
 *  userData.emitter = { length, y, width } para el integrador (RectAreaLight o puntuales). */
export function makeFluorescent(M, { length = 1.22, on = true } = {}) {
  return cached(M, keyOf('fluo', { length, on }), () => {
    const g = new THREE.Group(); g.name = 'fluorescente';
    const B = new Batcher();
    const body = mat(M, 'paintWhite', 0xf0efe9), grey = std('zocaloFluo', { color: 0xb8b8b0, roughness: 0.5 });
    const L = length + 0.06, yt = -0.068;
    B.add(box(L, 0.045, 0.065, 0, -0.0225, 0), body);
    B.add(tf(box(L - 0.01, 0.004, 0.03), [0, -0.046, 0.032], [0.6, 0, 0]), body);
    B.add(tf(box(L - 0.01, 0.004, 0.03), [0, -0.046, -0.032], [-0.6, 0, 0]), body);
    for (const sx of [-1, 1]) B.add(box(0.025, 0.05, 0.075, sx * (length / 2 + 0.0125), -0.05, 0), grey);
    g.add(B.build('fluorescente'));
    const tubeM = on ? mat(M, 'ledCool', 0xeaf2ff, { emissive: 0xeaf2ff, emissiveIntensity: 3 }) : mat(M, 'plasticWhite', 0xeeeeea);
    const T = new Batcher({ cast: false });
    for (const z of [-0.018, 0.018]) {
      T.add(new THREE.CylinderGeometry(0.013, 0.013, length - 0.03, 12).rotateZ(PI / 2).translate(0, yt, z), tubeM);
      for (const sx of [-1, 1]) T.add(new THREE.CylinderGeometry(0.0135, 0.0135, 0.016, 12).rotateZ(PI / 2).translate(sx * (length / 2 - 0.008), yt, z), mat(M, 'aluminumGrey', 0x9ea3a8));
    }
    g.add(T.build('tubos'));
    g.userData = { kind: 'fluorescent', emitter: { length: length - 0.03, y: yt, width: 0.07 }, on };
    return g;
  });
}

/** Perfil LED lineal negro colgado con 2 tensores; difusor opal emisivo (M.ledCool).
 *  Origen en el techo. userData.emitter = { length, y } (y = cara del difusor). */
export function makeLinearLED(M, { length = 2.4, drop = 0.6, on = true } = {}) {
  return cached(M, keyOf('linearLED', { length, drop, on }), () => {
    const g = new THREE.Group(); g.name = 'perfilLED';
    const B = new Batcher();
    const black = mat(M, 'steelBlack', 0x18191b), alu = mat(M, 'aluminumGrey', 0x9ea3a8);
    const L = length, ph = 0.075, yb = -drop, yt = yb + ph;
    B.add(rbox(L, ph, 0.05, 0.004, 0, yb + ph / 2, 0), black);
    for (const sx of [-1, 1]) {
      const x = sx * (L / 2 - 0.25);
      B.add(new THREE.CylinderGeometry(0.0008, 0.0008, drop - ph - 0.03, 4).translate(x, yt + (drop - ph - 0.03) / 2, 0), alu);
      B.add(new THREE.CylinderGeometry(0.013, 0.013, 0.03, 12).translate(x, -0.015, 0), alu);
      B.add(new THREE.CylinderGeometry(0.004, 0.004, 0.02, 8).translate(x, yt + 0.01, 0), alu);
    }
    // cable de alimentación negro hasta el techo
    const cx = -L / 2 + 0.12;
    B.add(sweep(curvePts([[cx, yt, 0], [cx - 0.04, yt + 0.15, 0.02], [cx - 0.02, -0.25, 0.01], [cx, -0.03, 0]], 12), 0.0025, { radial: 4 }), mat(M, 'plasticBlack', 0x1a1a1a));
    B.add(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 14).translate(cx, -0.01, 0), black);
    g.add(B.build('perfil'));
    const dif = on ? mat(M, 'ledCool', 0xeaf2ff, { emissive: 0xeaf2ff, emissiveIntensity: 3 }) : mat(M, 'plasticWhite', 0xeeeeea);
    g.add(mesh(box(L - 0.02, 0.004, 0.038, 0, yb - 0.001, 0), dif, { cast: false, receive: false, name: 'difusor' }));
    g.userData = { kind: 'linearLED', emitter: { length: L - 0.02, y: yb - 0.003, width: 0.038 }, on };
    return g;
  });
}

/** Riel negro de techo con spots cilíndricos orientables, apuntando hacia -Y e inclinados 'tilt'
 *  rad hacia +Z. Origen en el techo; largo sobre X. userData.spots = [{ position, direction }]. */
export function makeTrackLight(M, { length = 3, spots = 4, tilt = 0.5 } = {}) {
  return cached(M, keyOf('track', { length, spots, tilt }), () => {
    const g = new THREE.Group(); g.name = 'rielSpots';
    const B = new Batcher();
    const black = mat(M, 'steelBlack', 0x18191b);
    const lens = mat(M, 'ledWarm', 0xffc78a, { emissive: 0xffc78a, emissiveIntensity: 3 });
    B.add(box(length, 0.032, 0.036, 0, -0.016, 0), black);
    B.add(box(length - 0.02, 0.004, 0.012, 0, -0.0335, 0), std('ranuraRiel', { color: 0x050505, roughness: 0.9 }));
    for (const sx of [-1, 1]) B.add(rbox(0.02, 0.034, 0.038, 0.004, sx * (length / 2 + 0.008), -0.017, 0), black);
    const dir = V3(0, -Math.cos(tilt), Math.sin(tilt));
    const out = [], lenses = [];
    for (let i = 0; i < spots; i++) {
      const x = -length / 2 + ((i + 0.5) * length) / spots;
      B.add(rbox(0.032, 0.026, 0.044, 0.004, x, -0.046, 0), black);
      B.add(new THREE.CylinderGeometry(0.006, 0.006, 0.04, 8).translate(x, -0.078, 0), black);
      const pv = V3(x, -0.105, 0);
      // horquilla (dos placas a los lados del cabezal)
      for (const sx of [-1, 1]) B.add(box(0.004, 0.05, 0.018, x + sx * 0.036, -0.1, 0), black);
      B.add(box(0.076, 0.006, 0.018, x, -0.077, 0), black);
      // cabezal: cilindro con aletas atrás y aro frontal; se arma apuntando a -Y y se inclina
      const head = [];
      head.push(lathe([[0, -0.072], [0.022, -0.072], [0.022, -0.082], [0.033, -0.082], [0.033, -0.075], [0.03, -0.07], [0.03, 0.04], [0.026, 0.05], [0, 0.05]], 20));
      for (const y of [0.028, 0.016, 0.004]) head.push(new THREE.CylinderGeometry(0.034, 0.034, 0.004, 20).translate(0, y, 0));
      for (const h of head) { tf(h, [0, 0, 0], [-tilt, 0, 0]); h.translate(pv.x, pv.y, pv.z); B.add(h, black); }
      const lg = new THREE.CircleGeometry(0.021, 16).rotateX(PI / 2).translate(0, -0.074, 0);
      tf(lg, [0, 0, 0], [-tilt, 0, 0]); lg.translate(pv.x, pv.y, pv.z);
      lenses.push(lg);
      out.push({ position: pv.clone().addScaledVector(dir, 0.074), direction: dir.clone() });
    }
    g.add(B.build('riel'));
    g.add(mesh(mergeKeep(lenses), lens, { cast: false, receive: false, name: 'lentes' }));
    g.userData = { kind: 'trackLight', spots: out };
    return g;
  });
}

// =====================================================================
// VEHÍCULOS — largo sobre X, frente hacia +X, origen en el piso al centro de la huella.
// Lado derecho del vehículo = +Z (mirando hacia +X). Ruedas: grupos con eje de giro = Z local.
// Para avanzar hacia +X: wheel.rotation.z -= distancia / userData.wheelRadius.
// =====================================================================

// Pintura de carrocería: claves de M para blanco/gris/rojo; otros colores, laca con clearcoat propia.
function carPaint(M, color) {
  const c = String(color).toLowerCase();
  if (c === 'white' || c === 'blanco') return mat(M, 'carPaintWhite', 0xf2f2ee);
  if (c === 'grey' || c === 'gray' || c === 'gris') return mat(M, 'carPaintGrey', 0x5a5e62);
  if (c === 'red' || c === 'rojo') return mat(M, 'carPaintRed', 0x9a1414);
  const named = { black: '#141518', negro: '#141518', silver: '#b9bdc1', plata: '#b9bdc1', blue: '#1f3a6e', azul: '#1f3a6e', orange: '#ff7a00', naranja: '#ff7a00' };
  const hex = named[c] || color;
  return own('pintura:' + hex, () => new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.32, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.06 }));
}
// Patente Mercosur (Argentina) en canvas.
function plateTex(text, w = 512, h = 166) {
  return cachedTex('patente:' + text + w, () => {
    const c = canvas2d(w, h); if (!c) return null;
    const x = c.getContext('2d');
    x.fillStyle = '#f4f4f0'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#1d3f8f'; x.fillRect(0, 0, w, h * 0.22);
    x.fillStyle = '#fff'; x.font = `bold ${Math.round(h * 0.13)}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('REPÚBLICA ARGENTINA', w / 2, h * 0.11);
    x.fillStyle = '#6fa8dc'; x.fillRect(w * 0.04, h * 0.05, w * 0.05, h * 0.12);
    x.fillStyle = '#111'; x.font = `bold ${Math.round(h * 0.56)}px sans-serif`;
    x.fillText(text, w / 2, h * 0.63);
    x.strokeStyle = '#222'; x.lineWidth = 6; x.strokeRect(3, 3, w - 6, h - 6);
    return texFrom(c, { repeat: false });
  });
}
function plateText(r, moto = false) {
  const L = 'ABCDEFGHJKLMNPRSTUVWXYZ', D = '0123456789';
  const l = () => L[Math.floor(r() * L.length)], d = () => D[Math.floor(r() * 10)];
  return moto ? `A${d()}${d()}${d()} ${l()}${l()}${l()}` : `A${l()} ${d()}${d()}${d()} ${l()}${l()}`;
}
function plateMesh(r, moto, w, h) {
  const t = plateTex(plateText(r, moto), 512, Math.round(512 * h / w));
  const m = own('patente:' + (t ? t.uuid : 'x'), () => new THREE.MeshStandardMaterial({ map: t, color: t ? 0xffffff : 0xf0f0f0, roughness: 0.45, metalness: 0.1 }));
  return mesh(new THREE.PlaneGeometry(w, h), m, { cast: false, name: 'patente' });
}
// Interpolación lineal por tramos de pares [s, valor].
function kf(arr, s) {
  if (s <= arr[0][0]) return arr[0][1];
  for (let i = 1; i < arr.length; i++) {
    if (s <= arr[i][0]) { const [s0, v0] = arr[i - 1], [s1, v1] = arr[i]; return v0 + ((v1 - v0) * (s - s0)) / (s1 - s0); }
  }
  return arr[arr.length - 1][1];
}

// Perfiles por tipo (s = distancia desde la cola, en metros): techo/capot (top), línea de
// cintura (belt), bajo (bot), semiancho máximo (w) y del techo (wt). Ventanas en rangos de s.
const CAR_SPECS = {
  van: {
    L: 4.3, W: 1.85, H: 1.85, wb: 2.7, fo: 0.87, wr: 0.315, tw: 0.195, rim: 0.19, wheel: 'steel', crown: 0.02,
    top: [[0, 1.79], [0.04, 1.82], [0.15, 1.84], [2.92, 1.84], [3.04, 1.79], [3.66, 1.16], [3.8, 1.1], [4.12, 0.99], [4.24, 0.9], [4.3, 0.8]],
    belt: [[0, 1.13], [3.5, 1.1], [3.7, 1.07]],
    bot: [[0, 0.33], [0.22, 0.27], [0.55, 0.25], [3.75, 0.25], [4.12, 0.28], [4.3, 0.34]],
    w: [[0, 0.88], [0.07, 0.915], [0.25, 0.925], [3.85, 0.925], [4.12, 0.885], [4.3, 0.8]],
    wt: [[0, 0.8], [0.12, 0.83], [2.92, 0.83], [3.66, 0.76], [3.85, 0.78], [4.3, 0.66]],
    side: [[2.46, 3.62]], band: [2.42, 3.66], ws: [3.04, 3.68], rear: null, rearCap: true,
    seams: [3.06, 2.44, 1.34], handles: [2.58, 1.45], bumper: 'black',
    bf: [0.43, 0.3], br: [0.45, 0.27], grille: [0.62, 0.15, 0.78], hl: [0.86, 0.6, 0.3, 0.15], tl: [1.06, 0.84, 0.075, 0.42], plateF: 0.43, plateR: [0.47, true],
  },
  suv: {
    L: 4.5, W: 1.85, H: 1.65, wb: 2.68, fo: 0.93, wr: 0.355, tw: 0.235, rim: 0.229, wheel: 'alloy', crown: 0.025,
    top: [[0, 1.08], [0.06, 1.34], [0.18, 1.55], [0.42, 1.63], [2.68, 1.65], [2.84, 1.6], [3.55, 1.12], [3.72, 1.08], [4.25, 0.98], [4.42, 0.9], [4.5, 0.76]],
    belt: [[0, 1.06], [0.4, 1.07], [3.4, 0.99], [3.6, 0.97]],
    bot: [[0, 0.44], [0.16, 0.37], [0.5, 0.31], [4.0, 0.31], [4.33, 0.36], [4.5, 0.44]],
    w: [[0, 0.86], [0.09, 0.91], [0.28, 0.925], [4.0, 0.925], [4.3, 0.875], [4.5, 0.77]],
    wt: [[0, 0.6], [0.35, 0.69], [2.7, 0.71], [3.55, 0.69], [3.75, 0.74], [4.5, 0.6]],
    side: [[0.46, 1.12], [1.22, 2.2], [2.3, 3.5]], band: [0.42, 3.54], ws: [2.86, 3.55], rear: [0.04, 0.36], rearCap: false,
    seams: [3.14, 2.25, 1.2], handles: [2.36, 1.3], bumper: 'paint',
    bf: [0.5, 0.32], br: [0.54, 0.3], grille: [0.74, 0.14, 0.86], hl: [0.86, 0.62, 0.34, 0.1], tl: [0.98, 0.7, 0.3, 0.1], plateF: 0.47, plateR: [0.78, false],
  },
  sedan: {
    L: 4.4, W: 1.75, H: 1.45, wb: 2.65, fo: 0.9, wr: 0.315, tw: 0.205, rim: 0.203, wheel: 'alloy', crown: 0.02,
    top: [[0, 0.98], [0.12, 1.02], [0.55, 1.05], [0.85, 1.08], [1.38, 1.4], [1.6, 1.45], [2.45, 1.45], [2.65, 1.4], [3.35, 1.02], [3.5, 0.98], [4.2, 0.86], [4.33, 0.78], [4.4, 0.68]],
    belt: [[0, 0.95], [1.0, 0.98], [3.3, 0.94]],
    bot: [[0, 0.36], [0.2, 0.3], [0.6, 0.23], [3.8, 0.23], [4.2, 0.28], [4.4, 0.36]],
    w: [[0, 0.82], [0.1, 0.86], [0.3, 0.875], [4.0, 0.875], [4.25, 0.83], [4.4, 0.72]],
    wt: [[0, 0.7], [0.85, 0.66], [1.5, 0.62], [2.5, 0.63], [3.35, 0.66], [4.4, 0.58]],
    side: [[1.3, 2.12], [2.22, 3.3]], band: [1.26, 3.34], ws: [2.66, 3.35], rear: [0.87, 1.38], rearCap: false,
    seams: [3.1, 2.17, 1.25], handles: [2.28, 1.34], bumper: 'paint',
    bf: [0.4, 0.26], br: [0.46, 0.26], grille: [0.6, 0.12, 0.7], hl: [0.72, 0.58, 0.36, 0.1], tl: [0.88, 0.6, 0.32, 0.11], plateF: 0.4, plateR: [0.74, false],
  },
  hatch: {
    L: 3.9, W: 1.7, H: 1.5, wb: 2.5, fo: 0.8, wr: 0.31, tw: 0.185, rim: 0.19, wheel: 'alloy', crown: 0.02,
    top: [[0, 1.0], [0.06, 1.2], [0.22, 1.42], [0.42, 1.49], [2.2, 1.5], [2.36, 1.46], [2.95, 1.02], [3.1, 0.98], [3.75, 0.86], [3.85, 0.78], [3.9, 0.68]],
    belt: [[0, 0.98], [0.5, 0.99], [2.9, 0.95]],
    bot: [[0, 0.38], [0.2, 0.3], [0.5, 0.23], [3.4, 0.23], [3.75, 0.28], [3.9, 0.36]],
    w: [[0, 0.8], [0.08, 0.84], [0.25, 0.85], [3.5, 0.85], [3.75, 0.8], [3.9, 0.7]],
    wt: [[0, 0.6], [0.4, 0.65], [2.2, 0.65], [2.95, 0.64], [3.15, 0.68], [3.9, 0.56]],
    side: [[0.5, 0.95], [1.04, 1.8], [1.9, 2.9]], band: [0.46, 2.94], ws: [2.37, 2.95], rear: [0.05, 0.36], rearCap: false,
    seams: [2.7, 1.86, 1.0], handles: [1.96, 1.1], bumper: 'paint',
    bf: [0.4, 0.26], br: [0.46, 0.26], grille: [0.6, 0.12, 0.66], hl: [0.75, 0.54, 0.32, 0.11], tl: [0.95, 0.6, 0.22, 0.14], plateF: 0.4, plateR: [0.76, false],
  },
};

/**
 * Auto. type: 'van' (furgón compacto tipo Kangoo 4,3 × 1,85 × 1,85), 'suv' (4,5 × 1,85 × 1,65),
 * 'sedan' (4,4 × 1,75 × 1,45), 'hatch' (3,9 × 1,7 × 1,5). color: 'white' | 'grey' | 'red' | hex.
 * Carrocería por secciones (perfil lateral + planta + caída del techo), pasos de rueda recortados.
 * lights: ópticas emisivas (M.headLight / M.tailLight). steer: giro de ruedas delanteras (rad).
 * userData: { length, width, height, wheelRadius, wheelBase, headlights, taillights } y
 * userData.wheels = [Object3D ×4] (no enumerable) con eje de giro en Z local.
 */
export function makeCar(M, { type = 'van', color = 'white', seed = 9, lights = true, steer = 0 } = {}) {
  const S = CAR_SPECS[type] ? CAR_SPECS[type] : CAR_SPECS.van;
  const r = rng(seed);
  const g = new THREE.Group(); g.name = 'auto:' + type;
  const L = S.L, W = S.W, HH = S.H, L2 = L / 2;
  const xF = L2 - S.fo, xR = xF - S.wb, sF = xF + L2, sR = xR + L2, Ra = S.wr + 0.045;
  const paint = carPaint(M, color);
  const black = mat(M, 'plasticBlack', 0x1a1a1a), trim = std('burletes', { color: 0x0b0b0c, roughness: 0.55 });
  const glass = mat(M, 'darkGlass', 0x101418), chrome = mat(M, 'chrome', 0xffffff, { metalness: 1, roughness: 0.08 });
  // ---- sección (semilado +z): 13 puntos [z, y] desde el centro inferior al centro del techo
  const half = (s) => {
    s = clamp(s, 0, L);
    const yt = kf(S.top, s), w = kf(S.w, s), wt = Math.min(kf(S.wt, s), w - 0.05);
    let yb = kf(S.bot, s);
    for (const sa of [sR, sF]) { const ds = s - sa; if (Math.abs(ds) < Ra) yb = Math.max(yb, S.wr + Math.sqrt(Ra * Ra - ds * ds)); }
    const ybelt = Math.min(kf(S.belt, s), yt - 0.05);
    const rb = Math.min(0.09, (ybelt - yb) * 0.3), rt = clamp((yt - ybelt) * 0.35, 0.02, 0.08), wb = w - 0.025;
    const ym = lerp(yb + rb, ybelt, 0.5);
    return [[0, yb], [w * 0.5, yb], [w - rb, yb + 0.005], [w - rb * 0.3, yb + rb * 0.3], [w, yb + rb], [w + 0.006, ym], [w - 0.004, ybelt - 0.045], [wb, ybelt],
      [wt, yt - rt], [wt - rt * 0.3, yt - rt * 0.3], [wt - rt, yt], [wt * 0.5, yt + S.crown * 0.75], [0, yt + S.crown]];
  };
  const surf = (s, t, sign) => {
    const h = half(s), i = clamp(Math.floor(t), 0, 11), f = clamp(t - i, 0, 1);
    return V3(clamp(s, 0, L) - L2, lerp(h[i][1], h[i + 1][1], f), lerp(h[i][0], h[i + 1][0], f) * sign);
  };
  const nrm = (s, t, sign) => {
    const e = 0.01, a = surf(Math.min(L, s + e), t, sign).sub(surf(Math.max(0, s - e), t, sign));
    const b = surf(s, Math.min(12, t + e), sign).sub(surf(s, Math.max(0, t - e), sign));
    const n = a.cross(b).normalize(), p = surf(s, t, sign);
    if (n.dot(V3(0, p.y - HH * 0.45, p.z)) < 0) n.negate();
    return n;
  };
  // ---- carrocería: estaciones a lo largo de X (densas en los pasos de rueda)
  const raw = [];
  for (let s = 0; s < L; s += 0.15) raw.push(s);
  raw.push(L, 0.015, L - 0.015);
  for (const sa of [sR, sF]) { for (let k = -5; k <= 5; k++) raw.push(sa + (k / 5) * Ra * 0.999); raw.push(sa - Ra - 0.004, sa + Ra + 0.004); }
  raw.sort((a, b) => a - b);
  const st = [];
  for (const s of raw) if (s >= 0 && s <= L && (!st.length || s - st[st.length - 1] > 0.008)) st.push(s);
  if (st[st.length - 1] < L) st.push(L);
  const ring = (s) => { const h = half(s), x = s - L2, o = []; for (let k = 0; k < 13; k++) o.push(V3(x, h[k][1], h[k][0])); for (let k = 11; k >= 1; k--) o.push(V3(x, h[k][1], -h[k][0])); return o; };
  const rings = st.map(ring), nR = 24, pos = [], idx = [];
  for (const rg of rings) for (const p of rg) pos.push(p.x, p.y, p.z);
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < nR; j++) {
      const a = i * nR + j, b = i * nR + ((j + 1) % nR), c = (i + 1) * nR + ((j + 1) % nR), d = (i + 1) * nR + j;
      idx.push(a, d, b, b, d, c);
    }
  }
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); body.setIndex(idx); body.computeVertexNormals();
  // tapas delantera y trasera (planas)
  const cap = (rg, sign) => {
    const c = rg.reduce((a, p) => a.add(p), V3()).divideScalar(rg.length), cp = [c.x, c.y, c.z], ci = [];
    for (const p of rg) cp.push(p.x, p.y, p.z);
    for (let j = 0; j < nR; j++) { const a = 1 + j, b = 1 + ((j + 1) % nR); if (sign > 0) ci.push(0, b, a); else ci.push(0, a, b); }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3)); cg.setIndex(ci); cg.computeVertexNormals();
    return cg;
  };
  const B = new Batcher();
  B.add(body, paint); B.add(cap(rings[0], -1), paint); B.add(cap(rings[rings.length - 1], 1), paint);
  // ---- pieles sobre la superficie (vidrios, burletes, juntas): grilla en (s, t) desplazada hacia afuera
  const skin = (s0, s1, t0, t1, sign, off, ns = 6, nt = 2) => {
    const P = [], I = [];
    for (let i = 0; i <= ns; i++) for (let j = 0; j <= nt; j++) {
      const s = lerp(s0, s1, i / ns), t = lerp(t0, t1, j / nt), p = surf(s, t, sign).addScaledVector(nrm(s, t, sign), off);
      P.push(p.x, p.y, p.z);
    }
    for (let i = 0; i < ns; i++) for (let j = 0; j < nt; j++) { const a = i * (nt + 1) + j, b = a + 1, c = a + nt + 2, d = a + nt + 1; I.push(a, d, b, b, d, c); }
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); gg.setIndex(I); gg.computeVertexNormals();
    // orientación: la normal debe apuntar hacia afuera
    const n0 = V3().fromBufferAttribute(gg.attributes.normal, 0), w0 = nrm(s0, t0, sign);
    if (n0.dot(w0) < 0) { const ia = gg.index.array; for (let k = 0; k < ia.length; k += 3) { const tmp = ia[k + 1]; ia[k + 1] = ia[k + 2]; ia[k + 2] = tmp; } gg.computeVertexNormals(); }
    return gg;
  };
  for (const sg of [1, -1]) {
    B.add(skin(S.band[0], S.band[1], 7.0, 8.0, sg, 0.002, 12, 1), trim);
    for (const [a, b] of S.side) B.add(skin(a + 0.02, b - 0.02, 7.08, 7.93, sg, 0.0045, 6, 1), glass);
    B.add(skin(S.ws[0] - 0.01, S.ws[1] + 0.01, 9.85, 12, sg, 0.002, 5, 3), trim);
    B.add(skin(S.ws[0] + 0.025, S.ws[1] - 0.035, 10.15, 12, sg, 0.0045, 5, 3), glass);
    if (S.rear) {
      B.add(skin(S.rear[0] - 0.01, S.rear[1] + 0.01, 9.85, 12, sg, 0.002, 4, 3), trim);
      B.add(skin(S.rear[0] + 0.025, S.rear[1] - 0.03, 10.15, 12, sg, 0.0045, 4, 3), glass);
    }
    for (const s of S.seams) B.add(skin(s - 0.0025, s + 0.0025, 3.7, 7.0, sg, 0.0015, 1, 4), trim);
    // manijas
    for (const s of S.handles) {
      const yb = Math.min(kf(S.belt, s), kf(S.top, s) - 0.05) - 0.085, z = sg * (kf(S.w, s) + 0.012);
      B.add(rbox(0.13, 0.028, 0.022, 0.009, s - L2, yb, z), S.bumper === 'black' ? black : paint);
    }
    // espejo retrovisor sobre la base del parante A
    const sm = S.ws[1] - 0.1, base = surf(sm, 7.3, sg), hc = base.clone().add(V3(-0.02, 0.07, sg * 0.13));
    B.add(barBetween(base, hc.clone().add(V3(0.02, -0.03, -sg * 0.06)), 0.05, 0.02, V3(1, 0, 0)), black);
    B.add(rbox(0.12, 0.11, 0.2, 0.04, hc.x, hc.y, hc.z), S.bumper === 'black' ? black : paint);
    B.add(box(0.006, 0.085, 0.165, hc.x - 0.061, hc.y, hc.z), chrome);
    // pasarruedas (oscuros) y zócalo inferior
    for (const xa of [xR, xF]) {
      const lg = new THREE.CylinderGeometry(Ra - 0.004, Ra - 0.004, 0.34, 16, 1, true, PI / 2, PI).rotateX(PI / 2);
      B.add(lg.translate(xa, S.wr, sg * (W / 2 - 0.17)), own('pasarruedas', () => new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.9, side: THREE.DoubleSide })));
    }
  }
  B.add(box(xF - xR + 2 * Ra + 0.1, 0.1, W - 0.68, (xF + xR) / 2, S.wr * 0.62 + 0.03, 0), trim);
  // vidrios traseros en la tapa (puertas traseras del furgón)
  if (S.rearCap) {
    for (const sg of [1, -1]) {
      B.add(box(0.004, 0.56, 0.7, -L2 - 0.004, 1.44, sg * 0.43), trim);
      B.add(box(0.004, 0.5, 0.64, -L2 - 0.007, 1.44, sg * 0.43), glass);
    }
    B.add(box(0.005, 1.2, 0.012, -L2 - 0.003, 1.05, 0), trim);
  }
  // paragolpes, parrilla y logo
  const bpM = S.bumper === 'black' ? black : paint;
  B.add(rbox(0.26, S.bf[1], W * 0.97, 0.07, L2 - 0.1, S.bf[0], 0, 2), bpM);
  B.add(rbox(0.26, S.br[1], W * 0.97, 0.07, -L2 + 0.1, S.br[0], 0, 2), bpM);
  B.add(rbox(0.2, 0.05, W * 0.86, 0.02, L2 - 0.08, S.bf[0] - S.bf[1] / 2 + 0.03, 0), black);
  B.add(rbox(0.2, 0.05, W * 0.86, 0.02, -L2 + 0.08, S.br[0] - S.br[1] / 2 + 0.03, 0), black);
  B.add(rbox(0.05, S.grille[1], S.grille[2], 0.015, L2 + 0.005, S.grille[0], 0), own('parrilla', () => new THREE.MeshStandardMaterial({ color: 0x151617, roughness: 0.45, metalness: 0.3 })));
  B.add(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 16).rotateZ(PI / 2).scale(1, 0.75, 1).translate(L2 + 0.035, S.grille[0], 0), chrome);
  if (S.bumper === 'black') for (const sg of [1, -1]) B.add(rbox(xF - xR - 2 * Ra - 0.12, 0.07, 0.035, 0.015, (xF + xR) / 2, 0.5, sg * (W / 2 - 0.005)), black);
  if (type === 'van') for (const sg of [1, -1]) B.add(rbox(1.15, 0.03, 0.02, 0.008, 0.78 - L2, kf(S.belt, 0.8) + 0.04, sg * (kf(S.w, 0.8) - 0.005)), black);
  if (type === 'suv') for (const sg of [1, -1]) B.add(rbox(2.0, 0.03, 0.035, 0.012, -0.1, kf(S.top, 2) + S.crown + 0.025, sg * 0.58), black);
  // limpiaparabrisas
  for (const zz of [-0.42, 0.18]) {
    const a = surf(S.ws[1] - 0.04, 11.2, 1), p0 = V3(a.x, a.y + 0.012, zz);
    B.add(barBetween(p0, p0.clone().add(V3(-0.12, 0.1, 0.38)), 0.012, 0.008, UP), black);
  }
  // ---- ópticas: carcasa cromada + elemento emisivo chico
  const head = lights ? mat(M, 'headLight', 0xfff4e0, { emissive: 0xfff4e0, emissiveIntensity: 4 }) : mat(M, 'plasticWhite', 0xeeeeea);
  const tail = lights ? mat(M, 'tailLight', 0xff1a10, { emissive: 0xff1a10, emissiveIntensity: 3 }) : std('lenteRoja', { color: 0x7a0c08, roughness: 0.2 });
  const E = new Batcher({ cast: false });
  const hls = [], tls = [];
  for (const sg of [1, -1]) {
    const [hy, hz, hw, hh] = S.hl;
    const hp = V3(L2 - 0.02, hy, sg * hz);
    B.add(tf(rbox(0.09, hh, hw, Math.min(hh, hw) / 3), [hp.x, hp.y, hp.z], [0, sg * 0.28, 0]), chrome);
    E.add(tf(rbox(0.02, hh * 0.55, hw * 0.62, hh * 0.2), [hp.x + 0.04, hp.y, hp.z - sg * 0.012], [0, sg * 0.28, 0]), head);
    hls.push(V3(hp.x + 0.06, hp.y, hp.z));
    const [ty, tz, tw2, th] = S.tl;
    const tp = V3(-L2 + 0.02, ty, sg * tz);
    E.add(tf(rbox(0.07, th, tw2, Math.min(th, tw2) / 3), [tp.x, tp.y, tp.z], [0, -sg * 0.2, 0]), tail);
    tls.push(V3(tp.x - 0.04, tp.y, tp.z));
  }
  // ---- habitáculo oscuro (se ve a través de los vidrios)
  const inte = std('interiorAuto', { color: 0x19191b, roughness: 0.85 });
  const xd = surf(S.ws[1], 7, 1).x - 0.25, yBelt = kf(S.belt, S.ws[1] - 0.3);
  B.add(box(0.35, 0.18, W - 0.3, xd, yBelt - 0.08, 0), inte);
  const xs1 = xd - 0.75;
  for (const zz of [-0.38, 0.38]) {
    B.add(box(0.48, 0.12, 0.48, xs1, 0.55, zz), inte);
    B.add(tf(box(0.1, 0.62, 0.46), [xs1 - 0.25, 0.9, zz], [0, 0, 0.12]), inte);
  }
  if (type !== 'van') { B.add(box(0.5, 0.12, W - 0.4, xs1 - 0.85, 0.55, 0), inte); B.add(tf(box(0.1, 0.55, W - 0.42), [xs1 - 1.1, 0.88, 0], [0, 0, 0.15]), inte); }
  else B.add(box(0.03, 1.1, W - 0.2, xs1 - 0.42, 0.95, 0), inte);
  B.add(new THREE.TorusGeometry(0.18, 0.016, 6, 20).rotateY(PI / 2).rotateZ(0.45).translate(xd - 0.22, yBelt + 0.02, -0.38), inte);
  g.add(B.build('carroceria'));
  g.add(E.build('opticas'));
  // patentes Mercosur
  const pf = plateMesh(r, false, 0.4, 0.13); pf.geometry.rotateY(PI / 2).translate(L2 + 0.034, S.plateF, 0); g.add(pf);
  const pr = plateMesh(r, false, 0.4, 0.13); pr.geometry.rotateY(-PI / 2).translate(S.plateR[1] ? -L2 - 0.034 : -L2 - 0.004, S.plateR[0], 0); g.add(pr);
  // ---- ruedas (geometría compartida por las 4)
  const hw = S.tw / 2, ro = S.wr, ri = S.rim;
  const tire = lathe([[ri, -hw * 0.82], [ri + 0.012, -hw * 0.9], [ro - 0.045, -hw], [ro - 0.012, -hw * 0.82], [ro, -hw * 0.55], [ro - 0.004, -hw * 0.18], [ro, -hw * 0.12],
    [ro, hw * 0.12], [ro - 0.004, hw * 0.18], [ro, hw * 0.55], [ro - 0.012, hw * 0.82], [ro - 0.045, hw], [ri + 0.012, hw * 0.9], [ri, hw * 0.82]], 18).rotateX(PI / 2);
  const parts = [[tire, mat(M, 'rubberBlack', 0x161616)]];
  if (S.wheel === 'steel') {
    const steelM = own('llantaAcero', () => new THREE.MeshStandardMaterial({ color: 0x232427, roughness: 0.5, metalness: 0.6 }));
    parts.push([lathe([[ri + 0.008, hw * 0.62], [ri, hw * 0.76], [ri - 0.014, hw * 0.62], [ri * 0.72, hw * 0.3], [0.08, hw * 0.4], [0.06, hw * 0.52], [0, hw * 0.52]], 24).rotateX(PI / 2), steelM]);
    parts.push([lathe([[0.055, hw * 0.5], [0.05, hw * 0.62], [0.03, hw * 0.68], [0, hw * 0.69]], 16).rotateX(PI / 2), chrome]);
  } else {
    const alloy = mat(M, 'aluminumGrey', 0x9ea3a8, { metalness: 0.9, roughness: 0.3 });
    const dark = own('llantaInterior', () => new THREE.MeshStandardMaterial({ color: 0x2a2b2d, roughness: 0.6, metalness: 0.5 }));
    parts.push([lathe([[ri + 0.008, hw * 0.66], [ri, hw * 0.8], [ri - 0.012, hw * 0.7], [ri - 0.018, -hw * 0.5], [0, -hw * 0.5]], 24).rotateX(PI / 2), dark]);
    const sp = [];
    sp.push(lathe([[0.07, hw * 0.35], [0.068, hw * 0.62], [0.04, hw * 0.74], [0, hw * 0.75]], 16).rotateX(PI / 2));
    sp.push(new THREE.TorusGeometry(ri - 0.006, 0.01, 3, 24).translate(0, 0, hw * 0.74));
    for (let k = 0; k < 5; k++) {
      for (const dd of [-0.1, 0.1]) {
        const a = (k / 5) * TAU + dd, ca = Math.cos(a), sa = Math.sin(a);
        sp.push(barBetween(V3(ca * 0.05, sa * 0.05, hw * 0.6), V3(ca * (ri - 0.012), sa * (ri - 0.012), hw * 0.72), 0.026, 0.022, V3(0, 0, 1)));
      }
    }
    parts.push([mergeKeep(sp), alloy]);
    parts.push([new THREE.CylinderGeometry(ri * 0.82, ri * 0.82, 0.022, 24).rotateX(PI / 2).translate(0, 0, -hw * 0.15), mat(M, 'steelGrey', 0x8d9296)]);
    parts.push([rbox(0.09, 0.12, 0.06, 0.015, -ri * 0.55, ri * 0.4, -hw * 0.1), own('pinza', () => new THREE.MeshStandardMaterial({ color: 0x8a1a14, roughness: 0.5 }))]);
  }
  const zW = W / 2 - 0.03 - hw, wheels = [];
  for (const [x, sg, front] of [[xF, 1, true], [xF, -1, true], [xR, 1, false], [xR, -1, false]]) {
    const wg = new THREE.Group(); wg.name = 'rueda' + (front ? 'Delantera' : 'Trasera') + (sg > 0 ? 'Der' : 'Izq');
    wg.position.set(x, S.wr, sg * zW);
    const inner = new THREE.Group(); if (sg < 0) inner.rotation.y = PI;
    for (const [geo, m] of parts) inner.add(mesh(geo, m, { name: 'rueda' }));
    wg.add(inner);
    if (front && steer) wg.rotation.y = steer;
    g.add(wg); wheels.push(wg);
  }
  g.userData = { kind: 'car', type, length: L, width: W, height: HH, wheelRadius: S.wr, wheelBase: S.wb, headlights: hls, taillights: tls };
  hidden(g.userData, 'wheels', wheels);
  return g;
}

/**
 * Moto naked 150–200 cc (bicolor: 'color' + blanco, cuadro y motor negros) con caja de delivery
 * opcional. Largo sobre X, frente +X. parked: apoyada en el caballete lateral (inclinada hacia su
 * izquierda, -Z) con el manubrio girado. userData.wheels = [delantera, trasera] (eje = Z local).
 */
export function makeMoto(M, { color = '#ff7a00', box: withBox = true, seed = 10, parked = true, boxColor = '#b3261e' } = {}) {
  const r = rng(seed);
  const g = new THREE.Group(); g.name = 'moto';
  const lean = new THREE.Group(); lean.name = 'inclinacion'; g.add(lean);
  const paint = carPaint(M, color), white = carPaint(M, 'white');
  const black = mat(M, 'plasticBlack', 0x1a1a1a), frameM = mat(M, 'steelBlack', 0x18191b), rubber = mat(M, 'rubberBlack', 0x161616);
  const chrome = mat(M, 'chrome', 0xffffff, { metalness: 1, roughness: 0.08 }), alu = mat(M, 'aluminumGrey', 0x9ea3a8), steelG = mat(M, 'steelGrey', 0x8d9296);
  const seatM = std('asientoMoto', { color: 0x161616, roughness: 0.75 });
  const xF = 0.66, xR = -0.7, rF = 0.296, rR = 0.307, rimR = 0.216;
  const B = new Batcher(), FB = new Batcher();
  // ---- ruedas
  const wheel = (ro, hw, disc, sprocket) => {
    const parts = [];
    parts.push([lathe([[rimR + 0.005, -hw * 0.8], [rimR + 0.02, -hw * 0.95], [ro - 0.03, -hw], [ro - 0.008, -hw * 0.6], [ro, -hw * 0.2], [ro, hw * 0.2], [ro - 0.008, hw * 0.6], [ro - 0.03, hw], [rimR + 0.02, hw * 0.95], [rimR + 0.005, hw * 0.8]], 18).rotateX(PI / 2), rubber]);
    const rim = [];
    rim.push(lathe([[rimR + 0.006, hw * 0.55], [rimR - 0.004, hw * 0.6], [rimR - 0.01, hw * 0.4], [rimR - 0.01, -hw * 0.4], [rimR - 0.004, -hw * 0.6], [rimR + 0.006, -hw * 0.55]], 24).rotateX(PI / 2));
    rim.push(new THREE.CylinderGeometry(0.045, 0.045, hw * 1.3, 12).rotateX(PI / 2));
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU, b = a + 0.25;
      rim.push(barBetween(V3(Math.cos(a) * 0.04, Math.sin(a) * 0.04, 0), V3(Math.cos(b) * (rimR - 0.008), Math.sin(b) * (rimR - 0.008), 0), 0.022, 0.016, V3(0, 0, 1)));
    }
    parts.push([mergeKeep(rim), black]);
    if (disc) parts.push([lathe([[0.05, -0.002], [disc, -0.002], [disc, 0.002], [0.05, 0.002]], 28).rotateX(PI / 2).translate(0, 0, -hw * 0.85), steelG]);
    if (sprocket) parts.push([new THREE.CylinderGeometry(sprocket, sprocket, 0.006, 24).rotateX(PI / 2).translate(0, 0, -hw * 0.95 - 0.02), alu]);
    return parts;
  };
  const makeWheel = (name, x, ro, parts) => {
    const wg = new THREE.Group(); wg.name = name; wg.position.set(x, ro, 0);
    for (const [geo, m] of parts) wg.add(mesh(geo, m, { name }));
    return wg;
  };
  const wRear = makeWheel('ruedaTrasera', xR, rR, wheel(rR, 0.065, 0.11, 0.105));
  lean.add(wRear);
  // ---- conjunto delantero (gira sobre el eje de dirección)
  const rake = 0.44, sAx = V3(-Math.sin(rake), Math.cos(rake), 0), fwd = V3(Math.cos(rake), Math.sin(rake), 0);
  const axle = V3(xF, rF, 0), top = axle.clone().addScaledVector(fwd, -0.03).addScaledVector(sAx, 0.72);
  const front = new THREE.Group(); front.name = 'frente';
  front.position.copy(top);
  const fLocal = (v) => v.clone().sub(top);
  const wFront = makeWheel('ruedaDelantera', 0, rF, wheel(rF, 0.05, 0.14, 0));
  wFront.position.copy(fLocal(axle));
  front.add(wFront);
  for (const sz of [-1, 1]) {
    const lo = axle.clone().add(V3(0, 0, sz * 0.085)), mid = lo.clone().addScaledVector(sAx, 0.36), hi = lo.clone().addScaledVector(sAx, 0.74);
    FB.add(cylBetween(fLocal(lo.clone().addScaledVector(sAx, -0.03)), fLocal(mid), 0.022, 0.022, 10), alu);
    FB.add(cylBetween(fLocal(mid.clone().addScaledVector(sAx, -0.05)), fLocal(hi), 0.019, 0.019, 10), own('barrasDorado', () => new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 1, roughness: 0.25 })));
  }
  // tijas, guardabarros, faro, tablero, manubrio, espejos
  for (const k of [0.58, 0.74]) FB.add(tf(rbox(0.08, 0.025, 0.24, 0.01), fLocal(axle.clone().addScaledVector(sAx, k)).toArray(), [0, 0, rake]), black);
  const fender = [];
  for (let i = 0; i <= 10; i++) { const a = 0.35 + (i / 10) * 1.9; fender.push(V3(xF + Math.cos(a) * (rF + 0.035), rF + Math.sin(a) * (rF + 0.035), 0)); }
  FB.add(sweep(fender.map(fLocal), 0.05, { radial: 10, ell: [1.25, 0.22], capStart: true, capEnd: true }), white);
  const hl = axle.clone().addScaledVector(sAx, 0.66).addScaledVector(fwd, 0.13);
  FB.add(tf(rbox(0.14, 0.17, 0.2, 0.04), fLocal(hl).toArray(), [0, 0, -0.25]), paint);
  FB.add(tf(rbox(0.05, 0.12, 0.15, 0.035), fLocal(hl.clone().add(V3(0.055, -0.005, 0))).toArray(), [0, 0, -0.25]), chrome);
  const hlEm = mesh(tf(rbox(0.012, 0.07, 0.1, 0.03), fLocal(hl.clone().add(V3(0.083, -0.012, 0))).toArray(), [0, 0, -0.25]), mat(M, 'headLight', 0xfff4e0, { emissive: 0xfff4e0, emissiveIntensity: 4 }), { cast: false, name: 'faro' });
  front.add(hlEm);
  FB.add(tf(rbox(0.07, 0.09, 0.14, 0.015), fLocal(top.clone().add(V3(0.05, 0.08, 0))).toArray(), [0, 0, 0.6]), black);
  const bar = [V3(-0.05, 0.06, -0.37), V3(-0.03, 0.05, -0.2), V3(0.01, 0.035, 0), V3(-0.03, 0.05, 0.2), V3(-0.05, 0.06, 0.37)].map((p) => p.add(V3(top.x, top.y, 0)));
  FB.add(sweep(curvePts(bar, 16).map(fLocal), 0.011, { radial: 8, capStart: true, capEnd: true }), black);
  for (const sz of [-1, 1]) {
    const gp = V3(top.x - 0.05, top.y + 0.06, sz * 0.31);
    FB.add(cylBetween(fLocal(gp.clone().add(V3(0, 0, -sz * 0.06))), fLocal(gp.clone().add(V3(0, 0, sz * 0.07))), 0.018, 0.017, 10), rubber);
    FB.add(barBetween(fLocal(gp.clone().add(V3(0.02, 0, -sz * 0.07))), fLocal(gp.clone().add(V3(0.06, -0.01, sz * 0.03))), 0.012, 0.006, UP), alu);
    const ms = V3(top.x - 0.03, top.y + 0.065, sz * 0.24), mh = V3(top.x - 0.07, top.y + 0.25, sz * 0.31);
    FB.add(cylBetween(fLocal(ms), fLocal(mh), 0.005, 0.004, 6), black);
    FB.add(tf(new THREE.SphereGeometry(1, 10, 6).scale(0.025, 0.04, 0.055), fLocal(mh.clone().add(V3(0, 0.02, sz * 0.02))).toArray(), [0, 0, 0]), black);
  }
  front.add(FB.build('frente'));
  if (parked) front.quaternion.setFromAxisAngle(sAx, 0.42);
  lean.add(front);
  // ---- cuadro, basculante, amortiguadores, cadena
  const tube = (pts, rr = 0.016) => B.add(sweep(curvePts(pts, pts.length * 4), rr, { radial: 6, capStart: true, capEnd: true }), frameM);
  const sh = top.clone().addScaledVector(sAx, -0.12);
  for (const sz of [-1, 1]) {
    tube([[sh.x - 0.02, sh.y + 0.03, sz * 0.03], [0.15, 0.86, sz * 0.1], [-0.2, 0.8, sz * 0.1], [-0.26, 0.6, sz * 0.09], [-0.24, 0.42, sz * 0.09]], 0.017);
    tube([[-0.22, 0.79, sz * 0.09], [-0.55, 0.84, sz * 0.08], [-0.86, 0.88, sz * 0.06]], 0.012);
    tube([[-0.25, 0.5, sz * 0.09], [-0.5, 0.66, sz * 0.085], [-0.66, 0.82, sz * 0.07]], 0.011);
    tube([[0.18, 0.3, sz * 0.07], [0.0, 0.2, sz * 0.08], [-0.22, 0.26, sz * 0.09], [-0.24, 0.42, sz * 0.09]], 0.013);
    B.add(barBetween(V3(-0.24, 0.42, sz * 0.095), V3(xR, rR, sz * 0.095), 0.05, 0.022, V3(0, 0, 1)), frameM);
    // amortiguadores dobles con resorte de color
    const a0 = V3(-0.6, 0.35, sz * 0.12), a1 = V3(-0.5, 0.76, sz * 0.12);
    B.add(cylBetween(a0, a1, 0.014, 0.014, 8), chrome);
    const coil = [];
    for (let i = 0; i <= 60; i++) { const t = i / 60, p = a0.clone().lerp(a1, 0.15 + 0.7 * t), an = t * TAU * 9; coil.push(p.add(V3(Math.cos(an) * 0.024, 0, Math.sin(an) * 0.024))); }
    B.add(sweep(coil, 0.004, { radial: 4 }), paint);
  }
  tube([[sh.x, sh.y, 0], [0.3, 0.6, 0], [0.22, 0.36, 0], [0.18, 0.3, 0]], 0.019);
  B.add(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 12).translate(0, 0, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, sAx)).translate(sh.x, sh.y + 0.06, 0), frameM);
  // cadena (lado izquierdo, -Z) y cubrecadena
  const cz = -0.105;
  B.add(cylBetween([-0.06, 0.4, cz], [xR, rR + 0.105, cz], 0.006, 0.006, 4), steelG);
  B.add(cylBetween([-0.06, 0.32, cz], [xR, rR - 0.105, cz], 0.006, 0.006, 4), steelG);
  B.add(barBetween(V3(-0.1, 0.44, cz - 0.01), V3(-0.55, 0.43, cz - 0.01), 0.06, 0.004, V3(0, 0, 1)), black);
  // ---- motor: cárter, cilindro con aletas, tapas laterales
  const eng = own('motorGris', () => new THREE.MeshStandardMaterial({ color: 0x3b3d40, roughness: 0.45, metalness: 0.6 }));
  B.add(rbox(0.36, 0.22, 0.24, 0.05, 0.0, 0.36, 0), eng);
  B.add(tf(rbox(0.14, 0.24, 0.15, 0.02), [0.14, 0.56, 0], [0, 0, -0.35]), eng);
  for (let i = 0; i < 6; i++) B.add(tf(box(0.19, 0.008, 0.2), [0.14 + i * 0.012, 0.49 + i * 0.03, 0], [0, 0, -0.35]), eng);
  B.add(lathe([[0, 0.0], [0.085, 0.0], [0.09, 0.025], [0.07, 0.04], [0, 0.042]], 20).rotateX(PI / 2).translate(0.03, 0.35, 0.12), alu);
  B.add(lathe([[0, 0.0], [0.07, 0.0], [0.075, 0.02], [0.05, 0.035], [0, 0.036]], 20).rotateX(-PI / 2).translate(-0.06, 0.37, -0.12), eng);
  // ---- escape: colector bajo el motor y silenciador lateral derecho
  B.add(sweep(curvePts([[0.2, 0.5, 0.05], [0.26, 0.32, 0.07], [0.12, 0.17, 0.1], [-0.2, 0.2, 0.15], [-0.36, 0.33, 0.17]], 20), 0.019, { radial: 8 }), steelG);
  const mu0 = V3(-0.36, 0.33, 0.17), mu1 = V3(-0.82, 0.52, 0.19);
  B.add(cylBetween(mu0, mu1, 0.05, 0.045, 14), black);
  B.add(cylBetween(mu1, mu1.clone().add(mu1.clone().sub(mu0).normalize().multiplyScalar(0.06)), 0.035, 0.03, 12), chrome);
  B.add(cylBetween(mu0.clone().lerp(mu1, 0.25).add(V3(0, 0.02, 0.035)), mu0.clone().lerp(mu1, 0.75).add(V3(0, 0.02, 0.035)), 0.04, 0.04, 10, false), chrome);
  // ---- tanque esculpido (loft de secciones redondeadas) y cachas laterales
  const tankRings = [], tx = [0.36, 0.3, 0.2, 0.08, -0.02, -0.08];
  const tw = [0.08, 0.13, 0.17, 0.18, 0.15, 0.1], ttop = [0.95, 1.0, 1.02, 1.0, 0.95, 0.9], tbot = [0.86, 0.8, 0.74, 0.74, 0.78, 0.82];
  for (let i = 0; i < tx.length; i++) {
    const rg = [], yc = (ttop[i] + tbot[i]) / 2, hh = (ttop[i] - tbot[i]) / 2;
    for (let j = 0; j < 16; j++) { const a = (j / 16) * TAU, c = Math.cos(a), s = Math.sin(a); rg.push(V3(tx[i], yc + hh * Math.sign(s) * Math.pow(Math.abs(s), 0.7), tw[i] * Math.sign(c) * Math.pow(Math.abs(c), 0.7))); }
    tankRings.push(rg);
  }
  const tp = [], ti = [];
  for (const rg of tankRings) for (const p of rg) tp.push(p.x, p.y, p.z);
  for (let i = 0; i < tankRings.length - 1; i++) for (let j = 0; j < 16; j++) { const a = i * 16 + j, b = i * 16 + ((j + 1) % 16), c = (i + 1) * 16 + ((j + 1) % 16), d = (i + 1) * 16 + j; ti.push(a, b, d, b, c, d); }
  const tank = new THREE.BufferGeometry();
  tank.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3)); tank.setIndex(ti); tank.computeVertexNormals();
  B.add(tank, paint);
  for (const rg of [tankRings[0], tankRings[tankRings.length - 1]]) {
    const c = rg.reduce((a, p) => a.add(p), V3()).divideScalar(rg.length);
    B.add(new THREE.SphereGeometry(1, 12, 8).scale(0.03, (ttop[0] - tbot[0]) * 0.5, 0.08).translate(c.x, c.y, c.z), paint);
  }
  B.add(new THREE.CylinderGeometry(0.035, 0.035, 0.012, 16).translate(0.15, 1.02, 0), alu);
  for (const sz of [-1, 1]) {
    B.add(tf(rbox(0.3, 0.17, 0.025, 0.012), [0.24, 0.8, sz * 0.18], [sz * 0.12, sz * 0.25, -0.45]), white);
    B.add(tf(rbox(0.22, 0.05, 0.026, 0.01), [0.26, 0.73, sz * 0.19], [sz * 0.12, sz * 0.25, -0.45]), paint);
  }
  // ---- asiento escalonado, colín blanco con faro trasero, guardabarros y patente
  B.add(tf(rbox(0.44, 0.08, 0.27, 0.035, -0.27, 0.86, 0, 2), [0, 0, 0], [0, 0, 0]), seatM);
  B.add(rbox(0.3, 0.07, 0.2, 0.03, -0.6, 0.92, 0, 2), seatM);
  const tailRings = [[-0.42, 0.13, 0.9, 0.78], [-0.6, 0.12, 0.92, 0.82], [-0.8, 0.09, 0.95, 0.87], [-0.95, 0.05, 0.96, 0.91]];
  const tl = [];
  for (let i = 0; i < tailRings.length - 1; i++) {
    const [x0, w0, t0, b0] = tailRings[i], [x1, w1, t1, b1] = tailRings[i + 1];
    tl.push(tf(rbox(x0 - x1 + 0.02, (t0 - b0 + t1 - b1) / 2, (w0 + w1), 0.03), [(x0 + x1) / 2, (t0 + b0 + t1 + b1) / 4, 0], [0, 0, 0.1]));
  }
  for (const t of tl) B.add(t, white);
  const tlEm = mesh(tf(rbox(0.03, 0.035, 0.09, 0.012), [-0.965, 0.92, 0], [0, 0, 0.1]), mat(M, 'tailLight', 0xff1a10, { emissive: 0xff1a10, emissiveIntensity: 3 }), { cast: false, name: 'faroTrasero' });
  lean.add(tlEm);
  B.add(cylBetween([-0.86, 0.86, 0], [-0.98, 0.62, 0], 0.012, 0.012, 6), black);
  B.add(rbox(0.03, 0.17, 0.22, 0.01, -0.99, 0.6, 0), black);
  const pl = plateMesh(r, true, 0.2, 0.15); pl.geometry.rotateY(-PI / 2).translate(-1.007, 0.6, 0); lean.add(pl);
  for (const sz of [-1, 1]) B.add(cylBetween([-0.93, 0.74, sz * 0.05], [-0.95, 0.74, sz * 0.13], 0.012, 0.016, 8), own('giroAmbar', () => new THREE.MeshStandardMaterial({ color: 0xf29a20, roughness: 0.3, emissive: 0x3a1a00 })));
  const hug = [];
  for (let i = 0; i <= 8; i++) { const a = 0.6 + (i / 8) * 1.3; hug.push(V3(xR + Math.cos(a) * (rR + 0.03), rR + Math.sin(a) * (rR + 0.03), 0)); }
  B.add(sweep(hug, 0.06, { radial: 10, ell: [1.25, 0.2], capStart: true, capEnd: true }), black);
  // estriberas, pedal y palanca, caballete lateral (lado izquierdo)
  for (const sz of [-1, 1]) {
    B.add(cylBetween([-0.08, 0.33, sz * 0.11], [-0.08, 0.33, sz * 0.22], 0.012, 0.012, 8), rubber);
    B.add(cylBetween([-0.42, 0.44, sz * 0.12], [-0.42, 0.44, sz * 0.2], 0.01, 0.01, 8), rubber);
  }
  B.add(barBetween(V3(-0.04, 0.31, 0.14), V3(0.12, 0.27, 0.16), 0.012, 0.006, UP), alu);
  B.add(barBetween(V3(-0.05, 0.31, -0.15), V3(0.1, 0.36, -0.17), 0.012, 0.006, UP), alu);
  const LEAN = parked ? 0.15 : 0;
  const stTop = V3(-0.03, 0.27, -0.11);
  const stFoot = parked ? V3(0.06, 0.31 * Math.tan(LEAN), -0.31) : V3(-0.35, 0.25, -0.15);
  B.add(cylBetween(stTop, stFoot, 0.011, 0.009, 6), frameM);
  B.add(rbox(0.05, 0.008, 0.035, 0.003, stFoot.x, stFoot.y + 0.004, stFoot.z), frameM);
  // ---- caja de delivery sobre portaequipaje
  if (withBox) {
    const bm = own('cajaDelivery:' + boxColor, () => new THREE.MeshStandardMaterial({ color: boxColor, roughness: 0.55 }));
    for (const sz of [-1, 1]) B.add(cylBetween([-0.55, 0.98, sz * 0.12], [-0.98, 0.98, sz * 0.12], 0.01, 0.01, 6), frameM);
    B.add(rbox(0.46, 0.4, 0.44, 0.03, -0.77, 1.2, 0, 2), bm);
    B.add(box(0.47, 0.012, 0.45, -0.77, 1.32, 0), black);
    const lt = cachedTex('delivery', () => {
      const c = canvas2d(256, 96); if (!c) return null;
      const x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, 256, 96);
      x.fillStyle = '#b3261e'; x.font = 'bold 44px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('DELIVERY', 128, 50);
      return texFrom(c, { repeat: false });
    });
    const lm = own('etiquetaDelivery', () => new THREE.MeshStandardMaterial({ map: lt, color: lt ? 0xffffff : 0xf0f0f0, roughness: 0.5 }));
    const lab = mesh(new THREE.PlaneGeometry(0.34, 0.13).rotateY(-PI / 2).translate(-1.002, 1.17, 0), lm, { cast: false, name: 'etiqueta' });
    lean.add(lab);
    for (const sz of [-1, 1]) lean.add(mesh(new THREE.PlaneGeometry(0.34, 0.13).rotateY(sz > 0 ? 0 : PI).translate(-0.77, 1.17, sz * 0.222), lm, { cast: false, name: 'etiqueta' }));
  }
  lean.add(B.build('moto'));
  lean.rotation.x = -LEAN;
  const wheels = [wFront, wRear];
  g.userData = { kind: 'moto', length: 2.02, width: 0.76, wheelRadius: rR, headlight: V3(hl.x + 0.09, hl.y, 0), taillight: V3(-0.98, 0.92, 0) };
  hidden(g.userData, 'wheels', wheels);
  return g;
}

// =====================================================================
// ÁRBOLES, HORNO DE BARRO, PILA DE RAMAS
// =====================================================================

// Corteza procedural (color + relieve), repetible en ambos ejes. kind: 'street' | 'walnut' | 'olivo' | 'dry'.
const BARK = {
  street: { base: '#6b625a', dark: '#3f3832', light: '#8d857b', furrows: 34, fw: [1, 3], seg: [40, 160], lent: true, bump: 1.2, tile: 0.35 },
  walnut: { base: '#a29d94', dark: '#35302b', light: '#c3beb4', furrows: 13, fw: [5, 11], seg: [0, 0], lent: false, bump: 3.2, tile: 0.5 },
  olivo: { base: '#7c766b', dark: '#4a443c', light: '#a19b8f', furrows: 22, fw: [1.5, 4], seg: [30, 120], lent: false, bump: 1.6, tile: 0.25 },
  dry: { base: '#6c5f52', dark: '#3a3029', light: '#8b7d6c', furrows: 28, fw: [1, 2.5], seg: [30, 140], lent: false, bump: 1.2, tile: 0.3 },
};
function barkTex(kind) {
  return cachedTex('bark:' + kind, () => {
    const P = BARK[kind] || BARK.street, W = 256, H = 512;
    const cc = canvas2d(W, H), cb = canvas2d(W, H);
    if (!cc || !cb) return null;
    const xc = cc.getContext('2d'), xb = cb.getContext('2d'), r = rng(kind.length * 977 + 13);
    xc.fillStyle = P.base; xc.fillRect(0, 0, W, H);
    xb.fillStyle = '#9a9a9a'; xb.fillRect(0, 0, W, H);
    // dibuja una forma repetida en los bordes (textura sin costuras)
    const wrap = (fn) => { for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) fn(dx, dy); };
    for (let i = 0; i < 380; i++) {
      const x = r() * W, y = r() * H, rx = 4 + r() * 22, ry = 6 + r() * 40, lt = r() < 0.5;
      xc.fillStyle = lt ? P.light : P.dark; xc.globalAlpha = 0.06 + r() * 0.1;
      wrap((dx, dy) => { xc.beginPath(); xc.ellipse(x + dx, y + dy, rx, ry, 0, 0, TAU); xc.fill(); });
    }
    xc.globalAlpha = 1;
    if (kind === 'walnut') {
      // surcos profundos entrelazados (rombos) del nogal
      for (let i = 0; i < P.furrows; i++) {
        const x0 = (i / P.furrows) * W + r() * 8, amp = 6 + r() * 10, fq = (1 + Math.floor(r() * 3)) * TAU / H, ph = r() * TAU, wdt = P.fw[0] + r() * (P.fw[1] - P.fw[0]);
        const path = (ctx, dx, dy) => { ctx.beginPath(); for (let y = -10; y <= H + 10; y += 8) { const x = x0 + Math.sin(y * fq + ph) * amp + Math.sin(y * fq * 3.1 + ph) * 2; if (y === -10) ctx.moveTo(x + dx, y + dy); else ctx.lineTo(x + dx, y + dy); } };
        wrap((dx, dy) => {
          path(xc, dx, dy); xc.strokeStyle = P.dark; xc.lineWidth = wdt; xc.stroke();
          path(xb, dx, dy); xb.strokeStyle = '#141414'; xb.lineWidth = wdt * 1.25; xb.stroke();
        });
      }
      // crestas claras entre surcos
      for (let i = 0; i < 160; i++) {
        const x = r() * W, y = r() * H, l = 18 + r() * 50;
        wrap((dx, dy) => {
          xc.strokeStyle = P.light; xc.globalAlpha = 0.35; xc.lineWidth = 2 + r() * 2; xc.beginPath(); xc.moveTo(x + dx, y + dy); xc.lineTo(x + dx + (r() - 0.5) * 6, y + dy + l); xc.stroke();
          xb.strokeStyle = '#e6e6e6'; xb.globalAlpha = 0.5; xb.lineWidth = 3; xb.beginPath(); xb.moveTo(x + dx, y + dy); xb.lineTo(x + dx, y + dy + l); xb.stroke();
        });
      }
      xc.globalAlpha = 1; xb.globalAlpha = 1;
    } else {
      // fisuras verticales cortas y onduladas
      for (let i = 0; i < P.furrows; i++) {
        const x0 = r() * W, y0 = r() * H, len = P.seg[0] + r() * (P.seg[1] - P.seg[0]), wdt = P.fw[0] + r() * (P.fw[1] - P.fw[0]);
        const pts = []; let x = x0;
        for (let y = 0; y <= len; y += 6) { x += (r() - 0.5) * 3; pts.push([x, y0 + y]); }
        wrap((dx, dy) => {
          xc.beginPath(); pts.forEach(([px, py], k) => (k ? xc.lineTo(px + dx, py + dy) : xc.moveTo(px + dx, py + dy))); xc.strokeStyle = P.dark; xc.lineWidth = wdt; xc.stroke();
          xb.beginPath(); pts.forEach(([px, py], k) => (k ? xb.lineTo(px + dx, py + dy) : xb.moveTo(px + dx, py + dy))); xb.strokeStyle = '#202020'; xb.lineWidth = wdt * 1.3; xb.stroke();
        });
      }
      if (P.lent) {
        // lenticelas horizontales y manchas de liquen
        for (let i = 0; i < 90; i++) {
          const x = r() * W, y = r() * H, l = 3 + r() * 7;
          wrap((dx, dy) => { xc.fillStyle = P.light; xc.fillRect(x + dx, y + dy, l, 1.5); });
        }
        for (let i = 0; i < 25; i++) {
          const x = r() * W, y = r() * H, rr = 3 + r() * 9;
          wrap((dx, dy) => { xc.fillStyle = 'rgba(150,160,120,0.35)'; xc.beginPath(); xc.arc(x + dx, y + dy, rr, 0, TAU); xc.fill(); });
        }
      }
    }
    const map = texFrom(cc), bump = texFrom(cb, { srgb: false });
    for (const t of [map, bump]) t.repeat.set(1 / P.tile, 1 / (2 * P.tile));
    return { map, bump };
  });
}
function barkMat(kind) {
  return own('corteza:' + kind, () => {
    const t = barkTex(kind), P = BARK[kind] || BARK.street;
    return new THREE.MeshStandardMaterial({ color: t ? 0xffffff : P.base, map: t ? t.map : null, bumpMap: t ? t.bump : null, bumpScale: P.bump, roughness: 0.95, metalness: 0 });
  });
}
// Intersección rayo-elipsoide (origen dentro): distancia al borde.
function rayEllipsoid(o, d, c, rad) {
  const ox = (o.x - c.x) / rad.x, oy = (o.y - c.y) / rad.y, oz = (o.z - c.z) / rad.z;
  const dx = d.x / rad.x, dy = d.y / rad.y, dz = d.z / rad.z;
  const a = dx * dx + dy * dy + dz * dz, b = ox * dx + oy * dy + oz * dz, cc = ox * ox + oy * oy + oz * oz - 1;
  const disc = b * b - a * cc;
  if (disc < 0) return 0.5;
  return Math.max(0.2, (-b + Math.sqrt(disc)) / a);
}
// Vector aleatorio desviado 'ang' radianes de d (en un plano al azar).
function deviate(d, ang, r) {
  const ax = V3(r() - 0.5, r() - 0.5, r() - 0.5).cross(d);
  if (ax.lengthSq() < 1e-8) ax.set(1, 0, 0).cross(d);
  return d.clone().applyAxisAngle(ax.normalize(), ang).normalize();
}

/**
 * Árbol. type: 'street' (fresno/ligustro de vereda: tronco algo inclinado, horqueta baja,
 * copa densa redondeada), 'walnut' (nogal: tronco grueso de corteza surcada, ramas abiertas,
 * copa amplia algo rala), 'small' (arbolito joven con tutor). crown = radio de copa (m).
 * Origen en la base del tronco. userData: { crownCenter, crownRadius, height }.
 */
export function makeTree(M, { type = 'street', h = 7, crown = 3.2, seed = 11 } = {}) {
  return cached(M, keyOf('tree', { type, h, crown, seed }), () => buildTree(M, type, h, crown, seed));
}
function buildTree(M, type, H, CR, seed) {
  const r = rng(seed), nz = noise3(seed + 3);
  const g = new THREE.Group(); g.name = 'arbol:' + type;
  const P = {
    street: { r0: 0.1 + H * 0.009, fork: 0.3, lean: 0.08, mains: [3, 5], spread: [0.35, 0.8], leaf: r() < 0.5 ? 'fresno' : 'ligustro', card: 0.6, clR: 0.25, dens: 1.5, sec: [2, 3], twig: 2, dark: 0.4, inner: 0, hue: 0.2, bark: 'street', tipR: 0.022, fill: 40 },
    walnut: { r0: 0.17 + H * 0.012, fork: 0.25, lean: 0.12, mains: [4, 5], spread: [0.75, 1.2], leaf: 'nogal', card: 0.75, clR: 0.24, dens: 0.95, sec: [2, 4], twig: 2, dark: 0.48, inner: 0, hue: 0.21, bark: 'walnut', tipR: 0.035, fill: 26, leader: true },
    small: { r0: 0.03 + H * 0.005, fork: 0.42, lean: 0.03, mains: [3, 4], spread: [0.4, 0.8], leaf: 'ligustro', card: 0.4, clR: 0.34, dens: 1.4, sec: [1, 2], twig: 1, dark: 0.45, inner: 0, hue: 0.21, bark: 'street', tipR: 0.01, fill: 8 },
  }[type] || null;
  if (!P) return buildTree(M, 'street', H, CR, seed);
  const forkH = H * P.fork * (0.92 + 0.16 * r());
  const Ry = Math.max(0.5, (H - forkH - 0.2) / 2), C = V3(0, H - Ry, 0), RAD = V3(CR, Ry, CR);
  const S = CR / 3.2;
  const wood = [], skel = [], clusters = [];
  // --- tronco con base ensanchada y lóbulos de raíz
  const la = r() * TAU, lean = P.lean * (0.5 + 0.5 * r());
  const lx = Math.cos(la) * Math.tan(lean), lz = Math.sin(la) * Math.tan(lean);
  const tp = [];
  for (let i = 0; i <= 7; i++) {
    const y = (forkH * i) / 7, w = nz(y * 0.8, 1.3, 2.1) * P.r0 * 0.5;
    tp.push(V3(lx * y + w, y, lz * y + nz(3.1, y * 0.8, 0.4) * P.r0 * 0.5));
  }
  const ph = r() * TAU;
  wood.push(sweep(tp, (u) => P.r0 * (1 - 0.18 * u) * (1 + 0.55 * Math.exp(-u * forkH / 0.22)), {
    radial: type === 'walnut' ? 14 : 12, capEnd: true, tile: BARK[P.bark].tile,
    radMod: (i, th) => 1 + (i < 2 ? 0.22 * Math.pow(Math.max(0, Math.sin(5 * th + ph)), 2) * (1 - i / 2) : 0) + 0.04 * Math.sin(3 * th + i),
  }));
  const F = tp[tp.length - 1].clone(), rF = P.r0 * 0.82;
  // --- ramas principales hacia el borde de la copa
  const nMain = P.mains[0] + Math.floor(r() * (P.mains[1] - P.mains[0] + 1));
  const az0 = r() * TAU;
  const mains = [];
  for (let k = 0; k < nMain + (P.leader ? 1 : 0); k++) {
    const az = az0 + (k * TAU) / nMain + (r() - 0.5) * 0.7;
    const th = k === nMain ? 0.15 + 0.15 * r() : lerp(P.spread[0], P.spread[1], r());
    const d = V3(Math.sin(th) * Math.cos(az), Math.cos(th), Math.sin(th) * Math.sin(az));
    const start = F.clone().add(V3(0, -r() * 0.25 * S, 0));
    const L = rayEllipsoid(start, d, C, RAD) * (0.7 + 0.12 * r());
    const bend = type === 'walnut' ? -0.06 : 0.1;
    const ctrl = [start, start.clone().addScaledVector(d, L * 0.35).add(V3(0, bend * L * 0.3, 0)),
      start.clone().addScaledVector(d, L * 0.7).add(V3((r() - 0.5) * 0.2 * L, bend * L * 0.5, (r() - 0.5) * 0.2 * L)),
      start.clone().addScaledVector(d, L).add(V3(0, Math.abs(bend) * L * 0.6 + 0.05 * L, 0))];
    const pts = curvePts(ctrl, 9);
    const rm = rF * (0.78 - 0.06 * nMain + 0.12 * r());
    const radF = (u) => lerp(rm, P.tipR * 1.4, Math.pow(u, 0.8));
    wood.push(sweep(pts, radF, { radial: 8, tile: BARK[P.bark].tile }));
    mains.push({ pts, radF, d });
    for (const p of pts) skel.push(p);
    clusters.push({ c: pts[pts.length - 1].clone(), r: P.clR * CR * (0.8 + 0.3 * r()) });
  }
  // --- secundarias y ramitas, con racimos de follaje en las puntas
  for (const m of mains) {
    const curve = new THREE.CatmullRomCurve3(m.pts);
    const nS = P.sec[0] + Math.floor(r() * (P.sec[1] - P.sec[0] + 1));
    for (let j = 0; j < nS; j++) {
      const s = 0.35 + 0.55 * ((j + r()) / nS), Q = curve.getPoint(s);
      const d2 = deviate(m.d, 0.45 + r() * 0.5, r).add(V3(0, 0.25, 0)).normalize();
      const L2 = rayEllipsoid(Q, d2, C, RAD) * (0.72 + 0.15 * r());
      const pts = curvePts([Q, Q.clone().addScaledVector(d2, L2 * 0.5).add(V3(0, 0.04 * L2, 0)), Q.clone().addScaledVector(d2, L2).add(V3(0, 0.1 * L2, 0))], 5);
      const r2 = m.radF(s) * 0.6;
      wood.push(sweep(pts, (u) => lerp(r2, P.tipR, u), { radial: 6, tile: BARK[P.bark].tile }));
      for (const p of pts) skel.push(p);
      clusters.push({ c: pts[pts.length - 1].clone(), r: P.clR * CR * (0.75 + 0.35 * r()) });
      const c2 = new THREE.CatmullRomCurve3(pts);
      for (let t = 0; t < P.twig; t++) {
        const Q2 = c2.getPoint(0.45 + 0.4 * r()), d3 = deviate(d2, 0.6 + r() * 0.6, r).add(V3(0, 0.2, 0)).normalize();
        const L3 = Math.min(rayEllipsoid(Q2, d3, C, RAD) * 0.85, (0.5 + 0.6 * r()) * S * 1.4);
        const end = Q2.clone().addScaledVector(d3, L3);
        wood.push(sweep([Q2, Q2.clone().lerp(end, 0.5).add(V3(0, 0.03, 0)), end], (u) => lerp(Math.min(r2 * 0.6, 0.016), 0.005, u), { radial: 4, tile: BARK[P.bark].tile }));
        clusters.push({ c: end, r: P.clR * CR * (0.6 + 0.3 * r()) });
      }
    }
  }
  // --- racimos de relleno sobre la cáscara de la copa (copa llena), cada uno con su ramita
  const nf = P.fill;
  for (let i = 0; i < nf; i++) {
    const yy = 1 - (2 * (i + 0.5)) / nf, rr = Math.sqrt(1 - yy * yy), th = i * 2.39996 + r() * 0.4;
    if (yy < -0.55) continue;
    const q = V3(Math.cos(th) * rr, yy, Math.sin(th) * rr).multiply(RAD).multiplyScalar(0.72 + 0.12 * r()).add(C);
    let best = skel[0], bd = Infinity;
    for (const p of skel) { const dd = p.distanceToSquared(q); if (dd < bd) { bd = dd; best = p; } }
    const end = best.clone().lerp(q, 0.88);
    if (best.distanceTo(end) > 0.15) wood.push(sweep([best.clone(), best.clone().lerp(end, 0.5).add(V3(0, 0.05, 0)), end], (u) => lerp(0.016 * S + 0.004, 0.005, u), { radial: 4, tile: 0.3 }));
    clusters.push({ c: q, r: P.clR * CR * (0.75 + 0.3 * r()) });
  }
  // los racimos no deben bajar de la horqueta
  for (const cl of clusters) cl.c.y = clamp(cl.c.y, forkH + cl.r * 0.55, H - cl.r * 0.85);
  g.add(mesh(mergeKeep(wood), barkMat(P.bark), { name: 'madera' }));
  for (const m of buildCrown({ clusters, kind: P.leaf, cardSize: P.card * clamp(S, 0.6, 1.15), density: P.dens, center: C, radii: RAD, seed: seed + 11, hue: P.hue, inner: P.inner, dark: P.dark, innerColor: P.leaf === 'nogal' ? '#2f4a1c' : '#22361a' })) g.add(m);
  if (type === 'small') {
    // tutor de madera con atadura
    const B = new Batcher();
    const wd = mat(M, 'woodRustic', 0x8a6440);
    addUV(B, new THREE.CylinderGeometry(0.022, 0.025, Math.min(1.8, forkH + 0.4), 8).translate(0.11, Math.min(1.8, forkH + 0.4) / 2 - 0.05, 0), wd);
    for (const y of [0.6, Math.min(1.5, forkH)]) B.add(new THREE.TorusGeometry(0.07, 0.008, 4, 12).rotateX(PI / 2).scale(1, 1, 0.45).translate(0.055 + lx * y, y, lz * y), std('atadura', { color: 0x2b2b2b, roughness: 0.8 }));
    g.add(B.build('tutor'));
  }
  g.userData = { kind: 'tree', type, height: H, crownRadius: CR, crownCenter: C.clone() };
  return g;
}

// ---------------------------------------------------------------- horno de barro
// Barro con grietas (canvas): color + relieve.
function adobeTex() {
  return cachedTex('adobe', () => {
    const W = 512, cc = canvas2d(W, W), cb = canvas2d(W, W);
    if (!cc || !cb) return null;
    const xc = cc.getContext('2d'), xb = cb.getContext('2d'), r = rng(808);
    xc.fillStyle = '#a7835f'; xc.fillRect(0, 0, W, W);
    xb.fillStyle = '#a0a0a0'; xb.fillRect(0, 0, W, W);
    const wrap = (fn) => { for (const dx of [-W, 0, W]) for (const dy of [-W, 0, W]) fn(dx, dy); };
    for (let i = 0; i < 500; i++) {
      const x = r() * W, y = r() * W, rad = 6 + r() * 40;
      const c = ['#b8946d', '#94704f', '#c2a079', '#8a6a4c'][Math.floor(r() * 4)];
      xc.globalAlpha = 0.08 + r() * 0.12; xc.fillStyle = c;
      wrap((dx, dy) => { xc.beginPath(); xc.arc(x + dx, y + dy, rad, 0, TAU); xc.fill(); });
    }
    // pajitas del barro
    for (let i = 0; i < 260; i++) {
      const x = r() * W, y = r() * W, a = r() * PI, l = 4 + r() * 10;
      xc.globalAlpha = 0.5; xc.strokeStyle = '#d2b886'; xc.lineWidth = 1;
      wrap((dx, dy) => { xc.beginPath(); xc.moveTo(x + dx, y + dy); xc.lineTo(x + dx + Math.cos(a) * l, y + dy + Math.sin(a) * l); xc.stroke(); });
    }
    xc.globalAlpha = 1;
    // grietas ramificadas
    const crack = (x, y, a, len, wdt, depth) => {
      const pts = [[x, y]];
      for (let s = 0; s < len; s += 5) { a += (r() - 0.5) * 0.7; x += Math.cos(a) * 5; y += Math.sin(a) * 5; pts.push([x, y]); if (depth < 2 && r() < 0.06) crack(x, y, a + (r() < 0.5 ? -1 : 1) * (0.6 + r() * 0.6), len * 0.45, wdt * 0.6, depth + 1); }
      wrap((dx, dy) => {
        for (const [ctx, col, k] of [[xc, '#3e2c1e', 1], [xb, '#1a1a1a', 1.6]]) {
          ctx.beginPath(); pts.forEach(([px, py], i) => (i ? ctx.lineTo(px + dx, py + dy) : ctx.moveTo(px + dx, py + dy)));
          ctx.strokeStyle = col; ctx.lineWidth = wdt * k; ctx.lineJoin = 'round'; ctx.stroke();
        }
      });
    };
    for (let i = 0; i < 16; i++) crack(r() * W, r() * W, r() * TAU, 80 + r() * 160, 1.2 + r() * 1.8, 0);
    const map = texFrom(cc), bump = texFrom(cb, { srgb: false });
    return { map, bump };
  });
}
// Placa plana con contorno convexo (puerta, fondo de boca): caras + canto. Puntos en el plano XY.
function plateGeo(pts2, thick) {
  const n = pts2.length, pos = [], idx = [];
  let cx = 0, cy = 0; for (const [x, y] of pts2) { cx += x; cy += y; } cx /= n; cy /= n;
  for (const z of [thick / 2, -thick / 2]) { pos.push(cx, cy, z); for (const [x, y] of pts2) pos.push(x, y, z); }
  const b = n + 1;
  for (let i = 0; i < n; i++) {
    const a = 1 + i, c = 1 + ((i + 1) % n);
    idx.push(0, a, c);
    idx.push(b, b + c, b + a);
  }
  const g1 = new THREE.BufferGeometry();
  g1.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g1.setIndex(idx);
  const side = [], sidx = [];
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts2[i], [x1, y1] = pts2[(i + 1) % n], k = side.length / 3;
    side.push(x0, y0, thick / 2, x1, y1, thick / 2, x1, y1, -thick / 2, x0, y0, -thick / 2);
    sidx.push(k, k + 2, k + 1, k, k + 3, k + 2);
  }
  const g2 = new THREE.BufferGeometry();
  g2.setAttribute('position', new THREE.Float32BufferAttribute(side, 3)); g2.setIndex(sidx);
  const out = mergeKeep([g1.toNonIndexed(), g2.toNonIndexed()]);
  out.computeVertexNormals();
  return out;
}
// Contorno de arco de medio punto (base en y=0), sentido antihorario visto desde +Z.
function archPts(w, hRect, seg = 10) {
  const pts = [[-w / 2, 0], [w / 2, 0], [w / 2, hRect]];
  for (let i = 1; i < seg; i++) { const a = (i / seg) * PI; pts.push([Math.cos(a) * w / 2, hRect + Math.sin(a) * w / 2]); }
  pts.push([-w / 2, hRect]);
  return pts;
}

/** Horno de barro criollo: base de ladrillo con hueco para leña, cúpula de adobe agrietada,
 *  boca con puerta de chapa y chimenea chica. Frente +Z. userData.mouth = centro de la boca. */
export function makeHorno(M) {
  return cached(M, 'horno', () => {
    const g = new THREE.Group(); g.name = 'hornoBarro';
    const B = new Batcher(), r = rng(31), nz = noise3(31);
    const brick = mat(M, 'brickExposed', 0xa0563a), slab = mat(M, 'concreteSmooth', 0xa8a49c);
    const t = adobeTex();
    const mud = own('adobe', () => new THREE.MeshStandardMaterial({ color: t ? 0xffffff : 0xa7835f, map: t ? t.map : null, bumpMap: t ? t.bump : null, bumpScale: 2, roughness: 0.97 }));
    const BW = 1.3, BH = 0.82, wt = 0.15, nw = 0.72, nh = 0.5;
    // base en U con nicho para leña
    addUV(B, box(wt, BH, BW, -BW / 2 + wt / 2, BH / 2, 0), brick);
    addUV(B, box(wt, BH, BW, BW / 2 - wt / 2, BH / 2, 0), brick);
    addUV(B, box(BW - 2 * wt, BH, wt, 0, BH / 2, -BW / 2 + wt / 2), brick);
    addUV(B, box(BW - 2 * wt, BH - nh, wt, 0, nh + (BH - nh) / 2, BW / 2 - wt / 2), brick);
    addUV(B, box((BW - 2 * wt - nw) / 2, nh, wt, -(nw / 2 + (BW - 2 * wt - nw) / 4), nh / 2, BW / 2 - wt / 2), brick);
    addUV(B, box((BW - 2 * wt - nw) / 2, nh, wt, nw / 2 + (BW - 2 * wt - nw) / 4, nh / 2, BW / 2 - wt / 2), brick);
    addUV(B, box(BW - 2 * wt, 0.05, BW - 2 * wt, 0, nh + 0.025, 0), brick);
    addUV(B, rbox(BW + 0.08, 0.08, BW + 0.08, 0.01, 0, BH + 0.04, 0), slab);
    // leños en el nicho
    const logs = std('lenia', { color: 0x5a4a3a, roughness: 0.95 });
    for (let i = 0; i < 5; i++) {
      const y = 0.06 + (i < 3 ? 0 : 0.1), x = -0.22 + (i < 3 ? i * 0.22 : 0.11 + (i - 3) * 0.22);
      B.add(new THREE.CylinderGeometry(0.05 + r() * 0.015, 0.055, 0.85, 8).rotateX(PI / 2).translate(x, y, -0.02), barkMat('dry'));
      B.add(new THREE.CircleGeometry(0.048, 8).translate(x, y, 0.405), logs);
    }
    // cúpula de adobe (perfil de colmena, irregularidad manual)
    const y0 = BH + 0.08, R = 0.6, Hd = 0.62, segs = 36, rows = 12;
    const prof = [];
    for (let i = 0; i <= rows; i++) { const a = (i / rows) * PI / 2; prof.push([R * Math.cos(a) * (1 + 0.06 * Math.sin(a * 2)), y0 + Hd * Math.sin(a)]); }
    const dome = lathe(prof, segs);
    const dp = dome.attributes.position, uv = dome.attributes.uv;
    for (let i = 0; i < dp.count; i++) {
      const x = dp.getX(i), y = dp.getY(i), z = dp.getZ(i);
      const k = 1 + 0.025 * nz(x * 4, y * 4, z * 4) * Math.min(1, (y - y0) * 8);
      dp.setXYZ(i, x * k, y + (y > y0 + 0.01 ? 0.01 * nz(z * 5, x * 5, 1) : 0), z * k);
      uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 1.1);
    }
    dome.computeVertexNormals();
    B.add(dome, mud);
    // boca: arco de barro saliente + fondo oscuro + puerta de chapa
    const mw = 0.42, mh = 0.16, zf = R * 0.92;
    const frame = [];
    for (let i = 0; i <= 10; i++) { const a = (i / 10) * PI; frame.push(V3(Math.cos(a) * (mw / 2 + 0.05), y0 + mh + Math.sin(a) * (mw / 2 + 0.05), zf)); }
    B.add(sweep(frame, 0.06, { radial: 8, capStart: true, capEnd: true }), mud);
    B.add(box(0.1, mh, 0.14, -mw / 2 - 0.05, y0 + mh / 2, zf - 0.02), mud);
    B.add(box(0.1, mh, 0.14, mw / 2 + 0.05, y0 + mh / 2, zf - 0.02), mud);
    B.add(plateGeo(archPts(mw, mh), 0.02).translate(0, y0, zf - 0.05), std('hollin', { color: 0x0d0b0a, roughness: 1 }));
    const door = plateGeo(archPts(mw + 0.02, mh), 0.006);
    door.rotateY(-0.12).translate(0.03, y0 + 0.002, zf + 0.075);
    B.add(door, mat(M, 'steelRusty', 0x6a4a32));
    B.add(new THREE.TorusGeometry(0.04, 0.006, 6, 12, PI).translate(0.03, y0 + mh * 0.9, zf + 0.09), mat(M, 'steelGrey', 0x8d9296));
    // chimenea chica
    B.add(new THREE.CylinderGeometry(0.055, 0.06, 0.26, 12, 1, true).translate(0, y0 + Hd - 0.05 + 0.13, R * 0.35), mud);
    B.add(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 12).translate(0, y0 + Hd - 0.05 + 0.25, R * 0.35), std('hollin', { color: 0x0d0b0a, roughness: 1 }));
    g.add(B.build('horno'));
    g.userData = { kind: 'horno', mouth: V3(0, y0 + mh * 0.7, zf + 0.08) };
    return g;
  });
}

// ---------------------------------------------------------------- pila de ramas
/** Pila de ramas secas cortadas (~2 × 1,5 × 0,8 m) con algunos troncos y hojas secas. */
export function makeBrushPile(M, { seed = 12 } = {}) {
  return cached(M, keyOf('brush', { seed }), () => {
    const g = new THREE.Group(); g.name = 'pilaRamas';
    const r = rng(seed), parts = [], logs = [], leaves = [], lCols = [];
    const mound = (x, z) => Math.max(0, 1 - (x / 1.0) ** 2 - (z / 0.75) ** 2);
    // troncos gruesos abajo
    for (let i = 0; i < 4; i++) {
      const a = r() * PI, L = 0.8 + r() * 0.6, x = (r() - 0.5) * 0.9, z = (r() - 0.5) * 0.6, y = 0.05 + r() * 0.05;
      const d = V3(Math.cos(a), (r() - 0.5) * 0.15, Math.sin(a));
      logs.push(sweep([V3(x, y, z).addScaledVector(d, -L / 2), V3(x, y, z).addScaledVector(d, L / 2)], 0.04 + r() * 0.03, { radial: 7, capStart: true, capEnd: true, tile: 0.3 }));
    }
    // ramas con horquetas
    for (let i = 0; i < 105; i++) {
      let x, z, m;
      do { x = (r() - 0.5) * 2; z = (r() - 0.5) * 1.5; m = mound(x, z); } while (m <= 0.02);
      const y = 0.05 + 0.7 * Math.pow(m, 0.6) * (0.45 + 0.55 * r());
      const yaw = r() * TAU, pitch = (r() - 0.5) * 0.7, L = 0.5 + r() * 0.9;
      const d = V3(Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch));
      const p0 = V3(x, y, z).addScaledVector(d, -L / 2);
      const pts = [p0];
      for (let k = 1; k <= 3; k++) pts.push(p0.clone().addScaledVector(d, (L * k) / 3).add(V3((r() - 0.5) * 0.08, (r() - 0.5) * 0.06, (r() - 0.5) * 0.08)));
      const r0 = 0.006 + r() * 0.022;
      for (const q of pts) q.y = Math.max(q.y, r0 + 0.003 + 0.15 * Math.pow(mound(q.x, q.z), 0.8) * r());
      parts.push(sweep(pts, (u) => lerp(r0, r0 * 0.35, u), { radial: 4, capStart: true, capEnd: false, tile: 0.3 }));
      for (let k = 0; k < 2; k++) {
        if (r() < 0.35) continue;
        const q = pts[1 + Math.floor(r() * 2)], d2 = deviate(d, 0.5 + r() * 0.6, r), l2 = L * (0.25 + 0.3 * r());
        const e2 = q.clone().addScaledVector(d2, l2); e2.y = Math.max(e2.y, 0.01);
        parts.push(sweep([q.clone(), q.clone().lerp(e2, 0.5).add(V3(0, 0.02, 0)), e2], (u) => lerp(r0 * 0.5, 0.0015, u), { radial: 3, capEnd: false, tile: 0.3 }));
      }
      if (r() < 0.5) for (let k = 0; k < 3; k++) {
        const q = pts[1 + Math.floor(r() * 3)].clone().add(V3((r() - 0.5) * 0.1, 0.01, (r() - 0.5) * 0.1));
        leaves.push(orient(q, V3(r() - 0.5, (r() - 0.5) * 0.6, r() - 0.5), V3(r() - 0.5, 1, r() - 0.5), 0.04, 0.05, 0.05));
        lCols.push(hsl('#7a5a36', (r() - 0.5) * 0.04, (r() - 0.5) * 0.2, (r() - 0.5) * 0.16));
      }
    }
    g.add(mesh(mergeKeep([...parts, ...logs]), barkMat('dry'), { name: 'ramas' }));
    addInst(g, instanced(leafGeo('oval', { n: 2, width: 0.4, fold: 0.3, droop: 0.2 }), leafMat('seca', 0xffffff, 0.8), leaves, lCols, { name: 'hojasSecas' }));
    g.userData = { kind: 'brushPile' };
    return g;
  });
}

// =====================================================================
// PERSONAS — cuerpo articulado con grupos-pivote en cada articulación
// =====================================================================
// Miembro (torno): cuelga desde la articulación (y=0) hasta y=-len; r0 arriba, r1 abajo.
// 'bulge' agrega un ensanche (pantorrilla/bíceps) a la fracción 'at' del largo.
function limbGeo(r0, r1, len, { seg = 8, bulge = 0, at = 0.3 } = {}) {
  const p = [];
  for (let i = 0; i <= 3; i++) { const a = -PI / 2 + (i / 3) * (PI / 2); p.push([r1 * Math.cos(a), -len + r1 * Math.sin(a)]); }
  if (bulge) p.push([lerp(r0, r1, at) * (1 + bulge), -len * at]);
  for (let i = 0; i <= 3; i++) { const a = (i / 3) * (PI / 2); p.push([r0 * Math.cos(a), r0 * Math.sin(a)]); }
  p.sort((a, b) => a[1] - b[1]);
  return lathe(p, seg);
}
// Loft de anillos superelípticos a lo largo de Y: [y, semiancho x, semiprofundidad z, desplazamiento z].
function ringLoft(rows, n = 14, ex = 0.8, wob = null) {
  const pos = [], idx = [];
  rows.forEach(([y, wx, wz, oz], i) => {
    for (let j = 0; j < n; j++) {
      const a = (j / n) * TAU, c = Math.cos(a), s = Math.sin(a);
      const f = wob ? 1 + wob(i, a) : 1;
      pos.push(Math.sign(s) * Math.pow(Math.abs(s), ex) * wx * f, y, oz + Math.sign(c) * Math.pow(Math.abs(c), ex) * wz * f);
    }
  });
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < n; j++) {
    const a = i * n + j, b = i * n + ((j + 1) % n), c = (i + 1) * n + ((j + 1) % n), d = (i + 1) * n + j;
    idx.push(a, b, d, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const cloth = (hex, rough = 0.9) => own('tela:' + hex, () => new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: 0 }));

/**
 * Persona estilizada y proporcionada. Mira hacia +Z; origen en el piso entre los pies
 * (pose 'sit': en el piso bajo el asiento de una silla de 0,45 m, manos sobre la mesa de 0,75 m).
 * userData.joints = { hips, torso, neck, head, shoulderL, elbowL, shoulderR, elbowR, hipL, kneeL, hipR, kneeR }:
 * grupos-pivote en cada articulación; rotación 0 = de pie neutra (brazos y piernas colgando en -Y).
 * Convenciones: rotation.x < 0 en cadera/hombro lleva el miembro hacia adelante (+Z); rotation.x > 0
 * en rodilla la flexiona; rotation.x < 0 en codo lo flexiona. Izquierda = +X.
 * userData.setPose('stand' | 'walk' | 'sit' | 'drink' | 'cashier') reubica todo (incluye hips.position).
 */
export function makePerson(M, { pose = 'stand', shirt = '#3b6ea8', pants = '#2b2b2b', skin = '#c99a76', hair = '#2a1d14', height = 1.72, seed = 13 } = {}) {
  const r = rng(seed), k = height / 1.72;
  const g = new THREE.Group(); g.name = 'persona';
  const skinM = own('piel:' + skin, () => new THREE.MeshStandardMaterial({ color: skin, roughness: 0.55 }));
  const shirtM = cloth(shirt, 0.92), pantsM = cloth(pants, 0.85);
  const hairM = own('pelo:' + hair, () => new THREE.MeshStandardMaterial({ color: hair, roughness: 0.65 }));
  const shoeCol = ['#f1f1ee', '#1c1c1e', '#7d8189', '#b3261e', '#2b4a7a'][Math.floor(r() * 5)];
  const shoeM = cloth(shoeCol, 0.6), soleM = cloth('#ecebe6', 0.8), darkM = cloth('#1a1412', 0.5);
  const build = 0.95 + r() * 0.1;
  // medidas (m)
  const hipY = 0.915 * k, thigh = 0.425 * k, shin = 0.43 * k, upper = 0.31 * k, fore = 0.255 * k;
  const waist = 0.085 * k, shY = 0.47 * k * 0.9 + 0.0 * k, neckY = 0.43 * k, hipX = 0.088 * k, shX = 0.185 * k * build;
  const G = (name, x = 0, y = 0, z = 0) => { const o = new THREE.Group(); o.name = name; o.position.set(x, y, z); return o; };
  const hips = G('hips', 0, hipY, 0), torso = G('torso', 0, waist, 0), neck = G('neck', 0, neckY, 0), head = G('head', 0, 0.075 * k, 0);
  const shoulderL = G('shoulderL', shX, shY, -0.01 * k), shoulderR = G('shoulderR', -shX, shY, -0.01 * k);
  const elbowL = G('elbowL', 0, -upper, 0), elbowR = G('elbowR', 0, -upper, 0);
  const hipL = G('hipL', hipX, 0, 0), hipR = G('hipR', -hipX, 0, 0), kneeL = G('kneeL', 0, -thigh, 0), kneeR = G('kneeR', 0, -thigh, 0);
  g.add(hips); hips.add(torso, hipL, hipR); torso.add(neck, shoulderL, shoulderR); neck.add(head);
  shoulderL.add(elbowL); shoulderR.add(elbowR); hipL.add(kneeL); hipR.add(kneeR);
  const add = (parent, geo, m, name) => { parent.add(mesh(geo, m, { name })); };
  // pelvis (pantalón) con cintura y pliegues de tiro
  add(hips, ringLoft([[-0.13 * k, 0.11 * k, 0.085 * k, 0], [-0.07 * k, 0.155 * k, 0.1 * k, 0], [0.0, 0.165 * k * build, 0.105 * k, 0.005 * k], [0.07 * k, 0.155 * k * build, 0.1 * k, 0.008 * k], [0.11 * k, 0.15 * k * build, 0.098 * k, 0.008 * k]], 16, 0.85), pantsM, 'pelvis');
  add(hips, new THREE.TorusGeometry(0.15 * k * build, 0.012 * k, 3, 14).rotateX(PI / 2).scale(1, 1, 0.68).translate(0, 0.1 * k, 0.008 * k), darkM, 'cinturon');
  // torso (remera): anillos con leves ondas de tela y ruedo
  const wob = (i, a) => (i < 3 ? 0.025 * Math.sin(a * 5 + i * 1.7) : 0);
  add(torso, ringLoft([[-0.02 * k, 0.162 * k * build, 0.108 * k, 0.008 * k], [0.03 * k, 0.158 * k * build, 0.104 * k, 0.008 * k], [0.12 * k, 0.162 * k * build, 0.108 * k, 0.015 * k], [0.22 * k, 0.178 * k * build, 0.118 * k, 0.022 * k],
    [0.31 * k, 0.188 * k * build, 0.11 * k, 0.012 * k], [0.37 * k, 0.17 * k * build, 0.09 * k, 0.0], [0.405 * k, 0.11 * k, 0.07 * k, -0.005 * k], [0.425 * k, 0.065 * k, 0.055 * k, -0.005 * k]], 14, 0.8, wob), shirtM, 'torso');
  add(torso, new THREE.TorusGeometry(0.058 * k, 0.011 * k, 4, 12).rotateX(PI / 2 + 0.15).translate(0, neckY - 0.005 * k, 0.004 * k), shirtM, 'cuello');
  // cuello y cabeza (mentón afinado, nariz, orejas, ojos, cejas)
  add(neck, new THREE.CylinderGeometry(0.05 * k, 0.056 * k, 0.11 * k, 12).translate(0, 0.035 * k, 0.005 * k), skinM, 'cuello');
  const hg = new THREE.SphereGeometry(1, 16, 11), hp = hg.attributes.position;
  for (let i = 0; i < hp.count; i++) {
    let x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i);
    const t = y < 0 ? 1 - 0.28 * y * y : 1;
    x *= 0.08 * k * t; z = z * 0.098 * k * (y < 0 ? 1 - 0.12 * y * y : 1) * (z < 0 ? 0.95 : 1); y *= 0.112 * k;
    hp.setXYZ(i, x, y + 0.085 * k, z + 0.012 * k);
  }
  add(head, hg, skinM, 'cabeza'); // normales de la esfera original: suaves y sin ceros en los polos
  add(head, new THREE.SphereGeometry(1, 6, 4).scale(0.014 * k, 0.026 * k, 0.018 * k).translate(0, 0.072 * k, 0.108 * k), skinM, 'nariz');
  for (const sx of [-1, 1]) {
    add(head, new THREE.SphereGeometry(1, 6, 4).scale(0.012 * k, 0.03 * k, 0.02 * k).translate(sx * 0.08 * k, 0.085 * k, 0.005 * k), skinM, 'oreja');
    add(head, new THREE.SphereGeometry(0.0085 * k, 6, 4).translate(sx * 0.031 * k, 0.098 * k, 0.103 * k), darkM, 'ojo');
    add(head, box(0.03 * k, 0.006 * k, 0.01 * k, sx * 0.032 * k, 0.114 * k, 0.106 * k), hairM, 'ceja');
  }
  // pelo: corto, largo, rodete o rapado (según la semilla)
  const style = ['corto', 'corto', 'largo', 'rodete', 'rapado'][Math.floor(r() * 5)];
  const cap = new THREE.SphereGeometry(1, 14, 7, 0, TAU, 0, style === 'rapado' ? PI * 0.42 : PI * 0.56);
  cap.scale(0.086 * k, 0.12 * k, 0.106 * k).rotateX(-0.32).translate(0, 0.095 * k, 0.0);
  add(head, cap, hairM, 'pelo');
  if (style === 'largo') add(head, ringLoft([[-0.17 * k, 0.07 * k, 0.03 * k, -0.06 * k], [-0.06 * k, 0.085 * k, 0.05 * k, -0.05 * k], [0.06 * k, 0.088 * k, 0.07 * k, -0.035 * k], [0.15 * k, 0.07 * k, 0.06 * k, -0.02 * k]], 12, 0.9), hairM, 'peloLargo');
  if (style === 'rodete') add(head, new THREE.SphereGeometry(0.042 * k, 12, 8).translate(0, 0.19 * k, -0.07 * k), hairM, 'rodete');
  // brazos: manga corta (con ruedo) + brazo + antebrazo + mano con pulgar
  for (const [sh, el, sx] of [[shoulderL, elbowL, 1], [shoulderR, elbowR, -1]]) {
    add(sh, limbGeo(0.052 * k, 0.042 * k, upper, { bulge: 0.06, at: 0.4 }), skinM, 'brazo');
    add(sh, lathe([[0.056 * k, -upper * 0.5], [0.06 * k, -upper * 0.48], [0.061 * k, -upper * 0.2], [0.057 * k, -0.01 * k], [0.044 * k, 0.026 * k], [0.0, 0.036 * k]], 10), shirtM, 'manga');
    add(el, limbGeo(0.04 * k, 0.03 * k, fore, { bulge: 0.08, at: 0.25 }), skinM, 'antebrazo');
    const hand = new THREE.Group(); hand.name = 'mano'; hand.position.set(0, -fore - 0.01 * k, 0); el.add(hand);
    add(hand, rbox(0.028 * k, 0.095 * k, 0.078 * k, 0.012 * k, 0, -0.045 * k, 0.004 * k), skinM, 'palma');
    add(hand, box(0.022 * k, 0.06 * k, 0.068 * k, -sx * 0.002 * k, -0.115 * k, 0.002 * k), skinM, 'dedos');
    add(hand, limbGeo(0.011 * k, 0.009 * k, 0.05 * k, { seg: 5 }).rotateX(0.5).translate(-sx * 0.012 * k, -0.02 * k, 0.035 * k), skinM, 'pulgar');
  }
  // piernas: pantalón (con pliegues en rodilla y botamanga) + zapatillas
  for (const [hp2, kn] of [[hipL, kneeL], [hipR, kneeR]]) {
    add(hp2, limbGeo(0.088 * k * build, 0.06 * k, thigh, { bulge: 0.05, at: 0.2 }), pantsM, 'muslo');
    add(kn, lathe([[0.058 * k, -shin + 0.06 * k], [0.06 * k, -shin + 0.075 * k], [0.054 * k, -shin * 0.55], [0.062 * k, -shin * 0.25], [0.06 * k, -shin * 0.08], [0.066 * k, 0.0], [0.05 * k, 0.04 * k], [0.0, 0.05 * k]], 10), pantsM, 'pierna');
    add(kn, limbGeo(0.042 * k, 0.034 * k, shin - 0.03 * k, { seg: 6 }), skinM, 'tobillo');
    const foot = new THREE.Group(); foot.name = 'pie'; foot.position.set(0, -(hipY - thigh) + 0.051 * k, 0); kn.add(foot);
    add(foot, rbox(0.1 * k, 0.075 * k, 0.255 * k, 0.035 * k, 0, 0.0, 0.05 * k), shoeM, 'zapatilla');
    add(foot, box(0.104 * k, 0.026 * k, 0.27 * k, 0, -0.038 * k, 0.05 * k), soleM, 'suela');
  }
  // botella (pose 'drink'): cerveza porrón ámbar en la mano derecha
  const bottle = new THREE.Group(); bottle.name = 'botella'; bottle.visible = false;
  const glassB = own('vidrioBotella', () => new THREE.MeshStandardMaterial({ color: 0x4a2408, roughness: 0.12, metalness: 0.1 }));
  bottle.add(mesh(lathe([[0, 0], [0.03, 0.0], [0.032, 0.01], [0.032, 0.12], [0.026, 0.15], [0.013, 0.18], [0.012, 0.215], [0.014, 0.22], [0, 0.222]], 12), glassB, { name: 'botella' }));
  bottle.add(mesh(new THREE.CylinderGeometry(0.0325, 0.0325, 0.06, 12, 1, true).translate(0, 0.07, 0), cloth('#e9e2c8', 0.7), { name: 'etiqueta' }));
  elbowR.getObjectByName('mano').add(bottle);
  // ---- poses
  const joints = { hips, torso, neck, head, shoulderL, elbowL, shoulderR, elbowR, hipL, kneeL, hipR, kneeR };
  const _inv = new THREE.Matrix4(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
  // IK de 2 huesos: lleva la muñeca a 'target' (coords. del grupo raíz); el codo apunta hacia 'pole'.
  const reach = (sh, el, target, pole, twist = 0) => {
    g.updateMatrixWorld(true);
    _inv.copy(g.matrixWorld).invert();
    const S = sh.getWorldPosition(V3()).applyMatrix4(_inv);
    const a = upper, b = fore + 0.02 * k;
    const d = target.clone().sub(S); const D = clamp(d.length(), 0.08, a + b - 0.002); d.normalize();
    const ca = clamp((a * a + D * D - b * b) / (2 * a * D), -1, 1), sa = Math.sqrt(1 - ca * ca);
    const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    const u = d.clone().multiplyScalar(ca).addScaledVector(p, sa).normalize();
    const E = S.clone().addScaledVector(u, a), f = S.clone().addScaledVector(d, D).sub(E).normalize();
    // pasar a marco del padre (torso)
    g.getWorldQuaternion(_qa); sh.parent.getWorldQuaternion(_qb);
    const toParent = _qa.clone().invert().multiply(_qb).invert();
    const up = u.clone().applyQuaternion(toParent), fp = f.clone().applyQuaternion(toParent);
    const Y = up.clone().negate(), Z = fp.clone().addScaledVector(up, -fp.dot(up));
    if (Z.lengthSq() < 1e-8) Z.set(0, 0, 1); Z.normalize();
    const X = new THREE.Vector3().crossVectors(Y, Z).normalize();
    sh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    el.rotation.set(-Math.acos(clamp(up.dot(fp), -1, 1)), twist, 0);
  };
  const setPose = (name = 'stand') => {
    for (const j of Object.values(joints)) j.rotation.set(0, 0, 0);
    hips.position.set(0, hipY, 0); bottle.visible = false;
    const jit = (r2) => (r2 - 0.5) * 0.08;
    const rr = rng(seed + 7);
    if (name === 'walk') {
      hips.position.y = hipY - 0.03 * k; hips.rotation.y = -0.07;
      torso.rotation.set(0.04, 0.1, 0);
      hipL.rotation.x = -0.4; kneeL.rotation.x = 0.1; hipR.rotation.x = 0.32; kneeR.rotation.x = 0.5;
      shoulderL.rotation.set(0.34, 0, 0.06); elbowL.rotation.x = -0.18; shoulderR.rotation.set(-0.3, 0, -0.06); elbowR.rotation.x = -0.42;
      head.rotation.set(-0.04, -0.05, 0);
    } else if (name === 'sit') {
      hips.position.set(0, 0.45 + 0.07 * k, -0.06 * k);
      hipL.rotation.set(-1.5, 0, 0.07); hipR.rotation.set(-1.5, 0, -0.07);
      kneeL.rotation.x = 1.32; kneeR.rotation.x = 1.38;
      torso.rotation.x = 0.1; head.rotation.set(0.08, jit(rr()), 0);
      reach(shoulderL, elbowL, V3(0.17 * k, 0.775, 0.36), V3(0.6, -0.7, -0.4), -1.2);
      reach(shoulderR, elbowR, V3(-0.15 * k, 0.775, 0.38), V3(-0.6, -0.7, -0.4), 1.2);
    } else if (name === 'cashier') {
      torso.rotation.x = 0.06; head.rotation.set(0.12, jit(rr()), 0);
      hipL.rotation.z = 0.03; hipR.rotation.z = -0.03;
      reach(shoulderL, elbowL, V3(0.19 * k, 1.03, 0.36), V3(0.7, -0.6, -0.4), -1.1);
      reach(shoulderR, elbowR, V3(-0.19 * k, 1.03, 0.36), V3(-0.7, -0.6, -0.4), 1.1);
    } else if (name === 'drink') {
      hipL.rotation.z = 0.04; hipR.rotation.z = -0.03; hips.rotation.z = 0.02;
      head.rotation.x = -0.32; neck.rotation.x = -0.1;
      shoulderL.rotation.set(0.05, 0, 0.08); elbowL.rotation.x = -0.2;
      g.updateMatrixWorld(true);
      const mouth = head.localToWorld(V3(0, 0.05 * k, 0.1 * k)).applyMatrix4(_inv.copy(g.matrixWorld).invert());
      reach(shoulderR, elbowR, mouth.add(V3(-0.02 * k, -0.02 * k, 0.16 * k)), V3(-0.8, -0.5, 0), 0.4);
      bottle.visible = true; bottle.position.set(0, -0.05 * k, 0.03 * k); bottle.rotation.set(-0.5, 0, 0.2);
    } else {
      shoulderL.rotation.set(0.03, 0, 0.07); shoulderR.rotation.set(0.05, 0, -0.07);
      elbowL.rotation.x = -0.14; elbowR.rotation.x = -0.1;
      hipL.rotation.z = 0.03; hipR.rotation.z = -0.03; head.rotation.set(0, jit(rr()), 0);
    }
    g.updateMatrixWorld(true);
    g.userData.pose = name;
    return g;
  };
  g.userData = { kind: 'person', height, pose };
  hidden(g.userData, 'joints', joints);
  hidden(g.userData, 'setPose', setPose);
  setPose(pose);
  return g;
}

// =====================================================================
// EQUIPAMIENTO URBANO
// =====================================================================
/** Columna de alumbrado (acero galvanizado) con brazo hacia -Z y luminaria LED.
 *  userData.lampPosition = centro del difusor (local). */
export function makeStreetLamp(M, { h = 7.5, arm = 1.8 } = {}) {
  return cached(M, keyOf('streetLamp', { h, arm }), () => {
    const g = new THREE.Group(); g.name = 'columnaAlumbrado';
    const B = new Batcher();
    const galv = mat(M, 'steelGrey', 0x8d9296);
    B.add(lathe([[0, 0], [0.16, 0], [0.16, 0.012], [0.09, 0.02], [0.088, h * 0.15], [0.062, h - 0.02], [0.05, h], [0, h]], 14), galv);
    B.add(rbox(0.07, 0.25, 0.02, 0.005, 0, 0.75, 0.085), galv);
    for (const [x, z] of [[0.12, 0.12], [-0.12, 0.12], [0.12, -0.12], [-0.12, -0.12]]) B.add(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 6).translate(x, 0.025, z), galv);
    const yA = h - 0.25, end = V3(0, h + 0.12, -arm);
    B.add(sweep(curvePts([[0, yA, 0], [0, h + 0.02, -arm * 0.25], [0, h + 0.1, -arm * 0.7], end], 14), 0.038, { radial: 8, capEnd: true }), galv);
    // luminaria tipo "cobra" plana, levemente levantada
    const lum = rbox(0.28, 0.09, 0.64, 0.03, 0, 0, 0);
    tf(lum, [end.x, end.y - 0.02, end.z - 0.26], [-0.08, 0, 0]);
    B.add(lum, mat(M, 'aluminumGrey', 0x9ea3a8));
    g.add(B.build('columna'));
    const dif = box(0.22, 0.01, 0.48, 0, 0, 0);
    tf(dif, [end.x, end.y - 0.067, end.z - 0.27], [-0.08, 0, 0]);
    g.add(mesh(dif, mat(M, 'ledCool', 0xeaf2ff, { emissive: 0xeaf2ff, emissiveIntensity: 3 }), { cast: false, receive: false, name: 'difusor' }));
    g.userData = { kind: 'streetLamp', lampPosition: V3(end.x, end.y - 0.075, end.z - 0.27) };
    return g;
  });
}

/** Poste de servicios (hormigón o madera) con cruceta, aisladores y morsetos de baja tensión y
 *  telecomunicaciones. userData.wireAnchors = [Vector3] (enganches de cables; cruceta sobre Z). */
export function makeUtilityPole(M, { h = 8.5, type = 'concrete' } = {}) {
  return cached(M, keyOf('pole', { h, type }), () => {
    const g = new THREE.Group(); g.name = 'poste';
    const B = new Batcher();
    const wood = type === 'wood';
    const pm = wood ? own('posteMadera', () => new THREE.MeshStandardMaterial({ color: 0x5b4636, roughness: 0.9 })) : mat(M, 'concreteWall', 0x8e8c88);
    addUV(B, lathe([[0, 0], [wood ? 0.14 : 0.17, 0], [wood ? 0.13 : 0.16, 0.3], [wood ? 0.1 : 0.095, h], [0, h]], wood ? 10 : 12), pm);
    if (!wood) addUV(B, box(0.45, 0.06, 0.45, 0, 0.03, 0), mat(M, 'concreteSmooth', 0xa8a49c));
    const yc = h - 0.35, cm = wood ? pm : mat(M, 'concreteSmooth', 0xa8a49c);
    addUV(B, box(0.1, 0.1, 1.8, 0, yc, 0), cm);
    B.add(barBetween(V3(0, yc - 0.55, 0.1), V3(0, yc - 0.04, 0.6), 0.04, 0.008, V3(1, 0, 0)), mat(M, 'steelGrey', 0x8d9296));
    B.add(barBetween(V3(0, yc - 0.55, -0.1), V3(0, yc - 0.04, -0.6), 0.04, 0.008, V3(1, 0, 0)), mat(M, 'steelGrey', 0x8d9296));
    const ins = own('aislador', () => new THREE.MeshStandardMaterial({ color: 0xcfe0d2, roughness: 0.15, metalness: 0 }));
    const anchors = [];
    for (const z of [-0.78, 0, 0.78]) {
      B.add(lathe([[0, 0], [0.025, 0], [0.05, 0.02], [0.03, 0.035], [0.055, 0.06], [0.03, 0.075], [0.045, 0.095], [0.02, 0.11], [0, 0.112]], 10).translate(0, yc + 0.05, z), ins);
      anchors.push(V3(0, yc + 0.16, z));
    }
    // baja tensión (preensamblado) y telecomunicaciones del lado de la calle (-Z)
    const blk = mat(M, 'plasticBlack', 0x1a1a1a);
    for (const [y, rr] of [[h - 1.6, 0.11], [h - 2.5, 0.1]]) {
      B.add(new THREE.TorusGeometry(rr + 0.015, 0.012, 4, 16).rotateX(PI / 2).translate(0, y, 0), mat(M, 'steelGrey', 0x8d9296));
      B.add(rbox(0.06, 0.08, 0.12, 0.01, 0, y, -rr - 0.07), blk);
      anchors.push(V3(0, y, -rr - 0.12));
    }
    addUV(B, box(0.12, 0.08, 0.005, 0, 2.2, wood ? 0.118 : 0.142), mat(M, 'paintWhite', 0xf0efe9));
    g.add(B.build('poste'));
    g.userData = { kind: 'utilityPole', type, wireAnchors: anchors };
    return g;
  });
}

/** Cable aéreo con catenaria entre dos puntos (coordenadas del grupo padre; origen 0). */
export function makeWire(M, { from = [0, 8, 0], to = [10, 8, 0], sag = 0.6, radius = 0.007 } = {}) {
  const g = new THREE.Group(); g.name = 'cable';
  const a = Array.isArray(from) ? V3(from[0], from[1], from[2]) : from.clone(), b = Array.isArray(to) ? V3(to[0], to[1], to[2]) : to.clone();
  const n = Math.max(8, Math.ceil(a.distanceTo(b) / 0.5));
  g.add(mesh(sweep(catenaryPts(a, b, sag, n), radius, { radial: 4, capEnd: false }), mat(M, 'rubberBlack', 0x161616), { cast: true, receive: false, name: 'cable' }));
  g.userData = { kind: 'wire', length: a.distanceTo(b) };
  return g;
}

/** Tanque de agua de techo: 'tricapa' (cilíndrico acanalado ~1,1 × 1,2 m, negro/beige/celeste)
 *  o 'torre' (el mismo tanque sobre estructura de perfiles con escalera). Origen en el piso. */
export function makeWaterTank(M, { type = 'tricapa', seed = 14 } = {}) {
  return cached(M, keyOf('tank', { type, seed }), () => {
    const g = new THREE.Group(); g.name = 'tanqueAgua';
    const r = rng(seed);
    const col = ['#1b1b1d', '#1b1b1d', '#d8c9a0', '#7fb6d6'][Math.floor(r() * 4)];
    const tm = own('tanque:' + col, () => new THREE.MeshStandardMaterial({ color: col, roughness: 0.55 }));
    const B = new Batcher();
    const y0 = type === 'torre' ? 2.4 : 0.06, R = 0.55, Ht = 1.15;
    const prof = [[0, y0], [R - 0.06, y0], [R - 0.01, y0 + 0.04]];
    for (let i = 0; i <= 8; i++) { const y = y0 + 0.08 + (i / 8) * (Ht - 0.3); prof.push([R + (i % 2 ? 0.012 : -0.004), y]); }
    prof.push([R - 0.03, y0 + Ht - 0.12], [R * 0.6, y0 + Ht - 0.02], [0.24, y0 + Ht], [0, y0 + Ht]);
    B.add(lathe(prof, 28), tm);
    B.add(lathe([[0, y0 + Ht - 0.005], [0.23, y0 + Ht - 0.005], [0.235, y0 + Ht + 0.04], [0.2, y0 + Ht + 0.06], [0, y0 + Ht + 0.065]], 20), tm);
    const pvc = mat(M, 'plasticWhite', 0xeeeeea);
    B.add(sweep([V3(R - 0.02, y0 + 0.12, 0), V3(R + 0.12, y0 + 0.12, 0), V3(R + 0.14, y0 + 0.05, 0), V3(R + 0.14, y0 - 0.25, 0)], 0.022, { radial: 8 }), pvc);
    B.add(sweep([V3(0, y0 + Ht - 0.2, R - 0.03), V3(0, y0 + Ht - 0.2, R + 0.15), V3(0, y0 + Ht + 0.3, R + 0.18)], 0.016, { radial: 8 }), pvc);
    if (type === 'torre') {
      const st = mat(M, 'steelRusty', 0x6a4a32), s = 0.62;
      for (const [x, z] of [[s, s], [-s, s], [s, -s], [-s, -s]]) B.add(box(0.05, y0, 0.05, x, y0 / 2, z), st);
      for (const y of [0.8, 1.6]) for (const [ax, az, len] of [[0, s, 2 * s], [0, -s, 2 * s]]) { B.add(box(len, 0.04, 0.04, ax, y, az), st); B.add(box(0.04, 0.04, len, az, y, ax), st); }
      for (const sg of [-1, 1]) { B.add(barBetween(V3(-s, 0.1, sg * s), V3(s, y0 - 0.1, sg * s), 0.035, 0.006, V3(0, 0, 1)), st); B.add(barBetween(V3(sg * s, 0.1, -s), V3(sg * s, y0 - 0.1, s), 0.035, 0.006, V3(1, 0, 0)), st); }
      B.add(box(1.4, 0.05, 1.4, 0, y0 - 0.025, 0), st);
      for (const x of [-0.18, 0.18]) B.add(box(0.03, y0 + 0.4, 0.03, x, (y0 + 0.4) / 2, s + 0.12), st);
      for (let y = 0.3; y < y0 + 0.3; y += 0.3) B.add(cylBetween([-0.18, y, s + 0.12], [0.18, y, s + 0.12], 0.01, 0.01, 6), st);
    } else B.add(box(1.0, 0.06, 1.0, 0, 0.03, 0), mat(M, 'concreteSmooth', 0xa8a49c));
    g.add(B.build('tanque'));
    g.userData = { kind: 'waterTank', type, top: y0 + Ht + 0.065 };
    return g;
  });
}

/** Parada de colectivo: refugio simple (techo curvo, fondo vidriado, banco) y poste con cartel
 *  "PARADA". Frente (lado abierto, hacia la calle) +Z; largo 3 m sobre X. */
export function makeBusStop(M) {
  return cached(M, 'busStop', () => {
    const g = new THREE.Group(); g.name = 'paradaColectivo';
    const B = new Batcher();
    const frame = own('refugio', () => new THREE.MeshStandardMaterial({ color: 0x2f5a3a, roughness: 0.5, metalness: 0.4 }));
    const L = 3.0, D = 1.3, H = 2.4;
    for (const x of [-L / 2 + 0.05, L / 2 - 0.05]) for (const z of [-D / 2 + 0.05, D / 2 - 0.25]) B.add(box(0.07, z > 0 ? H - 0.1 : H, 0.07, x, (z > 0 ? H - 0.1 : H) / 2, z), frame);
    B.add(box(L, 0.06, 0.06, 0, H - 0.05, -D / 2 + 0.05), frame);
    B.add(box(L, 0.06, 0.06, 0, H - 0.15, D / 2 - 0.25), frame);
    const roof = new THREE.CylinderGeometry(2.4, 2.4, L + 0.12, 24, 1, true, -0.3, 0.6).rotateZ(PI / 2).rotateX(-PI / 2);
    roof.translate(0, H - 2.4 + 0.12, -0.1);
    B.add(roof, own('chapaRefugio', () => new THREE.MeshStandardMaterial({ color: 0xb9bec2, roughness: 0.45, metalness: 0.5, side: THREE.DoubleSide })));
    B.add(box(L - 0.1, 1.5, 0.012, 0, 0.95 + 0.25, -D / 2 + 0.05), mat(M, 'glass', 0x9fb8c0));
    B.add(box(L - 0.1, 0.06, 0.06, 0, 0.2, -D / 2 + 0.05), frame);
    for (let i = 0; i < 3; i++) addUV(B, rbox(L - 0.5, 0.03, 0.1, 0.008, 0, 0.46, -D / 2 + 0.22 + i * 0.115), mat(M, 'woodSlats', 0x9a7048), { u: i * 0.7, v: 0 });
    for (const x of [-0.9, 0, 0.9]) B.add(box(0.05, 0.44, 0.3, x, 0.22, -D / 2 + 0.33), frame);
    // poste con cartel
    const px = L / 2 + 0.5, pz = D / 2 - 0.1;
    B.add(new THREE.CylinderGeometry(0.035, 0.04, 2.9, 10).translate(px, 1.45, pz), mat(M, 'steelGrey', 0x8d9296));
    B.add(box(0.52, 0.66, 0.02, px, 2.45, pz + 0.05), mat(M, 'steelGrey', 0x8d9296));
    g.add(B.build('refugio'));
    const t = cachedTex('parada', () => {
      const c = canvas2d(256, 320); if (!c) return null;
      const x = c.getContext('2d');
      x.fillStyle = '#f4f4f0'; x.fillRect(0, 0, 256, 320);
      x.fillStyle = '#1d4f91'; x.fillRect(0, 0, 256, 92);
      x.fillStyle = '#fff'; x.font = 'bold 58px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('PARADA', 128, 48);
      x.fillStyle = '#1d4f91'; x.fillRect(48, 130, 160, 92); x.fillStyle = '#f4f4f0';
      x.fillRect(62, 142, 60, 34); x.fillRect(134, 142, 60, 34);
      x.beginPath(); x.arc(84, 230, 16, 0, TAU); x.arc(172, 230, 16, 0, TAU); x.fillStyle = '#1d4f91'; x.fill();
      x.fillStyle = '#333'; x.font = 'bold 26px sans-serif'; x.fillText('TRANSPORTE URBANO', 128, 288);
      return texFrom(c, { repeat: false });
    });
    const sm = own('cartelParada', () => new THREE.MeshStandardMaterial({ map: t, color: t ? 0xffffff : 0x1d4f91, roughness: 0.4 }));
    g.add(mesh(new THREE.PlaneGeometry(0.5, 0.625).translate(px, 2.45, pz + 0.061), sm, { cast: false, name: 'cartel' }));
    g.userData = { kind: 'busStop', signPosition: V3(px, 2.45, pz) };
    return g;
  });
}

/** Cantero de árbol en la vereda: cordón de hormigón, tierra algo hundida, yuyos y hojas secas.
 *  Origen en el nivel de la vereda, al centro. */
export function makeSidewalkTreePit(M, { size = 1.0 } = {}) {
  return cached(M, keyOf('treePit', { size }), () => {
    const g = new THREE.Group(); g.name = 'canteroVereda';
    const B = new Batcher(), r = rng(Math.round(size * 100) + 3);
    const cm = mat(M, 'concreteSmooth', 0xa8a49c), s = size, b = 0.08;
    for (const sg of [-1, 1]) {
      addUV(B, box(s + 2 * b, 0.14, b, 0, -0.03, sg * (s / 2 + b / 2)), cm);
      addUV(B, box(b, 0.14, s, sg * (s / 2 + b / 2), -0.03, 0), cm);
    }
    addUV(B, box(s, 0.1, s, 0, -0.08, 0), mat(M, 'dirt', 0x5a4632));
    g.add(B.build('cantero'));
    const tufts = [], cols = [], leaves = [], lc = [];
    for (let i = 0; i < 7; i++) { tufts.push(mtx((r() - 0.5) * s * 0.8, -0.03, (r() - 0.5) * s * 0.8, 0, r() * TAU, 0, 0.25 + r() * 0.2)); cols.push(hsl('#ffffff', 0, 0, -r() * 0.2)); }
    addInst(g, instanced(grassClumpGeo(1), grassMat(), tufts, cols, { name: 'yuyos' }));
    for (let i = 0; i < 18; i++) { leaves.push(orient(V3((r() - 0.5) * s * 0.9, -0.025, (r() - 0.5) * s * 0.9), V3(r() - 0.5, 0, r() - 0.5), UP, 0.05, 0.05, 0.05)); lc.push(hsl('#8a6a3a', (r() - 0.5) * 0.04, 0, (r() - 0.5) * 0.2)); }
    addInst(g, instanced(leafGeo('oval', { n: 2, width: 0.4, fold: 0.2, droop: -0.1 }), leafMat('seca', 0xffffff, 0.8), leaves, lc, { cast: false, name: 'hojasSecas' }));
    g.userData = { kind: 'treePit', size };
    return g;
  });
}
