// =====================================================================
// geom.js — utilidades de geometría compartidas
// CONVENCIÓN: las UV están en METROS (1 unidad UV = 1 m de superficie real).
// Cada material define texture.repeat = 1 / (tamaño real que representa la textura).
// =====================================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _n = new THREE.Vector3();
const _p = new THREE.Vector3();

/**
 * Reasigna UV por proyección planar según la normal de cada vértice
 * (proyección "caja"): ±X usa (z, y); ±Y usa (x, z); ±Z usa (x, y).
 * Las coordenadas se toman tal cual están en la geometría (después de trasladarla),
 * así la textura es continua entre piezas vecinas.
 */
export function worldUV(geo, scale = 1, offset = { u: 0, v: 0 }) {
  const pos = geo.attributes.position;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const nor = geo.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    _p.fromBufferAttribute(pos, i);
    _n.fromBufferAttribute(nor, i);
    const ax = Math.abs(_n.x), ay = Math.abs(_n.y), az = Math.abs(_n.z);
    let u, v;
    if (ax >= ay && ax >= az) { u = _n.x > 0 ? -_p.z : _p.z; v = _p.y; }
    else if (ay >= ax && ay >= az) { u = _p.x; v = _n.y > 0 ? -_p.z : _p.z; }
    else { u = _n.z > 0 ? _p.x : -_p.x; v = _p.y; }
    uv[i * 2] = u * scale + offset.u;
    uv[i * 2 + 1] = v * scale + offset.v;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (geo.attributes.uv1 === undefined) geo.setAttribute('uv1', new THREE.BufferAttribute(uv.slice(), 2));
  return geo;
}

/** BoxGeometry centrada con UV en metros. */
export function boxGeo(w, h, d) {
  return worldUV(new THREE.BoxGeometry(w, h, d));
}

/** PlaneGeometry (en el plano XY, mirando +Z) con UV en metros. */
export function planeGeo(w, h) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h);
  g.setAttribute('uv1', uv.clone());
  return g;
}

/** Crea un Mesh con sombras activadas por defecto. */
export function mesh(geo, mat, { cast = true, receive = true, name } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  if (name) m.name = name;
  return m;
}

/**
 * Caja definida por esquinas mínima y máxima (en coordenadas del grupo padre).
 * La traslación se "hornea" en la geometría y las UV quedan en metros del mundo:
 * ideal para arquitectura (muros, losas, pisos).
 */
export function boxMinMax(x0, y0, z0, x1, y1, z1) {
  const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), d = Math.abs(z1 - z0);
  const g = new THREE.BoxGeometry(Math.max(w, 1e-4), Math.max(h, 1e-4), Math.max(d, 1e-4));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return worldUV(g);
}

/**
 * Batcher: junta geometrías por material y las fusiona en un solo Mesh por material.
 * Uso: const b = new Batcher(); b.add(geo, mat); ... group.add(b.build());
 */
export class Batcher {
  constructor({ cast = true, receive = true } = {}) {
    this.map = new Map();
    this.cast = cast; this.receive = receive;
  }
  add(geo, mat) {
    if (!mat) throw new Error('Batcher.add: material indefinido');
    // normalizar atributos para que mergeGeometries no falle
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.uv) worldUV(g);
    if (!g.attributes.uv1) g.setAttribute('uv1', g.attributes.uv.clone());
    for (const k of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv', 'uv1'].includes(k)) g.deleteAttribute(k);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(g);
    return this;
  }
  box(mat, x0, y0, z0, x1, y1, z1) {
    return this.add(boxMinMax(x0, y0, z0, x1, y1, z1), mat);
  }
  build(name = 'batch') {
    const group = new THREE.Group();
    group.name = name;
    for (const [mat, geos] of this.map) {
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = this.cast && !mat.transparent;
      m.receiveShadow = this.receive;
      m.name = `${name}:${mat.name || 'mat'}`;
      group.add(m);
    }
    this.map.clear();
    return group;
  }
}

/**
 * Divide un muro (segmento a→b, espesor t, altura h) en piezas sólidas,
 * dejando huecos para las aberturas. Devuelve una lista de cajas
 * {x0,y0,z0,x1,y1,z1} en coordenadas del mundo. Sólo muros ortogonales (en x o en z).
 * openings: [{ at, w, h, sill }]
 */
export function wallPieces(wall) {
  const [ax, az] = wall.a, [bx, bz] = wall.b;
  const t = wall.t ?? 0.2, H = wall.h, y0 = wall.y0 ?? 0;
  const alongX = Math.abs(bz - az) < 1e-6;
  const L = alongX ? Math.abs(bx - ax) : Math.abs(bz - az);
  const dir = alongX ? Math.sign(bx - ax) || 1 : Math.sign(bz - az) || 1;
  const ops = [...(wall.openings || [])].sort((p, q) => p.at - q.at);
  const pieces = [];
  const seg = (s0, s1, yy0, yy1) => {
    if (s1 - s0 < 1e-4 || yy1 - yy0 < 1e-4) return;
    if (alongX) {
      const xa = ax + dir * s0, xb = ax + dir * s1;
      pieces.push({ x0: Math.min(xa, xb), x1: Math.max(xa, xb), y0: yy0, y1: yy1, z0: az - t / 2, z1: az + t / 2 });
    } else {
      const za = az + dir * s0, zb = az + dir * s1;
      pieces.push({ x0: ax - t / 2, x1: ax + t / 2, y0: yy0, y1: yy1, z0: Math.min(za, zb), z1: Math.max(za, zb) });
    }
  };
  let cur = 0;
  for (const o of ops) {
    seg(cur, o.at, y0, y0 + H);                              // tramo lleno
    seg(o.at, o.at + o.w, y0, y0 + (o.sill || 0));            // antepecho
    seg(o.at, o.at + o.w, y0 + (o.sill || 0) + o.h, y0 + H);  // dintel
    cur = o.at + o.w;
  }
  seg(cur, L, y0, y0 + H);
  return pieces;
}

/** Posición (centro) y orientación de una abertura de un muro, para colocar puertas/vidrios. */
export function openingFrame(wall, o) {
  const [ax, az] = wall.a, [bx, bz] = wall.b;
  const alongX = Math.abs(bz - az) < 1e-6;
  const dir = alongX ? Math.sign(bx - ax) || 1 : Math.sign(bz - az) || 1;
  const mid = o.at + o.w / 2;
  const y = (wall.y0 ?? 0) + (o.sill || 0);
  if (alongX) return { x: ax + dir * mid, z: az, y, rotY: 0, w: o.w, h: o.h, alongX };
  return { x: ax, z: az + dir * mid, y, rotY: Math.PI / 2, w: o.w, h: o.h, alongX };
}

/** Rectángulo de piso (losa fina) con UV en metros. */
export function floorRect(x0, z0, x1, z1, y = 0, thick = 0.02) {
  return boxMinMax(x0, y - thick, z0, x1, y, z1);
}

/** Prisma a dos aguas (frontón / techo) — devuelve geometría con UV en metros.
 * Perfil en el plano XY (x de x0 a x1, alero yE, cumbrera yR en xr), extruido en z de z0 a z1. */
export function gableGeo(x0, x1, xr, yBase, yE, yR, z0, z1) {
  const s = new THREE.Shape();
  s.moveTo(x0, yBase); s.lineTo(x1, yBase); s.lineTo(x1, yE); s.lineTo(xr, yR); s.lineTo(x0, yE); s.lineTo(x0, yBase);
  const g = new THREE.ExtrudeGeometry(s, { depth: z1 - z0, bevelEnabled: false });
  g.translate(0, 0, z0);
  return worldUV(g.index ? g.toNonIndexed() : g);
}

/** Cilindro entre dos puntos (para caños, cables, perfiles). */
export function tubeBetween(p0, p1, r, mat, radial = 8) {
  const a = new THREE.Vector3(...p0), b = new THREE.Vector3(...p1);
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, radial, 1, false);
  g.translate(0, len / 2, 0);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  m.castShadow = true;
  return m;
}

/** Generador pseudoaleatorio determinístico (para que el render y el video sean idénticos en cada carga). */
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
