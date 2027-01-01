import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useBrainStore } from '@/store/useBrainStore';
import type { CameraPreset, InspectorTab } from '@/types/brain';

const SPRING = { type: 'spring', stiffness: 340, damping: 34, mass: 0.9 } as const;

const TABS: Array<{ id: InspectorTab; label: string }> = [
  { id: 'view', label: 'View' },
  { id: 'anatomy', label: 'Anatomy' },
  { id: 'lab', label: 'Lab' },
];

const CAMERA_VIEWS: Array<{ id: CameraPreset; label: string; keyHint: string }> = [
  { id: 'isometric', label: 'Isometric', keyHint: '1' },
  { id: 'axial', label: 'Axial', keyHint: '2' },
  { id: 'sagittal', label: 'Sagittal', keyHint: '3' },
  { id: 'coronal', label: 'Coronal', keyHint: '4' },
];

interface ToggleRowProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

function ToggleRow({ label, description, checked, onChange }: ToggleRowProps) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div>
        <p className="text-[12px] text-[#E6EAF0]">{label}</p>
        {description && <p className="text-[10px] text-[#8A94A6]">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-[18px] w-8 shrink-0 rounded-full transition-colors ${
          checked ? 'bg-[#DCE3EE]/90' : 'bg-[#252C38]'
        }`}
      >
        <span
          className={`block h-3.5 w-3.5 rounded-full transition-transform ${
            checked ? 'translate-x-[16px] bg-[#0B0D10]' : 'translate-x-[2px] bg-[#8A94A6]'
          }`}
        />
      </button>
    </div>
  );
}

interface SliderRowProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (next: number) => void;
  format?: (val: number) => string;
}

function SliderRow({
  label,
  value,
  min = 0,
  max = 1,
  step = 0.01,
  onChange,
  format = (v) => v.toFixed(2),
}: SliderRowProps) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <label className="text-[11px] text-[#CBD3DF]">{label}</label>
        <span className="font-mono text-[11px] text-[#8A94A6] tabular-nums">{format(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number.parseFloat(e.target.value))}
        className="gb-slider"
      />
    </div>
  );
}

export function InspectorDrawer() {
  const open = useBrainStore((s) => s.inspectorOpen);
  const setOpen = useBrainStore((s) => s.setInspectorOpen);
  const tab = useBrainStore((s) => s.inspectorTab);
  const setTab = useBrainStore((s) => s.setInspectorTab);

  const glassOpacity = useBrainStore((s) => s.glassOpacity);
  const setGlassOpacity = useBrainStore((s) => s.setGlassOpacity);
  const displayMode = useBrainStore((s) => s.displayMode);
  const setDisplayMode = useBrainStore((s) => s.setDisplayMode);
  const inflation = useBrainStore((s) => s.inflation);
  const setInflation = useBrainStore((s) => s.setInflation);
  const threshold = useBrainStore((s) => s.threshold);
  const setThreshold = useBrainStore((s) => s.setThreshold);
  const smoothing = useBrainStore((s) => s.smoothing);
  const setSmoothing = useBrainStore((s) => s.setSmoothing);
  const showSignalFlow = useBrainStore((s) => s.showSignalFlow);
  const setShowSignalFlow = useBrainStore((s) => s.setShowSignalFlow);
  const showElectrodes = useBrainStore((s) => s.showElectrodes);
  const setShowElectrodes = useBrainStore((s) => s.setShowElectrodes);
  const showHindbrain = useBrainStore((s) => s.showHindbrain);
  const setShowHindbrain = useBrainStore((s) => s.setShowHindbrain);
  const idleOrbit = useBrainStore((s) => s.idleOrbit);
  const setIdleOrbit = useBrainStore((s) => s.setIdleOrbit);
  const cameraPreset = useBrainStore((s) => s.cameraPreset);
  const setCameraPreset = useBrainStore((s) => s.setCameraPreset);
  const setPreset = useBrainStore((s) => s.setPreset);

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          key="inspector-drawer"
          aria-label="Inspector Drawer"
          initial={{ x: 316, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 316, opacity: 0 }}
          transition={SPRING}
          className="surface-float fixed right-3 top-13 bottom-24 z-30 flex w-[300px] flex-col overflow-hidden rounded-lg"
        >
          {/* Header + Tabs */}
          <div className="flex items-center justify-between border-b border-white/[0.075] px-3 py-2">
            <div role="tablist" aria-label="Inspector sections" className="flex items-center gap-1">
              {TABS.map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(item.id)}
                    className={`relative rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                      active ? 'text-[#E6EAF0]' : 'text-[#8A94A6] hover:text-[#CBD3DF]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="inspector-tab-bg"
                        transition={SPRING}
                        className="absolute inset-0 rounded bg-[#191E26] ring-1 ring-white/[0.08]"
                      />
                    )}
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close Inspector"
              className="rounded p-1 text-[#8A94A6] transition-colors hover:bg-[#191E26] hover:text-[#E6EAF0]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 space-y-4 overflow-y-auto px-3.5 py-3">
            {tab === 'view' && (
              <>
                <section className="space-y-2">
                  <h3 className="font-mono text-[10px] tracking-[0.06em] text-[#8A94A6] uppercase">
                    Camera View
                  </h3>
                  <div className="grid grid-cols-2 gap-1.5">
                    {CAMERA_VIEWS.map((view) => {
                      const active = cameraPreset === view.id;
                      return (
                        <button
                          key={view.id}
                          type="button"
                          onClick={() => setCameraPreset(view.id)}
                          className={`flex items-center justify-between rounded border px-2.5 py-1.5 text-[11px] transition-colors ${
                            active
                              ? 'border-white/[0.16] bg-[#191E26] text-[#E6EAF0]'
                              : 'border-white/[0.06] bg-[#0B0D10]/40 text-[#8A94A6] hover:text-[#E6EAF0]'
                          }`}
                        >
                          <span>{view.label}</span>
                          <kbd className="font-mono text-[9px] text-[#8A94A6]">{view.keyHint}</kbd>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="space-y-3 border-t border-white/[0.06] pt-3.5">
                  <h3 className="font-mono text-[10px] tracking-[0.06em] text-[#8A94A6] uppercase">
                    Cortical Optics
                  </h3>
                  <div
                    role="group"
                    aria-label="Cortical display mode"
                    className="grid grid-cols-2 rounded-md bg-[#0B0D10]/70 p-0.5 ring-1 ring-white/[0.06]"
                  >
                    {(['waves', 'segments'] as const).map((mode) => {
                      const active = displayMode === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setDisplayMode(mode)}
                          aria-pressed={active}
                          className={`relative rounded-[4px] py-1 text-[11px] font-medium transition-colors ${
                            active ? 'text-[#E6EAF0]' : 'text-[#8A94A6] hover:text-[#CBD3DF]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="inspector-display-mode"
                              transition={SPRING}
                              className="absolute inset-0 rounded-[4px] bg-[#191E26] ring-1 ring-white/[0.09]"
                            />
                          )}
                          <span className="relative z-10">
                            {mode === 'waves' ? 'Waves' : 'Segments'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="space-y-1">
                    <SliderRow
                      label="Cortical Inflation"
                      value={inflation}
                      onChange={setInflation}
                      format={(v) => `${Math.round(v * 100)}%`}
                    />
                    <div className="flex items-center justify-between font-mono text-[9px] text-[#8A94A6]/80">
                      <span>Pial</span>
                      <span>Inflated</span>
                    </div>
                  </div>
                  <SliderRow
                    label="Glass Shell Opacity"
                    value={glassOpacity}
                    max={0.75}
                    onChange={setGlassOpacity}
                  />
                  <SliderRow
                    label="Activation Threshold"
                    value={threshold}
                    max={0.85}
                    onChange={setThreshold}
                  />
                  <SliderRow
                    label="Spatial Smoothing"
                    value={smoothing}
                    onChange={setSmoothing}
                  />
                </section>

                <section className="space-y-1 border-t border-white/[0.06] pt-3.5">
                  <h3 className="mb-1.5 font-mono text-[10px] tracking-[0.06em] text-[#8A94A6] uppercase">
                    Overlays & Motion
                  </h3>
                  <ToggleRow
                    label="Flow Motion"
                    description="Traveling signal arcs between sensors"
                    checked={showSignalFlow}
                    onChange={setShowSignalFlow}
                  />
                  <ToggleRow
                    label="10–20 Sensors"
                    description="32-channel scalp montage (fsaverage)"
                    checked={showElectrodes}
                    onChange={setShowElectrodes}
                  />
                  <ToggleRow
                    label="Cerebellum & Brainstem"
                    description="Matte hindbrain landmarks (aparc+aseg)"
                    checked={showHindbrain}
                    onChange={setShowHindbrain}
                  />
                  <ToggleRow
                    label="Idle Drift"
                    description="Slow orbital rotation when untouched"
                    checked={idleOrbit}
                    onChange={setIdleOrbit}
                  />
                </section>
              </>
            )}

            {tab === 'anatomy' && (
              <div className="space-y-3.5">
                <section className="rounded-md border border-white/[0.07] bg-[#0B0D10]/55 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] tracking-[0.06em] text-[#8A94A6] uppercase">
                      Coordinate Frame
                    </span>
                    <span className="font-mono text-[11px] text-[#E6EAF0]">SurfaceRAS</span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-2.5 font-mono text-[11px]">
                    <div>
                      <p className="text-[10px] text-[#8A94A6]">Mesh Source</p>
                      <p className="text-[#E6EAF0]">fsaverage5 (ico5)</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#8A94A6]">Electrodes</p>
                      <p className="text-[#E6EAF0] tabular-nums">32 (10–20)</p>
                    </div>
                    <div className="col-span-2">
                      <p className="text-[10px] text-[#8A94A6]">Topology</p>
                      <p className="text-[#E6EAF0] tabular-nums">
                        20,484 verts · 40,960 tris · 68 DK regions
                      </p>
                    </div>
                  </div>
                </section>

                <section className="rounded-md border border-white/[0.07] bg-[#191E26]/50 p-3">
                  <p className="font-mono text-[10px] tracking-[0.05em] text-[#8A94A6] uppercase">
                    Phase 2 · Planned
                  </p>
                  <p className="mt-1 text-[12px] font-medium text-[#E6EAF0]">
                    fsaverage BEM & MNE Parity
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#8A94A6]">
                    Drops in exact FreeSurfer pial and inflated binary meshes exported from
                    MNE-Python with 3-shell BEM leadfields (&lt; 1e-5 relative L2 error).
                  </p>
                </section>

                <section className="rounded-md border border-white/[0.07] bg-[#191E26]/50 p-3">
                  <p className="font-mono text-[10px] tracking-[0.05em] text-[#8A94A6] uppercase">
                    Phase 3 · Planned
                  </p>
                  <p className="mt-1 text-[12px] font-medium text-[#E6EAF0]">
                    NiiVue MRI & Brainchop Core
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#8A94A6]">
                    Linked 2D/3D NIfTI inspection with client-side 18-class segmentation via
                    WebGPU/WebGL2/threaded WASM (COOP/COEP active).
                  </p>
                </section>
              </div>
            )}

            {tab === 'lab' && (
              <div className="space-y-3.5">
                <section className="rounded-md border border-white/[0.07] bg-[#191E26]/50 p-3">
                  <p className="font-mono text-[10px] tracking-[0.05em] text-[#8A94A6] uppercase">
                    Phase 5 · Planned
                  </p>
                  <p className="mt-1 text-[12px] font-medium text-[#E6EAF0]">
                    Perturbation & Dropout Lab
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#8A94A6]">
                    Interactive conductivity sensitivity (4.5–16.8 mm scalp EEG bounds),
                    channel-dropout tests, and 4-ch vs 32-ch underdetermined failure-mode
                    comparisons.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPreset('perturbation_delta')}
                    className="mt-3 w-full rounded border border-white/[0.1] bg-[#12151B] px-2.5 py-1.5 text-[11px] font-medium text-[#E6EAF0] transition-colors hover:bg-[#1E242E]"
                  >
                    Load Perturbation Preview
                  </button>
                </section>

                <p className="px-0.5 text-[10px] leading-relaxed text-[#8A94A6]">
                  Research & educational visualization only. Not a clinical diagnostic device.
                  Homogeneous 3-shell BEM models cannot represent focal lesion conductivity
                  anisotropy (FEM scope).
                </p>
              </div>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
