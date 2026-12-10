// =====================================================================
// context.js — sólo lo que rodea al local: la cuadra de la calle del frente
// (de la esquina oeste a la esquina este), la vereda de enfrente, linderos con fotos
// reales, árboles, postes, cables, autos estacionados y la parada.
// =====================================================================
import * as THREE from 'three';
import { Batcher, boxMinMax, mesh, rng } from './geom.js';
import { BLOCK, STREET, NEIGHBORS, EXISTING, PROPOSAL } from './layout.js';
import { PUBLIC } from './tour.js';
import { mk, textTexture } from './building.js';

const PALETTE = ['#ece6da', '#e4dccb', '#d9d4c8', '#efe3c2', '#e8c9b0', '#cfd8dc', '#d7c4a8', '#f1efe8', '#c9b9a3', '#e3d5c0', '#d8b49a', '#b9c7c4'];
function put(parent, obj, x, y, z, rot = 0) { obj.position.set(x, y, z); obj.rotation.y = rot; parent.add(obj); return obj; }

/** Texturas de fachadas sacadas de las fotos (si existen). */
export async function loadFacades() {
  if (PUBLIC) return {};   // versión pública: sin fotos reales de los vecinos (se usan fachadas genéricas)
  try {
    const r = await fetch('assets/tex/manifest.json', { cache: 'no-store' });
    if (!r.ok) return {};
    const m = await r.json();
    return m.facades || {};
  } catch { return {}; }
}
function photoPlane(info, w, h) {
  const tex = new THREE.TextureLoader().load(info.file);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.receiveShadow = true;
  return m;
}

/** Casa o local con frente sobre una línea paralela a x. dir = +1: mira al norte (nuestra vereda); -1: mira al sur. */
function house(B, M, r, out, { x0, x1, line, dir, depth, h, shop, color, two, tile }) {
  const paint = M.paint ? M.paint(color) : M.plasterDirty;
  const zA = dir > 0 ? line : line - depth, zB = dir > 0 ? line + depth : line;
  const front = line, out1 = -dir;
  const cs = M.concreteSmooth || paint, stl = M.steelBlack || M.steelGrey;
  B.box(paint, x0, 0, zA, x1, h, zB);
  B.box(cs, x0, 0, Math.min(front, front + out1 * 0.03), x1, 0.45, Math.max(front, front + out1 * 0.03));
  B.box(paint, x0 - 0.02, h - 0.28, Math.min(front, front + out1 * 0.12), x1 + 0.02, h - 0.16, Math.max(front, front + out1 * 0.12));
  B.box(cs, x0 - 0.02, h, Math.min(zA, zB) - 0.02, x1 + 0.02, h + 0.12, Math.max(zA, zB) + 0.02);
  if (two) {
    const bx0 = x0 + 0.8, bx1 = x1 - 0.8;
    B.box(cs, bx0, 3.05, Math.min(front, front + out1 * 0.9), bx1, 3.2, Math.max(front, front + out1 * 0.9));
    for (let x = bx0; x <= bx1; x += 0.12) B.box(stl, x, 3.2, Math.min(front + out1 * 0.86, front + out1 * 0.88), x + 0.015, 4.1, Math.max(front + out1 * 0.86, front + out1 * 0.88));
    B.box(stl, bx0, 4.08, Math.min(front + out1 * 0.85, front + out1 * 0.9), bx1, 4.12, Math.max(front + out1 * 0.85, front + out1 * 0.9));
    B.box(M.woodDoor, (x0 + x1) / 2 - 0.5, 3.2, Math.min(front, front + out1 * 0.02), (x0 + x1) / 2 + 0.5, 5.4, Math.max(front, front + out1 * 0.02));
  }
  if (tile) B.box(M.tejaRoja, x0 - 0.05, h - 0.05, Math.min(front, front + out1 * 0.45), x1 + 0.05, h + 0.25, Math.max(front, front + out1 * 0.45));
  const W = x1 - x0;
  const face = (a, b, y0, y1, mat, d = 0.02) => B.box(mat, x0 + a, y0, Math.min(front, front + out1 * d), x0 + b, y1, Math.max(front, front + out1 * d));
  if (shop) {
    face(0.5, W - 0.5, 0, 2.7, M.rollerShutter, 0.05);
    face(0.4, W - 0.4, 2.75, 3.2, M.paint ? M.paint(['#c62828', '#1d4f91', '#2e7d32', '#f2b705', '#333333'][Math.floor(r() * 5)]) : paint, 0.08);
  } else {
    const door = 0.9 + r() * 0.5;
    face(door, door + 0.95, 0.1, 2.15, M.woodDoor, 0.04);
    face(door - 0.06, door + 1.01, 2.15, 2.22, cs, 0.06);
    const wx = W * 0.5 + r() * 0.4;
    if (wx + 1.5 < W - 0.4) {
      face(wx, wx + 1.5, 0.95, 2.15, M.darkGlass, 0.03);
      face(wx - 0.05, wx + 1.55, 0.88, 0.95, cs, 0.08);
      for (let k = 0.1; k < 1.5; k += 0.14) face(wx + k, wx + k + 0.016, 0.95, 2.15, stl, 0.07);
    }
    if (W > 10.5) face(W - 3.0, W - 0.5, 0, 2.3, r() > 0.5 ? M.steelGrey : M.woodDoor, 0.04);
  }
  if (r() < 0.6) out.tanks.push({ x: (x0 + x1) / 2 + (r() - 0.5) * 2, z: (zA + zB) / 2, y: h + 0.12 });
  if (r() < 0.5) out.yardTrees.push([(x0 + x1) / 2 + (r() - 0.5) * 3, dir > 0 ? zB + 6 + r() * 10 : zA - 6 - r() * 10]);
}

export async function buildContext(ctx) {
  const { M, PO, engine } = ctx;
  const root = new THREE.Group(); root.name = 'barrio';
  const B = new Batcher();
  const r = rng(2026);
  const out = { tanks: [], yardTrees: [] };
  const roadY = -STREET.curbH;
  const XW = BLOCK.streets.W.axis, XE = BLOCK.streets.E.axis;

  // ---------- suelo, calle y veredas
  // suelo general con huecos: boca de la bajada al sótano y vaso de la pileta (Etapa 2)
  {
    const holes = [];
    const bs = EXISTING.zones.find((z) => z.id === 'bajadaSotano');
    if (bs) holes.push({ x0: bs.x0, x1: bs.x1, z0: bs.z0, z1: bs.z1 });
    const pl = PROPOSAL.zones.find((z) => z.id === 'pileta');
    if (pl) holes.push({ x0: pl.x0 - 0.45, x1: pl.x1 + 0.45, z0: pl.z0 - 0.45, z1: pl.z1 + 0.45 });
    const gx = [XW - 40, XE + 40], gz = [-60, 70];
    for (const h of holes) { gx.push(h.x0, h.x1); gz.push(h.z0, h.z1); }
    const xs = [...new Set(gx)].sort((a, b) => a - b), zs = [...new Set(gz)].sort((a, b) => a - b);
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
      const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
      if (holes.some((h) => cx > h.x0 && cx < h.x1 && cz > h.z0 && cz < h.z1)) continue;
      B.box(M.grass, xs[i], roadY - 0.05, zs[j], xs[i + 1], roadY - 0.01, zs[j + 1]);
    }
  }
  B.box(M.roadConcrete, XW - 40, roadY - 0.01, STREET.road.z0, XE + 40, roadY, STREET.road.z1);
  for (const xA of [XW, XE]) B.box(M.asphalt, xA - 3.8, roadY - 0.008, -60, xA + 3.8, roadY + 0.002, 70);
  const swX0 = XW + 3.8, swX1 = XE - 3.8;
  B.box(M.sidewalkTiles, swX0, roadY, STREET.sidewalk.z0, swX1, 0, STREET.sidewalk.z1);
  B.box(M.concreteSmooth, swX0, roadY, STREET.sidewalk.z0, swX1, 0.004, STREET.sidewalk.z0 + 0.14);
  B.box(M.sidewalkTiles, swX0, roadY, STREET.oppSidewalk.z0, swX1, 0, STREET.oppSidewalk.z1);
  B.box(M.concreteSmooth, swX0, roadY, STREET.oppSidewalk.z1 - 0.14, swX1, 0.004, STREET.oppSidewalk.z1);
  for (const xA of [XW, XE]) for (const s of [-1, 1]) {
    const xa = xA + s * 3.8, xb = xA + s * 7.0;
    B.box(M.sidewalkTiles, Math.min(xa, xb), roadY, -45, Math.max(xa, xb), 0, 50);
  }
  B.box(M.curbYellow, 13, roadY, STREET.sidewalk.z0 - 0.02, 27, 0.006, STREET.sidewalk.z0 + 0.12);
  for (const xA of [XW, XE]) for (let k = -4; k <= 4; k++) B.box(M.plasticWhite || M.paintWhite, xA + k * 0.8 - 0.25, roadY + 0.001, STREET.road.z0 + 1.0, xA + k * 0.8 + 0.25, roadY + 0.004, STREET.road.z0 + 3.4);

  // ---------- frentes de nuestra cuadra y la de enfrente
  const facades = await loadFacades();
  const lots = (from, to, line, dir, skip = []) => {
    let s = from;
    while (s < to - 4) {
      let f = 8.66 + r() * 3.5;
      if (to - (s + f) < 6) f = to - s;
      const a = s, b = s + f; s = b;
      if (skip.some(([k0, k1]) => b > k0 + 0.1 && a < k1 - 0.1)) continue;
      const two = r() < 0.25;
      house(B, M, r, out, { x0: a + 0.04, x1: b - 0.04, line, dir, depth: 12 + r() * 10, h: two ? 6.2 : 3.4 + r() * 0.6, shop: r() < 0.35, color: PALETTE[Math.floor(r() * PALETTE.length)], two, tile: !two && r() < 0.25 });
    }
  };
  lots(swX0 + 3.2 + 11, swX1 - 3.2 - 11, 0, 1, [[-15.9, 15.3]]);
  lots(swX0 + 3.2 + 11, swX1 - 3.2 - 11, STREET.oppBuildingLine, -1, []);
  // esquinas con ochava
  for (const [cx, sx] of [[swX0 + 3.2, 1], [swX1 - 3.2, -1]]) for (const [line, dir] of [[0, 1], [STREET.oppBuildingLine, -1]]) {
    const paint = M.paint ? M.paint(PALETTE[Math.floor(r() * PALETTE.length)]) : M.plasterDirty;
    const xa = cx, xb = cx + sx * 11;
    const zl = dir > 0 ? line : line - 14, zr = dir > 0 ? line + 14 : line;
    B.box(paint, Math.min(xa, xb) + (sx > 0 ? 4 : 0), 0, zl, Math.max(xa, xb) - (sx < 0 ? 4 : 0), 4.2, zr);
    B.box(paint, Math.min(xa, xb), 0, dir > 0 ? line + 4 : line - 14, Math.max(xa, xb), 4.2, dir > 0 ? line + 14 : line - 4);
    B.box(M.rollerShutter, Math.min(xa, xb) + (sx > 0 ? 4.2 : 1.5), 0, dir > 0 ? line - 0.05 : line, Math.max(xa, xb) - (sx < 0 ? 4.2 : 1.5), 2.6, dir > 0 ? line : line + 0.05);
  }

  // ---------- linderos conocidos (con foto real si está disponible)
  const nW = NEIGHBORS.find((n) => n.id === 'west');
  B.box(M.paint ? M.paint('#e9e5dc') : M.plasterDirty, nW.x0, 0, nW.z0, nW.x1 - 0.05, nW.h, nW.z1);
  if (facades.fachada_oeste) {
    const w = nW.x1 - nW.x0 - 0.1, h = facades.fachada_oeste.heightM || nW.h;
    const p = photoPlane(facades.fachada_oeste, w, h);
    p.position.set((nW.x0 + nW.x1) / 2 - 0.05, h / 2, -0.03); p.rotation.y = Math.PI;
    root.add(p);
  } else {
    B.box(M.steelBlack || M.steelGrey, nW.x0 + 0.2, 0, -0.07, nW.x1 - 0.25, 3.2, 0.0);
    B.box(M.rollerShutter, nW.x0 + 1.0, 0, -0.1, nW.x1 - 3.0, 2.6, -0.06);
    const rot = textTexture((c, w, h) => {
      const gr = c.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#ff4fa3'); gr.addColorStop(1, '#ff7ab8');
      c.fillStyle = gr; c.fillRect(0, 0, w, h);
      c.fillStyle = '#fff'; c.font = '900 150px Inter, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('ROTISERÍA · DELIVERY', w / 2, h / 2 + 8);
    }, 2048, 256);
    const sign = mesh(new THREE.PlaneGeometry(7.6, 0.85), new THREE.MeshStandardMaterial({ map: rot, emissive: 0xffffff, emissiveMap: rot, emissiveIntensity: 0.25, roughness: 0.5 }), { cast: false });
    sign.position.set(-10.8, 3.05, -0.25); sign.rotation.y = Math.PI;
    root.add(sign);
  }
  const nE = NEIGHBORS.find((n) => n.id === 'east');
  B.box(M.paint ? M.paint('#f1eee6') : M.paintWhite, nE.x0 + 0.05, 0, nE.z0, nE.x1, nE.h, nE.z1);
  if (facades.fachada_este) {
    const w = nE.x1 - nE.x0 - 0.1, h = facades.fachada_este.heightM || nE.h + 0.3;
    const p = photoPlane(facades.fachada_este, w, h);
    p.position.set((nE.x0 + nE.x1) / 2 + 0.05, h / 2, -0.03); p.rotation.y = Math.PI;
    root.add(p);
  } else {
    B.box(M.tejaRoja, nE.x0, 3.35, -0.35, nE.x1, 3.55, 0.6);
    B.box(M.woodDoor, 8.2, 0.25, -0.06, 9.35, 2.5, 0.0);
    B.box(M.darkGlass, 11.0, 1.0, -0.05, 12.6, 2.2, 0.0);
  }
  B.box(M.sidewalkWhite || M.sidewalkTiles, nE.x0 + 0.05, 0.0, -0.9, nE.x1, 0.2, 0.0);
  // fachadas de enfrente con fotos, centradas frente al local
  const opp = Object.entries(facades).filter(([k]) => k.startsWith('enfrente'));
  if (opp.length) {
    const total = opp.reduce((a, [, i]) => a + (i.widthM || 10) + 0.2, 0);
    let ox = -total / 2;
    for (const [, info] of opp) {
      const w = info.widthM || 10, h = info.heightM || 5;
      const p = photoPlane(info, w, h);
      p.position.set(ox + w / 2, h / 2, STREET.oppBuildingLine + 0.08);
      root.add(p);
      ox += w + 0.2;
    }
  }
  // fondo: edificio de ladrillo de 2 plantas y tinglados de techo curvo
  const nb = NEIGHBORS.find((n) => n.id === 'rear-sw');
  B.box(M.brickRed, nb.x0, 0, nb.z0, nb.x1 - 0.05, nb.h, nb.z1);
  B.box(M.plasterDirty, nb.x0, nb.h - 0.9, nb.z0, nb.x1 - 0.04, nb.h, nb.z1);
  for (const zc of [nb.z0 + 9.5, nb.z1 - 1.6]) B.box(M.darkGlass, nb.x1 - 0.06, 3.7, zc - 0.7, nb.x1 - 0.02, 5.1, zc + 0.7);
  B.box(M.brickRed, nb.x0 + 2, nb.h, nb.z1 - 2.6, nb.x1 - 0.05, nb.h + 0.9, nb.z1);
  const sh = NEIGHBORS.find((n) => n.id === 'rear-s');
  const shedGeo = new THREE.CylinderGeometry(6.5, 6.5, sh.x1 - sh.x0, 28, 1, true, -Math.PI / 2.6, Math.PI / 1.3);
  shedGeo.rotateZ(Math.PI / 2);
  const shed = mesh(shedGeo, M.roofSheetGrey);
  shed.position.set((sh.x0 + sh.x1) / 2, sh.h - 6.5 + 2.2, (sh.z0 + sh.z1) / 2);
  root.add(shed);
  B.box(M.blockWall, sh.x0, 0, sh.z0, sh.x1, 2.4, sh.z0 + 0.2);
  root.add(B.build('barrio'));

  // ---------- árboles
  const variants = [0, 1, 2].map((k) => mk(ctx, PO, 'makeTree', M, { type: 'street', h: 6 + k * 0.8, crown: 2.8 + k * 0.4, seed: 300 + k }));
  const plant = (list) => list.forEach(([x, z], i) => {
    const t = variants[i % variants.length].clone();
    t.position.set(x, 0, z); t.rotation.y = (i * 2.399) % (Math.PI * 2);
    t.scale.setScalar(0.85 + ((i * 37) % 30) / 100);
    root.add(t);
  });
  plant(STREET.treesX.map((x) => [x, STREET.sidewalk.z0 + 0.9]));
  const oppTrees = []; for (let x = swX0 + 6; x < swX1 - 6; x += 9 + r() * 4) oppTrees.push([x, STREET.oppSidewalk.z1 - 0.9]);
  plant(oppTrees);
  plant(out.yardTrees.slice(0, 20));

  // ---------- tanques de agua
  const tankProto = mk(ctx, PO, 'makeWaterTank', M, { type: 'tricapa', seed: 14 });
  out.tanks.slice(0, 30).forEach((t, i) => { const o = tankProto.clone(); o.position.set(t.x, t.y, t.z); o.rotation.y = i; root.add(o); });
  put(root, mk(ctx, PO, 'makeWaterTank', M, { type: 'torre', seed: 15 }), -31, 3.8, -19);

  // ---------- postes, cables y alumbrado
  const poles = [];
  for (const x of [-46, -14.2, 18.5, 38]) {
    const p = mk(ctx, PO, 'makeUtilityPole', M, { h: 8.5, type: 'concrete' });
    put(root, p, x, 0, STREET.sidewalk.z0 + 0.35);
    p.updateMatrixWorld(true);
    poles.push(p);
  }
  for (let i = 0; i < poles.length - 1; i++) {
    const a = poles[i].userData.wireAnchors || [], b = poles[i + 1].userData.wireAnchors || [];
    const n = Math.min(a.length, b.length, 4);
    for (let k = 0; k < n; k++) {
      const pa = a[k].clone().applyMatrix4(poles[i].matrixWorld), pb = b[k].clone().applyMatrix4(poles[i + 1].matrixWorld);
      root.add(mk(ctx, PO, 'makeWire', M, { from: pa.toArray(), to: pb.toArray(), sag: 0.5 + k * 0.08 }));
    }
    if (i === 1 && a.length) {
      const pa = a[0].clone().applyMatrix4(poles[i].matrixWorld);
      root.add(mk(ctx, PO, 'makeWire', M, { from: pa.toArray(), to: [-1.2, 4.3, 5.5], sag: 0.35 }));
    }
  }
  for (const x of [-30, 8.4, 34]) {
    const l = mk(ctx, PO, 'makeStreetLamp', M, { h: 7.5, arm: 1.8 });
    put(root, l, x, 0, STREET.sidewalk.z0 + 0.4);
    l.updateMatrixWorld(true);
    const lp = (l.userData.lampPosition || new THREE.Vector3(0, 7.3, -1.8)).clone().applyMatrix4(l.matrixWorld);
    const sl = new THREE.SpotLight(0xffd9a8, 1, 26, 1.05, 0.6, 1.6);
    sl.position.copy(lp); sl.target.position.set(lp.x, 0, lp.z + 1.5);
    engine.addLight(sl, { variant: 'shared', base: 60, day: 0, night: 1 });
  }
  for (const x of [-22, 26]) put(root, mk(ctx, PO, 'makeStreetLamp', M, { h: 7.5, arm: 1.8 }), x, 0, STREET.oppSidewalk.z1 - 0.4, Math.PI);

  // ---------- autos estacionados (como en las fotos) y parada
  const cars = [['van', 'white', -0.6, -4.25], ['suv', 'grey', -8.9, -4.3], ['hatch', '#7a1e1e', 9.5, -4.3], ['sedan', '#2f3a4a', -24, -4.3], ['hatch', '#c9c9c4', -12, -11.4], ['sedan', 'grey', 14, -11.4]];
  cars.forEach(([type, color, x, z], i) => {
    const car = put(root, mk(ctx, PO, 'makeCar', M, { type, color, seed: 9 + i }), x, roadY, z, 0);
    // los dos de este lado, frente al local, salen en las fotos de hoy; en la propuesta la Kangoo
    // va en la cochera y el frente queda despejado
    if (i <= 1) { car.userData.noMerge = true; (ctx.onlyExisting = ctx.onlyExisting || []).push(car); }
  });
  put(root, mk(ctx, PO, 'makeBusStop', M), STREET.busStop.x, 0, STREET.busStop.z + 0.4, Math.PI);
  const streetSign = (text, x, z, rot) => {
    const t = textTexture((c, w, h) => {
      c.fillStyle = '#1d4f91'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#fff'; c.lineWidth = 10; c.strokeRect(14, 14, w - 28, h - 28);
      c.fillStyle = '#fff'; c.font = '800 92px Inter, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(text, w / 2, h / 2 + 4);
    }, 1024, 200);
    const m = mesh(new THREE.PlaneGeometry(1.2, 0.24), new THREE.MeshStandardMaterial({ map: t, roughness: 0.4, side: THREE.DoubleSide }));
    const post = mesh(boxMinMax(-0.03, 0, -0.03, 0.03, 2.9, 0.03), M.steelGrey);
    const g = new THREE.Group(); g.add(post); m.position.y = 2.75; g.add(m);
    put(root, g, x, 0, z, rot);
  };
  if (!PUBLIC) {   // la versión pública no muestra los nombres de las calles
    
    
    
    
  }
  return root;
}
