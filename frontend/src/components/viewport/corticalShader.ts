import * as THREE from 'three';

const CORTICAL_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aInflatedPosition;
  attribute vec3 aInflatedNormal;
  attribute float aCurv;
  attribute float aSulc;
  attribute float aActivation;

  uniform float uInflation;
  uniform vec3 uCenterOffsetMm;

  varying vec3 vRawRasPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;
  varying float vCurv;
  varying float vSulc;
  varying float vBaseAct;

  void main() {
    // Keep activation coordinates anchored to true pial Surface RAS mm during morph
    vRawRasPos = position + uCenterOffsetMm;
    vCurv = aCurv;
    vSulc = aSulc;
    vBaseAct = aActivation;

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

  varying vec3 vRawRasPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;
  varying float vCurv;
  varying float vSulc;
  varying float vBaseAct;

  float gaussian3(vec3 p, vec3 c, float sigma) {
    vec3 d = p - c;
    return exp(-dot(d, d) / (2.0 * sigma * sigma));
  }

  float computeSequentialWave(vec3 rasMm, float t, float band) {
    // Convert FreeSurfer Surface RAS millimeters to meters * 10 (~unit scale)
    vec3 p = rasMm * 0.01;
    float hemiSym = abs(p.x);

    // Band 0: Delta (1-4 Hz) — broad slow fronto-temporal travelling drift
    float deltaWave =
      gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.32, 0.34 + 0.16 * sin(t * 0.55), 0.16), 0.42) *
      (0.76 + 0.24 * sin(t * 0.85 - p.y * 2.4));

    // Band 1: Theta (4-8 Hz) — frontomedial dorsal cortex & superior temporal bursts
    float thetaWave =
      gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.14, 0.24, 0.44), 0.31) *
        (0.74 + 0.26 * sin(t * 1.6 + p.x * 2.5)) +
      0.55 * gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.54, -0.06, -0.04), 0.26) *
        (0.6 + 0.4 * cos(t * 1.4 - p.y * 3.0));

    // Band 2: Alpha (8-13 Hz) — classic occipital / parieto-occipital surge (y < -52 mm)
    float alphaEnv = 0.82 + 0.18 * sin(t * 1.15);
    float alphaTravel = 0.58 + 0.42 * sin(p.y * 4.8 + t * 2.3);
    float alphaWave =
      (gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.24, -0.68, 0.08), 0.34) * 1.02 +
       gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.26, -0.44, 0.34), 0.28) * 0.62 * alphaTravel) *
      alphaEnv;

    // Band 3: Beta (13-30 Hz) — bilateral sensorimotor strip around central sulcus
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

    // Subtle geodesic-like phase modulation anchored to sulcal relief
    float shimmer = 0.04 * sin(p.y * 7.0 - t * 1.3 + vSulc * 1.8) * (0.4 + 0.6 * w);
    return clamp(w + shimmer, 0.0, 1.0);
  }

  float computePerturbationDelta(vec3 rasMm, float t, float band) {
    vec3 p = rasMm * 0.01;
    float pulse = 0.78 + 0.22 * sin(t * (1.2 + band * 0.42));

    // Left primary motor cortex vs contralateral right inferior parietal lobule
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

    // Combine real FreeSurfer curvature + sulcal depth (+1 gyral crown, -1 deep sulcus)
    float foldRelief = clamp(vSulc * 0.62 + vCurv * 0.46, -1.0, 1.0);
    // Keep crisp sulcal shading visible on both pial and inflated views
    float aoStrength = mix(1.0, 0.68, uInflation);
    float sulcAO = mix(1.0, mix(0.28, 1.14, smoothstep(-0.85, 0.72, foldRelief)), aoStrength);

    // Neutral matte cortex: #12161E (deep sulcus) -> #262D3B (gyral crown)
    vec3 sulcusLinear = vec3(0.0059, 0.0080, 0.0130);
    vec3 gyrusLinear = vec3(0.0194, 0.0262, 0.0437);
    vec3 cortexLinear = mix(sulcusLinear, gyrusLinear, smoothstep(-0.82, 0.72, foldRelief));

    // Evaluate anatomically anchored signal
    float signedVal = computePerturbationDelta(vRawRasPos, uTime, uBandIndex);
    float seqVal = computeSequentialWave(vRawRasPos, uTime, uBandIndex);

    bool useSigned = (uPresetMode > 0.5) || (uSignedMode > 0.5);
    float magnitude = useSigned ? abs(signedVal) : seqVal;
    float lutCoord = useSigned ? (signedVal * 0.5 + 0.5) : seqVal;

    // Sample GPU 256x1 perceptual colormap LUT (sRGB bytes -> linear)
    vec3 rawMapColor = texture2D(uColormap, vec2(clamp(lutCoord, 0.002, 0.998), 0.5)).rgb;
    vec3 mapLinear = pow(rawMapColor, vec3(2.2));

    float softWidth = mix(0.06, 0.28, uSmoothing);
    float mask = smoothstep(uThreshold, uThreshold + softWidth, magnitude);

    // Modulate active colormap by sulcal AO so gyral folding stays legible inside peaks
    vec3 albedo = mix(cortexLinear, mapLinear, mask * 0.95);

    vec3 lit =
      albedo * (0.30 + 0.36 * hemi) * sulcAO +
      albedo * keyDiff * 1.28 * sulcAO +
      albedo * fillDiff * 0.38 * mix(0.7, 1.0, sulcAO) +
      albedo * rimDiff * 0.24;

    // Subtle self-luminance weighted by sulcal AO so deep sulci remain sculpted
    lit += mapLinear * mask * (0.20 + 0.24 * magnitude) * mix(0.55, 1.0, sulcAO);

    // Delicate specular gyral crown sheen
    vec3 halfVec = normalize(keyDir + V);
    float spec = pow(max(dot(N, halfVec), 0.0), 28.0) * 0.045 * smoothstep(-0.2, 0.8, foldRelief);
    lit += vec3(0.85, 0.90, 1.0) * spec;

    // Cool slate grazing rim for unmistakable silhouette separation
    lit += vec3(0.055, 0.072, 0.102) * fresnel * (0.62 + 0.38 * sulcAO);

    vec3 finalColor = linearToSrgb(lit);
    gl_FragColor = vec4(finalColor, 1.0);
  }
`;

export function createCorticalMaterial(colormapTexture: THREE.DataTexture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: CORTICAL_VERTEX_SHADER,
    fragmentShader: CORTICAL_FRAGMENT_SHADER,
    uniforms: {
      uColormap: { value: colormapTexture },
      uTime: { value: 2.4 },
      uBandIndex: { value: 2.0 },
      uThreshold: { value: 0.16 },
      uSmoothing: { value: 0.48 },
      uSignedMode: { value: 0.0 },
      uPresetMode: { value: 0.0 },
      uInflation: { value: 0.0 },
      uCenterOffsetMm: { value: new THREE.Vector3(0, 0, 0) },
    },
    toneMapped: false,
  });
}
