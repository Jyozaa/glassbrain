import { useMemo } from 'react';
import { buildCssGradient, COLORMAP_META } from '@/lib/colormaps';
import { useBrainStore } from '@/store/useBrainStore';

export function ColorbarLegend() {
  const colormap = useBrainStore((s) => s.colormap);
  const preset = useBrainStore((s) => s.preset);
  const displayMode = useBrainStore((s) => s.displayMode);

  const meta = COLORMAP_META[colormap];
  const gradient = useMemo(() => buildCssGradient(colormap, 18), [colormap]);
  const isDiverging = meta.kind === 'diverging' || preset === 'perturbation_delta';

  if (displayMode === 'segments') return null;

  return (
    <div
      aria-label={`Colorbar scale for ${meta.label}`}
      className="surface-float pointer-events-none fixed bottom-5 right-4 z-20 hidden w-[156px] flex-col gap-1.5 rounded-md px-2.5 py-2 lg:flex"
    >
      <div className="flex items-center justify-between text-[10px]">
        <span className="font-medium text-[#CBD3DF]">{meta.label}</span>
        <span className="font-mono text-[9px] text-[#8A94A6] uppercase">
          {isDiverging ? 'Δ norm' : 'norm'}
        </span>
      </div>
      <div
        className="h-2 w-full rounded-[2px] ring-1 ring-white/[0.08]"
        style={{ background: gradient }}
      />
      <div className="flex items-center justify-between font-mono text-[9px] text-[#8A94A6] tabular-nums">
        {isDiverging ? (
          <>
            <span>−1.0</span>
            <span>0.0</span>
            <span>+1.0</span>
          </>
        ) : (
          <>
            <span>0.0</span>
            <span>0.5</span>
            <span>1.0</span>
          </>
        )}
      </div>
    </div>
  );
}
