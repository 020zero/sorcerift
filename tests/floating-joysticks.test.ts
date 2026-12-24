import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FLOATING_JOYSTICKS as C,
  floatingLayout,
  clampStickOrigin,
  restingOrigin,
  inTouchZone,
  sampleMoveStick,
} from '../src/floatingJoysticks.ts';
import { sampleAimStick } from '../src/aimFire.ts';
test('edge origins keep the full base plus padding inside notched safe areas across aspect ratios', () => {
  for (const [width, height] of [
    [568, 320],
    [667, 375],
    [844, 390],
    [932, 430],
    [1024, 768],
    [1366, 768],
    [320, 568],
    [390, 844],
  ]) {
    const l = floatingLayout(
      { x: 0, y: 0, width, height },
      { left: 20, right: 24, top: 8, bottom: 16 },
    );
    for (const x of [0, width / 2, width])
      for (const y of [0, height / 2, height]) {
        const p = clampStickOrigin({ x, y }, l),
          margin = l.radius + C.edgePadding;
        assert.ok(
          p.x >= l.safe.x + margin - 0.001 && p.x <= l.safe.x + l.safe.width - margin + 0.001,
        );
        assert.ok(
          p.y >= l.safe.y + margin - 0.001 && p.y <= l.safe.y + l.safe.height - margin + 0.001,
        );
      }
    for (const kind of ['move', 'aim'] as const)
      assert.ok(inTouchZone(restingOrigin(kind, l), l.zones[kind]));
  }
});
test('touch zones reserve the centre and upper HUD and include edge starts', () => {
  const l = floatingLayout({ x: 0, y: 0, width: 844, height: 390 });
  assert.equal(inTouchZone({ x: 0, y: 389 }, l.zones.move), true);
  assert.equal(inTouchZone({ x: 843, y: 389 }, l.zones.aim), true);
  for (const zone of Object.values(l.zones)) {
    assert.equal(inTouchZone({ x: 422, y: 300 }, zone), false);
    assert.equal(inTouchZone({ x: 50, y: 70 }, zone), false);
  }
  assert.equal(l.zones.move.width / 844, 0.34);
  assert.ok(Math.abs(l.zones.move.height / 390 - 0.4) < 1e-10);
});
test('circular travel remains normalized in every direction without diagonal speed gain', () => {
  for (let angle = 0; angle < 360; angle++)
    for (const magnitude of [0.5, 1, 10]) {
      const a = (angle * Math.PI) / 180,
        s = sampleMoveStick(Math.cos(a) * 38 * magnitude, Math.sin(a) * 38 * magnitude, 38);
      assert.equal(s.active, true);
      assert.ok(Math.hypot(s.x, s.y) <= 1 + 1e-12);
      assert.ok(
        Math.abs(
          Math.atan2(Math.sin(Math.atan2(s.y, s.x) - a), Math.cos(Math.atan2(s.y, s.x) - a)),
        ) < 1e-10,
      );
    }
});
test('movement and firing share a configurable 14 percent neutral threshold', () => {
  for (const r of [0, 0.05, 0.139, 0.14]) {
    assert.equal(sampleMoveStick(r * 40, 0, 40).active, false);
    assert.equal(sampleAimStick(r * 40, 0, 40, 1, C.deadZone).active, false);
  }
  assert.equal(sampleMoveStick(0.141 * 40, 0, 40).active, true);
  assert.equal(sampleAimStick(0.141 * 40, 0, 40, 1, C.deadZone).active, true);
});
test('visual origin clamping does not itself introduce movement or firing', () => {
  const l = floatingLayout({ x: 0, y: 0, width: 844, height: 390 }),
    anchor = { x: 2, y: 388 },
    origin = clampStickOrigin(anchor, l);
  assert.notDeepEqual(anchor, origin);
  assert.equal(sampleMoveStick(anchor.x - anchor.x, anchor.y - anchor.y, l.travel).active, false);
  assert.equal(sampleAimStick(0, 0, l.travel, 1, C.deadZone).active, false);
  const drag = sampleMoveStick(30, -30, l.travel);
  assert.ok(drag.x > 0 && drag.y < 0);
});
test('phone controls are small while activation and origins stay below the middle', () => {
  for (const [width, height] of [
    [568, 320],
    [667, 375],
    [844, 390],
    [932, 430],
  ]) {
    const l = floatingLayout({ x: 0, y: 0, width, height });
    assert.ok(l.radius * 2 >= 80 && l.radius * 2 <= 96);
    assert.ok(l.knobDiameter >= 32 && l.knobDiameter <= 40);
    for (const zone of Object.values(l.zones)) {
      assert.equal(zone.y, height * 0.6);
      assert.ok(zone.width > l.radius * 2 && zone.height > l.radius * 2);
    }
    for (let y = 0; y <= height; y += height / 20) {
      const p = clampStickOrigin({ x: width * 0.2, y }, l);
      assert.ok(p.y >= height * 0.72 && p.y <= height * 0.82);
      assert.ok(p.y - l.radius > height * 0.58);
    }
    for (const y of [0.1, 0.49, 0.5, 0.59])
      for (const zone of Object.values(l.zones))
        assert.equal(inTouchZone({ x: zone.x + 5, y: height * y }, zone), false);
  }
});
test('smaller artwork preserves the previous physical movement and aim/dead-zone calibration', () => {
  for (const [width, height] of [
    [568, 320],
    [844, 390],
    [932, 430],
    [390, 844],
    [1024, 768],
  ])
    for (const bottom of [0, 20]) {
      const inset = { left: 0, right: 0, top: 0, bottom },
        l = floatingLayout({ x: 0, y: 0, width, height }, inset),
        short = Math.min(width, height - bottom);
      const oldRadius = Math.max(
        12,
        Math.min(88, Math.max(48, short * 0.16), (width - 44) / 2, (height - bottom - 44) / 2),
      );
      const oldTravel = Math.max(1, oldRadius - 28);
      assert.equal(l.travel, oldTravel);
      assert.ok(l.visualTravel <= l.travel);
      for (const sensitivity of [0.5, 1, 1.75])
        for (const [dx, dy] of [
          [0, 0],
          [3, 1],
          [8, -2],
          [30, -12],
          [-50, 100],
        ]) {
          assert.deepEqual(
            sampleAimStick(dx, dy, l.travel, sensitivity, C.deadZone),
            sampleAimStick(dx, dy, oldTravel, sensitivity, 0.14),
          );
          assert.deepEqual(sampleMoveStick(dx, dy, l.travel), sampleMoveStick(dx, dy, oldTravel));
        }
    }
});
