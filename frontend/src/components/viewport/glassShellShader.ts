import * as THREE from 'three';

const GLASS_VERTEX_SHADER = /* glsl */ `
  varying vec3 vModelPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  void main() {
    vModelPos = position;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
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

    float ndv = abs(dot(N, V));
    float fresnel = pow(1.0 - ndv, 3.0);
    float edgeHighlight = pow(1.0 - ndv, 5.8);

    // Dual cool studio specular highlights tracing nose bridge, brow, cheeks, and ears
    vec3 keyDir = normalize(vec3(0.42, 0.86, 0.44));
    vec3 fillDir = normalize(vec3(-0.68, 0.34, 0.52));
    float specKey = pow(max(dot(N, normalize(keyDir + V)), 0.0), 72.0) * 0.30;
    float specFill = pow(max(dot(N, normalize(fillDir + V)), 0.0), 48.0) * 0.14;

    // Smooth blown-glass neck fade over lower ~18% of sculpted head height (Surface RAS Z)
    float neckFade = smoothstep(uNeckFadeRange.x, uNeckFadeRange.y, vModelPos.z);

    // Zero-clipping fade as cortex inflates toward skull/face
    float morphFade = 1.0 - smoothstep(0.15, 0.55, uInflation);

    vec3 color =
      uRimColor * (0.38 + 0.62 * fresnel) +
      vec3(0.95, 0.97, 1.0) * (edgeHighlight * 0.52 + specKey + specFill);

    // Near-zero interior alpha keeps cortex & hindbrain crisp and crystal clear
    float alpha = clamp(
      (fresnel * 0.95 + 0.012 + (specKey + specFill) * 0.65) * uOpacity * 1.65 * neckFade * morphFade,
      0.0,
      0.78
    );

    if (alpha < 0.002) discard;
    gl_FragColor = vec4(color, alpha);
  }
`;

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
      uRimColor: { value: new THREE.Color('#BFCFDE') },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
  });
}
