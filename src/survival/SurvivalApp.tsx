import { useAudioMix } from '../audio/AudioSettings';
import { gameAudio } from '../audio/gameAudio';
import { SurvivalSounds } from '../audio/arenaSounds';
import { useEffect, useRef, useState } from 'react';
import type Phaser from 'phaser';
import { CHARACTERS, PLAYABLE_CHARACTERS, type MageId } from '../game/characters';
import { MAPS, type MapId } from '../game/maps';
import { formatTime } from '../game/config';
import { PROFILES } from '../game/combatProfiles';
import { MagePortrait } from '../MagePortrait';
import { MapSelection } from '../MapSelection';
import { HomeScenery } from '../HomeScreen';
import { HealthMeter } from '../HealthMeter';
import { TouchControls } from '../TouchControls';
import { SettingsDialog } from '../SettingsDialog';
import { AIM_FIRE, aimSensitivity } from '../aimFire';
import { UIIcon } from '../UIIcon';
import type { OnlineBridge } from '../online/OnlineScene';
import { SurvivalRun } from './model';
import { SurvivalConnection } from './connection';
import { survivalRenderer } from './renderer';
import { DIFFICULTIES, DIFFICULTY, type Difficulty } from './config';
import { loadRecords, recordKey, saveRecord } from './records';
import './survival.css';
export function SurvivalApp({
  initialMage,
  initialMap,
  onBack,
}: {
  initialMage: MageId;
  initialMap: MapId;
  onBack: () => void;
}) {
  const [mage, setMage] = useState(initialMage),
    [map, setMap] = useState(initialMap),
    [difficulty, setDifficulty] = useState<Difficulty>(() => {
      try {
        const v = localStorage.getItem('sorcerift.survival.difficulty');
        return DIFFICULTIES.includes(v as Difficulty) ? (v as Difficulty) : 'normal';
      } catch {
        return 'normal';
      }
    }),
    [session, setSession] = useState(0),
    [running, setRunning] = useState(false);
  useAudioMix('mages', undefined, false, 0, !running);
  if (running)
    return (
      <SurvivalMatch
        key={session}
        mage={mage}
        map={map}
        difficulty={difficulty}
        onRetry={() => setSession((n) => n + 1)}
        onBack={onBack}
      />
    );
  let best = 0;
  try {
    best = loadRecords(localStorage).entries[recordKey(mage, map, difficulty)]?.score ?? 0;
  } catch {}
  return (
    <main
      className="survival-setup"
      onClickCapture={(event) => {
        const button = (event.target as HTMLElement).closest('button');
        if (button && !button.disabled) gameAudio.click(button.classList.contains('play-button'));
      }}
    >
      <HomeScenery />
      <header>
        <div>
          <span className="eyebrow">PRACTICE / SURVIVAL</span>
          <h1>Enter the living Rift</h1>
        </div>
        <button onClick={onBack}>Back to Practice</button>
      </header>
      <div className="survival-setup-grid">
        <section>
          <h2>1 · MAGE</h2>
          <div className="survival-mages">
            {PLAYABLE_CHARACTERS.map((c) => (
              <button
                key={c.id}
                aria-label={'Select ' + c.name}
                aria-pressed={mage === c.id}
                onClick={() => setMage(c.id)}
              >
                <MagePortrait id={c.id} />
                <span>
                  {c.name}
                  <small>{PROFILES[c.id].ability}</small>
                </span>
              </button>
            ))}
          </div>
        </section>
        <section>
          <h2>2 · ARENA</h2>
          <MapSelection selected={map} onSelect={setMap} />
        </section>
        <section>
          <h2>3 · CHALLENGE</h2>
          <div className="survival-difficulties">
            {DIFFICULTIES.map((d) => (
              <button
                key={d}
                aria-label={'Difficulty ' + d}
                aria-pressed={difficulty === d}
                onClick={() => setDifficulty(d)}
              >
                <strong>{d.toUpperCase()}</strong>
                <small>{DIFFICULTY[d].description}</small>
              </button>
            ))}
          </div>
        </section>
      </div>
      <footer>
        <span>
          PERSONAL BEST <strong>{best.toLocaleString()}</strong>
          <small>
            {CHARACTERS[mage].name} · {MAPS[map].name} · {difficulty}
          </small>
        </span>
        <button
          className="play-button"
          onClick={() => {
            try {
              localStorage.setItem('strike.character', mage);
              localStorage.setItem('strike.map', map);
              localStorage.setItem('sorcerift.survival.difficulty', difficulty);
            } catch {}
            setRunning(true);
          }}
        >
          START SURVIVAL <UIIcon name="arrow" />
        </button>
      </footer>
    </main>
  );
}
function SurvivalMatch({
  mage,
  map,
  difficulty,
  onRetry,
  onBack,
}: {
  mage: MageId;
  map: MapId;
  difficulty: Difficulty;
  onRetry: () => void;
  onBack: () => void;
}) {
  const [run] = useState(() => new SurvivalRun(mage, map, difficulty)),
    [connection] = useState(() => new SurvivalConnection(run)),
    [, refresh] = useState(0),
    [ready, setReady] = useState(false),
    [aiming, setAiming] = useState(false),
    [error, setError] = useState(''),
    [saveFailed, setSaveFailed] = useState(false),
    [graphicsLost, setGraphicsLost] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sensitivity, setSensitivity] = useState(() => {
    try {
      return aimSensitivity(
        Number(localStorage.getItem('strike.aimSensitivity') ?? AIM_FIRE.sensitivity),
      );
    } catch {
      return AIM_FIRE.sensitivity;
    }
  });
  const changeSensitivity = (value: number) => {
    setSensitivity(value);
    try {
      localStorage.setItem('strike.aimSensitivity', String(value));
    } catch {
      /* Optional device storage. */
    }
  };
  const host = useRef<HTMLDivElement>(null),
    bridge = useRef<OnlineBridge | null>(null),
    dialog = useRef<HTMLDivElement>(null),
    savedWave = useRef(0),
    savedEnd = useRef(false),
    initialBest = useRef(0);
  useEffect(() => {
    try {
      initialBest.current =
        loadRecords(localStorage).entries[recordKey(mage, map, difficulty)]?.score ?? 0;
    } catch {}
  }, [mage, map, difficulty]);
  const save = () => {
    try {
      const result = saveRecord(localStorage, mage, map, difficulty, run.stats);
      if (!result.saved) setSaveFailed(true);
    } catch {
      setSaveFailed(true);
    }
  };
  useEffect(() => {
    let cancelled = false,
      game: Phaser.Game | undefined,
      art: ReturnType<typeof survivalRenderer> | undefined;
    const sounds = new SurvivalSounds();
    const off = connection.subscribe(() => {
      sounds.update(run);
      refresh((n) => n + 1);
      if (run.waveCleared && savedWave.current !== run.wave) {
        savedWave.current = run.wave;
        save();
      }
      if (run.over && !savedEnd.current) {
        savedEnd.current = true;
        save();
      }
    });
    import('../online/OnlineScene')
      .then(({ createOnlineArena }) => {
        if (cancelled) return;
        game = createOnlineArena(host.current!, connection, {
          audioBossId: () => [...run.enemies.values()].find((enemy) => enemy.boss)?.id,
          ready: (value) => {
            if (cancelled) return;
            bridge.current = value;
            setReady(true);
            connection.start();
          },
          targeting: setAiming,
          error: setError,
          graphics: (lost) => {
            setGraphicsLost(lost);
            if (lost) pause(true);
          },
          paused: () => run.paused,
          label: (p) => art?.label(p) ?? '',
          profile: (id) => run.game.players.get(id)?.combat.profile,
          styleActor: (p, s, l) => art?.style(p, s, l),
          frame: (scene) => {
            art ??= survivalRenderer(scene, run);
            art.update();
          },
        });
        game.canvas.setAttribute(
          'aria-label',
          'SORCERIFT local Survival. Move A/D, double jump Space, aim mouse, click or F to fire, Q signature, Escape pause. Touch uses the existing move and aim/fire joysticks, Jump and signature control.',
        );
      })
      .catch((e) => setError(String(e)));
    return () => {
      cancelled = true;
      off();
      connection.dispose();
      bridge.current = null;
      game?.destroy(true);
    };
    // A run owns a single engine and timer; restart constructs a fresh run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pause = (value: boolean) => {
    bridge.current?.suspend(value);
    connection.setPaused(value);
    refresh((n) => n + 1);
  };
  useEffect(() => {
    const hidden = () => {
        if (document.hidden && !run.over) pause(true);
      },
      key = (e: KeyboardEvent) => {
        if (e.code === 'Escape' && !aiming && !run.over) {
          e.preventDefault();
          if (!run.paused || !graphicsLost) pause(!run.paused);
        }
      };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('keydown', key);
    };
  }, [aiming, run, graphicsLost]);
  useEffect(() => {
    if (!run.paused && !run.over) {
      if (ready) host.current?.querySelector('canvas')?.focus({ preventScroll: true });
      return;
    }
    const previous = document.activeElement as HTMLElement;
    dialog.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const buttons = Array.from(
          dialog.current?.querySelectorAll<HTMLElement>('button,input,select,summary') ?? [],
        ).filter((e) => e.offsetParent !== null),
        first = buttons[0],
        last = buttons.at(-1);
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', trap);
    return () => {
      document.removeEventListener('keydown', trap);
      previous?.focus();
    };
  }, [run.paused, run.over, ready]);
  const state = connection.state!,
    self = state.players.find((p) => p.id === 'hero')!,
    profile = PROFILES[mage],
    boss = [...run.enemies.values()].find((e) => e.kind === 'boss' && e.defeatedAt === null),
    bossPlayer = boss ? run.game.players.get(boss.id) : undefined,
    over = run.over,
    paused = run.paused;
  const intensity = run.waveCleared
    ? 0.12
    : Math.min(
        1,
        0.27 + Math.floor((run.wave - 1) / 3) * 0.23 + (difficulty === 'hard' ? 0.16 : 0),
      );
  useAudioMix(
    over
      ? run.reason === 'defeated'
        ? 'defeat'
        : 'silent'
      : boss
        ? (`boss-${map}` as const)
        : 'survival',
    over ? undefined : map,
    paused,
    intensity,
  );
  const exit = () => {
    if (!run.over) run.finish('exited');
    save();
    onBack();
  };
  const dataset = {
    'data-wave': run.wave,
    'data-enemies': run.remaining,
    'data-score': run.score,
    'data-health': self.health,
    'data-shots': self.shots,
    'data-jumps': self.jumpCounter,
    'data-map': map,
    'data-mage': mage,
    'data-difficulty': difficulty,
    'data-over': over,
    'data-paused': paused,
    'data-state': JSON.stringify(state),
    'data-boss': bossPlayer?.name ?? '',
  };
  return (
    <main className={'is-playing online-match survival-match ' + (aiming ? 'is-targeting' : '')}>
      <div className="game-host survival-host" ref={host} {...dataset} />
      {!ready && (
        <div className="survival-loading" role="status">
          Opening the Rift…
        </div>
      )}
      <section className="survival-hud" aria-label="Survival status">
        <div className="survival-player">
          <MagePortrait id={mage} />
          <div>
            <strong>
              {CHARACTERS[mage].name}
              <span
                className="survival-cooldown"
                title={profile.ability}
                aria-label={
                  profile.ability +
                  ' cooldown ' +
                  (self.cooldownMs ? Math.ceil(self.cooldownMs / 1000) + ' seconds' : 'ready')
                }
              >
                Q {self.cooldownMs ? Math.ceil(self.cooldownMs / 1000) + 's' : 'READY'}
              </span>
            </strong>
            <HealthMeter health={self.health} />
          </div>
        </div>
        <div className="survival-counters">
          <span>
            WAVE <b>{run.wave}</b>
          </span>
          <span>
            ENEMIES <b>{run.remaining}</b>
          </span>
          <span>
            SCORE <b>{run.score}</b>
          </span>
        </div>
        <button aria-label="Pause survival" onClick={() => pause(true)}>
          <UIIcon name="pause" />
        </button>
      </section>
      {boss && bossPlayer && (
        <section className="survival-boss" aria-label="Boss health">
          <div>
            <strong>{bossPlayer.name}</strong>
            <small>
              PHASE {boss.boss!.phase} ·{' '}
              {Math.round(Math.abs(bossPlayer.body.x - self.x!)) > 850
                ? bossPlayer.body.x > self.x!
                  ? 'COURTYARD →'
                  : '← COURTYARD'
                : 'READ THE WARNING'}
            </small>
          </div>
          <progress
            aria-label={bossPlayer.name + ' health'}
            max={boss.maxHP}
            value={bossPlayer.life.health}
          />
          <span>
            {Math.ceil(bossPlayer.life.health)} / {boss.maxHP}
          </span>
        </section>
      )}
      {!over && !paused && run.game.now < run.announcementUntil && (
        <div className="survival-announcement" role="status">
          {run.announcement}
        </div>
      )}
      {!paused && !over && ready && (
        <TouchControls
          onInput={(i) => bridge.current?.touch(i)}
          onJump={() => bridge.current?.jump()}
          jumpsRemaining={self.jumps}
          spellName={profile.name}
          attackMs={self.attackMs}
          attackTotalMs={profile.intervalMs}
          onAbility={(i) => bridge.current?.ability(i)}
          abilityName={profile.ability}
          cooldownMs={self.cooldownMs}
          abilityTotalMs={profile.cooldownMs}
          canTarget={self.clip !== 'cast' && self.clip !== 'hurt'}
          abilityAiming={aiming}
          sensitivity={sensitivity}
        />
      )}
      <div className="survival-control-note">
        A/D MOVE · SPACE ×2 JUMP · CLICK/F FIRE · HOLD Q SKILL · ESC PAUSE
      </div>
      {(paused || over) && (
        <div className="survival-overlay">
          <div
            className="survival-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={over ? 'Survival results' : 'Survival pause'}
            ref={dialog}
          >
            <span className="eyebrow">
              {MAPS[map].name} / {difficulty}
            </span>
            <h1>{over ? 'SURVIVAL OVER' : 'TAKE A BREATH'}</h1>
            {over ? (
              <>
                <p className="survival-best">
                  {run.score > initialBest.current ? 'NEW PERSONAL BEST' : 'YOUR RUN'}
                </p>
                <dl>
                  <div>
                    <dt>Wave</dt>
                    <dd>{run.wave}</dd>
                  </div>
                  <div>
                    <dt>Time</dt>
                    <dd>{formatTime(run.stats.durationMs / 1000)}</dd>
                  </div>
                  <div>
                    <dt>Defeated</dt>
                    <dd>{run.defeated}</dd>
                  </div>
                  <div>
                    <dt>Bosses</dt>
                    <dd>{run.bosses}</dd>
                  </div>
                  <div>
                    <dt>Score</dt>
                    <dd>{run.score}</dd>
                  </div>
                </dl>
                <button className="play-button" onClick={onRetry}>
                  Try Again
                </button>
                <button onClick={exit}>Back to Practice</button>
              </>
            ) : (
              <>
                <p>Enemies, warnings and timers are paused.</p>
                <button
                  className="play-button"
                  disabled={graphicsLost}
                  onClick={() => pause(false)}
                >
                  {graphicsLost ? 'Restoring graphics…' : 'Resume Survival'}
                </button>
                <button onClick={() => setSettingsOpen(true)}>Settings</button>
                <button
                  onClick={() => {
                    run.finish('exited');
                    pause(false);
                  }}
                >
                  End Run
                </button>
                <button onClick={exit}>Back to Practice</button>
              </>
            )}
            {saveFailed && <p role="status">Records could not be saved on this device.</p>}
            {error && <p role="alert">{error}</p>}
          </div>
        </div>
      )}
      {error && !paused && !over && (
        <p className="survival-error" role="alert">
          {error}
        </p>
      )}
      {settingsOpen && paused && !over && (
        <SettingsDialog
          onClose={() => setSettingsOpen(false)}
          sensitivity={sensitivity}
          onSensitivity={changeSensitivity}
        />
      )}
    </main>
  );
}
