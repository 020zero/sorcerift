import { useEffect, useRef, useState } from 'react';
export function HealthMeter({ health }: { health: number }) {
  const previous = useRef(health),
    [cue, setCue] = useState('');
  useEffect(() => {
    const old = previous.current;
    previous.current = health;
    if (old === health) return;
    setCue(health < old ? 'damage' : 'healing');
    const timer = setTimeout(() => setCue(''), 350);
    return () => clearTimeout(timer);
  }, [health]);
  return (
    <div className="health-meter" data-change={cue}>
      <div className="health-label">
        {Math.ceil(health)} <small>/ 100 HP</small>
      </div>
      <div
        className="health-bar"
        role="progressbar"
        aria-label="Health"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.ceil(health)}
      >
        <span style={{ width: Math.max(0, Math.min(100, health)) + '%' }} />
      </div>
    </div>
  );
}
