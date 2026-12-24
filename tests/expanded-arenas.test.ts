import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  platformsFor,
  spawnsFor,
  pickupBoxesFor,
  arenaFor,
  WORLD,
  MOVEMENT,
  RULES,
} from '../src/game/config.ts';
import { MAP_IDS } from '../src/game/maps.ts';
import { coverPartsFor } from '../src/game/tactics.ts';
import { exactPhase } from '../src/game/phaseShift.ts';
import { moveBody } from '../src/online/movement.ts';
import { JumpController } from '../src/game/jump.ts';
import { MatchSimulation, Fighter } from '../src/online/simulation.ts';
import { NET } from '../src/online/rules.ts';
const body = (x: number, y: number) => ({
  x: x - 14,
  y: y - 60,
  width: 28,
  height: 60,
  vx: 0,
  vy: 0,
  grounded: true,
  jumps: new JumpController(),
});
function room(map: (typeof MAP_IDS)[number]) {
  const g = new MatchSimulation();
  g.map = map;
  for (let i = 0; i < 6; i++) {
    const p = new Fighter(
      String(i),
      'Same Name',
      (['wanderer', 'fire', 'lightning', 'wizard', 'wanderer', 'fire'] as const)[i],
    );
    p.slot = i + 1;
    p.connected = p.ready = true;
    g.players.set(p.id, p);
  }
  assert.ok(g.start(3000));
  return g;
}
test('six-player transport defaults retain combat tick rates, shields, jump physics and round rules', () => {
  assert.equal(NET.maxPlayers, 6);
  assert.equal(NET.minPlayers, 2);
  assert.equal(NET.tickHz, 30);
  assert.equal(NET.snapshotHz, 15);
  assert.equal(NET.matchMs, 180000);
  assert.equal(MOVEMENT.speed, 290);
  assert.equal(MOVEMENT.jumpSpeed, 650);
  assert.equal(WORLD.gravity, 1450);
  assert.equal(RULES.protectionMs, 1500);
});
for (const map of MAP_IDS) {
  const walls = [...platformsFor(map), ...coverPartsFor(map)];
  for (const [i, p] of spawnsFor(map).entries())
    test(
      map + ' spawn ' + (i + 1) + ' fits, is supported, and preserves a full measured jump',
      () => {
        const b = body(p.x, p.y);
        assert.ok(exactPhase(b, p, walls).valid);
        assert.ok(platformsFor(map).some((s) => p.y === s.y && p.x > s.x && p.x < s.x + s.width));
        let apex = p.y;
        for (let n = 0; n < 55; n++) {
          moveBody(b, 1000 / 60, 0, n === 0, walls);
          apex = Math.min(apex, b.y + b.height);
        }
        assert.ok(
          p.y - apex > 135 && p.y - apex < 150,
          'ceiling must not shorten the jump: ' + (p.y - apex),
        );
      },
    );
  test(
    map +
      ' has distributed spawn separation, distinct terrain, upper and lower loops and three reachable packs',
    () => {
      const s = spawnsFor(map);
      assert.equal(s.length, 6);
      for (let i = 0; i < 6; i++)
        for (let j = i + 1; j < 6; j++)
          assert.ok(Math.hypot(s[i].x - s[j].x, s[i].y - s[j].y) >= 500);
      assert.ok(platformsFor(map).some((p) => p.route === 'lower'));
      assert.ok(platformsFor(map).some((p) => p.y <= 800));
      assert.ok(platformsFor(map).some((p) => p.width >= 1500 && p.route === 'main'));
      assert.equal(pickupBoxesFor(map).length, 3);
      for (const p of pickupBoxesFor(map)) {
        assert.ok(exactPhase(body(p.x + 20, p.y + 40), { x: p.x + 20, y: p.y + 40 }, walls).valid);
        for (const spawn of s)
          assert.ok(
            Math.hypot(p.x + 20 - spawn.x, p.y + 40 - spawn.y) >= 100,
            'Packs must require leaving the spawn',
          );
      }
      assert.equal(arenaFor(map).landmarks.length, 4);
    },
  );
  test(
    map +
      ' starts six indexed actors, snapshots all packs/slots and restores the selected geometry checkpoint',
    () => {
      const g = room(map),
        s = g.snapshot('C', true, '0', 6, '0');
      assert.equal(s.players.length, 6);
      assert.equal(new Set(s.players.map((p) => p.slot)).size, 6);
      for (let i = 0; i < 6; i++) {
        const p = s.players[i],
          spawn = spawnsFor(map)[i];
        assert.equal(p.x, spawn.x - 14);
        assert.equal(p.y, spawn.y - 60);
      }
      assert.equal(s.pickups!.length, 3);
      const restored = MatchSimulation.restore(g.save());
      assert.deepEqual(restored.snapshot('C', true, '0', 6, '0'), s);
      assert.equal(restored.walls.length, walls.length);
    },
  );
  test(
    map + ' all shared packs independently heal to 100 once and use the original 25s timer',
    () => {
      for (let i = 0; i < 3; i++) {
        const g = room(map);
        g.now = 1;
        const a = g.players.get('0')!,
          b = g.players.get('1')!,
          pack = g.pickups[i];
        for (const p of [a, b]) {
          p.life.health = 20;
          Object.assign(p.body, body(pack.box.x + 20, pack.box.y + 40));
        }
        g.advance();
        assert.deepEqual(
          [a.life.health, b.life.health].sort((a, b) => a - b),
          [20, 100],
        );
        assert.equal(pack.collections, 1);
        assert.equal(g.pickups.filter((p) => !p.available).length, 1);
        pack.advance(24999);
        assert.equal(pack.available, false);
        pack.advance(1);
        assert.equal(pack.available, true);
      }
    },
  );
  test(map + ' respawn chooses away from nearby enemies and retains spawn shield', () => {
    const g = room(map);
    g.now = 1;
    const first = spawnsFor(map)[0];
    for (const p of g.players.values()) {
      p.life.protectedUntil = 0;
      Object.assign(p.body, body(first.x, first.y));
    }
    const victim = g.players.get('0')!;
    g.hurt(victim, 100, g.players.get('1'));
    for (let i = 0; i < 91; i++) g.advance();
    assert.equal(victim.life.health, 100);
    assert.ok(victim.life.protected);
    assert.ok(victim.body.x > WORLD.width / 2);
    assert.ok(
      exactPhase(victim.body, { x: victim.body.x + 14, y: victim.body.y + 60 }, g.walls).valid,
    );
  });
}

test('legacy four-player checkpoints acquire stable unique slots without stealing existing ones', () => {
  const g = room('skywood');
  g.players.delete('4');
  g.players.delete('5');
  const data = JSON.parse(g.save());
  for (const p of data.players) delete p.slot;
  data.players[1].slot = 2;
  const restored = MatchSimulation.restore(JSON.stringify(data));
  assert.deepEqual(
    [...restored.players.values()].map((p) => p.slot),
    [1, 2, 3, 4],
  );
  assert.equal(
    [1, 2, 3, 4, 5, 6].find((n) => ![...restored.players.values()].some((p) => p.slot === n)),
    5,
  );
  assert.deepEqual(
    [...MatchSimulation.restore(restored.save()).players.values()].map((p) => p.slot),
    [1, 2, 3, 4],
  );
});
