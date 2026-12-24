import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIM_FIRE, aimSensitivity, sampleAimStick, smoothAim } from '../src/aimFire.ts';
test('the radial centre and its boundary never request firing', () => {
  for (let deg = 0; deg < 360; deg += 5) {
    const a = (deg * Math.PI) / 180;
    for (const r of [0, 0.05, 0.179])
      assert.equal(sampleAimStick(Math.cos(a) * r * 34, Math.sin(a) * r * 34, 34).active, false);
  }
  assert.equal(sampleAimStick(AIM_FIRE.deadZone * 34, 0, 34).active, false);
});
test('all 360 directions preserve their heading and cap thumb travel at the circular rim', () => {
  for (let deg = -360; deg <= 360; deg++) {
    const a = (deg * Math.PI) / 180;
    for (const r of [0.3, 1, 8]) {
      const s = sampleAimStick(Math.cos(a) * r * 34, Math.sin(a) * r * 34, 34);
      assert.ok(s.active);
      assert.ok(Math.hypot(s.x, s.y) <= 1.00000001);
      assert.ok(Math.abs(Math.atan2(Math.sin(s.angle - a), Math.cos(s.angle - a))) < 1e-10);
    }
  }
});
test('sensitivity changes thumb response without changing a chosen direction', () => {
  const low = sampleAimStick(12, -12, 34, 0.5),
    high = sampleAimStick(12, -12, 34, 1.75);
  assert.equal(low.angle, high.angle);
  assert.ok(Math.hypot(high.x, high.y) > Math.hypot(low.x, low.y));
  assert.equal(aimSensitivity(NaN), 1);
  assert.equal(aimSensitivity(0), 0.5);
  assert.equal(aimSensitivity(9), 1.75);
  for (const [x, y, r] of [
    [NaN, 0, 34],
    [1, Infinity, 34],
    [1, 1, 0],
  ])
    assert.equal(sampleAimStick(x, y, r).active, false);
});
test('angular smoothing crosses the signed-angle seam by the shortest arc', () => {
  const a = (179 * Math.PI) / 180,
    b = (-179 * Math.PI) / 180,
    next = smoothAim(a, b, 16);
  assert.ok(Math.abs(Math.atan2(Math.sin(next - a), Math.cos(next - a))) < 0.02);
  assert.equal(smoothAim(null, b, 16), b);
  let current = a;
  for (let i = 0; i < 30; i++) current = smoothAim(current, b, 16);
  assert.ok(Math.abs(Math.atan2(Math.sin(current - b), Math.cos(current - b))) < 1e-5);
});
