import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { loadAnatomy, type LoadedAnatomy } from '@/lib/anatomyLoader';
import { buildColormapTexture, type ColormapName } from '@/lib/colormaps';
import { playbackClock, useBrainStore } from '@/store/useBrainStore';
import {
  BAND_INDEX,
  MM_TO_SCENE,
  RAS_TO_THREE_ROTATION,
  type AtlasRegion,
} from '@/types/brain';
import {
  buildAtlasPaletteTexture,
  createCorticalMaterial,
  createHindbrainMaterial,
} from './corticalShader';
import {
  createGlassDepthPrePassMaterial,
  createGlassShellMaterial,
} from './glassShellShader';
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

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface BrainRigProps {
  anatomy: LoadedAnatomy;
  reducedMotion: boolean;
}

function BrainRig({ anatomy, reducedMotion }: BrainRigProps) {
  const hindbrainGroupRef = useRef<THREE.Group | null>(null);
  const glassGroupRef = useRef<THREE.Group | null>(null);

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

    const regionIds = new Float32Array(c.vertexCount);
    if (c.aparcLabels) {
      for (let i = 0; i < c.vertexCount; i += 1) {
        regionIds[i] = c.aparcLabels[i];
      }
    }
    geo.setAttribute('aRegionId', new THREE.BufferAttribute(regionIds, 1));
    geo.setAttribute(
      'aRegionBorder',
      new THREE.BufferAttribute(c.regionBorder ?? new Float32Array(c.vertexCount), 1)
    );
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

  const cerebellumGeometry = useMemo(() => {
    if (!anatomy.cerebellum) return null;
    const cb = anatomy.cerebellum;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(cb.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(cb.normals, 3));
    geo.setIndex(new THREE.BufferAttribute(cb.indices, 1));
    geo.computeBoundingSphere();
    return geo;
  }, [anatomy]);

  const brainstemGeometry = useMemo(() => {
    if (!anatomy.brainstem) return null;
    const bs = anatomy.brainstem;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(bs.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(bs.normals, 3));
    geo.setIndex(new THREE.BufferAttribute(bs.indices, 1));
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

  const atlasPaletteTexture = useMemo(
    () => buildAtlasPaletteTexture(anatomy.atlas),
    [anatomy.atlas]
  );

  const corticalMaterial = useMemo(() => {
    const mat = createCorticalMaterial(colormapTextures.cividis, atlasPaletteTexture);
    const offset = anatomy.cortex.centerOffsetMm ?? [0, 0, 0];
    mat.uniforms.uCenterOffsetMm.value.set(offset[0], offset[1], offset[2]);
    return mat;
  }, [colormapTextures, atlasPaletteTexture, anatomy]);

  const glassDepthMaterial = useMemo(
    () => createGlassDepthPrePassMaterial(anatomy.headShell.neckFadeRange),
    [anatomy.headShell.neckFadeRange]
  );

  const glassMaterial = useMemo(
    () => createGlassShellMaterial(0.24, anatomy.headShell.neckFadeRange),
    [anatomy.headShell.neckFadeRange]
  );

  const hindbrainMaterial = useMemo(() => createHindbrainMaterial(), []);

  useEffect(() => {
    return () => {
      corticalGeometry.dispose();
      shellGeometry.dispose();
      cerebellumGeometry?.dispose();
      brainstemGeometry?.dispose();
      corticalMaterial.dispose();
      glassDepthMaterial.dispose();
      glassMaterial.dispose();
      hindbrainMaterial.dispose();
      atlasPaletteTexture.dispose();
      colormapTextures.cividis.dispose();
      colormapTextures.inferno.dispose();
      colormapTextures.crameri_vik.dispose();
    };
  }, [
    corticalGeometry,
    shellGeometry,
    cerebellumGeometry,
    brainstemGeometry,
    corticalMaterial,
    glassDepthMaterial,
    glassMaterial,
    hindbrainMaterial,
    atlasPaletteTexture,
    colormapTextures,
  ]);

  const resolveRegionId = useCallback(
    (event: ThreeEvent<PointerEvent | MouseEvent>): number | null => {
      const labels = anatomy.cortex.aparcLabels;
      if (!labels || !event.face) return null;
      const state = useBrainStore.getState();
      if (state.inflation > 0.08) return null;
      const rid = labels[event.face.a];
      return rid > 0 ? rid : null;
    },
    [anatomy.cortex.aparcLabels]
  );

  const handlePointerMove = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      const rid = resolveRegionId(event);
      useBrainStore.getState().setHoveredRegionId(rid);
      document.body.style.cursor = rid !== null ? 'pointer' : 'auto';
    },
    [resolveRegionId]
  );

  const handlePointerOut = useCallback(() => {
    useBrainStore.getState().setHoveredRegionId(null);
    document.body.style.cursor = 'auto';
  }, []);

  const handleClick = useCallback(
    (event: ThreeEvent<MouseEvent>) => {
      if (event.delta > 4) return;
      event.stopPropagation();
      const rid = resolveRegionId(event);
      if (rid !== null) {
        useBrainStore.getState().toggleSelectedRegionId(rid);
      }
    },
    [resolveRegionId]
  );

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
    uniforms.uDisplayMode.value = state.displayMode === 'segments' ? 1.0 : 0.0;
    uniforms.uHoveredRegion.value = state.hoveredRegionId ?? -1.0;
    uniforms.uSelectedRegion.value = state.selectedRegionId ?? -1.0;

    glassMaterial.uniforms.uOpacity.value = state.glassOpacity;
    glassMaterial.uniforms.uInflation.value = state.inflation;

    // Disable both glass depth pre-pass and crystal pass once inflated past 0.55
    if (glassGroupRef.current) {
      glassGroupRef.current.visible = state.inflation < 0.55 && state.glassOpacity > 0.005;
    }

    // Fade hindbrain structures smoothly before inflated cortex reaches them
    const hbOpacity = 1.0 - smoothstep(0.0, 0.35, state.inflation);
    hindbrainMaterial.uniforms.uOpacity.value = hbOpacity;
    hindbrainMaterial.transparent = hbOpacity < 0.99;
    hindbrainMaterial.depthWrite = hbOpacity > 0.92;
    if (hindbrainGroupRef.current) {
      hindbrainGroupRef.current.visible = state.showHindbrain && hbOpacity > 0.01;
    }
  });

  return (
    <group rotation={RAS_TO_THREE_ROTATION} scale={MM_TO_SCENE}>
      {/* renderOrder 0: opaque fsaverage5 cortex, cerebellum, brainstem */}
      <mesh
        geometry={corticalGeometry}
        material={corticalMaterial}
        renderOrder={0}
        onPointerMove={handlePointerMove}
        onPointerOut={handlePointerOut}
        onClick={handleClick}
      />

      <group ref={hindbrainGroupRef}>
        {cerebellumGeometry && (
          <mesh
            geometry={cerebellumGeometry}
            material={hindbrainMaterial}
            renderOrder={0}
            raycast={() => null}
          />
        )}
        {brainstemGeometry && (
          <mesh
            geometry={brainstemGeometry}
            material={hindbrainMaterial}
            renderOrder={0}
            raycast={() => null}
          />
        )}
      </group>

      {/* renderOrder 1: scalp electrodes & signal flow arcs */}
      <SignalFlowLayer electrodes={anatomy.electrodes} reducedMotion={reducedMotion} />

      {/* renderOrder 2 & 3: two-pass crystal glass mannequin (depth pre-pass + Fresnel pass) */}
      <group ref={glassGroupRef}>
        <mesh
          geometry={shellGeometry}
          material={glassDepthMaterial}
          renderOrder={2}
          raycast={() => null}
        />
        <mesh
          geometry={shellGeometry}
          material={glassMaterial}
          renderOrder={3}
          raycast={() => null}
        />
      </group>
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

interface GlassBrainSceneProps {
  onAtlasLoaded?: (atlasById: Map<number, AtlasRegion>) => void;
}

export function GlassBrainScene({ onAtlasLoaded }: GlassBrainSceneProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [contextLost, setContextLost] = useState(false);
  const [anatomy, setAnatomy] = useState<LoadedAnatomy | null>(null);

  useEffect(() => {
    let active = true;
    loadAnatomy().then((loaded) => {
      if (!active) return;
      setAnatomy(loaded);
      onAtlasLoaded?.(loaded.atlasById);
    });
    return () => {
      active = false;
    };
  }, [onAtlasLoaded]);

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
            camera={{ position: [3.25, 0.82, -3.25], fov: 36, near: 0.1, far: 50 }}
            gl={{
              antialias: true,
              powerPreference: 'high-performance',
              alpha: false,
            }}
            onPointerMissed={() => {
              useBrainStore.getState().setSelectedRegionId(null);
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
