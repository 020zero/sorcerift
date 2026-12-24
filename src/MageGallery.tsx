import { useEffect, useRef } from 'react';
import { HomeNavigation, HomeScenery, MageArtwork } from './HomeScreen';
import { MagePortrait } from './MagePortrait';
import { UIIcon, spellIcon, abilityIcon } from './UIIcon';
import { CHARACTERS, PLAYABLE_CHARACTERS, type MageId } from './game/characters';
import { PROFILES } from './game/combatProfiles';

// Presentation copy only. Names and abilities come from the existing registry
// and combat profiles; no gameplay or balance values are defined here.
const copy: Record<
  MageId,
  { identity: string; description: string; basic: string; signature: string }
> = {
  wanderer: {
    identity: 'Precision and Mobility',
    description: 'A swift arcane duelist who combines precise spells with spatial mobility.',
    basic: 'A fast, narrow projectile for precise ranged attacks.',
    signature: 'Teleport to a collision-safe location within the visible arena.',
  },
  fire: {
    identity: 'Explosive Fire Magic',
    description: 'An explosive caster who pressures opponents with fireballs and falling meteors.',
    basic: 'A fireball that explodes on impact, damaging nearby exposed targets.',
    signature: 'Choose a location for a falling meteor and a powerful area explosion.',
  },
  lightning: {
    identity: 'Fast Lightning Attacks and Chain Damage',
    description: 'A swift electrical caster who pressures nearby opponents with linked strikes.',
    basic: 'A very fast electrical projectile with a sharp impact.',
    signature: 'Strike an initial target, then chain lightning between nearby valid opponents.',
  },
  wizard: {
    identity: 'Piercing Magic and Battlefield Control',
    description: 'An arcane caster who pierces opponents and controls space with magical fields.',
    basic: 'A larger magical comet that pierces valid targets.',
    signature: 'Place a temporary slowing field. Opponents can escape by jumping.',
  },
};
export function MageGallery({
  selected,
  onSelect,
  onBack,
  onArenas,
  onGuide,
}: {
  selected: MageId;
  onSelect: (id: MageId) => void;
  onBack: () => void;
  onArenas: () => void;
  onGuide: () => void;
}) {
  const character = CHARACTERS[selected],
    profile = PROFILES[selected],
    text = copy[selected],
    info = useRef<HTMLDivElement>(null);
  useEffect(() => {
    info.current?.scrollTo({ top: 0 });
  }, [selected]);
  return (
    <section className="mage-gallery" aria-labelledby="mage-gallery-title">
      <HomeScenery />
      <HomeNavigation
        active="mages"
        onPlay={onBack}
        onMages={() =>
          document.querySelector<HTMLElement>('.mage-gallery-card[aria-pressed=true]')?.focus()
        }
        onArenas={onArenas}
        onGuide={onGuide}
      />
      <div className="mage-gallery-heading">
        <h1 id="mage-gallery-title">MAGES</h1>
        <p>Choose your mage and master their arcane power.</p>
      </div>
      <div className="mage-gallery-roster" role="group" aria-label="Mage choices">
        {PLAYABLE_CHARACTERS.map((mage) => (
          <button
            key={mage.id}
            className="mage-gallery-card"
            aria-label={`Select ${mage.name}`}
            aria-pressed={selected === mage.id}
            onClick={() => onSelect(mage.id)}
          >
            <MagePortrait id={mage.id} />
            <strong>{mage.name}</strong>
            {selected === mage.id && <UIIcon name="check" className="mage-card-check" />}
          </button>
        ))}
      </div>
      <div className="mage-gallery-stage" aria-label="Selected Mage on a floating island">
        <div className="mage-stage-island" aria-hidden="true">
          <img
            src={import.meta.env.BASE_URL + 'art/ui/mage-island.webp'}
            alt=""
            width="1983"
            height="793"
          />
        </div>
        <MageArtwork id={selected} className="mage-gallery-hero" />
      </div>
      <section
        className="mage-gallery-details"
        aria-label={`${character.name} combat information`}
        aria-live="polite"
        aria-atomic="true"
      >
        <div className="mage-info-card" ref={info} tabIndex={0}>
          <h2>{character.name}</h2>
          <p className="mage-identity">{text.identity}</p>
          <div className="mage-info-divider" aria-hidden="true">
            <i />
          </div>
          <p className="mage-info-description">{text.description}</p>
          <div className="mage-power mage-basic">
            <span className="mage-power-icon">
              <UIIcon name={spellIcon(profile.name)} />
            </span>
            <div>
              <h3>{profile.name}</h3>
              <p>{text.basic}</p>
            </div>
          </div>
          <div className="mage-power mage-signature">
            <span className="mage-power-icon">
              <UIIcon name={abilityIcon(profile.ability)} />
            </span>
            <div>
              <h3>{profile.ability}</h3>
              <p>{text.signature}</p>
            </div>
          </div>
        </div>
        <button className="mage-selected" disabled aria-label={`${character.name} selected`}>
          <UIIcon name="check" />
          <span>SELECTED</span>
        </button>
      </section>
    </section>
  );
}
