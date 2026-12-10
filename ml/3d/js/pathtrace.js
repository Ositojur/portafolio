// =====================================================================
// pathtrace.js — modo "Foto real": trazado de rayos progresivo en la GPU
// (three-gpu-pathtracer 0.0.23, WebGL2). Mientras la cámara se mueve se ve
// el render rápido; al quedarse quieta, la imagen se refina sola hasta
// verse como una foto: luz rebotada, sombras suaves, vidrios y emisivos reales.
// =====================================================================
import * as THREE from 'three';

const BASE = 'https://cdn.jsdelivr.net/npm/three-gpu-pathtracer@0.0.23/src/';
let lib = null;

async function loadLib() {
  if (lib) return lib;
  const [core, grad] = await Promise.all([
    import(BASE + 'core/WebGLPathTracer.js'),
    import(BASE + 'textures/GradientEquirectTexture.js'),
  ]);
  lib = { WebGLPathTracer: core.WebGLPathTracer, GradientEquirectTexture: grad.GradientEquirectTexture };
  return lib;
}

/** Convierte InstancedMesh en mallas normales (agrupadas por color) para el trazador. */
function bakeInstances(root) {
  const baked = [], hidden = [];
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  root.traverseVisible((o) => {
    if (!o.isInstancedMesh || o.count === 0) return;
    const groups = new Map();
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m4);
      let key = 'x';
      if (o.instanceColor) { o.getColorAt(i, col); key = col.getHexString(); }
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m4.clone());
    }
    const srcGeo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of [...srcGeo.attributes ? Object.keys(srcGeo.attributes) : []]) if (!['position', 'normal', 'uv'].includes(k)) srcGeo.deleteAttribute(k);
    for (const [key, mats] of groups) {
      const parts = mats.map((mm) => srcGeo.clone().applyMatrix4(mm));
      const merged = mergeSimple(parts);
      if (!merged) continue;
      const baseMat = Array.isArray(o.material) ? o.material[0] : o.material;
      let mat = baseMat;
      if (key !== 'x') {
        mat = baseMat.clone();
        const c = new THREE.Color('#' + key);
        mat.color = baseMat.color ? baseMat.color.clone().multiply(c) : c;
      }
      const mesh = new THREE.Mesh(merged, mat);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(o.matrixWorld);
      mesh.matrixWorld.copy(o.matrixWorld);
      baked.push(mesh);
    }
    hidden.push(o);
  });
  return { baked, hidden };
}

function mergeSimple(geos) {
  let n = 0;
  for (const g of geos) n += g.attributes.position.count;
  if (!n) return null;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of geos) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    o += c;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

export class PhotoMode {
  constructor(engine, { getHideList }) {
    this.engine = engine;
    this.getHideList = getHideList;   // objetos a excluir del trazado (barrio lejano, cielo, estrellas)
    this.active = false;
    this.ready = false;
    this.building = false;
    this._lastCam = new THREE.Matrix4();
    this.onStatus = () => {};
  }

  async enable() {
    this.onStatus('Cargando el trazador de rayos…');
    const { WebGLPathTracer, GradientEquirectTexture } = await loadLib();
    if (!this.pt) {
      this.pt = new WebGLPathTracer(this.engine.renderer);
      this.pt.bounces = 6;
      this.pt.transmissiveBounces = 8;
      this.pt.filterGlossyFactor = 0.6;
      this.pt.minSamples = 3;
      this.pt.renderDelay = 60;
      this.pt.fadeDuration = 300;
      this.pt.tiles.set(2, 2);
      this.pt.dynamicLowRes = true;
      this.pt.lowResScale = 0.35;
      this.pt.textureSize.set(1024, 1024);
      this.grad = new GradientEquirectTexture();
    }
    this.active = true;
    await this.rebuild();
  }

  /** Arma la escena del trazador (hay que llamarla si cambia la variante, la hora o los techos). */
  async rebuild() {
    if (!this.pt) return;
    this.building = true;
    this.onStatus('Preparando la escena para el render real (puede tardar unos segundos)…');
    await new Promise((r) => setTimeout(r, 30));
    const e = this.engine, scene = e.scene;
    // cielo para el trazador: degradé según la hora (el sol lo pone la luz direccional)
    const n = e.nightFactor;
    const top = new THREE.Color().setRGB(0.32, 0.5, 0.85).lerp(new THREE.Color(0.01, 0.015, 0.035), n);
    const bottom = new THREE.Color().setRGB(0.95, 0.82, 0.68).lerp(new THREE.Color(0.03, 0.03, 0.05), n);
    this.grad.topColor.copy(top);
    this.grad.bottomColor.copy(bottom);
    this.grad.exponent = 2.2;
    this.grad.update();
    this._saved = { env: scene.environment, bg: scene.background };
    scene.environment = this.grad;
    scene.background = this.grad;
    // ocultar lo que no aporta o no soporta el trazador
    const hide = this.getHideList();
    const prevVis = hide.map((o) => o.visible);
    hide.forEach((o) => { o.visible = false; });
    const { baked, hidden } = bakeInstances(scene);
    const tmp = new THREE.Group(); tmp.name = 'pt-baked';
    baked.forEach((m) => tmp.add(m));
    scene.add(tmp);
    hidden.forEach((o) => { o.visible = false; });
    scene.updateMatrixWorld(true);
    try {
      this.pt.setScene(scene, e.camera);
      this.ready = true;
      this.onStatus('');
    } catch (err) {
      console.error(err);
      this.ready = false;
      this.onStatus('El render real no está disponible en esta PC: ' + err.message);
    } finally {
      scene.remove(tmp);
      hidden.forEach((o) => { o.visible = true; });
      hide.forEach((o, i) => { o.visible = prevVis[i]; });
      this.building = false;
    }
    this._lastCam.copy(e.camera.matrixWorld);
  }

  disable() {
    this.active = false;
    if (this._saved) {
      this.engine.scene.environment = this._saved.env;
      this.engine.scene.background = this._saved.bg;
      this._saved = null;
    }
  }

  /** Un cuadro: si la cámara se movió, reinicia la acumulación. */
  sample() {
    if (!this.active || !this.ready || this.building) return 0;
    const cam = this.engine.camera;
    cam.updateMatrixWorld();
    if (!cam.matrixWorld.equals(this._lastCam)) {
      this._lastCam.copy(cam.matrixWorld);
      this.pt.updateCamera();
    }
    // mientras el trazador está activo el cielo físico y la cúpula no se dibujan
    const e = this.engine;
    const sv = e.sky.visible, dv = e.nightDome.visible;
    e.sky.visible = false; e.nightDome.visible = false;
    this.pt.renderSample();
    e.sky.visible = sv; e.nightDome.visible = dv;
    return this.pt.samples;
  }

  get samples() { return this.pt ? this.pt.samples : 0; }
  resetAccumulation() { if (this.pt && this.ready) this.pt.updateCamera(); }
}
