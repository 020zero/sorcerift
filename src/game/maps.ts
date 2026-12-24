export const MAP_IDS = ['skywood', 'marsh', 'citadel'] as const;
export type MapId = (typeof MAP_IDS)[number];
export const MAPS = Object.freeze({
  skywood: {
    id: 'skywood',
    name: 'Arcane Skywood',
    label: 'A · MAIN ARENA',
    description: 'Ruined courtyard, watchtower and aerial chapel.',
    thumbnail: 'art/ui/arena-cards/skywood.webp',
  },
  marsh: {
    id: 'marsh',
    name: 'Rune Marsh',
    label: 'B · ALTERNATE',
    description: 'Connected forest, ancient roots and a mossy shrine.',
    thumbnail: 'art/ui/arena-cards/marsh.webp',
  },
  citadel: {
    id: 'citadel',
    name: 'Gothic Citadel',
    label: 'C · ALTERNATE',
    description: 'Fortress courtyard, cathedral hall and lower crypt.',
    thumbnail: 'art/ui/arena-cards/citadel.webp',
  },
});
export function getMapId(value: unknown): MapId {
  return typeof value === 'string' && (MAP_IDS as readonly string[]).includes(value)
    ? (value as MapId)
    : 'skywood';
}
