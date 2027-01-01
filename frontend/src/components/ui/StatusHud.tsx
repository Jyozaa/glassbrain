import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { playbackClock, useBrainStore } from '@/store/useBrainStore';
import type { AtlasRegion } from '@/types/brain';

interface StatusHudProps {
  atlasById?: Map<number, AtlasRegion>;
}

export function StatusHud({ atlasById }: StatusHudProps) {
  const fpsRef = useRef<HTMLSpanElement | null>(null);
  const hoveredRegionId = useBrainStore((s) => s.hoveredRegionId);
  const selectedRegionId = useBrainStore((s) => s.selectedRegionId);
  const setSelectedRegionId = useBrainStore((s) => s.setSelectedRegionId);

  const activeId = hoveredRegionId ?? selectedRegionId;
  const activeRegion = activeId !== null ? atlasById?.get(activeId) : undefined;
  const isLocked = hoveredRegionId === null && selectedRegionId !== null;

  // Low-overhead DOM-ref FPS sampler (zero React re-renders)
  useEffect(() => {
    let rafId = 0;
    let frames = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      frames += 1;
      const elapsed = now - lastTime;
      if (elapsed >= 500) {
        const fps = Math.round((frames * 1000) / elapsed);
        playbackClock.fps = fps;
        if (fpsRef.current) {
          fpsRef.current.textContent = `${String(fps).padStart(2, ' ')} FPS`;
        }
        frames = 0;
        lastTime = now;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <>
      {/* Subtle floating cortical region callout (appears only on hover/click) */}
      <AnimatePresence>
        {activeRegion && (
          <motion.div
            key={`region-${activeRegion.id}`}
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="surface-float fixed left-4 top-13 z-20 flex items-center gap-2 rounded-md px-2.5 py-1.5"
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full ring-1 ring-white/20"
              style={{ backgroundColor: activeRegion.color }}
            />
            <span className="text-[12px] font-medium text-[#E6EAF0]">{activeRegion.name}</span>
            <span className="text-[10px] text-[#8A94A6]">
              · {activeRegion.lobe} {activeRegion.lobe === 'Insula' || activeRegion.lobe === 'Medial' ? '' : 'Lobe'}
            </span>
            {isLocked && (
              <button
                type="button"
                aria-label="Clear selected region"
                onClick={() => setSelectedRegionId(null)}
                className="ml-0.5 rounded p-0.5 text-[#8A94A6] transition-colors hover:bg-[#191E26] hover:text-[#E6EAF0]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom-left quiet monospace telemetry */}
      <div className="pointer-events-none fixed bottom-5 left-4 z-20 hidden items-center gap-2 rounded-md px-2 py-1 font-mono text-[10px] text-[#8A94A6] xl:flex">
        <span ref={fpsRef} className="text-[#CBD3DF] tabular-nums">
          60 FPS
        </span>
        <span aria-hidden="true" className="text-white/20">
          ·
        </span>
        <span>Surface RAS</span>
        <span aria-hidden="true" className="text-white/20">
          ·
        </span>
        <span>fsaverage5</span>
      </div>
    </>
  );
}
