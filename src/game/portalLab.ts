import type { Box, Point } from './geometry.ts';
import type { MapId } from './maps.ts';
import { spawnsFor } from './config.ts';
import { phasePreview } from './phaseShift.ts';
// Opt-in solo design experiment only. No platform motion, combat buff or Online route.
export class PortalLab {
  map: MapId;
  constructor(map: MapId = 'skywood') {
    this.map = map;
  }
  enabled = false;
  clock = 0;
  armed = false;
  uses = 0;
  get phase() {
    return !this.enabled
      ? 'off'
      : this.clock % 20000 < 3000
        ? 'warning'
        : this.clock % 20000 < 10000
          ? 'open'
          : 'rest';
  }
  reset(enabled = false) {
    this.enabled = enabled;
    this.clock = 0;
    this.armed = false;
    this.uses = 0;
  }
  points(body: Box, walls: readonly Box[]) {
    return spawnsFor(this.map)
      .slice(0, 2)
      .map((p) => ({ x: p.x + 80 * (p.x < 2304 ? 1 : -1), y: p.y }))
      .map((p) => phasePreview(body, p, walls))
      .filter((p) => p.valid)
      .map((p) => p.point);
  }
  advance(
    dt: number,
    body: Box,
    walls: readonly Box[],
    grounded: boolean,
    canAct = true,
  ): Point | null {
    if (!this.enabled || !canAct) return null;
    this.clock += Math.max(0, Math.min(100, dt));
    const points = this.points(body, walls);
    if (points.length !== 2) return null;
    const feet = { x: body.x + body.width / 2, y: body.y + body.height },
      inside = points.findIndex(
        (p) => Math.abs(p.x - feet.x) < 24 && Math.abs(p.y - feet.y) < 5 && grounded,
      );
    if (inside < 0) {
      this.armed = true;
      return null;
    }
    if (this.phase !== 'open' || !this.armed) return null;
    this.armed = false;
    this.uses++;
    return points[1 - inside];
  }
}
