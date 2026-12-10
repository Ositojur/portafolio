// =====================================================================
// proposal.js — PROPUESTA
//  · Negocio M&L: bebidas (pared este), kiosco + caja (pared oeste) y, en la
//    misma línea de atención, la FIAMBRERÍA (vitrina, cortadora y balanza) con
//    la COCINA atrás; sala de hielo; cochera de la Kangoo y pasillo privado.
//  · Casa de 3 dormitorios: los cuartos existentes (se conserva el baño) +
//    la casita separada (2 dormitorios y baño compartido), patio y quincho.
//  · Etapa 2: pileta antes del nogal, dúplex de 2 dormitorios atrás del nogal
//    y departamento de 2 dormitorios arriba del negocio.
// =====================================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Batcher, boxMinMax, openingFrame, mesh, gableGeo, tubeBetween, rng, worldUV } from './geom.js';
import { H, EXISTING, PROPOSAL } from './layout.js';
import * as LQ from './liquor.js';
import { PUBLIC } from './tour.js';
import { FACE, mk, textTexture, put, flat, beamGeo, buildWall, skin, baseboard, doorLeaf, storefront, floorBox, floorWithHole, FLOOR_IN, FLOOR_OUT, EW, PW } from './building.js';

const byId = (arr) => Object.fromEntries(arr.map((o) => [o.id, o]));
const ZP = byId(PROPOSAL.zones);
const IT = byId(PROPOSAL.items);
const W = { ...EW, ...PW }; // muros vigentes en la propuesta (los existentes + los nuevos/modificados)

// ---------------------------------------------------------------- utilidades
/** Luces sugeridas por una fábrica (userData.lights, locales) → luces reales registradas en el motor. */
function lightsFrom(ctx, obj, variant, { max = 1, base, day = 1 } = {}) {
  const hints = (obj && obj.userData && obj.userData.lights) || [];
  if (!hints.length) return [];
  obj.updateMatrixWorld(true);
  const out = [];
  for (const h of hints.slice(0, max)) {
    const p = new THREE.Vector3(...(h.pos || [0, 1, 0])).applyMatrix4(obj.matrixWorld);
    const color = new THREE.Color(h.color || '#ffd2a0');
    const tgt = h.target ? new THREE.Vector3(...h.target).applyMatrix4(obj.matrixWorld) : p.clone().add(new THREE.Vector3(0, -1, 0));
    let L, b;
    if (h.type === 'rect') { L = new THREE.RectAreaLight(color, 1, h.w || 0.6, h.h || 0.12); L.position.copy(p); L.lookAt(tgt); b = base ?? 8; }
    else if (h.type === 'spot') { L = new THREE.SpotLight(color, 1, h.distance || 7, h.angle || 0.6, 0.5, 2); L.position.copy(p); L.target.position.copy(tgt); L.target.updateMatrixWorld(); b = base ?? 6; }
    else { L = new THREE.PointLight(color, 1, Math.min(h.distance || 5, 7), 2); L.position.copy(p); b = base ?? 1.6; }
    ctx.engine.addLight(L, { variant, base: b, day, night: 1 });
    out.push(L);
  }
  return out;
}

function point(ctx, variant, x, y, z, { color = 0xffb066, base = 2, dist = 6, day = 0.4 } = {}) {
  const pl = new THREE.PointLight(color, 1, dist, 2);
  pl.position.set(x, y, z);
  ctx.engine.addLight(pl, { variant, base, day, night: 1 });
  return pl;
}

/** Bidet de loza (el baño existente lo tiene: fotos 1107-1109). Origen en el piso, frente +Z, respaldo en z = -0,27. */
function makeBidet(M) {
  const g = new THREE.Group(); g.name = 'bidet';
  const cer = flat(0xf3f1ea, { rough: 0.22 }), inner = flat(0xe4e2dc, { rough: 0.18 });
  const ped = mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.3, 28).scale(1, 1, 1.35), cer); ped.position.set(0, 0.15, -0.02); g.add(ped);
  const bowl = mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.11, 32).scale(1, 1, 1.45), cer); bowl.position.set(0, 0.345, 0); g.add(bowl);
  const basin = mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.006, 32).scale(1, 1, 1.45), inner, { cast: false }); basin.position.set(0, 0.398, 0.01); g.add(basin);
  const tap = mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.09, 16), M.chrome); tap.position.set(0, 0.445, -0.2); g.add(tap);
  const spout = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.08, 12).rotateX(Math.PI / 2), M.chrome); spout.position.set(0, 0.48, -0.165); g.add(spout);
  return g;
}

/** Muros (con y0 opcional) y sus aberturas: vidrios con marco negro, puertas de roble. */
function wallsWithOpenings(ctx, g, B, walls, { mat, frame, door, colliders } = {}) {
  for (const w of walls) {
    buildWall(B, w, w.mat || mat, colliders);
    for (const o of w.openings || []) {
      if (o.type === 'window' || o.type === 'glass') {
        const dw = Math.min(o.w - 0.12, 1.8); const doors = o.glassDoor ? [{ x0: -dw / 2, x1: dw / 2, open: o.open || 0, inward: o.inward ?? 1, maxOpen: o.maxOpen, double: dw > 1.0 }] : [];
        storefront(ctx, g, w, o, frame, { mullion: o.mullion || 1.1, doors });
      } else if (o.type === 'door') {
        doorLeaf(ctx, g, w, o, o.leaf || door, { open: o.open ?? 0.3, hingeEnd: o.hinge ?? 0, inward: o.inward ?? 1, maxOpen: o.maxOpen });
      }
    }
  }
}

/**
 * Fusiona las mallas estáticas de un grupo por material (menos draw calls: la escena
 * se renderiza muchas veces — sombras, AO, 12 cámaras de seguridad). Se respetan:
 * InstancedMesh, vidrios/transparentes, vertexColors y todo lo marcado con
 * userData.noMerge o userData.cut (techos que se ocultan).
 */
export function mergeStatic(root, name = 'fusion') {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const victims = [];
  const blocked = (o) => { for (let p = o; p && p !== root; p = p.parent) if (p.userData && (p.userData.noMerge || p.userData.cut)) return true; return false; };
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material)) return;
    const m = o.material;
    if (!m || m.transparent || m.vertexColors || m.side === THREE.BackSide) return;
    if (!o.geometry || !o.geometry.attributes.position || o.geometry.morphAttributes?.position) return;
    if (blocked(o)) return;
    const key = m.uuid + (o.castShadow ? 'c' : '') + (o.receiveShadow ? 'r' : '');
    if (!buckets.has(key)) buckets.set(key, { mat: m, cast: o.castShadow, receive: o.receiveShadow, list: [] });
    buckets.get(key).list.push(o);
  });
  const out = new THREE.Group(); out.name = name;
  for (const { mat, cast, receive, list } of buckets.values()) {
    if (list.length < 2) continue;
    const geos = [];
    for (const o of list) {
      let gg = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const k of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(k)) gg.deleteAttribute(k);
      if (!gg.attributes.normal) gg.computeVertexNormals();
      if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(gg.attributes.position.count * 2), 2));
      gg.clearGroups();
      gg.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      geos.push(gg);
    }
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    merged.setAttribute('uv1', merged.attributes.uv.clone());
    const mm = new THREE.Mesh(merged, mat);
    mm.castShadow = cast; mm.receiveShadow = receive; mm.name = `${name}:${mat.name || 'mat'}`;
    out.add(mm);
    victims.push(...list);
  }
  for (const o of victims) o.parent && o.parent.remove(o);
  root.add(out);
  return out;
}

/** Escalera caracol (dúplex): poste negro, peldaños de roble, baranda helicoidal. */
function makeSpiralStair(M, { r = 0.65, rise = 3.0, steps = 15, turns = 0.85 } = {}) {
  const g = new THREE.Group();
  const B = new Batcher();
  const oak = M.woodRustic, steel = M.steelBlack;
  B.add(new THREE.CylinderGeometry(0.05, 0.05, rise + 0.95, 16).translate(0, (rise + 0.95) / 2, 0), steel);
  const dA = (turns * Math.PI * 2) / steps, h = rise / steps;
  const rail = [];
  for (let i = 0; i < steps; i++) {
    const a0 = i * dA, a1 = a0 + dA * 1.15;
    const s = new THREE.Shape();
    s.moveTo(0.04 * Math.cos(a0), 0.04 * Math.sin(a0));
    for (let k = 0; k <= 8; k++) { const a = a0 + ((a1 - a0) * k) / 8; s.lineTo(r * Math.cos(a), r * Math.sin(a)); }
    s.lineTo(0.04 * Math.cos(a1), 0.04 * Math.sin(a1));
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.045, bevelEnabled: false, curveSegments: 4 });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, (i + 1) * h - 0.045, 0);
    B.add(worldUV(geo.index ? geo.toNonIndexed() : geo), oak);
    const am = (a0 + a1) / 2, px = (r - 0.03) * Math.cos(am), pz = -(r - 0.03) * Math.sin(am);
    B.add(new THREE.CylinderGeometry(0.008, 0.008, 0.9, 6).translate(px, (i + 1) * h + 0.45, pz), steel);
    rail.push(new THREE.Vector3(px, (i + 1) * h + 0.92, pz));
  }
  g.add(B.build('caracol'));
  if (rail.length > 2) g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rail), 80, 0.022, 8, false), steel));
  return g;
}

/** Escalera recta de respaldo si falta la del kit: sube hacia -Z desde el origen. */
function fallbackStair(M, { width = 1.0, rise = 3.39, run = 4.75, steps = 19 } = {}) {
  const B = new Batcher();
  const h = rise / steps, d = run / (steps - 1);
  for (let i = 0; i < steps; i++) B.box(M.woodRustic, -width / 2, (i + 1) * h - 0.05, -(i + 1) * d, width / 2, (i + 1) * h, -i * d);
  B.box(M.steelBlack, width / 2 - 0.02, 0, -run, width / 2 + 0.02, 0.1, 0);
  const g = new THREE.Group(); g.add(B.build('escalera')); return g;
}

// =====================================================================
// NEGOCIO + CASA (variante "Propuesta")
// =====================================================================
export function buildProposal(ctx) {
  const { M, PO, PS, engine } = ctx;
  const PD = ctx.PD || {}, PH = ctx.PH || {}, PV = ctx.PV || {}, PK = ctx.PK || {};
  const g = new THREE.Group(); g.name = 'propuesta';
  const B = new Batcher();
  const C = ctx.colliders.proposal;
  const black = M.chapaNegra, steel = M.steelBlack;
  const it = IT;
  ctx.actors = ctx.actors || [];
  ctx.animators = ctx.animators || [];
  ctx.stage2Hide = ctx.stage2Hide || [];

  // ---------- pisos
  floorBox(B, M.porcellanatoExt, -5.55, 0.0, 2.45, 5.5, FLOOR_OUT, 0.05);
  floorBox(B, M.calcareo, 2.45, 0.0, 5.55, 5.5, FLOOR_OUT, 0.05);
  const skipFloor = new Set(['terraza', 'entradaCasa', 'pasaje', 'fondo', 'pileta', 'duplexPB', 'patioCasa', 'bajadaSotano', 'hallCasa', 'quincho']);
  for (const z of PROPOSAL.zones) {
    if (skipFloor.has(z.id)) continue;
    floorBox(B, M[z.floor] || M.microcemento, z.x0, z.z0, z.x1, z.z1, z.id.startsWith('dorm') && z.z0 > 25 ? 0.08 : FLOOR_IN);
  }
  floorBox(B, M.porcellanatoExt, ZP.hallCasa.x0, ZP.hallCasa.z0, ZP.hallCasa.x1, ZP.hallCasa.z1, FLOOR_IN + 0.004);
  floorWithHole(B, M.porcellanatoExt, ZP.patioCasa, ZP.bajadaSotano, 0.05);
  floorBox(B, M.porcellanatoExt, ZP.quincho.x0, ZP.quincho.z0, ZP.quincho.x1, ZP.quincho.z1, 0.05);
  B.box(M.concreteSmooth, -5.55, 0, 5.5, 5.55, FLOOR_IN, 5.72);
  floorBox(B, M.woodRustic, -5.55, 0.35, -2.15, 5.45, FLOOR_OUT + 0.012, 0.02);   // deck bajo la barra
  // deck de madera en el centro del patio
  floorBox(B, M.woodSlats, -1.0, 22.95, 3.9, 25.05, 0.065, 0.02);

  // ---------- muros
  buildWall(B, W.fachada, M.plasterDirty, C);
  for (const id of ['salonPasillo', 'tabCocina', 'tabCocinaHielo', 'fondoSalon']) buildWall(B, W[id], M.paintWarmWhite, C);
  for (const id of ['tabCalcO', 'tabBanioS', 'tabBanioO', 'tabMedio', 'tabAlfRojo', 'tabVestN', 'tabVestE', 'tabCasitaA', 'tabCasitaB']) buildWall(B, W[id], M.paintWarmWhite, C);
  buildWall(B, W.traseraEdif, M.plasterDirty, C);
  buildWall(B, W.fondoPasillo, M.plasterDirty, C);
  buildWall(B, W.casitaN, M.brickWhitewashed, C);
  // fachada: chapa negra + frontón de chapa
  skin(B, black, W.fachada, -1, { thick: 0.02 });
  B.add(gableGeo(-5.75, 5.75, 0, H.facadeTop - 0.001, H.facadeTop, H.facadeRidge, 5.48, 5.7), black);
  // salón: pared de bebidas (este) en chapa negra, pared oeste chapa (caja) + ladrillo visto (fiambrería)
  const fW = W.fachada, wSP = W.salonPasillo, wFS = W.fondoSalon, wTC = W.tabCocina, wCH = W.tabCocinaHielo;
  skin(B, black, fW, +1, { y1: H.showroom });
  skin(B, black, wSP, -1, { from: 5.7, to: 13.27, y1: H.showroom });
  skin(B, black, EW.medO, +1, { from: 5.7, to: 10.35, y1: H.showroom });
  skin(B, M.brickExposed, EW.medO, +1, { from: 10.35, to: 13.27, y1: H.showroom, thick: 0.035 });
  skin(B, M.woodRustic, wTC, -1, { from: -5.55, to: -1.2, y1: H.showroom, thick: 0.025 });
  skin(B, M.brickExposed, wTC, -1, { from: -1.2, to: 2.45, y1: H.showroom, thick: 0.035 });
  for (const [w, sd] of [[EW.medO, +1], [wSP, -1], [wTC, -1], [fW, +1]]) baseboard(B, steel, w, sd, 0.1);
  // cocina y hielo: azulejo blanco hasta 2 m
  const tileUp = 2.0;
  skin(B, M.subwayTile, EW.medO, +1, { from: 13.43, to: 16.0, y1: tileUp });
  skin(B, M.subwayTile, wFS, -1, { y1: tileUp });
  skin(B, M.subwayTile, wTC, +1, { y1: tileUp });
  skin(B, M.subwayTile, wCH, -1, { y1: tileUp });
  skin(B, M.subwayTile, wCH, +1, { y1: tileUp });
  skin(B, M.subwayTile, wSP, -1, { from: 13.43, to: 16.0, y1: tileUp });
  // pasillo privado: ladrillo visto a un lado, blanco cálido al otro, zócalo de madera
  skin(B, M.brickExposed, EW.medE, -1, { from: 5.7, to: 22.2, y1: H.corridor, thick: 0.035 });
  skin(B, M.paintWarmWhite, wSP, +1, { from: 5.7, to: 22.2, y1: H.corridor });
  baseboard(B, M.woodDark, wSP, +1, 0.12);
  // casa: fachada al patio revocada en blanco cálido; interiores
  skin(B, M.paintWarmWhite, W.traseraEdif, +1, { thick: 0.015 });
  skin(B, M.paintWarmWhite, W.traseraEdif, -1, { thick: 0.012 });
  skin(B, M.paintWarmWhite, W.fondoPasillo, +1, { thick: 0.015 });
  skin(B, M.paintWarmWhite, EW.medO, +1, { from: 16.2, to: 22.25, y1: H.back });
  skin(B, M.subwayTile, wFS, +1, { from: -0.85, to: 2.45, y0: 0.9, y1: 1.5, thick: 0.012 });                // cocina de la casa: salpicadero
  skin(B, M.woodRustic, W.tabMedio, +1, { from: -4.05, to: -2.25, y0: FLOOR_IN, y1: 2.5, thick: 0.03 });   // dormitorio 1: respaldo de roble
  const bz = ZP.banioCasa;
  skin(B, M.subwayTile, W.tabCalcO, -1, { from: bz.z0, to: bz.z1, y1: 2.1 });
  skin(B, M.subwayTile, W.tabBanioO, +1, { from: bz.z0, to: bz.z1, y1: 2.1 });
  skin(B, M.subwayTile, wFS, +1, { from: bz.x0, to: bz.x1, y1: 2.1 });
  skin(B, M.subwayTile, W.tabBanioS, -1, { from: bz.x0, to: bz.x1, y1: 2.1 });
  // casita: interiores blancos, baño compartido azulejado, respaldos de madera
  for (const [w, sd, from, to] of [[W.casitaN, +1], [EW.casitaE, -1], [EW.casitaS, -1], [EW.medO, +1, 25.65, 29.55]]) skin(B, M.paintWarmWhite, w, sd, { from: from ?? -1e9, to: to ?? 1e9, y1: H.casitaLow });
  skin(B, M.subwayTile, W.tabCasitaA, +1, { y1: 2.1 });
  skin(B, M.subwayTile, W.tabCasitaB, -1, { y1: 2.1 });
  skin(B, M.subwayTile, EW.casitaS, -1, { from: -1.6, to: 0.05, y1: 2.1, gap: 0.016 });
  skin(B, M.woodRustic, EW.casitaS, -1, { from: -4.6, to: -2.7, y1: 1.25, gap: 0.016, thick: 0.03 });
  skin(B, M.woodRustic, EW.casitaS, -1, { from: 1.15, to: 3.05, y1: 1.25, gap: 0.016, thick: 0.03 });

  // ---------- cielorrasos (se ocultan en "sin techo")
  const Cc = new Batcher();
  Cc.box(M.blackPaint, -5.55, H.showroom, 5.7, 2.45, H.showroom + 0.05, 13.35);
  for (const z of [7.4, 9.2, 11.0, 12.6]) Cc.box(M.woodDark, -5.55, H.showroom - 0.22, z - 0.09, 2.45, H.showroom, z + 0.09);
  Cc.box(M.woodSlats, -5.55, H.showroom - 0.24, 5.75, -3.1, H.showroom - 0.22, 13.3);
  Cc.box(M.paintWarmWhite, -5.55, 2.9, 13.43, 2.45, 2.95, 16.0);
  Cc.box(M.woodSlats, 2.65, H.corridor, 5.7, 5.55, H.corridor + 0.05, 12.5);
  Cc.box(M.woodSlats, 2.65, H.corridor, 12.5, 4.5, H.corridor + 0.05, 16.1);
  Cc.box(M.woodSlats, 2.65, H.corridor, 16.1, 5.55, H.corridor + 0.05, 22.2);
  Cc.box(M.paintWarmWhite, -5.55, H.back, 16.2, 2.45, H.back + 0.05, 22.25);
  Cc.box(M.paintWarmWhite, -5.55, H.casitaLow - 0.05, 25.77, 4.05, H.casitaLow, 29.43);
  const ceil = Cc.build('cielorrasos-propuesta');
  ceil.userData.cut = true; ctx.cut.push(ceil);
  g.add(ceil);
  {
    // tramo del cielorraso del pasillo donde pasa la escalera al depto (se saca en la Etapa 2)
    const Ch = new Batcher();
    Ch.box(M.woodSlats, 4.5, H.corridor, 12.5, 5.55, H.corridor + 0.05, 16.1);
    const ch = Ch.build('cielorraso-escalera');
    ch.userData.cut = true; ctx.cut.push(ch); g.add(ch);
    ctx.stage2Hide.push(ch);
  }

  // ---------- vidriera nueva, portón de la cochera y la Kangoo
  const [oGlass, oCasa] = fW.openings;
  const glassCenter = -5.75 + oGlass.at + oGlass.w / 2;
  storefront(ctx, g, fW, oGlass, steel, { mullion: 1.9, transomH: 0.45, doors: [
    { x0: -2.1 - glassCenter, x1: -0.3 - glassCenter, double: true, open: 0.5, inward: 1 },
  ] });
  {
    const f = openingFrame(fW, oCasa);
    const D = new Batcher();
    const gx0 = f.x - oCasa.w / 2, gx1 = f.x + oCasa.w / 2;
    D.box(steel, gx0, 0, 5.47, gx0 + 0.08, oCasa.h, 5.73); D.box(steel, gx1 - 0.08, 0, 5.47, gx1, oCasa.h, 5.73);
    D.box(steel, gx0, oCasa.h - 0.08, 5.47, gx1, oCasa.h, 5.73);
    D.box(steel, gx0 + 0.1, oCasa.h - 0.04, 5.75, gx1 - 0.1, oCasa.h, 8.0);
    for (let z = 5.8; z < 7.95; z += 0.13) D.box(M.woodRustic, gx0 + 0.12, oCasa.h - 0.07, z, gx1 - 0.12, oCasa.h - 0.04, z + 0.1);
    D.box(steel, gx0 + 0.05, oCasa.h - 0.02, 5.75, gx0 + 0.09, oCasa.h + 0.04, 8.3); D.box(steel, gx1 - 0.09, oCasa.h - 0.02, 5.75, gx1 - 0.05, oCasa.h + 0.04, 8.3);
    g.add(D.build('porton-cochera'));
    const num = textTexture((c2, w2, h2) => { c2.fillStyle = '#1a1a1c'; c2.fillRect(0, 0, w2, h2); c2.fillStyle = '#e9e2d4'; c2.font = '700 150px "Big Shoulders Display", Inter, Arial'; c2.textAlign = 'center'; c2.textBaseline = 'middle'; c2.fillText('M&L', w2 / 2, h2 / 2 + 8); }, 512, 200);   // versión pública: sin el número de la casa
    const numM = mesh(new THREE.PlaneGeometry(0.42, 0.16), new THREE.MeshStandardMaterial({ map: num, roughness: 0.5 }), { cast: false });
    numM.position.set(f.x, oCasa.h + 0.25, 5.455); numM.rotation.y = Math.PI; g.add(numM);
  }
  {
    // utilitario (tipo Kangoo, patente AG…) en la cochera, entrado de culata: el frente mira a la calle
    const k = it.kangoo, t = it.tiguan;
    const van = PV.makeVan ? mk(ctx, PV, 'makeVan', M, { color: '#f2f2f0', plate: 'AG 207 TR', seed: 77 }) : mk(ctx, PO, 'makeCar', M, { type: 'van', color: 'white', seed: 77 });
    put(g, van, k.x, FLOOR_IN, k.z, PV.makeVan ? FACE.N : Math.PI / 2);
    van.userData.noMerge = true;
    C.push({ x0: k.x - k.w / 2 - 0.1, z0: k.z - k.d / 2, x1: k.x + k.w / 2 + 0.1, z1: k.z + k.d / 2 });
    // SUV (tipo Tiguan 2018, patente AC…) estacionada en la entrada, de punta hacia el portón de la cochera
    const suv = PV.makeSUV ? mk(ctx, PV, 'makeSUV', M, { color: '#3c4248', plate: 'AC 318 PL', seed: 78 }) : mk(ctx, PO, 'makeCar', M, { type: 'sedan', color: 'grey', seed: 78 });
    put(g, suv, t.x, FLOOR_OUT, t.z, PV.makeSUV ? FACE.S : -Math.PI / 2);
    suv.userData.noMerge = true;
    C.push({ x0: t.x - t.w / 2 - 0.1, z0: t.z - t.d / 2, x1: t.x + t.w / 2 + 0.1, z1: t.z + t.d / 2 });
  }

  // ---------- terraza: estructura negra, techo de chapa con listones de madera abajo
  const S = new Batcher();
  const eave = 3.75, ridge = 4.75;
  for (const z of [0.12, 1.9, 3.7, 5.42]) {
    S.add(beamGeo([-5.55, eave, z], [0, ridge, z], 0.08, 0.16), steel);
    S.add(beamGeo([0, ridge, z], [5.55, eave, z], 0.08, 0.16), steel);
  }
  for (const x of [-5.42, -2.2, 2.6, 5.42]) {
    S.box(steel, x - 0.06, FLOOR_OUT, 0.06, x + 0.06, x === -2.2 || x === 2.6 ? 3.28 : eave, 0.18);
    C.push({ x0: x - 0.06, z0: 0.06, x1: x + 0.06, z1: 0.18 });
  }
  S.box(steel, -5.6, 3.12, 0.0, 5.6, 3.28, 0.2);
  S.box(black, -5.62, 3.28, -0.02, 5.62, 4.1, 0.08);
  g.add(S.build('estructura-terraza'));
  const roofT = new Batcher();
  roofT.add(beamGeo([-5.7, eave + 0.12, 2.75], [0.02, ridge + 0.12, 2.75], 5.7, 0.02), M.chapaNegraRoof);
  roofT.add(beamGeo([-0.02, ridge + 0.12, 2.75], [5.7, eave + 0.12, 2.75], 5.7, 0.02), M.chapaNegraRoof);
  roofT.add(beamGeo([-5.5, eave - 0.1, 2.75], [0, ridge - 0.1, 2.75], 5.45, 0.02), M.woodSlats);
  roofT.add(beamGeo([0, ridge - 0.1, 2.75], [5.5, eave - 0.1, 2.75], 5.45, 0.02), M.woodSlats);
  const roofTG = roofT.build('techo-terraza');
  roofTG.userData.cut = true; ctx.cut.push(roofTG);
  g.add(roofTG);

  // ---------- carteles
  const sign = mk(ctx, PS, 'makeLightboxSign', M, { w: 6.4, h: 0.72, title: 'DISTRIBUIDORA', subtitle: 'BEBIDAS · KIOSCO · HIELO', depth: 0.18 });
  put(g, sign, -1.2, 3.33, -0.12, FACE.N);
  sign.userData.isMain = true; sign.userData.noMerge = true;
  ctx.signs.push(sign);
  {
    const sl = new THREE.RectAreaLight(0xffe2b8, 1, 6.2, 0.6);
    sl.position.set(-1.2, 3.7, -0.35); sl.lookAt(-1.2, 3.7, -3);
    engine.addLight(sl, { variant: 'proposal', base: 3.5, day: 0.25, night: 1 });
  }
  const sf = EXISTING.features.find((f) => f.id === 'cartelViejo');
  const SF = new Batcher();
  SF.add(beamGeo([sf.x, 0, 0.05], [sf.x, sf.bottom + sf.h + 0.2, 0.05], 0.12, 0.12), steel);
  SF.add(beamGeo([sf.x, sf.bottom + sf.h + 0.12, 0.05], [sf.x, sf.bottom + sf.h + 0.12, 0.05 - sf.w], 0.08, 0.08), steel);
  g.add(SF.build('poste-cartel'));
  for (const side of [1, -1]) {
    const blade = mk(ctx, PS, 'makeLightboxSign', M, { w: sf.w - 0.1, h: sf.h - 0.1, title: 'BEBIDAS', subtitle: 'FIAMBRERÍA · HIELO', depth: 0.1 });
    blade.userData.noMerge = true;
    put(g, blade, sf.x + side * 0.06, sf.bottom + 0.05, 0.05 - sf.w / 2, side > 0 ? FACE.E : FACE.O);
    ctx.signs.push(blade);
  }

  // ---------- terraza: mobiliario
  put(g, mk(ctx, PO, 'makeHighBar', M, { length: it.barraAlta.d, depth: 0.4, h: 1.05 }), -5.55 + 0.2, FLOOR_OUT, it.barraAlta.z, FACE.E);
  for (let i = 0; i < 4; i++) put(g, mk(ctx, PO, 'makeBarStool', M, { h: 0.75 }), -4.85, FLOOR_OUT, it.barraAlta.z - 1.35 + i * 0.9, FACE.O);
  put(g, mk(ctx, PO, 'makeGreenWall', M, { w: 4.8, h: 2.15, seed: 5 }), -5.46, 1.2, it.jardinVert.z, FACE.E);
  C.push({ x0: -5.55, z0: 0.85, x1: -4.6, z1: 4.65 });
  const chairs = (parent, cx, cz, n, seed, y = FLOOR_OUT, style = 'bistro') => {
    const off = 0.62;
    const spots = n === 2 ? [[0, -off, FACE.S], [0, off, FACE.N]] : [[0, -off, FACE.S], [0, off, FACE.N], [-off, 0, FACE.E], [off, 0, FACE.O]];
    spots.forEach(([dx, dz, r], k) => put(parent, mk(ctx, PO, 'makeChair', M, { style, seed: seed + k }), cx + dx, y, cz + dz, r));
  };
  const bottleM = flat(0x3a1c10, { rough: 0.15 });
  const cupM = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transparent: true, opacity: 0.35 });
  for (const id of ['mesa1', 'mesa2', 'mesa3', 'mesa4']) {
    const m = it[id];
    put(g, mk(ctx, PO, 'makeTable', M, { size: 0.7, round: false, h: 0.75 }), m.x, FLOOR_OUT, m.z);
    chairs(g, m.x, m.z, m.seats, Math.round(m.x * 10 + m.z * 3));
    C.push({ x0: m.x - 0.7, z0: m.z - 0.8, x1: m.x + 0.7, z1: m.z + 0.8 });
    const bottle = mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.24, 10), bottleM); bottle.position.set(m.x + 0.12, 0.78 + FLOOR_OUT + 0.12, m.z - 0.05); g.add(bottle);
    const cup = mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.11, 10), cupM, { cast: false }); cup.position.set(m.x - 0.1, 0.78 + FLOOR_OUT + 0.055, m.z + 0.08); g.add(cup); ctx.transparent.push(cup);
  }
  put(g, mk(ctx, PO, 'makePlanter', M, { w: it.macetero1.w, d: 0.4, h: 0.45, seed: 2 }), it.macetero1.x, FLOOR_OUT, it.macetero1.z);
  put(g, mk(ctx, PO, 'makePlanter', M, { w: it.macetero2.w, d: 0.4, h: 0.45, seed: 3 }), it.macetero2.x, FLOOR_OUT, it.macetero2.z);
  C.push({ x0: -5.55, z0: 0.05, x1: -2.15, z1: 0.45 }, { x0: -0.3, z0: 0.05, x1: 2.4, z1: 0.45 });
  put(g, mk(ctx, PS, 'makeChalkboard', M, { w: 0.6, h: 0.95, style: 'aframe', title: 'HOY', lines: ['Picada de fiambres', 'Sándwich de jamón crudo', 'Lomito completo', 'Pancho + gaseosa', 'HIELO 2 kg y 4 kg'] }), it.pizarra.x, FLOOR_OUT, it.pizarra.z, 0.35 + Math.PI);
  put(g, mk(ctx, PS, 'makeIceChest', M, { w: 1.3, d: 0.7, h: 0.92, label: 'HIELO', seed: 6 }), it.freezerHieloExt.x, FLOOR_OUT, it.freezerHieloExt.z, FACE.N);
  C.push({ x0: 1.1, z0: 4.65, x1: 2.4, z1: 5.35 });
  put(g, mk(ctx, PO, 'makePottedPlant', M, { type: 'olivo', h: 1.6, seed: 41 }), -2.45, FLOOR_OUT, 5.1);
  for (const [x, z] of [[-3.45, 2.65], [0.95, 2.6]]) put(g, mk(ctx, PO, 'makeHangingPlant', M, { seed: 46 + x, drop: 0.7 }), x, 3.6, z);
  const SP = new Batcher();
  SP.box(M.concreteSmooth, 2.42, FLOOR_OUT, 0.55, 2.7, 0.5, 5.45);
  for (let z = 0.6; z < 5.4; z += 0.11) SP.box(M.woodRustic, 2.52, 0.5, z, 2.6, 2.05, z + 0.07);
  SP.box(steel, 2.5, 2.05, 0.55, 2.62, 2.1, 5.45);
  g.add(SP.build('separador'));
  C.push({ x0: 2.42, z0: 0.55, x1: 2.7, z1: 5.45 });
  for (let z = 1.0; z < 4.5; z += 1.4) put(g, mk(ctx, PO, 'makePottedPlant', M, { type: 'helecho', h: 0.5, seed: 60 + z }), 2.56, 0.5, z);
  {
    const x0 = 2.72, x1 = 5.5, hw = (x1 - x0) / 2;
    for (const [hx, sgn] of [[x0, 1], [x1, -1]]) {
      const leaf = new THREE.Group();
      const P = new Batcher();
      P.box(steel, 0, 0.04, -0.04, sgn * 0.06, 2.1, 0.04); P.box(steel, sgn * (hw - 0.06), 0.04, -0.04, sgn * hw, 2.1, 0.04);
      P.box(steel, 0, 2.04, -0.04, sgn * hw, 2.1, 0.04); P.box(steel, 0, 0.04, -0.04, sgn * hw, 0.1, 0.04);
      for (let k = 0.08; k < hw - 0.1; k += 0.13) P.box(M.woodRustic, sgn * k, 0.1, -0.02, sgn * (k + 0.1), 2.04, 0.02);
      leaf.add(P.build('hoja-porton'));
      leaf.position.set(hx, FLOOR_OUT, 0.14);
      leaf.rotation.y = sgn * -1.35;
      g.add(leaf);
    }
    const PB = new Batcher();
    PB.box(steel, x0 - 0.05, 0, 0.05, x0 + 0.05, 2.25, 0.15); PB.box(steel, x1 - 0.05, 0, 0.05, x1 + 0.05, 2.25, 0.15);
    PB.box(steel, x1 - 0.55, 1.1, 0.0, x1 - 0.2, 1.38, 0.05);
    PB.box(M.plasticBlack || steel, x0 - 0.04, 1.35, -0.01, x0 + 0.04, 1.5, 0.05);
    for (let k = 0; k < 6; k++) {
      const z0 = -3.2 + k * 0.12, y1 = -0.16 + (k + 1) * 0.027;
      PB.box(M.concreteSmooth, x0 + 0.1, -0.17, z0, x1 - 0.1, y1, z0 + 0.12);
    }
    g.add(PB.build('porton-y-rebaje'));
  }
  put(g, mk(ctx, PO, 'makeMoto', M, { color: '#ff7a00', box: true, seed: 10 }), it.motoDelivery.x, FLOOR_IN + 0.03, it.motoDelivery.z, 0).userData.noMerge = true;
  // guirnaldas en zigzag bajo el techo de la terraza (2 luces por guirnalda)
  const xs = [-5.3, -3.6, -1.9, -0.2, 1.5, 2.35];
  const zig = xs.map((x, i) => [x, i % 2 ? 3.05 : 3.15, i % 2 ? 5.2 : 0.45]);
  const zig2 = xs.map((x, i) => [x, i % 2 ? 3.15 : 3.05, i % 2 ? 0.45 : 5.2]);
  for (const pts of [zig, zig2]) {
    const sl = mk(ctx, PO, 'makeStringLights', M, { points: pts, sag: 0.28, spacing: 0.42, color: '#ffb46b', seed: 7 });
    g.add(sl);
    for (const p of [pts[2]]) point(ctx, 'proposal', p[0], p[1] - 0.3, p[2], { base: 6.0, dist: 9, day: 0.15 });
  }
  for (const z of [1.6, 3.9]) put(g, mk(ctx, PO, 'makePendantLamp', M, { cord: 0.6, shade: 'dome', seed: 30 + z }), -5.3, 3.5, z);

  // ---------- SALÓN — pared este: heladeras + estantería de alcohol, todo iluminado (se ve desde la calle)
  const fridgeRun = (defs, zStart) => {
    let zc = zStart;
    defs.forEach((f) => {
      const w = f.doors === 2 ? 1.0 : 0.68;
      const unit = mk(ctx, PS, 'makeFridge', M, { doors: f.doors, w, h: 2.05, d: 0.7, sign: f.sign, signColor: f.signColor, fill: f.fill, lit: true, seed: f.seed });
      put(g, unit, 2.45 - 0.36, FLOOR_IN, zc + w / 2, FACE.O);
      zc += w + 0.03;
    });
    const len = zc - zStart;
    C.push({ x0: 1.7, z0: zStart, x1: 2.45, z1: zc });
    const rl = new THREE.RectAreaLight(0xeaf4ff, 1, len, 1.7);
    rl.position.set(1.72, 1.15, zStart + len / 2); rl.lookAt(-5, 1.15, zStart + len / 2);
    engine.addLight(rl, { variant: 'proposal', base: 3.2, day: 1, night: 1 });
    g.add(mesh(boxMinMax(1.68, 2.2, zStart, 1.72, 2.23, zc), M.ledWarm, { cast: false }));
    return zc;
  };
  fridgeRun([
    { doors: 2, fill: 'mixed', sign: 'ENERGIZANTES Y LATAS', signColor: '#1f7fc2', seed: 101 },
    { doors: 2, fill: 'soda', sign: 'GASEOSAS', signColor: '#c8102e', seed: 102 },
  ], 6.05);
  const liq = LQ && LQ.makeLiquorShelf ? LQ.makeLiquorShelf(M, { length: it.estanteriaAlcohol.d, depth: 0.25, h: 2.3, levels: 5, seed: 7 }) : new THREE.Group();
  put(g, liq, 2.45 - 0.125, FLOOR_IN, it.estanteriaAlcohol.z, FACE.O);
  C.push({ x0: 2.2, z0: it.estanteriaAlcohol.z - 1.5, x1: 2.45, z1: it.estanteriaAlcohol.z + 1.5 });
  {
    const bl = new THREE.RectAreaLight(0xffb45c, 1, 2.9, 2.0);
    bl.position.set(2.33, 1.2, it.estanteriaAlcohol.z); bl.lookAt(5, 1.2, it.estanteriaAlcohol.z);
    engine.addLight(bl, { variant: 'proposal', base: 9, day: 1, night: 1 });
    const fl = new THREE.RectAreaLight(0xffd2a0, 1, 2.9, 0.1);
    fl.position.set(1.95, 2.45, it.estanteriaAlcohol.z); fl.lookAt(1.95, 0, it.estanteriaAlcohol.z);
    engine.addLight(fl, { variant: 'proposal', base: 40, day: 1, night: 1 });
    put(g, mk(ctx, PS, 'makeNeonSign', M, { text: 'Vinos & bebidas blancas', color: '#ffb020', height: 0.24, backing: true }), 2.42, 2.72, it.estanteriaAlcohol.z, FACE.O);
  }
  fridgeRun([
    { doors: 2, fill: 'beer', sign: 'CERVEZA EN LATA', signColor: '#d4a017', seed: 103 },
    { doors: 2, fill: 'beer', sign: 'PORRONES BIEN FRÍOS', signColor: '#d4a017', seed: 104 },
  ], 11.12);
  put(g, mk(ctx, PS, 'makeNeonSign', M, { text: 'BEBIDAS FRÍAS', color: '#29e7ff', height: 0.3, backing: true }), 2.42, 2.62, 12.15, FACE.O);
  point(ctx, 'proposal', 2.0, 2.7, 12.15, { color: 0x29e7ff, base: 1.6, dist: 4, day: 1 });
  put(g, mk(ctx, PS, 'makeNeonSign', M, { text: 'Fernet & amigos', color: '#ff3d9a', height: 0.26, backing: true }), -5.5, 2.72, 8.6, FACE.E);
  // carteles colgantes que identifican las góndolas y la fiambrería
  if (LQ && LQ.makeAisleSign) {
    const signs = [
      [-1.75, 9.3, 'SNACKS Y PAPAS', 'maníes · palitos · chizitos'],
      [0.15, 9.3, 'GALLETITAS Y ALFAJORES', 'golosinas · chocolates'],
      [-1.75, 10.9, 'ALMACÉN', 'fideos · aceite · yerba · café'],
      [0.15, 10.9, 'GASEOSAS Y AGUAS', 'fardos · 1,5 L · 2,25 L'],
    ];
    for (const [x, z, t, sub] of signs) put(g, LQ.makeAisleSign(M, { text: t, sub, w: 0.95, h: 0.3, drop: 0.35 }), x, H.showroom - 0.24, z, Math.PI / 2);
    put(g, LQ.makeAisleSign(M, { text: 'FIAMBRERÍA', sub: 'cortado en el momento · picadas', w: 1.5, h: 0.36, drop: 0.32, color: '#b3261e' }), -3.15, H.showroom - 0.24, it.fiambreria.z, Math.PI / 2);
  }
  // góndolas centrales
  for (const [id, seed] of [['gondola1', 2], ['gondola2', 12]]) {
    const m = it[id];
    put(g, mk(ctx, PS, 'makeGondola', M, { length: m.d, h: 1.6, d: 0.9, doubleSided: true, fill: 'mixed', seed }), m.x, FLOOR_IN, m.z, Math.PI / 2);
    C.push({ x0: m.x - 0.45, z0: m.z - m.d / 2, x1: m.x + 0.45, z1: m.z + m.d / 2 });
  }
  // ---------- pared oeste: mostrador con caja + cigarrera + pared de golosinas
  put(g, mk(ctx, PS, 'makeCounter', M, { length: it.mostrador.d, depth: 0.7, h: 1.0 }), it.mostrador.x, FLOOR_IN, it.mostrador.z, FACE.E);
  C.push({ x0: it.mostrador.x - 0.35, z0: it.mostrador.z - it.mostrador.d / 2, x1: it.mostrador.x + 0.35, z1: it.mostrador.z + it.mostrador.d / 2 });
  put(g, mk(ctx, PS, 'makeCandyWall', M, { w: 1.9, h: 2.3, d: 0.4, seed: 5 }), -5.55 + 0.2, FLOOR_IN, 9.05, FACE.E);
  if (LQ && LQ.makeCigaretteBackbar) {
    put(g, LQ.makeCigaretteBackbar(M, { w: 1.75, h: 2.35, d: 0.32, seed: 21 }), -5.55 + 0.16, FLOOR_IN, 7.15, FACE.E);
  }
  C.push({ x0: -5.55, z0: 6.25, x1: -5.15, z1: 10.0 });
  {
    const top = FLOOR_IN + 1.0 + 0.002;
    const pc = new THREE.Group();
    const plastic = flat(0x141518, { rough: 0.45 });
    const PB = new Batcher();
    PB.box(plastic, -0.11, 0, -0.09, 0.11, 0.015, 0.09);
    PB.box(plastic, -0.02, 0.015, -0.02, 0.02, 0.2, 0.02);
    PB.box(plastic, -0.275, 0.17, -0.035, 0.275, 0.505, -0.005);
    PB.box(plastic, -0.23, 0, 0.16, 0.23, 0.018, 0.32);
    PB.box(plastic, 0.3, 0, 0.2, 0.36, 0.022, 0.28);
    pc.add(PB.build('pc'));
    const screenTex = textTexture((c, w, h) => {
      c.fillStyle = '#0f1722'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#f5a524'; c.fillRect(0, 0, w, 46);
      c.fillStyle = '#111'; c.font = '700 30px Inter, Arial'; c.fillText('M&L  ·  Ventas', 18, 33);
      c.font = '500 24px Inter, Arial';
      const rows = [['Gaseosa cola 2,25 L', '2'], ['Jamón cocido 250 g', '1'], ['Hielo 2 kg', '1'], ['Fernet 750 ml', '1'], ['Alfajor triple', '4']];
      rows.forEach(([t, q], i) => { c.fillStyle = i % 2 ? '#16202d' : '#1b2736'; c.fillRect(14, 64 + i * 44, w - 28, 40); c.fillStyle = '#dfe7f1'; c.fillText(t, 26, 92 + i * 44); c.fillText('x' + q, w - 90, 92 + i * 44); });
      c.fillStyle = '#29c46b'; c.fillRect(w - 250, h - 70, 230, 52); c.fillStyle = '#fff'; c.font = '700 26px Inter, Arial'; c.fillText('COBRAR', w - 185, h - 35);
      c.fillStyle = '#9fb3c8'; c.font = '500 22px Inter, Arial'; c.fillText('Stock · Fiambrería · Caja del día', 20, h - 36);
    }, 768, 432);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.3), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: screenTex, emissiveIntensity: 1.6, roughness: 0.3 }));
    scr.position.set(0, 0.338, -0.004); scr.rotation.y = Math.PI;
    pc.add(scr);
    pc.position.set(it.mostrador.x + 0.18, top, it.mostrador.z + 1.35);
    pc.rotation.y = -Math.PI / 2;
    g.add(pc);
  }
  // mesa exhibidora tipo kiosco frente a la pared de bebidas
  {
    const T = new Batcher();
    const m = it.mesaKiosco;
    const x0 = m.x - m.w / 2, x1 = m.x + m.w / 2, z0 = m.z - m.d / 2, z1 = m.z + m.d / 2, h = 0.82;
    T.box(M.woodRustic, x0, FLOOR_IN + h - 0.04, z0, x1, FLOOR_IN + h, z1);
    for (const [x, z] of [[x0 + 0.04, z0 + 0.04], [x1 - 0.08, z0 + 0.04], [x0 + 0.04, z1 - 0.08], [x1 - 0.08, z1 - 0.08]]) T.box(steel, x, FLOOR_IN, z, x + 0.04, FLOOR_IN + h - 0.04, z + 0.04);
    T.box(steel, x0 + 0.04, FLOOR_IN + 0.18, z0 + 0.04, x1 - 0.04, FLOOR_IN + 0.2, z1 - 0.04);
    const bins = [];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) bins.push([x0 + 0.05 + j * 0.31, z0 + 0.05 + i * 0.37]);
    for (const [bx, bz] of bins) {
      const y = FLOOR_IN + h;
      T.box(M.woodRustic, bx, y, bz, bx + 0.29, y + 0.02, bz + 0.35);
      T.box(M.woodRustic, bx, y, bz, bx + 0.012, y + 0.12, bz + 0.35); T.box(M.woodRustic, bx + 0.278, y, bz, bx + 0.29, y + 0.12, bz + 0.35);
      T.box(M.woodRustic, bx, y, bz, bx + 0.29, y + 0.12, bz + 0.012); T.box(M.woodRustic, bx, y, bz + 0.338, bx + 0.29, y + 0.12, bz + 0.35);
    }
    g.add(T.build('mesa-kiosco'));
    const packs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.15 }), 6 * 14);
    const cols = ['#d62828', '#f77f00', '#fcbf49', '#2a9d8f', '#3a86ff', '#8338ec', '#ff006e', '#6a994e'];
    const rr = rng(515), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    let k = 0;
    bins.forEach(([bx, bz], b) => {
      const c = new THREE.Color(cols[b % cols.length]);
      for (let i = 0; i < 14; i++) {
        e.set((rr() - 0.5) * 0.9, rr() * 3, (rr() - 0.5) * 0.9);
        q.setFromEuler(e);
        m4.compose(new THREE.Vector3(bx + 0.05 + rr() * 0.19, FLOOR_IN + h + 0.05 + rr() * 0.06, bz + 0.05 + rr() * 0.25), q, new THREE.Vector3(0.11, 0.02 + rr() * 0.015, 0.15));
        packs.setMatrixAt(k, m4);
        packs.setColorAt(k, c.clone().offsetHSL(0, 0, (rr() - 0.5) * 0.12));
        k++;
      }
    });
    packs.instanceMatrix.needsUpdate = true; if (packs.instanceColor) packs.instanceColor.needsUpdate = true;
    packs.castShadow = true; packs.receiveShadow = true;
    g.add(packs);
    C.push({ x0, z0, x1, z1 });
  }
  // logo M&L en vinilo sobre la vidriera (se actualiza con el nombre)
  {
    const c = document.createElement('canvas'); c.width = 512; c.height = 512;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.redraw = (title) => {
      const g2 = c.getContext('2d');
      g2.clearRect(0, 0, 512, 512);
      g2.strokeStyle = 'rgba(245,242,235,.92)'; g2.lineWidth = 10;
      g2.beginPath(); g2.arc(256, 256, 226, 0, Math.PI * 2); g2.stroke();
      g2.lineWidth = 3; g2.beginPath(); g2.arc(256, 256, 206, 0, Math.PI * 2); g2.stroke();
      g2.fillStyle = 'rgba(245,242,235,.95)'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
      let fs = 190; g2.font = `900 ${fs}px "Big Shoulders Display", "Arial Narrow", Arial`;
      while (g2.measureText(title).width > 330 && fs > 60) { fs -= 8; g2.font = `900 ${fs}px "Big Shoulders Display", "Arial Narrow", Arial`; }
      g2.fillText(title, 256, 236);
      g2.font = '700 34px Inter, Arial'; g2.fillText('BEBIDAS · KIOSCO', 256, 352);
      g2.font = '600 26px Inter, Arial'; g2.fillText('FIAMBRERÍA · HIELO', 256, 392);
      tex.needsUpdate = true;
    };
    tex.userData.redraw('M&L');
    ctx.brandTextures = ctx.brandTextures || [];
    ctx.brandTextures.push(tex);
    const decalMat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.5, depthWrite: false, side: THREE.DoubleSide });
    for (const x of [-3.2, 0.7]) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.85), decalMat);
      d.position.set(x, 1.45, 5.585); d.rotation.y = Math.PI;
      g.add(d); ctx.transparent.push(d);
    }
  }

  // ---------- FIAMBRERÍA: vitrina refrigerada + cortadora + balanza (misma línea que la caja)
  {
    const d = it.fiambreria;
    const set = mk(ctx, PD, 'makeDeliCounterSet', M, { length: d.d, gap: 0.85, seed: 26 });
    put(g, set, d.x, FLOOR_IN, d.z, FACE.E);
    set.userData.noMerge = true;
    for (const o of (set.userData && set.userData.transparent) || []) ctx.transparent.push(o);   // vidrios fuera del AO
    C.push({ x0: d.x + d.w / 2 - 0.95, z0: d.z - d.d / 2, x1: d.x + d.w / 2, z1: d.z + d.d / 2 }, { x0: -5.55, z0: d.z - d.d / 2, x1: -4.85, z1: d.z + d.d / 2 });
    lightsFrom(ctx, set, 'proposal', { max: 1, base: 7 });
    // animación de la cortadora (cuchilla girando, carro yendo y viniendo)
    const sl = set.userData && set.userData.slicer;
    const blade = sl && sl.userData && sl.userData.blade, carriage = sl && sl.userData && sl.userData.carriage;
    if (blade || carriage) {
      const axis = (sl.userData.carriageAxis || new THREE.Vector3(1, 0, 0)).clone();
      const travel = sl.userData.carriageTravel || 0.18;
      const c0 = carriage ? carriage.position.clone() : null;
      ctx.animators.push((t) => {
        if (blade) blade.rotation.y = t * 18;   // la cuchilla gira sobre su eje Y local (userData.bladeAxis)
        if (carriage) carriage.position.copy(c0).addScaledVector(axis, (Math.sin(t * 2.4) * 0.5 + 0.5) * travel);
      });
    }
    const board = mk(ctx, PD, 'makeDeliPriceBoard', M, { w: 1.5, h: 0.85, title: 'FIAMBRERÍA' });
    put(g, board, -5.50, 2.12, d.z, FACE.E);
    put(g, mk(ctx, PD, 'makeHangingCuredMeats', M, { length: 1.35, seed: 25 }), -5.355, FLOOR_IN, d.z - 0.03, FACE.E);
    for (const z of [d.z - 0.65, d.z + 0.65]) put(g, mk(ctx, PO, 'makePendantLamp', M, { cord: 0.7, shade: 'dome', seed: 70 + z }), -3.55, H.showroom - 0.24, z);
    point(ctx, 'proposal', -3.6, 2.05, d.z, { base: 2.4, dist: 5, day: 0.8 });
  }

  // ---------- iluminación del salón
  for (const z of [6.9, 8.2, 9.5]) {
    const p = mk(ctx, PO, 'makePendantLamp', M, { cord: 0.75, shade: 'cage', seed: 8 + z });
    put(g, p, -4.0, H.showroom - 0.24, z);
    if (z !== 8.2) {
      const off = (p.userData && p.userData.bulbOffset) || new THREE.Vector3(0, -0.85, 0);
      point(ctx, 'proposal', -4.0 + off.x, H.showroom - 0.24 + off.y, z + off.z, { color: 0xffa850, base: 3.2, dist: 6, day: 0.9 });
    }
  }
  for (const id of ['gondola2', 'gondola1']) {
    const m = it[id];
    put(g, mk(ctx, PO, 'makeLinearLED', M, { length: m.d, drop: 0.5, on: true }), m.x, H.showroom, m.z, Math.PI / 2);
  }
  {
    // una sola luz de área para las dos líneas LED de las góndolas (antes eran dos)
    const g1 = it.gondola1, g2 = it.gondola2;
    const rl = new THREE.RectAreaLight(0xfff3e4, 1, Math.abs(g1.x - g2.x) + 0.12, g1.d);
    rl.position.set((g1.x + g2.x) / 2, H.showroom - 0.55, g1.z); rl.lookAt((g1.x + g2.x) / 2, 0, g1.z);
    engine.addLight(rl, { variant: 'proposal', base: 9, day: 1, night: 1 });
  }
  point(ctx, 'proposal', -1.2, 2.7, 10.4, { color: 0xffd6a8, base: 2.2, dist: 12, day: 0.6 });

  // ---------- pasaplatos, puertas de cocina y hielo
  const [oDoorK, oPass, oDoorI] = wTC.openings;
  const pf = openingFrame(wTC, oPass);
  B.box(M.stainless, pf.x - oPass.w / 2 - 0.05, oPass.sill - 0.04, 13.2, pf.x + oPass.w / 2 + 0.05, oPass.sill + 0.01, 13.55);
  B.box(steel, pf.x - oPass.w / 2 - 0.06, oPass.sill, 13.27, pf.x - oPass.w / 2, oPass.sill + oPass.h, 13.43);
  B.box(steel, pf.x + oPass.w / 2, oPass.sill, 13.27, pf.x + oPass.w / 2 + 0.06, oPass.sill + oPass.h, 13.43);
  doorLeaf(ctx, g, wTC, oDoorK, M.stainless, { open: 0.3, hingeEnd: 0, inward: 1 });
  doorLeaf(ctx, g, wTC, oDoorI, steel, { open: 0.12, hingeEnd: 1, inward: 1, maxOpen: 2.5 });   // abre ~145°: queda plegada hacia la mesa de embolsado
  put(g, mk(ctx, PS, 'makeChalkboard', M, { w: 1.4, h: 0.85, style: 'wall', title: 'COCINA', lines: ['Picadas y tablas', 'Sándwiches de miga', 'Lomitos y hamburguesas', 'Empanadas al horno'] }), pf.x, 2.08, 13.236, FACE.N);

  // ---------- cocina (detrás de la fiambrería)
  put(g, mk(ctx, PS, 'makeCookLine', M, { length: it.lineaCoccion.w, depth: 0.75, ceilingH: 2.9 }), it.lineaCoccion.x, FLOOR_IN, 16.0 - 0.38, FACE.N);
  put(g, mk(ctx, PS, 'makeStainlessCounter', M, { length: it.mesadaPase.w, depth: 0.6, h: 0.9, undershelf: true }), it.mesadaPase.x, FLOOR_IN, 13.43 + 0.3, FACE.S);
  put(g, mk(ctx, PS, 'makeSink', M, { length: 1.2, depth: 0.6, double: true }), -5.55 + 0.3, FLOOR_IN, it.piletaDoble.z, FACE.E);
  put(g, mk(ctx, PS, 'makeKitchenFridge', M, {}), it.heladeraCocina.x, FLOOR_IN, 16.0 - 0.38, FACE.N);
  C.push({ x0: -5.4, z0: 15.25, x1: -2.7, z1: 16.0 }, { x0: -3.9, z0: 13.43, x1: -2.3, z1: 14.03 }, { x0: -5.55, z0: 13.77, x1: -4.95, z1: 14.97 }, { x0: -2.3, z0: 15.27, x1: -1.6, z1: 16.0 });
  {
    const rl = new THREE.RectAreaLight(0xf4f8ff, 1, 1.4, 0.6);
    rl.position.set(-3.4, 2.87, 14.7); rl.lookAt(-3.4, 0, 14.7);
    engine.addLight(rl, { variant: 'proposal', base: 9, day: 1, night: 1 });
  }

  // ---------- sala de hielo
  put(g, mk(ctx, PS, 'makeIceMachine', M, { w: 0.76, d: 0.82, h: 1.95 }), it.maquinaHielo.x, FLOOR_IN, 16.0 - 0.43, FACE.N);
  put(g, mk(ctx, PS, 'makeIceChest', M, { w: 1.25, d: 0.7, h: 0.92, label: 'HIELO', seed: 61 }), -0.42, FLOOR_IN, it.freezersHielo.z, FACE.N);
  put(g, mk(ctx, PS, 'makeIceChest', M, { w: 1.25, d: 0.7, h: 0.92, label: 'HIELO', seed: 62 }), 0.86, FLOOR_IN, it.freezersHielo.z, FACE.N);
  put(g, mk(ctx, PS, 'makeStainlessCounter', M, { length: it.embolsado.d, depth: 0.6, h: 0.9, undershelf: true }), it.embolsado.x, FLOOR_IN, it.embolsado.z, FACE.O);
  C.push({ x0: 1.55, z0: 15.15, x1: 2.45, z1: 16.0 }, { x0: -1.05, z0: 15.27, x1: 1.5, z1: 16.0 }, { x0: 1.85, z0: 13.5, x1: 2.45, z1: 14.9 });
  {
    const bagM = new THREE.MeshPhysicalMaterial({ color: 0xe9f6ff, roughness: 0.25, transparent: true, opacity: 0.85, clearcoat: 0.6 });
    for (let i = 0; i < 5; i++) {
      const bag = mesh(new THREE.SphereGeometry(0.16, 12, 8), bagM);
      bag.scale.set(0.75, 0.42, 1.1); bag.position.set(2.15 + (i % 2 ? 0.06 : -0.05), 0.98 + (i % 2) * 0.02, 13.7 + i * 0.22);
      g.add(bag); ctx.transparent.push(bag);
    }
    const rl = new THREE.RectAreaLight(0xf4f8ff, 1, 1.2, 0.6);
    rl.position.set(0.7, 2.87, 14.7); rl.lookAt(0.7, 0, 14.7);
    engine.addLight(rl, { variant: 'proposal', base: 8, day: 1, night: 1 });
  }

  // ---------- PASILLO: taller de service (lavarropas y aires) + living-recibidor + apliques
  {
    const tb = it.tallerBanco, tr = it.tallerRepuestos, tl = it.tallerLavarropas, ta = it.tallerAires;
    put(g, mk(ctx, PK, 'makeWorkbench', M, { length: tb.d, depth: 0.65, h: 0.9, seed: 1 }), 2.65 + 0.33, FLOOR_IN, tb.z, FACE.E);
    put(g, mk(ctx, PK, 'makeToolWall', M, { w: tb.d, h: 1.1, seed: 2 }), 2.69, FLOOR_IN + 1.3, tb.z, FACE.E);
    put(g, mk(ctx, PK, 'makePartsShelf', M, { w: tr.d, h: 2.0, d: 0.45, seed: 3 }), 2.65 + 0.23, FLOOR_IN, tr.z, FACE.E);
    put(g, mk(ctx, PK, 'makeWasherOnRepair', M, { seed: 4 }), tl.x, FLOOR_IN, tl.z, FACE.E);
    put(g, mk(ctx, PK, 'makeSplitUnits', M, { seed: 5 }), ta.x, FLOOR_IN, ta.z, FACE.O);
    put(g, mk(ctx, PK, 'makeToolCart', M, { seed: 6 }), 3.35, FLOOR_IN, 11.25, FACE.S);
    C.push({ x0: 2.65, z0: tb.z - tb.d / 2, x1: 3.3, z1: tb.z + tb.d / 2 }, { x0: 2.65, z0: tr.z - 0.6, x1: 3.1, z1: tr.z + 0.6 }, { x0: 2.65, z0: tl.z - 0.35, x1: 3.3, z1: tl.z + 0.35 }, { x0: 4.95, z0: ta.z - 0.95, x1: 5.55, z1: ta.z + 0.95 });
    const rl = new THREE.RectAreaLight(0xf2f6ff, 1, 0.3, 2.0);
    rl.position.set(3.05, H.corridor - 0.06, tb.z); rl.lookAt(3.05, 0, tb.z);
    engine.addLight(rl, { variant: 'proposal', base: 7, day: 1, night: 1 });
    // living-recibidor: sofá contra el ladrillo, TV enfrente, alfombra, lámpara y plantas
    const sp = it.sofaPasillo, tv = it.tvPasillo;
    put(g, mk(ctx, PH, 'makeRug', M, { w: 2.5, d: 1.7, color: '#c9b79c', pattern: 'berber' }), 4.05, FLOOR_IN, sp.z, Math.PI / 2);
    put(g, mk(ctx, PH, 'makeSofa', M, { w: sp.d, d: sp.w, color: '#b7a58c', seed: 31 }), 5.55 - sp.w / 2 - 0.02, FLOOR_IN, sp.z, FACE.O);
    put(g, mk(ctx, PH, 'makeTVUnit', M, { w: tv.d, tv: true }), 2.65 + 0.22, FLOOR_IN, tv.z, FACE.E);
    put(g, mk(ctx, PH, 'makeArmchair', M, { color: '#7d8b6a', seed: 32 }), 3.25, FLOOR_IN, 21.45, FACE.N - 0.25);
    put(g, mk(ctx, PH, 'makeSideTable', M), 5.15, FLOOR_IN, sp.z - sp.d / 2 - 0.3);
    put(g, mk(ctx, PH, 'makeFloorLamp', M, { seed: 33 }), 5.2, FLOOR_IN, sp.z + sp.d / 2 + 0.3);
    put(g, mk(ctx, PH, 'makeWallArt', M, { w: 1.3, h: 0.8, seed: 34 }), 5.52, 1.75, sp.z, FACE.O);
    for (const z of [16.45, 21.7]) put(g, mk(ctx, PH, 'makePlantModern', M, { type: z > 20 ? 'strelitzia' : 'ficus', h: 1.4, seed: 35 + z }), z > 20 ? 5.0 : 3.05, FLOOR_IN, z);
    C.push({ x0: 4.55, z0: sp.z - sp.d / 2, x1: 5.55, z1: sp.z + sp.d / 2 }, { x0: 2.65, z0: tv.z - tv.d / 2, x1: 3.1, z1: tv.z + tv.d / 2 });
    point(ctx, 'proposal', 4.1, 2.35, sp.z, { base: 1.8, dist: 6, day: 0.4 });
    const ap = flat(0x161616, { rough: 0.5, metal: 0.5 });
    for (const z of [7.5, 11.0, 20.6, 21.8]) {
      const a = mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.22, 12), ap); a.position.set(5.46, 2.1, z); g.add(a);
      const bulb = mesh(new THREE.SphereGeometry(0.05, 10, 8), M.bulbWarm, { cast: false }); bulb.position.set(5.43, 1.98, z); g.add(bulb);
    }
    point(ctx, 'proposal', 5.25, 2.0, 7.5, { base: 1.6, dist: 5, day: 0.5 });
    point(ctx, 'proposal', 5.25, 2.0, 21.2, { base: 1.4, dist: 5, day: 0.5 });
  }

  // ---------- CASA (3 dormitorios) y patio
  buildHouse(ctx, g, B, C);

  // ---------- gente (actores animados)
  const people = [
    ['sit', 'sentado', -3.45, 0.83, FACE.S, '#3b6ea8', '#2b2b2b', 51],
    ['sit', 'sentado', -3.45, 2.07, FACE.N, '#b0413e', '#3d3d48', 52],
    ['sit', 'sentado', 0.95, 0.83, FACE.S, '#f2c14e', '#2b2b2b', 53],
    ['sit', 'sentado', 1.57, 1.45, FACE.O, '#5a7d5a', '#1f2a44', 54],
    ['sit', 'sentado', 0.95, 4.37, FACE.N, '#e8e2d6', '#2f3b52', 58],
    ['drink', 'barra', -4.8, 2.3, FACE.O, '#d1b48c', '#2f3b52', 55],
    ['cashier', 'cajero', -4.78, 7.6, FACE.E, '#1f1f22', '#1f1f22', 56],
    ['stand', 'cliente', -3.2, 7.7, FACE.O, '#d96c3d', '#303030', 57],
    ['walk', 'comprador', 0.95, 9.0, FACE.E, '#3d5a80', '#222222', 59],
    ['slice', 'fiambrero', it.fiambreria.x - 0.245, it.fiambreria.z + 0.675, FACE.O, '#f2efe8', '#2b2b2b', 60, { apron: true, cap: true }], // fiambrero cortando
    ['stand', 'tecnico', 3.55, it.tallerBanco.z, FACE.O, '#4a5a6a', '#2b2b2b', 64, { glasses: true }],                // técnico reparando en el banco
    ['sit', 'sentado', 4.85, it.sofaPasillo.z + 0.5, FACE.O, '#d9c6a5', '#3b3f4a', 65],      // descansando en el living del pasillo
    ['stand', 'cliente', -2.65, it.fiambreria.z - 0.5, FACE.O, '#6d597a', '#2b2b2b', 61],     // cliente en la vitrina (a un costado: deja ver la cortadora)
    ['sit', 'sentado', 2.75, 23.1, FACE.S, '#c9a26b', '#2f3b52', 62],                        // patio de la casa
    ['sit', 'sentado', 2.75, 24.4, FACE.N, '#7b9e87', '#2b2b2b', 63],
  ];
  for (const [pose, role, x, z, rot, shirt, pants, seed, extra] of people) {
    const p = mk(ctx, PO, 'makePerson', M, { pose, shirt, pants, seed, ...(extra || {}) });
    p.userData.noMerge = true;
    put(g, p, x, z > 5.7 ? FLOOR_IN : FLOOR_OUT, z, rot);
    ctx.actors.push({ obj: p, role, base: { x, z, rot, y: p.position.y }, seed });
  }

  g.add(B.build('propuesta'));
  mergeStatic(g, 'propuesta-fusion');
  return g;
}

/** Casa de 3 dormitorios: living calcáreo, cocina-comedor, dormitorio 1 y baño existentes + casita (dorm. 2 y 3). */
function buildHouse(ctx, g, B, C) {
  const { M, PO, PS, engine } = ctx;
  const PH = ctx.PH || {};
  const steel = M.steelBlack;
  const white = flat(0xeeeae2, { rough: 0.5 });
  const oak = M.woodDoor;
  const y = FLOOR_IN;

  // ---- aberturas
  const tE = W.traseraEdif;
  storefront(ctx, g, tE, tE.openings[0], steel, { mullion: 0.55 });                                                       // dormitorio 1
  storefront(ctx, g, tE, tE.openings[1], steel, { mullion: 1, doors: [{ x0: -0.37, x1: 0.37, open: 0.15, inward: -1 }] }); // entrada de vidrio
  storefront(ctx, g, tE, tE.openings[2], steel, { mullion: 0.75 });                                                       // ventana alta de la pieza chica
  const fP = W.fondoPasillo;
  storefront(ctx, g, fP, fP.openings[0], steel, { mullion: 1.25, doors: [{ x0: -1.15, x1: 1.15, double: true, open: 0.35, inward: 1 }] });
  doorLeaf(ctx, g, W.salonPasillo, W.salonPasillo.openings[0], oak, { open: 0.35, hingeEnd: 0, inward: 1 });   // recibidor -> cocina
  doorLeaf(ctx, g, W.salonPasillo, W.salonPasillo.openings[1], oak, { open: 0.25, hingeEnd: 1, inward: -1 });  // recibidor -> dormitorio 2
  doorLeaf(ctx, g, W.tabMedio, W.tabMedio.openings[0], oak, { open: 0.5, hingeEnd: 0, inward: 1 });
  doorLeaf(ctx, g, W.tabCalcO, W.tabCalcO.openings[0], white, { open: 0.55, hingeEnd: 0, inward: 1 });
  doorLeaf(ctx, g, W.tabAlfRojo, W.tabAlfRojo.openings[0], oak, { open: 0.7, hingeEnd: 0, inward: -1 });
  doorLeaf(ctx, g, W.tabVestN, W.tabVestN.openings[0], oak, { open: 0.85, hingeEnd: 1, inward: -1 });
  const cN = W.casitaN;
  doorLeaf(ctx, g, cN, cN.openings[0], oak, { open: 0.2, hingeEnd: 0, inward: 1 });
  storefront(ctx, g, cN, cN.openings[1], steel, { mullion: 1 });
  storefront(ctx, g, cN, cN.openings[2], steel, { mullion: 1.2, doors: [{ x0: -0.5, x1: 0.5, open: 0.1, inward: 1 }] });
  doorLeaf(ctx, g, W.tabCasitaA, W.tabCasitaA.openings[0], white, { open: 0.4, hingeEnd: 0, inward: 1 });
  doorLeaf(ctx, g, W.tabCasitaB, W.tabCasitaB.openings[0], white, { open: 0.4, hingeEnd: 0, inward: -1 });
  storefront(ctx, g, EW.casitaE, EW.casitaE.openings[0], steel, { mullion: 0.9 });
  // bodega en la bajada al sótano: puerta de listones
  doorLeaf(ctx, g, EW.sotanoE, EW.sotanoE.openings[0], M.woodSlats, { open: 0.05, hingeEnd: 0, inward: 1 });
  {
    const tx = textTexture((c, w, h) => { c.fillStyle = '#1b1a18'; c.fillRect(0, 0, w, h); c.fillStyle = '#e9dcc0'; c.font = '700 90px "Big Shoulders Display", Inter, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('BODEGA', w / 2, h / 2 + 4); }, 512, 160);
    const s = mesh(new THREE.PlaneGeometry(0.5, 0.16), new THREE.MeshStandardMaterial({ map: tx, roughness: 0.6 }), { cast: false });
    s.position.set(-1.66, 1.72, 22.99); s.rotation.y = Math.PI / 2; g.add(s);
  }
  // el sótano como bodega (no hay fotos de adentro: equipamiento simple contra los muros)
  {
    const sb = EXISTING.below.find((b) => b.id === 'sotano'), yb = -H.sotanoDepth;
    put(g, mk(ctx, PS, 'makeWallShelfRustic', M, { length: 3.2, h: 1.95, levels: 5, depth: 0.32, fill: 'wine', seed: 41 }), (sb.x0 + sb.x1) / 2, yb, sb.z0 + 0.17, FACE.S);
    put(g, mk(ctx, PS, 'makeWallShelfRustic', M, { length: 1.6, h: 1.95, levels: 5, depth: 0.32, fill: 'mixed', seed: 42 }), sb.x0 + 0.17, yb, sb.z0 + 0.4 + 0.8, FACE.E);
    put(g, mk(ctx, PS, 'makeBarrel', M, { tableTop: true, seed: 43 }), -3.2, yb, 21.0);
    put(g, mk(ctx, PS, 'makeBottleCrateStack', M, { cols: 2, rows: 3, seed: 44 }), -2.3, yb, 21.95, FACE.O);
    // spot hacia abajo: una luz puntual bajo la losa también iluminaría (sin sombras) las piezas de arriba
    const sp = new THREE.SpotLight(0xffc27a, 1, 5, 1.2, 0.35, 2);
    sp.position.set(-3.6, yb + 2.15, 21.0); sp.target.position.set(-3.6, yb, 21.0); sp.target.updateMatrixWorld();
    engine.addLight(sp, { variant: 'proposal', base: 2.5, day: 1, night: 1 });
  }

  // ---- cocina-comedor de la casa (el cuarto calcáreo: según el dueño, era la cocina)
  const kr = IT.cocinaCasaRun;
  put(g, mk(ctx, PH, 'makeKitchenRun', M, { length: 2.4, uppers: true, sink: true, cooktop: true, oven: true, fridge: true, style: 'oak-white' }), 0.45, y, 16.2 + 0.31, FACE.S);
  put(g, mk(ctx, PH, 'makeDiningSet', M, { w: 0.9, d: 0.9, chairs: 2, round: true }), IT.comedorCasa.x, y, IT.comedorCasa.z, Math.PI / 2);
  put(g, mk(ctx, PH, 'makePendantCluster', M, { count: 3, drop: 0.8, spread: 0.3 }), IT.comedorCasa.x, H.back, IT.comedorCasa.z);
  put(g, mk(ctx, PH, 'makeWallArt', M, { w: 0.9, h: 0.6, seed: 6 }), IT.comedorCasa.x, 1.6, 19.09, FACE.N);
  put(g, mk(ctx, PH, 'makePlantModern', M, { type: 'olivo', h: 1.3, seed: 7 }), 2.15, y, 18.62);
  C.push({ x0: -0.75, z0: 16.2, x1: 1.65, z1: 16.82 }, { x0: 0.15, z0: 17.55, x1: 1.35, z1: 18.75 });
  point(ctx, 'proposal', IT.comedorCasa.x, 1.85, IT.comedorCasa.z, { base: 2.0, dist: 5, day: 0.3 });

  // ---- dormitorio 2 (la pieza chica, detrás de la cocina): cama, placard bajo la ventana alta
  const b2p = IT.camaDorm2;
  put(g, mk(ctx, PH, 'makeRug', M, { w: 2.2, d: 1.6, color: '#d2c4ae' }), b2p.x, y, 20.6);
  put(g, mk(ctx, PH, 'makeBed', M, { size: 'double', headboard: 'oak', color: '#ebe6dc', throwColor: '#7d8b6a', seed: 14 }), b2p.x, y, b2p.z, FACE.S);
  const nsP = mk(ctx, PH, 'makeNightstand', M, { lamp: true });
  put(g, nsP, b2p.x - 1.03, y, 19.5, FACE.S);
  put(g, mk(ctx, PH, 'makeNightstand', M, { lamp: true }), b2p.x + 1.03, y, 19.5, FACE.S);
  put(g, mk(ctx, PH, 'makeWardrobe', M, { w: 1.9, h: 1.42, d: 0.55, doors: 'sliding' }), 1.25, y, 22.225 - 0.28, FACE.N);
  put(g, mk(ctx, PH, 'makeArmchair', M, { color: '#b8875a', seed: 15 }), 2.0, y, 21.0, FACE.O);
  C.push({ x0: b2p.x - 0.75, z0: 19.25, x1: b2p.x + 0.75, z1: 21.25 }, { x0: 0.3, z0: 21.67, x1: 2.2, z1: 22.22 });
  point(ctx, 'proposal', 0.6, 2.4, 20.6, { base: 1.0, dist: 5, day: 0.2 });

  // ---- dormitorio 1 (ex cuarto rojo)
  const b1 = IT.camaDorm1;
  put(g, mk(ctx, PH, 'makeRug', M, { w: 2.4, d: 1.8, color: '#c9b8a3' }), b1.x, y, 20.7);
  put(g, mk(ctx, PH, 'makeBed', M, { size: 'queen', headboard: 'upholstered', color: '#ebe6dc', throwColor: '#8c5a3c', seed: 9 }), b1.x, y, b1.z, FACE.S);
  const ns = mk(ctx, PH, 'makeNightstand', M, { lamp: true });
  put(g, ns, b1.x - 1.14, y, 19.5, FACE.S);
  put(g, mk(ctx, PH, 'makeNightstand', M, { lamp: true }), b1.x + 1.14, y, 19.5, FACE.S);
  put(g, mk(ctx, PH, 'makeWardrobe', M, { w: 1.6, h: 2.4, d: 0.6, doors: 'sliding' }), IT.placardDorm1.x, y, IT.placardDorm1.z, FACE.E);
  put(g, mk(ctx, PH, 'makeArmchair', M, { color: '#b8875a', seed: 10 }), -4.48, y, 21.75, FACE.E);
  put(g, mk(ctx, PH, 'makeCurtain', M, { w: 1.5, h: 1.55, color: '#e8e0d2' }), -3.3, 2.2, 22.10, FACE.N);
  C.push({ x0: b1.x - 0.85, z0: 19.25, x1: b1.x + 0.85, z1: 21.4 }, { x0: -5.55, z0: 20.6, x1: -4.95, z1: 22.2 });
  point(ctx, 'proposal', b1.x, 2.4, 20.9, { base: 1.0, dist: 5, day: 0.2 });

  // ---- vestidor y lavadero
  {
    const V = new Batcher();
    const wm = flat(0xf3f3f0, { rough: 0.35 }), dark = flat(0x1e2226, { rough: 0.2, metal: 0.3 });
    for (const x0 of [-5.45, -4.82]) {
      V.box(wm, x0, y, 16.25, x0 + 0.6, y + 0.85, 16.85);
      V.add(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 24).rotateX(Math.PI / 2).translate(x0 + 0.3, y + 0.45, 16.86), dark);
    }
    V.box(M.woodRustic, -5.5, 1.55, 16.25, -4.2, 1.58, 16.6); V.box(M.woodRustic, -5.5, 1.95, 16.25, -4.2, 1.98, 16.6);
    g.add(V.build('lavadero'));
    put(g, mk(ctx, PH, 'makeWardrobe', M, { w: 1.4, h: 2.4, d: 0.6, doors: 'hinged' }), -5.25, y, 18.25, FACE.E);
    C.push({ x0: -5.5, z0: 16.25, x1: -4.2, z1: 16.85 }, { x0: -5.55, z0: 17.55, x1: -4.95, z1: 18.95 });
  }
  // ---- baño principal (el existente, renovado: mismas ubicaciones)
  put(g, mk(ctx, PH, 'makeVanity', M, { w: 0.8, mirror: true }), -1.6, y, 18.3 - 0.25, FACE.N);
  put(g, mk(ctx, PH, 'makeToilet', M), -2.6, y, 16.2 + 0.32, FACE.S);
  put(g, mk(ctx, PH, 'makeShower', M, { w: 1.1, d: 0.85, screen: true }), -3.5, y, 17.25, FACE.E);
  put(g, makeBidet(M), -2.375, y, 18.3 - 0.29, FACE.N);
  // ---- entrada desde el patio
  put(g, mk(ctx, PH, 'makeMirror', M, { w: 0.6, h: 1.6 }), -0.64, 0.95, 21.6, FACE.O);
  put(g, mk(ctx, PH, 'makePlantModern', M, { type: 'pothos', h: 0.8, seed: 11 }), -0.3, 0.05, 22.75);

  // ---- casita: dormitorio 2, baño compartido y dormitorio 3
  const yc = 0.08;
  const b2 = IT.camaDorm3, es = IT.estudioSofa;
  put(g, mk(ctx, PH, 'makeRug', M, { w: 2.2, d: 1.6, color: '#cfc3b0' }), b2.x, yc, 27.9);
  put(g, mk(ctx, PH, 'makeBed', M, { size: 'double', headboard: 'oak', color: '#e7e2d8', throwColor: '#6f7f63', seed: 12 }), b2.x, yc, b2.z, FACE.N);
  const ns2 = mk(ctx, PH, 'makeNightstand', M, { lamp: true });
  put(g, ns2, b2.x - 1.0, yc, 29.15, FACE.N);
  put(g, mk(ctx, PH, 'makeNightstand', M, { lamp: true }), b2.x + 1.0, yc, 29.15, FACE.N);
  put(g, mk(ctx, PH, 'makeWardrobe', M, { w: 1.4, h: 2.3, d: 0.6, doors: 'sliding' }), -5.25, yc, 27.75, FACE.E);
  put(g, mk(ctx, PH, 'makeDesk', M, { w: 1.0, chair: true }), -3.0, yc, 26.2, FACE.S);
  // estudio / sala de juegos: sofá cama, escritorio bajo el ventanal y biblioteca
  put(g, mk(ctx, PH, 'makeRug', M, { w: 2.4, d: 1.7, color: '#c4b59e', pattern: 'berber' }), es.x, yc, 27.9);
  put(g, mk(ctx, PH, 'makeSofa', M, { w: es.w, d: es.d, color: '#8f9a84', seed: 13 }), es.x, yc, es.z, FACE.N);
  put(g, mk(ctx, PH, 'makeCoffeeTable', M, { w: 0.9, d: 0.5, style: 'oak' }), es.x, yc, 27.75);
  put(g, mk(ctx, PH, 'makeDesk', M, { w: 1.2, chair: true }), 3.72, yc, 27.0, FACE.O);
  put(g, mk(ctx, PH, 'makeBookshelf', M, { w: 1.2, h: 2.0 }), 0.42, yc, 27.45, FACE.E);
  const ns3 = mk(ctx, PH, 'makeFloorLamp', M, { seed: 16 });
  put(g, ns3, 3.75, yc, 29.1);
  put(g, mk(ctx, PH, 'makeVanity', M, { w: 0.9, mirror: true }), -0.78, yc, 25.775 + 0.25, FACE.S);
  put(g, mk(ctx, PH, 'makeToilet', M), -1.3, yc, 27.6, FACE.E);
  put(g, mk(ctx, PH, 'makeShower', M, { w: 1.5, d: 0.9, screen: true }), -0.78, yc, 29.425 - 0.45, FACE.N);
  C.push({ x0: b2.x - 0.75, z0: 27.4, x1: b2.x + 0.75, z1: 29.43 }, { x0: es.x - es.w / 2, z0: es.z - es.d / 2, x1: es.x + es.w / 2, z1: es.z + es.d / 2 });
  point(ctx, 'proposal', b2.x, 2.3, 27.4, { base: 0.9, dist: 5, day: 0.2 });
  point(ctx, 'proposal', es.x, 2.3, 27.6, { base: 0.9, dist: 5, day: 0.2 });

  // ---- patio central: deck, maceteros, olivo, jardín vertical, mesa y guirnaldas
  put(g, mk(ctx, PO, 'makePlanter', M, { w: 2.9, d: 0.4, h: 0.45, seed: 14 }), -1.85, 0.05, 24.9);
  put(g, mk(ctx, PO, 'makePlanter', M, { w: 2.3, d: 0.4, h: 0.45, seed: 15 }), 2.75, 0.05, 24.9);
  put(g, mk(ctx, PO, 'makePottedPlant', M, { type: 'olivo', h: 1.8, seed: 16 }), -4.95, 0.05, 24.1);
  put(g, mk(ctx, PO, 'makeGreenWall', M, { w: 2.5, h: 2.3, seed: 17 }), -5.46, 1.2, 23.8, FACE.E);
  put(g, mk(ctx, PO, 'makeTable', M, { size: 0.8, round: true, h: 0.74, top: 'woodDark' }), 2.75, 0.085, 23.75);
  for (const [dz, r, s] of [[-0.62, FACE.S, 120], [0.62, FACE.N, 121]]) put(g, mk(ctx, PO, 'makeChair', M, { style: 'bistro', seed: s }), 2.75, 0.085, 23.75 + dz, r);
  C.push({ x0: 2.2, z0: 23.05, x1: 3.3, z1: 24.45 }, { x0: -3.3, z0: 24.7, x1: -0.4, z1: 25.1 }, { x0: 1.6, z0: 24.7, x1: 3.9, z1: 25.1 });
  for (const pts of [[[-5.3, 2.6, 22.55], [-0.2, 2.45, 25.45]], [[0.4, 2.6, 22.55], [5.3, 2.45, 25.45]], [[-5.3, 2.5, 25.45], [5.3, 2.6, 22.55]]]) g.add(mk(ctx, PO, 'makeStringLights', M, { points: pts, sag: 0.3, spacing: 0.45, color: '#ffb46b', seed: 71 }));
  point(ctx, 'proposal', 0.6, 2.2, 24.0, { base: 2.6, dist: 8, day: 0.1 });

  // ---- quincho: parrilla de ladrillo + mesa larga (el horno queda)
  {
    const Q = new Batcher();
    const x0 = -4.6, x1 = -2.3, z0 = 29.68, z1 = 30.45;
    Q.box(M.brickExposed, x0, 0.05, z0, x1, 0.9, z1);
    Q.box(M.concreteSmooth, x0 - 0.05, 0.9, z0, x1 + 0.05, 0.96, z1 + 0.05);
    Q.box(M.brickExposed, x0 + 0.6, 0.96, z0, x1 - 0.1, 1.05, z0 + 0.12);
    Q.box(steel, x0 + 0.6, 1.02, z0 + 0.15, x1 - 0.15, 1.04, z1 - 0.05);
    Q.box(M.brickExposed, x0 + 0.55, 0.96, z0, x0 + 0.6, 1.9, z1);
    Q.box(M.brickExposed, x1 - 0.1, 0.96, z0, x1 - 0.05, 1.9, z1);
    Q.add(beamGeo([x0 + 0.55, 1.9, (z0 + z1) / 2], [x1 - 0.05, 1.9, (z0 + z1) / 2], z1 - z0, 0.08), steel);
    Q.box(steel, (x0 + x1) / 2 - 0.15, 1.95, z0 + 0.05, (x0 + x1) / 2 + 0.25, 2.55, z0 + 0.35);
    g.add(Q.build('parrilla'));
    C.push({ x0, z0, x1, z1 });
    const hq = IT.hamacaQuincho;
    const ham = mk(ctx, ctx.PP || {}, 'makeHammock', M, { span: hq.w, sag: 0.55, seed: 61 });
    put(g, ham, hq.x, 0.05, hq.z);
    ham.userData.noMerge = true;
    if (typeof ham.userData.update === 'function') ctx.animators.push((t) => ham.userData.update(t));
    for (const [x, z] of [[-1.45, 31.0], [0.2, 30.4]]) put(g, mk(ctx, ctx.PP || {}, 'makeSideTable', M, { r: 0.24, h: 0.45, style: 'wood' }), x, 0.05, z);
    for (const [x, z, r, s2] of [[-0.85, 30.5, FACE.O, 135], [-0.15, 31.0, FACE.O + 0.4, 136]]) put(g, mk(ctx, PO, 'makeChair', M, { style: 'bistro', seed: s2 }), x, 0.05, z, r);
    put(g, mk(ctx, PO, 'makePendantLamp', M, { cord: 0.45, shade: 'dome', seed: 134 }), -0.7, 2.45, 30.62);
    point(ctx, 'proposal', -0.7, 1.9, 30.62, { base: 2.0, dist: 6, day: 0.1 });
  }
}

// =====================================================================
// ETAPA 2: pileta, jardín, dúplex del fondo y departamento arriba del negocio
// =====================================================================
export function buildStage2(ctx) {
  const { M, PO, PS, engine } = ctx;
  const PH = ctx.PH || {}, PP = ctx.PP || {};
  const g = new THREE.Group(); g.name = 'etapa2';
  const B = new Batcher();
  const C = ctx.colliders.stage2 || (ctx.colliders.stage2 = []);
  const steel = M.steelBlack;
  ctx.animators = ctx.animators || [];
  const v = 'stage2';

  // ---------- jardín: pasto con el hueco de la pileta y el nogal podado del lado del dúplex
  const pool = ZP.pileta, cop = 0.4;
  const hole = { x0: pool.x0 - cop, x1: pool.x1 + cop, z0: pool.z0 - cop, z1: pool.z1 + cop };
  floorWithHole(B, M.grass, { x0: -5.55, x1: 5.55, z0: 31.5, z1: 47.8 }, hole, 0.02, 0.04);
  floorWithHole(B, M.porcellanatoExt, { x0: -5.2, x1: 4.6, z0: 32.2, z1: 39.1 }, hole, 0.03, 0.02);   // solado alrededor
  floorBox(B, M.porcellanatoExt, -5.55, 31.5, 5.55, 32.2, 0.03, 0.02);                               // frente del quincho
  if (ctx.treeMain) { const t = ctx.treeMain.clone(); t.scale.set(1, 1, 0.49); t.visible = true; g.add(t); }

  // ---------- pileta 7 × 3,5 antes del nogal
  {
    const P = mk(ctx, PP, 'makePool', M, { w: pool.x1 - pool.x0, d: pool.z1 - pool.z0, depthShallow: 1.1, depthDeep: 1.6, coping: cop, steps: 'roman', seed: 31 });
    put(g, P, (pool.x0 + pool.x1) / 2, 0, (pool.z0 + pool.z1) / 2);
    P.userData.noMerge = true;
    for (const o of [].concat(P.userData.noAO || [])) ctx.transparent.push(o);   // el agua fuera del AO
    if (typeof P.userData.update === 'function') ctx.animators.push((t) => P.userData.update(t));
    lightsFrom(ctx, P, v, { max: 1, base: 2.2, day: 0 });
    C.push({ x0: pool.x0, z0: pool.z0, x1: pool.x1, z1: pool.z1 });
    // deck de madera con reposeras y sombrilla
    put(g, mk(ctx, PP, 'makeDeck', M, { w: 6.4, d: 1.75, h: 0.05, seed: 32 }), -0.8, 0.03, 38.2);
    for (const x of [-3.0, -1.75, -0.5]) put(g, mk(ctx, PP, 'makeSunLounger', M, { seed: 33 + x }), x, 0.08, 38.2, FACE.N);
    put(g, mk(ctx, PP, 'makeParasol', M, { r: 1.4, open: true }), 0.9, 0.08, 38.25);
    put(g, mk(ctx, PP, 'makeOutdoorShower', M), 4.15, 0.03, 32.75, FACE.O);
    for (const [x, z, w] of [[-4.95, 33.3, 0.6], [-4.95, 37.6, 1.8]]) put(g, mk(ctx, PP, 'makeTallGrasses', M, { w, d: 0.35, seed: 40 + z }), x, 0.03, z, FACE.E);
    for (const [x, z] of [[4.75, 34.0], [4.75, 37.6], [-4.9, 32.4], [4.75, 42.6], [-4.6, 42.6]]) put(g, mk(ctx, PP, 'makeBollardLight', M, { h: 0.6 }), x, 0.03, z);
    put(g, mk(ctx, PP, 'makeSteppingStones', M, { points: [[3.95, 39.6], [4.15, 40.35], [3.95, 41.1], [4.15, 41.85], [3.95, 42.6]], size: 0.55, seed: 44 }), 0, 0.02, 0);
    // hamacas paraguayas: del nogal a un poste, y otra con soporte de madera; mesitas al lado
    const nzT = EXISTING.features.find((f) => f.id === 'nogal');
    const postP = [-1.45, 40.55];
    const dx = postP[0] - nzT.x, dz = postP[1] - nzT.z, span = Math.hypot(dx, dz) - 0.3;
    const h1 = mk(ctx, PP, 'makeHammock', M, { span, sag: 0.6, seed: 62 });
    put(g, h1, (postP[0] + nzT.x) / 2, 0.02, (postP[1] + nzT.z) / 2, Math.atan2(-dz, dx));
    h1.userData.noMerge = true;
    if (typeof h1.userData.update === 'function') ctx.animators.push((t) => h1.userData.update(t + 1.3));
    B.box(M.woodRustic, postP[0] - 0.07, 0, postP[1] - 0.07, postP[0] + 0.07, 2.1, postP[1] + 0.07);
    const hs = IT.hamacaPie;
    const h2 = mk(ctx, PP, 'makeHammockStand', M, { span: hs.w, seed: 63 });
    put(g, h2, hs.x, 0.02, hs.z + 0.35);
    h2.userData.noMerge = true;
    for (const [x, z] of [[0.95, 41.95], [-1.2, 42.3], [-2.375, 38.6], [0.35, 38.75]]) put(g, mk(ctx, PP, 'makeSideTable', M, { r: 0.22, h: 0.45, style: x > 0 ? 'concrete' : 'wood' }), x, 0.04, z);
    C.push({ x0: postP[0] - 0.1, z0: postP[1] - 0.1, x1: postP[0] + 0.1, z1: postP[1] + 0.1 }, { x0: hs.x - hs.w / 2, z0: hs.z - 0.3, x1: hs.x + hs.w / 2, z1: hs.z + 1.0 });
    // cascadita de piedra en la cabecera oeste de la pileta (el agua cae hacia adentro)
    const cf = mk(ctx, PP, 'makeWaterfall', M, { w: 1.6, h: 1.0, style: 'stone', seed: 64 });
    put(g, cf, pool.x0 - cop / 2, 0, (pool.z0 + pool.z1) / 2, FACE.E);
    cf.userData.noMerge = true;
    if (typeof cf.userData.update === 'function') ctx.animators.push((t) => cf.userData.update(t));
    lightsFrom(ctx, cf, v, { max: 1, base: 1.4, day: 0 });
    const sp = mk(ctx, PP, 'makeGardenSpot', M);
    put(g, sp, 2.7, 0.02, 40.6);
    const nz = EXISTING.features.find((f) => f.id === 'nogal');
    const up = new THREE.SpotLight(0xffd7a0, 1, 14, 0.75, 0.6, 2);
    up.position.set(2.7, 0.25, 40.6); up.target.position.set(nz.x, 6, nz.z); up.target.updateMatrixWorld();
    engine.addLight(up, { variant: v, base: 9, day: 0, night: 1 });

  }

  // ---------- DÚPLEX de 2 dormitorios atrás del nogal (PB: living-comedor-cocina; PA: 2 dormitorios + baño)
  {
    const D0 = 43.4, D1 = 47.62, Y1 = H.duplex1, HU = H.duplexH, top = Y1 + HU;
    const U = PROPOSAL.upper.duplex;
    const render = M.paintWarmWhite;
    // muros propios (más altos que las medianeras) y fondo
    B.box(render, -5.55, 0, D0, -5.4, top + 0.45, 47.78); B.box(render, 5.4, 0, D0, 5.55, top + 0.45, 47.78);
    B.box(render, -5.55, 0, D1, 5.55, top + 0.45, 47.78);
    C.push({ x0: -5.55, z0: D0, x1: -5.4, z1: 47.78 }, { x0: 5.4, z0: D0, x1: 5.55, z1: 47.78 });
    // planta baja
    floorBox(B, M.porcellanatoKitchen, -5.4, D0, 5.4, D1, FLOOR_IN);
    const pbWalls = PROPOSAL.walls.filter((w) => w.stage === 2 && w.id !== 'duplexN');
    wallsWithOpenings(ctx, g, B, pbWalls, { mat: render, frame: steel, door: M.woodDoor, colliders: C });
    buildWall(B, PW.duplexN, render, C);   // el frente vidriado se arma aparte: su carpintería con puertas va una sola vez (abajo)
    // la carpintería de la PB lleva puertas corredizas
    for (const o of PW.duplexN.openings) storefront(ctx, g, PW.duplexN, o, steel, { mullion: 1.3, doors: [{ x0: -0.6, x1: 0.6, open: 0, inward: 1, double: true }] });
    // planta alta en su propio grupo: en "sin techo" se oculta para ver la planta baja desde arriba
    const upD = new THREE.Group(); upD.name = 'duplex-planta-alta';
    const BU = new Batcher();
    // losa entre plantas (con el hueco de la caracol) + terraza adelante bajo el nogal
    const sp = U.spiral, sh = { x0: sp.x - sp.r - 0.03, x1: sp.x + sp.r + 0.03, z0: 44.68, z1: 46.02 };
    floorWithHole(BU, M.concreteSmooth, { x0: -5.55, x1: 5.55, z0: D0, z1: D1 }, sh, Y1, 0.2);
    floorWithHole(BU, render, { x0: -5.4, x1: 5.4, z0: D0 + 0.12, z1: D1 }, sh, Y1 - 0.2, 0.02);
    floorBox(BU, M.woodSlats, -5.4, D0 + 0.02, 5.4, U.z0, Y1 + 0.03, 0.03);
    // planta alta: frente retirado con puertas-ventana a la terraza, tabiques y baño
    const front = { id: 'dupFrenteAlto', a: [-5.4, U.z0], b: [5.4, U.z0], h: HU, t: 0.15, y0: Y1, openings: [
      { at: 0.8, w: 2.3, h: 2.25, sill: 0, type: 'glass', glassDoor: true, maxOpen: 0.75 },
      { at: 4.6, w: 1.6, h: 1.6, sill: 0.65, type: 'window' },
      { at: 7.7, w: 2.3, h: 2.25, sill: 0, type: 'glass', glassDoor: true, maxOpen: 0.75 },
    ] };
    const inner = [
      { id: 'dupTabA', a: [-1.24, U.z0 + 0.08], b: [-1.24, D1], h: HU, t: 0.12, y0: Y1, openings: [{ at: 0.45, w: 0.8, h: 2.05, sill: 0, type: 'door', open: 0.55, inward: -1 }] },
      { id: 'dupTabB', a: [1.24, U.z0 + 0.08], b: [1.24, D1], h: HU, t: 0.12, y0: Y1, openings: [{ at: 0.45, w: 0.8, h: 2.05, sill: 0, type: 'door', open: 0.55, inward: 1 }] },
      { id: 'dupBanio', a: [-1.18, 46.08], b: [1.18, 46.08], h: HU, t: 0.12, y0: Y1, openings: [{ at: 0.85, w: 0.7, h: 2.05, sill: 0, type: 'door', open: 0.4, inward: 1 }] },
    ];
    wallsWithOpenings(ctx, upD, BU, [front], { mat: render, frame: steel, door: M.woodDoor });
    skin(BU, M.woodSlats, front, -1, { thick: 0.03 });
    wallsWithOpenings(ctx, upD, BU, inner, { mat: render, frame: steel, door: M.woodDoor });
    for (const r of U.rooms) floorBox(BU, M[r.floor] || M.woodRustic, r.x0 + 0.06, r.z0 + 0.08, r.x1 - 0.06, r.z1, Y1 + 0.025, 0.025);
    // techo con parapeto y cielorraso (se ocultan en "sin techo")
    const R = new Batcher();
    R.box(M.concreteSmooth, -5.55, top, U.z0 - 0.15, 5.55, top + 0.2, 47.78);
    R.box(render, -5.55, top + 0.2, U.z0 - 0.15, 5.55, top + 0.45, U.z0);
    R.box(render, -5.4, top - 0.02, U.z0, 5.4, top, D1);
    const roof = R.build('techo-duplex'); roof.userData.cut = true; ctx.cut.push(roof); g.add(roof);
    // baranda de vidrio de la terraza alta
    put(upD, mk(ctx, PH, 'makeRailing', M, { length: 10.7, h: 1.0, style: 'glass' }), 0, Y1 + 0.03, D0 + 0.08);
    // escalera caracol
    put(g, makeSpiralStair(M, { r: sp.r, rise: Y1, steps: 16, turns: 0.85 }), sp.x, FLOOR_IN, sp.z);
    C.push({ x0: sp.x - sp.r, z0: sp.z - sp.r, x1: sp.x + sp.r, z1: sp.z + sp.r });
    // ---- muebles PB
    const ck = IT.cocinaDuplex;
    put(g, mk(ctx, PH, 'makeKitchenRun', M, { length: ck.w, uppers: true, sink: true, cooktop: true, oven: true, fridge: true, style: 'black-oak' }), ck.x, FLOOR_IN, D1 - 0.33, FACE.N);
    put(g, mk(ctx, PH, 'makeDiningSet', M, { w: 1.6, d: 0.9, chairs: 6 }), IT.comedorDuplex.x, FLOOR_IN, IT.comedorDuplex.z);
    put(g, mk(ctx, PH, 'makePendantCluster', M, { count: 3, drop: 0.95, spread: 0.5 }), IT.comedorDuplex.x, Y1 - 0.2, IT.comedorDuplex.z);
    const lvd = IT.livingDuplex;
    put(g, mk(ctx, PH, 'makeRug', M, { w: 2.6, d: 1.9, color: '#d3c7b4', pattern: 'berber' }), lvd.x, FLOOR_IN, 45.05);
    put(g, mk(ctx, PH, 'makeSofa', M, { w: lvd.w, d: lvd.d, color: '#b9ad9a', seed: 21 }), lvd.x, FLOOR_IN, lvd.z, FACE.N);
    put(g, mk(ctx, PH, 'makeCoffeeTable', M, { w: 1.1, d: 0.6, style: 'marble' }), lvd.x, FLOOR_IN, 44.75);
    put(g, mk(ctx, PH, 'makeArmchair', M, { color: '#a65a3a', seed: 22 }), 4.7, FLOOR_IN, 44.5, FACE.O);
    put(g, mk(ctx, PH, 'makePlantModern', M, { type: 'ficus', h: 1.6, seed: 23 }), -5.05, FLOOR_IN, 43.8);
    put(g, mk(ctx, PH, 'makeToilet', M), 4.9, FLOOR_IN, D1 - 0.32, FACE.N);
    put(g, mk(ctx, PH, 'makeVanity', M, { w: 0.6, mirror: true }), 5.15, FLOOR_IN, 46.6, FACE.O);
    C.push({ x0: ck.x - ck.w / 2, z0: D1 - 0.65, x1: ck.x + ck.w / 2, z1: D1 }, { x0: -4.4, z0: 44.75, x1: -2.4, z1: 46.05 }, { x0: lvd.x - 1.2, z0: lvd.z - 0.48, x1: lvd.x + 1.2, z1: lvd.z + 0.48 });
    point(ctx, v, IT.comedorDuplex.x, 2.0, IT.comedorDuplex.z, { base: 2.2, dist: 6, day: 0.3 });
    // ---- muebles PA
    const ya = Y1 + 0.05;
    for (const [bx, seed, thr] of [[-3.4, 24, '#6f7f63'], [3.4, 25, '#8c5a3c']]) {
      put(upD, mk(ctx, PH, 'makeBed', M, { size: 'queen', headboard: 'upholstered', color: '#ebe6dc', throwColor: thr, seed }), bx, ya, D1 - 1.09, FACE.N);
      put(upD, mk(ctx, PH, 'makeNightstand', M, { lamp: true }), bx - 1.15, ya, D1 - 0.25, FACE.N);
      put(upD, mk(ctx, PH, 'makeNightstand', M, { lamp: true }), bx + 1.15, ya, D1 - 0.25, FACE.N);
    }
    put(upD, mk(ctx, PH, 'makeWardrobe', M, { w: 1.3, h: 2.3, d: 0.6, doors: 'sliding' }), -5.1, ya, 45.45, FACE.E);
    put(upD, mk(ctx, PH, 'makeDesk', M, { w: 1.1, chair: true }), 5.05, ya, 45.3, FACE.O);
    put(upD, mk(ctx, PH, 'makeShower', M, { w: 1.0, d: 0.85, screen: true }), -0.6, ya, D1 - 0.43, FACE.N);
    put(upD, mk(ctx, PH, 'makeVanity', M, { w: 0.7, mirror: true }), 0.65, ya, D1 - 0.25, FACE.N);
    put(upD, mk(ctx, PH, 'makeToilet', M), 0.8, ya, 46.55, FACE.O);
    for (const x of [-4.95, 4.95]) put(upD, mk(ctx, PO, 'makePottedPlant', M, { type: 'olivo', h: 1.3, seed: 26 + x }), x, Y1 + 0.03, 43.95);
    point(ctx, v, 0, Y1 + 2.2, 45.35, { base: 1.2, dist: 6, day: 0.2 });
    upD.add(BU.build('duplex-alta'));
    mergeStatic(upD, 'duplex-alta-fusion');
    upD.userData.cut = true; ctx.cut.push(upD); g.add(upD);
  }

  // ---------- DEPARTAMENTO arriba del negocio (parte de atrás) + escalera + terraza sobre la casa
  {
    const U = PROPOSAL.upper.depto;
    const y0 = U.y0, hU = U.h, top = y0 + hU;
    const render = M.paintWarmWhite;
    // todo lo que está en el piso de arriba va en su propio grupo (se oculta en "sin techo")
    const upA = new THREE.Group(); upA.name = 'depto-planta-alta';
    const BA = new Batcher();
    // losa con el hueco de la escalera
    floorWithHole(BA, M.concreteSmooth, { x0: -5.55, x1: 5.55, z0: U.z0, z1: U.z1 }, U.stairwell, y0, 0.2);
    for (const r of U.rooms) floorBox(BA, M[r.floor] || M.woodRustic, r.x0 + 0.06, r.z0 + 0.06, r.x1 - 0.06, r.z1 - 0.06, y0 + 0.025, 0.025);
    // muros exteriores e interiores
    const ext = [
      { id: 'dN', a: [-5.62, U.z0], b: [5.62, U.z0], h: hU, t: 0.2, y0, openings: [
        { at: 1.0, w: 1.8, h: 1.2, sill: 1.15, type: 'window' },
        { at: 4.35, w: 0.9, h: 0.45, sill: 2.0, type: 'window' },
        { at: 7.1, w: 1.9, h: 1.2, sill: 1.15, type: 'window' },
      ] },
      { id: 'dS', a: [-5.62, U.z1], b: [5.62, U.z1], h: hU, t: 0.2, y0, openings: [
        { at: 0.62, w: 4.4, h: 2.3, sill: 0, type: 'glass', glassDoor: true },
        { at: 5.9, w: 3.9, h: 2.3, sill: 0, type: 'glass', glassDoor: true },
        { at: 10.12, w: 1.0, h: 2.3, sill: 0, type: 'pass' },
      ] },
      { id: 'dO', a: [-5.62, U.z0], b: [-5.62, U.z1], h: hU, t: 0.15, y0, openings: [] },
      { id: 'dE', a: [5.62, U.z0], b: [5.62, U.z1], h: hU, t: 0.15, y0, openings: [] },
    ];
    const inner = [
      { id: 'dTab', a: [-5.55, 12.6], b: [4.4, 12.6], h: hU, t: 0.12, y0, openings: [
        { at: 2.45, w: 0.8, h: 2.05, sill: 0, type: 'door', open: 0.5, inward: -1 },
        { at: 4.35, w: 0.7, h: 2.05, sill: 0, type: 'door', open: 0.3, inward: -1 },
        { at: 6.45, w: 0.8, h: 2.05, sill: 0, type: 'door', open: 0.6, inward: -1, hinge: 1 },
      ] },
      { id: 'dTabA', a: [-1.89, U.z0 + 0.1], b: [-1.89, 12.54], h: hU, t: 0.12, y0, openings: [] },
      { id: 'dTabB', a: [0.48, U.z0 + 0.1], b: [0.48, 12.54], h: hU, t: 0.12, y0, openings: [] },
      { id: 'dTabE', a: [4.4, U.z0 + 0.1], b: [4.4, U.z1 - 0.1], h: hU, t: 0.12, y0, openings: [{ at: 0.75, w: 0.8, h: 2.05, sill: 0, type: 'door', open: 0.4, inward: -1 }] },
      { id: 'dTabEsc', a: [4.46, 11.25], b: [5.55, 11.25], h: hU, t: 0.1, y0, openings: [] },
    ];
    wallsWithOpenings(ctx, upA, BA, ext, { mat: render, frame: steel, door: M.woodDoor });
    wallsWithOpenings(ctx, upA, BA, inner, { mat: render, frame: steel, door: M.woodDoor });
    skin(BA, M.woodSlats, ext[1], +1, { thick: 0.03 });     // frente a la terraza revestido en listones
    // techo, alero sobre el porche de llegada y cielorraso (se ocultan en "sin techo")
    const R = new Batcher();
    R.box(M.concreteSmooth, -5.65, top, U.z0 - 0.15, 5.65, top + 0.2, 17.35);
    R.box(render, -5.65, top + 0.2, U.z0 - 0.15, 5.65, top + 0.5, U.z0 + 0.05);
    R.box(render, -5.65, top + 0.2, 17.2, 5.65, top + 0.5, 17.35);
    R.box(render, -5.55, top - 0.02, U.z0 + 0.1, 5.55, top, U.z1 - 0.1);
    const roof = R.build('techo-depto'); roof.userData.cut = true; ctx.cut.push(roof); g.add(roof);
    // escalera desde el pasillo privado (sube hacia el fondo y llega al porche)
    const st = IT.escaleraDepto;
    const stair = PH.makeStair ? mk(ctx, PH, 'makeStair', M, { width: 1.0, rise: y0 - FLOOR_IN, run: st.d, steps: 19, style: 'floating-oak', railing: 'glass', side: 'left' }) : fallbackStair(M, { width: 1.0, rise: y0 - FLOOR_IN, run: st.d, steps: 19 });
    put(g, stair, st.x, FLOOR_IN, st.z - st.d / 2, FACE.N);
    C.push({ x0: st.x - 0.5, z0: st.z - st.d / 2, x1: st.x + 0.5, z1: st.z + st.d / 2 });
    // terraza del depto sobre la losa de la casa: deck elevado, barandas de vidrio, pérgola y living
    const T = U.terrace;
    BA.box(M.concreteSmooth, -5.55, H.back + 0.22, T.z0, 5.55, y0 - 0.03, T.z1);
    floorBox(BA, M.woodSlats, T.x0, T.z0, T.x1, T.z1, y0, 0.03);
    put(upA, mk(ctx, PH, 'makeRailing', M, { length: T.x1 - T.x0, h: 1.0, style: 'glass' }), 0, y0, T.z1 - 0.05);
    for (const x of [T.x0 + 0.05, T.x1 - 0.05]) put(upA, mk(ctx, PH, 'makeRailing', M, { length: T.z1 - T.z0 - 0.17, h: 1.0, style: 'glass' }), x, y0, (T.z0 + T.z1) / 2 + 0.035, Math.PI / 2);
    put(upA, mk(ctx, PP, 'makePergola', M, { w: 4.0, d: 3.0, h: 2.5, slats: true }), -2.7, y0, 19.9);
    put(upA, mk(ctx, PO, 'makeTable', M, { size: 0.7, round: true, h: 0.74, top: 'woodDark' }), -2.7, y0, 19.9);
    for (const [dx, r, s2] of [[-0.62, FACE.E, 140], [0.62, FACE.O, 141]]) put(upA, mk(ctx, PO, 'makeChair', M, { style: 'bistro', seed: s2 }), -2.7 + dx, y0, 19.9, r);
    put(upA, mk(ctx, PP, 'makeOutdoorLounge', M, { seed: 35 }), 2.6, y0, 19.9);
    for (const x of [-4.9, -0.4, 4.9]) put(upA, mk(ctx, PH, 'makePlantModern', M, { type: x > 0 ? 'olivo' : 'strelitzia', h: 1.3, seed: 50 + x }), x, y0, 22.0);
    // ---- muebles
    const yy = y0 + 0.05;
    put(upA, mk(ctx, PH, 'makeBed', M, { size: 'queen', headboard: 'oak', color: '#ece7dd', throwColor: '#7d8b6a', seed: 27 }), -5.55 + 1.08, yy, 10.8, FACE.E);
    put(upA, mk(ctx, PH, 'makeNightstand', M, { lamp: true }), -5.3, yy, 9.68, FACE.E);
    put(upA, mk(ctx, PH, 'makeNightstand', M, { lamp: true }), -5.3, yy, 11.92, FACE.E);
    put(upA, mk(ctx, PH, 'makeWardrobe', M, { w: 1.4, h: 2.4, d: 0.55, doors: 'sliding' }), -2.23, yy, 9.88, FACE.O);
    put(upA, mk(ctx, PH, 'makeBed', M, { size: 'queen', headboard: 'upholstered', color: '#e9e4da', throwColor: '#a65a3a', seed: 28 }), 2.45, yy, 9.1 + 1.08, FACE.S);
    put(upA, mk(ctx, PH, 'makeNightstand', M, { lamp: true }), 1.31, yy, 9.3, FACE.S);
    put(upA, mk(ctx, PH, 'makeNightstand', M, { lamp: true }), 3.59, yy, 9.3, FACE.S);
    put(upA, mk(ctx, PH, 'makeWardrobe', M, { w: 1.6, h: 2.4, d: 0.55, doors: 'sliding' }), 5.26, yy, 10.1, FACE.O);
    put(upA, mk(ctx, PH, 'makeVanity', M, { w: 0.9, mirror: true }), -0.7, yy, U.z0 + 0.35, FACE.S);
    put(upA, mk(ctx, PH, 'makeToilet', M), 0.15, yy, 10.7, FACE.O);
    put(upA, mk(ctx, PH, 'makeShower', M, { w: 1.2, d: 0.9, screen: true }), -1.25, yy, 11.0, FACE.E);
    put(upA, mk(ctx, PH, 'makeKitchenRun', M, { length: 3.2, uppers: true, sink: true, cooktop: true, oven: true, fridge: true, style: 'oak-white' }), -5.55 + 0.33, yy, 14.43, FACE.E);
    put(upA, mk(ctx, PH, 'makeKitchenIsland', M, { w: 1.8, d: 0.9, stools: 3 }), -3.55, yy, 14.43, FACE.E);
    put(upA, mk(ctx, PH, 'makeDiningSet', M, { w: 1.8, d: 0.9, chairs: 6 }), -0.95, yy, 14.43, Math.PI / 2);
    put(upA, mk(ctx, PH, 'makePendantCluster', M, { count: 3, drop: 0.85, spread: 0.55 }), -0.95, top, 14.43, Math.PI / 2);
    put(upA, mk(ctx, PH, 'makeRug', M, { w: 2.6, d: 2.0, color: '#cdbfaa', pattern: 'berber' }), 2.55, yy, 14.43);
    put(upA, mk(ctx, PH, 'makeSofa', M, { w: 2.4, d: 0.95, lShape: true, chaiseSide: 'right', color: '#c4b8a4', seed: 29 }), 1.75, yy, 14.43, FACE.E);
    put(upA, mk(ctx, PH, 'makeCoffeeTable', M, { w: 1.0, d: 0.6, style: 'oak' }), 3.05, yy, 14.43);
    put(upA, mk(ctx, PH, 'makeTVUnit', M, { w: 1.8, tv: true }), 4.15, yy, 14.43, FACE.O);
    put(upA, mk(ctx, PH, 'makeBookshelf', M, { w: 1.2, h: 2.0 }), 3.6, yy, 12.85, FACE.S);
    point(ctx, v, -0.95, top - 0.9, 14.43, { base: 2.2, dist: 7, day: 0.3 });
    point(ctx, v, 0, y0 + 2.2, 19.6, { base: 2.0, dist: 9, day: 0.05 });
    // guirnaldas en la terraza
    upA.add(mk(ctx, PO, 'makeStringLights', M, { points: [[-5.3, y0 + 2.6, 17.3], [5.3, y0 + 2.4, 22.3]], sag: 0.35, spacing: 0.5, color: '#ffb46b', seed: 72 }));
      upA.add(BA.build('depto-alto'));
    mergeStatic(upA, 'depto-alto-fusion');
    upA.userData.cut = true; ctx.cut.push(upA); g.add(upA);
  }

  g.add(B.build('etapa2'));
  mergeStatic(g, 'etapa2-fusion');
  return g;
}
