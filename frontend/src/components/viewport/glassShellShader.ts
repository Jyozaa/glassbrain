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
  uniform vec3 uRimColor;

  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(vViewDir);

    float ndv = abs(dot(N, V));
    float fresnel = pow(1.0 - ndv, 2.55);
    float edgeHighlight = pow(1.0 - ndv, 5.2);

    // Subtle upper studio sheen for optical cranial glass clarity
    vec3 lightDir = normalize(vec3(0.45, 0.9, 0.35));
    float spec = pow(max(dot(reflect(-lightDir, N), V), 0.0), 42.0) * 0.22;

    vec3 color = uRimColor * (0.45 + 0.55 * fresnel) + vec3(0.92, 0.95, 1.0) * (edgeHighlight * 0.45 + spec);
    float alpha = clamp((fresnel * 0.88 + 0.05 + spec * 0.65) * uOpacity * 1.45, 0.0, 0.82);

    gl_FragColor = vec4(color, alpha);
  }
`;

export function createGlassShellMaterial(initialOpacity = 0.26): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: GLASS_VERTEX_SHADER,
    fragmentShader: GLASS_FRAGMENT_SHADER,
    uniforms: {
      uOpacity: { value: initialOpacity },
      uRimColor: { value: new THREE.Color('#C2D3EB') },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
  });
}
