import { segmentHit, type Point, type Box } from './geometry.ts';
import { TARGETING as T } from './targetingConfig.ts';
export interface TargetCandidate extends Box {
  id: string;
  health: number;
}
export interface AimPreview {
  valid: boolean;
  point: Point;
  reason: string;
  ids: string[];
  rawPoint?: Point;
  fallStart?: Point;
  cancelled?: boolean;
  viewport?: Box;
}
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const finite = (p: Point) => Number.isFinite(p.x) && Number.isFinite(p.y);

export function clearRay(a: Point, b: Point, walls: readonly Box[]) {
  return !walls.some((w) => segmentHit(a, b, w) !== null);
}

// Free-placement signatures have exactly one positional restriction: radius.
// No platform, world-boundary, cover or visibility queries belong in this resolver.
export function freeRangePreview(from: Point, desired: Point, range: number): AimPreview {
  if (!finite(from) || !finite(desired) || !Number.isFinite(range) || range < 0)
    return { valid: false, point: from, reason: 'INVALID AIM', ids: [] };
  const dx = desired.x - from.x,
    dy = desired.y - from.y,
    d = Math.hypot(dx, dy);
  if (!Number.isFinite(d)) return { valid: false, point: from, reason: 'INVALID AIM', ids: [] };
  const scale = d > range ? range / d : 1;
  const point = scale === 1 ? { ...desired } : { x: from.x + dx * scale, y: from.y + dy * scale };
  return {
    valid: true,
    point,
    rawPoint: { ...desired },
    reason: d > range ? 'MAX RANGE / RELEASE TO CAST' : 'RELEASE TO CAST',
    ids: [],
  };
}
export function chainTargets(
  from: Point,
  angle: number,
  targets: readonly TargetCandidate[],
  walls: readonly Box[],
  range: number,
  hop: number,
  max: number,
  previousId?: string,
) {
  const end = { x: from.x + Math.cos(angle) * range, y: from.y + Math.sin(angle) * range };
  const centre = (t: Box) => ({ x: t.x + t.width / 2, y: t.y + t.height / 2 });
  const pad = T.chainAimPadding;
  const candidates = targets
    .filter((t) => t.health > 0 && distance(centre(t), from) <= range)
    .map((t) => ({
      t,
      hit: segmentHit(from, end, {
        x: t.x - pad,
        y: t.y - pad,
        width: t.width + pad * 2,
        height: t.height + pad * 2,
      }),
    }))
    .filter((v) => v.hit !== null && clearRay(from, centre(v.t), walls))
    .sort(
      (a, b) =>
        distance(centre(a.t), from) - distance(centre(b.t), from) || a.t.id.localeCompare(b.t.id),
    );
  const sticky = candidates.find((c) => c.t.id === previousId);
  if (
    sticky &&
    candidates[0] &&
    distance(centre(sticky.t), from) <= distance(centre(candidates[0].t), from) + T.chainHysteresis
  )
    candidates.splice(0, 0, sticky);
  const result: TargetCandidate[] = [];
  if (candidates[0]) result.push(candidates[0].t);
  while (result.length && result.length < max) {
    const c = centre(result.at(-1)!);
    const next = targets
      .filter(
        (t) =>
          t.health > 0 &&
          !result.some((r) => r.id === t.id) &&
          distance(centre(t), c) <= hop &&
          clearRay(c, centre(t), walls),
      )
      .sort(
        (a, b) => distance(centre(a), c) - distance(centre(b), c) || a.id.localeCompare(b.id),
      )[0];
    if (!next) break;
    result.push(next);
  }
  return result;
}

export { exactPhase as exactBlink, phasePreview as blinkPreview } from './phaseShift.ts';
