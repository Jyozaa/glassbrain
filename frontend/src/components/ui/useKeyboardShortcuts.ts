import { useEffect } from 'react';
import { useBrainStore } from '@/store/useBrainStore';
import type { CameraPreset } from '@/types/brain';

const CAMERA_SHORTCUTS: Record<string, CameraPreset> = {
  '1': 'isometric',
  '2': 'axial',
  '3': 'sagittal',
  '4': 'coronal',
};

export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        useBrainStore.getState().togglePlaying();
        return;
      }

      const lower = event.key.toLowerCase();
      if (lower === 'i') {
        event.preventDefault();
        useBrainStore.getState().toggleInspector();
        return;
      }

      const camPreset = CAMERA_SHORTCUTS[event.key];
      if (camPreset) {
        event.preventDefault();
        useBrainStore.getState().setCameraPreset(camPreset);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
