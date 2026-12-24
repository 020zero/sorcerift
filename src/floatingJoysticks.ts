// Presentation/input settings only. Movement, spells and network rules are unchanged.
export const FLOATING_JOYSTICKS = Object.freeze({
  mode: 'floating',
  zoneWidth: 0.34,
  zoneHeight: 0.4,
  originMinY: 0.72,
  originMaxY: 0.82,
  restY: 0.8,
  radiusRatio: 0.115,
  minRadius: 40,
  maxRadius: 48,
  knobRatio: 0.09,
  minKnobDiameter: 32,
  maxKnobDiameter: 40,
  edgePadding: 22,
  deadZone: 0.14,
  // Preserve the previous physical drag calibration independently of artwork size.
  inputRadiusRatio: 0.16,
  inputMinRadius: 48,
  inputMaxRadius: 88,
  inputKnobDiameter: 48,
});
export type Point = { x: number; y: number };
export type Insets = { left: number; right: number; top: number; bottom: number };
export type Bounds = Point & { width: number; height: number };
export type StickKind = 'move' | 'aim';
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
export function floatingLayout(
  bounds: Bounds,
  insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 },
) {
  const safe = {
    x: bounds.x + insets.left,
    y: bounds.y + insets.top,
    width: Math.max(1, bounds.width - insets.left - insets.right),
    height: Math.max(1, bounds.height - insets.top - insets.bottom),
  };
  const c = FLOATING_JOYSTICKS,
    short = Math.min(safe.width, safe.height);
  const roomX = (safe.width - 2 * c.edgePadding) / 2,
    roomY = (safe.height - 2 * c.edgePadding) / 2;
  const lowerBandRoom =
    safe.y + safe.height - (bounds.y + bounds.height * c.originMinY) - c.edgePadding;
  const radius = Math.max(
    12,
    Math.min(
      c.maxRadius,
      Math.max(c.minRadius, short * c.radiusRatio),
      roomX,
      roomY,
      lowerBandRoom,
    ),
  );
  const knobDiameter = Math.min(
    c.maxKnobDiameter,
    Math.max(c.minKnobDiameter, short * c.knobRatio),
    (radius - 4) * 2,
  );
  const inputRadius = Math.max(
    12,
    Math.min(
      c.inputMaxRadius,
      Math.max(c.inputMinRadius, short * c.inputRadiusRatio),
      roomX,
      roomY,
    ),
  );
  const travel = Math.max(1, inputRadius - c.inputKnobDiameter / 2 - 4),
    visualTravel = Math.max(1, radius - knobDiameter / 2 - 4);
  const zoneTop = Math.max(safe.y, bounds.y + bounds.height * (1 - c.zoneHeight)),
    padding = radius + c.edgePadding;
  const minY = clamp(
    bounds.y + bounds.height * c.originMinY,
    safe.y + padding,
    safe.y + safe.height - padding,
  );
  const originBand = {
    minY,
    maxY: clamp(bounds.y + bounds.height * c.originMaxY, minY, safe.y + safe.height - padding),
  };
  const zones = {
    move: {
      x: bounds.x,
      y: zoneTop,
      width: safe.x + safe.width * c.zoneWidth - bounds.x,
      height: bounds.y + bounds.height - zoneTop,
    },
    aim: {
      x: safe.x + safe.width * (1 - c.zoneWidth),
      y: zoneTop,
      width: bounds.x + bounds.width - (safe.x + safe.width * (1 - c.zoneWidth)),
      height: bounds.y + bounds.height - zoneTop,
    },
  };
  return { bounds, safe, radius, knobDiameter, travel, visualTravel, originBand, zones };
}
export type FloatingLayout = ReturnType<typeof floatingLayout>;
export function clampStickOrigin(point: Point, layout: FloatingLayout): Point {
  const { safe, radius, originBand } = layout,
    p = radius + FLOATING_JOYSTICKS.edgePadding;
  return {
    x: clamp(point.x, safe.x + p, safe.x + safe.width - p),
    y: clamp(point.y, originBand.minY, originBand.maxY),
  };
}
export function restingOrigin(
  kind: StickKind,
  layout: FloatingLayout,
  stickY: number = FLOATING_JOYSTICKS.restY,
) {
  const { safe, bounds } = layout;
  return clampStickOrigin(
    {
      x: safe.x + safe.width * (kind === 'move' ? 0.12 : 0.88),
      y: bounds.y + bounds.height * stickY,
    },
    layout,
  );
}
export function inTouchZone(point: Point, zone: Bounds) {
  return (
    point.x >= zone.x &&
    point.x <= zone.x + zone.width &&
    point.y >= zone.y &&
    point.y <= zone.y + zone.height
  );
}
export function sampleMoveStick(dx: number, dy: number, travel: number, sensitivity = 1) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(travel) || travel <= 0)
    return { x: 0, y: 0, active: false };
  const gain = Number.isFinite(sensitivity) ? Math.max(0.5, Math.min(1.75, sensitivity)) : 1;
  const length = (Math.hypot(dx, dy) / travel) * gain,
    dead = FLOATING_JOYSTICKS.deadZone;
  const strength = Math.min(1, Math.max(0, (length - dead) / (1 - dead))),
    norm = Math.hypot(dx, dy) || 1;
  return { x: (dx / norm) * strength, y: (dy / norm) * strength, active: length > dead };
}
