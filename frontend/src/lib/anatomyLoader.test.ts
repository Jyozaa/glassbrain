import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildProceduralFallback, loadAnatomy } from './anatomyLoader';

describe('anatomyLoader', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds a valid procedural fallback with inflated attributes when fetch fails', () => {
    const fb = buildProceduralFallback();
    expect(fb.sourceKind).toBe('procedural-fallback');
    expect(fb.cortex.coordinateFrame).toBe('SurfaceRAS');
    expect(fb.cortex.inflatedPositions?.length).toBe(fb.cortex.positions.length);
    expect(fb.cortex.inflatedNormals?.length).toBe(fb.cortex.normals.length);
    expect(fb.cortex.curvature?.length).toBe(fb.cortex.vertexCount);
    expect(fb.headShell.vertexCount).toBeGreaterThan(0);
    expect(fb.electrodes.length).toBeGreaterThan(0);
  });

  it('falls back gracefully when manifest fetch returns HTTP 404', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 404 })
    );

    const loaded = await loadAnatomy('/missing/anatomy');
    expect(loaded.sourceKind).toBe('procedural-fallback');
    expect(warnSpy).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('loads and validates binary fsaverage5 arrays against manifest counts', async () => {
    const vCount = 4;
    const tCount = 2;
    const hvCount = 3;
    const htCount = 1;

    const manifest = {
      version: 1,
      dataset: 'fsaverage5',
      source: 'test',
      coordinateFrame: 'SurfaceRAS',
      units: 'mm',
      mmToScene: 0.01,
      centerOffsetMm: [0, -18, 12],
      inflatedScale: 0.78,
      inflatedMedialGapMm: 12,
      cortex: {
        lhVertexCount: 2,
        rhVertexCount: 2,
        vertexCount: vCount,
        triangleCount: tCount,
        files: {
          pialPositions: 'pial_positions.bin',
          inflatedPositions: 'inflated_positions.bin',
          pialNormals: 'pial_normals.bin',
          inflatedNormals: 'inflated_normals.bin',
          indices: 'indices.bin',
          curv: 'curv.bin',
          sulc: 'sulc.bin',
        },
      },
      headShell: {
        surface: 'outer_skin',
        vertexCount: hvCount,
        triangleCount: htCount,
        files: {
          positions: 'head_positions.bin',
          normals: 'head_normals.bin',
          indices: 'head_indices.bin',
        },
      },
      electrodes: {
        montage: 'colin27_1020',
        count: 1,
        file: 'electrodes.json',
      },
      fileSizesBytes: {},
      totalBytesRaw: 0,
      totalBytesGzip: 0,
    };

    const buffers: Record<string, ArrayBuffer> = {
      'pial_positions.bin': new Float32Array(vCount * 3).buffer,
      'inflated_positions.bin': new Float32Array(vCount * 3).buffer,
      'pial_normals.bin': new Float32Array(vCount * 3).buffer,
      'inflated_normals.bin': new Float32Array(vCount * 3).buffer,
      'indices.bin': new Uint32Array(tCount * 3).buffer,
      'curv.bin': new Float32Array(vCount).buffer,
      'sulc.bin': new Float32Array(vCount).buffer,
      'head_positions.bin': new Float32Array(hvCount * 3).buffer,
      'head_normals.bin': new Float32Array(hvCount * 3).buffer,
      'head_indices.bin': new Uint32Array(htCount * 3).buffer,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith('manifest.json')) {
          return { ok: true, json: async () => manifest };
        }
        if (url.endsWith('electrodes.json')) {
          return {
            ok: true,
            json: async () => [{ label: 'Cz', position: [0, 0, 80], normal: [0, 0, 1], active: true, region: 'central' }],
          };
        }
        const key = url.split('/').pop() ?? '';
        const buf = buffers[key];
        return { ok: Boolean(buf), status: buf ? 200 : 404, arrayBuffer: async () => buf };
      })
    );

    const loaded = await loadAnatomy('/assets/anatomy');
    expect(loaded.sourceKind).toBe('fsaverage5');
    expect(loaded.cortex.vertexCount).toBe(vCount);
    expect(loaded.cortex.triangleCount).toBe(tCount);
    expect(loaded.cortex.centerOffsetMm).toEqual([0, -18, 12]);
    expect(loaded.headShell.vertexCount).toBe(hvCount);
    expect(loaded.electrodes).toHaveLength(1);
    expect(loaded.electrodes[0].label).toBe('Cz');
    vi.unstubAllGlobals();
  });
});
