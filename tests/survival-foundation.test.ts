import { tacticsFor } from '../src/game/tactics.ts';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import navigationMeta from '../src/survival/navigation-meta.json' with { type: 'json' };
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SurvivalRun } from '../src/survival/model.ts';
import { routeBetween, surfaceAt } from '../src/survival/navigation.ts';
import { MAP_IDS } from '../src/game/maps.ts';
import { MAGE_IDS } from '../src/game/characters.ts';
import { PROFILES } from '../src/game/combatProfiles.ts';
import { DIFFICULTIES, enemyProfile, waveComposition, SURVIVAL } from '../src/survival/config.ts';
import { platformsFor, spawnsFor, arenaFor } from '../src/game/config.ts';
import { exactPhase } from '../src/game/phaseShift.ts';
for (const map of MAP_IDS) {
  test(map + ' graph joins every surface using the existing jump solver connections', () => {
    for (const a of platformsFor(map))
      for (const b of platformsFor(map))
        if (a !== b) assert.ok(routeBetween(map, a.id!, b.id!).length);
  });
  for (const mage of MAGE_IDS)
    test(
      map +
        '/' +
        mage +
        ' creates a local run with original player profile and valid warned enemy spawning',
      () => {
        const before = JSON.stringify(PROFILES),
          r = new SurvivalRun(mage, map, 'normal');
        r.hero.life.protectedUntil = Infinity;
        for (let n = 0; n < 120; n++) r.advance();
        assert.equal(r.wave, 1);
        assert.equal(r.enemies.size, 2);
        for (const e of r.enemies.values()) {
          const p = r.game.players.get(e.id)!;
          assert.ok(exactPhase(p.body, { x: p.body.x + 14, y: p.body.y + 60 }, r.game.walls).valid);
          assert.ok(e.brain!.decisions > 0);
          assert.ok(p.combat.timeMs >= e.bornAt);
          assert.equal(p.combat.profile.damage, 12);
        }
        assert.equal(r.hero.combat.profile, PROFILES[mage]);
        assert.equal(JSON.stringify(PROFILES), before);
      },
    );
  test(map + ' actual AI movement, jumps and aiming progress without per-frame pathfinding', () => {
    const r = new SurvivalRun('wanderer', map, 'normal');
    r.hero.life.protectedUntil = Infinity;
    const positions = new Map<string, { x: number; y: number; distance: number }>();
    let shots = 0,
      jumps = 0;
    for (let n = 0; n < 900; n++) {
      r.advance();
      for (const e of r.enemies.values()) {
        const p = r.game.players.get(e.id)!;
        const old = positions.get(e.id);
        if (old) {
          old.distance += Math.hypot(p.body.x - old.x, p.body.y - old.y);
          old.x = p.body.x;
          old.y = p.body.y;
        } else positions.set(e.id, { x: p.body.x, y: p.body.y, distance: 0 });
        shots = Math.max(shots, p.combat.shots);
        jumps = Math.max(jumps, e.brain?.jumps ?? 0);
      }
    }
    assert.ok(
      [...positions.values()].every((v) => v.distance > 200),
      JSON.stringify([...positions]),
    );
    assert.ok(jumps > 0);
    assert.ok(shots > 0, 'AI must find a visible firing position');
    for (const e of r.enemies.values()) assert.ok(e.brain!.pathSearches < 65);
  });
}
test('bounded waves introduce Hunters, Guardians and bosses, without mutating PvP profiles', () => {
  assert.deepEqual(waveComposition(1, 'normal'), ['scout', 'scout']);
  assert.ok(waveComposition(3, 'normal').includes('hunter'));
  assert.ok(waveComposition(4, 'normal').includes('guardian'));
  assert.equal(waveComposition(5, 'normal')[0], 'boss');
  assert.ok(waveComposition(100, 'hard').length <= 9);
  for (const d of DIFFICULTIES)
    assert.notEqual(enemyProfile('scout', d, 'skywood'), PROFILES.wanderer);
  assert.equal(SURVIVAL.activeCap, 5);
});
test('Survival damage uses factions, enemies do not collect packs, and player defeat never respawns', () => {
  const r = new SurvivalRun('fire', 'skywood', 'normal');
  const a = r.spawnEnemy('scout', { x: 1800, y: 1120 }),
    b = r.spawnEnemy('guardian', { x: 2000, y: 1120 });
  a.life.protectedUntil = b.life.protectedUntil = r.hero.life.protectedUntil = 0;
  r.game.hurt(a, 20, b);
  assert.equal(a.life.health, 65);
  r.game.hurt(a, 20, r.hero);
  assert.equal(a.life.health, 45);
  assert.equal(a.life.restoreFullHealth(), false);
  r.game.hurt(r.hero, 100, a);
  r.advance();
  assert.equal(r.over, true);
  for (let i = 0; i < 200; i++) r.advance();
  assert.equal(r.hero.life.health, 0);
  assert.equal(r.hero.life.deaths, 1);
});
test('wave kill scoring is once-only and the intermission advances only after all required enemies die', () => {
  const r = new SurvivalRun('wanderer', 'marsh', 'easy');
  r.hero.life.protectedUntil = Infinity;
  for (let i = 0; i < 125; i++) r.advance();
  for (const e of r.enemies.values()) {
    const p = r.game.players.get(e.id)!;
    p.life.protectedUntil = 0;
    r.game.hurt(p, 1000, r.hero);
  }
  r.advance();
  assert.equal(r.waveCleared, true);
  assert.equal(r.defeated, 2);
  assert.equal(r.score, 350);
  for (let i = 0; i < 40; i++) r.advance();
  assert.equal(r.score, 350);
  for (let i = 0; i < 100; i++) r.advance();
  assert.equal(r.wave, 2);
});

test('a player entering a warned spawn causes a new safe warning instead of an overlapping enemy', () => {
  const r = new SurvivalRun('wanderer', 'skywood', 'normal');
  r.hero.life.protectedUntil = Infinity;
  for (let i = 0; i < 30; i++) r.advance();
  const w = r.warnings[0];
  assert.ok(w);
  Object.assign(r.hero.body, {
    x: w.point.x - 14,
    y: w.point.y - 60,
    vx: 0,
    vy: 0,
    grounded: true,
  });
  const originalAt = w.at;
  while (r.game.now < originalAt + 50) r.advance();
  assert.ok(
    [...r.enemies.values()].every((e) => {
      const b = r.game.players.get(e.id)!.body;
      return Math.hypot(b.x - r.hero.body.x, b.y - r.hero.body.y) > 150;
    }),
  );
  assert.ok(
    r.warnings.some(
      (v) => Math.hypot(v.point.x - r.hero.body.x - 14, v.point.y - r.hero.body.y - 60) > 420,
    ),
  );
});

test('later boss adds must be defeated before announcing the whole wave cleared', () => {
  const r = new SurvivalRun('wanderer', 'citadel', 'easy', { startWave: 10 });
  r.hero.life.protectedUntil = Infinity;
  for (let i = 0; i < 120; i++) r.advance();
  const boss = [...r.enemies.values()].find((e) => e.kind === 'boss')!,
    p = r.game.players.get(boss.id)!;
  r.game.hurt(p, 1000, r.hero);
  r.advance();
  assert.equal(r.waveCleared, false);
  assert.equal(r.announcement, 'BOSS DEFEATED');
  for (const e of r.enemies.values())
    if (e.kind !== 'boss') r.game.hurt(r.game.players.get(e.id)!, 1000, r.hero);
  r.advance();
  assert.equal(r.waveCleared, true);
  assert.equal(r.announcement, 'BOSS DEFEATED · WAVE CLEARED');
});

for (const map of MAP_IDS)
  for (const kind of ['scout', 'hunter', 'guardian'] as const)
    test(
      map +
        '/' +
        kind +
        ' pursues from all six spawn levels without fatal falls or the west-cover loop',
      () => {
        for (const spawn of spawnsFor(map)) {
          const r = new SurvivalRun('wanderer', map, 'normal');
          r.queue = [];
          r.warnings = [];
          r.hero.life.protectedUntil = Infinity;
          Object.assign(r.hero.body, { x: 2286, y: arenaFor(map).floorY - 60 });
          const p = r.spawnEnemy(kind, spawn);
          let nearest = Infinity;
          for (let t = 0; t < 1800; t++) {
            r.advance();
            nearest = Math.min(
              nearest,
              Math.hypot(p.body.x - r.hero.body.x, p.body.y - r.hero.body.y),
            );
            if (p.life.dead) break;
          }
          assert.equal(p.life.deaths, 0);
          assert.ok(
            nearest < 650,
            'Failed to approach from ' + JSON.stringify(spawn) + ': ' + nearest,
          );
          assert.ok(p.combat.shots > 0);
        }
      },
    );

test('wounded Guardians deliberately choose existing cover and communicate retreat', () => {
  const r = new SurvivalRun('wanderer', 'skywood', 'normal');
  Object.assign(r.hero.body, { x: 186, y: 1060 });
  const p = r.spawnEnemy('guardian', { x: 500, y: 1120 }),
    b = r.enemies.get(p.id)!.brain!;
  p.life.health = 40;
  b.seenAt = 10000;
  b.detectedAt = 9000;
  b.tick(10000, p, r.hero, r.game.walls, []);
  assert.ok(b.coverGoal !== null);
  assert.equal(b.state, 'retreat');
  assert.equal(b.fire, false);
});

test('precomputed AI routes match the unchanged live geometry and cover definitions', () => {
  for (const [key, file] of [
    ['layout', 'arena-layout.json'],
    ['cover', 'tactical-layout.json'],
  ] as const)
    assert.equal(
      createHash('sha256')
        .update(readFileSync(new URL('../src/game/' + file, import.meta.url)))
        .digest('hex'),
      navigationMeta[key],
    );
});

for (const map of MAP_IDS)
  test(map + ' conservative cover tops retain a navigation parent instead of stranding AI', () => {
    for (const cover of tacticsFor(map).covers) {
      const b = { x: cover.x + 4, y: cover.y - 60, width: 28, height: 60 };
      assert.ok(surfaceAt(b, map));
    }
  });
