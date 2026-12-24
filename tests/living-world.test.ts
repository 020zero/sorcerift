import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LivingState, livingLayout, isGroundImpact } from '../src/game/livingState.ts';
import { CharacterCombat, type Bolt } from '../src/game/uniqueCombat.ts';
import { MatchSimulation, Fighter } from '../src/online/simulation.ts';
import { platformsFor } from '../src/game/config.ts';
import { MAGE_IDS } from '../src/game/characters.ts';
const maps = ['skywood', 'marsh', 'citadel'] as const;
const target = (x: number, y: number) => ({
  x,
  y,
  width: 32,
  height: 42,
  id: 'A',
  health: 100,
  resetAt: 0,
  vy: 0,
  slow: 0,
  floor: y,
  direction: 1,
  escaped: 0,
});
test('prop layouts fit original platforms and never add player-physics parts', () => {
  for (const map of maps) {
    const a = livingLayout(map);
    assert.ok(a.length >= 6 && a.length <= 10);
    for (const p of a) {
      assert.ok(
        platformsFor(map).some(
          (f) =>
            Math.abs(f.y - p.y - p.height) < 0.01 && p.x > f.x && p.x + p.width < f.x + f.width,
        ),
      );
      assert.equal('parts' in p, false);
    }
  }
});
for (const kind of ['crate', 'barrel', 'urn'] as const)
  test(
    kind +
      ' consumes every Mage projectile at its swept impact and protects a distant target behind',
    () => {
      for (const mage of MAGE_IDS) {
        const e = new LivingState(),
          p = e.layout.find((p) => p.kind === kind)!,
          c = new CharacterCombat(mage);
        c.targets = [target(p.x + 120, p.y)];
        c.request(0);
        c.advance(1000, { x: p.x - 45, y: p.y + 10 }, [], true, undefined, e, 'A');
        assert.equal(c.projectiles.length, 0, mage);
        assert.equal(e.states.find((s) => s.id === p.id)!.hits, 1);
        assert.equal(c.targetHealth, 100);
        assert.equal(c.impacts.length, 1);
        assert.ok(Math.abs(c.impacts[0].x - (p.x - c.profile.radius)) < 0.01);
      }
    },
  );
test('distinct bolt keys apply exactly 3/3/2 object hits and destroyed props reject further hits', () => {
  for (const kind of ['crate', 'barrel', 'urn'] as const) {
    const e = new LivingState(),
      p = e.layout.find((p) => p.kind === kind)!,
      s = e.states.find((s) => s.id === p.id)!;
    for (let n = 1; n <= p.limit; n++) {
      for (let repeat = 0; repeat < 10; repeat++) e.projectileHit('A', 'wizard', n, p.id, n * 100);
      assert.equal(s.hits, n);
    }
    assert.equal(
      e.barriers.some((b) => b.propId === p.id),
      false,
    );
    e.projectileHit('B', 'fire', 40, p.id, 900);
    assert.equal(s.hits, p.limit);
    assert.equal(s.v, p.limit);
  }
});
test('earliest world collision wins and a nearer non-piercing target still shields a prop', () => {
  const e = new LivingState(),
    p = e.layout[0],
    c = new CharacterCombat();
  c.request(0);
  c.advance(
    1000,
    { x: p.x - 100, y: p.y + 10 },
    [{ x: p.x - 25, y: p.y - 5, width: 4, height: 60 }],
    true,
    undefined,
    e,
  );
  assert.equal(e.states[0].hits, 0);
  assert.ok(c.impacts[0].x < p.x - 20);
  const d = new CharacterCombat();
  d.targets = [target(p.x - 60, p.y)];
  d.request(0);
  d.advance(1000, { x: p.x - 120, y: p.y + 10 }, [], true, undefined, e);
  assert.equal(d.targetHealth, 74);
  assert.equal(e.states[0].hits, 0);
});
test('destruction removes a prop immediately, including for a second projectile in the same tick', () => {
  const e = new LivingState(),
    p = e.layout[0],
    c = new CharacterCombat();
  e.projectileHit('old', 'wanderer', 1, p.id, 0);
  e.projectileHit('old', 'wanderer', 2, p.id, 0);
  c.targets = [target(p.x + 120, p.y)];
  const bolt = (id: number): Bolt => ({
    id,
    x: p.x - 45,
    y: p.y + 10,
    vx: c.profile.speed,
    vy: 0,
    angle: 0,
    bornAt: 0,
    ageMs: 0,
    distance: 0,
    hitIds: new Set(),
    history: [],
  });
  c.projectiles = [bolt(9), bolt(10)];
  c.advance(500, { x: 0, y: 0 }, [], true, undefined, e, 'A');
  assert.equal(e.states[0].hits, 3);
  assert.equal(c.targetHealth, 74);
  assert.equal(c.hits, 1);
  assert.equal(c.projectiles.length, 0);
});
test('Fireball preserves its existing impact splash without double-counting the primary object', () => {
  const e = new LivingState(),
    p = e.layout[0],
    c = new CharacterCombat('fire');
  c.targets = [target(p.x + 35, p.y)];
  c.request(0);
  c.advance(1000, { x: p.x - 45, y: p.y + 10 }, [], true, undefined, e);
  assert.equal(e.states[0].hits, 1);
  assert.equal(c.projectiles.length, 0);
  assert.equal(c.targetHealth, 100 - c.profile.splashDamage);
});
test('wide-spell glancing contact uses its native radius, never a visual-only disappearance', () => {
  const e = new LivingState(),
    p = e.layout[0],
    c = new CharacterCombat('wizard');
  c.request(0);
  c.advance(1000, { x: p.x - 45, y: p.y - 5 }, [], true, undefined, e);
  assert.equal(e.states[0].hits, 1);
  assert.equal(c.projectiles.length, 0);
  assert.ok(c.impacts.length > 0);
  const e2 = new LivingState(),
    d = new CharacterCombat('wizard');
  d.request(0);
  d.advance(300, { x: p.x - 45, y: p.y - 10 }, [], true, undefined, e2);
  assert.equal(e2.states[0].hits, 0);
});
test('crystals remain reactive and non-blocking; observational traces cannot break wooden props', () => {
  const e = new LivingState('citadel'),
    p = e.layout.find((p) => p.kind === 'crystal')!,
    trace = { id: 1, from: { x: p.x - 20, y: p.y + 10 }, to: { x: p.x + 50, y: p.y + 10 } };
  for (let i = 0; i < 10; i++) e.trace('A', 'lightning', trace, 100);
  const s = e.states.find((s) => s.id === p.id)!;
  assert.equal(s.hits, 0);
  assert.equal(s.v, 1);
  assert.equal(
    e.barriers.some((b) => b.propId === p.id),
    false,
  );
  const w = e.layout.find((p) => p.kind === 'crate')!;
  e.trace(
    'B',
    'fire',
    { id: 2, from: { x: w.x - 20, y: w.y + 10 }, to: { x: w.x + 50, y: w.y + 10 } },
    200,
  );
  assert.equal(e.states.find((s) => s.id === w.id)!.hits, 0);
});
test('authoritative prop state, deduplication and live barriers survive checkpoints and reset for each new match', () => {
  for (const map of maps) {
    const g = new MatchSimulation();
    g.map = map;
    for (const id of ['A', 'B']) {
      const p = new Fighter(id, id, 'wanderer');
      p.ready = p.connected = true;
      p.slot = g.players.size + 1;
      g.players.set(id, p);
    }
    assert.ok(g.start());
    const p = g.environment.layout.find((p) => p.limit > 0)!;
    for (let n = 1; n <= p.limit; n++)
      g.environment.projectileHit('A', 'wanderer', n, p.id, 200 + n);
    assert.deepEqual(
      g.snapshot('ROOM', true, 'A', 4, 'A').environment,
      g.snapshot('ROOM', true, 'A', 4, 'B').environment,
    );
    const restored = MatchSimulation.restore(g.save());
    assert.equal(restored.save(), g.save());
    assert.equal(
      restored.environment.barriers.some((b) => b.propId === p.id),
      false,
    );
    restored.environment.projectileHit('A', 'wanderer', 1, p.id, 900);
    assert.equal(restored.environment.states.find((s) => s.id === p.id)!.hits, p.limit);
    g.phase = 'lobby';
    g.start();
    assert.ok(g.environment.states.every((s) => s.v === 0));
    assert.ok(g.environment.barriers.some((b) => b.propId === p.id));
  }
});

test('environmental area impacts use the existing radius and opaque-world line of sight', () => {
  const e = new LivingState(),
    p = e.layout[0],
    point = { x: p.x - 25, y: p.y + 20 };
  e.react('A', 'fire', point, 'meteor', 100, 100, true, [
    { x: p.x - 10, y: p.y - 10, width: 4, height: 70 },
  ]);
  assert.equal(e.states[0].hits, 0);
  e.react('A', 'fire', point, 'meteor', 200, 100, true, []);
  assert.equal(e.states[0].hits, 1);
  e.react('A', 'fire', point, 'meteor', 210, 100, true, []);
  assert.equal(e.states[0].hits, 1);
});

test('a basic Fireball explosion cannot register a second object hit, while Meteor retains area interaction', () => {
  const e = new LivingState(),
    p = e.layout[0],
    point = { x: p.x + 14, y: p.y + 20 };
  e.projectileHit('A', 'fire', 1, p.id, 100);
  e.react(
    'A',
    'fire',
    point,
    'visual-basic',
    110,
    100,
    isGroundImpact({ kind: 'Fire-bomb', ground: false }),
  );
  assert.equal(e.states[0].hits, 1);
  e.react(
    'A',
    'fire',
    point,
    'meteor',
    200,
    100,
    isGroundImpact({ kind: 'Fire-bomb', ground: true }),
  );
  assert.equal(e.states[0].hits, 2);
  e.react(
    'A',
    'fire',
    point,
    'meteor',
    210,
    100,
    isGroundImpact({ kind: 'Fire-bomb', ground: true }),
  );
  assert.equal(e.states[0].hits, 2);
});
