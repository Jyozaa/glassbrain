import { Component, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { loadAnatomy, type LoadedAnatomy } from '@/lib/anatomyLoader';
import { buildColormapTexture, type ColormapName } from '@/lib/colormaps';
import { playbackClock, useBrainStore } from '@/store/useBrainStore';
import {
  BAND_INDEX,
  MM_TO_SCENE,
  RAS_TO_THREE_ROTATION,
} from '@/types/brain';
import { createCorticalMaterial } from './corticalShader';
import { createGlassShellMaterial } from './glassShellShader';
import { SignalFlowLayer } from './SignalFlowLayer';
import { CameraRig } from './CameraRig';

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

interface BrainRigProps {
  anatomy: LoadedAnatomy;
  reducedMotion: boolean;
}

function BrainRig({ anatomy, reducedMotion }: BrainRigProps) {
  const corticalGeometry = useMemo(() => {
    const c = anatomy.cortex;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(c.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(c.normals, 3));
    geo.setAttribute(
      'aInflatedPosition',
      new THREE.BufferAttribute(c.inflatedPositions ?? c.positions, 3)
    );
    geo.setAttribute(
      'aInflatedNormal',
      new THREE.BufferAttribute(c.inflatedNormals ?? c.normals, 3)
    );
    geo.setAttribute('aCurv', new THREE.BufferAttribute(c.curvature ?? c.sulcalDepth, 1));
    geo.setAttribute('aSulc', new THREE.BufferAttribute(c.sulcalDepth, 1));
    geo.setAttribute('aActivation', new THREE.BufferAttribute(c.activations, 1));
    geo.setIndex(new THREE.BufferAttribute(c.indices, 1));
    geo.computeBoundingSphere();
    return geo;
  }, [anatomy]);

  const shellGeometry = useMemo(() => {
    const h = anatomy.headShell;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(h.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(h.normals, 3));
    geo.setIndex(new THREE.BufferAttribute(h.indices, 1));
    geo.computeBoundingSphere();
    return geo;
  }, [anatomy]);

  const colormapTextures = useMemo<Record<ColormapName, THREE.DataTexture>>(
    () => ({
      cividis: buildColormapTexture('cividis'),
      inferno: buildColormapTexture('inferno'),
      crameri_vik: buildColormapTexture('crameri_vik'),
    }),
    []
  );

  const corticalMaterial = useMemo(() => {
    const mat = createCorticalMaterial(colormapTextures.cividis);
    const offset = anatomy.cortex.centerOffsetMm ?? [0, 0, 0];
    mat.uniforms.uCenterOffsetMm.value.set(offset[0], offset[1], offset[2]);
    return mat;
  }, [colormapTextures, anatomy]);

  const glassMaterial = useMemo(() => createGlassShellMaterial(0.24), []);

  useEffect(() => {
    return () => {
      corticalGeometry.dispose();
      shellGeometry.dispose();
      corticalMaterial.dispose();
      glassMaterial.dispose();
      colormapTextures.cividis.dispose();
      colormapTextures.inferno.dispose();
      colormapTextures.crameri_vik.dispose();
    };
  }, [corticalGeometry, shellGeometry, corticalMaterial, glassMaterial, colormapTextures]);

  // Zero-re-render GPU uniform driver
  useFrame((_, delta) => {
    const state = useBrainStore.getState();
    const t = playbackClock.tick(delta, state.isPlaying && !reducedMotion);

    const uniforms = corticalMaterial.uniforms;
    uniforms.uColormap.value = colormapTextures[state.colormap];
    uniforms.uTime.value = t;
    uniforms.uBandIndex.value = BAND_INDEX[state.band];
    uniforms.uThreshold.value = state.threshold;
    uniforms.uSmoothing.value = state.smoothing;
    uniforms.uSignedMode.value = state.colormap === 'crameri_vik' ? 1.0 : 0.0;
    uniforms.uPresetMode.value = state.preset === 'perturbation_delta' ? 1.0 : 0.0;
    uniforms.uInflation.value = state.inflation;

    glassMaterial.uniforms.uOpacity.value = state.glassOpacity;
    glassMaterial.uniforms.uInflation.value = state.inflation;
  });

  return (
    <group rotation={RAS_TO_THREE_ROTATION} scale={MM_TO_SCENE}>
      <mesh geometry={corticalGeometry} material={corticalMaterial} />
      <mesh geometry={shellGeometry} material={glassMaterial} renderOrder={2} />
      <SignalFlowLayer electrodes={anatomy.electrodes} reducedMotion={reducedMotion} />
    </group>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class CanvasErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#0B0D10] p-8 text-center">
          <div className="max-w-sm rounded-lg border border-white/10 bg-[#12151B] p-6">
            <p className="text-sm font-medium text-[#E6EAF0]">WebGL2 Viewport Unavailable</p>
            <p className="mt-2 text-xs leading-relaxed text-[#8A94A6]">
              Hardware-accelerated WebGL2 rendering could not be initialized in this browser context.
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function GlassBrainScene() {
  const reducedMotion = usePrefersReducedMotion();
  const [contextLost, setContextLost] = useState(false);
  const [anatomy, setAnatomy] = useState<LoadedAnatomy | null>(null);

  useEffect(() => {
    let active = true;
    loadAnatomy().then((loaded) => {
      if (active) setAnatomy(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="relative h-full w-full bg-[#0B0D10]">
      <CanvasErrorBoundary>
        {contextLost ? (
          <div className="flex h-full w-full items-center justify-center p-6 text-center">
            <div className="max-w-sm rounded-lg border border-white/10 bg-[#12151B] p-6">
              <p className="text-sm font-medium text-[#E6EAF0]">WebGL Context Lost</p>
              <p className="mt-2 text-xs text-[#8A94A6]">
                Graphics context was interrupted. Reload the page to restore the 3D viewport.
              </p>
            </div>
          </div>
        ) : (
          <Canvas
            dpr={[1, 2]}
            camera={{ position: [3.15, 1.42, 2.7], fov: 36, near: 0.1, far: 50 }}
            gl={{
              antialias: true,
              powerPreference: 'high-performance',
              alpha: false,
            }}
            onCreated={({ gl }) => {
              const canvas = gl.domElement;
              const onLost = (e: Event) => {
                e.preventDefault();
                setContextLost(true);
              };
              const onRestored = () => setContextLost(false);
              canvas.addEventListener('webglcontextlost', onLost, false);
              canvas.addEventListener('webglcontextrestored', onRestored, false);
            }}
          >
            <color attach="background" args={['#0B0D10']} />
            {anatomy && <BrainRig anatomy={anatomy} reducedMotion={reducedMotion} />}
            <CameraRig reducedMotion={reducedMotion} />
          </Canvas>
        )}
      </CanvasErrorBoundary>
      {!anatomy && !contextLost && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="font-mono text-[11px] tracking-[0.04em] text-[#8A94A6]">
            Loading fsaverage5…
          </span>
        </div>
      )}
    </div>
  );
}
