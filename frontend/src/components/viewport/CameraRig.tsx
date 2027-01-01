import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { useBrainStore } from '@/store/useBrainStore';
import type { CameraPreset } from '@/types/brain';

const PRESET_POSITIONS: Record<CameraPreset, THREE.Vector3> = {
  // 3/4 front view showcasing nose, brow, brain, hindbrain & smooth neck fade
  isometric: new THREE.Vector3(3.25, 0.82, -3.25),
  axial: new THREE.Vector3(0.0, 4.65, 0.02),
  sagittal: new THREE.Vector3(4.85, -0.15, 0.0),
  coronal: new THREE.Vector3(0.0, -0.10, -4.85),
};

const TARGET_ORIGIN = new THREE.Vector3(0, -0.34, 0);

interface CameraRigProps {
  reducedMotion: boolean;
}

export function CameraRig({ reducedMotion }: CameraRigProps) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();

  const desiredPosRef = useRef<THREE.Vector3 | null>(null);
  const lastTokenRef = useRef<number>(useBrainStore.getState().cameraResetToken);
  const isUserDraggingRef = useRef<boolean>(false);
  const tempOffsetRef = useRef<THREE.Vector3>(new THREE.Vector3());

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.target.copy(TARGET_ORIGIN);
    controls.update();
  }, []);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;

    const state = useBrainStore.getState();

    // Detect explicit camera preset button / keyboard shortcut press
    if (state.cameraResetToken !== lastTokenRef.current) {
      lastTokenRef.current = state.cameraResetToken;
      desiredPosRef.current = PRESET_POSITIONS[state.cameraPreset].clone();
    }

    const dt = Math.min(delta, 0.1);

    if (desiredPosRef.current) {
      const alpha = reducedMotion ? 1.0 : 1.0 - Math.exp(-6.5 * dt);
      camera.position.lerp(desiredPosRef.current, alpha);
      controls.target.lerp(TARGET_ORIGIN, alpha);
      if (camera.position.distanceTo(desiredPosRef.current) < 0.01) {
        camera.position.copy(desiredPosRef.current);
        desiredPosRef.current = null;
      }
      controls.update();
      return;
    }

    // Subtle idle orbital drift when playing & untouched
    if (state.idleOrbit && state.isPlaying && !isUserDraggingRef.current && !reducedMotion) {
      const offset = tempOffsetRef.current.copy(camera.position).sub(controls.target);
      const angle = 0.045 * dt;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const nx = offset.x * cosA - offset.z * sinA;
      const nz = offset.x * sinA + offset.z * cosA;
      offset.x = nx;
      offset.z = nz;
      camera.position.copy(controls.target).add(offset);
      controls.update();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.06}
      enablePan={false}
      minDistance={2.4}
      maxDistance={8.5}
      onStart={() => {
        isUserDraggingRef.current = true;
        desiredPosRef.current = null;
      }}
      onEnd={() => {
        isUserDraggingRef.current = false;
      }}
    />
  );
}
