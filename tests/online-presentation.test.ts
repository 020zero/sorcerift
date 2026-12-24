import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MovementPrediction,
  SnapshotTimeline,
  presentationFrame,
  projectilePose,
  continuousPlayer,
  copyMotion,
} from '../src/online/presentation.ts';
import { moveBody, type Motion } from '../src/online/movement.ts';
import { JumpController } from '../src/game/jump.ts';
import { MOVEMENT } from '../src/game/config.ts';
import type { RoomSnapshot, CombatView } from '../src/online/protocol.ts';
const floor = { x: 0, y: 1000, width: 4000, height: 32 };
const body = (): Motion => ({
  x: 640,
  y: 936,
  width: 28,
  height: 64,
  vx: 0,
  vy: 0,
  grounded: true,
  jumps: new JumpController(),
});
const snapshot = (now: number) => ({ now }) as RoomSnapshot;
test('prediction advances on every rendered frame without increasing network send rate', () => {
  const p = new MovementPrediction();
  p.reconcile(body(), 0, [floor]);
  for (let frame = 0; frame < 60; frame++) {
    const x = p.position!.x;
    p.advance(1000 / 60, 1 + Math.floor(frame / 2), 1, false, [floor]);
    assert.ok(p.position!.x > x);
  }
  assert.ok(p.body!.x > 640 + MOVEMENT.speed * 0.95);
  assert.equal(p.body!.vx, MOVEMENT.speed);
});
for (const hz of [30, 60, 120])
  test(`prediction preserves horizontal speed and wall blocking at ${hz} Hz`, () => {
    const p = new MovementPrediction();
    p.reconcile(body(), 0, [floor]);
    const wall = { x: 800, y: 850, width: 40, height: 150 };
    for (let frame = 0; frame < hz; frame++)
      p.advance(1000 / hz, frame + 1, 1, false, [floor, wall]);
    assert.equal(p.body!.x, wall.x - p.body!.width);
    assert.equal(p.body!.y, 936);
  });
test('acknowledgements replay only unacknowledged movement and corrections decay without a visual snap', () => {
  const p = new MovementPrediction(),
    authority = body();
  p.reconcile(authority, 0, [floor]);
  for (let n = 1; n <= 4; n++) p.advance(1000 / 60, n, 1, false, [floor]);
  moveBody(authority, 1000 / 30, 1, false, [floor]);
  authority.x -= 3;
  const before = p.position!.x;
  p.reconcile(authority, 2, [floor]);
  assert.equal(p.position!.x, before);
  assert.ok(Math.abs(p.body!.x - (before - 3)) < 0.001);
  for (let n = 5; n < 35; n++) p.advance(1000 / 60, n, 0, false, [floor]);
  assert.ok(Math.abs(p.position!.x - p.body!.x) < 0.01);
});
test('larger jitter corrections have a bounded visual catch-up speed at different frame rates', () => {
  for (const dt of [1000 / 120, 1000 / 60, 1000 / 30]) {
    const p = new MovementPrediction();
    p.reconcile(body(), 0, [floor]);
    p.reconcile({ ...body(), x: 700 }, 0, [floor]);
    const before = p.position!.x;
    p.advance(dt, 1, 1, false, [floor]);
    assert.ok(p.position!.x - before <= (MOVEMENT.speed * dt) / 1000 + (100 * dt) / 1000 + 0.001);
    assert.ok(p.position!.x > before);
  }
});
test('prediction does not mutate snapshots or share jump state with the authoritative body', () => {
  const p = new MovementPrediction(),
    a = body(),
    before = JSON.stringify(a);
  p.reconcile(a, 0, [floor]);
  p.advance(16, 1, 1, true, [floor]);
  assert.equal(JSON.stringify(a), before);
  assert.notEqual(copyMotion(a).jumps, a.jumps);
  assert.equal(p.body!.jumps.remaining, 1);
});
test('teleport, death, respawn and reconnect reset stale replay and visual offsets', () => {
  const p = new MovementPrediction();
  p.reconcile(body(), 0, [floor]);
  p.advance(16, 1, 1, true, [floor]);
  const target = { ...body(), x: 2400 };
  p.reconcile(target, 0, [floor]);
  assert.equal(p.position!.x, p.body!.x);
  p.reconcile({ ...target, x: 800 }, 0, [floor], true);
  assert.equal(p.position!.x, 800);
  assert.equal(p.body!.jumps.remaining, 2);
});
test('frame hitches are bounded and large wall corrections cannot be eased through geometry', () => {
  const p = new MovementPrediction();
  p.reconcile(body(), 0, [floor]);
  p.advance(10000, 1, 1, false, [floor]);
  assert.ok(p.body!.x <= 640 + MOVEMENT.speed * 0.1 + 0.001);
  p.reconcile({ ...body(), x: 2000 }, 1, [floor]);
  assert.equal(p.position!.x, 2000);
});
test('presentation advances continuously between snapshots but freezes safely during packet starvation', () => {
  const history = [
    { state: snapshot(0), at: 0 },
    { state: snapshot(66), at: 66 },
    { state: snapshot(132), at: 132 },
    { state: snapshot(198), at: 198 },
  ];
  const a = presentationFrame(history, 198),
    b = presentationFrame(history, 214);
  assert.equal(a.time, 98);
  assert.equal(b.time, 114);
  assert.ok(b.t > a.t);
  assert.equal(presentationFrame(history, 9000).time, 198);
  assert.equal(presentationFrame([{ state: snapshot(0), at: 500 }], 500).time, 0);
});
test('interpolation never crosses teleports, deaths, hidden coordinates or a respawn', () => {
  const a = { x: 500, y: 900, deaths: 0, health: 100 };
  assert.equal(continuousPlayer(a, { ...a, x: 520 }), true);
  for (const b of [
    { ...a, x: null },
    { ...a, x: 2000 },
    { ...a, deaths: 1 },
    { ...a, health: 0 },
  ])
    assert.equal(continuousPlayer(a, b), false);
});
test('jittered snapshot arrivals cannot rewind the shared render clock', () => {
  const clock = new SnapshotTimeline(),
    history = [{ state: snapshot(0), at: 0 }];
  let previous = 0;
  for (let now = 0; now < 1000; now += 16) {
    const serverTime = Math.floor(now / 67) * 67,
      at = serverTime + [0, 12, 4, 24][Math.floor(now / 67) % 4];
    if (now >= at && history.at(-1)!.state.now < serverTime)
      history.push({ state: snapshot(serverTime), at });
    const frame = clock.sample(history, now);
    assert.ok(frame.time >= previous);
    assert.ok(frame.time <= history.at(-1)!.state.now);
    previous = frame.time;
  }
});
const bolt: CombatView['projectiles'][number] = {
  id: 1,
  x: 500,
  y: 800,
  vx: 1000,
  vy: 0,
  angle: 0,
  bornAt: 0,
  ageMs: 100,
  distance: 100,
  hitIds: [],
  history: [],
};
test('confirmed projectiles move between snapshots and never precede their birth', () => {
  assert.deepEqual(projectilePose(bolt, { ...bolt, x: 566 }, [], 100, 166, 116, [], 3, 900), {
    x: 516,
    y: 800,
  });
  assert.equal(
    projectilePose({ ...bolt, bornAt: 110 }, undefined, [], 100, 166, 105, [], 3, 900),
    null,
  );
});
test('a removed projectile finishes smoothly, stopping at its confirmed impact, solid cover or range', () => {
  assert.deepEqual(projectilePose(bolt, undefined, [], 100, 166, 116, [], 3, 900), {
    x: 516,
    y: 800,
  });
  const hit = { id: 2, x: 540, y: 800, angle: 0, bornAt: 140, ageMs: 0, kind: 'hit' as const };
  assert.equal(projectilePose(bolt, undefined, [hit], 100, 166, 145, [], 3, 900), null);
  assert.equal(
    projectilePose(
      bolt,
      undefined,
      [],
      100,
      166,
      145,
      [{ x: 530, y: 760, width: 32, height: 80 }],
      3,
      900,
    ),
    null,
  );
  assert.equal(
    projectilePose({ ...bolt, distance: 899 }, undefined, [], 100, 166, 145, [], 3, 900),
    null,
  );
});
