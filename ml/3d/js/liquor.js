// =====================================================================
// liquor.js — estantería de bebidas alcohólicas a medida (pedido del cliente):
// 25 cm de fondo, ~3 m de largo, 5 pisos de madera sobre perfiles metálicos
// negros, fondo de chapa negra, tiras LED cálidas bajo cada estante y
// 4 botellas por producto a lo ancho (2 filas de fondo).
// Etiquetas genéricas (sin logos ni marcas reales).
// Convención: origen en el piso, centro de la huella; frente hacia +Z; largo en X.
// =====================================================================
import * as THREE from 'three';
import { Batcher, rng } from './geom.js';

// perfiles de botella (radio, altura) para LatheGeometry
function profile(kind) {
  const P = (arr) => arr.map(([r, y]) => new THREE.Vector2(r, y));
  switch (kind) {
    case 'wine': return P([[0, 0], [0.036, 0], [0.037, 0.005], [0.037, 0.2], [0.034, 0.225], [0.02, 0.255], [0.0135, 0.27], [0.0135, 0.305], [0.0145, 0.31], [0.0145, 0.315], [0, 0.315]]);
    case 'sparkling': return P([[0, 0], [0.043, 0], [0.044, 0.006], [0.044, 0.17], [0.04, 0.2], [0.022, 0.25], [0.016, 0.275], [0.017, 0.3], [0.016, 0.305], [0, 0.305]]);
    case 'vodka': return P([[0, 0], [0.04, 0], [0.041, 0.005], [0.041, 0.2], [0.037, 0.225], [0.02, 0.245], [0.014, 0.255], [0.014, 0.295], [0, 0.295]]);
    case 'gin': return P([[0, 0], [0.043, 0], [0.044, 0.006], [0.044, 0.19], [0.04, 0.205], [0.018, 0.225], [0.016, 0.25], [0.017, 0.27], [0, 0.27]]);
    case 'fernet': return P([[0, 0], [0.042, 0], [0.043, 0.006], [0.043, 0.2], [0.036, 0.235], [0.016, 0.262], [0.0135, 0.275], [0.0135, 0.305], [0, 0.305]]);
    case 'whisky': return P([[0, 0], [0.045, 0], [0.046, 0.004], [0.046, 0.185], [0.04, 0.2], [0.018, 0.215], [0.016, 0.25], [0, 0.25]]);
    case 'liqueur': return P([[0, 0], [0.042, 0], [0.043, 0.006], [0.043, 0.18], [0.034, 0.2], [0.016, 0.225], [0.015, 0.25], [0, 0.25]]);
    default: return P([[0, 0], [0.04, 0], [0.04, 0.2], [0.015, 0.24], [0.015, 0.28], [0, 0.28]]);
  }
}

const glassMats = new Map();
function glassMat(hex, tint = 0.9) {
  const key = hex + tint;
  if (!glassMats.has(key)) {
    glassMats.set(key, new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity: tint, envMapIntensity: 1.4 }));
  }
  return glassMats.get(key);
}

// productos: tipo de botella, color de vidrio/líquido, opacidad, color de etiqueta, texto
const CATALOG = {
  vodka: [['vodka', 0xe8f0f6, 0.55, '#1f4e9c', 'VODKA'], ['vodka', 0xeef3f7, 0.5, '#c8102e', 'VODKA'], ['vodka', 0xf1f4f8, 0.5, '#111111', 'VODKA'], ['vodka', 0xdfe9f3, 0.55, '#7a8a99', 'VODKA SABORIZADO']],
  gin: [['gin', 0x8fd0c8, 0.6, '#0f5c55', 'GIN'], ['gin', 0x9fc2e8, 0.6, '#1d3557', 'LONDON DRY'], ['gin', 0xe6e3d8, 0.55, '#6d597a', 'GIN ROSA']],
  fernet: [['fernet', 0x1a120c, 0.97, '#f2efe6', 'FERNET'], ['fernet', 0x1a120c, 0.97, '#b11226', 'FERNET']],
  liqueur: [['liqueur', 0x0f2a14, 0.97, '#e5702a', 'LICOR DE HIERBAS'], ['liqueur', 0x3b1f0e, 0.95, '#d4a017', 'CAFÉ'], ['liqueur', 0xf3e9d2, 0.9, '#7b2d26', 'CREMA']],
  whisky: [['whisky', 0x8a4b12, 0.9, '#111111', 'WHISKY'], ['whisky', 0x9c5a1c, 0.9, '#d9c59a', 'BOURBON'], ['whisky', 0x7a3f10, 0.92, '#1d3557', 'WHISKY 12']],
  rum: [['liqueur', 0x7a3a10, 0.92, '#e9d8a6', 'RON'], ['vodka', 0xf0e6c8, 0.6, '#0a9396', 'TEQUILA'], ['vodka', 0xf2f2f2, 0.55, '#ae2012', 'APERITIVO']],
  wineRed: [['wine', 0x1d2b14, 0.97, '#f5efe0', 'MALBEC'], ['wine', 0x1d2b14, 0.97, '#3d0c11', 'CABERNET'], ['wine', 0x241a10, 0.97, '#e9d8a6', 'BLEND'], ['wine', 0x1d2b14, 0.97, '#ffffff', 'BONARDA']],
  wineWhite: [['wine', 0x8fa56a, 0.75, '#fdfcf8', 'TORRONTÉS'], ['wine', 0x9cb07a, 0.75, '#e0c068', 'CHARDONNAY'], ['wine', 0xe7b9b0, 0.7, '#ffffff', 'ROSADO']],
  sparkling: [['sparkling', 0x22341a, 0.95, '#d4af37', 'ESPUMANTE'], ['sparkling', 0x22341a, 0.95, '#f5f5f5', 'EXTRA BRUT']],
};
// qué va en cada piso (de abajo hacia arriba)
const SHELF_PLAN = [
  ['wineRed', 'wineRed', 'wineRed', 'wineRed', 'wineRed', 'wineRed', 'wineRed', 'wineRed'],
  ['wineWhite', 'wineWhite', 'sparkling', 'sparkling', 'wineRed', 'wineWhite', 'sparkling', 'wineRed'],
  ['fernet', 'fernet', 'fernet', 'liqueur', 'liqueur', 'rum', 'rum', 'liqueur'],
  ['vodka', 'vodka', 'vodka', 'vodka', 'gin', 'gin', 'gin', 'rum'],
  ['whisky', 'whisky', 'whisky', 'liqueur', 'whisky', 'gin', 'vodka', 'fernet'],
];

export function makeLiquorShelf(M, { length = 3.0, depth = 0.25, h = 2.3, levels = 5, seed = 7 } = {}) {
  const g = new THREE.Group(); g.name = 'estanteria-alcohol';
  const r = rng(seed);
  const B = new Batcher();
  const wood = M.woodRustic, iron = M.steelBlack, back = M.chapaNegra;
  const L = length, D = depth, x0 = -L / 2, x1 = L / 2, zb = -D / 2, zf = D / 2;
  // fondo de chapa negra
  B.box(back, x0, 0, zb, x1, h, zb + 0.012);
  // perfiles metálicos verticales (cada ~1 m) y zócalo
  const nUp = Math.max(2, Math.round(L / 1.0) + 1);
  for (let i = 0; i < nUp; i++) {
    const x = x0 + 0.02 + (i / (nUp - 1)) * (L - 0.04);
    B.box(iron, x - 0.02, 0, zb + 0.012, x + 0.02, h, zb + 0.05);
    B.box(iron, x - 0.015, 0, zf - 0.04, x + 0.015, h, zf - 0.01);
  }
  B.box(iron, x0, 0, zb + 0.012, x1, 0.1, zf);
  // estantes de madera de 3 cm con ménsulas
  const ys = [];
  const step = (h - 0.22) / levels;
  for (let k = 0; k < levels; k++) ys.push(0.1 + k * step);
  ys.push(h - 0.04);
  for (const y of ys) {
    B.box(wood, x0, y, zb + 0.012, x1, y + 0.03, zf);
    B.box(iron, x0, y - 0.03, zf - 0.03, x1, y, zf - 0.01); // perfil frontal
  }
  g.add(B.build('estanteria'));

  // tiras LED cálidas bajo cada estante (frente) y contra el fondo de chapa: el fondo queda retroiluminado
  const ledGeo = new THREE.BoxGeometry(L - 0.08, 0.008, 0.012);
  for (const y of ys.slice(1)) {
    const led = new THREE.Mesh(ledGeo, M.ledWarm);
    led.position.set(0, y - 0.006, zf - 0.06);
    g.add(led);
  }
  for (const y of ys.slice(0, -1)) {
    const back = new THREE.Mesh(ledGeo, M.ledWarm);
    back.position.set(0, y + 0.04, zb + 0.022);
    g.add(back);
  }
  // tiras verticales en los extremos (marco de luz)
  const vGeo = new THREE.BoxGeometry(0.012, h - 0.2, 0.012);
  for (const x of [x0 + 0.05, x1 - 0.05]) { const v = new THREE.Mesh(vGeo, M.ledWarm); v.position.set(x, h / 2, zb + 0.03); g.add(v); }
  g.userData.ledLevels = ys.slice(1).map((y) => y - 0.01);
  g.userData.backLight = { w: L - 0.1, h: h - 0.2, center: new THREE.Vector3(0, h / 2, zb + 0.07) };

  // botellas: 8 productos por piso × 4 de frente × 2 de fondo
  const perShelf = SHELF_PLAN[0].length;
  const slotW = (L - 0.06) / perShelf;
  const byKey = new Map(); // geometría+material -> lista de matrices
  const labelM = new Map();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();
  SHELF_PLAN.slice(0, levels).forEach((row, li) => {
    const yBase = ys[li] + 0.03;
    row.forEach((cat, si) => {
      const list = CATALOG[cat];
      const [kind, glassHex, op, labelHex, text] = list[Math.floor(r() * list.length)];
      const key = `${kind}|${glassHex}|${op}`;
      if (!byKey.has(key)) byKey.set(key, { kind, glassHex, op, mats: [] });
      if (!labelM.has(labelHex)) labelM.set(labelHex, { kind, mats: [] });
      const cx = x0 + 0.03 + slotW * (si + 0.5);
      const dia = kind === 'whisky' || kind === 'sparkling' || kind === 'gin' ? 0.088 : 0.078;
      for (let j = 0; j < 4; j++) {
        for (let d = 0; d < 2; d++) {
          if (d === 1 && r() < 0.15) continue; // algún hueco atrás, como en un local real
          pos.set(cx + (j - 1.5) * (dia + 0.004) + (r() - 0.5) * 0.004, yBase, zf - 0.06 - d * (dia + 0.01));
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI * 2);
          m4.compose(pos, q, sc);
          byKey.get(key).mats.push(m4.clone());
          labelM.get(labelHex).mats.push({ m: m4.clone(), kind });
        }
      }
      // cartelito de precio
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.025), M.plasticWhite || new THREE.MeshStandardMaterial({ color: 0xffffff }));
      tag.position.set(cx, ys[li] - 0.012, zf + 0.002);
      g.add(tag);
      void text;
    });
  });
  // vidrio de las botellas
  for (const { kind, glassHex, op, mats } of byKey.values()) {
    const geo = new THREE.LatheGeometry(profile(kind), 14);
    const im = new THREE.InstancedMesh(geo, glassMat(glassHex, op), mats.length);
    mats.forEach((mm, i) => im.setMatrixAt(i, mm));
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = true; im.receiveShadow = true;
    g.add(im);
  }
  // etiquetas: banda cilíndrica (frente) por color
  const bandGeo = {};
  for (const [hex, { mats }] of labelM) {
    const byKind = new Map();
    for (const it of mats) { if (!byKind.has(it.kind)) byKind.set(it.kind, []); byKind.get(it.kind).push(it.m); }
    for (const [kind, ms] of byKind) {
      if (!bandGeo[kind]) {
        const prof = profile(kind);
        const rad = Math.max(...prof.map((p) => p.x)) + 0.0015;
        const gy = new THREE.CylinderGeometry(rad, rad, kind === 'wine' ? 0.09 : 0.08, 16, 1, true, -Math.PI * 0.55, Math.PI * 1.1);
        gy.translate(0, kind === 'wine' ? 0.1 : 0.095, 0);
        bandGeo[kind] = gy;
      }
      const mat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.6, side: THREE.DoubleSide });
      const im = new THREE.InstancedMesh(bandGeo[kind], mat, ms.length);
      // la etiqueta mira al frente: anular la rotación aleatoria
      ms.forEach((mm, i) => { const p = new THREE.Vector3(); p.setFromMatrixPosition(mm); im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)); });
      im.instanceMatrix.needsUpdate = true;
      g.add(im);
    }
  }
  g.traverse((o) => { if (o.isMesh && o.material === M.ledWarm) o.castShadow = false; });
  return g;
}

/** Cartel colgante para identificar góndolas (dos caras). Origen en el punto de cuelgue del techo. */
export function makeAisleSign(M, { text = 'SNACKS', sub = '', w = 1.1, h = 0.32, drop = 0.6, color = '#f5a524' } = {}) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = Math.round(1024 * h / w);
  const g2 = c.getContext('2d');
  g2.fillStyle = '#121214'; g2.fillRect(0, 0, c.width, c.height);
  g2.fillStyle = color; g2.fillRect(0, c.height - 14, c.width, 14);
  g2.fillStyle = '#f3efe6'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
  let fs = Math.round(c.height * 0.5);
  g2.font = `800 ${fs}px "Big Shoulders Display", "Arial Narrow", Arial`;
  while (g2.measureText(text).width > c.width * 0.9 && fs > 20) { fs -= 4; g2.font = `800 ${fs}px "Big Shoulders Display", "Arial Narrow", Arial`; }
  g2.fillText(text, c.width / 2, sub ? c.height * 0.4 : c.height * 0.48);
  if (sub) { g2.font = `600 ${Math.round(c.height * 0.17)}px Inter, Arial`; g2.fillStyle = '#c9c3b8'; g2.fillText(sub, c.width / 2, c.height * 0.76); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const grp = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.12 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.02), [M.steelBlack, M.steelBlack, M.steelBlack, M.steelBlack, mat, mat]);
  board.position.y = -drop - h / 2;
  grp.add(board);
  const cable = new THREE.CylinderGeometry(0.0015, 0.0015, drop, 4);
  for (const x of [-w * 0.4, w * 0.4]) { const m = new THREE.Mesh(cable, M.steelBlack); m.position.set(x, -drop / 2, 0); grp.add(m); }
  return grp;
}

/**
 * Cigarrera retroiluminada tipo estación de servicio (detrás de la caja):
 * mueble bajo con cajones, cuerpo alto con 9 filas de empujadores acrílicos y
 * paquetes de diseño genérico (sin marcas reales), cabecera luminosa y LED.
 * Origen en el piso, centro de la huella; frente hacia +Z; largo en X.
 */
export function makeCigaretteBackbar(M, { w = 1.75, h = 2.35, d = 0.32, seed = 21 } = {}) {
  const g = new THREE.Group(); g.name = 'cigarrera';
  const r = rng(seed);
  const B = new Batcher();
  const body = M.steelBlack, wood = M.woodDark;
  const x0 = -w / 2, x1 = w / 2, zb = -d / 2, zf = d / 2;
  // mueble bajo de madera con cajones (0,9 m)
  B.box(wood, x0, 0, zb, x1, 0.9, zf);
  for (let i = 0; i < 3; i++) {
    const xa = x0 + 0.03 + i * ((w - 0.06) / 3), xb = xa + (w - 0.06) / 3 - 0.02;
    B.box(M.woodRustic, xa, 0.08, zf, xb, 0.86, zf + 0.012);
    B.box(M.chrome || body, (xa + xb) / 2 - 0.08, 0.7, zf + 0.012, (xa + xb) / 2 + 0.08, 0.715, zf + 0.03);
  }
  B.box(M.stainless || body, x0 - 0.01, 0.9, zb, x1 + 0.01, 0.93, zf + 0.02);
  // cuerpo alto metálico negro
  const y0 = 0.98, y1 = h - 0.28;
  B.box(body, x0, y0, zb, x0 + 0.03, h, zf);
  B.box(body, x1 - 0.03, y0, zb, x1, h, zf);
  B.box(M.plasticWhite || body, x0 + 0.03, y0, zb, x1 - 0.03, y1, zb + 0.01); // fondo claro (refleja la luz)
  // cabecera luminosa
  const head = document.createElement('canvas'); head.width = 1024; head.height = 128;
  const hg = head.getContext('2d');
  hg.fillStyle = '#0e0f11'; hg.fillRect(0, 0, 1024, 128);
  hg.fillStyle = '#f3efe6'; hg.font = '800 74px "Big Shoulders Display", "Arial Narrow", Arial'; hg.textAlign = 'center'; hg.textBaseline = 'middle';
  hg.fillText('TABACOS · ENCENDEDORES · PILAS', 512, 66);
  const ht = new THREE.CanvasTexture(head); ht.colorSpace = THREE.SRGBColorSpace;
  const headMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: ht, emissiveIntensity: 1.2 });
  const headM = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.06, 0.2), headMat);
  headM.position.set(0, h - 0.14, zf + 0.002);
  g.add(headM);
  B.box(body, x0, y1, zb, x1, h, zf - 0.005);
  // filas con empujadores
  const rows = 9, pw = 0.056, ph = 0.088, pd = 0.024;
  const rowH = (y1 - y0 - 0.04) / rows;
  const cols = Math.floor((w - 0.08) / (pw + 0.006));
  const shelfGeo = new THREE.BoxGeometry(w - 0.06, 0.008, d - 0.02);
  for (let k = 0; k < rows; k++) {
    const y = y0 + 0.02 + k * rowH;
    const sh = new THREE.Mesh(shelfGeo, M.glass); sh.position.set(0, y, 0); g.add(sh);
    // borde con precio
    B.box(M.plasticWhite || body, x0 + 0.03, y - 0.004, zf - 0.012, x1 - 0.03, y + 0.022, zf);
    // LED bajo el estante superior
    const led = new THREE.Mesh(new THREE.BoxGeometry(w - 0.1, 0.006, 0.01), M.ledCool);
    led.position.set(0, y + rowH - 0.01, zf - 0.04); g.add(led);
  }
  g.add(B.build('cigarrera'));
  // paquetes: familias de color genéricas (rojo/blanco, dorado, azul, plateado, verde mentolado, negro, violeta)
  const fam = [
    ['#c8102e', '#f4f4f2'], ['#b08d3c', '#f4efe2'], ['#1f4e9c', '#eef2f7'], ['#9aa3ad', '#f5f6f7'],
    ['#2a7f62', '#eef6f1'], ['#151515', '#d4af37'], ['#5b2a86', '#f1ebf7'], ['#e36414', '#fff4e6'],
  ];
  const n = rows * cols * 2;
  const geo = new THREE.BoxGeometry(pw, ph, pd);
  // cara frontal con dos colores: se usa un canvas atlas por familia
  const atlas = document.createElement('canvas'); atlas.width = 512; atlas.height = 64;
  const ag = atlas.getContext('2d');
  fam.forEach(([a, b], i) => {
    const x = i * 64;
    ag.fillStyle = b; ag.fillRect(x, 0, 64, 64);
    ag.fillStyle = a; ag.fillRect(x, 0, 64, 26);
    ag.beginPath(); ag.moveTo(x, 26); ag.lineTo(x + 32, 40); ag.lineTo(x + 64, 26); ag.fill();
    ag.fillStyle = 'rgba(0,0,0,.55)'; ag.fillRect(x + 6, 50, 52, 9); // advertencia sanitaria
  });
  const at = new THREE.CanvasTexture(atlas); at.colorSpace = THREE.SRGBColorSpace;
  const famMeshes = fam.map((_, fi) => {
    const gg = geo.clone();
    const uv = gg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (fi + uv.getX(i)) / fam.length);
    const im = new THREE.InstancedMesh(gg, new THREE.MeshStandardMaterial({ map: at, roughness: 0.4 }), n);
    im.count = 0; return im;
  });
  const m4 = new THREE.Matrix4();
  for (let k = 0; k < rows; k++) {
    const y = y0 + 0.02 + k * rowH + 0.008 + ph / 2;
    let c = 0;
    while (c < cols) {
      const fi = Math.floor(r() * fam.length);
      const run = 1 + Math.floor(r() * 3);       // 1 a 3 frentes iguales seguidos
      for (let j = 0; j < run && c < cols; j++, c++) {
        const x = x0 + 0.04 + c * (pw + 0.006) + pw / 2;
        for (let dd = 0; dd < 2; dd++) {
          const im = famMeshes[fi];
          m4.makeTranslation(x, y, zf - 0.03 - dd * (pd + 0.004) - pd / 2);
          im.setMatrixAt(im.count++, m4);
        }
      }
    }
  }
  famMeshes.forEach((im) => { im.instanceMatrix.needsUpdate = true; im.castShadow = true; g.add(im); });
  return g;
}
