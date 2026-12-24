import { UIIcon } from './UIIcon';
import { PLAYABLE_CHARACTERS, type MageId } from './game/characters';
import { PROFILES } from './game/combatProfiles';
import { MagePortrait } from './MagePortrait';
import { MapSelection } from './MapSelection';
import { ENVIRONMENTS } from './game/environmentAssets';
import type { MapId } from './game/maps';

export function MageSelection({
  selected,
  onSelect,
  onStart,
  onBack,
  ready,
  map,
  onMap,
}: {
  selected: MageId;
  onSelect: (id: MageId) => void;
  onStart: () => void;
  onBack: () => void;
  ready: boolean;
  map: MapId;
  onMap: (id: MapId) => void;
}) {
  return (
    <section className="mage-selection" aria-labelledby="selection-title">
      <div className="selection-heading">
        <div>
          <p className="eyebrow">PRACTICE / CHOOSE YOUR MAGE</p>
          <h1 id="selection-title">Four paths. Your choice.</h1>
        </div>
        <button className="selection-back" onClick={onBack}>
          <UIIcon name="back" /> Back
        </button>
      </div>
      <MapSelection selected={map} onSelect={onMap} />
      <div className="mage-choices" aria-label="Mage choices">
        {PLAYABLE_CHARACTERS.map((mage) => (
          <button
            key={mage.id}
            className="mage-choice"
            aria-label={`Select ${mage.name}`}
            aria-pressed={selected === mage.id}
            onClick={() => onSelect(mage.id)}
          >
            <MagePortrait id={mage.id} />
            <span className="choice-info">
              <strong>{mage.name}</strong>
              <span>{mage.spellName}</span>
              <small>
                {PROFILES[mage.id].ability} · {PROFILES[mage.id].cooldownMs / 1000}s · 100 HP
              </small>
            </span>
            <span className="choice-check" aria-hidden="true">
              <UIIcon name={selected === mage.id ? 'check' : 'circle'} />
            </span>
          </button>
        ))}
      </div>
      <div className="selection-bottom">
        <p>
          Selected: <strong>{PROFILES[selected].name}</strong>
          <br />
          {PROFILES[selected].ability} · {PROFILES[selected].cooldownMs / 1000}s cooldown.
        </p>
        <button
          className="play-button"
          disabled={!ready || !ENVIRONMENTS[map].available}
          onClick={onStart}
        >
          START PRACTICE{' '}
          <span aria-hidden="true">
            <UIIcon name="arrow" />
          </span>
        </button>
      </div>
    </section>
  );
}
