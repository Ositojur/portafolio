// =====================================================================
// cctv.js — cámaras de seguridad: equipos 3D, conos de cobertura y la
// vista de monitor (grilla con las 12 cámaras en vivo)
// =====================================================================
import * as THREE from 'three';
import { PROPOSAL } from './layout.js';

export function buildCCTV(ctx) {
  const g = new THREE.Group(); g.name = 'camaras';
  const cones = new THREE.Group(); cones.name = 'cobertura'; cones.visible = false;
  const white = new THREE.MeshStandardMaterial({ color: 0xf1f1ee, roughness: 0.35, metalness: 0.05 });
  const lens = new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.04, metalness: 0.3 });
  const smoke = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.82 });
  const coneMat = new THREE.MeshBasicMaterial({ color: 0xf5a524, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0xf5a524, transparent: true, opacity: 0.7 });
  const cams = [];
  for (const c of PROPOSAL.cctv) {
    const pos = new THREE.Vector3(...c.pos), look = new THREE.Vector3(...c.look);
    const dir = look.clone().sub(pos).normalize();
    const dev = new THREE.Group(); dev.name = `camara-${c.id}`;
    if (c.type === 'dome') {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 0.035, 24), white); base.position.y = -0.018;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.058, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), smoke); dome.position.y = -0.035;
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 8), lens);
      eye.position.copy(new THREE.Vector3(dir.x, Math.min(-0.3, dir.y), dir.z).normalize().multiplyScalar(0.03)).add(new THREE.Vector3(0, -0.04, 0));
      dev.add(base, dome, eye);
      dev.position.copy(pos);
    } else {
      // bullet con soporte a la pared/techo
      const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.03, 16), white);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.14, 8), white); arm.position.y = -0.08;
      const body = new THREE.Group();
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.2, 16), white); can.rotation.x = Math.PI / 2;
      const hood = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.012, 0.24), white); hood.position.set(0, 0.045, 0.02);
      const glass = new THREE.Mesh(new THREE.CircleGeometry(0.032, 16), lens); glass.position.z = 0.101;
      body.add(can, hood, glass);
      body.position.y = -0.16;
      body.lookAt(new THREE.Vector3().copy(dir).multiplyScalar(10).add(new THREE.Vector3(0, -0.16, 0)));
      dev.add(mount, arm, body);
      dev.position.copy(pos);
    }
    dev.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
    g.add(dev);
    // cámara virtual (lo que ve el equipo)
    const cam = new THREE.PerspectiveCamera(64, 16 / 9, 0.05, 160);
    cam.position.copy(pos).add(dir.clone().multiplyScalar(0.09)).add(new THREE.Vector3(0, -0.06, 0));
    cam.lookAt(look);
    cam.updateMatrixWorld();
    cams.push({ ...c, cam });
    // cono de cobertura (pirámide de 6 m)
    const L = Math.min(9, pos.distanceTo(look) * 1.6);
    const hh = Math.tan((64 * Math.PI) / 360) * L, ww = hh * (16 / 9);
    const pts = [[0, 0, 0], [-ww, -hh, -L], [ww, -hh, -L], [ww, hh, -L], [-ww, hh, -L]].map((p) => new THREE.Vector3(...p));
    const geo = new THREE.BufferGeometry().setFromPoints([pts[0], pts[1], pts[2], pts[0], pts[2], pts[3], pts[0], pts[3], pts[4], pts[0], pts[4], pts[1]]);
    geo.computeVertexNormals();
    const cone = new THREE.Mesh(geo, coneMat);
    const edges = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([pts[0], pts[1], pts[0], pts[2], pts[0], pts[3], pts[0], pts[4], pts[1], pts[2], pts[2], pts[3], pts[3], pts[4], pts[4], pts[1]]), edgeMat);
    const holder = new THREE.Group();
    holder.position.copy(cam.position); holder.quaternion.copy(cam.quaternion);
    holder.add(cone, edges);
    cones.add(holder);
  }
  return { group: g, cones, cams };
}

/** Dibuja las cámaras en una grilla sobre el canvas principal (sin post-proceso, como un DVR). */
export function renderCCTVGrid(engine, cams, { cols = 4, rows = 3, width, height, exposureFor }) {
  const r = engine.renderer;
  const tw = Math.floor(width / cols), th = Math.floor(height / rows);
  const prevExp = r.toneMappingExposure;
  r.setScissorTest(true);
  const auto = r.shadowMap.autoUpdate;
  cams.forEach((c, i) => {
    const col = i % cols, row = Math.floor(i / cols);
    const x = col * tw, y = height - (row + 1) * th; // origen abajo-izquierda
    r.setViewport(x, y, tw, th);
    r.setScissor(x, y, tw, th);
    c.cam.aspect = tw / th;
    c.cam.updateProjectionMatrix();
    r.toneMappingExposure = exposureFor ? exposureFor(c.cam.position) : prevExp;
    r.shadowMap.autoUpdate = i === 0 ? auto : false;
    r.render(engine.scene, c.cam);
  });
  r.shadowMap.autoUpdate = auto;
  r.setScissorTest(false);
  r.setViewport(0, 0, width, height);
  r.toneMappingExposure = prevExp;
  return { tw, th };
}
