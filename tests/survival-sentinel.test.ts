import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SurvivalRun } from '../src/survival/model.ts';
import { exactPhase } from '../src/game/phaseShift.ts';
function encounter() {
  const r = new SurvivalRun('wanderer', 'skywood', 'normal', { startWave: 5 });
  r.hero.life.protectedUntil = Infinity;
  Object.assign(r.hero.body, { x: 1986, y: 1060 });
  for (let n = 0; n < 65; n++) r.advance();
  const e = [...r.enemies.values()][0],
    p = r.game.players.get(e.id)!;
  return { r, e, p, b: e.boss! };
}
test('Rift Sentinel first appears at wave five with its own HP, native projectile profile and finite phase system', () => {
  const { r, e, p, b } = encounter();
  assert.equal(e.kind, 'boss');
  assert.equal(p.name, 'Rift Sentinel');
  assert.equal(p.life.health, 390);
  assert.equal(p.combat.profile.damage, 19);
  p.life.health = 190;
  b.update(r.game.now, p, r.hero, r.game);
  assert.equal(b.phase, 2);
});
test('Sentinel shockwave is warned, delayed, blocked by cover and jumpable; each passing wave hits at most once', () => {
  for (const jumping of [false, true]) {
    const { r, p, b } = encounter();
    r.hero.life.protectedUntil = 0;
    Object.assign(r.hero.body, { x: p.body.x + 60, y: p.body.y - (jumping ? 170 : 0) });
    b.index = 1;
    b.nextAt = r.game.now;
    const start = r.game.now;
    b.update(start, p, r.hero, r.game);
    assert.equal(b.warning!.kind, 'shockwave');
    assert.equal(r.hero.life.health, 100);
    for (let i = 1; i < 11; i++) b.update(start + i * 100, p, r.hero, r.game);
    assert.equal(r.hero.life.health, 100);
    for (let i = 11; i < 65; i++) b.update(start + i * 33.333, p, r.hero, r.game);
    assert.equal(r.hero.life.health, jumping ? 100 : 78);
    assert.ok(b.majorHits <= 1);
  }
});
test('Sentinel short Phase uses full-body landing validation and produces native departure/arrival effects', () => {
  const { r, p, b } = encounter();
  b.index = 2;
  b.nextAt = r.game.now;
  b.update(r.game.now, p, r.hero, r.game);
  const destination = { ...b.warning!.point };
  b.update(b.warning!.endsAt, p, r.hero, r.game);
  assert.ok(exactPhase(p.body, { x: p.body.x + 14, y: p.body.y + 60 }, r.game.walls).valid);
  assert.equal(p.body.x + 14, destination.x);
  assert.equal(p.signature.effects.filter((e) => e.kind === 'spark').length, 2);
});
test('Sentinel defeat awards the boss and wave exactly once and clears its hazards', () => {
  const { r, p, b } = encounter();
  p.life.protectedUntil = 0;
  r.game.hurt(p, 1000, r.hero);
  r.advance();
  assert.equal(r.bosses, 1);
  assert.equal(r.score, 1950);
  assert.equal(r.waveCleared, true);
  assert.equal(b.warning, null);
  for (let n = 0; n < 20; n++) r.advance();
  assert.equal(r.bosses, 1);
  assert.equal(r.score, 1950);
});

test('opaque cover prevents Sentinel shockwave damage before the target', () => {
  const { r, p, b } = encounter();
  r.hero.life.protectedUntil = 0;
  Object.assign(r.hero.body, { x: p.body.x + 90, y: p.body.y });
  const walls = r.game.walls;
  Object.defineProperty(r.game, 'walls', {
    get: () => [...walls, { x: p.body.x + 50, y: p.body.y - 50, width: 10, height: 110 }],
  });
  b.index = 1;
  b.nextAt = r.game.now;
  const start = r.game.now;
  b.update(start, p, r.hero, r.game);
  for (let i = 1; i < 85; i++) b.update(start + i * 33.333, p, r.hero, r.game);
  assert.equal(r.hero.life.health, 100);
});
