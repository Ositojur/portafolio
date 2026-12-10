// =====================================================================
// anim.js — vida en la escena: autos por la calle (oeste → este), peatones,
// gente sentada que charla y toma (o se recuesta en un sofá), cajero que escanea
// y cobra, fiambrero que corta y atiende, técnico que repara en el banco,
// clientes que miran la vitrina y señalan, y un comprador que recorre las
// góndolas. Todo depende sólo del tiempo t (segundos) y de semillas: no hay
// estado entre cuadros, así el video sale idéntico.
//
// setupAnimation(ctx, scene) → { root, update(t, { variant }), cars, peds, actors }
//  · Actores de ctx.actors: { obj, role, base: { x, z, rot, y }, seed }.
//    Roles: 'sentado' | 'barra' | 'cajero' | 'fiambrero' | 'tecnico' | 'cliente' |
//    'comprador' (un 'cajero' parado junto a la fiambrería se toma como
//    'fiambrero', y junto a un banco de trabajo como 'tecnico'; un 'sentado'
//    sin mesa adelante se recuesta y apoya las manos en los muslos).
//  · update() también corre ctx.animators(t, 0) (cortadora, pileta...), que
//    son funciones puras de t: si main.js los vuelve a llamar no pasa nada.
// =====================================================================
import * as THREE from 'three';
import { STREET, PROPOSAL } from './layout.js';
import { makePerson, Rig, Pose } from './people.js';

const TAU = Math.PI * 2, PI = Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const wrapA = (a) => ((a + PI) % TAU + TAU) % TAU - PI;
const frac = (x) => x - Math.floor(x);
// hash determinístico (0..1) de un entero y una semilla
const hash = (n, s = 0) => { const v = Math.sin(n * 127.1 + s * 311.7 + 74.7) * 43758.5453; return v - Math.floor(v); };
// ruido suave 1D (−1..1)
function vnoise(x, s = 0) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return lerp(hash(i, s), hash(i + 1, s), u) * 2 - 1;
}
// ventana suave: 0 fuera de [a, b], sube/baja en 'fi'/'fo' segundos
const win = (t, a, b, fi = 0.4, fo = fi) => sstep(a - 1e-6, a + fi, t) * (1 - sstep(b - fo, b + 1e-6, t));
// meseta suave (−1..1): para pasar el peso de una pierna a la otra
const plateau = (x, sharp = 2.5) => Math.tanh(sharp * Math.sin(x)) / Math.tanh(sharp);
function rng(seed = 1) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Crea un objeto con una fábrica de los módulos de props sin romper la escena si falla. */
function make(ctx, lib, name, ...args) {
  const f = lib && lib[name];
  if (typeof f !== 'function') { if (ctx.errors) ctx.errors.push(`falta ${name}`); return new THREE.Group(); }
  try { return f(...args) || new THREE.Group(); } catch (e) { if (ctx.errors) ctx.errors.push(`${name}: ${e.message}`); console.error('Error en', name, e); return new THREE.Group(); }
}
function newPerson(ctx, opts) {
  try { return makePerson(ctx.M, opts); } catch (e) { console.error('people.js', e); return make(ctx, ctx.PO, 'makePerson', ctx.M, opts); }
}

// ---------------------------------------------------------------- marcos (base del actor ↔ padre)
// local (x, z) → padre: rotación Y de 'rot' + traslación
const toParent = (b, lx, lz) => ({ x: b.x + lx * Math.cos(b.rot) + lz * Math.sin(b.rot), z: b.z - lx * Math.sin(b.rot) + lz * Math.cos(b.rot) });
const toLocal = (b, wx, wz) => { const dx = wx - b.x, dz = wz - b.z, c = Math.cos(b.rot), s = Math.sin(b.rot); return { x: dx * c - dz * s, z: dx * s + dz * c }; };

// ---------------------------------------------------------------- sondeo del mobiliario
// Triángulos cercanos a cada actor (mundo) para medir alturas reales de sillas, mesas y mostradores.
function gatherTriangles(root, boxes, skip) {
  const out = boxes.map(() => []);
  if (!root) return out.map(() => new Float32Array(0));
  root.updateMatrixWorld(true);
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), corner = new THREE.Vector3();
  const t0 = performance.now();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || skip.has(o)) return;
    const m = o.material;
    if (!m || Array.isArray(m) || m.transparent || m.visible === false) return;
    const g = o.geometry, P = g && g.attributes && g.attributes.position;
    if (!P || P.count < 3) return;
    if (!g.boundingBox) g.computeBoundingBox();
    const bb = g.boundingBox, mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z).applyMatrix4(o.matrixWorld);
      mn[0] = Math.min(mn[0], corner.x); mn[1] = Math.min(mn[1], corner.y); mn[2] = Math.min(mn[2], corner.z);
      mx[0] = Math.max(mx[0], corner.x); mx[1] = Math.max(mx[1], corner.y); mx[2] = Math.max(mx[2], corner.z);
    }
    const hit = [];
    boxes.forEach((b, i) => { if (mx[0] >= b[0] && mn[0] <= b[3] && mx[1] >= b[1] && mn[1] <= b[4] && mx[2] >= b[2] && mn[2] <= b[5]) hit.push(i); });
    if (!hit.length) return;
    const I = g.index, n = I ? I.count : P.count, W = o.matrixWorld;
    for (let t = 0; t + 2 < n; t += 3) {
      va.fromBufferAttribute(P, I ? I.getX(t) : t).applyMatrix4(W);
      vb.fromBufferAttribute(P, I ? I.getX(t + 1) : t + 1).applyMatrix4(W);
      vc.fromBufferAttribute(P, I ? I.getX(t + 2) : t + 2).applyMatrix4(W);
      const x0 = Math.min(va.x, vb.x, vc.x), x1 = Math.max(va.x, vb.x, vc.x), y0 = Math.min(va.y, vb.y, vc.y), y1 = Math.max(va.y, vb.y, vc.y), z0 = Math.min(va.z, vb.z, vc.z), z1 = Math.max(va.z, vb.z, vc.z);
      for (const i of hit) {
        const b = boxes[i];
        if (x1 < b[0] || x0 > b[3] || y1 < b[1] || y0 > b[4] || z1 < b[2] || z0 > b[5]) continue;
        out[i].push(va.x, va.y, va.z, vb.x, vb.y, vb.z, vc.x, vc.y, vc.z);
      }
    }
  });
  const dt = performance.now() - t0;
  if (dt > 400) console.warn(`anim.js: sondeo del mobiliario tardó ${dt.toFixed(0)} ms`);
  return out.map((a) => new Float32Array(a));
}
/** Altura de la superficie más alta en (x, z) dentro de [yBot, yTop] (−Infinity si no hay). */
function heightAt(tris, x, z, yTop, yBot) {
  let best = -Infinity;
  for (let i = 0; i < tris.length; i += 9) {
    const ax = tris[i], ay = tris[i + 1], az = tris[i + 2], bx = tris[i + 3], by = tris[i + 4], bz = tris[i + 5], cx = tris[i + 6], cy = tris[i + 7], cz = tris[i + 8];
    if ((x < ax && x < bx && x < cx) || (x > ax && x > bx && x > cx) || (z < az && z < bz && z < cz) || (z > az && z > bz && z > cz)) continue;
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-12) continue;
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
    const y = l1 * ay + l2 * by + l3 * cy;
    if (y <= yTop && y >= yBot && y > best) best = y;
  }
  return best;
}
class Probe {
  constructor(tris, base) { this.tris = tris; this.b = base; }
  /** Altura (relativa al piso del actor) en un punto local; null si no hay superficie en el rango. */
  h(lx, lz, lo, hi) {
    if (!this.tris.length) return null;
    const p = toParent(this.b, lx, lz), y = heightAt(this.tris, p.x, p.z, this.b.y + hi, this.b.y + lo);
    return y === -Infinity ? null : y - this.b.y;
  }
  /** Primer borde hacia adelante con superficie en [lo, hi]: { d, top } (o null). */
  ahead(lo, hi, from = 0.15, to = 1.3, lateral = [0, 0.12, -0.12]) {
    for (let d = from; d <= to; d += 0.025) {
      let top = null;
      for (const lx of lateral) { const h = this.h(lx, d, lo, hi); if (h !== null && (top === null || h > top)) top = h; }
      if (top !== null) return { d, top };
    }
    return null;
  }
}

// ---------------------------------------------------------------- recorridos suaves (Catmull-Rom centrípeta, parametrizada por longitud)
class Path {
  constructor(pts, closed = true, perSeg = 24) {
    const n = pts.length, P = (i) => pts[closed ? ((i % n) + n) % n : clamp(i, 0, n - 1)];
    this.xs = []; this.zs = []; this.s = []; this.knot = [];
    let acc = 0, px = null, pz = null;
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
      const dt = (a, b) => Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]), 0.5) || 1e-4;
      const t1 = dt(p0, p1), t2 = t1 + dt(p1, p2), t3 = t2 + dt(p2, p3);
      for (let k = 0; k < perSeg; k++) {
        const t = t1 + ((t2 - t1) * k) / perSeg;
        const L = (a, b, ta, tb) => [((tb - t) * a[0] + (t - ta) * b[0]) / (tb - ta), ((tb - t) * a[1] + (t - ta) * b[1]) / (tb - ta)];
        const A1 = L(p0, p1, 0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
        const B1 = L(A1, A2, 0, t2), B2 = L(A2, A3, t1, t3), C = L(B1, B2, t1, t2);
        if (k === 0) this.knot.push(acc + (px === null ? 0 : Math.hypot(C[0] - px, C[1] - pz)));
        if (px !== null) acc += Math.hypot(C[0] - px, C[1] - pz);
        this.xs.push(C[0]); this.zs.push(C[1]); this.s.push(acc); px = C[0]; pz = C[1];
      }
    }
    if (closed) { acc += Math.hypot(this.xs[0] - px, this.zs[0] - pz); this.xs.push(this.xs[0]); this.zs.push(this.zs[0]); this.s.push(acc); }
    else { const l = P(n - 1); acc += Math.hypot(l[0] - px, l[1] - pz); this.xs.push(l[0]); this.zs.push(l[1]); this.s.push(acc); this.knot.push(acc); }
    this.length = acc; this.closed = closed;
  }
  /** Punto y rumbo (yaw: 0 = +Z) a la distancia s. */
  at(s, out = {}) {
    const L = this.length;
    s = this.closed ? ((s % L) + L) % L : clamp(s, 0, L);
    let lo = 0, hi = this.s.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.s[m] <= s) lo = m; else hi = m; }
    const f = (s - this.s[lo]) / Math.max(1e-9, this.s[hi] - this.s[lo]);
    out.x = lerp(this.xs[lo], this.xs[hi], f); out.z = lerp(this.zs[lo], this.zs[hi], f);
    // rumbo suavizado con una ventana de ±12 cm
    const a = this._p(s - 0.12), b = this._p(s + 0.12);
    out.yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
    return out;
  }
  _p(s) {
    const L = this.length; s = this.closed ? ((s % L) + L) % L : clamp(s, 0, L);
    let lo = 0, hi = this.s.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.s[m] <= s) lo = m; else hi = m; }
    const f = (s - this.s[lo]) / Math.max(1e-9, this.s[hi] - this.s[lo]);
    return [lerp(this.xs[lo], this.xs[hi], f), lerp(this.zs[lo], this.zs[hi], f)];
  }
}
/**
 * Tramo con aceleración: recorre 'dist' a velocidad 'v' con rampas de 'ta' s.
 * Devuelve { T, pos(τ), vel(τ) }.
 */
function travel(dist, v, ta = 0.7) {
  const tr = Math.min(ta, dist / v), T = dist / v + tr;   // rampas lineales: el recorrido total da 'dist'
  const vmax = dist / (T - tr);
  const pos = (t) => {
    t = clamp(t, 0, T);
    if (t < tr) return (vmax * t * t) / (2 * tr);
    if (t > T - tr) return dist - (vmax * (T - t) * (T - t)) / (2 * tr);
    return (vmax * tr) / 2 + vmax * (t - tr);
  };
  const vel = (t) => (t <= 0 || t >= T ? 0 : t < tr ? (vmax * t) / tr : t > T - tr ? (vmax * (T - t)) / tr : vmax);
  return { T, pos, vel, vmax };
}

// ---------------------------------------------------------------- agenda cíclica con mezcla entre acciones
class Schedule {
  /** items: [[nombre, duración, mezcla(s)]]; offset: desfase (s). */
  constructor(items, offset = 0) {
    this.items = items.map(([name, dur, blend = 0.5]) => ({ name, dur, blend }));
    this.T = this.items.reduce((a, i) => a + i.dur, 0);
    this.offset = offset;
    let acc = 0; for (const it of this.items) { it.t0 = acc; acc += it.dur; }
  }
  /** Estado a tiempo t: { i, name, tau, dur, prev, prevTau, w } (w: peso de la acción actual, 0..1). */
  at(t) {
    const u = ((t + this.offset) % this.T + this.T) % this.T;
    let i = 0; while (i < this.items.length - 1 && u >= this.items[i + 1].t0) i++;
    const it = this.items[i], tau = u - it.t0, pi = (i - 1 + this.items.length) % this.items.length, prev = this.items[pi];
    const w = it.blend > 0 ? sstep(0, it.blend, tau) : 1;
    return { i, name: it.name, tau, dur: it.dur, prev: prev.name, prevTau: prev.dur + tau, prevDur: prev.dur, w, cycle: Math.floor((t + this.offset) / this.T) };
  }
  start(name) { const it = this.items.find((x) => x.name === name); return it ? it.t0 : 0; }
}

// ---------------------------------------------------------------- piezas de comportamiento
/** Mirada que salta entre objetivos al azar cada ~T s (giro de cabeza de ~0,5 s). */
function glance(t, s, T, yawR, pitchR, yaw0 = 0, pitch0 = 0) {
  const u = (t + hash(7, s) * T) / T, n = Math.floor(u), f = u - n;
  const e = sstep(0, Math.min(0.5, 0.6 / T), f);
  const Y = (m) => yaw0 + (hash(m, s) - 0.5) * 2 * yawR, Pt = (m) => pitch0 + (hash(m, s + 9.1) - 0.5) * 2 * pitchR;
  return { yaw: lerp(Y(n - 1), Y(n), e) + 0.015 * vnoise(t * 1.3, s), pitch: lerp(Pt(n - 1), Pt(n), e) + 0.012 * vnoise(t * 1.1, s + 3) };
}
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _qa = new THREE.Quaternion();
/**
 * Brazo de base ('relax': FK [pitch, roll, yaw, codo, torsión] o una función que lo pone por IK) mezclado
 * con una acción por IK según 'w' (0..1). Así ningún gesto arranca ni termina de golpe. 'w' ya viene
 * suavizado (sstep / win): se usa tal cual (suavizarlo otra vez duplicaría la velocidad a mitad de camino).
 */
function armBlend(rig, P, side, w, relax, ik) {
  const base = () => (typeof relax === 'function' ? relax() : rig.armFK(P, side, ...relax));
  if (w <= 0.001) { base(); return; }
  ik();
  if (w >= 0.999) return;
  const s = 'shoulder' + side, e = 'elbow' + side, r = 'wrist' + side;
  _q1.copy(P.q[s]); _q2.copy(P.q[e]); _q3.copy(P.q[r]);
  base();
  P.q[s].slerp(_q1, w); P.q[e].slerp(_q2, w); P.q[r].slerp(_q3, w);
}
const RELAX_L = [0.03, 0.13, 0.05, 0.18, 0.1], RELAX_R = [0.05, 0.13, 0.05, 0.15, 0.1];
const ARM_C = [0.05, 0.14, 0.05, 0.35, 0.1];          // brazo suelto con el codo algo flexionado (cajero al girar)
/**
 * Dirección de palma que gira de abajo (f = 0) a arriba (f = 1) pasando por el lado medial (supinación):
 * nunca pasa por el vector nulo. side: 'L' | 'R'.
 */
const palmTurn = (side, f, fwd = 0.15) => V3((side === 'L' ? -1 : 1) * 0.95 * Math.sin(PI * f), -Math.cos(PI * f), fwd);
/** Asentir: pequeñas oscilaciones de la cabeza durante 'amt' (0..1). */
const nod = (t, s, amt) => amt * 0.07 * Math.max(0, Math.sin(t * 7.5 + s)) * (0.5 + 0.5 * Math.sin(t * 1.7 + s * 2));
/** Pose de raíz interpolada entre dos apoyos { x, z, yaw } (marco de la base). */
const rootLerp = (a, b, f) => ({ x: lerp(a.x, b.x, f), z: lerp(a.z, b.z, f), yaw: a.yaw + wrapA(b.yaw - a.yaw) * f });
/**
 * Giro (y traslado) con pasos: la raíz va de 'from' a 'to' (marco de la base) con ease(u); cada pie queda
 * apoyado en el piso y da su paso en su propia ventana (primero el del lado del giro). Devuelve
 * { root, L, R } con las huellas en el marco de la raíz actual, listas para Rig.planted.
 */
function stepFeet(rig, u, from, to) {
  const k = rig.d.k, hx = rig.d.hipX + 0.012 * k, d = wrapA(to.yaw - from.yaw), lead = d >= 0 ? 'L' : 'R';
  const root = rootLerp(from, to, sstep(0, 1, u));
  const out = { root };
  const place = (r, sx) => ({ x: r.x + sx * hx * Math.cos(r.yaw), z: r.z - sx * hx * Math.sin(r.yaw), yaw: r.yaw + sx * 0.12 });
  for (const side of ['L', 'R']) {
    const sx = side === 'L' ? 1 : -1, s0 = side === lead ? 0.04 : 0.42, s1 = side === lead ? 0.58 : 0.96;
    // levantar y apoyar con velocidad nula en los extremos (campana suave): ni la rodilla ni el tobillo saltan
    const f = sstep(s0, s1, u), w = clamp((u - s0) / (s1 - s0), 0, 1), bump = sstep(0, 0.5, w) * (1 - sstep(0.5, 1, w)), lift = 0.045 * k * bump;
    const a = place(from, sx), b = place(to, sx);
    const fx = lerp(a.x, b.x, f), fz = lerp(a.z, b.z, f), fyaw = a.yaw + wrapA(b.yaw - a.yaw) * f;
    // del marco de la base al de la raíz actual
    const dx = fx - root.x, dz = fz - root.z, c = Math.cos(root.yaw), s = Math.sin(root.yaw);
    out[side] = { x: dx * c - dz * s, z: dx * s + dz * c, yaw: wrapA(fyaw - root.yaw), pitch: 0.18 * bump, lift };
  }
  return out;
}

// ---------------------------------------------------------------- actores
class Actor {
  constructor(a, ctx) {
    this.obj = a.obj; this.role = a.role; this.seed = a.seed || 1;
    this.base = { x: a.base.x, z: a.base.z, rot: a.base.rot || 0, y: a.base.y || 0 };
    const ud = this.obj.userData || {};
    this.rig = ud.rig instanceof Rig ? ud.rig : new Rig(this.obj);
    this.P = new Pose(); this.A = new Pose(); this.B = new Pose();
    const r = rng(this.seed * 977 + 3);
    this.r = r;
    this.ph = r() * TAU;                    // fase personal
    this.breathT = 3.6 + r() * 1.2;          // respiración (s)
    this.weightT = 7 + r() * 6;              // cambio de peso (s)
    this.lookT = 2.6 + r() * 2.2;            // cada cuánto cambia la mirada
    this.ctx = ctx;
  }
  breath(t) { return 0.5 + 0.5 * Math.sin((TAU * t) / this.breathT + this.ph); }
  weight(t, amp = 0.75) { return amp * plateau((TAU * t) / this.weightT + this.ph); }
  root(P, lx = 0, lz = 0, dyaw = 0) {
    const p = toParent(this.base, lx, lz);
    P.root.x = p.x; P.root.z = p.z; P.root.y = this.base.y; P.root.yaw = this.base.rot + dyaw;
  }
  /** Parado, quieto pero vivo: peso, respiración, balanceo, brazos sueltos. */
  standIdle(P, t, { w = null, lean = 0, arms = true, wAmp = 0.75 } = {}) {
    const rig = this.rig;
    rig.reset(P); this.root(P);
    rig.stand(P, { w: w === null ? this.weight(t, wAmp) : w, fwd: 0.055, breath: this.breath(t), sway: vnoise(t * 0.35, this.seed), lean, arms });
    if (arms) {
      // brazos con un leve vaivén que acompaña al cuerpo
      const sw = 0.025 * vnoise(t * 0.5, this.seed + 1);
      rig.armFK(P, 'L', 0.03 + sw, 0.13, 0.05, 0.17 + 0.03 * vnoise(t * 0.3, this.seed + 2), 0.1);
      rig.armFK(P, 'R', 0.05 - sw, 0.13, 0.05, 0.14 + 0.03 * vnoise(t * 0.3, this.seed + 4), 0.1);
    }
  }
  /** Mira un punto local (x, y, z relativos al piso del actor), repartiendo entre cuello y cabeza. */
  lookAt(P, x, y, z, extraPitch = 0, roll = 0) {
    const a = this.rig.lookAngles(P, V3(x, y, z));
    this.rig.head(P, a.yaw, a.pitch + extraPitch, roll);
    return a;
  }
  /** Ubicación de otro actor en el marco local de éste (x, z) y altura de su cabeza. */
  local(other) { const p = toLocal(this.base, other.base.x, other.base.z); p.y = (other.base.y - this.base.y); return p; }
  update(t) {
    const rig = this.rig;
    if (!rig.ok) { this.root(this.P); rig.apply(this.P); return; }
    if (this.sched) {
      const st = this.sched.at(t);
      if (st.w < 1) {
        this.eval(st.prev, st.prevTau, st.prevDur, t, this.A, st);
        this.eval(st.name, st.tau, st.dur, t, this.B, st);
        rig.blend(this.A, this.B, st.w, this.P);
      } else this.eval(st.name, st.tau, st.dur, t, this.P, st);
    } else this.eval('', 0, 0, t, this.P, null);
    rig.apply(this.P);
  }
  eval(name, tau, dur, t, P) { this.standIdle(P, t); const g = glance(t, this.seed, this.lookT, 0.6, 0.12); this.rig.head(P, g.yaw, g.pitch); }
}

// ---- sentado a una mesa: charla, toma del vaso cada tanto, gesticula
class Sentado extends Actor {
  setup(probe, all) {
    const r = this.r, k = this.rig.d.k;
    const seat = probe.h(0, 0.0, 0.3, 0.62) ?? probe.h(0, -0.05, 0.3, 0.62);
    this.seat = seat !== null ? seat : 0.45;
    const tb = probe.ahead(0.6, 0.85, 0.12, 0.7, [0, 0.1, -0.1]);
    this.tableTop = tb ? tb.top : 0.75; this.edge = tb ? tb.d : 0.27;
    this.drinkT = 9 + r() * 6; this.drinkOff = r() * this.drinkT;
    this.talkT = 5 + r() * 4;
    this.feet = [[0.11 * k, 0.36 * k + r() * 0.04], [-0.11 * k, 0.38 * k + r() * 0.04]];
    // sin mesa adelante (sofá, sillón): se recuesta si hay respaldo y apoya las manos en los muslos
    this.sofa = !tb && this.role !== 'barra';
    this.backD = null;
    if (this.sofa) {
      for (let d = 0.12; d <= 0.75; d += 0.025) if (probe.h(0, -d, this.seat + 0.15, this.seat + 0.8) !== null) { this.backD = d; break; }
      // la cadera se corre hacia el respaldo; los pies quedan a un muslo y algo de ella (rodillas dobladas)
      this.hipBack = this.backD !== null ? clamp(this.backD - 0.14 * k, 0, 0.32) : 0.035 * k;
      this.feet = [[0.12 * k, 0.5 * k - this.hipBack + r() * 0.05], [-0.12 * k, 0.53 * k - this.hipBack + r() * 0.05]];
    }
    this.prop = this.role === 'barra' ? 'bottle' : this.sofa ? (r() < 0.6 ? 'phone' : '') : r() < 0.85 ? 'glass' : 'phone';
    // compañero de charla más cercano (sentado) a menos de 1,6 m
    let best = null, bd = 1.6;
    for (const o of all) { if (o === this || !(o instanceof Sentado)) continue; const d = Math.hypot(o.base.x - this.base.x, o.base.z - this.base.z); if (d < bd) { bd = d; best = o; } }
    this.partner = best;
    this.speakSign = best ? (this.seed < best.seed ? 1 : -1) : 0;
    this.lookBias = best ? 0 : (r() - 0.5) * 1.2;
  }
  /** Quién habla: +1 este, −1 el otro (suave). Ambos usan el mismo reloj y signos opuestos. */
  speaking(t) {
    if (!this.partner) return 0;
    const T = (this.talkT + this.partner.talkT) / 2, s0 = Math.min(this.seed, this.partner.seed);
    const v = plateau((TAU * t) / (2 * T) + hash(3, s0) * TAU, 3) * this.speakSign;
    return clamp(v * 0.5 + 0.5, 0, 1);
  }
  eval(name, tau, dur, t, P) {
    if (this.sofa) { this.evalSofa(t, P); return; }
    const rig = this.rig, k = rig.d.k, s = this.seed;
    rig.reset(P); this.root(P);
    const talk = this.speaking(t);
    // pies: cada tanto uno se corre un poco
    const shuffle = 0.03 * k * win(frac(t / 23 + hash(1, s)) * 23, 4, 9, 0.6);
    const feet = [[this.feet[0][0], this.feet[0][1] + shuffle], [this.feet[1][0], this.feet[1][1] - shuffle * 0.5]];
    rig.sit(P, { seat: this.seat, lean: 0.05 + 0.07 * talk + 0.015 * vnoise(t * 0.4, s), feet });
    P.breath = this.breath(t);
    // toma: subir 1,3 s, tomar 1,4 s, bajar 1,2 s
    const dt = ((t + this.drinkOff) % this.drinkT + this.drinkT) % this.drinkT;
    const drink = this.prop === 'phone' ? 0 : sstep(0, 1.3, dt) - sstep(2.7, 3.9, dt);
    // mirada: al compañero (con gestos) o alrededor; mientras toma mira al frente y echa la cabeza atrás
    let yaw, pitch;
    if (this.partner) {
      const o = this.local(this.partner), a = Math.atan2(o.x, o.z);
      const g = glance(t, s, this.lookT * 1.4, 0.5, 0.1, 0, 0.05);
      const attend = clamp(0.75 + 0.25 * talk - 0.5 * sstep(0.6, 1, Math.abs(g.yaw) / 0.5) * (1 - talk), 0, 1);
      yaw = lerp(g.yaw, a, attend); pitch = lerp(g.pitch, 0.08, attend) + nod(t, s, (1 - talk) * 0.6 + talk * 0.4);
    } else if (this.prop === 'phone') {
      const g = glance(t, s, 6, 0.4, 0.05, this.lookBias, 0.1);
      const down = win(frac(t / 14 + hash(2, s)) * 14, 0, 9, 1.1);
      yaw = lerp(g.yaw, 0, down); pitch = lerp(g.pitch, 0.6, down);
    } else { const g = glance(t, s, this.lookT, 0.8, 0.12, this.lookBias, 0.05); yaw = g.yaw; pitch = g.pitch; }
    yaw = lerp(yaw, 0, drink); pitch = lerp(pitch, -0.3, sstep(0.3, 1, drink));
    rig.head(P, yaw, pitch, 0.04 * vnoise(t * 0.4, s + 5));
    // mano derecha: vaso / botella (o celular si está solo)
    const top = this.tableTop, e = this.edge;
    if (this.prop === 'phone') {
      const down = win(frac(t / 14 + hash(2, s)) * 14, 0, 9, 1.1);
      P.prop.R = down > 0.3 ? 'phone' : '';
      rig.armIK(P, 'R', V3(-0.08 * k, lerp(top + 0.02, top + 0.16, down), e + 0.12), V3(-0.8, -0.8, -0.4), { at: 'palm', palm: palmTurn('R', 0.9 * down, 0.3 * down) });
    } else {
      const at = V3(-0.13 * k, top + (this.prop === 'bottle' ? 0.08 : 0.05), e + 0.15);
      rig.holdDrink(P, 'R', at, drink, this.prop);
    }
    // mano izquierda: apoyada en la mesa; al hablar gesticula (palma arriba, pequeños círculos)
    // (con gest = 0 coincide exactamente con palmDown: no hay salto al empezar o terminar el gesto)
    const gest = talk * win(frac(t / 3.4 + hash(4, s)) * 3.4, 0.2, 2.8, 0.7);
    const gx = 0.03 * Math.sin(t * 3.3 + s) * gest, gy = (0.07 + 0.03 * Math.sin(t * 2.1 + s)) * gest;
    rig.armIK(P, 'L', V3(lerp(0.15, 0.14, gest) * k + gx, top + 0.016 + 0.004 * gest + gy, e + 0.13 + 0.03 * gest),
      V3(1, -lerp(0.7, 0.8, gest), -lerp(0.6, 0.4, gest)), { at: 'palm', palm: palmTurn('L', 0.75 * gest, 0.2 * gest) });
  }
  /** Punto de apoyo de la palma sobre el muslo (2/3 de la cadera a la rodilla, sobre la tela). */
  lap(P, side) {
    const rig = this.rig, k = rig.d.k, hp = rig.jointPos(P, 'hip' + side, V3());
    const kp = V3().copy(rig.rest['knee' + side]).applyQuaternion(_qa.copy(P.q.hips).multiply(P.q['hip' + side])).add(hp);
    return hp.lerp(kp, 0.66).add(V3(0.012 * k * (side === 'L' ? 1 : -1), 0.085 * k, 0));
  }
  /** Sentado sin mesa (sofá / sillón): recostado si hay respaldo, manos en los muslos, a ratos el celular. */
  evalSofa(t, P) {
    const rig = this.rig, k = rig.d.k, s = this.seed;
    rig.reset(P); this.root(P);
    const talk = this.speaking(t);
    const shuffle = 0.03 * k * win(frac(t / 23 + hash(1, s)) * 23, 4, 9, 0.6);
    const feet = [[this.feet[0][0], this.feet[0][1] + shuffle], [this.feet[1][0], this.feet[1][1] - shuffle * 0.5]];
    const recl = this.backD !== null;
    rig.sit(P, { seat: this.seat, back: -this.hipBack / k, lean: (recl ? -0.17 : 0.03) + 0.06 * talk + 0.015 * vnoise(t * 0.4, s), pelvis: recl ? -0.22 : -0.1, feet });
    P.breath = this.breath(t);
    // celular a ratos (si tiene): lo levanta con la derecha y lo mira
    const down = this.prop === 'phone' ? win(frac(t / 16 + hash(2, s)) * 16, 0, 10, 1.1) : 0;
    let yaw, pitch;
    if (this.partner) {
      const o = this.local(this.partner), g = glance(t, s, this.lookT * 1.4, 0.5, 0.1, 0, 0.05);
      const attend = clamp(0.7 + 0.3 * talk, 0, 1);
      yaw = lerp(g.yaw, Math.atan2(o.x, o.z), attend); pitch = lerp(g.pitch, 0.05, attend) + nod(t, s, 0.5);
    } else { const g = glance(t, s, this.lookT * 1.3, 0.6, 0.1, this.lookBias * 0.4, 0.02); yaw = g.yaw; pitch = g.pitch; }
    rig.head(P, lerp(yaw, 0.05, down), lerp(pitch, 0.55, down), 0.04 * vnoise(t * 0.4, s + 5));
    const lapL = this.lap(P, 'L'), lapR = this.lap(P, 'R');
    rig.palmDown(P, 'L', lapL, V3(1, -0.4, -0.6));
    P.prop.R = down > 0.3 ? 'phone' : '';
    armBlend(rig, P, 'R', down, () => rig.palmDown(P, 'R', lapR, V3(-1, -0.4, -0.6)),
      () => rig.armIK(P, 'R', V3(lapR.x + 0.06 * k, lapR.y + 0.22 * k, lapR.z + 0.04 * k), V3(-0.8, -0.8, -0.4), { at: 'palm', palm: palmTurn('R', 0.9, 0.3) }));
  }
}

// ---- en la barra: sentado en la banqueta (o parado si no hay), con un porrón
class Barra extends Sentado {
  setup(probe, all) {
    super.setup(probe, all);
    this.sofa = false;
    const k = this.rig.d.k;
    const stool = probe.h(0, 0.05, 0.6, 0.9) ?? probe.h(0, 0.0, 0.6, 0.9);
    const bar = probe.ahead(0.95, 1.2, 0.2, 0.8, [0, 0.1, -0.1]);
    this.stool = stool;                                  // null → parado acodado en la barra
    this.tableTop = bar ? bar.top : 1.05; this.edge = bar ? bar.d : 0.35;
    this.prop = 'bottle'; this.partner = null;
    this.lookBias = -0.7;                                // mira hacia la vereda (a su derecha)
    this.feet = [[0.1 * k, Math.max(0.18, this.edge - 0.12), 0.12, 0.285], [-0.11 * k, this.edge + 0.13, 0.2, 0.24]];
  }
  eval(name, tau, dur, t, P) {
    const rig = this.rig, k = rig.d.k, s = this.seed;
    rig.reset(P); this.root(P);
    const dt = ((t + this.drinkOff) % this.drinkT + this.drinkT) % this.drinkT;
    const drink = sstep(0, 1.3, dt) - sstep(2.8, 4.0, dt);
    if (this.stool !== null) {
      rig.sit(P, { seat: this.stool, back: 0.03, lean: 0.24 + 0.02 * vnoise(t * 0.3, s), pelvis: -0.05, knees: 0.6, feet: this.feet });
    } else {
      rig.stand(P, { w: this.weight(t, 0.6), lean: 0.6, breath: this.breath(t), arms: false });
    }
    P.breath = this.breath(t);
    const g = glance(t, s, this.lookT, 0.9, 0.12, this.lookBias, 0.02);
    rig.head(P, lerp(g.yaw, 0, drink), lerp(g.pitch, -0.32, sstep(0.3, 1, drink)));
    const top = this.tableTop, e = this.edge;
    rig.holdDrink(P, 'R', V3(-0.1 * k, top + 0.082, e + 0.15), drink, 'bottle');
    rig.palmDown(P, 'L', V3(0.13 * k, top + 0.016, e + 0.14));
  }
}

// ---- cajero: atiende, escanea, teclea, cobra y busca golosinas en la pared de atrás
class Cajero extends Actor {
  setup(probe) {
    const r = this.r, k = this.rig.d.k;
    const c = probe.ahead(0.85, 1.15, 0.15, 1.1, [0, 0.2, -0.2]);
    this.top = c ? c.top : 1.0;
    const gap0 = c ? c.d : 0.43;
    this.fwd = clamp(gap0 - 0.21 * k, 0, 0.35);          // se arrima al mostrador
    this.edge = gap0 - this.fwd;                          // borde del mostrador visto desde la nueva posición
    this.sched = new Schedule([['atender', 3.0, 0.6], ['escanear', 5.4, 0.5], ['teclear', 2.6, 0.5], ['cobrar', 2.6, 0.5], ['girar', 1.5, 0.45], ['golosinas', 1.9, 0.4], ['volver', 1.5, 0.4], ['dejar', 1.1, 0.4]], r() * 19);
    this.client = null;
  }
  /** Mano derecha en el posnet ('rest'), o estirada hacia 'pp' según 'out' (marco de la raíz arrimada). */
  restR(P, pp = null, out = 0) {
    const k = this.rig.d.k, tgt = V3(-0.12 * k, this.top + 0.05, this.edge + 0.1);
    if (pp && out > 0) tgt.lerp(pp, out);
    this.rig.armIK(P, 'R', tgt, V3(-1, -1, -0.4), { at: 'palm', palm: V3(0.5, -0.25 + 0.55 * out, 0.3) });
  }
  /** Punto de cobro sobre el mostrador (marco de la base del cajero): mitad entre el cajero y el cliente. */
  payPoint() {
    const k = this.rig.d.k;
    if (this.client) { const o = this.local(this.client); return V3(clamp(o.x * 0.5, -0.2, 0.2), this.top + 0.11, clamp(o.z * 0.5, this.fwd + 0.42 * k, this.fwd + 0.62 * k)); }
    return V3(-0.05, this.top + 0.11, this.fwd + 0.55 * k);
  }
  eval(name, tau, dur, t, P, st = null) {
    // marco de la raíz (ya arrimada 'F' al mostrador): el borde queda a 'edge' por delante
    const rig = this.rig, k = rig.d.k, s = this.seed, top = this.top, F = this.fwd, e = this.edge;
    const turn = PI * 0.92, atCounter = { x: 0, z: F, yaw: 0 }, atWall = { x: 0, z: 0, yaw: turn };
    let dyaw = 0, fwd = F;
    if (name === 'golosinas') { dyaw = turn; fwd = 0; }
    rig.reset(P); this.root(P, 0, fwd, dyaw);
    if (name === 'girar' || name === 'volver') {
      // gira hacia la pared de golosinas dando un paso atrás (y vuelve)
      const u = clamp(tau / dur, 0, 1), f = name === 'girar' ? stepFeet(rig, u, atCounter, atWall) : stepFeet(rig, u, atWall, atCounter);
      this.root(P, f.root.x, f.root.z, f.root.yaw);
      rig.planted(P, f.L, f.R, { breath: this.breath(t), lean: 0.1 });
      // izquierda: deja el mostrador al girar y vuelve a apoyarse al final de 'volver'
      const onL = name === 'girar' ? 1 - sstep(0, 0.45, u) : sstep(0.55, 1, u);
      armBlend(rig, P, 'L', onL, ARM_C, () => rig.palmDown(P, 'L', V3(0.2 * k, top + 0.016, e + 0.12)));
      if (name === 'volver') { P.grip.R = 1; P.prop.R = 'item'; rig.armIK(P, 'R', V3(-0.15 * k, 1.05, 0.25), V3(-1, -1, -0.3), { palm: V3(1, 0, 0) }); }
      else armBlend(rig, P, 'R', 1 - sstep(0, 0.45, u), ARM_C, () => this.restR(P));   // sale de la pose del posnet
      rig.head(P, (name === 'girar' ? 0.35 : -0.35) * sstep(0, 0.3, u) * (1 - sstep(0.7, 1, u)), 0.05);
      return;
    }
    const uC = name === 'cobrar' ? clamp(tau / dur, 0, 1) : 0, outC = sstep(0.05, 0.4, uC) * (1 - sstep(0.62, 0.9, uC));
    const w = this.weight(t, 0.5), lean = name === 'cobrar' ? 0.35 + 0.4 * outC : name === 'golosinas' ? 0.1 : 0.35;
    rig.stand(P, { w, lean, breath: this.breath(t), sway: vnoise(t * 0.35, s), arms: false });
    const cl = this.client ? this.local(this.client) : { x: 0, z: 1.6, y: 0 };
    const clientHead = V3(cl.x, cl.y + 1.55, cl.z - fwd);
    if (name === 'atender') {
      this.lookAt(P, clientHead.x, clientHead.y, clientHead.z, nod(t, s, 0.8));
      rig.palmDown(P, 'L', V3(0.2 * k, top + 0.016, e + 0.12));
      rig.palmDown(P, 'R', V3(-0.2 * k, top + 0.016, e + 0.12));
    } else if (name === 'escanear') {
      // tres productos: tomar (izq.) → pasar por el lector (centro) → dejar (der.)
      const n = Math.min(2, Math.floor(tau / 1.8)), u = clamp((tau - n * 1.8) / 1.8, 0, 1);
      const pick = V3(0.3 * k, top + 0.06, e + 0.18), scan = V3(0.0, top + 0.13, e + 0.12), drop = V3(-0.26 * k, top + 0.06, e + 0.16);
      // tomar (0–0,1) → lector (0,05–0,35) → dejar (0,5–0,72) → volver a buscar otro (0,78–1)
      const a1 = sstep(0.05, 0.35, u), a2 = sstep(0.5, 0.72, u), a3 = sstep(0.78, 1, u);
      const tgt = pick.clone().lerp(scan, a1).lerp(drop, a2).lerp(pick, a3);
      tgt.y += 0.03 * Math.sin(PI * a1) + 0.04 * Math.sin(PI * a2) + 0.05 * Math.sin(PI * a3) + 0.012 * Math.sin(u * 40) * (a1 - a2 > 0.6 ? 1 : 0);
      const holding = u > 0.1 && u < 0.7;
      P.grip.L = holding ? 1 : 0; P.prop.L = holding ? 'item' : '';
      const palm = V3(-0.6 * a1 + 0.2 * a2, -1 + 0.5 * a1, 0).lerp(V3(0, -1, 0), a3);
      rig.armIK(P, 'L', tgt, V3(1, -1, -0.3), { palm });
      rig.palmDown(P, 'R', V3(-0.12 * k, top + 0.016, e + 0.1));
      this.lookAt(P, tgt.x, tgt.y - 0.05, tgt.z, 0.05);
    } else if (name === 'teclear') {
      const kb = V3(-0.1 * k, top + 0.025, e + 0.16);
      const tapL = 0.012 * Math.max(0, Math.sin(t * 26 + s)), tapR = 0.012 * Math.max(0, Math.sin(t * 23 + s + 1.7));
      rig.armIK(P, 'L', V3(kb.x + 0.09 * k, kb.y + tapL, kb.z), V3(1, -1, -0.5), { at: 'palm', palm: V3(0, -1, 0) });
      rig.armIK(P, 'R', V3(kb.x - 0.07 * k, kb.y + tapR, kb.z), V3(-1, -1, -0.5), { at: 'palm', palm: V3(0, -1, 0) });
      this.lookAt(P, -0.3, top + 0.35, e + 0.35, 0.05);
    } else if (name === 'cobrar') {
      // estira la mano, recibe la tarjeta a mitad del tramo y la pasa por el posnet
      const pp = this.payPoint(), u = uC, out = outC;
      pp.z -= F;                                                   // payPoint está en el marco de la base
      P.grip.R = u > 0.45 && u < 0.97 ? 1 : 0; P.prop.R = u > 0.48 && u < 0.95 ? 'card' : '';
      this.restR(P, pp, out);
      rig.palmDown(P, 'L', V3(0.18 * k, top + 0.016, e + 0.1));
      this.lookAt(P, lerp(pp.x, clientHead.x, 0.4), lerp(pp.y, clientHead.y, 0.4 * (1 - out)), lerp(pp.z, clientHead.z, 0.4), nod(t, s, 0.3));
    } else if (name === 'golosinas') {
      // de espaldas al mostrador: estira el brazo a un estante alto de la pared
      const u = clamp(tau / dur, 0, 1), up = sstep(0.05, 0.45, u) * (1 - sstep(0.7, 1, u));
      const shelf = V3(-0.12 * k + 0.08 * Math.sin(this.ph), lerp(1.05, 1.48 + 0.1 * hash(st ? st.cycle : 0, s), up), lerp(0.25, 0.42, up));   // estante distinto en cada vuelta
      P.grip.R = u > 0.45 ? 1 : 0; P.prop.R = u > 0.5 ? 'item' : '';
      armBlend(rig, P, 'R', sstep(0, 0.3, u), ARM_C, () => rig.armIK(P, 'R', shelf, V3(-1, -0.6, -0.4), { palm: V3(1, 0, 0.2) }));
      rig.armFK(P, 'L', ...ARM_C);
      this.lookAt(P, shelf.x, shelf.y + 0.05, shelf.z + 0.3);
    } else {   // 'dejar': apoya el producto en el mostrador
      const u = clamp(tau / dur, 0, 1), reach = sstep(0, 0.42, u) * (1 - sstep(0.58, 1, u));   // ida y vuelta sin apuro
      P.grip.R = u < 0.55 ? 1 : 0; P.prop.R = u < 0.5 ? 'item' : '';
      rig.armIK(P, 'R', V3(-0.12 * k, lerp(top + 0.1, top + 0.07, reach), lerp(e + 0.05, e + 0.24, reach)), V3(-1, -1, -0.3), { palm: V3(1, -0.3, 0) });
      rig.palmDown(P, 'L', V3(0.2 * k, top + 0.016, e + 0.12));
      this.lookAt(P, clientHead.x, clientHead.y, clientHead.z, 0.1);
    }
  }
}

// ---- fiambrero: corta con la máquina (mano en el carro, la otra recibe las fetas) y atiende
class Fiambrero extends Actor {
  setup(probe, slicers) {
    const r = this.r, k = this.rig.d.k;
    const c = probe.ahead(0.75, 1.1, 0.15, 0.9, [0, 0.15, -0.15]);
    this.top = c ? c.top : 0.9; this.edge = c ? c.d : 0.35;
    // cortadora más cercana (objeto con userData.carriage), si la fábrica la expone
    this.slicer = null;
    let bd = 1.8;
    for (const sl of slicers) {
      const p = sl.getWorldPosition(V3());
      const d = Math.hypot(p.x - this.base.x, p.z - this.base.z);
      if (d < bd) { bd = d; this.slicer = sl; }
    }
    this.sched = new Schedule([['cortar', 10.5, 0.6], ['girar', 1.4, 0.4], ['atender', 5.0, 0.4], ['volver', 1.4, 0.4], ['preparar', 2.0, 0.4]], r() * 20);
    this.client = null;
    this._w = V3(); this._inv = new THREE.Matrix4();
  }
  /** Manija del carro de la cortadora en coordenadas locales (o un vaivén propio si no hay cortadora). */
  handle(t, out) {
    const k = this.rig.d.k, e = this.edge, top = this.top;
    const def = out.set(-0.17 * k, top + 0.12, e + 0.15);
    const swing = Math.sin(t * 2.4) * 0.5 + 0.5;        // mismo ritmo que el carro de proposal.js
    if (this.slicer) {
      const car = this.slicer.userData.carriage, hd = this.slicer.userData.handle;
      const src = (hd && hd.isObject3D) ? hd : car;
      if (src && src.isObject3D) {
        src.getWorldPosition(this._w);
        const l = toLocal(this.base, this._w.x, this._w.z), y = this._w.y - this.base.y + (src === car ? 0.06 : 0);
        // sólo si queda al alcance (si no, vaivén propio)
        if (l.z > 0.25 && l.z < 0.75 && Math.abs(l.x) < 0.45 && y > top - 0.05 && y < top + 0.4) return out.set(l.x, y, l.z);
      }
    }
    return def.set(def.x + (swing - 0.5) * 0.17, def.y, def.z + (swing - 0.5) * 0.05);
  }
  eval(name, tau, dur, t, P) {
    const rig = this.rig, k = rig.d.k, s = this.seed, top = this.top, e = this.edge;
    const turn = PI, slicer = { x: 0, z: 0, yaw: 0 }, client = { x: 0, z: 0, yaw: turn - 0.001 };
    rig.reset(P); this.root(P, 0, 0, name === 'atender' ? turn : 0);
    if (name === 'girar' || name === 'volver') {
      const u = clamp(tau / dur, 0, 1), f = name === 'girar' ? stepFeet(rig, u, slicer, client) : stepFeet(rig, u, client, slicer);
      this.root(P, f.root.x, f.root.z, f.root.yaw);
      rig.planted(P, f.L, f.R, { breath: this.breath(t), lean: 0.1 });
      // las manos van, siempre por IK, de la pose de trabajo (manija / recibir fetas) a la de atender y
      // viceversa: empalman con las acciones vecinas. La manija se calcula con la raíz en la base, que es
      // donde está al empezar 'girar' y al terminar 'volver' (cuando pesa).
      const toC = name === 'girar' ? sstep(0, 0.6, u) : 1 - sstep(0.4, 1, u);
      if (name === 'girar') P.prop.L = u > 0.5 ? 'slices' : '';
      const workL = V3(0.12 * k, top + 0.07, e + 0.12), showL = V3(0.1 * k, 1.0, 0.28);
      rig.armIK(P, 'L', workL.lerp(showL, toC), V3(1, -1, -0.3), { at: 'palm', palm: palmTurn('L', 0.8, 0.3).lerp(V3(0, 1, 0), toC) });
      const h = this.handle(t, V3());
      P.grip.R = toC < 0.5 ? 1 : 0;
      rig.armIK(P, 'R', h.lerp(V3(-0.2 * k, 1.0, 0.3), toC), V3(-1, lerp(-0.6, -1, toC), lerp(-0.4, -0.3, toC)), { palm: V3(lerp(0.9, 0.3, toC), 0, lerp(0.4, 0.2, toC)) });
      rig.head(P, (name === 'girar' ? 0.3 : -0.3) * sstep(0, 0.3, u) * (1 - sstep(0.7, 1, u)), 0.1);
      return;
    }
    if (name === 'atender') {
      // de frente al cliente (al otro lado de la vitrina): muestra las fetas, asiente, gesticula
      rig.stand(P, { w: this.weight(t, 0.5), lean: 0.15, breath: this.breath(t), arms: false });
      const cl = this.client ? this.local(this.client) : { x: 0, z: -1.6, y: 0 };
      // el cliente está detrás en el marco base: en el marco girado 180°, x→−x, z→−z
      const hx = -cl.x, hz = -cl.z;
      const u = clamp(tau / dur, 0, 1), show = sstep(0.05, 0.3, u) * (1 - sstep(0.75, 0.95, u));
      P.prop.L = u < 0.85 ? 'slices' : '';
      rig.armIK(P, 'L', V3(0.1 * k, lerp(1.0, 1.15, show), lerp(0.28, 0.42, show)), V3(1, -1, -0.2), { at: 'palm', palm: V3(0, 1, lerp(0, 0.4, show)) });
      const gest = win(u, 0.3, 0.7, 0.1);
      rig.armIK(P, 'R', V3(-0.2 * k + 0.03 * Math.sin(t * 3 + s) * gest, 1.0 + 0.06 * gest, 0.3 + 0.05 * gest), V3(-1, -1, -0.3), { at: 'palm', palm: V3(0.3, lerp(0, 0.8, gest), 0.2) });
      this.lookAt(P, hx, cl.y + 1.55, hz, nod(t, s, 0.7));
      return;
    }
    // cortar / preparar: inclinado sobre la máquina
    rig.stand(P, { w: this.weight(t, 0.45) * 0.7, lean: 0.9, breath: this.breath(t), sway: 0.6 * Math.sin(t * 2.4), arms: false });
    const h = this.handle(t, V3());
    P.grip.R = 1;
    rig.armIK(P, 'R', h, V3(-1, -0.6, -0.4), { palm: V3(0.9, 0, 0.4) });
    if (name === 'cortar') {
      // la otra mano recibe las fetas junto a la cuchilla y cada tanto acomoda la pila
      const stroke = Math.sin(t * 2.4) * 0.5 + 0.5, pile = win(frac(t / 6.5 + hash(5, s)) * 6.5, 4.6, 6.2, 0.4);
      const recv = V3(0.12 * k + 0.02 * stroke, top + 0.06 + 0.015 * stroke, e + 0.12 + 0.03 * stroke);
      const tray = V3(0.3 * k, top + 0.04, e + 0.08);
      rig.armIK(P, 'L', recv.lerp(tray, pile), V3(1, -1, -0.4), { at: 'palm', palm: palmTurn('L', lerp(0.8, 0.3, pile), 0.3) });
      const cl = this.client ? this.local(this.client) : null;
      const peek = cl ? win(frac(t / 7.3 + hash(6, s)) * 7.3, 3.0, 4.4, 0.35) : 0;       // mira al cliente por sobre el hombro
      this.lookAt(P, lerp(h.x + 0.05, cl ? Math.sign(cl.x || 1) * 0.6 : 0, peek), lerp(top + 0.05, 1.5, peek), lerp(h.z, 0.2, peek), 0.05);
    } else {
      // preparar: (ya entregó las fetas) acomoda el papel en la balanza, a un costado, y vuelve a la manija.
      // La palma gira de "arriba" (como recibe las fetas al cortar) a casi abajo y vuelve, sin apuro.
      const u = clamp(tau / dur, 0, 1), go = sstep(0.0, 0.4, u) * (1 - sstep(0.6, 1, u));
      const press = win(u, 0.25, 0.78, 0.25);
      rig.armIK(P, 'L', V3(lerp(0.12, 0.38, go) * k, top + 0.08 - 0.03 * press, e + 0.12), V3(1, -1, -0.3), { at: 'palm', palm: palmTurn('L', lerp(0.8, 0.2, press), 0.1 + 0.2 * (1 - press)) });
      this.lookAt(P, lerp(0.1, 0.4, go), top, e + 0.15, 0.05);
    }
  }
}

// ---- técnico en el banco de trabajo: atornilla, cambia de herramienta, revisa la pieza y piensa
class Tecnico extends Actor {
  setup(probe) {
    const r = this.r, k = this.rig.d.k;
    const c = probe.ahead(0.7, 1.1, 0.12, 0.9, [0, 0.2, -0.2]);
    this.top = c ? c.top : 0.9;
    const gap0 = c ? c.d : 0.3;
    this.fwd = clamp(gap0 - 0.15 * k, 0, 0.3);            // se arrima al banco
    this.edge = gap0 - this.fwd;                           // borde del banco visto desde la nueva posición
    this.sched = new Schedule([['atornillar', 7.5, 0.6], ['herramienta', 2.6, 0.5], ['atornillar', 6.0, 0.5], ['revisar', 3.8, 0.6], ['pensar', 3.2, 0.6]], r() * 23);
  }
  eval(name, tau, dur, t, P) {
    const rig = this.rig, k = rig.d.k, s = this.seed, top = this.top, e = this.edge, u = dur > 0 ? clamp(tau / dur, 0, 1) : 0;
    rig.reset(P); this.root(P, 0, this.fwd, 0);
    const lean = { atornillar: 0.62, herramienta: 0.5, revisar: 0.25, pensar: 0.14 }[name] ?? 0.4;
    rig.stand(P, { w: this.weight(t, 0.5), lean, breath: this.breath(t), sway: 0.6 * vnoise(t * 0.3, s), arms: false });
    const piece = V3(0.02 * k, top + 0.04, e + 0.2);                       // lo que está reparando
    // izquierda: sostiene la pieza contra el banco
    const holdL = () => rig.palmDown(P, 'L', V3(piece.x + 0.14 * k, top + 0.03, piece.z + 0.03), V3(1, -0.7, -0.5));
    // derecha: destornillador (sale por el meñique) con la punta en la pieza. Palma hacia adentro: el pulgar
    // queda arriba y la herramienta apunta sola hacia abajo; 'tw' = pequeño giro del antebrazo, 'lift' la separa
    const toolR = (tw = 0, lift = 0) => {
      P.grip.R = 1; P.prop.R = 'tool';
      rig.armIK(P, 'R', V3(piece.x - 0.05 * k, top + 0.17 + lift, piece.z - 0.02), V3(-1, -0.7, -0.4), { palm: V3(Math.cos(tw), 0.1, 0.2 + 0.8 * Math.sin(tw)) });
      rig.holdAxis(P, 'R', V3(-0.05, 1, -0.2), 0.6);                         // pulgar arriba → punta abajo
    };
    if (name === 'atornillar') {
      // tandas de giros con pausas (la envolvente lenta corta y retoma el vaivén sin saltos)
      const env = sstep(-0.3, 0.5, Math.sin(t * 0.8 + s * 1.7)), osc = Math.sin(t * 7.5 + s);
      toolR(0.22 * env * osc, 0.012 * env * Math.max(0, Math.sin(t * 7.5 + s + 1.2)));
      holdL();
      const la = rig.lookAngles(P, piece);
      rig.head(P, la.yaw + 0.05 * vnoise(t * 0.5, s), la.pitch + 0.04);
    } else if (name === 'herramienta') {
      // deja el destornillador a un costado del banco y toma otro
      const go = sstep(0.05, 0.42, u) * (1 - sstep(0.58, 0.95, u));
      const at = V3(piece.x - 0.05 * k, top + 0.17, piece.z - 0.02).lerp(V3(-0.42 * k, top + 0.1, e + 0.14), go);
      P.grip.R = 1; P.prop.R = u > 0.46 && u < 0.54 ? '' : 'tool';
      rig.armIK(P, 'R', at, V3(-1, -0.7, -0.4), { palm: V3(1, 0.1, 0.2) });
      rig.holdAxis(P, 'R', V3(-0.05, 1, -0.2), 0.6);
      holdL();
      const la = rig.lookAngles(P, at);
      rig.head(P, la.yaw, la.pitch);
    } else if (name === 'revisar') {
      // levanta la pieza con la izquierda, la gira frente a los ojos y la vuelve a apoyar
      const lift = sstep(0.1, 0.4, u) * (1 - sstep(0.7, 0.95, u)), look = win(u, 0.35, 0.75, 0.1);
      P.grip.L = u > 0.08 && u < 0.97 ? 1 : 0; P.prop.L = u > 0.1 && u < 0.95 ? 'item' : '';
      const at = V3(piece.x + 0.14 * k, top + 0.06, piece.z + 0.01).lerp(V3(0.05 * k, 1.2 * k, 0.32), lift);
      armBlend(rig, P, 'L', sstep(0, 0.1, u) * (1 - sstep(0.95, 1, u)), holdL, () => {
        rig.armIK(P, 'L', at, V3(1, -1, -0.3), { palm: V3(-0.7, lerp(-0.6, 0.5, lift), 0.3) });
        rig.holdAxis(P, 'L', V3(0.4 * Math.sin(t * 1.1 + s) * look, 0.6, 1), lift);
      });
      toolR(0, 0.05 * lift);
      const la = rig.lookAngles(P, at);
      rig.head(P, la.yaw, la.pitch);
    } else {
      // pensar: se endereza, mano en el mentón, mira la pared de herramientas
      const chin = win(u, 0.15, 0.85, 0.25), rest = sstep(0, 0.25, u) * (1 - sstep(0.75, 1, u));
      armBlend(rig, P, 'L', chin, holdL, () => rig.armIK(P, 'L', V3(0.03, 1.47 * k, 0.17), V3(1, -1, 0.2), { at: 'palm', palm: V3(-0.5, 0.6, -0.6) }));
      P.grip.R = 1; P.prop.R = 'tool';
      armBlend(rig, P, 'R', rest, () => toolR(0, 0.05), () => rig.armFK(P, 'R', 0.05, 0.14, 0.05, 0.55, 0.1));
      const g = glance(t, s, 1.6, 0.35, 0.1, 0, -0.12), lp = rig.lookAngles(P, piece);
      rig.head(P, lerp(lp.yaw, g.yaw, chin), lerp(lp.pitch, g.pitch, chin));
    }
  }
}

// ---- cliente: en la caja (paga) o en la vitrina (mira, señala, charla con el fiambrero)
class Cliente extends Actor {
  setup(probe, staff) {
    const r = this.r, k = this.rig.d.k;
    let best = null, bd = 3.2;
    for (const o of staff) { const d = Math.hypot(o.base.x - this.base.x, o.base.z - this.base.z); if (d < bd) { bd = d; best = o; } }
    this.server = best;
    if (best && !best.client) best.client = this;
    // comparte la agenda de quien lo atiende: así ambos están sincronizados y se mezcla entre acciones
    this.sched = best && best.sched ? best.sched : null;
    const c = probe.ahead(0.8, 1.45, 0.15, 1.0, [0, 0.15, -0.15]);
    this.top = c ? c.top : 1.0; this.edge = c ? c.d : 0.45;
    this.phoneT = 11 + r() * 5;
  }
  eval(name, tau, dur, t, P) {
    const rig = this.rig, k = rig.d.k, s = this.seed, top = this.top, e = this.edge, sv = this.server;
    const act = name, u = dur > 0 ? clamp(tau / dur, 0, 1) : 0;
    const svl = sv ? this.local(sv) : { x: 0, z: 1.5, y: 0 };
    const svHead = V3(svl.x, svl.y + 1.55, svl.z);
    let step = 0, lean = 0.1;
    if (act === 'cobrar') { const g = sstep(0.0, 0.3, u) * (1 - sstep(0.75, 1, u)); step = 0.12 * g; lean = 0.1 + 0.7 * g; }
    rig.reset(P); this.root(P, 0, step);
    rig.stand(P, { w: this.weight(t, 0.7), lean, breath: this.breath(t), sway: vnoise(t * 0.35, s), arms: false });
    rig.armFK(P, 'L', 0.03, 0.13, 0.05, 0.18, 0.1);
    rig.armFK(P, 'R', 0.05, 0.13, 0.05, 0.15, 0.1);
    if (sv instanceof Cajero) {
      if (act === 'atender' || act === 'dejar') {
        this.lookAt(P, svHead.x, svHead.y, svHead.z - step, nod(t, s, 0.5));
        const g = act === 'atender' ? win(tau, 0.5, dur - 0.4, 0.5) : 0;        // gesticula mientras charla (rampas de medio segundo)
        armBlend(rig, P, 'R', g, RELAX_R, () => rig.armIK(P, 'R', V3(-0.18 * k + 0.03 * Math.sin(t * 3.1 + s) * g, 1.0 + 0.05 * g, 0.28 + 0.04 * g), V3(-1, -1, -0.3), { at: 'palm', palm: V3(0.4, 0.8, 0.2) }));
      } else if (act === 'escanear') {
        // mira los productos; en la segunda mitad mira el celular (y lo guarda antes de pagar)
        const ph = win(u, 0.45, 0.9, 0.12);
        P.prop.L = ph > 0.3 ? 'phone' : '';
        armBlend(rig, P, 'L', ph, RELAX_L, () => rig.armIK(P, 'L', V3(0.05 * k, 1.12, 0.3), V3(1, -1, -0.3), { at: 'palm', palm: V3(-0.2, 1, 0.3) }));
        const ga = this.rig.lookAngles(P, V3(svl.x * 0.6, top + 0.1, e + 0.2));
        rig.head(P, lerp(ga.yaw, 0.1, ph), lerp(ga.pitch, 0.6, ph));
      } else if (act === 'teclear') {
        // saca la tarjeta del bolsillo de atrás
        const back = win(u, 0.1, 0.58, 0.25), ready = sstep(0.55, 0.9, u);
        P.prop.R = u > 0.4 ? 'card' : ''; P.grip.R = u > 0.4 ? 1 : 0;
        const tgt = V3(-0.15 * k, lerp(0.95, 1.05, ready), lerp(0.15, 0.3, ready));
        if (back > 0.05) tgt.lerp(V3(-0.13 * k, 0.9, -0.12), back);
        armBlend(rig, P, 'R', sstep(0, 0.18, u), RELAX_R, () => rig.armIK(P, 'R', tgt, V3(-1, -0.7, lerp(-0.3, 0.4, sstep(0.1, 0.5, back))), { at: 'palm', palm: V3(0.6, 0.3, 0.2) }));
        this.lookAt(P, svHead.x, svHead.y, svHead.z, 0.15);
      } else if (act === 'cobrar') {
        const out = sstep(0.05, 0.4, u) * (1 - sstep(0.55, 0.85, u));
        const pp = sv.payPoint(), pw = toParent(sv.base, pp.x, pp.z), pl = toLocal(this.base, pw.x, pw.z);
        const tgt = V3(-0.15 * k, 1.05, 0.3).lerp(V3(pl.x, pp.y + (sv.base.y - this.base.y), pl.z - step), out);
        P.prop.R = u < 0.47 ? 'card' : ''; P.grip.R = u < 0.5 ? 1 : 0;
        // al final baja el brazo y vuelve a mirar al cajero (empalma con lo que sigue)
        armBlend(rig, P, 'R', 1 - sstep(0.8, 1, u), RELAX_R, () => rig.armIK(P, 'R', tgt, V3(-1, -1, -0.3), { at: 'palm', palm: V3(0.5, 0.5, 0.4) }));
        const lk = tgt.clone().lerp(svHead, sstep(0.7, 1, u));
        this.lookAt(P, lk.x, lk.y, lk.z, 0.1);
      } else {
        // mientras el cajero busca golosinas: mira alrededor o el celular. 'inn' arranca y termina mirando
        // al cajero sin celular, igual que las acciones vecinas (sin saltos al cambiar de acción).
        const inn = act === 'girar' ? sstep(0, 0.7, tau) : act === 'volver' ? 1 - sstep(dur - 0.7, dur, tau) : 1;
        const g = glance(t, s, this.lookT, 0.9, 0.15, 0.3, 0.05), hs = this.rig.lookAngles(P, svHead);
        const ph = inn * win(frac(t / this.phoneT) * this.phoneT, 1, 6, 0.6);
        P.prop.L = ph > 0.4 ? 'phone' : '';
        armBlend(rig, P, 'L', ph, RELAX_L, () => rig.armIK(P, 'L', V3(0.05 * k, 1.12, 0.3), V3(1, -1, -0.3), { at: 'palm', palm: V3(-0.2, 1, 0.3) }));
        rig.head(P, lerp(hs.yaw, lerp(g.yaw, 0.1, ph), inn), lerp(hs.pitch, lerp(g.pitch, 0.6, ph), inn));
      }
      return;
    }
    // vitrina (con o sin fiambrero)
    const facing = act === 'atender';
    const g = glance(t, s, this.lookT, 0.55, 0.1, 0, 0.45);
    if (facing) {
      this.lookAt(P, svHead.x, svHead.y, svHead.z, nod(t, s, 0.6));
      const pt = win(u, 0.35, 0.6, 0.12);
      armBlend(rig, P, 'R', pt, RELAX_R, () => rig.armIK(P, 'R', V3(-0.12 * k, 1.08, e + 0.05), V3(-0.6, -1, 0), { at: 'palm', palm: V3(0, -1, 0.2) }));
    } else {
      // mira la vitrina, a ratos señala un producto y a ratos mira cortar.
      // 'near' apaga gestos y mirada propia justo antes y después de 'atender' (girar / volver): así el cambio
      // de pose no depende del cruce corto de la agenda y no hay brazos que salten.
      const near = name === 'volver' ? sstep(0.2, 1.1, tau) : name === 'girar' ? 1 - sstep(dur - 1.1, dur - 0.2, tau) : 1;
      const point = near * win(frac(t / 9.7 + hash(8, s)) * 9.7, 3.0, 5.6, 0.6);
      const watch = sv ? win(frac(t / 8.3 + hash(9, s)) * 8.3, 6.0, 7.6, 0.4) : 0;
      const tgt = V3(lerp(-0.25, 0.25, 0.5 + 0.5 * Math.sin(this.ph + Math.floor(t / 9.7 + hash(8, s)))) * k, top * 0.82, e + 0.05);
      const la = this.rig.lookAngles(P, tgt), ls = this.rig.lookAngles(P, svHead);
      const yaw = lerp(lerp(g.yaw, la.yaw, point), Math.atan2(svl.x, svl.z), watch), pitch = lerp(lerp(g.pitch, la.pitch, point), 0.05, watch);
      rig.head(P, lerp(ls.yaw, yaw, near), lerp(ls.pitch, pitch, near));
      armBlend(rig, P, 'R', point, RELAX_R, () => rig.armIK(P, 'R', V3(tgt.x, tgt.y + 0.12, e - 0.04), V3(-0.6, -1, 0), { at: 'palm', palm: V3(0, -1, 0.3) }));
      const hold = near * sstep(0.4, 0.6, 0.5 + 0.5 * Math.sin(this.ph));    // algunos esperan con la mano atrás
      armBlend(rig, P, 'L', hold, RELAX_L, () => rig.armIK(P, 'L', V3(0.09 * k, 0.95, -0.08), V3(1, -0.5, 0.5), { at: 'palm', palm: V3(0, 0, -1) }));
    }
  }
}

// ---- comprador: recorre el salón, se detiene en heladeras, estantería y góndolas, y paga
class Comprador extends Actor {
  setup(probe, it) {
    const r = this.r, k = this.rig.d.k;
    // recorrido por los pasillos (coordenadas del padre), armado con el layout
    const g1 = it.gondola1, g2 = it.gondola2, hA = it.heladerasA, hB = it.heladerasB, al = it.estanteriaAlcohol, mo = it.mostrador;
    const eastX = g1 && hA ? (g1.x + g1.w / 2 + (hA.x - hA.w / 2)) / 2 : 1.15;
    const midX = g1 && g2 ? ((g1.x - g1.w / 2) + (g2.x + g2.w / 2)) / 2 : -0.8;
    const front = g1 ? g1.z - g1.d / 2 - 0.55 : 8.35, backZ = g1 ? g1.z + g1.d / 2 + 0.85 : 12.45;
    const cajaX = mo ? mo.x + mo.w / 2 + 0.6 : -3.05;
    const door = [this.base.x, this.base.z];
    this.wps = [
      { p: [-1.25, 6.05] }, { p: [0.2, 6.35] },
      { p: [eastX, hA ? hA.z - 0.25 : 7.0], stop: 3.4, face: PI / 2, act: 'heladera' },
      { p: [eastX + 0.05, al ? al.z : 9.6], stop: 4.6, face: PI / 2, act: 'estante' },
      { p: [eastX, hB ? hB.z - 0.15 : 11.9], stop: 3.0, face: PI / 2, act: 'mirar' },
      { p: [eastX - 0.6, backZ + 0.15] }, { p: [midX, backZ] },
      { p: [midX, g2 ? g2.z + 0.3 : 10.4], stop: 4.2, face: -PI / 2, act: 'gondola' },
      { p: [midX, front + 0.1] }, { p: [g2 ? g2.x : -1.75, front] },
      { p: [cajaX, mo ? mo.z + 0.6 : 8.8], stop: 3.6, face: -PI / 2, act: 'pagar' },
      { p: [cajaX + 0.5, mo ? mo.z - 0.85 : 7.35] }, { p: [-1.65, 6.35] },
    ];
    void door;
    this.path = new Path(this.wps.map((w) => w.p), true);
    // agenda: caminar entre paradas y quedarse
    const stops = this.wps.map((w, i) => ({ ...w, s: this.path.knot[i] })).filter((w) => w.stop);
    this.timeline = [];
    let acc = 0, T = 0;
    const v = 0.85 + r() * 0.15;
    for (let i = 0; i < stops.length; i++) {
      const a = stops[i], b = stops[(i + 1) % stops.length];
      let dist = b.s - a.s; if (dist <= 0) dist += this.path.length;
      this.timeline.push({ kind: 'stop', t0: T, dur: a.stop, s: a.s, face: a.face, act: a.act, i });
      T += a.stop;
      const tr = travel(dist, v);
      this.timeline.push({ kind: 'walk', t0: T, dur: tr.T, s: a.s, dist, tr });
      T += tr.T; acc += dist;
    }
    // fase fija: elegida para que el comprador no se cruce con las cámaras del recorrido (salón, caja, fiambrería)
    this.T = T; this.total = acc; this.off = 18 % T; void r();
    this.stride = 1.3 * k * (0.95 + r() * 0.1);
    this._pt = {};
  }
  /** Estado del recorrido a tiempo t. */
  state(t) {
    const u = ((t + this.off) % this.T + this.T) % this.T, lap = Math.floor((t + this.off) / this.T);
    let i = 0; while (i < this.timeline.length - 1 && u >= this.timeline[i + 1].t0) i++;
    const seg = this.timeline[i], tau = u - seg.t0;
    // distancia acumulada (para la fase de la marcha): vueltas completas + lo recorrido
    let before = 0; for (let j = 0; j < i; j++) if (this.timeline[j].kind === 'walk') before += this.timeline[j].dist;
    if (seg.kind === 'walk') {
      const d = seg.tr.pos(tau);
      return { seg, tau, s: seg.s + d, dist: lap * this.total + before + d, speed: seg.tr.vel(tau), vmax: seg.tr.vmax };
    }
    return { seg, tau, s: seg.s, dist: lap * this.total + before, speed: 0, vmax: 1 };
  }
  /** ¿Lleva el porrón (desde la estantería) o el paquete (desde la góndola)? */
  carrying(t) {
    const st = this.state(t), i = this.timeline.indexOf(st.seg);
    const idx = (name) => this.timeline.findIndex((x) => x.act === name);
    const iE = idx('estante'), iG = idx('gondola'), iP = idx('pagar');
    const after = (a, frac0) => (i > a || (i === a && st.tau / st.seg.dur > frac0));
    const paid = (i === iP && st.tau / st.seg.dur > 0.55) || i > iP;
    return { bottle: iE >= 0 && after(iE, 0.45) && !paid, item: iG >= 0 && after(iG, 0.5) && !paid };
  }
  update(t) {
    const rig = this.rig;
    if (!rig.ok) { const st = this.state(t), p = this.path.at(st.s, this._pt); this.P.root.x = p.x; this.P.root.z = p.z; this.P.root.y = this.base.y; this.P.root.yaw = p.yaw; rig.apply(this.P); return; }
    const st = this.state(t), P = this.P, k = rig.d.k, s = this.seed;
    const p = this.path.at(st.s, this._pt), car = this.carrying(t);
    rig.reset(P);
    P.root.x = p.x; P.root.z = p.z; P.root.y = this.base.y; P.root.yaw = p.yaw;
    const amt = st.seg.kind === 'walk' ? sstep(0, 1, st.speed / Math.max(0.3, st.vmax)) : 0;
    const carry = { R: car.bottle, L: car.item };
    if (st.seg.kind === 'walk') {
      rig.gait(P, st.dist / this.stride, { amt: Math.max(amt, 0.001), stride: this.stride, speed: st.speed, carry });
      const g = glance(t, s, 2.4, 0.35, 0.08, 0, 0.1);
      rig.head(P, g.yaw * (0.4 + 0.6 * (1 - amt)), g.pitch);
      if (car.bottle) { P.grip.R = 1; P.prop.R = 'bottle'; }
      if (car.item) { P.grip.L = 1; P.prop.L = 'item'; }
      // (arrancando o frenando la marcha con amt → 0 ya converge a la postura de parado: los pies no patinan ni se hunden)
    } else {
      // parada: gira hacia el estante con pasitos, mira, toma productos y vuelve a girar para seguir
      const seg = st.seg, tau = st.tau, dur = seg.dur, d = wrapA(seg.face - p.yaw);
      const path = { x: 0, z: 0, yaw: 0 }, shelf = { x: 0, z: 0, yaw: d };
      let f = null;
      if (tau < 0.9) f = stepFeet(rig, tau / 0.9, path, shelf);
      else if (dur - tau < 0.9) f = stepFeet(rig, (tau - (dur - 0.9)) / 0.9, shelf, path);
      P.root.yaw = p.yaw + (f ? f.root.yaw : d);
      const settle = sstep(0.9, 1.6, tau) * (1 - sstep(dur - 1.6, dur - 0.9, tau));
      // en la góndola se agacha un poco para llegar al estante bajo
      const crouch = seg.act === 'gondola' ? 0.06 * rig.d.k * sstep(0.25, 0.5, tau / dur) * (1 - sstep(0.55, 0.75, tau / dur)) : 0;
      if (f) rig.planted(P, f.L, f.R, { breath: this.breath(t) });
      else rig.stand(P, { w: this.weight(t, 0.6) * settle, breath: this.breath(t), sway: vnoise(t * 0.35, s) * settle, arms: false, crouch });
      this.stopPose(P, seg, tau, dur, t, car);
    }
    rig.apply(P);
  }
  carryArms(P, car) {
    const rig = this.rig;
    rig.armFK(P, 'L', 0.03, 0.13, 0.05, car.item ? 0.6 : 0.18, 0.1);
    rig.armFK(P, 'R', 0.05, 0.13, 0.05, car.bottle ? 0.6 : 0.15, 0.1);
    if (car.bottle) { P.grip.R = 1; P.prop.R = 'bottle'; }
    if (car.item) { P.grip.L = 1; P.prop.L = 'item'; }
  }
  /** Brazo derecho en la parada: con el porrón lo sube un poco, empalmando con la pose de la marcha. */
  bottleR(P, tau, dur, car) {
    if (!car.bottle) { this.rig.armFK(P, 'R', 0.05, 0.13, 0.05, 0.15, 0.1); return; }
    const w = sstep(0, 0.8, tau) * (1 - sstep(dur - 0.8, dur, tau));
    this.rig.armFK(P, 'R', lerp(0.05, -0.1, w), lerp(0.13, 0.12, w), 0.05, lerp(0.6, 0.8, w), lerp(0.1, 0.2, w));
  }
  /** Cabeza de la parada mezclada con la mirada de la marcha al llegar y al irse (sin saltos de cabeza). */
  headMix(P, tau, dur, t, yaw, pitch) {
    const g = glance(t, this.seed, 2.4, 0.35, 0.08, 0, 0.1), w = sstep(0, 0.8, tau) * (1 - sstep(dur - 0.8, dur, tau));
    this.rig.head(P, lerp(g.yaw, yaw, w), lerp(g.pitch, pitch, w));
  }
  stopPose(P, seg, tau, dur, t, car) {
    const rig = this.rig, k = rig.d.k, s = this.seed, u = clamp(tau / dur, 0, 1);
    const relaxL = () => rig.armFK(P, 'L', 0.03, 0.13, 0.05, car.item ? 0.6 : 0.18, 0.1);
    const relaxR = () => rig.armFK(P, 'R', 0.05, 0.13, 0.05, car.bottle ? 0.6 : 0.15, 0.1);
    if (car.bottle) { P.grip.R = 1; P.prop.R = 'bottle'; }
    if (car.item) { P.grip.L = 1; P.prop.L = 'item'; }
    switch (seg.act) {
      case 'heladera': {          // mira las heladeras de arriba abajo y señala una
        const sc = glance(t, s + 2, 1.1, 0.35, 0.25, 0, 0.0);
        this.headMix(P, tau, dur, t, sc.yaw, sc.pitch);
        const pt = win(u, 0.45, 0.8, 0.12);
        relaxL();
        if (!car.bottle) armBlend(rig, P, 'R', pt, RELAX_R, () => rig.armIK(P, 'R', V3(-0.05, 1.3, 0.46), V3(-0.7, -1, 0), { at: 'palm', palm: V3(0.6, -0.5, 0.35) }));   // palma hacia adentro y abajo: casi sin torsión
        else relaxR();
        break;
      }
      case 'estante': {           // estira el brazo, toma un porrón, lo mira y se lo queda
        // estira el brazo al estante (0,12–0,38), toma el porrón (0,4), lo trae (0,45–0,65) y lo mira
        const up = sstep(0.12, 0.38, u), look = win(u, 0.6, 0.95, 0.1);
        const shelf = V3(-0.1, 1.22 + 0.1 * Math.sin(this.ph), 0.52), hold = V3(-0.13 * k, 1.12, 0.3);
        if (u > 0.4) { P.grip.R = 1; P.prop.R = 'bottle'; }
        const tgt = shelf.clone().lerp(hold, sstep(0.45, 0.65, u));
        const eng = u < 0.4 ? up : 1 - sstep(0.86, 1, u);           // al final vuelve a la pose de llevarlo
        armBlend(rig, P, 'R', eng, u < 0.4 ? RELAX_R : [0.05, 0.13, 0.05, 0.6, 0.1], () => rig.armIK(P, 'R', tgt, V3(-1, -0.8, -0.3), { palm: V3(1, 0, 0.2) }));
        if (u > 0.4) rig.holdAxis(P, 'R', V3(0.3 * Math.sin(t * 1.3) * look, 1, 0.5 * look), 1.2 * eng);
        const la = this.rig.lookAngles(P, u > 0.5 ? tgt : shelf);
        this.headMix(P, tau, dur, t, la.yaw, la.pitch);
        relaxL();
        break;
      }
      case 'gondola': {           // se agacha un poco, mira los estantes bajos y toma un paquete
        const reach = sstep(0.25, 0.5, u) * (1 - sstep(0.55, 0.75, u));
        const shelf = V3(0.12 * k, 0.72, 0.48), hold = V3(0.13 * k, 1.0, 0.25);
        if (u > 0.5) { P.grip.L = 1; P.prop.L = 'item'; }
        const tgt = shelf.clone().lerp(hold, sstep(0.55, 0.75, u));
        armBlend(rig, P, 'L', u < 0.5 ? sstep(0.2, 0.45, u) : 1 - sstep(0.86, 1, u), u < 0.5 ? RELAX_L : [0.03, 0.13, 0.05, 0.6, 0.1], () => rig.armIK(P, 'L', tgt, V3(1, -0.8, -0.3), { palm: V3(-1, 0, 0.2) }));
        const sc = glance(t, s + 5, 1.3, 0.4, 0.2, 0, 0.35);
        const la = this.rig.lookAngles(P, tgt);
        this.headMix(P, tau, dur, t, lerp(sc.yaw, la.yaw, reach), lerp(sc.pitch, la.pitch, reach));
        this.bottleR(P, tau, dur, car);
        break;
      }
      case 'pagar': {             // deja todo en el mostrador y mira al cajero
        const put = win(u, 0.15, 0.62, 0.15);
        const ctr = V3(0, 1.03, 0.62);
        if (u > 0.5) { P.grip.R = 0; P.prop.R = ''; P.grip.L = 0; P.prop.L = ''; }
        armBlend(rig, P, 'R', put, [0.05, 0.13, 0.05, car.bottle && u < 0.5 ? 0.6 : 0.15, 0.1], () => rig.armIK(P, 'R', V3(-0.12, ctr.y + 0.08, ctr.z), V3(-1, -1, -0.3), { palm: V3(1, 0, 0) }));
        armBlend(rig, P, 'L', put, [0.03, 0.13, 0.05, car.item && u < 0.5 ? 0.6 : 0.18, 0.1], () => rig.armIK(P, 'L', V3(0.12, ctr.y + 0.06, ctr.z), V3(1, -1, -0.3), { palm: V3(-1, 0, 0) }));
        const g = glance(t, s + 7, 1.8, 0.5, 0.1, -0.4, 0.05);
        this.headMix(P, tau, dur, t, g.yaw, g.pitch + nod(t, s, 0.4));
        break;
      }
      default: {                  // mirar: recorre los estantes con la vista, mano en el mentón
        const sc = glance(t, s + 3, 1.2, 0.45, 0.22, 0, 0.05);
        this.headMix(P, tau, dur, t, sc.yaw, sc.pitch);
        const chin = car.item ? 0 : win(u, 0.2, 0.85, 0.2);
        armBlend(rig, P, 'L', chin, [0.03, 0.13, 0.05, car.item ? 0.6 : 0.18, 0.1], () => rig.armIK(P, 'L', V3(0.03, 1.47 * k, 0.17), V3(1, -1, 0.2), { at: 'palm', palm: V3(-0.5, 0.6, -0.6) }));
        this.bottleR(P, tau, dur, car);
      }
    }
  }
}

// ---------------------------------------------------------------- peatones de la vereda
// Carriles con desvíos suaves para no atravesar árboles, la parada del colectivo ni el escalón de al lado.
function laneZ(lane, x) {
  let z = lane.z;
  for (const o of lane.avoid) z += o.dz * Math.exp(-((x - o.x) * (x - o.x)) / (o.w * o.w));
  return z;
}
class Peaton {
  constructor(obj, def) {
    Object.assign(this, def);
    this.obj = obj; this.rig = obj.userData.rig instanceof Rig ? obj.userData.rig : new Rig(obj);
    this.P = new Pose();
    const k = this.rig.d ? this.rig.d.k : 1;
    this.stride = (1.32 + (this.v - 1.2) * 0.35) * k;
    this.ph = hash(2, this.seed) * TAU;
  }
  update(t, X0, L) {
    const d = (((this.off + this.v * t) % L) + L) % L;
    const x = this.dir > 0 ? X0 + d : X0 + L - d, z = laneZ(this, x);
    const dz = (laneZ(this, x + 0.3 * this.dir) - laneZ(this, x - 0.3 * this.dir)) / 0.6;
    const P = this.P, rig = this.rig;
    if (rig.ok) rig.reset(P);
    P.root.x = x; P.root.z = z; P.root.y = this.y || 0;
    P.root.yaw = Math.atan2(this.dir, dz);           // dz: cambio de z por metro caminado
    if (rig.ok) {
      const dist = this.off + this.v * t;                        // distancia continua (sin saltos)
      rig.gait(P, dist / this.stride, { amt: 1, stride: this.stride, speed: this.v, carry: { R: this.phone, L: false } });
      if (this.phone) {
        P.prop.R = 'phone';
        rig.armIK(P, 'R', V3(-0.06 * rig.d.k, 1.12 * rig.d.k, 0.28 * rig.d.k), V3(-0.6, -1, -0.3), { at: 'palm', palm: V3(0.2, 1, 0.3) });
        rig.head(P, 0.05 * vnoise(t * 0.5, this.seed), 0.55);
      } else {
        const g = glance(t, this.seed, 3.2, 0.5, 0.08, 0, 0.05);
        rig.head(P, g.yaw, g.pitch);
      }
    }
    rig.apply(P);
  }
}
/** Persona esperando el colectivo bajo el refugio: mira hacia donde viene (oeste) y al celular. */
class Esperando extends Actor {
  eval(name, tau, dur, t, P) {
    const s = this.seed, rig = this.rig, k = rig.d.k;
    this.standIdle(P, t, { arms: false });
    const ph = win(frac(t / 17 + 0.3) * 17, 2, 10, 0.7);
    const g = glance(t, s, 3.5, 0.5, 0.08, -0.9, 0.02);
    rig.head(P, lerp(g.yaw, 0.05, ph), lerp(g.pitch, 0.55, ph));
    rig.armFK(P, 'L', 0.03, 0.13, 0.05, 0.18, 0.1);
    P.prop.R = ph > 0.4 ? 'phone' : '';
    armBlend(rig, P, 'R', ph, RELAX_R, () => rig.armIK(P, 'R', V3(-0.06 * k, 1.12 * k, 0.28 * k), V3(-0.6, -1, -0.3), { at: 'palm', palm: V3(0.2, 1, 0.3) }));
  }
}

// =====================================================================
export function setupAnimation(ctx, scene) {
  const { M, PO } = ctx;
  const root = new THREE.Group(); root.name = 'animacion';
  scene.add(root);
  const roadY = -STREET.curbH;

  // ---------- autos circulando (mano única oeste → este)
  const carDefs = [
    // desfasajes elegidos para que ningún auto tape el frente del local en las tomas fijas del video
    { type: 'sedan', color: '#9aa3ad', lane: -6.5, v: 10.5, off: 60 },
    { type: 'hatch', color: '#b22222', lane: -8.9, v: 8.8, off: 55 },
    { type: 'suv', color: '#1f2a3a', lane: -6.5, v: 9.6, off: 90 },
    { type: 'van', color: 'white', lane: -8.9, v: 8.2, off: 100 },
  ];
  const X0 = -110, L = 200;
  const cars = carDefs.map((d, i) => {
    const o = make(ctx, PO, 'makeCar', M, { type: d.type, color: d.color, seed: 200 + i });
    o.position.set(0, roadY, d.lane);
    root.add(o);
    return { ...d, obj: o, wheels: (o.userData && o.userData.wheels) || [] };
  });

  // ---------- peatones (carriles que esquivan árboles, postes, el refugio y el escalón del vecino)
  const sw = STREET.sidewalk, trees = STREET.treesX || [], stop = STREET.busStop || { x: 19.7, z: -1.6 };
  const treeZ = sw.z0 + 0.9;
  const avoidTrees = (zLane) => trees.map((x) => ({ x, dz: Math.sign(zLane - treeZ || 1) * Math.max(0, 0.62 - Math.abs(zLane - treeZ)), w: 1.3 }));
  const laneA = { z: -1.95, avoid: [...avoidTrees(-1.95)] };
  const laneB = { z: -1.12, avoid: [{ x: 10.5, dz: -0.14, w: 4.2 }, { x: stop.x, dz: 0.82, w: 1.9 }] };
  const opp = STREET.oppSidewalk;
  const laneC = { z: (opp.z0 + opp.z1) / 2 + 0.3, avoid: [] }, laneD = { z: (opp.z0 + opp.z1) / 2 - 0.35, avoid: [] };
  const pedDefs = [
    { ...laneA, v: 1.25, off: 0, dir: 1, shirt: '#2f6690', pants: '#1f1f1f', seed: 301 },
    { ...laneB, v: 1.1, off: 40, dir: -1, shirt: '#e07a5f', pants: '#3d405b', seed: 302, phone: true },
    { ...laneC, v: 1.3, off: 20, dir: 1, shirt: '#81b29a', pants: '#2b2d42', seed: 303 },
    { ...laneD, v: 1.0, off: 70, dir: -1, shirt: '#f2cc8f', pants: '#222222', seed: 304 },
    { ...laneA, v: 1.15, off: 62, dir: 1, shirt: '#6d597a', pants: '#2b2b2b', seed: 305, gender: 'f' },
  ];
  const PX0 = -55, PL = 95;
  const peds = [];
  for (const d of pedDefs) {
    const obj = newPerson(ctx, { pose: 'walk', shirt: d.shirt, pants: d.pants, seed: d.seed, gender: d.gender });
    obj.position.set(0, 0, d.z);
    obj.rotation.y = d.dir > 0 ? PI / 2 : -PI / 2;
    root.add(obj);
    peds.push(new Peaton(obj, d));
  }
  // alguien esperando el colectivo bajo el refugio
  const waiter = newPerson(ctx, { pose: 'stand', shirt: '#c9a26b', pants: '#2f3b52', seed: 306, gender: 'f' });
  root.add(waiter);
  const waitBase = { x: stop.x - 0.4, z: stop.z + 0.5, rot: PI, y: 0 };
  waiter.position.set(waitBase.x, 0, waitBase.z); waiter.rotation.y = PI;
  const waitActor = new Esperando({ obj: waiter, role: 'esperando', base: waitBase, seed: 306 }, ctx);

  // ---------- actores de la propuesta
  const IT = Object.fromEntries((PROPOSAL.items || []).map((i) => [i.id, i]));
  const deli = IT.fiambreria;
  const nearDeli = (b) => deli && Math.abs(b.x - deli.x) < deli.w / 2 + 0.3 && Math.abs(b.z - deli.z) < deli.d / 2 + 0.3;
  const benches = (PROPOSAL.items || []).filter((i) => i.type === 'workbench');
  const nearBench = (b) => benches.some((w) => Math.abs(b.x - w.x) < w.w / 2 + 0.9 && Math.abs(b.z - w.z) < w.d / 2 + 0.3);
  const actors = [];
  for (const a of ctx.actors || []) {
    if (!a || !a.obj || !a.base) continue;
    let role = a.role;
    if (role === 'cajero' && nearDeli(a.base)) role = 'fiambrero';        // el "cajero" de la fiambrería corta fiambre
    else if (role === 'cajero' && nearBench(a.base)) role = 'tecnico';    // el del banco de trabajo repara
    const C = { sentado: Sentado, barra: Barra, cajero: Cajero, fiambrero: Fiambrero, tecnico: Tecnico, cliente: Cliente, comprador: Comprador }[role] || Actor;
    try { actors.push(new C({ ...a, role }, ctx)); } catch (e) { console.error('anim.js: actor', a.role, e); }
  }
  // sondeo del mobiliario alrededor de cada actor (una sola vez)
  try {
    const parent = actors.length ? actors[0].obj.parent : null;
    const skip = new Set();
    for (const a of actors) a.obj.traverse((o) => skip.add(o));
    const boxes = actors.map((a) => [a.base.x - 1.6, a.base.y + 0.15, a.base.z - 1.6, a.base.x + 1.6, a.base.y + 2.6, a.base.z + 1.6]);
    const tris = gatherTriangles(parent, boxes, skip);
    actors.forEach((a, i) => { a.probe = new Probe(tris[i], a.base); });
  } catch (e) { console.warn('anim.js: sin sondeo de mobiliario', e); actors.forEach((a) => { a.probe = new Probe(new Float32Array(0), a.base); }); }
  const slicers = [];
  const searchRoot = actors.length ? actors[0].obj.parent : null;
  if (searchRoot) searchRoot.traverse((o) => { const c = o.userData && o.userData.carriage; if (c && c.isObject3D) slicers.push(o); });
  const staff = actors.filter((a) => a instanceof Cajero || a instanceof Fiambrero);
  for (const a of actors) {
    try {
      if (a instanceof Sentado) a.setup(a.probe, actors);
      else if (a instanceof Cajero) a.setup(a.probe);
      else if (a instanceof Fiambrero) a.setup(a.probe, slicers);
      else if (a instanceof Tecnico) a.setup(a.probe);
      else if (a instanceof Comprador) a.setup(a.probe, IT);
    } catch (e) { console.error('anim.js: setup', a.role, e); }
  }
  for (const a of actors) if (a instanceof Cliente) { try { a.setup(a.probe, staff); } catch (e) { console.error('anim.js: setup cliente', e); } }

  // ---------- actualización por tiempo
  let animErr = false;
  function update(t, { variant = 'proposal' } = {}) {
    for (const c of cars) {
      const x = X0 + (((c.off + c.v * t) % L) + L) % L;
      c.obj.position.x = x;
      for (const w of c.wheels) w.rotation.z = -(x / 0.31);
    }
    for (const p of peds) p.update(t, PX0, PL);
    waitActor.update(t);
    // animadores de la escena (cortadora, pileta...): funciones puras de t
    for (const f of ctx.animators || []) {
      try { f(t, 0); } catch (e) { if (!animErr) { animErr = true; console.warn('anim.js: animador con error', e); } }
    }
    if (variant !== 'proposal') return;
    for (const a of actors) a.update(t);
  }
  return { root, update, cars, peds, actors };
}
