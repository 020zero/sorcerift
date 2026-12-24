import type { CombatProfile } from './combatProfiles.ts';
import type { Box, Point } from './geometry.ts';
import { clearRay } from './targeting.ts';

export interface PrisonHit {
  at: number;
  damage: number;
  targets: number;
}
export interface PrisonFieldView {
  id: number;
  point: Point;
  startsAt: number;
  endsAt: number;
  hit?: PrisonHit;
}
type Footprint = Pick<CombatProfile, 'fieldWidth' | 'fieldHeight'>;

export function prisonRegion(point: Point, profile: Footprint, walls: readonly Box[]) {
  const top = point.y - profile.fieldHeight;
  let y = point.y - 1;
  // A freely placed base may sit inside a slab. Find the first exposed point
  // directly above it, without casting through cover or above the field itself.
  while (y >= top) {
    let exposed = y;
    for (const wall of walls) {
      if (
        point.x >= wall.x &&
        point.x <= wall.x + wall.width &&
        y >= wall.y &&
        y <= wall.y + wall.height
      ) {
        exposed = Math.min(exposed, wall.y - 1);
      }
    }
    if (exposed === y)
      return {
        left: point.x - profile.fieldWidth / 2,
        right: point.x + profile.fieldWidth / 2,
        top,
        bottom: point.y,
        origin: { x: point.x, y },
      };
    y = exposed;
  }
  return null;
}

export function prisonContains(
  region: ReturnType<typeof prisonRegion>,
  target: Box,
  walls: readonly Box[],
) {
  if (!region) return false;
  const x = target.x + target.width / 2,
    y = target.y + target.height / 2;
  return (
    x >= region.left &&
    x <= region.right &&
    y >= region.top &&
    y <= region.bottom &&
    clearRay(region.origin, { x, y }, walls)
  );
}
