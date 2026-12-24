import { useEffect, useSyncExternalStore } from 'react';
import { gameAudio, type Track } from './gameAudio';
import type { MapId } from '../game/maps';

const volumes = [
  ['master', 'Master Volume'],
  ['music', 'Music Volume'],
  ['effects', 'Sound Effects Volume'],
  ['ambience', 'Ambient Volume'],
] as const;

export function useAudioMix(
  track: Track,
  arena?: MapId,
  paused = false,
  intensity = 0,
  enabled = true,
) {
  useEffect(() => {
    if (enabled) gameAudio.setMix(track, arena, paused, intensity);
  }, [track, arena, paused, intensity, enabled]);
}

export function AudioUnlock() {
  const audio = useSyncExternalStore(gameAudio.subscribe, gameAudio.getPreferences);
  const status = useSyncExternalStore(gameAudio.subscribe, gameAudio.getStatus);
  if (!audio.muted && status === 'running') return null;
  if (status === 'unavailable')
    return <p role="status">Web Audio is unavailable in this browser.</p>;
  return (
    <button
      className="audio-unlock"
      data-audio-toggle
      type="button"
      onClick={() => {
        if (audio.muted) gameAudio.updatePreferences({ muted: false });
        void gameAudio.unlock().then(() => gameAudio.click(true));
      }}
    >
      {audio.muted ? 'Unmute audio' : 'Enable audio'}
    </button>
  );
}

export function AudioSettings({ showHeading = true }: { showHeading?: boolean } = {}) {
  const audio = useSyncExternalStore(gameAudio.subscribe, gameAudio.getPreferences);
  return (
    <section className="audio-settings" aria-label="Audio settings">
      {showHeading && <h3>Audio</h3>}
      {volumes.map(([key, label]) => (
        <label className="setting-row audio-volume" key={key}>
          <span>{label}</span>
          <input
            type="range"
            aria-label={label}
            min="0"
            max="100"
            step="1"
            value={Math.round(audio[key] * 100)}
            onChange={(event) =>
              gameAudio.updatePreferences({ [key]: Number(event.currentTarget.value) / 100 })
            }
          />
          <output aria-hidden="true">{Math.round(audio[key] * 100)}%</output>
        </label>
      ))}
      <label className="setting-row">
        <span>Mute All Audio</span>
        <input
          type="checkbox"
          checked={audio.muted}
          onChange={(event) => {
            const muted = event.currentTarget.checked;
            gameAudio.updatePreferences({ muted });
            if (!muted) void gameAudio.unlock().then(() => gameAudio.click(true));
          }}
        />
      </label>
      <AudioUnlock />
    </section>
  );
}
