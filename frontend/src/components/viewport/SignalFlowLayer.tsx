import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { playbackClock, useBrainStore } from '@/store/useBrainStore';
import type { ElectrodeNode } from '@/types/brain';

const ARC_PAIRS: Array<[string, string]> = [
  ['O1', 'PO3'],
  ['O2', 'PO4'],
  ['PO3', 'P3'],
  ['PO4', 'P4'],
  ['P3', 'CP1'],
  ['P4', 'CP2'],
  ['CP1', 'C3'],
  ['CP2', 'C4'],
  ['C3', 'FC1'],
  ['C4', 'FC2'],
  ['FC1', 'F3'],
  ['FC2', 'F4'],
  ['F3', 'Fz'],
  ['F4', 'Fz'],
  ['O1', 'O2'],
  ['P7', 'T7'],
  ['P8', 'T8'],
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
    // Taper arc ends smoothly into sensor nodes
    float edgeFade = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));

    // Smooth traveling Gaussian pulse packet along the trajectory
    float travel = fract(vUv.x - uTime * 0.24 + uPhase);
    float pulse = exp(-pow((travel - 0.5) / 0.11, 2.0));

    float alpha = (0.06 + 0.54 * pulse) * edgeFade * uOpacity;
    vec3 color = mix(uColor * 0.62, vec3(0.94, 0.96, 1.0), pulse * 0.48);
    gl_FragColor = vec4(color, alpha);
  }
`;

interface SignalFlowLayerProps {
  electrodes: ElectrodeNode[];
  reducedMotion: boolean;
}

export function SignalFlowLayer({ electrodes, reducedMotion }: SignalFlowLayerProps) {
  const pulseRingRefs = useRef<Array<THREE.Mesh | null>>([]);
  const nodeGroupRef = useRef<THREE.Group | null>(null);
  const arcGroupRef = useRef<THREE.Group | null>(null);

  const electrodeMap = useMemo(() => {
    const map = new Map<string, ElectrodeNode>();
    for (const node of electrodes) {
      map.set(node.label, node);
    }
    return map;
  }, [electrodes]);

  const arcAssets = useMemo(() => {
    return ARC_PAIRS.map(([fromLabel, toLabel], idx) => {
      const nodeA = electrodeMap.get(fromLabel);
      const nodeB = electrodeMap.get(toLabel);
      if (!nodeA || !nodeB) return null;

      const start = new THREE.Vector3(...nodeA.position);
      const end = new THREE.Vector3(...nodeB.position);
      const mid = start.clone().add(end).multiplyScalar(0.5);

      const nA = nodeA.normal ? new THREE.Vector3(...nodeA.normal) : start.clone().normalize();
      const nB = nodeB.normal ? new THREE.Vector3(...nodeB.normal) : end.clone().normalize();
      const outDir = nA.add(nB).normalize();
      const lift = 2.8 + start.distanceTo(end) * 0.08;
      mid.addScaledVector(outDir, lift);

      const curve = new THREE.CatmullRomCurve3([start, mid, end]);
      const geometry = new THREE.TubeGeometry(curve, 32, 0.42, 6, false);
      const material = new THREE.ShaderMaterial({
        vertexShader: ARC_VERTEX_SHADER,
        fragmentShader: ARC_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uPhase: { value: idx * 0.13 },
          uOpacity: { value: 0.65 },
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
    const core = new THREE.SphereGeometry(1.25, 14, 14);
    const ring = new THREE.RingGeometry(1.9, 2.5, 24);
    const coreMat = new THREE.MeshBasicMaterial({
      color: '#DCE3EE',
      transparent: true,
      opacity: 0.82,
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
    const zAxis = new THREE.Vector3(0, 0, 1);
    return electrodes.map((node) => {
      const normal = node.normal
        ? new THREE.Vector3(...node.normal).normalize()
        : new THREE.Vector3(...node.position).normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(zAxis, normal);
      return [quat.x, quat.y, quat.z, quat.w] as [number, number, number, number];
    });
  }, [electrodes]);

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
    const inflateFade = 1.0 - Math.min(1, Math.max(0, (state.inflation - 0.15) / 0.5));

    if (nodeGroupRef.current) {
      nodeGroupRef.current.visible = state.showElectrodes && inflateFade > 0.04;
    }
    if (arcGroupRef.current) {
      arcGroupRef.current.visible = state.showSignalFlow && inflateFade > 0.04;
    }

    nodeGeometries.coreMat.opacity = 0.82 * inflateFade;
    nodeGeometries.ringMat.opacity = 0.34 * inflateFade;

    if (state.showSignalFlow && inflateFade > 0.04) {
      const arcTint =
        state.colormap === 'inferno'
          ? '#E0B29A'
          : state.colormap === 'crameri_vik'
            ? '#B7CBE0'
            : '#C9D3DC';
      const baseOpacity = state.preset === 'perturbation_delta' ? 0.78 : 0.62;
      for (let i = 0; i < arcAssets.length; i += 1) {
        const mat = arcAssets[i].material;
        mat.uniforms.uTime.value = t;
        mat.uniforms.uOpacity.value = baseOpacity * inflateFade;
        mat.uniforms.uColor.value.set(arcTint);
      }
    }

    if (state.showElectrodes && inflateFade > 0.04) {
      for (let i = 0; i < pulseRingRefs.current.length; i += 1) {
        const mesh = pulseRingRefs.current[i];
        if (!mesh) continue;
        const phase = i * 0.47;
        const pulse = reducedMotion ? 1.0 : 0.9 + 0.3 * (0.5 + 0.5 * Math.sin(t * 2.0 + phase));
        mesh.scale.setScalar(pulse);
      }
    }
  });

  return (
    <group>
      <group ref={nodeGroupRef}>
        {electrodes.map((node, index) => (
          <group key={node.label} position={node.position}>
            <mesh
              geometry={nodeGeometries.core}
              material={nodeGeometries.coreMat}
              renderOrder={1}
              raycast={() => null}
            />
            <mesh
              ref={(el) => {
                pulseRingRefs.current[index] = el;
              }}
              geometry={nodeGeometries.ring}
              material={nodeGeometries.ringMat}
              quaternion={nodeOrientations[index]}
              renderOrder={1}
              raycast={() => null}
            />
          </group>
        ))}
      </group>

      <group ref={arcGroupRef}>
        {arcAssets.map((asset) => (
          <mesh
            key={asset.id}
            geometry={asset.geometry}
            material={asset.material}
            renderOrder={1}
            raycast={() => null}
          />
        ))}
      </group>
    </group>
  );
}
