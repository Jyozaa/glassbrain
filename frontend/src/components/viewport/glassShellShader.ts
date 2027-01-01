import * as THREE from 'three';

const DEPTH_PREPASS_VERTEX_SHADER = /* glsl */ `
  varying vec3 vModelPos;
  void main() {
    vModelPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const DEPTH_PREPASS_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform vec2 uNeckFadeRange;
  varying vec3 vModelPos;

  void main() {
    // Discard below the smooth neck fade floor so no invisible depth occludes behind it
    if (vModelPos.z <= uNeckFadeRange.x) discard;
    gl_FragColor = vec4(0.0);
  }
`;

const GLASS_VERTEX_SHADER = /* glsl */ `
  varying vec3 vModelPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  void main() {
    vModelPos = position;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    // Exact same matrix chain as depth pre-pass for bit-identical Z precision
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const GLASS_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uOpacity;
  uniform float uInflation;
  uniform vec2 uNeckFadeRange;
  uniform vec3 uRimColor;

  varying vec3 vModelPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(vViewDir);

    float ndv = max(dot(N, V), 0.0);
    float fresnel = pow(1.0 - ndv, 2.85);
    float edgeHighlight = pow(1.0 - ndv, 5.6);

    // Crisp cool neutral quartz studio specular highlights catching brow, nose bridge & cheeks
    vec3 keyDir = normalize(vec3(0.45, 0.78, -0.52));
    vec3 fillDir = normalize(vec3(-0.68, 0.30, -0.45));
    vec3 rimDir = normalize(vec3(0.0, 0.45, 0.90));
    float keyWrap = max(dot(N, keyDir) * 0.65 + 0.35, 0.0);
    float specKey = pow(max(dot(N, normalize(keyDir + V)), 0.0), 64.0) * 0.38;
    float specFill = pow(max(dot(N, normalize(fillDir + V)), 0.0), 42.0) * 0.16;
    float backRim = pow(1.0 - max(dot(N, V), 0.0), 2.2) * max(dot(N, rimDir), 0.0) * 0.18;

    // Smooth blown-glass neck fade over lower ~22% of mannequin neck (Surface RAS Z mm)
    float neckFade = smoothstep(uNeckFadeRange.x, uNeckFadeRange.y, vModelPos.z);

    // Zero-clipping fade as cortex inflates toward skull/face
    float morphFade = 1.0 - smoothstep(0.15, 0.55, uInflation);

    vec3 color =
      uRimColor * (0.36 + 0.64 * fresnel + 0.14 * keyWrap) +
      vec3(0.95, 0.97, 1.0) * (edgeHighlight * 0.54 + specKey + specFill + backRim);

    // Near-zero interior fill keeps segmented cortex & EEG waves crystal clear
    // while grazing normals sculpt the nose bridge, brow, cheekbones & jaw
    float alpha = clamp(
      (fresnel * 0.88 + 0.032 + (specKey + specFill) * 0.72 + backRim * 0.45) *
        uOpacity * 1.65 * neckFade * morphFade,
      0.0,
      0.78
    );

    if (alpha < 0.002) discard;
    gl_FragColor = vec4(color, alpha);
  }
`;

/**
 * Pass 1 (renderOrder = 2): writes only the outermost mannequin silhouette into the
 * depth buffer (no color) so overlapping interior facial polygons are discarded.
 */
export function createGlassDepthPrePassMaterial(
  neckFadeRange: [number, number] = [-135.2, -93.2]
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: DEPTH_PREPASS_VERTEX_SHADER,
    fragmentShader: DEPTH_PREPASS_FRAGMENT_SHADER,
    uniforms: {
      uNeckFadeRange: { value: new THREE.Vector2(neckFadeRange[0], neckFadeRange[1]) },
    },
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    side: THREE.FrontSide,
    toneMapped: false,
  });
}

/**
 * Pass 2 (renderOrder = 3): cool neutral quartz Fresnel crystal glass pass using
 * LessEqualDepth against the depth pre-pass for zero overlapping nose/ear/chin artifacts.
 */
export function createGlassShellMaterial(
  initialOpacity = 0.24,
  neckFadeRange: [number, number] = [-135.2, -93.2]
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: GLASS_VERTEX_SHADER,
    fragmentShader: GLASS_FRAGMENT_SHADER,
    uniforms: {
      uOpacity: { value: initialOpacity },
      uInflation: { value: 0.0 },
      uNeckFadeRange: { value: new THREE.Vector2(neckFadeRange[0], neckFadeRange[1]) },
      uRimColor: { value: new THREE.Color('#DCE6F2') },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    side: THREE.FrontSide,
    toneMapped: false,
  });
}
