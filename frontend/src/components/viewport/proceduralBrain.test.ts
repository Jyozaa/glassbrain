import { describe, expect, it } from 'vitest';
import {
  generateProceduralBrainMesh,
  STANDARD_10_20_ELECTRODES,
} from './proceduralBrain';

describe('proceduralBrain CorticalMeshData contract', () => {
  it('conforms strictly to SurfaceRAS CorticalMeshData contract', () => {
    const mesh = generateProceduralBrainMesh(2);
    expect(mesh.coordinateFrame).toBe('SurfaceRAS');
    expect(mesh.hemisphere).toBe('combined');
    expect(mesh.vertexCount).toBeGreaterThan(0);
    expect(mesh.triangleCount).toBeGreaterThan(0);

    expect(mesh.positions.length).toBe(mesh.vertexCount * 3);
    expect(mesh.normals.length).toBe(mesh.vertexCount * 3);
    expect(mesh.sulcalDepth.length).toBe(mesh.vertexCount);
    expect(mesh.activations.length).toBe(mesh.vertexCount);
    expect(mesh.indices.length).toBe(mesh.triangleCount * 3);

    for (let i = 0; i < mesh.positions.length; i += 1) {
      expect(Number.isFinite(mesh.positions[i])).toBe(true);
    }

    for (let i = 0; i < mesh.vertexCount; i += 1) {
      const nx = mesh.normals[i * 3];
      const ny = mesh.normals[i * 3 + 1];
      const nz = mesh.normals[i * 3 + 2];
      const normLen = Math.hypot(nx, ny, nz);
      expect(normLen).toBeCloseTo(1, 3);
      expect(mesh.sulcalDepth[i]).toBeGreaterThanOrEqual(-1);
      expect(mesh.sulcalDepth[i]).toBeLessThanOrEqual(1);
    }

    for (let i = 0; i < mesh.indices.length; i += 1) {
      expect(mesh.indices[i]).toBeLessThan(mesh.vertexCount);
    }
  });

  it('is strictly deterministic across repeated calls', () => {
    const a = generateProceduralBrainMesh(2);
    const b = generateProceduralBrainMesh(2);
    expect(a.vertexCount).toBe(b.vertexCount);
    expect(a.positions).toEqual(b.positions);
    expect(a.normals).toEqual(b.normals);
  });

  it('provides 19 standard 10-20 scalp electrode nodes', () => {
    expect(STANDARD_10_20_ELECTRODES).toHaveLength(19);
    const labels = new Set(STANDARD_10_20_ELECTRODES.map((e) => e.label));
    expect(labels.has('Fp1')).toBe(true);
    expect(labels.has('Cz')).toBe(true);
    expect(labels.has('O1')).toBe(true);
    expect(labels.has('O2')).toBe(true);
  });
});
