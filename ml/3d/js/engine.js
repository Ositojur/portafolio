// =====================================================================
// engine.js — renderer, cielo + sol real, post-proceso, luces, exposición
// =====================================================================
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';

// ---------------------------------------------------------------- calibración
export const LIGHTING = {
  sunMax: 3.4,          // intensidad del sol con el sol alto
  moon: 0.16,
  envDay: 0.7,         // intensidad del cielo como luz ambiente
  envNight: 0.05,
  exposureDay: 0.46,
  exposureNight: 0.9,
  insideBoostDay: 2.5,  // multiplicador de exposición adentro de día (el ojo se adapta)
  insideBoostNight: 1.0,
  bloomDay: { strength: 0.22, radius: 0.55, threshold: 6.0 },
  bloomNight: { strength: 0.6, radius: 0.6, threshold: 1.1 },
  bloomInsideDay: { strength: 0.35, radius: 0.55, threshold: 2.6 },
};

const LAT = -31.42, LON = -64.19, TZ = -3;

/** Posición del sol (vector unitario en el sistema de la escena: x = este, y = arriba, z = sur). */
export function sunDirection(date, hourLocal) {
  const rad = Math.PI / 180;
  const y0 = Date.UTC(date.getFullYear(), 0, 1);
  const doy = Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - y0) / 86400000) + 1;
  const g = (2 * Math.PI / 365) * (doy - 1 + (hourLocal - 12) / 24);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const tst = hourLocal * 60 + eqt + 4 * LON - 60 * TZ;
  const H = (tst / 4 - 180) * rad; // ángulo horario (+ = tarde)
  const phi = LAT * rad;
  const east = -Math.cos(decl) * Math.sin(H);
  const north = Math.cos(phi) * Math.sin(decl) - Math.sin(phi) * Math.cos(decl) * Math.cos(H);
  const up = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(H);
  return new THREE.Vector3(east, up, -north).normalize();
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Engine {
  constructor(canvas, { quality = 'high' } = {}) {
    this.canvas = canvas;
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = LIGHTING.exposureDay;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    RectAreaLightUniformsLib.init();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d0f14);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 2000);
    this.camera.position.set(-9, 4.2, -16);

    // --- cielo físico
    this.sky = new Sky();
    this.sky.scale.setScalar(4000);
    const su = this.sky.material.uniforms;
    su.turbidity.value = 4.5; su.rayleigh.value = 1.4; su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.82;
    this.scene.add(this.sky);
    this.skyScene = new THREE.Scene();
    this.skyForEnv = new Sky();
    this.skyForEnv.scale.setScalar(1000);
    this.skyForEnv.material.uniforms.turbidity.value = 4.5;
    this.skyForEnv.material.uniforms.rayleigh.value = 1.4;
    this.skyForEnv.material.uniforms.mieCoefficient.value = 0.004;
    this.skyForEnv.material.uniforms.mieDirectionalG.value = 0.82;
    this.skyScene.add(this.skyForEnv);
    this.nightDome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.MeshBasicMaterial({ color: 0x0b1222, side: THREE.BackSide, depthWrite: false, transparent: true, fog: false }));
    this.nightDome.visible = false;
    this.nightDome.renderOrder = -1;
    // estrellas (determinísticas)
    {
      const n = 1400, pos = new Float32Array(n * 3);
      let s = 7;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < n; i++) {
        const u = rnd(), v = rnd() * 0.92 + 0.08;
        const th = u * Math.PI * 2, y = v, rr = Math.sqrt(1 - y * y);
        pos.set([Math.cos(th) * rr * 850, y * 850, Math.sin(th) * rr * 850], i * 3);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 1.6, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false }));
      this.nightDome.add(this.stars);
    }
    this.scene.add(this.nightDome);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.envRT = null;

    // --- sol
    this.sun = new THREE.DirectionalLight(0xfff1dc, LIGHTING.sunMax);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -34; sc.right = 34; sc.top = 34; sc.bottom = -34; sc.near = 1; sc.far = 220;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.00025;
    this.sun.shadow.normalBias = 0.025;
    this.sunTarget = new THREE.Object3D();
    this.sunTarget.position.set(0, 0, 14);
    this.scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;
    this.scene.add(this.sun);
    this.hemi = new THREE.HemisphereLight(0xbfd4ff, 0x3a3328, 0.0);
    this.scene.add(this.hemi);

    // --- registro de luces artificiales (siempre en escena: se apagan con intensidad, sin recompilar shaders)
    this.lights = [];
    this.lightRoot = new THREE.Group();
    this.lightRoot.name = 'luces';
    this.scene.add(this.lightRoot);

    // estado
    this.date = new Date();
    this.hour = 18.5;
    this.variant = 'proposal';
    this.nightFactor = 0;
    this.insideFactor = 0; // 0 afuera, 1 adentro (suavizado)
    this.exposureMul = 1;
    this.insideTest = () => 0;
    this.transparentForAO = [];

    this._buildComposer();
    this.setTime(this.hour);
  }

  // ------------------------------------------------------------ post-proceso
  _buildComposer() {
    const r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(2, size.x), h = Math.max(2, size.y);
    const samples = this.quality === 'high' ? 4 : 0;
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples });
    if (this.composer) this.composer.dispose();
    this.composer = new EffectComposer(r, rt);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    if (this.quality !== 'low') {
      this.gtao = new GTAOPass(this.scene, this.camera, w, h);
      this.gtao.output = GTAOPass.OUTPUT.Default;
      this.gtao.blendIntensity = 0.95;
      this.gtao.updateGtaoMaterial({ radius: 0.55, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: this.quality === 'high' ? 16 : 8, distanceFallOff: 1.0, screenSpaceRadius: false });
      this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: this.quality === 'high' ? 16 : 8 });
      // el vidrio y los emisivos no deben generar oclusión
      const origRender = this.gtao.render.bind(this.gtao);
      this.gtao.render = (...args) => {
        const hidden = [];
        for (const o of this.transparentForAO) if (o.visible) { o.visible = false; hidden.push(o); }
        const skyVis = this.sky.visible; this.sky.visible = false;
        const domeVis = this.nightDome.visible; this.nightDome.visible = false;
        origRender(...args);
        for (const o of hidden) o.visible = true;
        this.sky.visible = skyVis; this.nightDome.visible = domeVis;
      };
      this.composer.addPass(this.gtao);
    } else this.gtao = null;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.3, 0.55, 3);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    if (this.quality === 'medium') this.composer.addPass(new SMAAPass(w, h));
  }

  setQuality(q) {
    this.quality = q;
    this.sun.shadow.mapSize.set(q === 'low' ? 2048 : 4096, q === 'low' ? 2048 : 4096);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this._buildComposer();
    this.resize(this._w, this._h, this._pr);
  }

  resize(w, h, pixelRatio) {
    this._w = w; this._h = h;
    const pr = pixelRatio ?? Math.min(window.devicePixelRatio || 1, this.quality === 'high' ? 1.5 : this.quality === 'medium' ? 1.25 : 1);
    this._pr = pixelRatio;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ luces artificiales
  /** opts: { variant: 'existing'|'proposal'|'shared'|'stage2', base, day = 1 (factor de día), night = 1 } */
  addLight(light, opts = {}) {
    const rec = { light, variant: opts.variant || 'shared', base: opts.base ?? light.intensity, day: opts.day ?? 1, night: opts.night ?? 1 };
    light.intensity = 0;
    if (light.target && !light.target.parent) this.lightRoot.add(light.target);
    this.lightRoot.add(light);
    this.lights.push(rec);
    return light;
  }

  setVariant(v, stage2 = false) {
    this.variant = v;
    this.stage2 = stage2;
    this._applyLights();
  }

  _applyLights() {
    const n = this.nightFactor;
    for (const rec of this.lights) {
      let on = rec.variant === 'shared' || rec.variant === this.variant || (rec.variant === 'stage2' && this.variant === 'proposal' && this.stage2);
      const f = rec.day + (rec.night - rec.day) * n;
      rec.light.intensity = on ? rec.base * f : 0;
    }
  }

  // ------------------------------------------------------------ hora del día
  setTime(hour, date = this.date) {
    this.hour = hour; this.date = date;
    const dir = sunDirection(date, hour);
    const altDeg = Math.asin(dir.y) * 180 / Math.PI;
    // 1 = noche cerrada (sol < -7°), 0 = día (sol > 4°)
    this.nightFactor = 1 - smooth(-7, 4, altDeg);
    const day = 1 - this.nightFactor;
    const su = this.sky.material.uniforms;
    const skyDir = dir.clone();
    su.sunPosition.value.copy(skyDir);
    this.skyForEnv.material.uniforms.sunPosition.value.copy(skyDir);
    this.sky.visible = day > 0.02;
    this.nightDome.visible = this.nightFactor > 0.02;
    this.nightDome.material.color.setRGB(0.012 + 0.03 * day, 0.02 + 0.045 * day, 0.05 + 0.07 * day);
    this.nightDome.material.opacity = Math.min(1, this.nightFactor * 1.15);
    this.stars.material.opacity = smooth(0.55, 1, this.nightFactor) * 0.9;

    // sol: tibio y suave cerca del horizonte
    const low = 1 - smooth(4, 35, altDeg);
    this.sun.color.setRGB(1.0, 0.93 - 0.2 * low, 0.84 - 0.36 * low);
    const sunUp = smooth(-2, 10, altDeg);
    this.sun.intensity = LIGHTING.sunMax * sunUp * (0.55 + 0.45 * smooth(5, 40, altDeg));
    if (sunUp < 0.05) {
      // luna (luz azulada que viene del noreste)
      this.sun.color.setRGB(0.62, 0.72, 1.0);
      this.sun.intensity = LIGHTING.moon * this.nightFactor;
      this.sun.position.set(14, 40, -22).add(this.sunTarget.position);
    } else {
      this.sun.position.copy(dir).multiplyScalar(120).add(this.sunTarget.position);
    }
    this.hemi.intensity = 0.06 * this.nightFactor;

    // ambiente: cielo PMREM (se regenera con throttling)
    this._scheduleEnv();
    this.scene.environmentIntensity = LIGHTING.envNight + (LIGHTING.envDay - LIGHTING.envNight) * day;
    this._applyLights();
    this._applyExposure(true);
  }

  _scheduleEnv() {
    clearTimeout(this._envTimer);
    const run = () => {
      const old = this.envRT;
      this.envRT = this.pmrem.fromScene(this.skyScene, 0, 0.1, 2000);
      this.scene.environment = this.envRT.texture;
      if (old) old.dispose();
    };
    if (!this.envRT) run(); else this._envTimer = setTimeout(run, 60);
  }

  /** Fuerza la regeneración inmediata del ambiente (para grabar video sin demoras). */
  flushEnv() {
    clearTimeout(this._envTimer);
    const old = this.envRT;
    this.envRT = this.pmrem.fromScene(this.skyScene, 0, 0.1, 2000);
    this.scene.environment = this.envRT.texture;
    if (old) old.dispose();
  }

  // ------------------------------------------------------------ exposición adaptativa
  _applyExposure(snap = false, dt = 1 / 60) {
    const target = this.insideTest(this.camera.position);
    if (snap) this.insideFactor = target;
    else this.insideFactor += (target - this.insideFactor) * (1 - Math.exp(-dt * 2.2));
    const n = this.nightFactor, inF = this.insideFactor;
    const base = LIGHTING.exposureDay + (LIGHTING.exposureNight - LIGHTING.exposureDay) * n;
    const boost = 1 + ((LIGHTING.insideBoostDay - 1) * (1 - n) + (LIGHTING.insideBoostNight - 1) * n) * inF;
    this.renderer.toneMappingExposure = base * boost * this.exposureMul;
    // bloom según condición
    const bd = LIGHTING.bloomDay, bn = LIGHTING.bloomNight, bi = LIGHTING.bloomInsideDay;
    const dayMix = { s: bd.strength + (bi.strength - bd.strength) * inF, r: bd.radius, t: bd.threshold + (bi.threshold - bd.threshold) * inF };
    this.bloom.strength = dayMix.s + (bn.strength - dayMix.s) * n;
    this.bloom.radius = dayMix.r + (bn.radius - dayMix.r) * n;
    this.bloom.threshold = dayMix.t + (bn.threshold - dayMix.t) * n;
    // el ambiente del cielo no entra igual bajo techo
    const envBase = LIGHTING.envNight + (LIGHTING.envDay - LIGHTING.envNight) * (1 - n);
    this.scene.environmentIntensity = envBase * (1 - 0.55 * inF);
  }

  render(dt = 1 / 60, { snapExposure = false } = {}) {
    this._applyExposure(snapExposure, dt);
    this.composer.render(dt);
  }

  /** Renderiza dos variantes y las combina con una cortina vertical (0..1). Devuelve un canvas 2D. */
  renderSplit(applyVariant, wipe, out2d) {
    const src = this.renderer.domElement;
    const w = src.width, h = src.height;
    if (!this._splitA) { this._splitA = document.createElement('canvas'); }
    const A = this._splitA; A.width = w; A.height = h;
    applyVariant('existing');
    this.render(0, { snapExposure: false });
    A.getContext('2d').drawImage(src, 0, 0);
    applyVariant('proposal');
    this.render(0, { snapExposure: false });
    const ctx = out2d.getContext('2d');
    ctx.drawImage(src, 0, 0, out2d.width, out2d.height);
    const x = Math.round(out2d.width * wipe);
    ctx.drawImage(A, 0, 0, Math.round(w * wipe), h, 0, 0, x, out2d.height);
    return out2d;
  }
}
