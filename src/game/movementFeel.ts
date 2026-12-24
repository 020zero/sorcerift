import { MOVEMENT } from './config.ts';
// Same bounded response in Arcade Practice, authoritative Online and prediction.
// Keep launch velocity, gravity, top speed and all collision geometry unchanged.
export function horizontalVelocity(
  current: number,
  input: number,
  dtMs: number,
  grounded: boolean,
  slow = 0,
) {
  const target =
    Math.max(-1, Math.min(1, Number.isFinite(input) ? input : 0)) *
    MOVEMENT.speed *
    (1 - Math.max(0, Math.min(1, slow)));
  const rate =
    target === 0
      ? MOVEMENT.braking
      : grounded
        ? MOVEMENT.groundAcceleration
        : MOVEMENT.airAcceleration;
  const step = (rate * Math.max(0, Math.min(100, dtMs))) / 1000;
  return current + Math.max(-step, Math.min(step, target - current));
}
