// =====================================================================
// layout.js — FUENTE ÚNICA DE MEDIDAS del proyecto (todo en METROS)
// Distribuidora de bebidas / kiosco — San Vicente, Córdoba
//
// Sistema de coordenadas (el mismo para 3D y para los planos 2D):
//   x  -> ESTE (+) / OESTE (-)      (calle la esquina este al este)
//   z  -> SUR (+), hacia el fondo   (z = 0 es la línea municipal del frente)
//   y  -> ARRIBA
//   El NORTE está hacia z negativo. La calle la calle del frente corre paralela a x.
//   Origen: centro del frente del lote, sobre la línea municipal.
// Medidas del lote: estimadas con GPS + brújula de las 89 fotos (±0,5–1 m).
// =====================================================================

export const SITE = {
  address: '',
  barrio: 'San Vicente (sector este)',
  city: 'Córdoba Capital',
  lat0: -31.42,
  lon0: -64.19,
  mPerDegLat: 110870,
  mPerDegLon: 95040,
  streetBearingDeg: -2.7, // la calle rotada 2,7° respecto de E-O (se ignora en el 3D)
  facing: 'N',
};

export function gpsToLocal(lat, lon) {
  return {
    x: (lon - SITE.lon0) * SITE.mPerDegLon,
    z: (SITE.lat0 - lat) * SITE.mPerDegLat,
  };
}

// ----------------------------------------------------------------- LOTE
export const LOT = { x0: -5.75, x1: 5.75, z0: 0, z1: 48, frontage: 11.5, depth: 48 };

// ----------------------------------------------------------------- CALLE
export const STREET = {
  name: '',
  sidewalk: { z0: -3.2, z1: 0 },          // vereda propia (baldosa gris 9 panes)
  curbH: 0.16,
  road: { z0: -12.4, z1: -3.2 },          // calzada ~9,2 m, mano única O→E (a confirmar)
  oppSidewalk: { z0: -15.6, z1: -12.4 },  // vereda de enfrente
  oppBuildingLine: -15.6,
  busStop: { x: 19.7, z: -1.6 },          // parada de colectivo a ~18 m, misma vereda
  treesX: [-14.5, -7.2, 12.6, 24, 33.5], // árboles de vereda según las fotos (frente al local no hay)
};

// ----------------------------------------------------------------- MANZANA
// Líneas de edificación aproximadas (de las esquinas geocodificadas)
export const BLOCK = {
  x0: -63.0, x1: 41.0, z0: 0, z1: 110.7, chamfer: 4.0,
  streets: {
    N: { name: '', axis: -7.8, width: 15.6, road: 9.2 },
    E: { name: '', axis: 47.8, width: 13.6, road: 7.6 },
    S: { name: '', axis: 117.5, width: 13.6, road: 7.6 },
    W: { name: '', axis: -69.9, width: 13.6, road: 7.6 },
  },
  corners: [
    { name: 'Esquina', x: -69.9, z: -7.8 },
    { name: 'Esquina', x: 47.8, z: -7.8 },
    { name: 'Esquina', x: 47.8, z: 117.5 },
    { name: 'Esquina', x: -69.9, z: 117.5 },
  ],
  distToCornerE_m: 41, distToCornerW_m: 66,
};

// Puntos de interés de la zona (coordenadas locales aprox., desde Google Places)
export const POIS = [];

// Linderos conocidos por las fotos
export const NEIGHBORS = [
  { id: 'west', name: 'Local vecino', x0: -15.8, x1: -5.75, z0: 0, z1: 16.5, h: 3.6, style: 'shop-black' },
  { id: 'east', name: 'Casa vecina', x0: 5.75, x1: 15.2, z0: 0, z1: 16, h: 3.4, style: 'house-white-colonial' },
  // fotos 1145, 1146 y 1153: edificio de ladrillo visto de 2 plantas pegado al patio, del lado oeste
  { id: 'rear-sw', name: 'Edificio de ladrillo visto de 2 plantas (lindero oeste del patio)', x0: -14.0, x1: -5.75, z0: 16.5, z1: 31.0, h: 6.9, style: 'brick-2' },
  { id: 'rear-s', name: 'Tinglados con techo curvo (detrás del muro del fondo)', x0: -8.0, x1: 12.0, z0: 49, z1: 62, h: 4.6, style: 'shed-curved' },
];

// Alturas generales
export const H = {
  showroom: 3.2,      // cielorraso del salón actual
  corridor: 3.0,
  back: 2.8,          // cuartos de atrás (losa con parapeto)
  facadeTop: 3.55,    // alero del frente (laterales del frontón)
  facadeRidge: 4.5,   // cumbrera del frontón (centro, x = 0)
  canopyEave: 3.6,    // techo del patio delantero (existente) en los laterales
  canopyRidge: 4.7,   // cumbrera del techo del patio delantero
  wallT: 0.2,
  partyWallYard: 2.7, // medianeras del fondo
  doorH: 2.05,
  casitaLow: 2.7,     // casita: techo a un agua, bajo del lado este (pasillo)
  casitaHigh: 3.45,   //          y alto contra la medianera oeste (fotos 1135 y 1153)
  sotanoBox: 1.85,    // casilla de la bajada al sótano
  sotanoDepth: 2.55,  // profundidad estimada del sótano (no hay fotos de adentro)
  upper0: 3.45,       // piso del departamento sobre el negocio
  upperH: 2.7,
  duplex1: 3.0,       // piso de la planta alta del dúplex del fondo
  duplexH: 2.75,
};

// =====================================================================
// ESTADO ACTUAL (relevamiento) — reconstruido foto por foto
//  · 1102-1104, 1110-1116: la puerta del fondo del salón está en la PUNTA ESTE
//    del muro del fondo (al lado del local-pasillo); al lado, el caño de gas y el split.
//  · 1105-1107: detrás, cuarto con piso CALCÁREO (guarda + perímetro de baldosa
//    terracota); en su pared oeste, la puerta de madera del BAÑO.
//  · 1108-1109: baño alargado E-O: bacha amarilla al sur, inodoro al norte, ducha al oeste,
//    ventiluz alto en la pared sur. Azulejo marrón 20×20 hasta ~1,8 m.
//  · 1121-1129, 1157-1162: el local-pasillo llega hasta el patio; al fondo puerta de vidrio +
//    cortina (por fuera, la cortina blanca de la foto 1137). Cerca del fondo, en su pared oeste,
//    el paso a la habitación con ALFOMBRA.
//  · 1129-1131, 1155-1157: habitación con alfombra: ventana alta al patio, puerta al pasillito
//    de salida (piso rojo) y puerta a la habitación de PISO ROJO (1132-1133, ventana con postigos al patio).
//  · 1134-1138, 1153-1154: patio de cemento entre la casa y la CASITA SEPARADA (ladrillo encalado,
//    techo a un agua, puerta-reja gris azulada y puerta blanca). Junto a la puerta-reja de la casa,
//    la casilla encalada de la BAJADA AL SÓTANO. Al oeste, el edificio de ladrillo del vecino.
//  · 1139-1141: pasillo angosto entre la medianera este y la casita (ventanal largo de hierro),
//    con techito y puerta de hierro al jardín. 1142-1152: jardín con nogal al fondo-este,
//    quincho con horno y enredadera contra la casita, pila de ramas del lado este.
// Lo que no se ve en ninguna foto se marca "sin fotos" (no se inventa su interior).
// =====================================================================
export const EXISTING = {
  zones: [
    { id: 'patioDel', name: 'Patio delantero techado', x0: -5.55, x1: 5.55, z0: 0, z1: 5.5, floor: 'sidewalkTiles', h: H.canopyEave, note: 'Techo de policarbonato deteriorado sobre pórticos metálicos; cerco de alambre romboidal.' },
    { id: 'salon', name: 'Salón vidriado', x0: -5.55, x1: 2.45, z0: 5.7, z1: 16.0, floor: 'tileBeige', h: H.showroom, note: 'Piso cerámico beige, ventiladores de techo, split, tubos fluorescentes, vigas a la vista. Puerta al fondo en la punta este.' },
    { id: 'pasillo', name: 'Local-pasillo con estanterías', x0: 2.65, x1: 5.55, z0: 5.7, z1: 22.2, floor: 'tileBeige', h: H.corridor, note: 'Estanterías a ambos lados, mostrador blanco, exhibidor oscuro. Cortina al frente y puerta de vidrio + cortina al patio.' },
    { id: 'cuartoCalc', name: 'Cocina de la casa (piso calcáreo)', x0: -0.85, x1: 2.45, z0: 16.2, z1: 19.1, floor: 'calcareo', h: H.back, note: 'Según el dueño era una especie de cocina de la casa (en las fotos está vacía; queda un cable saliendo de la pared). Se entra por la puerta del fondo del salón.' },
    { id: 'banio', name: 'Baño (se conserva)', x0: -3.95, x1: -1.0, z0: 16.2, z1: 18.3, floor: 'tileBrownBath', h: H.back, note: 'Puerta de madera desde el cuarto calcáreo. Bacha amarilla, bidet, inodoro con mochila, ducha al fondo.' },
    { id: 'sinFotos', name: 'Sector sin fotos (a verificar)', x0: -5.55, x1: -4.1, z0: 16.2, z1: 19.1, floor: 'concreteFloor', h: H.back, unknown: true },
    { id: 'alfombra', name: 'Pieza chica (alfombra)', x0: -1.6, x1: 2.45, z0: 19.25, z1: 22.2, floor: 'carpet', h: H.back, note: 'Detrás de la cocina. Paso desde el local-pasillo; estanterías blancas; placar bajo la ventana alta al patio.' },
    { id: 'rojo', name: 'Cuarto de piso rojo', x0: -5.55, x1: -1.75, z0: 19.25, z1: 22.2, floor: 'tileRed', h: H.back, note: 'Ventana con postigos grises al patio, ventilador de pared, bajomesada blanca.' },
    { id: 'vestibulo', name: 'Pasillito de salida al patio', x0: -1.6, x1: -0.55, z0: 21.05, z1: 22.2, floor: 'tileRed', h: H.back },
    { id: 'patio', name: 'Patio de cemento', x0: -5.55, x1: 5.55, z0: 22.48, z1: 25.52, floor: 'concreteFloor', h: 0, note: 'Ladrillo encalado, rejillas, mesa de hierro con un ladrillo hueco, marco de ventana apoyado.' },
    { id: 'bajadaSotano', name: 'Bajada al sótano', x0: -4.25, x1: -1.75, z0: 22.48, z1: 23.5, floor: 'concreteFloor', h: H.sotanoBox, note: 'Casilla encalada con la boca hacia el este (hacia la puerta-reja). El sótano no tiene fotos.' },
    { id: 'casita', name: 'Casita separada', x0: -5.55, x1: 4.15, z0: 25.65, z1: 29.55, floor: 'concreteFloor', h: H.casitaLow, note: 'Construcción aparte, techo a un agua (alto al oeste). Interior sin fotos.' },
    { id: 'pasaje', name: 'Pasillo al jardín', x0: 4.3, x1: 5.55, z0: 25.52, z1: 31.5, floor: 'concreteFloor', h: 0 },
    { id: 'quincho', name: 'Quincho con horno', x0: -5.55, x1: 4.15, z0: 29.7, z1: 31.5, floor: 'concreteFloor', h: 2.5, note: 'Techo de chapa sobre postes con enredadera; horno de barro.' },
    { id: 'fondo', name: 'Jardín con nogal', x0: -5.55, x1: 5.55, z0: 31.5, z1: 47.8, floor: 'grass', h: 0, note: '~16 m de pasto: nogal grande al fondo-este, pila de ramas, medianeras de ladrillo y bloque.' },
  ],
  // Muros: segmentos con espesor t. openings: {at: distancia desde a (m), w, h, sill, type}
  // type: 'door' | 'glass' | 'shutter' | 'window' | 'gate' | 'pass'
  walls: [
    // Fachada del edificio (z = 5.6)
    { id: 'fachada', a: [-5.75, 5.6], b: [5.75, 5.6], h: H.facadeTop, t: 0.2, openings: [
      { at: 0.55, w: 6.1, h: 2.65, sill: 0.25, type: 'glass' },   // vidriera salón (2 puertas)
      { at: 6.85, w: 1.35, h: 2.65, sill: 0, type: 'shutter' },  // cortina cerrada
      { at: 8.4, w: 2.9, h: 2.7, sill: 0, type: 'shutter' },     // entrada local-pasillo
    ] },
    // Medianeras
    { id: 'medO', a: [-5.65, 0], b: [-5.65, 31.5], h: 3.6, t: 0.2, openings: [] },
    { id: 'medOfondo', a: [-5.65, 31.5], b: [-5.65, 48], h: H.partyWallYard, t: 0.2, openings: [] },
    { id: 'medE', a: [5.65, 0], b: [5.65, 31.5], h: 3.5, t: 0.2, openings: [] },
    { id: 'medEfondo', a: [5.65, 31.5], b: [5.65, 48], h: 3.0, t: 0.2, openings: [] },
    { id: 'fondoS', a: [-5.75, 47.9], b: [5.75, 47.9], h: H.partyWallYard, t: 0.2, openings: [] },
    // Salón | local-pasillo (llega hasta el patio); paso del pasillo a la habitación con alfombra
    { id: 'salonPasillo', a: [2.55, 5.7], b: [2.55, 22.3], h: H.showroom, t: 0.2, openings: [
      { at: 14.1, w: 0.9, h: 2.05, sill: 0, type: 'pass' },     // z 19.8..20.7
    ] },
    // Fondo del salón: puerta de chapa con tablillas en la punta este (x 1.3..2.2)
    { id: 'fondoSalon', a: [-5.55, 16.1], b: [2.45, 16.1], h: H.showroom, t: 0.2, openings: [
      { at: 6.85, w: 0.9, h: H.doorH, sill: 0, type: 'door' },
    ] },
    // Cuarto calcáreo | baño (puerta de madera)
    { id: 'tabCalcO', a: [-0.92, 16.2], b: [-0.92, 19.18], h: H.back, t: 0.15, openings: [{ at: 0.85, w: 0.7, h: 2.0, sill: 0, type: 'door' }] },
    { id: 'tabBanioS', a: [-4.02, 18.38], b: [-0.92, 18.38], h: H.back, t: 0.15, openings: [] },
    { id: 'tabBanioO', a: [-4.02, 16.2], b: [-4.02, 19.18], h: H.back, t: 0.15, openings: [] },
    // Entre los cuartos de adelante y los de atrás
    { id: 'tabMedio', a: [-5.55, 19.18], b: [2.45, 19.18], h: H.back, t: 0.15, openings: [] },
    // Habitación con alfombra | cuarto rojo
    { id: 'tabAlfRojo', a: [-1.68, 19.25], b: [-1.68, 22.25], h: H.back, t: 0.15, openings: [{ at: 0.5, w: 0.9, h: 2.0, sill: 0, type: 'door' }] },
    // Pasillito de salida (piso rojo)
    { id: 'tabVestN', a: [-1.68, 21.0], b: [-0.5, 21.0], h: H.back, t: 0.1, openings: [{ at: 0.23, w: 0.7, h: 2.0, sill: 0, type: 'door' }] },
    { id: 'tabVestE', a: [-0.5, 21.0], b: [-0.5, 22.25], h: H.back, t: 0.1, openings: [] },
    // Frente de la casa hacia el patio
    { id: 'traseraEdif', a: [-5.55, 22.35], b: [2.55, 22.35], h: H.back, t: 0.25, openings: [
      { at: 1.7, w: 1.1, h: 1.1, sill: 1.0, type: 'window' },    // cuarto rojo (postigos)
      { at: 4.05, w: 0.85, h: 2.0, sill: 0, type: 'door' },      // puerta-reja gris azulada
      { at: 5.8, w: 1.5, h: 0.8, sill: 1.5, type: 'window' },    // ventana alta de la habitación con alfombra
    ] },
    // Fondo del local-pasillo hacia el patio: puerta de vidrio + cortina blanca
    { id: 'fondoPasillo', a: [2.55, 22.3], b: [5.65, 22.3], h: H.corridor, t: 0.25, openings: [{ at: 0.3, w: 2.45, h: 2.4, sill: 0, type: 'shutter' }] },
    // Casilla de la bajada al sótano (boca hacia el este)
    { id: 'sotanoS', a: [-4.25, 23.5], b: [-1.75, 23.5], h: H.sotanoBox, t: 0.15, openings: [] },
    { id: 'sotanoO', a: [-4.25, 22.48], b: [-4.25, 23.5], h: H.sotanoBox, t: 0.15, openings: [] },
    { id: 'sotanoE', a: [-1.75, 22.48], b: [-1.75, 23.5], h: H.sotanoBox, t: 0.15, openings: [{ at: 0.12, w: 0.78, h: 1.62, sill: 0, type: 'pass' }] },
    // Casita separada
    { id: 'casitaN', a: [-5.55, 25.65], b: [4.15, 25.65], h: H.casitaLow, t: 0.25, openings: [
      { at: 0.7, w: 0.9, h: 2.0, sill: 0, type: 'door' },        // puerta blanca (x -4.85..-3.95)
      { at: 5.8, w: 1.1, h: 2.1, sill: 0, type: 'door' },        // puerta-ventana con reja (x 0.25..1.35)
    ] },
    { id: 'casitaE', a: [4.15, 25.65], b: [4.15, 29.55], h: H.casitaLow, t: 0.25, openings: [
      { at: 0.55, w: 2.75, h: 1.15, sill: 1.0, type: 'window' }, // ventanal largo de hierro (foto 1139)
    ] },
    { id: 'casitaS', a: [-5.55, 29.55], b: [4.15, 29.55], h: H.casitaLow, t: 0.25, openings: [] },
    // Fin del pasillo: puerta de hierro al jardín
    { id: 'pasajeFin', a: [4.15, 31.45], b: [5.55, 31.45], h: 2.3, t: 0.12, openings: [{ at: 0.2, w: 1.05, h: 2.05, sill: 0, type: 'gate' }] },
  ],
  // Elementos sueltos del relevamiento
  features: [
    { id: 'cerco', name: 'Cerco de alambre romboidal + portón', type: 'fence', a: [-5.55, 0.05], b: [5.55, 0.05], h: 2.3 },
    { id: 'cartelViejo', name: 'Estructura de cartel vacía (perpendicular a la calle)', type: 'signFrame', x: 0.4, z: -0.8, w: 2.6, h: 1.4, bottom: 4.3 },
    { id: 'nogal', name: 'Nogal grande (fondo, lado este)', type: 'tree', x: 2.0, z: 41.8, r: 5.0, h: 9.0 },
    { id: 'ramas', name: 'Pila de ramas', type: 'brush', x: 4.2, z: 42.6 },
    { id: 'horno', name: 'Horno de barro', type: 'oven', x: 1.2, z: 30.55 },
    { id: 'gas', name: 'Caño de gas a la vista (al lado de la puerta del fondo)', type: 'gas', x: 1.12, z: 15.95 },
    { id: 'tablero', name: 'Tablero eléctrico', type: 'panel', x: -5.4, z: 6.8 },
    { id: 'split', name: 'Aire acondicionado split (sobre la puerta del fondo)', type: 'ac', x: 1.75, z: 15.95 },
    { id: 'gasPatio', name: 'Regulador de gas y caño cruzando el patio', type: 'gas', x: -1.2, z: 22.5 },
  ],
  // Lo que está bajo tierra (no se dibuja en planta)
  below: [
    { id: 'sotano', name: 'Sótano (no hay fotos: medidas estimadas)', x0: -5.45, x1: -1.85, z0: 19.35, z1: 23.4, depth: H.sotanoDepth },
  ],
};

// =====================================================================
// PROPUESTA
//  · Negocio M&L: bebidas + kiosco + caja + FIAMBRERÍA (vitrina, cortadora y balanza)
//    con la COCINA atrás, sala de hielo, cochera de la Kangoo y pasillo privado.
//  · Casa de 3 dormitorios: los cuartos de atrás (se conserva el baño) + la casita separada.
//  · Etapa 2: pileta antes del nogal, dúplex de 2 dormitorios atrás del nogal y
//    departamento de 2 dormitorios arriba del negocio (escalera por el pasillo privado).
// =====================================================================
export const PROPOSAL = {
  zones: [
    { id: 'terraza', name: 'Terraza con mesitas', x0: -5.55, x1: 2.4, z0: 0, z1: 5.5, floor: 'porcellanatoExt', h: 3.9 },
    { id: 'entradaCasa', name: 'Entrada de auto y a la casa', x0: 2.7, x1: 5.55, z0: 0, z1: 5.5, floor: 'concreteFloor', h: 3.9 },
    { id: 'salon', name: 'Salón: bebidas + kiosco + caja + fiambrería', x0: -5.55, x1: 2.45, z0: 5.7, z1: 13.27, floor: 'microcemento', h: H.showroom },
    { id: 'cocina', name: 'Cocina del negocio (detrás de la fiambrería)', x0: -5.55, x1: -1.27, z0: 13.43, z1: 16.0, floor: 'porcellanatoKitchen', h: 2.9 },
    { id: 'hielo', name: 'Sala de hielo', x0: -1.12, x1: 2.45, z0: 13.43, z1: 16.0, floor: 'porcellanatoKitchen', h: 2.9 },
    { id: 'cochera', name: 'Cochera del utilitario', x0: 2.65, x1: 5.55, z0: 5.7, z1: 11.0, floor: 'concreteFloor', h: H.corridor },
    { id: 'taller', name: 'Pasillo + taller de service (lavarropas y aires)', x0: 2.65, x1: 5.55, z0: 11.0, z1: 16.2, floor: 'microcemento', h: H.corridor },
    { id: 'livingPasillo', name: 'Living-recibidor', x0: 2.65, x1: 5.55, z0: 16.2, z1: 19.7, floor: 'woodRustic', h: H.corridor },
    { id: 'entradaFondo', name: 'Entrada a la casa y al patio', x0: 2.65, x1: 5.55, z0: 19.7, z1: 22.2, floor: 'calcareo', h: H.corridor },
    // ---- Casa de 3 dormitorios (planta baja existente + casita)
    { id: 'cocinaCasa', name: 'Cocina-comedor de la casa (calcáreo original)', x0: -0.85, x1: 2.45, z0: 16.2, z1: 19.1, floor: 'calcareo', h: H.back },
    { id: 'banioCasa', name: 'Baño principal (el existente, renovado)', x0: -3.95, x1: -1.0, z0: 16.2, z1: 18.3, floor: 'porcellanatoKitchen', h: H.back },
    { id: 'vestidor', name: 'Vestidor y lavadero (sector a verificar)', x0: -5.55, x1: -4.1, z0: 16.2, z1: 19.1, floor: 'woodRustic', h: H.back },
    { id: 'dorm2', name: 'Dormitorio 2 (la pieza chica)', x0: -1.6, x1: 2.45, z0: 19.25, z1: 22.2, floor: 'woodRustic', h: H.back },
    { id: 'dorm1', name: 'Dormitorio 1 (principal)', x0: -5.55, x1: -1.75, z0: 19.25, z1: 22.2, floor: 'woodRustic', h: H.back },
    { id: 'hallCasa', name: 'Hall (patio, dormitorios 1 y 2)', x0: -1.6, x1: -0.55, z0: 21.05, z1: 22.2, floor: 'porcellanatoExt', h: H.back },
    { id: 'patioCasa', name: 'Patio central con deck', x0: -5.55, x1: 5.55, z0: 22.48, z1: 25.52, floor: 'porcellanatoExt', h: 0 },
    { id: 'bajadaSotano', name: 'Bajada al sótano (bodega)', x0: -4.25, x1: -1.75, z0: 22.48, z1: 23.5, floor: 'concreteFloor', h: H.sotanoBox },
    { id: 'dorm3', name: 'Dormitorio 3 (casita)', x0: -5.55, x1: -1.75, z0: 25.65, z1: 29.55, floor: 'woodRustic', h: H.casitaLow },
    { id: 'banio2', name: 'Baño 2 (casita)', x0: -1.6, x1: 0.05, z0: 25.65, z1: 29.55, floor: 'porcellanatoKitchen', h: H.casitaLow },
    { id: 'estudio', name: 'Estudio / sala de juegos (casita)', x0: 0.2, x1: 4.15, z0: 25.65, z1: 29.55, floor: 'woodRustic', h: H.casitaLow },
    { id: 'pasaje', name: 'Paso al jardín', x0: 4.3, x1: 5.55, z0: 25.52, z1: 31.5, floor: 'concreteFloor', h: 0 },
    { id: 'quincho', name: 'Quincho: horno + parrilla', x0: -5.55, x1: 4.15, z0: 29.7, z1: 31.5, floor: 'porcellanatoExt', h: 2.5 },
    // ---- Etapa 2
    { id: 'fondo', name: 'Jardín con nogal', x0: -5.55, x1: 5.55, z0: 31.5, z1: 43.2, floor: 'grass', h: 0 },
    { id: 'pileta', name: 'Pileta 7 × 3,5 m', x0: -3.9, x1: 3.1, z0: 33.2, z1: 36.7, floor: 'pool', h: 0, stage: 2 },
    { id: 'duplexPB', name: 'Dúplex del fondo — PB: living, comedor y cocina', x0: -5.55, x1: 5.55, z0: 43.4, z1: 47.75, floor: 'porcellanatoKitchen', h: H.duplex1, stage: 2 },
  ],
  // Tabiques del estado actual que se demuelen
  removedWalls: [],
  walls: [
    { id: 'fachada', a: [-5.75, 5.6], b: [5.75, 5.6], h: H.facadeTop, t: 0.2, openings: [
      { at: 0.55, w: 7.6, h: 2.75, sill: 0, type: 'glass' },     // vidriera continua; puerta doble en x -2.1..-0.3
      { at: 8.55, w: 2.75, h: 2.3, sill: 0, type: 'garage' },    // portón de la cochera (Kangoo) y entrada a la casa
    ] },
    // el pasillo privado entra a la casa por el paso existente (z 19.8..20.7)
    { id: 'salonPasillo', a: [2.55, 5.7], b: [2.55, 22.3], h: H.showroom, t: 0.2, openings: [
      { at: 11.6, w: 0.85, h: 2.05, sill: 0, type: 'door' },     // living-recibidor -> cocina de la casa (z 17.3..18.15)
      { at: 14.1, w: 0.9, h: 2.05, sill: 0, type: 'door' },      // paso existente -> dormitorio 2 (z 19.8..20.7)
    ] },
    { id: 'tabCocina', a: [-5.55, 13.35], b: [2.45, 13.35], h: H.showroom, t: 0.15, openings: [
      { at: 0.6, w: 0.8, h: H.doorH, sill: 0, type: 'door' },    // cocina, detrás del fiambrero (x -4.95..-4.15)
      { at: 1.75, w: 1.4, h: 1.0, sill: 1.0, type: 'pass' },     // pasaplatos (x -3.8..-2.4): cocina a la vista
      { at: 5.75, w: 0.9, h: H.doorH, sill: 0, type: 'door' },   // sala de hielo (x 0.2..1.1)
    ] },
    { id: 'tabCocinaHielo', a: [-1.2, 13.43], b: [-1.2, 16.0], h: H.showroom, t: 0.15, openings: [] },
    { id: 'fondoSalon', a: [-5.55, 16.1], b: [2.45, 16.1], h: H.showroom, t: 0.2, openings: [] },   // se cierra la puerta vieja
    // casa: se abre el living a la cocina-comedor y el dormitorio al vestidor
    { id: 'tabMedio', a: [-5.55, 19.18], b: [2.45, 19.18], h: H.back, t: 0.15, openings: [
      { at: 0.3, w: 0.75, h: 2.0, sill: 0, type: 'door' },       // dormitorio 1 -> vestidor
    ] },
    // dormitorio 1: se entra desde el hall (la puerta vieja entre las dos piezas se cierra)
    { id: 'tabAlfRojo', a: [-1.68, 19.25], b: [-1.68, 22.25], h: H.back, t: 0.15, openings: [{ at: 1.95, w: 0.8, h: 2.0, sill: 0, type: 'door' }] },
    { id: 'traseraEdif', a: [-5.55, 22.35], b: [2.55, 22.35], h: H.back, t: 0.25, openings: [
      { at: 1.7, w: 1.1, h: 1.1, sill: 1.0, type: 'window' },    // dormitorio 1 (misma ventana)
      { at: 4.05, w: 0.85, h: 2.0, sill: 0, type: 'glass' },     // entrada de vidrio desde el patio
      { at: 5.8, w: 1.5, h: 0.8, sill: 1.5, type: 'window' },    // ventana alta de la pieza chica (misma ventana)
    ] },
    { id: 'fondoPasillo', a: [2.55, 22.3], b: [5.65, 22.3], h: H.corridor, t: 0.25, openings: [{ at: 0.3, w: 2.45, h: 2.4, sill: 0, type: 'glass' }] },
    // casita: tabiques del baño compartido; mismas aberturas al patio + ventiluz del baño
    { id: 'casitaN', a: [-5.55, 25.65], b: [4.15, 25.65], h: H.casitaLow, t: 0.25, openings: [
      { at: 0.7, w: 0.9, h: 2.0, sill: 0, type: 'door' },
      { at: 4.45, w: 0.9, h: 0.45, sill: 2.08, type: 'window' },   // ventiluz del baño 2
      { at: 5.8, w: 1.1, h: 2.1, sill: 0, type: 'glass' },
    ] },
    { id: 'tabCasitaA', a: [-1.68, 25.78], b: [-1.68, 29.42], h: H.casitaLow, t: 0.12, openings: [{ at: 0.25, w: 0.75, h: 2.0, sill: 0, type: 'door' }] },
    { id: 'tabCasitaB', a: [0.12, 25.78], b: [0.12, 29.42], h: H.casitaLow, t: 0.12, openings: [{ at: 0.25, w: 0.75, h: 2.0, sill: 0, type: 'door' }] },
    // dúplex (planta baja): frente vidriado al jardín y toilette
    { id: 'duplexN', a: [-5.55, 43.4], b: [5.55, 43.4], h: H.duplex1, t: 0.2, stage: 2, openings: [
      { at: 0.4, w: 4.4, h: 2.45, sill: 0, type: 'glass' },
      { at: 5.5, w: 5.2, h: 2.45, sill: 0, type: 'glass' },
    ] },
    { id: 'duplexToiletO', a: [3.9, 45.95], b: [3.9, 47.75], h: H.duplex1 - 0.2, t: 0.1, stage: 2, openings: [{ at: 0.2, w: 0.7, h: 2.0, sill: 0, type: 'door' }] },
    { id: 'duplexToiletN', a: [3.9, 45.95], b: [5.55, 45.95], h: H.duplex1 - 0.2, t: 0.1, stage: 2, openings: [] },
  ],
  // x,z = centro; w = medida en x, d = medida en z; face = hacia dónde mira el frente ('N','S','E','O')
  items: [
    // ---- Terraza
    { id: 'barraAlta', label: 'Barra alta de madera + 4 banquetas', type: 'bar', x: -5.35, z: 2.75, w: 0.4, d: 3.8, face: 'E' },
    { id: 'jardinVert', label: 'Jardín vertical', type: 'greenwall', x: -5.53, z: 2.75, w: 0.06, d: 4.8, face: 'E' },
    { id: 'mesa1', label: 'Mesa 70×70 + 2 sillas', type: 'table', x: -3.45, z: 1.45, w: 0.7, d: 0.7, seats: 2 },
    { id: 'mesa2', label: 'Mesa 70×70 + 2 sillas', type: 'table', x: -3.45, z: 3.85, w: 0.7, d: 0.7, seats: 2 },
    { id: 'mesa3', label: 'Mesa 70×70 + 4 sillas', type: 'table', x: 0.95, z: 1.45, w: 0.7, d: 0.7, seats: 4 },
    { id: 'mesa4', label: 'Mesa 70×70 + 2 sillas', type: 'table', x: 0.95, z: 3.75, w: 0.7, d: 0.7, seats: 2 },
    { id: 'macetero1', label: 'Macetero bajo', type: 'planter', x: -3.85, z: 0.25, w: 3.4, d: 0.4 },
    { id: 'macetero2', label: 'Macetero bajo', type: 'planter', x: 1.05, z: 0.25, w: 2.7, d: 0.4 },
    { id: 'separador', label: 'Separador de listones con plantas', type: 'screen', x: 2.55, z: 2.9, w: 0.25, d: 5.0 },
    { id: 'pizarra', label: 'Pizarra menú (caballete)', type: 'chalk', x: -2.45, z: 0.85, w: 0.6, d: 0.45 },
    { id: 'freezerHieloExt', label: 'Freezer "HIELO" exterior', type: 'iceChest', x: 1.75, z: 5.0, w: 1.3, d: 0.7, face: 'N' },
    { id: 'portonCasa', label: 'Portón de dos hojas (listones) con buzón y portero', type: 'gate', x: 4.1, z: 0.1, w: 2.85, d: 0.1 },
    { id: 'tiguan', label: 'SUV tipo Tiguan 2018 (patente AC…) estacionada en la entrada', type: 'car', x: 4.11, z: 2.85, w: 1.84, d: 4.49 },
    { id: 'kangoo', label: 'Utilitario tipo Kangoo (patente AG…) en la cochera', type: 'car', x: 4.1, z: 7.95, w: 1.83, d: 4.28 },
    { id: 'motoDelivery', label: 'Moto de reparto', type: 'moto', x: 4.05, z: 10.68, w: 2.0, d: 0.8 },
    // ---- Pasillo: taller de service y living-recibidor
    { id: 'tallerBanco', label: 'Banco de trabajo + pared de herramientas', type: 'workbench', x: 2.98, z: 12.55, w: 0.65, d: 2.0, face: 'E' },
    { id: 'tallerRepuestos', label: 'Repuestos de lavarropas y aires', type: 'shelf', x: 2.88, z: 14.4, w: 0.45, d: 1.2, face: 'E' },
    { id: 'tallerLavarropas', label: 'Lavarropas en reparación', type: 'washer', x: 2.98, z: 15.55, w: 0.65, d: 0.65, face: 'E' },
    { id: 'tallerAires', label: 'Aires acondicionados en reparación', type: 'ac', x: 5.26, z: 15.2, w: 0.9, d: 1.1, face: 'O' },
    { id: 'sofaPasillo', label: 'Living-recibidor: sofá, sillón y alfombra', type: 'sofa', x: 5.05, z: 18.4, w: 0.95, d: 2.4, face: 'O' },
    { id: 'tvPasillo', label: 'Mueble de TV', type: 'tv', x: 2.85, z: 18.98, w: 0.4, d: 1.35, face: 'E' },
    // ---- Salón (pared este = bebidas, visible desde la calle)
    { id: 'heladerasA', label: 'Heladeras: energizantes, latas y gaseosas', type: 'fridges', x: 2.09, z: 7.08, w: 0.72, d: 2.06, face: 'O' },
    { id: 'estanteriaAlcohol', label: 'Estantería de bebidas alcohólicas (25 cm, 5 pisos, fondo de chapa retroiluminado)', type: 'liquorShelf', x: 2.32, z: 9.6, w: 0.25, d: 2.9, face: 'O' },
    { id: 'heladerasB', label: 'Heladeras: cerveza en lata y porrones', type: 'fridges', x: 2.09, z: 12.15, w: 0.72, d: 2.06, face: 'O' },
    { id: 'mesaKiosco', label: 'Mesa exhibidora tipo kiosco (snacks y golosinas)', type: 'table', x: 0.3, z: 7.6, w: 0.7, d: 1.2 },
    { id: 'gondola1', label: 'Góndola doble faz: galletitas, gaseosas y aguas', type: 'gondola', x: 0.15, z: 10.1, w: 0.9, d: 2.4 },
    { id: 'gondola2', label: 'Góndola doble faz: snacks y almacén', type: 'gondola', x: -1.75, z: 10.1, w: 0.9, d: 2.4 },
    // ---- Pared oeste: caja + cigarrera y, a continuación, la fiambrería (misma línea de atención)
    { id: 'mostrador', label: 'Mostrador de atención + caja + computadora', type: 'counter', x: -4.0, z: 8.2, w: 0.7, d: 3.8, face: 'E' },
    { id: 'kioscoPared', label: 'Cigarrera retroiluminada + pared de golosinas', type: 'candy', x: -5.35, z: 8.1, w: 0.4, d: 3.75, face: 'E' },
    { id: 'fiambreria', label: 'Fiambrería: vitrina refrigerada + cortadora de fiambre + balanza (se corta en el momento)', type: 'deli', x: -4.28, z: 11.85, w: 2.45, d: 2.75, face: 'E' },
    // ---- Cocina (detrás de la fiambrería)
    { id: 'lineaCoccion', label: 'Plancha + anafe + freidora bajo campana', type: 'cookline', x: -4.05, z: 15.62, w: 2.6, d: 0.75, face: 'N' },
    { id: 'mesadaPase', label: 'Mesada de pase (bajo el pasaplatos)', type: 'counterSS', x: -3.1, z: 13.73, w: 1.6, d: 0.6, face: 'S' },
    { id: 'piletaDoble', label: 'Pileta doble bacha', type: 'sink', x: -5.25, z: 14.37, w: 0.6, d: 1.2, face: 'E' },
    { id: 'heladeraCocina', label: 'Heladera vertical de cocina', type: 'fridgeSS', x: -1.95, z: 15.6, w: 0.7, d: 0.7, face: 'N' },
    // ---- Sala de hielo
    { id: 'maquinaHielo', label: 'Máquina de hielo (~150 kg/día) + depósito', type: 'iceMachine', x: 1.95, z: 15.55, w: 0.8, d: 0.85, face: 'N' },
    { id: 'freezersHielo', label: '2 freezers para bolsas de hielo', type: 'iceChest', x: 0.22, z: 15.62, w: 2.55, d: 0.7, face: 'N' },
    { id: 'embolsado', label: 'Mesa de embolsado + selladora', type: 'counterSS', x: 2.15, z: 14.2, w: 0.6, d: 1.4, face: 'O' },
    // ---- Casa
    { id: 'cocinaCasaRun', label: 'Cocina de roble y cuarzo con heladera', type: 'kitchen', x: 0.45, z: 16.51, w: 2.4, d: 0.62, face: 'S' },
    { id: 'comedorCasa', label: 'Mesa redonda para 2', type: 'dining', x: 0.75, z: 18.25, w: 0.9, d: 0.9 },
    { id: 'camaDorm1', label: 'Cama queen + mesas de luz', type: 'bed', x: -3.15, z: 20.37, w: 1.6, d: 2.1, face: 'S' },
    { id: 'placardDorm1', label: 'Placard de roble', type: 'wardrobe', x: -5.25, z: 21.4, w: 0.6, d: 1.6, face: 'E' },
    { id: 'lavarropas', label: 'Lavarropas + secarropas + estantes', type: 'laundry', x: -4.85, z: 16.52, w: 1.3, d: 0.6, face: 'S' },
    { id: 'camaDorm2', label: 'Cama 2 plazas + placard bajo la ventana', type: 'bed', x: 0.6, z: 20.25, w: 1.4, d: 2.0, face: 'S' },
    { id: 'camaDorm3', label: 'Cama 2 plazas + placard', type: 'bed', x: -3.65, z: 28.37, w: 1.4, d: 2.0, face: 'N' },
    { id: 'estudioSofa', label: 'Sofá cama, escritorio y biblioteca', type: 'sofa', x: 2.2, z: 28.95, w: 2.2, d: 0.9, face: 'N' },
    { id: 'parrilla', label: 'Parrilla de ladrillo en el quincho', type: 'grill', x: -3.45, z: 30.07, w: 2.3, d: 0.77, face: 'S' },
    { id: 'hamacaQuincho', label: 'Hamaca paraguaya entre los postes del quincho', type: 'hammock', x: -3.67, z: 31.42, w: 3.35, d: 0.9 },
    // ---- Etapa 2: pileta, jardín y dúplex
    { id: 'reposeras', label: 'Reposeras con mesitas y sombrilla', type: 'lounger', x: -1.2, z: 38.2, w: 3.6, d: 1.9, stage: 2 },
    { id: 'cascada', label: 'Cascadita de piedra', type: 'waterfall', x: -4.12, z: 34.95, w: 0.45, d: 1.6, stage: 2 },
    { id: 'hamacaNogal', label: 'Hamaca paraguaya del nogal a un poste', type: 'hammock', x: 0.25, z: 41.2, w: 3.4, d: 0.9, stage: 2 },
    { id: 'hamacaPie', label: 'Hamaca paraguaya con soporte de madera', type: 'hammock', x: -3.3, z: 41.4, w: 3.4, d: 1.0, stage: 2 },
    { id: 'escaleraCaracol', label: 'Escalera caracol del dúplex', type: 'stair', x: 0.0, z: 45.3, w: 1.4, d: 1.4, stage: 2 },
    { id: 'cocinaDuplex', label: 'Cocina del dúplex con heladera', type: 'kitchen', x: -3.4, z: 47.38, w: 3.6, d: 0.65, face: 'N', stage: 2 },
    { id: 'comedorDuplex', label: 'Comedor del dúplex', type: 'dining', x: -3.4, z: 45.4, w: 1.6, d: 0.9, stage: 2 },
    { id: 'livingDuplex', label: 'Living del dúplex mirando al jardín', type: 'sofa', x: 2.6, z: 45.7, w: 2.4, d: 0.95, face: 'N', stage: 2 },
    { id: 'escaleraDepto', label: 'Escalera al departamento de arriba del negocio (sube hacia el fondo)', type: 'stair', x: 5.05, z: 13.68, w: 1.0, d: 4.75, stage: 2 },
  ],
  // Departamentos en planta alta (no se dibujan en la planta baja)
  upper: {
    // Sobre el negocio (parte de atrás). Se sube por la escalera del pasillo privado, que llega
    // a un porche sobre la losa de la casa: ahí está la terraza del depto.
    depto: {
      y0: H.upper0, h: H.upperH, x0: -5.55, x1: 5.55, z0: 9.0, z1: 16.2,
      rooms: [
        { id: 'dDorm1', name: 'Dormitorio 1', x0: -5.55, x1: -1.95, z0: 9.0, z1: 12.54, floor: 'woodRustic' },
        { id: 'dBanio', name: 'Baño completo + lavadero', x0: -1.83, x1: 0.42, z0: 9.0, z1: 12.54, floor: 'porcellanatoKitchen' },
        { id: 'dDorm2', name: 'Dormitorio 2 + vestidor', x0: 0.54, x1: 4.35, z0: 9.0, z1: 12.54, floor: 'woodRustic' },
        { id: 'dLiving', name: 'Living-comedor-cocina (abre a la terraza)', x0: -5.55, x1: 4.35, z0: 12.66, z1: 16.2, floor: 'woodRustic' },
      ],
      stairwell: { x0: 4.45, x1: 5.55, z0: 11.3, z1: 16.05 },
      terrace: { x0: -5.4, x1: 5.4, z0: 16.2, z1: 22.4 },
    },
    // Dúplex del fondo, planta alta (frente retirado: terraza bajo la copa del nogal)
    duplex: {
      y0: H.duplex1, h: H.duplexH, x0: -5.55, x1: 5.55, z0: 44.6, z1: 47.75,
      rooms: [
        { id: 'xDormA', name: 'Dormitorio A', x0: -5.55, x1: -1.3, z0: 44.6, z1: 47.75, floor: 'woodRustic' },
        { id: 'xHall', name: 'Llegada de la escalera caracol', x0: -1.18, x1: 1.18, z0: 44.6, z1: 46.0, floor: 'woodRustic' },
        { id: 'xBanio', name: 'Baño', x0: -1.18, x1: 1.18, z0: 46.12, z1: 47.75, floor: 'porcellanatoKitchen' },
        { id: 'xDormB', name: 'Dormitorio B', x0: 1.3, x1: 5.55, z0: 44.6, z1: 47.75, floor: 'woodRustic' },
      ],
      spiral: { x: 0.0, z: 45.3, r: 0.7 },
      terrace: { x0: -5.4, x1: 5.4, z0: 43.4, z1: 44.6 },
    },
  },
  cctv: [],
  lighting: [
    { id: 'guirnaldas', label: 'Guirnaldas de luz cálida 2700K en zigzag', zone: 'terraza' },
    { id: 'colgantes', label: 'Colgantes Edison sobre el mostrador y la fiambrería', zone: 'salon' },
    { id: 'lineales', label: 'Perfiles LED lineales negros sobre góndolas', zone: 'salon' },
    { id: 'pared', label: 'Pared de bebidas retroiluminada (visible desde la calle)', zone: 'salon' },
    { id: 'vitrina', label: 'LED frío dentro de la vitrina de fiambres', zone: 'salon' },
    { id: 'neon', label: 'Neón "BEBIDAS FRÍAS" sobre las heladeras', zone: 'salon' },
    { id: 'apliques', label: 'Apliques de pared en el pasillo privado', zone: 'pasilloPrivado' },
    { id: 'cartel', label: 'Cartel frontal retroiluminado + cartel perpendicular', zone: 'terraza' },
    { id: 'pileta', label: 'Luces subacuáticas y spots al nogal', zone: 'fondo' },
  ],
};

// Fotos del relevamiento: se cargan de data/photos.json
// { id, file, x, z, heading (° desde el norte, horario), time }
// Para convertir heading a dirección en este sistema: dir = (sin(h), -cos(h)) en (x, z)
export function headingToDir(headingDeg) {
  const h = (headingDeg * Math.PI) / 180;
  return { x: Math.sin(h), z: -Math.cos(h) };
}

// Utilidad: superficie de una zona
export function zoneArea(z) {
  return Math.abs((z.x1 - z.x0) * (z.z1 - z.z0));
}
