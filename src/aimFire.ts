// Touch response only. Spell balance and cadence remain in game/combatProfiles.ts.
export const AIM_FIRE = Object.freeze({
  deadZone: 0.18,
  travelFraction: 0.33,
  smoothingMs: 35,
  sensitivity: 1,
  minSensitivity: 0.5,
  maxSensitivity: 1.75,
});
export const aimSensitivity = (value: number) =>
  Number.isFinite(value)
    ? Math.max(AIM_FIRE.minSensitivity, Math.min(AIM_FIRE.maxSensitivity, value))
    : AIM_FIRE.sensitivity;
export function sampleAimStick(
  dx: number,
  dy: number,
  radius: number,
  sensitivity: number = AIM_FIRE.sensitivity,
  deadZone: number = AIM_FIRE.deadZone,
) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(radius) || radius <= 0)
    return { x: 0, y: 0, active: false, angle: 0 };
  const gain = aimSensitivity(sensitivity),
    x = (dx / radius) * gain,
    y = (dy / radius) * gain,
    length = Math.hypot(x, y),
    scale = length > 1 ? 1 / length : 1;
  return { x: x * scale, y: y * scale, active: length > deadZone, angle: Math.atan2(y, x) };
}
export function smoothAim(current: number | null, target: number, dtMs: number) {
  if (current === null) return target;
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  const angle =
    current + delta * (1 - Math.exp(-Math.max(0, Math.min(50, dtMs)) / AIM_FIRE.smoothingMs));
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

// Hysteresis avoids repeated activation while a thumb rests at the boundary.
export function aimActive(length: number, wasActive: boolean) {
  return Number.isFinite(length) && length > (wasActive ? 0.12 : 0.18);
}
export function releaseShot(
  mode: 'hold' | 'release',
  active: boolean,
  cancelled: boolean,
  cooling: boolean,
  skill: boolean,
) {
  return mode === 'release' && active && !cancelled && !cooling && !skill;
}
