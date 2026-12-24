import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phaseBounds, phaseTouchPoint, phasePreview, exactPhase } from '../src/game/phaseShift.ts';
import { PLATFORMS, WORLD } from '../src/game/config.ts';
import { coverPartsFor } from '../src/game/tactics.ts';
import { CharacterCombat } from '../src/game/uniqueCombat.ts';
import { Signatures } from '../src/game/signatures.ts';
import { Fighter, MatchSimulation } from '../src/online/simulation.ts';
import { parseMessage } from '../src/online/protocol.ts';
const body = { x: 626, y: 964, width: 28, height: 60 },
  view = { x: 100, y: 250, width: 1650, height: 1050 };
for (const map of ['skywood', 'marsh', 'citadel'] as const) {
  const walls = [...PLATFORMS, ...coverPartsFor(map)];
  test(`${map}: viewport edge, elevated, lower and gap landings fit the complete body`, () => {
    const bounds = phaseBounds(body, view),
      points = [
        { x: bounds.x, y: 700 },
        { x: bounds.x + bounds.width, y: 700 },
        { x: 1100, y: 1152 },
        { x: 980, y: 1000 },
        ...PLATFORMS.filter((p) => p.x > 200 && p.x + p.width < 1700 && p.y < 1024).map((p) => ({
          x: p.x + p.width / 2,
          y: p.y,
        })),
      ];
    for (const point of points) {
      const p = phasePreview(body, point, walls, view);
      assert.ok(p.valid, JSON.stringify({ point, p }));
      assert.ok(exactPhase(body, p.point, walls, view).valid);
      assert.ok(Math.hypot(p.point.x - point.x, p.point.y - point.y) <= 72.001);
    }
  });
  test(`${map}: blocked cover resolves only nearby; solid interiors and out-of-view positions are rejected`, () => {
    for (const cover of coverPartsFor(map)) {
      const point = { x: cover.x + cover.width / 2, y: cover.y + cover.height / 2 },
        p = phasePreview(body, point, walls);
      if (p.valid) {
        assert.ok(exactPhase(body, p.point, walls).valid);
        assert.ok(Math.hypot(point.x - p.point.x, point.y - p.point.y) <= 72.001);
      }
    }
    assert.equal(phasePreview(body, { x: 2400, y: 700 }, walls, view).valid, false);
    assert.equal(
      phasePreview(body, { x: 1000, y: 700 }, [{ x: 800, y: 400, width: 500, height: 700 }], view)
        .valid,
      false,
    );
  });
  test(`${map}: every valid assisted grid landing is collision-safe and remains inside the viewport`, () => {
    let clear = 0;
    for (let x = 130; x < 1750; x += 51)
      for (let y = 310; y < 1300; y += 49) {
        const p = phasePreview(body, { x, y }, walls, view);
        if (p.valid) {
          clear++;
          assert.ok(exactPhase(body, p.point, walls, view).valid);
          assert.ok(Math.hypot(p.point.x - x, p.point.y - y) <= 72.001);
        }
      }
    assert.ok(clear > 400);
  });
  test(`${map}: server resolves long-range world destinations, synchronizes position, and enforces 14 seconds`, () => {
    const game = new MatchSimulation();
    game.map = map;
    game.phase = 'match';
    const a = new Fighter('a', 'Wanderer', 'wanderer'),
      b = new Fighter('b', 'Peer', 'fire');
    a.connected = b.connected = true;
    game.players.set('a', a);
    game.players.set('b', b);
    Object.assign(a.body, body);
    Object.assign(b.body, { x: 3000, y: 964 });
    const desired = { x: 1600, y: 700 },
      expected = phasePreview(a.body, desired, game.walls);
    assert.ok(expected.valid);
    assert.ok(
      game.input('a', { seq: 1, move: 0, angle: 0, fire: false, jump: 0, ability: desired }),
    );
    for (let i = 0; i < 8; i++) game.advance();
    assert.equal(a.signature.casts, 1);
    assert.equal(a.body.x + a.body.width / 2, expected.point.x);
    assert.ok(Math.abs(a.body.y + a.body.height - expected.point.y) < 5);
    assert.ok(a.signature.remaining > 13700 && a.signature.remaining <= 14000);
    game.input('a', {
      seq: 2,
      move: 0,
      angle: 0,
      fire: false,
      jump: 0,
      ability: { x: 2500, y: 700 },
    });
    game.advance();
    assert.equal(a.signature.casts, 1);
    const snapshot = game.snapshot('QA', true, 'a', 4, 'b').players.find((p) => p.id === 'a')!;
    assert.equal(snapshot.x, a.body.x);
    assert.equal(snapshot.casts, 1);
  });
}
test('touch axes reach every viewport corner with a fixed gesture and follow scrolled/zoomed world bounds', () => {
  const b = phaseBounds(body, view),
    feet = { x: 640, y: 1024 };
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      assert.deepEqual(phaseTouchPoint(feet, { x, y }, b), {
        x: x < 0 ? b.x : b.x + b.width,
        y: y < 0 ? b.y : b.y + b.height,
      });
  const scrolled = phaseBounds(body, { x: 400, y: 350, width: 800, height: 600 });
  assert.deepEqual(phaseTouchPoint(feet, { x: 1, y: -1 }, scrolled), { x: 1186, y: 410 });
  assert.ok(
    exactPhase(body, { x: 1186, y: 410 }, [], { x: 400, y: 350, width: 800, height: 600 }).valid,
  );
});
test('world authority rejects forged coordinates and never consumes cooldown for invalid requests', () => {
  const c = new CharacterCombat(),
    s = new Signatures(c),
    ctx = { body, walls: [], canAct: true };
  for (const point of [
    { x: -1, y: 500 },
    { x: WORLD.width, y: 500 },
    { x: 1000, y: 0 },
    { x: 1000, y: WORLD.height + 1 },
    { x: NaN, y: 500 },
    { x: Infinity, y: 500 },
  ]) {
    assert.equal(s.request(point, ctx), false);
    assert.equal(s.casts, 0);
    assert.equal(s.remaining, 0);
  }
  assert.equal(
    parseMessage(
      JSON.stringify({
        type: 'input',
        input: { seq: 1, move: 0, angle: 0, fire: false, jump: 0, ability: { x: 10001, y: 500 } },
      }),
    ),
    null,
  );
  assert.equal(s.request({ x: 2000, y: 700 }, { ...ctx, canAct: false }), false);
});
test('committed landing stays frozen through movement; a newly blocked final body is not teleported elsewhere', () => {
  const c = new CharacterCombat(),
    s = new Signatures(c),
    ctx = { body, walls: [], canAct: true, viewport: view };
  const p = s.preview({ x: 1500, y: 700 }, ctx);
  assert.ok(s.request(p.point, ctx, p));
  c.advance(250, { x: 640, y: 990 }, []);
  s.advance({
    ...ctx,
    body: { ...body, x: 700 },
    walls: [{ x: 1470, y: 600, width: 60, height: 150 }],
  });
  assert.equal(s.teleport, null);
  assert.equal(s.lastResult, 'PLACEMENT NO LONGER CLEAR');
  assert.equal(s.casts, 1);
});
