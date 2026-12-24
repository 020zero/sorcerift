import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HealthPickup, HEALTH_PICKUP } from '../src/game/pickup.ts';
import { PlayerLife } from '../src/game/life.ts';
import { RULES, PLATFORMS, SPAWNS } from '../src/game/config.ts';

const body = { x: HEALTH_PICKUP.x + 6, y: HEALTH_PICKUP.y - 20, width: 28, height: 60 };
const wounded = (amount = 25) => {
  const life = new PlayerLife();
  life.advance(1500);
  life.damage(amount);
  return life;
};
test('a living injured player collects once and is restored to exactly 100 HP', () => {
  const p = new HealthPickup(),
    l = wounded(33.25);
  assert.equal(p.tryCollect(l, body), true);
  assert.equal(l.health, 100);
  assert.equal(p.available, false);
  assert.equal(p.collections, 1);
  assert.equal(p.respawnRemainingMs, 25000);
});
test('full-health contact and sweeps leave the pickup available', () => {
  const p = new HealthPickup(),
    l = new PlayerLife();
  assert.equal(p.tryCollect(l, body), false);
  assert.equal(
    p.tryCollect(l, { ...body, x: HEALTH_PICKUP.x + 160 }, { ...body, x: HEALTH_PICKUP.x - 90 }),
    false,
  );
  assert.equal(p.available, true);
  assert.equal(p.collections, 0);
  assert.equal(p.respawnAt, 0);
});
test('dead players cannot collect, revive, or spend an available pickup', () => {
  const p = new HealthPickup(),
    l = wounded(100);
  assert.equal(p.tryCollect(l, body), false);
  assert.equal(l.health, 0);
  assert.equal(p.available, true);
  assert.equal(p.collections, 0);
});
test('nearby players and jumps above the pickup do not collect it', () => {
  const p = new HealthPickup(),
    l = wounded();
  assert.equal(p.tryCollect(l, { ...body, x: HEALTH_PICKUP.x - 140 }), false);
  assert.equal(
    p.tryCollect(
      l,
      { ...body, x: HEALTH_PICKUP.x + 160, y: HEALTH_PICKUP.y - 120 },
      { ...body, x: HEALTH_PICKUP.x - 90, y: HEALTH_PICKUP.y - 120 },
    ),
    false,
  );
  assert.equal(l.health, 75);
  assert.equal(p.available, true);
});
test('fast movement crossing collects even when neither endpoint overlaps', () => {
  const p = new HealthPickup(),
    l = wounded();
  assert.equal(
    p.tryCollect(l, { ...body, x: HEALTH_PICKUP.x + 160 }, { ...body, x: HEALTH_PICKUP.x - 60 }),
    true,
  );
  assert.equal(l.health, 100);
  assert.equal(p.collections, 1);
});
test('continued overlap or fresh damage cannot duplicate collection or restart cooldown', () => {
  const p = new HealthPickup(),
    l = wounded();
  p.tryCollect(l, body);
  p.advance(1000);
  l.damage(25);
  for (let i = 0; i < 10; i++) assert.equal(p.tryCollect(l, body), false);
  assert.equal(l.health, 75);
  assert.equal(p.collections, 1);
  assert.equal(p.respawnRemainingMs, 24000);
});
test('pickup remains unavailable through 24999ms and returns at exactly 25000ms', () => {
  const p = new HealthPickup(),
    l = wounded();
  p.tryCollect(l, body);
  p.advance(24999);
  assert.equal(p.available, false);
  assert.equal(p.respawnRemainingMs, 1);
  p.advance(1);
  assert.equal(p.available, true);
  assert.equal(p.respawnRemainingMs, 0);
  assert.equal(p.tryCollect(l, body), false);
  l.damage(1);
  assert.equal(p.tryCollect(l, body), true);
  assert.equal(p.collections, 2);
  assert.equal(p.respawnRemainingMs, 25000);
});
test('an injured player waiting on the pickup collects once when it returns', () => {
  const p = new HealthPickup(),
    l = wounded();
  p.tryCollect(l, body);
  l.damage(50);
  p.advance(24999);
  assert.equal(p.tryCollect(l, body), false);
  p.advance(1);
  assert.equal(p.tryCollect(l, body), true);
  assert.equal(l.health, 100);
  assert.equal(p.tryCollect(l, body), false);
  assert.equal(p.collections, 2);
});
test('pause supplies no active time and cannot advance the pickup countdown', () => {
  const p = new HealthPickup(),
    l = wounded();
  p.tryCollect(l, body);
  p.advance(2500);
  for (let i = 0; i < 100; i++) p.advance(0);
  assert.equal(p.respawnRemainingMs, 22500);
  assert.equal(p.available, false);
});
test('death and respawn do not reset the pickup and its clock continues while dead', () => {
  const p = new HealthPickup(),
    l = wounded();
  p.tryCollect(l, body);
  l.damage(100);
  l.advance(2999);
  p.advance(2999);
  assert.equal(l.dead, true);
  assert.equal(p.respawnRemainingMs, 22001);
  l.advance(1);
  p.advance(1);
  assert.equal(l.health, 100);
  assert.equal(p.respawnRemainingMs, 22000);
  assert.equal(p.collections, 1);
});
test('a new session clears collection and countdown with no delayed old event', () => {
  const p = new HealthPickup(),
    l = wounded();
  p.tryCollect(l, body);
  p.advance(10000);
  p.reset();
  assert.equal(p.available, true);
  assert.equal(p.collections, 0);
  assert.equal(p.timeMs, 0);
  p.advance(20000);
  assert.equal(p.available, true);
  l.damage(20);
  p.tryCollect(l, body);
  assert.equal(p.collections, 1);
  assert.equal(p.respawnRemainingMs, 25000);
});
test('collection clears both waiting and active regeneration; new damage starts a fresh delay', () => {
  for (const elapsed of [2000, 4500]) {
    const p = new HealthPickup(),
      l = wounded(40);
    l.advance(elapsed);
    p.tryCollect(l, body);
    assert.equal(l.health, 100);
    assert.equal(l.regenerating, false);
    assert.equal(l.regenDelayRemainingMs, 0);
    l.damage(25);
    assert.equal(l.regenDelayRemainingMs, 4000);
    l.advance(3999);
    assert.equal(l.health, 75);
    l.advance(1001);
    assert.equal(l.health, 83);
  }
});
test('the shared pickup sits at the arena midpoint on the existing accessible central ground', () => {
  const middle = HEALTH_PICKUP.x + HEALTH_PICKUP.width / 2;
  assert.equal(middle - SPAWNS[0].x, SPAWNS[1].x - middle);
  assert.ok(
    PLATFORMS.some(
      (p) =>
        p.kind === 'island' &&
        HEALTH_PICKUP.x >= p.x &&
        HEALTH_PICKUP.x + HEALTH_PICKUP.width <= p.x + p.width &&
        HEALTH_PICKUP.y + HEALTH_PICKUP.height === p.y,
    ),
  );
  assert.equal(RULES.pickupRespawnMs, 25000);
});
