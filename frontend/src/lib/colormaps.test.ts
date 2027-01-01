import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildColormapTexture,
  buildCssGradient,
  getColormapTable,
  OKABE_ITO_PALETTE,
  relativeLuminance,
  sampleColormap,
  type ColormapName,
} from './colormaps';

const ALL_COLORMAPS: ColormapName[] = ['cividis', 'inferno', 'crameri_vik'];

describe('scientific colormaps', () => {
  it('returns bounded RGB triplets in [0, 1] and clamps out-of-range inputs', () => {
    for (const name of ALL_COLORMAPS) {
      const low = sampleColormap(name, -2.5);
      const zero = sampleColormap(name, 0);
      const high = sampleColormap(name, 3.0);
      const one = sampleColormap(name, 1);
      const nanVal = sampleColormap(name, Number.NaN);

      expect(low).toEqual(zero);
      expect(high).toEqual(one);
      expect(nanVal).toEqual(zero);

      for (const t of [0, 0.125, 0.25, 0.5, 0.75, 0.875, 1]) {
        const [r, g, b] = sampleColormap(name, t);
        expect(r).toBeGreaterThanOrEqual(0);
        expect(r).toBeLessThanOrEqual(1);
        expect(g).toBeGreaterThanOrEqual(0);
        expect(g).toBeLessThanOrEqual(1);
        expect(b).toBeGreaterThanOrEqual(0);
        expect(b).toBeLessThanOrEqual(1);
      }
    }
  });

  it('enforces strictly monotonic luminance for sequential cividis and inferno', () => {
    const samples = 64;
    for (const name of ['cividis', 'inferno'] as ColormapName[]) {
      let prevLum = -1;
      for (let i = 0; i <= samples; i += 1) {
        const lum = relativeLuminance(sampleColormap(name, i / samples));
        expect(lum).toBeGreaterThan(prevLum);
        prevLum = lum;
      }
    }
  });

  it('keeps crameri_vik neutral and approximately symmetric at t = 0.5', () => {
    const mid = sampleColormap('crameri_vik', 0.5);
    // Midpoint should be bright achromatic neutral (low channel spread, high luminance)
    const spread = Math.max(...mid) - Math.min(...mid);
    expect(spread).toBeLessThan(0.03);
    expect(relativeLuminance(mid)).toBeGreaterThan(0.75);

    // Diverging arms should decrease monotonically in luminance away from midpoint
    const midLum = relativeLuminance(mid);
    const lowLum = relativeLuminance(sampleColormap('crameri_vik', 0.0));
    const highLum = relativeLuminance(sampleColormap('crameri_vik', 1.0));
    expect(lowLum).toBeLessThan(midLum * 0.15);
    expect(highLum).toBeLessThan(midLum * 0.15);
    expect(Math.abs(lowLum - highLum)).toBeLessThan(0.03);
  });

  it('builds 256x1 RGBA LUT tables and Three.js DataTextures cleanly', () => {
    for (const name of ALL_COLORMAPS) {
      const table = getColormapTable(name);
      expect(table.length).toBe(256 * 4);

      const texture = buildColormapTexture(name);
      expect(texture).toBeInstanceOf(THREE.DataTexture);
      expect(texture.image.width).toBe(256);
      expect(texture.image.height).toBe(1);
      expect(texture.format).toBe(THREE.RGBAFormat);
      expect(texture.minFilter).toBe(THREE.LinearFilter);
      expect(texture.wrapS).toBe(THREE.ClampToEdgeWrapping);
      texture.dispose();
    }
  });

  it('builds valid CSS linear-gradient strings and exposes 8 Okabe-Ito colors', () => {
    const grad = buildCssGradient('cividis', 10);
    expect(grad.startsWith('linear-gradient(90deg, ')).toBe(true);
    expect(grad.includes('rgb(')).toBe(true);
    expect(OKABE_ITO_PALETTE).toHaveLength(8);
    for (const hex of OKABE_ITO_PALETTE) {
      expect(hex).toMatch(/^#[0-9A-F]{6}$/);
    }
  });
});
