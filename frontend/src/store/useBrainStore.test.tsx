import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { playbackClock, useBrainStore } from './useBrainStore';
import { TopBar } from '@/components/ui/TopBar';
import { TransportDock } from '@/components/ui/TransportDock';
import { InspectorDrawer } from '@/components/ui/InspectorDrawer';
import { ColorbarLegend } from '@/components/ui/ColorbarLegend';
import { StatusHud } from '@/components/ui/StatusHud';
import type { AtlasRegion } from '@/types/brain';

describe('useBrainStore & playbackClock', () => {
  beforeEach(() => {
    playbackClock.reset();
    useBrainStore.setState({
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
    });
  });

  it('synchronizes colormap and band when switching presets', () => {
    useBrainStore.getState().setPreset('perturbation_delta');
    expect(useBrainStore.getState().colormap).toBe('crameri_vik');
    expect(useBrainStore.getState().band).toBe('beta');

    useBrainStore.getState().setPreset('alpha_surge');
    expect(useBrainStore.getState().colormap).toBe('cividis');
    expect(useBrainStore.getState().band).toBe('alpha');
  });

  it('manages displayMode, showHindbrain, and hovered/selected region IDs', () => {
    useBrainStore.getState().setDisplayMode('segments');
    expect(useBrainStore.getState().displayMode).toBe('segments');

    useBrainStore.getState().setShowHindbrain(false);
    expect(useBrainStore.getState().showHindbrain).toBe(false);

    useBrainStore.getState().setHoveredRegionId(12);
    expect(useBrainStore.getState().hoveredRegionId).toBe(12);
    useBrainStore.getState().setHoveredRegionId(null);
    expect(useBrainStore.getState().hoveredRegionId).toBeNull();

    useBrainStore.getState().toggleSelectedRegionId(7);
    expect(useBrainStore.getState().selectedRegionId).toBe(7);
    useBrainStore.getState().toggleSelectedRegionId(7);
    expect(useBrainStore.getState().selectedRegionId).toBeNull();
  });

  it('clamps numeric parameters including cortical inflation', () => {
    useBrainStore.getState().setGlassOpacity(5);
    expect(useBrainStore.getState().glassOpacity).toBe(1);
    useBrainStore.getState().setInflation(1.5);
    expect(useBrainStore.getState().inflation).toBe(1);
    useBrainStore.getState().setInflation(-0.4);
    expect(useBrainStore.getState().inflation).toBe(0);
    useBrainStore.getState().setThreshold(-1);
    expect(useBrainStore.getState().threshold).toBe(0);
    useBrainStore.getState().setSmoothing(Number.NaN);
    expect(useBrainStore.getState().smoothing).toBe(0);
  });

  it('advances and wraps transient playbackClock without NaN', () => {
    playbackClock.seek(15.95);
    playbackClock.tick(0.1, true);
    expect(playbackClock.time).toBeGreaterThanOrEqual(0);
    expect(playbackClock.time).toBeLessThan(0.1);

    const pausedAt = playbackClock.time;
    playbackClock.tick(0.5, false);
    expect(playbackClock.time).toBe(pausedAt);
  });

  it('renders reading-room UI chrome, Waves|Segments toggle, and region callout', () => {
    const atlasById = new Map<number, AtlasRegion>([
      [
        1,
        {
          id: 1,
          code: 'lh-precentral',
          name: 'Left Precentral Gyrus',
          hemisphere: 'lh',
          lobe: 'Frontal',
          color: '#5B7894',
          centroid: [-38, -12, 48],
        },
      ],
    ]);

    render(
      <MotionConfig reducedMotion="always">
        <TopBar />
        <TransportDock />
        <InspectorDrawer />
        <StatusHud atlasById={atlasById} />
        <ColorbarLegend />
      </MotionConfig>
    );

    expect(screen.getByText('GlassBrain')).toBeTruthy();
    expect(screen.getByText('fsaverage5 · 68 Regions')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Toggle Inspector Drawer' }));
    expect(screen.getByRole('button', { name: 'Segments' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Segments' }));
    expect(useBrainStore.getState().displayMode).toBe('segments');
    expect(screen.queryByLabelText(/Colorbar scale/i)).toBeNull();

    // Simulate selecting a region
    act(() => {
      useBrainStore.getState().setSelectedRegionId(1);
    });
    expect(screen.getByText('Left Precentral Gyrus')).toBeTruthy();
    expect(screen.getByText(/Frontal Lobe/i)).toBeTruthy();
  });
});
