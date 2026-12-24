import { HomeNavigation, HomeScenery } from './HomeScreen';
import { UIIcon } from './UIIcon';
import { MAPS, MAP_IDS, type MapId } from './game/maps';
import { ENVIRONMENTS } from './game/environmentAssets';

export function ArenaGallery({
  selected,
  onSelect,
  onBack,
  onMages,
  onGuide,
  onStart,
  ready,
}: {
  selected: MapId;
  onSelect: (id: MapId) => void;
  onBack: () => void;
  onMages: () => void;
  onGuide: () => void;
  onStart: () => void;
  ready: boolean;
}) {
  return (
    <section className="arena-gallery" aria-labelledby="arena-gallery-title">
      <HomeScenery />
      <HomeNavigation
        active="arenas"
        onPlay={onBack}
        onMages={onMages}
        onArenas={() =>
          document.querySelector<HTMLElement>('.arena-gallery-card[aria-pressed=true]')?.focus()
        }
        onGuide={onGuide}
      />
      <div className="arena-gallery-heading">
        <h1 id="arena-gallery-title">ARENAS</h1>
        <p>Choose an arena to battle in.</p>
      </div>
      <div className="arena-gallery-grid" role="group" aria-label="Arena choices">
        {MAP_IDS.map((id) => {
          const map = MAPS[id],
            active = selected === id;
          return (
            <button
              key={id}
              className="arena-gallery-card"
              aria-label={`Select ${map.name} arena`}
              aria-pressed={active}
              onClick={() => onSelect(id)}
            >
              <span className="arena-card-frame">
                <span className="arena-card-art">
                  <img
                    src={import.meta.env.BASE_URL + `art/ui/arena-cards/${id}.webp`}
                    width="1000"
                    height="850"
                    alt={`Gameplay view of ${map.name}`}
                    draggable={false}
                  />
                </span>
                <span className="arena-card-content">
                  <strong className="arena-card-name">{map.name}</strong>
                  <span className="arena-card-divider" aria-hidden="true" />
                  <span className="arena-card-description">{map.description}</span>
                </span>
              </span>
              <span className="arena-card-state">
                <UIIcon name={active ? 'check' : 'circle'} />
                {active ? 'SELECTED' : map.label}
              </span>
            </button>
          );
        })}
      </div>
      <div className="arena-gallery-footer">
        <p>
          SELECTED ARENA<strong>{MAPS[selected].name}</strong>
        </p>
        <button
          className="arena-start"
          disabled={!ready || !ENVIRONMENTS[selected].available}
          onClick={onStart}
        >
          START PRACTICE
          <UIIcon name="arrow" />
        </button>
      </div>
    </section>
  );
}
