// =====================================================================
// props_store.js — fábricas 3D del EQUIPAMIENTO del local
// (heladeras exhibidoras, góndolas, kiosco, cocina, sala de hielo,
//  depósito con pallets, carteles, pizarras, barriles). Three.js r170.
//
// CONVENCIONES (todas las fábricas):
//  · Metros, Y arriba. Cada fábrica devuelve un THREE.Group con el origen
//    en el PISO, en el centro de la huella. El FRENTE (lado del cliente o
//    del usuario) mira a +Z con rotation.y = 0 y el LARGO va sobre X.
//  · UV en metros (boxMinMax / worldUV) => las texturas de M salen a escala.
//  · Productos repetidos => InstancedMesh (una por geometría+material, con
//    color por instancia). Sin marcas ni logos reales.
//  · No se agregan luces: lo útil para el integrador va en group.userData
//    (glow, lights, lightColor, size, setText...).
// =====================================================================
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldUV, boxMinMax, Batcher, rng } from './geom.js';

// ---------------------------------------------------------------------
// Utilidades generales
// ---------------------------------------------------------------------
const PI = Math.PI;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const _col = new THREE.Color();

/** Color (número o CSS) -> entero 0xRRGGBB (sRGB). */
function toHex(c) { return typeof c === 'number' ? c >>> 0 : _col.set(c).getHex(); }
/** Color -> '#rrggbb'. */
function css(c) { return '#' + (toHex(c) & 0xffffff).toString(16).padStart(6, '0'); }
/** Oscurece (f < 1) o aclara hacia blanco (f > 1) un color. Devuelve CSS. */
function shade(c, f) {
  const hex = toHex(c);
  let r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
  if (f <= 1) { r *= f; g *= f; b *= f; } else { const t = Math.min(1, f - 1); r += (255 - r) * t; g += (255 - g) * t; b += (255 - b) * t; }
  const h2 = (v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0');
  return '#' + h2(r) + h2(g) + h2(b);
}

/** rng() determinístico con atajos. */
function rnd(seed) {
  const r = rng(seed);
  r.range = (a, b) => a + (b - a) * r();
  r.int = (a, b) => a + Math.floor(r() * (b - a + 1));
  r.pick = (arr) => arr[Math.floor(r() * arr.length) % arr.length];
  r.chance = (p) => r() < p;
  r.wpick = (pairs) => {                   // [[valor, peso], ...]
    let tot = 0;
    for (const p of pairs) tot += p[1];
    let t = r() * tot;
    for (const p of pairs) { t -= p[1]; if (t <= 0) return p[0]; }
    return pairs[pairs.length - 1][0];
  };
  return r;
}

// ---------------------------------------------------------------------
// M con respaldo: si falta una clave se usa un material genérico (aviso
// único) para que un nombre faltante no rompa toda la escena.
// ---------------------------------------------------------------------
const FALLBACK = {
  // clave: [color, rugosidad, metalicidad, tipo, intensidad]
  stainless: [0xc4c8cc, 0.3, 1.0], steelBlack: [0x1c1c1e, 0.5, 0.6], steelGrey: [0x70757a, 0.45, 0.8],
  aluminumGrey: [0xb4b8bc, 0.35, 0.9], chrome: [0xf2f2f2, 0.06, 1.0],
  woodRustic: [0x8a5a32, 0.78, 0], woodDark: [0x3e2617, 0.6, 0], woodSlats: [0xa57b4f, 0.72, 0],
  plasticWhite: [0xf0f0ee, 0.42, 0], plasticBlack: [0x161616, 0.45, 0], rubberBlack: [0x121212, 0.92, 0],
  blackPaint: [0x161616, 0.55, 0.1], paintWhite: [0xf2f2f0, 0.7, 0], chalkboard: [0x1f2a25, 0.95, 0],
  glass: [0xdfeef2, 0.05, 0, 'glass'], darkGlass: [0x20262a, 0.05, 0.2, 'glass'],
  fridgeLight: [0xeef6ff, 0.5, 0, 'emis', 2.2], ledCool: [0xdff0ff, 0.5, 0, 'emis', 3],
  ledWarm: [0xffd9a0, 0.5, 0, 'emis', 3], screenBlue: [0x4aa8ff, 0.3, 0, 'emis', 1.4],
};
const _fallback = new Map();
function fallbackMat(key) {
  let m = _fallback.get(key);
  if (m) return m;
  const s = FALLBACK[key];
  if (s[3] === 'glass') m = new THREE.MeshStandardMaterial({ color: s[0], roughness: s[1], metalness: s[2], transparent: true, opacity: 0.25, depthWrite: false });
  else if (s[3] === 'emis') m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: s[0], emissiveIntensity: s[4], roughness: s[1] });
  else m = new THREE.MeshStandardMaterial({ color: s[0], roughness: s[1], metalness: s[2] });
  m.name = 'respaldo:' + key;
  console.warn(`[props_store] Falta M.${key}: uso un material de respaldo.`);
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
// Cachés del módulo (materiales, texturas y geometrías propias)
// ---------------------------------------------------------------------
const _mat = new Map(), _tex = new Map(), _geo = new Map();
function cached(map, key, make) {
  let v = map.get(key);
  if (v === undefined) { v = make(); map.set(key, v); }
  return v;
}
function stdMat(key, params) {
  return cached(_mat, key, () => { const m = new THREE.MeshStandardMaterial(params); m.name = key; return m; });
}
/** Metal pintado / plástico liso de un color. */
function paintMat(color, rough = 0.5, metal = 0.25) {
  return stdMat(`pintura:${css(color)}:${rough}:${metal}`, { color: toHex(color), roughness: rough, metalness: metal });
}
/** Emisivo chico (LEDs, displays, testigos). */
function glowMat(color, intensity = 2.5) {
  return stdMat(`led:${css(color)}:${intensity}`, { color: 0x000000, emissive: toHex(color), emissiveIntensity: intensity, roughness: 0.4 });
}

// ---------------------------------------------------------------------
// Canvas -> textura
// ---------------------------------------------------------------------
function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(w));
  c.height = Math.max(2, Math.round(h));
  return c;
}
function toTexture(canvas, { repeat = false, aniso = 8, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  t.needsUpdate = true;
  return t;
}
/** Textura de canvas dibujada una sola vez y cacheada por clave. */
function canvasTex(key, w, h, draw, opts) {
  return cached(_tex, key, () => {
    const c = newCanvas(w, h);
    draw(c.getContext('2d'), c.width, c.height);
    return toTexture(c, opts);
  });
}
const F_SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const F_BLACK = '"Arial Black", "Helvetica Neue", Helvetica, Arial, sans-serif';
const F_COND = '"Arial Narrow", "Roboto Condensed", "Helvetica Neue", Arial, sans-serif';
const F_ROUND = '"Arial Rounded MT Bold", "Varela Round", Nunito, "Trebuchet MS", "Helvetica Neue", Arial, sans-serif';
const F_CHALK = '"Chalkboard SE", "Comic Sans MS", "Segoe Print", "Bradley Hand", "Marker Felt", "Arial Rounded MT Bold", "Varela Round", Nunito, "Trebuchet MS", sans-serif';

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
/** Grano fino sobre todo el canvas (sólo RGB, respeta el alfa). */
function grain(ctx, w, h, amount = 10, seed = 1) {
  const r = rng(seed);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

// ---------------------------------------------------------------------
// Instancer: junta instancias por (geometría, material) y crea UN
// InstancedMesh por par, con la cantidad exacta y color por instancia.
// this.frame (Matrix4 opcional) se antepone a cada matriz agregada.
// ---------------------------------------------------------------------
const _ic = new THREE.Color();
const _MI = new THREE.Matrix4();
class Instancer {
  constructor(name = 'productos') { this.name = name; this.map = new Map(); this.frame = null; }
  add(geo, mat, matrix, color = null) {
    if (!geo || !mat) throw new Error('Instancer.add: geometría o material indefinido');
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
      im.receiveShadow = receive && !e.mat.transparent;
      im.name = `${this.name}:${e.mat.name || 'mat'}`;
      im.computeBoundingSphere();
      parent.add(im);
    }
    this.map.clear();
    return parent;
  }
}

// Temporales para matrices de instancia
const _M = new THREE.Matrix4(), _M2 = new THREE.Matrix4(), _Q = new THREE.Quaternion(), _E = new THREE.Euler();
const _P = new THREE.Vector3(), _S = new THREE.Vector3();
/** Matriz de instancia: posición, giro (orden YXZ: guiñada, cabeceo, rolido) y escala. */
function trs(x, y, z, ry = 0, sx = 1, sy = sx, sz = sx, rx = 0, rz = 0) {
  _E.set(rx, ry, rz, 'YXZ');
  _Q.setFromEuler(_E);
  _P.set(x, y, z);
  _S.set(sx, sy, sz);
  return _M.compose(_P, _Q, _S);
}
/** Matriz de un marco (giro en Y + traslación), objeto nuevo. */
function frameY(x, y, z, ry) { return new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z); }

// ---------------------------------------------------------------------
// Geometría
// ---------------------------------------------------------------------
/** Caja por esquinas (UV en metros), con UV desplazadas y opcionalmente giradas 90° (veta vertical). */
function boxUV(x0, y0, z0, x1, y1, z1, du = 0, dv = 0, rot = false) {
  const g = boxMinMax(x0, y0, z0, x1, y1, z1);
  if (du || dv || rot) {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      let u = uv.getX(i), v = uv.getY(i);
      if (rot) { const t = u; u = v; v = -t; }
      uv.setXY(i, u + du, v + dv);
    }
    uv.needsUpdate = true;
  }
  return g;
}
/** Rectángulo vertical mirando +Z con UV en metros (u = x, v = y). */
function quadZ(x0, y0, x1, y1, z) {
  const g = new THREE.PlaneGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, z);
  return worldUV(g);
}
/** Panel con UV 0..1 (gráficas / carteles) mirando +Z, centrado en (x, y, z). */
function panelZ(w, h, x, y, z) {
  const g = new THREE.PlaneGeometry(w, h);
  g.translate(x, y, z);
  return g;
}
/** Cilindro vertical con base en y0 (rBot abajo, rTop arriba). */
function cylY(rBot, rTop, h, x, y0, z, seg = 12, open = false) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
  g.translate(x, y0 + h / 2, z);
  return worldUV(g);
}
/** Cilindro con eje X centrado en (x, y, z). */
function cylX(r, len, x, y, z, seg = 12, open = false) {
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, open);
  g.rotateZ(PI / 2);
  g.translate(x, y, z);
  return worldUV(g);
}
/** Cilindro con eje Z centrado en (x, y, z). */
function cylZ(r, len, x, y, z, seg = 12, open = false) {
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, open);
  g.rotateX(PI / 2);
  g.translate(x, y, z);
  return worldUV(g);
}
const _va = new THREE.Vector3(), _vb = new THREE.Vector3(), _UP = new THREE.Vector3(0, 1, 0), _QT = new THREE.Quaternion();
function alongSegment(g, a, b, len) {
  g.translate(0, len / 2, 0);
  _QT.setFromUnitVectors(_UP, _vb.normalize());
  g.applyQuaternion(_QT);
  g.translate(a[0], a[1], a[2]);
  return worldUV(g);
}
/** Cilindro entre dos puntos [x,y,z]. */
function cylBetween(a, b, r, seg = 8, open = false) {
  _va.set(a[0], a[1], a[2]);
  _vb.set(b[0], b[1], b[2]).sub(_va);
  const len = Math.max(1e-4, _vb.length());
  return alongSegment(new THREE.CylinderGeometry(r, r, len, seg, 1, open), a, b, len);
}
/** Barra de sección rectangular (sx × sz) entre dos puntos. */
function boxBetween(a, b, sx, sz) {
  _va.set(a[0], a[1], a[2]);
  _vb.set(b[0], b[1], b[2]).sub(_va);
  const len = Math.max(1e-4, _vb.length());
  return alongSegment(new THREE.BoxGeometry(sx, len, sz), a, b, len);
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
    tri(A, B, C, ex);
    tri(A, C, D, ex);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return worldUV(g);
}
/** Tubo a lo largo de una polilínea de Vector3 (marcos por transporte paralelo). */
function tubePath(pts, r, radial = 6) {
  const n = pts.length;
  const T = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    T.push(new THREE.Vector3().subVectors(b, a).normalize());
  }
  const N = new THREE.Vector3(), Bn = new THREE.Vector3(), q = new THREE.Quaternion();
  N.crossVectors(T[0], Math.abs(T[0].y) < 0.9 ? _UP : new THREE.Vector3(1, 0, 0)).normalize();
  const pos = [], nor = [], idx = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      q.setFromUnitVectors(T[i - 1], T[i]);
      N.applyQuaternion(q);
    }
    Bn.crossVectors(T[i], N).normalize();
    N.crossVectors(Bn, T[i]).normalize();
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * TAU, cs = Math.cos(a), sn = Math.sin(a);
      const nx = cs * N.x + sn * Bn.x, ny = cs * N.y + sn * Bn.y, nz = cs * N.z + sn * Bn.z;
      pos.push(pts[i].x + r * nx, pts[i].y + r * ny, pts[i].z + r * nz);
      nor.push(nx, ny, nz);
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
/** Torno (LatheGeometry) desde pares [r, y]. */
function lathe(pts, seg = 8, phiStart = 0, phiLength = TAU) {
  return new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), seg, phiStart, phiLength);
}
/** Anillo abierto (etiqueta) de radio r, alto h, centrado en y = yc. */
function openCyl(r, h, yc, seg = 8) {
  const g = new THREE.CylinderGeometry(r, r, h, seg, 1, true);
  g.translate(0, yc, 0);
  return g;
}
/** Caja unitaria centrada (UV 0..1 por cara) para instanciar escalada. */
function unitBox() { return cached(_geo, 'unitBox', () => new THREE.BoxGeometry(1, 1, 1)); }
/** Bolsa tipo "almohadilla" (papas fritas): caja unitaria inflada y sellada arriba/abajo. */
function pillowGeo() {
  return cached(_geo, 'pillow', () => {
    const g = new THREE.BoxGeometry(1, 1, 1, 5, 6, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const fy = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * y), 4)), 0.6);  // sellado (crimp)
      const fx = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * x), 6)), 0.35); // bordes laterales
      p.setZ(i, z * Math.max(0.05, fy * fx));
      p.setX(i, x * (1 + 0.05 * (1 - fy)));
    }
    g.computeVertexNormals();
    return g;
  });
}
/** Aplica una matriz a una geometría y la devuelve (para hornear marcos en lotes). */
function xf(geo, m) { if (m) geo.applyMatrix4(m); return geo; }

// =====================================================================
// PRODUCTOS: colores genéricos, geometrías compartidas y colocación
// =====================================================================
// body = líquido / vidrio / contenido · label = etiqueta (o color de la lata)
// stripe = franja o etiqueta de cuello · cap = tapa / cápsula / corona
const FLAVORS = {
  // gaseosas
  cola: { body: 0x1d0f09, label: 0xc8102e, stripe: 0xf5f5f5, cap: 0xc8102e, name: 'COLA' },
  colaZero: { body: 0x1d0f09, label: 0x151515, stripe: 0xc8102e, cap: 0x151515, name: 'COLA ZERO' },
  lima: { body: 0x9fd49a, label: 0x1f9a3a, stripe: 0xf3d31c, cap: 0x1f9a3a, name: 'LIMA LIMÓN' },
  naranja: { body: 0xf08a10, label: 0xf07a00, stripe: 0x1f4f9e, cap: 0xf07a00, name: 'NARANJA' },
  pomelo: { body: 0xf3c4bd, label: 0xe24f7b, stripe: 0xf7e04a, cap: 0xe24f7b, name: 'POMELO' },
  tonica: { body: 0xe8eed6, label: 0xf4c400, stripe: 0x1d1d1d, cap: 0xf4c400, name: 'TÓNICA' },
  manzana: { body: 0xe9dc9c, label: 0x78bf35, stripe: 0xc8102e, cap: 0x78bf35, name: 'MANZANA' },
  // aguas y saborizadas
  agua: { body: 0xcfe8f4, label: 0x3fa3dc, stripe: 0xffffff, cap: 0x1565c0, name: 'AGUA MINERAL' },
  aguaGas: { body: 0xcfe8f4, label: 0x14559c, stripe: 0xdfe8ef, cap: 0x2e8b3e, name: 'AGUA CON GAS' },
  sabPomelo: { body: 0xf6e8e2, label: 0xf28db2, stripe: 0xffffff, cap: 0xf4f4f4, name: 'POMELO' },
  sabDurazno: { body: 0xf7e9d6, label: 0xf6a04d, stripe: 0xffffff, cap: 0xf4f4f4, name: 'DURAZNO' },
  sabLimon: { body: 0xf3f1d6, label: 0xe8d63a, stripe: 0x2d8b3c, cap: 0xf4f4f4, name: 'LIMONADA' },
  sabPera: { body: 0xf1f3e0, label: 0x9ccc3c, stripe: 0xffffff, cap: 0xf4f4f4, name: 'PERA' },
  // cervezas en vidrio (body = vidrio ámbar o verde)
  rubia: { body: 0x5a2a06, label: 0xf1ece0, stripe: 0x1d3f8f, cap: 0xc9a43a },
  roja: { body: 0x4a2005, label: 0xa8171c, stripe: 0xe8d9a8, cap: 0xa8171c },
  negra: { body: 0x3a1904, label: 0x161616, stripe: 0xc9a43a, cap: 0x161616 },
  ipa: { body: 0x5a2a06, label: 0x2f6e3a, stripe: 0xf1ece0, cap: 0x2f6e3a },
  azul: { body: 0x5a2a06, label: 0x1d4fa0, stripe: 0xf1ece0, cap: 0xc9a43a },
  verde: { body: 0x1f4a1c, label: 0x1d6b33, stripe: 0xe8d9a8, cap: 0x1d6b33 },
  // latas (label = color de la lata)
  lataOro: { body: 0, label: 0xc9a43a, stripe: 0xffffff, cap: 0 },
  lataRoja: { body: 0, label: 0xb3121c, stripe: 0xffffff, cap: 0 },
  lataAzul: { body: 0, label: 0x1f4fa8, stripe: 0xffffff, cap: 0 },
  lataVerde: { body: 0, label: 0x1d6b33, stripe: 0xffffff, cap: 0 },
  lataNegra: { body: 0, label: 0x171717, stripe: 0xc9a43a, cap: 0 },
  lataBlanca: { body: 0, label: 0xe8e8e8, stripe: 0x1f4fa8, cap: 0 },
  lataPlata: { body: 0, label: 0xa9b0b6, stripe: 0x1d1d1d, cap: 0 },
  // vinos (body = vidrio, cap = cápsula)
  vinoTinto: { body: 0x16261a, label: 0xefe6cf, stripe: 0x5a0f1e, cap: 0x5a0f1e },
  vinoNegro: { body: 0x0f1210, label: 0x1e1e1e, stripe: 0xc9a43a, cap: 0x111111 },
  vinoAmbar: { body: 0x3a2208, label: 0xf4f1ea, stripe: 0x6b1020, cap: 0xb8962e },
  vinoBlanco: { body: 0x8fa77a, label: 0xf4f1ea, stripe: 0x2f5d8a, cap: 0xd9d4c4 },
  vinoRosado: { body: 0xe0a19c, label: 0xffffff, stripe: 0xd46a7e, cap: 0xc9c9c9 },
  vinoKraft: { body: 0x16261a, label: 0xc9a77a, stripe: 0x2b2b2b, cap: 0x2b2b2b },
  // licores (fernet: botella oscura, etiqueta clara con franja roja)
  fernet: { body: 0x15100b, label: 0xf1ece0, stripe: 0xb3121c, cap: 0x15100b },
  aperitivo: { body: 0x9e1b1b, label: 0xf4efe2, stripe: 0x1d1d1d, cap: 0xc9a43a },
  whisky: { body: 0x8a4b12, label: 0x161616, stripe: 0xc9a43a, cap: 0x161616 },
  gin: { body: 0xc9e0d0, label: 0xf4f1ea, stripe: 0x1f6d4a, cap: 0x1f6d4a },
  vodka: { body: 0xe3ecef, label: 0xf4f4f4, stripe: 0x1d3f8f, cap: 0xc9c9c9 },
  // frascos (body = contenido)
  aceitunas: { body: 0x56602a, label: 0xf3ead2, stripe: 0x2d5a1d, cap: 0xc9a43a },
  morrones: { body: 0xa3221a, label: 0xf3ead2, stripe: 0xa3221a, cap: 0x8a1c14 },
  dulceLeche: { body: 0x6e3f17, label: 0xf3ead2, stripe: 0x3a6fb0, cap: 0x3a6fb0 },
  miel: { body: 0xc98a12, label: 0xf3ead2, stripe: 0x6b4a12, cap: 0xc9a43a },
  pickles: { body: 0x7d8a3a, label: 0xf6f1e4, stripe: 0x2f5d1e, cap: 0xf4f4f4 },
  // damajuanas (label = canasto plástico)
  damaVerde: { body: 0x2c5a2a, label: 0xc0392b, stripe: 0, cap: 0x1d1d1d },
  damaAmbar: { body: 0x4a2a08, label: 0x2e7d32, stripe: 0, cap: 0x1d1d1d },
};
// Mezclas de sabores con peso (para góndolas / heladeras)
const SETS = {
  soda: [['cola', 5], ['colaZero', 2], ['lima', 2.5], ['naranja', 2], ['pomelo', 1.5], ['tonica', 1], ['manzana', 1]],
  water: [['agua', 3], ['aguaGas', 1.4]],
  flavored: [['sabPomelo', 1], ['sabDurazno', 1], ['sabLimon', 1], ['sabPera', 1]],
  beer: [['rubia', 3], ['roja', 1], ['negra', 1], ['ipa', 1], ['azul', 2], ['verde', 1]],
  cans: [['lataOro', 3], ['lataRoja', 1.5], ['lataAzul', 2], ['lataVerde', 1], ['lataNegra', 1], ['lataBlanca', 1], ['lataPlata', 1]],
  wine: [['vinoTinto', 4], ['vinoNegro', 2], ['vinoAmbar', 1.5], ['vinoBlanco', 1.2], ['vinoRosado', 0.8], ['vinoKraft', 1]],
  liquor: [['fernet', 4], ['aperitivo', 1.5], ['whisky', 1], ['gin', 1], ['vodka', 1]],
  jars: [['aceitunas', 1], ['morrones', 1], ['dulceLeche', 1.5], ['miel', 1], ['pickles', 1]],
  demi: [['damaVerde', 1], ['damaAmbar', 1]],
};
// Tipos de envase: r = radio, h = alto (m)
const KINDS = {
  pet225: { fam: 'pet', r: 0.0525, h: 0.335 },
  pet15: { fam: 'pet', r: 0.045, h: 0.31 },
  pet500: { fam: 'pet', r: 0.0325, h: 0.22 },
  beer1L: { fam: 'beer', r: 0.042, h: 0.3 },
  beer330: { fam: 'beer', r: 0.031, h: 0.23 },
  beerCrate: { fam: 'beerLo', r: 0.042, h: 0.3 },     // litro retornable simplificado (dentro de cajones)
  can473: { fam: 'can', r: 0.033, h: 0.157 },
  can354: { fam: 'can', r: 0.033, h: 0.122 },
  wine: { fam: 'wine', r: 0.0375, h: 0.3 },
  liquor: { fam: 'liquor', r: 0.042, h: 0.29 },
  jar: { fam: 'jar', r: 0.04, h: 0.125 },
  demi: { fam: 'demi', r: 0.105, h: 0.37 },
};
// Paleta viva para golosinas / snacks
const CANDY = [0xe53935, 0xfdd835, 0x1e88e5, 0x43a047, 0xfb8c00, 0x8e24aa, 0x00acc1, 0xd81b60, 0x6d4c41, 0xf5f5f5, 0x212121, 0xffb300, 0x3949ab, 0x7cb342];

// ---------------------------------------------------------------- texturas de envases (grises, se tiñen por instancia)
function labelTex() {
  return canvasTex('envase:etiqueta', 256, 128, (ctx, W, H) => {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#cfcfcf'; ctx.fillRect(0, 5, W, 3); ctx.fillRect(0, H - 8, W, 3);
    // "onda" del frente, centrada en u = 0 (el frente de la botella): se dibuja en ambos bordes
    for (const cx of [0, W]) {
      ctx.fillStyle = '#e9e9e9';
      ctx.beginPath(); ctx.ellipse(cx, H * 0.48, W * 0.15, H * 0.3, -0.2, 0, TAU); ctx.fill();
      ctx.fillStyle = '#bdbdbd';
      ctx.beginPath();
      ctx.moveTo(cx - W * 0.24, H * 0.74);
      ctx.bezierCurveTo(cx - W * 0.08, H * 0.5, cx + W * 0.08, H * 0.98, cx + W * 0.24, H * 0.6);
      ctx.lineTo(cx + W * 0.24, H * 0.7);
      ctx.bezierCurveTo(cx + W * 0.08, H * 1.06, cx - W * 0.08, H * 0.6, cx - W * 0.24, H * 0.84);
      ctx.closePath(); ctx.fill();
    }
    // información nutricional + código de barras (atrás)
    ctx.fillStyle = '#9e9e9e';
    for (let i = 0; i < 7; i++) ctx.fillRect(W * 0.36, H * (0.25 + i * 0.075), W * (0.1 + (i % 3) * 0.02), 3);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(W * 0.56, H * 0.3, W * 0.1, H * 0.42);
    ctx.fillStyle = '#2b2b2b';
    for (let x = 0; x < W * 0.085; x += 2 + ((x * 7) % 3)) ctx.fillRect(W * 0.565 + x, H * 0.34, 1 + ((x * 3) % 2), H * 0.3);
  });
}
function paperLabelTex() {   // etiqueta de vino (papel)
  return canvasTex('envase:papel', 256, 128, (ctx, W, H) => {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    for (const cx of [0, W]) {
      ctx.strokeStyle = '#8a8a8a'; ctx.lineWidth = 2;
      ctx.strokeRect(cx - W * 0.17, H * 0.1, W * 0.34, H * 0.8);
      ctx.fillStyle = '#6e6e6e';
      ctx.beginPath(); ctx.arc(cx, H * 0.36, H * 0.12, 0, TAU); ctx.fill();
      ctx.fillStyle = '#505050'; ctx.fillRect(cx - W * 0.11, H * 0.58, W * 0.22, 6);
      ctx.fillStyle = '#9a9a9a'; ctx.fillRect(cx - W * 0.08, H * 0.7, W * 0.16, 3); ctx.fillRect(cx - W * 0.06, H * 0.77, W * 0.12, 3);
    }
    ctx.fillStyle = '#b3b3b3';
    for (let i = 0; i < 6; i++) ctx.fillRect(W * 0.4, H * (0.3 + i * 0.08), W * 0.18, 2);
    grain(ctx, W, H, 14, 7);
  });
}
function canTex() {
  return canvasTex('envase:lata', 256, 128, (ctx, W, H) => {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#d6d6d6';
    ctx.beginPath(); ctx.moveTo(W * 0.2, 0); ctx.lineTo(W * 0.55, 0); ctx.lineTo(W * 0.38, H); ctx.lineTo(W * 0.03, H); ctx.closePath(); ctx.fill();
    for (const cx of [0, W]) {
      ctx.fillStyle = '#f2f2f2'; ctx.beginPath(); ctx.arc(cx, H * 0.5, H * 0.24, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#9b9b9b'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(cx, H * 0.5, H * 0.24, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#8c8c8c'; ctx.fillRect(cx - W * 0.07, H * 0.47, W * 0.14, H * 0.06);
    }
    ctx.fillStyle = '#b0b0b0'; ctx.fillRect(0, 0, W, H * 0.06); ctx.fillRect(0, H * 0.94, W, H * 0.06);
    ctx.fillStyle = '#9e9e9e';
    for (let i = 0; i < 5; i++) ctx.fillRect(W * 0.62, H * (0.3 + i * 0.09), W * 0.12, 3);
  });
}
function printTex() {   // impresión genérica de cajas / paquetes
  return canvasTex('envase:caja', 256, 256, (ctx, W, H) => {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#d2d2d2'; ctx.fillRect(0, 0, W, H * 0.2);
    ctx.fillStyle = '#e6e6e6'; ctx.fillRect(0, H * 0.84, W, H * 0.16);
    const g = ctx.createRadialGradient(W * 0.5, H * 0.55, 4, W * 0.5, H * 0.55, W * 0.32);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#b9b9b9');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(W * 0.5, H * 0.55, W * 0.3, H * 0.22, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#8f8f8f'; ctx.fillRect(W * 0.12, H * 0.07, W * 0.76, H * 0.07);
    ctx.fillStyle = '#a8a8a8'; ctx.fillRect(W * 0.2, H * 0.88, W * 0.6, H * 0.04);
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(W * 0.83, H * 0.3, W * 0.08, 0, TAU); ctx.fill();
  });
}
function bagTex() {     // bolsa metalizada de snacks
  return canvasTex('envase:bolsa', 256, 256, (ctx, W, H) => {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#c4c4c4';
    for (let x = 0; x < W; x += 6) { ctx.fillRect(x, 0, 3, H * 0.07); ctx.fillRect(x, H * 0.93, 3, H * 0.07); }
    ctx.fillStyle = '#e8e8e8'; ctx.fillRect(0, H * 0.14, W, H * 0.16);
    ctx.fillStyle = '#9a9a9a'; ctx.fillRect(W * 0.14, H * 0.18, W * 0.72, H * 0.08);
    const g = ctx.createRadialGradient(W * 0.5, H * 0.62, 6, W * 0.5, H * 0.62, W * 0.34);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.7, '#e2e2e2'); g.addColorStop(1, '#b5b5b5');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(W * 0.5, H * 0.62, W * 0.34, H * 0.22, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#d9d9d9';
    for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.ellipse(W * (0.3 + (i % 3) * 0.2), H * (0.55 + Math.floor(i / 3) * 0.07), W * 0.06, H * 0.03, i, 0, TAU); ctx.fill(); }
  });
}
function basketTex() {  // canasto plástico tejido de damajuana
  return canvasTex('envase:canasto', 128, 64, (ctx, W, H) => {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#7a7a7a'; ctx.lineWidth = 2;
    for (let x = -H; x < W + H; x += 8) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + H, H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + H, 0); ctx.lineTo(x, H); ctx.stroke();
    }
  });
}

// ---------------------------------------------------------------- materiales de producto (color blanco: se tiñen por instancia)
function prodMat(name) {
  return cached(_mat, 'prod:' + name, () => {
    let p;
    switch (name) {
      case 'pet': p = { color: 0xffffff, roughness: 0.1, metalness: 0 }; break;
      case 'petNeck': p = { color: 0xc4d1d6, roughness: 0.06, metalness: 0 }; break;
      case 'glass': p = { color: 0xffffff, roughness: 0.07, metalness: 0.12 }; break;
      case 'label': p = { color: 0xffffff, map: labelTex(), roughness: 0.4 }; break;
      case 'paper': p = { color: 0xffffff, map: paperLabelTex(), roughness: 0.78 }; break;
      case 'stripe': p = { color: 0xffffff, roughness: 0.4 }; break;
      case 'cap': p = { color: 0xffffff, roughness: 0.5 }; break;
      case 'crown': p = { color: 0xffffff, roughness: 0.3, metalness: 0.75 }; break;
      case 'foil': p = { color: 0xffffff, roughness: 0.32, metalness: 0.7 }; break;
      case 'can': p = { color: 0xffffff, map: canTex(), roughness: 0.28, metalness: 0.55 }; break;
      case 'alu': p = { color: 0xc8ccd0, roughness: 0.25, metalness: 1 }; break;
      case 'jarGlass': p = { color: 0xffffff, roughness: 0.08, metalness: 0.05 }; break;
      case 'basket': p = { color: 0xffffff, map: basketTex(), roughness: 0.6 }; break;
      case 'print': p = { color: 0xffffff, map: printTex(), roughness: 0.55 }; break;
      case 'bag': p = { color: 0xffffff, map: bagTex(), roughness: 0.28, metalness: 0.3 }; break;
      case 'wrap': p = { color: 0xffffff, roughness: 0.22, metalness: 0.15 }; break;   // envoltorios brillantes
      case 'kraft': p = { color: 0xb48c5c, roughness: 0.9 }; break;
      default: p = { color: 0xffffff, roughness: 0.5 };
    }
    const m = new THREE.MeshStandardMaterial(p);
    m.name = 'prod:' + name;
    return m;
  });
}

// ---------------------------------------------------------------- geometrías por tipo de envase (compartidas)
function kindParts(kind) {
  return cached(_geo, 'kind:' + kind, () => {
    const K = KINDS[kind];
    if (!K) throw new Error('[props_store] envase desconocido: ' + kind);
    const { r, h } = K;
    const P = (geo, mat, key) => ({ geo, mat: prodMat(mat), key });
    switch (K.fam) {
      case 'pet': {   // PET con base petaloide, hombro, cuello transparente y tapa 28 mm
        const nr = 0.0145, top = h - 0.024, fillY = top - 0.026;
        const s0 = h * 0.6, s1 = lerp(s0, fillY, 0.45), s2 = lerp(s0, fillY, 0.8);
        const body = lathe([[r * 0.62, 0], [r, r * 0.42], [r, s0], [r * 0.88, s1], [r * 0.58, s2], [nr + 0.004, fillY]], 8);   // sin fondo (no se ve)
        const neck = lathe([[nr + 0.004, fillY], [nr, fillY + 0.014], [nr + 0.0035, top - 0.006], [nr + 0.0008, top]], 8);
        const cap = lathe([[nr + 0.0012, top - 0.001], [nr + 0.0012, h], [0, h]], 8);
        return [P(body, 'pet', 'body'), P(neck, 'petNeck', null),
          P(openCyl(r + 0.0008, h * 0.27, h * 0.435), 'label', 'label'),
          P(openCyl(r + 0.0014, h * 0.028, h * 0.44), 'stripe', 'stripe'), P(cap, 'cap', 'cap')];
      }
      case 'beer': {  // vidrio retornable: hombro largo y cuello
        const nr = 0.0135, sh = h * 0.56, n0 = h * 0.74;
        const body = lathe([[r * 0.7, 0], [r, r * 0.3], [r, sh], [r * 0.9, lerp(sh, n0, 0.3)], [r * 0.55, lerp(sh, n0, 0.75)],
          [nr + 0.002, n0], [nr, h - 0.02], [nr + 0.002, h - 0.014], [nr + 0.002, h - 0.007], [nr - 0.001, h - 0.005]], 8);
        const crown = lathe([[nr + 0.0026, h - 0.009], [nr + 0.0026, h], [0, h]], 8);
        return [P(body, 'glass', 'body'), P(openCyl(r + 0.0008, h * 0.28, h * 0.33), 'label', 'label'),
          P(openCyl(nr + 0.0034, h * 0.1, n0 + h * 0.07), 'stripe', 'stripe'), P(crown, 'crown', 'cap')];
      }
      case 'beerLo': { // versión liviana (menos perfil, sin etiqueta de cuello)
        const nr = 0.0135, sh = h * 0.56, n0 = h * 0.74;
        const body = lathe([[r * 0.7, 0], [r, r * 0.3], [r, sh], [r * 0.55, lerp(sh, n0, 0.7)], [nr + 0.002, n0], [nr, h - 0.012], [nr + 0.002, h - 0.007]], 8);
        const crown = lathe([[nr + 0.0026, h - 0.009], [nr + 0.0026, h], [0, h]], 8);
        return [P(body, 'glass', 'body'), P(openCyl(r + 0.0008, h * 0.28, h * 0.33), 'label', 'label'), P(crown, 'crown', 'cap')];
      }
      case 'can': {   // lata: cuerpo impreso + bordes de aluminio
        const side = openCyl(r, h - 0.02, 0.008 + (h - 0.02) / 2);
        const lids = mergeGeometries([
          lathe([[r * 0.75, 0], [r, 0.008]], 8),
          lathe([[r, h - 0.012], [r * 0.83, h - 0.002], [r * 0.82, h], [r * 0.74, h - 0.003], [0, h - 0.003]], 8),
        ]);
        return [P(side, 'can', 'label'), P(lids, 'alu', null)];
      }
      case 'wine': {  // bordelesa con picada en la base y cápsula
        const nr = 0.0145;
        const body = lathe([[r * 0.82, 0.002], [r, 0.01], [r, h * 0.64], [r * 0.9, h * 0.7], [r * 0.58, h * 0.76], [nr, h * 0.83], [nr, h - 0.004], [nr - 0.003, h]], 8);
        const foil = lathe([[nr + 0.0008, h * 0.85], [nr + 0.0008, h + 0.001], [0, h + 0.001]], 8);
        return [P(body, 'glass', 'body'), P(openCyl(r + 0.0008, h * 0.3, h * 0.36), 'paper', 'label'),
          P(openCyl(r + 0.0013, h * 0.02, h * 0.53), 'stripe', 'stripe'), P(foil, 'foil', 'cap')];
      }
      case 'liquor': { // hombro marcado tipo fernet / aperitivo
        const nr = 0.0155;
        const body = lathe([[r * 0.85, 0], [r, 0.012], [r, h * 0.65], [r * 0.95, h * 0.7], [r * 0.6, h * 0.755], [nr + 0.001, h * 0.8], [nr, h * 0.93], [nr + 0.002, h * 0.935]], 8);
        const cap = lathe([[nr + 0.0025, h * 0.925], [nr + 0.0025, h], [0, h]], 8);
        return [P(body, 'glass', 'body'), P(openCyl(r + 0.0008, h * 0.4, h * 0.4), 'label', 'label'),
          P(openCyl(r + 0.0014, h * 0.075, h * 0.4), 'stripe', 'stripe'), P(cap, 'foil', 'cap')];
      }
      case 'jar': {
        const body = lathe([[r * 0.9, 0], [r, 0.008], [r, h * 0.78], [r * 0.86, h * 0.86], [r * 0.85, h * 0.9]], 10);
        const lid = lathe([[r * 0.88, h * 0.885], [r * 0.88, h - 0.002], [r * 0.86, h], [0, h]], 10);
        return [P(body, 'jarGlass', 'body'), P(openCyl(r + 0.0008, h * 0.42, h * 0.4, 10), 'paper', 'label'), P(lid, 'foil', 'cap')];
      }
      case 'demi': {  // damajuana con canasto
        const nr = 0.017;
        const body = lathe([[r * 0.8, 0], [r, h * 0.22], [r * 0.97, h * 0.45], [r * 0.75, h * 0.62], [r * 0.4, h * 0.74], [nr + 0.003, h * 0.8], [nr, h * 0.95], [nr + 0.003, h * 0.96]], 10);
        const cap = lathe([[nr + 0.003, h * 0.945], [nr + 0.003, h], [0, h]], 10);
        return [P(body, 'glass', 'body'), P(openCyl(r + 0.004, h * 0.36, h * 0.18, 10), 'basket', 'label'), P(cap, 'cap', 'cap')];
      }
      default: throw new Error('[props_store] familia desconocida: ' + K.fam);
    }
  });
}

/** Agrega un envase completo (todas sus partes) al Instancer. */
function placeProduct(I, kind, flavor, x, y, z, ry = 0, s = 1) {
  const f = FLAVORS[flavor] || FLAVORS.cola;
  const m = trs(x, y, z, ry, s);
  for (const p of kindParts(kind)) I.add(p.geo, p.mat, m, p.key ? f[p.key] : null);
}
/** Caja instanciada (caja unitaria escalada, apoyada en y). */
function placeBox(I, geo, mat, x, y, z, sx, sy, sz, ry = 0, color = null, rx = 0) {
  I.add(geo, mat, trs(x, y + sy / 2, z, ry, sx, sy, sz, rx), color);
}

/**
 * Llena un estante con envases en columnas por sabor (planograma).
 * Frente del estante en +Z local: zF = borde frontal útil; depth = fondo útil.
 */
function fillRow(I, rand, kind, set, x0, x1, y, zF, depth, { rows = 2, gap = 0.004, run = [1, 3], missFront = 0.04, missBack = 0.12, stack = 1, rot = 0.3 } = {}) {
  const K = KINDS[kind];
  const flavors = SETS[set] || SETS.soda;
  const p = K.r * 2 + gap;
  const nC = Math.floor((x1 - x0) / p);
  const nR = Math.max(1, Math.min(rows, Math.floor(depth / p)));
  if (nC <= 0) return 0;
  const xs = (x0 + x1) / 2 - ((nC - 1) * p) / 2;
  let flav = null, left = 0, n = 0;
  for (let c = 0; c < nC; c++) {
    if (left <= 0) { flav = rand.wpick(flavors); left = rand.int(run[0], run[1]); }
    left--;
    for (let r = 0; r < nR; r++) {
      if (rand() < (r === 0 ? missFront : missBack)) continue;
      const x = xs + c * p + rand.range(-0.3, 0.3) * gap;
      const z = zF - K.r - gap / 2 - r * p + rand.range(-0.002, 0.002);
      for (let s = 0; s < stack; s++) { placeProduct(I, kind, flav, x, y + s * K.h, z, rand.range(-rot, rot)); n++; }
    }
  }
  return n;
}

/** Six-packs de latas (3 × 2) sobre bandeja de cartón, de frente; detrás, cajas cerradas. */
function fillSixPacks(I, rand, x0, x1, y, zF, depth, set = 'cans') {
  const K = KINDS.can473, p = K.r * 2 + 0.001, pw = p * 3 + 0.006, pd = p * 2;
  const n = Math.floor((x1 - x0) / pw);
  const xs = (x0 + x1) / 2 - ((n - 1) * pw) / 2;
  const kraft = prodMat('kraft'), box = unitBox();
  let flav = null, left = 0;
  for (let i = 0; i < n; i++) {
    if (left <= 0) { flav = rand.wpick(SETS[set]); left = rand.int(1, 3); }
    left--;
    if (rand() < 0.05) continue;
    const cx = xs + i * pw + rand.range(-0.003, 0.003), cz = zF - pd / 2 - 0.003;
    placeBox(I, box, kraft, cx, y, cz, pw - 0.004, 0.008, pd);
    for (let a = 0; a < 3; a++) for (let b = 0; b < 2; b++) placeProduct(I, 'can473', flav, cx + (a - 1) * p, y + 0.008, cz + (b - 0.5) * p, rand.range(-0.4, 0.4));
    // stock en caja cerrada detrás del pack
    const back = depth - pd - 0.02;
    if (back > 0.12) placeBox(I, box, prodMat('print'), cx, y, zF - pd - 0.01 - back / 2, pw - 0.006, K.h + 0.012, back - 0.01, 0, FLAVORS[flav].label);
  }
}
/** Cajas de snacks/galletitas de frente (mismo tamaño por frente, varias de fondo). */
function fillBoxes(I, rand, x0, x1, y, zF, depth, maxH, { rows = 4, wMin = 0.12, wMax = 0.22, dMin = 0.05, dMax = 0.08, hMin = 0.16 } = {}) {
  const box = unitBox(), mat = prodMat('print');
  let x = x0 + 0.005;
  while (x < x1 - wMin) {
    const w = Math.min(rand.range(wMin, wMax), x1 - x - 0.005);
    if (w < wMin * 0.7) break;
    const h = rand.range(hMin, Math.max(hMin, maxH)), d = rand.range(dMin, dMax);
    const col = rand.pick(CANDY);
    const nR = Math.max(1, Math.min(rows, Math.floor(depth / (d + 0.004))));
    for (let r = 0; r < nR; r++) {
      if (r > 0 && rand() < 0.15) continue;
      placeBox(I, box, mat, x + w / 2, y, zF - d / 2 - r * (d + 0.004), w - 0.004, h, d, rand.range(-0.03, 0.03), col);
    }
    x += w + 0.006;
  }
}
/** Bolsas tipo almohadilla paradas, levemente inclinadas hacia atrás. */
function fillBags(I, rand, x0, x1, y, zF, depth, bw = 0.17, bh = 0.25, bd = 0.07, rows = 2) {
  const geo = pillowGeo(), mat = prodMat('bag');
  const n = Math.floor((x1 - x0) / (bw + 0.008));
  const xs = (x0 + x1) / 2 - ((n - 1) * (bw + 0.008)) / 2;
  const nR = Math.max(1, Math.min(rows, Math.floor(depth / (bd * 0.9))));
  let col = 0, left = 0;
  for (let i = 0; i < n; i++) {
    if (left <= 0) { col = rand.pick(CANDY); left = rand.int(1, 2); }
    left--;
    for (let r = 0; r < nR; r++) {
      if (rand() < (r === 0 ? 0.05 : 0.15)) continue;
      const tilt = -0.12 - rand() * 0.08;
      I.add(geo, mat, trs(xs + i * (bw + 0.008), y + bh / 2 - 0.004, zF - bd * 0.6 - r * bd * 0.85, rand.range(-0.05, 0.05), bw, bh, bd, tilt), col);
    }
  }
}

// =====================================================================
// 1. HELADERA EXHIBIDORA VERTICAL
// =====================================================================
const FRIDGE_PLANS = {   // niveles de abajo hacia arriba: [envase, sabores, apilado] (entran en h = 2,0)
  soda: [['pet225', 'soda'], ['pet225', 'soda'], ['pet15', 'soda'], ['pet500', 'soda'], ['can473', 'soda']],
  beer: [['beer1L', 'beer'], ['beer1L', 'beer'], ['can473', 'cans', 2], ['beer330', 'beer'], ['can473', 'cans']],
  water: [['pet225', 'water'], ['pet15', 'water'], ['pet500', 'flavored'], ['pet500', 'flavored'], ['pet500', 'water']],
  mixed: [['pet225', 'soda'], ['beer1L', 'beer'], ['pet15', 'soda'], ['can473', 'cans'], ['pet500', 'water']],
};
const DOWNGRADE = { pet225: 'pet15', pet15: 'pet500', pet500: 'can473', beer1L: 'beer330', beer330: 'can473', can473: 'can354' };
const levelNeed = (l) => KINDS[l.kind].h * l.stack + 0.035;   // producto + aire + estante
/** Ajusta el plan a la altura útil: achica primero los niveles de arriba (o los quita). */
function planLevels(plan, availH) {
  const L = plan.map(([kind, set, stack = 1]) => ({ kind, set, stack }));
  let guard = 80;
  while (L.length && L.reduce((s, l) => s + levelNeed(l), 0) > availH && guard-- > 0) {
    let i = L.length - 1;
    while (i >= 0 && L[i].stack <= 1 && !DOWNGRADE[L[i].kind]) i--;
    if (i < 0) { L.pop(); continue; }
    if (L[i].stack > 1) L[i].stack--;
    else L[i].kind = DOWNGRADE[L[i].kind];
  }
  return L;
}
function fridgeLinerMat(lit) {
  return stdMat('heladera:interior:' + (lit ? 'on' : 'off'), {
    color: 0xf2f5f8, roughness: 0.5, metalness: 0, emissive: 0xe8f1ff, emissiveIntensity: lit ? 0.32 : 0,
  });
}
function fridgeSignMat(text, color, lit, wpx, hpx) {
  const key = `heladera:cartel:${text}:${css(color)}:${lit ? 1 : 0}:${wpx}x${hpx}`;
  return cached(_mat, key, () => {
    const tex = canvasTex(key, wpx, hpx, (ctx, W, H) => {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, shade(color, 1.22)); g.addColorStop(0.5, css(color)); g.addColorStop(1, shade(color, 0.72));
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(0, 0, W, H * 0.14);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillRect(W * 0.05, H * 0.1, W * 0.9, Math.max(2, H * 0.025));
      ctx.fillRect(W * 0.05, H * 0.875, W * 0.9, Math.max(2, H * 0.025));
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      fitText(ctx, text, '900', F_BLACK, W * 0.84, H * 0.56);
      ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = H * 0.06; ctx.shadowOffsetY = H * 0.025;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, W / 2, H * 0.53);
    });
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: lit ? 1.15 : 0.06, roughness: 0.35 });
    m.name = key;
    return m;
  });
}

/**
 * Heladera exhibidora vertical (1 o 2 puertas de vidrio) llena de bebidas.
 * userData.glow = { w, h, center, normal } → cara frontal iluminada (para una RectAreaLight).
 */
export function makeFridge(M, { doors = 1, w = doors === 2 ? 1.25 : 0.68, h = 2.0, d = 0.72, sign = 'BEBIDAS', signColor = '#c8102e', fill = 'soda', lit = true, seed = 1 } = {}) {
  M = safeM(M);
  doors = doors >= 2 ? 2 : 1;
  const rand = rnd(seed);
  const group = new THREE.Group();
  group.name = 'heladera';
  const B = new Batcher(), FX = new Batcher({ cast: false, receive: false });
  const I = new Instancer('heladera');
  const cab = M.blackPaint, trim = M.plasticBlack, alu = M.aluminumGrey;
  const liner = fridgeLinerMat(lit), wire = M.plasticWhite;
  const baseH = 0.15, headH = 0.22, wallT = 0.045, doorT = 0.05;
  const x0 = -w / 2, x1 = w / 2, zb = -d / 2, zf = d / 2;
  const ix0 = x0 + wallT, ix1 = x1 - wallT;
  const iy0 = baseH + 0.02, iy1 = h - headH - 0.012;
  const iz0 = zb + 0.075, iz1 = zf - doorT - 0.006;

  // --- gabinete
  B.box(cab, x0, 0.02, zb, ix0, h, zf);
  B.box(cab, ix1, 0.02, zb, x1, h, zf);
  B.box(cab, ix0, 0.02, zb, ix1, h, zb + 0.03);                            // espalda
  B.box(cab, ix0, h - 0.03, zb + 0.03, ix1, h, zf);                        // techo
  B.box(cab, ix0, h - headH, zb + 0.03, ix1, h - headH + 0.025, zf);       // travesaño bajo el cartel
  FX.add(panelZ(0.05, 0.016, ix1 - 0.06, h - headH + 0.0125, zf + 0.001), thermoMat(lit ? '4°C' : '--'));   // termómetro
  B.box(cab, ix0, h - headH + 0.025, zb + 0.03, ix1, h - 0.03, zf - 0.03); // caja del cartel
  for (const sx of [-1, 1]) {   // marco del cartel
    B.box(trim, sx < 0 ? ix0 : ix1 - 0.012, h - headH + 0.025, zf - 0.03, sx < 0 ? ix0 + 0.012 : ix1, h - 0.03, zf);
  }
  B.box(trim, ix0, h - 0.042, zf - 0.03, ix1, h - 0.03, zf);
  // zócalo con rejilla de ventilación y patas
  B.box(cab, ix0, 0.02, zb + 0.03, ix1, baseH, zf - 0.035);
  B.box(cab, ix0, baseH - 0.014, zb + 0.03, ix1, baseH, zf);
  for (let i = 0; i < 5; i++) {
    const y = 0.036 + i * 0.022;
    B.box(trim, ix0 + 0.02, y, zf - 0.035, ix1 - 0.02, y + 0.011, zf - 0.016);
  }
  for (const [px, pz] of [[x0 + 0.05, zb + 0.06], [x1 - 0.05, zb + 0.06], [x0 + 0.05, zf - 0.08], [x1 - 0.05, zf - 0.08]]) B.add(cylY(0.022, 0.018, 0.02, px, 0, pz, 8), trim);

  // --- interior blanco
  B.box(liner, ix0, baseH, zb + 0.03, ix1, iy0, iz1);              // piso
  B.box(liner, ix0, iy0, zb + 0.03, ix1, iy1, iz0);                // fondo (tapa del evaporador)
  B.box(liner, ix0, iy1, zb + 0.03, ix1, iy1 + 0.012, iz1);        // cielo
  B.box(liner, ix0, iy0, iz0, ix0 + 0.006, iy1, iz1);              // laterales
  B.box(liner, ix1 - 0.006, iy0, iz0, ix1, iy1, iz1);
  for (let i = 0; i < 4; i++) {                                     // rejilla del ventilador
    const y = iy1 - 0.05 - i * 0.018;
    B.box(cab, ix0 + 0.12, y, iz0, ix1 - 0.12, y + 0.007, iz0 + 0.002);
  }
  for (const px of [ix0 + 0.006, ix1 - 0.018]) {                    // cremalleras de los estantes
    B.box(liner, px, iy0, iz0, px + 0.012, iy1, iz0 + 0.012);
    B.box(liner, px, iy0, iz1 - 0.05, px + 0.012, iy1, iz1 - 0.038);
  }
  // iluminación interior: plafón superior + tiras LED verticales
  const lightM = lit ? M.fridgeLight : M.plasticWhite, ledM = lit ? M.ledCool : M.plasticWhite;
  FX.box(lightM, ix0 + 0.012, iy1 - 0.016, iz1 - 0.07, ix1 - 0.012, iy1, iz1 - 0.03);
  FX.box(ledM, ix0 + 0.006, iy0 + 0.03, iz1 - 0.03, ix0 + 0.016, iy1 - 0.03, iz1 - 0.018);
  FX.box(ledM, ix1 - 0.016, iy0 + 0.03, iz1 - 0.03, ix1 - 0.006, iy1 - 0.03, iz1 - 0.018);
  if (doors === 2) {
    B.box(cab, -0.022, iy0 - 0.02, iz1 - 0.012, 0.022, iy1 + 0.012, zf - doorT + 0.002);   // parante central
    FX.box(ledM, -0.005, iy0 + 0.03, iz1 - 0.026, 0.005, iy1 - 0.03, iz1 - 0.013);
  }

  // --- puertas de vidrio con marco, manija y bisagras
  const dy0 = baseH + 0.004, dy1 = h - headH - 0.004, dz0 = zf - doorT + 0.008;
  const spans = doors === 2 ? [[ix0 + 0.004, -0.003], [0.003, ix1 - 0.004]] : [[ix0 + 0.004, ix1 - 0.004]];
  spans.forEach(([a, b], i) => {
    const fw = 0.048, ft = 0.055, fb = 0.075;
    B.box(trim, a, dy0, dz0, a + fw, dy1, zf);
    B.box(trim, b - fw, dy0, dz0, b, dy1, zf);
    B.box(trim, a + fw, dy1 - ft, dz0, b - fw, dy1, zf);
    B.box(trim, a + fw, dy0, dz0, b - fw, dy0 + fb, zf);
    FX.add(quadZ(a + fw - 0.004, dy0 + fb - 0.004, b - fw + 0.004, dy1 - ft + 0.004, zf - 0.022), M.glass);
    const handleRight = doors === 1 || i === 0;
    const hx = handleRight ? b - fw / 2 : a + fw / 2, hingeX = handleRight ? a + 0.012 : b - 0.012;
    const hy0 = h * 0.3, hy1 = h * 0.76;
    B.box(alu, hx - 0.011, hy0, zf + 0.022, hx + 0.011, hy1, zf + 0.04);
    B.box(alu, hx - 0.008, hy0 + 0.03, zf, hx + 0.008, hy0 + 0.06, zf + 0.022);
    B.box(alu, hx - 0.008, hy1 - 0.06, zf, hx + 0.008, hy1 - 0.03, zf + 0.022);
    B.box(trim, hingeX - 0.014, dy1 - 0.03, zf - 0.006, hingeX + 0.014, dy1 + 0.004, zf + 0.012);
    B.box(trim, hingeX - 0.014, dy0 - 0.004, zf - 0.006, hingeX + 0.014, dy0 + 0.03, zf + 0.012);
  });

  // --- cartel superior retroiluminado
  const sw = ix1 - ix0 - 0.024, sh = headH - 0.067;
  const hpx = 128, wpx = clamp(Math.round((hpx * sw) / sh / 4) * 4, 128, 2048);
  FX.add(panelZ(sw, sh, 0, h - headH + 0.025 + sh / 2, zf - 0.008), fridgeSignMat(sign, signColor, lit, wpx, hpx));

  // --- estantes de alambre + productos
  const plan = planLevels(FRIDGE_PLANS[fill] || FRIDGE_PLANS.soda, iy1 - iy0 - 0.045);
  const used = plan.reduce((s, l) => s + levelNeed(l), 0);
  const extra = plan.length ? (iy1 - iy0 - 0.045 - used) / plan.length : 0;
  const sx0 = ix0 + 0.008, sx1 = ix1 - 0.008, szb = iz0 + 0.01, szf = iz1 - 0.014;
  let y = iy0 + 0.012;
  for (const l of plan) {
    B.box(wire, sx0, y - 0.012, szf - 0.006, sx1, y - 0.004, szf);         // riel frontal
    B.box(wire, sx0, y - 0.012, szb, sx1, y - 0.004, szb + 0.006);          // riel trasero
    B.box(wire, sx0, y - 0.01, (szb + szf) / 2 - 0.003, sx1, y - 0.004, (szb + szf) / 2 + 0.003);
    const nW = Math.floor((sx1 - sx0) / 0.03);
    for (let k = 0; k <= nW; k++) {
      const x = sx0 + 0.004 + (k * (sx1 - sx0 - 0.008)) / nW;
      B.box(wire, x - 0.0022, y - 0.0045, szb, x + 0.0022, y, szf);
    }
    B.box(wire, sx0, y - 0.034, szf, sx1, y - 0.004, szf + 0.004);          // portaprecios
    const K = KINDS[l.kind];
    const big = K.r > 0.04;
    fillRow(I, rand, l.kind, l.set, ix0 + 0.02, ix1 - 0.02, y, szf - 0.004, szf - szb - 0.02, {
      rows: 3, gap: 0.004, run: big ? [1, 2] : [2, 3], stack: l.stack, rot: K.fam === 'can' ? 1.2 : 0.35,
    });
    y += levelNeed(l) + extra;
  }

  group.add(B.build('heladera'), FX.build('heladera-luz'));
  I.build(group);
  group.userData = {
    type: 'fridge', doors, size: { w, h, d },
    glow: { w: ix1 - ix0, h: dy1 - dy0, center: new THREE.Vector3(0, (dy0 + dy1) / 2, zf + 0.002), normal: new THREE.Vector3(0, 0, 1) },
    interior: { center: new THREE.Vector3(0, (iy0 + iy1) / 2, (iz0 + iz1) / 2), size: new THREE.Vector3(ix1 - ix0, iy1 - iy0, iz1 - iz0) },
    lit,
  };
  return group;
}

// =====================================================================
// 2. GÓNDOLA METÁLICA (doble faz con cabeceras)
// =====================================================================
function priceStripMat() {   // tira portaprecios con etiquetas amarillas (1 textura = 1 m)
  return cached(_mat, 'gondola:precios', () => {
    const tex = canvasTex('gondola:precios', 1024, 40, (ctx, W, H) => {
      const r = rng(91);
      ctx.fillStyle = '#c9cdd1'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#e3e6e8'; ctx.fillRect(0, 2, W, 3);
      let x = 6;
      while (x < W - 90) {
        const oferta = r() < 0.16;
        const tw = 74;
        ctx.fillStyle = oferta ? '#e53935' : '#ffd21f';
        ctx.fillRect(x, 4, tw, H - 8);
        ctx.fillStyle = oferta ? '#ffffff' : '#111111';
        ctx.font = `700 ${oferta ? 15 : 19}px ${F_COND}`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const price = 300 + Math.floor(r() * 46) * 50;
        ctx.fillText(oferta ? 'OFERTA' : `$ ${price.toLocaleString('es-AR')}`, x + tw / 2, H / 2 + 1);
        ctx.fillStyle = oferta ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.35)';
        ctx.fillRect(x + 6, H - 10, tw - 12, 2);
        x += tw + 40 + Math.floor(r() * 110);
      }
    }, { repeat: true });
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 });
    m.name = 'gondola:precios';
    return m;
  });
}
/** Tira de precios (u en metros, v 0..1) mirando +Z. */
function stripGeo(x0, x1, y0, y1, z) {
  const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, z);
  const uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i), uv.getY(i));
  return g;
}
function ofertaMat() {
  return cached(_mat, 'gondola:oferta', () => {
    const tex = canvasTex('gondola:oferta', 512, 192, (ctx, W, H) => {
      ctx.fillStyle = '#ffd400'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#e3001b'; ctx.fillRect(0, 0, W, H * 0.12); ctx.fillRect(0, H * 0.88, W, H * 0.12);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      fitText(ctx, 'OFERTA', '900', F_BLACK, W * 0.86, H * 0.5);
      ctx.lineWidth = 8; ctx.strokeStyle = '#ffffff'; ctx.strokeText('OFERTA', W / 2, H * 0.47);
      ctx.fillStyle = '#e3001b'; ctx.fillText('OFERTA', W / 2, H * 0.47);
      ctx.font = `700 ${Math.round(H * 0.13)}px ${F_SANS}`; ctx.fillStyle = '#111111';
      ctx.fillText('LLEVANDO 2 O MÁS', W / 2, H * 0.76);
    });
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
    m.name = 'gondola:oferta';
    return m;
  });
}

const GONDOLA_PLANS = {
  // por cara: [base, estante1, estante2, estante3]
  mixed: [['fardo:agua', 'pet225:soda', 'six', 'boxes'], ['fardo:cola', 'pet15:soda', 'boxes', 'bags']],
  drinks: [['fardo:agua', 'pet225:soda', 'pet15:soda1', 'six'], ['fardo:cola', 'pet15:water1', 'pet500:flavored1', 'six']],
  snacks: [['boxes', 'boxes', 'bags', 'boxes'], ['boxes', 'bags', 'boxes', 'bags']],
};
/** Llena un tramo de estante según un código de plan. Frente en +Z local. */
function fillByCode(I, rand, code, x0, x1, y, zF, depth, maxH) {
  if (code.startsWith('fardo:')) fillFardos(I, rand, code.slice(6), x0, x1, y, zF, depth, maxH);
  else if (code === 'six') fillSixPacks(I, rand, x0, x1, y, zF, depth);
  else if (code === 'boxes') fillBoxes(I, rand, x0, x1, y, zF, depth, Math.min(maxH, 0.3));
  else if (code === 'bags') fillBags(I, rand, x0, x1, y, zF, depth, 0.17, Math.min(0.25, maxH - 0.01), 0.07, 2);
  else {
    const [kind, set0] = code.split(':');
    const one = set0.endsWith('1');
    const set = one ? set0.slice(0, -1) : set0;
    fillRow(I, rand, kind, set, x0, x1, y, zF, depth, { rows: one ? 1 : 2, run: [1, 3] });
  }
}
/** Fardos (6 × 2,25 L con film) de frente angosto, apilados si entra. */
function fillFardos(I, rand, product, x0, x1, y, zF, depth, maxH, longFront = false) {
  const F = FARDO, sx = longFront ? F.bw : F.bd, sz = longFront ? F.bd : F.bw;
  const n = Math.floor((x1 - x0) / (sx + 0.006));
  const xs = (x0 + x1) / 2 - ((n - 1) * (sx + 0.006)) / 2;
  const nY = Math.max(1, Math.floor((maxH + 0.005) / F.bh));
  const nZ = Math.max(1, Math.floor(depth / (sz + 0.005)));
  const geo = fardoGeo(), mat = fardoMat(product);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < nZ; k++) {
      for (let j = 0; j < nY; j++) {
        if (j > 0 && rand() < 0.25) break;
        I.add(geo, mat, trs(xs + i * (sx + 0.006) + rand.range(-0.004, 0.004), y + j * F.bh + F.bh / 2, zF - sz / 2 - k * (sz + 0.005),
          (longFront ? 0 : PI / 2) + rand.range(-0.02, 0.02), F.bw, F.bh, F.bd));
      }
    }
  }
}

/**
 * Góndola metálica negra de supermercado: espina con montantes, base con zócalo,
 * 3 estantes + base por cara, portaprecios amarillos y cabeceras con producto apilado.
 */
export function makeGondola(M, { length = 4.2, h = 1.6, d = 0.9, doubleSided = true, fill = 'mixed', seed = 2 } = {}) {
  M = safeM(M);
  const rand = rnd(seed);
  const group = new THREE.Group();
  group.name = 'gondola';
  const B = new Batcher(), I = new Instancer('gondola');
  const steel = M.steelBlack, price = priceStripMat();
  const hx = length / 2;
  const endD = length >= 2.0 ? 0.42 : 0;
  const rx0 = -hx + endD, rx1 = hx - endD;
  const nMod = Math.max(1, Math.round((rx1 - rx0) / 1.0)), modW = (rx1 - rx0) / nMod;
  const spineT = 0.03;
  const zs0 = doubleSided ? -spineT / 2 : -d / 2, zs1 = zs0 + spineT;
  const baseY = 0.125, shT = 0.02;
  const gap = Math.max(0.2, (h - baseY - 3 * shT - 0.27) / 3);
  const Y = [baseY, baseY + gap + shT, baseY + 2 * (gap + shT), baseY + 3 * (gap + shT)];
  const maxHs = [Y[1] - shT - Y[0] - 0.02, Y[2] - shT - Y[1] - 0.02, Y[3] - shT - Y[2] - 0.02, h - Y[3] - 0.03];

  // espina, montantes y coronamiento
  B.box(steel, rx0, 0.1, zs0, rx1, h - 0.02, zs1);
  for (let k = 0; k <= nMod; k++) {
    const x = rx0 + k * modW;
    B.box(steel, x - 0.016, 0, zs0 - (doubleSided ? 0.022 : 0), x + 0.016, h, zs1 + 0.022);
  }
  B.box(steel, rx0 - 0.016, h - 0.022, doubleSided ? zs0 - 0.02 : zs0, rx1 + 0.016, h, zs1 + 0.02);

  const plans = GONDOLA_PLANS[fill] || GONDOLA_PLANS.mixed;
  const sides = doubleSided ? [1, -1] : [1];
  sides.forEach((sgn, si) => {
    const F = sgn > 0 ? null : frameY(0, 0, 0, PI);
    const add = (geo, mat) => B.add(xf(geo, F), mat);
    const zIn = doubleSided ? spineT / 2 : zs1, zOut = d / 2;
    // base: zócalo + piso
    add(boxMinMax(rx0, 0, zOut - 0.022, rx1, baseY, zOut), steel);
    add(boxMinMax(rx0, baseY - shT, zIn, rx1, baseY, zOut - 0.022), steel);
    for (let k = 0; k <= nMod; k++) {
      const x = clamp(rx0 + k * modW, rx0 + 0.012, rx1 - 0.012);
      add(boxMinMax(x - 0.012, 0, zIn, x + 0.012, baseY - shT, zOut - 0.022), steel);
    }
    // estantes con labio portaprecios y ménsulas
    const z1 = zOut - 0.035;
    for (let k = 1; k <= 3; k++) {
      add(boxMinMax(rx0 + 0.004, Y[k] - shT, zIn + 0.004, rx1 - 0.004, Y[k], z1), steel);
      add(boxMinMax(rx0 + 0.004, Y[k] - 0.048, z1, rx1 - 0.004, Y[k] + 0.006, z1 + 0.012), steel);
      add(stripGeo(rx0 + 0.006, rx1 - 0.006, Y[k] - 0.043, Y[k] - 0.003, z1 + 0.0125), price);
      for (let j = 0; j <= nMod; j++) {
        const x = clamp(rx0 + j * modW, rx0 + 0.02, rx1 - 0.02);
        add(prism([[zIn, Y[k] - shT], [zIn, Y[k] - 0.16], [z1 - 0.08, Y[k] - shT]], 'x', x - 0.004, x + 0.004), steel);
      }
    }
    add(stripGeo(rx0 + 0.006, rx1 - 0.006, baseY - 0.07, baseY - 0.03, zOut + 0.0005), price);
    // productos
    I.frame = F;
    const plan = plans[si % plans.length];
    for (let k = 0; k < 4; k++) {
      const depth = (k === 0 ? zOut - 0.03 : z1) - zIn - 0.01;
      fillByCode(I, rand, plan[k], rx0 + 0.015, rx1 - 0.015, Y[k], (k === 0 ? zOut - 0.03 : z1 - 0.004), depth, maxHs[k]);
    }
    I.frame = null;
  });

  // cabeceras: estructura propia mirando hacia afuera (±X) con producto apilado y cartel OFERTA
  if (endD > 0) {
    [1, -1].forEach((e, ei) => {
      const F = frameY(e > 0 ? rx1 : rx0, 0, 0, e > 0 ? PI / 2 : -PI / 2);   // local: x = ancho (d), z = hacia afuera
      const add = (geo, mat) => B.add(xf(geo, F), mat);
      const W = d / 2, D = endD;
      add(boxMinMax(-W, 0.1, 0, W, h - 0.02, 0.02), steel);
      add(boxMinMax(-W, 0, 0, -W + 0.03, h, 0.05), steel);
      add(boxMinMax(W - 0.03, 0, 0, W, h, 0.05), steel);
      add(boxMinMax(-W, 0, D - 0.022, W, baseY, D), steel);
      add(boxMinMax(-W, baseY - shT, 0.02, W, baseY, D - 0.022), steel);
      const Ye1 = baseY + 2 * FARDO.bh + 0.06, Ye2 = Ye1 + Math.max(0.2, h - 0.29 - Ye1);
      for (const ye of [Ye1, Ye2]) {
        add(boxMinMax(-W + 0.03, ye - shT, 0.02, W - 0.03, ye, D - 0.03), steel);
        add(boxMinMax(-W + 0.03, ye - 0.048, D - 0.03, W - 0.03, ye + 0.006, D - 0.018), steel);
        add(stripGeo(-W + 0.032, W - 0.032, ye - 0.043, ye - 0.003, D - 0.0175), price);
      }
      add(stripGeo(-W + 0.01, W - 0.01, baseY - 0.07, baseY - 0.03, D + 0.0005), price);
      // cartel "OFERTA" sobre la cabecera
      add(boxMinMax(-0.006, h, 0.005, 0.006, h + 0.05, 0.017), steel);
      add(panelZ(Math.min(0.7, d * 0.8), 0.26, 0, h + 0.17, 0.018), ofertaMat());
      add(panelZ(Math.min(0.7, d * 0.8), 0.26, 0, h + 0.17, 0).rotateY(PI).translate(0, 0, 0.004), ofertaMat());   // dorso
      I.frame = F;
      fillFardos(I, rand, ei === 0 ? 'cola' : 'agua', -W + 0.03, W - 0.03, baseY, D - 0.03, D - 0.05, 2 * FARDO.bh + 0.01, true);
      if (ei === 0) {
        fillSixPacks(I, rand, -W + 0.04, W - 0.04, Ye1, D - 0.035, D - 0.06);
        fillBoxes(I, rand, -W + 0.04, W - 0.04, Ye2, D - 0.035, D - 0.06, h - Ye2 - 0.03);
      } else {
        fillRow(I, rand, 'pet15', 'soda', -W + 0.04, W - 0.04, Ye1, D - 0.035, D - 0.06, { rows: 3 });
        fillBags(I, rand, -W + 0.04, W - 0.04, Ye2, D - 0.035, D - 0.06, 0.17, Math.min(0.25, h - Ye2 - 0.04), 0.07, 3);
      }
      I.frame = null;
    });
  }

  group.add(B.build('gondola'));
  I.build(group);
  group.userData = { type: 'gondola', size: { w: length, h, d }, doubleSided };
  return group;
}

// =====================================================================
// 3. ESTANTES RÚSTICOS (tablas + ménsulas de hierro) con vinos y licores
// =====================================================================
function stampMat(text) {   // sello quemado sobre cajas de vino (transparente)
  return cached(_mat, 'sello:' + text, () => {
    const tex = canvasTex('sello:' + text, 256, 128, (ctx, W, H) => {
      ctx.clearRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(40,20,8,0.85)'; ctx.lineWidth = 5;
      rrect(ctx, 10, 10, W - 20, H - 20, 18); ctx.stroke();
      ctx.fillStyle = 'rgba(40,20,8,0.88)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      fitText(ctx, text, '700', '"Georgia", "Times New Roman", serif', W * 0.78, H * 0.42);
      ctx.fillText(text, W / 2, H * 0.47);
      ctx.fillRect(W * 0.3, H * 0.74, W * 0.4, 3);
    });
    const m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.9 });
    m.name = 'sello:' + text;
    return m;
  });
}

function chalkTagMat() {   // pizarritas de precio sobre el canto de las tablas (1 textura = 1 m)
  return cached(_mat, 'rustico:precios', () => {
    const tex = canvasTex('rustico:precios', 1024, 48, (ctx, W, H) => {
      const r = rng(77);
      ctx.clearRect(0, 0, W, H);
      let x = 20 + r() * 60;
      while (x < W - 90) {
        const tw = 70 + r() * 14;
        ctx.fillStyle = '#1d2420'; rrect(ctx, x, 1, tw, H - 2, 6); ctx.fill();
        ctx.strokeStyle = '#7a5a36'; ctx.lineWidth = 3; rrect(ctx, x + 1.5, 2.5, tw - 3, H - 5, 5); ctx.stroke();
        ctx.fillStyle = '#f2efe6'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `700 ${Math.round(H * 0.5)}px ${F_CHALK}`;
        const price = 2 + Math.floor(r() * 30);
        ctx.fillText(`$ ${price}.${r() < 0.5 ? '500' : '900'}`, x + tw / 2, H / 2 + 1, tw - 10);
        x += tw + 200 + r() * 260;
      }
    }, { repeat: true });
    const m = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, roughness: 0.9 });
    m.name = 'rustico:precios';
    return m;
  });
}

/**
 * Estantería rústica para amurar (la pared queda en -Z, NO se incluye):
 * tablas de M.woodRustic sobre ménsulas de hierro negro, con vinos, fernet y licores,
 * cajas de vino de madera, frascos y damajuanas.
 */
export function makeWallShelfRustic(M, { length = 4.6, h = 2.4, levels = 5, depth = 0.32, fill = 'mixed', seed = 3 } = {}) {
  M = safeM(M);
  const rand = rnd(seed);
  const group = new THREE.Group();
  group.name = 'estanteRustico';
  const B = new Batcher(), BF = new Batcher({ cast: false, receive: true }), I = new Instancer('estanteRustico');
  const wood = M.woodRustic, iron = M.steelBlack, crateM = M.woodSlats;
  const hx = length / 2, zW = -depth / 2, zF = depth / 2;
  levels = Math.max(1, Math.round(levels));
  const y0 = 0.3, yTop = h - 0.36;
  const step = levels > 1 ? (yTop - y0) / (levels - 1) : 0;
  const nBr = Math.max(2, Math.ceil(length / 0.9) + 1);
  const nSeg = Math.max(1, Math.ceil(length / 2.4));

  for (let L = 0; L < levels; L++) {
    const ys = y0 + L * step;                // cara superior de la tabla
    const tT = 0.036 + rand.range(0, 0.006);
    // tablas (largos de hasta 2,4 m) con vetas distintas
    for (let s = 0; s < nSeg; s++) {
      const a = -hx + (s * length) / nSeg + (s > 0 ? 0.003 : 0), b = -hx + ((s + 1) * length) / nSeg - (s < nSeg - 1 ? 0.003 : 0);
      const yj = rand.range(-0.002, 0.002);
      B.add(boxUV(a, ys - tT + yj, zW + 0.012, b, ys + yj, zF, rand.range(0, 5), rand.range(0, 5)), wood);
    }
    // ménsulas en L con tirante y bulones
    for (let k = 0; k < nBr; k++) {
      const bx = -hx + 0.14 + (k * (length - 0.28)) / (nBr - 1);
      B.box(iron, bx - 0.019, ys - tT - 0.2, zW, bx + 0.019, ys - tT, zW + 0.007);
      B.box(iron, bx - 0.019, ys - tT - 0.007, zW, bx + 0.019, ys - tT, zF - 0.04);
      B.add(boxBetween([bx, ys - tT - 0.185, zW + 0.006], [bx, ys - tT - 0.004, zF - 0.1], 0.012, 0.01), iron);
      for (const yy of [ys - tT - 0.05, ys - tT - 0.16]) B.add(cylZ(0.0065, 0.008, bx, yy, zW + 0.01, 6), iron);
    }
    BF.add(stripGeo(-hx + 0.05, hx - 0.05, ys - tT + 0.004, ys - 0.003, zF + 0.0012), chalkTagMat());   // precios de tiza
    // contenido del estante
    const pz = zF - 0.012, pd = depth - 0.03;
    const maxH = L === levels - 1 ? h - ys : step - tT - 0.02;
    let x = -hx + 0.06;
    while (x < hx - 0.12) {
      const room = hx - 0.06 - x;
      const t = fill === 'wine' ? rand.wpick([['wine', 6], ['crate', 1], ['gap', 1]])
        : fill === 'liquor' ? rand.wpick([['liquor', 6], ['jars', 1], ['gap', 1]])
          : rand.wpick([['wine', 5], ['liquor', 3], ['crate', L < 2 ? 1.4 : 0.6], ['jars', 1.2], ['demi', L === 0 ? 1.2 : 0], ['gap', 0.8]]);
      if (t === 'gap') { x += rand.range(0.05, 0.14); continue; }
      if (t === 'crate') {   // caja de vino de madera (3 botellas) acostada, a veces dos
        const cw = 0.36, ch = 0.11, cd = Math.min(0.12, pd);
        if (room < cw || maxH < ch + 0.01) { x += 0.06; continue; }
        const n = maxH > 2 * ch + 0.03 && rand() < 0.5 ? 2 : 1;
        for (let j = 0; j < n; j++) {
          const yy = ys + j * ch, cx = x + cw / 2 + rand.range(-0.01, 0.01);
          B.add(boxUV(cx - cw / 2, yy, pz - cd - 0.02, cx + cw / 2, yy + ch - 0.002, pz - 0.02, rand.range(0, 3), rand.range(0, 3)), crateM);
          BF.add(panelZ(0.2, 0.075, cx, yy + ch / 2, pz - 0.019), stampMat(rand.pick(['MALBEC', 'RESERVA', 'BODEGA', 'VINO TINTO'])));
        }
        x += cw + 0.03;
        continue;
      }
      const kind = t === 'wine' ? 'wine' : t === 'liquor' ? 'liquor' : t === 'jars' ? 'jar' : 'demi';
      const K = KINDS[kind];
      if (K.h > maxH || room < K.r * 2 + 0.01) { x += 0.06; continue; }
      const maxN = t === 'wine' ? rand.int(4, 12) : t === 'liquor' ? rand.int(3, 7) : t === 'jars' ? rand.int(3, 6) : rand.int(1, 2);
      const p = K.r * 2 + 0.006;
      const n = Math.max(1, Math.min(maxN, Math.floor(room / p)));
      const set = t === 'wine' ? 'wine' : t === 'liquor' ? 'liquor' : t === 'jars' ? 'jars' : 'demi';
      const flav = rand.wpick(SETS[set]);
      const rows = kind === 'demi' ? 1 : Math.min(Math.floor(pd / p), t === 'wine' ? 2 : 1);
      for (let i = 0; i < n; i++) {
        const f = rand() < 0.2 ? rand.wpick(SETS[set]) : flav;
        for (let r = 0; r < rows; r++) {
          if (r > 0 && rand() < 0.3) continue;
          placeProduct(I, kind, f, x + K.r + i * p, ys, pz - K.r - r * p, rand.range(-0.25, 0.25));
        }
      }
      x += n * p + rand.range(0.02, 0.06);
    }
  }

  group.add(B.build('estanteRustico'), BF.build('estanteRustico-sellos'));
  I.build(group);
  group.userData = { type: 'rusticShelf', size: { w: length, h, d: depth }, wallSide: '-Z' };
  return group;
}

// =====================================================================
// 4. PALLETS, FARDOS Y FILM
// =====================================================================
const PALLET = { w: 1.0, d: 1.2, h: 0.144 };                // pallet ARG (Arlog) 1,0 × 1,2
const FARDO = { bw: 0.32, bd: 0.215, bh: 0.34 };            // 6 × 2,25 L (3 × 2) con film
const TRAY = { bw: 0.4, bd: 0.265, bh: 0.165 };             // bandeja de 24 latas 473 cc
const PALLET_PRODUCTS = ['cola', 'lima', 'naranja', 'agua', 'pomelo', 'tonica'];

function palletWoodMat() {
  return cached(_mat, 'pallet:madera', () => {
    const tex = canvasTex('pallet:madera', 256, 256, (ctx, W, H) => {
      const r = rng(17);
      ctx.fillStyle = '#c7a477'; ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 70; i++) {        // vetas a lo largo de u
        const y = r() * H, a = 0.05 + r() * 0.12;
        ctx.strokeStyle = `rgba(110,74,36,${a})`; ctx.lineWidth = 1 + r() * 2.5;
        ctx.beginPath(); ctx.moveTo(0, y);
        for (let x = 0; x <= W; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.03 + i) * 3 + (r() - 0.5) * 2);
        ctx.stroke();
      }
      for (let i = 0; i < 4; i++) {         // nudos
        const x = r() * W, y = r() * H;
        ctx.fillStyle = 'rgba(92,58,26,0.55)'; ctx.beginPath(); ctx.ellipse(x, y, 4 + r() * 6, 2 + r() * 3, 0, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = 'rgba(70,60,50,0.12)'; ctx.fillRect(0, 0, W, H);   // gris de uso
      grain(ctx, W, H, 22, 18);
    }, { repeat: true });
    tex.repeat.set(2, 2);  // la textura representa 0,5 m
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88 });
    m.name = 'pallet:madera';
    return m;
  });
}
/** Pallet base (tablas inferiores, tacos, travesaños y 7 tablas de cubierta) fusionado. */
function palletGeo() {
  return cached(_geo, 'pallet', () => {
    const { w, d, h } = PALLET, parts = [];
    const r = rng(23);
    const add = (g) => parts.push(g);
    for (const x of [-0.45, 0, 0.45]) add(boxUV(x - 0.05, 0, -d / 2, x + 0.05, 0.022, d / 2, r() * 4, r() * 4, true));
    for (const x of [-0.45, 0, 0.45]) for (const z of [-0.55, 0, 0.55]) add(boxUV(x - 0.05, 0.022, z - 0.05, x + 0.05, 0.1, z + 0.05, r() * 4, r() * 4));
    for (const z of [-0.55, 0, 0.55]) add(boxUV(-w / 2, 0.1, z - 0.05, w / 2, 0.122, z + 0.05, r() * 4, r() * 4));
    for (let i = 0; i < 7; i++) { const x = -0.45 + i * 0.15; add(boxUV(x - 0.05, 0.122, -d / 2, x + 0.05, h, d / 2, r() * 4, r() * 4, true)); }
    return mergeGeometries(parts, false);
  });
}
/** Caja unitaria con UV en atlas: frente/fondo = cara larga, laterales = cara corta, arriba = tapas. */
function fardoGeo() {
  return cached(_geo, 'fardo', () => {
    const g = new THREE.BoxGeometry(1, 1, 1);
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + 0.5, y = p.getY(i) + 0.5, z = p.getZ(i) + 0.5;
      const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
      let u, v;
      if (Math.abs(nz) > 0.5) { u = (nz > 0 ? x : 1 - x) * 0.6; v = y; }                   // cara larga
      else if (Math.abs(nx) > 0.5) { u = 0.6 + (nx > 0 ? 1 - z : z) * 0.4; v = 0.5 + y * 0.5; } // cara corta
      else { u = 0.6 + x * 0.4; v = (ny > 0 ? 1 - z : z) * 0.5; }                         // arriba / abajo
      uv.setXY(i, u, v);
    }
    return g;
  });
}
/** Dibuja en una región del atlas con coordenadas en metros (origen abajo-izquierda). */
function atlasRegion(ctx, W, H, u0, v0, u1, v1, wm, hm) {
  const px = (u1 - u0) * W, py = (v1 - v0) * H;
  return { X: (mx) => u0 * W + (mx / wm) * px, Y: (my) => (1 - v0) * H - (my / hm) * py, sx: px / wm, sy: py / hm, x0: u0 * W, y0: (1 - v1) * H, w: px, h: py };
}
/** Atlas de un fardo de 6 botellas de 2,25 L envueltas en film. */
function drawFardoAtlas(ctx, W, H, f) {
  const liquid = css(f.body), label = css(f.label), stripe = css(f.stripe), cap = css(f.cap);
  const clear = toHex(f.body) > 0xa0a0a0;   // líquido claro (agua, lima...)
  const bottleSide = (R, n) => {
    ctx.fillStyle = clear ? '#7f8f96' : '#0d0c0b'; ctx.fillRect(R.x0, R.y0, R.w, R.h);
    const bw = 0.105, bh = FARDO.bh;
    for (let i = 0; i < n; i++) {
      const cx = (i + 0.5) * bw + (R.w / R.sx - n * bw) / 2;
      const X0 = R.X(cx - bw / 2 + 0.002), X1 = R.X(cx + bw / 2 - 0.002), XC = R.X(cx);
      const gr = ctx.createLinearGradient(X0, 0, X1, 0);
      gr.addColorStop(0, shade(f.body, 0.45)); gr.addColorStop(0.3, shade(f.body, clear ? 1.15 : 1.6)); gr.addColorStop(0.55, liquid); gr.addColorStop(1, shade(f.body, 0.4));
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.moveTo(X0, R.Y(0.004)); ctx.lineTo(X0, R.Y(0.2));
      ctx.quadraticCurveTo(X0, R.Y(0.27), R.X(cx - 0.018), R.Y(0.3));
      ctx.lineTo(R.X(cx + 0.018), R.Y(0.3));
      ctx.quadraticCurveTo(X1, R.Y(0.27), X1, R.Y(0.2));
      ctx.lineTo(X1, R.Y(0.004)); ctx.closePath(); ctx.fill();
      // etiqueta con franja
      const lg = ctx.createLinearGradient(X0, 0, X1, 0);
      lg.addColorStop(0, shade(f.label, 0.55)); lg.addColorStop(0.35, shade(f.label, 1.12)); lg.addColorStop(1, shade(f.label, 0.5));
      ctx.fillStyle = lg; ctx.fillRect(X0, R.Y(0.19), X1 - X0, R.Y(0.1) - R.Y(0.19));
      ctx.fillStyle = stripe; ctx.fillRect(X0, R.Y(0.15), X1 - X0, Math.max(2, (R.Y(0.14) - R.Y(0.15))));
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = `700 ${Math.max(7, Math.round(0.016 * R.sy))}px ${F_COND}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(f.name || '', XC, R.Y(0.172), X1 - X0 - 4);
      // cuello y tapa
      ctx.fillStyle = 'rgba(210,225,230,0.75)'; ctx.fillRect(R.X(cx - 0.016), R.Y(0.312), R.X(cx + 0.016) - R.X(cx - 0.016), R.Y(0.3) - R.Y(0.312));
      ctx.fillStyle = cap; ctx.fillRect(R.X(cx - 0.015), R.Y(bh - 0.004), R.X(cx + 0.015) - R.X(cx - 0.015), R.Y(0.312) - R.Y(bh - 0.004));
    }
    // film: brillos verticales y arrugas
    for (let i = 0; i < 7; i++) {
      const x = R.x0 + (R.w * (i + 0.3)) / 7;
      const gg = ctx.createLinearGradient(x - 6, 0, x + 6, 0);
      gg.addColorStop(0, 'rgba(255,255,255,0)'); gg.addColorStop(0.5, 'rgba(255,255,255,0.22)'); gg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gg; ctx.fillRect(x - 6, R.y0, 12, R.h);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1;
    for (let i = 0; i < 9; i++) { const y = R.y0 + R.h * (0.08 + i * 0.1); ctx.beginPath(); ctx.moveTo(R.x0, y); ctx.lineTo(R.x0 + R.w, y + 3); ctx.stroke(); }
  };
  bottleSide(atlasRegion(ctx, W, H, 0, 0, 0.6, 1, FARDO.bw, FARDO.bh), 3);
  bottleSide(atlasRegion(ctx, W, H, 0.6, 0.5, 1, 1, FARDO.bd, FARDO.bh), 2);
  // tapa: 6 tapitas vistas desde arriba
  const T = atlasRegion(ctx, W, H, 0.6, 0, 1, 0.5, FARDO.bw, FARDO.bd);
  ctx.fillStyle = clear ? '#6f7d84' : '#141210'; ctx.fillRect(T.x0, T.y0, T.w, T.h);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
    const cx = T.X(0.0525 + i * 0.1075), cy = T.Y(0.0525 + j * 0.105);
    const rg = ctx.createRadialGradient(cx, cy, 2, cx, cy, 0.05 * T.sx);
    rg.addColorStop(0, shade(f.body, clear ? 1.2 : 1.5)); rg.addColorStop(1, shade(f.body, 0.5));
    ctx.fillStyle = rg; ctx.beginPath(); ctx.ellipse(cx, cy, 0.05 * T.sx, 0.05 * T.sy, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = cap; ctx.beginPath(); ctx.ellipse(cx, cy, 0.015 * T.sx, 0.015 * T.sy, 0, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(T.x0, T.y0 + T.h * 0.45, T.w, T.h * 0.1);
}
/** Atlas de una bandeja de 24 latas (6 × 4) con film. */
function drawTrayAtlas(ctx, W, H) {
  const cols = ['#c9a43a', '#d4b24a', '#b8932c'];
  const side = (R, n) => {
    ctx.fillStyle = '#1b1712'; ctx.fillRect(R.x0, R.y0, R.w, R.h);
    const cw = 0.066;
    for (let i = 0; i < n; i++) {
      const cx = (i + 0.5) * cw + (R.w / R.sx - n * cw) / 2;
      const X0 = R.X(cx - cw / 2 + 0.001), X1 = R.X(cx + cw / 2 - 0.001);
      const g = ctx.createLinearGradient(X0, 0, X1, 0);
      g.addColorStop(0, '#6b5418'); g.addColorStop(0.35, '#f3dc8a'); g.addColorStop(0.6, cols[i % 3]); g.addColorStop(1, '#5a4612');
      ctx.fillStyle = g; ctx.fillRect(X0, R.Y(0.156), X1 - X0, R.Y(0.008) - R.Y(0.156));
      ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillRect(X0, R.Y(0.1), X1 - X0, R.Y(0.085) - R.Y(0.1));
      ctx.fillStyle = '#c0c4c8'; ctx.fillRect(X0, R.Y(0.165), X1 - X0, R.Y(0.156) - R.Y(0.165));
    }
    // bandeja de cartón impresa
    ctx.fillStyle = '#7a5a30'; ctx.fillRect(R.x0, R.Y(0.045), R.w, R.Y(0) - R.Y(0.045));
    ctx.fillStyle = '#e8d9b0'; ctx.font = `700 ${Math.max(8, Math.round(0.022 * R.sy))}px ${F_COND}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('CERVEZA · 24 LATAS', R.x0 + R.w / 2, R.Y(0.022), R.w * 0.9);
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    for (let i = 0; i < 5; i++) ctx.fillRect(R.x0 + (R.w * (i + 0.4)) / 5, R.y0, 6, R.h);
  };
  side(atlasRegion(ctx, W, H, 0, 0, 0.6, 1, TRAY.bw, TRAY.bh), 6);
  side(atlasRegion(ctx, W, H, 0.6, 0.5, 1, 1, TRAY.bd, TRAY.bh), 4);
  const T = atlasRegion(ctx, W, H, 0.6, 0, 1, 0.5, TRAY.bw, TRAY.bd);
  ctx.fillStyle = '#26221c'; ctx.fillRect(T.x0, T.y0, T.w, T.h);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
    const cx = T.X(0.033 + i * 0.0665), cy = T.Y(0.033 + j * 0.0665);
    ctx.fillStyle = '#b9bec3'; ctx.beginPath(); ctx.ellipse(cx, cy, 0.031 * T.sx, 0.031 * T.sy, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#8d9297'; ctx.beginPath(); ctx.ellipse(cx, cy, 0.024 * T.sx, 0.024 * T.sy, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#d5d9dd'; ctx.fillRect(cx - 0.004 * T.sx, cy - 0.012 * T.sy, 0.008 * T.sx, 0.01 * T.sy);
  }
}
function fardoMat(product) {
  const key = 'fardo:' + product;
  return cached(_mat, key, () => {
    const tex = canvasTex(key, 512, 512, (ctx, W, H) => {
      if (product === 'cerveza') drawTrayAtlas(ctx, W, H);
      else drawFardoAtlas(ctx, W, H, FLAVORS[product] || FLAVORS.cola);
    });
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.32, metalness: 0 });
    m.name = key;
    return m;
  });
}
function filmMat() {
  return cached(_mat, 'pallet:film', () => {
    const tex = canvasTex('pallet:film', 128, 256, (ctx, W, H) => {
      const r = rng(31);
      ctx.clearRect(0, 0, W, H);
      for (let i = 0; i < 14; i++) {          // vueltas del film en espiral (bandas solapadas)
        const y = (i / 14) * H + r() * 6, hh = 18 + r() * 26;
        ctx.fillStyle = `rgba(235,242,246,${0.1 + r() * 0.16})`;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y - 10); ctx.lineTo(W, y - 10 + hh); ctx.lineTo(0, y + hh); ctx.closePath(); ctx.fill();
      }
      for (let i = 0; i < 10; i++) { ctx.fillStyle = `rgba(255,255,255,${0.1 + r() * 0.2})`; ctx.fillRect(r() * W, 0, 1 + r() * 2, H); }
    });
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, transparent: true, depthWrite: false, roughness: 0.2, metalness: 0, side: THREE.DoubleSide });
    m.name = 'pallet:film';
    return m;
  });
}
/** Caja abierta (4 lados, y de 0 a 1) para el film; UV u 0..1 por cara. */
function filmGeo() {
  return cached(_geo, 'film', () => {
    const faces = [];
    for (const [ry, ox, oz] of [[0, 0, 0.5], [PI, 0, -0.5], [PI / 2, 0.5, 0], [-PI / 2, -0.5, 0]]) {
      const g = new THREE.PlaneGeometry(1, 1);
      g.translate(0, 0.5, 0);
      g.rotateY(ry);
      g.translate(ox, 0, oz);
      faces.push(g);
    }
    return mergeGeometries(faces, false);
  });
}
/** Posiciones de una capa (trabado): long. bw sobre X (capa par) o sobre Z (capa impar). */
function layerSlots(bw, bd, W, D, alt) {
  const s = [];
  const grid = (nx, nz, sx, sz, z0, ry) => {
    const x0 = -(nx * sx) / 2 + sx / 2;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) s.push({ x: x0 + i * sx, z: z0 + j * sz + sz / 2, ry });
  };
  if (!alt) {
    const nx = Math.floor(W / bw + 1e-6), nz = Math.floor(D / bd + 1e-6);
    grid(nx, nz, bw, bd, -(nz * bd) / 2, 0);
  } else {
    const nx = Math.floor(W / bd + 1e-6), nz = Math.floor(D / bw + 1e-6);
    const nx2 = D - nz * bw >= bd ? Math.floor(W / bw + 1e-6) : 0;
    const z0 = -(nz * bw + (nx2 ? bd : 0)) / 2;
    grid(nx, nz, bd, bw, z0, PI / 2);
    if (nx2) grid(nx2, 1, bw, bd, z0 + nz * bw, 0);
  }
  return s;
}
const _PM = new THREE.Matrix4(), _LM = new THREE.Matrix4();
/**
 * Agrega pallets cargados al Instancer. placements: [{ x, y, z, ry, product, layers, wrap, w, d }].
 * Todo queda instanciado: 1 malla para las bases, 1 por producto y 1 para el film.
 */
function addPalletLoads(I, placements, rand) {
  const box = fardoGeo();
  for (const p of placements) {
    const W = p.w || PALLET.w, D = p.d || PALLET.d;
    _PM.makeRotationY(p.ry || 0).setPosition(p.x || 0, p.y || 0, p.z || 0);
    I.add(palletGeo(), palletWoodMat(), _LM.multiplyMatrices(_PM, trs(0, 0, 0, 0, W / PALLET.w, 1, D / PALLET.d)));
    const beer = p.product === 'cerveza';
    const spec = beer ? TRAY : FARDO;
    const nL = beer ? Math.max(1, Math.round((p.layers * FARDO.bh) / TRAY.bh)) : p.layers;
    const mixSeq = PALLET_PRODUCTS.slice();   // orden de capas del pallet mixto (Fisher-Yates determinístico)
    for (let i = mixSeq.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = mixSeq[i]; mixSeq[i] = mixSeq[j]; mixSeq[j] = t; }
    let y = PALLET.h, ext = 0;
    for (let L = 0; L < nL; L++) {
      const prod = beer ? 'cerveza' : p.product === 'mixed' ? mixSeq[L % mixSeq.length] : p.product;
      const slots = layerSlots(spec.bw, spec.bd, W, D, L % 2 === 1);
      const top = L === nL - 1 && nL > 1;
      for (const s of slots) {
        if (top && rand() < 0.18) continue;          // última capa incompleta
        const local = trs(s.x + rand.range(-0.005, 0.005), y + spec.bh / 2, s.z + rand.range(-0.005, 0.005), s.ry + rand.range(-0.012, 0.012), spec.bw, spec.bh, spec.bd);
        I.add(box, fardoMat(prod), _LM.multiplyMatrices(_PM, local));
        ext = Math.max(ext, Math.abs(s.x) + (s.ry ? spec.bd : spec.bw) / 2, Math.abs(s.z) + (s.ry ? spec.bw : spec.bd) / 2);
      }
      y += spec.bh;
    }
    if (p.wrap !== false && nL > 0) {
      const fw = Math.min(W, 2 * Math.max(...layerSlots(spec.bw, spec.bd, W, D, false).map((s) => Math.abs(s.x) + spec.bw / 2))) + 0.012;
      const fd = Math.min(D, 2 * Math.max(...layerSlots(spec.bw, spec.bd, W, D, true).map((s) => Math.abs(s.z) + (s.ry ? spec.bw : spec.bd) / 2))) + 0.012;
      const fy0 = 0.08, fy1 = y - (nL > 1 ? spec.bh * 0.35 : 0.02);
      I.add(filmGeo(), filmMat(), _LM.multiplyMatrices(_PM, trs(0, fy0, 0, 0, fw, fy1 - fy0, fd)));
    }
    p.top = y;
    p.extent = ext;
  }
}

/**
 * Pallet de madera ARG (1,0 × 1,2 × 0,14) con fardos trabados por capa y film stretch.
 * product: 'cola' | 'lima' | 'naranja' | 'agua' | 'cerveza' (bandejas de latas) | 'mixed'.
 */
export function makePallet(M, { product = 'mixed', layers = 4, w = 1.0, d = 1.2, wrap = true, seed = 4 } = {}) {
  M = safeM(M);
  const rand = rnd(seed);
  const group = new THREE.Group();
  group.name = 'pallet';
  const I = new Instancer('pallet');
  const pl = { x: 0, y: 0, z: 0, ry: 0, product, layers: Math.max(0, Math.round(layers)), wrap, w, d };
  addPalletLoads(I, [pl], rand);
  I.build(group);
  group.userData = { type: 'pallet', size: { w, h: pl.top, d }, product };
  return group;
}

// =====================================================================
// 13. RACK SELECTIVO DE PALLETS
// =====================================================================
function rackUprightMat() {   // azul con perforaciones (textura = 0,08 m × 0,05 m)
  return cached(_mat, 'rack:montante', () => {
    const tex = canvasTex('rack:montante', 64, 64, (ctx, W, H) => {
      ctx.fillStyle = '#1f4fa0'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#0c1a30';
      for (const cx of [W * 0.27, W * 0.73]) {
        ctx.beginPath();
        ctx.moveTo(cx - 4, H * 0.22); ctx.lineTo(cx + 4, H * 0.22); ctx.lineTo(cx + 4, H * 0.62);
        ctx.lineTo(cx, H * 0.76); ctx.lineTo(cx - 4, H * 0.62); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(0, 0, W, 3);
    }, { repeat: true });
    tex.repeat.set(1 / 0.08, 1 / 0.05);
    tex.offset.set(0.5, 0);
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.35 });
    m.name = 'rack:montante';
    return m;
  });
}
function hazardMat() {   // franjas amarillas y negras (protectores)
  return cached(_mat, 'rack:peligro', () => {
    const tex = canvasTex('rack:peligro', 128, 128, (ctx, W, H) => {
      ctx.fillStyle = '#f2c200'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#151515';
      for (let i = -2; i < 6; i++) {
        ctx.beginPath(); ctx.moveTo(i * 32, H); ctx.lineTo(i * 32 + 16, H); ctx.lineTo(i * 32 + 16 + H, 0); ctx.lineTo(i * 32 + H, 0); ctx.closePath(); ctx.fill();
      }
    });
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.2 });
    m.name = 'rack:peligro';
    return m;
  });
}

/**
 * Rack selectivo: bastidores azules perforados, largueros naranjas, protectores
 * y pallets cargados en el piso y en los niveles superiores (todo instanciado).
 */
export function makePalletRack(M, { length = 10, depth = 1.1, h = 2.8, levels = 2, fill = true, seed = 7 } = {}) {
  M = safeM(M);
  const rand = rnd(seed);
  const group = new THREE.Group();
  group.name = 'rackPallets';
  const B = new Batcher(), I = new Instancer('rackPallets');
  const up = rackUprightMat(), blue = paintMat(0x1f4fa0, 0.45, 0.35), orange = paintMat(0xf06a14, 0.42, 0.3);
  const galv = M.steelGrey, guard = hazardMat();
  const nb = Math.max(1, Math.round(length / 2.55));
  const bay = length / nb, uw = 0.08, ud = 0.07;
  const zF = depth / 2, zB = -depth / 2;
  levels = Math.max(1, Math.round(levels));
  const levelH = (h - 0.1) / levels;
  const beamTops = [];
  for (let k = 1; k < levels; k++) beamTops.push(0.05 + k * levelH);

  for (let k = 0; k <= nb; k++) {
    const x = clamp(-length / 2 + k * bay, -length / 2 + uw / 2, length / 2 - uw / 2);
    for (const z of [zF - ud / 2, zB + ud / 2]) {
      const g = new THREE.BoxGeometry(uw, h, ud);
      worldUV(g);
      g.translate(x, h / 2, z);
      B.add(g, up);
      B.box(blue, x - 0.07, 0, z - 0.06, x + 0.07, 0.008, z + 0.06);            // placa base
    }
    // arriostramiento del bastidor (horizontales + diagonales en zigzag)
    const zi0 = zB + ud, zi1 = zF - ud;
    for (const yy of [0.15, h - 0.12]) B.box(blue, x - 0.015, yy, zi0, x + 0.015, yy + 0.03, zi1);
    const nD = Math.max(2, Math.round((h - 0.3) / 0.62));
    for (let i = 0; i < nD; i++) {
      const ya = 0.18 + (i * (h - 0.36)) / nD, yb = 0.18 + ((i + 1) * (h - 0.36)) / nD;
      B.add(boxBetween([x, ya, i % 2 ? zi0 : zi1], [x, yb, i % 2 ? zi1 : zi0], 0.028, 0.018), blue);
    }
    // protector amarillo/negro en el montante del lado del pasillo
    const gz = zF - ud / 2;
    const gg = new THREE.BoxGeometry(uw + 0.05, 0.4, ud + 0.04);
    gg.translate(x, 0.2, gz + 0.012);
    B.add(gg, guard);
  }
  // largueros (frente y fondo) por nivel, con conectores y travesaños de apoyo
  for (let b = 0; b < nb; b++) {
    const xa = -length / 2 + b * bay + uw / 2 + 0.002, xb = -length / 2 + (b + 1) * bay - uw / 2 - 0.002;
    for (const yt of beamTops) {
      for (const [z0, z1] of [[zF - 0.055, zF], [zB, zB + 0.055]]) {
        B.box(orange, xa, yt - 0.12, z0, xb, yt, z1);
        B.box(orange, xa, yt - 0.15, z0 + 0.01, xa + 0.012, yt + 0.01, z1 - 0.01);
        B.box(orange, xb - 0.012, yt - 0.15, z0 + 0.01, xb, yt + 0.01, z1 - 0.01);
      }
      for (const t of [0.25, 0.75]) {
        const xx = lerp(xa, xb, t);
        B.box(galv, xx - 0.02, yt - 0.03, zB + 0.05, xx + 0.02, yt, zF - 0.05);
      }
      B.box(M.plasticWhite, (xa + xb) / 2 - 0.05, yt - 0.09, zF + 0.0005, (xa + xb) / 2 + 0.05, yt - 0.04, zF + 0.002);   // etiqueta de ubicación
    }
  }
  // pallets cargados
  if (fill) {
    const pls = [];
    const floors = [0, ...beamTops];
    for (let b = 0; b < nb; b++) {
      const bx0 = -length / 2 + b * bay + uw / 2, bw = bay - uw;
      const np = Math.max(1, Math.floor((bw + 0.05) / 1.12));
      const gapP = (bw - np * PALLET.w) / (np + 1);
      floors.forEach((yb, li) => {
        const ceil = li < beamTops.length ? beamTops[li] - 0.12 : h + 0.1;
        const avail = ceil - yb - 0.06;
        const maxL = Math.floor((avail - PALLET.h) / FARDO.bh);
        for (let i = 0; i < np; i++) {
          if (rand() < 0.1 || maxL < 1) continue;
          const product = rand.wpick([['cola', 3], ['lima', 2], ['naranja', 2], ['agua', 3], ['cerveza', 2], ['mixed', 1]]);
          pls.push({
            x: bx0 + gapP * (i + 1) + PALLET.w * (i + 0.5) + rand.range(-0.03, 0.03), y: yb, z: rand.range(-0.02, 0.02),
            ry: rand.range(-0.01, 0.01), product, layers: Math.max(1, maxL - (rand() < 0.3 ? 1 : 0)), wrap: rand() < 0.8,
          });
        }
      });
    }
    addPalletLoads(I, pls, rand);
  }
  group.add(B.build('rackPallets'));
  I.build(group);
  group.userData = { type: 'palletRack', size: { w: length, h, d: depth }, beamTops, bays: nb };
  return group;
}

// =====================================================================
// 14. ZORRA HIDRÁULICA
// =====================================================================
/**
 * Zorra hidráulica (transpallet) amarilla y negra. LARGO SOBRE X: las uñas
 * apuntan a −X y la bomba + manija quedan en +X (largo total ≈ 1,5 m, ancho 0,55 m).
 * Para usarla con el largo sobre Z: rotation.y = ±π/2.
 */
export function makePalletJack(M) {
  M = safeM(M);
  const group = new THREE.Group();
  group.name = 'zorra';
  const B = new Batcher();
  const yellow = paintMat(0xf2c200, 0.4, 0.3), black = paintMat(0x151515, 0.45, 0.3);
  const rubber = M.rubberBlack, hub = M.steelGrey, chrome = M.chrome;
  // uñas (perfil lateral con punta biselada)
  for (const zc of [-0.195, 0.195]) {
    B.add(prism([[-0.75, 0.035], [-0.7, 0.085], [0.42, 0.085], [0.42, 0.02], [-0.7, 0.02]], 'z', zc - 0.08, zc + 0.08), yellow);
    B.add(cylZ(0.035, 0.06, -0.64, 0.036, zc, 10), M.plasticWhite);    // rodillo de carga
    B.add(boxMinMax(-0.67, 0.02, zc - 0.035, -0.61, 0.07, zc + 0.035), black);
  }
  // chasis / talón y bomba hidráulica
  B.add(boxMinMax(0.36, 0.02, -0.275, 0.48, 0.17, 0.275), yellow);
  B.add(boxMinMax(0.44, 0.12, -0.09, 0.6, 0.26, 0.09), yellow);
  B.add(cylY(0.055, 0.055, 0.2, 0.53, 0.24, 0, 14), yellow);
  B.add(cylY(0.02, 0.02, 0.12, 0.53, 0.44, 0, 10), chrome);
  B.add(boxMinMax(0.49, 0.53, -0.06, 0.6, 0.6, 0.06), yellow);       // horquilla de la manija
  // ruedas de dirección
  for (const zc of [-0.07, 0.07]) {
    B.add(cylZ(0.09, 0.05, 0.56, 0.09, zc, 18), rubber);
    B.add(cylZ(0.045, 0.056, 0.56, 0.09, zc, 12), hub);
  }
  for (const zc of [-0.11, 0.11]) B.add(boxMinMax(0.5, 0.06, zc - 0.006, 0.62, 0.24, zc + 0.006), yellow);
  // manija: barra inclinada + lazo en D con empuñadura
  const a = new THREE.Vector3(0.55, 0.58, 0), dir = new THREE.Vector3(0.17, 0.985, 0).normalize();
  const top = a.clone().addScaledVector(dir, 0.55);
  B.add(cylBetween([a.x, a.y, a.z], [top.x, top.y, top.z], 0.018, 10), black);
  const loop = [];
  for (let i = 0; i <= 24; i++) {
    const t = (i / 24) * TAU;
    const c = top.clone().addScaledVector(dir, 0.15);
    loop.push(c.clone().addScaledVector(dir, -0.15 * Math.cos(t)).add(new THREE.Vector3(0, 0, 0.13 * Math.sin(t))));
  }
  B.add(tubePath(loop, 0.016, 8), black);
  const gp = top.clone().addScaledVector(dir, 0.3);
  B.add(cylZ(0.022, 0.16, gp.x, gp.y, 0, 12), rubber);
  B.add(boxBetween([gp.x - 0.01, gp.y - 0.05, 0.05], [gp.x + 0.03, gp.y - 0.11, 0.05], 0.012, 0.03), M.chrome);   // palanca
  group.add(B.build('zorra'));
  group.userData = { type: 'palletJack', size: { w: 1.5, h: gp.y + 0.03, d: 0.55 }, forks: '-X', handle: '+X' };
  return group;
}

// =====================================================================
// 5. MOSTRADOR DE KIOSCO
// =====================================================================
/**
 * Mostrador: frente de tablas verticales (M.woodRustic) con marco y zócalo de hierro negro,
 * tapa de madera oscura de 4 cm con vuelo; encima: vitrina de golosinas, POS con visor,
 * posnet, frascos de chupetines y exhibidor de chicles. Largo sobre X, cliente en +Z.
 */
export function makeCounter(M, { length = 3.2, depth = 0.7, h = 1.0 } = {}) {
  M = safeM(M);
  const rand = rnd(55);
  const group = new THREE.Group();
  group.name = 'mostrador';
  const B = new Batcher(), FX = new Batcher({ cast: false, receive: false }), I = new Instancer('mostrador');
  const wood = M.woodRustic, iron = M.steelBlack, top = M.woodDark, carcass = M.blackPaint;
  const L = length, D = depth, topT = 0.04, ov = 0.07, ovS = 0.03;
  const bx0 = -L / 2 + ovS, bx1 = L / 2 - ovS, bz0 = -D / 2, bz1 = D / 2 - ov, by1 = h - topT;
  const kick = 0.11, rail = 0.06;

  B.add(boxUV(-L / 2, h - topT, -D / 2, L / 2, h, D / 2, 0.3, 0.7), top);           // tapa
  // frente: postes y rieles de hierro + tablas verticales
  const nP = Math.max(1, Math.round((bx1 - bx0) / 1.05));
  const posts = [];
  for (let k = 0; k <= nP; k++) posts.push(lerp(bx0 + 0.0225, bx1 - 0.0225, k / nP));
  for (const px of posts) B.box(iron, px - 0.0225, 0, bz1 - 0.03, px + 0.0225, by1, bz1 + 0.004);
  B.box(iron, bx0, 0, bz1 - 0.03, bx1, kick, bz1 + 0.004);                          // zócalo
  B.box(iron, bx0, by1 - rail, bz1 - 0.03, bx1, by1, bz1 + 0.004);                  // riel superior
  B.box(carcass, bx0, kick, bz1 - 0.045, bx1, by1 - rail, bz1 - 0.022);             // panel de fondo
  for (let k = 0; k < nP; k++) {
    const a = posts[k] + 0.0225, b = posts[k + 1] - 0.0225;
    const n = Math.max(1, Math.round((b - a) / 0.115)), pw = (b - a) / n;
    for (let i = 0; i < n; i++) {
      B.add(boxUV(a + i * pw + 0.003, kick, bz1 - 0.022, a + (i + 1) * pw - 0.003, by1 - rail, bz1 - 0.002, rand.range(0, 6), rand.range(0, 6), true), wood);
    }
  }
  // laterales (tablas verticales a lo largo de Z) con postes en las esquinas
  for (const s of [-1, 1]) {
    const xo = s < 0 ? bx0 : bx1, xi = xo - s * 0.022;
    B.box(iron, Math.min(xo, xo - s * 0.045), 0, bz0, Math.max(xo, xo - s * 0.045), by1, bz0 + 0.045);
    B.box(iron, Math.min(xo, xo - s * 0.03), 0, bz0, Math.max(xo, xo - s * 0.03), kick, bz1);
    B.box(iron, Math.min(xo, xo - s * 0.03), by1 - rail, bz0, Math.max(xo, xo - s * 0.03), by1, bz1);
    const za = bz0 + 0.045, zb = bz1 - 0.03, n = Math.max(1, Math.round((zb - za) / 0.115)), pw = (zb - za) / n;
    for (let i = 0; i < n; i++) {
      B.add(boxUV(Math.min(xo, xi), kick, za + i * pw + 0.003, Math.max(xo, xi), by1 - rail, za + (i + 1) * pw - 0.003, rand.range(0, 6), rand.range(0, 6), true), wood);
    }
  }
  // lado del empleado: piso, estante intermedio, divisores y riel trasero
  B.box(carcass, bx0 + 0.022, kick - 0.02, bz0 + 0.01, bx1 - 0.022, kick, bz1 - 0.045);
  B.box(carcass, bx0 + 0.022, 0.5, bz0 + 0.02, bx1 - 0.022, 0.52, bz1 - 0.045);
  for (const px of posts.slice(1, -1)) B.box(carcass, px - 0.009, kick, bz0 + 0.02, px + 0.009, by1 - 0.002, bz1 - 0.045);
  B.box(iron, bx0, by1 - rail, bz0, bx1, by1, bz0 + 0.03);
  // stock bajo mostrador (cajas de cartón)
  for (let i = 0; i < 6; i++) {
    const x = lerp(bx0 + 0.2, bx1 - 0.2, i / 5) + rand.range(-0.05, 0.05);
    placeBox(I, unitBox(), prodMat('kraft'), x, rand() < 0.5 ? kick : 0.52, -0.05 + rand.range(-0.04, 0.02), rand.range(0.2, 0.32), rand.range(0.12, 0.26), rand.range(0.2, 0.3), rand.range(-0.1, 0.1));
  }

  // --- vitrina de golosinas (vidrio + aluminio) llena de cajitas
  const cw = 0.9, cd = 0.45, ch = 0.35, cx = -L / 2 + 0.6, cz = D / 2 - 0.05 - cd / 2;
  const c0x = cx - cw / 2, c1x = cx + cw / 2, c0z = cz - cd / 2, c1z = cz + cd / 2, cy0 = h, cy1 = h + ch;
  const alu = M.aluminumGrey, e = 0.012;
  B.box(M.plasticWhite, c0x, cy0, c0z, c1x, cy0 + 0.03, c1z);                      // base
  for (const [x, z] of [[c0x, c0z], [c1x - e, c0z], [c0x, c1z - e], [c1x - e, c1z - e]]) B.box(alu, x, cy0 + 0.03, z, x + e, cy1, z + e);
  B.box(alu, c0x, cy1 - e, c0z, c1x, cy1, c0z + e); B.box(alu, c0x, cy1 - e, c1z - e, c1x, cy1, c1z);
  B.box(alu, c0x, cy1 - e, c0z, c0x + e, cy1, c1z); B.box(alu, c1x - e, cy1 - e, c0z, c1x, cy1, c1z);
  B.box(alu, c0x, cy0 + 0.03, c1z - e, c1x, cy0 + 0.042, c1z);
  const ysh = cy0 + 0.19;
  B.box(alu, c0x + e, ysh - 0.006, c1z - e - 0.008, c1x - e, ysh, c1z - e);         // canto del estante de vidrio
  FX.add(quadZ(c0x + e, cy0 + 0.03, c1x - e, cy1 - e, c1z - 0.004), M.glass);       // frente
  const side = (x, s) => { const g = new THREE.PlaneGeometry(cd - 2 * e, ch - 0.03 - e); g.rotateY(s * PI / 2); g.translate(x, (cy0 + 0.03 + cy1 - e) / 2, cz); return g; };
  FX.add(side(c0x + 0.004, -1), M.glass); FX.add(side(c1x - 0.004, 1), M.glass);
  const topG = new THREE.PlaneGeometry(cw - 2 * e, cd - 2 * e); topG.rotateX(-PI / 2); topG.translate(cx, cy1 - 0.004, cz);
  FX.add(topG, M.glass);
  const shelfG = new THREE.PlaneGeometry(cw - 2 * e, cd - 2 * e - 0.01); shelfG.rotateX(-PI / 2); shelfG.translate(cx, ysh - 0.003, cz - 0.005);
  FX.add(shelfG, M.glass);
  for (const [x0, x1, zz] of [[c0x + e, cx + 0.01, c0z + 0.006], [cx - 0.01, c1x - e, c0z + 0.016]]) {   // puertas corredizas traseras
    const g = new THREE.PlaneGeometry(x1 - x0, ch - 0.05); g.rotateY(PI); g.translate((x0 + x1) / 2, cy0 + 0.03 + (ch - 0.05) / 2, zz);
    FX.add(g, M.glass);
    B.box(alu, (x0 + x1) / 2 - 0.03, cy0 + 0.15, zz - 0.01, (x0 + x1) / 2 + 0.03, cy0 + 0.17, zz - 0.002);
  }
  // cajitas exhibidoras abiertas (cuerpo + tapa levantada) con golosinas asomando
  const box = unitBox(), print = prodMat('print'), wrap = prodMat('wrap');
  for (const [yb, maxH] of [[cy0 + 0.03, 0.13], [ysh, 0.13]]) {
    for (let row = 0; row < 2; row++) {
      let x = c0x + e + 0.01;
      const zr = c1z - e - 0.012 - row * 0.2;
      while (x < c1x - e - 0.07) {
        const bw = Math.min(rand.range(0.07, 0.13), c1x - e - 0.01 - x), bh = rand.range(0.035, 0.07) + row * 0.02, bd = 0.17;
        if (bw < 0.05) break;
        const col = rand.pick(CANDY), bxm = x + bw / 2, bzm = zr - bd / 2;
        placeBox(I, box, print, bxm, yb, bzm, bw - 0.004, bh, bd, 0, col);
        placeBox(I, box, print, bxm, yb, zr - bd + 0.003, bw - 0.004, Math.min(maxH, bh + rand.range(0.04, 0.07)), 0.004, 0, col, -0.15);
        const nC = Math.max(2, Math.floor((bw - 0.01) / 0.022));
        for (let k = 0; k < nC; k++) {
          for (let j = 0; j < 3; j++) {
            const ccol = rand() < 0.6 ? toHex(col) : rand.pick(CANDY);
            placeBox(I, box, wrap, bxm - bw / 2 + 0.012 + k * ((bw - 0.024) / Math.max(1, nC - 1)), yb + bh - 0.025, bzm + (j - 1) * 0.05 + rand.range(-0.01, 0.01), 0.018, 0.03 + rand() * 0.012, 0.03, rand.range(-0.4, 0.4), ccol, rand.range(-0.2, 0.2));
          }
        }
        x += bw + 0.004;
      }
    }
  }

  // --- POS (pantalla hacia el empleado, girada), visor al cliente, cajón e impresora
  const posF = frameY(L / 2 - 0.7, h, -0.08, PI + 0.3);
  const plas = M.plasticBlack;
  const posAdd = (g, m) => B.add(xf(g, posF), m);
  posAdd(boxMinMax(-0.205, 0, -0.21, 0.205, 0.1, 0.21), plas);                   // cajón de dinero
  posAdd(boxMinMax(-0.09, 0.1, -0.08, 0.09, 0.115, 0.08), plas);                // pie
  posAdd(boxBetween([0, 0.11, -0.02], [0, 0.3, -0.05], 0.05, 0.03), plas);
  const tilt = new THREE.Matrix4().makeRotationX(-0.28).setPosition(0, 0.37, -0.04);
  posAdd(xf(boxMinMax(-0.18, -0.125, -0.022, 0.18, 0.125, 0.022), tilt), plas);  // monitor táctil
  FX.add(xf(xf(panelZ(0.33, 0.21, 0, 0.004, 0.0225), tilt), posF), M.screenBlue);
  posAdd(boxMinMax(0.22, 0, -0.08, 0.36, 0.12, 0.1), plas);                     // impresora de tickets
  posAdd(boxMinMax(0.24, 0.12, 0.0, 0.34, 0.123, 0.05), M.plasticWhite);
  // visor al cliente (VFD verde) sobre un poste
  const vx = L / 2 - 0.3, vz = 0.1;
  B.add(cylY(0.012, 0.012, 0.22, vx, h, vz, 8), plas);
  B.box(plas, vx - 0.09, h + 0.22, vz - 0.02, vx + 0.09, h + 0.28, vz + 0.02);
  FX.add(panelZ(0.15, 0.035, vx, h + 0.25, vz + 0.0205), glowMat(0x39ffa0, 1.4));
  // posnet (terminal de tarjetas) mirando al cliente
  const pnF = new THREE.Matrix4().makeRotationX(-0.45).setPosition(L / 2 - 0.14, h + 0.01, D / 2 - 0.16);
  B.add(xf(boxMinMax(-0.04, 0, -0.02, 0.04, 0.17, 0.02), pnF), plas);
  B.add(xf(cylX(0.025, 0.07, 0, 0.165, -0.008, 10), pnF), M.plasticWhite);
  FX.add(xf(panelZ(0.06, 0.045, 0, 0.13, 0.0205), pnF), M.screenBlue);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) {
    I.add(box, prodMat('cap'), _M2.multiplyMatrices(pnF, trs(-0.022 + c * 0.022, 0.025 + r * 0.02, 0.021, 0, 0.016, 0.012, 0.004)), r === 3 ? (c === 0 ? 0xd32f2f : c === 1 ? 0xfbc02d : 0x388e3c) : 0xdedede);
  }
  B.box(plas, L / 2 - 0.19, h, D / 2 - 0.21, L / 2 - 0.09, h + 0.012, D / 2 - 0.09);   // base del posnet

  // --- frascos de chupetines
  for (const [jx, jz] of [[-0.02, D / 2 - 0.17], [0.19, D / 2 - 0.15]]) {
    const R = 0.075, H = 0.2;
    FX.add(cylY(R, R, H, jx, h, jz, 16, true), M.glass);
    B.add(cylY(R + 0.004, R + 0.004, 0.035, jx, h + H, jz, 16), M.plasticWhite);
    B.add(cylY(R, R, 0.004, jx, h, jz, 16), M.plasticWhite);
    for (let layer = 0; layer < 5; layer++) {
      const ly = h + 0.02 + layer * 0.032;
      const n = layer % 2 ? 8 : 9;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * TAU + layer * 0.4, rr = layer % 2 ? R - 0.022 : R - 0.024;
        I.add(candyBallGeo(), wrap, trs(jx + Math.cos(a) * rr, ly, jz + Math.sin(a) * rr, 0, 1), rand.pick(CANDY));
      }
      I.add(candyBallGeo(), wrap, trs(jx, ly + 0.006, jz, 0, 1), rand.pick(CANDY));
    }
    for (let k = 0; k < 7; k++) {   // palitos que asoman arriba
      const a = rand() * TAU, rr = rand() * (R - 0.02);
      I.add(box, prodMat('cap'), trs(jx + Math.cos(a) * rr, h + 0.12, jz + Math.sin(a) * rr, 0, 0.004, 0.1, 0.004, rand.range(-0.2, 0.2)), 0xf5f5f5);
    }
  }
  // --- exhibidor de chicles escalonado (los escalones suben hacia atrás)
  const gx = 0.46, gz = D / 2 - 0.12;
  for (let s = 0; s < 3; s++) {
    const sz = gz + 0.04 - s * 0.04;
    B.box(M.plasticWhite, gx - 0.16, h, sz - 0.02, gx + 0.16, h + 0.03 + s * 0.04, sz + 0.02);
    for (let k = 0; k < 7; k++) {
      placeBox(I, box, print, gx - 0.135 + k * 0.045, h + 0.03 + s * 0.04, sz, 0.036, 0.075, 0.016, rand.range(-0.05, 0.05), rand.pick([0x3ccf91, 0x2a6fdb, 0xff5fa2, 0xf2f2f2, 0xffd23f, 0x8e44ad, 0xe53935]), -0.12);
    }
  }
  B.box(M.plasticWhite, gx - 0.16, h, gz - 0.08, gx + 0.16, h + 0.2, gz - 0.065);

  group.add(B.build('mostrador'), FX.build('mostrador-vidrio'));
  I.build(group);
  group.userData = { type: 'counter', size: { w: L, h, d: D }, topY: h };
  return group;
}
function candyBallGeo() { return cached(_geo, 'chupetin', () => new THREE.SphereGeometry(0.016, 7, 5)); }

// =====================================================================
// 6. PARED EXHIBIDORA DE GOLOSINAS + MUEBLE DE TABACO
// =====================================================================
function pegboardMat() {
  return cached(_mat, 'kiosco:perforado', () => {
    const tex = canvasTex('kiosco:perforado', 64, 64, (ctx, W, H) => {
      ctx.fillStyle = '#2b2d2f'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#060606';
      for (const [x, y] of [[W / 4, H / 4], [(3 * W) / 4, (3 * H) / 4]]) { ctx.beginPath(); ctx.arc(x, y, 4.5, 0, TAU); ctx.fill(); }
    }, { repeat: true });
    tex.repeat.set(1 / 0.05, 1 / 0.05);
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.3 });
    m.name = 'kiosco:perforado';
    return m;
  });
}
function tobaccoSignMat() {
  return cached(_mat, 'kiosco:cartelTabaco', () => {
    const tex = canvasTex('kiosco:cartelTabaco', 512, 256, (ctx, W, H) => {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#111111'; ctx.lineWidth = 8; ctx.strokeRect(8, 8, W - 16, H - 16);
      ctx.fillStyle = '#c62828'; ctx.beginPath(); ctx.arc(W * 0.17, H * 0.5, H * 0.26, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(H * 0.24)}px ${F_SANS}`; ctx.fillText('+18', W * 0.17, H * 0.51);
      ctx.fillStyle = '#111111'; ctx.textAlign = 'left';
      const lines = ['PROHIBIDA LA VENTA', 'DE PRODUCTOS DE TABACO', 'A MENORES DE 18 AÑOS'];
      lines.forEach((t, i) => { fitText(ctx, t, '800', F_COND, W * 0.6, H * 0.15); ctx.fillText(t, W * 0.34, H * (0.3 + i * 0.2)); });
    });
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 });
    m.name = 'kiosco:cartelTabaco';
    return m;
  });
}
function blisterGeo() { return cached(_geo, 'blister', () => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, -0.5, 0); return g; }); }

/**
 * Pared exhibidora detrás del mostrador: estantería negra con golosinas, alfajores,
 * galletitas, bolsas de papas, encendedores; panel perforado con blísteres (pilas,
 * cargadores) y mueble alto cerrado de puertas opacas para tabaco. Frente +Z.
 */
export function makeCandyWall(M, { w = 3.2, h = 2.3, d = 0.4, seed = 5 } = {}) {
  M = safeM(M);
  const rand = rnd(seed);
  const group = new THREE.Group();
  group.name = 'paredGolosinas';
  const B = new Batcher(), I = new Instancer('paredGolosinas');
  const blk = M.steelBlack, paint = M.blackPaint, price = priceStripMat();
  const box = unitBox(), print = prodMat('print'), wrap = prodMat('wrap');
  const zB = -d / 2, zF = d / 2;
  const cabW = clamp(w * 0.3, 0.6, 1.0);
  const sx0 = -w / 2, sx1 = w / 2 - cabW - 0.02;
  const shelfTop = Math.min(h - 0.15, 2.12);
  const levels = [0.11, 0.47, 0.81, 1.13, 1.45, 1.77].filter((y) => y < shelfTop - 0.2);
  const pegX0 = Math.max(sx0 + 0.6, sx1 - 0.62), pegY0 = 0.81, pegY1 = 1.77;

  // estructura de la estantería
  B.box(paint, sx0, 0, zB, sx1, shelfTop, zB + 0.015);
  B.add(boxMinMax(pegX0, pegY0, zB + 0.015, sx1, pegY1, zB + 0.02), pegboardMat());
  for (const x of [sx0, sx1 - 0.022]) B.box(blk, x, 0, zB, x + 0.022, shelfTop + 0.02, zF);
  B.box(blk, pegX0 - 0.018, pegY0 - 0.02, zB, pegX0, pegY1, zF - 0.02);
  B.box(blk, sx0, shelfTop, zB, sx1, shelfTop + 0.02, zF);
  B.box(blk, sx0, 0, zF - 0.02, sx1, 0.09, zF);
  levels.forEach((y) => {
    const inPeg = y > pegY0 + 0.01 && y < pegY1 - 0.01;
    const xe = inPeg ? pegX0 - 0.018 : sx1 - 0.022;
    B.box(blk, sx0 + 0.022, y - 0.02, zB + 0.015, xe, y, zF - 0.01);
    B.box(blk, sx0 + 0.022, y - 0.045, zF - 0.012, xe, y + 0.004, zF);
    B.add(stripGeo(sx0 + 0.024, xe - 0.002, y - 0.041, y - 0.005, zF + 0.0005), price);
  });

  // productos por nivel (de abajo hacia arriba)
  const zP = zF - 0.016, depthP = d - 0.05;
  levels.forEach((y, li) => {
    const inPeg = y > pegY0 + 0.01 && y < pegY1 - 0.01;
    const xa = sx0 + 0.03, xb = (inPeg ? pegX0 - 0.018 : sx1 - 0.022) - 0.008;
    const next = li + 1 < levels.length ? levels[li + 1] - 0.025 : shelfTop - 0.01;
    const maxH = next - y - 0.01;
    switch (li) {
      case 0: fillBoxes(I, rand, xa, xb, y, zP, depthP, Math.min(maxH, 0.3), { rows: 2, wMin: 0.2, wMax: 0.34, dMin: 0.12, dMax: 0.16, hMin: 0.18 }); break;
      case 1: {  // galletitas: paquetes acostados apilados de a 3
        let x = xa;
        while (x < xb - 0.2) {
          const col = rand.pick(CANDY), pw = rand.range(0.18, 0.22);
          for (let r = 0; r < 4; r++) for (let s = 0; s < 3; s++) {
            if (rand() < 0.08) continue;
            placeBox(I, box, print, x + pw / 2, y + s * 0.047, zP - 0.035 - r * 0.075, pw - 0.006, 0.045, 0.068, rand.range(-0.03, 0.03), col);
          }
          x += pw + 0.006;
        }
        break;
      }
      case 2: case 3: {  // cajas exhibidoras de alfajores / chocolates con producto inclinado
        let x = xa;
        while (x < xb - 0.16) {
          const col = rand.pick(CANDY), bw = rand.range(0.15, 0.2), bd = Math.min(0.24, depthP - 0.02), alf = li === 2;
          placeBox(I, box, print, x + bw / 2, y, zP - bd / 2, bw, 0.05, bd, 0, col);
          placeBox(I, box, print, x + bw / 2, y, zP - bd + 0.004, bw, Math.min(maxH, 0.16), 0.006, 0, col);
          const n = alf ? 6 : 9;
          for (let k = 0; k < n; k++) {
            const zz = zP - 0.03 - (k * (bd - 0.05)) / (n - 1);
            placeBox(I, box, wrap, x + bw / 2, y + 0.004, zz, bw - 0.02, alf ? 0.085 : 0.11, alf ? 0.024 : 0.012, 0, rand() < 0.85 ? col : rand.pick(CANDY), -0.35);
          }
          x += bw + 0.008;
        }
        if (li === 3 && xb - x > 0.12) {   // bandeja de encendedores
          B.box(M.plasticWhite, x, y, zP - 0.16, Math.min(xb, x + 0.3), y + 0.03, zP);
          for (let i = 0; x + 0.02 + i * 0.03 < Math.min(xb, x + 0.3) - 0.015; i++) {
            for (let j = 0; j < 5; j++) {
              const lx = x + 0.02 + i * 0.03, lz = zP - 0.02 - j * 0.032;
              placeBox(I, box, wrap, lx, y + 0.012, lz, 0.024, 0.07, 0.012, 0, rand.pick(CANDY));
              placeBox(I, box, prodMat('alu'), lx, y + 0.082, lz, 0.022, 0.012, 0.011);
            }
          }
        }
        break;
      }
      case 4: fillBags(I, rand, xa, xb, y, zP, depthP, 0.15, Math.min(0.23, maxH - 0.01), 0.06, 3); break;
      default: {
        fillBags(I, rand, xa, (xa + xb) / 2, y, zP, depthP, 0.2, Math.min(0.3, maxH - 0.01), 0.08, 2);
        fillBoxes(I, rand, (xa + xb) / 2 + 0.01, xb, y, zP, depthP, Math.min(maxH, 0.28), { rows: 3 });
      }
    }
  });
  // panel perforado: ganchos con blísteres (pilas, cargadores, auriculares)
  const nCol = Math.max(1, Math.floor((sx1 - 0.03 - pegX0) / 0.18)), colW = (sx1 - 0.03 - pegX0) / nCol;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < nCol; c++) {
      const hxp = pegX0 + colW * (c + 0.5), hy = pegY1 - 0.06 - r * 0.24;
      if (hy - 0.2 < pegY0) continue;
      B.add(cylBetween([hxp, hy, zB + 0.02], [hxp, hy + 0.02, zB + 0.2], 0.0025, 5), M.chrome);
      const col = rand.pick([0x111111, 0xc77d1e, 0xd32f2f, 0x1565c0, 0xf5f5f5, 0x2e7d32]);
      const n = rand.int(2, 5);
      for (let k = 0; k < n; k++) {
        const z = zB + 0.04 + k * 0.03;
        I.add(blisterGeo(), print, trs(hxp, hy + 0.01, z, 0, 0.11, 0.17, 0.004), col);
        I.add(blisterGeo(), prodMat('petNeck'), trs(hxp, hy - 0.04, z + 0.008, 0, 0.06, 0.1, 0.014), null);
      }
    }
  }

  // mueble de tabaco: cuerpo negro, puertas de madera oscura, cartel legal
  const cx0 = w / 2 - cabW, cx1 = w / 2, cTop = h - 0.05;
  B.box(paint, cx0, 0, zB, cx1, cTop, zF - 0.025);
  B.box(blk, cx0, 0, zF - 0.025, cx1, 0.09, zF);
  const dw = (cabW - 0.03) / 2;
  for (let i = 0; i < 2; i++) {
    const a = cx0 + 0.01 + i * (dw + 0.01), b = a + dw;
    B.add(boxUV(a, 0.82, zF - 0.025, b, cTop - 0.01, zF, rand.range(0, 4), rand.range(0, 4), true), M.woodDark);
    B.add(boxUV(a, 0.1, zF - 0.025, b, 0.8, zF, rand.range(0, 4), rand.range(0, 4), true), M.woodDark);
    const hxx = i === 0 ? b - 0.04 : a + 0.04;
    B.box(blk, hxx - 0.008, 0.95, zF, hxx + 0.008, 1.35, zF + 0.025);
    B.box(blk, hxx - 0.008, 0.6, zF, hxx + 0.008, 0.72, zF + 0.025);
  }
  B.add(panelZ(Math.min(0.36, dw - 0.06), Math.min(0.36, dw - 0.06) / 2, cx0 + 0.01 + dw / 2, 1.62, zF + 0.0015), tobaccoSignMat());

  group.add(B.build('paredGolosinas'));
  I.build(group);
  group.userData = { type: 'candyWall', size: { w, h, d } };
  return group;
}

// =====================================================================
// 7. MÁQUINA DE HIELO MODULAR (cabezal + depósito)
// =====================================================================
function hieloStickerMat() {
  return cached(_mat, 'hielo:etiqueta', () => {
    const tex = canvasTex('hielo:etiqueta', 256, 96, (ctx, W, H) => {
      ctx.fillStyle = '#ffffff'; rrect(ctx, 2, 2, W - 4, H - 4, 14); ctx.fill();
      ctx.strokeStyle = '#1565c0'; ctx.lineWidth = 4; rrect(ctx, 6, 6, W - 12, H - 12, 11); ctx.stroke();
      ctx.save(); ctx.translate(H * 0.55, H / 2); ctx.strokeStyle = '#1e88e5'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) { ctx.rotate(PI / 3); ctx.beginPath(); ctx.moveTo(-H * 0.28, 0); ctx.lineTo(H * 0.28, 0); ctx.stroke(); }
      ctx.restore();
      ctx.fillStyle = '#0d47a1'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      fitText(ctx, 'HIELO', '900', F_BLACK, W * 0.56, H * 0.6);
      ctx.fillText('HIELO', W * 0.62, H * 0.53);
    });
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4 });
    m.name = 'hielo:etiqueta';
    return m;
  });
}
/**
 * Máquina de hielo modular: cabezal fabricador de acero inoxidable con rejilla y panel de LEDs,
 * depósito (bin) con puerta frontal rebatible, patas regulables y etiqueta "HIELO". Frente +Z.
 */
export function makeIceMachine(M, { w = 0.76, d = 0.82, h = 1.95 } = {}) {
  M = safeM(M);
  const group = new THREE.Group();
  group.name = 'maquinaHielo';
  const B = new Batcher(), FX = new Batcher({ cast: false, receive: false });
  const ss = M.stainless, dark = M.blackPaint, plas = M.plasticBlack;
  const legH = 0.15, headH = clamp(h * 0.33, 0.5, 0.7), binTop = h - headH;
  const x0 = -w / 2, x1 = w / 2, zb = -d / 2, zf = d / 2;
  // patas regulables con base
  for (const px of [x0 + 0.06, x1 - 0.06]) for (const pz of [zb + 0.06, zf - 0.06]) {
    B.add(cylY(0.03, 0.026, 0.014, px, 0, pz, 12), ss);
    B.add(cylY(0.018, 0.018, legH - 0.04, px, 0.014, pz, 10), ss);
    B.add(cylY(0.026, 0.03, 0.03, px, legH - 0.03, pz, 12), ss);
  }
  // depósito (bin); deja 2,5 cm atrás para los caños de agua y desagote
  B.box(ss, x0, legH, zb + 0.025, x1, binTop - 0.012, zf - 0.02);
  B.box(ss, x0, legH, zf - 0.02, x1, binTop - 0.46, zf);                               // frente fijo
  B.box(ss, x0, binTop - 0.06, zf - 0.02, x1, binTop - 0.012, zf);                     // dintel
  B.box(dark, x0 + 0.03, binTop - 0.46, zf - 0.022, x1 - 0.03, binTop - 0.06, zf - 0.019);
  // puerta rebatible (levemente inclinada hacia atrás arriba) con manija negra
  const door = boxMinMax(x0 + 0.035, -0.19, -0.012, x1 - 0.035, 0.19, 0.006);
  door.applyMatrix4(new THREE.Matrix4().makeRotationX(-0.05).setPosition(0, binTop - 0.26, zf));
  B.add(door, ss);
  B.box(plas, x0 + 0.06, binTop - 0.1, zf + 0.004, x1 - 0.06, binTop - 0.075, zf + 0.03);
  B.box(plas, x0 + 0.06, binTop - 0.43, zf - 0.004, x1 - 0.06, binTop - 0.415, zf + 0.012);
  B.add(panelZ(0.16, 0.06, 0, binTop - 0.56, zf + 0.0015), hieloStickerMat());
  B.box(M.rubberBlack, x0 + 0.004, binTop - 0.012, zb + 0.029, x1 - 0.004, binTop, zf - 0.004);   // burlete
  // cabezal
  const hy0 = binTop, hy1 = h;
  B.box(ss, x0, hy0, zb + 0.03, x1, hy1, zf - 0.03);
  B.box(ss, x0, hy1 - 0.12, zf - 0.03, x1, hy1, zf);                                   // franja superior
  B.box(ss, x0, hy0, zf - 0.03, x1, hy0 + 0.06, zf);                                   // zócalo del cabezal
  B.box(ss, x0, hy0 + 0.06, zf - 0.03, x0 + 0.05, hy1 - 0.12, zf);
  B.box(ss, x1 - 0.05, hy0 + 0.06, zf - 0.03, x1, hy1 - 0.12, zf);
  B.box(dark, x0 + 0.05, hy0 + 0.06, zf - 0.05, x1 - 0.05, hy1 - 0.12, zf - 0.03);     // cavidad
  const nL = Math.max(5, Math.round((hy1 - 0.12 - hy0 - 0.06) / 0.032));
  for (let i = 0; i < nL; i++) {   // persianas de la rejilla
    const y = hy0 + 0.07 + (i * (hy1 - 0.12 - hy0 - 0.08)) / (nL - 1);
    const g = boxMinMax(x0 + 0.05, -0.008, -0.012, x1 - 0.05, 0.008, 0.012);
    g.applyMatrix4(new THREE.Matrix4().makeRotationX(0.5).setPosition(0, y, zf - 0.016));
    B.add(g, M.steelGrey);
  }
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) {   // ranuras laterales
    const y = hy0 + 0.12 + i * 0.045, xs = s < 0 ? x0 - 0.002 : x1;
    B.box(dark, xs, y, zb + 0.15, xs + 0.002, y + 0.012, zf - 0.15);
  }
  // panel de control: placa negra con LEDs y botones
  B.box(plas, -0.16, hy1 - 0.1, zf, 0.16, hy1 - 0.035, zf + 0.008);
  [[0x22ff66, -0.12], [0x3fa9ff, -0.09], [0xffb020, -0.06]].forEach(([c, x]) => FX.add(cylZ(0.0045, 0.004, x, hy1 - 0.068, zf + 0.009, 10), glowMat(c, 3.2)));
  for (const x of [0.06, 0.11]) B.add(cylZ(0.011, 0.008, x, hy1 - 0.068, zf + 0.011, 12), M.steelGrey);
  B.box(dark, -0.03, hy1 - 0.075, zf + 0.0085, 0.03, hy1 - 0.06, zf + 0.009);
  // caños de agua / desagote atrás
  for (const [px, col] of [[x0 + 0.12, M.plasticWhite], [x0 + 0.2, M.plasticWhite], [x1 - 0.15, M.rubberBlack]]) {
    B.add(cylY(0.011, 0.011, hy0 + 0.15, px, 0.02, zb + 0.012, 8), col);
  }
  group.add(B.build('maquinaHielo'), FX.build('maquinaHielo-led'));
  group.userData = { type: 'iceMachine', size: { w, h, d }, binTop };
  return group;
}

// =====================================================================
// 8. FREEZER HORIZONTAL "HIELO"
// =====================================================================
function drawIceArt(ctx, W, H, label, seed, side) {
  const r = rng(seed);
  ctx.fillStyle = '#f4f5f3'; ctx.fillRect(0, 0, W, H);
  // banda azul inferior con degradé
  const g = ctx.createLinearGradient(0, H * 0.55, 0, H);
  g.addColorStop(0, 'rgba(25,118,210,0)'); g.addColorStop(0.35, 'rgba(25,118,210,0.75)'); g.addColorStop(1, '#0d47a1');
  ctx.fillStyle = g; ctx.fillRect(0, H * 0.55, W, H * 0.45);
  // cubitos de hielo
  const cube = (x, y, s, a) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    const cg = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
    cg.addColorStop(0, 'rgba(225,245,255,0.95)'); cg.addColorStop(0.5, 'rgba(120,195,240,0.85)'); cg.addColorStop(1, 'rgba(30,120,200,0.9)');
    ctx.fillStyle = cg; rrect(ctx, -s / 2, -s / 2, s, s, s * 0.22); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = Math.max(2, s * 0.05); rrect(ctx, -s / 2, -s / 2, s, s, s * 0.22); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); ctx.ellipse(-s * 0.18, -s * 0.2, s * 0.16, s * 0.07, -0.6, 0, TAU); ctx.fill();
    ctx.restore();
  };
  const n = side ? 7 : 12;
  for (let i = 0; i < n; i++) {
    const s = H * (0.13 + r() * 0.12);
    cube(W * (0.06 + r() * 0.88), H * (0.62 + r() * 0.3), s, (r() - 0.5) * 1.2);
  }
  for (let i = 0; i < (side ? 3 : 5); i++) cube(W * (0.04 + r() * 0.92), H * (0.08 + r() * 0.2), H * (0.08 + r() * 0.06), r() * 1.5);
  // palabra grande
  const text = String(label || 'HIELO').toUpperCase();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const px = fitText(ctx, text, '900', F_BLACK, W * (side ? 0.82 : 0.8), H * (side ? 0.28 : 0.42));
  const ty = H * (side ? 0.4 : 0.38);
  ctx.lineJoin = 'round';
  ctx.lineWidth = px * 0.16; ctx.strokeStyle = '#0d47a1'; ctx.strokeText(text, W / 2 + px * 0.04, ty + px * 0.05);
  ctx.lineWidth = px * 0.1; ctx.strokeStyle = '#ffffff'; ctx.strokeText(text, W / 2, ty);
  const tg = ctx.createLinearGradient(0, ty - px / 2, 0, ty + px / 2);
  tg.addColorStop(0, '#42a5f5'); tg.addColorStop(1, '#0d47a1');
  ctx.fillStyle = tg; ctx.fillText(text, W / 2, ty);
  if (!side) {
    ctx.fillStyle = '#ffffff';
    fitText(ctx, 'BOLSAS DE 2 KG Y 4 KG', '800', F_SANS, W * 0.6, H * 0.075);
    ctx.fillText('BOLSAS DE 2 KG Y 4 KG', W / 2, H * 0.9);
  }
}
/**
 * Freezer horizontal blanco para vender hielo, con tapa, gráfica azul de cubitos y la palabra
 * label grande, manija, cerradura, rejilla del compresor y ruedas. Largo en X, frente +Z.
 */
export function makeIceChest(M, { w = 1.3, d = 0.7, h = 0.92, label = 'HIELO', seed = 6 } = {}) {
  M = safeM(M);
  const group = new THREE.Group();
  group.name = 'freezerHielo';
  const B = new Batcher();
  const white = stdMat('freezer:esmalte', { color: 0xf4f5f3, roughness: 0.3, metalness: 0.05 });
  const grey = paintMat(0x8d9399, 0.5, 0.1);
  const casterH = 0.07, lidH = 0.075, bodyH = h - casterH - lidH;
  const yb = casterH, yl = h - lidH;
  const body = new RoundedBoxGeometry(w, bodyH, d, 2, Math.min(0.035, bodyH / 4, d / 4));
  body.translate(0, yb + bodyH / 2, 0);
  B.add(worldUV(body), white);
  const lid = new RoundedBoxGeometry(w + 0.01, lidH, d + 0.01, 2, Math.min(0.03, lidH / 2.5));
  lid.translate(0, yl + lidH / 2 + 0.002, 0);
  B.add(worldUV(lid), white);
  B.box(M.rubberBlack, -w / 2 + 0.01, yl - 0.004, -d / 2 + 0.01, w / 2 - 0.01, yl + 0.004, d / 2 - 0.01);   // burlete
  B.box(grey, -w / 2 + 0.006, yb - 0.012, -d / 2 + 0.006, w / 2 - 0.006, yb + 0.035, d / 2 - 0.006);      // base plástica
  // manija y cerradura
  B.box(grey, -0.14, yl - 0.012, d / 2 + 0.002, 0.14, yl + 0.03, d / 2 + 0.032);
  B.box(grey, -0.14, yl - 0.012, d / 2 + 0.002, 0.14, yl - 0.004, d / 2 + 0.05);
  B.add(cylZ(0.012, 0.012, w / 2 - 0.15, yl - 0.05, d / 2 + 0.004, 12), M.chrome);
  // rejilla del compresor (lateral derecho)
  for (let i = 0; i < 6; i++) B.box(M.plasticBlack, w / 2, yb + 0.05 + i * 0.022, -d / 2 + 0.12, w / 2 + 0.004, yb + 0.062 + i * 0.022, d / 2 - 0.25);
  // ruedas
  for (const px of [-w / 2 + 0.09, w / 2 - 0.09]) for (const pz of [-d / 2 + 0.09, d / 2 - 0.09]) {
    B.add(cylX(0.028, 0.022, px, 0.028, pz, 12), M.rubberBlack);
    B.box(M.steelGrey, px - 0.016, 0.028, pz - 0.006, px + 0.016, yb - 0.012, pz + 0.006);
  }
  // gráficas: frente (grande) y laterales
  const fw = w - 0.07, fh = bodyH - 0.1;
  const fpx = 1024, fhp = clamp(Math.round((fpx * fh) / fw / 4) * 4, 128, 1024);
  const front = canvasTex(`freezer:frente:${label}:${seed}:${fhp}`, fpx, fhp, (ctx, W, H) => drawIceArt(ctx, W, H, label, seed, false));
  const sideT = canvasTex(`freezer:lado:${label}:${seed}`, 512, 512, (ctx, W, H) => drawIceArt(ctx, W, H, label, seed + 7, true));
  const frontM = cached(_mat, front.uuid, () => new THREE.MeshStandardMaterial({ map: front, roughness: 0.32, metalness: 0.02, name: 'freezer:frente' }));
  const sideM = cached(_mat, sideT.uuid, () => new THREE.MeshStandardMaterial({ map: sideT, roughness: 0.32, metalness: 0.02, name: 'freezer:lado' }));
  B.add(panelZ(fw, fh, 0, yb + bodyH / 2 + 0.01, d / 2 + 0.0015), frontM);
  const back = panelZ(fw, fh, 0, yb + bodyH / 2 + 0.01, 0); back.rotateY(PI); back.translate(0, 0, -d / 2 - 0.0015);
  B.add(back, frontM);
  for (const s of [-1, 1]) {
    const sw = Math.min(d - 0.1, bodyH - 0.1);
    const g = panelZ(sw, sw, 0, yb + bodyH / 2 + 0.01, 0);
    g.rotateY(s * PI / 2);
    g.translate(s * (w / 2 + 0.0015), 0, 0);
    B.add(g, sideM);
  }
  group.add(B.build('freezerHielo'));
  group.userData = { type: 'iceChest', size: { w, h, d }, label };
  return group;
}

// =====================================================================
// 9. MESADA DE ACERO INOXIDABLE (opcional con heladera bajo mesada)
// =====================================================================
function thermoMat(text = '3°C') {
  return cached(_mat, 'termometro:' + text, () => {
    const tex = canvasTex('termometro:' + text, 128, 48, (ctx, W, H) => {
      ctx.fillStyle = '#050505'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ff3b2f'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(H * 0.7)}px "Courier New", monospace`;
      ctx.fillText(text, W / 2, H * 0.55);
    });
    const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.6, roughness: 0.3 });
    m.name = 'termometro:' + text;
    return m;
  });
}
/** Patas tubulares con pie regulable (agrega al lote). */
function ssLegs(B, ss, pts, y1, r = 0.02) {
  for (const [px, pz] of pts) {
    B.add(cylY(r * 1.1, r * 0.7, 0.04, px, 0, pz, 10), ss);
    B.add(cylY(r, r, y1 - 0.04, px, 0.04, pz, 12), ss);
  }
}
/**
 * Mesada de acero inoxidable: tapa de 4 cm con canto, patas tubulares, estante inferior
 * (undershelf), zócalo trasero opcional (backsplash) o heladera bajo mesada (fridge).
 */
export function makeStainlessCounter(M, { length = 1.4, depth = 0.7, h = 0.9, undershelf = true, backsplash = false, fridge = false } = {}) {
  M = safeM(M);
  const group = new THREE.Group();
  group.name = 'mesadaInox';
  const B = new Batcher(), FX = new Batcher({ cast: false, receive: false });
  const ss = M.stainless;
  const L = length, D = depth, hx = L / 2, hz = D / 2;
  B.box(ss, -hx, h - 0.04, -hz, hx, h, hz);
  B.box(ss, -hx, h - 0.05, hz - 0.012, hx, h - 0.04, hz);            // canto frontal
  B.box(ss, -hx, h - 0.05, -hz, -hx + 0.012, h - 0.04, hz);
  B.box(ss, hx - 0.012, h - 0.05, -hz, hx, h - 0.04, hz);
  if (backsplash) {
    B.box(ss, -hx, h, -hz, hx, h + 0.12, -hz + 0.012);
    B.box(ss, -hx, h + 0.12, -hz, hx, h + 0.126, -hz + 0.03);
  }
  if (fridge) {
    B.box(ss, -hx + 0.005, 0.12, -hz + 0.01, hx - 0.005, h - 0.05, hz - 0.03);
    B.box(M.blackPaint, -hx + 0.01, 0.13, hz - 0.032, hx - 0.01, h - 0.06, hz - 0.028);
    const n = L >= 1.8 ? 3 : L >= 1.0 ? 2 : 1, dw = (L - 0.03 - 0.008 * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
      const a = -hx + 0.015 + i * (dw + 0.008), b = a + dw;
      B.box(ss, a, 0.2, hz - 0.028, b, h - 0.065, hz - 0.004);
      B.box(M.chrome, (a + b) / 2 - 0.15, h - 0.13, hz + 0.012, (a + b) / 2 + 0.15, h - 0.115, hz + 0.022);
      for (const xx of [(a + b) / 2 - 0.13, (a + b) / 2 + 0.13]) B.box(M.chrome, xx - 0.006, h - 0.128, hz - 0.004, xx + 0.006, h - 0.117, hz + 0.012);
    }
    for (let i = 0; i < 4; i++) B.box(M.plasticBlack, -hx + 0.03, 0.135 + i * 0.015, hz - 0.028, hx - 0.03, 0.142 + i * 0.015, hz - 0.012);   // rejilla
    B.box(M.plasticBlack, hx - 0.12, h - 0.085, hz - 0.004, hx - 0.03, h - 0.055, hz + 0.004);
    FX.add(panelZ(0.06, 0.02, hx - 0.075, h - 0.07, hz + 0.0045), thermoMat('3°C'));
    ssLegs(B, ss, [[-hx + 0.06, -hz + 0.06], [hx - 0.06, -hz + 0.06], [-hx + 0.06, hz - 0.08], [hx - 0.06, hz - 0.08]], 0.12, 0.022);
  } else {
    const lp = [[-hx + 0.04, -hz + 0.04], [hx - 0.04, -hz + 0.04], [-hx + 0.04, hz - 0.04], [hx - 0.04, hz - 0.04]];
    ssLegs(B, ss, lp, h - 0.05);
    if (undershelf) {
      B.box(ss, -hx + 0.03, 0.17, -hz + 0.03, hx - 0.03, 0.19, hz - 0.03);
      B.box(ss, -hx + 0.03, 0.15, hz - 0.042, hx - 0.03, 0.19, hz - 0.03);
      B.box(ss, -hx + 0.03, 0.15, -hz + 0.03, hx - 0.03, 0.19, -hz + 0.042);
    } else {
      for (const z of [-hz + 0.04, hz - 0.04]) B.add(cylX(0.014, L - 0.08, 0, 0.2, z, 10), ss);
    }
  }
  group.add(B.build('mesadaInox'), FX.build('mesadaInox-display'));
  group.userData = { type: 'counterSS', size: { w: L, h, d: D }, topY: h };
  return group;
}

// =====================================================================
// 10. LÍNEA DE COCCIÓN BAJO CAMPANA
// =====================================================================
function baffleMat() {   // filtros baffle (textura = 0,5 m de ancho, v 0..1 en la altura del filtro)
  return cached(_mat, 'campana:filtros', () => {
    const tex = canvasTex('campana:filtros', 256, 128, (ctx, W, H) => {
      ctx.fillStyle = '#9ea3a8'; ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 10; i++) {
        const x = 10 + i * ((W - 20) / 10);
        const g = ctx.createLinearGradient(x, 0, x + (W - 20) / 10, 0);
        g.addColorStop(0, '#5f656b'); g.addColorStop(0.45, '#d9dde0'); g.addColorStop(1, '#6d7379');
        ctx.fillStyle = g; ctx.fillRect(x, 8, (W - 20) / 10 - 2, H - 16);
      }
      ctx.strokeStyle = '#4a4f54'; ctx.lineWidth = 6; ctx.strokeRect(3, 3, W - 6, H - 6);
    }, { repeat: true });
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.38, metalness: 0.85 });
    m.name = 'campana:filtros';
    return m;
  });
}
/**
 * Línea de cocción: plancha, anafe de 4 hornallas con rejas, freidora doble con canastos y
 * espacio de apoyo, inoxidable sobre patas. Campana inoxidable (1,9 a 2,4 m, 0,2 más larga)
 * con filtros, tira LED (ledCool) y conducto hasta ceilingH. Largo en X, frente +Z, pared en −Z.
 */
export function makeCookLine(M, { length = 2.6, depth = 0.75, ceilingH = 2.8 } = {}) {
  M = safeM(M);
  const group = new THREE.Group();
  group.name = 'lineaCoccion';
  const B = new Batcher(), FX = new Batcher({ cast: false, receive: false });
  const ss = M.stainless, iron = M.steelBlack, knobM = M.plasticBlack;
  const L = length, D = depth, hx = L / 2, zb = -D / 2, zf = D / 2, top = 0.9;
  const griddle = stdMat('cocina:plancha', { color: 0x2a2a2a, roughness: 0.42, metalness: 0.85 });
  const oil = stdMat('cocina:aceite', { color: 0x8a5a14, roughness: 0.06, metalness: 0.1 });
  // reparto del largo: plancha, anafe, freidora, apoyo
  let widths = [0.8, 0.8, 0.6];
  let rest = L - 2.2;
  if (rest < 0.2) { const k = (L - Math.max(0, rest)) / 2.2; widths = widths.map((v) => v * Math.min(1, k)); rest = Math.max(0, L - widths.reduce((a, b) => a + b, 0)); }
  const units = [['plancha', widths[0]], ['anafe', widths[1]], ['freidora', widths[2]]];
  if (rest > 0.05) units.push(['apoyo', rest]);
  // base continua sobre patas + panel de comandos
  B.box(ss, -hx, 0.15, zb, hx, top - 0.06, zf - 0.05);
  B.box(ss, -hx, top - 0.16, zf - 0.05, hx, top - 0.04, zf - 0.02);
  ssLegs(B, ss, [[-hx + 0.05, zb + 0.05], [hx - 0.05, zb + 0.05], [-hx + 0.05, zf - 0.1], [hx - 0.05, zf - 0.1], [0, zb + 0.05], [0, zf - 0.1]], 0.15, 0.024);
  B.box(ss, -hx + 0.02, 0.2, zb + 0.03, hx - 0.02, 0.22, zf - 0.08);                // estante inferior
  const knob = (x) => { B.add(cylZ(0.022, 0.026, x, top - 0.1, zf - 0.007, 14), knobM); B.add(cylZ(0.006, 0.004, x, top - 0.1, zf + 0.007, 6), M.chrome); };
  let x = -hx;
  for (const [type, uw] of units) {
    const a = x, b = x + uw, c = (a + b) / 2;
    if (type === 'plancha') {
      B.box(ss, a, top - 0.06, zb, b, top - 0.012, zf - 0.02);
      B.box(griddle, a + 0.03, top - 0.012, zb + 0.08, b - 0.03, top, zf - 0.08);
      B.box(ss, a + 0.03, top - 0.03, zf - 0.08, b - 0.03, top - 0.005, zf - 0.04);   // canaleta de grasa
      B.box(ss, a, top - 0.012, zb, b, top + 0.1, zb + 0.08);                          // salpicadero
      for (const xs of [a + 0.015, b - 0.015]) B.add(prism([[zb + 0.08, top - 0.012], [zb + 0.08, top + 0.1], [zf - 0.1, top + 0.02], [zf - 0.1, top - 0.012]], 'x', xs - 0.006, xs + 0.006), ss);
      B.box(ss, a + 0.05, 0.3, zf - 0.05, a + 0.25, 0.4, zf - 0.02);                    // cajón de grasa
      knob(c - 0.15); knob(c + 0.15);
    } else if (type === 'anafe') {
      B.box(ss, a, top - 0.06, zb, b, top - 0.03, zf - 0.02);
      B.box(ss, a, top - 0.03, zb, b, top + 0.08, zb + 0.05);
      const bz = [zb + 0.22, zf - 0.22], bxs = [a + uw * 0.27, b - uw * 0.27];
      for (const bx of bxs) for (const bzz of bz) {
        B.add(cylY(0.075, 0.07, 0.012, bx, top - 0.03, bzz, 18), iron);
        B.add(cylY(0.04, 0.035, 0.025, bx, top - 0.03, bzz, 14), iron);
      }
      for (const [ga, gb] of [[a + 0.01, c - 0.005], [c + 0.005, b - 0.01]]) {     // rejas de fundición
        const y0 = top - 0.01, y1 = top + 0.012;
        B.box(iron, ga, y0, zb + 0.06, ga + 0.018, y1, zf - 0.05);
        B.box(iron, gb - 0.018, y0, zb + 0.06, gb, y1, zf - 0.05);
        B.box(iron, ga, y0, zb + 0.06, gb, y1, zb + 0.078);
        B.box(iron, ga, y0, zf - 0.068, gb, y1, zf - 0.05);
        for (let i = 1; i < 4; i++) { const xx = lerp(ga, gb, i / 4); B.box(iron, xx - 0.007, y0 + 0.002, zb + 0.07, xx + 0.007, y1, zf - 0.06); }
        for (const zz of [lerp(zb + 0.06, zf - 0.05, 1 / 3), lerp(zb + 0.06, zf - 0.05, 2 / 3)]) B.box(iron, ga, y0 + 0.004, zz - 0.007, gb, y1 - 0.002, zz + 0.007);
      }
      // olla tapada y sartén
      B.add(cylY(0.13, 0.13, 0.2, bxs[0], top + 0.012, bz[0], 24), ss);
      B.add(cylY(0.133, 0.133, 0.012, bxs[0], top + 0.19, bz[0], 24, true), ss);
      B.add(cylY(0.134, 0.12, 0.018, bxs[0], top + 0.212, bz[0], 24), ss);
      B.add(cylY(0.018, 0.014, 0.025, bxs[0], top + 0.23, bz[0], 10), knobM);
      for (const s of [-1, 1]) B.box(knobM, bxs[0] + s * 0.13 - 0.015, top + 0.16, bz[0] - 0.02, bxs[0] + s * 0.13 + 0.015, top + 0.178, bz[0] + 0.02);
      B.add(cylY(0.11, 0.125, 0.045, bxs[1], top + 0.012, bz[1], 20), iron);
      B.add(boxBetween([bxs[1] + 0.1, top + 0.05, bz[1] + 0.06], [bxs[1] + 0.3, top + 0.07, bz[1] + 0.17], 0.025, 0.012), knobM);
      for (const xx of [a + uw * 0.15, a + uw * 0.38, b - uw * 0.38, b - uw * 0.15]) knob(xx);
    } else if (type === 'freidora') {
      const wellW = (uw - 0.09) / 2;
      B.box(ss, a, top - 0.03, zb, b, top, zb + 0.1);                                  // chimenea trasera
      B.box(ss, a, top, zb, b, top + 0.12, zb + 0.06);
      B.box(M.blackPaint, a + 0.03, top + 0.06, zb + 0.06, b - 0.03, top + 0.1, zb + 0.062);
      B.box(ss, a, top - 0.03, zf - 0.1, b, top, zf - 0.02);
      B.box(ss, a, top - 0.03, zb + 0.1, a + 0.03, top, zf - 0.1);
      B.box(ss, b - 0.03, top - 0.03, zb + 0.1, b, top, zf - 0.1);
      B.box(ss, c - 0.015, top - 0.03, zb + 0.1, c + 0.015, top, zf - 0.1);
      for (const wx of [a + 0.03 + wellW / 2, b - 0.03 - wellW / 2]) {
        // cuba: aceite unos 4 cm bajo el borde, paredes interiores
        B.box(oil, wx - wellW / 2, top - 0.06, zb + 0.1, wx + wellW / 2, top - 0.042, zf - 0.1);
        B.box(ss, wx - wellW / 2, top - 0.06, zb + 0.1, wx + wellW / 2, top, zb + 0.104);
        B.box(ss, wx - wellW / 2, top - 0.06, zf - 0.104, wx + wellW / 2, top, zf - 0.1);
        B.box(ss, wx - wellW / 2, top - 0.06, zb + 0.1, wx - wellW / 2 + 0.004, top, zf - 0.1);
        B.box(ss, wx + wellW / 2 - 0.004, top - 0.06, zb + 0.1, wx + wellW / 2, top, zf - 0.1);
        // canasto colgado escurriendo (marco de alambre + mango)
        const bw = wellW - 0.03, bd = 0.28, by = top + 0.05, bzz = zb + 0.26;
        const fr = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        for (let i = 0; i < 4; i++) {
          const p = fr[i], q = fr[(i + 1) % 4];
          B.add(cylBetween([wx + (p[0] * bw) / 2, by + 0.12, bzz + (p[1] * bd) / 2], [wx + (q[0] * bw) / 2, by + 0.12, bzz + (q[1] * bd) / 2], 0.003, 4), M.chrome);
          B.add(cylBetween([wx + (p[0] * bw) / 2, by, bzz + (p[1] * bd) / 2], [wx + (q[0] * bw) / 2, by, bzz + (q[1] * bd) / 2], 0.003, 4), M.chrome);
          B.add(cylBetween([wx + (p[0] * bw) / 2, by, bzz + (p[1] * bd) / 2], [wx + (p[0] * bw) / 2, by + 0.12, bzz + (p[1] * bd) / 2], 0.003, 4), M.chrome);
        }
        for (let k = 1; k < 6; k++) B.add(cylBetween([wx - bw / 2, by, bzz - bd / 2 + (k * bd) / 6], [wx + bw / 2, by, bzz - bd / 2 + (k * bd) / 6], 0.002, 4), M.chrome);
        B.add(cylBetween([wx, by + 0.11, bzz + bd / 2], [wx, by + 0.2, bzz + bd / 2 + 0.22], 0.007, 8), M.chrome);
        B.add(cylBetween([wx, by + 0.2, bzz + bd / 2 + 0.22], [wx, by + 0.23, bzz + bd / 2 + 0.33], 0.014, 10), knobM);
        knob(wx);
      }
    } else {
      B.box(ss, a, top - 0.06, zb, b, top, zf - 0.02);
      B.box(ss, a, top, zb, b, top + 0.1, zb + 0.012);
      if (uw > 0.3) B.box(M.plasticWhite, c - 0.16, top, -0.05 - 0.12, c + 0.16, top + 0.015, -0.05 + 0.12);   // tabla de picar
    }
    x = b;
  }
  // --- campana
  const hy0 = 1.9, hy1 = 2.4, hL = L + 0.2, x0 = -hL / 2, x1 = hL / 2;
  const hzb = zb, hzf = zb + D + 0.25;
  const slope = 0.25, skirtTop = 2.05, t = 0.012;
  B.box(ss, x0, hy0, hzf - t, x1, skirtTop, hzf);                                      // faldón frontal
  B.add(prism([[hzf - t, skirtTop], [hzf, skirtTop], [hzf - slope, hy1], [hzf - slope - t, hy1]], 'x', x0, x1), ss);
  B.box(ss, x0, hy1 - t, hzb, x1, hy1, hzf - slope);                                    // techo
  B.box(ss, x0, hy0, hzb, x1, hy1, hzb + t);                                            // espalda
  for (const [xa, xb] of [[x0, x0 + t], [x1 - t, x1]]) B.add(prism([[hzb, hy0], [hzf, hy0], [hzf, skirtTop], [hzf - slope, hy1], [hzb, hy1]], 'x', xa, xb), ss);
  B.box(ss, x0, hy0, hzf - 0.075, x1, hy0 + 0.02, hzf - t);                             // canaleta interior
  const fil = prism([[hzb + 0.03, hy0 + 0.06], [hzb + 0.06, hy0 + 0.04], [hzb + 0.36, hy1 - 0.04], [hzb + 0.33, hy1 - 0.02]], 'x', x0 + t, x1 - t);
  const fuv = fil.attributes.uv, fpos = fil.attributes.position;
  for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fpos.getX(i) / 0.5, (fpos.getY(i) - (hy0 + 0.04)) / (hy1 - hy0 - 0.06));
  B.add(fil, baffleMat());
  B.box(ss, x0 + 0.05, hy0 - 0.012, hzf - 0.07, x1 - 0.05, hy0, hzf - 0.015);                    // perfil de la luminaria
  FX.box(M.ledCool, x0 + 0.07, hy0 - 0.018, hzf - 0.06, x1 - 0.07, hy0 - 0.012, hzf - 0.025);     // tira LED bajo la campana
  // conducto rectangular hasta el cielorraso y varillas de colgado
  if (ceilingH > hy1 + 0.02) {
    B.box(ss, -0.2, hy1, hzb + 0.05, 0.2, ceilingH, hzb + 0.35);
    B.box(ss, -0.23, hy1, hzb + 0.03, 0.23, hy1 + 0.03, hzb + 0.37);
    for (const xx of [x0 + 0.1, x1 - 0.1]) for (const zz of [hzb + 0.1, hzf - slope - 0.1]) B.add(cylY(0.005, 0.005, ceilingH - hy1, xx, hy1, zz, 6), M.steelGrey);
  }
  group.add(B.build('lineaCoccion'), FX.build('lineaCoccion-luz'));
  const lightC = new THREE.Vector3(0, hy0 - 0.02, hzf - 0.0425);
  group.userData = {
    type: 'cookLine', size: { w: L, h: ceilingH, d: D },
    hood: { x0, x1, y0: hy0, y1: hy1, z0: hzb, z1: hzf },
    lights: [{ type: 'rect', center: lightC, w: hL - 0.14, h: 0.035, normal: new THREE.Vector3(0, -1, 0), color: '#e6f2ff' }],
  };
  return group;
}

// =====================================================================
// 11. PILETA DOBLE BACHA CON PRE-LAVADO
// =====================================================================
/** Pileta de acero inoxidable (1 o 2 bachas) con zócalo, patas y grifería pre-lavado con resorte. */
export function makeSink(M, { length = 1.2, depth = 0.6, double = true } = {}) {
  M = safeM(M);
  const group = new THREE.Group();
  group.name = 'pileta';
  const B = new Batcher();
  const ss = M.stainless, chrome = M.chrome;
  const L = length, D = depth, hx = L / 2, zb = -D / 2, zf = D / 2, top = 0.9;
  const n = double ? 2 : 1, side = 0.05, mid = 0.05, front = 0.06, back = 0.1, depthB = 0.25;
  const bw = (L - 2 * side - mid * (n - 1)) / n, bz0 = zb + back, bz1 = zf - front;
  // tapa perforada (marco alrededor de las bachas)
  B.box(ss, -hx, top - 0.04, zb, hx, top, bz0);
  B.box(ss, -hx, top - 0.04, bz1, hx, top, zf);
  const xs = [];
  for (let i = 0; i < n; i++) xs.push(-hx + side + i * (bw + mid));
  B.box(ss, -hx, top - 0.04, bz0, -hx + side, top, bz1);
  B.box(ss, hx - side, top - 0.04, bz0, hx, top, bz1);
  for (let i = 1; i < n; i++) B.box(ss, xs[i] - mid, top - 0.04, bz0, xs[i], top, bz1);
  B.box(ss, -hx, top - 0.06, zf - 0.012, hx, top, zf);                                // canto frontal
  // bachas: fondo + 4 paredes + rejilla de desagüe
  for (const a of xs) {
    const b = a + bw, yB = top - depthB;
    B.box(ss, a, yB, bz0, b, yB + 0.008, bz1);
    B.box(ss, a, yB, bz0, a + 0.008, top - 0.04, bz1);
    B.box(ss, b - 0.008, yB, bz0, b, top - 0.04, bz1);
    B.box(ss, a, yB, bz0, b, top - 0.04, bz0 + 0.008);
    B.box(ss, a, yB, bz1 - 0.008, b, top - 0.04, bz1);
    B.add(cylY(0.045, 0.045, 0.004, (a + b) / 2, yB + 0.008, (bz0 + bz1) / 2, 16), chrome);
    B.add(cylY(0.028, 0.028, 0.002, (a + b) / 2, yB + 0.012, (bz0 + bz1) / 2, 12), M.rubberBlack);
    B.add(cylY(0.025, 0.025, 0.12, (a + b) / 2, yB - 0.12, (bz0 + bz1) / 2, 10), M.plasticWhite);   // sifón
  }
  // zócalo trasero
  B.box(ss, -hx, top, zb, hx, top + 0.2, zb + 0.015);
  B.box(ss, -hx, top + 0.2, zb, hx, top + 0.206, zb + 0.04);
  // patas + estante
  const lp = [[-hx + 0.04, zb + 0.04], [hx - 0.04, zb + 0.04], [-hx + 0.04, zf - 0.04], [hx - 0.04, zf - 0.04]];
  ssLegs(B, ss, lp, top - 0.06);
  B.box(ss, -hx + 0.03, 0.17, zb + 0.03, hx - 0.03, 0.19, zf - 0.03);
  // grifería pre-lavado: mezclador en el zócalo, columna, resorte, manguera y ducha
  const fx = 0, fz = zb + 0.05, my = top + 0.11;
  B.add(cylX(0.016, 0.2, fx, my, fz, 12), chrome);
  for (const s of [-1, 1]) {
    B.add(cylZ(0.012, 0.04, fx + s * 0.1, my, zb + 0.035, 10), chrome);
    B.add(boxBetween([fx + s * 0.1, my, fz + 0.01], [fx + s * 0.1, my + 0.1, fz + 0.02], 0.012, 0.006), chrome);   // manijas tipo palanca
  }
  const riserTop = top + 0.6;
  B.add(cylY(0.013, 0.013, riserTop - my, fx, my, fz, 12), chrome);
  B.add(cylBetween([fx, riserTop - 0.05, fz], [fx, riserTop - 0.05, zb - 0.01], 0.008, 8), chrome);   // brazo a la pared
  B.add(cylZ(0.02, 0.01, fx, riserTop - 0.05, zb - 0.005, 14), chrome);
  const coil = [], turns = 15, coilH = 0.45, R = 0.032;
  for (let i = 0; i <= turns * 10; i++) {
    const t = i / 10;
    coil.push(new THREE.Vector3(fx + Math.cos(t * TAU) * R, riserTop + (t / turns) * coilH, fz + Math.sin(t * TAU) * R));
  }
  B.add(tubePath(coil, 0.0032, 4), chrome);
  const hose = [];
  for (let i = 0; i <= 16; i++) {   // manguera que sale del resorte y baja en arco hacia adelante
    const a = (i / 16) * PI;
    hose.push(new THREE.Vector3(fx, riserTop + coilH + Math.sin(a) * 0.1, fz + 0.1 - Math.cos(a) * 0.1));
  }
  for (let i = 1; i <= 6; i++) hose.push(new THREE.Vector3(fx, riserTop + coilH - i * 0.06, fz + 0.2));
  B.add(tubePath(hose, 0.008, 8), M.plasticBlack);
  B.add(cylY(0.008, 0.008, coilH, fx, riserTop, fz, 8), M.plasticBlack);
  const vy = riserTop + coilH - 0.36;
  B.add(cylY(0.018, 0.02, 0.14, fx, vy - 0.14, fz + 0.2, 12), chrome);
  B.add(cylY(0.021, 0.021, 0.06, fx, vy - 0.1, fz + 0.2, 12), M.rubberBlack);
  B.add(cylY(0.026, 0.02, 0.03, fx, vy - 0.17, fz + 0.2, 12), chrome);
  // canilla con pico giratorio para llenar ollas
  B.add(cylBetween([fx, my + 0.05, fz + 0.01], [fx, my + 0.05, fz + 0.28], 0.009, 8), chrome);
  B.add(cylBetween([fx, my + 0.05, fz + 0.28], [fx, my - 0.02, fz + 0.3], 0.009, 8), chrome);
  group.add(B.build('pileta'));
  group.userData = { type: 'sink', size: { w: L, h: riserTop + coilH + 0.11, d: D }, bowls: n };
  return group;
}

// =====================================================================
// 12. HELADERA VERTICAL INOXIDABLE DE COCINA
// =====================================================================
/** Heladera vertical inoxidable de 1 puerta (gastronómica) con rejilla superior y display. */
export function makeKitchenFridge(M, { w = 0.7, d = 0.75, h = 2.0 } = {}) {
  M = safeM(M);
  const group = new THREE.Group();
  group.name = 'heladeraCocina';
  const B = new Batcher(), FX = new Batcher({ cast: false, receive: false });
  const ss = M.stainless, hx = w / 2, zb = -d / 2, zf = d / 2;
  const legH = 0.12, topP = 0.17;
  B.box(ss, -hx, legH, zb, hx, h, zf - 0.05);
  B.box(M.blackPaint, -hx + 0.01, legH + 0.02, zf - 0.052, hx - 0.01, h - topP, zf - 0.048);   // burlete
  B.box(ss, -hx + 0.004, legH + 0.03, zf - 0.048, hx - 0.004, h - topP - 0.008, zf);           // puerta
  B.box(ss, -hx + 0.03, legH + 0.06, zf - 0.001, hx - 0.03, h - topP - 0.04, zf + 0.002);       // contrapuerta estampada
  B.box(ss, -hx, h - topP, zf - 0.05, hx, h, zf);                                               // panel superior
  for (let i = 0; i < 8; i++) B.box(M.blackPaint, -hx + 0.06, h - topP + 0.025 + i * 0.016, zf, hx - 0.18, h - topP + 0.033 + i * 0.016, zf + 0.002);
  B.box(M.plasticBlack, hx - 0.15, h - topP + 0.05, zf, hx - 0.04, h - topP + 0.1, zf + 0.006);
  FX.add(panelZ(0.08, 0.03, hx - 0.095, h - topP + 0.075, zf + 0.0065), thermoMat('2°C'));
  // manija vertical con soportes y bisagras
  const mx = hx - 0.05;
  B.add(cylY(0.013, 0.013, 0.7, mx, 0.85, zf + 0.045, 12), ss);
  for (const yy of [0.88, 1.52]) B.add(cylBetween([mx, yy, zf], [mx, yy, zf + 0.045], 0.01, 8), ss);
  for (const yy of [legH + 0.04, h - topP - 0.06]) B.box(M.steelGrey, -hx - 0.006, yy, zf - 0.04, -hx + 0.012, yy + 0.06, zf + 0.004);
  ssLegs(B, ss, [[-hx + 0.05, zb + 0.05], [hx - 0.05, zb + 0.05], [-hx + 0.05, zf - 0.1], [hx - 0.05, zf - 0.1]], legH, 0.022);
  group.add(B.build('heladeraCocina'), FX.build('heladeraCocina-display'));
  group.userData = { type: 'kitchenFridge', size: { w, h, d } };
  return group;
}

// =====================================================================
// 15. PIZARRA (caballete de dos caras o cuadro de pared)
// =====================================================================
/** Dibuja la pizarra con look de tiza (fondo con borrones, título ámbar, renglones blancos). */
function drawChalk(ctx, W, H, title, lines, seed) {
  const r = rng(seed);
  ctx.fillStyle = '#1e2723'; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 26; i++) {   // borrones de tiza vieja
    const x = r() * W, y = r() * H, rad = W * (0.05 + r() * 0.22);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(220,230,225,${0.025 + r() * 0.045})`); g.addColorStop(1, 'rgba(220,230,225,0)');
    ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  ctx.strokeStyle = 'rgba(230,235,230,0.05)'; ctx.lineWidth = W * 0.06; ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) { ctx.beginPath(); const y = r() * H; ctx.moveTo(r() * W * 0.3, y); ctx.lineTo(W * (0.6 + r() * 0.4), y + (r() - 0.5) * H * 0.15); ctx.stroke(); }
  grain(ctx, W, H, 12, seed + 3);
  // texto en una capa aparte para "comerlo" con grano de tiza
  const tc = newCanvas(W, H), t = tc.getContext('2d');
  t.textBaseline = 'middle'; t.lineJoin = 'round';
  const m = W * 0.08;
  const ttl = String(title || '').toUpperCase();
  const tPx = fitText(t, ttl || ' ', '700', F_CHALK, W - 2 * m, H * 0.12);
  t.textAlign = 'center'; t.fillStyle = '#ffc04d';
  t.fillText(ttl, W / 2, m + tPx * 0.6);
  t.strokeStyle = '#ffc04d'; t.lineWidth = Math.max(2, tPx * 0.06); t.lineCap = 'round';
  t.beginPath();
  const uy = m + tPx * 1.25;
  for (let x = W * 0.22; x <= W * 0.78; x += 6) { const y = uy + Math.sin(x * 0.09) * tPx * 0.05; if (x === W * 0.22) t.moveTo(x, y); else t.lineTo(x, y); }
  t.stroke();
  for (const sx of [W * 0.14, W * 0.86]) {   // estrellitas
    t.save(); t.translate(sx, m + tPx * 0.6); t.beginPath();
    for (let k = 0; k < 5; k++) { const a = (k * 4 * PI) / 5 - PI / 2; t.lineTo(Math.cos(a) * tPx * 0.22, Math.sin(a) * tPx * 0.22); }
    t.closePath(); t.stroke(); t.restore();
  }
  const L = (lines || []).map((s) => String(s));
  const y0 = uy + tPx * 0.55, avail = H - y0 - m * 0.8;
  if (L.length) {
    const lh = Math.min(H * 0.12, avail / L.length);
    let px = Math.floor(lh * 0.66);
    t.font = `700 ${px}px ${F_CHALK}`;
    let widest = 0;
    for (const s of L) widest = Math.max(widest, t.measureText('• ' + s).width);
    if (widest > W - 2 * m) px = Math.max(8, Math.floor((px * (W - 2 * m)) / widest));
    t.font = `700 ${px}px ${F_CHALK}`;
    t.textAlign = 'left'; t.fillStyle = '#f6f3ea';
    L.forEach((s, i) => t.fillText('• ' + s, m, y0 + lh * (i + 0.5)));
  }
  t.globalCompositeOperation = 'destination-out';   // grano de tiza
  for (let i = 0; i < W * H * 0.05; i++) { t.fillStyle = `rgba(0,0,0,${0.25 + r() * 0.6})`; t.fillRect(r() * W, r() * H, 1 + r() * 1.5, 1 + r() * 1.5); }
  t.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.93; ctx.drawImage(tc, 0, 0); ctx.globalAlpha = 1;
}
/**
 * Pizarra con look de tiza. style 'aframe' = caballete de madera de dos caras (huella w × ~0,45);
 * 'wall' = cuadro de pared con marco (origen = centro del borde inferior; subirlo con position.y).
 * userData.setText(title, lines) redibuja la pizarra.
 */
export function makeChalkboard(M, { w = 0.6, h = 0.9, style = 'aframe', title = 'HOY', lines = ['Lomito completo', 'Hamburguesa con papas', 'Empanadas x docena', 'Pancho + gaseosa', 'HIELO 2 kg y 4 kg'] } = {}) {
  M = safeM(M);
  const group = new THREE.Group();
  group.name = 'pizarra';
  const B = new Batcher();
  const wood = M.woodRustic;
  const fr = 0.045, bw = w - 2 * fr, bh = h - 2 * fr;
  const W = 512, Hp = clamp(Math.round((512 * bh) / bw / 4) * 4, 256, 1024);
  const canvas = newCanvas(W, Hp);
  const tex = toTexture(canvas);
  const seed = 1 + Math.floor(w * 100 + h * 10);
  drawChalk(canvas.getContext('2d'), canvas.width, canvas.height, title, lines, seed);
  const boardM = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0 });
  boardM.name = 'pizarra:tiza';
  const panel = (F, back) => {   // marco + tablero + cara de tiza (en coords del panel, cara hacia +Z)
    const add = (g, m) => B.add(xf(g, F), m);
    add(boxUV(-w / 2, 0, -0.012, -w / 2 + fr, h, 0.012, 0, 0, true), wood);
    add(boxUV(w / 2 - fr, 0, -0.012, w / 2, h, 0.012, 1, 0, true), wood);
    add(boxUV(-w / 2 + fr, h - fr, -0.012, w / 2 - fr, h, 0.012, 0, 2), wood);
    add(boxUV(-w / 2 + fr, 0, -0.012, w / 2 - fr, fr, 0.012, 0, 3), wood);
    add(boxUV(-w / 2 + fr, fr, -0.006, w / 2 - fr, h - fr, 0.003), back ? wood : M.blackPaint);
    add(panelZ(bw, bh, 0, h / 2, 0.0045), boardM);
  };
  let footD = 0.03;
  if (style === 'wall') {
    panel(null, false);
  } else {
    const spread = Math.min(0.5, Math.max(0.3, h * 0.5)), a = Math.asin(clamp(spread / 2 / h, 0, 0.6));
    const lift = 0.012 * Math.sin(a) + 0.001;
    panel(new THREE.Matrix4().makeRotationX(-a).setPosition(0, lift, spread / 2), true);
    panel(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(a, PI, 0, 'XYZ')).setPosition(0, lift, -spread / 2), true);
    const ty = h * Math.cos(a) - 0.01;
    B.add(cylX(0.012, w - 0.06, 0, ty, 0, 10), M.steelBlack);                         // bisagra superior
    for (const sx of [-w / 2 + 0.06, w / 2 - 0.06]) {   // cadenitas de seguridad
      B.add(cylBetween([sx, h * 0.42, spread / 2 - 0.42 * h * Math.sin(a)], [sx, h * 0.4, -spread / 2 + 0.42 * h * Math.sin(a)], 0.003, 4), M.steelGrey);
    }
    footD = spread + 0.03;
  }
  group.add(B.build('pizarra'));
  group.userData = {
    type: 'chalkboard', style, size: { w, h, d: footD },
    setText(newTitle = title, newLines = lines) {
      drawChalk(canvas.getContext('2d'), canvas.width, canvas.height, newTitle, newLines, seed);
      tex.needsUpdate = true;
    },
  };
  return group;
}

// =====================================================================
// 16. LETRERO DE NEÓN
// =====================================================================
/**
 * Letrero de neón: tubo luminoso (canvas con trazo grueso + halo sobre transparencia, emisivo
 * fuerte para el bloom) sobre placa de acrílico con separadores. Origen: centro del borde inferior,
 * centrado en profundidad (la cara de pared queda en z = −depth/2).
 */
export function makeNeonSign(M, { text = 'BEBIDAS FRÍAS', color = '#29e7ff', height = 0.32, backing = true } = {}) {
  M = safeM(M);
  const group = new THREE.Group();
  group.name = 'neon';
  const B = new Batcher(), FX = new Batcher({ cast: false, receive: false });
  const str = String(text || ' ');
  const Hp = 256;
  const meas = newCanvas(8, 8).getContext('2d');
  let fpx = Math.round(Hp * 0.5);
  meas.font = `600 ${fpx}px ${F_ROUND}`;
  let tw = meas.measureText(str).width;
  const pad = Hp * 0.32;
  if (tw + 2 * pad > 4096) { fpx = Math.floor((fpx * (4096 - 2 * pad)) / tw); meas.font = `600 ${fpx}px ${F_ROUND}`; tw = meas.measureText(str).width; }
  const Wp = Math.min(4096, Math.max(Hp, Math.ceil((tw + 2 * pad) / 4) * 4));
  const canvas = newCanvas(Wp, Hp), ctx = canvas.getContext('2d');
  const col = css(color);
  ctx.clearRect(0, 0, Wp, Hp);
  ctx.font = `600 ${fpx}px ${F_ROUND}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const cy = Hp * 0.53;
  ctx.shadowColor = col;
  for (const [lw, blur, alpha] of [[0.16, 0.16, 0.55], [0.1, 0.07, 0.9]]) {   // halo
    ctx.globalAlpha = alpha; ctx.shadowBlur = Hp * blur; ctx.lineWidth = fpx * lw; ctx.strokeStyle = col;
    ctx.strokeText(str, Wp / 2, cy);
  }
  ctx.globalAlpha = 1; ctx.shadowBlur = Hp * 0.03; ctx.lineWidth = fpx * 0.065; ctx.strokeStyle = shade(color, 1.35);
  ctx.strokeText(str, Wp / 2, cy);                                                       // tubo
  ctx.shadowBlur = 0; ctx.lineWidth = fpx * 0.025; ctx.strokeStyle = shade(color, 1.8);
  ctx.strokeText(str, Wp / 2, cy);                                                       // núcleo caliente
  const tex = toTexture(canvas);
  const neonM = new THREE.MeshStandardMaterial({ color: 0x000000, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 3.2, transparent: true, depthWrite: false, roughness: 1, metalness: 0 });
  neonM.name = 'neon:tubo';
  const hgt = height, wid = (hgt * Wp) / Hp, D = 0.05;
  const zWall = -D / 2, zPlate0 = zWall + 0.032, zPlate1 = zPlate0 + 0.006;
  if (backing) {
    const acr = stdMat('neon:acrilico', { color: 0xffffff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false });
    const plateW = wid - hgt * 0.25, plateH = hgt * 0.92;
    const plate = new RoundedBoxGeometry(plateW, plateH, zPlate1 - zPlate0, 2, 0.002);
    plate.translate(0, hgt / 2, (zPlate0 + zPlate1) / 2);
    FX.add(worldUV(plate), acr);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      B.add(cylZ(0.008, zPlate0 - zWall, (sx * (plateW - 0.06)) / 2, hgt / 2 + (sy * (plateH - 0.06)) / 2, (zWall + zPlate0) / 2, 12), M.chrome);
      B.add(cylZ(0.01, 0.006, (sx * (plateW - 0.06)) / 2, hgt / 2 + (sy * (plateH - 0.06)) / 2, zPlate1 + 0.003, 12), M.chrome);
    }
    B.box(M.plasticBlack, plateW / 2 - 0.12, hgt * 0.06, zWall, plateW / 2 - 0.04, hgt * 0.06 + 0.05, zPlate0);   // transformador
  }
  FX.add(panelZ(wid, hgt, 0, hgt / 2, zPlate1 + 0.008), neonM);   // después del acrílico: se dibuja encima
  const fx = FX.build('neon-tubo');
  fx.traverse((o) => { if (o.isMesh && o.material === neonM) o.renderOrder = 2; });
  group.add(B.build('neon'), fx);
  group.userData = { type: 'neonSign', lightColor: color, size: { w: wid, h: hgt }, depth: D, center: new THREE.Vector3(0, hgt / 2, zPlate1 + 0.008) };
  return group;
}

// =====================================================================
// 17. CARTEL DE FACHADA RETROILUMINADO (letras corpóreas)
// =====================================================================
function drawLightbox(back, front, title, subtitle) {
  const W = back.width, H = back.height;
  const b = back.getContext('2d'), f = front.getContext('2d');
  const T = String(title || '').toUpperCase(), S = String(subtitle || '').toUpperCase();
  b.fillStyle = '#060606'; b.fillRect(0, 0, W, H);
  f.clearRect(0, 0, W, H);
  const hasSub = S.trim().length > 0;
  const spacing = 'letterSpacing' in f;
  const setSp = (px) => { if (spacing) { f.letterSpacing = `${px}px`; b.letterSpacing = `${px}px`; } };
  const lay = [];
  for (const ctx of [b, f]) { ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; }
  const tSp = Math.round(H * 0.02), sSp = Math.round(H * 0.045);
  setSp(tSp);
  const tPx = fitText(f, T || ' ', '900', F_BLACK, W * 0.9, H * (hasSub ? 0.5 : 0.64));
  lay.push([T, `900 ${tPx}px ${F_BLACK}`, H * (hasSub ? 0.4 : 0.52), tPx, tSp]);
  if (hasSub) {
    setSp(sSp);
    const sPx = fitText(f, S, '700', F_SANS, W * 0.8, H * 0.15);
    lay.push([S, `700 ${sPx}px ${F_SANS}`, H * 0.8, sPx, sSp]);
  }
  for (const [txt, font, y, px, sp] of lay) {
    setSp(sp);
    // panel trasero: halo ámbar alrededor de cada letra
    b.font = font; b.shadowColor = 'rgba(255,170,70,0.95)'; b.shadowBlur = px * 0.35; b.fillStyle = '#3a2410';
    b.fillText(txt, W / 2, y); b.fillText(txt, W / 2, y);
    b.shadowBlur = 0;
    // frente de las letras: blanco cálido con leve degradé
    f.font = font;
    const g = f.createLinearGradient(0, y - px / 2, 0, y + px / 2);
    g.addColorStop(0, '#fff8ea'); g.addColorStop(0.6, '#ffe9c2'); g.addColorStop(1, '#ffcf87');
    f.fillStyle = g; f.fillText(txt, W / 2, y);
  }
}
/**
 * Cartel de fachada: caja negra con letras corpóreas retroiluminadas (dos capas: panel con halo y
 * letras flotando 3 cm delante). userData.setText(title, subtitle) redibuja en vivo.
 * Origen: centro del borde inferior, centrado en profundidad.
 */
export function makeLightboxSign(M, { w = 5.0, h = 0.9, title = 'DISTRIBUIDORA', subtitle = 'BEBIDAS · KIOSCO · HIELO', depth = 0.25 } = {}) {
  M = safeM(M);
  const group = new THREE.Group();
  group.name = 'cartelFachada';
  const B = new Batcher(), FX = new Batcher({ cast: false, receive: false });
  const blk = M.steelBlack;
  const zf = depth / 2;
  B.box(blk, -w / 2, 0, -zf, w / 2, h, zf);
  const t = 0.03;   // marco perimetral
  B.box(blk, -w / 2 - 0.01, 0, zf, w / 2 + 0.01, t, zf + 0.04);
  B.box(blk, -w / 2 - 0.01, h - t, zf, w / 2 + 0.01, h, zf + 0.04);
  B.box(blk, -w / 2 - 0.01, t, zf, -w / 2 + t, h - t, zf + 0.04);
  B.box(blk, w / 2 - t, t, zf, w / 2 + 0.01, h - t, zf + 0.04);
  const pw = w - 2 * t, ph = h - 2 * t;
  const Wp = 2048, Hp = clamp(Math.round((Wp * ph) / pw / 4) * 4, 128, 2048);
  const backC = newCanvas(Wp, Hp), frontC = newCanvas(Wp, Hp);
  drawLightbox(backC, frontC, title, subtitle);
  const backT = toTexture(backC), frontT = toTexture(frontC);
  const backM = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0xffffff, emissiveMap: backT, emissiveIntensity: 1.25, roughness: 0.65, metalness: 0.2 });
  backM.name = 'cartel:panel';
  const lettersM = new THREE.MeshStandardMaterial({ color: 0x141414, map: frontT, emissive: 0xffffff, emissiveMap: frontT, emissiveIntensity: 2.4, alphaTest: 0.5, roughness: 0.4, metalness: 0.1 });
  lettersM.name = 'cartel:letras';
  FX.add(panelZ(pw, ph, 0, h / 2, zf + 0.001), backM);
  FX.add(panelZ(pw, ph, 0, h / 2, zf + 0.03), lettersM);
  group.add(B.build('cartelFachada'), FX.build('cartelFachada-luz'));
  group.userData = {
    type: 'lightboxSign', size: { w, h, d: depth }, title, subtitle, lightColor: '#ffd9a0',
    glow: { w: pw, h: ph, center: new THREE.Vector3(0, h / 2, zf + 0.03), normal: new THREE.Vector3(0, 0, 1) },
    setText(newTitle, newSubtitle) {
      const ud = group.userData;
      if (newTitle !== undefined) ud.title = newTitle;
      if (newSubtitle !== undefined) ud.subtitle = newSubtitle;
      drawLightbox(backC, frontC, ud.title, ud.subtitle);
      backT.needsUpdate = true;
      frontT.needsUpdate = true;
    },
  };
  return group;
}

// =====================================================================
// 18. BARRIL DE ROBLE (opcional mesa de degustación)
// =====================================================================
/** Barrica de roble (duelas con leve variación, zunchos negros, tapón); tableTop agrega tapa redonda de 0,7 m a 1,05 m. */
export function makeBarrel(M, { tableTop = false, seed = 8 } = {}) {
  M = safeM(M);
  const rand = rnd(seed);
  const group = new THREE.Group();
  group.name = 'barril';
  const B = new Batcher();
  const H = 0.95, rB = 0.35, rH = 0.285;
  const prof = (y) => rH + (rB - rH) * (1 - Math.pow((2 * y) / H - 1, 2));
  const oak = cached(_mat, 'barril:roble:' + M.woodRustic.uuid, () => {
    const m = M.woodRustic.clone();
    m.vertexColors = true;
    m.name = 'barril:roble';
    return m;
  });
  // duelas: un torno por duela con color de vértice y UV en metros (veta vertical)
  const nS = 22, staves = [];
  for (let k = 0; k < nS; k++) {
    const dr = rand.range(-0.003, 0.005), yb = rand.range(0, 0.004), yt = H - rand.range(0, 0.004);
    const pts = [];
    for (let i = 0; i <= 12; i++) { const y = lerp(yb, yt, i / 12); pts.push([prof(y) + dr, y]); }
    const phi0 = (k / nS) * TAU, dphi = (TAU / nS) * 0.985;
    const g = lathe(pts, 2, phi0, dphi);
    const tint = rand.range(0.78, 1.06), stain = rand() < 0.25;
    const pos = g.attributes.position, uv = g.attributes.uv;
    const colA = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const wine = stain && y > H * 0.55 ? 0.82 : 1;
      colA[i * 3] = tint; colA[i * 3 + 1] = tint * (wine < 1 ? 0.86 : 0.97); colA[i * 3 + 2] = tint * (wine < 1 ? 0.84 : 0.93);
      uv.setXY(i, y + k * 0.37, uv.getX(i) * dphi * rB + k * 0.11);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colA, 3));
    g.setAttribute('uv1', uv.clone());
    staves.push(g.index ? g.toNonIndexed() : g);
  }
  const stMesh = new THREE.Mesh(mergeGeometries(staves, false), oak);
  stMesh.castShadow = true; stMesh.receiveShadow = true; stMesh.name = 'barril:duelas';
  group.add(stMesh);
  // núcleo oscuro: se ve entre las juntas de las duelas
  B.add(lathe([[0.02, 0.045], [prof(0.045) - 0.008, 0.045], [prof(H / 2) - 0.008, H / 2], [prof(H - 0.045) - 0.008, H - 0.045], [0.02, H - 0.045]], 22), stdMat('barril:interior', { color: 0x2a170b, roughness: 0.9 }));
  // zunchos de hierro (por fuera de la duela más saliente)
  for (const yc of [0.06, 0.17, 0.35, H - 0.35, H - 0.17, H - 0.06]) {
    const y0 = yc - 0.022, y1 = yc + 0.022;
    B.add(lathe([[prof(y0) + 0.006, y0], [prof(y0) + 0.009, y0 + 0.002], [prof(y1) + 0.009, y1 - 0.002], [prof(y1) + 0.006, y1]], 32), M.steelBlack);
  }
  // cabeza (tapa) rebajada con canto de duelas (perfil invertido: normales hacia adentro/arriba)
  const rt = prof(H);
  B.add(lathe([[rt + 0.002, H], [rt - 0.026, H], [rt - 0.028, H - 0.028]], 32), M.woodRustic);
  B.add(cylY(rt - 0.026, rt - 0.026, 0.012, 0, H - 0.04, 0, 32), M.woodRustic);
  B.add(cylZ(0.024, 0.012, 0, H / 2, prof(H / 2) + 0.004, 12), M.woodDark);   // tapón
  let topY = H;
  if (tableTop) {
    B.add(cylY(0.11, 0.11, 1.01 - (H - 0.03), 0, H - 0.03, 0, 20), M.woodDark);
    B.add(cylY(0.35, 0.35, 0.04, 0, 1.01, 0, 40), M.woodDark);
    B.add(cylY(0.345, 0.35, 0.006, 0, 1.004, 0, 40), M.steelBlack);
    topY = 1.05;
  }
  group.add(B.build('barril'));
  group.userData = { type: 'barrel', size: { w: tableTop ? 0.7 : 2 * rB, h: topY, d: tableTop ? 0.7 : 2 * rB }, tableTop };
  return group;
}

// =====================================================================
// 19. PILA DE CAJONES PLÁSTICOS DE CERVEZA
// =====================================================================
const CRATE = { w: 0.4, d: 0.3, h: 0.31 };
function crateMat() {   // patrón calado (alphaTest) blanco que se tiñe por instancia
  return cached(_mat, 'cajon:calado', () => {
    const tex = canvasTex('cajon:calado', 512, 256, (ctx, W, H) => {
      ctx.clearRect(0, 0, W, H);
      const wall = (x0, ww, cols, handle) => {
        ctx.fillStyle = '#ffffff'; ctx.fillRect(x0, 0, ww, H);
        ctx.fillStyle = '#d9d9d9'; ctx.fillRect(x0, 0, ww, H * 0.1); ctx.fillRect(x0, H * 0.9, ww, H * 0.1);
        ctx.globalCompositeOperation = 'destination-out';
        const gx = ww * 0.06, cw = (ww - 2 * gx) / cols;
        for (let r = 0; r < 3; r++) for (let c = 0; c < cols; c++) {
          if (!handle && r === 0 && c > 0 && c < cols - 1) continue;   // panel liso para el texto
          rrect(ctx, x0 + gx + c * cw + 4, H * (0.4 + r * 0.17), cw - 8, H * 0.12, 6); ctx.fill();
        }
        if (handle) { rrect(ctx, x0 + ww * 0.3, H * 0.14, ww * 0.4, H * 0.13, H * 0.06); ctx.fill(); }
        ctx.globalCompositeOperation = 'source-over';
        if (!handle) {
          ctx.fillStyle = '#c8c8c8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.font = `900 ${Math.round(H * 0.11)}px ${F_SANS}`;
          ctx.fillText('12 × 1 L', x0 + ww / 2, H * 0.46);
        }
      };
      wall(0, Math.round(W * 0.56), 6, false);
      wall(Math.round(W * 0.58), W - Math.round(W * 0.58), 4, true);
    });
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5 });
    m.name = 'cajon:calado';
    return m;
  });
}
/** Paredes del cajón (planos con UV en el atlas: largo u 0..0.56, corto u 0.58..1). */
function crateWallsGeo() {
  return cached(_geo, 'cajon:paredes', () => {
    const { w, d, h } = CRATE, parts = [];
    const wallG = (len, u0, u1, ry, x, z) => {
      const g = new THREE.PlaneGeometry(len, h - 0.02);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, lerp(u0, u1, uv.getX(i)));
      g.translate(0, 0.01 + (h - 0.02) / 2, 0); g.rotateY(ry); g.translate(x, 0, z);
      parts.push(g);
    };
    wallG(w, 0, 0.56, 0, 0, d / 2); wallG(w, 0, 0.56, PI, 0, -d / 2);
    wallG(d, 0.58, 1, PI / 2, w / 2, 0); wallG(d, 0.58, 1, -PI / 2, -w / 2, 0);
    return mergeGeometries(parts, false);
  });
}
/** Borde superior, base y divisores del cajón (sólidos). */
function crateSolidGeo() {
  return cached(_geo, 'cajon:solido', () => {
    const { w, d, h } = CRATE, parts = [];
    const add = (...a) => parts.push(boxMinMax(...a));
    add(-w / 2 - 0.006, h - 0.025, -d / 2 - 0.006, w / 2 + 0.006, h, -d / 2 + 0.006);
    add(-w / 2 - 0.006, h - 0.025, d / 2 - 0.006, w / 2 + 0.006, h, d / 2 + 0.006);
    add(-w / 2 - 0.006, h - 0.025, -d / 2, -w / 2 + 0.006, h, d / 2);
    add(w / 2 - 0.006, h - 0.025, -d / 2, w / 2 + 0.006, h, d / 2);
    add(-w / 2, 0, -d / 2, w / 2, 0.012, d / 2);
    for (const fx of [-0.25, 0, 0.25]) add(fx * w - 0.002, 0.012, -d / 2, fx * w + 0.002, 0.13, d / 2);
    for (const fz of [-1 / 6, 1 / 6]) add(-w / 2, 0.012, fz * d - 0.002, w / 2, 0.13, fz * d + 0.002);
    return mergeGeometries(parts, false);
  });
}
/** Pila de cajones plásticos (rojos / amarillos) con 12 botellas marrones de 1 L cada uno. */
export function makeBottleCrateStack(M, { cols = 2, rows = 3, seed = 9 } = {}) {
  M = safeM(M);
  const rand = rnd(seed);
  const group = new THREE.Group();
  group.name = 'pilaCajones';
  const I = new Instancer('pilaCajones');
  const walls = crateWallsGeo(), solid = crateSolidGeo(), wallM = crateMat(), solidM = paintMat(0xffffff, 0.5, 0);
  cols = Math.max(1, Math.round(cols)); rows = Math.max(1, Math.round(rows));
  const gap = 0.012;
  for (let c = 0; c < cols; c++) {
    const col = rand() < 0.5 ? 0xc4161c : 0xf2b200;
    for (let r = 0; r < rows; r++) {
      const crateCol = rand() < 0.8 ? col : col === 0xc4161c ? 0xf2b200 : 0xc4161c;
      const x = (c - (cols - 1) / 2) * (CRATE.w + gap) + rand.range(-0.008, 0.008);
      const y = r * (CRATE.h + 0.002), z = rand.range(-0.008, 0.008);
      const ry = (rand() < 0.5 ? 0 : PI) + rand.range(-0.02, 0.02);
      I.add(walls, wallM, trs(x, y, z, ry), crateCol);
      I.add(solid, solidM, trs(x, y, z, ry), crateCol);
      const top = r === rows - 1;
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
        if (top && rand() < 0.15) continue;
        const bx = (i - 1.5) * (CRATE.w / 4), bz = (j - 1) * (CRATE.d / 3);
        const cs = Math.cos(ry), sn = Math.sin(ry);
        placeProduct(I, 'beerCrate', rand() < 0.85 ? 'rubia' : 'negra', x + bx * cs + bz * sn, y + 0.012, z - bx * sn + bz * cs, rand.range(-PI, PI), 0.97);
      }
    }
  }
  I.build(group);
  group.userData = { type: 'crateStack', size: { w: cols * (CRATE.w + gap), h: rows * (CRATE.h + 0.002), d: CRATE.d } };
  return group;
}
