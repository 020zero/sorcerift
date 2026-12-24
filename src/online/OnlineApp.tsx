import { useAudioMix } from '../audio/AudioSettings';
import { gameAudio } from '../audio/gameAudio';
import { useMasteryEvents } from '../MasteryPanel';
import { HealthMeter } from '../HealthMeter';
import { useControlPreferences } from '../controlPreferences';
import { useEffect, useRef, useState } from 'react';
import { OnlineConnection } from './client';
import { replaceGameLocation } from '../gameWindow';
import { CHARACTERS, getMageId, type MageId } from '../game/characters';
import { MAPS, getMapId, type MapId } from '../game/maps';
import { PROFILES } from '../game/combatProfiles';
import { formatTime, platformsFor } from '../game/config';
import { coverPartsFor } from '../game/tactics';
import { MagePortrait } from '../MagePortrait';
import { TouchControls } from '../TouchControls';
import { AIM_FIRE, aimSensitivity } from '../aimFire';
import type { OnlineBridge } from './OnlineScene';
import {
  ArcaneSeal,
  LobbyScreen,
  OnlineHeader,
  OnlineNotice,
  RiftButton,
  SetupScreen,
  clickSound,
  readableOnlineError,
  type Entry,
  type RoundLength,
  type SetupView,
} from './OnlineLobby';
import { MatchCountdown, MatchScore, RiftDialog } from './OnlineMatchPanels';
import './online.css';
import './multiplayer-theme.css';

interface RoomSetup {
  map: MapId;
  duration: RoundLength | '';
  sent: boolean;
}
function initialView(): SetupView {
  const flow = new URLSearchParams(location.search).get('flow');
  return flow === 'quick' || flow === 'join' ? flow : 'create';
}
function savedChoice(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function OnlineApp({ onBack }: { onBack: () => void }) {
  const [connection] = useState(() => new OnlineConnection());
  const [, refresh] = useState(0);
  const [name, setName] = useState('Mage');
  const [mage, setMage] = useState<MageId>(() => getMageId(savedChoice('strike.character')));
  const [map, setMap] = useState<MapId>(() => getMapId(savedChoice('strike.map')));
  const [duration, setDuration] = useState<RoundLength | ''>('');
  const [view, updateView] = useState<SetupView>(initialView);
  const [code, setCode] = useState('');
  const [entry, setEntry] = useState<Entry | null>(null);
  const [roomSetup, setRoomSetup] = useState<RoomSetup | null>(null);
  const request = useRef<AbortController | null>(null);
  const previous = useRef({ code: '', ready: false, found: false, error: '' });
  const { lowEffects } = useControlPreferences();

  useEffect(() => {
    const off = connection.subscribe(() => refresh((n) => n + 1));
    connection.resume();
    return () => {
      request.current?.abort();
      off();
      connection.dispose();
    };
  }, [connection]);

  const state = connection.state;
  const self = state?.players.find((player) => player.id === connection.credentials?.id);
  const connected = connection.status === 'Connected';
  const settingsPending = !!state && !!roomSetup;
  useEffect(() => {
    if (!roomSetup) return;
    // Settings sent just before a drop may never have arrived. Send them again.
    if (!connected) {
      if (roomSetup.sent) setRoomSetup({ ...roomSetup, sent: false });
      return;
    }
    if (!state || state.phase !== 'lobby' || self?.host === undefined) return;
    if (!self.host) {
      setRoomSetup(null);
      return;
    }
    const mapNeeded = state.map !== roomSetup.map;
    const durationNeeded = !!roomSetup.duration && state.durationMs !== roomSetup.duration * 1000;
    if ((!mapNeeded && !durationNeeded) || connection.error) {
      setRoomSetup(null);
      return;
    }
    if (roomSetup.sent) return;
    setRoomSetup({ ...roomSetup, sent: true });
    if (mapNeeded) connection.send({ type: 'arena', map: roomSetup.map });
    if (durationNeeded && roomSetup.duration)
      connection.send({ type: 'duration', seconds: roomSetup.duration });
  }, [connection, connection.error, connected, roomSetup, self?.host, state]);

  const room = state?.code ?? '';
  const found =
    !!state && !state.private && state.players.filter((player) => player.connected).length >= 2;
  const ready = !!self?.ready;
  const error = connection.error;
  useEffect(() => {
    const before = previous.current;
    if (error && before.error !== error)
      gameAudio.play('unavailable', { ui: true, priority: 3, volume: 0.3 });
    else if ((room && room !== before.code) || (found && !before.found) || (ready && !before.ready))
      gameAudio.play('select', { ui: true, priority: 2, volume: 0.32 });
    previous.current = { code: room, found, ready, error };
  }, [room, found, ready, error]);
  useEffect(() => {
    if (state?.phase === 'lobby' && state.players.length >= 2 && self?.ready)
      void import('./OnlineScene').catch(() => {});
  }, [state?.phase, state?.players.length, self?.ready]);

  const chooseMage = (id: MageId) => {
    setMage(id);
    try {
      localStorage.setItem('strike.character', id);
    } catch {
      /* Optional selection storage. */
    }
  };
  const setView = (next: SetupView) => {
    if (next === view) return;
    connection.leave();
    setEntry(null);
    setRoomSetup(null);
    const url = new URL(location.href);
    url.searchParams.set('flow', next === 'create' ? 'private' : next);
    replaceGameLocation(url);
    updateView(next);
  };
  const cancel = () => {
    request.current?.abort();
    request.current = null;
    connection.leave();
    setEntry(null);
    setRoomSetup(null);
  };
  const exit = () => {
    cancel();
    onBack();
  };
  const join = async (kind: Entry) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setEntry(kind);
    setRoomSetup(kind === 'rooms' ? { map, duration, sent: false } : null);
    await connection.join(kind, name, mage, kind === 'join' ? code : undefined, controller.signal);
    if (request.current !== controller) return;
    request.current = null;
    if (!connection.credentials) {
      setEntry(null);
      setRoomSetup(null);
    }
  };
  const waiting =
    !state && ((entry && (!error || connection.credentials)) || connection.credentials)
      ? (entry ?? 'join')
      : null;
  useAudioMix('menu', undefined, false, 0, !state || state.phase === 'lobby');

  if (state && self && state.phase !== 'lobby')
    return <OnlineMatch connection={connection} onExit={exit} />;
  return (
    <main
      className="online-shell rift-ui"
      data-low-effects={lowEffects}
      onClickCapture={(event) => clickSound(event.target)}
    >
      <div className="rift-shell-inner">
        <OnlineHeader onBack={exit} />
        {state && self ? (
          <LobbyScreen
            state={state}
            self={self}
            connected={connected}
            error={error}
            configuring={settingsPending}
            map={(id) => {
              if (id !== state.map) connection.send({ type: 'arena', map: id });
            }}
            mage={(id) => {
              if (id !== self.mage) {
                connection.send({ type: 'select', mage: id });
                chooseMage(id);
              }
            }}
            round={(seconds) => {
              gameAudio.click(true);
              connection.send({ type: 'duration', seconds });
            }}
            ready={() => connection.send({ type: 'ready', ready: !self.ready })}
            start={() => connection.send({ type: 'start' })}
            leave={cancel}
          />
        ) : (
          <SetupScreen
            view={view}
            setView={setView}
            name={name}
            setName={setName}
            mage={mage}
            chooseMage={chooseMage}
            map={map}
            chooseMap={setMap}
            duration={duration}
            chooseDuration={setDuration}
            code={code}
            setCode={setCode}
            pending={waiting}
            error={error}
            join={(kind) => void join(kind)}
            cancel={cancel}
          />
        )}
      </div>
    </main>
  );
}

function OnlineMatch({ connection, onExit }: { connection: OnlineConnection; onExit: () => void }) {
  const host = useRef<HTMLDivElement>(null),
    bridge = useRef<OnlineBridge | null>(null),
    [error, setError] = useState(''),
    [aiming, setAiming] = useState(false),
    [score, setScore] = useState(false),
    [controls, setControls] = useState(0),
    [graphicsLost, setGraphicsLost] = useState(false);
  const [leaving, setLeaving] = useState(false),
    [rematchPending, setRematchPending] = useState(false);
  const { lowEffects } = useControlPreferences();
  const state = connection.state!,
    self = state.players.find((p) => p.id === connection.credentials?.id)!;
  useEffect(() => {
    let cancelled = false,
      destroy: (() => void) | undefined;
    import('./OnlineScene')
      .then(({ createOnlineArena }) => {
        if (cancelled) return;
        const game = createOnlineArena(host.current!, connection, {
          ready: (b) => {
            bridge.current = b;
            setControls((n) => n + 1);
          },
          targeting: setAiming,
          error: setError,
          graphics: setGraphicsLost,
        });
        destroy = () => game.destroy(true);
        if (cancelled) destroy();
      })
      .catch((e) => setError(String(e)));
    return () => {
      cancelled = true;
      bridge.current = null;
      destroy?.();
    };
  }, [connection]);
  const [sensitivity, setSensitivity] = useState(() => {
    try {
      return aimSensitivity(
        Number(localStorage.getItem('strike.aimSensitivity') ?? AIM_FIRE.sensitivity),
      );
    } catch {
      return AIM_FIRE.sensitivity;
    }
  });
  useEffect(() => {
    bridge.current?.suspend(
      score || leaving || graphicsLost || connection.delayed || state.phase === 'finished',
    );
  }, [score, leaving, state.phase, controls, graphicsLost, connection.delayed]);
  useMasteryEvents(self.mage, {
    air: !self.grounded && self.jumps === 0,
    hits: self.basicHits ?? 0,
    skillHits: self.signatureHits ?? 0,
    casts: self.casts,
  });
  const profile = PROFILES[self.mage],
    finished = state.phase === 'finished',
    connected = connection.status === 'Connected';
  useEffect(() => {
    if (!connected) setRematchPending(false);
  }, [connected]);
  const countdown = Math.ceil((state.countdownMs ?? 0) / 1000);
  const previousCount = useRef(0);
  useEffect(() => {
    if (countdown > 0 && previousCount.current !== countdown)
      gameAudio.play('ui', { ui: true, priority: 3, volume: 0.36 });
    previousCount.current = countdown;
  }, [countdown]);
  useAudioMix(
    finished ? (state.winnerIds.includes(self.id) ? 'victory' : 'defeat') : 'online',
    finished ? undefined : state.map,
    !finished && (score || leaving || graphicsLost || connection.delayed),
  );
  const changeSensitivity = (value: number) => {
    const next = aimSensitivity(value);
    setSensitivity(next);
    try {
      localStorage.setItem('strike.aimSensitivity', String(next));
    } catch {
      /* Optional control storage. */
    }
  };
  const box = { x: self.x ?? 0, y: self.y ?? 0, width: self.width, height: self.height },
    foot = box.y + box.height;
  const support =
    coverPartsFor(state.map).find(
      (p) =>
        self.grounded &&
        Math.abs(foot - p.y) < 1.1 &&
        box.x + box.width > p.x &&
        box.x < p.x + p.width,
    )?.coverId ?? '';
  const platform =
    platformsFor(state.map).find(
      (p) =>
        self.grounded &&
        Math.abs(foot - p.y) < 1.1 &&
        box.x + box.width > p.x &&
        box.x < p.x + p.width,
    )?.id ?? (support ? 'cover:' + support : '');
  const diagnostics = {
    'data-platform-id': platform,
    'data-standing-on-cover': support,
    'data-session-seconds': state.remainingMs / 1000,
    'data-dead': self.health === 0,
    'data-paused': false,
    'data-body-x': box.x,
    'data-body-y': box.y,
    'data-body-width': box.width,
    'data-body-height': box.height,
  };
  return (
    <main
      className={`is-playing online-match rift-ui ${aiming ? 'is-targeting' : ''}`}
      data-low-effects={lowEffects}
    >
      <div
        className="game-host online-host"
        ref={host}
        {...diagnostics}
        data-room-code={state.code}
        data-player-id={self.id}
        data-map-id={state.map}
        data-player-x={self.x === null ? 0 : self.x + self.width / 2}
        data-player-y={self.y === null ? 0 : self.y + self.height}
        data-body-vx={self.vx}
        data-body-vy={self.vy}
        data-grounded={self.grounded}
        data-health={self.health}
        data-deaths={self.deaths}
        data-jumps-remaining={self.jumps}
        data-shots={self.shots}
        data-ability-casts={self.casts}
        data-ability-cooldown-ms={self.cooldownMs}
        data-concealed={self.concealed}
        data-remaining-ms={state.remainingMs}
        data-player-count={state.players.length}
        data-state={JSON.stringify(state)}
        data-controls={controls}
        data-countdown-ms={state.countdownMs ?? 0}
      />
      {controls === 0 && !error && (
        <div className="rift-match-loading" role="status">
          <ArcaneSeal animated />
          <p>Opening the arena…</p>
        </div>
      )}
      <header className="online-match-top">
        <span>{MAPS[state.map].name}</span>
        <RiftButton
          onClick={() => {
            gameAudio.click();
            setScore(true);
          }}
        >
          Scoreboard
        </RiftButton>
        <RiftButton
          onClick={() => {
            gameAudio.click();
            setLeaving(true);
          }}
        >
          Leave
        </RiftButton>
      </header>
      <section className="hud online-hud" aria-label="Online status">
        <div className="player-hud">
          <MagePortrait id={self.mage} />
          <div>
            <span className="eyebrow">
              {CHARACTERS[self.mage].name} ·{' '}
              {self.health === 0
                ? 'DOWN'
                : self.concealed
                  ? 'HIDDEN'
                  : self.protectedMs > 0
                    ? 'SHIELD'
                    : state.prisonSlows?.[self.id]
                      ? 'SLOWED'
                      : 'YOU'}
            </span>
            <HealthMeter health={self.health} />
          </div>
        </div>
        <div className="timer">
          <span>FREE-FOR-ALL</span>
          <strong>{formatTime(state.remainingMs / 1000)}</strong>
          <small>
            {self.kills} K / {self.deaths} D
          </small>
        </div>
      </section>
      {graphicsLost || connection.delayed || !connected || error || connection.error ? (
        <div className="online-connection-banner">
          <OnlineNotice error={!!(error || connection.error)}>
            {error || connection.error
              ? readableOnlineError(error || connection.error)
              : graphicsLost
                ? 'Restoring graphics…'
                : connection.delayed
                  ? 'Connection delayed. Waiting for the server…'
                  : 'Reconnecting to the match…'}
          </OnlineNotice>
        </div>
      ) : null}
      {countdown > 0 && <MatchCountdown seconds={countdown} map={state.map} />}
      {self.health === 0 && !finished && (
        <div className="online-respawn">RESPAWNING {Math.ceil(self.respawnMs / 1000)}s</div>
      )}
      {!connection.delayed &&
        !graphicsLost &&
        !score &&
        !leaving &&
        !finished &&
        !state.countdownMs &&
        connected &&
        self.health > 0 && (
          <TouchControls
            onInput={(input) => bridge.current?.touch(input)}
            onJump={() => bridge.current?.jump()}
            jumpsRemaining={self.jumps}
            spellName={profile.name}
            attackMs={self.attackMs}
            attackTotalMs={profile.intervalMs}
            onAbility={(input) => bridge.current?.ability(input)}
            abilityName={profile.ability}
            cooldownMs={self.cooldownMs}
            abilityTotalMs={profile.cooldownMs}
            canTarget={self.clip !== 'cast' && self.clip !== 'hurt'}
            abilityAiming={aiming}
            sensitivity={sensitivity}
          />
        )}
      {(score || finished) && (
        <MatchScore
          state={state}
          self={self}
          connected={connected}
          rtt={connection.rtt}
          sensitivity={sensitivity}
          onSensitivity={changeSensitivity}
          waiting={rematchPending && !connection.error}
          error={connection.error ? readableOnlineError(connection.error) : ''}
          onClose={finished ? onExit : () => setScore(false)}
          onRematch={() => {
            connection.send({ type: 'rematch' });
            setRematchPending(true);
          }}
        />
      )}
      {leaving && !finished && (
        <RiftDialog
          label="Leave match"
          className="rift-leave-dialog"
          onCancel={() => setLeaving(false)}
        >
          <ArcaneSeal icon="back" />
          <h2>Leave this match?</h2>
          <p>The other players can keep playing.</p>
          <div>
            <RiftButton onClick={() => setLeaving(false)}>Stay</RiftButton>
            <RiftButton tone="danger" onClick={onExit}>
              Leave Match
            </RiftButton>
          </div>
        </RiftDialog>
      )}
    </main>
  );
}
