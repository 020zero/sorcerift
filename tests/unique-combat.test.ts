import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CharacterCombat } from '../src/game/uniqueCombat.ts';
import { PROFILES, Cooldown } from '../src/game/combatProfiles.ts';
import { blinkPreview, chainTargets } from '../src/game/targeting.ts';
import { Signatures } from '../src/game/signatures.ts';
test('Phase Shift cannot repeat, cancel spends nothing, and death does not refill cooldown', () => {
  const c = new CharacterCombat(),
    s = new Signatures(c),
    ctx = { body: { x: 286, y: 440, width: 28, height: 60 }, walls: [], canAct: true };
  assert.equal(s.request({ x: NaN, y: 500 }, ctx), false);
  assert.equal(s.remaining, 0);
  assert.ok(s.request({ x: 500, y: 500 }, ctx));
  assert.equal(s.request({ x: 500, y: 500 }, ctx), false);
  c.advance(250, { x: 300, y: 465 }, []);
  s.advance(ctx);
  assert.deepEqual(s.teleport, { x: 500, y: 500 });
  s.cancel();
  c.resetLife();
  assert.equal(s.remaining, 13750);
  assert.equal(s.request({ x: 500, y: 500 }, { ...ctx, canAct: false }), false);
  c.advance(13750, { x: 300, y: 465 }, []);
  assert.equal(s.remaining, 0);
});
test('approved cooldowns are separate from clearly provisional per-character basics', () => {
  assert.deepEqual(
    Object.values(PROFILES).map((p) => p.cooldownMs),
    [14000, 20000, 18000, 20000],
  );
  assert.equal(new Set(Object.values(PROFILES).map((p) => p.intervalMs)).size, 4);
  const c = new Cooldown();
  assert.ok(c.start(0, 14000));
  assert.equal(c.start(1, 14000), false);
  assert.equal(c.remaining(13999), 1);
  assert.ok(c.start(14000, 14000));
});
for (const id of ['wanderer', 'fire', 'lightning', 'wizard'] as const)
  test(`${id} basic uses own damage and exact interval gate`, () => {
    const c = new CharacterCombat(id),
      t = c.targets[0];
    c.request(0);
    c.advance(500, { x: t.x - 20, y: t.y + 25 }, []);
    assert.equal(t.health, 100 - PROFILES[id].damage);
    assert.equal(c.request(0), id === 'lightning');
    if (id !== 'lightning') {
      c.advance(PROFILES[id].intervalMs - 501, { x: 100, y: 100 }, []);
      assert.equal(c.request(0), false);
      c.advance(1, { x: 100, y: 100 }, []);
      assert.equal(c.request(0), true);
    }
  });
test('fire splash is distinct damage, blocked by cover, and never stacks onto its primary', () => {
  const c = new CharacterCombat('fire');
  c.setDrill(true);
  c.targets[1].x = c.targets[0].x + 35;
  c.request(0);
  c.advance(500, { x: c.targets[0].x - 20, y: c.targets[0].y + 25 }, []);
  assert.equal(c.targets[0].health, 74);
  assert.equal(c.targets[1].health, 86);
});
test('piercing hits two unique target IDs once each and stops at solids', () => {
  const c = new CharacterCombat('wizard');
  c.setDrill(true);
  c.request(0);
  c.advance(500, { x: c.targets[0].x - 20, y: c.targets[0].y + 25 }, []);
  c.advance(500, { x: c.targets[0].x - 20, y: c.targets[0].y + 25 }, []);
  assert.deepEqual(
    c.targets.map((t) => t.health),
    [78, 78, 100],
  );
  assert.equal(c.projectiles.length, 0);
  const d = new CharacterCombat('wizard');
  d.request(0);
  d.advance(500, { x: 1900, y: 990 }, [{ x: 1950, y: 950, width: 2, height: 80 }]);
  assert.equal(d.targetHealth, 100);
});
test('blink validates the full landing body and world bounds, without requiring a clear travel path', () => {
  const body = { x: 286, y: 440, width: 28, height: 60 };
  assert.ok(blinkPreview(body, { x: 1500, y: 500 }, []).valid);
  assert.ok(
    blinkPreview(body, { x: 500, y: 500 }, [{ x: 400, y: 430, width: 2, height: 90 }]).valid,
  );
  assert.equal(blinkPreview(body, { x: 50, y: 500 }, []).valid, false);
});
test('chain planner enforces clear hops and unique IDs', () => {
  const ts = [
    { id: 'a', x: 100, y: 100, width: 30, height: 40, health: 100 },
    { id: 'b', x: 200, y: 100, width: 30, height: 40, health: 100 },
    { id: 'c', x: 300, y: 100, width: 30, height: 40, health: 100 },
  ];
  assert.deepEqual(
    chainTargets({ x: 50, y: 120 }, 0, ts, [], 600, 180, 3).map((t) => t.id),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    chainTargets(
      { x: 50, y: 120 },
      0,
      ts,
      [{ x: 250, y: 80, width: 5, height: 80 }],
      600,
      180,
      3,
    ).map((t) => t.id),
    ['a', 'b'],
  );
});
test('Mystic Prison has a warning, five capped ticks, clear expiry and no damage outside its bounds', () => {
  const c = new CharacterCombat('wizard');
  c.setDrill(true);
  const s = new Signatures(c),
    ctx = { body: { x: 1746, y: 484, width: 28, height: 60 }, walls: [], canAct: true };
  assert.ok(s.request({ x: 1936, y: 544 }, ctx));
  c.advance(500, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  c.advance(1000, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.equal(c.targetHealth, 100);
  c.advance(2500, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.deepEqual(
    c.targets.map((t) => t.health),
    [80, 80, 100],
  );
  c.advance(1000, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.equal(c.targetHealth, 80);
  assert.equal(s.fields.length, 0);
});
test('jumping drill target escapes Prison, takes fewer ticks, and never loses jump velocity to slow', () => {
  const c = new CharacterCombat('wizard');
  c.setDrill(true);
  c.moving = true;
  const s = new Signatures(c),
    ctx = { body: { x: 1746, y: 484, width: 28, height: 60 }, walls: [], canAct: true };
  s.request({ x: 1936, y: 544 }, ctx);
  let escaped = false;
  for (let i = 0; i < 80; i++) {
    c.advance(50, { x: 1760, y: 510 }, []);
    s.advance(ctx);
    if (c.targets[1].escaped > 0) escaped = true;
  }
  assert.ok(escaped);
  assert.ok(c.targets[1].health > c.targets[0].health);
  assert.ok(c.damageLog.filter((h) => h.id === 'B').length <= 5);
});
test('range limits are enforced before sweeping hits even during a large simulation step', () => {
  const c = new CharacterCombat('wanderer');
  c.targets[0].x = 1500;
  c.targets[0].y = 100;
  c.request(0);
  c.advance(5000, { x: 100, y: 120 }, []);
  assert.equal(c.targetHealth, 100);
  assert.equal(c.projectiles.length, 0);
});
for (const id of ['wanderer', 'fire', 'lightning', 'wizard'] as const)
  test(`${id} basic launches on its first eligible step, once; art does not gate launch`, () => {
    const c = new CharacterCombat(id);
    c.request(0);
    c.advance(1, { x: 300, y: 200 }, []);
    assert.equal(c.shots, 1);
    assert.equal(c.projectiles.length, 1);
    c.advance(100, { x: 300, y: 200 }, []);
    assert.equal(c.shots, 1);
    assert.ok(c.action, 'Native casting animation accompanies the shot');
  });
test('a cover segment occludes Fire secondary splash without double-damaging the primary', () => {
  const c = new CharacterCombat('fire');
  c.setDrill(true);
  const a = c.targets[0];
  c.targets[1].x = a.x + 35;
  c.request(0);
  c.advance(500, { x: a.x - 20, y: a.y + 25 }, [
    { x: a.x + 25, y: a.y, width: 2, height: a.height },
  ]);
  assert.equal(a.health, 74);
  assert.equal(c.targets[1].health, 100);
});
test('chain hops re-check moving target range instead of blindly following the preview list', () => {
  const c = new CharacterCombat('lightning');
  c.setDrill(true);
  const s = new Signatures(c),
    ctx = { body: { x: 1746, y: 484, width: 28, height: 60 }, walls: [], canAct: true };
  s.request({ x: 1840, y: 510 }, ctx);
  c.advance(250, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  c.targets[1].x = 3000;
  c.advance(120, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.deepEqual(
    c.targets.map((t) => t.health),
    [68, 100, 100],
  );
});
test('a target leaving the Meteor footprint during its warning avoids the impact', () => {
  const c = new CharacterCombat('fire');
  c.setDrill(true);
  const s = new Signatures(c),
    ctx = { body: { x: 1746, y: 484, width: 28, height: 60 }, walls: [], canAct: true };
  s.request({ x: 1936, y: 544 }, ctx);
  c.advance(500, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  c.targets[0].x = 2400;
  c.advance(1200, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.equal(c.targets[0].health, 100);
  assert.equal(c.targets[1].health, 55);
});
test('field slow reduces patrol motion by the configured amount and clears after expiry', () => {
  const c = new CharacterCombat('wizard');
  c.setDrill(true);
  c.moving = true;
  const s = new Signatures(c),
    ctx = { body: { x: 1746, y: 484, width: 28, height: 60 }, walls: [], canAct: true };
  s.request({ x: 1936, y: 544 }, ctx);
  c.advance(500, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  c.advance(1000, { x: 1760, y: 510 }, []);
  c.targets[2].x = 2020;
  s.advance(ctx);
  assert.equal(c.targets[2].slow, 0.25);
  const x = c.targets[2].x;
  c.advance(100, { x: 1760, y: 510 }, []);
  assert.ok(Math.abs(Math.abs(c.targets[2].x - x) - 65 * 0.75 * 0.1) < 0.001);
  s.advance(ctx);
  c.advance(4000, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.equal(c.targets[2].slow, 0);
});
test('dead/inactive ability contexts reject every signature without cooldown consumption', () => {
  for (const id of ['wanderer', 'fire', 'lightning', 'wizard'] as const) {
    const c = new CharacterCombat(id),
      s = new Signatures(c);
    assert.equal(
      s.request(
        { x: 500, y: 500 },
        { body: { x: 286, y: 440, width: 28, height: 60 }, walls: [], canAct: false },
      ),
      false,
    );
    assert.equal(s.remaining, 0);
    assert.equal(s.casts, 0);
    assert.equal(
      s.request(
        { x: NaN, y: 500 },
        { body: { x: 286, y: 440, width: 28, height: 60 }, walls: [], canAct: true },
      ),
      false,
    );
  }
});
test('invalid combat steps and non-finite aim cannot corrupt combat clocks', () => {
  const c = new CharacterCombat();
  assert.equal(c.request(NaN), false);
  assert.equal(c.request(Infinity), false);
  assert.throws(() => c.advance(NaN, { x: 0, y: 0 }, []));
  assert.throws(() => c.advance(-1, { x: 0, y: 0 }, []));
  assert.equal(c.timeMs, 0);
});

test('Meteor waits, falls, applies one radial hit per visible target and excludes the distant target', () => {
  const c = new CharacterCombat('fire');
  c.setDrill(true);
  const s = new Signatures(c),
    ctx = { body: { x: 1746, y: 484, width: 28, height: 60 }, walls: [], canAct: true };
  assert.ok(
    s.request(
      { x: 1936, y: 544 },
      { ...ctx, walls: [{ x: 1712, y: 544, width: 416, height: 32 }] },
    ),
  );
  c.advance(500, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.equal(c.targetHealth, 100);
  c.advance(800, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.equal(c.targetHealth, 100);
  c.advance(350, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.deepEqual(
    c.targets.map((t) => t.health),
    [55, 55, 100],
  );
  c.advance(100, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.equal(c.targetHealth, 55);
  assert.ok(s.remaining > 18000);
});

test('Storm Chain hits three distinct targets with falloff once, revalidating each hop', () => {
  const c = new CharacterCombat('lightning');
  c.setDrill(true);
  const s = new Signatures(c),
    ctx = { body: { x: 1746, y: 484, width: 28, height: 60 }, walls: [], canAct: true };
  assert.ok(s.request({ x: 1840, y: 510 }, ctx));
  c.advance(250, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  c.advance(120, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  c.advance(120, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.deepEqual(
    c.targets.map((t) => t.health),
    [68, 78, 86],
  );
  c.advance(200, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.equal(c.hits, 3);
  assert.equal(s.remaining, 17310);
});

test('a floor-embedded Mystic Prison affects the exposed area while a wall still blocks targets', () => {
  const c = new CharacterCombat('wizard');
  c.setDrill(true);
  const s = new Signatures(c);
  const floor = { x: 1400, y: 544, width: 900, height: 80 };
  const wall = { x: 1948, y: 423, width: 12, height: 121 };
  const ctx = {
    body: { x: 1746, y: 484, width: 28, height: 60 },
    walls: [floor, wall],
    canAct: true,
  };
  assert.ok(s.request({ x: 1936, y: 552 }, ctx));
  c.advance(500, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  c.advance(1000, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.deepEqual(
    c.targets.map((t) => t.slow),
    [0.25, 0, 0],
  );
  assert.deepEqual(
    c.targets.map((t) => t.health),
    [100, 100, 100],
  );
  c.advance(500, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.deepEqual(
    c.targets.map((t) => t.health),
    [96, 100, 100],
  );
  assert.equal(s.fields[0].hit?.damage, 4);
  assert.equal(s.fields[0].hit?.targets, 1);
  c.advance(2000, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.deepEqual(
    c.targets.map((t) => t.health),
    [80, 100, 100],
  );
  assert.deepEqual(
    c.targets.map((t) => t.slow),
    [0, 0, 0],
  );
});

test('a fully buried Mystic Prison cannot hit a target above its footprint', () => {
  const c = new CharacterCombat('wizard');
  c.setDrill(true);
  const s = new Signatures(c);
  const ctx = {
    body: { x: 1746, y: 484, width: 28, height: 60 },
    walls: [{ x: 1400, y: 544, width: 900, height: 210 }],
    canAct: true,
  };
  assert.ok(s.request({ x: 1936, y: 700 }, ctx));
  c.advance(500, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  c.advance(2500, { x: 1760, y: 510 }, []);
  s.advance(ctx);
  assert.equal(c.targetHealth, 100);
  assert.equal(s.fields[0].hit, undefined);
});
