import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildProceduralFallback, computeRegionBorders, loadAnatomy } from './anatomyLoader';

describe('anatomyLoader (v2)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds a valid procedural fallback with v2 fields', () => {
    const fb = buildProceduralFallback();
    expect(fb.sourceKind).toBe('procedural-fallback');
    expect(fb.cortex.coordinateFrame).toBe('SurfaceRAS');
    expect(fb.cortex.inflatedPositions?.length).toBe(fb.cortex.positions.length);
    expect(fb.cortex.aparcLabels?.length).toBe(fb.cortex.vertexCount);
    expect(fb.cortex.regionBorder?.length).toBe(fb.cortex.vertexCount);
    expect(fb.headShell.neckFadeRange).toHaveLength(2);
    expect(fb.cerebellum).toBeNull();
    expect(fb.brainstem).toBeNull();
    expect(fb.atlas).toHaveLength(0);
  });

  it('computes region border vertices cleanly across mixed-label triangles', () => {
    const indices = new Uint32Array([0, 1, 2, 1, 2, 3]);
    const labels = new Uint8Array([1, 1, 1, 2]);
    const borders = computeRegionBorders(indices, labels, 4);
    expect(borders[0]).toBe(0);
    expect(borders[1]).toBe(1);
    expect(borders[2]).toBe(1);
    expect(borders[3]).toBe(1);
  });

  it('falls back gracefully when manifest fetch returns HTTP 404', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));

    const loaded = await loadAnatomy('/missing/anatomy');
    expect(loaded.sourceKind).toBe('procedural-fallback');
    expect(warnSpy).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('loads and validates v2 fsaverage5 binary bundle including atlas and hindbrain', async () => {
    const vCount = 4;
    const tCount = 2;
    const hvCount = 3;
    const htCount = 1;
    const cbv = 3;
    const cbt = 1;
    const bsv = 3;
    const bst = 1;

    const manifest = {
      version: 2,
      dataset: 'fsaverage5',
      source: 'test',
      coordinateFrame: 'SurfaceRAS',
      units: 'mm',
      mmToScene: 0.01,
      centerOffsetMm: [0.5, -17.8, 15.5],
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
          aparcLabels: 'aparc_labels.bin',
        },
      },
      atlas: {
        name: 'Desikan-Killiany (aparc)',
        count: 68,
        file: 'atlas.json',
      },
      headShell: {
        type: 'mannequin_cc0',
        license: 'CC0-1.0',
        surface: 'Sculpted mannequin head',
        vertexCount: hvCount,
        triangleCount: htCount,
        neckFadeRange: [-135, -93],
        files: {
          positions: 'head_positions.bin',
          normals: 'head_normals.bin',
          indices: 'head_indices.bin',
        },
      },
      hindbrain: {
        cerebellum: {
          vertexCount: cbv,
          triangleCount: cbt,
          files: {
            positions: 'cerebellum_positions.bin',
            normals: 'cerebellum_normals.bin',
            indices: 'cerebellum_indices.bin',
          },
        },
        brainstem: {
          vertexCount: bsv,
          triangleCount: bst,
          files: {
            positions: 'brainstem_positions.bin',
            normals: 'brainstem_normals.bin',
            indices: 'brainstem_indices.bin',
          },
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
      'indices.bin': new Uint32Array([0, 1, 2, 1, 2, 3]).buffer,
      'curv.bin': new Float32Array(vCount).buffer,
      'sulc.bin': new Float32Array(vCount).buffer,
      'aparc_labels.bin': new Uint8Array([1, 1, 2, 2]).buffer,
      'head_positions.bin': new Float32Array(hvCount * 3).buffer,
      'head_normals.bin': new Float32Array(hvCount * 3).buffer,
      'head_indices.bin': new Uint32Array(htCount * 3).buffer,
      'cerebellum_positions.bin': new Float32Array(cbv * 3).buffer,
      'cerebellum_normals.bin': new Float32Array(cbv * 3).buffer,
      'cerebellum_indices.bin': new Uint32Array(cbt * 3).buffer,
      'brainstem_positions.bin': new Float32Array(bsv * 3).buffer,
      'brainstem_normals.bin': new Float32Array(bsv * 3).buffer,
      'brainstem_indices.bin': new Uint32Array(bst * 3).buffer,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith('manifest.json')) return { ok: true, json: async () => manifest };
        if (url.endsWith('electrodes.json')) {
          return {
            ok: true,
            json: async () => [
              {
                label: 'Cz',
                position: [0, 0, 86],
                fsaveragePosition: [0, 0, 80],
                normal: [0, 0, 1],
                active: true,
                region: 'central',
              },
            ],
          };
        }
        if (url.endsWith('atlas.json')) {
          return {
            ok: true,
            json: async () => [
              { id: 0, code: 'medial-wall', name: 'Medial Wall', hemisphere: 'medial', lobe: 'Medial', color: '#1E2430', centroid: [0, 0, 0] },
              { id: 1, code: 'lh-precentral', name: 'Left Precentral Gyrus', hemisphere: 'lh', lobe: 'Frontal', color: '#5B7894', centroid: [-38, -12, 48] },
            ],
          };
        }
        const key = url.split('/').pop() ?? '';
        const buf = buffers[key];
        return { ok: Boolean(buf), status: buf ? 200 : 404, arrayBuffer: async () => buf };
      })
    );

    const loaded = await loadAnatomy('/assets/anatomy');
    expect(loaded.sourceKind).toBe('fsaverage5');
    expect(loaded.cortex.aparcLabels).toEqual(new Uint8Array([1, 1, 2, 2]));
    expect(loaded.cortex.regionBorder?.[1]).toBe(1);
    expect(loaded.headShell.neckFadeRange).toEqual([-135, -93]);
    expect(loaded.manifest?.headShell.type).toBe('mannequin_cc0');
    expect(loaded.electrodes[0].fsaveragePosition).toEqual([0, 0, 80]);
    expect(loaded.cerebellum?.triangleCount).toBe(1);
    expect(loaded.brainstem?.triangleCount).toBe(1);
    expect(loaded.atlasById.get(1)?.name).toBe('Left Precentral Gyrus');
    vi.unstubAllGlobals();
  });
});
