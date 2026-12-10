// =====================================================================
// phototex.js — texturas REALES sacadas de las fotos del relevamiento.
// Si existe assets/tex/manifest.json, reemplaza el color de los materiales
// del estado actual (pisos, ladrillos, muros, vereda, pasto) por la foto
// rectificada, a escala real. Los relieves (normal/roughness) se mantienen.
// =====================================================================
import * as THREE from 'three';

const MAP = {
  piso_ceramico: 'tileBeige',
  calcareo: 'calcareo',
  azulejo_banio: 'tileBrownBath',
  ladrillo_encalado: 'brickWhitewashed',
  revoque_cemento: 'concreteWall',
  bloque_hormigon: 'blockWall',
  ladrillo_rojo: 'brickRed',
  pasto: 'grass',
  vereda: 'sidewalkTiles',
  madera_puerta: 'woodDoor',
};

export async function applyPhotoTextures(M, renderer) {
  let man;
  try {
    const r = await fetch('assets/tex/manifest.json', { cache: 'no-store' });
    if (!r.ok) return [];
    man = await r.json();
  } catch { return []; }
  const loader = new THREE.TextureLoader();
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const done = [];
  const jobs = Object.entries(man.materials || {}).map(async ([name, info]) => {
    const key = MAP[name];
    if (!key || !M[key] || !info.file) return;
    try {
      const tex = await loader.loadAsync(info.file);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = aniso;
      const [mu, mv] = info.meters || [1, 1];
      tex.repeat.set(1 / mu, 1 / mv);
      const m = M[key];
      m.map = tex;
      if (m.color) m.color.set(0xffffff);
      // la foto ya trae juntas y relieve: se quita el relieve procedural para que no aparezcan juntas dobles
      m.normalMap = null; m.bumpMap = null;
      m.needsUpdate = true;
      done.push(key);
    } catch (e) { console.warn('Textura de foto no disponible:', name, e); }
  });
  await Promise.all(jobs);
  return done;
}
