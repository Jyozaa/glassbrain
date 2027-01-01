import * as THREE from 'three';
import type { AtlasRegion } from '@/types/brain';

export const ATLAS_PALETTE_SIZE = 69;

/**
 * Uploads the 69-entry (0 = medial wall, 1..68 = Desikan-Killiany) desaturated
 * mineral color palette as a tiny 69x1 RGBA GPU DataTexture.
 */
export function buildAtlasPaletteTexture(atlas: AtlasRegion[]): THREE.DataTexture {
  const data = new Uint8Array(ATLAS_PALETTE_SIZE * 4);
  const color = new THREE.Color();

  // Default matte slate for unknown / medial wall
  for (let i = 0; i < ATLAS_PALETTE_SIZE; i += 1) {
    data[i * 4] = 38;
    data[i * 4 + 1] = 45;
    data[i * 4 + 2] = 59;
    data[i * 4 + 3] = 255;
  }

  for (const region of atlas) {
    if (region.id < 0 || region.id >= ATLAS_PALETTE_SIZE) continue;
    color.set(region.color);
    const offset = region.id * 4;
    // Store sRGB bytes matching shader's linear decode
    data[offset] = Math.round(Math.min(1, Math.max(0, color.r)) * 255);
    data[offset + 1] = Math.round(Math.min(1, Math.max(0, color.g)) * 255);
    data[offset + 2] = Math.round(Math.min(1, Math.max(0, color.b)) * 255);
    data[offset + 3] = 255;
  }

  const texture = new THREE.DataTexture(
    data,
    ATLAS_PALETTE_SIZE,
    1,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

const CORTICAL_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aInflatedPosition;
  attribute vec3 aInflatedNormal;
  attribute float aCurv;
  attribute float aSulc;
  attribute float aActivation;
  attribute float aRegionId;
  attribute float aRegionBorder;

  uniform sampler2D uAtlasPalette;
  uniform float uInflation;
  uniform vec3 uCenterOffsetMm;
  uniform float uHoveredRegion;
  uniform float uSelectedRegion;

  varying vec3 vRawRasPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;
  varying float vCurv;
  varying float vSulc;
  varying float vBaseAct;
  varying vec3 vRegionColor;
  varying float vRegionBorder;
  varying float vHasRegion;
  varying float vHoverMask;
  varying float vSelectMask;

  void main() {
    // Keep activation coordinates anchored to true pial Surface RAS mm during morph
    vRawRasPos = position + uCenterOffsetMm;
    vCurv = aCurv;
    vSulc = aSulc;
    vBaseAct = aActivation;
    vRegionBorder = aRegionBorder;
    vHasRegion = step(0.5, aRegionId);

    // Sample palette & hover/selection masks per vertex so boundaries anti-alias cleanly
    // without ever interpolating intermediate wrong region IDs across triangles.
    float paletteU = (aRegionId + 0.5) / 69.0;
    vRegionColor = texture2D(uAtlasPalette, vec2(paletteU, 0.5)).rgb;

    float hoverDist = abs(aRegionId - uHoveredRegion);
    vHoverMask = (uHoveredRegion > 0.5 && hoverDist < 0.25) ? 1.0 : 0.0;

    float selectDist = abs(aRegionId - uSelectedRegion);
    vSelectMask = (uSelectedRegion > 0.5 && selectDist < 0.25) ? 1.0 : 0.0;

    vec3 morphedPos = mix(position, aInflatedPosition, uInflation);
    vec3 morphedNormal = normalize(mix(normal, aInflatedNormal, uInflation));

    vec4 worldPosition = modelMatrix * vec4(morphedPos, 1.0);
    vWorldNormal = normalize(mat3(modelMatrix) * morphedNormal);
    vViewDir = normalize(cameraPosition - worldPosition.xyz);

    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const CORTICAL_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uColormap;
  uniform float uTime;
  uniform float uBandIndex;
  uniform float uThreshold;
  uniform float uSmoothing;
  uniform float uSignedMode;
  uniform float uPresetMode;
  uniform float uInflation;
  uniform float uDisplayMode;
  uniform float uSelectedRegion;

  varying vec3 vRawRasPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;
  varying float vCurv;
  varying float vSulc;
  varying float vBaseAct;
  varying vec3 vRegionColor;
  varying float vRegionBorder;
  varying float vHasRegion;
  varying float vHoverMask;
  varying float vSelectMask;

  float gaussian3(vec3 p, vec3 c, float sigma) {
    vec3 d = p - c;
    return exp(-dot(d, d) / (2.0 * sigma * sigma));
  }

  float computeSequentialWave(vec3 rasMm, float t, float band) {
    vec3 p = rasMm * 0.01;
    float hemiSym = abs(p.x);

    float deltaWave =
      gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.32, 0.34 + 0.16 * sin(t * 0.55), 0.16), 0.42) *
      (0.76 + 0.24 * sin(t * 0.85 - p.y * 2.4));

    float thetaWave =
      gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.14, 0.24, 0.44), 0.31) *
        (0.74 + 0.26 * sin(t * 1.6 + p.x * 2.5)) +
      0.55 * gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.54, -0.06, -0.04), 0.26) *
        (0.6 + 0.4 * cos(t * 1.4 - p.y * 3.0));

    float alphaEnv = 0.82 + 0.18 * sin(t * 1.15);
    float alphaTravel = 0.58 + 0.42 * sin(p.y * 4.8 + t * 2.3);
    float alphaWave =
      (gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.24, -0.68, 0.08), 0.34) * 1.02 +
       gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.26, -0.44, 0.34), 0.28) * 0.62 * alphaTravel) *
      alphaEnv;

    float betaRipple = 0.55 + 0.45 * sin(p.x * 8.2 + p.z * 6.0 - t * 3.6);
    float betaWave =
      gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.38, -0.18 + 0.06 * sin(t * 1.8), 0.50), 0.25) *
      (0.66 + 0.34 * betaRipple);

    float w = alphaWave;
    if (band < 0.5) {
      w = deltaWave;
    } else if (band < 1.5) {
      w = thetaWave;
    } else if (band < 2.5) {
      w = alphaWave;
    } else {
      w = betaWave;
    }

    float shimmer = 0.04 * sin(p.y * 7.0 - t * 1.3 + vSulc * 1.8) * (0.4 + 0.6 * w);
    return clamp(w + shimmer, 0.0, 1.0);
  }

  float computePerturbationDelta(vec3 rasMm, float t, float band) {
    vec3 p = rasMm * 0.01;
    float pulse = 0.78 + 0.22 * sin(t * (1.2 + band * 0.42));

    float posLobe = gaussian3(p, vec3(-0.38, -0.16, 0.52), 0.28);
    float negLobe = gaussian3(p, vec3(0.40, -0.52, 0.42), 0.29);
    float secondaryPos = 0.38 * gaussian3(p, vec3(0.28, 0.32, 0.28), 0.26) * (0.55 + 0.45 * cos(t * 1.1));
    float secondaryNeg = 0.34 * gaussian3(p, vec3(-0.26, -0.68, 0.06), 0.25);

    return clamp((posLobe + secondaryPos - negLobe - secondaryNeg) * pulse * 1.18, -1.0, 1.0);
  }

  vec3 linearToSrgb(vec3 c) {
    return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(vViewDir);

    // Three-point studio radiology lighting
    vec3 keyDir = normalize(vec3(0.62, 0.85, 0.58));
    vec3 fillDir = normalize(vec3(-0.78, 0.28, -0.45));
    vec3 rimDir = normalize(vec3(0.05, 0.32, -1.0));

    float keyDiff = max(dot(N, keyDir), 0.0);
    float fillDiff = max(dot(N, fillDir), 0.0);
    float rimDiff = max(dot(N, rimDir), 0.0);
    float hemi = 0.5 + 0.5 * N.y;
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.1);

    // Micro-anatomical curvature + sulcal ambient occlusion
    float foldRelief = clamp(vSulc * 0.62 + vCurv * 0.46, -1.0, 1.0);
    float aoStrength = mix(1.0, 0.68, uInflation);
    float sulcAO = mix(1.0, mix(0.28, 1.14, smoothstep(-0.85, 0.72, foldRelief)), aoStrength);

    // Neutral matte cortex base
    vec3 sulcusLinear = vec3(0.0059, 0.0080, 0.0130);
    vec3 gyrusLinear = vec3(0.0194, 0.0262, 0.0437);
    vec3 cortexLinear = mix(sulcusLinear, gyrusLinear, smoothstep(-0.82, 0.72, foldRelief));

    // Mode 0: Scientific Waves
    float signedVal = computePerturbationDelta(vRawRasPos, uTime, uBandIndex);
    float seqVal = computeSequentialWave(vRawRasPos, uTime, uBandIndex);
    bool useSigned = (uPresetMode > 0.5) || (uSignedMode > 0.5);
    float magnitude = useSigned ? abs(signedVal) : seqVal;
    float lutCoord = useSigned ? (signedVal * 0.5 + 0.5) : seqVal;

    vec3 rawMapColor = texture2D(uColormap, vec2(clamp(lutCoord, 0.002, 0.998), 0.5)).rgb;
    vec3 mapLinear = pow(rawMapColor, vec3(2.2));

    float softWidth = mix(0.06, 0.28, uSmoothing);
    float mask = smoothstep(uThreshold, uThreshold + softWidth, magnitude);
    vec3 wavesAlbedo = mix(cortexLinear, mapLinear, mask * 0.95);

    // Mode 1: 68-region Desikan-Killiany segments (desaturated mineral palette)
    vec3 segBaseLinear = pow(clamp(vRegionColor, 0.0, 1.0), vec3(2.2));
    float borderDarken = mix(1.0, 0.62, smoothstep(0.28, 0.85, vRegionBorder) * vHasRegion);
    vec3 segmentsAlbedo = mix(cortexLinear, segBaseLinear * 0.68, vHasRegion) * borderDarken;

    vec3 albedo = mix(wavesAlbedo, segmentsAlbedo, uDisplayMode);

    vec3 lit =
      albedo * (0.30 + 0.36 * hemi) * sulcAO +
      albedo * keyDiff * 1.28 * sulcAO +
      albedo * fillDiff * 0.38 * mix(0.7, 1.0, sulcAO) +
      albedo * rimDiff * 0.24;

    // Self-luminance weighted by sulcal AO only in Waves mode
    float waveEmit = (1.0 - uDisplayMode) * mask;
    lit += mapLinear * waveEmit * (0.20 + 0.24 * magnitude) * mix(0.55, 1.0, sulcAO);

    // Delicate specular gyral crown sheen
    vec3 halfVec = normalize(keyDir + V);
    float spec = pow(max(dot(N, halfVec), 0.0), 28.0) * 0.045 * smoothstep(-0.2, 0.8, foldRelief);
    lit += vec3(0.85, 0.90, 1.0) * spec;

    // Cool slate grazing rim for anatomical silhouette separation
    lit += vec3(0.055, 0.072, 0.102) * fresnel * (0.62 + 0.38 * sulcAO);

    // Calm hover & selection emphasis (no flashing or neon outlines)
    float hasSelection = step(0.5, uSelectedRegion);
    float dimFactor = mix(1.0, mix(0.66, 1.0, max(vSelectMask, vHoverMask * 0.6)), hasSelection);
    lit *= dimFactor;

    vec3 highlightTint = vec3(0.92, 0.90, 0.86);
    float hoverGain = clamp(vHoverMask, 0.0, 1.0);
    float selectGain = clamp(vSelectMask, 0.0, 1.0);
    lit += (highlightTint * (0.045 * hoverGain + 0.075 * selectGain)) * mix(0.55, 1.0, sulcAO);
    lit += highlightTint * fresnel * (0.14 * hoverGain + 0.22 * selectGain);

    vec3 finalColor = linearToSrgb(lit);
    gl_FragColor = vec4(finalColor, 1.0);
  }
`;

export function createCorticalMaterial(
  colormapTexture: THREE.DataTexture,
  atlasPaletteTexture: THREE.DataTexture
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: CORTICAL_VERTEX_SHADER,
    fragmentShader: CORTICAL_FRAGMENT_SHADER,
    uniforms: {
      uColormap: { value: colormapTexture },
      uAtlasPalette: { value: atlasPaletteTexture },
      uTime: { value: 2.4 },
      uBandIndex: { value: 2.0 },
      uThreshold: { value: 0.16 },
      uSmoothing: { value: 0.48 },
      uSignedMode: { value: 0.0 },
      uPresetMode: { value: 0.0 },
      uInflation: { value: 0.0 },
      uDisplayMode: { value: 0.0 },
      uHoveredRegion: { value: -1.0 },
      uSelectedRegion: { value: -1.0 },
      uCenterOffsetMm: { value: new THREE.Vector3(0, 0, 0) },
    },
    toneMapped: false,
  });
}

const HINDBRAIN_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const HINDBRAIN_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uOpacity;
  uniform vec3 uBaseColor;

  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(vViewDir);

    vec3 keyDir = normalize(vec3(0.58, 0.82, 0.52));
    vec3 fillDir = normalize(vec3(-0.72, 0.25, -0.45));
    float keyDiff = max(dot(N, keyDir), 0.0);
    float fillDiff = max(dot(N, fillDir), 0.0);
    float hemi = 0.5 + 0.5 * N.y;
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);

    vec3 lit =
      uBaseColor * (0.36 + 0.34 * hemi) +
      uBaseColor * keyDiff * 1.15 +
      uBaseColor * fillDiff * 0.35 +
      vec3(0.05, 0.065, 0.09) * fresnel;

    vec3 srgb = pow(clamp(lit, 0.0, 1.0), vec3(1.0 / 2.2));
    gl_FragColor = vec4(srgb, uOpacity);
  }
`;

export function createHindbrainMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: HINDBRAIN_VERTEX_SHADER,
    fragmentShader: HINDBRAIN_FRAGMENT_SHADER,
    uniforms: {
      uOpacity: { value: 1.0 },
      // Subtle matte dark-slate (#1A202B in sRGB -> ~linear below)
      uBaseColor: { value: new THREE.Color('#1A202B').convertSRGBToLinear() },
    },
    transparent: false,
    depthWrite: true,
    toneMapped: false,
  });
}
