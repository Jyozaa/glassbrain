import { create } from 'zustand';
import type { ColormapName } from '@/lib/colormaps';
import type {
  CameraPreset,
  DisplayMode,
  FrequencyBand,
  InspectorTab,
  PresetId,
} from '@/types/brain';

/**
 * Non-reactive transient playback clock read and mutated inside Three.js `useFrame`
 * and a DOM-ref-only rAF loop in the transport dock. Zero React re-renders per frame.
 */
export const playbackClock = {
  time: 2.4,
  duration: 16.0,
  fps: 60,
  tick(deltaSeconds: number, playing: boolean): number {
    if (!playing) return this.time;
    const clamped = Math.min(Math.max(deltaSeconds, 0), 0.1);
    this.time = (this.time + clamped) % this.duration;
    return this.time;
  },
  seek(nextTime: number): number {
    if (!Number.isFinite(nextTime)) return this.time;
    const wrapped = ((nextTime % this.duration) + this.duration) % this.duration;
    this.time = nextTime >= this.duration ? this.duration : wrapped;
    return this.time;
  },
  reset(): void {
    this.time = 0;
    this.fps = 60;
  },
};

export interface BrainState {
  isPlaying: boolean;
  preset: PresetId;
  displayMode: DisplayMode;
  band: FrequencyBand;
  colormap: ColormapName;
  glassOpacity: number;
  inflation: number;
  threshold: number;
  smoothing: number;
  showSignalFlow: boolean;
  showElectrodes: boolean;
  showHindbrain: boolean;
  idleOrbit: boolean;
  cameraPreset: CameraPreset;
  cameraResetToken: number;
  inspectorOpen: boolean;
  inspectorTab: InspectorTab;
  hoveredRegionId: number | null;
  selectedRegionId: number | null;

  setPlaying: (playing: boolean) => void;
  togglePlaying: () => void;
  setPreset: (preset: PresetId) => void;
  setDisplayMode: (mode: DisplayMode) => void;
  setBand: (band: FrequencyBand) => void;
  setColormap: (colormap: ColormapName) => void;
  setGlassOpacity: (opacity: number) => void;
  setInflation: (inflation: number) => void;
  setThreshold: (threshold: number) => void;
  setSmoothing: (smoothing: number) => void;
  setShowSignalFlow: (show: boolean) => void;
  setShowElectrodes: (show: boolean) => void;
  setShowHindbrain: (show: boolean) => void;
  setIdleOrbit: (idle: boolean) => void;
  setCameraPreset: (preset: CameraPreset) => void;
  setInspectorOpen: (open: boolean) => void;
  toggleInspector: () => void;
  setInspectorTab: (tab: InspectorTab) => void;
  setHoveredRegionId: (id: number | null) => void;
  setSelectedRegionId: (id: number | null) => void;
  toggleSelectedRegionId: (id: number | null) => void;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export const useBrainStore = create<BrainState>((set) => ({
  isPlaying: true,
  preset: 'alpha_surge',
  displayMode: 'waves',
  band: 'alpha',
  colormap: 'cividis',
  glassOpacity: 0.24,
  inflation: 0.0,
  threshold: 0.16,
  smoothing: 0.48,
  showSignalFlow: true,
  showElectrodes: true,
  showHindbrain: true,
  idleOrbit: true,
  cameraPreset: 'isometric',
  cameraResetToken: 0,
  inspectorOpen: false,
  inspectorTab: 'view',
  hoveredRegionId: null,
  selectedRegionId: null,

  setPlaying: (isPlaying) => set({ isPlaying }),
  togglePlaying: () => set((s) => ({ isPlaying: !s.isPlaying })),
  setPreset: (preset) =>
    set(() =>
      preset === 'perturbation_delta'
        ? { preset, colormap: 'crameri_vik', band: 'beta', threshold: 0.14 }
        : { preset, colormap: 'cividis', band: 'alpha', threshold: 0.16 }
    ),
  setDisplayMode: (displayMode) => set({ displayMode }),
  setBand: (band) => set({ band }),
  setColormap: (colormap) => set({ colormap }),
  setGlassOpacity: (glassOpacity) => set({ glassOpacity: clamp01(glassOpacity) }),
  setInflation: (inflation) => set({ inflation: clamp01(inflation) }),
  setThreshold: (threshold) => set({ threshold: clamp01(threshold) }),
  setSmoothing: (smoothing) => set({ smoothing: clamp01(smoothing) }),
  setShowSignalFlow: (showSignalFlow) => set({ showSignalFlow }),
  setShowElectrodes: (showElectrodes) => set({ showElectrodes }),
  setShowHindbrain: (showHindbrain) => set({ showHindbrain }),
  setIdleOrbit: (idleOrbit) => set({ idleOrbit }),
  setCameraPreset: (cameraPreset) =>
    set((s) => ({ cameraPreset, cameraResetToken: s.cameraResetToken + 1 })),
  setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
  toggleInspector: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  setHoveredRegionId: (id) =>
    set((s) => (s.hoveredRegionId === id ? s : { hoveredRegionId: id })),
  setSelectedRegionId: (selectedRegionId) => set({ selectedRegionId }),
  toggleSelectedRegionId: (id) =>
    set((s) => ({
      selectedRegionId: id === null || s.selectedRegionId === id ? null : id,
    })),
}));
