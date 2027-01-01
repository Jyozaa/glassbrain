import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { playbackClock, useBrainStore } from './useBrainStore';
import { TopBar } from '@/components/ui/TopBar';
import { TransportDock } from '@/components/ui/TransportDock';
import { InspectorDrawer } from '@/components/ui/InspectorDrawer';
import { ColorbarLegend } from '@/components/ui/ColorbarLegend';

describe('useBrainStore & playbackClock', () => {
  beforeEach(() => {
    playbackClock.reset();
    useBrainStore.setState({
      isPlaying: true,
      preset: 'alpha_surge',
      band: 'alpha',
      colormap: 'cividis',
      glassOpacity: 0.24,
      inflation: 0.0,
      threshold: 0.16,
      smoothing: 0.48,
      showSignalFlow: true,
      showElectrodes: true,
      idleOrbit: true,
      cameraPreset: 'isometric',
      cameraResetToken: 0,
      inspectorOpen: false,
      inspectorTab: 'view',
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

  it('clamps numeric parameters including cortical inflation and increments cameraResetToken', () => {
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

    const prevToken = useBrainStore.getState().cameraResetToken;
    useBrainStore.getState().setCameraPreset('axial');
    expect(useBrainStore.getState().cameraPreset).toBe('axial');
    expect(useBrainStore.getState().cameraResetToken).toBe(prevToken + 1);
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

  it('renders reading-room UI chrome with fsaverage5 badge and Cortical Inflation control', () => {
    render(
      <MotionConfig reducedMotion="always">
        <TopBar />
        <TransportDock />
        <InspectorDrawer />
        <ColorbarLegend />
      </MotionConfig>
    );

    expect(screen.getByText('GlassBrain')).toBeTruthy();
    expect(screen.getByText('fsaverage5 Anatomy')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Alpha' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cividis' })).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: 'Inspector Drawer' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Toggle Inspector Drawer' }));
    expect(screen.getByRole('complementary', { name: 'Inspector Drawer' })).toBeTruthy();

    const inflationSlider = screen.getByRole('slider', { name: 'Cortical Inflation' });
    fireEvent.change(inflationSlider, { target: { value: '0.75' } });
    expect(useBrainStore.getState().inflation).toBeCloseTo(0.75);

    fireEvent.click(screen.getByRole('tab', { name: 'Anatomy' }));
    expect(screen.getByText('SurfaceRAS')).toBeTruthy();
    expect(screen.getByText('fsaverage5 (ico5)')).toBeTruthy();
    expect(screen.getByText(/Brainchop/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Perturbation Preview' }));
    expect(useBrainStore.getState().preset).toBe('perturbation_delta');
    expect(useBrainStore.getState().colormap).toBe('crameri_vik');
  });
});
