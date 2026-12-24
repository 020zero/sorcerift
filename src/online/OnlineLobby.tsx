import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { AudioSettings } from '../audio/AudioSettings';
import { gameAudio } from '../audio/gameAudio';
import { MapSelection } from '../MapSelection';
import { MagePortrait } from '../MagePortrait';
import { SorceriftBrand } from '../SorceriftBrand';
import { UIIcon, abilityIcon, type UIIconName } from '../UIIcon';
import { CHARACTERS, PLAYABLE_CHARACTERS, type MageId } from '../game/characters';
import { PROFILES } from '../game/combatProfiles';
import type { MapId } from '../game/maps';
import type { PublicPlayer, RoomSnapshot } from './protocol';
import { NET } from './rules';

export type SetupView = 'quick' | 'create' | 'join';
export type RoundLength = 90 | 120 | 180;
export type Entry = 'quick' | 'rooms' | 'join';
const abilityDescription: Record<MageId, string> = {
  wanderer: 'Teleport to a clear point in view.',
  fire: 'Call down a meteor at your target.',
  lightning: 'Strike a target and chain to nearby foes.',
  wizard: 'Slow and damage foes inside a field.',
};
const titles = { quick: 'Quick Match', create: 'Create a Room', join: 'Join a Room' } as const;
const normalizeCode = (value: string) =>
  value
    .toUpperCase()
    .replace(/[^A-Z2-9]/g, '')
    .slice(0, 8);

export function RiftButton({
  tone = 'secondary',
  icon,
  className = '',
  type = 'button',
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'primary' | 'secondary' | 'danger' | 'quiet';
  icon?: UIIconName;
}) {
  return (
    <button {...props} type={type} className={'rift-button rift-' + tone + ' ' + className}>
      {icon && <UIIcon name={icon} />}
      <span>{children}</span>
    </button>
  );
}

export function ArcaneSeal({
  icon = 'crest',
  animated = false,
}: {
  icon?: UIIconName;
  animated?: boolean;
}) {
  return (
    <span className={'rift-seal' + (animated ? ' is-searching' : '')} aria-hidden="true">
      <i />
      <b />
      <UIIcon name={icon} />
    </span>
  );
}

export function OnlineNotice({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <p className={'rift-notice' + (error ? ' is-error' : '')} role={error ? 'alert' : 'status'}>
      <UIIcon name={error ? 'help' : 'network'} />
      <span>{children}</span>
    </p>
  );
}

export function readableOnlineError(message: string) {
  if (/match already started/i.test(message))
    return 'This match has already started. Join another room or ask the host for a new code.';
  if (/full or already started/i.test(message))
    return 'The room filled up or the match started before you could join.';
  if (/room is full/i.test(message))
    return 'This room is full. Ask the host for another code or try Quick Match.';
  if (/room expired|room unavailable|session expired|room closed|room retired/i.test(message))
    return 'This room is closed or the code is no longer valid. Check the code or ask for a new one.';
  if (/eight.character room code/i.test(message))
    return 'Enter the eight-character code your host shared.';
  if (
    /failed to fetch|fetch failed|networkerror|load failed|cannot reach|invalid server response/i.test(
      message,
    )
  )
    return 'Couldn’t connect to SORCERIFT. Check your connection and try again.';
  return message;
}

export function OnlineHeader({ onBack }: { onBack: () => void }) {
  return (
    <header className="rift-header">
      <RiftButton icon="back" tone="quiet" onClick={onBack} data-rift-focus>
        Back
      </RiftButton>
      <div className="online-brand">
        <SorceriftBrand priority />
      </div>
      <details className="rift-audio">
        <summary aria-label="Audio settings">
          <UIIcon name="sound" />
          <span>Audio</span>
        </summary>
        <div className="rift-panel rift-audio-panel">
          <AudioSettings />
        </div>
      </details>
    </header>
  );
}

function MageChoices({
  mage,
  select,
  disabled = false,
}: {
  mage: MageId;
  select: (id: MageId) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="rift-fieldset">
      <legend>Your Mage</legend>
      <div className="online-mages">
        {PLAYABLE_CHARACTERS.map((c) => (
          <button
            type="button"
            key={c.id}
            className={'rift-mage mage-' + c.id}
            aria-label={'Choose ' + c.name}
            aria-pressed={mage === c.id}
            disabled={disabled}
            onClick={() => select(c.id)}
          >
            <MagePortrait id={c.id} />
            <span>{c.name}</span>
            {mage === c.id && <UIIcon name="check" className="rift-choice-check" />}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function RoundControl({
  value,
  select,
  disabled = false,
  allowDefault = false,
}: {
  value: RoundLength | number | '';
  select: (value: RoundLength | '') => void;
  disabled?: boolean;
  allowDefault?: boolean;
}) {
  return (
    <label className="rift-field rift-rounds">
      <span>Round length</span>
      <select
        value={value}
        onChange={(e) => select(e.target.value ? (Number(e.target.value) as RoundLength) : '')}
        disabled={disabled}
      >
        {allowDefault && <option value="">Room default</option>}
        {!allowDefault && value !== 90 && value !== 120 && value !== 180 && (
          <option value={value}>{value} seconds</option>
        )}
        <option value={90}>90 seconds</option>
        <option value={120}>2 minutes</option>
        <option value={180}>3 minutes</option>
      </select>
    </label>
  );
}

interface SetupProps {
  view: SetupView;
  setView: (view: SetupView) => void;
  mage: MageId;
  chooseMage: (id: MageId) => void;
  map: MapId;
  chooseMap: (id: MapId) => void;
  duration: RoundLength | '';
  chooseDuration: (n: RoundLength | '') => void;
  name: string;
  setName: (s: string) => void;
  code: string;
  setCode: (s: string) => void;
  pending: Entry | null;
  error: string;
  join: (kind: Entry) => void;
  cancel: () => void;
}

export function SetupScreen(p: SetupProps) {
  const { view, setView, mage, chooseMage, code, setCode, pending, error } = p;
  const profile = PROFILES[mage],
    joinView = view === 'join',
    locked = !!pending;
  const action = view === 'quick' ? 'Find Match' : joinView ? 'Join Room' : 'Create Room';
  const kind = view === 'quick' ? 'quick' : joinView ? 'join' : 'rooms';
  const pendingTitle =
    pending === 'quick'
      ? 'Searching for players'
      : pending === 'rooms'
        ? 'Opening your room'
        : 'Joining room';

  return (
    <div className={'rift-setup rift-setup-' + view}>
      <section className="rift-gateway">
        <div className="rift-gateway-heading">
          {view !== 'quick' && (
            <span className="rift-mode">
              <UIIcon name="party" />
              Private match
            </span>
          )}
          <h1>{titles[view]}</h1>
          <p>
            {view === 'quick'
              ? 'Battle with up to six players. The host chooses an arena in the lobby.'
              : joinView
                ? 'Enter the code your host shared.'
                : 'Choose your Mage and arena, then invite friends with a room code.'}
          </p>
        </div>
        <div className="rift-gateway-mage">
          <span className="rift-gateway-orbit" aria-hidden="true" />
          <div className="rift-gateway-portrait">
            <MagePortrait id={mage} />
          </div>
          <div className="rift-gateway-caption">
            <strong>{CHARACTERS[mage].name}</strong>
            <span>
              <UIIcon name={abilityIcon(profile.ability)} />
              {profile.ability}
            </span>
            <small>{abilityDescription[mage]}</small>
          </div>
        </div>
      </section>

      <section className="rift-panel rift-setup-panel" aria-label="Online menu">
        <nav className="rift-tabs" aria-label="Multiplayer modes">
          <RiftButton
            tone="quiet"
            aria-pressed={view === 'quick'}
            disabled={locked}
            onClick={() => setView('quick')}
          >
            Quick Match
          </RiftButton>
          <RiftButton
            tone="quiet"
            aria-pressed={view === 'create'}
            disabled={locked}
            onClick={() => setView('create')}
          >
            Create
          </RiftButton>
          <RiftButton
            tone="quiet"
            aria-pressed={view === 'join'}
            disabled={locked}
            onClick={() => setView('join')}
          >
            Join by Code
          </RiftButton>
        </nav>
        {locked ? (
          <div className="rift-wait" role="status">
            <ArcaneSeal animated />
            <h2>{pendingTitle}</h2>
            <RiftButton onClick={p.cancel}>
              {pending === 'quick' ? 'Cancel matchmaking' : 'Cancel'}
            </RiftButton>
          </div>
        ) : (
          <form
            className="rift-entry"
            onSubmit={(e) => {
              e.preventDefault();
              if (p.name.trim() && (!joinView || code.length === 8)) p.join(kind);
            }}
          >
            {error && <OnlineNotice error>{readableOnlineError(error)}</OnlineNotice>}
            <div className={'rift-fields' + (joinView ? ' rift-join-fields' : '')}>
              {joinView && (
                <label className="rift-field">
                  <span>Room code</span>
                  <input
                    className="rift-code-input"
                    value={code}
                    onChange={(e) => setCode(normalizeCode(e.target.value))}
                    onPaste={(e) => {
                      const input = e.currentTarget,
                        left = input.selectionStart ?? 0,
                        right = input.selectionEnd ?? left;
                      const text = e.clipboardData.getData('text');
                      if (text) {
                        e.preventDefault();
                        setCode(normalizeCode(code.slice(0, left) + text + code.slice(right)));
                      }
                    }}
                    maxLength={8}
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="8 characters"
                  />
                </label>
              )}
              <label className="rift-field">
                <span>Player name</span>
                <input
                  value={p.name}
                  maxLength={20}
                  onChange={(e) => p.setName(e.target.value)}
                  autoComplete="nickname"
                  required
                />
              </label>
              {view === 'create' && (
                <RoundControl value={p.duration} select={p.chooseDuration} allowDefault />
              )}
            </div>
            <MageChoices mage={mage} select={chooseMage} />
            {view === 'create' && (
              <MapSelection selected={p.map} onSelect={p.chooseMap} variant="online" />
            )}
            <div className="rift-form-footer">
              <RiftButton
                tone="primary"
                icon={view === 'quick' ? 'swords' : joinView ? 'arrow' : 'party'}
                type="submit"
                aria-label={view === 'create' ? 'Create Private Room' : undefined}
                disabled={!p.name.trim() || (joinView && code.length !== 8)}
              >
                {action}
              </RiftButton>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

function RoomCode({ code }: { code: string }) {
  const [notice, setNotice] = useState(''),
    label = useRef<HTMLElement>(null);
  useEffect(() => {
    setNotice('');
  }, [code]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setNotice('Copied');
    } catch {
      if (!label.current) return;
      const range = document.createRange(),
        selection = window.getSelection();
      range.selectNodeContents(label.current);
      selection?.removeAllRanges();
      selection?.addRange(range);
      setNotice('Code selected. Copy it from the text.');
    }
  };
  return (
    <div className="rift-room-code">
      <div>
        <span>Room code</span>
        <strong ref={label} className="room-code">
          {code}
        </strong>
      </div>
      <RiftButton onClick={() => void copy()} aria-label="Copy Code">
        {notice === 'Copied' ? 'Copied' : 'Copy Code'}
      </RiftButton>
      <small
        className={notice && notice !== 'Copied' ? 'rift-copy-note' : 'rift-visually-hidden'}
        role="status"
      >
        {notice}
      </small>
    </div>
  );
}

function Slot({ number, player, self }: { number: number; player?: PublicPlayer; self: string }) {
  const tone = player?.connected ? (player.ready ? 'ready' : 'waiting') : 'offline';
  return (
    <li
      className={
        'rift-slot' +
        (player ? ' rift-occupied' : ' rift-vacant') +
        (player?.id === self ? ' is-self' : '')
      }
      data-player-id={player?.id}
      data-slot={number}
    >
      <div className="rift-slot-top">
        <span>P{number}</span>
        {player?.host && <span>Host</span>}
      </div>
      {player ? (
        <div className="rift-slot-player" key={player.id + ':' + player.mage}>
          <MagePortrait id={player.mage} />
          <div className="rift-player-copy">
            <strong title={player.name}>
              {player.name}
              {player.id === self ? ' (you)' : ''}
            </strong>
            <span>{CHARACTERS[player.mage].name}</span>
          </div>
          <small className={'rift-slot-status is-' + tone}>
            {player.connected ? (player.ready ? 'Ready' : 'Waiting') : 'Reconnecting'}
          </small>
        </div>
      ) : (
        <div className="rift-slot-empty">
          <UIIcon name="crest" />
          <span>Open slot</span>
        </div>
      )}
    </li>
  );
}

export function LobbyScreen({
  state,
  self,
  connected,
  configuring,
  error,
  map,
  mage,
  round,
  ready,
  start,
  leave,
}: {
  state: RoomSnapshot;
  self: PublicPlayer;
  connected: boolean;
  configuring: boolean;
  error: string;
  map: (id: MapId) => void;
  mage: (id: MageId) => void;
  round: (seconds: RoundLength) => void;
  ready: () => void;
  start: () => void;
  leave: () => void;
}) {
  const count = state.players.filter((p) => p.connected).length;
  const readyCount = state.players.filter((p) => p.ready && p.connected).length;
  const canStart =
    connected &&
    !configuring &&
    state.players.length >= NET.minPlayers &&
    readyCount === state.players.length;
  const searching = !state.private && connected && count < NET.minPlayers;
  return (
    <section className="rift-lobby" aria-label="Room lobby">
      <header className="rift-lobby-title">
        <div>
          <span className="rift-mode">
            <UIIcon name={state.private ? 'party' : 'swords'} />
            {state.private ? 'Private room' : 'Quick Match'}
          </span>
          <h1>{state.private ? 'Room Lobby' : 'Match Lobby'}</h1>
        </div>
        {state.private ? (
          <RoomCode code={state.code} />
        ) : (
          <div className="rift-lobby-search" role="status">
            {searching && <ArcaneSeal animated />}
            <strong>
              {!connected ? 'Reconnecting…' : searching ? 'Searching for players' : 'Match found'}
            </strong>
          </div>
        )}
      </header>
      {error && <OnlineNotice error>{readableOnlineError(error)}</OnlineNotice>}
      {!connected && <OnlineNotice>Reconnecting to your room…</OnlineNotice>}
      <div className="rift-lobby-grid">
        <section className="rift-panel rift-roster">
          <header>
            <h2>Players</h2>
            <span>
              {count} / {state.limit} connected
            </span>
          </header>
          <ol className="online-player-list">
            {Array.from({ length: state.limit }, (_, i) => i + 1).map((number) => (
              <Slot
                key={number}
                number={number}
                player={state.players.find((p) => p.slot === number)}
                self={self.id}
              />
            ))}
          </ol>
        </section>
        <section className="rift-panel rift-lobby-settings">
          <MageChoices mage={self.mage} select={mage} disabled={!connected || configuring} />
          <MapSelection
            selected={state.map}
            onSelect={map}
            variant="online"
            disabled={!connected || !self.host || configuring}
          />
          {state.private && (
            <RoundControl
              value={(state.durationMs ?? NET.matchMs) / 1000}
              disabled={!connected || !self.host || configuring}
              select={(seconds) => {
                if (seconds) round(seconds);
              }}
            />
          )}
        </section>
      </div>
      <footer className="rift-lobby-footer">
        <div className="rift-ready-status" role="status">
          <UIIcon name={canStart ? 'check' : 'party'} />
          <span>
            {configuring
              ? 'Saving room settings…'
              : canStart
                ? self.host
                  ? 'Everyone is ready'
                  : 'Waiting for host'
                : count < NET.minPlayers
                  ? 'Waiting for more players'
                  : readyCount + ' / ' + state.players.length + ' ready'}
          </span>
        </div>
        <div className="rift-lobby-actions">
          <RiftButton tone="quiet" onClick={leave}>
            {state.private ? 'Leave Room' : 'Cancel matchmaking'}
          </RiftButton>
          <RiftButton
            icon={self.ready ? 'check' : 'circle'}
            aria-pressed={self.ready}
            tone={self.host ? 'secondary' : 'primary'}
            disabled={!connected || configuring}
            onClick={ready}
          >
            {self.ready ? 'Not Ready' : 'Ready'}
          </RiftButton>
          {self.host && (
            <RiftButton tone="primary" icon="swords" disabled={!canStart} onClick={start}>
              Start Match
            </RiftButton>
          )}
        </div>
      </footer>
    </section>
  );
}

export function clickSound(target: EventTarget | null) {
  if (!(target instanceof Element)) return;
  const button = target.closest('button');
  if (!(button instanceof HTMLButtonElement) || button.disabled) return;
  // Ready, joining and room configuration have their own confirmation events.
  if (
    button.type === 'submit' ||
    (button.hasAttribute('aria-pressed') &&
      button.classList.contains('rift-button') &&
      !button.closest('.rift-tabs'))
  )
    return;
  gameAudio.click(
    button.classList.contains('rift-primary') ||
      button.classList.contains('rift-mage') ||
      button.classList.contains('map-choice'),
  );
}
