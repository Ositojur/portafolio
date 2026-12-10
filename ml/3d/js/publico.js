// =====================================================================
// publico.js — versión pública del render (portfolio): mismos planos y
// recorrido, pero sin la dirección, sin nombres de calles, sin los
// comercios y casas vecinas por su nombre y sin las cámaras de seguridad.
// La usan la app (main.js, con ?publico=1) y la exportación de planos.
// =====================================================================

const NEIGHBOR_NAMES = {
  west: 'Local vecino',
  east: 'Casa vecina',
  'rear-sw': 'Edificio vecino de 2 plantas',
  'rear-s': 'Tinglados vecinos',
};

/** Copia del layout apta para publicar: no modifica el original. */
export function publicLayout(layout) {
  return {
    ...layout,
    SITE: { ...layout.SITE, address: '' },
    STREET: { ...layout.STREET, name: '' },
    BLOCK: {
      ...layout.BLOCK,
      streets: Object.fromEntries(Object.entries(layout.BLOCK?.streets ?? {}).map(([k, v]) => [k, { ...v, name: '' }])),
      corners: [],
    },
    PROPOSAL: { ...layout.PROPOSAL, cctv: [] },
    NEIGHBORS: (layout.NEIGHBORS ?? []).map((n) => ({ ...n, name: NEIGHBOR_NAMES[n.id] ?? 'Lindero' })),
    POIS: [],
  };
}
