import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { HomeNavigation, HomeScenery } from './HomeScreen';
import { MagePortrait } from './MagePortrait';
import { UIIcon, spellIcon, abilityIcon, type UIIconName } from './UIIcon';
import { CHARACTERS, PLAYABLE_CHARACTERS, type MageId } from './game/characters';
import { PROFILES } from './game/combatProfiles';
import { RULES } from './game/config';

type Controls = 'touch' | 'keyboard';
const touchLayout = '(pointer:coarse), (max-width:900px)';
const landscapeLayout =
  '(orientation:landscape) and (pointer:coarse), (orientation:landscape) and (max-width:900px)';
const lessons = [
  { id: 'move', label: 'Move', title: 'Move & double jump' },
  { id: 'cast', label: 'Cast', title: 'Aim, cast, release' },
  { id: 'mages', label: 'Mages', title: 'Find your signature' },
  { id: 'survive', label: 'Survive', title: 'Hide, recover, return' },
] as const;
const skillCopy: Record<MageId, { basic: string; signature: string; tip: string }> = {
  wanderer: {
    basic: 'Fast, precise arcane bolt.',
    signature: 'Choose a collision-safe spot anywhere in view.',
    tip: 'Preview your landing before releasing.',
  },
  fire: {
    basic: 'Explodes on impact; hits nearby exposed foes.',
    signature: 'Place a reticle for a falling meteor blast.',
    tip: 'Meteor can target air, gaps and platforms.',
  },
  lightning: {
    basic: 'A very fast electrical projectile.',
    signature: 'Aim at a clear target; chain to nearby foes.',
    tip: 'A clear, valid initial target is required.',
  },
  wizard: {
    basic: 'A larger comet that pierces targets.',
    signature: 'Place a slowing field. Jump out to escape.',
    tip: 'Place the field freely; it does not block jumping.',
  },
};
function Cue({
  title,
  visual,
  children,
  className = '',
}: {
  title: ReactNode;
  visual: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <article className={`guide-cue ${className}`}>
      <div className="guide-visual" aria-hidden="true">
        {visual}
      </div>
      <div className="guide-cue-copy">
        <h2>{title}</h2>
        {children}
      </div>
    </article>
  );
}
function Stick({ aim = false, neutral = false }: { aim?: boolean; neutral?: boolean }) {
  return (
    <div className={`guide-stick ${aim ? 'is-aim' : ''} ${neutral ? 'is-neutral' : ''}`}>
      <span className="guide-stick-ring" />
      <span className="guide-stick-thumb" />
      {!neutral &&
        (aim ? <UIIcon name="aim" /> : <span className="guide-stick-direction">↔</span>)}
    </div>
  );
}
function SkillSketch({ mage }: { mage: MageId }) {
  return (
    <svg
      className={`guide-skill-sketch sketch-${mage}`}
      viewBox="0 0 140 90"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      {mage === 'wanderer' ? (
        <>
          <rect x="5" y="8" width="130" height="74" rx="6" strokeDasharray="4 4" />
          <circle cx="26" cy="62" r="8" />
          <path d="m38 57 58-27m-14 0 14 0-7 12" />
          <rect x="101" y="19" width="20" height="30" rx="3" />
          <path d="m105 31 5 5 8-11" />
        </>
      ) : mage === 'fire' ? (
        <>
          <circle cx="91" cy="63" r="21" />
          <path d="M63 63h56M91 35v55M37 9l43 40m-13-4 13 4-4-12" />
          <circle cx="42" cy="14" r="9" />
        </>
      ) : mage === 'lightning' ? (
        <>
          <circle cx="20" cy="66" r="10" />
          <circle cx="70" cy="26" r="10" />
          <circle cx="120" cy="58" r="10" />
          <path d="m28 59 15-15 0 11 19-22m17 0 13 14 0-10 20 15" />
          <circle cx="20" cy="66" r="17" strokeDasharray="3 4" />
        </>
      ) : (
        <>
          <rect x="19" y="38" width="103" height="42" rx="3" />
          <path d="M38 40v38m20-38v38m20-38v38m20-38v38" opacity=".45" />
          <path d="M39 60C45 5 91 3 111 29m-13-1 13 1-2-13" />
          <circle cx="35" cy="63" r="6" />
        </>
      )}
    </svg>
  );
}
export function GuideScreen({
  selected,
  onBack,
  onPlay,
  onMages,
  onArenas,
  onPractice,
  onCredits,
}: {
  selected: MageId;
  onBack: () => void;
  onPlay: () => void;
  onMages: () => void;
  onArenas: () => void;
  onPractice: (mage?: MageId) => void;
  onCredits: () => void;
}) {
  const [step, setStep] = useState(0),
    [mage, setMage] = useState(selected),
    [controls, setControls] = useState<Controls>(() =>
      matchMedia(touchLayout).matches ? 'touch' : 'keyboard',
    );
  const [touchLandscape, setTouchLandscape] = useState(() => matchMedia(landscapeLayout).matches);
  useEffect(() => {
    const landscape = matchMedia(landscapeLayout),
      input = matchMedia(touchLayout);
    const updateLandscape = () => setTouchLandscape(landscape.matches);
    const updateInput = () => setControls(input.matches ? 'touch' : 'keyboard');
    landscape.addEventListener('change', updateLandscape);
    input.addEventListener('change', updateInput);
    return () => {
      landscape.removeEventListener('change', updateLandscape);
      input.removeEventListener('change', updateInput);
    };
  }, []);
  const lesson = lessons[step],
    profile = PROFILES[mage],
    text = skillCopy[mage],
    touch = touchLandscape || controls === 'touch';
  const changeStep = (value: number, focus = false) => {
    setStep(value);
    if (focus)
      requestAnimationFrame(() =>
        document.getElementById(`guide-tab-${lessons[value].id}`)?.focus(),
      );
  };
  const tabKeys = (e: KeyboardEvent) => {
    let next = step;
    if (e.key === 'ArrowRight') next = (step + 1) % lessons.length;
    else if (e.key === 'ArrowLeft') next = (step + lessons.length - 1) % lessons.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = lessons.length - 1;
    else return;
    e.preventDefault();
    changeStep(next, true);
  };
  const tip =
    step === 0
      ? touch
        ? 'Move, aim and Jump use independent fingers.'
        : 'Practice: Esc pauses. Online: Esc cancels skill aiming.'
      : step === 1
        ? 'Cancelled skills do not spend cooldown.'
        : step === 2
          ? text.tip
          : 'Practice: Pause opens target and damage drills.';
  const skillTitle = (name: string, icon: UIIconName, cooldown?: number) => (
    <>
      <UIIcon name={icon} />
      <span>{name}</span>
      {cooldown !== undefined && <small className="guide-cooldown">{cooldown / 1000}s</small>}
    </>
  );
  return (
    <section
      className={`guide-screen guide-lesson-${lesson.id}${touchLandscape ? ' guide-touch-landscape' : ''}`}
      aria-labelledby="guide-title"
    >
      <HomeScenery />
      <HomeNavigation
        active="guide"
        onPlay={onPlay}
        onMages={onMages}
        onArenas={onArenas}
        onGuide={() => document.getElementById(`guide-tab-${lesson.id}`)?.focus()}
      />
      <div className="guide-heading">
        <h1 id="guide-title">GUIDE</h1>
        <p>{step === 2 ? `${CHARACTERS[mage].name} · ${profile.ability}` : lesson.title}</p>
      </div>
      <div className="guide-main">
        <div className="guide-toolbar">
          <div
            className="guide-steps"
            role="tablist"
            aria-label="Guide lessons"
            onKeyDown={tabKeys}
          >
            {lessons.map((l, i) => (
              <button
                key={l.id}
                id={`guide-tab-${l.id}`}
                role="tab"
                aria-selected={step === i}
                aria-controls="guide-panel"
                tabIndex={step === i ? 0 : -1}
                onClick={() => changeStep(i)}
              >
                <span className="guide-step-number">{i + 1}</span>
                <span>{l.label}</span>
              </button>
            ))}
          </div>
          {!touchLandscape && (
            <div className="guide-mode-controls" role="group" aria-label="Control instructions">
              <button
                aria-label="Touch controls"
                aria-pressed={touch}
                onClick={() => setControls('touch')}
              >
                Touch
              </button>
              <button
                aria-label="Keyboard controls"
                aria-pressed={!touch}
                onClick={() => setControls('keyboard')}
              >
                Keys
              </button>
            </div>
          )}
          {step === 2 && (
            <div className="guide-mage-choices" role="group" aria-label="Explore Mage skills">
              {PLAYABLE_CHARACTERS.map((c) => (
                <button
                  key={c.id}
                  aria-label={`Learn about ${c.name}`}
                  aria-pressed={mage === c.id}
                  onClick={() => setMage(c.id)}
                >
                  <MagePortrait id={c.id} />
                  <span>{c.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div
          id="guide-panel"
          className="guide-content"
          role="tabpanel"
          aria-labelledby={`guide-tab-${lesson.id}`}
        >
          {step === 0 ? (
            <>
              <Cue
                title="Move left & right"
                visual={
                  touch ? (
                    <Stick />
                  ) : (
                    <div className="guide-keys">
                      <kbd>A</kbd>
                      <kbd>D</kbd>
                      <span>← →</span>
                    </div>
                  )
                }
              >
                <p>
                  {touch
                    ? 'Drag the left stick left or right.'
                    : 'A / D or ← / → move left and right.'}
                </p>
              </Cue>
              <Cue
                title="Double jump"
                visual={
                  <div className="guide-jump">
                    <UIIcon name="jump" />
                    <b>×2</b>
                  </div>
                }
              >
                <p>
                  {touch
                    ? 'Tap Jump twice. Land to reset both jumps.'
                    : 'Space, W or ↑. Press twice; land to reset.'}
                </p>
              </Cue>
            </>
          ) : step === 1 ? (
            <>
              <Cue
                title="Basic spell"
                visual={
                  touch ? (
                    <Stick aim />
                  ) : (
                    <div className="guide-key-icon">
                      <UIIcon name="aim" />
                      <kbd>F</kbd>
                    </div>
                  )
                }
              >
                <p>
                  {touch
                    ? 'Right stick aims. Hold to fire, or choose release-to-fire in Settings. Centre cancels.'
                    : 'Mouse aims. Hold left-click to cast; release to stop. F casts once.'}
                </p>
              </Cue>
              <Cue
                title="Signature skill"
                visual={
                  touch ? (
                    <div className="guide-skill-control">
                      <span>
                        <UIIcon name={abilityIcon(profile.ability)} />
                      </span>
                      <UIIcon name="arrow" />
                    </div>
                  ) : (
                    <div className="guide-key-icon">
                      <UIIcon name="phase" />
                      <kbd>Q</kbd>
                    </div>
                  )
                }
              >
                <p>
                  {touch
                    ? 'Drag skill to aim; release to cast. Past the outer ring cancels.'
                    : 'Hold Q, aim, release Q. Esc or right-click cancels.'}
                </p>
              </Cue>
            </>
          ) : step === 2 ? (
            <>
              <Cue
                className="guide-basic-cue"
                title={skillTitle(profile.name, spellIcon(profile.name))}
                visual={<MagePortrait id={mage} />}
              >
                <p>{text.basic}</p>
              </Cue>
              <Cue
                className="guide-signature-cue"
                title={skillTitle(
                  profile.ability,
                  abilityIcon(profile.ability),
                  profile.cooldownMs,
                )}
                visual={<SkillSketch mage={mage} />}
              >
                <p>{text.signature}</p>
              </Cue>
            </>
          ) : (
            <>
              <Cue
                title="Hide & take cover"
                visual={
                  <div className="guide-cover-demo">
                    <span />
                    <UIIcon name="crest" />
                  </div>
                }
              >
                <div className="guide-life-lines">
                  <p>Enter dense bushes to hide.</p>
                  <p>Spells can still hit you.</p>
                  <p>Cover stops you &amp; spells.</p>
                </div>
              </Cue>
              <Cue
                className="guide-recovery"
                title="Recover & return"
                visual={
                  <div className="guide-health-demo">
                    <b>+</b>
                    <span>{RULES.maxHealth}</span>
                  </div>
                }
              >
                <div className="guide-life-lines">
                  <p>
                    {RULES.regenDelayMs / 1000}s safe → +{RULES.regenPerSecond} HP/s
                  </p>
                  <p>
                    Pack → {RULES.maxHealth} HP · {RULES.pickupRespawnMs / 1000}s reset
                  </p>
                  <p>
                    Respawn {RULES.respawnMs / 1000}s · shield {RULES.protectionMs / 1000}s
                  </p>
                </div>
              </Cue>
            </>
          )}
        </div>
        <footer className="guide-footer">
          <button
            className="guide-previous"
            onClick={() => (step ? changeStep(step - 1) : onBack())}
          >
            <UIIcon name="back" />
            <span>BACK</span>
          </button>
          <div className="guide-progress">
            <span>
              {step + 1} / {lessons.length}
            </span>
            <p>{tip}</p>
          </div>
          <button className="guide-credits" onClick={onCredits}>
            <UIIcon name="book" />
            <span>Credits</span>
          </button>
          <button
            className="guide-next"
            aria-label={
              step < lessons.length - 1 ? 'Next lesson' : `Try ${CHARACTERS[mage].name} in Practice`
            }
            onClick={() => (step < lessons.length - 1 ? changeStep(step + 1) : onPractice(mage))}
          >
            {step < lessons.length - 1 ? 'NEXT' : `TRY ${CHARACTERS[mage].name.toUpperCase()}`}
            <UIIcon name="arrow" />
          </button>
        </footer>
      </div>
    </section>
  );
}
