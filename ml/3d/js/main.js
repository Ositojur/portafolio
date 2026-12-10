// =====================================================================
// main.js — arma la escena y conecta la interfaz
// =====================================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import * as layout from './layout.js';
import { Engine, LIGHTING } from './engine.js';
import { makeCtx, buildShared, buildExisting } from './building.js';
import { buildProposal, buildStage2, mergeStatic } from './proposal.js';
import { buildContext } from './context.js';
import { CHAPTERS, TOTAL, PUBLIC, sampleTour, sampleChapter, chapterStart } from './tour.js';
import { publicLayout } from './publico.js';
import { PhotoMode } from './pathtrace.js';
import { buildCCTV, renderCCTVGrid } from './cctv.js';
import { setupAnimation } from './anim.js';
import { applyPhotoTextures } from './phototex.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $('#app');
const STORE_KEY = 'distribuidora-v3';

// ------------------------------------------------------------------ carga
const loader = { el: $('#loader'), step: $('#loader-step'), bar: $('#loader-bar'), bulb: $('.loader-bulb') };
function progress(p, text) {
  loader.bar.style.width = `${Math.round(p * 100)}%`;
  loader.bulb.style.setProperty('--p', p.toFixed(2));
  if (text) loader.step.textContent = text;
  console.info(`[carga] ${Math.round(performance.now())} ms · ${Math.round(p * 100)}% · ${text || ''}`);
}
function fail(msg) {
  const e = $('#loader-error'); e.hidden = false; e.textContent = msg;
  loader.step.textContent = 'No se pudo armar la escena.';
}
const tick = () => new Promise((r) => requestAnimationFrame(() => r()));
async function tryImport(path) {
  try { return await import(path); } catch (e) { console.warn('No se pudo cargar', path, e); return null; }
}

// ------------------------------------------------------------------ materiales de respaldo
function fallbackMaterials() {
  const colors = {
    tileBeige: 0xcbb898, calcareo: 0x9c8466, paintWhite: 0xd9d6cf, paintGreyFacade: 0x9aa4a8, plasterDirty: 0xb7afa2, brickWhitewashed: 0xd4d0c8,
    concreteWall: 0x8f8c86, blockWall: 0x8e8d88, brickRed: 0x8a4a35, sidewalkTiles: 0x9c9a94, sidewalkWhite: 0xd8d6d0, roadConcrete: 0x86847f, asphalt: 0x3c3d3f,
    curbYellow: 0xc9a227, concreteFloor: 0x8a8781, grass: 0x4f6e33, dirt: 0x6b5a45, steelRusty: 0x6b4a33, steelGrey: 0x7d8186, rollerShutter: 0x5e6266,
    aluminumGrey: 0x8b8f93, woodDoor: 0x6a4126, tileBrownBath: 0x6b4a33, carpet: 0x3c3434, tileRed: 0x8c3b2b, roofSheetGrey: 0x8c9196, tejaRoja: 0x9c4a2e,
    chapaNegra: 0x17171a, chapaNegraRoof: 0x17171a, microcemento: 0x4b4c4f, porcellanatoExt: 0x4a4a4c, porcellanatoKitchen: 0xb9b9b6, brickExposed: 0x9a5236,
    woodRustic: 0x9b6b3d, woodDark: 0x4a2f1c, woodSlats: 0xa8763f, steelBlack: 0x1b1b1d, stainless: 0xb9bcbf, subwayTile: 0xe9e9e6, blackPaint: 0x121213,
    paintWarmWhite: 0xe6e0d4, foliage: 0x4d7a35, foliageDark: 0x2f5124, terracotta: 0xa4553a, chalkboard: 0x1f2421, concreteSmooth: 0xa9a59d, rubberBlack: 0x151515,
    plasticWhite: 0xeeeeea, plasticBlack: 0x1a1a1a, chrome: 0xdedede, carPaintWhite: 0xeeeeee, carPaintGrey: 0x6c7075, carPaintRed: 0x8a1c1c,
  };
  const M = {};
  for (const [k, c] of Object.entries(colors)) M[k] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: /steel|stainless|chrome|aluminum/.test(k) ? 0.7 : 0, name: k });
  M.glass = new THREE.MeshStandardMaterial({ color: 0xa8c4c4, transparent: true, opacity: 0.18, roughness: 0.05, depthWrite: false, name: 'glass' });
  M.darkGlass = new THREE.MeshStandardMaterial({ color: 0x101214, transparent: true, opacity: 0.85, roughness: 0.05, name: 'darkGlass' });
  M.polycarbonateDirty = new THREE.MeshStandardMaterial({ color: 0xd9cfb8, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, name: 'poly' });
  M.chainLink = new THREE.MeshStandardMaterial({ color: 0x9a9a96, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, name: 'chainLink' });
  const em = (c, i) => { const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: c, emissiveIntensity: i }); return m; };
  Object.assign(M, { ledWarm: em(0xffd2a1, 5), ledCool: em(0xeef4ff, 5), bulbWarm: em(0xffae5c, 14), neonCyan: em(0x29e7ff, 9), neonPink: em(0xff3d9a, 9), neonAmber: em(0xffb020, 9), fridgeLight: em(0xf2f8ff, 3), screenBlue: em(0x4aa3ff, 3), tailLight: em(0xff2a2a, 4), headLight: em(0xfff3d6, 6) });
  const cache = new Map();
  M.paint = (hex) => { if (!cache.has(hex)) cache.set(hex, new THREE.MeshStandardMaterial({ color: hex, roughness: 0.85 })); return cache.get(hex); };
  M.textCanvasTexture = (draw, w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
  return M;
}

// ------------------------------------------------------------------ estado
const saved = (() => { try { return JSON.parse(sessionStorage.getItem(STORE_KEY) || 'null'); } catch { return null; } })();
const state = {
  variant: saved?.variant || 'proposal', mode: 'orbit', hour: saved?.hour ?? 18.5, cut: !!saved?.cut, stage2: saved?.stage2 ?? true,
  compare: false, wipe: 0.5, tourPlaying: false, tourT: saved?.tourT || 0, tab: saved?.tab || 'planos', plan: saved?.plan || 'proposal',
  bizName: (saved?.bizName && saved.bizName !== 'Distribuidora') ? saved.bizName : 'M&L', quality: saved?.quality || 'high', drawer: saved?.drawer ?? true, recording: false,
};

// ------------------------------------------------------------------ arranque
let engine, ctx, groups, controls, walk, planView, photos = [], photo, cctv, anim;
let animT = 0;

async function boot() {
  progress(0.05, 'Iniciando el motor 3D…');
  try {
    engine = new Engine($('#view'), { quality: state.quality });
  } catch (e) { fail('Tu navegador no pudo iniciar WebGL 2. Probá con Chrome o Edge actualizados.\n' + e.message); return; }
  onResize();
  await tick();

  progress(0.12, 'Pintando materiales: chapa, ladrillo, madera…');
  const MAT = await tryImport('./materials.js');
  let M;
  try { M = MAT?.createMaterials ? MAT.createMaterials(engine.renderer, { quality: state.quality === 'low' ? 'low' : 'high' }) : fallbackMaterials(); }
  catch (e) { console.error(e); M = fallbackMaterials(); }
  // completar claves que falten con el respaldo
  const FB = fallbackMaterials();
  for (const k of Object.keys(FB)) if (!M[k]) M[k] = FB[k];
  progress(0.22, 'Aplicando texturas sacadas de tus fotos…');
  try { const used = await applyPhotoTextures(M, engine.renderer); if (used.length) console.info('Texturas de fotos:', used.join(', ')); } catch (e) { console.warn(e); }
  await tick();

  progress(0.3, 'Armando heladeras, góndolas y mostrador…');
  const LIBS = ['./props_store.js', './props_outdoor.js', './props_deli.js', './props_home.js', './props_pool.js', './props_vehicles.js', './props_workshop.js', './people.js'];
  const [PS, PO, PD, PH, PP, PV, PK, PPL] = await Promise.all(LIBS.map((l) => tryImport(l)));
  // personas: la versión nueva (people.js) reemplaza a la vieja de props_outdoor.js
  const POX = PO ? { ...PO } : {};
  if (PPL?.makePerson) POX.makePerson = PPL.makePerson;
  ctx = makeCtx(M, PS, POX, engine);
  Object.assign(ctx, { PD, PH, PP, PV, PK });

  progress(0.42, PUBLIC ? 'Levantando la cuadra…' : 'Levantando la cuadra…');
  await tick();
  let context;
  try { context = await buildContext(ctx); } catch (e) { console.error(e); ctx.errors.push('barrio: ' + e.message); context = new THREE.Group(); }
  try { mergeStatic(context, 'barrio-fusion'); } catch (e) { console.warn('No se pudo fusionar el barrio', e); }
  progress(0.55, 'Reconstruyendo el local como está hoy…');
  await tick();
  const shared = safeBuild('compartido', () => buildShared(ctx));
  const existing = safeBuild('hoy', () => buildExisting(ctx));
  progress(0.66, 'Construyendo la propuesta: fiambrería, cochera, taller, casa…');
  await tick();
  const proposal = safeBuild('propuesta', () => buildProposal(ctx));
  progress(0.76, 'Pileta con cascada, dúplex y departamento de arriba…');
  await tick();
  const stage2 = safeBuild('etapa 2', () => buildStage2(ctx));
  groups = { context, shared, existing, proposal, stage2 };
  for (const g of Object.values(groups)) engine.scene.add(g);
  // cámaras de seguridad (forman parte de la propuesta)
  // la versión pública no lleva las cámaras de seguridad (ni los equipos ni el monitor)
  if (!PUBLIC) { try { cctv = buildCCTV(ctx); proposal.add(cctv.group); engine.scene.add(cctv.cones); } catch (e) { console.error(e); cctv = null; } }
  // vida: autos, peatones, gente
  try { anim = setupAnimation(ctx, engine.scene); } catch (e) { console.error(e); anim = null; }
  // render real por trazado de rayos
  photo = new PhotoMode(engine, { getHideList: () => [engine.sky, engine.nightDome, cctv ? cctv.cones : null, anim ? anim.root : null].filter(Boolean) });
  photo.onStatus = (msg) => { if (msg) { $('#pt-badge').hidden = false; $('#pt-text').textContent = msg; } };
  engine.transparentForAO = ctx.transparent;
  engine.insideTest = insideFactor;

  progress(0.82, 'Compilando luces y sombras…');
  await tick();
  applyVariant(state.variant, true);
  applyCut(state.cut);
  applyStage2(state.stage2);
  setHour(state.hour, true);
  setBizName(state.bizName);
  setupControls();
  restoreCamera();
  try { engine.renderer.compile(engine.scene, engine.camera); } catch (e) { console.warn(e); }
  engine.render(0, { snapExposure: true });

  progress(0.92, 'Cargando fotos y planos…');
  photos = PUBLIC ? [] : await fetch('data/photos.json').then((r) => r.json()).catch(() => []);
  if (PUBLIC) {
    // versión pública: sin fotos de adentro, sin dirección exacta y sin el monitor de cámaras
    document.querySelector('[data-mode="cams"]')?.remove();
    // grabar videos y guardar imágenes necesita el servidor local: en la web no se ofrece
    document.querySelectorAll('[data-tab="exportar"]').forEach((e) => e.remove());
    // las fotos del relevamiento no se publican: se saca la pestaña (el panel queda vacío y oculto)
    document.querySelector('.tabs [data-tab="fotos"]')?.remove();
    const pn = document.querySelector('.tab[data-tab="planos"] .note'); if (pn) pn.textContent = 'Tocá una zona o un mueble para ir a verlo en 3D.';
    document.querySelector('#drawer')?.setAttribute('aria-label', 'Planos e ideas');
    if (state.tab === 'fotos' || state.tab === 'exportar') state.tab = 'planos';
    const sub = $('#brand-sub'); if (sub) sub.textContent = 'San Vicente, Córdoba';
    document.title = 'M&L — distribuidora de bebidas, kiosco y fiambrería (render del proyecto)';
  }
  setupUI();
  await setupPlan();
  progress(1, 'Listo');
  setTimeout(() => loader.el.classList.add('done'), 250);
  if (ctx.errors.length) console.warn('Avisos al armar la escena:', ctx.errors);
  requestAnimationFrame(loop);
  // acceso para pruebas y grabaciones automáticas (consola o Playwright)
  window.__ml = { state, ctx, engine, groups, controls, applyVariant, applyStage2, applyCut, setHour, flyTo, setMode, VIEWS, CHAPTERS, recordVideo, saveKeyStills, ready: true };
  // grabación automática por URL: ?grabar=1
  const qs = new URLSearchParams(location.search);
  if (qs.get('grabar') === '1') setTimeout(() => recordVideo(), 1500);
  if (qs.get('renders') === '1') setTimeout(() => saveKeyStills(), 1500);
}

function safeBuild(name, fn) {
  try { return fn(); } catch (e) { console.error('Error armando', name, e); ctx.errors.push(`${name}: ${e.message}`); return new THREE.Group(); }
}

// ------------------------------------------------------------------ adentro / afuera (exposición)
function insideFactor(p) {
  const inX = p.x > -5.6 && p.x < 5.6;
  if (!inX) return 0;
  if (p.y < -0.2 && p.z > 19.3 && p.z < 23.45) return 1;                     // sótano
  if (p.x > -4.3 && p.x < -1.7 && p.z > 22.45 && p.z < 23.55 && p.y < 1.85) return 1;  // casilla de la bajada
  const s2 = state.variant === 'proposal' && state.stage2;
  if (p.y > 3.3) {
    if (s2 && p.y < 6.3 && p.z > 9.0 && p.z < 16.2 && p.x < 4.4) return 1;  // departamento de arriba
    if (s2 && p.y < 5.9 && p.z > 44.6 && p.z < 47.8) return 1;              // planta alta del dúplex
    return 0;
  }
  if (p.z > 5.75 && p.z < 22.45) return 1;                                   // salón, pasillo y casa
  if (p.z > 25.7 && p.z < 29.5 && p.x < 4.1) return 1;                       // casita del fondo
  if (s2 && p.z > 43.45 && p.z < 47.7) return 1;                             // planta baja del dúplex
  if (p.z > 0.1 && p.z < 5.6) return 0.35;                                   // terraza techada
  if (p.z > 29.7 && p.z < 31.5) return 0.3;                                  // quincho
  return 0;
}

// ------------------------------------------------------------------ variantes y opciones
let ptRebuildTimer;
function ptRebuild() { if (state.mode === 'photo' && photo?.active) { clearTimeout(ptRebuildTimer); ptRebuildTimer = setTimeout(() => photo.rebuild(), 250); } }
/** Visibilidad de grupos y de las piezas que dependen de "sin techo" y de la etapa 2. */
function syncHides(v = state.variant, s2 = state.stage2, cut = state.cut) {
  const on2 = v === 'proposal' && s2;
  groups.existing.visible = v === 'existing';
  groups.proposal.visible = v === 'proposal';
  groups.stage2.visible = on2;
  const cutSet = new Set(ctx.cut), hideSet = new Set(ctx.stage2Hide || []);
  for (const o of new Set([...cutSet, ...hideSet])) o.visible = !(cut && cutSet.has(o)) && !(on2 && hideSet.has(o));
  for (const o of ctx.onlyExisting || []) o.visible = v === 'existing';
  engine.setVariant(v, s2);
}
function applyVariant(v, silent) {
  state.variant = v;
  ptRebuild();
  syncHides();
  app.dataset.variant = v;
  $$('.top-controls [data-variant]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.variant === v)));
  if (!silent) { persist(); dirty(); }
}
function applyCut(on) {
  state.cut = on;
  ptRebuild();
  syncHides();
  $('#btn-cut').setAttribute('aria-pressed', String(on));
  dirty();
}
function applyStage2(on) {
  state.stage2 = on;
  ptRebuild();
  syncHides();
  $('#btn-stage2').setAttribute('aria-pressed', String(on));
  dirty();
}
function setHour(h, silent) {
  state.hour = h;
  if (!silent) ptRebuild();
  engine.setTime(h);
  const hh = Math.floor(h), mm = Math.round((h - hh) * 60);
  $('#hour-out').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  $('#hour').value = h;
  app.classList.toggle('night', engine.nightFactor > 0.5);
  if (!silent) persist();
  dirty();
}
function setBizName(name) {
  state.bizName = name;
  const title = (name || 'M&L').toUpperCase();
  ctx.signs.forEach((s, i) => {
    if (!s.userData || typeof s.userData.setText !== 'function') return;
    if (i === 0) s.userData.setText(title, 'DISTRIBUIDORA DE BEBIDAS · FIAMBRERÍA · KIOSCO · HIELO');
    else s.userData.setText(title, 'BEBIDAS · FIAMBRERÍA');
  });
  for (const t of ctx.brandTextures || []) t.userData.redraw?.(title);
  dirty();
}

// ------------------------------------------------------------------ cámara y controles
function setupControls() {
  const cam = engine.camera;
  controls = new OrbitControls(cam, engine.renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  // vista inicial: el frente desde la vereda de enfrente, entre los árboles (sin hojas tapando la cámara)
  controls.target.set(-0.9, 2.0, 5);
  cam.position.set(-7.4, 3.5, -15.3);
  controls.maxDistance = 420;
  controls.minDistance = 0.4;
  controls.addEventListener('change', dirty);
  controls.update();

  walk = new PointerLockControls(cam, engine.renderer.domElement);
  walk.addEventListener('lock', () => { $('#walk-help').hidden = true; });
  walk.addEventListener('unlock', () => { if (state.mode === 'walk') $('#walk-help').hidden = false; });
  engine.renderer.domElement.addEventListener('click', () => { if (state.mode === 'walk' && !walk.isLocked) walk.lock(); });
  const keys = new Set();
  addEventListener('keydown', (e) => { if (e.target.tagName === 'INPUT') return; keys.add(e.code); if (state.mode === 'walk') dirty(); });
  addEventListener('keyup', (e) => keys.delete(e.code));
  walk.keys = keys;
}

function setMode(mode) {
  if (state.tourPlaying) stopTour();
  const cam = engine.camera;
  if (state.mode === 'walk' && walk.isLocked) walk.unlock();
  const prevMode = state.mode;
  if (prevMode === 'photo' && mode !== 'photo') { photo.disable(); $('#pt-badge').hidden = true; }
  if (prevMode === 'cams' && mode !== 'cams') { $('#cctv').hidden = true; if (cctv) cctv.cones.visible = false; }
  state.mode = mode;
  app.dataset.mode = mode;
  $$('.modes [data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  $('#walk-help').hidden = mode !== 'walk';
  controls.enabled = mode !== 'walk';
  if (mode === 'photo' || mode === 'cams') {
    controls.enableRotate = true;
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  }
  if (mode === 'photo') {
    $('#pt-badge').hidden = false; $('#pt-text').textContent = 'Preparando el render real…';
    photo.enable().then(() => dirty(4)).catch((e) => { console.error(e); $('#pt-text').textContent = 'No se pudo iniciar el render real: ' + e.message; });
    dirty(); return;
  }
  if (mode === 'cams') {
    if (state.variant !== 'proposal') applyVariant('proposal');
    buildCCTVOverlay();
    $('#cctv').hidden = false;
    dirty(); return;
  }
  if (mode === 'plan') {
    applyCut(true);
    controls.enableRotate = false;
    controls.screenSpacePanning = true;
    flyTo([0.01, 64, 23.5], [0, 0, 23.5], 900, 40);
    controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  } else {
    controls.enableRotate = true;
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    if (cam.fov !== 50) { cam.fov = 50; cam.updateProjectionMatrix(); }
    if (mode === 'walk') {
      applyCut(false);
      const p = cam.position.clone();
      if (p.y > 3 || !insideLot(p)) { cam.position.set(-1.2, 1.62, -1.5); cam.lookAt(-1.2, 1.5, 6); }
      else { cam.position.y = 1.62; }
    }
  }
  dirty();
}
const insideLot = (p) => p.x > -16 && p.x < 16 && p.z > -15 && p.z < 48;

let fly = null;
function flyTo(pos, look, ms = 1400, fov) {
  const cam = engine.camera;
  fly = { t0: performance.now(), ms, p0: cam.position.clone(), p1: new THREE.Vector3(...pos), l0: controls.target.clone(), l1: new THREE.Vector3(...look), f0: cam.fov, f1: fov ?? cam.fov };
  dirty();
}

function stepFly(now) {
  if (!fly) return false;
  const u = Math.min(1, (now - fly.t0) / fly.ms);
  const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  const cam = engine.camera;
  cam.position.lerpVectors(fly.p0, fly.p1, e);
  controls.target.lerpVectors(fly.l0, fly.l1, e);
  cam.fov = fly.f0 + (fly.f1 - fly.f0) * e; cam.updateProjectionMatrix();
  cam.lookAt(controls.target);
  if (u >= 1) fly = null;
  return true;
}

// caminar con colisiones simples (círculo contra rectángulos)
function stepWalk(dt) {
  if (state.mode !== 'walk' || !walk.isLocked) return false;
  const k = walk.keys;
  const speed = (k.has('ShiftLeft') || k.has('ShiftRight') ? 3.4 : 1.6) * dt;
  let f = 0, s = 0;
  if (k.has('KeyW') || k.has('ArrowUp')) f += 1;
  if (k.has('KeyS') || k.has('ArrowDown')) f -= 1;
  if (k.has('KeyD') || k.has('ArrowRight')) s += 1;
  if (k.has('KeyA') || k.has('ArrowLeft')) s -= 1;
  if (!f && !s) return false;
  const cam = engine.camera;
  const before = cam.position.clone();
  walk.moveForward(f * speed);
  walk.moveRight(s * speed);
  const p = cam.position;
  const cols = [...ctx.colliders.shared, ...(state.variant === 'existing' ? ctx.colliders.existing : ctx.colliders.proposal), ...(state.variant === 'proposal' && state.stage2 ? ctx.colliders.stage2 || [] : [])];
  const R = 0.22;
  for (const c of cols) {
    const cx = Math.max(c.x0, Math.min(p.x, c.x1)), cz = Math.max(c.z0, Math.min(p.z, c.z1));
    const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
    if (d2 < R * R) {
      if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = cx + (dx / d) * R; p.z = cz + (dz / d) * R; }
      else { p.x = before.x; p.z = before.z; }
    }
  }
  p.y = p.z > 5.7 && p.z < 22.4 && Math.abs(p.x) < 5.6 ? 1.68 : 1.64;
  return true;
}

// ------------------------------------------------------------------ recorrido
let tourStartPerf = 0, tourStartT = 0, lastChapter = -1;
function playTour(from = state.tourT) {
  if (state.mode !== 'orbit') setMode('orbit');
  if (state.compare) setCompare(false);
  if (from >= TOTAL - 0.05) from = 0;
  state.tourPlaying = true; tourStartPerf = performance.now(); tourStartT = from; lastChapter = -1;
  controls.enabled = false;
  $('#tour-play').classList.add('playing');
  $('#tour-play').setAttribute('aria-label', 'Pausar recorrido');
  dirty();
}
function stopTour() {
  state.tourPlaying = false;
  controls.enabled = state.mode !== 'walk';
  $('#tour-play').classList.remove('playing');
  $('#tour-play').setAttribute('aria-label', 'Reproducir recorrido');
  bigCaption.classList.remove('on'); fadeEl.style.opacity = 0;
  // devolver el control de órbita donde quedó la cámara
  const dir = new THREE.Vector3(); engine.camera.getWorldDirection(dir);
  controls.target.copy(engine.camera.position).add(dir.multiplyScalar(4));
  persist();
}
/** Aplica un estado del recorrido a la escena (variante, hora, techos, cámara). */
function applyTourSample(S, { forVideo = false } = {}) {
  const c = S.chapter;
  if (S.index !== lastChapter) {
    lastChapter = S.index;
    state.stage2 = c.s2 ?? true;
    $('#btn-stage2').setAttribute('aria-pressed', String(state.stage2));
    applyVariant(c.variant, true);
    applyCut(!!c.cut);
    setHour(c.hour, true);
    if (forVideo) engine.flushEnv();
    updateBulbs(S.index);
  }
  const cam = engine.camera;
  cam.position.copy(S.pos);
  cam.lookAt(S.look);
  if (cam.fov !== (c.fov || 50)) { cam.fov = c.fov || 50; cam.updateProjectionMatrix(); }
}

const bigCaption = document.createElement('div'); bigCaption.className = 'big-caption';
const fadeEl = document.createElement('div'); fadeEl.className = 'fade';

function updateTourUI(S) {
  const t = chapterStart(S.index) + S.local;
  state.tourT = t;
  $('#tour-progress').style.width = `${(t / TOTAL) * 100}%`;
  $('#tour-caption').innerHTML = `<b>${S.chapter.title}.</b> ${S.chapter.text}`;
  bigCaption.innerHTML = `${S.chapter.title}<small>${S.chapter.text}</small>`;
  bigCaption.classList.toggle('on', S.caption > 0.5);
  fadeEl.style.opacity = S.fade.toFixed(3);
  updateCable(t / TOTAL);
}

// ------------------------------------------------------------------ guirnalda del recorrido (UI)
function buildTourBar() {
  const host = $('#tour-bulbs');
  host.innerHTML = '';
  host.classList.toggle('dense', CHAPTERS.length > 14);
  let acc = 0;
  CHAPTERS.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'bulb'; b.type = 'button';
    b.style.left = `${((acc + c.dur * 0.5) / TOTAL) * 100}%`;
    b.innerHTML = `<span class="socket"></span><span class="glass"></span><span class="name">${c.name}</span>`;
    b.title = c.title;
    b.addEventListener('click', (e) => { e.stopPropagation(); const t = chapterStart(i) + 0.01; state.tourT = t; playTour(t); });
    host.appendChild(b);
    acc += c.dur;
  });
  $('#tour-track').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = ((e.clientX - r.left) / r.width) * TOTAL;
    playTour(Math.max(0, Math.min(TOTAL - 0.1, t)));
  });
  updateCable(state.tourT / TOTAL);
  updateBulbs(-1);
}
function updateCable(frac) {
  const svg = $('#tour-cable');
  const w = svg.clientWidth || 600, h = 10;
  const n = CHAPTERS.length;
  let d = `M 0 3`;
  let acc = 0;
  CHAPTERS.forEach((c) => { const x0 = (acc / TOTAL) * w, x1 = ((acc + c.dur) / TOTAL) * w, xm = ((acc + c.dur * 0.5) / TOTAL) * w; d += ` Q ${(x0 + xm) / 2} ${h} ${xm} 3 Q ${(xm + x1) / 2} ${h} ${x1} 3`; acc += c.dur; });
  svg.setAttribute('viewBox', `0 0 ${w} 14`);
  svg.innerHTML = `<defs><clipPath id="cl"><rect x="0" y="0" width="${Math.max(0, frac * w)}" height="14"/></clipPath></defs><path d="${d}"/><path class="lit" d="${d}" clip-path="url(#cl)"/>`;
  void n;
}
function updateBulbs(active) {
  $$('#tour-bulbs .bulb').forEach((b, i) => { b.classList.toggle('active', i === active); b.classList.toggle('done', active >= 0 && i < active); });
}

// ------------------------------------------------------------------ comparador interactivo
const splitCanvas = document.createElement('canvas');
splitCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
function setCompare(on) {
  state.compare = on;
  $('#compare').hidden = !on;
  $('#btn-compare').setAttribute('aria-pressed', String(on));
  splitCanvas.style.display = on ? 'block' : 'none';
  if (!on) applyVariant(state.variant, true);
  dirty();
}
function setupCompareDrag() {
  const line = $('#compare-line');
  const handle = $('#compare-handle');
  let drag = false;
  const move = (x) => { state.wipe = Math.min(0.98, Math.max(0.02, x / innerWidth)); line.style.left = `${state.wipe * 100}%`; dirty(); };
  handle.addEventListener('pointerdown', (e) => { drag = true; handle.setPointerCapture(e.pointerId); });
  handle.addEventListener('pointermove', (e) => { if (drag) move(e.clientX); });
  handle.addEventListener('pointerup', () => { drag = false; });
  handle.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') move((state.wipe - 0.03) * innerWidth); if (e.key === 'ArrowRight') move((state.wipe + 0.03) * innerWidth); });
  line.style.left = `${state.wipe * 100}%`;
}

// ------------------------------------------------------------------ puertas que se abren solas
function shownInScene(o) { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }
/** Abre las puertas cuando la cámara se acerca a menos de ~2,3 m y las vuelve a su lugar al alejarse.
 *  Un capítulo del recorrido puede dejar puertas abiertas todo el plano (openDoors: [[x, z], ...]),
 *  así no se ven abrirse o cerrarse solas en el video. */
function updateDoors(dt, cam = engine.camera.position, chapter = null) {
  const list = ctx?.doors;
  if (!list?.length) return false;
  const k = 1 - Math.exp(-Math.max(dt, 0) * 4.2);
  let moving = false;
  for (const d of list) {
    const dx = cam.x - d.x, dz = cam.z - d.z, dy = cam.y - d.y;
    const held = !!chapter?.openDoors?.some(([x, z]) => Math.abs(d.x - x) < 0.6 && Math.abs(d.z - z) < 0.6);
    const near = state.variant !== 'existing' && (held || (dy > -0.3 && dy < 2.6 && dx * dx + dz * dz < 2.3 * 2.3));   // en "Hoy" quedan como en las fotos
    const target = near ? d.open : d.rest;
    const cur = d.pivot.rotation.y;
    if (Math.abs(target - cur) < 0.002) continue;
    if (dt <= 0 || !shownInScene(d.pivot)) { d.pivot.rotation.y = target; continue; }
    d.pivot.rotation.y = cur + (target - cur) * k;
    moving = true;
  }
  return moving;
}

// ------------------------------------------------------------------ bucle de render
let needs = 3, lastT = performance.now(), planMarkerT = 0;
function dirty(n = 2) { needs = Math.max(needs, n); }
function loop(now) {
  requestAnimationFrame(loop);
  if (state.recording) return;
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  let active = false;
  if (state.tourPlaying) {
    const t = tourStartT + (now - tourStartPerf) / 1000;
    if (t >= TOTAL) { stopTour(); state.tourT = 0; }
    else {
      const S = sampleTour(t);
      applyTourSample(S);
      updateTourUI(S);
      if (S.chapter.split) { state.wipeTour = S.wipe; }
      active = true;
    }
  }
  if (stepFly(now)) active = true;
  if (anim && state.mode !== 'photo') { animT = state.tourPlaying ? state.tourT : animT + dt; anim.update(animT, { variant: state.variant }); active = true; }
  const tourChapter = state.tourPlaying ? sampleTour(state.tourT).chapter : null;
  const tourCams = tourChapter?.cams && cctv;
  if (tourCams) {
    buildCCTVOverlay(); $('#cctv').hidden = false;
    const w = engine.renderer.domElement.clientWidth, h = engine.renderer.domElement.clientHeight;
    renderCCTVGrid(engine, cctv.cams, { cols: 4, rows: 3, width: w, height: h, exposureFor: (p) => exposureAt(p) });
    updateCCTVClock(now);
    return;
  } else if (state.mode !== 'cams' && !$('#cctv').hidden) $('#cctv').hidden = true;
  if (state.mode === 'photo') {
    if (controls.enabled) controls.update();
    const n = photo.sample();
    if (photo.ready) {
      const badge = $('#pt-badge');
      badge.classList.toggle('done', n >= 400);
      $('#pt-text').textContent = n < 400 ? `Render real: refinando… ${Math.floor(n)} muestras (dejá la cámara quieta)` : `Render real listo (${Math.floor(n)} muestras)${PUBLIC ? '' : ' — podés guardarlo en Exportar'}`;
    }
    planMarker(now);
    return;
  }
  if (state.mode === 'cams' && cctv) {
    if (controls.enabled) controls.update();
    const w = engine.renderer.domElement.clientWidth, h = engine.renderer.domElement.clientHeight;
    renderCCTVGrid(engine, cctv.cams, { cols: 4, rows: 3, width: w, height: h, exposureFor: (p) => exposureAt(p) });
    updateCCTVClock(now);
    return;
  }
  if (stepWalk(dt)) active = true;
  if (controls.enabled && controls.update()) active = true;
  if (updateDoors(dt, engine.camera.position, state.tourPlaying ? sampleTour(state.tourT).chapter : null)) active = true;
  // ventiladores del estado actual
  if (state.variant === 'existing' && engine.camera.position.z > 4 && engine.camera.position.y < 4) {
    const fans = groups.existing.userData.fans ??= (() => { const a = []; groups.existing.traverse((o) => { if (o.name && /fan|ventilador|aspas|blades/i.test(o.name)) a.push(o); }); return a; })();
    for (const o of fans) o.rotation.y += dt * 4;
    active = true;
  }
  // exposición en transición
  if (Math.abs(engine.insideFactor - insideFactor(engine.camera.position)) > 0.01) active = true;
  if (!active && needs <= 0) return;
  needs--;
  const tourSplit = !!tourChapter?.split;
  if (state.compare || tourSplit) {
    const wipe = tourSplit ? state.wipeTour : state.wipe;
    const src = engine.renderer.domElement;
    splitCanvas.width = src.width; splitCanvas.height = src.height;
    splitCanvas.style.display = 'block';
    engine.renderSplit((v) => syncHides(v, state.stage2), wipe, splitCanvas);
    if (tourSplit) { $('#compare').hidden = false; $('#compare-line').style.left = `${wipe * 100}%`; }
  } else {
    if (!state.compare) splitCanvas.style.display = 'none';
    if (!state.compare && !$('#compare').hidden) $('#compare').hidden = true;
    engine.render(dt);
  }
  planMarker(now);
}
function planMarker(now) {
  if (planView && now - planMarkerT > 120) {
    planMarkerT = now;
    const d = new THREE.Vector3(); engine.camera.getWorldDirection(d);
    planView.setCameraMarker?.(engine.camera.position.x, engine.camera.position.z, Math.atan2(d.x, -d.z));
  }
}
function exposureAt(p) {
  const n = engine.nightFactor, inF = insideFactor(p);
  const base = LIGHTING.exposureDay + (LIGHTING.exposureNight - LIGHTING.exposureDay) * n;
  return base * (1 + ((LIGHTING.insideBoostDay - 1) * (1 - n) + (LIGHTING.insideBoostNight - 1) * n) * inF);
}
// ------------------------------------------------------------------ monitor de cámaras
function buildCCTVOverlay() {
  const host = $('#cctv');
  if (host.childElementCount || !cctv) return;
  host.style.gridTemplateColumns = 'repeat(4, 1fr)';
  host.style.gridTemplateRows = 'repeat(3, 1fr)';
  host.innerHTML = cctv.cams.map((c) => `<div class="tile"><span class="lbl">${c.id} · ${c.name.toUpperCase()}</span><span class="rec">REC</span><span class="ts" data-ts></span></div>`).join('');
}
let clockT = 0;
function updateCCTVClock(now) {
  if (now - clockT < 500) return;
  clockT = now;
  const hh = Math.floor(state.hour), mm = Math.floor((state.hour - hh) * 60), ss = Math.floor((now / 1000) % 60);
  const d = new Date();
  const txt = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  $$('#cctv [data-ts]').forEach((el) => { el.textContent = txt; });
  $('#cctv').classList.toggle('ir', engine.nightFactor > 0.6);
}

// ------------------------------------------------------------------ redimensionar
function onResize() {
  const w = innerWidth, h = innerHeight;
  engine.resize(w, h);
  dirty();
  if ($('#tour-cable')) updateCable(state.tourT / TOTAL);
}
addEventListener('resize', onResize);

// ------------------------------------------------------------------ persistencia (sobrevive a la recarga en vivo)
function persist() {
  if (!engine) return;
  const cam = engine.camera;
  const data = { ...state, recording: false, tourPlaying: false, cam: cam.position.toArray(), target: controls ? controls.target.toArray() : null, fov: cam.fov, mode: state.mode };
  try { sessionStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch { /* */ }
}
addEventListener('live-reload', persist);
addEventListener('beforeunload', persist);
function restoreCamera() {
  if (!saved?.cam) return;
  engine.camera.position.fromArray(saved.cam);
  if (saved.target) controls.target.fromArray(saved.target);
  if (saved.fov) { engine.camera.fov = saved.fov; engine.camera.updateProjectionMatrix(); }
  controls.update();
  if (saved.mode === 'plan') setMode('plan');
}

// ------------------------------------------------------------------ vistas de cámara para zonas e ítems
function viewZone(z) {
  const cx = (z.x0 + z.x1) / 2, cz = (z.z0 + z.z1) / 2;
  if (z.id === 'fondo') return flyTo([cx + 3, 3.2, z.z0 + 1], [cx, 1.2, cz + 4]);
  if (z.id === 'terraza' || z.id === 'patioDel' || z.id === 'carga') return flyTo([cx - 2, 1.7, -2.6], [cx, 1.4, 3]);
  if (z.id === 'entradaCasa') return flyTo([1.4, 1.6, -2.9], [4.2, 0.95, 2.4]);
  if (z.id === 'cochera') return flyTo([4.35, 1.95, 12.3], [4.0, 0.9, 6.8]);
  if (z.id === 'cocinaCasa') return flyTo([2.1, 1.6, 18.8], [-0.3, 1.0, 16.6]);
  if (z.id === 'duplexPB') return flyTo([3.9, 1.6, 44.0], [-3.4, 1.0, 46.8]);
  if (z.id === 'pileta') return flyTo([4.6, 1.7, 39.0], [-1.5, 0.3, 34.8]);
  if (z.id === 'bajadaSotano') return flyTo([-1.95, 1.4, 22.99], [-5.2, -1.9, 22.99]);
  const h = Math.min(1.6, (z.h || 2.8) - 0.4);
  flyTo([z.x0 + 0.5, h, z.z0 + 0.6], [cx, 1.1, z.z1 - 0.5]);
}
// equipamiento cuyo encuadre genérico cae dentro de un muro o de un mueble: se usan vistas ya probadas
const ITEM_VIEWS = {
  mesa1: [[-1.2, 1.6, -0.8], [-4.0, 1.1, 3.4]], mesa2: [[-1.2, 1.6, -0.8], [-4.0, 1.1, 3.4]], macetero1: [[-1.2, 1.6, -0.8], [-4.0, 1.1, 3.4]], pizarra: [[-1.2, 1.6, -0.8], [-4.0, 1.1, 3.4]],
  tiguan: [[1.4, 1.6, -2.9], [4.2, 0.95, 2.4]], kangoo: [[4.35, 1.95, 12.3], [4.0, 0.9, 6.8]], motoDelivery: [[4.35, 1.95, 12.3], [4.0, 0.9, 6.8]],
  tallerBanco: [[4.3, 1.6, 11.25], [2.8, 1.1, 14.2]], tallerRepuestos: [[4.3, 1.6, 11.25], [2.8, 1.1, 14.2]], tallerLavarropas: [[4.3, 1.6, 11.25], [2.8, 1.0, 15.4]],
  estanteriaAlcohol: [[-2.6, 1.6, 7.0], [2.2, 1.2, 11.6]], maquinaHielo: [[-0.6, 1.6, 14.0], [2.1, 0.9, 15.6]],
  camaDorm1: [[-2.85, 1.6, 21.85], [-3.6, 0.6, 19.9]], escaleraDepto: [[4.3, 1.6, 11.25], [5.0, 2.0, 15.5]],
};
function viewItem(it) {
  if (ITEM_VIEWS[it.id]) return flyTo(...ITEM_VIEWS[it.id]);
  const dirs = { N: [0, -1], S: [0, 1], E: [1, 0], O: [-1, 0] };
  const d = dirs[it.face] || [-1, 0];
  const dist = Math.max(2.2, Math.max(it.w, it.d) * 0.9);
  flyTo([it.x + d[0] * dist + 0.4, 1.6, it.z + d[1] * dist - 0.3], [it.x, 1.0, it.z]);
}
function viewPhoto(p) {
  const h = (p.heading || 0) * Math.PI / 180;
  const dir = [Math.sin(h), -Math.cos(h)];
  const indoor = p.z > 5.7 && p.z < 22.4 && Math.abs(p.x) < 5.6;
  if (state.mode !== 'orbit') setMode('orbit');
  flyTo([p.x, 1.55, p.z], [p.x + dir[0] * 3, indoor ? 1.3 : 1.6, p.z + dir[1] * 3], 1200, 62);
  setTimeout(() => { engine.camera.fov = 62; engine.camera.updateProjectionMatrix(); }, 1250);
}

// ------------------------------------------------------------------ interfaz
const IDEAS = [
  { id: 'bebidas', title: 'Pared de bebidas que se ve desde la calle', text: 'Heladeras exhibidoras a los dos lados y, en el medio, la estantería de bebidas con alcohol: 2,9 m de largo, cinco niveles de madera sobre perfil metálico y fondo de chapa negra con LED.', why: 'Va sobre la pared izquierda mirando desde la calle: el que viene por la calle la ve encendida a través de la vidriera.', sw: ['#eaf4ff', '#17171a', '#ffd2a1'], view: [[-2.6, 1.6, 7.0], [2.2, 1.2, 11.6]] },
  { id: 'caja', title: 'Mostrador con caja y kiosco', text: 'Mostrador de madera y hierro a la derecha, con posnet y PC, y detrás del cajero la pared de cigarrillos y golosinas.', why: 'Desde la caja se ve la puerta, la terraza y todo el salón, y se cobra todo en un solo lugar.', sw: ['#9b6b3d', '#4a2f1c', '#f2c14e'], view: [[-1.6, 1.6, 7.4], [-4.6, 1.2, 8.2]] },
  { id: 'fiambreria', title: 'Fiambrería al corte', text: 'Vitrina refrigerada con fiambres y quesos, cortadora y balanza a la vista: se corta en el momento, frente al cliente.', why: 'Es el rincón rústico del local: ladrillo visto, madera, fiambres colgados y pizarra de precios, pegado a la cocina.', sw: ['#9a5236', '#b9bcbf', '#f3e6c8'], view: [[-0.9, 1.6, 12.6], [-4.5, 1.1, 12.3]] },
  { id: 'chapa', title: 'Chapa negra, madera y luz cálida', text: 'Salón y frente en chapa negro grafito, ladrillo visto en la fiambrería, vigas y listones de madera en el techo y colgantes de luz cálida.', why: 'Es resistente y se limpia fácil. En la cocina y la sala de hielo no va: ahí las paredes son claras y lavables.', sw: ['#151517', '#a8763f', '#f5a524'], view: [[-1.05, 1.62, 7.2], [-1.05, 1.6, 13]] },
  { id: 'terraza', title: 'Mesitas en el frente', text: 'El patio techado pasa a ser terraza: mesitas, barra alta, jardín vertical, guirnaldas y techo de chapa con listones de madera.', why: 'El frente mira al norte y le da el sol casi todo el año, por eso el techo; de noche las guirnaldas la vuelven un lugar para quedarse.', sw: ['#2b2b2e', '#a8763f', '#4d7a35'], view: [[-6.2, 1.7, -3.2], [-3.2, 1.2, 3.2]] },
  { id: 'cocina', title: 'Cocina con pasaplatos', text: 'Línea de cocción bajo campana, mesada de pase, pileta doble y heladera; se despacha al salón por el pasaplatos.', why: 'Azulejo blanco hasta 2 m, como pide el Código Alimentario. Comparte la pared con la fiambrería.', sw: ['#b9bcbf', '#e9e9e6', '#4b4c4f'], view: [[-1.9, 1.6, 14.0], [-4.8, 1.1, 15.6]] },
  { id: 'hielo', title: 'Sala de hielo', text: 'Máquina de hielo, freezers para las bolsas y mesa de embolsado.', why: 'Está al lado de la cocina, con puerta propia desde el salón para reponer las heladeras.', sw: ['#e9f6ff', '#1f7fc2', '#b9bcbf'], view: [[-0.6, 1.6, 14.0], [2.1, 0.9, 15.6]] },
  { id: 'pasillo', title: 'Cochera, taller y living en el pasillo', text: 'La Kangoo entra por el portón; atrás está el taller, con banco, pared de herramientas y repuestos de lavarropas y aires; al fondo, un living con sillón y tele para recibir.', why: 'Todo por la entrada independiente: la familia y los clientes del taller no pasan por el negocio.', sw: ['#9a5236', '#4b4c4f', '#ffb066'], view: [[4.3, 1.6, 11.25], [2.8, 1.1, 14.2]] },
  { id: 'casa', title: 'La casa: cocina, piezas y baño', text: 'La cocina de la casa va en el cuarto de piso calcáreo; atrás quedan la pieza chica, el dormitorio grande y el baño de siempre. Con la casita del fondo suma tres dormitorios.', why: 'Se respetan los muros y el baño que ya existen; cambian terminaciones y muebles.', sw: ['#9c8466', '#d4d0c8', '#a8763f'], view: [[2.1, 1.6, 18.8], [-0.3, 1.0, 16.6]] },
  { id: 'casita', title: 'Patio, casita y sótano', text: 'La casita separada del fondo pasa a tener un dormitorio, un estudio y un baño; la bajada al sótano queda como bodega.', why: 'La casita y la bajada al sótano ya existen y salen en las fotos; adentro del sótano no hay fotos, así que la bodega es una propuesta.', sw: ['#d4d0c8', '#4d7a35', '#a8763f'], view: [[0.6, 1.7, 25.0], [-2.2, 0.4, 22.9]] },
  { id: 'camaras', title: '12 cámaras de seguridad', text: 'Domos adentro y bullets afuera: veredas, terraza, entrada, caja, bebidas, góndolas y fiambrería, cocina, hielo, pasillo, patio y fondo.', why: 'Tocá “Cámaras” abajo a la izquierda para ver cómo se verían en el monitor, con visión nocturna.', sw: ['#f1f1ee', '#0b0c0e', '#ff3030'], view: [[-0.6, 2.4, 8.5], [-4.3, 1.0, 7.6]] },
  { id: 'pileta', title: 'Pileta con cascada y hamacas paraguayas', stage2: true, text: 'Pileta de 7 × 3,5 m con escalera romana y una cascadita, deck con reposeras y, bajo el nogal, hamacas paraguayas con mesitas.', why: 'Va antes del nogal, al sol, y el árbol queda como sombra del jardín.', sw: ['#3fb6c9', '#a8763f', '#4d7a35'], view: [[4.6, 1.7, 39.0], [-1.5, 0.3, 34.8]] },
  { id: 'deptos', title: 'Dúplex y departamento arriba', stage2: true, text: 'Atrás del nogal, un dúplex de dos dormitorios con living-comedor-cocina abajo; arriba del negocio, otro departamento con terraza sobre la casa.', why: 'La planta alta del dúplex se retira para no chocar con la copa del nogal; al depto de arriba se sube por una escalera propia desde el pasillo.', sw: ['#d9d6cf', '#a8763f', '#1b1b1d'], view: [[-1.0, 1.7, 38.5], [0, 2.6, 45.5]] },
];

if (PUBLIC) {
  const k = IDEAS.findIndex((d) => d.id === 'camaras'); if (k >= 0) IDEAS.splice(k, 1);
  for (const d of IDEAS) d.text = d.text.replace('el taller de el dueño', 'el taller');
}

// [nombre, posición, mira a, opciones] — s2: necesita la etapa 2 (pileta y deptos)
const VIEWS = [
  ['Frente desde la vereda de enfrente', [-9.5, 1.7, -14], [-0.8, 2.2, 4]],
  ['Frente en diagonal (llegando por la calle)', [-24, 1.7, -9], [0, 2.0, 7]],
  ['Vereda oeste', [-12, 1.7, -2.2], [0, 1.6, 2.5]],
  ['Vereda este', [11, 1.7, -2.2], [0, 1.6, 2.5]],
  ['La Tiguan en la entrada', [1.4, 1.6, -2.9], [4.2, 0.95, 2.4]],
  ['Terraza con mesitas', [-1.2, 1.6, -0.8], [-4.0, 1.1, 3.4]],
  ['Entrada al salón', [-1.2, 1.62, 4.3], [-1.2, 1.4, 13]],
  ['Caja y mostrador', [-1.6, 1.6, 7.4], [-4.6, 1.2, 8.2]],
  ['Pared de bebidas', [-2.6, 1.6, 7.0], [2.2, 1.2, 11.6]],
  ['Góndolas', [-1.05, 1.65, 7.2], [-1.05, 1.0, 13]],
  ['Fiambrería', [-0.9, 1.6, 12.6], [-4.5, 1.1, 12.3]],
  ['Cocina del local', [-1.9, 1.6, 14.0], [-4.8, 1.1, 15.6]],
  ['Sala de hielo', [-0.6, 1.6, 14.0], [2.1, 0.9, 15.6]],
  ['Cochera con la Kangoo', [4.35, 1.95, 12.3], [4.0, 0.9, 6.8]],
  ['Taller', [4.3, 1.6, 11.25], [2.8, 1.1, 14.2]],
  ['Living del pasillo', [3.3, 1.55, 16.0], [5.0, 0.8, 18.6]],
  ['Cocina de la casa', [2.1, 1.6, 18.8], [-0.3, 1.0, 16.6]],
  ['Pieza chica', [2.25, 1.6, 20.0], [-0.3, 0.7, 21.0]],
  ['Dormitorio grande', [-2.85, 1.6, 21.85], [-3.6, 0.6, 19.9]],
  ['Patio y bajada al sótano', [0.6, 1.7, 25.0], [-2.2, 0.4, 22.9]],
  ['Sótano (bodega)', [-5.2, -1.0, 22.1], [-3.0, -1.6, 20.6]],
  ['Casita: estudio', [3.6, 1.6, 26.2], [0.8, 1.0, 28.8]],
  ['Quincho con hamaca paraguaya', [2.0, 1.6, 33.0], [-3.4, 1.0, 30.9]],
  ['Pileta con cascada', [4.6, 1.7, 39.0], [-1.5, 0.3, 34.8], { s2: true }],
  ['Hamacas bajo el nogal', [-3.8, 1.6, 37.8], [1.0, 1.0, 41.4]],
  ['Dúplex del fondo', [-1.0, 1.7, 38.5], [0, 2.6, 45.5], { s2: true }],
  ['Living del dúplex', [3.9, 1.6, 44.0], [-3.4, 1.0, 46.8], { s2: true }],
  ['Departamento de arriba', [1.6, 5.05, 20.6], [-0.6, 4.3, 14.0], { s2: true }],
  ['Desde arriba', [0.01, 38, 23.5], [0, 0, 23.5]],
];
if (PUBLIC) for (const v of VIEWS) v[0] = v[0].replace('llegando por la calle', 'llegando por la calle').replace('Taller ', 'Taller');

function setupUI() {
  const vs = $('#views');
  vs.innerHTML = '<option value="">Ir a…</option>' + VIEWS.map((v, i) => `<option value="${i}">${v[0]}</option>`).join('');
  vs.addEventListener('change', () => {
    const v = VIEWS[+vs.value]; vs.value = '';
    if (!v) return;
    if (state.mode === 'walk' || state.mode === 'plan' || state.mode === 'cams') setMode('orbit');
    if (state.compare) setCompare(false);
    const opt = v[3] || {};
    const inside = insideFactor(new THREE.Vector3(...v[1])) > 0.5 || (v[1][2] > 4 && v[1][1] < 3 && v[1][1] > -2);
    applyCut(v[0] === 'Desde arriba');
    if ((v[1][2] > 22.5 || opt.s2 || v[1][1] < 0) && state.variant !== 'proposal') applyVariant('proposal');
    if (opt.s2 && !state.stage2) { applyStage2(true); persist(); }
    flyTo(v[1], v[2], 1300, inside ? 60 : 50);
  });
  // variante
  $$('.top-controls [data-variant]').forEach((b) => b.addEventListener('click', () => { if (state.compare) setCompare(false); applyVariant(b.dataset.variant); }));
  $('#btn-compare').addEventListener('click', () => setCompare(!state.compare));
  setupCompareDrag();
  $('#app').insertBefore(splitCanvas, $('#compare'));
  $('#app').appendChild(bigCaption); $('#app').appendChild(fadeEl);
  // hora
  $('#hour').addEventListener('input', (e) => setHour(parseFloat(e.target.value)));
  // modos
  $$('.modes [data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $('#btn-cut').addEventListener('click', () => { applyCut(!state.cut); persist(); });
  $('#btn-stage2').addEventListener('click', () => { applyStage2(!state.stage2); if (state.stage2 && state.variant !== 'proposal') applyVariant('proposal'); persist(); });
  // nombre del negocio
  const biz = $('#biz-name'); biz.value = state.bizName;
  biz.addEventListener('input', () => setBizName(biz.value));
  biz.addEventListener('change', persist);
  // recorrido
  buildTourBar();
  $('#tour-play').addEventListener('click', () => (state.tourPlaying ? stopTour() : playTour()));
  // panel
  const setDrawer = (open) => { state.drawer = open; app.classList.toggle('drawer-closed', !open); $('#drawer-toggle').setAttribute('aria-expanded', String(open)); setTimeout(() => { onResize(); }, 320); persist(); };
  $('#drawer-toggle').addEventListener('click', () => setDrawer(!state.drawer));
  setDrawer(state.drawer);
  const setTab = (t) => { state.tab = t; $$('.tabs [data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t))); $$('.tab').forEach((p) => { p.hidden = p.dataset.tab !== t; }); persist(); };
  $$('.tabs [data-tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
  setTab(state.tab);
  // fotos
  const grid = $('#photo-grid');
  grid.innerHTML = photos.map((p, i) => `<button type="button" data-i="${i}" title="Foto ${p.id} — ${p.time}"><img loading="lazy" src="${p.thumb}" alt="Foto ${p.id} del relevamiento"><span>${p.id}</span></button>`).join('');
  grid.addEventListener('click', (e) => { const b = e.target.closest('button[data-i]'); if (b) openPhoto(+b.dataset.i); });
  $('#lb-close').addEventListener('click', closePhoto);
  $('#lb-prev').addEventListener('click', () => openPhoto((lbIndex - 1 + photos.length) % photos.length));
  $('#lb-next').addEventListener('click', () => openPhoto((lbIndex + 1) % photos.length));
  $('#lb-go').addEventListener('click', () => { const p = photos[lbIndex]; closePhoto(); applyVariant('existing'); viewPhoto(p); });
  addEventListener('keydown', (e) => {
    if ($('#lightbox').hidden) return;
    if (e.key === 'Escape') closePhoto();
    if (e.key === 'ArrowLeft') openPhoto((lbIndex - 1 + photos.length) % photos.length);
    if (e.key === 'ArrowRight') openPhoto((lbIndex + 1) % photos.length);
  });
  // ideas
  $('#ideas').innerHTML = IDEAS.map((d) => `<li><button type="button" data-id="${d.id}"><h4>${d.title}</h4><p>${d.text}</p><p class="why">${d.why}</p><span class="swatches">${d.sw.map((c) => `<i style="background:${c}"></i>`).join('')}</span></button></li>`).join('');
  $('#ideas').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-id]'); if (!b) return;
    const d = IDEAS.find((x) => x.id === b.dataset.id);
    if (state.compare) setCompare(false);
    if (state.mode !== 'orbit') setMode('orbit');
    applyVariant('proposal'); applyCut(false);
    if (d.stage2) applyStage2(true);
    flyTo(d.view[0], d.view[1]);
  });
  // exportar
  $('#btn-record')?.addEventListener('click', recordVideo);
  $('#btn-rec-cancel')?.addEventListener('click', () => { recCancel = true; });
  $('#btn-still')?.addEventListener('click', () => saveStill(`vista_${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`));
  $('#btn-stills-all')?.addEventListener('click', saveKeyStills);
  $('#btn-photo-real')?.addEventListener('click', () => savePhotoReal());
  $('#btn-svg')?.addEventListener('click', () => {
    if (!planView?.exportSVG) return toast('El plano todavía no está listo.');
    const blob = new Blob([planView.exportSVG()], { type: 'image/svg+xml' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `plano_${planView.getMode?.() || 'propuesta'}.svg`; a.click();
  });
  $$('[data-quality]').forEach((b) => b.addEventListener('click', () => {
    $$('[data-quality]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    state.quality = b.dataset.quality; engine.setQuality(state.quality); persist(); dirty();
  }));
  $$('[data-quality]').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.quality === state.quality)));
  // atajos
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || state.mode === 'walk') return;
    if (e.code === 'Space') { e.preventDefault(); state.tourPlaying ? stopTour() : playTour(); }
    if (e.key === 'h') applyVariant('existing');
    if (e.key === 'p') applyVariant('proposal');
  });
  setInterval(persist, 4000);
}

let lbIndex = 0;
function openPhoto(i) {
  lbIndex = i;
  const p = photos[i];
  $('#lb-img').src = p.full || p.thumb;
  $('#lb-img').alt = `Foto ${p.id}`;
  const dirs = ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'];
  const d = dirs[Math.round(((p.heading || 0) % 360) / 45) % 8];
  $('#lb-cap').textContent = `Foto ${p.id} — 3/12, ${p.time} — mirando al ${d}`;
  $('#lightbox').hidden = false;
  planView?.highlightPhoto?.(p.id);
}
function closePhoto() { $('#lightbox').hidden = true; }

async function setupPlan() {
  const mod = await tryImport('./plan2d.js');
  const host = $('#plan');
  if (!mod?.createPlanView) { host.innerHTML = '<p class="note" style="padding:12px">Los planos se están terminando de dibujar; aparecen solos en unos minutos.</p>'; return; }
  try {
    // versión pública: sin dirección, sin nombres de calles y sin las cámaras de seguridad en el plano
    const planLayout = PUBLIC ? publicLayout(layout) : layout;
    if (PUBLIC) {
      document.querySelector('[data-plan="block"]')?.remove();
      if (state.plan === 'block') state.plan = 'proposal';
    }
    planView = mod.createPlanView(host, {
      layout: planLayout, photos, mode: state.plan,
      onPhotoClick: (p) => openPhoto(photos.indexOf(photos.find((x) => x.id === p.id))),
      onZoneClick: (z, mode) => { if (mode === 'existing') applyVariant('existing'); else if (mode === 'proposal') applyVariant('proposal'); if (z.stage === 2 && !state.stage2) applyStage2(true); if (state.mode !== 'orbit') setMode('orbit'); applyCut(false); viewZone(z); },
      onItemClick: (it) => { applyVariant('proposal'); if (it.stage === 2 && !state.stage2) applyStage2(true); if (state.mode !== 'orbit') setMode('orbit'); applyCut(false); viewItem(it); },
    });
  } catch (e) { console.error(e); host.innerHTML = `<p class="note" style="padding:12px">No se pudo dibujar el plano: ${e.message}</p>`; return; }
  $$('[data-plan]').forEach((b) => {
    b.setAttribute('aria-checked', String(b.dataset.plan === state.plan));
    b.addEventListener('click', () => { state.plan = b.dataset.plan; $$('[data-plan]').forEach((x) => x.setAttribute('aria-checked', String(x === b))); planView.setMode(state.plan); persist(); });
  });
}

let toastTimer;
function toast(msg, ms = 4200) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// ------------------------------------------------------------------ grabación de video y renders
let recCancel = false;
const VW = 1920, VH = 1080, FPS = 30, SS = 1.5;

function drawOverlay(g, S, w, h) {
  // subtítulo
  const a = S.caption;
  if (a > 0.01) {
    g.save();
    g.globalAlpha = a;
    const grd = g.createLinearGradient(0, h * 0.62, 0, h);
    grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.62)');
    g.fillStyle = grd; g.fillRect(0, h * 0.62, w, h * 0.38);
    g.fillStyle = '#ece7dd'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 18;
    g.font = `800 ${Math.round(h * 0.062)}px "Big Shoulders Display", "Arial Narrow", sans-serif`;
    g.fillText(S.chapter.title, w * 0.06, h * 0.86);
    g.font = `500 ${Math.round(h * 0.026)}px Inter, Arial, sans-serif`;
    g.fillStyle = '#d8d2c6';
    g.fillText(S.chapter.text, w * 0.06, h * 0.86 + h * 0.05);
    g.restore();
  }
  // firma discreta
  g.save();
  g.globalAlpha = 0.75; g.fillStyle = '#f5a524';
  g.font = `800 ${Math.round(h * 0.03)}px "Big Shoulders Display", sans-serif`;
  g.textAlign = 'right';
  g.fillText((state.bizName || 'M&L').toUpperCase(), w * 0.95, h * 0.08);
  g.fillStyle = '#ece7dd'; g.font = `500 ${Math.round(h * 0.017)}px Inter, sans-serif`;
  g.fillText(PUBLIC ? 'San Vicente, Córdoba' : 'San Vicente, Córdoba', w * 0.95, h * 0.08 + h * 0.03);
  g.restore();
  if (S.split && S.wipe > 0.001 && S.wipe < 0.999) {
    const x = w * S.wipe;
    g.fillStyle = '#ece7dd'; g.fillRect(x - 2, 0, 4, h);
    g.font = `800 ${Math.round(h * 0.034)}px "Big Shoulders Display", sans-serif`;
    g.textAlign = 'right'; g.fillText('HOY', x - 18, h * 0.12);
    g.textAlign = 'left'; g.fillStyle = '#ffd27a'; g.fillText('PROPUESTA', x + 18, h * 0.12);
  }
  if (S.fade > 0.001) { g.fillStyle = `rgba(0,0,0,${S.fade})`; g.fillRect(0, 0, w, h); }
}

function drawCCTVLabels(g, w, h, t) {
  const cols = 4, rows = 3, tw = w / cols, th = h / rows;
  const hh = Math.floor(state.hour), mm = Math.floor((state.hour - hh) * 60), ss = Math.floor(t % 60);
  const d = new Date();
  const ts = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  g.save();
  g.font = '600 20px Consolas, monospace'; g.textBaseline = 'top';
  cctv.cams.forEach((c, i) => {
    const x = (i % cols) * tw, y = Math.floor(i / cols) * th;
    g.strokeStyle = 'rgba(0,0,0,.9)'; g.lineWidth = 3; g.strokeRect(x, y, tw, th);
    g.fillStyle = '#f2f2f2'; g.shadowColor = '#000'; g.shadowBlur = 4;
    g.textAlign = 'left'; g.fillText(`${c.id} · ${c.name.toUpperCase()}`, x + 12, y + 10);
    g.textAlign = 'right'; g.font = '500 17px Consolas, monospace'; g.fillText(ts, x + tw - 12, y + th - 28);
    g.fillStyle = (Math.floor(t * 2) % 2) ? '#ff3030' : 'rgba(255,48,48,.25)';
    g.beginPath(); g.arc(x + tw - 70, y + 20, 7, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ff4d4d'; g.font = '700 17px Consolas, monospace'; g.fillText('REC', x + tw - 14, y + 11);
    g.font = '600 20px Consolas, monospace';
  });
  g.restore();
}

async function post(url, body, type = 'image/jpeg') {
  const r = await fetch(url, { method: 'POST', body, headers: body ? { 'Content-Type': type } : {} });
  if (!r.ok) throw new Error(`${url}: ${r.status} ${await r.text()}`);
  return r.json();
}

function enterRecording(w, h, ss) {
  state.recording = true;
  app.classList.add('recording');
  if (state.compare) setCompare(false);
  if (state.tourPlaying) stopTour();
  controls.enabled = false;
  engine.resize(w, h, ss);
}
function exitRecording() {
  state.recording = false;
  app.classList.remove('recording');
  controls.enabled = state.mode !== 'walk';
  onResize();
  applyVariant(state.variant, true);
  dirty(4);
}

/** Graba el recorrido. only: lista de ids de capítulos (por defecto, todos); name: nombre del archivo. */
async function recordVideo({ name = 'recorrido', only = null } = {}) {
  if (state.recording) return;
  const use = (c) => !only || only.includes(c.id);
  // en la versión pública no está la pestaña Exportar: se graba igual (desde la consola), sin barra de progreso
  const btn = $('#btn-record') || { disabled: false };
  btn.disabled = true; recCancel = false;
  const progEl = $('#rec-progress'); if (progEl) progEl.hidden = false;
  const bar = $('#rec-bar') || { style: {} }, txt = $('#rec-text') || { textContent: '' };
  const prev = { variant: state.variant, hour: state.hour, cut: state.cut, stage2: state.stage2, cam: engine.camera.position.clone(), target: controls.target.clone(), fov: engine.camera.fov };
  const out = document.createElement('canvas'); out.width = VW; out.height = VH;
  const g = out.getContext('2d');
  const total = CHAPTERS.filter(use).reduce((a, c) => a + Math.round(c.dur * FPS), 0);
  let done = 0;
  const t0 = performance.now();
  try {
    const st = await post(`/rec/start?name=${encodeURIComponent(name)}`, null);
    if (!st.ffmpeg) throw new Error('El servidor no encontró ffmpeg en esta PC.');
    enterRecording(VW, VH, SS);
    for (let i = 0; i < CHAPTERS.length; i++) {
      const c = CHAPTERS[i];
      if (!use(c)) continue;
      await post(`/rec/scene/begin?i=${i}&fps=${FPS}`, null);
      const frames = Math.round(c.dur * FPS);
      lastChapter = -1;
      for (let f = 0; f < frames; f++) {
        if (recCancel) throw new Error('cancelado');
        const S = sampleChapter(i, f / FPS);
        S.split = !!c.split;
        applyTourSample(S, { forVideo: true });
        const dt = f === 0 ? 0 : 1 / FPS;
        if (anim) anim.update(chapterStart(i) + f / FPS, { variant: c.variant });
        updateDoors(dt, engine.camera.position, c);
        if (c.cams && cctv) {
          renderCCTVGrid(engine, cctv.cams, { cols: 4, rows: 3, width: VW, height: VH, exposureFor: (p) => exposureAt(p) });
          g.filter = engine.nightFactor > 0.6 ? 'grayscale(1) contrast(1.25) brightness(1.1)' : 'none';
          g.drawImage(engine.renderer.domElement, 0, 0, VW, VH);
          g.filter = 'none';
          drawCCTVLabels(g, VW, VH, chapterStart(i) + f / FPS);
        } else if (c.split) {
          engine.renderSplit((v) => syncHides(v, state.stage2), S.wipe, out);
        } else {
          engine.render(dt, { snapExposure: f === 0 });
          g.drawImage(engine.renderer.domElement, 0, 0, VW, VH);
        }
        drawOverlay(g, S, VW, VH);
        const blob = await new Promise((r) => out.toBlob(r, 'image/jpeg', 0.92));
        await post(`/rec/frame?i=${i}`, blob);
        done++;
        if (done % 3 === 0) {
          const el = (performance.now() - t0) / 1000, eta = (el / done) * (total - done);
          bar.style.width = `${(done / total) * 100}%`;
          txt.textContent = `Escena ${i + 1} de ${CHAPTERS.length} (${c.name}) — cuadro ${done} de ${total} — faltan ~${Math.ceil(eta / 60)} min`;
          await tick();
        }
      }
      await post(`/rec/scene/end?i=${i}`, null);
    }
    txt.textContent = 'Uniendo escenas…';
    const fin = await post('/rec/finish', null);
    bar.style.width = '100%';
    txt.textContent = `Listo: ${fin.file}`;
    toast('Video guardado en la carpeta video del proyecto.', 7000);
  } catch (e) {
    console.error(e);
    txt.textContent = e.message === 'cancelado' ? 'Grabación cancelada.' : `No se pudo grabar: ${e.message}`;
  } finally {
    exitRecording();
    state.stage2 = prev.stage2; applyVariant(prev.variant, true); applyCut(prev.cut); applyStage2(prev.stage2); setHour(prev.hour, true);
    engine.camera.position.copy(prev.cam); controls.target.copy(prev.target); engine.camera.fov = prev.fov; engine.camera.updateProjectionMatrix();
    btn.disabled = false;
  }
}

async function saveStill(name, { w = 3840, h = 2160 } = {}) {
  const wasRec = state.recording;
  if (!wasRec) enterRecording(w, h, 1);
  try {
    engine.render(0, { snapExposure: true });
    engine.render(0);
    const blob = await new Promise((r) => engine.renderer.domElement.toBlob(r, 'image/jpeg', 0.95));
    try {
      const res = await post(`/rec/still?name=${encodeURIComponent(name)}`, blob);
      if (!wasRec) toast(`Imagen guardada: ${res.file}`);
    } catch {
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${name}.jpg`; a.click();
    }
  } finally { if (!wasRec) exitRecording(); }
}

async function saveKeyStills() {
  const prev = { variant: state.variant, hour: state.hour, cut: state.cut, stage2: state.stage2, cam: engine.camera.position.clone(), target: controls.target.clone() };
  const ci = (id) => CHAPTERS.findIndex((c) => c.id === id);
  // [nombre del archivo, capítulo, momento dentro del capítulo (0..1)]
  const picks = [
    ['01_fachada_hoy', 'hoy', 0.5], ['02_fachada_propuesta', 'antesdespues', 0.95], ['03_desde_el_auto', 'auto', 0.85], ['04_terraza', 'terraza', 0.7],
    ['05_salon_bebidas', 'salon', 0.85], ['06_fiambreria', 'fiambreria', 0.6], ['07_cocina', 'cocina', 0.5], ['08_cochera_y_taller', 'pasillo', 0.45],
    ['09_casa_desde_arriba', 'casa', 0.5], ['10_pileta_cascada', 'pileta', 0.9], ['11_duplex', 'duplex', 0.15], ['12_noche', 'noche', 0.85],
  ].filter((p) => ci(p[1]) >= 0);
  enterRecording(3840, 2160, 1);
  try {
    for (const [name, id, u] of picks) {
      const i = ci(id);
      lastChapter = -1;
      const S = sampleChapter(i, CHAPTERS[i].dur * u);
      if (CHAPTERS[i].split) { S.chapter = { ...CHAPTERS[i], split: false, variant: 'proposal' }; }
      applyTourSample(S, { forVideo: true });
      if (anim) anim.update(chapterStart(i) + CHAPTERS[i].dur * u, { variant: S.chapter.variant });
      updateDoors(0, engine.camera.position, S.chapter);
      await saveStill(name);
      await tick();
    }
    toast(`Se guardaron ${picks.length} imágenes en la carpeta renders.`, 7000);
  } finally {
    exitRecording();
    state.stage2 = prev.stage2; applyVariant(prev.variant, true); applyCut(prev.cut); applyStage2(prev.stage2); setHour(prev.hour, true);
    engine.camera.position.copy(prev.cam); controls.target.copy(prev.target);
  }
}

async function savePhotoReal(name = `foto_real_${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`, target = 600) {
  if (state.mode !== 'photo') { setMode('photo'); await new Promise((r) => setTimeout(r, 400)); }
  const btn = $('#btn-photo-real'); if (btn) btn.disabled = true;
  try {
    while (!photo.ready) await new Promise((r) => setTimeout(r, 200));
    state.recording = true;
    engine.resize(1920, 1080, 1);
    photo.resetAccumulation();
    const t0 = performance.now();
    while (photo.samples < target && performance.now() - t0 < 240000) {
      photo.sample();
      $('#pt-text').textContent = `Guardando foto real: ${Math.floor(photo.samples)} de ${target} muestras…`;
      await tick();
    }
    const blob = await new Promise((r) => engine.renderer.domElement.toBlob(r, 'image/jpeg', 0.95));
    try { const res = await post(`/rec/still?name=${encodeURIComponent(name)}`, blob); toast(`Foto real guardada: ${res.file}`, 7000); }
    catch { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${name}.jpg`; a.click(); }
  } finally {
    state.recording = false; onResize(); photo.resetAccumulation(); if (btn) btn.disabled = false;
  }
}

// exponer para pruebas desde la consola / automatización
window.distribuidora = { savePhotoReal, get photo() { return photo; }, state, get engine() { return engine; }, get ctx() { return ctx; }, recordVideo, saveKeyStills, saveStill, playTour, setHour, applyVariant, setMode, flyTo, LIGHTING };

boot().catch((e) => { console.error(e); fail(e.stack || e.message); });
