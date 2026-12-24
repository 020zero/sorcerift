import { arenaFor, pickupBoxesFor } from '../src/game/config.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MatchSimulation, Fighter } from '../src/online/simulation.ts';
import { NET } from '../src/online/rules.ts';
import { parseMessage } from '../src/online/protocol.ts';
import { PROFILES } from '../src/game/combatProfiles.ts';
import { CHARACTERS, MAGE_IDS } from '../src/game/characters.ts';
import { coverPartsFor, concealmentFor, tacticsFor, MAGE_VISIBILITY } from '../src/game/tactics.ts';
import { MAP_IDS, type MapId } from '../src/game/maps.ts';
import { moveBody } from '../src/online/movement.ts';
function game(mage: (typeof MAGE_IDS)[number] = 'wanderer', map: MapId = 'skywood') {
  const g = new MatchSimulation();
  g.map = map;
  for (const [id, m] of [
    ['A', mage],
    ['B', 'wizard'],
    ['C', 'fire'],
  ] as const) {
    const p = new Fighter(id, id, m);
    p.connected = true;
    p.ready = true;
    p.slot = g.players.size + 1;
    g.players.set(id, p);
  }
  g.start();
  for (const [i, p] of [...g.players.values()].entries()) {
    p.life.protectedUntil = 0;
    Object.assign(p.body, {
      x: 1750 + i * 110,
      y: arenaFor(map).floorY - p.body.height,
      grounded: true,
    });
  }
  return g;
}
// Isolate legacy piercing/solid-cover contracts from the newly blocking props.
function clearBreakables(g: MatchSimulation) {
  for (const p of g.environment.layout)
    for (let n = 1; n <= p.limit; n++)
      g.environment.projectileHit('fixture', 'wanderer', n, p.id, 0);
}
function step(g: MatchSimulation, ms: number) {
  for (let i = 0; i < Math.ceil(ms / (1000 / NET.tickHz)); i++) g.advance();
}
test('authoritative input validates shape, excludes player IDs/health and rejects NaN/infinite/oversized messages', () => {
  for (const value of [
    { type: 'damage', amount: 100 },
    { type: 'input', input: { seq: 1, move: 0, angle: 0, fire: true, jump: 0, health: 100 } },
    { type: 'input', input: { seq: 1, move: 2, angle: 0, fire: true, jump: 0 } },
    { type: 'input', input: { seq: 1, move: 0, angle: Infinity, fire: true, jump: 0 } },
  ])
    assert.equal(parseMessage(JSON.stringify(value)), null);
  assert.equal(parseMessage('broken'), null);
  assert.equal(parseMessage(' '.repeat(2049)), null);
  assert.ok(
    parseMessage(
      JSON.stringify({
        type: 'input',
        input: { seq: 1, move: 0.5, angle: -Math.PI, fire: true, jump: 2 },
      }),
    ),
  );
});
test('30 Hz movement is replayable, double jump is bounded, and every arena uses the original cover/platform collision', () => {
  for (const map of MAP_IDS) {
    const g = game('wanderer', map),
      p = g.players.get('A')!,
      copy = MatchSimulation.restore(g.save()).players.get('A')!;
    for (let n = 0; n < 8; n++) {
      moveBody(p.body, 1000 / 30, 1, n === 0 || n === 4, g.walls);
      moveBody(copy.body, 1000 / 30, 1, n === 0 || n === 4, g.walls);
    }
    assert.equal(p.body.x, copy.body.x);
    assert.equal(p.body.y, copy.body.y);
    assert.equal(p.body.jumps.remaining, 0);
    const c = coverPartsFor(map)[0];
    Object.assign(p.body, {
      x: c.x - p.body.width - 4,
      y: c.y + c.height - p.body.height,
      vx: 0,
      vy: 0,
      grounded: true,
    });
    moveBody(p.body, 1000 / 30, 1, false, g.walls);
    assert.ok(p.body.x + p.body.width <= c.x + 0.01);
  }
});
for (const map of MAP_IDS)
  for (const mage of MAGE_IDS)
    test(`${map}/${mage}: original basic applies exact direct damage once; spam cannot bypass interval`, () => {
      const g = game(mage, map),
        a = g.players.get('A')!,
        b = g.players.get('B')!;
      g.players.delete('C');
      const p = PROFILES[mage];
      g.input('A', { seq: 1, move: 0, angle: 0, fire: true, jump: 0 });
      step(g, 240);
      a.clearInput();
      step(g, 500);
      assert.equal(b.life.health, 100 - p.damage);
      assert.equal(a.combat.shots, 1);
      assert.equal(g.input('A', { seq: 1, move: 0, angle: 0, fire: true, jump: 0 }), false);
      const ready = a.combat.attackRemainingMs === 0 && !a.combat.action;
      assert.equal(a.combat.request(0), ready);
      assert.equal(a.combat.request(0), false);
    });
test('Wizard pierces two independently damaged opponents and serialized hit IDs prevent repeat damage', () => {
  const g = game('wizard'),
    a = g.players.get('A')!;
  clearBreakables(g);
  g.input('A', { seq: 1, move: 0, angle: 0, fire: true, jump: 0 });
  step(g, 220);
  a.clearInput();
  const restored = MatchSimulation.restore(g.save());
  step(restored, 600);
  assert.equal(restored.players.get('B')!.life.health, 78);
  assert.equal(restored.players.get('C')!.life.health, 78);
  assert.equal(restored.players.get('A')!.combat.shots, 1);
});
test('Fire splash damages a second opponent only in radius and respects opaque cover', () => {
  const g = game('fire'),
    a = g.players.get('A')!,
    b = g.players.get('B')!,
    c = g.players.get('C')!;
  c.body.x = b.body.x + 42;
  g.input('A', { seq: 1, move: 0, angle: 0, fire: true, jump: 0 });
  step(g, 240);
  a.clearInput();
  step(g, 500);
  assert.equal(b.life.health, 74);
  assert.equal(c.life.health, 86);
});
for (const mage of MAGE_IDS)
  test(`${mage}: server signature uses shared configuration, exact approved cooldown, and rejects repetition`, () => {
    const g = game(mage),
      a = g.players.get('A')!,
      b = g.players.get('B')!;
    const point =
      mage === 'wanderer'
        ? { x: 2000, y: arenaFor(g.map).floorY }
        : { x: b.body.x + b.body.width / 2, y: arenaFor(g.map).floorY };
    g.input('A', { seq: 1, move: 0, angle: 0, fire: false, jump: 0, ability: point });
    step(g, 34);
    assert.equal(a.signature.casts, 1);
    assert.equal(Math.round(a.signature.cooldown.readyAt), PROFILES[mage].cooldownMs);
    g.input('A', { seq: 2, move: 0, angle: 0, fire: false, jump: 0, ability: point });
    step(g, 34);
    assert.equal(a.signature.casts, 1);
    step(g, 2000);
    if (mage === 'wanderer') assert.equal(Math.round(a.body.x + a.body.width / 2), 2000);
    if (mage === 'fire') assert.equal(b.life.health, 55);
    if (mage === 'lightning') {
      assert.equal(b.life.health, 68);
      assert.equal(g.players.get('C')!.life.health, 78);
    }
    if (mage === 'wizard') {
      assert.ok(b.life.health < 100);
      assert.ok(a.signature.fields.length > 0);
      assert.equal(b.slow, PROFILES.wizard.slow);
    }
  });
test('Prison can be escaped with double jump; slowed walking never locks jump strength', () => {
  const g = game('wizard'),
    a = g.players.get('A')!,
    b = g.players.get('B')!;
  g.input('A', {
    seq: 1,
    move: 0,
    angle: 0,
    fire: false,
    jump: 0,
    ability: { x: b.body.x + b.body.width / 2, y: arenaFor(g.map).floorY },
  });
  step(g, 1600);
  const hp = b.life.health;
  g.input('B', { seq: 1, move: 0, angle: 0, fire: false, jump: 1 });
  step(g, 100);
  g.input('B', { seq: 2, move: 0, angle: 0, fire: false, jump: 2 });
  step(g, 300);
  assert.ok(b.body.y + b.body.height < arenaFor(g.map).floorY - PROFILES.wizard.fieldHeight);
  assert.equal(b.slow, 0);
  assert.ok(b.life.health >= hp - 4);
  assert.ok(a.signature.fields[0]);
});
test('server death attributes a kill, respawns after 3s with a shield and keeps signature cooldown', () => {
  const g = game(),
    a = g.players.get('A')!,
    b = g.players.get('B')!;
  a.signature.cooldown.start(0, 14000);
  g.hurt(a, 100, b);
  assert.equal(a.life.dead, true);
  assert.equal(b.kills, 1);
  step(g, 2900);
  assert.equal(a.life.dead, true);
  step(g, 150);
  assert.equal(a.life.health, 100);
  assert.ok(a.life.protected);
  assert.ok(a.signature.remaining > 10000);
  g.hurt(a, 100, b);
  assert.equal(a.life.health, 100);
});
test('shared regen and health pack remain server-owned, contested pack is collected once', () => {
  const g = game(),
    a = g.players.get('A')!,
    b = g.players.get('B')!;
  g.hurt(a, 50);
  step(g, 3900);
  assert.equal(a.life.health, 50);
  step(g, 200);
  assert.ok(a.life.health > 50);
  for (const p of [a, b]) {
    p.life.health = 20;
    Object.assign(p.body, {
      x: pickupBoxesFor(g.map)[0].x + 6,
      y: arenaFor(g.map).floorY - p.body.height,
      grounded: true,
    });
  }
  g.advance();
  assert.equal(g.pickup.collections, 1);
  assert.deepEqual(
    [a.life.health, b.life.health].sort((a, b) => a - b),
    [20, 100],
  );
});
test('decorative bushes keep opponent positions visible and checkpoint preserves combat state', () => {
  const g = game(),
    p = g.players.get('A')!,
    b = tacticsFor('skywood').bushes.find((b) => b.id === 'bush-1-0')!;
  Object.assign(p.body, {
    x: b.sprites[0].x - p.body.width / 2,
    y: b.sprites[0].y - p.body.height,
  });
  assert.equal(concealmentFor(p.body, [b], MAGE_VISIBILITY.characters.wanderer).concealed, false);
  assert.notEqual(g.snapshot('ABCDEFGH', true, 'A', 4, 'B').players[0].x, null);
  assert.notEqual(g.snapshot('ABCDEFGH', true, 'A', 4, 'A').players[0].x, null);
  p.body.x -= 300;
  assert.notEqual(g.snapshot('ABCDEFGH', true, 'A', 4, 'B').players[0].x, null);
  const restored = MatchSimulation.restore(g.save());
  assert.equal(restored.save(), g.save());
});
test('configurable timer ends match, ties share victory and late inputs cannot restart it', () => {
  const g = game();
  g.durationMs = 100;
  step(g, 120);
  assert.equal(g.phase, 'finished');
  assert.equal(g.snapshot('ABCDEFGH', false, 'A', 4, 'A').winnerIds.length, 3);
  assert.equal(g.input('A', { seq: 1, move: 0, angle: 0, fire: true, jump: 0 }), false);
});
test('short basic press and release between two server ticks still requests exactly one cast', () => {
  const g = game(),
    a = g.players.get('A')!;
  g.input('A', { seq: 1, move: 0, angle: 0, fire: true, jump: 0 });
  g.input('A', { seq: 2, move: 0, angle: 0, fire: false, jump: 0 });
  step(g, 700);
  assert.equal(a.combat.casts, 1);
  assert.equal(a.combat.shots, 1);
});
test('disconnecting does not grant invulnerability during the reconnect grace', () => {
  const g = game(),
    b = g.players.get('B')!;
  b.connected = false;
  b.clearInput();
  g.input('A', { seq: 1, move: 0, angle: 0, fire: true, jump: 0 });
  step(g, 700);
  assert.equal(b.life.health, 74);
});
test('reconnect snapshots preserve the jump input counter so resumed movement and the next jump remain valid', () => {
  const g = game(),
    p = g.players.get('A')!;
  assert.equal(g.input('A', { seq: 1, move: 1, angle: 0, fire: false, jump: 1 }), true);
  g.advance();
  p.clearInput();
  const restored = MatchSimulation.restore(g.save()),
    self = restored.snapshot('ABCDEFGH', true, 'A', 4, 'A').players.find((p) => p.id === 'A')!;
  assert.equal(self.jumpCounter, 1);
  assert.equal(
    restored.input('A', { seq: 2, move: 1, angle: 0, fire: false, jump: 0 }),
    false,
    'a reset counter is rejected by the existing replay protection',
  );
  assert.equal(
    restored.input('A', { seq: 3, move: 1, angle: 0, fire: false, jump: self.jumpCounter! + 1 }),
    true,
  );
  restored.advance();
  assert.equal(restored.players.get('A')!.body.vx, 290);
  assert.equal(restored.players.get('A')!.body.jumps.remaining, 0);
});
test('all 24 physical cover placements stop actual server projectiles across A/B/C', () => {
  for (const map of MAP_IDS)
    for (const cover of tacticsFor(map).covers) {
      const g = game('wanderer', map),
        a = g.players.get('A')!;
      clearBreakables(g);
      g.players.delete('B');
      g.players.delete('C');
      const floor = g.walls.find((p) => 'id' in p && p.id === cover.platformId)!;
      const right = cover.x + cover.width + 70 < floor.x + floor.width - 14,
        feet = right ? cover.x + cover.width + 60 : cover.x - 60;
      Object.assign(a.body, {
        x: feet - a.body.width / 2,
        y: floor.y - a.body.height,
        grounded: true,
      });
      const part = [...cover.parts].sort((a, b) => b.width * b.height - a.width * a.height)[0],
        angle = Math.atan2(
          part.y + part.height / 2 - (floor.y + CHARACTERS.wanderer.castOffset.y),
          part.x + part.width / 2 - feet,
        );
      g.input('A', { seq: 1, move: 0, angle, fire: true, jump: 0 });
      step(g, 900);
      assert.equal(a.combat.lastCoverImpact?.coverId, cover.id, `${map}/${cover.id}`);
      assert.equal(a.combat.projectiles.length, 0);
    }
});
