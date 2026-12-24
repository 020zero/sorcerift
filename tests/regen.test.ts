import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlayerLife, DamageTrial, TRIAL } from '../src/game/life.ts';
import { RULES } from '../src/game/config.ts';
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} should equal ${b}`);
const wounded = (damage = 40) => {
  const l = new PlayerLife();
  l.advance(RULES.protectionMs);
  l.damage(damage);
  return l;
};
test('health remains unchanged through 3999ms and the exact four-second delay boundary', () => {
  const l = wounded();
  assert.equal(l.regenDelayRemainingMs, 4000);
  assert.equal(l.regenerating, false);
  l.advance(3999);
  assert.equal(l.health, 60);
  assert.equal(l.regenDelayRemainingMs, 1);
  l.advance(1);
  assert.equal(l.health, 60);
  assert.equal(l.regenerating, true);
  l.advance(1);
  near(l.health, 60.008);
});
test('once eligible, regeneration restores eight HP for each active second', () => {
  const l = wounded();
  l.advance(4000);
  l.advance(1000);
  near(l.health, 68);
  l.advance(2000);
  near(l.health, 84);
});
test('a step crossing the delay heals only the time after that boundary', () => {
  const l = wounded();
  l.advance(3900);
  l.advance(350);
  near(l.health, 62);
  const second = wounded();
  second.advance(4500);
  near(second.health, 64);
});
test('different frame sizes produce the same healing total', () => {
  for (const dt of [10, 25, 50, 100]) {
    const l = wounded();
    for (let time = 0; time < 6000; time += dt) l.advance(dt);
    near(l.health, 76);
  }
});
test('regeneration clamps to 100, stops its feedback, and never overheals', () => {
  const l = wounded(1);
  l.advance(5000);
  assert.equal(l.health, 100);
  assert.equal(l.regenerating, false);
  assert.equal(l.regenDelayRemainingMs, 0);
  l.advance(60000);
  assert.equal(l.health, 100);
});
test('a new hit during the delay starts a fresh four-second wait', () => {
  const l = wounded();
  l.advance(3500);
  l.damage(10);
  assert.equal(l.health, 50);
  assert.equal(l.regenDelayRemainingMs, 4000);
  l.advance(3999);
  assert.equal(l.health, 50);
  l.advance(1001);
  near(l.health, 58);
});
test('a new hit interrupts active regeneration and resets its delay', () => {
  const l = wounded();
  l.advance(5000);
  near(l.health, 68);
  assert.equal(l.regenerating, true);
  l.damage(20);
  near(l.health, 48);
  assert.equal(l.regenerating, false);
  assert.equal(l.regenDelayRemainingMs, 4000);
  l.advance(4000);
  near(l.health, 48);
  l.advance(1000);
  near(l.health, 56);
});
test('rejected damage cannot reset healing eligibility or change hit time', () => {
  const l = wounded();
  l.advance(4500);
  const hitAt = l.lastDamageAt;
  for (const n of [0, -1, NaN, Infinity]) assert.equal(l.damage(n), 'ignored');
  assert.equal(l.lastDamageAt, hitAt);
  assert.equal(l.regenerating, true);
  l.advance(500);
  near(l.health, 68);
});
test('pause freezes both the waiting phase and active healing', () => {
  const l = wounded();
  l.advance(3000);
  l.advance(0);
  assert.equal(l.regenDelayRemainingMs, 1000);
  assert.equal(l.health, 60);
  l.advance(1500);
  const hp = l.health;
  for (let i = 0; i < 100; i++) l.advance(0);
  assert.equal(l.health, hp);
  assert.equal(l.regenerating, true);
});
test('death stops regeneration and respawn restores full health without old healing feedback', () => {
  const l = wounded();
  l.advance(4500);
  l.damage(100);
  assert.equal(l.health, 0);
  assert.equal(l.regenerating, false);
  assert.equal(l.regenDelayRemainingMs, 0);
  l.advance(2999);
  assert.equal(l.health, 0);
  assert.equal(l.advance(1), true);
  assert.equal(l.health, 100);
  assert.equal(l.regenerating, false);
  assert.equal(l.regenDelayRemainingMs, 0);
  assert.equal(l.protectionRemainingMs, 1500);
});
test('new sessions discard old healing progress and future damage waits the full delay', () => {
  const l = wounded();
  l.advance(6000);
  l.reset();
  assert.equal(l.health, 100);
  assert.equal(l.lastDamageAt, -Infinity);
  assert.equal(l.regenerating, false);
  l.advance(1500);
  l.damage(25);
  l.advance(3999);
  assert.equal(l.health, 75);
  assert.equal(l.regenDelayRemainingMs, 1);
});
test('continuous hazard damage keeps resetting the delay and still causes death', () => {
  const l = new PlayerLife(),
    t = new DamageTrial();
  l.advance(1500);
  t.setEnabled(true);
  for (let hit = 0; hit < 4; hit++) {
    t.tick(l, { x: TRIAL.x + 26, y: TRIAL.y - 36, width: 28, height: 60 });
    if (hit < 3) {
      l.advance(750);
      assert.equal(l.regenerating, false);
    }
  }
  assert.equal(l.dead, true);
  assert.equal(l.health, 0);
});
