import legacyLayout from '../archive/complete-concealment-v0.15.1/src/game/arena-layout.json' with { type: 'json' };
const PLATFORMS = legacyLayout.platforms;
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freeRangePreview, blinkPreview, exactBlink, chainTargets } from '../src/game/targeting.ts';

import { coverPartsFor } from '../src/game/tactics.ts';
import { Signatures } from '../src/game/signatures.ts';
import { CharacterCombat } from '../src/game/uniqueCombat.ts';
import { PROFILES } from '../src/game/combatProfiles.ts';
import type { MageId } from '../src/game/characters.ts';
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
for (const map of ['skywood', 'marsh', 'citadel'] as const)
  for (const mage of ['fire', 'wizard'] as const) {
    test(`${map}/${mage}: every point in the range disk is accepted regardless of platform, wall, foliage or missing ground`, () => {
      const s = new Signatures(new CharacterCombat(mage)),
        ctx = {
          body: { x: 626, y: 964, width: 28, height: 60 },
          walls: [...PLATFORMS, ...coverPartsFor(map)],
          canAct: true,
        },
        range = s.profile.abilityRange;
      for (const radius of [0, 1, 100, range - 1, range, range + 1, range * 2])
        for (let i = 0; i < 32; i++) {
          const angle = (i * Math.PI) / 16,
            desired = { x: 640 + Math.cos(angle) * radius, y: 1024 + Math.sin(angle) * radius },
            p = s.preview(desired, ctx);
          assert.ok(p.valid, p.reason);
          const r = Math.min(radius, range);
          close(p.point.x, 640 + Math.cos(angle) * r);
          close(p.point.y, 1024 + Math.sin(angle) * r);
        }
      for (const desired of [
        { x: 760, y: 1036 },
        { x: 980, y: 1050 },
        { x: 760, y: 850 },
        { x: 680, y: 1110 },
        { x: 416, y: 986 },
      ])
        assert.deepEqual(s.preview(desired, ctx).point, desired);
    });
    test(`${map}/${mage}: native release and activation keep the exact selected air/solid coordinate while the caster moves`, () => {
      const c = new CharacterCombat(mage),
        s = new Signatures(c),
        ctx = {
          body: { x: 626, y: 964, width: 28, height: 60 },
          walls: [...PLATFORMS, ...coverPartsFor(map)],
          canAct: true,
        };
      const p = s.preview({ x: 416, y: 986 }, ctx);
      assert.ok(s.request(p.point, ctx, p));
      c.advance(500, { x: 640, y: 990 }, ctx.walls);
      s.advance({ ...ctx, body: { ...ctx.body, x: 2000 } });
      const placed = mage === 'fire' ? s.meteors[0] : s.fields[0];
      assert.deepEqual(placed.point, p.point);
      if (mage === 'fire') {
        c.advance(1150, { x: 640, y: 990 }, ctx.walls);
        s.advance(ctx);
        assert.deepEqual(s.lastImpact, p.point);
      }
      assert.equal(s.casts, 1);
      assert.ok(s.remaining > 0);
      assert.equal(s.request(p.point, ctx, p), false);
    });
  }
test('free target has no world clamp or implicit ground dependency, including exact self-casts', () => {
  assert.deepEqual(freeRangePreview({ x: 142, y: 1024 }, { x: -100, y: 1024 }, 600).point, {
    x: -100,
    y: 1024,
  });
  assert.deepEqual(freeRangePreview({ x: 640, y: 1024 }, { x: 640, y: 1024 }, 600).point, {
    x: 640,
    y: 1024,
  });
  const p = freeRangePreview({ x: 640, y: 1024 }, { x: 640, y: 274 }, 600);
  assert.ok(p.valid);
  assert.deepEqual(p.point, { x: 640, y: 424 });
});
test('non-finite coordinates and invalid ranges are genuinely invalid, without cooldown consumption', () => {
  for (const point of [
    { x: NaN, y: 0 },
    { x: 0, y: Infinity },
  ]) {
    assert.equal(freeRangePreview({ x: 0, y: 0 }, point, 600).valid, false);
    for (const mage of ['fire', 'wizard'] as const) {
      const s = new Signatures(new CharacterCombat(mage));
      assert.equal(
        s.request(point, {
          body: { x: 626, y: 964, width: 28, height: 60 },
          walls: [],
          canAct: true,
        }),
        false,
      );
      assert.equal(s.remaining, 0);
    }
  }
  assert.equal(freeRangePreview({ x: 0, y: 0 }, { x: 1, y: 1 }, -1).valid, false);
});
test('Meteor keeps its warning/fall and damages exposed targets at the chosen coordinate once; physical cover still shields damage', () => {
  const c = new CharacterCombat('fire'),
    s = new Signatures(c),
    ctx = { body: { x: 1746, y: 964, width: 28, height: 60 }, walls: PLATFORMS, canAct: true };
  c.targets[0].x = 2076;
  c.targets.push({ ...c.targets[0], id: 'above', y: 840, floor: 840 });
  const p = s.preview({ x: 2100, y: 895 }, ctx);
  assert.deepEqual(p.point, { x: 2100, y: 895 });
  assert.ok(s.request(p.point, ctx, p));
  c.advance(500, { x: 1760, y: 990 }, PLATFORMS);
  s.advance(ctx);
  assert.equal(s.meteors[0].warningEnd, 1300);
  assert.equal(s.meteors[0].impactAt, 1650);
  assert.equal(s.meteors[0].fallStart.y, 655);
  c.advance(1149, { x: 1760, y: 990 }, PLATFORMS);
  s.advance(ctx);
  assert.equal(c.targets[1].health, 100);
  c.advance(1, { x: 1760, y: 990 }, PLATFORMS);
  s.advance(ctx);
  assert.deepEqual(s.lastImpact, p.point);
  assert.equal(c.targets[0].health, 100);
  assert.equal(c.targets[1].health, 55);
  c.advance(100, { x: 1760, y: 990 }, PLATFORMS);
  s.advance(ctx);
  assert.equal(c.targets[1].health, 55);
});
test('free Prison retains the full footprint, warning, finite ticks and jump escape', () => {
  const c = new CharacterCombat('wizard');
  c.setDrill(true);
  const s = new Signatures(c),
    ctx = { body: { x: 1746, y: 484, width: 28, height: 60 }, walls: PLATFORMS, canAct: true };
  const p = s.preview({ x: 1936, y: 534 }, ctx);
  assert.deepEqual(p.point, { x: 1936, y: 534 });
  assert.ok(s.request(p.point, ctx, p));
  c.advance(500, { x: 1760, y: 510 }, PLATFORMS);
  s.advance(ctx);
  assert.equal(s.fields[0].startsAt, 1500);
  assert.equal(s.fields[0].endsAt, 4000);
  assert.equal(s.profile.fieldWidth, 256);
  assert.equal(s.profile.fieldHeight, 130);
  c.advance(1500, { x: 1760, y: 510 }, PLATFORMS);
  s.advance(ctx);
  assert.equal(c.targets[0].health, 96);
  c.targets[1].y = 300;
  c.advance(500, { x: 1760, y: 510 }, PLATFORMS);
  s.advance(ctx);
  assert.equal(c.targets[1].escaped, 1);
  assert.equal(c.targets[1].slow, 0);
  c.advance(3000, { x: 1760, y: 510 }, PLATFORMS);
  s.advance(ctx);
  assert.equal(s.fields.length, 0);
  assert.ok(c.targets[0].health >= 80);
});
test('Phase resolves nearby obstructed destinations and accepts distant clear landings', () => {
  const body = { x: 626, y: 964, width: 28, height: 60 },
    walls = [...PLATFORMS, { x: 384, y: 960, width: 64, height: 64 }];
  const p = blinkPreview(body, { x: 420, y: 1000 }, walls);
  assert.ok(p.valid, p.reason);
  assert.ok(Math.hypot(p.point.x - 420, p.point.y - 1000) <= 72);
  assert.ok(exactBlink(body, p.point, walls).valid);
  const far = blinkPreview({ x: 286, y: 440, width: 28, height: 60 }, { x: 900, y: 500 }, []);
  assert.ok(far.valid);
  assert.deepEqual(far.point, { x: 900, y: 500 });
  assert.equal(blinkPreview({ ...body, x: 128 }, { x: 50, y: 1024 }, walls).valid, false);
});
test('Phase crosses intervening walls but cannot land inside a fully obstructed destination', () => {
  const body = { x: 286, y: 440, width: 28, height: 60 },
    wall = { x: 400, y: 0, width: 10, height: 1200 };
  assert.ok(blinkPreview(body, { x: 510, y: 500 }, [wall]).valid);
  assert.equal(
    blinkPreview(body, { x: 700, y: 500 }, [{ x: 500, y: 100, width: 500, height: 1000 }]).valid,
    false,
  );
});
test('Chain chooses the nearest eligible clear target instead of the first expanded sprite edge, preserving hops/count', () => {
  const targets = [
    { id: 'large', x: 250, y: 50, width: 150, height: 140, health: 100 },
    { id: 'near', x: 250, y: 100, width: 30, height: 40, health: 100 },
    { id: 'third', x: 400, y: 100, width: 30, height: 40, health: 100 },
  ];
  assert.deepEqual(
    chainTargets({ x: 50, y: 120 }, 0, targets, [], 600, 180, 2).map((t) => t.id),
    ['near', 'large'],
  );
  assert.equal(
    chainTargets(
      { x: 50, y: 120 },
      0,
      targets,
      [{ x: 200, y: 0, width: 5, height: 300 }],
      600,
      180,
      3,
    ).length,
    0,
  );
  assert.equal(chainTargets({ x: 50, y: 120 }, 0, targets, [], 200, 180, 3).length, 0);
});
test('all approved cooldowns and provisional combat profile values remain unmodified', () => {
  assert.deepEqual(
    (['wanderer', 'fire', 'lightning', 'wizard'] as MageId[]).map((id) => PROFILES[id].cooldownMs),
    [14000, 20000, 18000, 20000],
  );
  assert.equal(PROFILES.fire.abilityRange, 600);
  assert.equal(PROFILES.wizard.abilityRange, 520);
});
