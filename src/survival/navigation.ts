import routes from './navigation.json' with { type: 'json' };
import { platformsFor } from '../game/config.ts';
import { coverPartsFor, tacticsFor } from '../game/tactics.ts';
import type { Box, Point } from '../game/geometry.ts';
import type { MapId } from '../game/maps.ts';
export interface NavEdge {
  from: string;
  to: string;
  takeoffX: number;
  landingTargetX: number;
  jumps: number;
  secondJumpAt: number;
}
export function surfaceAt(body: Box, map: MapId) {
  const feet = body.y + body.height,
    x = body.x + body.width / 2;
  const on = platformsFor(map).find(
    (p) => Math.abs(feet - p.y) < 3 && x > p.x - 10 && x < p.x + p.width + 10,
  );
  if (on) return on.id!;
  const cover = coverPartsFor(map).find(
    (p) => Math.abs(feet - p.y) < 3 && body.x + body.width > p.x && body.x < p.x + p.width,
  );
  if (cover) return tacticsFor(map).covers.find((p) => p.id === cover.coverId)?.platformId;
  // Enemy movement uses conservative cover envelopes; retain their parent route at upper corners.
  return tacticsFor(map).covers.find(
    (c) => Math.abs(feet - c.y) < 3 && body.x + body.width > c.x && body.x < c.x + c.width,
  )?.platformId;
}
export function nearestSurface(point: Point, map: MapId) {
  return [...platformsFor(map)].sort(
    (a, b) =>
      Math.hypot(Math.max(a.x, Math.min(a.x + a.width, point.x)) - point.x, a.y - point.y) -
      Math.hypot(Math.max(b.x, Math.min(b.x + b.width, point.x)) - point.x, b.y - point.y),
  )[0].id!;
}
export function routeBetween(map: MapId, from: string, to: string, avoidFirst?: string): NavEdge[] {
  const edges: readonly NavEdge[] = routes[map],
    queue = [from],
    paths = new Map<string, NavEdge[]>([[from, []]]);
  for (const id of queue) {
    if (id === to) return paths.get(id)!;
    for (const e of edges)
      if (
        e.from === id &&
        !paths.has(e.to) &&
        !(id === from && e.to === avoidFirst && e.to !== to)
      ) {
        paths.set(e.to, [...paths.get(id)!, e]);
        queue.push(e.to);
      }
  }
  return avoidFirst ? routeBetween(map, from, to) : [];
}
