import * as THREE from 'three';

const CORTICAL_VERTEX_SHADER = /* glsl */ `
  attribute float aSulc;
  attribute float aActivation;

  varying vec3 vRasPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;
  varying float vSulc;
  varying float vBaseAct;

  void main() {
    vRasPos = position;
    vSulc = aSulc;
    vBaseAct = aActivation;

    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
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

  varying vec3 vRasPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;
  varying float vSulc;
  varying float vBaseAct;

  float gaussian3(vec3 p, vec3 c, float sigma) {
    vec3 d = p - c;
    return exp(-dot(d, d) / (2.0 * sigma * sigma));
  }

  float computeSequentialWave(vec3 ras, float t, float band) {
    vec3 p = ras * 0.01; // meters * 10 (~unit brain scale)
    float hemiSym = abs(p.x);

    // Band 0: Delta (1-4 Hz) — broad slow fronto-temporal travelling drift
    float deltaWave =
      gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.32, 0.36 + 0.18 * sin(t * 0.55), 0.12), 0.42) *
      (0.72 + 0.28 * sin(t * 0.85 - p.y * 2.1));

    // Band 1: Theta (4-8 Hz) — frontomedial & temporal rhythmic bursts
    float thetaWave =
      gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.18, 0.34, 0.34), 0.30) *
        (0.68 + 0.32 * sin(t * 1.65 + p.x * 2.6)) +
      0.55 * gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.48, -0.05, -0.14), 0.24) *
        (0.55 + 0.45 * cos(t * 1.45 - p.y * 3.0));

    // Band 2: Alpha (8-13 Hz) — classic posterior-to-anterior parieto-occipital surge
    float alphaEnv = 0.80 + 0.20 * sin(t * 1.15);
    float alphaTravel = 0.55 + 0.45 * sin(p.y * 5.2 + t * 2.35);
    float alphaWave =
      (gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.28, -0.44, 0.22), 0.36) * 0.98 +
       gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.30, -0.14, 0.42), 0.30) * 0.62 * alphaTravel) *
      alphaEnv;

    // Band 3: Beta (13-30 Hz) — bilateral sensorimotor ripples
    float betaRipple = 0.5 + 0.5 * sin(p.x * 9.0 + p.z * 6.5 - t * 3.8);
    float betaWave =
      gaussian3(vec3(hemiSym, p.y, p.z), vec3(0.40, 0.02 + 0.12 * sin(t * 1.9), 0.42), 0.26) *
      (0.58 + 0.42 * betaRipple);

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

    // Subtle organic modulation blended with baseline cortical prior
    float shimmer = 0.06 * sin(p.y * 7.5 - t * 1.4 + vSulc * 2.0) * vBaseAct;
    return clamp(w + shimmer, 0.0, 1.0);
  }

  float computePerturbationDelta(vec3 ras, float t, float band) {
    vec3 p = ras * 0.01;
    float pulse = 0.72 + 0.28 * sin(t * (1.2 + band * 0.45));

    // Left primary motor positive focal delta vs contralateral parietal negative delta
    float posLobe = gaussian3(p, vec3(-0.38, 0.04 + 0.08 * sin(t * 0.8), 0.42), 0.29);
    float negLobe = gaussian3(p, vec3(0.40, -0.30, 0.28 + 0.06 * cos(t * 0.9)), 0.30);
    float secondaryPos = 0.42 * gaussian3(p, vec3(0.24, 0.44, 0.22), 0.25) * (0.5 + 0.5 * cos(t * 1.3));
    float secondaryNeg = 0.36 * gaussian3(p, vec3(-0.26, -0.50, 0.16), 0.24);

    return clamp((posLobe + secondaryPos - negLobe - secondaryNeg) * pulse * 1.15, -1.0, 1.0);
  }

  vec3 linearToSrgb(vec3 c) {
    return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(vViewDir);

    // Studio 3-point neutral lighting
    vec3 keyDir = normalize(vec3(0.65, 0.82, 0.55));
    vec3 fillDir = normalize(vec3(-0.75, 0.25, -0.45));
    vec3 rimDir = normalize(vec3(0.0, 0.35, -1.0));

    float keyDiff = max(dot(N, keyDir), 0.0);
    float fillDiff = max(dot(N, fillDir), 0.0);
    float rimDiff = max(dot(N, rimDir), 0.0);
    float hemi = 0.5 + 0.5 * N.y;
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

    // Sulcal ambient occlusion keeps cortical folds crisp and legible
    float sulcAO = mix(0.28, 1.12, smoothstep(-0.78, 0.68, vSulc));

    // Matte dark neutral cortex base (#1D222C gyri -> #0E1117 sulci in sRGB)
    vec3 cortexLinear = mix(vec3(0.004, 0.005, 0.009), vec3(0.021, 0.027, 0.041), smoothstep(-0.75, 0.72, vSulc));

    // Evaluate signal scalar
    float signedVal = computePerturbationDelta(vRasPos, uTime, uBandIndex);
    float seqVal = computeSequentialWave(vRasPos, uTime, uBandIndex);

    bool useSigned = (uPresetMode > 0.5) || (uSignedMode > 0.5);
    float magnitude = useSigned ? abs(signedVal) : seqVal;
    float lutCoord = useSigned ? (signedVal * 0.5 + 0.5) : seqVal;

    // Sample GPU 256x1 perceptual LUT (sRGB encoded bytes -> convert to linear for lighting)
    vec3 rawMapColor = texture2D(uColormap, vec2(clamp(lutCoord, 0.002, 0.998), 0.5)).rgb;
    vec3 mapLinear = pow(rawMapColor, vec3(2.2));

    float softWidth = mix(0.06, 0.28, uSmoothing);
    float mask = smoothstep(uThreshold, uThreshold + softWidth, magnitude);

    // Keep slight sulcal contrast underneath activation maps
    vec3 albedo = mix(cortexLinear, mapLinear, mask * 0.96);

    vec3 lit =
      albedo * (0.28 + 0.34 * hemi) * sulcAO +
      albedo * keyDiff * 1.25 * sulcAO +
      albedo * fillDiff * 0.36 +
      albedo * rimDiff * 0.22;

    // Restrained self-luminance so strong scientific peaks remain crisp and unmistakable
    lit += mapLinear * mask * (0.24 + 0.28 * magnitude) * sulcAO;

    // Delicate cool slate grazing edge for anatomical silhouette readability
    lit += vec3(0.052, 0.068, 0.095) * fresnel * (0.65 + 0.35 * sulcAO);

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
      uThreshold: { value: 0.18 },
      uSmoothing: { value: 0.45 },
      uSignedMode: { value: 0.0 },
      uPresetMode: { value: 0.0 },
    },
    toneMapped: false,
  });
}
