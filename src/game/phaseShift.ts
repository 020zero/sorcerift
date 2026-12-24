import { WORLD } from './config.ts';
import type { Box, Point } from './geometry.ts';
import { TARGETING } from './targetingConfig.ts';
import type { AimPreview } from './targeting.ts';
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
// Feet-coordinate bounds: the whole body must fit, including near screen edges.
// Without a camera (the authoritative server), validate arena bounds only.
export function phaseBounds(body: Box, viewport?: Box): Box {
  const left = Math.max(110, viewport?.x ?? 0) + body.width / 2;
  const right =
    Math.min(WORLD.width - 110, viewport ? viewport.x + viewport.width : WORLD.width) -
    body.width / 2;
  const top = Math.max(0, viewport?.y ?? 0) + body.height;
  const bottom = Math.min(WORLD.height, viewport ? viewport.y + viewport.height : WORLD.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}
export function phaseTouchPoint(feet: Point, stick: Point, bounds: Box): Point {
  const x = clamp(feet.x, bounds.x, bounds.x + bounds.width),
    y = clamp(feet.y, bounds.y, bounds.y + bounds.height);
  const dx = clamp(stick.x, -1, 1),
    dy = clamp(stick.y, -1, 1);
  return {
    x: x + dx * (dx < 0 ? x - bounds.x : bounds.x + bounds.width - x),
    y: y + dy * (dy < 0 ? y - bounds.y : bounds.y + bounds.height - y),
  };
}
export function exactPhase(
  body: Box,
  point: Point,
  walls: readonly Box[],
  viewport?: Box,
): AimPreview {
  const fail = (reason: string): AimPreview => ({ valid: false, point, reason, ids: [] });
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return fail('INVALID DESTINATION');
  const b = phaseBounds(body, viewport);
  if (
    b.width < 0 ||
    b.height < 0 ||
    point.x < b.x ||
    point.x > b.x + b.width ||
    point.y < b.y ||
    point.y > b.y + b.height
  )
    return fail(viewport ? 'OUTSIDE VISIBLE ARENA' : 'WORLD BOUNDARY');
  const target = {
    x: point.x - body.width / 2,
    y: point.y - body.height,
    width: body.width,
    height: body.height,
  };
  if (
    walls.some(
      (w) =>
        target.x < w.x + w.width - 0.001 &&
        target.x + target.width > w.x + 0.001 &&
        target.y < w.y + w.height - 0.001 &&
        target.y + target.height > w.y + 0.001,
    )
  )
    return fail('NO SAFE LANDING');
  return { valid: true, point, reason: 'RELEASE TO PHASE', ids: [] };
}
export function phasePreview(
  body: Box,
  desired: Point,
  walls: readonly Box[],
  viewport?: Box,
): AimPreview {
  const exact = exactPhase(body, desired, walls, viewport),
    bounds = phaseBounds(body, viewport);
  const result = (p: AimPreview): AimPreview => ({
    ...p,
    rawPoint: { ...desired },
    viewport: viewport ? bounds : undefined,
  });
  if (exact.valid || exact.reason !== 'NO SAFE LANDING') return result(exact);
  const candidates: Point[] = [];
  for (const w of walls) {
    candidates.push(
      { x: clamp(desired.x, w.x - body.width / 2, w.x + w.width + body.width / 2), y: w.y },
      { x: w.x - body.width / 2, y: desired.y },
      { x: w.x + w.width + body.width / 2, y: desired.y },
      { x: desired.x, y: w.y + w.height + body.height },
    );
  }
  for (const radius of [16, 32, 48, 64, TARGETING.phaseSafetySearch])
    for (let i = 0; i < 32; i++) {
      const angle = (i * Math.PI) / 16;
      candidates.push({
        x: desired.x + Math.cos(angle) * radius,
        y: desired.y + Math.sin(angle) * radius,
      });
    }
  candidates.sort((a, b) => distance(a, desired) - distance(b, desired) || a.y - b.y || a.x - b.x);
  for (const point of candidates) {
    if (distance(point, desired) > TARGETING.phaseSafetySearch + 0.001) continue;
    const p = exactPhase(body, point, walls, viewport);
    if (p.valid) return result({ ...p, reason: 'RELEASE TO PHASE / SAFE LANDING' });
  }
  return result(exact);
}
