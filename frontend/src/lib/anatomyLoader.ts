import {
  generateGlassShellGeometry,
  generateProceduralBrainMesh,
  STANDARD_10_20_ELECTRODES,
} from '@/components/viewport/proceduralBrain';
import type {
  AnatomyManifest,
  CorticalMeshData,
  ElectrodeNode,
  HeadShellData,
} from '@/types/brain';

export interface LoadedAnatomy {
  sourceKind: 'fsaverage5' | 'procedural-fallback';
  manifest: AnatomyManifest | null;
  cortex: CorticalMeshData;
  headShell: HeadShellData;
  electrodes: ElectrodeNode[];
}

async function fetchBuffer(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  }
  return res.arrayBuffer();
}

function assertByteLength(buffer: ArrayBuffer, expectedBytes: number, name: string): void {
  if (buffer.byteLength !== expectedBytes) {
    throw new Error(
      `Invalid byte length for ${name}: expected ${expectedBytes} bytes, got ${buffer.byteLength}`
    );
  }
}

export function buildProceduralFallback(): LoadedAnatomy {
  const cortex = generateProceduralBrainMesh(4);
  const headGeo = generateGlassShellGeometry(4);
  const headPos = new Float32Array((headGeo.attributes.position.array as Float32Array));
  const headNrm = new Float32Array((headGeo.attributes.normal.array as Float32Array));
  const headIdx = headGeo.index
    ? new Uint32Array(headGeo.index.array)
    : Uint32Array.from({ length: headPos.length / 3 }, (_, i) => i);
  headGeo.dispose();

  return {
    sourceKind: 'procedural-fallback',
    manifest: null,
    cortex: {
      ...cortex,
      inflatedPositions: new Float32Array(cortex.positions),
      inflatedNormals: new Float32Array(cortex.normals),
      curvature: new Float32Array(cortex.sulcalDepth),
      centerOffsetMm: [0, 0, 0],
    },
    headShell: {
      positions: headPos,
      normals: headNrm,
      indices: headIdx,
      vertexCount: headPos.length / 3,
      triangleCount: headIdx.length / 3,
    },
    electrodes: STANDARD_10_20_ELECTRODES,
  };
}

/**
 * Loads baked binary FreeSurfer `fsaverage5` anatomy assets from `public/assets/anatomy/`.
 * Validates byte lengths against `manifest.json` and falls back cleanly to the procedural
 * mesh only if network loading or integrity checks fail.
 */
export async function loadAnatomy(basePath = '/assets/anatomy'): Promise<LoadedAnatomy> {
  try {
    const manifestRes = await fetch(`${basePath}/manifest.json`);
    if (!manifestRes.ok) {
      throw new Error(`Failed to fetch manifest.json: HTTP ${manifestRes.status}`);
    }
    const manifest = (await manifestRes.json()) as AnatomyManifest;

    const cf = manifest.cortex.files;
    const hf = manifest.headShell.files;

    const [
      pialPosBuf,
      inflatedPosBuf,
      pialNrmBuf,
      inflatedNrmBuf,
      indicesBuf,
      curvBuf,
      sulcBuf,
      headPosBuf,
      headNrmBuf,
      headIdxBuf,
      electrodesRes,
    ] = await Promise.all([
      fetchBuffer(`${basePath}/${cf.pialPositions}`),
      fetchBuffer(`${basePath}/${cf.inflatedPositions}`),
      fetchBuffer(`${basePath}/${cf.pialNormals}`),
      fetchBuffer(`${basePath}/${cf.inflatedNormals}`),
      fetchBuffer(`${basePath}/${cf.indices}`),
      fetchBuffer(`${basePath}/${cf.curv}`),
      fetchBuffer(`${basePath}/${cf.sulc}`),
      fetchBuffer(`${basePath}/${hf.positions}`),
      fetchBuffer(`${basePath}/${hf.normals}`),
      fetchBuffer(`${basePath}/${hf.indices}`),
      fetch(`${basePath}/${manifest.electrodes.file}`),
    ]);

    if (!electrodesRes.ok) {
      throw new Error(`Failed to fetch ${manifest.electrodes.file}: HTTP ${electrodesRes.status}`);
    }
    const electrodes = (await electrodesRes.json()) as ElectrodeNode[];

    const vCount = manifest.cortex.vertexCount;
    const tCount = manifest.cortex.triangleCount;
    assertByteLength(pialPosBuf, vCount * 3 * 4, cf.pialPositions);
    assertByteLength(inflatedPosBuf, vCount * 3 * 4, cf.inflatedPositions);
    assertByteLength(pialNrmBuf, vCount * 3 * 4, cf.pialNormals);
    assertByteLength(inflatedNrmBuf, vCount * 3 * 4, cf.inflatedNormals);
    assertByteLength(indicesBuf, tCount * 3 * 4, cf.indices);
    assertByteLength(curvBuf, vCount * 4, cf.curv);
    assertByteLength(sulcBuf, vCount * 4, cf.sulc);

    const hvCount = manifest.headShell.vertexCount;
    const htCount = manifest.headShell.triangleCount;
    assertByteLength(headPosBuf, hvCount * 3 * 4, hf.positions);
    assertByteLength(headNrmBuf, hvCount * 3 * 4, hf.normals);
    assertByteLength(headIdxBuf, htCount * 3 * 4, hf.indices);

    return {
      sourceKind: 'fsaverage5',
      manifest,
      cortex: {
        positions: new Float32Array(pialPosBuf),
        inflatedPositions: new Float32Array(inflatedPosBuf),
        normals: new Float32Array(pialNrmBuf),
        inflatedNormals: new Float32Array(inflatedNrmBuf),
        indices: new Uint32Array(indicesBuf),
        curvature: new Float32Array(curvBuf),
        sulcalDepth: new Float32Array(sulcBuf),
        activations: new Float32Array(vCount),
        centerOffsetMm: manifest.centerOffsetMm,
        hemisphere: 'combined',
        coordinateFrame: manifest.coordinateFrame,
        vertexCount: vCount,
        triangleCount: tCount,
        sourceTag: manifest.dataset,
      },
      headShell: {
        positions: new Float32Array(headPosBuf),
        normals: new Float32Array(headNrmBuf),
        indices: new Uint32Array(headIdxBuf),
        vertexCount: hvCount,
        triangleCount: htCount,
      },
      electrodes,
    };
  } catch (err) {
    console.warn('[GlassBrain] Could not load fsaverage5 anatomy assets; using fallback.', err);
    return buildProceduralFallback();
  }
}
