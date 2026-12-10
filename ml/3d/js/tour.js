// =====================================================================
// tour.js — recorrido tipo película: capítulos con cámara, hora, variante
// Lo usan la reproducción en vivo y la grabación del video (idénticos).
// =====================================================================
import * as THREE from 'three';

// pos/look: [x, y, z]; hour: hora local; variant: 'existing' | 'proposal'; split: cortina antes/después
// cut: sin techo; s2: muestra la etapa 2 (pileta y deptos; por defecto sí); cams: monitor de cámaras
// Modo público (portfolio): sin la dirección exacta ni las cámaras de seguridad.
// Se activa con window.ML_PUBLIC = true (antes de cargar los módulos) o con ?publico=1 en la dirección.
export const PUBLIC = typeof window !== 'undefined' && (window.ML_PUBLIC === true || new URLSearchParams(window.location?.search || '').get('publico') === '1');
const ALL = [
  { id: 'cuadra', name: 'La cuadra', dur: 7, hour: 18.6, variant: 'proposal',
    title: 'Barrio San Vicente, Córdoba', text: 'Barrio San Vicente. La parada de colectivo está a 18 metros, sobre la misma vereda.',
    pub: { title: 'Barrio San Vicente, Córdoba', text: 'Una cuadra de barrio, con la parada de colectivo sobre la misma vereda.' },
    keys: [{ pos: [44, 34, -46], look: [0, 0, 10] }, { pos: [22, 16, -28], look: [0, 1.5, 6] }, { pos: [4.5, 7, -17], look: [-1, 2.2, 4] }] },
  { id: 'hoy', name: 'Hoy', dur: 7, hour: 18.6, variant: 'existing',
    title: 'Cómo está hoy', text: '11,5 m de frente por 48 m de fondo, con un patio techado de 5,5 m adelante del salón.',
    keys: [{ pos: [-8.5, 1.7, -12.5], look: [-3, 2.4, 4] }, { pos: [6, 1.7, -12.5], look: [0.5, 2.3, 4] }] },
  { id: 'antesdespues', name: 'Antes y después', dur: 7, hour: 18.6, variant: 'proposal', split: true,
    title: 'Antes y después', text: 'El mismo frente, con chapa negra, cartel iluminado y mesitas bajo techo.',
    keys: [{ pos: [-3.5, 1.75, -11.5], look: [-0.8, 2.1, 4] }, { pos: [-2.6, 1.7, -10.7], look: [-0.8, 2.0, 4] }] },
  { id: 'auto', name: 'Desde el auto', dur: 7, hour: 19.5, variant: 'proposal',
    title: 'Lo que ve el que pasa en auto', text: 'Viniendo por la calle, la pared de bebidas iluminada queda de frente, a la izquierda del local.',
    pub: { text: 'Viniendo por la calle, la pared de bebidas iluminada queda de frente, a la izquierda del local.' },
    keys: [{ pos: [-34, 1.35, -6.6], look: [-2, 1.6, 6] }, { pos: [-16, 1.35, -6.6], look: [0.5, 1.5, 9] }, { pos: [-5, 1.35, -6.6], look: [1.4, 1.4, 10] }] },
  { id: 'entrada', name: 'La Tiguan', dur: 6, hour: 18.9, variant: 'proposal',
    title: 'La entrada de la casa', text: 'La Tiguan Highline estacionada adelante y, detrás, el portón de la cochera donde va la Kangoo.',
    keys: [{ pos: [1.2, 1.6, -2.8], look: [4.2, 0.95, 2.4] }, { pos: [2.6, 1.5, -1.6], look: [4.1, 0.95, 3.4] }] },
  { id: 'terraza', name: 'Terraza', dur: 6, hour: 19.2, variant: 'proposal',
    title: 'Mesitas para tomar algo', text: 'Mesitas, barra alta de madera, jardín vertical y guirnaldas de luz cálida.',
    keys: [{ pos: [-6.4, 1.6, -3.6], look: [-2.6, 1.3, 3.5] }, { pos: [-3.6, 1.6, -0.9], look: [-4.6, 1.1, 3.2] }, { pos: [-1.3, 1.55, 1.4], look: [-4.2, 1.2, 3.0] }] },
  { id: 'salon', name: 'Salón', dur: 8, hour: 19.2, variant: 'proposal',
    title: 'El salón de ventas', text: 'Heladeras y estantería de bebidas iluminadas a la izquierda, góndolas en el centro y la caja a la derecha.',
    keys: [{ pos: [-1.2, 1.6, 3.4], look: [-1.0, 1.4, 13] }, { pos: [-1.05, 1.62, 7.4], look: [0.6, 1.35, 12.6] }, { pos: [1.0, 1.6, 8.0], look: [2.4, 1.3, 10.4] }] },
  { id: 'caja', name: 'Caja', dur: 5, hour: 19.2, variant: 'proposal',
    title: 'El mostrador donde se atiende', text: 'Caja con posnet y PC, golosinas a mano y la pared de cigarrillos detrás del cajero.',
    keys: [{ pos: [-1.2, 1.6, 6.55], look: [-4.4, 1.2, 8.0] }, { pos: [-2.65, 1.55, 9.7], look: [-4.6, 1.15, 7.8] }] },
  { id: 'fiambreria', name: 'Fiambrería', dur: 7, hour: 19.2, variant: 'proposal',
    title: 'Fiambrería al corte', text: 'Vitrina con fiambres y quesos, cortadora y balanza: se corta en el momento, a la vista del cliente.',
    keys: [{ pos: [0.9, 1.62, 12.7], look: [-4.2, 1.1, 11.9] }, { pos: [-1.9, 1.55, 12.75], look: [-4.5, 1.1, 12.35] }] },
  { id: 'cocina', name: 'Cocina', dur: 5, hour: 19.2, variant: 'proposal',
    title: 'Cocina con pasaplatos', text: 'Paredes claras y lavables, línea de cocción bajo campana y pase directo al salón.',
    keys: [{ pos: [-1.6, 1.6, 13.75], look: [-4.6, 1.15, 15.7] }, { pos: [-2.25, 1.55, 14.15], look: [-5.0, 1.05, 15.3] }] },
  { id: 'hielo', name: 'Hielo', dur: 4, hour: 19.2, variant: 'proposal',
    title: 'Sala de hielo', text: 'Máquina de hielo, freezers para las bolsas y mesa de embolsado.',
    keys: [{ pos: [-0.2, 1.6, 13.85], look: [2.1, 0.9, 15.6] }, { pos: [0.3, 1.6, 14.05], look: [2.2, 0.85, 15.2] }] },
  { id: 'pasillo', name: 'Cochera y taller', dur: 9, hour: 19.6, variant: 'proposal',
    title: 'Cochera, taller y living', text: 'La Kangoo en la cochera, el taller de lavarropas y aires acondicionados y un living con sillón y tele.',
    pub: { text: 'La Kangoo en la cochera, el taller de lavarropas y aires acondicionados y un living con sillón y tele.' },
    openDoors: [[2.55, 17.73]],
    keys: [{ pos: [4.35, 1.95, 12.3], look: [4.0, 0.9, 6.8] }, { pos: [4.3, 1.6, 11.3], look: [2.8, 1.1, 14.4] }, { pos: [3.45, 1.55, 15.9], look: [5.0, 0.85, 18.4] }] },
  { id: 'casa', name: 'La casa', dur: 7, hour: 12.6, variant: 'proposal', cut: true,
    title: 'La casa por dentro', text: 'Cocina en el cuarto de piso calcáreo, pieza chica, dormitorio grande, vestidor y el baño de siempre.',
    keys: [{ pos: [8.5, 9.5, 12.5], look: [-0.8, 0, 19.2] }, { pos: [7.5, 8.5, 26.5], look: [-0.8, 0, 19.6] }] },
  { id: 'pieza', name: 'Pieza chica', dur: 5, hour: 19.6, variant: 'proposal',
    title: 'La pieza chica', text: 'Cama doble, mesas de luz y placard bajo la ventana alta; se entra desde el living del pasillo.',
    keys: [{ pos: [2.25, 1.62, 21.4], look: [-0.2, 0.55, 19.95] }, { pos: [1.75, 1.62, 21.35], look: [-0.6, 0.6, 20.2] }] },
  { id: 'patio', name: 'Patio', dur: 5, hour: 19.0, variant: 'proposal',
    title: 'El patio de la casa', text: 'Patio con plantas y mesita; enfrente, la casita separada del fondo.',
    keys: [{ pos: [4.75, 1.65, 24.62], look: [-1.5, 1.0, 25.4] }, { pos: [4.45, 1.7, 24.85], look: [-3.2, 0.4, 23.2] }] },
  { id: 'sotano', name: 'Sótano', dur: 6, hour: 19.0, variant: 'proposal',
    title: 'La bajada al sótano', text: 'La escalera de siempre baja a una bodega fresca para vinos y mercadería.',
    keys: [{ pos: [-1.5, 1.45, 22.99], look: [-3.4, 0.0, 22.99] }, { pos: [-2.7, 0.3, 23.0], look: [-5.0, -1.4, 23.0] }, { pos: [-5.15, -1.0, 23.0], look: [-5.2, -1.3, 21.0] }, { pos: [-5.2, -1.0, 22.1], look: [-3.0, -1.6, 20.6] }] },
  { id: 'casita', name: 'Casita', dur: 5, hour: 19.0, variant: 'proposal',
    title: 'La casita del fondo', text: 'Separada de la casa: un dormitorio, un estudio con sillón y escritorio, y un baño.',
    keys: [{ pos: [3.7, 1.6, 26.1], look: [0.6, 1.0, 28.9] }, { pos: [3.2, 1.6, 26.6], look: [1.0, 0.9, 29.3] }] },
  { id: 'quincho', name: 'Quincho', dur: 6, hour: 19.0, variant: 'proposal',
    title: 'Quincho con parrilla', text: 'Parrilla de ladrillo, hamaca paraguaya y mesitas bajo el techo verde.',
    keys: [{ pos: [3.5, 1.6, 32.45], look: [-3.3, 1.0, 30.6] }, { pos: [1.0, 1.6, 32.45], look: [-3.6, 0.9, 31.2] }] },
  { id: 'pileta', name: 'Pileta', dur: 8, hour: 18.2, variant: 'proposal',
    title: 'Pileta con cascada', text: 'Pileta de 7 × 3,5 m con escalera romana y cascadita, deck con reposeras y el nogal de fondo.',
    keys: [{ pos: [5.0, 2.4, 31.8], look: [-0.5, 0.2, 35.0] }, { pos: [4.9, 1.75, 38.8], look: [-1.8, 0.4, 34.6] }, { pos: [0.6, 1.7, 39.6], look: [-4.0, 0.6, 34.9] }] },
  { id: 'nogal', name: 'Hamacas', dur: 6, hour: 18.2, variant: 'proposal',
    title: 'Hamacas paraguayas bajo el nogal', text: 'Mesitas y hamacas a la sombra del nogal; atrás, el dúplex.',
    keys: [{ pos: [-4.0, 1.6, 37.6], look: [1.0, 1.1, 41.2] }, { pos: [-3.2, 1.65, 39.0], look: [1.4, 1.2, 41.8] }] },
  { id: 'duplex', name: 'Dúplex', dur: 8, hour: 18.6, variant: 'proposal',
    title: 'Dúplex de dos dormitorios', text: 'Abajo living, comedor y cocina abiertos al jardín; arriba dos dormitorios con baño y una terraza bajo la copa del nogal.',
    openDoors: [[2.55, 43.4]],
    keys: [{ pos: [-2.4, 1.7, 38.8], look: [0.5, 2.6, 45.6] }, { pos: [4.2, 1.66, 40.4], look: [2.6, 1.8, 45.8] }, { pos: [3.0, 1.62, 42.5], look: [2.6, 1.4, 46.0] }, { pos: [2.75, 1.6, 44.35], look: [-3.4, 1.0, 46.8] }] },
  { id: 'depto', name: 'Depto arriba', dur: 6, hour: 18.6, variant: 'proposal',
    title: 'Departamento arriba del negocio', text: 'Dos dormitorios, baño y living-comedor-cocina abierto a una terraza con pérgola sobre la casa.',
    keys: [{ pos: [3.6, 6.4, 23.6], look: [-0.5, 4.2, 16.0] }, { pos: [1.6, 5.05, 20.4], look: [-0.6, 4.3, 14.0] }] },
  { id: 'dron', name: 'Vuelta en dron', dur: 12, hour: 18.3, variant: 'proposal',
    title: 'Todo el proyecto desde el aire', text: 'El local, la casa, el patio, la pileta y el dúplex: la propiedad completa vista desde arriba.',
    keys: [{ pos: [-21.85, 21, -4.05], look: [0, 1.5, 22] }, { pos: [0, 21, -12], look: [0, 1.5, 22] }, { pos: [21.85, 21, -4.05], look: [0, 1.5, 22] },
      { pos: [33.48, 21, 16.1], look: [0, 1.5, 22] }, { pos: [29.44, 21, 39], look: [0, 1.5, 22] }, { pos: [11.63, 21, 53.95], look: [0, 1.5, 22] },
      { pos: [-11.63, 21, 53.95], look: [0, 1.5, 22] }, { pos: [-29.44, 21, 39], look: [0, 1.5, 22] }] },
  { id: 'camaras', name: 'Cámaras', dur: 7, hour: 20.2, variant: 'proposal', cams: true, private: true,
    title: 'Cámaras de seguridad', text: '12 cámaras: veredas, terraza, entrada, caja, bebidas, góndolas y fiambrería, cocina, hielo, pasillo, patio y fondo.',
    keys: [{ pos: [0, 30, 14], look: [0, 0, 14] }] },
  { id: 'noche', name: 'De noche', dur: 7, hour: 21.6, variant: 'proposal',
    title: 'De noche', text: 'Cartel encendido, guirnaldas y la pared de bebidas iluminada: se ve desde la parada.',
    keys: [{ pos: [-12, 1.7, -10.5], look: [-1.5, 2.3, 3] }, { pos: [-6.5, 1.9, -7.5], look: [-1.2, 2.3, 3] }, { pos: [-2.2, 1.75, -5.6], look: [-1.0, 2.1, 4] }] },
  { id: 'nochepileta', name: 'Pileta de noche', dur: 6, hour: 21.4, variant: 'proposal',
    title: 'El fondo de noche', text: 'Pileta iluminada, balizas en el jardín y el nogal con su luz desde abajo.',
    keys: [{ pos: [4.8, 2.0, 39.5], look: [-1.0, 0.3, 34.8] }, { pos: [2.0, 1.7, 40.0], look: [-2.5, 0.5, 34.6] }] },
  { id: 'planta', name: 'Planta', dur: 7, hour: 12.8, variant: 'proposal', cut: true,
    title: 'Todo el proyecto desde arriba', text: 'Terraza, salón, fiambrería, cocina, cochera y taller, la casa, el patio, la pileta y el dúplex.',
    keys: [{ pos: [12, 18, 4], look: [0, 0, 14] }, { pos: [5, 34, 18], look: [0, 0, 22] }, { pos: [0.2, 38, 23.5], look: [0, 0, 23.5] }] },
];

export const CHAPTERS = ALL.filter((c) => !(PUBLIC && c.private)).map((c) => (PUBLIC && c.pub ? { ...c, ...c.pub } : c));

export const TOTAL = CHAPTERS.reduce((a, c) => a + c.dur, 0);

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeSoft = (t) => t * t * (3 - 2 * t);

function samplePath(keys, t) {
  if (keys.length === 1) return { pos: new THREE.Vector3(...keys[0].pos), look: new THREE.Vector3(...keys[0].look) };
  const P = keys.map((k) => new THREE.Vector3(...k.pos));
  const L = keys.map((k) => new THREE.Vector3(...k.look));
  if (keys.length === 2) {
    return { pos: P[0].clone().lerp(P[1], t), look: L[0].clone().lerp(L[1], t) };
  }
  const cp = new THREE.CatmullRomCurve3(P, false, 'centripetal');
  const cl = new THREE.CatmullRomCurve3(L, false, 'centripetal');
  return { pos: cp.getPoint(t), look: cl.getPoint(t) };
}

/** Estado del recorrido en el tiempo global t (segundos). */
export function sampleTour(t) {
  let acc = 0;
  for (let i = 0; i < CHAPTERS.length; i++) {
    const c = CHAPTERS[i];
    if (t < acc + c.dur || i === CHAPTERS.length - 1) {
      const local = Math.min(c.dur, Math.max(0, t - acc));
      return sampleChapter(i, local);
    }
    acc += c.dur;
  }
  return sampleChapter(0, 0);
}

export function chapterStart(i) { return CHAPTERS.slice(0, i).reduce((a, c) => a + c.dur, 0); }

export function sampleChapter(i, local) {
  const c = CHAPTERS[i];
  const u = Math.min(1, Math.max(0, local / c.dur));
  const { pos, look } = samplePath(c.keys, c.keys.length > 2 ? easeSoft(u) : ease(u));
  const fadeIn = Math.min(1, local / 0.45), fadeOut = Math.min(1, (c.dur - local) / 0.45);
  const fade = 1 - Math.min(fadeIn, fadeOut); // 0 = visible, 1 = negro
  const capIn = Math.min(1, Math.max(0, (local - 0.7) / 0.5)), capOut = Math.min(1, Math.max(0, (c.dur - local - 0.4) / 0.4));
  // cortina antes/después: empieza mostrando "hoy" y barre hacia la propuesta
  const wipe = c.split ? 1 - easeSoft(Math.min(1, Math.max(0, (u - 0.18) / 0.64))) : 0;
  return { index: i, chapter: c, local, u, pos, look, fade, caption: Math.min(capIn, capOut), wipe };
}
