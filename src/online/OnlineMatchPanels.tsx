import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SettingsDialog } from '../SettingsDialog';
import { MagePortrait } from '../MagePortrait';
import { UIIcon } from '../UIIcon';
import { MAPS } from '../game/maps';
import type { PublicPlayer, RoomSnapshot } from './protocol';
import { ArcaneSeal, RiftButton, clickSound } from './OnlineLobby';

export function RiftDialog({
  label,
  children,
  className = '',
  onCancel,
}: {
  label: string;
  children: ReactNode;
  className?: string;
  onCancel?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={'rift-dialog ' + className}
      onClickCapture={(event) => clickSound(event.target)}
      onCancel={(event) => {
        event.preventDefault();
        onCancel?.();
      }}
      onClose={() => {
        // Browsers may close a dialog on a second Escape even when cancel is prevented.
        if (!ref.current || ref.current.open) return;
        if (onCancel) onCancel();
        else ref.current.showModal();
      }}
    >
      {children}
    </dialog>
  );
}

export function MatchScore({
  state,
  self,
  connected,
  rtt,
  sensitivity,
  onSensitivity,
  onClose,
  onRematch,
  waiting,
  error,
}: {
  state: RoomSnapshot;
  self: PublicPlayer;
  connected: boolean;
  rtt: number;
  sensitivity: number;
  onSensitivity: (value: number) => void;
  onClose: () => void;
  onRematch: () => void;
  waiting: boolean;
  error: string;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const finished = state.phase === 'finished';
  const victory = state.winnerIds.includes(self.id);
  const rank = [...state.players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  const title = !finished
    ? 'Scoreboard'
    : victory
      ? state.winnerIds.length > 1
        ? 'Shared Victory'
        : 'Victory'
      : 'Defeat';
  return (
    <>
      <RiftDialog
        label={finished ? 'Match results' : 'Scoreboard'}
        className={
          'online-score rift-match-dialog' +
          (finished ? ' rift-results' : '') +
          (finished && victory ? ' is-victory' : '')
        }
        onCancel={finished ? undefined : onClose}
      >
        <div className="rift-score-layout">
          <header className="rift-score-heading">
            <ArcaneSeal icon={finished && victory ? 'swords' : 'crest'} />
            <div>
              {finished && <p className="rift-mode">Match complete</p>}
              <h2>{title}</h2>
              <p>{MAPS[state.map].name}</p>
            </div>
            {finished && (
              <div className="rift-result-portrait">
                <MagePortrait id={self.mage} />
              </div>
            )}
          </header>
          <div className="rift-standings">
            <table>
              <caption className="rift-visually-hidden">Player standings</caption>
              <thead>
                <tr>
                  <th scope="col">Player</th>
                  <th scope="col">Kills</th>
                  <th scope="col">Deaths</th>
                  <th scope="col">Damage</th>
                </tr>
              </thead>
              <tbody>
                {rank.map((p) => (
                  <tr key={p.id} className={p.id === self.id ? 'is-you' : ''}>
                    <th scope="row">
                      <span className="rift-rank">
                        {rank.findIndex(
                          (other) => other.kills === p.kills && other.deaths === p.deaths,
                        ) + 1}
                      </span>
                      <MagePortrait id={p.mage} />
                      <span title={p.name}>{p.name}</span>
                      {finished && state.winnerIds.includes(p.id) && <UIIcon name="crest" />}
                    </th>
                    <td>{p.kills}</td>
                    <td>{p.deaths}</td>
                    <td>{Math.round(p.damageDealt ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {!finished && (
          <details className="score-controls">
            <summary>Match details</summary>
            <p className="rift-score-summary">
              Round trip {Math.round(rtt)} ms · {connected ? 'Connected' : 'Reconnecting'}
            </p>
            <p className="combat-summary">
              {self.shots} spells · {self.basicHits ?? 0} direct hits · {self.signatureHits ?? 0}{' '}
              skill hits
            </p>
          </details>
        )}
        <footer className="rift-score-footer">
          {finished && (
            <p role="status">
              {error ||
                (!connected
                  ? 'Reconnecting to the lobby…'
                  : waiting
                    ? 'Reopening the lobby…'
                    : self.host
                      ? 'Reopen the lobby and ready up again.'
                      : 'The host can reopen the lobby for a rematch.')}
            </p>
          )}
          <div>
            {finished && self.host && (
              <RiftButton
                tone="primary"
                icon="swords"
                disabled={!connected || waiting}
                onClick={onRematch}
              >
                Rematch in Lobby
              </RiftButton>
            )}
            {!finished && (
              <RiftButton icon="settings" onClick={() => setSettingsOpen(true)}>
                Settings
              </RiftButton>
            )}
            <RiftButton
              tone={finished ? 'quiet' : 'primary'}
              icon={finished ? 'back' : 'close'}
              onClick={onClose}
            >
              {finished ? 'Leave Match' : 'Close Scoreboard'}
            </RiftButton>
          </div>
        </footer>
      </RiftDialog>
      {settingsOpen && !finished && (
        <SettingsDialog
          onClose={() => setSettingsOpen(false)}
          sensitivity={sensitivity}
          onSensitivity={onSensitivity}
          online
        />
      )}
    </>
  );
}

export function MatchCountdown({ seconds, map }: { seconds: number; map: RoomSnapshot['map'] }) {
  return (
    <div className="match-countdown rift-countdown" role="status">
      <ArcaneSeal icon="swords" animated />
      <small>{MAPS[map].name}</small>
      <strong>{seconds}</strong>
      <span>Get ready</span>
    </div>
  );
}
