import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlayerLife, DamageTrial, TRIAL, touchesTrial } from '../src/game/life.ts';
import { RULES } from '../src/game/config.ts';
const contact = { x: TRIAL.x + 26, y: TRIAL.y - 36, width: 28, height: 60 };
const vulnerable = () => {
  const l = new PlayerLife();
  l.advance(RULES.protectionMs);
  return l;
};
test('a fresh life has 100 HP and exactly 1500ms of incoming-damage protection', () => {
  const l = new PlayerLife();
  assert.equal(l.health, 100);
  assert.equal(l.damage(25), 'ignored');
  l.advance(1499);
  assert.equal(l.protectionRemainingMs, 1);
  assert.equal(l.damage(25), 'ignored');
  l.advance(1);
  assert.equal(l.protected, false);
  assert.equal(l.damage(25), 'hurt');
  assert.equal(l.health, 75);
});
test('damage updates health, records hit time, and never exceeds the HP bounds', () => {
  const l = vulnerable();
  l.damage(25);
  assert.equal(l.health, 75);
  assert.equal(l.lastDamageAt, 1500);
  assert.equal(l.damage(1000), 'dead');
  assert.equal(l.health, 0);
  assert.equal(l.deaths, 1);
});
test('dead players reject more damage without duplicate deaths or a restarted respawn', () => {
  const l = vulnerable();
  l.damage(100);
  const deadline = l.respawnAt;
  l.advance(400);
  assert.equal(l.damage(50), 'ignored');
  assert.equal(l.deaths, 1);
  assert.equal(l.respawnAt, deadline);
});
test('respawn restores 100 HP only at the 3000ms boundary and happens once', () => {
  const l = vulnerable();
  l.damage(100);
  assert.equal(l.advance(2999), false);
  assert.equal(l.health, 0);
  assert.equal(l.respawnRemainingMs, 1);
  assert.equal(l.advance(1), true);
  assert.equal(l.health, 100);
  assert.equal(l.dead, false);
  assert.equal(l.protectionRemainingMs, 1500);
  assert.equal(l.advance(0), false);
  assert.equal(l.deaths, 1);
});
test('respawn protection blocks repeated hits until exactly its final millisecond', () => {
  const l = vulnerable();
  l.damage(100);
  l.advance(3000);
  for (let i = 0; i < 15; i++) {
    assert.equal(l.damage(25), 'ignored');
    l.advance(99);
  }
  assert.equal(l.health, 100);
  l.advance(14);
  assert.equal(l.damage(25), 'ignored');
  l.advance(1);
  assert.equal(l.damage(25), 'hurt');
  assert.equal(l.health, 75);
});
test('a large step preserves the actual respawn deadline rather than extending protection', () => {
  const l = vulnerable();
  l.damage(100);
  assert.equal(l.advance(3200), true);
  assert.equal(l.protectionRemainingMs, 1300);
});
test('paused active time cannot advance death, respawn, or protection', () => {
  const l = vulnerable();
  l.damage(100);
  l.advance(700);
  for (let i = 0; i < 100; i++) l.advance(0);
  assert.equal(l.respawnRemainingMs, 2300);
  l.advance(2300);
  l.advance(0);
  assert.equal(l.protectionRemainingMs, 1500);
});
test('session reset removes old death state and gives fresh health/protection', () => {
  const l = vulnerable();
  l.damage(100);
  l.advance(1000);
  l.reset();
  assert.equal(l.health, 100);
  assert.equal(l.deaths, 0);
  assert.equal(l.respawnAt, 0);
  assert.equal(l.timeMs, 0);
  l.advance(3000);
  assert.equal(l.health, 100);
  assert.equal(l.deaths, 0);
  assert.equal(l.dead, false);
});
test('invalid or healing-like damage values cannot change life state', () => {
  const l = vulnerable();
  for (const n of [0, -25, NaN, Infinity]) assert.equal(l.damage(n), 'ignored');
  assert.equal(l.health, 100);
  assert.equal(l.lastDamageAt, -Infinity);
});
test('the trial is safe until enabled, and only contact can deal damage', () => {
  const l = vulnerable(),
    t = new DamageTrial();
  assert.equal(t.tick(l, contact), 'ignored');
  t.setEnabled(true);
  assert.equal(t.tick(l, { ...contact, x: 300 }), 'ignored');
  assert.equal(t.tick(l, contact), 'hurt');
  assert.equal(l.health, 75);
});
test('trial pulses are 25 HP at 750ms intervals, without per-frame duplicate hits', () => {
  const l = vulnerable(),
    t = new DamageTrial();
  t.setEnabled(true);
  t.tick(l, contact);
  for (let i = 0; i < 10; i++) assert.equal(t.tick(l, contact), 'ignored');
  l.advance(749);
  assert.equal(t.tick(l, contact), 'ignored');
  l.advance(1);
  assert.equal(t.tick(l, contact), 'hurt');
  assert.equal(l.health, 50);
});
test('remaining in the trial kills once; dead and protected bodies are ineligible', () => {
  const l = vulnerable(),
    t = new DamageTrial();
  t.setEnabled(true);
  for (let i = 0; i < 4; i++) {
    t.tick(l, contact);
    if (i < 3) l.advance(750);
  }
  assert.equal(l.health, 0);
  assert.equal(l.deaths, 1);
  assert.equal(t.tick(l, contact), 'ignored');
  l.advance(3000);
  assert.equal(t.tick(l, contact), 'ignored');
  assert.equal(l.health, 100);
  l.advance(1500);
  assert.equal(t.tick(l, contact), 'hurt');
});
test('fast movement crossing the trial is detected even if the endpoint lies outside it', () => {
  assert.equal(
    touchesTrial({ ...contact, x: TRIAL.x + 176 }, { ...contact, x: TRIAL.x - 94 }),
    true,
  );
  assert.equal(
    touchesTrial(
      { ...contact, x: TRIAL.x + 176, y: TRIAL.y - 136 },
      { ...contact, x: TRIAL.x - 94, y: TRIAL.y - 136 },
    ),
    false,
  );
});
test('protection does not consume a pulse and disabling/resetting the trial clears pending hits', () => {
  const l = new PlayerLife(),
    t = new DamageTrial();
  t.setEnabled(true);
  assert.equal(t.tick(l, contact), 'ignored');
  assert.equal(t.nextHitAt, 0);
  l.advance(1500);
  t.tick(l, contact);
  t.setEnabled(false);
  l.advance(750);
  assert.equal(t.tick(l, contact), 'ignored');
  t.reset();
  assert.equal(t.enabled, false);
  assert.equal(t.nextHitAt, 0);
  assert.equal(TRIAL.damage, 25);
});
