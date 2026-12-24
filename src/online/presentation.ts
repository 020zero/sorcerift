import { JumpController } from '../game/jump.ts';
import type { Box } from '../game/geometry.ts';
import { moveBody, type Motion } from './movement.ts';
import type { RoomSnapshot, CombatView } from './protocol.ts';
import { segmentHit } from '../game/geometry.ts';

// Presentation only: server tick/input rates, hit tests and combat rules stay unchanged.
export const PRESENTATION = Object.freeze({
  delayMs: 100,
  correctionMs: 70,
  correctionSpeed: 100,
  snapDistance: 96,
  maxFrameMs: 100,
});
type Step = { seq: number; dt: number; move: number; jump: boolean; slow: number };
export function copyMotion(b: Motion): Motion {
  return { ...b, jumps: Object.assign(new JumpController(), b.jumps) };
}
export class MovementPrediction {
  body: Motion | null = null;
  onCorrection?: (magnitude: number, snapped: boolean) => void;
  private steps: Step[] = [];
  private offset = { x: 0, y: 0 };
  get position() {
    return this.body ? { x: this.body.x + this.offset.x, y: this.body.y + this.offset.y } : null;
  }
  reset() {
    this.steps = [];
    this.offset = { x: 0, y: 0 };
  }
  reconcile(authority: Motion, ack: number, walls: readonly Box[], discontinuity = false) {
    const old = this.position;
    this.steps = discontinuity ? [] : this.steps.filter((s) => s.seq > ack);
    this.body = copyMotion(authority);
    for (const s of this.steps) moveBody(this.body, s.dt, s.move, s.jump, walls, s.slow);
    if (old)
      this.onCorrection?.(
        Math.hypot(old.x - this.body.x, old.y - this.body.y),
        discontinuity ||
          Math.hypot(old.x - this.body.x, old.y - this.body.y) >= PRESENTATION.snapDistance,
      );
    if (
      old &&
      !discontinuity &&
      Math.hypot(old.x - this.body.x, old.y - this.body.y) < PRESENTATION.snapDistance
    ) {
      this.offset = { x: old.x - this.body.x, y: old.y - this.body.y };
    } else this.offset = { x: 0, y: 0 };
  }
  advance(dt: number, seq: number, move: number, jump: boolean, walls: readonly Box[], slow = 0) {
    if (!this.body) return;
    dt = Math.max(0, Math.min(PRESENTATION.maxFrameMs, dt));
    moveBody(this.body, dt, move, jump, walls, slow);
    this.steps.push({ seq, dt, move, jump, slow });
    // Bound replay after a stalled/backgrounded connection; reconciliation owns truth.
    if (this.steps.length > 120) this.steps.splice(0, this.steps.length - 120);
    const decay = 1 - Math.exp(-dt / PRESENTATION.correctionMs),
      limit = (PRESENTATION.correctionSpeed * dt) / 1000;
    // A delayed packet can contain several simulation ticks. Bound visual catch-up
    // speed as well as easing time, so a larger correction cannot create a burst.
    const x = this.offset.x * decay,
      y = this.offset.y * decay,
      length = Math.hypot(x, y),
      scale = length > limit ? limit / length : 1;
    this.offset.x -= x * scale;
    this.offset.y -= y * scale;
  }
}
export interface ReceivedSnapshot {
  state: RoomSnapshot;
  at: number;
}
export function presentationFrame(
  history: readonly ReceivedSnapshot[],
  now: number,
  sampledTime?: number,
) {
  const latest = history[history.length - 1];
  // Never extrapolate authoritative combat beyond the latest known collision result.
  const time =
    sampledTime ??
    Math.min(
      latest.state.now,
      latest.state.now - PRESENTATION.delayMs + Math.max(0, now - latest.at),
    );
  let left = history[0].state,
    right = left;
  for (let n = 1; n < history.length; n++) {
    right = history[n].state;
    if (right.now >= time) break;
    left = right;
  }
  const t = Math.max(0, Math.min(1, (time - left.now) / Math.max(1, right.now - left.now)));
  return { left, right, t, time: Math.max(left.now, Math.min(right.now, time)) };
}
export class SnapshotTimeline {
  private time: number | undefined;
  private lastAt = 0;
  sample(history: readonly ReceivedSnapshot[], now: number) {
    const latest = history[history.length - 1],
      desired = Math.min(
        latest.state.now,
        latest.state.now - PRESENTATION.delayMs + Math.max(0, now - latest.at),
      );
    if (this.time === undefined || latest.state.now < this.time || now - this.lastAt > 1000)
      this.time = Math.max(history[0].state.now, desired);
    else {
      const rate = Math.max(0.85, Math.min(1.15, 1 + (desired - this.time) / 300));
      this.time = Math.min(
        latest.state.now,
        this.time + Math.min(100, Math.max(0, now - this.lastAt)) * rate,
      );
    }
    this.lastAt = now;
    return presentationFrame(history, now, this.time);
  }
}
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
// Sample only server-confirmed bolts. Finish removals at the
// recorded impact (or a swept solid/range boundary), never through cover.
export function projectilePose(
  p: CombatView['projectiles'][number],
  next: typeof p | undefined,
  impacts: CombatView['impacts'],
  from: number,
  to: number,
  time: number,
  walls: readonly Box[],
  radius: number,
  range: number,
) {
  if (time < p.bornAt) return null;
  if (next && to > from)
    return {
      x: mix(p.x, next.x, (time - from) / (to - from)),
      y: mix(p.y, next.y, (time - from) / (to - from)),
    };
  const ms = Math.max(0, time - from),
    speed = Math.hypot(p.vx, p.vy),
    travel = Math.min(Math.max(0, range - p.distance), (speed * ms) / 1000);
  const end = { x: p.x + (p.vx / speed) * travel, y: p.y + (p.vy / speed) * travel };
  for (const hit of impacts)
    if (hit.bornAt > from && hit.bornAt <= time) {
      const dx = hit.x - p.x,
        dy = hit.y - p.y,
        along = (dx * p.vx + dy * p.vy) / speed,
        across = Math.abs(dx * p.vy - dy * p.vx) / speed;
      if (along >= -0.01 && along <= travel + radius && across < radius + 1) return null;
    }
  if (travel >= range - p.distance) return null;
  for (const w of walls)
    if (
      segmentHit(p, end, {
        x: w.x - radius,
        y: w.y - radius,
        width: w.width + 2 * radius,
        height: w.height + 2 * radius,
      }) !== null
    )
      return null;
  return end;
}
// Teleport/respawn and concealment transitions must never smear or reveal hidden players.
export function continuousPlayer(
  a: { x: number | null; y: number | null; deaths: number; health: number },
  b: typeof a,
) {
  return (
    a.x !== null &&
    a.y !== null &&
    b.x !== null &&
    b.y !== null &&
    a.deaths === b.deaths &&
    a.health > 0 === b.health > 0 &&
    Math.hypot(a.x - b.x, a.y - b.y) < PRESENTATION.snapDistance
  );
}
