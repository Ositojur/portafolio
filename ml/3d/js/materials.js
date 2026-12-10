// =====================================================================
// materials.js — materiales PBR + texturas PROCEDURALES (canvas 2D)
// Distribuidora / kiosco — San Vicente, Córdoba.
//
// CONVENCIÓN DE UV EN METROS (ver geom.js): cada textura usa RepeatWrapping y
// repeat = 1 / (tamaño real en metros que representa el dibujo).
// Ruido determinístico con semilla: cada carga genera exactamente lo mismo.
//
// ROUGHNESS: los mapas de roughness son ABSOLUTOS y el material queda con
// roughness = 1 (sirve de multiplicador para retocar). Excepción: los
// materiales "lisos" (plásticos, goma, acero negro, aluminio, pintura M.paint)
// usan un mapa RELATIVO sutil y su roughness nominal.
// Mapa de roughness empaquetado: G = roughness, B = metalness (cuando aplica).
// =====================================================================
import * as THREE from 'three';

// ------------------------------------------------------------ helpers públicos

/** Crea un canvas 2D. Devuelve { canvas, ctx }. */
export function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return { canvas, ctx };
}

/** RepeatWrapping + repeat = 1 / metros. metersV por defecto = metersU. */
export function setRepeatMeters(tex, metersU, metersV = metersU) {
  if (tex.wrapS !== THREE.RepeatWrapping || tex.wrapT !== THREE.RepeatWrapping) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
  }
  tex.repeat.set(1 / metersU, 1 / metersV);
  return tex;
}

// ------------------------------------------------------------ matemática básica
const TAU = Math.PI * 2;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const hexRGB = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

/** PRNG mulberry32 (determinístico). */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash entero 2D -> [0,1). */
function hash2(x, y, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// ------------------------------------------------------------ ruido periódico

/**
 * fbm de value-noise PERIÓDICO (tileable) de w×h, normalizado a [0,1].
 * fx, fy: celdas de la octava base a lo ancho / alto (enteros; fx≠fy da ruido anisótropo).
 * Interpolación separable (filas de la grilla precalculadas): ~1 lectura/px/octava.
 */
function fbmField(w, h, fx, fy, oct, seed, gain) {
  const out = new Float32Array(w * h);
  const ix0 = new Int32Array(w), ix1 = new Int32Array(w), tx = new Float32Array(w);
  const rnd = mulberry32(seed * 7919 + 13);
  let amp = 1;
  for (let o = 0; o < oct; o++) {
    const nx = fx << o, ny = fy << o;
    if (nx > w / 2 || ny > h / 2) break;
    const s = (seed * 131 + o * 977) | 0;
    const lat = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) lat[j * nx + i] = hash2(i, j, s);
    const sx = rnd() * nx, sy = rnd() * ny; // corrimiento por octava (evita alinear grillas)
    for (let x = 0; x < w; x++) {
      const g = (x * nx) / w + sx, i0 = Math.floor(g);
      const t = g - i0;
      ix0[x] = i0 % nx;
      ix1[x] = (i0 + 1) % nx;
      tx[x] = t * t * t * (t * (t * 6 - 15) + 10);
    }
    const rows = new Float32Array(ny * w);
    for (let j = 0; j < ny; j++) {
      const lj = j * nx, rj = j * w;
      for (let x = 0; x < w; x++) {
        const a = lat[lj + ix0[x]];
        rows[rj + x] = a + (lat[lj + ix1[x]] - a) * tx[x];
      }
    }
    for (let y = 0; y < h; y++) {
      const g = (y * ny) / h + sy, j0 = Math.floor(g);
      let t = g - j0;
      t = t * t * t * (t * (t * 6 - 15) + 10);
      const r0 = (j0 % ny) * w, r1 = ((j0 + 1) % ny) * w, row = y * w;
      for (let x = 0; x < w; x++) {
        const a = rows[r0 + x];
        out[row + x] += amp * (a + (rows[r1 + x] - a) * t);
      }
    }
    amp *= gain;
  }
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < out.length; i++) {
    const v = out[i];
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }
  const k = mx > mn ? 1 / (mx - mn) : 0;
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - mn) * k;
  return out;
}

/** Muestreo bilineal periódico de un campo w×h (w y h potencias de 2). x, y en píxeles. */
function sampleW(F, w, h, x, y) {
  const xf = Math.floor(x), yf = Math.floor(y);
  const tx = x - xf, ty = y - yf;
  const x0 = xf & (w - 1), x1 = (xf + 1) & (w - 1);
  const y0 = (yf & (h - 1)) * w, y1 = ((yf + 1) & (h - 1)) * w;
  const a = F[y0 + x0], b = F[y0 + x1], c = F[y1 + x0], d = F[y1 + x1];
  const ab = a + (b - a) * tx;
  return ab + (c + (d - c) * tx - ab) * ty;
}

/** Reescala (bilineal, periódico) un campo n×m a w×h. */
function resampleField(F, n, m, w, h) {
  const out = new Float32Array(w * h);
  const kx = n / w, ky = m / h;
  for (let y = 0; y < h; y++) {
    const sy = (y + 0.5) * ky - 0.5;
    for (let x = 0; x < w; x++) out[y * w + x] = sampleW(F, n, m, (x + 0.5) * kx - 0.5, sy);
  }
  return out;
}

// ------------------------------------------------------------ texturas desde buffers

/** Canvas con ImageData listo para escribir píxeles: { canvas, ctx, img, d }. */
function rgbaCanvas(w, h) {
  const { canvas, ctx } = makeCanvas(w, h);
  const img = ctx.createImageData(w, h);
  return { canvas, ctx, img, d: img.data, w, h };
}

/** Configuración común de cada textura creada (y registro para dispose). */
function prepTex(C, tex, srgb, name) {
  tex.name = name;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = C.aniso;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  C.textures.add(tex);
  return tex;
}

/** Vuelca el ImageData al canvas y crea la CanvasTexture. */
function canvasTex(C, cv, srgb, name) {
  cv.ctx.putImageData(cv.img, 0, 0);
  cv.img = null; // liberar el buffer intermedio
  return prepTex(C, new THREE.CanvasTexture(cv.canvas), srgb, name);
}

/** Clona una textura compartiendo la imagen (misma subida a GPU) con otra escala / rotación. */
function shareTex(C, tex, mu, mv, rotation = 0) {
  const t = tex.clone();
  t.rotation = rotation;
  setRepeatMeters(t, mu, mv);
  C.textures.add(t);
  return t;
}

/**
 * Normal map (espacio tangente, convención OpenGL: +Y = +V) desde un heightmap en MILÍMETROS,
 * con Sobel 3×3 periódico. mmX / mmY = milímetros por píxel. Con normalScale = 1 el relieve es "real".
 * El canvas tiene la fila 0 arriba (V alto) porque CanvasTexture usa flipY = true.
 */
function heightToNormal(C, H, w, h, mmX, mmY, name) {
  const cv = rgbaCanvas(w, h);
  const d32 = new Uint32Array(cv.d.buffer, cv.d.byteOffset, w * h); // RGBA little-endian
  const kx = 1 / (8 * mmX), ky = 1 / (8 * mmY);
  for (let y = 0; y < h; y++) {
    const ym = ((y - 1) & (h - 1)) * w, y0 = y * w, yp = ((y + 1) & (h - 1)) * w;
    for (let x = 0; x < w; x++) {
      const xm = x === 0 ? w - 1 : x - 1, xp = x === w - 1 ? 0 : x + 1;
      const tl = H[ym + xm], tc = H[ym + x], tr = H[ym + xp];
      const bl = H[yp + xm], bc = H[yp + x], br = H[yp + xp];
      const gx = (tr + 2 * H[y0 + xp] + br - tl - 2 * H[y0 + xm] - bl) * kx; // dh/dx
      const gy = (bl + 2 * bc + br - tl - 2 * tc - tr) * ky; // dh/dy (y del canvas hacia abajo)
      const inv = 127.5 / Math.sqrt(gx * gx + gy * gy + 1);
      const r = (128 - gx * inv) | 0; // n.x = -dh/du
      const g = (128 + gy * inv) | 0; // n.y = -dh/dv = +dh/dy
      const b = (128 + inv) | 0;
      d32[y0 + x] = 0xff000000 | (b << 16) | (g << 8) | r;
    }
  }
  return canvasTex(C, cv, false, name);
}

/** Textura roughness (G) / metalness (B) desde buffers 0..255; half = a mitad de resolución. */
function rmTex(C, R, Mt, w, h, half, name) {
  const W = half ? w >> 1 : w, Hh = half ? h >> 1 : h;
  const cv = rgbaCanvas(W, Hh), d = cv.d;
  for (let y = 0; y < Hh; y++) {
    for (let x = 0; x < W; x++) {
      let r, m;
      if (half) {
        const i = (y << 1) * w + (x << 1);
        r = (R[i] + R[i + 1] + R[i + w] + R[i + w + 1]) * 0.25;
        m = Mt ? (Mt[i] + Mt[i + 1] + Mt[i + w] + Mt[i + w + 1]) * 0.25 : r;
      } else {
        const i = y * w + x;
        r = R[i];
        m = Mt ? Mt[i] : r;
      }
      const j = (y * W + x) << 2;
      d[j] = r;
      d[j + 1] = r;
      d[j + 2] = m;
      d[j + 3] = 255;
    }
  }
  return canvasTex(C, cv, false, name);
}

/**
 * Arma el set de texturas de un material a partir de sus buffers.
 * o: { name, w, h, mu, mv, cv (color), H (alturas mm), R (rough 0..255), Mt (metal 0..255), fullRough }
 */
function buildSet(C, o) {
  const out = {};
  if (o.cv) out.map = setRepeatMeters(canvasTex(C, o.cv, true, o.name + ':map'), o.mu, o.mv);
  if (o.H) {
    const n = heightToNormal(C, o.H, o.w, o.h, (o.mu * 1000) / o.w, (o.mv * 1000) / o.h, o.name + ':normal');
    out.normalMap = setRepeatMeters(n, o.mu, o.mv);
  }
  if (o.R) {
    const t = rmTex(C, o.R, o.Mt || null, o.w, o.h, !o.fullRough && o.w >= 512, o.name + ':rough');
    out.roughnessMap = setRepeatMeters(t, o.mu, o.mv);
    if (o.Mt) out.metalnessMap = out.roughnessMap;
  }
  return out;
}

/** Buffers de trabajo de un material. */
function newBuffers(w, h, { color = true, metal = false } = {}) {
  return {
    w, h,
    cv: color ? rgbaCanvas(w, h) : null,
    H: new Float32Array(w * h),
    R: new Uint8ClampedArray(w * h),
    Mt: metal ? new Uint8ClampedArray(w * h) : null,
  };
}

/** Escribe un píxel sRGB (0..255, opaco) en un ImageData. */
function px(d, i, r, g, b) {
  const j = i << 2;
  d[j] = r;
  d[j + 1] = g;
  d[j + 2] = b;
  d[j + 3] = 255;
}

// ------------------------------------------------------------ layouts y efectos

/**
 * Grilla de piezas (baldosas, ladrillos, bloques). Por píxel devuelve:
 * id (índice de pieza), dist (mm al borde de la pieza; < 0 dentro de la junta), lu / lv (mm locales).
 * o: { tileW, tileH, joint (mm), cols, rows, bond (corrimiento de filas impares, fracción del módulo) }.
 * Con bond ≠ 0 usar rows par para que sea tileable.
 */
function tileLayout(w, h, o) {
  const modX = o.tileW + o.joint, modY = o.tileH + o.joint;
  const mmX = (o.cols * modX) / w, mmY = (o.rows * modY) / h;
  const n = w * h, hj = o.joint * 0.5, bond = o.bond || 0;
  const id = new Int32Array(n), dist = new Float32Array(n), lu = new Float32Array(n), lv = new Float32Array(n);
  // tablas por columna: [0] filas pares, [1] filas impares (corridas)
  const tc = [0, 1].map((par) => {
    const col = new Int32Array(w), lx = new Float32Array(w), dx = new Float32Array(w);
    const shift = par ? bond * modX : 0;
    for (let x = 0; x < w; x++) {
      const gx = (x + 0.5) * mmX + hj + shift;
      const c = Math.floor(gx / modX);
      lx[x] = gx - c * modX - hj;
      dx[x] = Math.min(lx[x], o.tileW - lx[x]);
      col[x] = ((c % o.cols) + o.cols) % o.cols;
    }
    return { col, lx, dx };
  });
  for (let y = 0; y < h; y++) {
    const gy = (y + 0.5) * mmY + hj;
    const row = Math.floor(gy / modY);
    const ly = gy - row * modY - hj;
    const dy = Math.min(ly, o.tileH - ly);
    const rw = ((row % o.rows) + o.rows) % o.rows;
    const t = tc[rw & 1], base = rw * o.cols, y0 = y * w;
    for (let x = 0; x < w; x++) {
      const i = y0 + x, dx = t.dx[x];
      id[i] = base + t.col[x];
      dist[i] = dx < dy ? dx : dy;
      lu[i] = t.lx[x];
      lv[i] = ly;
    }
  }
  return { id, dist, lu, lv, mmX, mmY, count: o.cols * o.rows };
}

/** Valores aleatorios por pieza. */
function cellRand(count, seed) {
  const a = new Float32Array(count);
  for (let i = 0; i < count; i++) a[i] = hash2(i, 977, seed);
  return a;
}

/**
 * Grieta por caminata aleatoria (px). Escribe profundidad (mm) en K (modo max).
 * Ramifica con probabilidad `branch` por paso.
 */
function crack(K, w, h, rng, x, y, len, ang, depth, branch) {
  for (let t = 0; t < len; t++) {
    ang += (rng() - 0.5) * 0.55;
    x += Math.cos(ang);
    y += Math.sin(ang);
    const dd = depth * (1 - (0.6 * t) / len);
    const i = (Math.floor(y) & (h - 1)) * w + (Math.floor(x) & (w - 1));
    if (dd > K[i]) K[i] = dd;
    if (rng() < 0.35) {
      const j = (Math.floor(y + (rng() - 0.5) * 2) & (h - 1)) * w + (Math.floor(x + (rng() - 0.5) * 2) & (w - 1));
      if (dd * 0.5 > K[j]) K[j] = dd * 0.5;
    }
    if (branch > 0 && rng() < branch) {
      crack(K, w, h, rng, x, y, len * (0.15 + 0.3 * rng()), ang + (rng() < 0.5 ? 1 : -1) * (0.6 + rng()), depth * 0.6, 0);
    }
  }
}

/**
 * Chorreaduras / regueros verticales (hacia abajo en el canvas = hacia abajo en el muro).
 * Acumula en D (0..1) en modo "screen". o: { n, len:[a,b], wid:[a,b], amt:[a,b] } en px.
 */
function drips(D, w, h, rng, o) {
  for (let k = 0; k < o.n; k++) {
    const x = rng() * w, y0 = Math.floor(rng() * h);
    const len = lerp(o.len[0], o.len[1], rng());
    const wid = lerp(o.wid[0], o.wid[1], rng());
    const amt = lerp(o.amt[0], o.amt[1], rng());
    const ph = rng() * TAU, fq = 0.01 + rng() * 0.04;
    for (let t = 0; t < len; t++) {
      const y = (y0 + t) & (h - 1);
      const fall = 1 - t / len;
      const ww = wid * (0.35 + 0.65 * fall);
      const cx = x + Math.sin(ph + t * fq) * wid * 0.35;
      const a = amt * Math.pow(fall, 0.6) * (t < 6 ? t / 6 : 1);
      const x0 = Math.floor(cx - ww), x1 = Math.ceil(cx + ww);
      for (let xx = x0; xx <= x1; xx++) {
        const q = Math.abs(xx + 0.5 - cx) / ww;
        if (q >= 1) continue;
        const i = y * w + (xx & (w - 1));
        const v = a * (1 - q * q);
        D[i] = D[i] + v - D[i] * v;
      }
    }
  }
}

/**
 * Campo de trazos curvos dibujados con canvas 2D (llana, trapo, borrado de tiza).
 * Devuelve Float32Array n×n en [0,1] con 0.5 = neutro. Tileable (copias desplazadas).
 */
function strokeField(n, seed, o) {
  const { canvas, ctx } = makeCanvas(n, n);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, n, n);
  ctx.lineCap = 'round';
  const rng = mulberry32(seed);
  for (let k = 0; k < o.count; k++) {
    const sx = rng() * n, sy = rng() * n;
    const R = n * lerp(o.r0, o.r1, rng());
    const a0 = o.angle === undefined ? rng() * TAU : o.angle + (rng() - 0.5) * o.angleJitter;
    const sweep = lerp(o.len0, o.len1, rng()) * (rng() < 0.5 ? -1 : 1);
    const lw = Math.max(1, n * lerp(o.w0, o.w1, rng()));
    const v = rng() < o.light ? 255 : 0;
    ctx.strokeStyle = `rgb(${v},${v},${v})`;
    ctx.globalAlpha = lerp(o.a0, o.a1, rng());
    ctx.lineWidth = lw;
    // el trazo arranca en (sx, sy): centro del arco detrás de ese punto
    const cx = sx - R * Math.cos(a0 + Math.PI / 2), cy = sy - R * Math.sin(a0 + Math.PI / 2);
    const ext = Math.min(R * Math.abs(sweep), 2 * R) + lw;
    for (let oy = -n; oy <= n; oy += n) {
      for (let ox = -n; ox <= n; ox += n) {
        if (sx + ox + ext < 0 || sx + ox - ext > n || sy + oy + ext < 0 || sy + oy - ext > n) continue;
        const st = a0 + Math.PI / 2;
        ctx.beginPath();
        ctx.arc(cx + ox, cy + oy, R, st, st + sweep, sweep < 0);
        ctx.stroke();
      }
    }
  }
  const data = ctx.getImageData(0, 0, n, n).data;
  const out = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) out[i] = data[i << 2] / 255;
  canvas.width = canvas.height = 1; // liberar
  return out;
}

// ------------------------------------------------------------ contexto de generación

// [fx, fy, octavas, semilla]: anisoU = vetas/regueros alargados a lo largo de U; anisoV = a lo largo de V
const STD_FIELDS = {
  lo: [2, 2, 6, 1], lo2: [3, 3, 6, 2], mid: [8, 8, 5, 3], mid2: [16, 16, 4, 4], hi: [64, 64, 3, 5],
  anisoU: [1, 24, 5, 6], anisoV: [24, 1, 5, 7],
};

/** Copia periódica desplazada de un campo w×h (ox, oy en píxeles). */
function shifted(F, w, h, ox, oy) {
  ox = ((ox % w) + w) % w;
  oy = ((oy % h) + h) % h;
  if (!ox && !oy) return F;
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const src = ((y + oy) % h) * w, dst = y * w;
    out.set(F.subarray(src + ox, src + w), dst);
    if (ox) out.set(F.subarray(src, src + ox), dst + w - ox);
  }
  return out;
}

function makeCtx(renderer, quality) {
  const hi = quality !== 'low';
  let aniso = 8;
  try {
    aniso = renderer.capabilities.getMaxAnisotropy() || 1;
  } catch (e) {
    /* sin renderer: anisotropía 8 */
  }
  const C = {
    hi,
    S: hi ? 1024 : 512, // tamaño base
    S2: hi ? 2048 : 1024, // tamaño grande (ladrillo visto, calzada)
    aniso,
    textures: new Set(),
    _f: new Map(),
  };
  /** fbm periódico cacheado (se comparte entre materiales). */
  C.field = (w, h, fx, fy, oct, seed, gain = 0.5) => {
    const key = `${w}x${h}:${fx},${fy},${oct},${seed},${gain}`;
    let f = C._f.get(key);
    if (!f) {
      f = fbmField(w, h, fx, fy, oct, seed, gain);
      C._f.set(key, f);
    }
    return f;
  };
  /**
   * Campo de la PALETA compartida, desplazado (ox, oy en fracciones) para decorrelacionar materiales.
   * lo: manchas grandes · lo2: manchas grandes (otra escala) · mid: medio · mid2: medio-fino · hi: grano · wn: ruido blanco
   */
  C.fs = (kind, ox = 0, oy = 0, w = C.S, h = w) => {
    const p = STD_FIELDS[kind];
    const base = p ? C.field(w, h, p[0], p[1], p[2], p[3]) : C.white(w, h, 1);
    return shifted(base, w, h, Math.round(ox * w), Math.round(oy * h));
  };
  /** Ruido blanco cacheado en [0,1). */
  C.white = (w, h, seed) => {
    const key = `${w}x${h}:white${seed}`;
    let f = C._f.get(key);
    if (!f) {
      f = new Float32Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) f[y * w + x] = hash2(x, y, seed);
      C._f.set(key, f);
    }
    return f;
  };
  return C;
}

// =====================================================================
// GENERADORES — PISOS Y REVESTIMIENTOS CERÁMICOS
// =====================================================================

/** Cerámico beige 40×40 brillante, colocado trabado (como en las fotos). Representa 1,6 m. */
function genTileBeige(C) {
  const w = C.S, h = C.S;
  const L = tileLayout(w, h, { tileW: 397, tileH: 397, joint: 3, cols: 4, rows: 4, bond: 0.5 });
  const B = newBuffers(w, h), d = B.cv.d, n = L.count;
  const r1 = cellRand(n, 11), r2 = cellRand(n, 12), r3 = cellRand(n, 13), r4 = cellRand(n, 14), r5 = cellRand(n, 15), r6 = cellRand(n, 16);
  const FA = C.fs('lo', 0.13, 0.71), FM = C.fs('mid', 0.37, 0.29), FG = C.fs('hi', 0.61, 0.17), WN = C.fs('wn', 0.3, 0.8);
  const pxmm = 1 / L.mmX;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, c = L.id[i], dist = L.dist[i];
      // "nubes" del esmalte desfasadas por pieza: cada baldosa distinta
      const m = FM[((y + ((r4[c] * h) | 0)) & (h - 1)) * w + ((x + ((r3[c] * w) | 0)) & (w - 1))];
      const g = FG[i], a = FA[i];
      const cover = clamp01(dist * pxmm + 0.5);
      const tone = 1 + (r1[c] - 0.5) * 0.07 - smooth(0.45, 0.95, m) * 0.11 + (g - 0.5) * 0.05 + (WN[i] - 0.5) * 0.035;
      const warm = (r2[c] - 0.5) * 7;
      const jt = 0.86 + a * 0.08; // pastina clara algo sucia
      const dirt = 1 - smooth(0.55, 1, a) * 0.07;
      px(d, i, lerp(196 * jt, (201 + warm) * tone, cover) * dirt, lerp(189 * jt, 185 * tone, cover) * dirt, lerp(176 * jt, (161 - warm) * tone, cover) * dirt);
      // alturas (mm): canto redondeado, junta hundida, leve desnivel por pieza (rompe reflejos)
      const tilt = (r5[c] - 0.5) * 0.02 * (L.lu[i] - 198.5) + (r6[c] - 0.5) * 0.02 * (L.lv[i] - 198.5);
      const top = -1.0 * (1 - smooth(0, 2.5, dist)) + tilt + (m - 0.5) * 0.04;
      B.H[i] = lerp(-1.5 + (g - 0.5) * 0.15, top, cover);
      const rt = 0.2 + (a - 0.5) * 0.06 + smooth(0.6, 1, m) * 0.03 + (g - 0.5) * 0.03;
      B.R[i] = lerp(0.85, rt, cover) * 255;
    }
  }
  return buildSet(C, { name: 'tileBeige', mu: 1.6, mv: 1.6, ...B });
}

/** Baldosa calcárea 20×20: retícula diagonal marrón, flores crema, puntos grises; gastada. Representa 0,8 m. */
function genCalcareo(C) {
  const w = C.S, h = C.S;
  const L = tileLayout(w, h, { tileW: 199, tileH: 199, joint: 1, cols: 4, rows: 4 });
  const B = newBuffers(w, h), d = B.cv.d, n = L.count;
  const r1 = cellRand(n, 21), r2 = cellRand(n, 22), r5 = cellRand(n, 25), r6 = cellRand(n, 26);
  const FA = C.fs('lo', 0.52, 0.11), FB = C.fs('mid', 0.07, 0.63), FG = C.fs('hi', 0.27, 0.91), WN = C.fs('wn', 0.71, 0.23);
  const pxmm = 1 / L.mmX, tp = 199 * pxmm; // px por unidad de baldosa
  const K = 1 / (2 * Math.SQRT2);
  const hyp = (x, y) => Math.sqrt(x * x + y * y); // más rápido que Math.hypot
  const circ = (x, y, cx, cy, r) => hyp(x - cx, y - cy) - r;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, c = L.id[i], dist = L.dist[i];
      const u = L.lu[i] / 199, v = L.lv[i] / 199;
      // retícula diagonal (líneas u+v y u−v cada 0,5)
      const s1 = (u + v) * 2, s2 = (u - v) * 2;
      const dl = Math.min(Math.abs(s1 - Math.round(s1)), Math.abs(s2 - Math.round(s2))) * K - 0.006;
      const cL = clamp01(0.5 - dl * tp);
      // rombo que contiene el punto y su flor
      const a = Math.round(s1 - 0.5), b = Math.round(s2 - 0.5);
      const pu = u - (0.25 + (a + b) * 0.25), pv = v - (a - b) * 0.25;
      const au = Math.abs(pu), av = Math.abs(pv);
      // flor: 4 pétalos hacia los vértices del rombo + puntas de estrella en diagonal + ojo central
      let sd = Math.min((hyp((au - 0.062) / 0.042, pv / 0.03) - 1) * 0.03, (hyp(pu / 0.03, (av - 0.062) / 0.042) - 1) * 0.03);
      sd = Math.min(sd, circ(au, av, 0.083, 0.083, 0.016), circ(pu, pv, 0, 0, 0.034));
      const cF = clamp01(0.5 - sd * tp) * (1 - clamp01(0.5 - (hyp(pu, pv) - 0.013) * tp));
      // puntos en los vértices de la retícula
      const va = Math.round(s1), vb = Math.round(s2);
      const cD = clamp01(0.5 - (hyp(u - (va + vb) * 0.25, v - (va - vb) * 0.25) - 0.02) * tp);
      // composición de color
      const alt = (a + b) & 1;
      let R = alt ? 101 : 112, G = alt ? 89 : 95, Bc = alt ? 77 : 78;
      R = lerp(R, 70, cL); G = lerp(G, 59, cL); Bc = lerp(Bc, 49, cL);
      R = lerp(R, 178, cD); G = lerp(G, 173, cD); Bc = lerp(Bc, 162, cD);
      R = lerp(R, 214, cF); G = lerp(G, 204, cF); Bc = lerp(Bc, 183, cF);
      // desgaste: baja el contraste y ensucia
      const wear = smooth(0.35, 0.9, FA[i]) * 0.4 + (FB[i] - 0.5) * 0.2;
      R = lerp(R, 128, wear); G = lerp(G, 114, wear); Bc = lerp(Bc, 97, wear);
      const pit = WN[i] > 0.986 ? 0.7 : 1;
      const tone = (1 + (r1[c] - 0.5) * 0.08 + (FG[i] - 0.5) * 0.08 - smooth(0.6, 1, FB[i]) * 0.08) * pit;
      const cover = clamp01(dist * pxmm + 0.5);
      const hue = (r2[c] - 0.5) * 6;
      px(d, i, lerp(62, (R + hue) * tone, cover), lerp(54, G * tone, cover), lerp(46, (Bc - hue) * tone, cover));
      const tilt = (r5[c] - 0.5) * 0.024 * (L.lu[i] - 99.5) + (r6[c] - 0.5) * 0.024 * (L.lv[i] - 99.5);
      B.H[i] = lerp(-0.6, tilt + (FG[i] - 0.5) * 0.08 - (pit < 1 ? 0.2 : 0), cover);
      B.R[i] = lerp(0.85, 0.5 - smooth(0.4, 0.9, FA[i]) * 0.1 + smooth(0.55, 1, FB[i]) * 0.1 + (pit < 1 ? 0.25 : 0), cover) * 255;
    }
  }
  return buildSet(C, { name: 'calcareo', mu: 0.8, mv: 0.8, ...B });
}

/**
 * Porcellanato 60×60 rectificado, junta fina. Mapa de color NEUTRO (se tiñe con material.color),
 * normal compartida; roughness exterior (antideslizante) y cocina (satinado). Representa 1,8 m.
 */
function genPorcellanato(C) {
  const w = C.S, h = C.S;
  const L = tileLayout(w, h, { tileW: 597.5, tileH: 597.5, joint: 2.5, cols: 3, rows: 3 });
  const cv = rgbaCanvas(w, h), d = cv.d, n = L.count;
  const H = new Float32Array(w * h), Rx = new Uint8ClampedArray(w * h), Rk = new Uint8ClampedArray(w * h);
  const r1 = cellRand(n, 31), r3 = cellRand(n, 33), r4 = cellRand(n, 34);
  const FA = C.fs('lo2', 0.4, 0.2), FB = C.fs('mid', 0.81, 0.44), FG = C.fs('hi', 0.15, 0.55), WN = C.fs('wn', 0.45, 0.12);
  const pxmm = 1 / L.mmX;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, c = L.id[i], dist = L.dist[i];
      const m = FB[((y + ((r4[c] * h) | 0)) & (h - 1)) * w + ((x + ((r3[c] * w) | 0)) & (w - 1))];
      const g = FG[i], a = FA[i], wn = WN[i];
      const cover = clamp01(dist * pxmm + 0.5);
      const tone = 0.93 + (r1[c] - 0.5) * 0.04 + (m - 0.5) * 0.09 + (g - 0.5) * 0.035 + (wn > 0.993 ? -0.06 : 0);
      const v = 255 * lerp(0.55, tone, cover);
      px(d, i, v, v, v * 0.994);
      H[i] = lerp(-1.2, -0.5 * (1 - smooth(0, 1.2, dist)) + (wn - 0.5) * 0.05 + (g - 0.5) * 0.04, cover);
      Rx[i] = lerp(0.92, 0.72 + (g - 0.5) * 0.1 + (a - 0.5) * 0.08 + (wn - 0.5) * 0.05, cover) * 255;
      Rk[i] = lerp(0.85, 0.38 + (m - 0.5) * 0.07 + (a - 0.5) * 0.06, cover) * 255;
    }
  }
  const map = setRepeatMeters(canvasTex(C, cv, true, 'porcellanato:map'), 1.8, 1.8);
  const normalMap = setRepeatMeters(heightToNormal(C, H, w, h, 1800 / w, 1800 / h, 'porcellanato:normal'), 1.8, 1.8);
  const roughExt = setRepeatMeters(rmTex(C, Rx, null, w, h, true, 'porcellanatoExt:rough'), 1.8, 1.8);
  const roughKit = setRepeatMeters(rmTex(C, Rk, null, w, h, true, 'porcellanatoKitchen:rough'), 1.8, 1.8);
  return { map, normalMap, roughExt, roughKit };
}

/** Baldosa gris de vereda 40×40 de 9 panes con ranuras, gastada y sucia. Representa 1,6 m. */
function genSidewalkTiles(C) {
  const w = C.S, h = C.S;
  const L = tileLayout(w, h, { tileW: 396, tileH: 396, joint: 4, cols: 4, rows: 4 });
  const B = newBuffers(w, h), d = B.cv.d, n = L.count;
  const r1 = cellRand(n, 41), r2 = cellRand(n, 42);
  const FA = C.fs('lo', 0.77, 0.39), FB = C.fs('mid', 0.33, 0.87), FG = C.fs('hi', 0.48, 0.06), WN = C.fs('wn', 0.9, 0.5);
  const pxmm = 1 / L.mmX, rng = mulberry32(4401);
  // grietas en algunas baldosas + manchas de chicle
  const K = new Float32Array(w * h);
  for (let k = 0; k < 5; k++) crack(K, w, h, rng, rng() * w, rng() * h, 60 + rng() * 120, rng() * TAU, 1.5, 0.02);
  const spots = [];
  for (let k = 0; k < 26; k++) spots.push([rng() * w, rng() * h, (4 + rng() * 7) * pxmm, 0.3 + rng() * 0.5]);
  const SP = new Float32Array(w * h);
  for (const [sx, sy, sr, sa] of spots) {
    for (let yy = Math.floor(sy - sr); yy <= sy + sr; yy++) {
      for (let xx = Math.floor(sx - sr); xx <= sx + sr; xx++) {
        const q = Math.sqrt((xx - sx) * (xx - sx) + (yy - sy) * (yy - sy)) / sr;
        if (q < 1) {
          const i = (yy & (h - 1)) * w + (xx & (w - 1));
          SP[i] = Math.max(SP[i], sa * (1 - q * q));
        }
      }
    }
  }
  const prof = (e) => (e < 5 ? -3 * (1 - e / 5) : 0.5 * (1 - ((66 - e) / 61) ** 2));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, c = L.id[i], dist = L.dist[i];
      const lu = L.lu[i], lv = L.lv[i];
      const qx = lu - 132 * Math.floor(lu / 132), qy = lv - 132 * Math.floor(lv / 132);
      const ex = Math.min(qx, 132 - qx), ey = Math.min(qy, 132 - qy);
      const hx = prof(ex), hy = prof(ey);
      const hp = hx < 0 || hy < 0 ? Math.min(hx, hy) : hx * hy * 2;
      const groove = 1 - smooth(2, 7, Math.min(ex, ey));
      const cover = clamp01(dist * pxmm + 0.5);
      const a = FA[i], b = FB[i], g = FG[i], k = K[i], sp = SP[i];
      const top = smooth(0.2, 0.5, hp) * smooth(0.5, 0.9, b); // pulido por pisadas en el centro de los panes
      const tone = (0.98 + (r1[c] - 0.5) * 0.12 + (g - 0.5) * 0.1 + (WN[i] - 0.5) * 0.06 + top * 0.06) *
        (1 - groove * 0.22) * (0.8 + a * 0.24) * (1 - smooth(0, 1, k) * 0.45);
      const brown = (r2[c] - 0.5) * 8 + (1 - a) * 6;
      let R = (150 + brown) * tone, G = (150 + brown * 0.5) * tone, Bc = (146 - brown * 0.4) * tone;
      R = lerp(R, 58, sp); G = lerp(G, 57, sp); Bc = lerp(Bc, 55, sp);
      px(d, i, lerp(92, R, cover), lerp(90, G, cover), lerp(86, Bc, cover));
      B.H[i] = lerp(-4, hp + (g - 0.5) * 0.4 + (WN[i] - 0.5) * 0.15 - k + sp * 0.3, cover);
      B.R[i] = lerp(0.96, 0.9 - top * 0.12 + groove * 0.05 - sp * 0.3 + (g - 0.5) * 0.04, cover) * 255;
    }
  }
  return buildSet(C, { name: 'sidewalkTiles', mu: 1.6, mv: 1.6, ...B });
}

/**
 * Grilla 20×20 compartida: baldosa blanca lisa de vereda y baldosa colorada.
 * Misma normal (misma colocación), color y roughness propios. Representa 1,6 m.
 */
function genGrid20(C) {
  const w = C.S, h = C.S;
  const L = tileLayout(w, h, { tileW: 197, tileH: 197, joint: 3, cols: 8, rows: 8 });
  const n = L.count, cw = rgbaCanvas(w, h), cr = rgbaCanvas(w, h), dw = cw.d, dr = cr.d;
  const H = new Float32Array(w * h), Rw = new Uint8ClampedArray(w * h), Rr = new Uint8ClampedArray(w * h);
  const r1 = cellRand(n, 51), r2 = cellRand(n, 52), r5 = cellRand(n, 55), r6 = cellRand(n, 56);
  const FA = C.fs('lo2', 0.66, 0.74), FB = C.fs('mid', 0.58, 0.18), FG = C.fs('hi', 0.84, 0.37), WN = C.fs('wn', 0.16, 0.66);
  const pxmm = 1 / L.mmX;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, c = L.id[i], dist = L.dist[i];
      const a = FA[i], b = FB[i], g = FG[i], wn = WN[i];
      const cover = clamp01(dist * pxmm + 0.5);
      // blanca de vereda: gris muy claro, mugre en manchas
      const tw = (1 + (r1[c] - 0.5) * 0.08 + (g - 0.5) * 0.06 + (wn - 0.5) * 0.04) * (0.82 + a * 0.2) * (1 - smooth(0.6, 1, b) * 0.07);
      px(dw, i, lerp(112, 205 * tw, cover), lerp(110, 206 * tw, cover), lerp(104, 199 * tw, cover));
      // colorada: rojo óxido encerado, zonas opacas por desgaste
      const tr = 1 + (r1[c] - 0.5) * 0.16 + (g - 0.5) * 0.07;
      const worn = smooth(0.45, 0.95, a) * 0.35;
      const hu = (r2[c] - 0.5) * 10;
      px(dr, i, lerp(150, lerp(110 + hu, 124, worn) * tr, cover), lerp(143, lerp(45, 70, worn) * tr, cover), lerp(135, lerp(40 - hu * 0.3, 63, worn) * tr, cover));
      const tilt = (r5[c] - 0.5) * 0.024 * (L.lu[i] - 98.5) + (r6[c] - 0.5) * 0.024 * (L.lv[i] - 98.5);
      H[i] = lerp(-1.5, -0.8 * (1 - smooth(0, 1.5, dist)) + tilt + (g - 0.5) * 0.08 + (wn - 0.5) * 0.04, cover);
      Rw[i] = lerp(0.93, 0.64 + (a - 0.5) * 0.08 + (g - 0.5) * 0.06, cover) * 255;
      Rr[i] = lerp(0.9, 0.42 + worn * 0.5 + (g - 0.5) * 0.06, cover) * 255;
    }
  }
  const normalMap = setRepeatMeters(heightToNormal(C, H, w, h, 1600 / w, 1600 / h, 'grid20:normal'), 1.6, 1.6);
  const white = {
    map: setRepeatMeters(canvasTex(C, cw, true, 'sidewalkWhite:map'), 1.6, 1.6),
    roughnessMap: setRepeatMeters(rmTex(C, Rw, null, w, h, true, 'sidewalkWhite:rough'), 1.6, 1.6),
    normalMap,
  };
  const red = {
    map: setRepeatMeters(canvasTex(C, cr, true, 'tileRed:map'), 1.6, 1.6),
    roughnessMap: setRepeatMeters(rmTex(C, Rr, null, w, h, true, 'tileRed:rough'), 1.6, 1.6),
    normalMap,
  };
  return { white, red };
}

/** Azulejo marrón 15×15 brillante (baño). Representa 0,9 m. */
function genTileBrownBath(C) {
  const w = C.S, h = C.S;
  const L = tileLayout(w, h, { tileW: 148, tileH: 148, joint: 2, cols: 6, rows: 6 });
  const B = newBuffers(w, h), d = B.cv.d, n = L.count;
  const r1 = cellRand(n, 61), r2 = cellRand(n, 62), r3 = cellRand(n, 63), r4 = cellRand(n, 64), r5 = cellRand(n, 65), r6 = cellRand(n, 66);
  const FA = C.fs('lo', 0.29, 0.52), FB = C.fs('mid2', 0.5, 0.5), WN = C.fs('wn', 0.62, 0.41);
  const pxmm = 1 / L.mmX;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, c = L.id[i], dist = L.dist[i];
      const m = FB[((y + ((r4[c] * h) | 0)) & (h - 1)) * w + ((x + ((r3[c] * w) | 0)) & (w - 1))];
      const cover = clamp01(dist * pxmm + 0.5);
      const edge = 1 - smooth(0, 6, dist); // esmalte más oscuro en el borde
      const tone = (1 + (r1[c] - 0.5) * 0.14 + (m - 0.5) * 0.16 + (WN[i] - 0.5) * 0.04) * (1 - edge * 0.12) * (0.9 + FA[i] * 0.12);
      const hu = (r2[c] - 0.5) * 10;
      const jt = 0.75 + FA[i] * 0.2;
      px(d, i, lerp(170 * jt, (122 + hu) * tone, cover), lerp(160 * jt, 86 * tone, cover), lerp(145 * jt, (58 - hu * 0.4) * tone, cover));
      const tilt = (r5[c] - 0.5) * 0.03 * (L.lu[i] - 74) + (r6[c] - 0.5) * 0.03 * (L.lv[i] - 74);
      const top = -1.2 * (1 - smooth(0, 3, dist)) + tilt + (m - 0.5) * 0.06;
      B.H[i] = lerp(-1.6, top, cover);
      B.R[i] = lerp(0.85, 0.13 + (m - 0.5) * 0.05 + (FA[i] - 0.5) * 0.06, cover) * 255;
    }
  }
  return buildSet(C, { name: 'tileBrownBath', mu: 0.9, mv: 0.9, ...B });
}

/** Azulejo subway blanco biselado 7,5×15 brillante, junta gris, trabado. Representa 1,2 m. */
function genSubway(C) {
  const w = C.S, h = C.S;
  const L = tileLayout(w, h, { tileW: 148, tileH: 73, joint: 2, cols: 8, rows: 16, bond: 0.5 });
  const B = newBuffers(w, h), d = B.cv.d, n = L.count;
  const r1 = cellRand(n, 71), r5 = cellRand(n, 75), r6 = cellRand(n, 76);
  const FB = C.fs('mid2', 0.21, 0.86), WN = C.fs('wn', 0.37, 0.58);
  const pxmm = 1 / Math.min(L.mmX, L.mmY);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, c = L.id[i], dist = L.dist[i];
      const cover = clamp01(dist * pxmm + 0.5);
      const bev = 1 - smooth(0, 5, dist); // bisel de 5 mm
      const tone = 1 + (r1[c] - 0.5) * 0.03 + (FB[i] - 0.5) * 0.02 + (WN[i] - 0.5) * 0.015 - bev * 0.03;
      px(d, i, lerp(128, 232 * tone, cover), lerp(128, 232 * tone, cover), lerp(124, 228 * tone, cover));
      const tilt = (r5[c] - 0.5) * 0.03 * (L.lu[i] - 74) + (r6[c] - 0.5) * 0.03 * (L.lv[i] - 36.5);
      const top = -2.2 * bev * bev + tilt + (FB[i] - 0.5) * 0.05; // chanfle curvo
      B.H[i] = lerp(-2.6, top, cover);
      B.R[i] = lerp(0.8, 0.07 + (FB[i] - 0.5) * 0.03, cover) * 255;
    }
  }
  return buildSet(C, { name: 'subwayTile', mu: 1.2, mv: 1.2, ...B });
}

/** Alfombra oscura con dibujo floral chico (módulo 10 cm trabado). Representa 1 m. Roughness constante. */
function genCarpet(C) {
  const w = C.S, h = C.S, mm = 1000 / w;
  const B = newBuffers(w, h), d = B.cv.d;
  const FA = C.fs('lo2', 0.12, 0.93), FG = C.fs('hi', 0.69, 0.72), WN = C.fs('wn', 0.05, 0.27);
  const pc = [], ps = [];
  for (let k = 0; k < 5; k++) {
    pc.push(Math.cos(-Math.PI / 2 + (k * TAU) / 5));
    ps.push(Math.sin(-Math.PI / 2 + (k * TAU) / 5));
  }
  const P = 1000 / 12; // módulo ≈ 8,3 cm (12 por metro: tileable)
  for (let y = 0; y < h; y++) {
    const Y = (y + 0.5) * mm, row = Math.floor(Y / P), ly = Y - row * P - P / 2;
    const off = row & 1 ? P / 2 : 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const X = (x + 0.5) * mm + off, lx = X - Math.floor(X / P) * P - P / 2;
      let sd = Math.sqrt(lx * lx + ly * ly) - 3.2;
      for (let k = 0; k < 5; k++) {
        const qx = lx * pc[k] + ly * ps[k] - 7.5, qy = -lx * ps[k] + ly * pc[k];
        const e = (Math.sqrt((qx / 5.2) * (qx / 5.2) + (qy / 4) * (qy / 4)) - 1) * 4;
        if (e < sd) sd = e;
      }
      // hojitas en los huecos del trabado
      const dx = Math.abs(lx) - P / 2, dy = Math.abs(ly) - P / 2;
      sd = Math.min(sd, (Math.sqrt((dx / 5) * (dx / 5) + (dy / 2.4) * (dy / 2.4)) - 1) * 2.4);
      const cm = clamp01(0.5 - sd / mm);
      const wn = WN[i], g = FG[i], worn = smooth(0.5, 1, FA[i]);
      const tone = (1 + (wn - 0.5) * 0.24 + (g - 0.5) * 0.12) * (1 + worn * 0.12);
      px(d, i, lerp(56, 116, cm) * tone, lerp(44, 93, cm) * tone, lerp(41, 80, cm) * tone);
      B.H[i] = (wn - 0.5) * 0.4 + (g - 0.5) * 0.3 + cm * 0.25 - worn * 0.15;
    }
  }
  return buildSet(C, { name: 'carpet', mu: 1, mv: 1, w, h, cv: B.cv, H: B.H });
}

/** Microcemento gris oscuro satinado con marcas de llana (roughness 0,3–0,5). Representa 3 m. */
function genMicrocemento(C) {
  const w = C.S, h = C.S;
  const n4 = w >> 2;
  const T = resampleField(strokeField(n4, 81, { count: 520, r0: 0.07, r1: 0.3, len0: 0.5, len1: 1.3, w0: 0.03, w1: 0.09, a0: 0.025, a1: 0.07, light: 0.55 }), n4, n4, w, h);
  const B = newBuffers(w, h), d = B.cv.d;
  const FA = C.fs('lo', 0.91, 0.08), FB = C.fs('mid', 0.24, 0.41), WN = C.fs('wn', 0.53, 0.97);
  for (let i = 0; i < w * h; i++) {
    const t = T[i] - 0.5, a = FA[i], b = FB[i], wn = WN[i];
    const pore = wn > 0.9975;
    const tone = (1 + (a - 0.5) * 0.2 + (b - 0.5) * 0.09 + t * 0.55 + (wn - 0.5) * 0.025) * (pore ? 0.72 : 1);
    px(d, i, 75 * tone, 76 * tone, 79 * tone);
    B.H[i] = t * 0.1 + (b - 0.5) * 0.05 - (pore ? 0.15 : 0);
    B.R[i] = Math.min(0.55, Math.max(0.27, 0.41 - t * 1.1 + (a - 0.5) * 0.1 + (pore ? 0.2 : 0))) * 255;
  }
  return buildSet(C, { name: 'microcemento', mu: 3, mv: 3, ...B });
}

// =====================================================================
// GENERADORES — PAREDES
// =====================================================================

/** Pintura interior: mapa casi blanco NEUTRO (se tiñe con material.color) + normal de revoque fino. 2 m. */
function genPaintInterior(C) {
  const w = C.S >> 1, h = w; // textura muy sutil: media resolución alcanza
  const cv = rgbaCanvas(w, h), d = cv.d, H = new Float32Array(w * h);
  const FA = C.fs('lo2', 0.35, 0.6, w), FB = C.fs('mid2', 0.72, 0.13, w), FG = C.fs('hi', 0.44, 0.31, w), WN = C.fs('wn', 0.82, 0.19, w);
  for (let i = 0; i < w * h; i++) {
    const v = 255 * (0.975 + (FA[i] - 0.5) * 0.035 + (FB[i] - 0.5) * 0.015 + (WN[i] - 0.5) * 0.012);
    px(d, i, v, v, v);
    H[i] = (FG[i] - 0.5) * 0.12 + (WN[i] - 0.5) * 0.05 + (FB[i] - 0.5) * 0.18;
  }
  return buildSet(C, { name: 'paintInterior', mu: 2, mv: 2, w, h, cv, H });
}

/**
 * Pintura exterior envejecida (compartida por M.paint y paintGreyFacade):
 * mapa de suciedad/chorreaduras casi gris (color * map), normal de revoque y roughness RELATIVA. 2,5 m.
 */
function genPaintExterior(C) {
  const w = C.S, h = C.S, k = w / 1024;
  const rng = mulberry32(3301);
  const D = new Float32Array(w * h), K = new Float32Array(w * h);
  drips(D, w, h, rng, { n: 70, len: [80 * k, 420 * k], wid: [6 * k, 22 * k], amt: [0.05, 0.16] }); // regueros anchos
  drips(D, w, h, rng, { n: 95, len: [25 * k, 190 * k], wid: [1.5 * k, 4 * k], amt: [0.05, 0.2] }); // chorreaduras finas
  for (let j = 0; j < 7; j++) crack(K, w, h, rng, rng() * w, rng() * h, (80 + rng() * 240) * k, rng() * TAU, 0.35, 0.015);
  const cv = rgbaCanvas(w, h), d = cv.d, H = new Float32Array(w * h), R = new Uint8ClampedArray(w * h);
  const FA = C.fs('lo', 0.6, 0.35), FB = C.fs('mid', 0.9, 0.7), FC = C.fs('mid2', 0.03, 0.29), WN = C.fs('wn', 0.26, 0.44);
  for (let i = 0; i < w * h; i++) {
    const a = FA[i], b = FB[i], wn = WN[i];
    const grime = clamp01(D[i] + smooth(0.55, 1, a) * 0.22 + smooth(0.65, 1, b) * 0.08 + K[i] * 0.6);
    const tone = (0.955 + (b - 0.5) * 0.04 + (wn - 0.5) * 0.02 + (1 - smooth(0, 0.3, a)) * 0.035) * (1 - grime * 0.42);
    px(d, i, 255 * tone, 255 * tone * (1 - grime * 0.03), 255 * tone * (1 - grime * 0.07));
    H[i] = (FC[i] - 0.5) * 0.5 + (wn - 0.5) * 0.12 + (b - 0.5) * 0.6 - K[i];
    R[i] = (0.93 + (wn - 0.5) * 0.06 + grime * 0.07) * 255;
  }
  return buildSet(C, { name: 'paintExterior', mu: 2.5, mv: 2.5, w, h, cv, H, R });
}

/** Estampa n discos (radio r0..r1 px, perfil de cúpula) en A (modo max); T opcional guarda un tono por disco. */
function stampDots(A, T, w, h, rng, n, r0, r1, amp) {
  for (let k = 0; k < n; k++) {
    const cx = rng() * w, cy = rng() * h, r = lerp(r0, r1, rng()), a = amp * (0.5 + 0.5 * rng()), tone = rng();
    const x0 = Math.floor(cx - r), x1 = Math.ceil(cx + r), y0 = Math.floor(cy - r), y1 = Math.ceil(cy + r);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5 - cx) / r, dy = (y + 0.5 - cy) / r, q = dx * dx + dy * dy;
        if (q >= 1) continue;
        const i = (y & (h - 1)) * w + (x & (w - 1)), v = a * Math.sqrt(1 - q);
        if (v > A[i]) {
          A[i] = v;
          if (T) T[i] = tone;
        }
      }
    }
  }
}

/** Revoque exterior envejecido beige-gris: humedad, parches, desprendimientos y fisuras. 2,5 m. */
function genPlasterDirty(C) {
  const w = C.S, h = C.S, k = w / 1024, rng = mulberry32(5101);
  const D = new Float32Array(w * h), K = new Float32Array(w * h);
  drips(D, w, h, rng, { n: 45, len: [120 * k, 500 * k], wid: [10 * k, 34 * k], amt: [0.05, 0.14] });
  for (let j = 0; j < 6; j++) crack(K, w, h, rng, rng() * w, rng() * h, (60 + rng() * 200) * k, rng() * TAU, 0.5, 0.02);
  const B = newBuffers(w, h), d = B.cv.d;
  const FA = C.fs('lo', 0.21, 0.57), FL = C.fs('lo2', 0.68, 0.33), FB = C.fs('mid', 0.15, 0.95);
  const FC = C.fs('mid2', 0.47, 0.62), FG = C.fs('hi', 0.36, 0.09), WN = C.fs('wn', 0.58, 0.31);
  for (let i = 0; i < w * h; i++) {
    const a = FA[i], l = FL[i], b = FB[i], c = FC[i], g = FG[i], wn = WN[i];
    const damp = smooth(0.52, 0.78, a * 0.75 + b * 0.25);
    const patch = smooth(0.66, 0.74, l * 0.7 + c * 0.3);
    const spall = smooth(0.8, 0.86, c * 0.6 + g * 0.4) * smooth(0.45, 0.7, a);
    let R = lerp(172, 122, damp * 0.85), G = lerp(165, 119, damp * 0.85), Bc = lerp(151, 108, damp * 0.85);
    R = lerp(R, 196, patch * 0.7); G = lerp(G, 190, patch * 0.7); Bc = lerp(Bc, 178, patch * 0.7);
    R = lerp(R, 132, spall); G = lerp(G, 127, spall); Bc = lerp(Bc, 118, spall);
    const tone = (1 + (b - 0.5) * 0.1 + (g - 0.5) * 0.1 + (wn - 0.5) * 0.07) * (1 - D[i] * 0.45) * (1 - K[i] * 0.5);
    px(d, i, R * tone, G * tone, Bc * tone);
    B.H[i] = (c - 0.5) * 0.9 + (g - 0.5) * 0.5 + (wn - 0.5) * 0.3 + (b - 0.5) * 0.8 - spall * 1.6 + patch * 0.3 - K[i];
    B.R[i] = (0.9 + (wn - 0.5) * 0.06 - damp * 0.05 + spall * 0.04) * 255;
  }
  return buildSet(C, { name: 'plasterDirty', mu: 2.5, mv: 2.5, ...B });
}

/** Revoque de cemento gris con manchas de humedad, lechada clara y "fantasma" de hiladas. 3,144 × 3,024 m. */
function genConcreteWall(C) {
  const w = C.S, h = C.S, k = w / 1024, rng = mulberry32(5202);
  const D = new Float32Array(w * h);
  drips(D, w, h, rng, { n: 60, len: [150 * k, 600 * k], wid: [8 * k, 40 * k], amt: [0.06, 0.2] });
  const B = newBuffers(w, h), d = B.cv.d, mmX = 3144 / w, mmY = 3024 / h; // 12 ladrillos × 42 hiladas
  const FA = C.fs('lo', 0.83, 0.12), FL = C.fs('lo2', 0.27, 0.46), FB = C.fs('mid', 0.66, 0.38);
  const FC = C.fs('mid2', 0.11, 0.77), FG = C.fs('hi', 0.92, 0.64), WN = C.fs('wn', 0.14, 0.86);
  for (let y = 0; y < h; y++) {
    const Y = (y + 0.5) * mmY, row = Math.floor(Y / 72), cy = Y - row * 72;
    const course = 1 - smooth(0, 9, Math.min(cy, 72 - cy));
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const X = (x + 0.5) * mmX + (row & 1) * 131, cx = X - 262 * Math.floor(X / 262);
      const ghost = Math.max(course, 1 - smooth(0, 9, Math.min(cx, 262 - cx))) * smooth(0.45, 0.75, FB[i]);
      const a = FA[i], l = FL[i], c = FC[i], g = FG[i], wn = WN[i];
      const light = smooth(0.55, 0.75, l * 0.6 + c * 0.4);
      const dark = smooth(0.58, 0.82, a * 0.7 + g * 0.3);
      const mold = smooth(0.86, 0.95, c * 0.5 + wn * 0.5) * dark;
      let v = 148 * (1 + (g - 0.5) * 0.12 + (wn - 0.5) * 0.1);
      v = lerp(lerp(v, 196, light * 0.75), 96, dark * 0.7) * (1 - D[i] * 0.5) * (1 - ghost * 0.07) * (1 - mold * 0.35);
      px(d, i, v, v * 0.985, v * 0.955);
      B.H[i] = (c - 0.5) * 0.8 + (g - 0.5) * 0.6 + (wn - 0.5) * 0.35 + light * 0.25 - ghost * 0.3;
      B.R[i] = (0.92 + (wn - 0.5) * 0.05 - dark * 0.06) * 255;
    }
  }
  return buildSet(C, { name: 'concreteWall', mu: 3.144, mv: 3.024, ...B });
}

/**
 * Ladrillo común 25×6 (junta 12 mm), aparejo soga: rojo viejo y encalado descascarado.
 * Comparten la normal (misma traba). Representa 2,096 × 2,016 m (8 ladrillos × 28 hiladas).
 */
function genBrickCommon(C) {
  const w = C.S, h = C.S, MU = 2.096, MV = 2.016;
  const L = tileLayout(w, h, { tileW: 250, tileH: 60, joint: 12, cols: 8, rows: 28, bond: 0.5 });
  const n = L.count, pxmm = 1 / L.mmX, N = w * h;
  const r1 = cellRand(n, 81), r2 = cellRand(n, 82), r3 = cellRand(n, 83), r4 = cellRand(n, 84);
  const FA = C.fs('lo', 0.44, 0.84), FL = C.fs('lo2', 0.09, 0.21), FB = C.fs('mid', 0.71, 0.53);
  const FC = C.fs('mid2', 0.38, 0.17), FG = C.fs('hi', 0.25, 0.48), WN = C.fs('wn', 0.67, 0.08);
  const D = new Float32Array(N);
  drips(D, w, h, mulberry32(8101), { n: 50, len: [60, 380].map((v) => (v * w) / 1024), wid: [4, 18].map((v) => (v * w) / 1024), amt: [0.05, 0.2] });
  const H = new Float32Array(N), cov = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const c = L.id[i];
    const dd = L.dist[i] + (FC[i] - 0.5) * 5 + (FG[i] - 0.5) * 1.6; // bordes irregulares
    const cv = clamp01(dd * pxmm + 0.5);
    cov[i] = cv;
    const face = (r4[c] - 0.5) * 1.2 + (FB[i] - 0.5) * 0.8 + (FG[i] - 0.5) * 0.5 + (WN[i] - 0.5) * 0.25 - 3.5 * (1 - smooth(0, 5, dd));
    H[i] = lerp(-7 + (WN[i] - 0.5) * 0.6 + (FG[i] - 0.5) * 0.4, face, cv);
  }
  const normalMap = setRepeatMeters(heightToNormal(C, H, w, h, L.mmX, L.mmY, 'brick:normal'), MU, MV);
  const cr = rgbaCanvas(w, h), cw = rgbaCanvas(w, h), dr = cr.d, dw = cw.d;
  const Rr = new Uint8ClampedArray(N), Rw = new Uint8ClampedArray(N);
  for (let i = 0; i < N; i++) {
    const c = L.id[i], cv = cov[i], a = FA[i], b = FB[i], g = FG[i], wn = WN[i];
    // --- ladrillo rojo viejo
    const hs = r2[c] - 0.5, burnt = r3[c] < 0.1;
    const tone = (0.88 + r1[c] * 0.24) * (1 + (b - 0.5) * 0.14 + (g - 0.5) * 0.1 + (wn - 0.5) * 0.08);
    const br = burnt ? 102 : 150 + hs * 40, bg = burnt ? 60 : 80 + hs * 16, bb = burnt ? 50 : 60 - hs * 6;
    const mt = 0.8 + g * 0.2, dirt = 1 - smooth(0.5, 1, a) * 0.28, eff = smooth(0.72, 0.9, FL[i] * 0.6 + b * 0.4) * 0.35;
    const streak = 1 - D[i] * 0.45;
    px(dr, i, lerp(lerp(158 * mt, br * tone, cv) * dirt, 178, eff) * streak, lerp(lerp(150 * mt, bg * tone, cv) * dirt, 166, eff) * streak, lerp(lerp(138 * mt, bb * tone, cv) * dirt, 152, eff) * streak);
    Rr[i] = lerp(0.95, 0.86 + (wn - 0.5) * 0.06, cv) * 255;
    // --- encalado descascarado: cal blanca, debajo gris viejo o ladrillo
    const pf = FL[i] * 0.55 + FC[i] * 0.3 + g * 0.15;
    const peel = smooth(0.56, 0.6, pf), rim = smooth(0.5, 0.56, pf) * (1 - peel);
    const lime = (0.84 + g * 0.1 + (wn - 0.5) * 0.06) * (1 - smooth(0.55, 1, a) * 0.25) * (0.86 + 0.14 * cv) * (1 - rim * 0.1);
    const sb = smooth(0.55, 0.7, b) * cv;
    const ur = lerp(136, br * tone, sb), ug = lerp(134, bg * tone, sb), ub = lerp(127, bb * tone, sb);
    const st = 1 - D[i] * 0.55;
    px(dw, i, lerp(220 * lime, ur, peel) * st, lerp(218 * lime, ug, peel) * st, lerp(207 * lime, ub, peel) * st);
    Rw[i] = (0.93 - peel * 0.05 + (wn - 0.5) * 0.05) * 255;
  }
  return {
    red: { map: setRepeatMeters(canvasTex(C, cr, true, 'brickRed:map'), MU, MV), normalMap, roughnessMap: setRepeatMeters(rmTex(C, Rr, null, w, h, true, 'brickRed:rough'), MU, MV) },
    white: { map: setRepeatMeters(canvasTex(C, cw, true, 'brickWhitewashed:map'), MU, MV), normalMap, roughnessMap: setRepeatMeters(rmTex(C, Rw, null, w, h, true, 'brickWhitewashed:rough'), MU, MV) },
  };
}

/**
 * Ladrillo visto rústico cálido (naranja-rojo con variación, algunos quemados, junta rehundida).
 * Resolución grande (2048 en high). Campos de ruido muestreados a mitad de resolución (son suaves).
 * Representa 2,096 × 2,016 m.
 */
function genBrickExposed(C) {
  const w = C.S2, h = C.S2, S = C.S, MU = 2.096, MV = 2.016;
  const L = tileLayout(w, h, { tileW: 250, tileH: 60, joint: 12, cols: 8, rows: 28, bond: 0.5 });
  const n = L.count, pxmm = 1 / L.mmX;
  const r1 = cellRand(n, 101), r2 = cellRand(n, 102), r3 = cellRand(n, 103), r4 = cellRand(n, 104), r5 = cellRand(n, 105), r6 = cellRand(n, 106);
  const FA = C.fs('lo', 0.62, 0.27), FL = C.fs('lo2', 0.81, 0.69), FB = C.fs('mid', 0.19, 0.31), FC = C.fs('mid2', 0.56, 0.92), FG = C.fs('hi', 0.73, 0.14);
  const WN = C.fs('wn', 0.4, 0.6, w);
  const B = newBuffers(w, h), d = B.cv.d;
  for (let y = 0; y < h; y++) {
    const ys = (y >> 1) * S;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, j = ys + (x >> 1), c = L.id[i];
      const a = FA[j], l = FL[j], b = FB[j], cc = FC[j], g = FG[j], wn = WN[i];
      const dd = L.dist[i] + (cc - 0.5) * 6 + (g - 0.5) * 2.2 + (wn - 0.5) * 0.6;
      const cv = clamp01(dd * pxmm + 0.5);
      const hs = r2[c] - 0.5, burnt = r3[c] < 0.12;
      const br = burnt ? 104 : 182 + hs * 36, bg = burnt ? 60 : 98 + hs * 18, bb = burnt ? 52 : 62 - hs * 8;
      const flash = smooth(0.4, 1, (r4[c] < 0.5 ? L.lu[i] : 250 - L.lu[i]) / 250) * (r5[c] < 0.35 ? 0.3 : 0.08);
      const sand = wn > 0.975 ? 0.14 : wn < 0.02 ? -0.16 : 0;
      const tone = (0.86 + r1[c] * 0.26) * (1 + (b - 0.5) * 0.16 + (g - 0.5) * 0.14 + (wn - 0.5) * 0.08 + sand) * (1 - flash);
      const smear = smooth(0.72, 0.85, cc * 0.6 + wn * 0.4) * (1 - smooth(0, 9, dd)) * cv; // restos de mezcla
      const mt = 0.86 + g * 0.14 + (wn - 0.5) * 0.08;
      const dirt = 1 - smooth(0.6, 1, a) * 0.12 - smooth(0.7, 1, l) * 0.06;
      px(d, i, lerp(lerp(186 * mt, br * tone, cv), 180, smear * 0.6) * dirt, lerp(lerp(178 * mt, bg * tone, cv), 170, smear * 0.6) * dirt, lerp(lerp(164 * mt, bb * tone, cv), 156, smear * 0.6) * dirt);
      const face = (r6[c] - 0.5) * 1.5 + (b - 0.5) * 1.2 + (cc - 0.5) * 0.8 + (wn - 0.5) * 0.3 - (wn < 0.02 ? 0.6 : 0) - 4.5 * (1 - smooth(0, 6, dd));
      B.H[i] = lerp(-9 + (wn - 0.5) * 0.7 + (g - 0.5) * 0.5, face, cv);
      B.R[i] = lerp(0.95, 0.83 + (b - 0.5) * 0.1 + (wn - 0.5) * 0.06 - smear * 0.05, cv) * 255;
    }
  }
  return buildSet(C, { name: 'brickExposed', mu: MU, mv: MV, ...B });
}

/** Bloque de hormigón 40×20 (39×19 + junta 1 cm) trabado, poroso. Representa 1,6 m. */
function genBlockWall(C) {
  const w = C.S, h = C.S;
  const L = tileLayout(w, h, { tileW: 390, tileH: 190, joint: 10, cols: 4, rows: 8, bond: 0.5 });
  const B = newBuffers(w, h), d = B.cv.d, n = L.count, pxmm = 1 / L.mmX;
  const r1 = cellRand(n, 91), r2 = cellRand(n, 92), r3 = cellRand(n, 93);
  const FA = C.fs('lo', 0.05, 0.45), FB = C.fs('mid', 0.49, 0.03), FG = C.fs('hi', 0.77, 0.81), WN = C.fs('wn', 0.33, 0.29);
  for (let i = 0; i < w * h; i++) {
    const c = L.id[i], dd = L.dist[i] + (FG[i] - 0.5) * 1.5;
    const cv = clamp01(dd * pxmm + 0.5), wn = WN[i], pit = wn < 0.035 ? 1 : 0;
    const tone = (0.94 + r1[c] * 0.1 + (FB[i] - 0.5) * 0.08 + (FG[i] - 0.5) * 0.12 + (wn - 0.5) * 0.1 - pit * 0.25) * (1 - smooth(0.55, 1, FA[i]) * 0.2);
    const warm = (r2[c] - 0.5) * 5, mt = 0.92 + (FG[i] - 0.5) * 0.15;
    px(d, i, lerp(150 * mt, (166 + warm) * tone, cv), lerp(147 * mt, 164 * tone, cv), lerp(140 * mt, (159 - warm) * tone, cv));
    const face = (r3[c] - 0.5) * 1.0 + (wn - 0.5) * 0.45 + (FG[i] - 0.5) * 0.5 - pit * 0.7 - 1.5 * (1 - smooth(0, 3, dd));
    B.H[i] = lerp(-3 + (wn - 0.5) * 0.5, face, cv);
    B.R[i] = lerp(0.95, 0.92 + (wn - 0.5) * 0.06, cv) * 255;
  }
  return buildSet(C, { name: 'blockWall', mu: 1.6, mv: 1.6, ...B });
}

/** Hormigón alisado claro (maceteros): nubes suaves, marcas de llana y burbujas. Representa 2 m. */
function genConcreteSmooth(C) {
  const w = C.S, h = C.S, n4 = w >> 2, rng = mulberry32(9301);
  const T = resampleField(strokeField(n4, 91, { count: 300, r0: 0.1, r1: 0.35, len0: 0.4, len1: 1.0, w0: 0.04, w1: 0.1, a0: 0.02, a1: 0.05, light: 0.5 }), n4, n4, w, h);
  const P = new Float32Array(w * h);
  stampDots(P, null, w, h, rng, Math.round(900 * (w / 1024) ** 2), 0.8, 2.6 * (w / 1024), 1); // burbujas (bugholes)
  const B = newBuffers(w, h), d = B.cv.d;
  const FA = C.fs('lo2', 0.93, 0.58), FB = C.fs('mid', 0.36, 0.72), FG = C.fs('hi', 0.04, 0.33), WN = C.fs('wn', 0.71, 0.66);
  for (let i = 0; i < w * h; i++) {
    const t = T[i] - 0.5, hole = P[i];
    const tone = (1 + (FA[i] - 0.5) * 0.12 + (FB[i] - 0.5) * 0.06 + t * 0.3 + (FG[i] - 0.5) * 0.04 + (WN[i] - 0.5) * 0.03) * (1 - hole * 0.45);
    px(d, i, 184 * tone, 181 * tone, 174 * tone);
    B.H[i] = t * 0.12 + (FB[i] - 0.5) * 0.1 + (FG[i] - 0.5) * 0.06 - hole * 0.9;
    B.R[i] = clamp01(0.64 - t * 0.5 + (FA[i] - 0.5) * 0.08 + hole * 0.2) * 255;
  }
  return buildSet(C, { name: 'concreteSmooth', mu: 2, mv: 2, ...B });
}

// =====================================================================
// GENERADORES — EXTERIORES (calles, suelo, pasto)
// =====================================================================

/**
 * Calzada de hormigón (calle la calle): 2 losas de 4,5 m a lo largo de U × 1 carril de 4,5 m en V.
 * Juntas selladas con brea, grietas, bacheos de asfalto, huellas de cubiertas y aceite.
 * Textura 2S × S (2048×1024 en high) = 9 × 4,5 m. Juntas en u = 0 y 4,5 m; junta longitudinal en v = 0.
 * Las huellas de cubiertas corren a lo largo de U a ~1,15 m y ~2,95 m del borde v = 0.
 */
function genRoadConcrete(C) {
  const S = C.S, w = 2 * S, h = S, N = w * h, mmX = 9000 / w, mmY = 4500 / h, rng = mulberry32(6101);
  const FA = C.fs('lo', 0.3, 0.9), FL = C.fs('lo2', 0.55, 0.15), FB = C.fs('mid', 0.88, 0.62), FC = C.fs('mid2', 0.17, 0.49), FG = C.fs('hi', 0.41, 0.77);
  const WN = C.fs('wn', 0.2, 0.3, w, h);
  const K = new Float32Array(N), O = new Float32Array(N);
  for (let j = 0; j < 7; j++) crack(K, w, h, rng, rng() * w, rng() * h, (150 + rng() * 350) * (S / 1024), rng() * TAU, 3, 0.03);
  for (let j = 0; j < 140; j++) { // gotas de aceite sobre el centro del carril (manchas alargadas en U)
    const cy = (2050 + (rng() - 0.5) * 700) / mmY, cx = rng() * w, r = (4 + rng() * 26) / mmX, s = 0.3 + 0.5 * rng();
    for (let yy = Math.floor(cy - r); yy <= cy + r; yy++) {
      for (let xx = Math.floor(cx - r * 1.6); xx <= cx + r * 1.6; xx++) {
        const dx = (xx - cx) / (r * 1.6), dy = (yy - cy) / r, q = dx * dx + dy * dy;
        if (q < 1) {
          const i = (yy & (h - 1)) * w + (xx & (w - 1));
          O[i] = Math.max(O[i], (1 - q) * s);
        }
      }
    }
  }
  const B = newBuffers(w, h), d = B.cv.d;
  for (let y = 0; y < h; y++) {
    const Y = (y + 0.5) * mmY, fy = y * S; // campos S×S muestreados con x/2 (estirados a lo largo de la calle)
    const dY = Math.min(Y, 4500 - Y);
    const track = Math.exp(-(((Y - 1150) / 260) ** 2)) + Math.exp(-(((Y - 2950) / 260) ** 2));
    for (let x = 0; x < w; x++) {
      const i = y * w + x, j = fy + (x >> 1);
      const a = FA[j], l = FL[j], b = FB[j], c = FC[j], g = FG[j], wn = WN[i];
      const X = (x + 0.5) * mmX, q = X - 4500 * Math.floor(X / 4500);
      const dj = Math.min(q, 4500 - q, dY) + (g - 0.5) * 5;
      const joint = 1 - smooth(4, 8, dj);
      const spall = (1 - smooth(8, 40, dj)) * smooth(0.6, 0.8, c);
      const patch = smooth(0.8, 0.83, l * 0.75 + c * 0.25); // bacheo de asfalto
      const k = K[i], oil = O[i] * (1 - patch);
      const tr = track * smooth(0.3, 0.7, b);
      // hormigón
      let v = 147 * (1 + (a - 0.5) * 0.16 + (b - 0.5) * 0.1 + (g - 0.5) * 0.08 + (wn - 0.5) * 0.12 + (wn > 0.97 ? 0.12 : 0));
      v *= (1 - tr * 0.12) * (1 - spall * 0.25) * (1 - smooth(0, 1, k) * 0.55) * (1 - oil * 0.5);
      let R = v, G = v * 0.99, Bc = v * 0.955;
      // asfalto del bacheo
      const av = 70 * (1 + (wn - 0.5) * 0.35 + (wn > 0.9 ? 0.4 : 0) + (b - 0.5) * 0.15);
      R = lerp(R, av, patch); G = lerp(G, av, patch); Bc = lerp(Bc, av * 1.02, patch);
      R = lerp(R, 34, joint); G = lerp(G, 33, joint); Bc = lerp(Bc, 32, joint);
      px(d, i, R, G, Bc);
      B.H[i] = (g - 0.5) * 0.6 + (wn - 0.5) * 0.5 + (b - 0.5) * 1.2 + patch * 3 - joint * 4 - spall * 2 - k;
      B.R[i] = (0.9 - tr * 0.1 - oil * 0.35 - joint * 0.3 - smooth(0, 1, k) * 0.25 - patch * 0.04 + (wn - 0.5) * 0.06) * 255;
    }
  }
  return buildSet(C, { name: 'roadConcrete', mu: 9, mv: 4.5, ...B });
}

/** Asfalto gastado: ligante oxidado, árido expuesto, piel de cocodrilo y bacheos. Representa 4 m. */
function genAsphalt(C) {
  const w = C.S, h = C.S, N = w * h, k = w / 1024, rng = mulberry32(6202);
  const A = new Float32Array(N), T = new Float32Array(N), K = new Float32Array(N);
  stampDots(A, T, w, h, rng, Math.round(42000 * k * k), 0.7, 2.3 * k, 1); // piedras del árido
  for (let j = 0; j < 10; j++) crack(K, w, h, rng, rng() * w, rng() * h, (120 + rng() * 260) * k, rng() * TAU, 2, 0.06);
  const FA = C.fs('lo', 0.74, 0.66), FL = C.fs('lo2', 0.38, 0.88), FB = C.fs('mid', 0.02, 0.23), FG = C.fs('hi', 0.57, 0.36), WN = C.fs('wn', 0.48, 0.78);
  const B = newBuffers(w, h), d = B.cv.d;
  for (let i = 0; i < N; i++) {
    const a = FA[i], b = FB[i], g = FG[i], wn = WN[i];
    const aged = smooth(0.25, 0.8, a); // ligante oxidado (más claro)
    const patch = smooth(0.8, 0.83, FL[i] * 0.7 + b * 0.3); // bacheo nuevo (más oscuro)
    const st = A[i] > 0.12 ? smooth(0.12, 0.3, A[i]) * (0.4 + aged * 0.6) * (1 - patch * 0.8) : 0;
    const bv = lerp(50, 86, aged) * (1 + (g - 0.5) * 0.14 + (wn - 0.5) * 0.12) * (1 - patch * 0.3);
    const t = T[i], sv = t < 0.7 ? 150 + t * 60 : 132; // piedras grises / pardas
    const k2 = smooth(0, 1, K[i]);
    const R = lerp(bv, t < 0.7 ? sv : 140, st) * (1 - k2 * 0.6);
    const G = lerp(bv, t < 0.7 ? sv : 122, st) * (1 - k2 * 0.6);
    const Bc = lerp(bv * 1.01, t < 0.7 ? sv * 0.97 : 102, st) * (1 - k2 * 0.6);
    px(d, i, R, G, Bc);
    B.H[i] = A[i] * 0.9 + (g - 0.5) * 0.4 + (b - 0.5) * 1.0 - (wn < 0.012 ? 0.5 : 0) - K[i] + patch * 1.5;
    B.R[i] = (0.93 - st * 0.12 - patch * 0.05 + (wn - 0.5) * 0.05) * 255;
  }
  return buildSet(C, { name: 'asphalt', mu: 4, mv: 4, ...B });
}

/** Cordón de hormigón pintado de amarillo, gastado y sucio. Textura S × S/2 = 4 m (U) × 2 m (V). */
function genCurbYellow(C) {
  const S = C.S, w = S, h = S >> 1, N = w * h, rng = mulberry32(6303);
  const FA = C.fs('lo', 0.15, 0.25), FB = C.fs('mid', 0.63, 0.12), FC = C.fs('mid2', 0.91, 0.54), FG = C.fs('hi', 0.22, 0.97), WN = C.fs('wn', 0.6, 0.9, w, h);
  const D = new Float32Array(N);
  drips(D, w, h, rng, { n: 60, len: [10, 90].map((v) => (v * S) / 1024), wid: [2, 8].map((v) => (v * S) / 1024), amt: [0.1, 0.3] });
  const B = newBuffers(w, h), d = B.cv.d;
  for (let y = 0; y < h; y++) {
    const fy = ((2 * y) & (S - 1)) * S; // campos cuadrados muestreados con 2y (estirados a lo largo del cordón)
    for (let x = 0; x < w; x++) {
      const i = y * w + x, j = fy + x;
      const a = FA[j], b = FB[j], c = FC[j], g = FG[j], wn = WN[i];
      const paint = smooth(0.4, 0.44, a * 0.45 + c * 0.35 + g * 0.2) * (wn > 0.995 ? 0 : 1);
      const grime = clamp01(D[i] + smooth(0.55, 1, b) * 0.4);
      const cv = (1 + (g - 0.5) * 0.15 + (wn - 0.5) * 0.12) * 148;
      const fade = 0.88 + c * 0.16;
      const R = lerp(cv, 212 * fade, paint) * (1 - grime * 0.4);
      const G = lerp(cv * 0.99, 166 * fade, paint) * (1 - grime * 0.42);
      const Bc = lerp(cv * 0.95, 42 * fade, paint) * (1 - grime * 0.45);
      px(d, i, R, G, Bc);
      B.H[i] = paint * 0.25 + (g - 0.5) * 0.5 + (wn - 0.5) * 0.3 + (b - 0.5) * 0.6;
      B.R[i] = lerp(0.9, 0.62 + (wn - 0.5) * 0.05, paint) * 255 + grime * 10;
    }
  }
  return buildSet(C, { name: 'curbYellow', mu: 4, mv: 2, ...B });
}

/** Contrapiso / patio de cemento rugoso: manchas, picaduras, fisuras, árido expuesto. Representa 3 m. */
function genConcreteFloor(C) {
  const w = C.S, h = C.S, N = w * h, k = w / 1024, rng = mulberry32(6404);
  const P = new Float32Array(N), K = new Float32Array(N);
  stampDots(P, null, w, h, rng, Math.round(2600 * k * k), 0.6, 2.2 * k, 1); // picaduras
  for (let j = 0; j < 8; j++) crack(K, w, h, rng, rng() * w, rng() * h, (100 + rng() * 300) * k, rng() * TAU, 1.2, 0.04);
  const FA = C.fs('lo', 0.47, 0.19), FL = C.fs('lo2', 0.94, 0.07), FB = C.fs('mid', 0.75, 0.85), FC = C.fs('mid2', 0.66, 0.02), FG = C.fs('hi', 0.13, 0.62), WN = C.fs('wn', 0.03, 0.47);
  const B = newBuffers(w, h), d = B.cv.d;
  for (let i = 0; i < N; i++) {
    const a = FA[i], l = FL[i], b = FB[i], c = FC[i], g = FG[i], wn = WN[i];
    const stain = smooth(0.55, 0.8, a * 0.7 + b * 0.3), light = smooth(0.6, 0.78, l * 0.7 + c * 0.3);
    const worn = smooth(0.55, 0.75, b) * (1 - stain);
    let v = 150 * (1 + (g - 0.5) * 0.12 + (wn - 0.5) * 0.12 + (worn > 0.5 && wn > 0.93 ? 0.15 : 0)); // árido expuesto
    v = lerp(lerp(v, 106, stain * 0.75), 188, light * 0.55) * (1 - P[i] * 0.4) * (1 - smooth(0, 1, K[i]) * 0.5);
    px(d, i, v, v * 0.975, v * 0.93);
    B.H[i] = (c - 0.5) * 0.7 + (g - 0.5) * 0.5 + (wn - 0.5) * 0.3 + (b - 0.5) * 0.8 - P[i] * 0.8 - K[i];
    B.R[i] = (0.92 - stain * 0.14 + (wn - 0.5) * 0.06) * 255;
  }
  return buildSet(C, { name: 'concreteFloor', mu: 3, mv: 3, ...B });
}

/**
 * Pasto visto desde arriba: miles de hojas dibujadas sobre un colchón seco/tierra, con zonas
 * secas, calvas y verdes de distinto tono (como el fondo del lote). Representa 2,5 m.
 */
function genGrass(C) {
  const w = C.S, h = C.S, N = w * h, k = w / 1024, rng = mulberry32(7101);
  const FA = C.fs('lo', 0.64, 0.05), FL = C.fs('lo2', 0.12, 0.38), FB = C.fs('mid', 0.29, 0.66), WN = C.fs('wn', 0.85, 0.15);
  const B = newBuffers(w, h), d = B.cv.d, H = B.H;
  const cr = new Float32Array(N), cg = new Float32Array(N), cb = new Float32Array(N);
  for (let i = 0; i < N; i++) { // suelo + pasto seco aplastado
    const dry = smooth(0.4, 0.75, FL[i]), v = 0.75 + WN[i] * 0.5, bare = smooth(0.6, 0.85, FA[i]);
    cr[i] = lerp(lerp(60, 102, dry), 104, bare) * v;
    cg[i] = lerp(lerp(60, 86, dry), 86, bare) * v;
    cb[i] = lerp(lerp(34, 52, dry), 66, bare) * v;
    H[i] = (WN[i] - 0.5) * 0.4 + (FB[i] - 0.5) * 1.2;
  }
  const nBlades = Math.round(115000 * k * k);
  for (let n = 0; n < nBlades; n++) {
    let x = rng() * w, y = rng() * h;
    const i0 = (y | 0) * w + (x | 0);
    const dry = smooth(0.42, 0.78, FL[i0]), bare = smooth(0.6, 0.85, FA[i0]);
    if (rng() < bare * 0.8) continue; // calvas de tierra
    const len = (8 + rng() * 22) * k * (1 - dry * 0.3);
    const ang = rng() * TAU, curv = (rng() - 0.5) * 0.09, cc = Math.cos(curv), sc = Math.sin(curv);
    let dx = Math.cos(ang), dy = Math.sin(ang);
    const t = rng(), lush = smooth(0.3, 0.7, FB[i0]);
    let r, g, b;
    if (rng() < dry * 0.85) { r = 150 + t * 34; g = 136 + t * 24; b = 76 + t * 16; } // seco
    else if (t < 0.3 - lush * 0.1) { r = 56; g = 88; b = 30; } // verde oscuro
    else if (t < 0.8) { r = 76 + lush * 8; g = 114 + lush * 10; b = 36; } // verde
    else { r = 106; g = 140; b = 50; } // verde claro
    const hb = 1 + rng() * 2.2, wide = rng() < 0.35;
    for (let s = 0; s < len; s++) {
      const f = s / len, ix = (x | 0) & (w - 1), iy = (y | 0) & (h - 1), i = iy * w + ix;
      const hh = 0.6 + hb * f, sh = 0.62 + 0.5 * f; // base oscura, punta clara
      if (hh > H[i]) { H[i] = hh; cr[i] = r * sh; cg[i] = g * sh; cb[i] = b * sh; }
      if (wide) {
        const j = iy * w + ((ix + 1) & (w - 1));
        if (hh - 0.2 > H[j]) { H[j] = hh - 0.2; cr[j] = r * sh * 0.85; cg[j] = g * sh * 0.85; cb[j] = b * sh * 0.85; }
      }
      x += dx; y += dy;
      const nx = dx * cc - dy * sc; dy = dx * sc + dy * cc; dx = nx;
    }
  }
  for (let i = 0; i < N; i++) {
    px(d, i, cr[i], cg[i], cb[i]);
    B.R[i] = (H[i] > 0.7 ? 0.74 + (WN[i] - 0.5) * 0.1 : 0.95) * 255;
  }
  return buildSet(C, { name: 'grass', mu: 2.5, mv: 2.5, ...B });
}

/** Tierra: terrones, piedritas, ramitas y hojas secas. Representa 2 m. */
function genDirt(C) {
  const w = C.S, h = C.S, N = w * h, k = w / 1024, rng = mulberry32(7202);
  const A = new Float32Array(N), T = new Float32Array(N), TW = new Float32Array(N);
  stampDots(A, T, w, h, rng, Math.round(5200 * k * k), 1, 4.5 * k, 1); // piedritas
  for (let j = 0; j < 160 * k * k; j++) crack(TW, w, h, rng, rng() * w, rng() * h, (8 + rng() * 40) * k, rng() * TAU, 1, 0.05); // ramitas
  const FA = C.fs('lo', 0.36, 0.43), FL = C.fs('lo2', 0.59, 0.81), FB = C.fs('mid', 0.84, 0.29), FC = C.fs('mid2', 0.26, 0.38), FG = C.fs('hi', 0.68, 0.53), WN = C.fs('wn', 0.11, 0.74);
  const B = newBuffers(w, h), d = B.cv.d;
  for (let i = 0; i < N; i++) {
    const a = FA[i], l = FL[i], b = FB[i], c = FC[i], g = FG[i], wn = WN[i];
    const damp = smooth(0.5, 0.8, a), dryp = smooth(0.55, 0.8, l);
    const v = 1 + (c - 0.5) * 0.18 + (g - 0.5) * 0.14 + (wn - 0.5) * 0.16;
    let R = lerp(lerp(110, 82, damp), 140, dryp * 0.7) * v, G = lerp(lerp(90, 66, damp), 120, dryp * 0.7) * v, Bc = lerp(lerp(70, 50, damp), 96, dryp * 0.7) * v;
    const st = smooth(0.1, 0.35, A[i]), t = T[i];
    R = lerp(R, 120 + t * 70, st); G = lerp(G, 112 + t * 62, st); Bc = lerp(Bc, 100 + t * 50, st);
    const tw = smooth(0, 0.6, TW[i]);
    R = lerp(R, 62, tw); G = lerp(G, 48, tw); Bc = lerp(Bc, 36, tw);
    const leaf = smooth(0.82, 0.86, c * 0.5 + wn * 0.5) * (1 - st);
    R = lerp(R, 146, leaf * 0.7); G = lerp(G, 108, leaf * 0.7); Bc = lerp(Bc, 58, leaf * 0.7);
    px(d, i, R, G, Bc);
    B.H[i] = (b - 0.5) * 4 + (c - 0.5) * 2 + (wn - 0.5) * 0.8 + A[i] * 3 + tw * 1.2;
    B.R[i] = (0.95 - st * 0.12 - damp * 0.08) * 255;
  }
  return buildSet(C, { name: 'dirt', mu: 2, mv: 2, ...B });
}

// =====================================================================
// GENERADORES — METALES Y TECHOS
// =====================================================================

/** Hierro oxidado: óxido naranja/pardo con escamas, acero desnudo (metálico) y chorreados. 1 m. */
function genSteelRusty(C) {
  const w = C.S, h = C.S, N = w * h, k = w / 1024, rng = mulberry32(8201);
  const FA = C.fs('lo2', 0.19, 0.83), FB = C.fs('mid', 0.53, 0.58), FC = C.fs('mid2', 0.8, 0.22), FG = C.fs('hi', 0.31, 0.39), WN = C.fs('wn', 0.69, 0.35);
  const D = new Float32Array(N);
  drips(D, w, h, rng, { n: 40, len: [40 * k, 220 * k], wid: [3 * k, 10 * k], amt: [0.2, 0.5] });
  const B = newBuffers(w, h, { metal: true }), d = B.cv.d;
  for (let i = 0; i < N; i++) {
    const a = FA[i], b = FB[i], c = FC[i], g = FG[i], wn = WN[i];
    const rust = clamp01(smooth(0.18, 0.38, a * 0.5 + b * 0.3 + g * 0.2) + D[i] * 0.6); // mayormente oxidado
    const flake = smooth(0.62, 0.7, c * 0.6 + wn * 0.4) * rust;
    const deep = smooth(0.6, 0.85, b * 0.6 + c * 0.4) * rust;
    const tone = 1 + (wn - 0.5) * 0.2 + (c - 0.5) * 0.15, st = 118 + (g - 0.5) * 24;
    px(d, i, lerp(st, lerp(lerp(152, 108, deep), 178, flake * 0.6) * tone, rust), lerp(st, lerp(lerp(78, 50, deep), 102, flake * 0.6) * tone, rust), lerp(st + 4, lerp(lerp(40, 30, deep), 52, flake * 0.6) * tone, rust));
    B.H[i] = rust * 0.25 + flake * 0.35 + (wn - 0.5) * 0.12 * rust + (c - 0.5) * 0.3 - (wn > 0.985 ? 0.3 : 0);
    B.R[i] = lerp(0.48 + (g - 0.5) * 0.1, 0.88 + (wn - 0.5) * 0.08, rust) * 255;
    B.Mt[i] = (1 - rust) * 0.9 * 255;
  }
  return buildSet(C, { name: 'steelRusty', mu: 1, mv: 1, ...B });
}

/** Metal pintado gris con saltaduras (acero o óxido a la vista) y chorreados de óxido. 1 m. */
function genSteelGrey(C) {
  const w = C.S, h = C.S, N = w * h, k = w / 1024, rng = mulberry32(8302);
  const FA = C.fs('lo', 0.97, 0.31), FB = C.fs('mid', 0.42, 0.14), FC = C.fs('mid2', 0.61, 0.73), FG = C.fs('hi', 0.86, 0.92), WN = C.fs('wn', 0.25, 0.11);
  const D = new Float32Array(N);
  drips(D, w, h, rng, { n: 30, len: [20 * k, 140 * k], wid: [1.5 * k, 5 * k], amt: [0.15, 0.4] });
  const B = newBuffers(w, h, { metal: true }), d = B.cv.d;
  for (let i = 0; i < N; i++) {
    const a = FA[i], b = FB[i], c = FC[i], g = FG[i], wn = WN[i];
    const chip = smooth(0.73, 0.76, c * 0.55 + g * 0.3 + wn * 0.15);
    const rusty = chip * smooth(0.4, 0.7, b);
    const tone = (1 + (a - 0.5) * 0.08 + (wn - 0.5) * 0.04) * (1 - smooth(0.6, 1, a) * 0.15);
    let R = 116 * tone, G = 121 * tone, Bc = 125 * tone;
    R = lerp(R, 128, D[i] * 0.35); G = lerp(G, 84, D[i] * 0.35); Bc = lerp(Bc, 56, D[i] * 0.35);
    const cr = lerp(132, 140, rusty), cg = lerp(133, 76, rusty), cb = lerp(136, 42, rusty);
    px(d, i, lerp(R, cr, chip), lerp(G, cg, chip), lerp(Bc, cb, chip));
    B.H[i] = (1 - chip) * 0.15 + (g - 0.5) * 0.03 + (wn - 0.5) * 0.02 + rusty * 0.05;
    B.R[i] = lerp(lerp(0.45 + (b - 0.5) * 0.08, 0.38, chip), 0.85, rusty) * 255;
    B.Mt[i] = chip * (1 - rusty) * 0.85 * 255;
  }
  return buildSet(C, { name: 'steelGrey', mu: 1, mv: 1, ...B });
}

/** Perfil de una tablilla de cortina de enrollar (mm de altura) según t ∈ [0,80) mm desde arriba. */
function shutterProfile(t) {
  if (t < 6) return 1.5 + 2.0 * Math.sin((Math.PI * t) / 6); // bisagra
  if (t < 9) return 1.5 - 3.0 * Math.sin((Math.PI * (t - 6)) / 3); // ranura
  if (t < 74) return 1.5 + 2.2 * Math.sin((Math.PI * (t - 9)) / 65) + 0.6 * Math.exp(-(((t - 41.5) / 2.2) ** 2)); // cara + nervio
  return 1.5 - 1.2 * Math.sin((Math.PI * (t - 74)) / 6); // labio inferior
}

/** Cortina metálica de tablillas horizontales de 8 cm (las líneas corren a lo largo de U). 20 tablillas = 1,6 m. */
function genRollerShutter(C) {
  const w = C.S, h = C.S, mm = 1600 / h, N = w * h;
  const FA = C.fs('lo', 0.08, 0.92), FB = C.fs('mid', 0.71, 0.29), FU = C.fs('anisoU', 0.4, 0.13), WN = C.fs('wn', 0.93, 0.62);
  const zr = new Float32Array(h), up = new Float32Array(h), slat = new Int32Array(h);
  for (let y = 0; y < h; y++) {
    const T = (y + 0.5) * mm;
    zr[y] = shutterProfile(T % 80);
    slat[y] = Math.floor(T / 80);
  }
  for (let y = 0; y < h; y++) up[y] = smooth(0.05, 0.6, (zr[(y + 1) % h] - zr[(y - 1 + h) % h]) / (2 * mm)); // cara hacia arriba: junta polvo
  const B = newBuffers(w, h), d = B.cv.d;
  for (let y = 0; y < h; y++) {
    const ts = 1 + (hash2(slat[y], 3, 77) - 0.5) * 0.05;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, a = FA[i], fu = FU[i], wn = WN[i];
      const dust = clamp01(up[y] * (0.25 + 0.5 * smooth(0.4, 0.8, fu)) + smooth(0.6, 1, a) * 0.15);
      const scratch = wn > 0.9985 ? 0.25 : 0;
      const v = (1 + (FB[i] - 0.5) * 0.06 + (fu - 0.5) * 0.08 + scratch) * ts;
      px(d, i, lerp(88 * v, 150, dust), lerp(92 * v, 146, dust), lerp(97 * v, 138, dust));
      B.H[i] = zr[y] + (wn - 0.5) * 0.02;
      B.R[i] = (0.48 + dust * 0.4 + (fu - 0.5) * 0.06) * 255;
    }
  }
  return buildSet(C, { name: 'rollerShutter', mu: 1.6, mv: 1.6, ...B });
}

/**
 * Chapa trapezoidal galvanizada (paso 200 mm, altura 35 mm) con lentejuelas de zinc, óxido blanco,
 * óxido rojo y suciedad en los valles. La onda varía a lo largo de V (canaletas paralelas a U).
 * Tornillos cada 1 m sobre las crestas. Representa 2 m.
 */
function genRoofSheetGrey(C) {
  const w = C.S, h = C.S, mm = 2000 / w, N = w * h;
  const FA = C.fs('lo', 0.58, 0.48), FB = C.fs('mid', 0.13, 0.08), FC = C.fs('mid2', 0.79, 0.44), FU = C.fs('anisoU', 0.66, 0.31), WN = C.fs('wn', 0.17, 0.53);
  const zr = new Float32Array(h), val = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    const t = ((y + 0.5) * mm) % 200;
    let z = t < 115 ? 35 * (1 - smooth(30, 65, t)) : 35 * smooth(165, 200, t);
    z += 2.5 * (Math.exp(-(((t - 98) / 4) ** 2)) + Math.exp(-(((t - 132) / 4) ** 2))); // nervios del valle
    zr[y] = z;
    val[y] = 1 - smooth(4, 20, z);
  }
  const B = newBuffers(w, h, { metal: true }), d = B.cv.d;
  for (let y = 0; y < h; y++) {
    const t = ((y + 0.5) * mm) % 200, crest = t < 30;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, a = FA[i], b = FB[i], c = FC[i], fu = FU[i], wn = WN[i];
      const spangle = Math.floor(c * 7) / 7; // facetas de zinc
      const wrust = smooth(0.68, 0.8, a * 0.6 + b * 0.4); // óxido blanco
      const dirt = val[y] * smooth(0.35, 0.8, fu) * 0.8 + smooth(0.6, 1, a) * 0.15;
      const rust = smooth(0.72, 0.8, b * 0.5 + fu * 0.5) * (0.3 + val[y] * 0.7);
      // tornillos con arandela sobre las crestas, cada 1 m a lo largo de U
      const X = (x + 0.5) * mm, qx = X - 1000 * Math.floor(X / 1000) - 500, qy = t - 15;
      const sr = crest ? Math.sqrt(qx * qx + qy * qy) : 99;
      const v = (1 + (spangle - 0.5) * 0.1 + (wn - 0.5) * 0.05) * (1 - dirt * 0.45);
      let R = lerp(150 * v, 188, wrust * 0.7), G = lerp(154 * v, 190, wrust * 0.7), Bc = lerp(157 * v, 186, wrust * 0.7);
      R = lerp(R, 126, rust); G = lerp(G, 72, rust); Bc = lerp(Bc, 40, rust);
      const washer = sr < 9 ? 1 : 0, head = sr < 5 ? 1 : 0;
      if (washer) { R = head ? 150 : 38; G = head ? 150 : 38; Bc = head ? 152 : 40; }
      px(d, i, R, G, Bc);
      B.H[i] = zr[y] + (wn - 0.5) * 0.04 + rust * 0.1 + (washer ? 3 + head * 2 * Math.sqrt(Math.max(0, 1 - (sr / 5) ** 2)) : 0);
      B.R[i] = (washer && !head ? 0.75 : lerp(lerp(0.42 + (spangle - 0.5) * 0.08, 0.8, wrust), 0.9, Math.max(rust, dirt * 0.6))) * 255;
      B.Mt[i] = (washer && !head ? 0 : (1 - wrust * 0.75) * (1 - rust) * (1 - dirt * 0.5)) * 255;
    }
  }
  return buildSet(C, { name: 'roofSheetGrey', mu: 2, mv: 2, ...B });
}

/**
 * Chapa sinusoidal negra prepintada: onda de 76 mm de paso y 18 mm de profundidad.
 * Normal 1D (S × 8 px, la onda varía a lo largo de U) + roughness sutil. 16 ondas = 1,216 m.
 * La versión de techo reutiliza las mismas imágenes rotadas 90° (onda a lo largo de V).
 */
function genChapaNegra(C) {
  const w = C.S, hn = 8, MU = 1.216, mm = (MU * 1000) / w;
  const H = new Float32Array(w * hn);
  for (let x = 0; x < w; x++) {
    const z = 9 * Math.sin(((x + 0.5) / w) * 16 * TAU);
    for (let y = 0; y < hn; y++) H[y * w + x] = z;
  }
  const normal = heightToNormal(C, H, w, hn, mm, mm, 'chapaNegra:normal');
  const r = w >> 1, R = new Uint8ClampedArray(r * r);
  const FB = C.fs('mid', 0.31, 0.57, r), FV = C.fs('anisoV', 0.45, 0.2, r), WN = C.fs('wn', 0.77, 0.04, r);
  for (let y = 0; y < r; y++) {
    for (let x = 0; x < r; x++) {
      const i = y * r + x, crest = Math.max(0, Math.sin(((x + 0.5) / r) * 16 * TAU));
      R[i] = (0.38 + (FB[i] - 0.5) * 0.05 + (FV[i] - 0.5) * 0.04 + crest * 0.03 + (WN[i] - 0.5) * 0.02) * 255;
    }
  }
  const rough = rmTex(C, R, null, r, r, false, 'chapaNegra:rough');
  return {
    wall: { normalMap: setRepeatMeters(normal, MU, (MU * hn) / w), roughnessMap: setRepeatMeters(rough, MU, MU) },
    roof: { normalMap: shareTex(C, normal, MU, (MU * hn) / w, Math.PI / 2), roughnessMap: shareTex(C, rough, MU, MU, Math.PI / 2) },
  };
}

/**
 * Policarbonato ondulado traslúcido sucio (onda 76 × 18 mm a lo largo de V; canaletas paralelas a U):
 * la mugre se junta en los valles y forma regueros a lo largo de U. 16 ondas = 1,216 m.
 */
function genPolycarbonate(C) {
  const w = C.S, h = C.S, N = w * h, rng = mulberry32(8601);
  const FA = C.fs('lo', 0.86, 0.74), FB = C.fs('mid', 0.94, 0.47), FU = C.fs('anisoU', 0.21, 0.77), WN = C.fs('wn', 0.39, 0.18);
  const S2 = new Float32Array(N);
  stampDots(S2, null, w, h, rng, Math.round(160 * (w / 1024) ** 2), 2, 9 * (w / 1024), 1); // hojas / manchas
  const zr = new Float32Array(h), vl = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    const s = Math.sin(((y + 0.5) / h) * 16 * TAU);
    zr[y] = 9 * s;
    vl[y] = smooth(-0.2, -0.9, s); // valle (canaleta)
  }
  const B = newBuffers(w, h), d = B.cv.d;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, fu = FU[i], wn = WN[i];
      const dirt = clamp01(smooth(0.42, 0.85, fu) * (0.35 + 0.9 * vl[y]) + smooth(0.5, 0.95, FA[i]) * 0.4 + smooth(0.2, 0.7, S2[i]) * 0.7 + (FB[i] - 0.5) * 0.15);
      const black = smooth(0.6, 0.95, dirt) * smooth(0.5, 0.8, FB[i]);
      const v = 1 + (wn - 0.5) * 0.05;
      px(d, i, lerp(lerp(232, 96, dirt), 44, black) * v, lerp(lerp(230, 76, dirt), 38, black) * v, lerp(lerp(222, 50, dirt), 32, black) * v);
      B.H[i] = zr[y] + (wn - 0.5) * 0.03 + dirt * 0.08;
      B.R[i] = (0.28 + dirt * 0.55 + (wn - 0.5) * 0.04) * 255;
    }
  }
  return buildSet(C, { name: 'polycarbonateDirty', mu: 1.216, mv: 1.216, ...B });
}

/**
 * Malla romboidal galvanizada (rombos de 50 mm de ancho × 62 mm de alto, alambre Ø 2,5 mm).
 * alphaMap con MIPMAPS PROPIOS: en cada nivel el alambre se redibuja con un ancho mínimo para que
 * el alphaTest no haga desaparecer el cerco a la distancia. 4 × 4 rombos = 0,2 × 0,248 m.
 */
function genChainLink(C) {
  const n0 = C.hi ? 512 : 256, MU = 0.2, MV = 0.248, cx = 50, cy = 62, hw = 1.25;
  const nrm = 1 / Math.sqrt(1 / (cx * cx) + 1 / (cy * cy)); // distancia (mm) entre p±q y la línea
  // distancia (mm) del punto (X,Y) a la retícula diagonal de alambres
  const dist = (X, Y) => {
    const s1 = X / cx + Y / cy, s2 = X / cx - Y / cy;
    return Math.min(Math.abs(s1 - Math.round(s1)), Math.abs(s2 - Math.round(s2))) * nrm;
  };
  const levels = [];
  for (let r = n0; r >= 1; r >>= 1) {
    const cv = rgbaCanvas(r, r), d32 = new Uint32Array(cv.d.buffer, cv.d.byteOffset, r * r);
    const mmp = Math.sqrt((200 / r) * (248 / r)); // mm por px (promedio)
    const diamondPx = (cx / 200) * r;
    const minHalf = diamondPx >= 8 ? 0.7 : diamondPx >= 4 ? 0.55 : 0.45;
    const half = Math.max(hw / mmp, minHalf);
    for (let y = 0; y < r; y++) {
      for (let x = 0; x < r; x++) {
        let a = 0;
        if (diamondPx >= 2) a = clamp01(half - dist(((x + 0.5) * 200) / r, ((y + 0.5) * 248) / r) / mmp + 0.5);
        const v = (a * 255 + 0.5) | 0;
        d32[y * r + x] = 0xff000000 | (v << 16) | (v << 8) | v;
      }
    }
    cv.ctx.putImageData(cv.img, 0, 0);
    levels.push(cv.canvas);
  }
  const alphaMap = prepTex(C, new THREE.CanvasTexture(levels[0]), false, 'chainLink:alpha');
  alphaMap.mipmaps = levels; // cadena completa hasta 1×1
  alphaMap.generateMipmaps = false;
  setRepeatMeters(alphaMap, MU, MV);
  // normal: alambre cilíndrico
  const H = new Float32Array(n0 * n0);
  for (let y = 0; y < n0; y++) {
    for (let x = 0; x < n0; x++) {
      const dd = dist(((x + 0.5) * 200) / n0, ((y + 0.5) * 248) / n0);
      H[y * n0 + x] = dd < hw ? Math.sqrt(hw * hw - dd * dd) : 0;
    }
  }
  const normalMap = setRepeatMeters(heightToNormal(C, H, n0, n0, 200 / n0, 248 / n0, 'chainLink:normal'), MU, MV);
  return { alphaMap, normalMap };
}

/**
 * Acero inoxidable cepillado: rayado fino a lo largo de U (varía en V) en color, roughness y normal
 * (la normal ensancha el brillo en V como un anisótropo). Lienzo S/4 (U) × S (V) = 0,5 × 0,25 m.
 */
function genStainless(C) {
  const w = C.S >> 2, h = C.S, N = w * h, rng = mulberry32(8801);
  const row = new Float32Array(h), row2 = new Float32Array(h);
  for (let y = 0; y < h; y++) row[y] = rng(); // líneas finas por fila
  for (let y = 0; y < h; y++) row2[y] = (row[(y + h - 1) % h] + 2 * row[y] + row[(y + 1) % h]) * 0.25; // suavizado leve
  const streak = new Float32Array(N); // rayones largos y suaves a lo largo de U
  for (let k = 0; k < 220; k++) {
    const y = Math.floor(rng() * h), x0 = rng() * w, len = w * (0.2 + rng() * 0.9), s = (rng() - 0.5) * 0.9;
    for (let t = 0; t < len; t++) {
      const i = y * w + (Math.floor(x0 + t) & (w - 1));
      streak[i] += s * Math.sin((Math.PI * t) / len);
    }
  }
  const FA = C.fs('lo', 0.34, 0.5, w, h), FB = C.fs('mid', 0.65, 0.81, w, h);
  const B = newBuffers(w, h), d = B.cv.d;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, l = row2[y] - 0.5 + streak[i] * 0.6;
      const v = 1 + l * 0.06 + (FA[i] - 0.5) * 0.05;
      px(d, i, 196 * v, 198 * v, 201 * v);
      B.H[i] = l * 0.012;
      B.R[i] = (0.28 + l * 0.12 + (FB[i] - 0.5) * 0.05 + smooth(0.6, 1, FA[i]) * 0.05) * 255;
    }
  }
  return buildSet(C, { name: 'stainless', mu: 0.5, mv: 0.25, fullRough: true, ...B });
}

/** Roughness RELATIVA sutil (0,84–1, media ≈ 0,93): manchas, marcas y rayones para materiales lisos. 1 m. */
function genRoughVar(C) {
  const w = C.S >> 1, h = w, N = w * h, rng = mulberry32(8901);
  const K = new Float32Array(N);
  for (let j = 0; j < 40; j++) crack(K, w, h, rng, rng() * w, rng() * h, 20 + rng() * 90, rng() * TAU, 1, 0);
  const FA = C.fs('lo2', 0.5, 0.05, w), FB = C.fs('mid', 0.05, 0.95, w), WN = C.fs('wn', 0.6, 0.6, w);
  const R = new Uint8ClampedArray(N);
  for (let i = 0; i < N; i++) R[i] = (0.93 + (FA[i] - 0.5) * 0.08 + smooth(0.6, 0.9, FB[i]) * 0.05 - smooth(0.6, 0.95, FB[i]) * 0.02 + (WN[i] - 0.5) * 0.03 + K[i] * 0.04) * 255;
  return setRepeatMeters(rmTex(C, R, null, w, h, false, 'roughVar'), 1, 1);
}

// =====================================================================
// GENERADORES — MADERAS Y VARIOS
// =====================================================================

/** Banda de leño tardío (0..1) para una coordenada transversal a la veta (en anillos). */
function ring(g) {
  const f = g - Math.floor(g);
  return smooth(0.58, 0.88, f) * (1 - smooth(0.9, 1, f));
}

/**
 * Tablas de pino reciclado color miel (14 cm, a lo largo de U) con nudos, vetas, juntas y clavos.
 * 10 tablas = 1,4 m; cada fila tiene una junta de testa en posición aleatoria.
 */
function genWoodRustic(C) {
  const w = C.S, h = C.S, mm = 1400 / w, bw = 140, nb = 10, rng = mulberry32(9101);
  const FU = C.fs('anisoU', 0.3, 0.6), FL = C.fs('lo2', 0.72, 0.9), FB = C.fs('mid', 0.6, 0.11), WN = C.fs('wn', 0.06, 0.39);
  const bt = [], bj = [], ro = [], rw = [], gr = [], knots = [];
  for (let b = 0; b < nb; b++) {
    bt.push(0.86 + rng() * 0.26); bj.push(rng() * 1400); ro.push(rng() * 50); rw.push(5 + rng() * 5); gr.push(rng() < 0.22 ? 0.5 + rng() * 0.4 : 0);
    const nk = Math.floor(rng() * 2.6);
    for (let k = 0; k < nk; k++) knots.push({ b, x: rng() * 1400, y: 25 + rng() * 90, r: 5 + rng() * 9 });
  }
  const B = newBuffers(w, h), d = B.cv.d;
  for (let y = 0; y < h; y++) {
    const Y = (y + 0.5) * mm, b = Math.floor(Y / bw) % nb, ly = Y - Math.floor(Y / bw) * bw;
    const ey = Math.min(ly, bw - ly), kn = knots.filter((k) => k.b === b);
    for (let x = 0; x < w; x++) {
      const i = y * w + x, X = (x + 0.5) * mm, fu = FU[i], wn = WN[i];
      const q = X - bj[b], qb = q - 1400 * Math.floor(q / 1400), eb = Math.min(qb, 1400 - qb);
      let warp = (fu - 0.5) * 7 + (FL[i] - 0.5) * 16, kd = 99, kr = 1;
      for (const k of kn) {
        let dx = X - k.x;
        dx -= 1400 * Math.round(dx / 1400);
        const dy = ly - k.y, dd = Math.sqrt(dx * dx * 0.25 + dy * dy);
        warp += 14 * k.r * Math.exp(-(dd * dd) / (k.r * k.r * 9)) * Math.sign(dy || 1) / k.r;
        if (dd / k.r < kd) { kd = dd / k.r; kr = k.r; }
      }
      const late = ring((ly + ro[b] + warp) / rw[b] + (Math.floor(Y / bw) * 0.37));
      const pore = (wn - 0.5) * 0.08 + (fu - 0.5) * 0.12;
      let R = lerp(200, 148, late * 0.75), G = lerp(150, 98, late * 0.75), Bc = lerp(94, 56, late * 0.75);
      const t = bt[b] * (1 + pore) * (1 - smooth(0.6, 1, FB[i]) * 0.1);
      R *= t; G *= t; Bc *= t;
      const gry = gr[b]; // tablas grisáceas (intemperie)
      R = lerp(R, 150 * t, gry); G = lerp(G, 134 * t, gry); Bc = lerp(Bc, 112 * t, gry);
      const knot = 1 - smooth(0.7, 1.05, kd), kring = Math.exp(-(((kd - 1.05) / 0.12) ** 2)) * 0.6;
      R = lerp(R, 88 + ring(kd * kr * 0.35) * -30, knot); G = lerp(G, 54, knot); Bc = lerp(Bc, 30, knot);
      R *= 1 - kring; G *= 1 - kring; Bc *= 1 - kring;
      const nail = eb < 40 && eb > 10 && Math.abs(Math.abs(qb < 700 ? qb : qb - 1400) - 25) < 2.2 && Math.abs(Math.abs(ly - 70) - 35) < 2.2;
      const gap = 1 - smooth(0.6, 2.2, Math.min(ey, eb));
      R = lerp(nail ? 40 : R, 34, gap); G = lerp(nail ? 34 : G, 26, gap); Bc = lerp(nail ? 30 : Bc, 20, gap);
      px(d, i, R, G, Bc);
      B.H[i] = -1.6 * (1 - smooth(0, 4, Math.min(ey, eb))) - gap * 3 + late * 0.12 + (FB[i] - 0.5) * 0.5 + (wn - 0.5) * 0.05 - knot * 0.15 - (nail ? 0.4 : 0);
      B.R[i] = (0.62 + late * 0.06 + (FB[i] - 0.5) * 0.06 - knot * 0.1 + gap * 0.3 + gry * 0.12) * 255;
    }
  }
  return buildSet(C, { name: 'woodRustic', mu: 1.4, mv: 1.4, ...B });
}

/**
 * Madera genérica sin juntas (veta a lo largo de U o de V), en franjas encoladas sutiles.
 * o: { name, along: 'U'|'V', meters, strip, ring:[a,b], early:[r,g,b], late:[r,g,b], rough, seed }
 */
function genWoodPlain(C, o) {
  const w = C.S, h = C.S, mm = (o.meters * 1000) / w, rng = mulberry32(o.seed);
  const FA = C.fs(o.along === 'U' ? 'anisoU' : 'anisoV', o.seed * 0.013, o.seed * 0.029), FL = C.fs('lo2', o.seed * 0.017, 0.4), FB = C.fs('mid', 0.3, o.seed * 0.011), WN = C.fs('wn', o.seed * 0.007, 0.21);
  const ns = Math.round((o.meters * 1000) / o.strip), st = [], so = [], sw = [];
  for (let k = 0; k < ns; k++) { st.push(0.9 + rng() * 0.2); so.push(rng() * 40); sw.push(lerp(o.ring[0], o.ring[1], rng())); }
  const B = newBuffers(w, h), d = B.cv.d;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, a = FA[i], wn = WN[i];
      const across = (o.along === 'U' ? y : x) * mm + 0.5 * mm; // coordenada transversal a la veta
      const k = Math.floor(across / o.strip) % ns, lc = across - Math.floor(across / o.strip) * o.strip;
      const late = ring((lc + so[k] + (a - 0.5) * 8 + (FL[i] - 0.5) * 12) / sw[k]);
      const t = st[k] * (1 + (wn - 0.5) * 0.06 + (a - 0.5) * 0.14) * (1 - smooth(0.6, 1, FB[i]) * 0.06);
      px(d, i, lerp(o.early[0], o.late[0], late) * t, lerp(o.early[1], o.late[1], late) * t, lerp(o.early[2], o.late[2], late) * t);
      B.H[i] = late * 0.06 + (a - 0.5) * 0.08 + (FB[i] - 0.5) * 0.2;
      B.R[i] = (o.rough + late * 0.04 + (FB[i] - 0.5) * 0.06 + (wn - 0.5) * 0.02) * 255;
    }
  }
  return buildSet(C, { name: o.name, mu: o.meters, mv: o.meters, ...B });
}

/** Listones de techo de 7 cm con 1,5 cm de separación oscura (corren a lo largo de U). 12 listones = 1,02 m. */
function genWoodSlats(C) {
  const w = C.S, h = C.S, mm = 1020 / h, P = 85, rng = mulberry32(9301);
  const FU = C.fs('anisoU', 0.81, 0.35), FL = C.fs('lo2', 0.23, 0.12), WN = C.fs('wn', 0.36, 0.95);
  const tt = [], to = [], tw = [];
  for (let k = 0; k < 12; k++) { tt.push(0.88 + rng() * 0.24); to.push(rng() * 30); tw.push(4 + rng() * 4); }
  const B = newBuffers(w, h), d = B.cv.d;
  for (let y = 0; y < h; y++) {
    const Y = (y + 0.5) * mm, k = Math.floor(Y / P) % 12, ly = Y - Math.floor(Y / P) * P; // listón en [0,70), hueco [70,85)
    const e = Math.min(ly, 70 - ly), cov = clamp01(e / mm + 0.5);
    for (let x = 0; x < w; x++) {
      const i = y * w + x, fu = FU[i];
      const late = ring((ly + to[k] + (fu - 0.5) * 7 + (FL[i] - 0.5) * 10) / tw[k]);
      const t = tt[k] * (1 + (WN[i] - 0.5) * 0.06 + (fu - 0.5) * 0.12);
      px(d, i, lerp(26, lerp(196, 150, late * 0.7) * t, cov), lerp(21, lerp(142, 98, late * 0.7) * t, cov), lerp(18, lerp(88, 56, late * 0.7) * t, cov));
      B.H[i] = lerp(-6, -1.5 * (1 - smooth(0, 3, e)) + late * 0.08, cov);
      B.R[i] = lerp(0.95, 0.6 + late * 0.05 + (fu - 0.5) * 0.05, cov) * 255;
    }
  }
  return buildSet(C, { name: 'woodSlats', mu: 1.02, mv: 1.02, ...B });
}

/**
 * Teja colonial roja (canal + cobija). Los canales corren a lo largo de V (el agua baja hacia +V);
 * período transversal 340 mm a lo largo de U, hiladas de 340 mm con escalón en V. Representa 1,36 m.
 */
function genTejaRoja(C) {
  const w = C.S, h = C.S, mm = 1360 / w, rng = mulberry32(9401);
  const FA = C.fs('lo', 0.39, 0.66), FB = C.fs('mid', 0.47, 0.36), FC = C.fs('mid2', 0.92, 0.85), FV = C.fs('anisoV', 0.15, 0.7), WN = C.fs('wn', 0.28, 0.07);
  const tr = new Float32Array(64), th = new Float32Array(64);
  for (let k = 0; k < 64; k++) { tr[k] = 0.84 + rng() * 0.3; th[k] = rng() - 0.5; }
  const B = newBuffers(w, h), d = B.cv.d;
  for (let y = 0; y < h; y++) {
    const V = (h - y - 0.5) * mm, crs = Math.floor(V / 340), tc = (V - crs * 340) / 340; // tc: 0 arriba → 1 en el borde inferior
    for (let x = 0; x < w; x++) {
      const i = y * w + x, U = (x + 0.5) * mm, p = U - 340 * Math.floor(U / 340);
      const dp = p > 170 ? p - 340 : p, cob = Math.abs(dp) < 92;
      const zU = cob ? 32 + 40 * Math.sqrt(1 - (dp / 92) ** 2) : 32 - 20 * Math.sqrt(Math.max(0, 1 - ((p - 170) / 88) ** 2));
      const col = cob ? 2 * (Math.round(U / 340) % 4) : 2 * (Math.floor(U / 340) % 4) + 1, id = (crs % 8) * 8 + col; // una id por teja
      const lip = smooth(0.9, 1, tc); // sombra/mugre bajo el borde de la teja de arriba
      const dirt = (cob ? 0.1 : 0.35) * smooth(0.3, 0.8, FV[i]) + smooth(0.6, 1, FA[i]) * 0.2;
      const lichen = smooth(0.78, 0.83, FC[i] * 0.6 + WN[i] * 0.4) * (cob ? 1 : 0.4);
      const t = tr[id] * (1 + (FB[i] - 0.5) * 0.14 + (WN[i] - 0.5) * 0.08) * (1 - dirt * 0.55) * (1 - lip * 0.35);
      let R = (172 + th[id] * 26) * t, G = (88 + th[id] * 12) * t, Bc = (58 - th[id] * 6) * t;
      R = lerp(R, 132, lichen * 0.55); G = lerp(G, 130, lichen * 0.55); Bc = lerp(Bc, 106, lichen * 0.55);
      px(d, i, R, G, Bc);
      B.H[i] = zU + 14 * tc + (FB[i] - 0.5) * 1.2 + (WN[i] - 0.5) * 0.3 + lichen * 0.4;
      B.R[i] = (0.8 + (WN[i] - 0.5) * 0.06 + lichen * 0.1 + dirt * 0.05) * 255;
    }
  }
  return buildSet(C, { name: 'tejaRoja', mu: 1.36, mv: 1.36, ...B });
}

/** Barro cocido de maceta: variación, eflorescencias blancas y humedad. Media resolución, 0,5 m. */
function genTerracotta(C) {
  const w = C.S >> 1, h = w, N = w * h;
  const FA = C.fs('lo', 0.55, 0.77, w), FB = C.fs('mid', 0.19, 0.64, w), FG = C.fs('hi', 0.5, 0.25, w), WN = C.fs('wn', 0.93, 0.31, w);
  const B = newBuffers(w, h), d = B.cv.d;
  for (let i = 0; i < N; i++) {
    const eff = smooth(0.62, 0.85, FA[i] * 0.7 + FB[i] * 0.3) * 0.6, damp = smooth(0.6, 0.9, FB[i]) * 0.25;
    const t = (1 + (FG[i] - 0.5) * 0.1 + (WN[i] - 0.5) * 0.08) * (1 - damp);
    px(d, i, lerp(176 * t, 206, eff), lerp(98 * t, 192, eff), lerp(66 * t, 174, eff));
    B.H[i] = (WN[i] - 0.5) * 0.08 + (FG[i] - 0.5) * 0.12 + (FB[i] - 0.5) * 0.3 + eff * 0.05;
    B.R[i] = (0.86 + eff * 0.08 - damp * 0.15 + (WN[i] - 0.5) * 0.04) * 255;
  }
  return buildSet(C, { name: 'terracotta', mu: 0.5, mv: 0.5, ...B });
}

/** Pizarra negra con restos de tiza borrada (pasadas de borrador horizontales), sin texto. 1 m. */
function genChalkboard(C) {
  const w = C.S, h = C.S, N = w * h, n4 = w >> 2;
  const T = resampleField(strokeField(n4, 97, { count: 160, r0: 1.5, r1: 4, len0: 0.04, len1: 0.12, w0: 0.03, w1: 0.08, a0: 0.03, a1: 0.09, light: 0.92, angle: 0, angleJitter: 0.5 }), n4, n4, w, h);
  const FA = C.fs('lo2', 0.08, 0.52), FB = C.fs('mid', 0.77, 0.06), WN = C.fs('wn', 0.48, 0.66);
  const cv = rgbaCanvas(w, h), d = cv.d, R = new Uint8ClampedArray(N);
  for (let i = 0; i < N; i++) {
    const chalk = clamp01((T[i] - 0.5) * 2 + smooth(0.55, 1, FA[i]) * 0.08 + (WN[i] > 0.997 ? 0.3 : 0));
    const v = 1 + (FB[i] - 0.5) * 0.08 + (WN[i] - 0.5) * 0.05;
    px(d, i, lerp(34 * v, 128, chalk), lerp(38 * v, 130, chalk), lerp(37 * v, 128, chalk));
    R[i] = (0.84 + chalk * 0.12 + (WN[i] - 0.5) * 0.03) * 255;
  }
  return buildSet(C, { name: 'chalkboard', mu: 1, mv: 1, w, h, cv, R });
}

/** Follaje: verdes con variación de tono (amarillentos / azulados) y nervaduras suaves. 512 px, 0,5 m. */
function genFoliage(C) {
  const w = C.S >> 1, h = w, N = w * h;
  const FA = C.fs('lo2', 0.62, 0.15, w), FB = C.fs('mid', 0.08, 0.5, w), FG = C.fs('hi', 0.71, 0.88, w), WN = C.fs('wn', 0.2, 0.2, w);
  const cv = rgbaCanvas(w, h), d = cv.d;
  for (let i = 0; i < N; i++) {
    const hue = FA[i] * 0.7 + FB[i] * 0.3, t = 1 + (FG[i] - 0.5) * 0.18 + (WN[i] - 0.5) * 0.08;
    const yel = smooth(0.55, 0.9, hue), blu = 1 - smooth(0.1, 0.45, hue);
    px(d, i, (74 + yel * 34 - blu * 18) * t, (108 + yel * 22 - blu * 16) * t, (44 + yel * 4 + blu * 10) * t);
  }
  return setRepeatMeters(canvasTex(C, cv, true, 'foliage:map'), 0.5, 0.5);
}

// =====================================================================
// API PÚBLICA
// =====================================================================

/**
 * Crea todos los materiales. Devuelve M: { clave: material, ..., paint(), textCanvasTexture(), dispose() }.
 * quality: 'high' (1024 px; ladrillo visto 2048) | 'low' (512 px).
 */
export function createMaterials(renderer, { quality = 'high' } = {}) {
  const C = makeCtx(renderer, quality);
  const mats = new Set();
  const M = {};
  const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b); // color en espacio lineal de trabajo

  /** Registra el material con name = clave. */
  const reg = (name, m) => {
    m.name = name;
    mats.add(m);
    M[name] = m;
    return m;
  };
  /** MeshStandardMaterial: si el set trae roughness/metalness map, son absolutos (valor 1). */
  const std = (name, set, p = {}) =>
    reg(name, new THREE.MeshStandardMaterial({
      roughness: set && set.roughnessMap ? 1 : 0.8,
      metalness: set && set.metalnessMap ? 1 : 0,
      ...(set || {}),
      ...p,
    }));

  // ---------------------------------------------------------- texturas
  const tBeige = genTileBeige(C);
  const tCalc = genCalcareo(C);
  const tPorc = genPorcellanato(C);
  const tSide = genSidewalkTiles(C);
  const tG20 = genGrid20(C);
  const tBath = genTileBrownBath(C);
  const tSub = genSubway(C);
  const tCarpet = genCarpet(C);
  const tMicro = genMicrocemento(C);
  const tPInt = genPaintInterior(C);
  const tPExt = genPaintExterior(C);
  const tPlaster = genPlasterDirty(C);
  const tConcW = genConcreteWall(C);
  const tBrick = genBrickCommon(C);
  const tBrickX = genBrickExposed(C);
  const tBlock = genBlockWall(C);
  const tConcS = genConcreteSmooth(C);
  const tRoad = genRoadConcrete(C);
  const tAsph = genAsphalt(C);
  const tCurb = genCurbYellow(C);
  const tCFloor = genConcreteFloor(C);
  const tGrass = genGrass(C);
  const tDirt = genDirt(C);
  const tRust = genSteelRusty(C);
  const tSteelG = genSteelGrey(C);
  const tShutter = genRollerShutter(C);
  const tRoof = genRoofSheetGrey(C);
  const tChapa = genChapaNegra(C);
  const tPoly = genPolycarbonate(C);
  const tChain = genChainLink(C);
  const tInox = genStainless(C);
  const tRV = genRoughVar(C);
  const tWoodR = genWoodRustic(C);
  const tWoodDark = genWoodPlain(C, { name: 'woodDark', along: 'U', meters: 1, strip: 125, ring: [1.6, 3], early: [104, 62, 40], late: [62, 34, 22], rough: 0.5, seed: 31 });
  const tWoodDoor = genWoodPlain(C, { name: 'woodDoor', along: 'V', meters: 1, strip: 100, ring: [2.5, 5], early: [158, 98, 56], late: [112, 64, 34], rough: 0.32, seed: 47 });
  const tSlats = genWoodSlats(C);
  const tTeja = genTejaRoja(C);
  const tTerra = genTerracotta(C);
  const tChalk = genChalkboard(C);
  const tFol = genFoliage(C);

  // ---------------------------------------------------------- ESTADO ACTUAL
  std('tileBeige', tBeige);
  std('calcareo', tCalc);
  std('paintWhite', { map: tPInt.map, normalMap: tPInt.normalMap }, { color: lin(0.84, 0.84, 0.82), roughness: 0.85 });
  std('paintGreyFacade', tPExt, { color: 0xa4adb5, roughness: 0.9 }); // roughnessMap relativa
  std('plasterDirty', tPlaster);
  std('brickWhitewashed', tBrick.white);
  std('concreteWall', tConcW);
  std('blockWall', tBlock);
  std('brickRed', tBrick.red);
  std('sidewalkTiles', tSide);
  std('sidewalkWhite', tG20.white);
  std('roadConcrete', tRoad);
  std('asphalt', tAsph);
  std('curbYellow', tCurb);
  std('concreteFloor', tCFloor);
  std('grass', tGrass);
  std('dirt', tDirt);
  std('polycarbonateDirty', tPoly, { transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
  std('chainLink', tChain, { color: 0xa3a8ab, metalness: 0.75, roughness: 0.42, alphaTest: 0.5, side: THREE.DoubleSide });
  std('steelRusty', tRust);
  std('steelGrey', tSteelG);
  std('rollerShutter', tShutter, { metalness: 0.35 });
  std('glass', null, { color: 0xd8ece4, transparent: true, opacity: 0.16, roughness: 0.04, metalness: 0, envMapIntensity: 1.6, depthWrite: false, side: THREE.DoubleSide });
  std('aluminumGrey', { roughnessMap: tRV }, { color: 0x8e9398, metalness: 0.85, roughness: 0.38 });
  std('woodDoor', tWoodDoor);
  std('tileBrownBath', tBath);
  std('carpet', tCarpet, { roughness: 0.97 });
  std('tileRed', tG20.red);
  std('roofSheetGrey', tRoof);
  std('tejaRoja', tTeja);

  // ---------------------------------------------------------- PROPUESTA
  std('chapaNegra', tChapa.wall, { color: 0x151517, metalness: 0.55 }); // roughness ≈ 0,38 en el mapa
  std('chapaNegraRoof', tChapa.roof, { color: 0x151517, metalness: 0.55 });
  std('microcemento', tMicro);
  std('porcellanatoExt', { map: tPorc.map, normalMap: tPorc.normalMap, roughnessMap: tPorc.roughExt }, { color: 0x5d5f62 });
  std('porcellanatoKitchen', { map: tPorc.map, normalMap: tPorc.normalMap, roughnessMap: tPorc.roughKit }, { color: 0xcfcfcc });
  std('brickExposed', tBrickX);
  std('woodRustic', tWoodR);
  std('woodDark', tWoodDark);
  std('woodSlats', tSlats);
  std('steelBlack', { roughnessMap: tRV }, { color: 0x1b1c1e, metalness: 0.6, roughness: 0.5 });
  std('stainless', tInox, { metalness: 1 });
  std('subwayTile', tSub);
  std('blackPaint', { normalMap: tPInt.normalMap }, { color: 0x1a1a1b, roughness: 0.92 });
  std('paintWarmWhite', { map: tPInt.map, normalMap: tPInt.normalMap }, { color: lin(0.82, 0.77, 0.68), roughness: 0.85 });
  std('foliage', { map: tFol }, { roughness: 0.7, side: THREE.DoubleSide });
  std('foliageDark', { map: tFol }, { color: lin(0.42, 0.52, 0.44), roughness: 0.72, side: THREE.DoubleSide });
  std('terracotta', tTerra);
  std('chalkboard', tChalk);
  std('concreteSmooth', tConcS);
  std('rubberBlack', { roughnessMap: tRV }, { color: 0x161617, roughness: 0.9 });
  std('plasticWhite', { roughnessMap: tRV }, { color: 0xdedcd6, roughness: 0.42 });
  std('plasticBlack', { roughnessMap: tRV }, { color: 0x151516, roughness: 0.45 });
  std('chrome', null, { color: 0xd4d6d9, metalness: 1, roughness: 0.12 });
  const car = (name, color, metalness, roughness) =>
    reg(name, new THREE.MeshPhysicalMaterial({ color, metalness, roughness, clearcoat: 1, clearcoatRoughness: 0.04 }));
  car('carPaintWhite', 0xe6e7e4, 0.05, 0.4);
  car('carPaintGrey', 0x6b7076, 0.6, 0.38);
  car('carPaintRed', 0x8c0d12, 0.15, 0.35);
  std('darkGlass', null, { color: 0x0a0c0e, transparent: true, opacity: 0.85, roughness: 0.05, metalness: 0, envMapIntensity: 1.4 });

  // ---------------------------------------------------------- EMISIVOS (bloom: umbral ~0,85)
  const emi = (name, hex, intensity) => std(name, null, { color: 0x000000, emissive: hex, emissiveIntensity: intensity, roughness: 0.5 });
  emi('ledWarm', 0xffd2a1, 5);
  emi('ledCool', 0xeef4ff, 5);
  emi('bulbWarm', 0xffae5c, 14);
  emi('neonCyan', 0x29e7ff, 9);
  emi('neonPink', 0xff3d9a, 9);
  emi('neonAmber', 0xffb020, 9);
  emi('fridgeLight', 0xf2f8ff, 3);
  emi('screenBlue', 0x4aa3ff, 3);
  emi('tailLight', 0xff2a2a, 4);
  emi('headLight', 0xfff3d6, 6);

  // ---------------------------------------------------------- HELPERS
  const paintCache = new Map();
  /** Pintura exterior del color pedido (color * mapa de suciedad compartido), cacheada por color. */
  M.paint = (hexColor, { weathered = true, roughness = 0.85 } = {}) => {
    const col = new THREE.Color(hexColor);
    const key = `${col.getHexString()}|${weathered ? 1 : 0}|${roughness}`;
    let m = paintCache.get(key);
    if (!m) {
      const set = weathered ? tPExt : { map: tPInt.map, normalMap: tPInt.normalMap, roughnessMap: tRV };
      m = new THREE.MeshStandardMaterial({ ...set, color: col, roughness, metalness: 0 });
      m.name = `paint#${col.getHexString()}${weathered ? '' : ':clean'}`;
      mats.add(m);
      paintCache.set(key, m);
    }
    return m;
  };

  /** CanvasTexture sRGB para carteles: llama drawFn(ctx, w, h). Sin repetición (ClampToEdge). */
  M.textCanvasTexture = (drawFn, w = 1024, h = 512) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    drawFn(canvas.getContext('2d'), w, h);
    const t = prepTex(C, new THREE.CanvasTexture(canvas), true, 'textCanvas');
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  };

  /** Libera materiales y texturas (incluidos los creados después con paint / textCanvasTexture). */
  M.dispose = () => {
    for (const m of mats) m.dispose();
    for (const t of C.textures) t.dispose();
    mats.clear();
    C.textures.clear();
    paintCache.clear();
  };

  C._f.clear(); // el ruido cacheado ya no hace falta: liberar memoria
  return M;
}
