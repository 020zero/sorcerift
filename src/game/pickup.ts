import { RULES, ARENA_CENTER_X, ARENA_FLOOR_Y } from './config.ts';
import { segmentHit, type Box } from './geometry.ts';
import { PlayerLife } from './life.ts';

export const HEALTH_PICKUP = {
  x: ARENA_CENTER_X - 20,
  y: ARENA_FLOOR_Y - 40,
  width: 40,
  height: 40,
} as const;

// Local Practice state; multiplayer claims and timing will belong to the server.
export class HealthPickup {
  box: Box;
  constructor(box: Box = HEALTH_PICKUP) {
    this.box = box;
  }
  timeMs = 0;
  respawnAt = 0;
  collections = 0;
  get available() {
    return this.respawnAt === 0;
  }
  get respawnRemainingMs() {
    return this.available ? 0 : Math.max(0, this.respawnAt - this.timeMs);
  }

  advance(dtMs: number) {
    this.timeMs += dtMs;
    if (this.respawnAt > 0 && this.timeMs >= this.respawnAt) this.respawnAt = 0;
  }
  tryCollect(life: PlayerLife, body: Box, previous: Box = body): boolean {
    if (!this.available || life.dead || life.health >= RULES.maxHealth) return false;
    // Sweep the body so fast movement cannot skip this small pickup between frames.
    const hit = segmentHit(previous, body, {
      x: this.box.x - body.width,
      y: this.box.y - body.height,
      width: this.box.width + body.width,
      height: this.box.height + body.height,
    });
    if (hit === null || !life.restoreFullHealth()) return false;
    this.collections++;
    this.respawnAt = this.timeMs + RULES.pickupRespawnMs;
    return true;
  }
  reset() {
    this.timeMs = 0;
    this.respawnAt = 0;
    this.collections = 0;
  }
}
