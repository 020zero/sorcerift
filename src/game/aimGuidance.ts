import type { Box, Point } from './geometry.ts';
import { segmentHit } from './geometry.ts';
export type AimContext = 'training' | 'survival' | 'online';
// Provisional local guidance only. Competitive assistance stays disabled pending human parity tests.
export const AIM_GUIDANCE = Object.freeze({
  coneRadians: (5 * Math.PI) / 180,
  maxCorrectionRadians: (2 * Math.PI) / 180,
  maxRange: 600,
  maxLeadSeconds: 0.35,
  guideLength: 140,
  onlineEnabled: false,
  defaults: { training: false, survival: false, online: false },
});
export interface AimTarget extends Box {
  id: string;
  health: number;
  vx?: number;
  vy?: number;
  concealed?: boolean;
  visible?: boolean;
}
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
export function interceptSeconds(
  from: Point,
  target: Point,
  velocity: Point,
  speed: number,
): number | null {
  if (
    ![from.x, from.y, target.x, target.y, velocity.x, velocity.y, speed].every(Number.isFinite) ||
    speed <= 0
  )
    return null;
  const x = target.x - from.x,
    y = target.y - from.y,
    a = velocity.x ** 2 + velocity.y ** 2 - speed ** 2,
    b = 2 * (x * velocity.x + y * velocity.y),
    c = x * x + y * y;
  if (c < 1e-9) return 0;
  if (Math.abs(a) < 1e-9) return b < 0 ? -c / b : null;
  const d = b * b - 4 * a * c;
  if (d < 0) return null;
  const roots = [(-b - Math.sqrt(d)) / (2 * a), (-b + Math.sqrt(d)) / (2 * a)].filter(
    (t) => t >= 0 && Number.isFinite(t),
  );
  return roots.length ? Math.min(...roots) : null;
}
export function guideEndpoint(
  from: Point,
  angle: number,
  length: number,
  walls: readonly Box[],
  radius = 0,
): Point {
  const end = { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length };
  let stop = 1;
  for (const w of walls) {
    const t = segmentHit(from, end, {
      x: w.x - radius,
      y: w.y - radius,
      width: w.width + radius * 2,
      height: w.height + radius * 2,
    });
    if (t !== null) stop = Math.min(stop, t);
  }
  return { x: from.x + (end.x - from.x) * stop, y: from.y + (end.y - from.y) * stop };
}
export function basicAim(
  from: Point,
  angle: number,
  speed: number,
  range: number,
  targets: readonly AimTarget[],
  walls: readonly Box[],
  viewport: Box,
  assist = false,
  lead = false,
  radius = 0,
) {
  const result: { angle: number; lead: Point | null; targetId: string | null } = {
    angle,
    lead: null,
    targetId: null,
  };
  if ((!assist && !lead) || ![from.x, from.y, angle, speed, range].every(Number.isFinite))
    return result;
  const limit = Math.min(range, AIM_GUIDANCE.maxRange),
    candidates = [];
  for (const target of targets) {
    if (
      target.health <= 0 ||
      target.concealed ||
      target.visible === false ||
      target.x + target.width < viewport.x ||
      target.x > viewport.x + viewport.width ||
      target.y + target.height < viewport.y ||
      target.y > viewport.y + viewport.height
    )
      continue;
    const center = { x: target.x + target.width / 2, y: target.y + target.height / 2 },
      distance = Math.hypot(center.x - from.x, center.y - from.y),
      delta = angleDelta(Math.atan2(center.y - from.y, center.x - from.x), angle);
    if (distance > limit || Math.abs(delta) > AIM_GUIDANCE.coneRadians) continue;
    const seconds = interceptSeconds(from, center, { x: target.vx ?? 0, y: target.vy ?? 0 }, speed),
      t = Math.min(seconds ?? 0, AIM_GUIDANCE.maxLeadSeconds),
      point = { x: center.x + (target.vx ?? 0) * t, y: center.y + (target.vy ?? 0) * t };
    if (
      Math.hypot(point.x - from.x, point.y - from.y) > limit ||
      point.x < viewport.x ||
      point.x > viewport.x + viewport.width ||
      point.y < viewport.y ||
      point.y > viewport.y + viewport.height
    )
      continue;
    if (
      [center, point].some((p) => {
        const end = guideEndpoint(
          from,
          Math.atan2(p.y - from.y, p.x - from.x),
          Math.hypot(p.x - from.x, p.y - from.y),
          walls,
          radius,
        );
        return Math.hypot(end.x - p.x, end.y - p.y) > 0.01;
      })
    )
      continue;
    const correction = angleDelta(Math.atan2(point.y - from.y, point.x - from.x), angle);
    if (Math.abs(correction) > AIM_GUIDANCE.coneRadians) continue;
    candidates.push({ id: target.id, point, correction, distance });
  }
  candidates.sort(
    (a, b) =>
      Math.abs(a.correction) - Math.abs(b.correction) ||
      a.distance - b.distance ||
      a.id.localeCompare(b.id),
  );
  const target = candidates[0];
  if (target) {
    result.targetId = target.id;
    if (assist)
      result.angle =
        angle +
        Math.max(
          -AIM_GUIDANCE.maxCorrectionRadians,
          Math.min(AIM_GUIDANCE.maxCorrectionRadians, target.correction),
        );
    if (lead) result.lead = target.point;
  }
  return result;
}
