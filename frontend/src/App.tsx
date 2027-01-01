import { useState } from 'react';
import { MotionConfig } from 'motion/react';
import { GlassBrainScene } from '@/components/viewport/GlassBrainScene';
import { TopBar } from '@/components/ui/TopBar';
import { TransportDock } from '@/components/ui/TransportDock';
import { InspectorDrawer } from '@/components/ui/InspectorDrawer';
import { ColorbarLegend } from '@/components/ui/ColorbarLegend';
import { StatusHud } from '@/components/ui/StatusHud';
import { useKeyboardShortcuts } from '@/components/ui/useKeyboardShortcuts';
import type { AtlasRegion } from '@/types/brain';

export function App() {
  useKeyboardShortcuts();
  const [atlasById, setAtlasById] = useState<Map<number, AtlasRegion>>(() => new Map());

  return (
    <MotionConfig reducedMotion="user">
      <main className="relative h-screen w-screen overflow-hidden bg-[#0B0D10] select-none">
        {/* Full-bleed 3D Glass Brain Viewport (>= 85% unobstructed canvas) */}
        <GlassBrainScene onAtlasLoaded={setAtlasById} />

        {/* Three quiet floating reading-room anchors + corner HUD */}
        <TopBar />
        <TransportDock />
        <InspectorDrawer />
        <StatusHud atlasById={atlasById} />
        <ColorbarLegend />
      </main>
    </MotionConfig>
  );
}

export default App;
