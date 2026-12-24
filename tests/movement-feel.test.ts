import { test } from 'node:test';
import assert from 'node:assert/strict';
import { horizontalVelocity } from '../src/game/movementFeel.ts';
import { MOVEMENT } from '../src/game/config.ts';
import { sampleMoveStick } from '../src/floatingJoysticks.ts';
import { moveBody, type Motion } from '../src/online/movement.ts';
import { JumpController } from '../src/game/jump.ts';
const floor = { x: 0, y: 1000, width: 4000, height: 32 };
function body(): Motion {
  return {
    x: 640,
    y: 940,
    width: 28,
    height: 60,
    vx: 0,
    vy: 0,
    grounded: true,
    jumps: new JumpController(),
  };
}
test('ground response reaches original top speed in 50 ms and brakes within 34 ms', () => {
  let v = 0;
  for (let n = 0; n < 3; n++) v = horizontalVelocity(v, 1, 1000 / 60, true);
  assert.equal(v, MOVEMENT.speed);
  for (let n = 0; n < 2; n++) v = horizontalVelocity(v, 0, 1000 / 60, true);
  assert.equal(v, 0);
});
test('air control remains bounded and direction reversal never overshoots', () => {
  let v: number = MOVEMENT.speed;
  for (let n = 0; n < 20; n++) {
    v = horizontalVelocity(v, -1, 1000 / 60, false);
    assert.ok(v >= -MOVEMENT.speed && v <= MOVEMENT.speed);
  }
  assert.equal(v, -MOVEMENT.speed);
  assert.equal(horizontalVelocity(0, 1, 0, true), 0);
});
test('analog deadzone is continuous; sensitivity changes travel but never top speed', () => {
  assert.equal(sampleMoveStick(14, 0, 100).x, 0);
  assert.ok(sampleMoveStick(14.01, 0, 100).x < 0.001);
  assert.ok(sampleMoveStick(40, 0, 100, 1.5).x > sampleMoveStick(40, 0, 100, 0.75).x);
  assert.equal(sampleMoveStick(1000, 0, 100, 1.75).x, 1);
  assert.equal(sampleMoveStick(NaN, 0, 100).active, false);
});
test('server solver and predictor retain collision and buffered landing behavior with momentum', () => {
  const b = body(),
    wall = { x: 700, y: 850, width: 40, height: 150 };
  for (let n = 0; n < 30; n++) moveBody(b, 1000 / 30, 1, false, [floor, wall]);
  assert.equal(b.x, 672);
  assert.equal(b.vx, 0);
  assert.equal(b.y, 940);
});
test('coyote boundary and exhausted-air buffering do not grant a third jump', () => {
  const j = new JumpController();
  j.advance(0, true, false);
  assert.ok(j.advance(99, false, true));
  assert.ok(j.advance(1, false, true));
  assert.equal(j.advance(1, false, true), false);
  assert.ok(j.advance(100, true, false));
  assert.equal(j.remaining, 1);
});
