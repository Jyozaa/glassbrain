import * as THREE from 'three';
import type { CorticalMeshData, ElectrodeNode } from '@/types/brain';

/**
 * Deterministic 3D smooth pseudo-noise using layered trigonometric harmonics.
 * Zero Math.random() calls so meshes are bit-for-bit reproducible across runs.
 */
function ridgedFolding(x: number, y: number, z: number, hemiSign: number): number {
  const sx = x * hemiSign;
  const f1 =
    Math.sin(sx * 0.095 + y * 0.068 + 0.4) * Math.cos(z * 0.088 - y * 0.052 + 1.1);
  const f2 =
    Math.sin(y * 0.145 - z * 0.118 + sx * 0.055 + 2.3) *
    Math.cos(sx * 0.132 + z * 0.072 - 0.7);
  const f3 =
    Math.sin(z * 0.21 + sx * 0.165 - y * 0.14 + 0.9) *
    Math.cos(y * 0.19 + sx * 0.105 + 1.7);
  const f4 = Math.sin(sx * 0.29 + y * 0.23 - z * 0.19 + 0.2) * 0.5;

  // Ridged gyral crowns with narrower sulcal valleys
  const raw = f1 * 0.44 + f2 * 0.30 + f3 * 0.17 + f4 * 0.09;
  const gyri = 1.0 - Math.abs(raw) * 1.45;
  return Math.max(-1.0, Math.min(1.0, gyri * 1.15 - 0.22));
}

function buildHemisphereSurfaceRAS(hemiSign: -1 | 1, detail = 5): CorticalMeshData {
  // IcosahedronGeometry produces a non-indexed or indexed sphere; build indexed unit sphere
  const baseGeo = new THREE.IcosahedronGeometry(1, detail);
  const srcPos = baseGeo.attributes.position as THREE.BufferAttribute;

  // Deduplicate vertices by quantized position so normals are smooth across seams
  const vertexMap = new Map<string, number>();
  const uniqueCoords: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < srcPos.count; i += 1) {
    const ux = srcPos.getX(i);
    const uy = srcPos.getY(i);
    const uz = srcPos.getZ(i);
    const key = `${Math.round(ux * 10000)},${Math.round(uy * 10000)},${Math.round(uz * 10000)}`;
    let idx = vertexMap.get(key);
    if (idx === undefined) {
      idx = uniqueCoords.length / 3;
      vertexMap.set(key, idx);
      uniqueCoords.push(ux, uy, uz);
    }
    indices.push(idx);
  }
  baseGeo.dispose();

  const vertexCount = uniqueCoords.length / 3;
  const positions = new Float32Array(vertexCount * 3);
  const sulcalDepth = new Float32Array(vertexCount);
  const activations = new Float32Array(vertexCount);

  for (let i = 0; i < vertexCount; i += 1) {
    const ux = uniqueCoords[i * 3];
    const uy = uniqueCoords[i * 3 + 1]; // Anterior (+) / Posterior (-) in Surface RAS
    const uz = uniqueCoords[i * 3 + 2]; // Superior (+) / Inferior (-) in Surface RAS

    // Base hemisphere proportions in Surface RAS millimeters
    // AP ~164 mm (-82..+82), LR ~58 mm per hemisphere (~122 mm total), IS ~110 mm
    let x = ux * 40.0;
    let y = uy * 82.0;
    let z = uz * 56.0;

    // Flatten the medial wall facing the longitudinal interhemispheric fissure
    const isMedial = ux * hemiSign < 0;
    if (isMedial) {
      const medialFlatten = Math.min(1, Math.abs(ux) * 1.15);
      x *= 1.0 - 0.72 * medialFlatten;
    }

    // Gentle tapering at occipital pole (y < 0) and rounding at frontal pole (y > 0)
    const apNorm = uy; // -1 posterior, +1 anterior
    const widthProfile =
      apNorm > 0
        ? 1.0 - 0.16 * Math.pow(apNorm, 2.2)
        : 1.0 - 0.24 * Math.pow(Math.abs(apNorm), 1.9);
    x *= widthProfile;

    // Slight inferior flattening + subtle arch over cerebellar fossa (posterior-inferior)
    if (uz < 0) {
      const inf = Math.abs(uz);
      z *= 1.0 - 0.22 * inf;
      if (uy < -0.15) {
        const occLift = Math.max(0, (-uy - 0.15) / 0.85) * inf;
        z += occLift * 15.0;
      }
    }

    // Temporal lobe lateral-inferior protrusion
    const tempEnv =
      Math.exp(-Math.pow((uy + 0.04) / 0.42, 2)) *
      Math.exp(-Math.pow((uz + 0.36) / 0.28, 2));
    if (!isMedial) {
      x += hemiSign * tempEnv * 8.5 * Math.max(0, Math.abs(ux));
      z -= tempEnv * 6.5;
    }

    // Subtle Sylvian fissure indentation on lateral aspect
    const sylvianY = 0.08 - uy * 0.28;
    const sylvianDist = Math.abs(uz + 0.06 - sylvianY * 0.55);
    const sylvianEnv =
      !isMedial && uy > -0.35 && uy < 0.58
        ? Math.exp(-Math.pow(sylvianDist / 0.085, 2)) * Math.max(0, Math.abs(ux) - 0.35)
        : 0;

    // Subtle central sulcus groove
    const centralDist = Math.abs(uy + 0.04 + uz * 0.28);
    const centralEnv =
      !isMedial && uz > -0.05
        ? Math.exp(-Math.pow(centralDist / 0.055, 2)) * Math.max(0, 1.0 - Math.abs(uy) * 0.6)
        : 0;

    // Position hemispheres snugly across a ~5 mm interhemispheric fissure
    const fissureOffset = 2.6 + 1.8 * Math.pow(Math.abs(uy), 2.4);
    x += hemiSign * (11.2 + fissureOffset);

    // Subtle superior convexity offset matching fsaverage center
    z += 6.5;

    // Gyral/sulcal displacement attenuated slightly on medial wall
    const medialDamp = isMedial ? 0.52 : 1.0;
    const fold = ridgedFolding(x, y, z, hemiSign) * medialDamp;
    const groove = sylvianEnv * 5.8 + centralEnv * 2.6;
    const disp = fold * 4.4 - groove;

    const len = Math.hypot(ux, uy, uz) || 1;
    positions[i * 3] = x + (ux / len) * disp;
    positions[i * 3 + 1] = y + (uy / len) * disp;
    positions[i * 3 + 2] = z + (uz / len) * disp;

    sulcalDepth[i] = Math.max(-1, Math.min(1, fold * 1.15 - groove * 0.22));

    // Baseline resting-state posterior-dominant scalar activation (0..1)
    const occPrior = Math.exp(-Math.pow((y + 48) / 36, 2) - Math.pow((z - 14) / 28, 2));
    activations[i] = Math.max(0, Math.min(1, occPrior));
  }

  const indexArray = new Uint32Array(indices);

  // Compute smooth outward normals in Surface RAS frame using Three.js helper
  const tempGeo = new THREE.BufferGeometry();
  tempGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  tempGeo.setIndex(new THREE.BufferAttribute(indexArray, 1));
  tempGeo.computeVertexNormals();
  const normals = new Float32Array((tempGeo.attributes.normal as THREE.BufferAttribute).array);
  tempGeo.dispose();

  return {
    positions,
    normals,
    indices: indexArray,
    sulcalDepth,
    activations,
    hemisphere: hemiSign < 0 ? 'lh' : 'rh',
    coordinateFrame: 'SurfaceRAS',
    vertexCount,
    triangleCount: indexArray.length / 3,
    sourceTag: 'procedural-preview-v1',
  };
}

/**
 * Generates a combined dual-hemisphere CorticalMeshData object in Surface RAS mm.
 */
export function generateProceduralBrainMesh(detail = 5): CorticalMeshData {
  const lh = buildHemisphereSurfaceRAS(-1, detail);
  const rh = buildHemisphereSurfaceRAS(1, detail);

  const vertexCount = lh.vertexCount + rh.vertexCount;
  const triangleCount = lh.triangleCount + rh.triangleCount;

  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const sulcalDepth = new Float32Array(vertexCount);
  const activations = new Float32Array(vertexCount);
  const indices = new Uint32Array(triangleCount * 3);

  positions.set(lh.positions, 0);
  positions.set(rh.positions, lh.vertexCount * 3);

  normals.set(lh.normals, 0);
  normals.set(rh.normals, lh.vertexCount * 3);

  sulcalDepth.set(lh.sulcalDepth, 0);
  sulcalDepth.set(rh.sulcalDepth, lh.vertexCount);

  activations.set(lh.activations, 0);
  activations.set(rh.activations, lh.vertexCount);

  indices.set(lh.indices, 0);
  for (let i = 0; i < rh.indices.length; i += 1) {
    indices[lh.indices.length + i] = rh.indices[i] + lh.vertexCount;
  }

  return {
    positions,
    normals,
    indices,
    sulcalDepth,
    activations,
    hemisphere: 'combined',
    coordinateFrame: 'SurfaceRAS',
    vertexCount,
    triangleCount,
    sourceTag: 'procedural-preview-v1',
  };
}

/**
 * Builds the smooth translucent outer cranial/glass envelope surrounding the cortex
 * in Surface RAS millimeters (~7-9 mm clearance). Deduplicates vertices so vertex
 * normals are silky smooth with zero triangle faceting.
 */
export function generateGlassShellGeometry(detail = 5): THREE.BufferGeometry {
  const base = new THREE.IcosahedronGeometry(1, detail);
  const srcPos = base.attributes.position as THREE.BufferAttribute;

  const vertexMap = new Map<string, number>();
  const coords: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < srcPos.count; i += 1) {
    const ux = srcPos.getX(i);
    const uy = srcPos.getY(i);
    const uz = srcPos.getZ(i);
    const key = `${Math.round(ux * 10000)},${Math.round(uy * 10000)},${Math.round(uz * 10000)}`;
    let idx = vertexMap.get(key);
    if (idx === undefined) {
      idx = coords.length / 3;
      vertexMap.set(key, idx);

      let x = ux * 66.5;
      const y = uy * 91.5;
      let z = uz * 66.5;

      const apNorm = uy;
      const widthProfile =
        apNorm > 0
          ? 1.0 - 0.14 * Math.pow(apNorm, 2.2)
          : 1.0 - 0.21 * Math.pow(Math.abs(apNorm), 1.9);
      x *= widthProfile;

      if (uz < 0) {
        z *= 1.0 - 0.19 * Math.abs(uz);
      }

      z += 6.5;
      coords.push(x, y, z);
    }
    indices.push(idx);
  }
  base.dispose();

  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
  indexed.setIndex(indices);
  indexed.computeVertexNormals();
  return indexed;
}

function projectToGlassShell(dir: [number, number, number], offsetMm = 3.0): [number, number, number] {
  const [dx, dy, dz] = dir;
  const len = Math.hypot(dx, dy, dz) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;

  const apNorm = uy;
  const widthProfile =
    apNorm > 0
      ? 1.0 - 0.14 * Math.pow(apNorm, 2.2)
      : 1.0 - 0.21 * Math.pow(Math.abs(apNorm), 1.9);

  const x = ux * 66.5 * widthProfile + ux * offsetMm;
  const y = uy * 91.5 + uy * offsetMm;
  let z = uz * 66.5 + uz * offsetMm;
  if (uz < 0) {
    z = uz * 66.5 * (1.0 - 0.19 * Math.abs(uz)) + uz * offsetMm;
  }
  z += 6.5;
  return [x, y, z];
}

/**
 * Standard 19-channel International 10-20 scalp electrode montage projected cleanly
 * onto the outer glass envelope in FreeSurfer Surface RAS millimeters.
 */
export const STANDARD_10_20_ELECTRODES: ElectrodeNode[] = [
  { label: 'Fp1', position: projectToGlassShell([-0.34, 0.91, 0.24]), active: true, region: 'frontal' },
  { label: 'Fp2', position: projectToGlassShell([0.34, 0.91, 0.24]), active: true, region: 'frontal' },
  { label: 'F7', position: projectToGlassShell([-0.79, 0.56, 0.18]), active: true, region: 'frontal' },
  { label: 'F3', position: projectToGlassShell([-0.52, 0.58, 0.62]), active: true, region: 'frontal' },
  { label: 'Fz', position: projectToGlassShell([0.0, 0.64, 0.77]), active: true, region: 'frontal' },
  { label: 'F4', position: projectToGlassShell([0.52, 0.58, 0.62]), active: true, region: 'frontal' },
  { label: 'F8', position: projectToGlassShell([0.79, 0.56, 0.18]), active: true, region: 'frontal' },
  { label: 'T7', position: projectToGlassShell([-0.98, 0.0, 0.14]), active: true, region: 'temporal' },
  { label: 'C3', position: projectToGlassShell([-0.68, 0.0, 0.73]), active: true, region: 'central' },
  { label: 'Cz', position: projectToGlassShell([0.0, 0.0, 1.0]), active: true, region: 'central' },
  { label: 'C4', position: projectToGlassShell([0.68, 0.0, 0.73]), active: true, region: 'central' },
  { label: 'T8', position: projectToGlassShell([0.98, 0.0, 0.14]), active: true, region: 'temporal' },
  { label: 'P7', position: projectToGlassShell([-0.78, -0.57, 0.18]), active: true, region: 'parietal' },
  { label: 'P3', position: projectToGlassShell([-0.52, -0.58, 0.62]), active: true, region: 'parietal' },
  { label: 'Pz', position: projectToGlassShell([0.0, -0.64, 0.77]), active: true, region: 'parietal' },
  { label: 'P4', position: projectToGlassShell([0.52, -0.58, 0.62]), active: true, region: 'parietal' },
  { label: 'P8', position: projectToGlassShell([0.78, -0.57, 0.18]), active: true, region: 'parietal' },
  { label: 'O1', position: projectToGlassShell([-0.34, -0.91, 0.22]), active: true, region: 'occipital' },
  { label: 'O2', position: projectToGlassShell([0.34, -0.91, 0.22]), active: true, region: 'occipital' },
];
