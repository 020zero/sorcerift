import { useMasteryTitle } from './MasteryPanel';
import { gameFullscreenDocument } from './gameWindow';
import { useEffect, useState, type CSSProperties } from 'react';

import { SorceriftBrand } from './SorceriftBrand';

import { MagePortrait } from './MagePortrait';

import { CHARACTERS, type MageId } from './game/characters';

import { UIIcon } from './UIIcon';

import { menuAudio, useMenuMuted, useAudioStatus } from './menuAudio';

export type HomeDestination = 'mages' | 'arenas' | 'guide' | 'practice';

export function HomeHeader({ onHome, onSettings }: { onHome: () => void; onSettings: () => void }) {
  const host = gameFullscreenDocument();
  const muted = useMenuMuted(),
    audioStatus = useAudioStatus(),
    audioOn = !muted && audioStatus === 'running',
    [fullscreen, setFullscreen] = useState(!!host.fullscreenElement),
    [status, setStatus] = useState('');

  useEffect(() => {
    const changed = () => setFullscreen(!!host.fullscreenElement);
    host.addEventListener('fullscreenchange', changed);
    return () => host.removeEventListener('fullscreenchange', changed);
  }, [host]);

  const full = async () => {
    setStatus('');
    try {
      if (host.fullscreenElement) await host.exitFullscreen();
      else {
        if (!host.fullscreenEnabled || !host.documentElement.requestFullscreen) throw new Error();
        await host.documentElement.requestFullscreen();
      }
    } catch {
      setStatus('Fullscreen is unavailable here. You can continue in the browser.');
    }
  };

  const sound = () => {
    setStatus('');
    void menuAudio.setMuted(audioOn).catch((error) => setStatus(String(error.message)));
  };

  return (
    <header className="home-header">
      <button className="brand home-brand" aria-label="SORCERIFT main menu" onClick={onHome}>
        <SorceriftBrand priority />
      </button>
      <div className="home-utilities" role="group" aria-label="Game controls">
        <button aria-label="Settings" title="Settings" onClick={onSettings}>
          <UIIcon name="settings" />
        </button>
        <button
          data-audio-toggle
          aria-label={audioOn ? 'Mute sound' : 'Enable sound'}
          aria-pressed={audioOn}
          title={audioOn ? 'Sound on' : 'Enable sound'}
          onClick={sound}
        >
          <UIIcon name={audioOn ? 'sound' : 'sound-off'} />
        </button>
        <button
          aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          aria-pressed={fullscreen}
          title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          onClick={() => void full()}
        >
          <UIIcon name={fullscreen ? 'fullscreen-exit' : 'fullscreen'} />
        </button>
      </div>
      {status && (
        <p className="home-utility-status" role="status">
          {status}
        </p>
      )}
    </header>
  );
}

export function HomeScenery() {
  return (
    <div className="home-world" aria-hidden="true">
      <div className="home-atmosphere" />
      <div className="home-motes">
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}

export function HomeNavigation({
  active,
  onPlay,
  onMages,
  onArenas,
  onGuide,
}: {
  active: 'play' | 'mages' | 'arenas' | 'guide';
  onPlay: () => void;
  onMages: () => void;
  onArenas: () => void;
  onGuide: () => void;
}) {
  return (
    <nav className="home-nav" aria-label="Main navigation">
      <button aria-current={active === 'play' ? 'page' : undefined} onClick={onPlay}>
        <UIIcon name="gamepad" />
        <span>Play</span>
      </button>
      <button aria-current={active === 'mages' ? 'page' : undefined} onClick={onMages}>
        <UIIcon name="mage" />
        <span>Mages</span>
      </button>
      <button aria-current={active === 'arenas' ? 'page' : undefined} onClick={onArenas}>
        <UIIcon name="map" />
        <span>Arenas</span>
      </button>
      <button aria-current={active === 'guide' ? 'page' : undefined} onClick={onGuide}>
        <UIIcon name="book" />
        <span>Guide</span>
      </button>
    </nav>
  );
}

export function MageArtwork({ id, className = '' }: { id: MageId; className?: string }) {
  const character = CHARACTERS[id],
    normalization = { wanderer: 1, fire: 1, lightning: 66 / 82, wizard: 66 / (86 * 0.75) }[id];

  return (
    <div
      className={`home-hero ${className}`}
      style={{ '--hero-normalization': normalization } as CSSProperties}
      aria-label={`Selected ${character.name} character artwork`}
    >
      <MagePortrait id={id} />
      <span className="home-hero-shadow" />
    </div>
  );
}

export function HomeScreen({
  mage,
  ready,
  onChoose,
  onGuide,
  onOnline,
}: {
  mage: MageId;
  ready: boolean;
  onChoose: (destination: HomeDestination) => void;
  onGuide: () => void;
  onOnline: (flow: 'quick' | 'private') => void;
}) {
  const character = CHARACTERS[mage],
    title = useMasteryTitle(mage);

  return (
    <section className="home-screen" aria-label="Main menu">
      <HomeScenery />

      <HomeNavigation
        active="play"
        onPlay={() => document.querySelector<HTMLElement>('.home-quick')?.focus()}
        onMages={() => onChoose('mages')}
        onArenas={() => onChoose('arenas')}
        onGuide={onGuide}
      />

      <MageArtwork id={mage} />

      <section className="home-modes" aria-label="Choose a game mode">
        <div className="home-modes-heading">
          <h1>Choose your battleground.</h1>
        </div>

        <button
          className="home-mode home-quick"
          aria-label="Quick Match"
          onClick={() => onOnline('quick')}
        >
          <span className="home-card-art" aria-hidden="true">
            <span className="home-duelist home-duelist-one">
              <MagePortrait id="wanderer" />
            </span>
            <span className="home-duelist home-duelist-two">
              <MagePortrait id="fire" />
            </span>
            <i className="home-clash" />
          </span>
          <span className="home-mode-content">
            <UIIcon name="swords" />
            <strong>Quick Match</strong>
            <span>Find a match and battle online</span>
          </span>
        </button>

        <button
          className="home-mode home-private"
          aria-label="Private Room"
          onClick={() => onOnline('private')}
        >
          <span className="home-mode-content">
            <UIIcon name="party" />
            <strong>Private Room</strong>
            <span>Create or join a room</span>
          </span>
        </button>

        <button
          className="home-mode home-practice"
          aria-label="Practice"
          disabled={!ready}
          onClick={() => onChoose('practice')}
        >
          <span className="home-mode-content">
            <UIIcon name="aim" />
            <strong>Practice</strong>
            <span>{ready ? 'Train and test abilities' : 'Preparing the arena…'}</span>
          </span>
        </button>
      </section>

      <button
        className="home-profile"
        aria-label={`Selected Mage ${character.name}, ${character.spellName}. Choose Mage`}
        onClick={() => onChoose('mages')}
      >
        <span className="home-profile-portrait">
          <MagePortrait id={mage} />
        </span>
        <span className="home-profile-info">
          <strong>{character.name}</strong>
          <span>{character.spellName}</span>
          <small>{title}</small>
        </span>
        <UIIcon name="arrow" />
      </button>
    </section>
  );
}
