import { ARENA_CENTER_X, ARENA_FLOOR_Y } from './config.ts';
import type { Box } from './geometry.ts';
export { segmentHit, type Point, type Box } from './geometry.ts';
export const TARGET: Readonly<Box> = {
  x: ARENA_CENTER_X + 72,
  y: ARENA_FLOOR_Y - 60,
  width: 48,
  height: 54,
};
