import { useSyncExternalStore } from 'react';
import { gameAudio } from './audio/gameAudio';

// Keep the existing home sound control on the same persistent mixer as gameplay.
export const menuAudio = {
  async setMuted(muted: boolean) {
    gameAudio.updatePreferences({ muted });
    if (!muted) {
      await gameAudio.unlock();
      if (gameAudio.getStatus() === 'unavailable')
        throw new Error('Sound is unavailable in this browser.');
      gameAudio.click(true);
    }
  },
};

export function useMenuMuted() {
  return useSyncExternalStore(gameAudio.subscribe, gameAudio.getPreferences).muted;
}

export function useAudioStatus() {
  return useSyncExternalStore(gameAudio.subscribe, gameAudio.getStatus);
}
