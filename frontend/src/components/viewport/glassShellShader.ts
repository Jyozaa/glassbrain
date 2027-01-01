import * as THREE from 'three';

const GLASS_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  void main() {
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
  uniform vec3 uRimColor;

  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(vViewDir);

    float ndv = abs(dot(N, V));
    float fresnel = pow(1.0 - ndv, 3.2);
    float edgeHighlight = pow(1.0 - ndv, 6.0);

    // Subtle upper specular glint on outer anatomical scalp envelope
    vec3 lightDir = normalize(vec3(0.42, 0.88, 0.36));
    vec3 halfVec = normalize(lightDir + V);
    float spec = pow(max(dot(N, halfVec), 0.0), 64.0) * 0.28;

    // Fade glass head shell gently when morphing to inflated cortex
    float morphFade = 1.0 - 0.78 * smoothstep(0.05, 0.65, uInflation);

    vec3 color =
      uRimColor * (0.42 + 0.58 * fresnel) +
      vec3(0.94, 0.96, 1.0) * (edgeHighlight * 0.48 + spec);
    float alpha = clamp((fresnel * 0.92 + 0.025 + spec * 0.55) * uOpacity * 1.55 * morphFade, 0.0, 0.80);

    gl_FragColor = vec4(color, alpha);
  }
`;

export function createGlassShellMaterial(initialOpacity = 0.24): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: GLASS_VERTEX_SHADER,
    fragmentShader: GLASS_FRAGMENT_SHADER,
    uniforms: {
      uOpacity: { value: initialOpacity },
      uInflation: { value: 0.0 },
      uRimColor: { value: new THREE.Color('#BFCFDE') },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
  });
}
