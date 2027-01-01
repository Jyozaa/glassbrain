export type CoordinateFrame = 'SurfaceRAS';

export type Hemisphere = 'lh' | 'rh' | 'combined';

export type FrequencyBand = 'delta' | 'theta' | 'alpha' | 'beta';

export type PresetId = 'alpha_surge' | 'perturbation_delta';

export type DisplayMode = 'waves' | 'segments';

export type CameraPreset = 'isometric' | 'axial' | 'sagittal' | 'coronal';

export type InspectorTab = 'view' | 'anatomy' | 'lab';

export interface AtlasRegion {
  id: number;
  code: string;
  name: string;
  hemisphere: 'lh' | 'rh' | 'medial';
  lobe: string;
  color: string;
  centroid: [number, number, number];
}

export interface SubMeshData {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  triangleCount: number;
}

/**
 * Standardized binary cortical geometry contract.
 * Consumes real FreeSurfer `fsaverage5` pial/inflated surfaces, morphological
 * curvature/sulcal maps, and 68-region Desikan-Killiany labels in Surface RAS mm.
 */
export interface CorticalMeshData {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  sulcalDepth: Float32Array;
  activations: Float32Array;
  inflatedPositions?: Float32Array;
  inflatedNormals?: Float32Array;
  curvature?: Float32Array;
  aparcLabels?: Uint8Array;
  regionBorder?: Float32Array;
  centerOffsetMm?: [number, number, number];
  hemisphere: Hemisphere;
  coordinateFrame: CoordinateFrame;
  vertexCount: number;
  triangleCount: number;
  sourceTag: string;
}

export interface HeadShellData extends SubMeshData {
  neckFadeRange: [number, number];
}

export interface ElectrodeNode {
  label: string;
  position: [number, number, number];
  fsaveragePosition?: [number, number, number];
  normal?: [number, number, number];
  active: boolean;
  region: 'frontal' | 'central' | 'temporal' | 'parietal' | 'occipital';
}

interface SubMeshManifestEntry {
  vertexCount: number;
  triangleCount: number;
  files: {
    positions: string;
    normals: string;
    indices: string;
  };
}

export interface AnatomyManifest {
  version: number;
  dataset: string;
  source: string;
  coordinateFrame: CoordinateFrame;
  units: string;
  mmToScene: number;
  centerOffsetMm: [number, number, number];
  inflatedScale: number;
  inflatedMedialGapMm: number;
  cortex: {
    lhVertexCount: number;
    rhVertexCount: number;
    vertexCount: number;
    triangleCount: number;
    files: {
      pialPositions: string;
      inflatedPositions: string;
      pialNormals: string;
      inflatedNormals: string;
      indices: string;
      curv: string;
      sulc: string;
      aparcLabels: string;
    };
  };
  atlas: {
    name: string;
    count: number;
    file: string;
  };
  headShell: SubMeshManifestEntry & {
    surface: string;
    type?: string;
    license?: string;
    sourceUrl?: string;
    physicsNote?: string;
    neckFadeRange: [number, number];
    clearancesMm?: Record<string, number>;
  };
  hindbrain: {
    cerebellum: SubMeshManifestEntry;
    brainstem: SubMeshManifestEntry;
  };
  electrodes: {
    montage: string;
    count: number;
    file: string;
  };
  fileSizesBytes: Record<string, number>;
  totalBytesRaw: number;
  totalBytesGzip: number;
}

export interface BandMeta {
  id: FrequencyBand;
  label: string;
  rangeHz: string;
  index: number;
}

export const FREQUENCY_BANDS: BandMeta[] = [
  { id: 'delta', label: 'Delta', rangeHz: '1–4 Hz', index: 0 },
  { id: 'theta', label: 'Theta', rangeHz: '4–8 Hz', index: 1 },
  { id: 'alpha', label: 'Alpha', rangeHz: '8–13 Hz', index: 2 },
  { id: 'beta', label: 'Beta', rangeHz: '13–30 Hz', index: 3 },
];

export const BAND_INDEX: Record<FrequencyBand, number> = {
  delta: 0,
  theta: 1,
  alpha: 2,
  beta: 3,
};

/**
 * FreeSurfer Surface RAS (X=Right, Y=Anterior, Z=Superior, mm) ->
 * Three.js scene frame (X=Right, Y=Up/Superior, Z=Posterior, scaled 100mm = 1 unit).
 */
export const RAS_TO_THREE_ROTATION: [number, number, number] = [-Math.PI / 2, 0, 0];
export const MM_TO_SCENE = 0.01;
