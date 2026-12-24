import { horizontalVelocity } from '../game/movementFeel.ts';
import { MOVEMENT, WORLD } from '../game/config.ts';
import { JumpController } from '../game/jump.ts';
import type { Box } from '../game/geometry.ts';
export interface Motion extends Box {
  vx: number;
  vy: number;
  grounded: boolean;
  jumps: JumpController;
}
export const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
// The server and movement predictor run this same axis-separated AABB solver.
// 60 Hz substeps match Arcade's configured fixed step. Cover undersides are
// non-blocking, just as in Practice; platform undersides remain solid.
export function moveBody(
  b: Motion,
  dtMs: number,
  move: number,
  jump: boolean,
  walls: readonly Box[],
  slow = 0,
) {
  const steps = Math.max(1, Math.ceil(dtMs / (1000 / 60))),
    dt = dtMs / steps / 1000;
  for (let n = 0; n < steps; n++) {
    if (b.jumps.advance(dt * 1000, b.grounded && b.vy >= 0, jump && n === 0)) {
      b.vy = -MOVEMENT.jumpSpeed;
      b.grounded = false;
    }
    b.vx = horizontalVelocity(b.vx, move, dt * 1000, b.grounded, slow);
    b.vy = Math.min(1000, b.vy + WORLD.gravity * dt);
    const oldX = b.x;
    b.x += b.vx * dt;
    for (const w of walls)
      if (overlaps(b, w)) {
        if (b.vx > 0 && oldX + b.width <= w.x + 0.01) {
          b.x = Math.min(b.x, w.x - b.width);
          b.vx = 0;
        }
        if (b.vx < 0 && oldX >= w.x + w.width - 0.01) {
          b.x = Math.max(b.x, w.x + w.width);
          b.vx = 0;
        }
      }
    b.x = Math.max(110, Math.min(WORLD.width - 110 - b.width, b.x));
    const oldY = b.y;
    b.y += b.vy * dt;
    b.grounded = false;
    for (const w of walls)
      if (overlaps(b, w)) {
        if (b.vy >= 0 && oldY + b.height <= w.y + 0.01) {
          b.y = Math.min(b.y, w.y - b.height);
          b.vy = 0;
          b.grounded = true;
        } else if (b.vy < 0 && !('coverId' in w) && oldY >= w.y + w.height - 0.01) {
          b.y = Math.max(b.y, w.y + w.height);
          b.vy = 0;
        }
      }
    if (b.y < -150) {
      b.y = -150;
      b.vy = Math.max(0, b.vy);
    }
  }
}
