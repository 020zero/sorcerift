import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PLATFORMS,
  RULES,
  SPAWNS,
  WORLD,
  MOVEMENT,
  canReachPlatform,
  formatTime,
  ARENA_FLOOR_Y,
} from '../src/game/config.ts';

test('the two spawns have equal distance to the future central pickup', () => {
  const center = WORLD.width / 2;
  assert.equal(center - SPAWNS[0].x, SPAWNS[1].x - center);
});
test('approved main gaps are jumpable and have broad recovery surfaces below', () => {
  const ground = PLATFORMS.filter((p) => p.y === ARENA_FLOOR_Y).sort((a, b) => a.x - b.x);
  assert.equal(ground.length, 5);
  for (let i = 1; i < ground.length; i++) {
    const left = ground[i - 1].x + ground[i - 1].width,
      right = ground[i].x;
    assert.ok(right - left >= 0 && right - left <= 128);
    if (right === left) continue;
    assert.ok(PLATFORMS.some((p) => p.y > ARENA_FLOOR_Y && p.x <= left && p.x + p.width >= right));
  }
});

test('each elevated ledge has a physically reachable route from the main ground', () => {
  const maxHorizontal = MOVEMENT.speed * ((2 * MOVEMENT.jumpSpeed) / WORLD.gravity);
  const reached = new Set(PLATFORMS.filter((p) => p.y === ARENA_FLOOR_Y));
  let changed = true;
  while (changed) {
    changed = false;
    for (const target of PLATFORMS)
      for (const start of reached) {
        const gap = Math.max(
          0,
          target.x - (start.x + start.width),
          start.x - (target.x + target.width),
        );
        if (
          !reached.has(target) &&
          canReachPlatform(start.y, target.y) &&
          gap < maxHorizontal / 2
        ) {
          reached.add(target);
          changed = true;
        }
      }
  }
  assert.equal(reached.size, PLATFORMS.length);
});
test('starting positions are supported and inside the world', () => {
  for (const s of SPAWNS) {
    assert.ok(s.x > 110 && s.x < WORLD.width - 110);
    assert.ok(PLATFORMS.some((p) => s.x > p.x && s.x < p.x + p.width && s.y === p.y));
  }
});
test('match defaults preserve the supplied rules', () => {
  assert.equal(RULES.practiceSeconds, 300);
  assert.equal(RULES.onlineSeconds, 180);
  assert.equal(RULES.maxHealth, 100);
  assert.equal(RULES.scoreLimit, 10);
  assert.equal(RULES.regenDelayMs, 4000);
  assert.equal(RULES.regenPerSecond, 8);
  assert.equal(RULES.pickupRespawnMs, 25000);
});
test('timer formatting rounds up and never displays negative time', () => {
  assert.equal(formatTime(300), '05:00');
  assert.equal(formatTime(59.1), '01:00');
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(-20), '00:00');
});
