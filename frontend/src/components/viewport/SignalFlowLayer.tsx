import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { playbackClock, useBrainStore } from '@/store/useBrainStore';
import { STANDARD_10_20_ELECTRODES } from './proceduralBrain';

const ARC_PAIRS: Array<[string, string]> = [
  ['O1', 'P3'],
  ['O2', 'P4'],
  ['P3', 'C3'],
  ['P4', 'C4'],
  ['C3', 'F3'],
  ['C4', 'F4'],
  ['O1', 'O2'],
  ['P3', 'P4'],
  ['C3', 'C4'],
  ['F3', 'F4'],
];

const ARC_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ARC_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uPhase;
  uniform float uOpacity;
  uniform vec3 uColor;

  varying vec2 vUv;

  void main() {
    // Taper arc ends smoothly so curves dissolve into sensor nodes
    float edgeFade = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));

    // Calm traveling pulse wave along tube length
    float travel = fract(vUv.x - uTime * 0.28 + uPhase);
    float pulse = exp(-pow((travel - 0.5) / 0.13, 2.0));

    float alpha = (0.09 + 0.52 * pulse) * edgeFade * uOpacity;
    vec3 color = mix(uColor * 0.65, vec3(0.92, 0.95, 1.0), pulse * 0.45);
    gl_FragColor = vec4(color, alpha);
  }
`;

interface SignalFlowLayerProps {
  reducedMotion: boolean;
}

export function SignalFlowLayer({ reducedMotion }: SignalFlowLayerProps) {
  const pulseRingRefs = useRef<Array<THREE.Mesh | null>>([]);
  const nodeGroupRef = useRef<THREE.Group | null>(null);
  const arcGroupRef = useRef<THREE.Group | null>(null);

  const electrodeMap = useMemo(() => {
    const map = new Map<string, [number, number, number]>();
    for (const node of STANDARD_10_20_ELECTRODES) {
      map.set(node.label, node.position);
    }
    return map;
  }, []);

  const arcAssets = useMemo(() => {
    return ARC_PAIRS.map(([fromLabel, toLabel], idx) => {
      const a = electrodeMap.get(fromLabel);
      const b = electrodeMap.get(toLabel);
      if (!a || !b) return null;

      const start = new THREE.Vector3(...a);
      const end = new THREE.Vector3(...b);
      const mid = start.clone().add(end).multiplyScalar(0.5);
      // Lift arc gently outward from cranial center for clean signal routing
      const center = new THREE.Vector3(0, 0, 6.5);
      const outDir = mid.clone().sub(center).normalize();
      const lift = 10 + start.distanceTo(end) * 0.14;
      mid.addScaledVector(outDir, lift);

      const curve = new THREE.CatmullRomCurve3([start, mid, end]);
      const geometry = new THREE.TubeGeometry(curve, 36, 0.48, 6, false);
      const material = new THREE.ShaderMaterial({
        vertexShader: ARC_VERTEX_SHADER,
        fragmentShader: ARC_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uPhase: { value: idx * 0.17 },
          uOpacity: { value: 0.72 },
          uColor: { value: new THREE.Color('#B8C7DD') },
        },
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      });

      return { id: `${fromLabel}-${toLabel}`, geometry, material };
    }).filter((item): item is NonNullable<typeof item> => item !== null);
  }, [electrodeMap]);

  const nodeGeometries = useMemo(() => {
    const core = new THREE.SphereGeometry(1.45, 14, 14);
    const ring = new THREE.RingGeometry(2.1, 2.75, 24);
    const coreMat = new THREE.MeshBasicMaterial({
      color: '#DCE3EE',
      transparent: true,
      opacity: 0.78,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#8FA6C7',
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    return { core, ring, coreMat, ringMat };
  }, []);

  const nodeOrientations = useMemo(() => {
    const center = new THREE.Vector3(0, 0, 6.5);
    const zAxis = new THREE.Vector3(0, 0, 1);
    return STANDARD_10_20_ELECTRODES.map((node) => {
      const pos = new THREE.Vector3(...node.position);
      const normal = pos.clone().sub(center).normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(zAxis, normal);
      return [quat.x, quat.y, quat.z, quat.w] as [number, number, number, number];
    });
  }, []);

  useEffect(() => {
    return () => {
      for (const asset of arcAssets) {
        asset.geometry.dispose();
        asset.material.dispose();
      }
      nodeGeometries.core.dispose();
      nodeGeometries.ring.dispose();
      nodeGeometries.coreMat.dispose();
      nodeGeometries.ringMat.dispose();
    };
  }, [arcAssets, nodeGeometries]);

  useFrame(() => {
    const state = useBrainStore.getState();
    const t = reducedMotion ? 0.4 : playbackClock.time;

    if (nodeGroupRef.current) {
      nodeGroupRef.current.visible = state.showElectrodes;
    }
    if (arcGroupRef.current) {
      arcGroupRef.current.visible = state.showSignalFlow;
    }

    if (state.showSignalFlow) {
      const arcTint =
        state.colormap === 'inferno'
          ? '#E0B29A'
          : state.colormap === 'crameri_vik'
            ? '#B7CBE0'
            : '#C9D3DC';
      for (let i = 0; i < arcAssets.length; i += 1) {
        const mat = arcAssets[i].material;
        mat.uniforms.uTime.value = t;
        mat.uniforms.uOpacity.value = state.preset === 'perturbation_delta' ? 0.85 : 0.68;
        mat.uniforms.uColor.value.set(arcTint);
      }
    }

    if (state.showElectrodes) {
      for (let i = 0; i < pulseRingRefs.current.length; i += 1) {
        const mesh = pulseRingRefs.current[i];
        if (!mesh) continue;
        const phase = i * 0.62;
        const pulse = reducedMotion ? 1.0 : 0.92 + 0.32 * (0.5 + 0.5 * Math.sin(t * 2.1 + phase));
        mesh.scale.setScalar(pulse);
      }
    }
  });

  return (
    <group>
      <group ref={nodeGroupRef}>
        {STANDARD_10_20_ELECTRODES.map((node, index) => (
          <group key={node.label} position={node.position}>
            <mesh geometry={nodeGeometries.core} material={nodeGeometries.coreMat} />
            <mesh
              ref={(el) => {
                pulseRingRefs.current[index] = el;
              }}
              geometry={nodeGeometries.ring}
              material={nodeGeometries.ringMat}
              quaternion={nodeOrientations[index]}
            />
          </group>
        ))}
      </group>

      <group ref={arcGroupRef}>
        {arcAssets.map((asset) => (
          <mesh key={asset.id} geometry={asset.geometry} material={asset.material} />
        ))}
      </group>
    </group>
  );
}
