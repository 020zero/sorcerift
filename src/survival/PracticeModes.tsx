import { HomeScenery } from '../HomeScreen';
import { useEffect, useRef } from 'react';
export function PracticeModes({
  onTraining,
  onSurvival,
  onBack,
}: {
  onTraining: () => void;
  onSurvival: () => void;
  onBack: () => void;
}) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  return (
    <section className="practice-modes" aria-labelledby="practice-mode-title">
      <HomeScenery />
      <header>
        <div>
          <span className="eyebrow">SORCERIFT / PRACTICE</span>
          <h1 id="practice-mode-title">Choose your challenge</h1>
        </div>
        <button onClick={onBack}>Back</button>
      </header>
      <div className="practice-mode-cards">
        <button ref={first} aria-label="Training" onClick={onTraining}>
          <span className="mode-rune" aria-hidden="true">
            ◎
          </span>
          <h2>TRAINING</h2>
          <p>Explore. Learn. Experiment.</p>
          <small>Movement lessons · Targets · All four Mages</small>
        </button>
        <button aria-label="Survival" onClick={onSurvival}>
          <span className="mode-rune" aria-hidden="true">
            ✦
          </span>
          <h2>SURVIVAL</h2>
          <p>Outlast the Rift.</p>
          <small>Moving enemies · Rising waves · Three bosses</small>
        </button>
      </div>
    </section>
  );
}
