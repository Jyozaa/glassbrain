import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import { motion } from 'motion/react';
import { useBrainStore } from '@/store/useBrainStore';
import type { PresetId } from '@/types/brain';

const SPRING = { type: 'spring', stiffness: 340, damping: 34, mass: 0.9 } as const;

const PRESETS: Array<{ id: PresetId; label: string }> = [
  { id: 'alpha_surge', label: 'Alpha Surge Preview' },
  { id: 'perturbation_delta', label: 'Perturbation Preview' },
];

export function TopBar() {
  const preset = useBrainStore((s) => s.preset);
  const setPreset = useBrainStore((s) => s.setPreset);
  const inspectorOpen = useBrainStore((s) => s.inspectorOpen);
  const toggleInspector = useBrainStore((s) => s.toggleInspector);

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex h-11 items-center justify-between px-4">
      {/* Left: Quiet wordmark + Phase 1 mesh status */}
      <div className="pointer-events-auto flex items-center gap-2.5">
        <div className="flex items-center gap-2">
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
            className="text-[#DCE3EE]"
          >
            <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1" />
            <path
              d="M8 2.2V13.8"
              stroke="currentColor"
              strokeOpacity="0.35"
              strokeWidth="0.9"
            />
            <ellipse
              cx="5.6"
              cy="8"
              rx="1.9"
              ry="3.6"
              stroke="currentColor"
              strokeOpacity="0.88"
              strokeWidth="1"
            />
            <ellipse
              cx="10.4"
              cy="8"
              rx="1.9"
              ry="3.6"
              stroke="currentColor"
              strokeOpacity="0.88"
              strokeWidth="1"
            />
          </svg>
          <span className="text-[13px] font-semibold tracking-[-0.01em] text-[#E6EAF0]">
            GlassBrain
          </span>
        </div>

        <span className="hidden items-center rounded border border-white/[0.08] bg-[#12151B]/80 px-1.5 py-0.5 font-mono text-[10px] tracking-[0.02em] text-[#8A94A6] sm:inline-flex">
          fsaverage5 · 68 Regions
        </span>
      </div>

      {/* Center: Single quiet preset selector pill */}
      <nav
        aria-label="Simulation preview presets"
        className="surface-float pointer-events-auto flex items-center rounded-md p-0.5"
      >
        {PRESETS.map((item) => {
          const active = preset === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setPreset(item.id)}
              aria-pressed={active}
              className={`relative rounded-[4px] px-2.5 py-1 text-[11px] font-medium transition-colors ${
                active ? 'text-[#E6EAF0]' : 'text-[#8A94A6] hover:text-[#CBD3DF]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="topbar-preset-pill"
                  transition={SPRING}
                  className="absolute inset-0 rounded-[4px] bg-[#191E26] ring-1 ring-white/[0.09]"
                />
              )}
              <span className="relative z-10">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Inspector drawer toggle */}
      <div className="pointer-events-auto">
        <button
          type="button"
          onClick={toggleInspector}
          aria-expanded={inspectorOpen}
          aria-label="Toggle Inspector Drawer"
          className="surface-float flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium text-[#CBD3DF] transition-colors hover:bg-[#191E26] hover:text-[#E6EAF0]"
        >
          {inspectorOpen ? (
            <PanelRightClose className="h-3.5 w-3.5 text-[#DCE3EE]" />
          ) : (
            <PanelRightOpen className="h-3.5 w-3.5 text-[#8A94A6]" />
          )}
          <span className="hidden sm:inline">Inspector</span>
          <kbd className="ml-0.5 hidden rounded border border-white/[0.08] px-1 font-mono text-[9px] text-[#8A94A6] sm:inline">
            I
          </kbd>
        </button>
      </div>
    </header>
  );
}
