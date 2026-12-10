// =====================================================================
// building.js — arquitectura del lote: partes compartidas, estado actual
// (relevamiento) y propuesta (distribuidora + kiosco + cocina + hielo)
// =====================================================================
import * as THREE from 'three';
import { Batcher, boxMinMax, wallPieces, openingFrame, worldUV, mesh, gableGeo, tubeBetween, planeGeo, rng } from './geom.js';
import { LOT, H, EXISTING, PROPOSAL } from './layout.js';
import * as LQ from './liquor.js';

export const FACE = { S: 0, N: Math.PI, E: Math.PI / 2, O: -Math.PI / 2 };
const FLOOR_IN = 0.06;   // piso interior del edificio
const FLOOR_OUT = 0.03;  // piso del patio delantero

const byId = (arr) => Object.fromEntries(arr.map((w) => [w.id, w]));
const EW = byId(EXISTING.walls);
const PW = byId(PROPOSAL.walls);

// ---------------------------------------------------------------- utilidades
export function makeCtx(M, PS, PO, engine) {
  return {
    M, PS, PO, engine,
    cut: [],          // objetos que se ocultan en "sin techo"
    transparent: [],  // vidrios: no generan oclusión ambiental
    colliders: { shared: [], existing: [], proposal: [], stage2: [] },
    animators: [],    // (t, dt) => void
    signs: [],        // carteles con setText (nombre del negocio)
    doors: [],        // hojas que se abren solas cuando la cámara se acerca
    stage2Hide: [],   // piezas que se ocultan cuando se ve la etapa 2
    errors: [],
  };
}

/** Registra una hoja de puerta para que se abra al acercarse la cámara.
 *  pivot gira en Y; sign = sentido de apertura; (x, y, z) = centro del vano en el mundo. */
function registerDoor(ctx, pivot, sign, x, y, z, w, maxOpen = 1.42) {
  if (!ctx.doors) return;
  pivot.userData.noMerge = true;
  ctx.doors.push({ pivot, rest: pivot.rotation.y, open: sign * Math.max(Math.min(2.6, maxOpen), Math.abs(pivot.rotation.y)), x, y, z, w });
}

/** Crea un objeto con una fábrica de los módulos de props; si falla, sigue sin romper la escena. */
export function mk(ctx, lib, name, ...args) {
  const f = lib && lib[name];
  if (typeof f !== 'function') { ctx.errors.push(`falta ${name}`); console.warn('Falta la fábrica', name); return new THREE.Group(); }
  try {
    const o = f(...args);
    return o || new THREE.Group();
  } catch (e) {
    ctx.errors.push(`${name}: ${e.message}`);
    console.error('Error en', name, e);
    return new THREE.Group();
  }
}

function put(parent, obj, x, y, z, rot = 0) {
  obj.position.set(x, y, z);
  obj.rotation.y = rot;
  parent.add(obj);
  return obj;
}

const matCache = new Map();
function flat(hex, { rough = 0.7, metal = 0, emissive = null, ei = 1 } = {}) {
  const key = `${hex}|${rough}|${metal}|${emissive}|${ei}`;
  if (!matCache.has(key)) {
    const m = new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal });
    if (emissive) { m.emissive = new THREE.Color(emissive); m.emissiveIntensity = ei; }
    matCache.set(key, m);
  }
  return matCache.get(key);
}

/** Textura de texto para carteles viejos y señalética simple. */
export function textTexture(draw, w = 1024, h = 256) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Caja alineada entre dos puntos (para vigas, cabios, tensores) — geometría lista para el Batcher. */
function beamGeo(p0, p1, w, h, up = new THREE.Vector3(0, 1, 0)) {
  const a = new THREE.Vector3(...p0), b = new THREE.Vector3(...p1);
  const len = a.distanceTo(b);
  const g = new THREE.BoxGeometry(len, h, w);
  const dir = b.clone().sub(a).normalize();
  const side = new THREE.Vector3().crossVectors(dir, up);
  if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
  side.normalize();
  const nup = new THREE.Vector3().crossVectors(side, dir).normalize();
  const m = new THREE.Matrix4().makeBasis(dir, nup, side);
  m.setPosition(a.clone().add(b).multiplyScalar(0.5));
  g.applyMatrix4(m);
  return worldUV(g);
}

/** Muro: piezas sólidas con huecos. */
function buildWall(B, wall, mat, colliderList) {
  for (const p of wallPieces(wall)) {
    B.box(mat, p.x0, p.y0, p.z0, p.x1, p.y1, p.z1);
    if (colliderList && p.y0 < 1.0) colliderList.push({ x0: p.x0, z0: p.z0, x1: p.x1, z1: p.z1 });
  }
}

/** Revestimiento fino sobre una cara del muro (side = +1 / -1 según la normal x o z). */
function skin(B, mat, wall, side, { y0 = 0, y1 = 99, from = -1e9, to = 1e9, thick = 0.012, gap = 0.002 } = {}) {
  const [ax, az] = wall.a, [bx, bz] = wall.b;
  const alongX = Math.abs(bz - az) < 1e-6;
  const t = wall.t ?? 0.2;
  for (const p of wallPieces(wall)) {
    const yy0 = Math.max(p.y0, y0), yy1 = Math.min(p.y1, y1);
    if (yy1 - yy0 < 1e-3) continue;
    if (alongX) {
      const x0 = Math.max(p.x0, from), x1 = Math.min(p.x1, to);
      if (x1 - x0 < 1e-3) continue;
      const f = az + side * t / 2, zA = f + side * gap, zB = f + side * (gap + thick);
      B.box(mat, x0, yy0, Math.min(zA, zB), x1, yy1, Math.max(zA, zB));
    } else {
      const z0 = Math.max(p.z0, from), z1 = Math.min(p.z1, to);
      if (z1 - z0 < 1e-3) continue;
      const f = ax + side * t / 2, xA = f + side * gap, xB = f + side * (gap + thick);
      B.box(mat, Math.min(xA, xB), yy0, z0, Math.max(xA, xB), yy1, z1);
    }
  }
}

/** Zócalo (guardasilla) a lo largo de una cara de muro. */
function baseboard(B, mat, wall, side, h = 0.08) { skin(B, mat, wall, side, { y0: FLOOR_IN, y1: FLOOR_IN + h, thick: 0.015, gap: 0.004 }); }

/** Hoja de puerta (abierta un ángulo) en una abertura. */
function doorLeaf(ctx, parent, wall, o, mat, { open = 0.6, hingeEnd = 0, inward = 1, thick = 0.04, glass = false, maxOpen = 1.42 } = {}) {
  const f = openingFrame(wall, o);
  const g = new THREE.Group();
  const leafW = o.w - 0.04, leafH = o.h - 0.02;
  const leaf = mesh(boxMinMax(0, 0, -thick / 2, leafW, leafH, thick / 2), mat);
  g.add(leaf);
  if (glass) {
    const pane = mesh(boxMinMax(0.12, 0.9, -0.005, leafW - 0.12, leafH - 0.15, 0.005), ctx.M.glass, { cast: false });
    g.add(pane); ctx.transparent.push(pane);
  }
  // bisagra en un extremo de la abertura
  const half = o.w / 2;
  const hx = hingeEnd === 0 ? -half + 0.02 : half - 0.02;
  const pivot = new THREE.Group();
  pivot.add(g);
  if (hingeEnd === 1) { g.scale.x = -1; }
  pivot.position.set(hx, 0, 0);
  const sign = (hingeEnd === 0 ? -1 : 1) * inward;
  pivot.rotation.y = sign * open * (Math.PI / 2);
  const holder = new THREE.Group();
  holder.position.set(f.x, f.y + 0.01, f.z);
  holder.rotation.y = f.rotY;
  holder.userData.noMerge = true;
  holder.add(pivot);
  parent.add(holder);
  registerDoor(ctx, pivot, sign, f.x, f.y, f.z, o.w, maxOpen);
  return holder;
}

/** Marco + paños de vidrio para una vidriera. Devuelve el grupo. */
function storefront(ctx, parent, wall, o, frameMat, { mullion = 1.25, doors = [], depth = 0.06, transomH = 0 } = {}) {
  const f = openingFrame(wall, o);
  const g = new THREE.Group();
  g.position.set(f.x, f.y, f.z); g.rotation.y = f.rotY;
  const B = new Batcher();
  const w = o.w, h = o.h, fw = 0.05;
  // marco perimetral
  B.box(frameMat, -w / 2, 0, -depth / 2, w / 2, fw, depth / 2);
  B.box(frameMat, -w / 2, h - fw, -depth / 2, w / 2, h, depth / 2);
  B.box(frameMat, -w / 2, 0, -depth / 2, -w / 2 + fw, h, depth / 2);
  B.box(frameMat, w / 2 - fw, 0, -depth / 2, w / 2, h, depth / 2);
  if (transomH > 0) B.box(frameMat, -w / 2, h - transomH - fw / 2, -depth / 2, w / 2, h - transomH + fw / 2, depth / 2);
  // parantes
  const n = Math.max(1, Math.round(w / mullion));
  const step = w / n;
  const isDoor = (x) => doors.some((d) => x > d.x0 - 0.01 && x < d.x1 + 0.01);
  for (let i = 1; i < n; i++) {
    const x = -w / 2 + i * step;
    if (isDoor(x)) continue;
    B.box(frameMat, x - fw / 2, 0, -depth / 2, x + fw / 2, h, depth / 2);
  }
  for (const d of doors) {
    B.box(frameMat, d.x0 - fw / 2, 0, -depth / 2, d.x0 + fw / 2, h, depth / 2);
    B.box(frameMat, d.x1 - fw / 2, 0, -depth / 2, d.x1 + fw / 2, h, depth / 2);
  }
  g.add(B.build('vidriera'));
  // paños fijos (todo el vano salvo puertas)
  const glassSegs = [];
  let cur = -w / 2 + fw;
  const ds = [...doors].sort((a, b) => a.x0 - b.x0);
  for (const d of ds) { glassSegs.push([cur, d.x0 - fw / 2]); cur = d.x1 + fw / 2; }
  glassSegs.push([cur, w / 2 - fw]);
  for (const [a, b] of glassSegs) {
    if (b - a < 0.05) continue;
    const pane = mesh(boxMinMax(a, fw, -0.006, b, h - fw, 0.006), ctx.M.glass, { cast: false, receive: false });
    g.add(pane); ctx.transparent.push(pane);
  }
  // puertas de vidrio (abiertas o cerradas)
  for (const d of ds) {
    const leaves = d.double ? 2 : 1;
    const lw = (d.x1 - d.x0) / leaves;
    for (let k = 0; k < leaves; k++) {
      const piv = new THREE.Group();
      const hingeLeft = k === 0;
      piv.position.set(hingeLeft ? d.x0 : d.x1, 0, 0);
      const leaf = new THREE.Group();
      const LB = new Batcher();
      const lx0 = hingeLeft ? 0 : -lw, lx1 = hingeLeft ? lw : 0;
      LB.box(frameMat, lx0, 0.01, -0.025, lx1, 0.1, 0.025);
      LB.box(frameMat, lx0, h - fw - 0.08, -0.025, lx1, h - fw, 0.025);
      LB.box(frameMat, lx0, 0.01, -0.025, lx0 + 0.05, h - fw, 0.025);
      LB.box(frameMat, lx1 - 0.05, 0.01, -0.025, lx1, h - fw, 0.025);
      // manija vertical
      const hx = hingeLeft ? lx1 - 0.12 : lx0 + 0.12;
      LB.box(ctx.M.steelBlack || frameMat, hx - 0.015, 0.85, 0.03, hx + 0.015, 1.45, 0.05);
      leaf.add(LB.build('hoja'));
      const pane = mesh(boxMinMax(lx0 + 0.05, 0.1, -0.006, lx1 - 0.05, h - fw - 0.08, 0.006), ctx.M.glass, { cast: false, receive: false });
      leaf.add(pane); ctx.transparent.push(pane);
      piv.add(leaf);
      const ang = (d.open ?? 0) * Math.PI / 2;
      const sgn = (hingeLeft ? -1 : 1) * (d.inward ?? 1);
      piv.rotation.y = sgn * ang;
      g.add(piv);
      // centro del vano de la puerta en coordenadas del mundo (la vidriera está en f, girada f.rotY)
      const cx = (d.x0 + d.x1) / 2, cs = Math.cos(f.rotY), sn = Math.sin(f.rotY);
      registerDoor(ctx, piv, sgn, f.x + cx * cs, f.y, f.z - cx * sn, d.x1 - d.x0, d.maxOpen);
    }
  }
  parent.add(g);
  return g;
}

/** Cortina metálica (cerrada) en una abertura. */
function shutter(ctx, parent, wall, o, mat, { boxMat, offset = -0.12, pedestrianDoor = false } = {}) {
  const f = openingFrame(wall, o);
  const g = new THREE.Group();
  g.position.set(f.x, f.y, f.z); g.rotation.y = f.rotY;
  const B = new Batcher();
  B.box(mat, -o.w / 2, 0, offset - 0.015, o.w / 2, o.h, offset + 0.015);
  // guías laterales y cajón
  B.box(boxMat || mat, -o.w / 2 - 0.06, 0, offset - 0.04, -o.w / 2, o.h + 0.3, offset + 0.04);
  B.box(boxMat || mat, o.w / 2, 0, offset - 0.04, o.w / 2 + 0.06, o.h + 0.3, offset + 0.04);
  B.box(boxMat || mat, -o.w / 2 - 0.06, o.h, offset - 0.26, o.w / 2 + 0.06, o.h + 0.32, offset + 0.04);
  if (pedestrianDoor) {
    // marco de la puertita
    B.box(boxMat || mat, -0.45, 0, offset - 0.03, -0.41, 1.9, offset + 0.03);
    B.box(boxMat || mat, 0.41, 0, offset - 0.03, 0.45, 1.9, offset + 0.03);
    B.box(boxMat || mat, -0.45, 1.86, offset - 0.03, 0.45, 1.9, offset + 0.03);
  }
  g.add(B.build('cortina'));
  parent.add(g);
  return g;
}

function floorBox(B, mat, x0, z0, x1, z1, y = FLOOR_IN, thick = 0.06) { B.box(mat, x0, y - thick, z0, x1, y, z1); }

// =====================================================================
// COMPARTIDO (no cambia entre hoy y la propuesta)
// =====================================================================
/** Piso rectangular con un hueco rectangular (p. ej. la boca de la bajada al sótano). */
function floorWithHole(B, mat, r, hole, y = FLOOR_IN, thick = 0.06) {
  const hx0 = Math.max(r.x0, hole.x0), hx1 = Math.min(r.x1, hole.x1), hz0 = Math.max(r.z0, hole.z0), hz1 = Math.min(r.z1, hole.z1);
  if (hx1 <= hx0 || hz1 <= hz0) { floorBox(B, mat, r.x0, r.z0, r.x1, r.z1, y, thick); return; }
  if (hz0 > r.z0) floorBox(B, mat, r.x0, r.z0, r.x1, hz0, y, thick);
  if (hz1 < r.z1) floorBox(B, mat, r.x0, hz1, r.x1, r.z1, y, thick);
  if (hx0 > r.x0) floorBox(B, mat, r.x0, hz0, hx0, hz1, y, thick);
  if (hx1 < r.x1) floorBox(B, mat, hx1, hz0, r.x1, hz1, y, thick);
}

export function buildShared(ctx) {
  const { M, PO } = ctx;
  const g = new THREE.Group(); g.name = 'compartido';
  const B = new Batcher();
  const C = ctx.colliders.shared;
  ctx.stage2Hide = ctx.stage2Hide || [];
  const wash = M.brickWhitewashed;

  // --- medianeras (hasta el jardín) y cercos del fondo
  buildWall(B, EW.medO, M.plasterDirty, C);
  buildWall(B, EW.medE, M.plasterDirty, C);
  // jardín: este = muro alto encalado y después ladrillo + bloque; oeste = ladrillo + bloque; fondo = bloque (1141-1152)
  B.box(M.concreteWall, 5.55, 0, 31.5, 5.75, 3.3, 38); C.push({ x0: 5.55, z0: 31.5, x1: 5.75, z1: 38 });
  B.box(M.brickRed, 5.55, 0, 38, 5.75, 1.35, 48); B.box(M.blockWall, 5.55, 1.35, 38, 5.75, 2.6, 48); C.push({ x0: 5.55, z0: 38, x1: 5.75, z1: 48 });
  B.box(M.brickRed, -5.75, 0, 31.5, -5.55, 1.2, 48); B.box(M.blockWall, -5.75, 1.2, 31.5, -5.55, 2.5, 48); C.push({ x0: -5.75, z0: 31.5, x1: -5.55, z1: 48 });
  B.box(M.blockWall, -5.75, 0, 47.8, 5.75, 2.6, 48.0); C.push({ x0: -5.75, z0: 47.8, x1: 5.75, z1: 48 });
  // coronamientos (rosado gastado del lado este, como en las fotos del patio)
  B.box(M.concreteSmooth, -5.78, 3.6, 0, -5.52, 3.66, 31.5);
  B.box(flat(0xc79a8c, { rough: 0.9 }), 5.52, 3.5, 0, 5.78, 3.58, 31.5);

  // --- casita separada: muros este y sur (iguales hoy y en la propuesta), techo a un agua
  buildWall(B, EW.casitaE, wash, C);
  buildWall(B, EW.casitaS, wash, C);
  // remate inclinado de los muros norte y sur (techo alto contra la medianera oeste)
  for (const z of [25.65, 29.55]) B.add(gableGeo(-5.55, 4.15 + 0.125, -5.55, H.casitaLow - 0.001, H.casitaLow, H.casitaHigh, z - 0.125, z + 0.125), wash);
  // pasillo al jardín y piso del quincho/pasaje (compartidos)
  floorBox(B, M.concreteFloor, 4.3, 25.52, 5.55, 31.5, 0.04);
  // casilla de la BAJADA AL SÓTANO (fotos 1153-1154) + escalera + sótano
  for (const id of ['sotanoS', 'sotanoO', 'sotanoE']) buildWall(B, EW[id], M.plasterDirty, C);
  B.box(M.concreteSmooth, -4.36, H.sotanoBox, 22.4, -1.64, H.sotanoBox + 0.1, 23.6);
  {
    const zs0 = 22.58, zs1 = 23.4, step = 0.196, run = 0.24, n = 13, xTop = -1.85;
    B.box(M.concreteSmooth, xTop, -0.2, zs0, -1.7, 0.03, zs1);               // umbral
    for (let i = 0; i < n; i++) {
      const xa = xTop - (i + 1) * run, xb = xTop - i * run, top = -(i + 1) * step;
      B.box(M.concreteSmooth, xa, -H.sotanoDepth, zs0, xb, top, zs1);
    }
    // muros del hueco de escalera bajo tierra
    // el tramo bajo de la escalera queda abierto al sótano, con baranda de hierro
    B.box(M.plasterDirty, -2.65, -H.sotanoDepth, zs0 - 0.1, -1.7, -0.02, zs0);
    const xBot = xTop - n * run, yStep = (x) => -(Math.floor((xTop - x) / run) + 1) * step;
    B.add(beamGeo([-2.65, yStep(-2.66) + 0.9, zs0 + 0.04], [xBot + 0.03, -H.sotanoDepth + 0.9, zs0 + 0.04], 0.04, 0.04), M.steelBlack);
    for (const x of [-2.66, -3.8, xBot + 0.03]) B.box(M.steelBlack, x - 0.02, yStep(x), zs0 + 0.02, x + 0.02, yStep(x) + 0.9, zs0 + 0.06);
    B.box(M.plasterDirty, -5.05, -H.sotanoDepth, zs1, -1.7, -0.02, zs1 + 0.1);
    // sótano (sin fotos): un ambiente simple bajo el cuarto de piso rojo
    const s = EXISTING.below.find((b) => b.id === 'sotano');
    const y0 = -H.sotanoDepth, y1 = -0.26;
    B.box(M.concreteFloor, s.x0, y0 - 0.1, s.z0, s.x1, y0, s.z1);
    B.box(M.plasterDirty, s.x0 - 0.15, y0, s.z0 - 0.15, s.x1 + 0.15, y1, s.z0);
    B.box(M.plasterDirty, s.x0 - 0.15, y0, s.z0, s.x0, y1, s.z1 + 0.15);
    B.box(M.plasterDirty, s.x1, y0, s.z0, s.x1 + 0.15, y1, zs0 - 0.1);
    B.box(M.plasterDirty, s.x0, y0, s.z1, s.x1 + 0.15, y1, s.z1 + 0.15);
    B.box(M.concreteSmooth, s.x0, y1, s.z0, s.x1, y1 + 0.12, zs0 - 0.1);      // losa (deja libre el hueco)
    B.box(M.concreteSmooth, s.x0, y1, zs1 + 0.1, s.x1, y1 + 0.12, s.z1);
    const bulb = mesh(new THREE.SphereGeometry(0.05, 10, 8), flat(0x000000, { emissive: 0xffc27a, ei: 4 }), { cast: false });
    bulb.position.set(-3.6, y1 - 0.12, 21.2); g.add(bulb);
  }
  g.add(B.build('compartido'));

  // --- pasto del fondo (en la Etapa 2 se reemplaza por uno con el hueco de la pileta)
  const L = new Batcher();
  floorBox(L, M.grass, -5.55, 31.5, 5.55, 47.8, 0.02, 0.04);
  const lawn = L.build('pasto');
  g.add(lawn);
  ctx.stage2Hide.push(lawn);

  // --- techos (se ocultan en "sin techo")
  const R = new Batcher();
  const slope = (sideSign, zA, zB) => {
    const x0 = 0, x1 = sideSign * 5.85, y0 = H.facadeRidge - 0.02, y1 = H.facadeTop - 0.05;
    const geo = new THREE.BufferGeometry();
    const v = [x0, y0, zA, x1, y1, zA, x1, y1, zB, x0, y0, zA, x1, y1, zB, x0, y0, zB];
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.computeVertexNormals();
    if (geo.attributes.normal.getY(0) < 0) {
      const p = geo.attributes.position; for (let i = 0; i < p.count; i += 3) { const t = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)]; p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)); p.setXYZ(i + 2, ...t); }
      geo.computeVertexNormals();
    }
    const uv = []; const len = Math.hypot(x1 - x0, y1 - y0);
    const P = geo.attributes.position;
    for (let i = 0; i < P.count; i++) { const dx = Math.abs(P.getX(i) - x0); uv.push(P.getZ(i), (dx / Math.abs(x1 - x0)) * len); }
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return geo;
  };
  // techo a dos aguas del salón y pasillo: tramo delantero (queda siempre)...
  R.add(slope(-1, 5.5, 9.0), M.roofSheetGrey);
  R.add(slope(1, 5.5, 9.0), M.roofSheetGrey);
  // losa del sector de atrás con parapeto
  R.box(M.concreteSmooth, -5.75, H.back + 0.05, 16.3, 5.75, H.back + 0.22, 22.65);
  R.box(M.plasterDirty, -5.75, H.back + 0.22, 22.45, 5.75, H.back + 0.55, 22.65);
  // casita: chapa a un agua (alta al oeste), con alero sobre el pasillo
  R.add(beamGeo([-5.6, H.casitaHigh + 0.06, 27.6], [4.55, H.casitaLow - 0.02, 27.6], 4.45, 0.03), M.roofSheetGrey);
  // quincho: chapa verde oscura sobre postes, también tapa el final del pasillo
  R.add(beamGeo([-5.6, 2.55, 30.6], [5.6, 2.55, 30.6], 0.05, 0.05), M.steelRusty);
  R.add(beamGeo([0, 2.6, 29.6], [0, 2.3, 31.65], 11.2, 0.025), flat(0x2f4a3a, { rough: 0.55, metal: 0.4 }));
  const roofs = R.build('techos');
  roofs.userData.cut = true; ctx.cut.push(roofs);
  g.add(roofs);
  // ...y tramo de atrás (en la Etapa 2 ahí va el departamento de arriba del negocio)
  const R2 = new Batcher();
  R2.add(slope(-1, 9.0, 16.3), M.roofSheetGrey);
  R2.add(slope(1, 9.0, 16.3), M.roofSheetGrey);
  R2.add(beamGeo([0, H.facadeRidge - 0.08, 16.3], [-5.85, H.facadeTop - 0.11, 16.3], 0.06, 0.12), M.steelGrey);
  R2.add(beamGeo([0, H.facadeRidge - 0.08, 16.3], [5.85, H.facadeTop - 0.11, 16.3], 0.06, 0.12), M.steelGrey);
  R2.box(M.plasterDirty, -5.75, H.showroom, 16.2, 5.75, H.facadeTop, 16.35);
  R2.add(gableGeo(-5.75, 5.75, 0, H.facadeTop - 0.001, H.facadeTop, H.facadeRidge - 0.02, 16.2, 16.35), M.plasterDirty);
  const roofBack = R2.build('techo-salon-atras');
  roofBack.userData.cut = true; ctx.cut.push(roofBack);
  g.add(roofBack);
  ctx.stage2Hide.push(roofBack);

  // --- quincho: postes, horno, marco blanco de caños y enredadera (1145-1146)
  const Q = new Batcher();
  for (const x of [-5.35, -2.0, 1.6, 4.0]) Q.add(beamGeo([x, 0.05, 31.42], [x, 2.36, 31.42], 0.08, 0.08), M.steelRusty);
  const tubeW = flat(0xf0efe8, { rough: 0.4, metal: 0.3 });
  for (const x of [-3.6, -1.2]) Q.add(beamGeo([x, 2.3, 29.9], [x, 3.25, 29.9], 0.045, 0.045), tubeW);
  Q.add(beamGeo([-3.6, 3.25, 29.9], [-1.2, 3.25, 29.9], 0.045, 0.045), tubeW);
  Q.add(beamGeo([-3.6, 2.85, 29.9], [-1.2, 2.85, 29.9], 0.035, 0.035), tubeW);
  g.add(Q.build('quincho'));
  {
    // cartel viejo apoyado (comercio anterior)
    const tx = textTexture((c, w, h) => { c.fillStyle = '#e9dcc0'; c.fillRect(0, 0, w, h); c.fillStyle = '#b3261e'; c.font = '900 130px Georgia, serif'; c.fillText('Aceros', 40, 150); c.fillStyle = 'rgba(70,50,30,.35)'; for (let i = 0; i < 50; i++) c.fillRect(Math.random() * w, Math.random() * h, 4, 30 + Math.random() * 60); }, 1024, 256);
    const sb = mesh(new THREE.PlaneGeometry(1.7, 0.45), new THREE.MeshStandardMaterial({ map: tx, roughness: 0.8, side: THREE.DoubleSide }));
    sb.position.set(-3.0, 0.62, 29.82); sb.rotation.x = -0.18; g.add(sb);
  }
  const hz = EXISTING.features.find((f) => f.id === 'horno');
  put(g, mk(ctx, PO, 'makeHorno', M), hz.x, 0.05, hz.z, FACE.S);
  put(g, mk(ctx, PO, 'makeVines', M, { w: 5.5, h: 1.3, density: 1.3, seed: 22 }), -2.2, 1.35, 31.47, FACE.S);
  put(g, mk(ctx, PO, 'makeVines', M, { w: 6.0, h: 0.9, density: 1.0, seed: 25 }), -1.5, 1.85, 25.5, FACE.N);
  put(g, mk(ctx, PO, 'makeVines', M, { w: 4.5, h: 2.6, density: 0.7, seed: 23 }), 5.5, 0.1, 35.5, FACE.O);
  // pasillo: puerta de hierro abierta hacia el jardín (1140-1141)
  {
    const wF = EW.pasajeFin, o = wF.openings[0];
    buildWall(B, wF, M.plasterDirty);
    const D = new Batcher();
    D.box(M.steelRusty, 4.33, 0, 31.38, 4.4, 2.08, 31.52); D.box(M.steelRusty, 5.4, 0, 31.38, 5.47, 2.08, 31.52); D.box(M.steelRusty, 4.33, 2.04, 31.38, 5.47, 2.1, 31.52);
    g.add(D.build('marco-portón'));
    doorLeaf(ctx, g, wF, o, M.steelRusty, { open: 0.95, hingeEnd: 1, inward: 1, thick: 0.03 });
    g.add(B.build('pasaje'));
  }

  // --- nogal (en la Etapa 2 se poda del lado del dúplex)
  const nz = EXISTING.features.find((f) => f.id === 'nogal');
  ctx.treeMain = put(g, mk(ctx, PO, 'makeTree', M, { type: 'walnut', h: nz.h, crown: 4.6, seed: 21 }), nz.x, 0.02, nz.z);
  ctx.stage2Hide.push(ctx.treeMain);
  return g;
}

// =====================================================================
// ESTADO ACTUAL
// =====================================================================
export function buildExisting(ctx) {
  const { M, PO, engine } = ctx;
  const g = new THREE.Group(); g.name = 'hoy';
  const B = new Batcher();
  const C = ctx.colliders.existing;
  const white = M.paintWhite;
  const wash = M.brickWhitewashed;
  const blueGrey = flat(0x93a6b6, { rough: 0.55, metal: 0.35 });
  const zone = (id) => EXISTING.zones.find((z) => z.id === id);

  // ---------- pisos
  floorBox(B, M.sidewalkTiles, -5.55, 0.0, 5.55, 5.5, FLOOR_OUT, 0.05);
  for (const z of EXISTING.zones) {
    if (['patioDel', 'patio', 'bajadaSotano', 'casita', 'pasaje', 'quincho', 'fondo', 'vestibulo'].includes(z.id)) continue;
    floorBox(B, M[z.floor] || M.tileBeige, z.x0, z.z0, z.x1, z.z1);
  }
  const vz = zone('vestibulo');
  floorBox(B, M.tileRed, vz.x0, vz.z0, vz.x1, vz.z1, FLOOR_IN + 0.004);
  // patio de cemento (con el hueco de la bajada al sótano)
  const pz = zone('patio'), bs = zone('bajadaSotano');
  floorWithHole(B, M.concreteFloor, pz, bs, 0.04);
  floorBox(B, M.concreteFloor, -5.55, 25.65, 4.15, 29.55, 0.05);   // casita (sin fotos del interior)
  floorBox(B, M.concreteFloor, -5.55, 29.7, 4.15, 31.5, 0.04);     // quincho
  B.box(M.concreteSmooth, -5.55, 0, 5.5, 5.55, FLOOR_IN, 5.72);

  // ---------- muros del estado actual
  buildWall(B, EW.fachada, M.paintGreyFacade, C);
  for (const id of ['salonPasillo', 'fondoSalon', 'tabCalcO', 'tabBanioS', 'tabBanioO', 'tabMedio', 'tabAlfRojo', 'tabVestN', 'tabVestE']) buildWall(B, EW[id], white, C);
  buildWall(B, EW.traseraEdif, M.plasterDirty, C);
  buildWall(B, EW.fondoPasillo, M.plasterDirty, C);
  buildWall(B, EW.casitaN, wash, C);
  // revestimientos interiores
  skin(B, white, EW.fachada, +1, { y1: H.showroom });
  skin(B, white, EW.medO, +1, { from: 5.7, to: 22.3, y1: H.showroom });
  skin(B, white, EW.medE, -1, { from: 5.7, to: 22.3, y1: H.corridor });
  skin(B, white, EW.traseraEdif, -1, { from: -0.5, to: 2.5, y1: H.back });
  skin(B, white, EW.fondoPasillo, -1, { y1: H.corridor });
  skin(B, flat(0xd8c3bd, { rough: 0.9 }), EW.traseraEdif, -1, { from: -5.5, to: -1.75, y1: H.back });   // cuarto rojo
  skin(B, flat(0xd6c2c0, { rough: 0.9 }), EW.tabAlfRojo, +1, { y1: H.back });                            // alfombra: rosado
  const zocalo = flat(0x4a3022, { rough: 0.5 });
  baseboard(B, zocalo, EW.medO, +1); baseboard(B, zocalo, EW.salonPasillo, -1); baseboard(B, zocalo, EW.salonPasillo, +1);
  baseboard(B, zocalo, EW.fondoSalon, -1); baseboard(B, zocalo, EW.fachada, +1); baseboard(B, zocalo, EW.medE, -1);
  // azulejo marrón del baño (hasta 1,8 m) — fotos 1107-1109
  const bz = zone('banio');
  skin(B, M.tileBrownBath, EW.tabCalcO, -1, { from: bz.z0, to: bz.z1, y1: 1.8 });
  skin(B, M.tileBrownBath, EW.tabBanioO, +1, { from: bz.z0, to: bz.z1, y1: 1.8 });
  skin(B, M.tileBrownBath, EW.fondoSalon, +1, { from: bz.x0, to: bz.x1, y1: 1.8 });
  skin(B, M.tileBrownBath, EW.tabBanioS, -1, { from: bz.x0, to: bz.x1, y1: 1.8 });
  skin(B, flat(0xc9c0d6, { rough: 0.9 }), EW.tabBanioS, -1, { from: bz.x0, to: bz.x1, y0: 1.8, y1: H.back });
  // perímetro de baldosa terracota alrededor del calcáreo
  {
    const cz = zone('cuartoCalc'), y = FLOOR_IN + 0.003, tc = flat(0xa8693e, { rough: 0.7 });
    B.box(tc, cz.x0, y - 0.004, cz.z0, cz.x1, y, cz.z0 + 0.3); B.box(tc, cz.x0, y - 0.004, cz.z1 - 0.3, cz.x1, y, cz.z1);
    B.box(tc, cz.x0, y - 0.004, cz.z0, cz.x0 + 0.3, y, cz.z1); B.box(tc, cz.x1 - 0.3, y - 0.004, cz.z0, cz.x1, y, cz.z1);
  }

  // frontón gris arriba de la vidriera
  B.add(gableGeo(-5.75, 5.75, 0, H.facadeTop - 0.001, H.facadeTop, H.facadeRidge, 5.5, 5.7), M.paintGreyFacade);
  B.box(M.rollerShutter, -5.2, 2.9, 5.38, 0.9, 3.2, 5.5);

  // ---------- cielorrasos
  const Cc = new Batcher();
  Cc.box(white, -5.55, H.showroom, 5.7, 2.45, H.showroom + 0.05, 16.0);
  Cc.box(white, -5.55, H.showroom - 0.35, 9.08, 2.45, H.showroom, 9.32);
  Cc.box(white, -5.55, H.showroom - 0.35, 12.5, 2.45, H.showroom, 12.74);
  Cc.box(white, -1.7, H.showroom - 0.3, 5.7, -1.46, H.showroom, 16.0);
  Cc.box(white, 2.65, H.corridor, 5.7, 5.55, H.corridor + 0.05, 22.2);
  Cc.box(white, -5.55, H.back, 16.2, 2.45, H.back + 0.05, 22.25);
  Cc.box(white, -5.55, H.casitaLow - 0.05, 25.77, 4.05, H.casitaLow, 29.43);
  const ceil = Cc.build('cielorrasos-hoy');
  ceil.userData.cut = true; ctx.cut.push(ceil);
  g.add(ceil);

  // ---------- vidriera vieja, cortinas y puertas del frente
  const fach = EW.fachada;
  const [oGlass, oShut, oPas] = fach.openings;
  storefront(ctx, g, fach, oGlass, M.aluminumGrey, { mullion: 1.55, doors: [
    { x0: -1.95, x1: -1.05, open: 0.75, inward: 1 },
    { x0: 1.65, x1: 2.55, open: 0.55, inward: 1 },
  ] });
  shutter(ctx, g, fach, oShut, M.rollerShutter, { boxMat: M.steelGrey, offset: -0.12 });
  shutter(ctx, g, fach, oPas, M.rollerShutter, { boxMat: M.steelGrey, offset: -0.12, pedestrianDoor: true });
  B.box(M.rollerShutter, -5.25, 2.95, 5.2, 0.95, 3.25, 5.5);

  // cartel verde-agua (comercio anterior)
  const teal = textTexture((c, w, h) => {
    c.fillStyle = '#2b8a8f'; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(0,0,0,.15)'; for (let i = 0; i < 40; i++) c.fillRect(Math.random() * w, Math.random() * h, 30, 2);
    c.fillStyle = '#f2f2ee'; c.font = '700 150px Inter, Arial'; c.textBaseline = 'middle';
    c.fillText('ALMOHADAS', 60, h / 2 + 6); c.fillText('TOALLAS', w * 0.58, h / 2 + 6);
  }, 2048, 256);
  const tealMesh = mesh(new THREE.PlaneGeometry(6.0, 0.28), new THREE.MeshStandardMaterial({ map: teal, roughness: 0.6 }), { cast: false });
  tealMesh.position.set(-2.15, 3.36, 5.49); tealMesh.rotation.y = Math.PI;
  g.add(tealMesh);
  const colch = textTexture((c, w, h) => {
    c.fillStyle = '#efeee9'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#c62828'; c.font = '900 230px Inter, Arial'; c.textBaseline = 'middle'; c.textAlign = 'center';
    c.fillText('COLCHONES', w / 2, h * 0.38);
    c.font = '700 120px Inter, Arial'; c.fillText('RESPALDOS · CAMAS', w / 2, h * 0.8);
    c.fillStyle = 'rgba(80,60,40,.25)'; for (let i = 0; i < 60; i++) c.fillRect(Math.random() * w, Math.random() * h, 3, 40 + Math.random() * 80);
  }, 2048, 512);
  const colchMesh = mesh(new THREE.PlaneGeometry(2.0, 0.9), new THREE.MeshStandardMaterial({ map: colch, roughness: 0.7 }));
  colchMesh.position.set(5.53, 3.0, 4.3); colchMesh.rotation.y = -Math.PI / 2;
  g.add(colchMesh);

  // ---------- techo viejo del patio delantero: pórticos + policarbonato sucio + cerco
  const S = new Batcher();
  const rust = M.steelRusty, grey = M.steelGrey;
  const eave = H.canopyEave, ridge = H.canopyRidge;
  for (const z of [0.12, 1.9, 3.7, 5.42]) {
    S.add(beamGeo([-5.55, eave, z], [0, ridge, z], 0.06, 0.12), grey);
    S.add(beamGeo([0, ridge, z], [5.55, eave, z], 0.06, 0.12), grey);
  }
  for (const side of [-1, 1]) for (const t of [0.05, 0.3, 0.55, 0.8, 0.98]) {
    const x = side * 5.55 * (1 - t), y = eave + (ridge - eave) * t + 0.08;
    S.add(beamGeo([x, y, 0.05], [x, y, 5.5], 0.05, 0.06), grey);
  }
  for (const x of [-5.45, 0, 5.45]) S.add(beamGeo([x, 0, 0.12], [x, x === 0 ? ridge : eave, 0.12], 0.08, 0.08), rust);
  S.add(beamGeo([-5.6, eave - 0.05, 0.05], [0, ridge - 0.05, 0.05], 0.12, 0.1), grey);
  S.add(beamGeo([0, ridge - 0.05, 0.05], [5.6, eave - 0.05, 0.05], 0.12, 0.1), grey);
  g.add(S.build('portico-viejo'));
  const poly = new Batcher({ cast: true });
  poly.add(beamGeo([-5.62, eave + 0.16, 2.78], [0.02, ridge + 0.16, 2.78], 5.6, 0.012), M.polycarbonateDirty);
  poly.add(beamGeo([-0.02, ridge + 0.16, 2.78], [5.62, eave + 0.16, 2.78], 5.6, 0.012), M.polycarbonateDirty);
  const polyG = poly.build('policarbonato');
  polyG.userData.cut = true; ctx.cut.push(polyG);
  polyG.traverse((o) => { if (o.isMesh) ctx.transparent.push(o); });
  g.add(polyG);
  const F = new Batcher();
  for (const x of [-5.5, -3.2, -0.9, 1.4, 2.6]) F.add(beamGeo([x, 0, 0.05], [x, 2.3, 0.05], 0.05, 0.05), rust);
  F.add(beamGeo([-5.55, 2.28, 0.05], [2.6, 2.28, 0.05], 0.04, 0.04), rust);
  F.box(M.chainLink, -5.5, 0.05, 0.04, 2.6, 2.25, 0.06);
  g.add(F.build('cerco'));
  const gate = new THREE.Group();
  const GB = new Batcher();
  GB.add(beamGeo([0, 0.05, 0], [-2.85, 0.05, 0], 0.05, 0.05), rust);
  GB.add(beamGeo([0, 2.2, 0], [-2.85, 2.2, 0], 0.05, 0.05), rust);
  GB.add(beamGeo([0, 0.05, 0], [0, 2.2, 0], 0.05, 0.05), rust);
  GB.add(beamGeo([-2.85, 0.05, 0], [-2.85, 2.2, 0], 0.05, 0.05), rust);
  GB.box(M.chainLink, -2.83, 0.08, -0.01, -0.02, 2.17, 0.01);
  gate.add(GB.build('porton'));
  gate.position.set(5.48, 0, 0.12); gate.rotation.y = -1.2;
  g.add(gate);
  const sf = EXISTING.features.find((f) => f.id === 'cartelViejo');
  const SF = new Batcher();
  SF.add(beamGeo([sf.x, 0, 0.05], [sf.x, sf.bottom + sf.h + 0.2, 0.05], 0.12, 0.12), rust);
  const zA = 0.05, zB = zA - sf.w;
  for (const y of [sf.bottom, sf.bottom + sf.h]) SF.add(beamGeo([sf.x, y, zA], [sf.x, y, zB], 0.06, 0.06), rust);
  SF.add(beamGeo([sf.x, sf.bottom, zB], [sf.x, sf.bottom + sf.h, zB], 0.06, 0.06), rust);
  SF.add(beamGeo([sf.x, sf.bottom, zA], [sf.x, sf.bottom + sf.h, zB], 0.03, 0.03), rust);
  SF.add(beamGeo([sf.x, sf.bottom + sf.h, zA], [sf.x, sf.bottom, zB], 0.03, 0.03), rust);
  g.add(SF.build('cartel-viejo'));
  const dishMat = flat(0xdedcd5, { rough: 0.5 });
  for (const [x, z, r] of [[4.3, 4.6, 0.4], [4.9, 3.9, 0.9], [4.0, 3.6, -0.3]]) {
    const d = mesh(new THREE.SphereGeometry(0.42, 16, 8, 0, Math.PI * 2, 0, 0.9), dishMat);
    d.position.set(x, 0.3, z); d.rotation.set(1.1, r, 0.3);
    g.add(d);
  }
  put(g, mk(ctx, PO, 'makeMoto', M, { color: '#f4f4f2', box: false, seed: 31 }), -0.6, FLOOR_OUT, 3.9, -Math.PI / 2 + 0.25);

  // ---------- salón vacío: ventiladores, tubos, split y gas al lado de la puerta del fondo
  for (const [x, z] of [[-3.3, 7.4], [-0.3, 10.9], [-3.3, 14.2]]) {
    const fan = mk(ctx, PO, 'makeCeilingFan', M, { drop: 0.35 });
    put(g, fan, x, H.showroom, z);
    fan.userData.spin = 0;
  }
  for (const z of [7.4, 10.9, 14.3]) for (const x of [-4.4, -2.0, 0.9]) put(g, mk(ctx, PO, 'makeFluorescent', M, { length: 1.22, on: true }), x, H.showroom, z, 0);
  const spl = EXISTING.features.find((f) => f.id === 'split');
  put(g, mk(ctx, PO, 'makeSplitAC', M), spl.x, 2.62, 15.99, Math.PI);
  B.box(flat(0x8a8d90, { rough: 0.5, metal: 0.4 }), -5.55, 1.3, 6.6, -5.47, 1.95, 7.1);
  B.box(flat(0xb22222, { rough: 0.5 }), -5.47, 1.75, 6.75, -5.44, 1.85, 6.95);
  const yellow = flat(0xd9a520, { rough: 0.4, metal: 0.3 });
  const gp = EXISTING.features.find((f) => f.id === 'gas');
  g.add(tubeBetween([gp.x, 0.3, 15.93], [gp.x, 3.05, 15.93], 0.018, yellow));
  g.add(tubeBetween([gp.x, 3.05, 15.93], [-0.9, 3.05, 15.93], 0.018, yellow));
  B.box(flat(0xf2f0ea, { rough: 0.5 }), gp.x - 0.18, 1.18, 15.97, gp.x - 0.1, 1.3, 16.0);           // llave de luz
  // puerta del fondo (chapa gris con tablillas esmeriladas), abierta hacia el salón
  doorLeaf(ctx, g, EW.fondoSalon, EW.fondoSalon.openings[0], M.aluminumGrey, { open: 0.45, hingeEnd: 1, inward: -1, glass: true });

  // ---------- local-pasillo: estanterías, mostrador blanco, exhibidor oscuro
  const SH = new Batcher();
  const shelfMat = flat(0xe9e9e4, { rough: 0.6, metal: 0.2 });
  const darkShelf = flat(0x3b3d40, { rough: 0.55, metal: 0.5 });
  const shelves = (x0, x1, z0, z1, mat) => {
    for (let z = z0; z <= z1 + 1e-6; z += 0.9) { SH.box(mat, x0, FLOOR_IN, z - 0.02, x0 + 0.03, 2.4, z + 0.02); SH.box(mat, x1 - 0.03, FLOOR_IN, z - 0.02, x1, 2.4, z + 0.02); }
    for (const y of [0.15, 0.55, 0.95, 1.35, 1.75, 2.15]) SH.box(mat, x0, y, z0, x1, y + 0.025, z1);
    C.push({ x0, z0, x1, z1 });
  };
  shelves(2.67, 3.07, 6.6, 19.5, darkShelf);
  shelves(2.67, 3.07, 20.95, 21.85, shelfMat);
  shelves(5.13, 5.53, 6.6, 12.0, shelfMat);
  shelves(5.13, 5.53, 14.6, 21.85, shelfMat);
  SH.box(flat(0xf0efe9, { rough: 0.5 }), 4.45, FLOOR_IN, 12.4, 5.05, 1.0, 14.2);
  SH.box(flat(0xe3e1da, { rough: 0.4 }), 4.4, 1.0, 12.35, 5.1, 1.04, 14.25);
  C.push({ x0: 4.45, z0: 12.4, x1: 5.05, z1: 14.2 });
  SH.box(flat(0x26282b, { rough: 0.5 }), 4.55, FLOOR_IN, 16.6, 5.08, 1.85, 17.15);
  SH.box(flat(0x9d1b1b, { rough: 0.5 }), 4.53, 0.9, 16.7, 4.55, 1.7, 17.05);
  g.add(SH.build('estanterias'));
  for (const z of [8.0, 11.5, 15.0, 18.5, 21.2]) put(g, mk(ctx, PO, 'makeFluorescent', M, { length: 1.22, on: true }), 4.1, H.corridor, z, Math.PI / 2);
  // fondo del pasillo: puerta de vidrio + cortina blanca por fuera + 2 luces naranjas (1126-1128, 1137, 1158)
  {
    const wP = EW.fondoPasillo, o = wP.openings[0];
    storefront(ctx, g, wP, o, M.aluminumGrey, { mullion: 1.2, transomH: 0.35, doors: [{ x0: -o.w / 2 + 0.05, x1: -0.15, open: 0, inward: 1 }] });
    shutter(ctx, g, wP, o, M.plasticWhite || M.rollerShutter, { boxMat: M.steelGrey, offset: 0.16 });
    const amber = flat(0x000000, { emissive: 0xff8a2a, ei: 6 });
    for (const x of [3.75, 4.25]) { const b = mesh(new THREE.SphereGeometry(0.06, 12, 8), amber, { cast: false }); b.position.set(x, 2.62, 22.12); g.add(b); }
    g.add(tubeBetween([2.72, 0.2, 22.47], [2.72, 3.0, 22.47], 0.016, yellow));           // gas amarillo junto a la cortina (1137)
  }
  // paso del pasillo a la habitación con alfombra (pared gruesa, sin hoja)

  // ---------- cuarto calcáreo y baño viejo (1105-1109)
  doorLeaf(ctx, g, EW.tabCalcO, EW.tabCalcO.openings[0], M.woodDoor, { open: 0.7, hingeEnd: 0, inward: 1 });
  {
    const bath = new Batcher();
    const yel = flat(0xe9d887, { rough: 0.3 }), wc = flat(0xf3f1ea, { rough: 0.25 });
    // bacha amarilla de pie contra la pared sur, cerca de la puerta
    bath.box(yel, -1.68, FLOOR_IN, 18.05, -1.52, 0.78, 18.22); bath.box(yel, -1.88, 0.78, 17.88, -1.32, 0.94, 18.27);
    // bidet al lado
    bath.box(wc, -2.55, FLOOR_IN, 17.75, -2.2, 0.4, 18.25);
    // inodoro con mochila en la pared norte
    bath.box(wc, -2.75, FLOOR_IN, 16.25, -2.4, 0.42, 16.85); bath.box(wc, -2.8, 0.9, 16.22, -2.35, 1.28, 16.42);
    // ducha al fondo (oeste): flor y canilla
    bath.box(M.chrome, -3.93, 1.95, 17.15, -3.8, 1.99, 17.25); bath.box(M.chrome, -3.93, 0.95, 17.18, -3.88, 1.05, 17.3);
    // ventiluz alto en la pared sur
    bath.box(wc, -1.6, 2.1, 18.28, -1.1, 2.5, 18.31); bath.box(flat(0xd9e0e3, { rough: 0.2 }), -1.55, 2.14, 18.27, -1.15, 2.46, 18.28);
    g.add(bath.build('banio-viejo'));
  }

  // ---------- habitación con alfombra (1129-1131, 1157): estanterías blancas, placar oscuro, ventana alta
  {
    const A = new Batcher();
    const wood = flat(0x4a2c1c, { rough: 0.6 });
    for (let x = -0.9; x < 2.3; x += 0.9) A.box(shelfMat, x, FLOOR_IN, 19.3, x + 0.86, 2.2, 19.32);
    for (const y of [0.3, 0.7, 1.1, 1.5, 1.9]) A.box(flat(0xd7ccb8, { rough: 0.7 }), -0.9, y, 19.3, 2.25, y + 0.025, 19.68);
    A.box(wood, 0.25, FLOOR_IN, 21.62, 2.25, 1.75, 22.2);
    for (const x of [0.75, 1.25, 1.75]) A.box(flat(0x2e1c12, { rough: 0.5 }), x - 0.01, 0.2, 21.6, x + 0.01, 1.6, 21.62);
    g.add(A.build('cuarto-alfombra'));
    C.push({ x0: -0.9, z0: 19.3, x1: 2.25, z1: 19.68 }, { x0: 0.25, z0: 21.62, x1: 2.25, z1: 22.2 });
    const t = EW.traseraEdif;
    storefront(ctx, g, t, t.openings[2], flat(0x2b2b2b, { rough: 0.5, metal: 0.4 }), { mullion: 0.5 });
    doorLeaf(ctx, g, EW.tabAlfRojo, EW.tabAlfRojo.openings[0], M.woodDoor, { open: 0.45, hingeEnd: 0, inward: -1, maxOpen: 0.8 });
    doorLeaf(ctx, g, EW.tabVestN, EW.tabVestN.openings[0], M.woodDoor, { open: 0.5, hingeEnd: 1, inward: -1, glass: true });
  }
  // ---------- cuarto de piso rojo (1132-1133): ventana con postigos, bajomesada blanca, estante, ventilador
  {
    const K = new Batcher();
    const t = EW.traseraEdif, o = t.openings[0];
    storefront(ctx, g, t, o, flat(0x8d949a, { rough: 0.6, metal: 0.2 }), { mullion: 0.55 });
    const fx = -5.55 + o.at, sh = flat(0x8d949a, { rough: 0.7 });
    K.box(sh, fx - 0.02, o.sill, 22.0, fx + 0.03, o.sill + o.h, 22.2);             // postigos abiertos hacia adentro
    K.box(sh, fx + o.w - 0.03, o.sill, 22.0, fx + o.w + 0.02, o.sill + o.h, 22.2);
    K.box(flat(0xe8e6df, { rough: 0.5 }), -5.5, FLOOR_IN, 21.55, -4.1, 0.86, 22.2);
    K.box(flat(0x9aa0a3, { rough: 0.3, metal: 0.6 }), -5.5, 0.86, 21.5, -4.1, 0.9, 22.2);
    const rack = flat(0xb9bcbf, { rough: 0.35, metal: 0.7 });
    for (const z of [19.55, 21.0]) { K.box(rack, -5.5, FLOOR_IN, z, -5.47, 2.0, z + 0.03); K.box(rack, -5.12, FLOOR_IN, z, -5.09, 2.0, z + 0.03); }
    for (let y = 0.4; y < 2.0; y += 0.28) K.box(rack, -5.5, y, 19.55, -5.09, y + 0.02, 21.03);
    K.box(flat(0xd9c7a0, { rough: 0.7 }), -3.0, FLOOR_IN, 20.0, -2.3, 0.78, 20.7);  // escritorio viejo
    g.add(K.build('cuarto-rojo'));
    C.push({ x0: -5.5, z0: 21.5, x1: -4.1, z1: 22.2 }, { x0: -5.5, z0: 19.55, x1: -5.09, z1: 21.03 });
    const fan = mk(ctx, PO, 'makeCeilingFan', M, { drop: 0.1 }); put(g, fan, -3.3, H.back - 0.05, 20.7); fan.userData.spin = 0;
  }
  // ---------- frente de la casa al patio: puerta-reja gris azulada abierta
  {
    const t = EW.traseraEdif, o = t.openings[1];
    const leaf = doorLeaf(ctx, g, t, o, blueGrey, { open: 0.95, hingeEnd: 0, inward: -1, thick: 0.03 });
    leaf.traverse((m) => { if (m.isMesh && m.material === blueGrey) m.scale.z = 0.6; });
    // barrotes verticales delante
    const f = openingFrame(t, o), R = new Batcher();
    for (let i = 1; i < 7; i++) R.box(blueGrey, f.x - o.w / 2 + i * o.w / 7 - 0.01, 0.1, 22.5, f.x - o.w / 2 + i * o.w / 7 + 0.01, 1.95, 22.52);
    // escalón del umbral
    R.box(M.concreteSmooth, f.x - o.w / 2 - 0.1, 0, 22.47, f.x + o.w / 2 + 0.1, 0.1, 22.75);
    g.add(R.build('reja-casa'));
  }
  // ---------- patio: rejillas, mesa de hierro con ladrillo hueco, marco de ventana apoyado, caño de gas (1135-1138, 1153)
  {
    const P = new Batcher();
    const grate = flat(0x2a2a28, { rough: 0.6, metal: 0.5 });
    for (const [x, z] of [[2.2, 24.3], [-0.4, 23.9], [4.75, 25.0]]) P.box(grate, x - 0.12, 0.041, z - 0.12, x + 0.12, 0.046, z + 0.12);
    P.box(flat(0x8d8a83, { rough: 0.9 }), 1.5, 0.041, 23.0, 2.1, 0.046, 23.6);                       // tapa de cámara
    // mesa de hierro oxidado
    const tx = 4.85, tz = 23.4;
    P.box(M.steelRusty, tx - 0.55, 0.85, tz - 0.3, tx + 0.55, 0.88, tz + 0.3);
    for (const [dx, dz] of [[-0.5, -0.25], [0.47, -0.25], [-0.5, 0.22], [0.47, 0.22]]) P.box(M.steelRusty, tx + dx, 0.04, tz + dz, tx + dx + 0.03, 0.85, tz + dz + 0.03);
    P.box(M.steelRusty, tx - 0.5, 0.25, tz - 0.25, tx + 0.5, 0.27, tz + 0.25);
    P.box(M.terracotta || flat(0xa65a3a), tx + 0.1, 0.88, tz - 0.1, tx + 0.3, 1.07, tz + 0.1);
    // marco de ventana de hierro apoyado contra la casita (con vidrio esmerilado)
    const mx0 = 1.6, mx1 = 3.4;
    P.add(beamGeo([mx0, 0.05, 25.25], [mx0, 1.9, 25.45], 0.05, 0.05), M.steelRusty);
    P.add(beamGeo([mx1, 0.05, 25.25], [mx1, 1.9, 25.45], 0.05, 0.05), M.steelRusty);
    P.add(beamGeo([mx0, 1.9, 25.45], [mx1, 1.9, 25.45], 0.05, 0.05), M.steelRusty);
    P.add(beamGeo([mx0, 0.05, 25.25], [mx1, 0.05, 25.25], 0.05, 0.05), M.steelRusty);
    P.add(beamGeo([mx0, 1.0, 25.35], [mx1, 1.0, 25.35], 0.04, 0.04), M.steelRusty);
    g.add(P.build('patio-trastos'));
    const pane = mesh(new THREE.PlaneGeometry(1.75, 1.8), new THREE.MeshPhysicalMaterial({ color: 0xcfd9d6, roughness: 0.55, transparent: true, opacity: 0.55 }), { cast: false });
    pane.position.set((mx0 + mx1) / 2, 0.98, 25.35); pane.rotation.x = -0.11; g.add(pane); ctx.transparent.push(pane);
    // caño de gas que cruza el patio (de la casita al regulador sobre la puerta-reja)
    g.add(tubeBetween([-2.3, 2.55, 25.5], [-2.3, 2.55, 22.5], 0.02, M.steelRusty));
    const reg = mesh(boxMinMax(-2.45, 2.3, 22.48, -2.15, 2.62, 22.62), flat(0x7d8287, { rough: 0.5, metal: 0.5 }));
    g.add(reg);
    // macetas y ladrillos huecos contra el edificio de ladrillo del vecino (oeste)
    for (const [x, z, t] of [[-5.15, 23.4, 'helecho'], [-5.0, 24.6, 'cactus']]) put(g, mk(ctx, PO, 'makePottedPlant', M, { type: t, h: 0.7, seed: x * 3 + z }), x, 0.04, z);
    const HB = new Batcher();
    for (let i = 0; i < 6; i++) HB.box(M.terracotta || flat(0xa65a3a), -5.45 + (i % 3) * 0.2, 0.04 + Math.floor(i / 3) * 0.19, 24.0, -5.27 + (i % 3) * 0.2, 0.22 + Math.floor(i / 3) * 0.19, 24.18);
    g.add(HB.build('ladrillos'));
  }
  // ---------- casita: puerta blanca y puerta-ventana con reja (1135, 1153); ventanal largo de hierro (1139)
  {
    const n = EW.casitaN;
    doorLeaf(ctx, g, n, n.openings[0], M.paintWhite, { open: 0, hingeEnd: 0, inward: 1 });
    storefront(ctx, g, n, n.openings[1], blueGrey, { mullion: 0.55, transomH: 0 });
    const f = openingFrame(n, n.openings[1]), R = new Batcher();
    for (let i = 1; i < 7; i++) R.box(blueGrey, f.x - 0.55 + i * 1.1 / 7 - 0.012, 0.08, 25.5, f.x - 0.55 + i * 1.1 / 7 + 0.012, 2.02, 25.52);
    R.box(blueGrey, f.x - 0.55, 1.0, 25.49, f.x + 0.55, 1.04, 25.52);
    R.box(M.concreteSmooth, f.x - 0.75, 2.16, 25.45, f.x + 0.75, 2.22, 25.55);   // dintel con buña (1135)
    g.add(R.build('reja-casita'));
    const e = EW.casitaE;
    storefront(ctx, g, e, e.openings[0], M.steelRusty, { mullion: 0.45 });
  }

  // ---------- fondo: pila de ramas (sólo hoy)
  const rm = EXISTING.features.find((f) => f.id === 'ramas');
  put(g, mk(ctx, PO, 'makeBrushPile', M, { seed: 12 }), rm.x, 0.02, rm.z, 0.3);

  // ---------- luces de hoy: tubos fluorescentes
  const tubeColor = 0xe8f1ff;
  for (const z of [7.4, 10.9, 14.3]) {
    const rl = new THREE.RectAreaLight(tubeColor, 1, 6.2, 0.35);
    rl.position.set(-1.6, H.showroom - 0.08, z); rl.lookAt(-1.6, 0, z);
    engine.addLight(rl, { variant: 'existing', base: 14, day: 1, night: 1 });
  }
  {
    const rl = new THREE.RectAreaLight(tubeColor, 1, 0.4, 14);
    rl.position.set(4.1, H.corridor - 0.08, 14.5); rl.lookAt(4.1, 0, 14.5);
    engine.addLight(rl, { variant: 'existing', base: 10, day: 1, night: 1 });
  }
  g.add(B.build('hoy'));
  return g;
}

// La propuesta está en proposal.js. Se exportan los utilitarios que usa.
export { put, flat, beamGeo, buildWall, skin, baseboard, doorLeaf, storefront, shutter, floorBox, floorWithHole, FLOOR_IN, FLOOR_OUT, EW, PW };
