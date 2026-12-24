import assets from './assets.json';
import type { MageId } from '../game/characters';
import type { MapId } from '../game/maps';

export type Cue = keyof typeof assets.effects;
export const mageCue = (mage: MageId, action: 'cast' | 'hit' | 'ability') =>
  `${mage}-${action}` as const;
type Media = keyof typeof assets.media;
export type Track =
  | 'menu'
  | 'mages'
  | 'training'
  | 'survival'
  | 'online'
  | 'victory'
  | 'defeat'
  | 'silent'
  | 'boss-skywood'
  | 'boss-marsh'
  | 'boss-citadel';
export interface AudioPreferences {
  master: number;
  music: number;
  effects: number;
  ambience: number;
  muted: boolean;
}
interface CueOptions {
  volume?: number;
  priority?: number;
  pan?: number;
  rate?: number;
  delay?: number;
  ui?: boolean;
  duck?: boolean;
  carryToResult?: boolean;
}
interface Source {
  node: AudioBufferSourceNode;
  gain: GainNode;
  pan?: StereoPannerNode;
  priority: number;
  ui?: boolean;
  carryToResult?: boolean;
}
interface Bed extends Source {
  id: Media;
}
interface MusicGroup {
  track: Track;
  main: Bed;
  stem?: Bed;
}
interface MixState {
  track: Track;
  arena?: MapId;
  paused: boolean;
  intensity: number;
}
type ContextConstructor = typeof AudioContext;
const settingsKey = 'sorcerift.audio';
const legacyKey = 'sorcerift.soundMuted';
const defaults: AudioPreferences = {
  master: 0.86,
  music: 0.58,
  effects: 0.88,
  ambience: 0.4,
  muted: false,
};
const defaultMix: MixState = { track: 'menu', paused: false, intensity: 0 };
const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const volumeKeys = ['master', 'music', 'effects', 'ambience'] as const;
const assetRoot = import.meta.env.BASE_URL + 'audio/';
const MAX_VOICES = 12;
const MAX_REMOTE_VOICES = 5;
const MAX_DECODED = 7;
const BED_RETRY_MS = 10000;

function savedPreferences(): AudioPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(settingsKey) ?? 'null');
    const oldMute = localStorage.getItem(legacyKey);
    const result = { ...defaults };
    result.muted = typeof saved?.muted === 'boolean' ? saved.muted : oldMute === 'true';
    for (const key of volumeKeys)
      if (Number.isFinite(saved?.[key])) result[key] = clamp(saved[key]);
    return result;
  } catch {
    return { ...defaults };
  }
}

class GameAudio {
  private context?: AudioContext;
  private master?: GainNode;
  private musicBus?: GainNode;
  private effectsBus?: GainNode;
  private uiBus?: GainNode;
  private ambientBus?: GainNode;
  private duckBus?: GainNode;
  private meter?: AnalyserNode;
  private limiter?: DynamicsCompressorNode;
  private preferences = savedPreferences();
  private readonly listeners = new Set<() => void>();
  private readonly cache = new Map<Media | 'effects', Promise<AudioBuffer>>();
  private readonly voices = new Set<Source>();
  private readonly fading = new Set<Source>();
  private readonly pendingCues: { cue: Cue; options: CueOptions; at: number }[] = [];
  private bank?: AudioBuffer;
  private pendingUnlock?: Promise<void>;
  private music?: MusicGroup;
  private ambient?: Bed;
  private field?: Bed;
  private fieldLoad = false;
  private fieldLevel = 0;
  private fieldPan = 0;
  private desired = defaultMix;
  private musicVersion = 0;
  private ambienceVersion = 0;
  private bedFailedAt = 0;
  private sceneVersion = 0;
  private lastUi = -Infinity;
  private lastDuck = -Infinity;
  private error = '';
  private status = 'locked';
  private peakVoices = 0;
  private droppedVoices = 0;
  private readonly cueLog: { cue: Cue; time: number }[] = [];
  private readonly debug =
    typeof location !== 'undefined' && new URLSearchParams(location.search).has('audioDebug');

  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener('storage', (event) => {
      if (event.key !== settingsKey && event.key !== legacyKey && event.key !== null) return;
      this.preferences = savedPreferences();
      this.applyMix();
      this.notify();
    });
    const gesture = (event: Event) => {
      if (
        event.isTrusted &&
        !this.preferences.muted &&
        !(event.target instanceof Element && event.target.closest('[data-audio-toggle]'))
      )
        void this.unlock();
    };
    window.addEventListener('pointerdown', gesture, { capture: true, passive: true });
    // Touch release and keyboard/click activation also cover Safari and assistive input.
    window.addEventListener('pointerup', gesture, { capture: true, passive: true });
    window.addEventListener('click', gesture, { capture: true, passive: true });
    window.addEventListener('keydown', gesture, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.stopEffects();
        this.applyMix(true);
        if (this.context?.state === 'running')
          void this.context
            .suspend()
            .then(() => {
              if (!document.hidden && !this.preferences.muted) void this.unlock();
            })
            .catch((error) => this.diagnostic('suspend', error));
      } else if (this.context && !this.preferences.muted) {
        this.applyMix();
        void this.unlock();
      }
    });
    window.addEventListener('pagehide', () => this.stopEffects());
  }

  getPreferences = () => this.preferences;
  getStatus = () => this.status;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private notify() {
    for (const listener of this.listeners) listener();
  }

  updatePreferences(patch: Partial<AudioPreferences>) {
    const next = { ...this.preferences, ...patch };
    for (const key of volumeKeys)
      next[key] = clamp(Number.isFinite(next[key]) ? next[key] : defaults[key]);
    this.preferences = next;
    try {
      localStorage.setItem(settingsKey, JSON.stringify(next));
      if (patch.muted !== undefined) localStorage.setItem(legacyKey, String(next.muted));
    } catch {
      /* Optional device storage. */
    }
    if (next.muted) {
      this.stopEffects();
      this.pendingCues.length = 0;
    }
    this.applyMix();
    this.notify();
  }

  private diagnostic(action: string, error: unknown) {
    this.error = error instanceof Error ? error.message : String(error);
    console.warn('[SORCERIFT audio] ' + action + ': ' + this.error);
    this.notify();
  }

  private makeContext() {
    const BrowserContext =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: ContextConstructor }).webkitAudioContext;
    if (!BrowserContext) throw new Error('Web Audio is unavailable in this browser.');
    const context = (this.context = new BrowserContext({ latencyHint: 'interactive' }));
    this.master = context.createGain();
    this.musicBus = context.createGain();
    this.effectsBus = context.createGain();
    this.uiBus = context.createGain();
    this.ambientBus = context.createGain();
    this.duckBus = context.createGain();
    this.limiter = context.createDynamicsCompressor();
    this.limiter.threshold.value = -5;
    this.limiter.knee.value = 3;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.004;
    this.limiter.release.value = 0.18;
    this.duckBus.connect(this.musicBus);
    for (const bus of [this.musicBus, this.effectsBus, this.uiBus, this.ambientBus])
      bus.connect(this.master);
    this.master.connect(this.limiter);
    this.limiter.connect(context.destination);
    if (this.debug) {
      this.meter = context.createAnalyser();
      this.meter.fftSize = 1024;
      this.limiter.connect(this.meter);
    }
    context.addEventListener('statechange', () => {
      const contextState = String(context.state);
      this.status = contextState === 'running' ? 'running' : 'locked';
      if (contextState !== 'running') this.pendingCues.length = 0;
      this.notify();
    });
    this.applyMix(true);
    return context;
  }

  unlock(): Promise<void> {
    if (this.preferences.muted || document.hidden) return Promise.resolve();
    if (this.pendingUnlock) {
      if (navigator.userActivation?.isActive && this.context?.state !== 'running') {
        void this.context?.resume().catch((error) => this.diagnostic('resume on gesture', error));
      }
      return this.pendingUnlock;
    }
    if (this.context?.state === 'running' && this.status === 'running' && this.bank) {
      // Retry a bed that failed to load earlier, at most once per cooldown.
      if (this.bedFailedAt && performance.now() - this.bedFailedAt > BED_RETRY_MS) {
        this.bedFailedAt = 0;
        void this.updateMusic();
        void this.updateAmbience();
      }
      return Promise.resolve();
    }
    let context: AudioContext;
    try {
      context = this.context ?? this.makeContext();
    } catch (error) {
      this.status = 'unavailable';
      this.diagnostic('initialization', error);
      return Promise.resolve();
    }
    // Call resume inside the trusted input handler before any asynchronous fetch/decode.
    const resume = context.state === 'running' ? Promise.resolve() : context.resume();
    const attempt = resume
      .then(async () => {
        if (context.state !== 'running' || document.hidden) return;
        this.status = 'running';
        this.notify();
        void this.updateMusic();
        void this.updateAmbience();
        if (!this.bank) {
          this.bank = await this.load('effects');
          const queued = this.pendingCues.splice(0);
          for (const { cue, options, at } of queued)
            if (performance.now() - at <= 180) this.play(cue, options);
        }
      })
      .catch((error) => this.diagnostic('unlock or preload', error));
    this.pendingUnlock = attempt;
    void attempt.finally(() => {
      if (this.pendingUnlock === attempt) this.pendingUnlock = undefined;
    });
    return attempt;
  }

  private load(id: Media | 'effects') {
    const cached = this.cache.get(id);
    if (cached) {
      this.cache.delete(id);
      this.cache.set(id, cached);
      return cached;
    }
    const context = this.context!;
    const promise = (async () => {
      const formats = id === 'effects' ? ['ogg', 'wav'] : ['ogg', 'mp3'];
      const errors = [];
      for (const format of formats) {
        const url = assetRoot + id + '.' + format;
        try {
          const response = await fetch(url);
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return await context.decodeAudioData(await response.arrayBuffer());
        } catch (error) {
          errors.push(format + ' ' + (error instanceof Error ? error.message : String(error)));
        }
      }
      throw new Error(id + ' (' + errors.join(', ') + ')');
    })();
    this.cache.set(id, promise);
    void promise.catch(() => {
      if (this.cache.get(id) === promise) this.cache.delete(id);
    });
    while (this.cache.size > MAX_DECODED) {
      const candidate = Array.from(this.cache.keys()).find((key) => key !== 'effects');
      if (!candidate) break;
      this.cache.delete(candidate);
    }
    return promise;
  }

  private applyMix(immediate = false) {
    if (!this.context) return;
    const { master, music, effects, ambience, muted } = this.preferences;
    const time = this.context.currentTime;
    const assign = (node: GainNode | undefined, value: number) => {
      if (!node) return;
      node.gain.cancelScheduledValues(time);
      if (immediate || muted) node.gain.setValueAtTime(value, time);
      else node.gain.setTargetAtTime(value, time, 0.035);
    };
    assign(this.master, muted || document.hidden ? 0 : 0.89 * master ** 2);
    assign(this.musicBus, music ** 2 * 0.92 * (this.desired.paused ? 0.5 : 1));
    assign(this.effectsBus, (this.desired.paused ? 0 : 1) * effects ** 2);
    assign(this.uiBus, effects ** 2 * 0.74);
    assign(this.ambientBus, (this.desired.paused ? 0.36 : 0.72) * ambience ** 2);
  }

  setMix(track: Track, arena?: MapId, paused = false, intensity = 0) {
    const last = this.desired;
    if (
      last.track === track &&
      last.arena === arena &&
      last.paused === paused &&
      last.intensity === intensity
    )
      return;
    this.desired = { track, arena, paused, intensity };
    const survivalTrack = (value: Track) => value === 'survival' || value.startsWith('boss-');
    const sameEncounter = survivalTrack(last.track) && survivalTrack(track);
    if (last.arena !== arena || (last.track !== track && !sameEncounter)) {
      this.sceneVersion++;
      this.stopEffects(track === 'victory' || track === 'defeat');
    }
    if (paused && !last.paused) {
      this.stopEffects();
    }
    this.applyMix();
    if (last.track !== track) {
      this.musicVersion++;
      if (this.context?.state === 'running') void this.updateMusic();
    }
    if (last.arena !== arena) {
      this.ambienceVersion++;
      if (this.context?.state === 'running') void this.updateAmbience();
    }
    if (this.music?.stem && this.context)
      this.music.stem.gain.gain.setTargetAtTime(this.stemLevel(), this.context.currentTime, 0.52);
  }

  private stemLevel() {
    return clamp(this.desired.intensity) * 0.78;
  }

  private createSource(
    buffer: AudioBuffer,
    destination: AudioNode,
    gain: number,
    priority = 0,
    pan?: number,
  ): Source {
    const context = this.context!;
    const node = context.createBufferSource();
    const volume = context.createGain();
    node.buffer = buffer;
    volume.gain.value = gain;
    node.connect(volume);
    const panner = pan === undefined ? undefined : context.createStereoPanner?.();
    if (panner) {
      panner.pan.value = clamp(pan!, -1, 1);
      volume.connect(panner);
      panner.connect(destination);
    } else volume.connect(destination);
    const sound = { node, gain: volume, pan: panner, priority };
    node.onended = () => {
      this.voices.delete(sound);
      this.fading.delete(sound);
      node.disconnect();
      volume.disconnect();
      panner?.disconnect();
    };
    return sound;
  }

  private bed(
    id: Media,
    buffer: AudioBuffer,
    bus: GainNode,
    gain: number,
    start: number,
    fade: number,
    loop = true,
  ): Bed {
    const sound = this.createSource(
      buffer,
      bus,
      0,
      0,
      id === 'prison-bed' ? this.fieldPan : undefined,
    );
    const bed = Object.assign(sound, { id });
    bed.node.loop = loop;
    if (loop) bed.node.loopEnd = Math.min(buffer.duration, assets.media[id]);
    bed.gain.gain.setValueAtTime(0, start);
    bed.gain.gain.linearRampToValueAtTime(gain, start + fade);
    bed.node.start(start);
    return bed;
  }

  private stop(sound: Source | undefined, fade = 0.018) {
    if (!sound || !this.context) return;
    const now = this.context.currentTime;
    if (sound.gain.gain.cancelAndHoldAtTime) sound.gain.gain.cancelAndHoldAtTime(now);
    else sound.gain.gain.cancelScheduledValues(now);
    sound.gain.gain.setTargetAtTime(0, now, fade / 4);
    try {
      sound.node.stop(now + fade);
    } catch {
      /* Already completed. */
    }
  }

  private retire(sound: Source | undefined, fade: number) {
    if (!sound) return;
    this.fading.add(sound);
    this.stop(sound, fade);
    while (this.fading.size > 6) {
      const oldest = this.fading.values().next().value!;
      this.fading.delete(oldest);
      this.stop(oldest);
    }
  }

  private async updateMusic() {
    const { track } = this.desired;
    if (!this.context || this.context.state !== 'running' || this.music?.track === track) return;
    const revision = this.musicVersion;
    if (track === 'silent') {
      this.retire(this.music?.main, 0.42);
      this.retire(this.music?.stem, 0.42);
      this.music = undefined;
      return;
    }
    try {
      const [buffer, stem] = await Promise.all([
        this.load(track),
        track === 'survival' ? this.load('survival-stem') : null,
      ]);
      if (
        revision !== this.musicVersion ||
        this.music?.track === track ||
        this.context.state !== 'running'
      )
        return;
      const result = track === 'victory' || track === 'defeat';
      this.retire(this.music?.main, result ? 0.27 : 0.78);
      this.retire(this.music?.stem, result ? 0.27 : 0.78);
      const start = this.context.currentTime + 0.012;
      const main = this.bed(
        track,
        buffer,
        this.duckBus!,
        result ? 0.93 : 0.82,
        start,
        result ? 0.05 : 0.86,
        !result,
      );
      this.music = {
        track,
        main,
        stem: stem
          ? this.bed('survival-stem', stem, this.duckBus!, this.stemLevel(), start, 0.86)
          : undefined,
      };
    } catch (error) {
      if (revision === this.musicVersion) {
        this.retire(this.music?.main, 0.45);
        this.retire(this.music?.stem, 0.45);
        this.music = undefined;
        this.bedFailedAt = performance.now();
        this.diagnostic('music', error);
      }
    }
  }

  private async updateAmbience() {
    const map = this.desired.arena;
    const id = map ? (('ambient-' + map) as Media) : undefined;
    if (!this.context || this.context.state !== 'running' || this.ambient?.id === id) return;
    const revision = this.ambienceVersion;
    if (!id) {
      this.retire(this.ambient, 0.55);
      this.ambient = undefined;
      return;
    }
    try {
      const buffer = await this.load(id);
      if (
        revision !== this.ambienceVersion ||
        this.ambient?.id === id ||
        this.context.state !== 'running'
      )
        return;
      this.retire(this.ambient, 0.7);
      this.ambient = this.bed(id, buffer, this.ambientBus!, 0.72, this.context.currentTime, 0.8);
    } catch (error) {
      if (revision === this.ambienceVersion) {
        this.retire(this.ambient, 0.45);
        this.ambient = undefined;
        this.bedFailedAt = performance.now();
        this.diagnostic('ambience', error);
      }
    }
  }

  setField(level: number, pan = 0) {
    level =
      !this.desired.paused && !this.preferences.muted && !document.hidden
        ? clamp(level, 0, 0.14)
        : 0;
    const changed =
      Math.abs(level - this.fieldLevel) > 0.003 || Math.abs(pan - this.fieldPan) > 0.015;
    if (changed || !this.field) {
      this.fieldLevel = level;
      this.fieldPan = pan;
    }
    if (this.field) {
      if (!level) {
        this.retire(this.field, 0.19);
        this.field = undefined;
      } else if (changed) {
        const now = this.context!.currentTime;
        this.field.gain.gain.setTargetAtTime(level, now, 0.1);
        this.field.pan?.pan.setTargetAtTime(pan, now, 0.12);
      }
      return;
    }
    if (!level || this.fieldLoad || this.context?.state !== 'running') return;
    this.fieldLoad = true;
    const revision = this.sceneVersion;
    void this.load('prison-bed')
      .then((buffer) => {
        if (
          revision === this.sceneVersion &&
          this.fieldLevel &&
          this.context?.state === 'running'
        ) {
          this.field = this.bed(
            'prison-bed',
            buffer,
            this.effectsBus!,
            this.fieldLevel,
            this.context.currentTime,
            0.26,
          );
        }
      })
      .catch((error) => this.diagnostic('field', error))
      .finally(() => {
        this.fieldLoad = false;
      });
  }

  private stopEffects(carryToResult = false) {
    for (const sound of this.voices)
      if (!sound.ui && !(carryToResult && sound.carryToResult)) this.stop(sound);
    this.pendingCues.length = 0;
    this.setField(0);
  }

  private duck() {
    const now = this.context!.currentTime;
    if (now - this.lastDuck < 0.16) return;
    this.lastDuck = now;
    const gain = this.duckBus!.gain;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(0.48, now, 0.027);
    gain.setTargetAtTime(1, now + 0.48, 0.27);
  }

  play(cue: Cue, options: CueOptions = {}) {
    if (
      !this.context ||
      this.context.state !== 'running' ||
      this.preferences.muted ||
      document.hidden ||
      this.preferences.master === 0 ||
      this.preferences.effects === 0 ||
      (this.desired.paused && !options.ui)
    )
      return false;
    if (!this.bank) {
      if (this.pendingCues.length < 6)
        this.pendingCues.push({ cue, options, at: performance.now() });
      return false;
    }
    const priority = options.priority ?? 3;
    const remoteCount =
      priority <= 1 ? Array.from(this.voices).filter((voice) => voice.priority <= 1).length : 0;
    if (this.voices.size >= MAX_VOICES || remoteCount >= MAX_REMOTE_VOICES) {
      let weakest: Source | undefined;
      for (const voice of this.voices)
        if (!weakest || voice.priority < weakest.priority) weakest = voice;
      if (!weakest || weakest.priority >= priority) {
        this.droppedVoices++;
        return false;
      }
      this.voices.delete(weakest);
      this.retire(weakest, 0.012);
    }
    const volume = (options.volume ?? 0.39) * (0.96 + Math.random() * 0.08);
    const voice = this.createSource(
      this.bank,
      options.ui ? this.uiBus! : this.effectsBus!,
      volume,
      priority,
      options.pan,
    );
    voice.ui = options.ui;
    voice.carryToResult = options.carryToResult;
    voice.node.playbackRate.value = options.rate ?? 0.97 + Math.random() * 0.06;
    const [offset, duration] = assets.effects[cue];
    voice.node.start(
      this.context.currentTime + clamp(options.delay ?? 0, 0, 0.15),
      offset,
      duration,
    );
    this.voices.add(voice);
    this.peakVoices = Math.max(this.peakVoices, this.voices.size);
    if (options.duck) this.duck();
    if (this.debug) {
      this.cueLog.push({ cue, time: performance.now() });
      if (this.cueLog.length > 160) this.cueLog.shift();
    }
    return true;
  }

  click(confirm = false) {
    const now = performance.now();
    if (now - this.lastUi < 65) return;
    this.lastUi = now;
    if (this.pendingUnlock && !this.bank) {
      void this.pendingUnlock.then(() => {
        if (performance.now() - now < 260)
          this.play(confirm ? 'select' : 'ui', { ui: true, priority: 2, volume: 0.29 });
      });
    } else this.play(confirm ? 'select' : 'ui', { ui: true, priority: 2, volume: 0.29 });
  }

  diagnostics() {
    let peak = 0;
    if (this.meter) {
      const samples = new Float32Array(this.meter.fftSize);
      this.meter.getFloatTimeDomainData(samples);
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    }
    return {
      state: this.context?.state ?? 'uninitialized',
      error: this.error,
      track: this.music?.track ?? null,
      ambience: this.ambient?.id ?? null,
      intensity: this.desired.intensity,
      paused: this.desired.paused,
      field: !!this.field,
      decoded: this.cache.size,
      voices: this.voices.size,
      fading: this.fading.size,
      peakVoices: this.peakVoices,
      droppedVoices: this.droppedVoices,
      peak,
      cues: this.cueLog.slice(),
    };
  }
}

export const gameAudio = new GameAudio();
if (typeof window !== 'undefined' && new URLSearchParams(location.search).has('audioDebug')) {
  Object.assign(window, { sorceriftAudio: () => gameAudio.diagnostics() });
}
