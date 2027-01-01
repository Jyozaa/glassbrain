import * as THREE from 'three';

export type ColormapName = 'cividis' | 'inferno' | 'crameri_vik';

export interface ColormapMeta {
  id: ColormapName;
  label: string;
  kind: 'sequential' | 'diverging';
  description: string;
}

export const COLORMAP_META: Record<ColormapName, ColormapMeta> = {
  cividis: {
    id: 'cividis',
    label: 'Cividis',
    kind: 'sequential',
    description: 'CVD-safe perceptually uniform luminance ramp (Nuñez et al., 2018)',
  },
  inferno: {
    id: 'inferno',
    label: 'Inferno',
    kind: 'sequential',
    description: 'High-contrast perceptually uniform luminance ramp (van der Walt & Smith, 2015)',
  },
  crameri_vik: {
    id: 'crameri_vik',
    label: 'Vik',
    kind: 'diverging',
    description: 'Zero-centered symmetric diverging map (Crameri, 2018)',
  },
};

export const COLORMAP_ORDER: ColormapName[] = ['cividis', 'inferno', 'crameri_vik'];

/**
 * Exact Okabe-Ito 8-color qualitative palette (CVD-safe) reserved for EEG channel
 * and ROI time-series traces.
 */
export const OKABE_ITO_PALETTE = [
  '#E69F00', // Orange
  '#56B4E9', // Sky Blue
  '#009E73', // Bluish Green
  '#F0E442', // Yellow
  '#0072B2', // Blue
  '#D55E00', // Vermilion
  '#CC79A7', // Reddish Purple
  '#000000', // Black
] as const;

type RGB = [number, number, number];

/**
 * Control points in normalized sRGB [0, 1], sampled evenly over t in [0, 1].
 * Luminance monotonicity is enforced and verified by colormaps.test.ts.
 */
const COLORMAP_STOPS: Record<ColormapName, RGB[]> = {
  // Published Nuñez et al. (2018) cividis anchors (11 evenly spaced stops)
  cividis: [
    [0.0, 0.1255, 0.298],
    [0.0824, 0.2039, 0.4235],
    [0.2196, 0.2824, 0.4235],
    [0.3412, 0.3608, 0.4275],
    [0.4431, 0.4431, 0.4431],
    [0.5412, 0.5255, 0.4745],
    [0.6471, 0.6118, 0.4549],
    [0.7529, 0.698, 0.4196],
    [0.8588, 0.7882, 0.3608],
    [0.9529, 0.8784, 0.2941],
    [1.0, 0.9137, 0.2706],
  ],
  // Published matplotlib inferno anchors (11 evenly spaced stops)
  inferno: [
    [0.0015, 0.0005, 0.0139],
    [0.0874, 0.0446, 0.2248],
    [0.2582, 0.0386, 0.4065],
    [0.4163, 0.0902, 0.4329],
    [0.5783, 0.148, 0.4044],
    [0.7357, 0.2159, 0.3302],
    [0.865, 0.3168, 0.2261],
    [0.9545, 0.4687, 0.0999],
    [0.9876, 0.645, 0.0399],
    [0.9644, 0.8439, 0.2734],
    [0.9884, 0.9984, 0.6449],
  ],
  // Fabio Crameri's vik diverging scientific colour map (symmetric around 0.5 neutral)
  crameri_vik: [
    [0.0, 0.0706, 0.3765],
    [0.0118, 0.2118, 0.4902],
    [0.1059, 0.3922, 0.6078],
    [0.349, 0.5843, 0.7255],
    [0.6471, 0.7686, 0.8431],
    [0.9255, 0.9255, 0.9216], // neutral midpoint (t = 0.5)
    [0.8745, 0.7216, 0.5686],
    [0.7882, 0.5255, 0.3451],
    [0.6549, 0.3216, 0.1569],
    [0.4902, 0.149, 0.0627],
    [0.349, 0.0, 0.0275],
  ],
};

const LUT_SIZE = 256;
const lutCache = new Map<ColormapName, Uint8Array>();

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function interpolateStops(stops: RGB[], t: number): RGB {
  const clamped = clamp01(t);
  const scaled = clamped * (stops.length - 1);
  const idx0 = Math.floor(scaled);
  const idx1 = Math.min(stops.length - 1, idx0 + 1);
  const f = scaled - idx0;

  const c0 = stops[idx0];
  const c1 = stops[idx1];
  return [
    c0[0] + (c1[0] - c0[0]) * f,
    c0[1] + (c1[1] - c0[1]) * f,
    c0[2] + (c1[2] - c0[2]) * f,
  ];
}

/**
 * Generates (and caches) a 256 x 4 RGBA Uint8Array lookup table for a colormap.
 */
export function getColormapTable(name: ColormapName): Uint8Array {
  const cached = lutCache.get(name);
  if (cached) return cached;

  const stops = COLORMAP_STOPS[name];
  const table = new Uint8Array(LUT_SIZE * 4);
  for (let i = 0; i < LUT_SIZE; i += 1) {
    const t = i / (LUT_SIZE - 1);
    const [r, g, b] = interpolateStops(stops, t);
    const offset = i * 4;
    table[offset] = Math.round(clamp01(r) * 255);
    table[offset + 1] = Math.round(clamp01(g) * 255);
    table[offset + 2] = Math.round(clamp01(b) * 255);
    table[offset + 3] = 255;
  }

  lutCache.set(name, table);
  return table;
}

/**
 * Samples a colormap at normalized position t in [0, 1], returning [r, g, b] in [0, 1].
 * Out-of-range inputs are clamped; NaN/non-finite inputs return the t=0 entry.
 */
export function sampleColormap(name: ColormapName, t: number): RGB {
  const table = getColormapTable(name);
  const pos = clamp01(t) * (LUT_SIZE - 1);
  const idx0 = Math.floor(pos);
  const idx1 = Math.min(LUT_SIZE - 1, idx0 + 1);
  const f = pos - idx0;

  const o0 = idx0 * 4;
  const o1 = idx1 * 4;
  const r = (table[o0] + (table[o1] - table[o0]) * f) / 255;
  const g = (table[o0 + 1] + (table[o1 + 1] - table[o0 + 1]) * f) / 255;
  const b = (table[o0 + 2] + (table[o1 + 2] - table[o0 + 2]) * f) / 255;
  return [r, g, b];
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Computes WCAG/Rec.709 relative luminance from an sRGB [0, 1] triplet.
 */
export function relativeLuminance(rgb: RGB): number {
  return 0.2126 * srgbToLinear(rgb[0]) + 0.7152 * srgbToLinear(rgb[1]) + 0.0722 * srgbToLinear(rgb[2]);
}

/**
 * Builds a 256x1 RGBA Three.js DataTexture for direct GPU fragment shader sampling.
 * Uses NoColorSpace because shaders manually apply display encoding after shading.
 */
export function buildColormapTexture(name: ColormapName): THREE.DataTexture {
  const data = new Uint8Array(getColormapTable(name));
  const texture = new THREE.DataTexture(data, LUT_SIZE, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Builds a smooth CSS linear-gradient string for the minimal UI colorbar legend.
 */
export function buildCssGradient(name: ColormapName, steps = 16): string {
  const count = Math.max(2, steps);
  const stops: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const [r, g, b] = sampleColormap(name, t);
    const pct = (t * 100).toFixed(1);
    stops.push(`rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}) ${pct}%`);
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}
