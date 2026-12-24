import { PracticeModes } from './survival/PracticeModes';
import './survival/survival.css';
import { useMasteryEvents } from './MasteryPanel';
import { PracticeCoach } from './PracticeCoach';
import { HealthMeter } from './HealthMeter';
import { SettingsDialog } from './SettingsDialog';
import { gameFullscreenDocument, replaceGameLocation } from './gameWindow';

import { GuideScreen } from './GuideScreen';

import { ArenaGallery } from './ArenaGallery';

import { MageGallery } from './MageGallery';

import { HomeHeader, HomeScreen, type HomeDestination } from './HomeScreen';

import { gameAudio } from './audio/gameAudio';
import { useAudioMix } from './audio/AudioSettings';
import './audio/audio.css';

import { SorceriftBrand } from './SorceriftBrand';

import { OnlineApp } from './online/OnlineApp';

import { UIIcon } from './UIIcon';

import { AIM_FIRE, aimSensitivity } from './aimFire';

import { EMPTY_SIGNATURE, type SignatureInput } from './game/signatureInput';

import { useCallback, useEffect, useRef, useState, lazy, Suspense } from 'react';

import {
  formatTime,
  RULES,
  type GameBridge,
  type GameSnapshot,
  type TouchInput,
} from './game/config';

import { PROFILES } from './game/combatProfiles';

import { MagePortrait } from './MagePortrait';

import { MageSelection } from './MageSelection';

import { CHARACTERS, getMageId, type MageId } from './game/characters';

import { TouchControls } from './TouchControls';

import { MAPS, getMapId, type MapId } from './game/maps';

import { SPAWNS, ARENA_FLOOR_Y } from './game/config';

const initial: GameSnapshot = {
  portalLab: false,
  portalPhase: 'off',
  portalUses: 0,
  damageDealt: 0,
  basicHits: 0,
  signatureHits: 0,
  ...EMPTY_SIGNATURE,
  footMarkerVisible: false,
  characterWillRender: true,
  characterActive: true,
  characterVisible: true,
  characterDepth: 10,
  foliageFrontVisible: false,
  foliageFrontAlpha: 1,
  foliageFrontDepth: 11,
  projectileX: 0,
  projectileY: 0,
  concealed: false,
  concealmentAlpha: 1,
  concealmentZone: '',
  coverBodies: 0,
  coverCount: 8,
  bushCount: 14,
  coverHits: 0,
  lastCoverId: '',
  lastCoverX: 0,
  lastCoverY: 0,
  standingOnCover: '',
  mapId: 'skywood',
  platformId: 'W0',
  bodyVx: 0,
  bodyVy: 0,
  solidBodies: 19,
  fps: 0,
  platformCount: 19,
  worldWidth: 3840,
  worldHeight: 1600,
  environmentObjects: 0,
  parallaxX: 0,
  characterId: 'wanderer',
  animationKey: 'mage:wanderer:idle',
  animationFrame: 0,
  spellTexture: '',
  impactTexture: '',
  castPhase: 'ready',
  castRemainingMs: 0,
  attackRemainingMs: 0,
  seconds: 300,
  grounded: true,
  jumpsRemaining: 2,
  x: SPAWNS[0].x,
  y: ARENA_FLOOR_Y,
  paused: false,
  finished: false,
  shots: 0,
  hits: 0,
  projectiles: 0,
  impacts: 0,
  targetHealth: 100,
  targetResetMs: 0,
  aimAngle: 0,
  viewX: 0,
  viewY: 0,
  zoom: 1,
  health: 100,
  dead: false,
  deaths: 0,
  respawnRemainingMs: 0,
  protectionRemainingMs: 1500,
  hazardEnabled: false,
  regenerating: false,
  regenDelayRemainingMs: 0,
  pickupAvailable: true,
  pickupRespawnRemainingMs: 0,
  pickups: 0,
  bodyX: SPAWNS[0].x - 14,
  bodyY: ARENA_FLOOR_Y - 60,
  bodyWidth: 28,
  bodyHeight: 60,
};

const SurvivalApp = lazy(() =>
  import('./survival/SurvivalApp').then((m) => ({ default: m.SurvivalApp })),
);
type Modal = 'credits' | 'settings' | null;

export function App() {
  const [survival, setSurvival] = useState<{ mage: MageId; map: MapId } | null>(null),
    [returnToPractice, setReturnToPractice] = useState(false);
  const [online, setOnline] = useState(
    () => new URLSearchParams(location.search).get('mode') === 'online',
  );

  const switchMode = (value: boolean, flow?: 'quick' | 'private') => {
    const url = new URL(location.href);
    if (value) url.searchParams.set('mode', 'online');
    else url.searchParams.delete('mode');
    if (value && flow) url.searchParams.set('flow', flow);
    else url.searchParams.delete('flow');
    replaceGameLocation(url);
    setOnline(value);
  };

  return online ? (
    <OnlineApp onBack={() => switchMode(false)} />
  ) : survival ? (
    <Suspense fallback={<main className="survival-loading">Opening Survival…</main>}>
      <SurvivalApp
        initialMage={survival.mage}
        initialMap={survival.map}
        onBack={() => {
          setSurvival(null);
          setReturnToPractice(true);
        }}
      />
    </Suspense>
  ) : (
    <PracticeApp
      initialEntry={returnToPractice}
      onSurvival={(mage, map) => setSurvival({ mage, map })}
      onOnline={(flow) => switchMode(true, flow)}
    />
  );
}

function PracticeApp({
  onOnline,
  onSurvival,
  initialEntry,
}: {
  onOnline: (flow: 'quick' | 'private') => void;
  onSurvival: (mage: MageId, map: MapId) => void;
  initialEntry: boolean;
}) {
  const [practiceEntry, setPracticeEntry] = useState(initialEntry);

  const [coachReplay, setCoachReplay] = useState(0);
  const host = useRef<HTMLDivElement>(null),
    bridge = useRef<GameBridge | null>(null),
    modalRef = useRef<HTMLDivElement>(null),
    guideOrigin = useRef<HomeDestination | null>(null),
    guideReturnFocus = useRef(false);

  const [selectedMap, setSelectedMap] = useState<MapId>(() => {
    try {
      return getMapId(localStorage.getItem('strike.map'));
    } catch {
      return 'skywood';
    }
  });

  const [selected, setSelected] = useState<MageId>(() => {
      try {
        return getMageId(localStorage.getItem('strike.character'));
      } catch {
        return 'wanderer';
      }
    }),
    [choosing, setChoosing] = useState(
      () =>
        new URLSearchParams(location.search).get('screen') === 'mages' ||
        new URLSearchParams(location.search).get('screen') === 'arenas' ||
        new URLSearchParams(location.search).get('screen') === 'guide',
    );

  const [ready, setReady] = useState(false),
    [error, setError] = useState(''),
    [playing, setPlaying] = useState(false),
    [snapshot, setSnapshot] = useState(initial),
    [modal, setModal] = useState<Modal>(null);

  const [reduced, setReduced] = useState(() => {
    try {
      return (
        localStorage.getItem('strike.reduced') === 'true' ||
        matchMedia('(prefers-reduced-motion: reduce)').matches
      );
    } catch {
      return false;
    }
  });

  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  const [stickSensitivity, setStickSensitivity] = useState(() => {
    try {
      const saved = localStorage.getItem('strike.aimSensitivity');
      return saved === null ? AIM_FIRE.sensitivity : aimSensitivity(Number(saved));
    } catch {
      return AIM_FIRE.sensitivity;
    }
  });

  useMasteryEvents(snapshot.characterId, {
    air: playing && !snapshot.grounded && snapshot.jumpsRemaining === 0,
    hits: snapshot.basicHits,
    skillHits: snapshot.signatureHits,
    casts: snapshot.abilityCasts,
  });
  const [selectionFocus, setSelectionFocus] = useState<HomeDestination>(() =>
    new URLSearchParams(location.search).get('screen') === 'mages'
      ? 'mages'
      : new URLSearchParams(location.search).get('screen') === 'arenas'
        ? 'arenas'
        : new URLSearchParams(location.search).get('screen') === 'guide'
          ? 'guide'
          : 'practice',
  );

  useAudioMix(
    playing
      ? 'training'
      : choosing && (selectionFocus === 'mages' || selectionFocus === 'practice')
        ? 'mages'
        : 'menu',
    playing ? snapshot.mapId : undefined,
    playing && (snapshot.paused || !!modal),
  );

  const choose = (destination: HomeDestination) => {
    setPracticeEntry(destination === 'practice');
    setSelectionFocus(destination);
    setChoosing(true);
    const url = new URL(location.href);
    if (destination === 'mages' || destination === 'arenas' || destination === 'guide')
      url.searchParams.set('screen', destination);
    else url.searchParams.delete('screen');
    replaceGameLocation(url);
  };

  const closeSelection = () => {
    setChoosing(false);
    const url = new URL(location.href);
    url.searchParams.delete('screen');
    replaceGameLocation(url);
  };

  useEffect(() => {
    if (guideReturnFocus.current) {
      guideReturnFocus.current = false;
      document
        .querySelector<HTMLElement>('.home-nav button:last-child')
        ?.focus({ preventScroll: true });
      return;
    }
    if (!choosing) return;
    const id = requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(
          selectionFocus === 'guide'
            ? '.guide-steps [aria-selected=true]'
            : selectionFocus === 'arenas'
              ? '.arena-gallery-card[aria-pressed=true]'
              : selectionFocus === 'mages'
                ? '.mage-gallery-card[aria-pressed=true]'
                : '.mage-choice[aria-pressed=true]',
        )
        ?.focus({ preventScroll: selectionFocus === 'arenas' || selectionFocus === 'guide' }),
    );
    return () => cancelAnimationFrame(id);
  }, [choosing, selectionFocus, practiceEntry]);

  const openGuide = () => {
    guideOrigin.current = choosing ? selectionFocus : null;
    choose('guide');
  };

  const backFromGuide = () => {
    guideReturnFocus.current = true;
    const origin = guideOrigin.current;
    if (origin && origin !== 'guide') choose(origin);
    else closeSelection();
  };

  useEffect(() => {
    if (playing || !choosing || selectionFocus !== 'guide' || modal) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        backFromGuide();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const sendTouch = useCallback((input: TouchInput) => bridge.current?.touch(input), []);

  useEffect(() => {
    try {
      localStorage.setItem('strike.aimSensitivity', String(stickSensitivity));
    } catch {
      /* Optional storage. */
    }
  }, [stickSensitivity]);

  const needsTraining = playing || (choosing && !practiceEntry && selectionFocus === 'practice');
  useEffect(() => {
    if (!needsTraining) {
      setReady(false);
      return;
    }
    let cancelled = false,
      destroy: (() => void) | undefined;

    import('./game/Arena')
      .then(async ({ createArena }) => {
        if (cancelled) return;
        const game = await createArena(host.current!, {
          ready: (value) => {
            if (!cancelled) {
              bridge.current = value;
              value.settings(reducedRef.current);
              setReady(true);
            }
          },
          snapshot: (value) => {
            if (!cancelled) setSnapshot(value);
          },
          pause: (value) => {
            if (!cancelled) setSnapshot((s) => ({ ...s, paused: value }));
          },
          error: (message) => {
            if (!cancelled) setError(message);
          },
        });
        game.canvas.setAttribute(
          'aria-label',
          'SORCERIFT Mage arena. Move A/D, double jump Space twice, aim mouse, click or F to cast. Touch: left stick moves; right stick aims and fires outside its centre; release to stop. Jump twice and drag the separate signature control.',
        );
        destroy = () => game.destroy(true);
        if (cancelled) destroy();
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      });
    return () => {
      cancelled = true;
      bridge.current = null;
      destroy?.();
    };

    // Engine lifecycle stays independent of settings changes.

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsTraining]);

  useEffect(() => {
    try {
      localStorage.setItem('strike.map', selectedMap);
    } catch {}
  }, [selectedMap]);

  useEffect(() => {
    try {
      localStorage.setItem('strike.character', selected);
    } catch {
      /* Optional storage. */
    }
  }, [selected]);

  useEffect(() => {
    bridge.current?.settings(reduced);
    try {
      localStorage.setItem('strike.reduced', String(reduced));
    } catch {
      /* Optional storage. */
    }
  }, [reduced]);

  useEffect(() => {
    if (modal !== 'credits') return;
    const previous = document.activeElement as HTMLElement;
    const box = modalRef.current!;
    const items = () =>
      Array.from(box.querySelectorAll<HTMLElement>('button,input,select,a[href]'));
    items()[0]?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!playing && selectionFocus === 'guide') e.stopPropagation();
        setModal(null);
      }
      if (e.key === 'Tab') {
        const all = items(),
          first = all[0],
          last = all.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      previous?.focus();
    };
  }, [modal]);

  const ability = useCallback((input: SignatureInput) => bridge.current?.ability(input), []);

  const jump = useCallback(() => bridge.current?.jump(), []);

  const start = () => {
    bridge.current?.start(selected, selectedMap);
    setChoosing(false);
    setPlaying(true);
  };
  const menu = () => {
    bridge.current?.menu();
    setPracticeEntry(false);
    closeSelection();
    setPlaying(false);
  };
  const pause = (value: boolean) => {
    if (!value && snapshot.graphicsLost) return;
    bridge.current?.pause(value);
    setSnapshot((s) => ({ ...s, paused: value }));
  };

  const fullscreen = async () => {
    try {
      const host = gameFullscreenDocument();
      if (host.fullscreenElement) await host.exitFullscreen();
      else await host.documentElement.requestFullscreen();
    } catch {
      setError('Fullscreen is unavailable here. You can continue in the browser.');
    }
  };

  const character = CHARACTERS[snapshot.characterId],
    basicProfile = PROFILES[snapshot.characterId];

  const data = Object.fromEntries(
    Object.entries(snapshot).map(([key, value]) => [
      `data-${key === 'x' ? 'player-x' : key === 'y' ? 'player-y' : key === 'seconds' ? 'session-seconds' : key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}`,
      String(value),
    ]),
  );

  return (
    <main
      className={`${playing ? 'is-playing' : choosing ? 'is-choosing' : 'in-menu'} ${reduced ? 'reduced' : ''} ${snapshot.abilityAiming ? 'is-targeting' : ''} ${!playing && !choosing ? 'has-home' : ''} ${!playing && choosing && selectionFocus === 'mages' ? 'is-mage-gallery' : ''} ${!playing && choosing && selectionFocus === 'arenas' ? 'is-arena-gallery' : ''} ${!playing && choosing && selectionFocus === 'guide' ? 'is-guide-screen' : ''}`}
      onClickCapture={(event) => {
        const button = (event.target as HTMLElement).closest('button');
        if (!playing && button && !button.disabled)
          gameAudio.click(
            button.matches('.play-button,.mage-choice,.mage-gallery-card,.arena-gallery-card'),
          );
      }}
    >
      <div className="game-host" ref={host} {...data} />
      <div className="vignette" />
      {needsTraining && !ready && !error && (
        <div className="sorcerift-loading" role="status">
          <SorceriftBrand priority />
          <p>OPENING THE RIFT…</p>
        </div>
      )}
      {!playing ? (
        <HomeHeader onHome={menu} onSettings={() => setModal('settings')} />
      ) : (
        <header className="topbar">
          <button className="brand" aria-label="SORCERIFT main menu" onClick={menu}>
            <SorceriftBrand compact />
          </button>
          <span className="build-label">PRACTICE / FOUR MAGES</span>
          <div>
            <button className="icon-button" aria-label="Enter fullscreen" onClick={fullscreen}>
              <UIIcon name="fullscreen" />
            </button>
            <button
              className="icon-button"
              aria-label="Settings"
              aria-hidden={snapshot.paused || undefined}
              disabled={snapshot.paused}
              onClick={() => {
                pause(true);
                setModal('settings');
              }}
            >
              <UIIcon name="settings" />
            </button>
          </div>
        </header>
      )}

      {!playing && practiceEntry ? (
        <PracticeModes
          onTraining={() => {
            setPracticeEntry(false);
            setChoosing(true);
            setSelectionFocus('practice');
          }}
          onSurvival={() => onSurvival(selected, selectedMap)}
          onBack={() => {
            setPracticeEntry(false);
            closeSelection();
          }}
        />
      ) : !playing ? (
        choosing ? (
          selectionFocus === 'guide' ? (
            <GuideScreen
              selected={selected}
              onBack={backFromGuide}
              onPlay={closeSelection}
              onMages={() => choose('mages')}
              onArenas={() => choose('arenas')}
              onPractice={(mage) => {
                if (mage) setSelected(mage);
                choose('practice');
              }}
              onCredits={() => setModal('credits')}
            />
          ) : selectionFocus === 'mages' ? (
            <MageGallery
              selected={selected}
              onSelect={setSelected}
              onBack={closeSelection}
              onArenas={() => choose('arenas')}
              onGuide={openGuide}
            />
          ) : selectionFocus === 'arenas' ? (
            <ArenaGallery
              selected={selectedMap}
              onSelect={setSelectedMap}
              onBack={closeSelection}
              onMages={() => choose('mages')}
              onGuide={openGuide}
              onStart={() => choose('practice')}
              ready={true}
            />
          ) : (
            <MageSelection
              selected={selected}
              onSelect={setSelected}
              onStart={start}
              onBack={() => setChoosing(false)}
              ready={ready}
              map={selectedMap}
              onMap={setSelectedMap}
            />
          )
        ) : (
          <HomeScreen
            mage={selected}
            ready={true}
            onChoose={choose}
            onGuide={openGuide}
            onOnline={onOnline}
          />
        )
      ) : (
        <>
          <section className="hud" aria-label="Practice status">
            <div
              className={`player-hud ${snapshot.regenerating ? 'is-regenerating' : ''}`}
              aria-label={`Player health ${Math.ceil(snapshot.health)} of 100`}
            >
              <MagePortrait id={snapshot.characterId} />
              <div>
                <span className="eyebrow">
                  {character.name.toUpperCase()}{' '}
                  <i>
                    {snapshot.dead
                      ? 'DOWN'
                      : snapshot.protectionRemainingMs > 0
                        ? 'SHIELD'
                        : snapshot.regenerating
                          ? 'REGEN'
                          : snapshot.concealed
                            ? 'HIDDEN'
                            : 'YOU'}
                  </i>
                </span>
                <HealthMeter health={snapshot.health} />
              </div>
            </div>
            <div className="timer">
              <span>EXPLORATION</span>
              <strong>{formatTime(snapshot.seconds)}</strong>
              <small>{MAPS[snapshot.mapId].name.toUpperCase()}</small>
            </div>
            <button
              className="pause-button"
              aria-label="Pause practice"
              onClick={() => pause(true)}
            >
              <UIIcon name="pause" />
            </button>
          </section>

          <div className="target-hud" aria-label="Training target status">
            <span>TRAINING TARGET</span>
            <strong>
              {snapshot.targetHealth
                ? `${snapshot.targetHealth} / 100`
                : `RESET ${Math.ceil(snapshot.targetResetMs / 1000)}s`}
            </strong>
            <small>
              {snapshot.hits} HITS · {snapshot.shots} SPELLS
            </small>
            <em aria-label="Health pickup">
              {snapshot.pickupAvailable
                ? '+ HEALTH PACK · READY'
                : `+ HEALTH PACK · ${Math.ceil(snapshot.pickupRespawnRemainingMs / 1000)}s`}
            </em>
          </div>

          {snapshot.protectionRemainingMs > 0 && !snapshot.dead && (
            <div className="protection-notice" role="status">
              SPAWN SHIELD <span>{(snapshot.protectionRemainingMs / 1000).toFixed(1)}s</span>
            </div>
          )}

          {!snapshot.dead &&
            snapshot.health < RULES.maxHealth &&
            snapshot.protectionRemainingMs === 0 && (
              <div
                className={`protection-notice recovery-notice ${snapshot.regenerating ? 'healing' : ''}`}
                aria-label="Health regeneration"
              >
                {snapshot.regenerating ? (
                  <>
                    HEALING <span>+8 HP/s</span>
                  </>
                ) : (
                  <>
                    RECOVER IN{' '}
                    <span>
                      {(Math.ceil(snapshot.regenDelayRemainingMs / 100) / 10).toFixed(1)}s
                    </span>
                  </>
                )}
              </div>
            )}

          {snapshot.dead && !snapshot.paused && !modal && (
            <section className="respawn-notice" aria-label="Respawn countdown">
              <span className="eyebrow">{snapshot.deaths} DOWN</span>
              <h2>{character.name} down.</h2>
              <p>
                Returning in <strong>{(snapshot.respawnRemainingMs / 1000).toFixed(1)}s</strong>
              </p>
              <small>100 HP + 1.5s shield on return</small>
            </section>
          )}

          <div className="controls-strip">
            {[
              'A / D · MOVE',
              'SPACE ×2 · DOUBLE JUMP',
              'MOUSE · AIM',
              'CLICK / F · BASIC',
              'HOLD Q · SKILL',
              'ESC · PAUSE',
            ].join('\u2003')}
          </div>

          {!snapshot.paused && !modal && !snapshot.dead && (
            <TouchControls
              onAbility={ability}
              abilityName={basicProfile.ability}
              cooldownMs={snapshot.abilityCooldownMs}
              abilityTotalMs={basicProfile.cooldownMs}
              onInput={sendTouch}
              sensitivity={stickSensitivity}
              canTarget={
                snapshot.castPhase !== 'windup' && !snapshot.animationKey.endsWith(':hurt')
              }
              abilityAiming={snapshot.abilityAiming}
              onJump={jump}
              spellName={basicProfile.name}
              attackMs={snapshot.attackRemainingMs}
              attackTotalMs={basicProfile.intervalMs}
              jumpsRemaining={snapshot.jumpsRemaining}
            />
          )}

          <PracticeCoach key={coachReplay} replay={coachReplay} state={snapshot} />
          <div className="touch-note">LEFT: MOVE · RIGHT: AIM + FIRE · JUMP ×2 · DRAG SKILL</div>

          {snapshot.paused && !modal && (
            <div className="overlay">
              <section className="pause-card">
                <span className="eyebrow">SORCERIFT / PRACTICE</span>
                <h2>{snapshot.finished ? 'Practice complete.' : 'Take a breath.'}</h2>
                <p>The islands will be right here.</p>
                {!snapshot.finished && (
                  <label className="damage-trial-toggle">
                    <span>
                      <strong>Damage trial</strong>
                      <small>Arms the central hazard · 25 HP / 0.75s</small>
                    </span>
                    <input
                      type="checkbox"
                      checked={snapshot.hazardEnabled}
                      onChange={(e) => bridge.current?.hazard(e.target.checked)}
                    />
                  </label>
                )}
                {!snapshot.finished && (
                  <>
                    <label className="damage-trial-toggle">
                      <span>
                        <strong>Three-target drill</strong>
                        <small>
                          Targets A, B and C in the central courtyard for splash, chains and
                          piercing
                        </small>
                      </span>
                      <input
                        type="checkbox"
                        checked={snapshot.drill}
                        onChange={(e) => bridge.current?.drill(e.target.checked)}
                      />
                    </label>
                    <label className="damage-trial-toggle">
                      <span>
                        <strong>Moving targets</strong>
                        <small>
                          B jumps; C patrols. Prison slows C but never blocks B jumping.
                        </small>
                      </span>
                      <input
                        type="checkbox"
                        disabled={!snapshot.drill}
                        checked={snapshot.movingTargets}
                        onChange={(e) => bridge.current?.movingTargets(e.target.checked)}
                      />
                    </label>
                  </>
                )}
                <label className="damage-trial-toggle">
                  <span>
                    <strong>Portal Shift lab · Practice only</strong>
                    <small>
                      Optional 3s warning, 7s portals. Walk in to travel; jump over to avoid.
                    </small>
                  </span>
                  <input
                    type="checkbox"
                    checked={snapshot.portalLab}
                    onChange={(e) => bridge.current?.portalLab(e.target.checked)}
                  />
                </label>
                <button
                  className="play-button"
                  onClick={() => (snapshot.finished ? start() : pause(false))}
                >
                  {snapshot.finished ? 'EXPLORE AGAIN' : 'RESUME EXPLORATION'}
                </button>
                {!snapshot.finished && (
                  <button className="text-button" onClick={start}>
                    Restart session
                  </button>
                )}
                <button
                  className="text-button"
                  onClick={() => {
                    setCoachReplay((n) => n + 1);
                    pause(false);
                  }}
                >
                  Replay Practice steps
                </button>
                <button className="text-button" onClick={() => setModal('settings')}>
                  Settings
                </button>
                <button className="text-button" onClick={menu}>
                  Return to menu
                </button>
              </section>
            </div>
          )}
        </>
      )}

      {error && (
        <div className="error-toast" role="alert">
          {error}
          <button aria-label="Dismiss error" onClick={() => setError('')}>
            <UIIcon name="close" />
          </button>
        </div>
      )}

      {modal === 'settings' && (
        <SettingsDialog
          onClose={() => setModal(null)}
          sensitivity={stickSensitivity}
          onSensitivity={setStickSensitivity}
          reducedMotion={{ enabled: reduced, setEnabled: setReduced }}
        />
      )}

      {modal === 'credits' && (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModal(null);
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
            ref={modalRef}
          >
            <button className="close" aria-label="Close dialog" onClick={() => setModal(null)}>
              <UIIcon name="close" />
            </button>
            <span className="eyebrow">SORCERIFT / CREDITS</span>
            <h2 id="modal-title">Made with magic.</h2>
            <ul className="guide-credits-list">
              <li>
                <strong>Wanderer, Fire &amp; Lightning</strong>CraftPix - Freebie Products licence.
              </li>
              <li>
                <strong>Wizard</strong>LuizMelo - CC0.
              </li>
              <li>
                <strong>Arenas</strong>CraftPix (Skywood / Marsh); Ansimuz (Citadel, CC0).
              </li>
              <li>
                <strong>Magic effects &amp; interface</strong>Ansimuz Gothicvania Magic Pack (CC0);
                original interface icons. Full provenance is retained in ASSETS.md.
              </li>
            </ul>
          </div>
        </div>
      )}
    </main>
  );
}
