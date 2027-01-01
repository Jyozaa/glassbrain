import { useEffect, useRef } from 'react';
import { playbackClock } from '@/store/useBrainStore';

export function StatusHud() {
  const fpsRef = useRef<HTMLSpanElement | null>(null);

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
      <span>Phase 1 Preview</span>
    </div>
  );
}
