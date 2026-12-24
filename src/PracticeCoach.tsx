import { useEffect, useRef, useState } from 'react';
import type { GameSnapshot } from './game/config';
import { PROFILES } from './game/combatProfiles';
const steps = [
  ['Find your footing', 'Move left or right.', 'A / D or left stick'],
  ['Take to the air', 'Jump, then jump again before landing.', 'Space twice or JUMP ×2'],
  [
    'Aim and cast',
    'Aim at a training target and land a spell.',
    'Mouse + F / click, or right stick',
  ],
  ['Master your signature', 'Aim and release your Mage skill.', 'Hold Q, or drag the skill button'],
];
export function PracticeCoach({ state, replay = 0 }: { state: GameSnapshot; replay?: number }) {
  const [step, setStep] = useState(() => {
      try {
        return replay || localStorage.getItem('sorcerift.coachDone') !== 'true' ? 0 : -1;
      } catch {
        return 0;
      }
    }),
    start = useRef({ x: state.x, hits: state.hits, casts: state.abilityCasts });
  useEffect(() => {
    if (state.paused || state.dead || step < 0 || step >= 4) return;
    const s = start.current,
      done =
        step === 0
          ? Math.abs(state.x - s.x) > 60
          : step === 1
            ? state.jumpsRemaining === 0 && !state.grounded
            : step === 2
              ? state.hits > s.hits
              : state.abilityCasts > s.casts;
    if (done) {
      setStep(step + 1);
      if (step === 3)
        try {
          localStorage.setItem('sorcerift.coachDone', 'true');
        } catch {
          /* Optional storage. */
        }
    }
  }, [state, step]);
  if (step < 0 || state.paused || state.dead) return null;
  const current = steps[step];
  return (
    <aside className="practice-coach" aria-label="Practice steps">
      <div className="coach-progress" aria-hidden="true">
        {steps.map((_, i) => (
          <i key={i} className={i <= step ? 'done' : ''} />
        ))}
      </div>
      <span>{step === 4 ? 'READY FOR THE RIFT' : `STEP ${step + 1} / 4`}</span>
      <strong>{step === 4 ? 'Training complete' : current[0]}</strong>
      <p>
        {step === 4
          ? 'Keep exploring, or try Online from the menu.'
          : step === 3
            ? `${PROFILES[state.characterId].ability}: aim, then release.${state.characterId === 'lightning' ? ' Select a visible target.' : ''}`
            : current[1]}
      </p>
      <small>{current?.[2]}</small>
      <button
        onClick={() => {
          setStep(-1);
          try {
            localStorage.setItem('sorcerift.coachDone', 'true');
          } catch {}
        }}
      >
        {step === 4 ? 'Continue exploring' : 'Skip steps'}
      </button>
    </aside>
  );
}
