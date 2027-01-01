import {
  generateGlassShellGeometry,
  generateProceduralBrainMesh,
  STANDARD_10_20_ELECTRODES,
} from '@/components/viewport/proceduralBrain';
import type {
  AnatomyManifest,
  AtlasRegion,
  CorticalMeshData,
  ElectrodeNode,
  HeadShellData,
  SubMeshData,
} from '@/types/brain';

export interface LoadedAnatomy {
  sourceKind: 'fsaverage5' | 'procedural-fallback';
  manifest: AnatomyManifest | null;
  cortex: CorticalMeshData;
  headShell: HeadShellData;
  cerebellum: SubMeshData | null;
  brainstem: SubMeshData | null;
  atlas: AtlasRegion[];
  atlasById: Map<number, AtlasRegion>;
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

/**
 * Computes a clean per-vertex region-boundary flag (1.0 on vertices belonging to
 * any triangle spanning two distinct Desikan-Killiany labels, 0.0 otherwise).
 */
export function computeRegionBorders(
  indices: Uint32Array,
  labels: Uint8Array,
  vertexCount: number
): Float32Array {
  const border = new Float32Array(vertexCount);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    const la = labels[a];
    const lb = labels[b];
    const lc = labels[c];
    if (la !== lb || lb !== lc || la !== lc) {
      border[a] = 1.0;
      border[b] = 1.0;
      border[c] = 1.0;
    }
  }
  return border;
}

export function buildProceduralFallback(): LoadedAnatomy {
  const cortex = generateProceduralBrainMesh(4);
  const headGeo = generateGlassShellGeometry(4);
  const headPos = new Float32Array(headGeo.attributes.position.array as Float32Array);
  const headNrm = new Float32Array(headGeo.attributes.normal.array as Float32Array);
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
      aparcLabels: new Uint8Array(cortex.vertexCount),
      regionBorder: new Float32Array(cortex.vertexCount),
      centerOffsetMm: [0, 0, 0],
    },
    headShell: {
      positions: headPos,
      normals: headNrm,
      indices: headIdx,
      vertexCount: headPos.length / 3,
      triangleCount: headIdx.length / 3,
      neckFadeRange: [-140, -100],
    },
    cerebellum: null,
    brainstem: null,
    atlas: [],
    atlasById: new Map(),
    electrodes: STANDARD_10_20_ELECTRODES,
  };
}

/**
 * Loads baked binary FreeSurfer `fsaverage5` v2 anatomy assets from `public/assets/anatomy/`:
 * cortical pial/inflated surfaces, curvature/sulcal maps, 68-region Desikan-Killiany atlas,
 * sculpted human head glass shell, cerebellum, brainstem, and 32-ch 10-20 electrodes.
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
    const cbf = manifest.hindbrain.cerebellum.files;
    const bsf = manifest.hindbrain.brainstem.files;

    const [
      pialPosBuf,
      inflatedPosBuf,
      pialNrmBuf,
      inflatedNrmBuf,
      indicesBuf,
      curvBuf,
      sulcBuf,
      aparcBuf,
      headPosBuf,
      headNrmBuf,
      headIdxBuf,
      cbPosBuf,
      cbNrmBuf,
      cbIdxBuf,
      bsPosBuf,
      bsNrmBuf,
      bsIdxBuf,
      electrodesRes,
      atlasRes,
    ] = await Promise.all([
      fetchBuffer(`${basePath}/${cf.pialPositions}`),
      fetchBuffer(`${basePath}/${cf.inflatedPositions}`),
      fetchBuffer(`${basePath}/${cf.pialNormals}`),
      fetchBuffer(`${basePath}/${cf.inflatedNormals}`),
      fetchBuffer(`${basePath}/${cf.indices}`),
      fetchBuffer(`${basePath}/${cf.curv}`),
      fetchBuffer(`${basePath}/${cf.sulc}`),
      fetchBuffer(`${basePath}/${cf.aparcLabels}`),
      fetchBuffer(`${basePath}/${hf.positions}`),
      fetchBuffer(`${basePath}/${hf.normals}`),
      fetchBuffer(`${basePath}/${hf.indices}`),
      fetchBuffer(`${basePath}/${cbf.positions}`),
      fetchBuffer(`${basePath}/${cbf.normals}`),
      fetchBuffer(`${basePath}/${cbf.indices}`),
      fetchBuffer(`${basePath}/${bsf.positions}`),
      fetchBuffer(`${basePath}/${bsf.normals}`),
      fetchBuffer(`${basePath}/${bsf.indices}`),
      fetch(`${basePath}/${manifest.electrodes.file}`),
      fetch(`${basePath}/${manifest.atlas.file}`),
    ]);

    if (!electrodesRes.ok) {
      throw new Error(`Failed to fetch ${manifest.electrodes.file}: HTTP ${electrodesRes.status}`);
    }
    if (!atlasRes.ok) {
      throw new Error(`Failed to fetch ${manifest.atlas.file}: HTTP ${atlasRes.status}`);
    }
    const [electrodes, atlas] = (await Promise.all([
      electrodesRes.json(),
      atlasRes.json(),
    ])) as [ElectrodeNode[], AtlasRegion[]];

    const vCount = manifest.cortex.vertexCount;
    const tCount = manifest.cortex.triangleCount;
    assertByteLength(pialPosBuf, vCount * 3 * 4, cf.pialPositions);
    assertByteLength(inflatedPosBuf, vCount * 3 * 4, cf.inflatedPositions);
    assertByteLength(pialNrmBuf, vCount * 3 * 4, cf.pialNormals);
    assertByteLength(inflatedNrmBuf, vCount * 3 * 4, cf.inflatedNormals);
    assertByteLength(indicesBuf, tCount * 3 * 4, cf.indices);
    assertByteLength(curvBuf, vCount * 4, cf.curv);
    assertByteLength(sulcBuf, vCount * 4, cf.sulc);
    assertByteLength(aparcBuf, vCount, cf.aparcLabels);

    const hvCount = manifest.headShell.vertexCount;
    const htCount = manifest.headShell.triangleCount;
    assertByteLength(headPosBuf, hvCount * 3 * 4, hf.positions);
    assertByteLength(headNrmBuf, hvCount * 3 * 4, hf.normals);
    assertByteLength(headIdxBuf, htCount * 3 * 4, hf.indices);

    const cbv = manifest.hindbrain.cerebellum.vertexCount;
    const cbt = manifest.hindbrain.cerebellum.triangleCount;
    assertByteLength(cbPosBuf, cbv * 3 * 4, cbf.positions);
    assertByteLength(cbNrmBuf, cbv * 3 * 4, cbf.normals);
    assertByteLength(cbIdxBuf, cbt * 3 * 4, cbf.indices);

    const bsv = manifest.hindbrain.brainstem.vertexCount;
    const bst = manifest.hindbrain.brainstem.triangleCount;
    assertByteLength(bsPosBuf, bsv * 3 * 4, bsf.positions);
    assertByteLength(bsNrmBuf, bsv * 3 * 4, bsf.normals);
    assertByteLength(bsIdxBuf, bst * 3 * 4, bsf.indices);

    const indices = new Uint32Array(indicesBuf);
    const aparcLabels = new Uint8Array(aparcBuf);
    const regionBorder = computeRegionBorders(indices, aparcLabels, vCount);

    const atlasById = new Map<number, AtlasRegion>();
    for (const entry of atlas) {
      atlasById.set(entry.id, entry);
    }

    return {
      sourceKind: 'fsaverage5',
      manifest,
      cortex: {
        positions: new Float32Array(pialPosBuf),
        inflatedPositions: new Float32Array(inflatedPosBuf),
        normals: new Float32Array(pialNrmBuf),
        inflatedNormals: new Float32Array(inflatedNrmBuf),
        indices,
        curvature: new Float32Array(curvBuf),
        sulcalDepth: new Float32Array(sulcBuf),
        aparcLabels,
        regionBorder,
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
        neckFadeRange: manifest.headShell.neckFadeRange,
      },
      cerebellum: {
        positions: new Float32Array(cbPosBuf),
        normals: new Float32Array(cbNrmBuf),
        indices: new Uint32Array(cbIdxBuf),
        vertexCount: cbv,
        triangleCount: cbt,
      },
      brainstem: {
        positions: new Float32Array(bsPosBuf),
        normals: new Float32Array(bsNrmBuf),
        indices: new Uint32Array(bsIdxBuf),
        vertexCount: bsv,
        triangleCount: bst,
      },
      atlas,
      atlasById,
      electrodes,
    };
  } catch (err) {
    console.warn('[GlassBrain] Could not load fsaverage5 v2 anatomy assets; using fallback.', err);
    return buildProceduralFallback();
  }
}
