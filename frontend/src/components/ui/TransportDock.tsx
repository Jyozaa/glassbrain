import { useEffect, useRef } from 'react';
import { Pause, Play } from 'lucide-react';
import { motion } from 'motion/react';
import { COLORMAP_META, COLORMAP_ORDER } from '@/lib/colormaps';
import { playbackClock, useBrainStore } from '@/store/useBrainStore';
import { FREQUENCY_BANDS } from '@/types/brain';

const SPRING = { type: 'spring', stiffness: 340, damping: 34, mass: 0.9 } as const;

export function TransportDock() {
  const isPlaying = useBrainStore((s) => s.isPlaying);
  const togglePlaying = useBrainStore((s) => s.togglePlaying);
  const band = useBrainStore((s) => s.band);
  const setBand = useBrainStore((s) => s.setBand);
  const colormap = useBrainStore((s) => s.colormap);
  const setColormap = useBrainStore((s) => s.setColormap);

  const scrubberRef = useRef<HTMLInputElement | null>(null);
  const timeReadoutRef = useRef<HTMLSpanElement | null>(null);
  const isScrubbingRef = useRef(false);

  // Imperatively sync scrubber & tabular-nums clock without React re-renders
  useEffect(() => {
    let rafId = 0;
    const sync = () => {
      const t = playbackClock.time;
      if (scrubberRef.current && !isScrubbingRef.current) {
        scrubberRef.current.value = t.toFixed(2);
      }
      if (timeReadoutRef.current) {
        timeReadoutRef.current.textContent = `${t.toFixed(2).padStart(5, '0')} s`;
      }
      rafId = window.requestAnimationFrame(sync);
    };
    rafId = window.requestAnimationFrame(sync);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-30 flex justify-center px-4">
      <div
        role="region"
        aria-label="Playback and spectral controls"
        className="surface-float pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2.5 rounded-lg px-2.5 py-2 sm:flex-nowrap"
      >
        {/* Play / Pause */}
        <button
          type="button"
          onClick={togglePlaying}
          aria-label={isPlaying ? 'Pause simulation' : 'Play simulation'}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#191E26] text-[#DCE3EE] ring-1 ring-white/[0.08] transition-colors hover:bg-[#232A36]"
        >
          {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 translate-x-[0.5px]" />}
        </button>

        {/* Continuous time scrubber */}
        <div className="flex items-center gap-2 px-1">
          <input
            ref={scrubberRef}
            type="range"
            min={0}
            max={playbackClock.duration}
            step={0.01}
            defaultValue={playbackClock.time}
            aria-label="Playback time scrubber"
            className="gb-slider w-24 sm:w-32"
            onPointerDown={() => {
              isScrubbingRef.current = true;
            }}
            onPointerUp={() => {
              isScrubbingRef.current = false;
            }}
            onChange={(e) => {
              const val = Number.parseFloat(e.target.value);
              playbackClock.seek(val);
              if (timeReadoutRef.current) {
                timeReadoutRef.current.textContent = `${val.toFixed(2).padStart(5, '0')} s`;
              }
            }}
          />
          <span
            ref={timeReadoutRef}
            className="w-[52px] shrink-0 text-right font-mono text-[11px] text-[#CBD3DF] tabular-nums"
          >
            {`${playbackClock.time.toFixed(2).padStart(5, '0')} s`}
          </span>
        </div>

        <div className="hidden h-4 w-px bg-white/[0.08] sm:block" />

        {/* Frequency band segmented control */}
        <div
          role="group"
          aria-label="EEG frequency band"
          className="flex items-center rounded-md bg-[#0B0D10]/70 p-0.5 ring-1 ring-white/[0.06]"
        >
          {FREQUENCY_BANDS.map((item) => {
            const active = band === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setBand(item.id)}
                title={`${item.label} (${item.rangeHz})`}
                aria-pressed={active}
                className={`relative rounded-[4px] px-2 py-1 text-[11px] font-medium transition-colors ${
                  active ? 'text-[#E6EAF0]' : 'text-[#8A94A6] hover:text-[#CBD3DF]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="dock-band-pill"
                    transition={SPRING}
                    className="absolute inset-0 rounded-[4px] bg-[#191E26] ring-1 ring-white/[0.09]"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="hidden h-4 w-px bg-white/[0.08] sm:block" />

        {/* Perceptual colormap switcher */}
        <div
          role="group"
          aria-label="Scientific colormap"
          className="flex items-center rounded-md bg-[#0B0D10]/70 p-0.5 ring-1 ring-white/[0.06]"
        >
          {COLORMAP_ORDER.map((id) => {
            const active = colormap === id;
            const meta = COLORMAP_META[id];
            return (
              <button
                key={id}
                type="button"
                onClick={() => setColormap(id)}
                title={meta.description}
                aria-pressed={active}
                className={`relative rounded-[4px] px-2 py-1 text-[11px] font-medium transition-colors ${
                  active ? 'text-[#E6EAF0]' : 'text-[#8A94A6] hover:text-[#CBD3DF]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="dock-cmap-pill"
                    transition={SPRING}
                    className="absolute inset-0 rounded-[4px] bg-[#191E26] ring-1 ring-white/[0.09]"
                  />
                )}
                <span className="relative z-10">{meta.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
