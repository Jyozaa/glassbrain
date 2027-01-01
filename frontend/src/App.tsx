import { MotionConfig } from 'motion/react';
import { GlassBrainScene } from '@/components/viewport/GlassBrainScene';
import { TopBar } from '@/components/ui/TopBar';
import { TransportDock } from '@/components/ui/TransportDock';
import { InspectorDrawer } from '@/components/ui/InspectorDrawer';
import { ColorbarLegend } from '@/components/ui/ColorbarLegend';
import { StatusHud } from '@/components/ui/StatusHud';
import { useKeyboardShortcuts } from '@/components/ui/useKeyboardShortcuts';

export function App() {
  useKeyboardShortcuts();

  return (
    <MotionConfig reducedMotion="user">
      <main className="relative h-screen w-screen overflow-hidden bg-[#0B0D10] select-none">
        {/* Full-bleed 3D Glass Brain Viewport (>= 85% unobstructed canvas) */}
        <GlassBrainScene />

        {/* Three quiet floating reading-room anchors + corner HUD */}
        <TopBar />
        <TransportDock />
        <InspectorDrawer />
        <StatusHud />
        <ColorbarLegend />
      </main>
    </MotionConfig>
  );
}

export default App;
