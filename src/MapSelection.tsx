import { UIIcon } from './UIIcon';
import { ENVIRONMENTS } from './game/environmentAssets';
import { MAPS, MAP_IDS, type MapId } from './game/maps';

export function MapSelection({
  selected,
  onSelect,
  variant = 'practice',
  disabled = false,
}: {
  selected: MapId;
  onSelect: (id: MapId) => void;
  variant?: 'practice' | 'online';
  disabled?: boolean;
}) {
  const online = variant === 'online';
  return (
    <fieldset className={online ? 'map-selection rift-arena-selection' : 'map-selection'}>
      <legend>{online ? 'Arena' : 'CHOOSE YOUR ARENA'}</legend>
      <div className="map-choices">
        {MAP_IDS.map((id) => {
          const map = MAPS[id],
            active = selected === id;
          return (
            <button
              type="button"
              key={id}
              className="map-choice"
              aria-label={`Select ${map.name} arena`}
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onSelect(id)}
              style={{
                backgroundImage: ENVIRONMENTS[id].available
                  ? `linear-gradient(0deg,#101328f5,#10132822),url('${map.thumbnail}')`
                  : 'none',
              }}
            >
              {!online && (
                <small>{ENVIRONMENTS[id].available ? map.label : 'A · ARTWORK PENDING'}</small>
              )}
              <strong>{map.name}</strong>
              <span aria-hidden="true">
                <UIIcon name={active ? 'check' : 'circle'} />
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
