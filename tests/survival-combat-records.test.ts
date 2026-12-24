import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SurvivalRun } from '../src/survival/model.ts';
import { MAP_IDS } from '../src/game/maps.ts';
import { MAGE_IDS } from '../src/game/characters.ts';
import { arenaFor, pickupBoxesFor } from '../src/game/config.ts';
import { PROFILES } from '../src/game/combatProfiles.ts';
import { DIFFICULTIES } from '../src/survival/config.ts';
import {
  parseRecords,
  mergeRecord,
  recordKey,
  loadRecords,
  saveRecord,
  SURVIVAL_RECORDS_KEY,
} from '../src/survival/records.ts';
function duel(mage: (typeof MAGE_IDS)[number], map: (typeof MAP_IDS)[number]) {
  const r = new SurvivalRun(mage, map, 'normal');
  r.queue = [];
  r.warnings = [];
  r.hero.life.protectedUntil = Infinity;
  const y = arenaFor(map).floorY;
  Object.assign(r.hero.body, { x: 1986, y: y - 60 });
  const p = r.spawnEnemy('guardian', { x: 2140, y });
  p.life.protectedUntil = 0;
  const meta = r.enemies.get(p.id)!;
  meta.brain!.nextThink = Infinity;
  return { r, p, y };
}
for (const map of MAP_IDS)
  for (const mage of MAGE_IDS) {
    test(
      map + '/' + mage + ' original basic deals exact configured damage to a real AI life model',
      () => {
        const { r, p } = duel(mage, map);
        r.input({ seq: 1, move: 0, angle: 0, fire: true, jump: 0 });
        for (let n = 0; n < 50 && p.life.health === 140; n++) r.advance();
        assert.equal(p.life.health, 140 - PROFILES[mage].damage);
      },
    );
    test(
      map +
        '/' +
        mage +
        ' original signature affects enemies or produces a collision-safe teleport',
      () => {
        const { r, p, y } = duel(mage, map);
        r.input({ seq: 1, move: 0, angle: 0, fire: false, jump: 0, ability: { x: 2140, y } });
        for (let n = 0; n < 150; n++) r.advance();
        if (mage === 'wanderer') assert.ok(Math.abs(r.hero.body.x + 14 - 2140) < 2);
        else assert.ok(p.life.health < 140, mage + ' must apply real ability damage');
        assert.ok(r.hero.signature.remaining > 0);
      },
    );
  }
for (const map of ['marsh', 'citadel'] as const)
  test(
    map +
      ' boss has a distinct pattern cycle, real warning, phase threshold, field expiry and defeat',
    () => {
      const r = new SurvivalRun('fire', map, 'normal', { startWave: 5 });
      r.hero.life.protectedUntil = Infinity;
      Object.assign(r.hero.body, { x: 1986, y: arenaFor(map).floorY - 60 });
      for (let n = 0; n < 65; n++) r.advance();
      const e = [...r.enemies.values()][0],
        boss = e.boss!,
        p = r.game.players.get(e.id)!;
      boss.index = map === 'marsh' ? 0 : 1;
      boss.nextAt = r.game.now;
      boss.update(r.game.now, p, r.hero, r.game);
      assert.ok(boss.warning);
      const until = boss.warning!.endsAt;
      assert.ok(until - r.game.now >= 1100);
      boss.update(until, p, r.hero, r.game);
      assert.ok(boss.recoverUntil > until);
      p.life.health = e.maxHP * 0.4;
      boss.update(until + 20, p, r.hero, r.game);
      assert.equal(boss.phase, 2);
      p.life.protectedUntil = 0;
      r.game.hurt(p, 1000, r.hero);
      r.advance();
      assert.equal(r.bosses, 1);
      assert.equal(r.waveCleared, true);
      assert.equal(boss.zones.length, 0);
    },
  );
for (const difficulty of DIFFICULTIES)
  test(difficulty + ' preserves attack cadence and caps simultaneous AI', () => {
    const r = new SurvivalRun('wanderer', 'skywood', difficulty, { startWave: 24 });
    r.hero.life.protectedUntil = Infinity;
    for (let i = 0; i < 900; i++) r.advance();
    assert.ok(r.enemies.size <= 5);
    assert.ok(r.peakEnemies <= 5);
    for (const e of r.enemies.values()) {
      const p = r.game.players.get(e.id)!;
      assert.ok(
        p.combat.shots <= Math.ceil((r.game.now - e.bornAt) / p.combat.profile.intervalMs) + 1,
      );
    }
  });
test('pause freezes every local clock and rejects player actions', () => {
  const r = new SurvivalRun('fire', 'marsh', 'hard');
  r.paused = true;
  for (let i = 0; i < 200; i++) r.advance();
  assert.equal(r.game.now, 0);
  assert.equal(r.hero.life.timeMs, 0);
  assert.equal(r.input({ seq: 1, move: 1, angle: 0, fire: true, jump: 1 }), false);
});
class MemoryStore {
  values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}
const stats = { score: 1200, wave: 5, enemies: 14, bosses: 1, durationMs: 60000 };
test('records round-trip with independent Mage, arena and difficulty buckets and retain maxima', () => {
  const s = new MemoryStore();
  assert.equal(saveRecord(s, 'wanderer', 'skywood', 'normal', stats).personalBest, true);
  assert.equal(saveRecord(s, 'wanderer', 'skywood', 'hard', { ...stats, score: 500 }).saved, true);
  assert.equal(loadRecords(s).entries[recordKey('wanderer', 'skywood', 'normal')].score, 1200);
  assert.equal(loadRecords(s).entries[recordKey('wanderer', 'skywood', 'hard')].score, 500);
  assert.equal(
    saveRecord(s, 'wanderer', 'skywood', 'normal', { ...stats, score: 100, wave: 7 }).personalBest,
    false,
  );
  assert.equal(loadRecords(s).entries[recordKey('wanderer', 'skywood', 'normal')].wave, 7);
  assert.equal(Object.keys(loadRecords(s).entries).length, 2);
});
test('corrupt primary falls back to backup; future versions and malformed stats are not applied or overwritten', () => {
  const s = new MemoryStore();
  saveRecord(s, 'fire', 'marsh', 'easy', stats);
  saveRecord(s, 'fire', 'marsh', 'easy', { ...stats, score: 2000 });
  s.setItem(SURVIVAL_RECORDS_KEY, '{bad');
  assert.equal(loadRecords(s).entries[recordKey('fire', 'marsh', 'easy')].score, 1200);
  s.setItem(SURVIVAL_RECORDS_KEY, JSON.stringify({ version: 99, entries: {} }));
  assert.equal(saveRecord(s, 'fire', 'marsh', 'easy', stats).saved, false);
  assert.equal(JSON.parse(s.getItem(SURVIVAL_RECORDS_KEY)!).version, 99);
  assert.deepEqual(
    parseRecords(
      JSON.stringify({ version: 1, entries: { 'fire:marsh:easy': { ...stats, score: -1 } } }),
    ).entries,
    {},
  );
  assert.equal(
    mergeRecord({ version: 1, entries: {} }, 'fire:marsh:easy', stats).records.version,
    1,
  );
});

for (const map of MAP_IDS)
  test(map + ' Survival reuses all three health packs independently', () => {
    for (let i = 0; i < 3; i++) {
      const r = new SurvivalRun('wanderer', map, 'normal'),
        pack = pickupBoxesFor(map)[i];
      r.hero.life.protectedUntil = 0;
      r.hero.life.damage(40);
      Object.assign(r.hero.body, { x: pack.x + 6, y: pack.y - 20, grounded: true });
      r.advance();
      assert.equal(r.hero.life.health, 100);
      assert.equal(r.game.pickups[i].available, false);
      assert.ok(r.game.pickups.filter((_, n) => n !== i).every((p) => p.available));
      assert.equal(r.game.pickups[i].collections, 1);
    }
  });

test('boss control fields slow inside, allow a jump above, and expire without permanent restriction', () => {
  const r = new SurvivalRun('wanderer', 'marsh', 'normal', { startWave: 5 });
  r.queue = [];
  r.warnings = [];
  const p = r.spawnEnemy('boss', { x: 2400, y: 1248 }),
    b = r.enemies.get(p.id)!.boss!;
  r.hero.life.protectedUntil = 0;
  Object.assign(r.hero.body, { x: 2386, y: 1188 });
  b.zones.push({
    id: 1,
    point: { x: 2400, y: 1248 },
    startsAt: 0,
    endsAt: 2600,
    nextHit: 500,
    kind: 'roots',
    hits: 0,
  });
  b.nextAt = Infinity;
  b.update(600, p, r.hero, r.game);
  assert.equal(r.hero.slow, 0.25);
  assert.equal(r.hero.life.health, 94);
  r.hero.slow = 0;
  r.hero.body.y = 1000;
  b.update(1200, p, r.hero, r.game);
  assert.equal(r.hero.slow, 0);
  assert.equal(r.hero.life.health, 94);
  b.update(2700, p, r.hero, r.game);
  assert.equal(b.zones.length, 0);
});

for (const map of MAP_IDS)
  test(
    map +
      ' major ground attack really damages standing targets and misses targets leaving the warning',
    () => {
      for (const escaped of [false, true]) {
        const r = new SurvivalRun('wanderer', map, 'normal');
        r.queue = [];
        r.warnings = [];
        r.hero.life.protectedUntil = 0;
        const y = arenaFor(map).floorY,
          p = r.spawnEnemy('boss', { x: 2400, y }),
          b = r.enemies.get(p.id)!.boss!;
        Object.assign(r.hero.body, { x: 2420, y: y - 60 });
        b.index = map === 'skywood' ? 3 : 1;
        b.nextAt = 0;
        b.update(0, p, r.hero, r.game);
        assert.ok(b.warning);
        if (escaped) r.hero.body.x += 500;
        b.update(b.warning!.endsAt, p, r.hero, r.game);
        assert.equal(r.hero.life.health, escaped ? 100 : map === 'marsh' ? 81 : 78);
      }
    },
  );

test('ending a run cancels outstanding casts, projectiles, spawn warnings and boss hazards', () => {
  const r = new SurvivalRun('wanderer', 'skywood', 'normal');
  const p = r.spawnEnemy('boss', { x: 2500, y: 1120 }),
    b = r.enemies.get(p.id)!.boss!;
  Object.assign(r.hero.body, { x: 2286, y: 1060 });
  b.index = 1;
  b.nextAt = 0;
  b.update(0, p, r.hero, r.game);
  assert.ok(b.warning);
  p.combat.request(0);
  r.finish('exited');
  assert.equal(b.warning, null);
  assert.equal(b.zones.length, 0);
  assert.equal(r.warnings.length, 0);
  assert.equal(p.combat.action, null);
  assert.equal(p.combat.projectiles.length, 0);
});

test('courtyard bosses do not target distant players across the entire arena', () => {
  const r = new SurvivalRun('wanderer', 'skywood', 'normal');
  const p = r.spawnEnemy('boss', { x: 2500, y: 1120 }),
    b = r.enemies.get(p.id)!.boss!;
  b.index = 3;
  b.nextAt = 0;
  b.update(0, p, r.hero, r.game);
  assert.equal(b.warning, null);
  assert.ok(b.nextAt > 0);
  assert.equal(r.hero.life.health, 100);
});
