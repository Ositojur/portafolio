// =====================================================================
// people.js — Personas realistas y articuladas para el render
// (Three.js r170, sin build). Reemplaza a makePerson de props_outdoor.js
// con la MISMA firma y API, y agrega el "Rig" (cinemática) que usa anim.js.
//
// CONVENCIONES
//  · Metros, Y arriba, origen en el piso entre los pies, frente hacia +Z.
//    Izquierda de la persona = +X. Proporciones de 7,5 cabezas.
//  · userData.joints = { hips, torso, neck, head, shoulderL, elbowL, wristL,
//    shoulderR, elbowR, wristR, hipL, kneeL, ankleL, hipR, kneeR, ankleR }
//    (+ tail si tiene cola de caballo o pelo largo): grupos-pivote ubicados en el
//    centro de cada articulación. Rotación 0 = de pie neutra: brazos y piernas
//    colgando en -Y, palmas hacia el cuerpo.
//    rotation.x < 0 en cadera/hombro → el miembro va hacia adelante (+Z);
//    rotation.x > 0 en rodilla la flexiona; rotation.x < 0 en codo lo flexiona;
//    rotation.z > 0 abre hombro/cadera izquierdos (en los derechos, < 0).
//    La mano es rígida con el antebrazo (la torsión va en elbow.rotation.y);
//    wristL/R sólo orienta el objeto que se tiene en la mano.
//  · userData.setPose(nombre): 'stand' | 'walk' | 'sit' | 'drink' | 'cashier' |
//    'slice' | 'stool' | 'point' | 'phone' | 'lean' | 'talk' — reubica todo
//    (incluye hips.position) sin tocar la posición/rotación del grupo raíz.
//  · userData.rig: instancia de Rig (IK de brazos y piernas, marcha, poses
//    mezclables). anim.js la usa; también funciona sobre personas viejas.
//  · Objetos en la mano (Pose.prop / userData.setPose): 'glass' | 'bottle' |
//    'item' | 'phone' | 'card' | 'slices' | 'tool' (se crean al primer uso).
//  · Cada segmento rígido fusiona sus piezas por material (mergeGeometries):
//    17 mallas visibles por persona (+1 si tiene cola, +1 por objeto en la mano),
//    ~8–11 mil triángulos. Los colores van por vértice sobre 5 materiales
//    MeshPhysicalMaterial compartidos por todas las personas.
// =====================================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------- utilidades numéricas
const PI = Math.PI, TAU = PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const bell = (x, w = 1) => Math.exp(-(x * x) / (w * w));   // campana (x ya normalizado si w = 1)
const spow = (v, p) => (v < 0 ? -Math.pow(-v, p) : Math.pow(v, p));
const frac = (x) => x - Math.floor(x);

/** Generador pseudoaleatorio determinístico (mulberry32, igual que geom.js). */
function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// ruido por posición (−1..1), estable: sirve para variar colores de vértice
const hash3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
// elección ponderada: [[valor, peso], ...]
function wpick(r, list) {
  let tot = 0; for (const [, w] of list) tot += w;
  let x = r() * tot;
  for (const [v, w] of list) { x -= w; if (x <= 0) return v; }
  return list[list.length - 1][0];
}
/** Tabla interpolada (Hermite monótona por columna): rows = [[x, c1, c2, ...]] con x creciente. */
function monoTable(rows) {
  const n = rows.length, xs = rows.map((r) => r[0]);
  const cols = [];
  for (let c = 1; c < rows[0].length; c++) {
    const ys = rows.map((r) => r[c]), d = [], t = new Array(n).fill(0);
    for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
    t[0] = d[0]; t[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) t[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
      const a = t[i] / d[i], b = t[i + 1] / d[i], s = a * a + b * b;
      if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * d[i]; t[i + 1] = k * b * d[i]; }
    }
    cols.push({ ys, t });
  }
  return (x) => {
    let i = 0;
    if (x >= xs[n - 1]) i = n - 2; else while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], u = clamp((x - xs[i]) / h, 0, 1), u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
    return cols.map(({ ys, t }) => h00 * ys[i] + h10 * h * t[i] + h01 * ys[i + 1] + h11 * h * t[i + 1]);
  };
}
// vectores como arrays [x, y, z] (sólo para construir geometría)
const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vmul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vnorm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const vlerp = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// ---------------------------------------------------------------- color (lineal, para atributos de vértice)
const _c = new THREE.Color(), _hsl = { h: 0, s: 0, l: 0 };
function lin(hex) { _c.set(hex); return [_c.r, _c.g, _c.b]; }
function hslAdj(hex, dh = 0, ds = 0, dl = 0) {
  _c.set(hex); _c.getHSL(_hsl, THREE.SRGBColorSpace);
  _c.setHSL(frac(_hsl.h + dh), clamp(_hsl.s + ds, 0, 1), clamp(_hsl.l + dl, 0, 1), THREE.SRGBColorSpace);
  return [_c.r, _c.g, _c.b];
}
function hexMix(a, b, t) { const c1 = new THREE.Color(a), c2 = new THREE.Color(b); return '#' + c1.lerp(c2, t).getHexString(); }
const cmul = (c, f) => [c[0] * f, c[1] * f, c[2] * f];
const cmix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const ctint = (c, t) => [c[0] * t[0], c[1] * t[1], c[2] * t[2]];
const cnoise = (c, p, amt) => cmul(c, 1 + amt * hash3(p[0] * 61, p[1] * 61, p[2] * 61));

// ---------------------------------------------------------------- geometría base
/**
 * Malla indexada (position/normal/uv/color) a partir de anillos de puntos.
 * rings: [[ [x,y,z] × N ], ...]. closeU: cada anillo se cierra sobre sí mismo.
 * capA / capB: polo que cierra el primer / último anillo (o null).
 * col: color fijo [r,g,b], función (p, i, j) → [r,g,b] o matriz de colores por anillo.
 * Las caras se orientan solas hacia afuera (respecto del centro de cada anillo o de 'inside').
 */
function surf(rings, col, { closeU = true, capA = null, capB = null, inside = null } = {}) {
  const R = rings.length, N = rings[0].length;
  const nV = R * N + (capA ? 1 : 0) + (capB ? 1 : 0);
  const pos = new Float32Array(nV * 3), cols = new Float32Array(nV * 3), uvs = new Float32Array(nV * 2);
  const colorAt = typeof col === 'function' ? col : Array.isArray(col[0]) && Array.isArray(col[0][0]) ? (p, i, j) => col[clamp(i, 0, R - 1)][j] : () => col;
  let v = 0;
  const put = (p, i, j) => {
    pos[v * 3] = p[0]; pos[v * 3 + 1] = p[1]; pos[v * 3 + 2] = p[2];
    const c = colorAt(p, i, j);
    cols[v * 3] = c[0]; cols[v * 3 + 1] = c[1]; cols[v * 3 + 2] = c[2];
    uvs[v * 2] = j / N; uvs[v * 2 + 1] = R > 1 ? clamp(i, 0, R - 1) / (R - 1) : 0;
    return v++;
  };
  for (let i = 0; i < R; i++) for (let j = 0; j < N; j++) put(rings[i][j], i, j);
  const idx = [], J = closeU ? N : N - 1;
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < J; j++) {
    const j1 = (j + 1) % N, a = i * N + j, b = i * N + j1, c = (i + 1) * N + j1, d = (i + 1) * N + j;
    idx.push(a, b, c, a, c, d);
  }
  if (capA) { const k = put(capA, -1, 0); for (let j = 0; j < J; j++) idx.push(k, (j + 1) % N, j); }
  if (capB) { const k = put(capB, R, 0), o = (R - 1) * N; for (let j = 0; j < J; j++) idx.push(o + j, o + ((j + 1) % N), k); }
  // orientación: que la normal apunte hacia afuera
  const ctr = rings.map((ring) => { let x = 0, y = 0, z = 0; for (const p of ring) { x += p[0]; y += p[1]; z += p[2]; } return [x / N, y / N, z / N]; });
  let s = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const ia = idx[t] * 3, ib = idx[t + 1] * 3, ic = idx[t + 2] * 3;
    const ux = pos[ib] - pos[ia], uy = pos[ib + 1] - pos[ia + 1], uz = pos[ib + 2] - pos[ia + 2];
    const wx = pos[ic] - pos[ia], wy = pos[ic + 1] - pos[ia + 1], wz = pos[ic + 2] - pos[ia + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const ri = Math.min(R - 1, Math.floor(idx[t] / N)), ref = inside || ctr[ri];
    s += nx * ((pos[ia] + pos[ib] + pos[ic]) / 3 - ref[0]) + ny * ((pos[ia + 1] + pos[ib + 1] + pos[ic + 1]) / 3 - ref[1]) + nz * ((pos[ia + 2] + pos[ib + 2] + pos[ic + 2]) / 3 - ref[2]);
  }
  if (s < 0) for (let t = 0; t < idx.length; t += 3) { const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** Anillo elíptico horizontal (plano XZ). a=0 → +Z (frente), a=π/2 → hacia afuera (±X según sx). */
function ringXZ(y, rx, rz, cx, cz, N, sx = 1, p = 1, mod = null) {
  const out = [];
  for (let j = 0; j < N; j++) {
    const a = (j / N) * TAU, m = mod ? 1 + mod(a) : 1;
    out.push([sx * (cx + spow(Math.sin(a), p) * rx * m), y, cz + spow(Math.cos(a), p) * rz * m]);
  }
  return out;
}
/**
 * Miembro a lo largo de -Y: filas [y, rx, rz, cx, cz] (de arriba hacia abajo) con domos
 * esféricos en los extremos centrados en la primera/última fila (así, al rotar la
 * articulación, las esferas giran sobre sí mismas y no se abren huecos).
 */
function limb(rows, N, { sx = 1, col, mod = null, p = 1, top = true, bot = true, topR = null, botR = null, steps = 3 } = {}) {
  const rings = [], f = rows[0], l = rows[rows.length - 1];
  const R = (row, y, s) => ringXZ(y, row[1] * s, row[2] * s, row[3] || 0, row[4] || 0, N, sx, p, mod && ((a) => mod(a, row[0])));
  let capA = null, capB = null;
  if (top) {
    const r = topR ?? (f[1] + f[2]) / 2;
    for (let s = steps - 1; s >= 1; s--) { const th = (s / steps) * (PI / 2); rings.push(R(f, f[0] + Math.sin(th) * r, Math.cos(th))); }
    capA = [sx * (f[3] || 0), f[0] + r, f[4] || 0];
  }
  for (const row of rows) rings.push(R(row, row[0], 1));
  if (bot) {
    const r = botR ?? (l[1] + l[2]) / 2;
    for (let s = 1; s < steps; s++) { const th = (s / steps) * (PI / 2); rings.push(R(l, l[0] - Math.sin(th) * r, Math.cos(th))); }
    capB = [sx * (l[3] || 0), l[0] - r, l[4] || 0];
  }
  return surf(rings, col, { capA, capB });
}
/** Tubo de sección elíptica a lo largo de una polilínea (marcos por transporte paralelo). */
function tube(pts, radii, N, col, { capA = true, capB = true, ell = [1, 1], ref = null, round = 0.6 } = {}) {
  const n = pts.length, T = [];
  for (let i = 0; i < n; i++) T.push(vnorm(vsub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  let nn = vnorm(vcross(T[0], ref || (Math.abs(T[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])));
  const rings = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) nn = vnorm(vsub(nn, vmul(T[i], vdot(nn, T[i]))));
    const bn = vcross(T[i], nn), r = radii[i], ring = [];
    for (let j = 0; j < N; j++) {
      const a = (j / N) * TAU;
      ring.push(vadd(pts[i], vadd(vmul(nn, Math.cos(a) * r * ell[0]), vmul(bn, Math.sin(a) * r * ell[1]))));
    }
    rings.push(ring);
  }
  return surf(rings, col, {
    capA: capA ? vsub(pts[0], vmul(T[0], radii[0] * round)) : null,
    capB: capB ? vadd(pts[n - 1], vmul(T[n - 1], radii[n - 1] * round)) : null,
  });
}
/** Elipsoide (centro c, semiejes r) con rotación opcional (Euler XYZ). */
function ellip(c, r, nu, nv, col, rot = null) {
  const m = rot ? new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])) : null;
  const tv = new THREE.Vector3(), rings = [];
  for (let i = 1; i < nv; i++) {
    const th = (i / nv) * PI, ring = [];
    for (let j = 0; j < nu; j++) {
      const ph = (j / nu) * TAU;
      tv.set(r[0] * Math.sin(th) * Math.sin(ph), r[1] * Math.cos(th), r[2] * Math.sin(th) * Math.cos(ph));
      if (m) tv.applyMatrix4(m);
      ring.push([c[0] + tv.x, c[1] + tv.y, c[2] + tv.z]);
    }
    rings.push(ring);
  }
  const pole = (s) => { tv.set(0, s * r[1], 0); if (m) tv.applyMatrix4(m); return [c[0] + tv.x, c[1] + tv.y, c[2] + tv.z]; };
  return surf(rings, col, { capA: pole(1), capB: pole(-1) });
}
/** Caja con colores por vértice (para hebillas, cordones, celulares...). */
function boxGeo(c, s, col, rot = null) {
  const h = [s[0] / 2, s[1] / 2, s[2] / 2], P = [];
  for (const y of [-1, 1]) { const ring = []; for (const [x, z] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) ring.push([x * h[0], y * h[1], z * h[2]]); P.push(ring); }
  const g = surf(P, col, { capA: [0, -h[1], 0], capB: [0, h[1], 0] });
  if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])));
  g.translate(c[0], c[1], c[2]);
  return g;
}
/** Une geometrías del mismo material de un segmento rígido. */
function merge(list, what) {
  const geos = list.filter(Boolean);
  if (!geos.length) return null;
  const g = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
  if (!g) throw new Error('people.js: mergeGeometries falló en ' + what);
  g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------- materiales compartidos
// Todos blancos con colores por vértice: una sola instancia por material para todas las personas.
let MATS = null;
function mats() {
  if (MATS) return MATS;
  const phys = (name, o) => { const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, metalness: 0, ...o }); m.name = name; return m; };
  MATS = {
    skin: phys('persona:piel', { roughness: 0.5, sheen: 0.35, sheenRoughness: 0.45, sheenColor: new THREE.Color(0.9, 0.5, 0.38), specularIntensity: 0.65 }),
    cloth: phys('persona:tela', { roughness: 0.88, sheen: 0.55, sheenRoughness: 0.7, sheenColor: new THREE.Color(0.32, 0.32, 0.32), specularIntensity: 0.5 }),
    hair: phys('persona:pelo', { roughness: 0.42, sheen: 0.7, sheenRoughness: 0.32, sheenColor: new THREE.Color(0.5, 0.42, 0.33), specularIntensity: 0.8 }),
    shoe: phys('persona:calzado', { roughness: 0.55, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color(0.25, 0.25, 0.25) }),
    prop: phys('persona:objeto', { roughness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.12 }),
  };
  return MATS;
}

// ---------------------------------------------------------------- especificación (opciones + semilla)
const SKIN_TONES = [['#f3d0b5', 3], ['#eac1a1', 6], ['#e0ae8b', 9], ['#d49c77', 9], ['#c68a65', 7], ['#b27652', 5], ['#9a6343', 3], ['#7c4e34', 2], ['#5d3a27', 1]];
const HAIR_TONES = [['#120d0a', 4], ['#23170f', 7], ['#3a2618', 6], ['#5a3b22', 4], ['#7a5634', 2], ['#9c7a4d', 1], ['#b8955f', 1], ['#6b2e1a', 1]];
const IRIS_TONES = [['#3b2314', 6], ['#5a3a1e', 5], ['#6b5a2a', 2], ['#4c6b45', 1], ['#4a6f8f', 1]];
const SHOE_SNEAKER = ['#f2f1ec', '#f2f1ec', '#1c1c1e', '#6f747c', '#22324f', '#b8262a', '#d8d2c4', '#2f4f3a'];
const SHOE_LEATHER = ['#1b1512', '#3a2416', '#5b3a22', '#1e1e20'];
const APRONS = ['#f4f2ec', '#f4f2ec', '#232323', '#6e1f2a'];
const CAPS = ['#1d2433', '#b3261e', '#f2f2ee', '#2f4f3a', '#111111', '#c9a26b'];

function spec(o) {
  const seed = Number.isFinite(o.seed) ? o.seed : 13;
  const r = rng(Math.floor(seed * 7919 + 101));
  const gender = o.gender === 'f' || o.gender === 'm' ? o.gender : (r() < 0.48 ? 'f' : 'm');
  const fem = gender === 'f';
  const age = wpick(r, [['joven', 4], ['adulto', 4], ['mayor', 2]]);
  const build = ['slim', 'average', 'heavy'].includes(o.build) ? o.build : wpick(r, [['slim', 3], ['average', 5], ['heavy', age === 'joven' ? 1 : 3]]);
  const H = Number.isFinite(o.height) ? clamp(o.height, 1.2, 2.2) : (fem ? 1.6 + (r() - 0.5) * 0.12 : 1.73 + (r() - 0.5) * 0.14);
  const k = H / 1.72;
  const skinHex = o.skin || wpick(r, SKIN_TONES);
  let hairHex = o.hair || wpick(r, HAIR_TONES);
  if (!o.hair && age === 'mayor' && r() < 0.65) hairHex = hexMix(hairHex, '#b7b3ab', 0.45 + r() * 0.45);
  const shirtHex = o.shirt || '#3b6ea8', pantsHex = o.pants || '#2b2b2b';
  // prendas (diciembre en Córdoba: mucha manga corta y bermuda)
  const top = ['remera', 'polo', 'camisa', 'buzo'].includes(o.top) ? o.top : wpick(r, [['remera', 6], ['polo', 2], ['camisa', 2], ['buzo', 0.7]]);
  const sleeves = top === 'buzo' ? 'larga' : top === 'camisa' ? (r() < 0.5 ? 'corta' : 'arremangada') : 'corta';
  const tucked = !o.apron && (top === 'camisa' ? r() < 0.55 : top === 'polo' ? r() < 0.3 : false);
  const bottom = ['jean', 'pantalon', 'bermuda'].includes(o.bottom) ? o.bottom : wpick(r, [['jean', 5], ['pantalon', 3], ['bermuda', fem ? 1.5 : 3]]);
  const shoes = ['zapatilla', 'zapato', 'bota'].includes(o.shoes) ? o.shoes : wpick(r, fem ? [['zapatilla', 6], ['bota', 1.5], ['zapato', 1]] : [['zapatilla', 6], ['zapato', 3]]);
  const hairStyle = o.hairStyle || (fem
    ? wpick(r, [['cola', 4], ['largo', 3], ['rodete', 2], ['medio', 1.5], ['rulos', 1]])
    : wpick(r, [['corto', 5], ['rapado', 2], ['medio', 1.5], ['rulos', 1], ['calvo', age === 'mayor' ? 3 : 0.2]]));
  const beard = fem ? 'no' : (o.beard || wpick(r, [['no', 5], ['sombra', 3], ['corta', 2], ['completa', age === 'joven' ? 0.5 : 1.2]]));
  const glasses = o.glasses !== undefined ? !!o.glasses : r() < (age === 'mayor' ? 0.45 : 0.14);
  const capOpt = o.cap !== undefined ? o.cap : (!fem && r() < 0.08);
  const apronOpt = o.apron || false;
  const sneakerC = SHOE_SNEAKER[Math.floor(r() * SHOE_SNEAKER.length)];
  const leatherC = SHOE_LEATHER[Math.floor(r() * SHOE_LEATHER.length)];
  const shoeHex = shoes === 'zapatilla' ? sneakerC : leatherC;
  const soleHex = shoes === 'zapatilla' ? (sneakerC === '#1c1c1e' && r() < 0.5 ? '#1c1c1e' : '#efede6') : '#241a14';
  const sockHex = ['#f1f0ea', '#1a1a1c', '#8b8d91'][Math.floor(r() * 3)];
  const irisHex = wpick(r, IRIS_TONES);
  const lipstick = fem && r() < 0.35;
  const S = {
    seed, r, gender, fem, age, build, H, k,
    bw: (build === 'slim' ? 0.93 : build === 'heavy' ? 1.1 : 1) * (fem ? 1 : 1),
    bd: build === 'slim' ? 0.94 : build === 'heavy' ? 1.15 : 1,
    lt: (build === 'slim' ? 0.92 : build === 'heavy' ? 1.12 : 1) * (fem ? 0.9 : 1),
    belly: build === 'heavy' ? 0.75 + r() * 0.35 : build === 'average' ? 0.15 + r() * 0.25 : 0,
    bust: fem ? 0.022 + r() * 0.016 + (build === 'heavy' ? 0.01 : 0) : 0,
    stoop: age === 'mayor' ? 0.05 + r() * 0.05 : r() * 0.03,
    skinHex, hairHex, shirtHex, pantsHex, shoeHex, soleHex, sockHex, irisHex,
    skin: lin(skinHex), hairC: lin(hairHex), shirt: lin(shirtHex), pants: lin(pantsHex),
    shoe: lin(shoeHex), sole: lin(soleHex), sock: lin(sockHex), iris: lin(irisHex),
    lip: lipstick ? lin(hexMix(skinHex, ['#8e2f3b', '#a4474a', '#7a3a3f'][Math.floor(r() * 3)], 0.55)) : ctint(lin(skinHex), [0.86, 0.66, 0.64]),
    lace: lin(shoes === 'zapatilla' ? (sneakerC === '#f2f1ec' ? '#f6f5f0' : r() < 0.5 ? '#f2f1ec' : sneakerC) : leatherC),
    belt: lin(['#2a1c14', '#141414', '#4a3020'][Math.floor(r() * 3)]),
    top, sleeves, tucked, bottom, shoes, hairStyle, beard, glasses,
    cap: !!capOpt, capC: lin(typeof capOpt === 'string' ? capOpt : CAPS[Math.floor(r() * CAPS.length)]),
    apron: !!apronOpt, apronC: lin(typeof apronOpt === 'string' ? apronOpt : APRONS[Math.floor(r() * APRONS.length)]),
    glassesC: lin(['#151515', '#3b2418', '#8a8f96', '#6b4a2b'][Math.floor(r() * 4)]),
    hood: top === 'buzo' && r() < 0.6,
    face: {
      w: 0.95 + r() * 0.1, d: 0.97 + r() * 0.06, jaw: (fem ? 0.93 : 1) * (0.94 + r() * 0.12), nose: (fem ? 0.9 : 1) * (0.88 + r() * 0.3),
      lip: (fem ? 1.15 : 1) * (0.85 + r() * 0.3), eye: 0.96 + r() * 0.08, ear: 0.9 + r() * 0.2, brow: (fem ? 0.75 : 1) * (0.8 + r() * 0.4),
      chin: 0.7 + r() * 0.6,
    },
    phase: r() * TAU,
  };
  // medidas del esqueleto (m)
  const SOLE = shoes === 'zapato' ? 0.02 : 0.025;
  const D = {
    k, H, fem, sole: SOLE,
    ankleH: 0.07 * k + SOLE, shin: 0.42 * k, thigh: 0.42 * k,
    hipX: 0.086 * k * (fem ? 1.05 : 1) * (build === 'heavy' ? 1.04 : 1),
    waistDY: 0.1 * k, neckDY: 0.425 * k, neckZ: -0.02 * k, headDY: 0.13 * k, headZ: 0.024 * k,
    shX: 0.174 * k * (fem ? 0.9 : 1) * (build === 'heavy' ? 1.05 : build === 'slim' ? 0.97 : 1), shY: 0.355 * k, shZ: -0.012 * k,
    upper: 0.3 * k, fore: 0.25 * k,
    heelBack: 0.068 * k, ballFwd: 0.165 * k, toeFwd: 0.205 * k,   // ballFwd: pivote del despegue (el calzado es rígido: cerca de la punta)
    seatOff: 0.088 * k,          // altura de la cadera sobre el asiento
    grip: 0.07 * k,              // largo muñeca → centro del agarre
  };
  D.hipY = D.ankleH + D.shin + D.thigh;
  // puntos útiles (marcos locales): agarre y palma en la muñeca (mano izquierda; la derecha espeja X)
  D.gripL = [-0.046 * k, -0.084 * k, 0.0];
  D.palmL = [-0.02 * k, -0.065 * k, 0.0];
  D.mouth = [0, -0.052 * k, 0.112 * k];
  D.eyes = [0, 0.021 * k, 0.1 * k];
  D.stoop = S.stoop;
  S.D = D;
  return S;
}

// ---------------------------------------------------------------- TORSO (remera / camisa / buzo)
// y (desde el pivote lumbar), semiancho W, frente F, atrás B, corrimiento zc (k = 1)
const TORSO_M = [
  [-0.115, 0.168, 0.112, 0.106, 0.004], [-0.08, 0.165, 0.112, 0.104, 0.004], [-0.04, 0.161, 0.112, 0.101, 0.004],
  [0.0, 0.157, 0.113, 0.099, 0.004], [0.05, 0.157, 0.113, 0.099, 0.004], [0.1, 0.161, 0.115, 0.102, 0.003],
  [0.15, 0.167, 0.118, 0.106, 0.001], [0.2, 0.172, 0.121, 0.109, 0.0], [0.25, 0.176, 0.122, 0.111, -0.002],
  [0.29, 0.177, 0.116, 0.111, -0.004], [0.325, 0.172, 0.105, 0.106, -0.007], [0.355, 0.161, 0.094, 0.1, -0.009],
  [0.38, 0.156, 0.082, 0.09, -0.012], [0.4, 0.126, 0.07, 0.078, -0.015], [0.416, 0.092, 0.062, 0.067, -0.017],
  [0.43, 0.068, 0.054, 0.059, -0.02],
];
const TORSO_F = [
  [-0.115, 0.172, 0.108, 0.108, 0.0], [-0.08, 0.163, 0.105, 0.104, 0.0], [-0.04, 0.151, 0.1, 0.098, 0.0],
  [0.0, 0.139, 0.098, 0.092, 0.0], [0.05, 0.137, 0.098, 0.092, 0.0], [0.1, 0.142, 0.102, 0.095, 0.0],
  [0.15, 0.15, 0.108, 0.099, 0.0], [0.2, 0.156, 0.11, 0.101, 0.0], [0.25, 0.158, 0.106, 0.102, -0.002],
  [0.29, 0.158, 0.102, 0.102, -0.004], [0.325, 0.153, 0.095, 0.098, -0.006], [0.355, 0.144, 0.087, 0.092, -0.008],
  [0.38, 0.14, 0.077, 0.083, -0.011], [0.4, 0.113, 0.066, 0.072, -0.014], [0.416, 0.083, 0.057, 0.062, -0.016],
  [0.43, 0.062, 0.05, 0.054, -0.019],
];
/** Anillo de cuerpo (superelipse) con desplazamiento d(a) a lo largo de la normal del contorno. a ∈ [−π, π), 0 = frente. */
function bodyPoint(a, y, W, F, B, zc, p, dd) {
  const s = Math.sin(a), c = Math.cos(a), D = c >= 0 ? F : B;
  const x = W * spow(s, p), z = spow(c, p) * D;
  const nx = x / (W * W), nz = z / (D * D), nl = Math.hypot(nx, nz) || 1;
  return [x + (nx / nl) * dd, y, zc + z + (nz / nl) * dd];
}
function bodyRing(y, W, F, B, zc, N, p, d) {
  const out = [];
  for (let j = 0; j < N; j++) { const a = -PI + (j / N) * TAU; out.push(bodyPoint(a, y, W, F, B, zc, p, d ? d(a) : 0)); }
  return out;
}
/** Distancia desde (cx, cz) hasta el borde de un contorno cerrado (puntos [x,y,z]) en la dirección (dx, dz). */
function rayPoly(poly, cx, cz, dx, dz) {
  let best = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ez = b[2] - a[2], den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-12) continue;
    const ax = a[0] - cx, az = a[2] - cz, t = (ax * ez - az * ex) / den, u = (ax * dz - az * dx) / den;
    if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6 && t > best) best = t;
  }
  return best;
}
const ringAngle = (j, N) => -PI + (j / N) * TAU;

function buildTorso(S, out, PS) {
  const { k, fem } = S, N = 28, D = S.D;
  const loose = S.top === 'buzo' ? 1.045 : S.top === 'camisa' ? 1.02 : 1.0;
  let rows = (fem ? TORSO_F : TORSO_M).slice();
  if (S.tucked) { rows = rows.filter((r) => r[0] >= 0.0); rows.unshift([-0.012, rows[0][1] * 0.95, rows[0][2] * 0.95, rows[0][3] * 0.95, rows[0][4]]); }
  const ph = S.phase, longHem = S.top === 'buzo';
  const disp = (a, yn) => {
    const A = Math.abs(a);
    let d = 0;
    if (fem) d += S.bust * bell((A - 0.47) / 0.3) * (yn < 0.205 ? bell((yn - 0.205) / 0.042) : bell((yn - 0.205) / 0.07));
    else d += 0.006 * S.lt * bell((A - 0.52) / 0.32) * bell((yn - 0.22) / 0.05);
    d += 0.05 * S.belly * bell(a / 0.95) * bell((yn - 0.0) / 0.085);
    if (S.build === 'heavy') d += 0.012 * bell((A - 1.45) / 0.4) * bell((yn + 0.03) / 0.06);
    d += 0.006 * bell((A - 2.55) / 0.3) * bell((yn - 0.28) / 0.05);                              // omóplatos
    d -= 0.004 * bell((A - PI) / 0.13) * sstep(0.02, 0.1, yn) * (1 - sstep(0.33, 0.4, yn));       // columna
    d += 0.0028 * Math.sin(5 * a + ph) * sstep(0.18, -0.1, yn);                                    // caída de la tela
    d += 0.0016 * Math.sin(9 * a + ph * 2) * bell((yn - 0.27) / 0.03) * bell((A - 1.5) / 0.4);     // arrugas bajo la axila
    if (yn < -0.085 && !S.tucked) d += longHem ? -0.004 : 0.004;                                    // ruedo (buzo: puño ajustado)
    return d;
  };
  const shade = (a, yn, p) => {
    const A = Math.abs(a);
    let f = 1 - 0.18 * bell((A - 1.57) / 0.25) * bell((yn - 0.27) / 0.05);                          // axilas
    f *= 1 - 0.22 * Math.max(0, -Math.sin(5 * a + ph)) * sstep(0.18, -0.1, yn);                     // valles de pliegues
    f *= 1 - 0.1 * Math.max(0, -Math.sin(9 * a + ph * 2)) * bell((yn - 0.27) / 0.03) * bell((A - 1.5) / 0.4);
    if (fem) f *= 1 - 0.14 * bell((A - 0.47) / 0.3) * bell((yn - 0.16) / 0.02);                     // sombra bajo el busto
    else f *= 1 - 0.08 * bell((A - 0.52) / 0.4) * bell((yn - 0.175) / 0.018);
    if (yn < -0.09 && !S.tucked) f *= longHem ? 0.82 : 0.9;
    if (S.top === 'camisa' && A < 0.045 && yn > (S.tucked ? -0.02 : -0.1)) f *= 0.9;                // tapeta
    return cnoise(cmul(S.shirt, f), p, 0.03);
  };
  const rings = [], cols = [];
  for (const [yn, W, F, B, zc] of rows) {
    const y = yn * k, ring = bodyRing(y, W * k * S.bw * loose, F * k * S.bd * loose, B * k * S.bd * loose, zc * k, N, 0.86, (a) => disp(a, yn) * k);
    // la remera suelta cae por fuera del pantalón (con holgura); la metida queda por dentro de la pretina
    const yh = y + D.waistDY;
    if (PS && yh <= PS.top + 0.004 * k) {
      const sec = PS.section(Math.max(yh, PS.bottom), 56), cz = zc * k;
      const ease = S.tucked ? -0.004 * k : (0.008 + 0.008 * sstep(0.02, -0.1, yn)) * k;
      for (const p of ring) {
        const dx = p[0], dz = p[2] - cz, r = Math.hypot(dx, dz) || 1e-6, need = rayPoly(sec, 0, cz, dx / r, dz / r) + ease;
        if (S.tucked ? r > need : r < need) { p[0] = (dx / r) * need; p[2] = cz + (dz / r) * need; }
      }
    }
    rings.push(ring);
    cols.push(ring.map((p, j) => shade(ringAngle(j, N), yn, p)));
  }
  const top = rows[rows.length - 1];
  const g = surf(rings, cols, { capA: [0, (rows[0][0] + 0.05) * k, 0], capB: [0, (top[0] + 0.012) * k, top[4] * k] });
  out.chest = g;   // malla del pecho (respira)
  const list = [g];
  const neckR = top[1] * k * S.bw, neckY = top[0] * k, neckZ = top[4] * k;
  // cuello de la prenda
  if (S.top === 'remera' || S.top === 'buzo') {
    const loop = [];
    for (let j = 0; j < 24; j++) { const a = (j / 24) * TAU, c = Math.cos(a); loop.push([Math.sin(a) * (neckR + 0.003 * k), neckY - 0.012 * k * Math.max(0, c) ** 2 - 0.002 * k, neckZ + c * (top[2] * k * S.bd + 0.002 * k)]); }
    loop.push(loop[0]);
    list.push(tube(loop, loop.map(() => 0.0065 * k), 5, cmul(S.shirt, 0.86), { capA: false, capB: false, ref: [0, 1, 0] }));
  } else {
    // cuello de camisa / chomba: banda que sube y se dobla hacia afuera, abierta adelante
    const N2 = 18, gap = S.top === 'polo' ? 0.32 : 0.22, rr = [];
    for (const [dy, dr] of [[-0.004, 0.002], [0.028, 0.004], [0.033, 0.012], [0.004, 0.022]]) {
      const ring = [];
      for (let j = 0; j < N2; j++) {
        const a = gap + (j / (N2 - 1)) * (TAU - 2 * gap), c = Math.cos(a), pt = bell(Math.abs(wrapA(a)) - gap - 0.05, 0.25);
        const ddy = dy === 0.004 ? dy - 0.035 * pt : dy;
        ring.push([Math.sin(a) * (neckR + dr * k), neckY + ddy * k, neckZ + c * (top[2] * k * S.bd + dr * k)]);
      }
      rr.push(ring);
    }
    list.push(surf(rr, cmul(S.shirt, 0.95), { closeU: false, inside: [0, neckY, neckZ] }));
    // botones
    const nb = S.top === 'polo' ? 2 : 6, y0 = neckY - 0.03 * k, y1 = S.top === 'polo' ? neckY - 0.09 * k : (S.tucked ? 0.02 * k : -0.07 * k);
    const btn = S.shirt[0] + S.shirt[1] + S.shirt[2] > 1.2 ? lin('#5a5a5a') : lin('#efeee8');
    for (let i = 0; i < nb; i++) {
      const y = lerp(y0, y1, nb > 1 ? i / (nb - 1) : 0), yn = y / k;
      const row = monoTorso(fem)(yn);
      const zf = row[3] * k + row[1] * k * S.bd * loose + disp(0, yn) * k;
      list.push(ellip([0, y, zf + 0.0015 * k], [0.0055 * k, 0.0055 * k, 0.002 * k], 6, 4, btn));
    }
  }
  // capucha del buzo
  if (S.hood) {
    const rr = [];
    for (const [dy, dz, w] of [[-0.03, 0.0, 1.05], [0.0, -0.018, 1.25], [0.03, -0.03, 1.3], [0.05, -0.02, 1.1]]) {
      const ring = [];
      for (let j = 0; j < 14; j++) {
        const a = 1.1 + (j / 13) * (TAU - 2.2), c = Math.cos(a);
        ring.push([Math.sin(a) * neckR * w * 1.05, neckY + dy * k, neckZ + c * (top[3] * k * w) + (c < 0 ? dz * k : 0)]);
      }
      rr.push(ring);
    }
    list.push(surf(rr, cmul(S.shirt, 0.9), { closeU: false, inside: [0, neckY, neckZ + 0.02 * k] }));
    for (const sx of [-1, 1]) {
      const x = sx * 0.032 * k, z0 = neckZ + top[2] * k * S.bd + 0.004 * k;
      list.push(tube([[x, neckY - 0.012 * k, z0], [x, neckY - 0.08 * k, z0 + 0.01 * k], [x * 1.1, neckY - 0.15 * k, z0 + 0.018 * k]], [0.0025 * k, 0.0025 * k, 0.003 * k], 4, lin('#ecebe6')));
    }
  }
  // pechera del delantal
  if (S.apron) list.push(...apronBib(S, disp, loose));
  return list;
}
const wrapA = (a) => ((a + PI) % TAU + TAU) % TAU - PI;
const _mt = {};
function monoTorso(fem) {
  const key = fem ? 'f' : 'm';
  // columnas: [W, F, B, zc] → devuelve [W, F, B, zc]
  return _mt[key] || (_mt[key] = monoTable((fem ? TORSO_F : TORSO_M).map((r) => [r[0], r[1], r[2], r[3], r[4]])));
}
// delantal: pechera (sobre el torso), tiras al cuello y cintas en la cintura
function apronBib(S, disp, loose) {
  const { k, fem } = S, T = monoTorso(fem), out = [], c = S.apronC;
  const rows = [];
  for (const yn of [0.03, 0.08, 0.13, 0.18, 0.24, 0.3]) {
    const [W, F, , zc] = T(yn), ring = [];
    const half = lerp(0.95, 0.62, yn / 0.3);
    for (let j = 0; j <= 8; j++) {
      const a = -half + (j / 8) * 2 * half, s = Math.sin(a), co = Math.cos(a);
      const x = W * k * S.bw * loose * spow(s, 0.86), z = spow(co, 0.86) * F * k * S.bd * loose;
      ring.push([x * 1.02, yn * k, zc * k + z + (disp(a, yn) + 0.006) * k]);
    }
    rows.push(ring);
  }
  out.push(surf(rows, (p) => cnoise(c, p, 0.02), { closeU: false, inside: [0, 0.15 * k, -0.05 * k] }));
  for (const sx of [-1, 1]) {
    const [W, F, , zc] = T(0.3);
    const p0 = [sx * Math.sin(0.62) ** 0.86 * W * k * S.bw * 0.98, 0.3 * k, zc * k + F * k * S.bd * 0.8];
    out.push(tube([p0, [sx * 0.07 * k, 0.4 * k, 0.03 * k], [sx * 0.055 * k, 0.44 * k, -0.02 * k], [sx * 0.02 * k, 0.442 * k, -0.07 * k]], [0.006 * k, 0.006 * k, 0.006 * k, 0.006 * k], 4, cmul(c, 0.95), { ell: [1, 0.35] }));
  }
  return out;
}

// ---------------------------------------------------------------- PELVIS (pantalón, cinturón, falda del delantal)
const PELVIS_M = [
  [0.125, 0.150, 0.104, 0.098, 0.0], [0.1, 0.154, 0.105, 0.101, 0.0], [0.06, 0.163, 0.105, 0.106, -0.002],
  [0.02, 0.172, 0.102, 0.11, -0.005], [-0.02, 0.176, 0.098, 0.113, -0.008], [-0.055, 0.172, 0.092, 0.11, -0.01],
  [-0.085, 0.158, 0.083, 0.098, -0.01], [-0.105, 0.128, 0.07, 0.08, -0.008], [-0.118, 0.08, 0.052, 0.056, -0.005],
];
const _pelvT = monoTable(PELVIS_M.slice().reverse());
/** Forma de la pelvis (pantalón): punto (a, y) y sección a una altura; la usan el torso, el cinturón y el delantal. */
function pelvisShape(S) {
  const { k, fem } = S;
  const fit = S.bottom === 'jean' ? 1.0 : 1.025;
  const Wf = fem ? (yn) => (yn <= 0.06 ? 1.06 : lerp(1.06, 0.94, sstep(0.06, 0.125, yn))) : () => 1;
  const disp = (a, yn) => {
    const A = Math.abs(a); let d = 0;
    d += (fem ? 0.009 : 0.006) * bell((A - (PI - 0.45)) / 0.35) * bell((yn + 0.04) / 0.05);       // glúteos
    d -= 0.005 * bell((A - PI) / 0.1) * sstep(0.05, -0.02, yn);                                       // raya
    d += 0.03 * S.belly * bell(a / 0.9) * bell((yn - 0.11) / 0.04);                                   // panza sobre el pantalón
    if (!fem) d += 0.004 * bell(a / 0.35) * bell((yn + 0.08) / 0.02);
    return d;
  };
  const params = (yn) => { const [w, f, b, zc] = _pelvT(yn); return [w * Wf(yn) * S.bw * fit * k, f * S.bd * fit * k, b * (fem ? 1.05 : 1) * S.bd * fit * k, zc * k]; };
  const point = (a, y) => { const yn = y / k, [W, F, B, zc] = params(yn); return bodyPoint(a, y, W, F, B, zc, 0.86, disp(a, yn) * k); };
  const section = (y, n) => { const out = []; for (let j = 0; j < n; j++) out.push(point(-PI + (j / n) * TAU, y)); return out; };
  return { k, point, section, params, disp, top: 0.125 * k, bottom: -0.118 * k };
}
function buildPelvis(S, PS) {
  const { k } = S, N = 28, list = [];
  const jeans = S.bottom === 'jean';
  const shade = (a, yn, p) => {
    const A = Math.abs(a); let c = S.pants, f = 1;
    f *= 1 - 0.18 * bell(a / 0.5) * sstep(-0.07, -0.11, yn);                                         // entrepierna
    f *= 1 - 0.12 * bell((A - PI) / 0.12) * sstep(0.02, -0.06, yn);
    if (jeans) {
      if (A > 2.35 && A < 2.95 && yn > -0.075 && yn < 0.04) f *= 0.9;                                 // bolsillos traseros
      f *= 1 - 0.14 * bell((A - 1.0) / 0.07) * bell((yn - 0.06) / 0.035);                             // bolsillos delanteros
      f *= 1 - 0.08 * bell((A - 1.5708) / 0.06);                                                       // costura lateral
      if (A < 0.9 && yn < 0.0) f *= 1 + 0.12 * sstep(0.0, -0.06, yn) * bell((A - 0.45) / 0.3);        // desgaste
    }
    if (yn > 0.09) f *= 0.92;                                                                          // pretina
    return cnoise(cmul(c, f), p, jeans ? 0.05 : 0.025);
  };
  const rings = [], cols = [];
  for (const [yn] of PELVIS_M) {
    const ring = PS.section(yn * k, N);
    rings.push(ring); cols.push(ring.map((p, j) => shade(ringAngle(j, N), yn, p)));
  }
  // polos hacia adentro del cuerpo (las tapas quedan ocultas por el torso y los muslos)
  list.push(surf(rings, cols, { capA: [0, 0.06 * k, 0], capB: [0, -0.06 * k, -0.005 * k] }));
  // cinturón (visible con la camisa adentro)
  if (S.tucked) {
    const yb = 0.104 * k, band = [];
    for (const dy of [-0.016 * k, 0.016 * k]) band.push(PS.section(yb + dy, 24).map((p) => { const r = Math.hypot(p[0], p[2]) || 1; return [p[0] * (1 + 0.004 * k / r), p[1], p[2] * (1 + 0.004 * k / r)]; }));
    list.push(surf(band, S.belt, {}));
    const front = PS.point(0, yb);
    list.push(boxGeo([0, yb, front[2] + 0.007 * k], [0.045 * k, 0.034 * k, 0.008 * k], lin('#9a9a96')));
  }
  if (S.apron) list.push(...apronLower(S, PS));
  return list;
}
// delantal (parte baja): cinta en la cintura con moño atrás y falda que cuelga hasta medio muslo, por delante de las piernas
function apronLower(S, PS) {
  const { k } = S, out = [], c = S.apronC, yw = 0.1 * k;
  const ring = (y, extra) => PS.section(y, 24).map((p) => { const r = Math.hypot(p[0], p[2]) || 1, f = 1 + extra / r; return [p[0] * f, y, p[2] * f]; });
  out.push(surf([ring(yw - 0.013 * k, 0.017 * k), ring(yw + 0.013 * k, 0.017 * k)], cmul(c, 0.92), {}));
  const back = PS.point(PI, yw);
  out.push(ellip([0, yw, back[2] - 0.022 * k], [0.032 * k, 0.013 * k, 0.012 * k], 6, 4, cmul(c, 0.9)));
  const front = PS.point(0, yw)[2] + 0.02 * k, rows = [];
  for (const [yn, flare, half] of [[0.112, 0.0, 1.0], [0.04, 0.008, 1.03], [-0.06, 0.02, 1.08], [-0.17, 0.034, 1.12], [-0.27, 0.046, 1.15], [-0.33, 0.052, 1.17]]) {
    const r = [];
    for (let j = 0; j <= 10; j++) {
      const a = -half + (j / 10) * 2 * half, s = Math.sin(a), co = Math.cos(a);
      const W = 0.175 * k * S.bw * (S.fem ? 1.06 : 1) + flare * k;
      r.push([W * spow(s, 0.8), yn * k, front - 0.1 * k * (1 - spow(co, 0.8)) + flare * 0.9 * k + 0.004 * k * Math.sin(a * 6 + S.phase)]);
    }
    rows.push(r);
  }
  out.push(surf(rows, (p) => cmul(cnoise(c, p, 0.02), 1 - 0.1 * Math.max(0, Math.sin(Math.atan2(p[0], p[2] + 0.1) * 6 + S.phase))), { closeU: false, inside: [0, -0.1 * k, -0.08 * k] }));
  return out;
}

// ---------------------------------------------------------------- BRAZOS
const UPPER = [[0.0, 0.049, 0.048, 0.006, 0.0], [-0.05, 0.049, 0.049, 0.005, 0.002], [-0.1, 0.044, 0.047, 0.003, 0.004], [-0.15, 0.041, 0.045, 0.001, 0.005], [-0.205, 0.039, 0.042, 0.0, 0.003], [-0.255, 0.037, 0.038, 0.0, 0.0], [-0.3, 0.037, 0.037, 0.0, -0.002]];
const FORE = [[0.0, 0.034, 0.034, 0.0, -0.003], [-0.03, 0.043, 0.039, 0.002, 0.0], [-0.08, 0.04, 0.035, 0.002, 0.002], [-0.14, 0.033, 0.028, 0.001, 0.002], [-0.195, 0.026, 0.025, 0.0, 0.002], [-0.235, 0.02, 0.027, 0.0, 0.001], [-0.25, 0.019, 0.027, 0.0, 0.0]];
const scaleRows = (rows, ky, kr) => rows.map(([y, rx, rz, cx, cz]) => [y * ky, rx * kr, rz * kr, cx * kr, cz * kr]);

function skinShade(S, base, p, extra = 1) { return cnoise(cmul(base || S.skin, extra), p, 0.025); }

function buildUpperArm(S, sx) {
  const { k } = S, D = S.D, kl = k * S.lt, out = { skin: [], cloth: [] };
  const rows = scaleRows(UPPER, D.upper / 0.3, kl);
  const musc = (a, y) => { const yn = y / (D.upper / 0.3); return 0.05 * bell(Math.cos(a) - 1, 0.6) * bell((yn + 0.16) / 0.05) * (S.fem ? 0.5 : 1); };
  if (S.sleeves !== 'larga') out.skin.push(limb(rows, 12, { sx, mod: musc, topR: 0.018 * k, col: (p) => skinShade(S, null, p) }));
  const sl = S.sleeves;
  if (sl === 'corta' || sl === 'arremangada') {
    const len = sl === 'corta' ? 0.15 : 0.24, R0 = (S.top === 'camisa' ? 0.06 : 0.056) * kl;
    const srows = [[0.0, R0, R0 * 0.97, 0.004 * k, -0.002 * k], [-0.05 * k, R0 * 0.97, R0 * 0.95, 0.003 * k, 0.0], [-len * 0.7 * k, R0 * 0.94, R0 * 0.94, 0.002 * k, 0.002 * k], [-len * k, R0 * 0.93, R0 * 0.93, 0.002 * k, 0.002 * k]];
    if (sl === 'arremangada') srows.push([-(len + 0.025) * k, R0 * 0.98, R0 * 0.98, 0.002 * k, 0.002 * k]);
    const ph = S.phase + sx;
    out.cloth.push(limb(srows, 16, {
      sx, bot: false, topR: 0.027 * k, mod: (a) => 0.03 * Math.sin(5 * a + ph),
      col: (p) => cnoise(cmul(S.shirt, (1 - 0.15 * Math.max(0, -Math.sin(5 * Math.atan2(p[0] * sx, p[2]) + ph))) * (p[1] < -(len - 0.012) * k ? 0.88 : 1)), p, 0.03),
    }));
    // ruedo que vuelve hacia el brazo (se ve el espesor de la manga)
    const yh = -(sl === 'corta' ? len : len + 0.025) * k, rIn = 0.04 * kl;
    out.cloth.push(surf([ringXZ(yh, R0 * 0.93, R0 * 0.93, 0.002 * k, 0.002 * k, 16, sx), ringXZ(yh + 0.004 * k, rIn, rIn, 0, 0.002 * k, 16, sx)], cmul(S.shirt, 0.8), { inside: [0, yh + 0.05 * k, 0] }));
  } else {
    // manga larga (buzo): hasta el codo
    const R0 = 0.057 * kl, ph = S.phase + sx;
    out.cloth.push(limb([[0.0, R0, R0 * 0.97, 0.004 * k, -0.002 * k], [-0.1 * k, R0 * 0.93, R0 * 0.93, 0.002 * k, 0.003 * k], [-0.2 * k, R0 * 0.88, R0 * 0.9, 0.0, 0.003 * k], [-D.upper, R0 * 0.85, R0 * 0.85, 0.0, 0.0]], 14, {
      sx, topR: 0.032 * k, mod: (a, y) => 0.035 * Math.sin(4 * a + ph + y * 40) * sstep(-0.12 * k, -0.28 * k, y), col: (p) => cnoise(S.shirt, p, 0.03),
    }));
  }
  return out;
}
/** Dedos de una mano (izquierda; sx espeja). pose: 'relax' | 'grip'. Devuelve geometrías en el marco de la muñeca. */
function handGeos(S, sx, pose) {
  const { k } = S, kh = k * (S.fem ? 0.93 : 1) * (S.build === 'heavy' ? 1.04 : 1), out = [];
  const palmC = cmix(S.skin, [S.skin[0] * 1.06, S.skin[1] * 0.98, S.skin[2] * 0.96], 0.5);
  // palma (dorso hacia +X en la izquierda; la palma mira a -X)
  const rows = [[0.0, 0.019, 0.026, 0.0, 0.0], [-0.02, 0.0185, 0.032, -0.002, 0.002], [-0.045, 0.0165, 0.038, -0.002, 0.002], [-0.07, 0.014, 0.041, -0.001, 0.001], [-0.09, 0.012, 0.042, 0.0, 0.0]].map(([y, rx, rz, cx, cz]) => [y * kh, rx * kh, rz * kh, cx * kh, cz * kh]);
  out.push(limb(rows, 8, { sx, p: 0.75, topR: 0.012 * kh, botR: 0.01 * kh, steps: 2, col: (p) => skinShade(S, p[0] * sx < 0 ? palmC : S.skin, p) }));
  // dedos: base (z), largo, radio, abanico, flexión [MCP, PIP, DIP]
  const F = [[0.029, 0.074, 0.0098, 0.08], [0.0095, 0.082, 0.0102, 0.02], [-0.0095, 0.077, 0.0096, -0.04], [-0.027, 0.06, 0.0086, -0.1]];
  const flex = pose === 'grip' ? [[0.55, 0.85, 0.45], [0.62, 0.92, 0.5], [0.66, 0.95, 0.52], [0.72, 1.0, 0.55]] : [[0.18, 0.28, 0.2], [0.26, 0.38, 0.25], [0.32, 0.45, 0.3], [0.4, 0.52, 0.32]];
  const nail = cmix(S.skin, [1.0, 0.82, 0.8], 0.45);
  F.forEach(([z, L, r, fan], i) => {
    const seg = [0.45, 0.3, 0.25].map((f) => f * L * kh);
    let p = [0, -0.083 * kh, z * kh], ang = 0;
    const pts = [p], radii = [r * kh];
    for (let s = 0; s < 3; s++) {
      ang += flex[i][s];
      const dir = [-Math.sin(ang) * Math.cos(fan), -Math.cos(ang) * Math.cos(fan), Math.sin(fan) * 0.6];
      p = vadd(p, vmul(vnorm(dir), seg[s])); pts.push(p); radii.push(r * kh * (1 - 0.1 * (s + 1)));
    }
    const P = pts.map((q) => [q[0] * sx, q[1], q[2]]);
    out.push(tube(P, radii, 5, (q) => {
      const tip = Math.hypot(q[0] - P[3][0], q[1] - P[3][1], q[2] - P[3][2]) < 0.015 * kh && q[0] * sx > P[3][0] * sx - 0.002;
      return skinShade(S, tip ? nail : S.skin, q);
    }, { ell: [0.9, 1], round: 0.8 }));
  });
  // pulgar
  const th = pose === 'grip' ? [[-0.006, -0.024, 0.022], [-0.03, -0.046, 0.036], [-0.058, -0.06, 0.032], [-0.074, -0.068, 0.022]] : [[-0.006, -0.024, 0.022], [-0.014, -0.045, 0.036], [-0.02, -0.062, 0.04], [-0.024, -0.078, 0.038]];
  out.push(tube(th.map((q) => [q[0] * kh * sx, q[1] * kh, q[2] * kh]), [0.0125 * kh, 0.0112 * kh, 0.0098 * kh, 0.009 * kh], 5, (q) => skinShade(S, null, q), { round: 0.8 }));
  return out;
}
function buildForearm(S, sx) {
  const { k } = S, D = S.D, kl = k * S.lt;
  const rows = scaleRows(FORE, D.fore / 0.25, kl);
  const sk = S.sleeves === 'larga' ? null : limb(rows, 12, { sx, col: (p) => skinShade(S, null, p, 1 - 0.07 * bell((p[1] + 0.01 * k) / (0.02 * k)) * (p[2] > 0 ? 1 : 0)) });
  const cloth = [];
  if (S.sleeves === 'larga') {
    const R0 = 0.05 * kl, ph = S.phase - sx;
    cloth.push(limb([[0.0, R0 * 0.9, R0 * 0.9, 0.0, -0.002 * k], [-0.08 * k, R0 * 0.92, R0 * 0.88, 0.0, 0.0], [-0.17 * k, R0 * 0.76, R0 * 0.72, 0.0, 0.0], [-0.205 * k, R0 * 0.7, R0 * 0.68, 0, 0], [-0.212 * k, R0 * 0.62, R0 * 0.64, 0, 0], [-0.235 * k, R0 * 0.6, R0 * 0.62, 0, 0]], 14, {
      sx, bot: false, mod: (a, y) => 0.04 * Math.sin(4 * a + ph + y * 60) * sstep(-0.02 * k, -0.06 * k, y) * (1 - sstep(-0.17 * k, -0.2 * k, y)),
      col: (p) => cnoise(cmul(S.shirt, p[1] < -0.205 * k ? 0.85 : 1), p, 0.03),
    }));
    cloth.push(surf([ringXZ(-0.235 * k, R0 * 0.6, R0 * 0.62, 0, 0, 14, sx), ringXZ(-0.231 * k, 0.019 * k, 0.026 * k, 0, 0, 14, sx)], cmul(S.shirt, 0.75), { inside: [0, -0.2 * k, 0] }));
  }
  // mano (relajada o agarrando) fusionada con la piel del antebrazo: una sola malla por variante
  const hand = (pose) => {
    const geos = handGeos(S, sx, pose);
    for (const g of geos) g.translate(0, -D.fore, 0);
    return merge(sk ? [sk.clone(), ...geos] : geos, 'mano:' + pose);
  };
  return { cloth, hand };
}

// ---------------------------------------------------------------- PIERNAS
const THIGH = [[0.0, 0.088, 0.086, 0.008, 0.003], [-0.06, 0.087, 0.085, 0.007, 0.005], [-0.13, 0.083, 0.082, 0.006, 0.007], [-0.2, 0.078, 0.078, 0.005, 0.008], [-0.27, 0.072, 0.073, 0.004, 0.008], [-0.33, 0.066, 0.068, 0.002, 0.006], [-0.38, 0.061, 0.063, 0.001, 0.003], [-0.42, 0.059, 0.06, 0.0, 0.0]];
const SHIN_PANTS = [[0.0, 0.055, 0.056, 0, 0], [-0.05, 0.057, 0.059, 0, -0.002], [-0.12, 0.056, 0.058, 0, -0.004], [-0.2, 0.054, 0.056, 0, -0.004], [-0.28, 0.052, 0.054, 0, -0.002], [-0.35, 0.051, 0.053, 0, 0], [-0.385, 0.0505, 0.053, 0, 0.001], [-0.4, 0.052, 0.055, 0, 0.002], [-0.415, 0.0515, 0.055, 0, 0.003], [-0.43, 0.054, 0.058, 0, 0.004], [-0.452, 0.055, 0.06, 0, 0.006]];
const SHIN_SKIN = [[0.0, 0.046, 0.048, 0, 0.003], [-0.04, 0.047, 0.05, 0, 0.0], [-0.09, 0.048, 0.053, 0, -0.006], [-0.14, 0.047, 0.054, 0, -0.009], [-0.2, 0.042, 0.048, 0, -0.008], [-0.27, 0.035, 0.04, 0, -0.005], [-0.33, 0.03, 0.034, 0, -0.003], [-0.37, 0.029, 0.031, 0, -0.002], [-0.4, 0.031, 0.033, 0, -0.002], [-0.44, 0.031, 0.034, 0, -0.002]];

function buildThigh(S, sx) {
  const { k } = S, D = S.D, kt = k * S.lt * (S.fem ? 1.06 : 1);
  const ease = S.bottom === 'jean' ? 1.0 : S.bottom === 'bermuda' ? 1.12 : 1.06;
  const jeans = S.bottom === 'jean', ph = S.phase * 1.3 + sx;
  let rows = scaleRows(THIGH, D.thigh / 0.42, kt * ease);
  const knee = -D.thigh;
  if (S.bottom === 'bermuda') rows = rows.filter((r) => r[0] > knee + 0.04 * k).concat([[knee + 0.012 * k, 0.064 * kt * ease, 0.066 * kt * ease, 0, 0.004 * k]]);
  const mod = (a, y) => {
    const back = Math.max(0, -Math.cos(a));
    return 0.035 * Math.sin(y / (0.018 * k) + ph) * back * sstep(knee + 0.1 * k, knee + 0.02 * k, y)    // arrugas atrás de la rodilla
      + 0.02 * Math.sin(3 * a + ph) * sstep(-0.05 * k, -0.25 * k, y);
  };
  const col = (p) => {
    const a = Math.atan2(p[0] * sx, p[2]), A = Math.abs(a), y = p[1];
    let f = 1;
    f *= 1 - 0.2 * Math.max(0, -Math.cos(a)) * Math.max(0, Math.sin(y / (0.018 * k) + ph)) * sstep(knee + 0.1 * k, knee + 0.02 * k, y);
    if (jeans) { f *= 1 + 0.1 * bell(a / 0.6) * bell((y + 0.14 * k) / (0.08 * k)) + 0.08 * bell(a / 0.5) * bell((y - knee - 0.02 * k) / (0.04 * k)); f *= 1 - 0.1 * bell((A - 1.5708) / 0.07); }
    else if (S.bottom === 'pantalon') f *= 1 + 0.06 * bell(a / 0.08);
    if (S.bottom === 'bermuda' && y < knee + 0.03 * k) f *= 0.86;
    return cnoise(cmul(S.pants, f), p, jeans ? 0.05 : 0.025);
  };
  const g = limb(rows, 14, { sx, mod, col, topR: 0.086 * kt * ease, bot: S.bottom !== 'bermuda' });
  const list = [g];
  if (S.bottom === 'bermuda') {
    const l = rows[rows.length - 1];
    list.push(surf([ringXZ(l[0], l[1], l[2], 0, l[4], 14, sx), ringXZ(l[0] + 0.006 * k, 0.05 * k, 0.052 * k, 0, 0.003 * k, 14, sx)], cmul(S.pants, 0.7), { inside: [0, l[0] + 0.05 * k, 0] }));
  }
  return list;
}
function buildShin(S, sx) {
  const { k } = S, D = S.D;
  if (S.bottom === 'bermuda') {
    const ks = k * S.lt, rows = scaleRows(SHIN_SKIN, D.shin / 0.42, ks);
    const sockTop = -(D.shin / 0.42) * 0.37;
    const col = (p) => {
      if (p[1] < sockTop * 1.0) return cnoise(cmul(S.sock, p[1] > sockTop - 0.008 * k ? 0.85 : 1), p, 0.03);
      const a = Math.atan2(p[0] * sx, p[2]);
      return skinShade(S, null, p, 1 + 0.04 * bell(a / 0.4) * bell((p[1] + 0.035 * k) / (0.02 * k)) - 0.05 * bell((p[1] - 0.0) / (0.02 * k)));
    };
    return { skin: [limb(rows, 12, { sx, col, mod: (a, y) => 0.06 * bell(a, 0.45) * bell((y + 0.035 * k) / (0.02 * k)) })] };
  }
  const ease = S.bottom === 'jean' ? 1.0 : 1.05, jeans = S.bottom === 'jean', ph = S.phase * 1.7 - sx;
  const rows = scaleRows(SHIN_PANTS, D.shin / 0.42, k * ease * S.lt * (S.fem ? 1.04 : 1));
  const brk = -0.37 * k;
  const mod = (a, y) => 0.05 * Math.sin(y / (0.011 * k) + ph + 2 * a) * sstep(brk, brk - 0.04 * k, y) + 0.025 * Math.sin(2 * a + ph) * sstep(-0.05 * k, -0.15 * k, y);
  const col = (p) => {
    const a = Math.atan2(p[0] * sx, p[2]), y = p[1];
    let f = 1 - 0.18 * Math.max(0, -Math.sin(y / (0.011 * k) + ph + 2 * a)) * sstep(brk, brk - 0.04 * k, y);
    if (y > -0.06 * k) f *= 1 - 0.12 * Math.max(0, -Math.cos(a));
    if (jeans) f *= 1 + 0.07 * bell(a / 0.5) * bell((y + 0.02 * k) / (0.05 * k)) - 0.09 * bell((Math.abs(a) - 1.5708) / 0.07);
    else if (S.bottom === 'pantalon') f *= 1 + 0.06 * bell(a / 0.08);
    if (y < -0.44 * k) f *= 0.85;
    return cnoise(cmul(S.pants, f), p, jeans ? 0.05 : 0.025);
  };
  const l = rows[rows.length - 1];
  const g = limb(rows, 14, { sx, mod, col, bot: false });
  const hem = surf([ringXZ(l[0], l[1], l[2], 0, l[4], 14, sx), ringXZ(l[0] + 0.01 * k, 0.034 * k, 0.036 * k, 0, 0.0, 14, sx)], cmul(S.pants, 0.6), { inside: [0, l[0] + 0.06 * k, 0] });
  return { cloth: [g, hem] };
}
// ---------------------------------------------------------------- CALZADO (marco del tobillo)
// z, semiancho, techo (y, k=1, con el tobillo a 0,095 del piso), corrimiento x (hacia el lado interno = −X en el pie izq.)
const SHOE = [[-0.072, 0.02, -0.04, 0.0], [-0.066, 0.033, -0.028, 0.0], [-0.05, 0.039, -0.02, 0.0], [-0.025, 0.041, -0.018, 0.0], [0.005, 0.043, -0.021, -0.002], [0.04, 0.045, -0.03, -0.004], [0.08, 0.048, -0.041, -0.006], [0.115, 0.05, -0.05, -0.007], [0.145, 0.049, -0.056, -0.008], [0.17, 0.044, -0.059, -0.008], [0.188, 0.035, -0.061, -0.007], [0.199, 0.022, -0.063, -0.006], [0.204, 0.008, -0.064, -0.005]];
function buildShoe(S, sx) {
  const { k } = S, D = S.D, list = [];
  const yb = -D.ankleH, soleT = D.sole, ySoleTop = yb + soleT;
  const leather = S.shoes !== 'zapatilla', boot = S.shoes === 'bota';
  const N = 12, rings = [], cols = [];
  for (const [z0, w0, top0, cx0] of SHOE) {
    const z = z0 * k, w = w0 * k * (leather ? 0.95 : 1) * (S.fem ? 0.94 : 1), cx = cx0 * k;
    let top = top0 * k * (leather && !boot ? 1.12 : 1);
    if (boot && z0 < 0.06) top = Math.max(top, (0.055 - Math.max(0, z0 - 0.0) * 0.6) * k);
    const bot = ySoleTop - 0.003 * k, yc = (top + bot) / 2, ring = [], rc = [];
    for (let j = 0; j < N; j++) {
      const b = (j / N) * TAU, s = Math.sin(b), c = Math.cos(b);
      const yy = c >= 0 ? yc + (top - yc) * spow(c, 0.9) : yc + (yc - bot) * spow(c, 0.35);
      const x = cx + w * spow(s, 0.8);
      const p = [x * sx, yy, z];
      ring.push(p);
      // colores: forro oscuro en la boca, punta, costuras y franja lateral
      let col = S.shoe;
      const mouth = !boot && z0 > -0.06 && z0 < 0.02 && c > 0.6;
      if (mouth) col = cmul(S.shoe, 0.25);
      else if (!leather && z0 > 0.15 && c < 0.6) col = cmix(S.shoe, S.sole, 0.6);                       // puntera
      else if (!leather && s * 1 > 0.55 && z0 > 0.0 && z0 < 0.12 && Math.abs(yy - (bot + 0.02 * k)) < 0.012 * k) col = cmix(S.shoe, S.lace, 0.7); // franja
      else if (leather && c > 0.3 && z0 > 0.12) col = cmul(S.shoe, 1.12);                                  // brillo de la punta
      rc.push(cnoise(col, p, leather ? 0.03 : 0.02));
    }
    rings.push(ring); cols.push(rc);
  }
  list.push(surf(rings, cols, { capA: [0, ySoleTop + 0.02 * k, -0.074 * k], capB: [-0.005 * k * sx, ySoleTop + 0.006 * k, 0.206 * k] }));
  // suela (con leve curvatura de punta)
  const sr = [], sc = [];
  for (const [z0, w0, , cx0] of SHOE) {
    const z = z0 * k, w = w0 * k * (leather ? 0.97 : 1.06) * (S.fem ? 0.94 : 1) + 0.002, cx = cx0 * k;
    const lift = 0.016 * k * sstep(0.13, 0.205, z0) + 0.004 * k * sstep(-0.05, -0.072, z0);
    const ring = [], rc = [];
    for (let j = 0; j < 8; j++) {
      const b = (j / 8) * TAU, s = Math.sin(b), c = Math.cos(b);
      const yy = (yb + lift + ySoleTop + 0.002) / 2 + spow(c, 0.3) * (ySoleTop + 0.002 - yb - lift) / 2;
      const p = [(cx + w * spow(s, 0.6)) * sx, yy, z];
      ring.push(p); rc.push(cnoise(cmul(S.sole, c < -0.5 ? 0.55 : 1), p, 0.03));
    }
    sr.push(ring); sc.push(rc);
  }
  list.push(surf(sr, sc, { capA: [0, (yb + ySoleTop) / 2, -0.076 * k], capB: [-0.005 * k * sx, (yb + ySoleTop) / 2 + 0.01 * k, 0.209 * k] }));
  // cordones
  if (!leather || S.shoes === 'zapato') {
    for (let i = 0; i < (leather ? 3 : 4); i++) {
      const z = (0.004 + i * 0.022) * k, top = monoShoeTop(z / k) * k + 0.002 * k;
      list.push(boxGeo([-0.004 * k * sx, top, z], [0.034 * k, 0.004 * k, 0.006 * k], cmul(S.lace, 0.95), [-0.35 + i * 0.05, 0, 0]));
    }
  }
  return list;
}
const _shoeTop = monoTable(SHOE.map((r) => [r[0], r[2]]));
const monoShoeTop = (z) => _shoeTop(z)[0];

// ---------------------------------------------------------------- CUELLO
function buildNeck(S) {
  const { k, fem } = S, D = S.D, N = 12;
  const axis = vnorm([0, D.headDY, D.headZ]), L = Math.hypot(D.headDY, D.headZ);
  const rx = (fem ? 0.05 : 0.057) * k * (S.build === 'heavy' ? 1.08 : 1), rz = (fem ? 0.046 : 0.053) * k * (S.build === 'heavy' ? 1.08 : 1);
  const rings = [];
  for (const t of [-0.25, 0.0, 0.25, 0.5, 0.75, 1.05]) {
    const c = vmul(axis, t * L), ring = [];
    for (let j = 0; j < N; j++) {
      const a = (j / N) * TAU, s = Math.sin(a), co = Math.cos(a);
      let r = 1 + (fem ? 0 : 0.11 * bell(a / 0.35) * bell((t - 0.62) / 0.12)) + 0.04 * bell((Math.abs(a) - 0.75) / 0.3) * (1 - t);
      if (Math.abs(wrapA(a)) > 2.2) r *= 1 + 0.06 * t;    // nuca
      ring.push([c[0] + s * rx * r, c[1], c[2] + co * rz * r]);
    }
    rings.push(ring);
  }
  const col = (p) => skinShade(S, null, p, 1 - 0.1 * bell((p[1] - L * 0.95) / (0.03 * k)) * (p[2] > 0 ? 1 : 0.4));
  return surf(rings, col, { capA: vmul(axis, -0.3 * L), capB: vmul(axis, 1.1 * L) });
}

// ---------------------------------------------------------------- CABEZA (marco de la cabeza: origen a la altura del conducto auditivo)
// y, semiancho, frente (z+), nuca (z−)  — k = 1, masculino
const HEAD = [
  [-0.118, 0.034, 0.028, 0.036], [-0.11, 0.031, 0.05, 0.033], [-0.102, 0.029, 0.072, 0.031], [-0.094, 0.033, 0.086, 0.03],
  [-0.084, 0.042, 0.094, 0.032], [-0.072, 0.05, 0.099, 0.037], [-0.06, 0.056, 0.102, 0.045], [-0.048, 0.061, 0.104, 0.056],
  [-0.034, 0.065, 0.105, 0.068], [-0.02, 0.068, 0.106, 0.079], [-0.006, 0.071, 0.106, 0.087], [0.008, 0.073, 0.105, 0.092],
  [0.022, 0.0745, 0.103, 0.095], [0.036, 0.0755, 0.106, 0.097], [0.05, 0.0755, 0.104, 0.097], [0.064, 0.074, 0.099, 0.095],
  [0.08, 0.0715, 0.093, 0.091], [0.096, 0.0665, 0.084, 0.085], [0.11, 0.0575, 0.071, 0.074], [0.122, 0.0445, 0.054, 0.057],
  [0.13, 0.029, 0.035, 0.037], [0.135, 0.0, 0.0, 0.0],
];
const _headT = monoTable(HEAD);
/** Forma de la cabeza: punto de superficie (a, y) y normal aproximada. */
function headShape(S) {
  const { k, fem } = S, F = S.face;
  const sw = k * F.w * (fem ? 0.97 : 1), sd = k * F.d * (fem ? 0.97 : 1);
  const taper = (yn) => (0.42 * sstep(-0.01, -0.07, yn) + 0.1 * sstep(-0.07, -0.1, yn)) * (2 - F.jaw);
  const pF = (yn) => lerp(0.95, 0.76, bell(yn / 0.075));
  const feat = (a, yn) => {
    const A = Math.abs(a); let d = 0;
    d += (fem ? 0.0018 : 0.0035) * F.brow * bell((yn - 0.042) / 0.009) * bell(a / 0.75);           // arco superciliar
    d -= 0.0085 * bell((yn - 0.022) / 0.012) * bell((A - 0.33) / 0.17);                              // cuencas
    d += 0.005 * bell((yn - 0.006) / 0.014) * bell((A - 0.85) / 0.3);                                // pómulos
    d -= 0.003 * bell((yn - 0.05) / 0.02) * bell((A - 1.25) / 0.25);                                 // sienes
    d += (fem ? 0.0035 : 0.002) * bell((yn + 0.02) / 0.02) * bell((A - 0.7) / 0.3);                  // mejillas
    d += 0.004 * bell((yn + 0.05) / 0.02) * bell(a / 0.42);                                          // boca
    d -= 0.002 * bell((yn + 0.067) / 0.006) * bell(a / 0.3);                                         // surco mentolabial
    d += (fem ? 0.003 : 0.005) * F.chin * bell((yn + 0.083) / 0.01) * bell(a / (fem ? 0.28 : 0.36)); // mentón
    if (!fem) d += 0.003 * F.jaw * bell((yn + 0.06) / 0.015) * bell((A - 1.45) / 0.3);               // ángulo mandibular
    d += 0.004 * bell((yn - 0.022) / 0.012) * bell(a / 0.1);                                         // raíz de la nariz
    return d;
  };
  const point = (a, y) => {
    const yn = y / k, [W0, F0, B0] = _headT(yn);
    const W = Math.max(W0, 1e-4) * sw, Fz = Math.max(F0, 1e-4) * sd, Bz = Math.max(B0, 1e-4) * sd;
    const s = Math.sin(a), c = Math.cos(a), front = c >= 0;
    const x = W * spow(s, front ? 0.85 : 0.9) * (front ? 1 - taper(yn) * c * c : 1);
    const z = (front ? Fz : Bz) * spow(c, front ? pF(yn) : 0.95);
    const D = front ? Fz : Bz, nx = x / (W * W), nz = z / (D * D), nl = Math.hypot(nx, nz) || 1;
    const dd = feat(a, yn) * k * sstep(0.135, 0.11, yn);
    return [x + (nx / nl) * dd, y, z + (nz / nl) * dd];
  };
  const O = [0, 0.02 * k, 0.0];
  const out = (p) => vnorm(vsub(p, O));
  // z de la cara para un x dado (cuadrante frontal) — bisección sobre el ángulo
  const surfZ = (x, y) => {
    let lo = 0, hi = PI / 2;
    for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (point(m, y)[0] < x) lo = m; else hi = m; }
    return point((lo + hi) / 2, y)[2];
  };
  return { point, out, surfZ, k };
}
function buildHeadSkin(S, HS) {
  const { k, fem } = S, N = 26, list = [];
  const ys = [-0.118, -0.106, -0.096, -0.086, -0.076, -0.066, -0.056, -0.046, -0.036, -0.026, -0.016, -0.006, 0.004, 0.014, 0.024, 0.034, 0.045, 0.058, 0.072, 0.087, 0.101, 0.113, 0.123, 0.13];
  const A = (j) => { const s = 2 * (j / N) - 1; return PI * (0.42 * s + 0.58 * s * Math.abs(s)); };
  const shadow = S.beard === 'sombra' || S.beard === 'no' ? (S.beard === 'sombra' ? 0.32 : 0.12) : 0.0;
  const beardC = cmix(S.skin, cmul(S.hairC, 0.9), 0.5);
  const scalp = cmix(S.skin, S.hairC, S.hairStyle === 'rapado' ? 0.55 : S.hairStyle === 'calvo' ? 0.0 : 0.35);
  const hl = hairline(S);
  const col = (p, a, yn) => {
    const Aa = Math.abs(a);
    let c = S.skin, f = 1;
    f *= 1 + 0.05 * bell((yn + 0.01) / 0.03) * bell((Aa - 0.75) / 0.35) * (fem ? 1.4 : 1);              // mejillas
    f *= 1 - 0.1 * bell((yn - 0.016) / 0.01) * bell((Aa - 0.33) / 0.16);                                // ojeras
    f *= 1 - 0.12 * bell((yn + 0.104) / 0.012);                                                          // bajo la mandíbula
    c = cmix(c, [c[0] * 1.08, c[1] * 0.9, c[2] * 0.88], 0.5 * bell((yn + 0.005) / 0.03) * bell((Aa - 0.8) / 0.3)); // rubor
    if (!fem && shadow > 0 && yn < -0.012 && Aa < 1.55) c = cmix(c, beardC, shadow * sstep(-0.012, -0.04, yn) * (1 - sstep(1.2, 1.55, Aa)) * (1 - 0.7 * bell((yn + 0.052) / 0.006) * bell(a / 0.45)));
    if (yn > hl(a) - 0.004) c = cmix(c, scalp, sstep(hl(a) - 0.004, hl(a) + 0.006, yn));
    return skinShade(S, c, p, f);
  };
  const rings = [], cols = [];
  for (const yn of ys) {
    const ring = [], rc = [];
    for (let j = 0; j < N; j++) { const a = A(j), p = HS.point(a, yn * k); ring.push(p); rc.push(col(p, a, yn)); }
    rings.push(ring); cols.push(rc);
  }
  list.push(surf(rings, cols, { capA: [0, -0.12 * k, -0.004 * k], capB: [0, 0.135 * k * 1.0, 0.0] }));
  return list;
}
function buildFace(S, HS) {
  const { k, fem } = S, F = S.face, list = [];
  // ---- ojos: globo con iris y pupila por color de vértice, párpados y línea de pestañas
  const eyeR = 0.0122 * k, ex = 0.0325 * k * F.eye, ey = 0.021 * k;
  const sclera = lin('#ece6dc'), pupil = [0.01, 0.008, 0.007];
  for (const sx of [-1, 1]) {
    const zS = HS.surfZ(ex, ey), c = [sx * ex, ey, zS + 0.0048 * k - eyeR];
    const polar = [0.16, 0.3, 0.46, 0.54, 0.8, 1.2, 1.7, 2.4], rings = [], rc = [];
    for (const th of polar) {
      const ring = [], cr = [];
      for (let j = 0; j < 8; j++) {
        const ph = (j / 8) * TAU, p = [c[0] + eyeR * Math.sin(th) * Math.cos(ph), c[1] + eyeR * Math.sin(th) * Math.sin(ph), c[2] + eyeR * Math.cos(th)];
        ring.push(p);
        cr.push(th < 0.2 ? pupil : th < 0.47 ? cmul(S.iris, th > 0.4 ? 0.55 : 1) : cmix(sclera, [0.85, 0.55, 0.5], th > 1.0 ? 0.15 : 0));
      }
      rings.push(ring); rc.push(cr);
    }
    list.push(surf(rings, rc, { capA: [c[0], c[1], c[2] + eyeR], capB: [c[0], c[1], c[2] - eyeR] }));
    // párpados: casquetes apenas mayores que el globo; el borde lleva la línea de pestañas
    for (const up of [1, -1]) {
      const R = eyeR * 1.06, rows = [], rcol = [];
      const edge = (ph) => (up > 0 ? 1.08 + 0.22 * (1 - Math.cos(ph)) : 1.2 + 0.2 * (1 - Math.cos(ph)));
      const steps = [0.25, 0.55, 0.85, 1.0];
      for (const t of steps) {
        const ring = [], cr = [];
        for (let j = 0; j <= 6; j++) {
          const ph = -1.35 + (j / 6) * 2.7, th = 0.2 + (edge(ph) - 0.2) * t;
          const p = [c[0] + R * Math.sin(th) * Math.sin(ph), c[1] + up * R * Math.cos(th), c[2] + R * Math.sin(th) * Math.cos(ph)];
          ring.push(p);
          const lash = t > 0.95 && up > 0 ? cmul(S.hairC, 0.45) : null;
          cr.push(lash || skinShade(S, null, p, t > 0.5 && t < 0.9 && up > 0 ? 0.88 : 0.97));
        }
        rows.push(ring); rcol.push(cr);
      }
      // margen interior (cierra el espesor del párpado contra el globo)
      const last = rows[rows.length - 1].map((p) => vadd(c, vmul(vsub(p, c), eyeR * 1.002 / R)));
      rows.push(last); rcol.push(rcol[rcol.length - 1]);
      list.push(surf(rows, rcol, { closeU: false, inside: c }));
    }
  }
  // ---- nariz (loft de secciones semielípticas apoyado sobre la cara)
  {
    const ns = F.nose, rows = [], cols = [];
    const prof = [[0.031, 0.0048, 0.004], [0.02, 0.0062, 0.0068], [0.006, 0.0078, 0.0118], [-0.007, 0.0098, 0.0172], [-0.017, 0.0138, 0.0215], [-0.025, 0.0152, 0.0185], [-0.031, 0.0128, 0.011], [-0.035, 0.008, 0.004]];
    for (const [yn, w, d] of prof) {
      const y = yn * k, z0 = HS.surfZ(0.0001, y) - 0.006 * k, ring = [], rc = [];
      for (let j = 0; j < 10; j++) {
        const a = (j / 10) * TAU, s = Math.sin(a), c = Math.cos(a);
        const p = [s * w * k * ns, y + (c < 0 ? 0 : -0.002 * k * bell(s / 0.5) * sstep(-0.02, -0.033, yn)), z0 + (c >= 0 ? c * d * k * ns : c * 0.01 * k)];
        ring.push(p);
        const nostril = yn < -0.026 && c < 0.45 && Math.abs(s) > 0.25;
        rc.push(skinShade(S, nostril ? cmul(S.skin, 0.45) : null, p, yn < -0.005 && yn > -0.026 ? 1.03 : 1));
      }
      rows.push(ring); cols.push(rc);
    }
    list.push(surf(rows, cols, { capA: [0, 0.034 * k, HS.surfZ(0.0001, 0.034 * k) - 0.006 * k], capB: [0, -0.037 * k, HS.surfZ(0.0001, -0.037 * k) - 0.004 * k] }));
  }
  // ---- labios
  {
    const zl = HS.surfZ(0.0001, -0.051 * k), lf = F.lip;
    list.push(ellip([0, -0.0478 * k, zl - 0.0058 * k], [0.0205 * k, 0.0042 * k * lf, 0.0072 * k], 10, 6, (p) => cnoise(cmul(S.lip, p[1] < -0.0495 * k ? 0.72 : 1), p, 0.02), [0.2, 0, 0]));
    list.push(ellip([0, -0.0552 * k, zl - 0.0068 * k], [0.0185 * k, 0.0052 * k * lf, 0.0075 * k], 10, 6, (p) => cnoise(cmul(S.lip, p[1] > -0.0525 * k ? 0.74 : 1.04), p, 0.02), [-0.25, 0, 0]));
  }
  // ---- orejas
  for (const sx of [-1, 1]) {
    const es = F.ear, h = 0.031 * k * es, w = 0.0175 * k * es, t = 0.0065 * k;
    const xb = HS.point(sx * PI / 2, 0.018 * k)[0];
    const g = ellip([0, 0, 0], [t, h, w], 8, 7, (p) => {
      const inner = p[0] > 0 && Math.hypot(p[1] / h, p[2] / w) < 0.7;
      return skinShade(S, inner ? ctint(S.skin, [0.82, 0.68, 0.66]) : null, p, 1);
    });
    // cuenco del lado de afuera (concha)
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      if (x > 0) P.setX(i, x - 0.0045 * k * bell(y / (h * 0.55), 1) * bell(z / (w * 0.6), 1));
      if (y < -h * 0.4) P.setZ(i, z * 0.85);                                   // lóbulo
    }
    g.computeVertexNormals();
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.22, 0.32 * sx, 0, 'YXZ'));
    if (sx < 0) { // espejar: la concha mira hacia afuera en ambas
      for (let i = 0; i < P.count; i++) P.setX(i, -P.getX(i));
      const ix = g.index.array; for (let q = 0; q < ix.length; q += 3) { const tmp = ix[q + 1]; ix[q + 1] = ix[q + 2]; ix[q + 2] = tmp; }
      g.computeVertexNormals();
    }
    g.applyMatrix4(m);
    g.translate(xb + sx * (t * 0.7), 0.018 * k, -0.008 * k);
    list.push(g);
  }
  return list;
}
// línea de implantación del pelo según el peinado: y(a) (marco de la cabeza / k)
function hairline(S) {
  const st = S.hairStyle, k = S.k;
  let keys;
  if (st === 'largo') keys = [[0, 0.1], [0.5, 0.096], [0.85, 0.074], [1.15, 0.0], [1.4, -0.062], [2.0, -0.075], [2.6, -0.062], [PI, -0.056]];
  else if (S.fem) keys = [[0, 0.1], [0.5, 0.096], [0.85, 0.08], [1.2, 0.05], [1.35, 0.036], [1.5, 0.05], [1.95, 0.052], [2.3, 0.0], [2.7, -0.04], [PI, -0.048]];
  else if (st === 'medio' || st === 'rulos') keys = [[0, 0.094], [0.45, 0.091], [0.8, 0.076], [1.12, 0.06], [1.22, 0.012], [1.36, -0.004], [1.46, 0.036], [1.92, 0.04], [2.2, 0.0], [2.65, -0.044], [PI, -0.055]];
  else keys = [[0, 0.097 - (S.age === 'mayor' ? 0.008 : 0)], [0.45, 0.094], [0.8, 0.076 + (S.age === 'mayor' ? 0.008 : 0)], [1.12, 0.062], [1.22, 0.012], [1.36, -0.004], [1.46, 0.052], [1.92, 0.056], [2.2, 0.0], [2.65, -0.042], [PI, -0.052]];
  const t = monoTable(keys);
  return (a) => t(Math.min(PI, Math.abs(wrapA(a))))[0];
}
function buildHair(S, HS) {
  const { k, fem } = S, st = S.hairStyle, out = [], hl = hairline(S);
  const base = S.hairC;
  const T = {
    corto: [0.016, 0.006, 0.008, 0.0025], rapado: [0.0032, 0.0026, 0.0026, 0.0015], medio: fem ? [0.022, 0.016, 0.018, 0.005] : [0.028, 0.012, 0.016, 0.004],
    rulos: [0.042, 0.033, 0.036, 0.012], calvo: [0.0015, 0.0055, 0.006, 0.0015], cola: [0.012, 0.008, 0.009, 0.003], rodete: [0.012, 0.008, 0.009, 0.003], largo: [0.018, 0.025, 0.02, 0.008],
  }[st] || [0.016, 0.006, 0.008, 0.0025];
  let [Tt, Ts, Tb, Te] = T;
  if (S.cap) { Tt = Math.min(Tt, 0.008); }
  const NA = 28, NV = 9, yTop = 0.135 * k;
  const ph = S.phase;
  const thick = (a, v, y) => {
    const A = Math.abs(wrapA(a)), back = sstep(1.3, 2.6, A);
    let t = lerp(Tt, lerp(Ts, Tb, back), sstep(0.15, 0.85, v));
    if (st === 'medio' && !fem) t += 0.012 * bell(a / 0.7) * sstep(0.45, 0.85, v);                    // jopo
    if (st === 'largo') t += 0.006 * bell((A - 1.5) / 0.5);                                            // cubre las orejas
    if (st === 'rulos') t += 0.009 * hash3(Math.round(a * 4), Math.round(v * 5), S.seed) * (1 - v * 0.5);
    else t *= 1 + 0.12 * Math.sin(a * 11 + ph) * Math.sin(v * 7 + ph);                                 // mechones
    if (st === 'calvo') t = A < 1.0 || v < 0.45 ? 0.0012 : t;
    const tt = lerp(t, Te, sstep(0.82, 1.0, v));
    return (S.cap && y > (capEdgeY(a) - 0.012) * k ? Math.min(tt, 0.007) : tt) * k;
  };
  const colAt = (a, v, p) => {
    const A = Math.abs(wrapA(a));
    let c = cmul(base, (1 - 0.18 * sstep(0.7, 1.0, v)) * (1 + 0.14 * bell(a / 0.9) * sstep(0.45, 0.0, v)) * (1 + 0.07 * Math.sin(a * 23 + ph)));
    if (st === 'calvo' && (A < 1.0 || v < 0.45)) c = cmix(S.skin, base, 0.1);
    if (st === 'rapado') c = cmix(c, S.skin, 0.25);
    return cnoise(c, p, 0.04);
  };
  const rings = [], cols = [];
  for (let iv = 1; iv <= NV + 1; iv++) {
    const v = Math.min(1, iv / NV), ring = [], rc = [];
    for (let j = 0; j < NA; j++) {
      const a = -PI + (j / NA) * TAU, yh = hl(a) * k;
      const y = lerp(yTop, yh, Math.pow(v, 1.5));
      const P = HS.point(a, y), n = HS.out(P);
      const t = iv === NV + 1 ? -0.0008 * k : thick(a, v, y);
      let p = vadd(P, vmul(n, t));
      if (st === 'medio' && !fem && v > 0.75) p = vadd(p, [0, 0, 0.004 * k * bell(a / 0.6)]);
      ring.push(p); rc.push(colAt(a, v, p));
    }
    rings.push(ring); cols.push(rc);
  }
  const topP = [0, yTop + thick(0, 0, yTop), 0];
  out.push(surf(rings, cols, { capA: topP }));
  // rodete
  if (st === 'rodete') out.push(ellip([0, (fem ? 0.112 : 0.118) * k, (fem ? -0.078 : -0.07) * k], fem ? [0.045 * k, 0.034 * k, 0.04 * k] : [0.03 * k, 0.025 * k, 0.028 * k], 10, 7, (p) => cnoise(base, p, 0.05), [0.6, 0, 0]));
  // cejas
  for (const sx of [-1, 1]) {
    const pts = [], rad = [];
    for (let i = 0; i < 5; i++) {
      const t = i / 4, a = sx * lerp(0.13, 0.74, t), y = lerp(0.04, 0.037, t) * k + 0.004 * k * Math.sin(t * PI);
      const P = HS.point(a, y);
      pts.push(vadd(P, vmul(HS.out(P), 0.0018 * k))); rad.push(lerp(0.0042, 0.0026, t) * k * S.face.brow);
    }
    out.push(tube(pts, rad, 4, cmul(base, 0.85), { ell: [0.45, 1], ref: [0, 0, 1] }));
  }
  // barba
  if (S.beard === 'corta' || S.beard === 'completa') {
    const full = S.beard === 'completa', TB = (full ? 0.007 : 0.003) * k;
    const NAb = 16, rows = [], rc = [];
    const top = (a) => { const A = Math.abs(a); return A < 0.5 ? -0.036 : lerp(-0.03, -0.012, sstep(0.5, 1.45, A)); };
    for (let iv = 0; iv <= 6; iv++) {
      const v = iv / 6, ring = [], cr = [];
      for (let j = 0; j <= NAb; j++) {
        const a = -1.5 + (j / NAb) * 3.0, y = lerp(top(a), -0.1 + 0.012 * sstep(0.6, 1.5, Math.abs(a)), v) * k;
        const P = HS.point(a, y), edge = Math.min(1, j / 2, (NAb - j) / 2, iv / 1.5, (6 - iv) / 2);
        let t = TB * edge * (full ? 1 + 0.35 * bell(a / 0.5) * sstep(0.3, 0.7, v) : 1);
        if (Math.abs(a) < 0.45 && y < -0.042 * k && y > -0.064 * k) t *= 0.15;          // boca
        const p = vadd(P, vmul(HS.out(P), t + 0.0006 * k));
        ring.push(p); cr.push(cnoise(cmix(S.skin, cmul(base, 0.92), 0.35 + 0.65 * Math.min(1, edge * 1.4)), p, 0.07));
      }
      rows.push(ring); rc.push(cr);
    }
    out.push(surf(rows, rc, { closeU: false, inside: [0, -0.05 * k, 0] }));
  }
  // gorra
  if (S.cap) out.push(...buildCap(S, HS, thick));
  // anteojos
  if (S.glasses) out.push(...buildGlasses(S, HS));
  return out;
}
// borde inferior de la gorra (marco de la cabeza / k)
const capEdgeY = (a) => lerp(0.062, 0.036, sstep(0.3, 2.4, Math.abs(wrapA(a))));
function buildCap(S, HS, thick) {
  const { k } = S, out = [], c = S.capC, NA = 24, rows = [], rc = [];
  const edgeY = capEdgeY;
  const off = (a, v, y) => Math.min(Math.max(thick(a, v, y), 0.004 * k), 0.012 * k) + 0.005 * k;   // separación del cuero cabelludo
  for (let iv = 0; iv < 7; iv++) {
    const v = 1 - iv / 7, ring = [], cr = [];
    for (let j = 0; j < NA; j++) {
      const a = -PI + (j / NA) * TAU, y = lerp(0.135 * k, edgeY(a) * k, Math.pow(v, 0.85));
      const P = HS.point(a, y), t = off(a, 0.2, y);
      const p = vadd(P, vmul(HS.out(P), t * (1 + 0.1 * (1 - v))));
      ring.push(p); cr.push(cnoise(cmul(c, iv === 0 ? 0.85 : 1 - 0.06 * Math.max(0, Math.sin(a * 6))), p, 0.02));
    }
    rows.push(ring); rc.push(cr);
  }
  rows.reverse(); rc.reverse();
  const last = rows[rows.length - 1];
  const inner = last.map((p) => vadd(p, [0, 0.008 * k, 0]).map((v, i) => (i === 1 ? v : v * 0.97)));
  rows.push(inner); rc.push(rc[rc.length - 1].map((q) => cmul(q, 0.6)));
  const topY = 0.135 * k + off(0, 0, 0.135 * k) * 1.1;
  out.push(surf(rows, rc, { capA: [0, topY, 0] }));
  out.push(ellip([0, topY, 0], [0.007 * k, 0.004 * k, 0.007 * k], 6, 4, cmul(c, 0.9)));
  // visera
  const vr = [], vc = [];
  for (let i = 0; i <= 8; i++) {
    const u = -1 + (i / 8) * 2, a = u * 0.78, y = edgeY(a) * k;
    const P = HS.point(a, y), root = vadd(P, vmul(HS.out(P), off(a, 0.95, y)));
    const L = 0.075 * k * (1 - 0.35 * u * u), dir = vnorm([Math.sin(a) * 0.5, -0.12, 1]);
    const loop = [];
    for (const [f, dy] of [[0, 0.0], [0.5, 0.004], [1, -0.006], [1, -0.011], [0.5, -0.006], [0, -0.005]]) loop.push(vadd(root, vadd(vmul(dir, L * f), [0, (dy - 0.012 * f * f) * k, 0])));
    vr.push(loop); vc.push(loop.map((p, j) => cnoise(cmul(c, j >= 3 ? 0.7 : 1), p, 0.02)));
  }
  const mid = (loop) => loop.reduce((a, p) => vadd(a, vmul(p, 1 / loop.length)), [0, 0, 0]);
  out.push(surf(vr, vc, { closeU: true, capA: mid(vr[0]), capB: mid(vr[vr.length - 1]) }));
  return out;
}
function buildGlasses(S, HS) {
  const { k } = S, out = [], col = S.glassesC, ex = 0.0325 * k * S.face.eye, ey = 0.021 * k;
  const zf = HS.surfZ(ex, ey) + 0.014 * k, r = 0.0016 * k;
  for (const sx of [-1, 1]) {
    const loop = [];
    for (let j = 0; j < 10; j++) {
      const a = (j / 10) * TAU, c = Math.cos(a), s = Math.sin(a);
      loop.push([sx * ex + spow(c, 0.6) * 0.025 * k, ey + spow(s, 0.6) * 0.017 * k - (s < 0 ? 0.002 * k : 0), zf - 0.003 * k * c * c]);
    }
    loop.push(loop[0]);
    out.push(tube(loop, loop.map(() => r * 1.2), 4, col, { capA: false, capB: false, ref: [0, 0, 1] }));
    // patilla
    const p0 = [sx * (ex + 0.026 * k), ey + 0.008 * k, zf - 0.004 * k];
    const back = HS.point(sx * 1.45, ey + 0.012 * k);
    out.push(tube([p0, [sx * (Math.abs(back[0]) + 0.003 * k), ey + 0.01 * k, zf - 0.04 * k], [sx * (Math.abs(back[0]) + 0.004 * k), ey + 0.01 * k, back[2] + 0.005 * k], [sx * (Math.abs(back[0]) - 0.002 * k), ey - 0.01 * k, back[2] - 0.012 * k]], [r, r, r, r], 4, col));
  }
  out.push(tube([[-ex + 0.024 * k, ey + 0.004 * k, zf - 0.001 * k], [0, ey + 0.008 * k, zf + 0.001 * k], [ex - 0.024 * k, ey + 0.004 * k, zf - 0.001 * k]], [r, r, r], 4, col));
  return out;
}
/** Cola de caballo o pelo largo: cuelga de su propio pivote (joint 'tail'). */
function buildTail(S, HS) {
  const { k } = S, base = S.hairC, st = S.hairStyle;
  if (st === 'cola') {
    const P = HS.point(PI, 0.03 * k), pivot = vadd(P, [0, 0, -0.008 * k]);
    const pts = [[0, 0, 0.004 * k], [0, -0.012 * k, -0.022 * k], [0, -0.06 * k, -0.04 * k], [0, -0.12 * k, -0.042 * k], [0, -0.18 * k, -0.035 * k], [0, -0.225 * k, -0.026 * k]];
    const rad = [0.014, 0.024, 0.027, 0.023, 0.016, 0.006].map((r) => r * k);
    const g = tube(pts, rad, 8, (p) => cnoise(cmul(base, 1 + 0.12 * Math.sin(Math.atan2(p[0], p[2]) * 5 + S.phase)), p, 0.05), { round: 0.9 });
    const tie = tube([[0, 0.006 * k, 0.012 * k], [0, -0.004 * k, -0.006 * k]], [0.016 * k, 0.015 * k], 8, lin(['#1a1a1a', '#8e2f3b', '#2b4a7a'][Math.floor(frac(S.phase) * 3)]));
    return { pivot, geos: [g, tie], kind: 'cola' };
  }
  if (st === 'largo') {
    const P = HS.point(PI, -0.01 * k), pivot = vadd(P, [0, 0, 0.012 * k]);
    const rows = [], rc = [];
    for (const [yn, w, dz] of [[0.02, 0.07, 0.0], [-0.04, 0.082, -0.012], [-0.11, 0.095, -0.03], [-0.18, 0.105, -0.045], [-0.24, 0.11, -0.055], [-0.28, 0.1, -0.06]]) {
      const ring = [], cr = [];
      for (let j = 0; j < 12; j++) {
        const a = (j / 12) * TAU, s = Math.sin(a), c = Math.cos(a);
        const x = s * w * k, bulge = 0.035 * k * (1 - (s * s));
        const z = dz * k - bulge * 0.6 + (c > 0 ? 0.006 * k : -0.012 * k) * Math.abs(c);
        const y = yn * k - (yn < -0.25 ? 0.03 * k * (0.5 + 0.5 * Math.sin(s * 9 + S.phase)) : 0);
        const p = [x, y, z]; ring.push(p); cr.push(cnoise(cmul(base, 1 + 0.1 * Math.sin(s * 13 + S.phase)), p, 0.05));
      }
      rows.push(ring); rc.push(cr);
    }
    return { pivot, geos: [surf(rows, rc, { capA: [0, 0.03 * k, -0.004 * k], capB: [0, -0.3 * k, -0.07 * k] })], kind: 'largo' };
  }
  return null;
}

// ---------------------------------------------------------------- OBJETOS EN LA MANO (marco de la muñeca)
const PROPS = ['glass', 'bottle', 'item', 'phone', 'card', 'slices', 'tool'];
function buildProp(S, sx, name) {
  const { k } = S, D = S.D, gc = [0, 0, 0], out = {};
  if (!PROPS.includes(name)) return null;
  // offsets de la palma respecto del centro del agarre
  const rel = (x, y, z) => [(x - D.gripL[0]) * sx, y - D.gripL[1], z - D.gripL[2]];
  const r = rng(Math.floor(S.seed * 31 + 7));
  const want = (n) => n === name;
  // vaso de cerveza (eje del vaso = +Z de la muñeca, el pulgar)
  const beer = r() < 0.7;
  if (want('glass')) {
    const body = lin(beer ? '#c98a24' : '#3a170b'), foam = lin('#f1ead8'), rows = [], rc = [];
    for (const [z, rr, c] of [[-0.045, 0.0, body], [-0.045, 0.029, body], [0.035, 0.032, body], [0.06, 0.034, beer ? foam : body], [0.08, 0.035, beer ? foam : lin('#9b9187')], [0.08, 0.031, beer ? foam : body]]) {
      const ring = [], cr = [];
      for (let j = 0; j < 12; j++) { const a = (j / 12) * TAU; const p = [gc[0] + Math.cos(a) * rr, gc[1] + Math.sin(a) * rr, gc[2] + z]; ring.push(p); cr.push(c); }
      rows.push(ring); rc.push(cr);
    }
    out.glass = surf(rows.slice(1), rc.slice(1), { capA: [gc[0], gc[1], gc[2] - 0.045], capB: [gc[0], gc[1], gc[2] + 0.075] });
  }
  // porrón (botella ámbar con etiqueta)
  if (want('bottle')) {
    const glass = lin('#3d1d08'), label = lin('#e8dcbc'), rows = [], rc = [];
    for (const [z, rr, c] of [[-0.075, 0.029, glass], [-0.03, 0.031, label], [0.03, 0.031, label], [0.05, 0.03, glass], [0.085, 0.016, glass], [0.12, 0.0125, glass], [0.135, 0.0135, lin('#b9b2a2')]]) {
      const ring = [], cr = [];
      for (let j = 0; j < 10; j++) { const a = (j / 10) * TAU; const p = [gc[0] + Math.cos(a) * rr, gc[1] + Math.sin(a) * rr, gc[2] + z]; ring.push(p); cr.push(c); }
      rows.push(ring); rc.push(cr);
    }
    out.bottle = surf(rows, rc, { capA: [gc[0], gc[1], gc[2] - 0.077], capB: [gc[0], gc[1], gc[2] + 0.136] });
  }
  // producto (lata o paquete) — mismo agarre
  const cl = lin(['#c8102e', '#1f5aa6', '#f2b705', '#2e7d32', '#e8e2d0'][Math.floor(r() * 5)]), isCan = r() < 0.5;
  if (want('item')) {
    out.item = isCan
      ? surf([0, 1, 2, 3].map((i) => { const z = [-0.06, -0.055, 0.055, 0.06][i], rr = [0.03, 0.033, 0.033, 0.03][i]; const ring = []; for (let j = 0; j < 10; j++) { const a = (j / 10) * TAU; ring.push([gc[0] + Math.cos(a) * rr, gc[1] + Math.sin(a) * rr, gc[2] + z]); } return ring; }), (p) => (Math.abs(p[2] - gc[2]) > 0.05 ? lin('#c9cbcf') : cl), { capA: [gc[0], gc[1], gc[2] - 0.061], capB: [gc[0], gc[1], gc[2] + 0.061] })
      : boxGeo(gc, [0.05, 0.07, 0.13], (p) => cmul(cl, p[2] > gc[2] + 0.03 ? 0.75 : 1));
  }
  // celular: apoyado en la palma, pantalla hacia afuera de la palma
  if (want('phone')) {
    const c = rel(-0.019 * k, -0.075 * k, 0.004 * k);
    out.phone = boxGeo(c, [0.0085, 0.148, 0.071], (p) => (p[0] * -sx > 0.003 ? lin('#0d1a2a') : lin('#2a2c30')));   // p: coords. locales de la caja
  }
  // tarjeta entre pulgar e índice
  const cc = rel(-0.012 * k, -0.088 * k, 0.03 * k);
  if (want('card')) out.card = boxGeo(cc, [0.002, 0.054, 0.085], (p) => (p[2] > 0.02 ? lin('#c9a227') : lin('#1d4f91')));
  // fetas de fiambre sobre papel, en la palma abierta
  if (want('slices')) {
    const c = rel(-0.026 * k, -0.07 * k, 0.0), list = [boxGeo(c, [0.003, 0.16, 0.12], lin('#f3efe4'))];
    for (let i = 0; i < 4; i++) list.push(ellip([c[0] - sx * (0.004 + i * 0.0025), c[1] + (i - 1.5) * 0.012, c[2] + (i % 2 ? 0.006 : -0.006)], [0.0012, 0.045, 0.045], 9, 3, lin(i % 2 ? '#d98c8c' : '#e7a3a0')));
    out.slices = merge(list, 'fetas');
  }
  // destornillador en el puño: el mango cruza la mano (eje Z de la muñeca) y el vástago de acero sale
  // por el lado del meñique (−Z): con la palma hacia adentro y el antebrazo adelante, apunta hacia abajo
  const toolC = lin(['#c62828', '#f2b705', '#1d6fb8'][Math.floor(r() * 3)]);
  if (want('tool')) {
    const steel = lin('#b9bec4'), rows = [], rc = [];
    for (const [z, rr, c] of [[0.052, 0.011, toolC], [0.03, 0.0145, toolC], [-0.025, 0.0145, toolC], [-0.045, 0.0105, toolC], [-0.05, 0.0034, steel], [-0.148, 0.0034, steel], [-0.156, 0.0016, steel]]) {
      const ring = [], cr = [];
      for (let j = 0; j < 8; j++) { const a = (-j / 8) * TAU; ring.push([gc[0] + Math.cos(a) * rr, gc[1] + Math.sin(a) * rr, gc[2] + z]); cr.push(c); }
      rows.push(ring); rc.push(cr);
    }
    out.tool = surf(rows, rc, { capA: [gc[0], gc[1], gc[2] + 0.056], capB: [gc[0], gc[1], gc[2] - 0.158] });
  }
  return out[name] || null;
}

// ---------------------------------------------------------------- PERSONA
/**
 * Persona realista, articulada. Mira hacia +Z; origen en el piso entre los pies
 * (pose 'sit': en el piso bajo el asiento de una silla de 0,45 m, manos sobre la mesa de 0,75 m).
 * Opciones: pose, shirt, pants, skin, hair, height, seed (como antes) y además
 * gender 'm'|'f', apron (true|color), cap (true|color), glasses, build 'slim'|'average'|'heavy',
 * top 'remera'|'polo'|'camisa'|'buzo', bottom 'jean'|'pantalon'|'bermuda', shoes, hairStyle, beard.
 */
export function makePerson(M, opts = {}) {
  const o = opts || {};
  const S = spec(o), D = S.D, k = S.k, MT = mats();
  const g = new THREE.Group(); g.name = 'persona';
  const J = {};
  const G = (name, parent, x, y, z) => { const n = new THREE.Group(); n.name = name; n.position.set(x, y, z); parent.add(n); J[name] = n; return n; };
  G('hips', g, 0, D.hipY, 0);
  G('torso', J.hips, 0, D.waistDY, 0);
  G('neck', J.torso, 0, D.neckDY, D.neckZ);
  G('head', J.neck, 0, D.headDY, D.headZ);
  for (const [s, sx] of [['L', 1], ['R', -1]]) {
    G('shoulder' + s, J.torso, sx * D.shX, D.shY, D.shZ);
    G('elbow' + s, J['shoulder' + s], 0, -D.upper, 0);
    G('wrist' + s, J['elbow' + s], sx * D.gripL[0], -D.fore + D.gripL[1], D.gripL[2]);   // centro del agarre
    G('hip' + s, J.hips, sx * D.hipX, 0, 0);
    G('knee' + s, J['hip' + s], 0, -D.thigh, 0);
    G('ankle' + s, J['knee' + s], 0, -D.shin, 0);
  }
  const addMesh = (parent, geo, key, name) => {
    if (!geo) return null;
    const m = new THREE.Mesh(geo, MT[key]); m.name = name; m.castShadow = true; m.receiveShadow = true;
    parent.add(m); return m;
  };
  const seg = (parent, parts, name) => { const r = {}; for (const key of Object.keys(parts)) r[key] = addMesh(parent, merge(parts[key], name + ':' + key), key, name + ':' + key); return r; };
  // tronco
  const PS = pelvisShape(S);
  const torsoMeshes = seg(J.torso, { cloth: buildTorso(S, {}, PS) }, 'torso');
  seg(J.hips, { cloth: buildPelvis(S, PS) }, 'pelvis');
  seg(J.neck, { skin: [buildNeck(S)] }, 'cuello');
  const HS = headShape(S);
  seg(J.head, { skin: [...buildHeadSkin(S, HS), ...buildFace(S, HS)], hair: buildHair(S, HS) }, 'cabeza');
  const tail = buildTail(S, HS);
  if (tail) { G('tail', J.head, tail.pivot[0], tail.pivot[1], tail.pivot[2]); seg(J.tail, { hair: tail.geos }, 'pelo'); }
  // extremidades
  const hands = {}, props = {}, makeProp = {};
  for (const [s, sx] of [['L', 1], ['R', -1]]) {
    const ua = buildUpperArm(S, sx);
    seg(J['shoulder' + s], ua, 'brazo' + s);
    const fa = buildForearm(S, sx);
    if (fa.cloth.length) seg(J['elbow' + s], { cloth: fa.cloth }, 'manga' + s);
    // la mano de agarre y los objetos se crean recién cuando se usan (ver Rig.apply)
    hands[s] = { relax: addMesh(J['elbow' + s], fa.hand('relax'), 'skin', 'manoRelajada' + s), grip: null, make: () => addMesh(J['elbow' + s], fa.hand('grip'), 'skin', 'manoAgarre' + s) };
    props[s] = {};
    makeProp[s] = (name) => { const geo = buildProp(S, sx, name); return geo ? addMesh(J['wrist' + s], geo, 'prop', name + s) : null; };
    seg(J['hip' + s], { cloth: buildThigh(S, sx) }, 'muslo' + s);
    seg(J['knee' + s], buildShin(S, sx), 'pierna' + s);
    seg(J['ankle' + s], { shoe: buildShoe(S, sx) }, 'pie' + s);
  }
  // datos
  const joints = {};
  for (const n of JOINTS) joints[n] = J[n];
  if (J.tail) joints.tail = J.tail;
  g.userData = { kind: 'person', height: S.H, seed: S.seed, pose: o.pose || 'stand', gender: S.gender, build: S.build, look: { top: S.top, bottom: S.bottom, shoes: S.shoes, hair: S.hairStyle, beard: S.beard, cap: S.cap, apron: S.apron, glasses: S.glasses } };
  hidden(g.userData, 'joints', joints);
  hidden(g.userData, 'dims', D);
  hidden(g.userData, 'parts', { hands, props, makeProp, chest: torsoMeshes.cloth, tail: J.tail ? { joint: J.tail, kind: tail.kind } : null });
  const rig = new Rig(g);
  hidden(g.userData, 'rig', rig);
  const setPose = (name = 'stand') => { rig.setPose(name); return g; };
  hidden(g.userData, 'setPose', setPose);
  setPose(o.pose || 'stand');
  return g;
}
// Referencias no serializables en userData (Object3D.clone/toJSON no las copian).
function hidden(obj, key, value) {
  Object.defineProperty(obj, key, { value, enumerable: false, writable: true, configurable: true });
  return value;
}

// =====================================================================
// RIG: poses mezclables + cinemática inversa
// =====================================================================
export const JOINTS = ['hips', 'torso', 'neck', 'head', 'shoulderL', 'elbowL', 'wristL', 'shoulderR', 'elbowR', 'wristR', 'hipL', 'kneeL', 'ankleL', 'hipR', 'kneeR', 'ankleR'];
const SIDES = ['L', 'R'];
const nV = () => new THREE.Vector3(), nQ = () => new THREE.Quaternion();
const _e = new THREE.Euler(), _m4 = new THREE.Matrix4(), Q_ID = new THREE.Quaternion();
const qEuler = (q, x, y, z, order = 'XYZ') => q.setFromEuler(_e.set(x, y, z, order));
const lerpAngle = (a, b, t) => a + wrapA(b - a) * t;
// temporales privados de cada función (así no hay alias entre llamadas anidadas)
const T2 = [nV(), nV(), nV(), nV(), nV(), nV(), nV()];
const TA = { tgt: nV(), pole: nV(), palm: nV(), goal: nV(), w: nV(), eff: nV(), err: nV(), ax: nV(), cur: nV(), des: nV(), cr: nV(), tp: nV(), tq: nQ(), tqi: nQ(), fq: nQ(), q1: nQ() };
const TH = { tp: nV(), tq: nQ(), sq: nQ(), sp: nV(), ep: nV() };
const TL = { tgt: nV(), pole: nV(), fq: nQ(), qhi: nQ(), lq: nQ() };
const TJ = { tp: nV(), tq: nQ(), np: nV(), nq: nQ() };
const TM = { hp: nV(), hq: nQ() };
const TK = { tp: nV(), tq: nQ(), hp: nV(), v: nV(), qi: nQ() };
const TX = { hq: nQ(), cur: nV(), des: nV(), q: nQ(), q2: nQ() };
const TS = { fL: nV(), fR: nV(), qL: nQ(), qR: nQ(), p1: nV(), p2: nV() };
const TG = { a: nV(), b: nV() };
const TI = { f: nV(), q: nQ(), pole: nV() };
const TD = { m: nV(), tgt: nV(), dir: nV(), pole: nV(), palm: nV(), lip: nV(), off: nV(), hq: nQ(), f: nV() };
const TP = { pole: nV(), palm: nV() };
const TAp = { hq: nQ(), d: nQ(), f: nV() };

/** Pose completa (lo que se mezcla entre acciones). Todo en el marco de la persona salvo 'root'. */
export class Pose {
  constructor() {
    this.root = { x: 0, y: 0, z: 0, yaw: 0 };
    this.hips = new THREE.Vector3();
    this.q = {}; for (const n of JOINTS) this.q[n] = new THREE.Quaternion();
    this.breath = 0;
    this.grip = { L: 0, R: 0 };
    this.prop = { L: '', R: '' };
    this.sway = 0;
  }
  copy(o) {
    Object.assign(this.root, o.root); this.hips.copy(o.hips);
    for (const n of JOINTS) this.q[n].copy(o.q[n]);
    this.breath = o.breath; this.grip.L = o.grip.L; this.grip.R = o.grip.R; this.prop.L = o.prop.L; this.prop.R = o.prop.R; this.sway = o.sway;
    return this;
  }
}

// IK de 2 huesos en el marco del padre de la cadena. sign = +1 brazos (codo: rotation.x < 0), −1 piernas (rodilla > 0).
// Devuelve el ángulo de la bisagra y deja en outQ la rotación local del primer hueso.
const ARM_SOFT = 0.05;   // fracción del alcance del brazo donde empieza la zona suave del IK
function twoBone(S, T, pole, a, b, sign, outQ, soft = 0) {
  const [d, pp, u, bend, Y, Z, X] = T2;
  d.subVectors(T, S);
  let D = d.length();
  if (D < 1e-6) { d.set(0, -1, 0); D = 1e-6; } else d.divideScalar(D);
  const L = (a + b) * 0.9993;
  if (soft > 0) {
    // IK "suave": cerca de la extensión completa la distancia se comprime (exponencial, continua en
    // valor y derivada). Evita el chasquido del codo al estirarse del todo: el brazo queda apenas flexionado
    // y la mano se queda ~1 cm corta de un objetivo que está justo al límite del alcance.
    const ds = L * (1 - soft), w = L - ds;
    if (D > ds) D = ds + w * (1 - Math.exp(-(D - ds) / w));
  }
  D = clamp(D, Math.abs(a - b) + 1e-4, L);
  const cosA = clamp((a * a + D * D - b * b) / (2 * a * D), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
  pp.copy(pole).addScaledVector(d, -pole.dot(d));
  if (pp.lengthSq() < 1e-10) { pp.set(0, 0, 1).addScaledVector(d, -d.z); if (pp.lengthSq() < 1e-10) pp.set(1, 0, 0).addScaledVector(d, -d.x); }
  pp.normalize();
  u.copy(d).multiplyScalar(cosA).addScaledVector(pp, sinA);          // dirección del primer hueso
  bend.copy(d).multiplyScalar(sinA).addScaledVector(pp, -cosA);      // hacia dónde dobla el segundo (⊥ u)
  const ang = Math.acos(clamp((D * cosA - a) / b, -1, 1));
  Y.copy(u).negate(); Z.copy(bend).multiplyScalar(sign); X.crossVectors(Y, Z);
  _m4.makeBasis(X, Y, Z);
  outQ.setFromRotationMatrix(_m4);
  return -sign * ang;
}

export class Rig {
  /** person: grupo creado por makePerson (nuevo) o por la versión vieja de props_outdoor.js. */
  constructor(person) {
    this.obj = person;
    const ud = person.userData || {};
    const j = this.j = ud.joints || {};
    this.ok = ['hips', 'torso', 'neck', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'hipL', 'hipR', 'kneeL', 'kneeR'].every((n) => j[n]);
    this.d = ud.dims || (this.ok ? measureOld(j, ud) : null);
    this.parts = ud.parts || null;
    this.rest = {};
    if (this.ok) for (const n of JOINTS) if (j[n]) this.rest[n] = j[n].position.clone();
    this.seed = Number.isFinite(ud.seed) ? ud.seed : Math.round((ud.height || 1.7) * 1000);
    this._P = new Pose();
  }
  pose() { return new Pose(); }
  /** Pose de reposo: caderas en su lugar, todas las rotaciones en cero, raíz donde está el objeto. */
  reset(P) {
    P.root.x = this.obj.position.x; P.root.y = this.obj.position.y; P.root.z = this.obj.position.z; P.root.yaw = this.obj.rotation.y;
    if (this.ok) P.hips.copy(this.rest.hips); else P.hips.set(0, 0.93, 0);
    for (const n of JOINTS) P.q[n].identity();
    P.breath = 0; P.grip.L = 0; P.grip.R = 0; P.prop.L = ''; P.prop.R = ''; P.sway = 0;
    return P;
  }
  // ------------------------------------------------ marcos (espacio de la persona)
  _torso(P, outP, outQ) {
    outQ.copy(P.q.hips).multiply(P.q.torso);
    outP.copy(this.rest.torso).applyQuaternion(P.q.hips).add(P.hips);
  }
  /** Posición (espacio de la persona) de: hipL/R, torso, shoulderL/R, neck, head. */
  jointPos(P, name, out = new THREE.Vector3()) {
    const R = this.rest, J = TJ;
    if (name === 'hipL' || name === 'hipR') return out.copy(R[name]).applyQuaternion(P.q.hips).add(P.hips);
    this._torso(P, J.tp, J.tq);
    if (name === 'torso') return out.copy(J.tp);
    if (name === 'shoulderL' || name === 'shoulderR' || name === 'neck') return out.copy(R[name]).applyQuaternion(J.tq).add(J.tp);
    if (name === 'head') {
      J.np.copy(R.neck).applyQuaternion(J.tq).add(J.tp);
      J.nq.copy(J.tq).multiply(P.q.neck);
      return out.copy(R.head).applyQuaternion(J.nq).add(J.np);
    }
    return out.copy(P.hips);
  }
  /** Orientación de la cabeza (espacio de la persona). */
  headQ(P, out = new THREE.Quaternion()) { return out.copy(P.q.hips).multiply(P.q.torso).multiply(P.q.neck).multiply(P.q.head); }
  /** Boca en el espacio de la persona (para beber). */
  mouth(P, out = new THREE.Vector3()) {
    const m = this.d.mouth;
    this.jointPos(P, 'head', TM.hp); this.headQ(P, TM.hq);
    return out.set(m[0], m[1], m[2]).applyQuaternion(TM.hq).add(TM.hp);
  }
  // ------------------------------------------------ columna y mirada
  spine(P, { pitch = 0, yaw = 0, roll = 0, tPitch = 0, tYaw = 0, tRoll = 0 } = {}) {
    qEuler(P.q.hips, pitch, yaw, roll, 'YXZ');
    qEuler(P.q.torso, tPitch, tYaw, tRoll, 'YXZ');
  }
  /** Gira cuello y cabeza (yaw +: hacia la izquierda; pitch +: mirar abajo; roll: inclinar). */
  head(P, yaw = 0, pitch = 0, roll = 0) {
    const y = clamp(yaw, -1.45, 1.45), p = clamp(pitch, -0.75, 0.85);
    qEuler(P.q.neck, p * 0.35, y * 0.42, roll * 0.4, 'YXZ');
    qEuler(P.q.head, p * 0.65, y * 0.58, roll * 0.6, 'YXZ');
  }
  /** Ángulos (yaw, pitch) para mirar un punto (espacio de la persona), relativos al torso actual. */
  lookAngles(P, target) {
    const K = TK;
    this._torso(P, K.tp, K.tq);
    this.jointPos(P, 'head', K.hp);
    K.v.subVectors(target, K.hp).applyQuaternion(K.qi.copy(K.tq).invert());
    return { yaw: Math.atan2(K.v.x, K.v.z), pitch: Math.atan2(-K.v.y, Math.hypot(K.v.x, K.v.z)) };
  }
  // ------------------------------------------------ brazos
  /** Brazo por ángulos: pitch (− adelante), roll (abre), yaw (gira el brazo), flexión del codo (+), torsión del antebrazo. */
  armFK(P, side, pitch = 0, roll = 0, yaw = 0, elbow = 0.15, twist = 0) {
    const sx = side === 'L' ? 1 : -1;
    qEuler(P.q['shoulder' + side], pitch, yaw * sx, roll * sx, 'XYZ');
    qEuler(P.q['elbow' + side], -Math.max(0, elbow), twist * sx, 0, 'XYZ');
    P.q['wrist' + side].identity();
  }
  /**
   * Lleva la mano a 'target' (espacio de la persona); 'pole': hacia dónde apunta el codo.
   * at: 'grip' (centro de lo que se agarra) | 'palm' (centro de la palma) | 'wrist'.
   * palm: dirección deseada de la palma (gira el antebrazo) o null.
   */
  armIK(P, side, target, pole, { at = 'grip', palm = null, twist = 0 } = {}) {
    if (!this.ok) return;
    const d = this.d, A = TA, sx = side === 'L' ? 1 : -1, sN = 'shoulder' + side, eN = 'elbow' + side;
    A.tgt.copy(target); A.pole.copy(pole);
    const hasPalm = !!palm; if (hasPalm) A.palm.copy(palm).normalize();
    this._torso(P, A.tp, A.tq); A.tqi.copy(A.tq).invert();
    const S = this.rest[sN];
    // El punto de la mano (agarre o palma) se descompone en: avance sobre el eje del antebrazo (antebrazo
    // "efectivo" más largo) + desvío lateral hacia la palma. Sin iteraciones: no hay realimentación
    // entre la torsión y la posición, así el brazo nunca salta de solución.
    const off = at === 'wrist' || !d.gripL ? null : (at === 'palm' ? d.palmL : d.gripL);
    const lat = off ? Math.abs(off[0]) : 0, b = d.fore + (off ? -off[1] : 0);
    A.goal.copy(A.tgt).sub(A.tp).applyQuaternion(A.tqi);
    A.pole.applyQuaternion(A.tqi).normalize();
    if (hasPalm) A.des.copy(A.palm).applyQuaternion(A.tqi);       // palma deseada (marco del torso)
    const solve = (palmT) => {
      A.w.copy(A.goal);
      if (lat > 0 && palmT) A.w.addScaledVector(palmT, -lat);
      return twoBone(S, A.w, A.pole, d.upper, b, 1, P.q[sN], ARM_SOFT);
    };
    // palma de referencia: la deseada o, si no hay, la neutra de una primera solución
    let th;
    if (hasPalm) th = solve(A.des);
    else {
      th = solve(null);
      A.fq.copy(P.q[sN]).multiply(qEuler(A.q1, th, twist, 0, 'XYZ'));
      A.cur.set(-sx, 0, 0).applyQuaternion(A.fq);
      th = solve(lat > 0 ? A.cur : null);
    }
    let tw = twist;
    if (hasPalm) {
      // torsión del antebrazo para que la palma mire hacia 'palm' (todo en el marco del torso)
      A.fq.copy(P.q[sN]).multiply(qEuler(A.q1, th, 0, 0, 'XYZ'));
      A.ax.set(0, -1, 0).applyQuaternion(A.fq);
      A.cur.set(-sx, 0, 0).applyQuaternion(A.fq);
      A.cr.copy(A.des);
      A.cur.addScaledVector(A.ax, -A.cur.dot(A.ax)); A.cr.addScaledVector(A.ax, -A.cr.dot(A.ax));
      const dl = A.cr.length();
      if (A.cur.lengthSq() > 1e-8 && dl > 1e-4) {
        // torsión posible ±1,7 rad; más allá vuelve suave a neutra (continua en ±π: sin saltos de palma).
        // Si la palma pedida queda casi paralela al antebrazo, la torsión se desvanece (dirección inestable).
        const a = Math.atan2(A.err.crossVectors(A.cur, A.cr).dot(A.ax), A.cur.dot(A.cr)), m = Math.abs(a), wgt = sstep(0.18, 0.42, dl);
        tw = -(m <= 1.7 ? a : Math.sign(a) * 1.7 * (PI - m) / (PI - 1.7)) * wgt + twist * (1 - wgt);
      }
    }
    qEuler(P.q[eN], th, tw, 0, 'XYZ');
    // corrección de posición con la torsión ya fija (no realimenta la torsión: sigue siendo continuo)
    for (let it = 0; off && it < 2; it++) {
      this._handPoint(P, side, off, A.eff);
      A.err.copy(A.tgt).sub(A.eff).applyQuaternion(A.tqi);
      if (A.err.lengthSq() < 1e-8) break;
      A.w.add(A.err);
      th = twoBone(S, A.w, A.pole, d.upper, b, 1, P.q[sN], ARM_SOFT);
      qEuler(P.q[eN], th, tw, 0, 'XYZ');
    }
    P.q['wrist' + side].identity();
  }
  /** Punto de la mano (offset en el marco de la muñeca izquierda; se espeja) en espacio de la persona. */
  _handPoint(P, side, off, out) {
    const sx = side === 'L' ? 1 : -1, R = this.rest, H = TH;
    this._torso(P, H.tp, H.tq);
    H.sq.copy(H.tq).multiply(P.q['shoulder' + side]);
    H.sp.copy(R['shoulder' + side]).applyQuaternion(H.tq).add(H.tp);
    H.ep.copy(R['elbow' + side]).applyQuaternion(H.sq).add(H.sp);
    H.sq.multiply(P.q['elbow' + side]);
    return out.set(off[0] * sx, off[1] - this.d.fore, off[2]).applyQuaternion(H.sq).add(H.ep);
  }
  /** Punto de agarre (lo que se tiene en la mano) en espacio de la persona. */
  gripPoint(P, side, out = new THREE.Vector3()) { return this._handPoint(P, side, this.d.gripL || [0, 0, 0], out); }
  /** Orientación del antebrazo/mano (espacio de la persona). */
  handQ(P, side, out = new THREE.Quaternion()) {
    return out.copy(P.q.hips).multiply(P.q.torso).multiply(P.q['shoulder' + side]).multiply(P.q['elbow' + side]);
  }
  /** Orienta el objeto de la mano (articulación wrist) para que su eje (+Z) apunte a 'dir' (espacio de la persona). */
  holdAxis(P, side, dir, maxAng = 0.9) {
    const X = TX;
    this.handQ(P, side, X.hq);
    X.cur.set(0, 0, 1).applyQuaternion(X.hq); X.des.copy(dir).normalize();
    X.q.setFromUnitVectors(X.cur, X.des);
    const ang = 2 * Math.acos(clamp(X.q.w, -1, 1));
    if (ang > maxAng) { X.q2.copy(X.q); X.q.copy(Q_ID).slerp(X.q2, maxAng / ang); }   // (sin alias: slerpQuaternions pisaría X.q)
    P.q['wrist' + side].copy(X.q2.copy(X.hq).invert().multiply(X.q).multiply(X.hq));
  }
  // ------------------------------------------------ piernas
  /** Tobillo de un pie apoyado. Huella (x, z) = tobillo con el pie plano; pitch + = talón arriba (pivotea en la bola), − = punta arriba (en el talón). */
  foot(x, z, yaw, pitch, lift, outPos, outQ) {
    const d = this.d, ah = d.ankleH, c = Math.cos(pitch), s = Math.sin(pitch);
    let py, pz;
    if (pitch >= 0) { py = ah * c + d.ballFwd * s; pz = d.ballFwd + ah * s - d.ballFwd * c; }
    else { py = ah * c - d.heelBack * s; pz = -d.heelBack + ah * s + d.heelBack * c; }
    outPos.set(x + pz * Math.sin(yaw), py + lift, z + pz * Math.cos(yaw));
    if (outQ) qEuler(outQ, pitch, yaw, 0, 'YXZ');
    return outPos;
  }
  /** Lleva el tobillo a 'ankle' (espacio de la persona); la rodilla apunta a 'pole'; el pie toma 'footQ'. */
  legIK(P, side, ankle, pole, footQ = null) {
    if (!this.ok) return;
    const L = TL, hN = 'hip' + side, kN = 'knee' + side, aN = 'ankle' + side, d = this.d;
    L.qhi.copy(P.q.hips).invert();
    L.tgt.copy(ankle).sub(P.hips).applyQuaternion(L.qhi);
    L.pole.copy(pole).applyQuaternion(L.qhi).normalize();
    const hasF = !!footQ; if (hasF) L.fq.copy(footQ);
    const th = twoBone(this.rest[hN], L.tgt, L.pole, d.thigh, d.shin, -1, P.q[hN]);
    qEuler(P.q[kN], th, 0, 0, 'XYZ');
    if (hasF && this.j[aN]) { L.lq.copy(P.q.hips).multiply(P.q[hN]).multiply(P.q[kN]).invert(); P.q[aN].copy(L.lq.multiply(L.fq)); }
  }
  /** Altura de cadera para que ambas piernas lleguen a sus tobillos (mínimo suave, sin trabar rodillas). */
  hipHeight(aL, aR, x = 0, z = 0, flex = 0.012) {
    const d = this.d, L = (d.thigh + d.shin) * 0.992, hx = d.hipX;
    const reach = (a, sx) => { const dx = a.x - (x + sx * hx), dz = a.z - z; return a.y + Math.sqrt(Math.max(1e-4, L * L - dx * dx - dz * dz)); };
    const h1 = reach(aL, 1), h2 = reach(aR, -1), kk = 0.03, h = Math.max(kk - Math.abs(h1 - h2), 0) / kk;
    return Math.min(Math.min(h1, h2) - h * h * kk * 0.25, this.rest.hips.y) - flex;
  }
  // ------------------------------------------------ cuerpo completo
  /**
   * Piernas apoyadas en dos huellas fl / fr = { x, z, yaw, pitch, lift } (espacio de la persona).
   * w: peso −1 (pierna derecha) .. +1 (izquierda). lean: inclinación hacia adelante. Opcional: yaw de la pelvis.
   */
  planted(P, fl, fr, { w = 0, lean = 0, sway = 0, breath = 0, flex = 0.004, yaw = 0, crouch = 0 } = {}) {
    const d = this.d, k = d.k, T = TS;
    this.foot(fl.x, fl.z, fl.yaw || 0, fl.pitch || 0, fl.lift || 0, T.fL, T.qL);
    this.foot(fr.x, fr.z, fr.yaw || 0, fr.pitch || 0, fr.lift || 0, T.fR, T.qR);
    const aw = Math.min(1, Math.abs(w));
    const cx = lerp((T.fL.x + T.fR.x) / 2, w >= 0 ? T.fL.x - d.hipX * 0.6 : T.fR.x + d.hipX * 0.6, aw * 0.5) + sway * 0.006 * k;
    const cz = lerp((fl.z + fr.z) / 2, w >= 0 ? fl.z : fr.z, aw * 0.4) + lean * 0.03 * k;
    P.hips.set(cx, 0, cz);
    P.hips.y = this.hipHeight(T.fL, T.fR, cx, cz, flex + 0.01 * k * aw) - crouch;   // crouch: agacharse (las piernas se resuelven así)
    const roll = 0.045 * w;
    this.spine(P, { yaw, roll, pitch: 0.02 + lean * 0.16 + crouch * 1.5, tRoll: -roll * 0.5, tPitch: 0.02 + lean * 0.05 + (d.stoop || 0) });
    P.breath = breath;
    this.legIK(P, 'L', T.fL, T.p1.set(Math.sin(fl.yaw || 0) + 0.08, 0.2, Math.cos(fl.yaw || 0)), T.qL);
    this.legIK(P, 'R', T.fR, T.p2.set(Math.sin(fr.yaw || 0) - 0.08, 0.2, Math.cos(fr.yaw || 0)), T.qR);
  }
  /** De pie, quieto: w peso (−1 der. .. +1 izq.), fwd: pie libre adelante, spread: separación extra. */
  stand(P, { w = 0.3, fwd = 0.05, spread = 0, toe = 0.12, arms = true, breath = 0, sway = 0, lean = 0, crouch = 0 } = {}) {
    const d = this.d, k = d.k, hx = d.hipX, aw = Math.min(1, Math.abs(w)), freeL = w < 0;
    const fl = { x: hx + 0.012 * k + spread + (freeL ? 0.018 * k * aw : 0), z: freeL ? fwd * aw : 0, yaw: toe, pitch: freeL ? 0.06 * aw : 0 };
    const fr = { x: -hx - 0.012 * k - spread - (!freeL ? 0.018 * k * aw : 0), z: !freeL ? fwd * aw : 0, yaw: -toe, pitch: !freeL ? 0.06 * aw : 0 };
    this.planted(P, fl, fr, { w, lean, sway, breath, crouch });
    if (arms) {
      const roll = 0.045 * w;
      this.armFK(P, 'L', 0.03 + breath * 0.012, 0.13 + roll * 0.4, 0.05, 0.16, 0.1);
      this.armFK(P, 'R', 0.05 + breath * 0.012, 0.13 - roll * 0.4, 0.05, 0.13, 0.1);
    }
  }
  /**
   * Marcha. phase: ciclos (0 = apoyo del talón izquierdo); amt: 0..1 (0 = parado, para arrancar/frenar);
   * stride: largo de ciclo (2 pasos, m); arms: amplitud del braceo; carry {L,R}: brazo ocupado.
   */
  gait(P, phase, { amt = 1, stride = null, arms = 1, carry = null, speed = 1.2 } = {}) {
    const d = this.d, k = d.k, hx = lerp(d.hipX + 0.012 * k, d.hipX * 0.92, amt), T = TS, G = TG;
    const L = (stride || 1.32 * k) * amt, beta = 0.62, A = (L * beta) / 2;
    for (const side of SIDES) {
      const sx = side === 'L' ? 1 : -1, toe = lerp(0.12, 0.09, amt) * sx, p = frac(phase + (side === 'L' ? 0 : 0.5)), x = sx * hx;
      const fp = side === 'L' ? T.fL : T.fR, fq = side === 'L' ? T.qL : T.qR;
      if (p < beta) {
        const z = A - 2 * A * (p / beta) + 0.02 * amt;
        const pitch = (p < 0.08 ? lerp(-0.26, 0, sstep(0, 0.08, p)) : p > 0.4 ? lerp(0, 0.46, sstep(0.4, beta, p)) : 0) * amt;
        this.foot(x, z, toe, pitch, 0, fp, fq);
      } else {
        // vuelo: Hermite entre el despegue (punta) y el contacto (talón), con velocidades parecidas a las de apoyo
        const s = (p - beta) / (1 - beta);
        const p0 = this.foot(x, -A + 0.02 * amt, toe, 0.46 * amt, 0, G.a, null), p1 = this.foot(x, A + 0.02 * amt, toe, -0.26 * amt, 0, G.b, null);
        const m = ((-2 * A * (1 - beta)) / beta) * 0.6, s2 = s * s, s3 = s2 * s;
        const z = (2 * s3 - 3 * s2 + 1) * p0.z + (s3 - 2 * s2 + s) * m + (-2 * s3 + 3 * s2) * p1.z + (s3 - s2) * m;
        const y = lerp(p0.y, p1.y, s) + 0.028 * k * amt * Math.sin(PI * Math.pow(s, 0.8));
        const pitch = (lerp(0.46, -0.06, sstep(0, 0.45, s)) + lerp(0, -0.2, sstep(0.55, 1, s))) * amt;
        fp.set(lerp(p0.x, p1.x, s), y, z);
        qEuler(fq, pitch, toe, 0, 'YXZ');
      }
    }
    const c = Math.cos(phase * TAU), sn = Math.sin(phase * TAU);
    const yawP = -0.075 * amt * c, roll = 0.04 * amt * sn, px = 0.02 * amt * sn;
    P.hips.set(px, 0, 0);
    P.hips.y = this.hipHeight(T.fL, T.fR, px, 0, 0.004 + 0.006 * amt);
    this.spine(P, { pitch: 0.02 + 0.015 * amt, yaw: yawP, roll, tPitch: 0.02 + 0.01 * amt + 0.02 * amt * Math.min(speed, 1.6) + (d.stoop || 0), tYaw: -yawP * 1.6, tRoll: -roll * 0.7 });
    this.legIK(P, 'L', T.fL, T.p1.set(0.06, 0.1, 1), T.qL);
    this.legIK(P, 'R', T.fR, T.p2.set(-0.06, 0.1, 1), T.qR);
    // braceo opuesto a las piernas, con algo de retraso
    const ca = Math.cos((phase - 0.04) * TAU) * amt * arms;
    for (const side of SIDES) {
      const sx = side === 'L' ? 1 : -1, busy = carry && carry[side];
      const sw = (busy ? 0.25 : 1) * 0.27 * ca * sx;     // izq.: atrás cuando avanza la pierna izquierda
      // con amt = 0 queda igual que los brazos sueltos de parado (o los que llevan algo)
      const rest = busy ? 0.6 : side === 'L' ? 0.18 : 0.15;
      this.armFK(P, side, lerp(side === 'L' ? 0.03 : 0.05, -0.05, amt) + sw, lerp(0.13, 0.12, amt), lerp(0.05, 0.06, amt), lerp(rest, busy ? 0.55 : 0.18, amt) + 0.45 * Math.max(0, -sw), lerp(0.1, 0.15, amt));
    }
  }
  /** Sentado. seat: altura del asiento sobre el piso de la persona; feet: [[x, z, pitch?, lift?], [...]] (tobillos izq./der.). */
  sit(P, { seat = 0.45, back = -0.035, lean = 0.06, feet = null, knees = 1, pelvis = -0.1 } = {}) {
    const d = this.d, k = d.k, I = TI;
    P.hips.set(0, seat + d.seatOff, back * k);
    this.spine(P, { pitch: pelvis, tPitch: -pelvis + lean + (d.stoop || 0) * 0.5 });
    const f = feet || [[0.11 * k, 0.36 * k], [-0.11 * k, 0.38 * k]];
    SIDES.forEach((side, i) => {
      const sx = side === 'L' ? 1 : -1, ff = f[i];
      this.foot(ff[0], ff[1], 0.14 * sx, ff[2] || 0, ff[3] || 0, I.f, I.q);
      this.legIK(P, side, I.f, I.pole.set(0.18 * sx * knees, 0.5, 1), I.q);
    });
  }
  /**
   * Sostiene un vaso / botella en 'at' (espacio de la persona). drink 0..1 lo lleva a la boca inclinándolo
   * (la cabeza tiene que estar ya puesta en P: la boca sale de ahí).
   */
  holdDrink(P, side, at, drink = 0, prop = 'glass') {
    const sx = side === 'L' ? 1 : -1, k = this.d.k, D = TD;
    P.grip[side] = 1; P.prop[side] = prop;
    const lipLen = prop === 'bottle' ? 0.135 : prop === 'glass' ? 0.08 : 0.06;
    const tau = (prop === 'bottle' ? 1.7 : 1.15) * clamp(drink, 0, 1);
    // dirección horizontal de la cara
    this.headQ(P, D.hq); D.f.set(0, 0, 1).applyQuaternion(D.hq); D.f.y = 0;
    if (D.f.lengthSq() < 1e-6) D.f.set(0, 0, 1); D.f.normalize();
    D.dir.set(0, Math.cos(tau), 0).addScaledVector(D.f, -Math.sin(tau));       // eje fondo → boca del recipiente
    D.tgt.copy(at);
    if (drink > 0.001) {
      this.mouth(P, D.m);
      D.lip.copy(D.m).addScaledVector(D.dir, -lipLen).addScaledVector(D.f, 0.008 * k).add(D.off.set(0, -0.004 * k, 0));
      D.tgt.lerp(D.lip, sstep(0, 0.75, drink));                          // llega a la boca a 3/4: el resto es inclinar
    }
    this.armIK(P, side, D.tgt, D.pole.set(sx * 0.9, -0.9, lerp(-0.25, 0.45, drink)), { palm: D.palm.set(-sx, 0.15 * drink, 0.1 * drink) });
    this.holdAxis(P, side, D.dir, 1.5);
  }
  /** Mano apoyada (palma abajo) sobre una superficie: 'at' = punto de apoyo de la palma. */
  palmDown(P, side, at, pole = null) {
    const sx = side === 'L' ? 1 : -1;
    this.armIK(P, side, at, pole || TP.pole.set(sx, -0.7, -0.6), { at: 'palm', palm: TP.palm.set(0, -1, 0) });
  }
  // ------------------------------------------------ aplicar / mezclar
  apply(P, { root = true } = {}) {
    if (root) { this.obj.position.set(P.root.x, P.root.y, P.root.z); this.obj.rotation.set(0, P.root.yaw, 0); }
    if (!this.ok) return;
    const j = this.j;
    j.hips.position.copy(P.hips);
    for (const n of JOINTS) if (j[n]) j[n].quaternion.copy(P.q[n]);
    const pa = this.parts;
    if (!pa) return;
    if (pa.chest) pa.chest.scale.set(1 + 0.008 * P.breath, 1 + 0.004 * P.breath, 1 + 0.018 * P.breath);
    for (const s of SIDES) {
      const h = pa.hands && pa.hands[s];
      if (h) {
        const gr = P.grip[s] > 0.5;
        if (gr && !h.grip && h.make) h.grip = h.make();
        if (h.relax) h.relax.visible = !gr || !h.grip;
        if (h.grip) h.grip.visible = gr;
      }
      const pr = pa.props && pa.props[s], want = P.prop[s];
      if (pr) {
        if (want && !(want in pr) && pa.makeProp && pa.makeProp[s]) pr[want] = pa.makeProp[s](want);
        for (const name in pr) if (pr[name]) pr[name].visible = want === name;
      }
    }
    if (pa.tail) {
      // la cola cuelga derecha siguiendo el rumbo de la cabeza; el pelo largo acompaña al torso
      const X = TAp;
      this.headQ(P, X.hq);
      if (pa.tail.kind === 'cola') { X.f.set(0, 0, 1).applyQuaternion(X.hq); qEuler(X.d, 0.06 * P.sway, Math.atan2(X.f.x, X.f.z), 0.1 * P.sway, 'YXZ'); }
      else { X.d.copy(P.q.hips).multiply(P.q.torso); }
      pa.tail.joint.quaternion.copy(X.hq.invert().multiply(X.d));
    }
  }
  blend(A, B, w, out) {
    const t = clamp(w, 0, 1);
    out.root.x = lerp(A.root.x, B.root.x, t); out.root.y = lerp(A.root.y, B.root.y, t); out.root.z = lerp(A.root.z, B.root.z, t);
    out.root.yaw = lerpAngle(A.root.yaw, B.root.yaw, t);
    out.hips.lerpVectors(A.hips, B.hips, t);
    // seguro aunque 'out' sea A o B (slerpQuaternions copiaría A encima de B antes de usarlo)
    for (const n of JOINTS) { TAp.d.copy(B.q[n]); out.q[n].copy(A.q[n]).slerp(TAp.d, t); }
    out.breath = lerp(A.breath, B.breath, t); out.sway = lerp(A.sway, B.sway, t);
    for (const s of SIDES) { out.grip[s] = lerp(A.grip[s], B.grip[s], t); out.prop[s] = t < 0.5 ? A.prop[s] : B.prop[s]; }
    return out;
  }
  // ------------------------------------------------ poses estáticas (setPose)
  setPose(name = 'stand') {
    const P = this.reset(this._P), d = this.d;
    if (!this.ok || !d) return;
    const k = d.k, r = rng(Math.floor(this.seed) * 13 + name.length * 17);
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const look = (r() - 0.5) * 0.4;
    switch (name) {
      case 'walk':
        this.gait(P, 0.3, { amt: 1 });
        this.head(P, look * 0.3, 0.05);
        break;
      case 'sit':
        this.sit(P, {});
        this.head(P, look, 0.12);
        this.palmDown(P, 'L', V(0.15 * k, 0.765, 0.45 * k));
        this.holdDrink(P, 'R', V(-0.13 * k, 0.75 + 0.055, 0.47 * k), 0, 'glass');
        break;
      case 'stool':
        this.sit(P, { seat: 0.75, back: 0.03, lean: 0.24, pelvis: -0.05, knees: 0.6, feet: [[0.1 * k, 0.23 * k, 0.12, 0.285], [-0.11 * k, 0.48 * k, 0.2, 0.24]] });
        this.head(P, look, 0.1);
        this.palmDown(P, 'L', V(0.13 * k, 1.07, 0.5 * k));
        this.holdDrink(P, 'R', V(-0.1 * k, 1.05 + 0.08, 0.5 * k), 0, 'bottle');
        break;
      case 'drink':
        this.stand(P, { w: 0.5 });
        this.head(P, 0, -0.3);
        this.holdDrink(P, 'R', V(-0.12 * k, 1.2 * k, 0.3 * k), 1, 'bottle');
        this.armFK(P, 'L', 0.04, 0.12, 0, 0.2, 0.1);
        break;
      case 'cashier':
      case 'lean':
        this.stand(P, { w: 0.25, lean: name === 'lean' ? 0.8 : 0.35, arms: false });
        this.head(P, look * 0.5, 0.3);
        this.palmDown(P, 'L', V(0.2 * k, 1.01, 0.44 * k));
        this.palmDown(P, 'R', V(-0.2 * k, 1.01, 0.44 * k));
        break;
      case 'slice':
        this.stand(P, { w: 0.2, lean: 1, arms: false });
        this.head(P, -0.15, 0.5);
        P.grip.R = 1;
        this.armIK(P, 'R', V(-0.17 * k, 1.0, 0.45 * k), V(-1, -0.6, -0.3), { palm: V(1, 0, 0.3) });
        this.armIK(P, 'L', V(0.12 * k, 0.95, 0.38 * k), V(1, -0.8, -0.3), { at: 'palm', palm: V(0, 1, 0) });
        break;
      case 'point':
        this.stand(P, { w: -0.3, arms: false });
        this.head(P, -0.1, 0.35);
        this.armIK(P, 'R', V(-0.1 * k, 1.12 * k, 0.6 * k), V(-0.6, -1, 0), { at: 'palm', palm: V(0, -1, 0) });
        this.armFK(P, 'L', 0.03, 0.13, 0.05, 0.16, 0.1);
        break;
      case 'phone':
        this.stand(P, { w: 0.4, arms: false });
        this.head(P, -0.1, 0.55);
        P.prop.R = 'phone';
        this.armIK(P, 'R', V(-0.05 * k, 1.12 * k, 0.3 * k), V(-0.6, -1, -0.3), { at: 'palm', palm: V(0.2, 1, 0.3) });
        this.armFK(P, 'L', 0.02, 0.13, 0, 0.25, 0.1);
        break;
      case 'talk':
        this.stand(P, { w: 0.35, arms: false });
        this.head(P, look, 0.0);
        this.armIK(P, 'R', V(-0.18 * k, 1.05 * k, 0.32 * k), V(-0.8, -1, -0.2), { at: 'palm', palm: V(0.3, 1, 0.2) });
        this.armFK(P, 'L', 0.03, 0.13, 0.05, 0.16, 0.1);
        break;
      default:
        this.stand(P, { w: (r() - 0.5) * 0.8 });
        this.head(P, look, 0.03);
    }
    this.apply(P, { root: false });
    this.obj.updateMatrixWorld(true);
    this.obj.userData.pose = name;
  }
}
/** Medidas de una persona vieja (props_outdoor.js) a partir de sus articulaciones. */
function measureOld(j, ud) {
  const k = (ud.height || 1.72) / 1.72;
  const len = (o) => (o ? o.position.length() : 0);
  const hipY = j.hips.position.y, thigh = len(j.kneeL) || 0.425 * k, upper = len(j.elbowL) || 0.31 * k;
  const mano = j.elbowL.getObjectByName ? j.elbowL.getObjectByName('mano') : null;
  const pie = j.kneeL.getObjectByName ? j.kneeL.getObjectByName('pie') : null;
  const fore = mano ? mano.position.length() : 0.265 * k;
  const shin = pie ? pie.position.length() : hipY - thigh - 0.06 * k;
  return {
    k, H: 1.72 * k, old: true, hipY, thigh, shin, upper, fore, ankleH: Math.max(0.03, hipY - thigh - shin),
    hipX: Math.abs(j.hipL.position.x), heelBack: 0.06 * k, ballFwd: 0.14 * k, toeFwd: 0.18 * k, seatOff: 0.07 * k,
    gripL: null, palmL: null, mouth: [0, 0.05 * k, 0.12 * k], stoop: 0,
  };
}
