import test from 'node:test';
import assert from 'node:assert/strict';
import { CharacterCombat } from '../src/game/uniqueCombat.ts';
import { PROFILES } from '../src/game/combatProfiles.ts';
import { MAGE_IDS, mageCastTiming } from '../src/game/characters.ts';
import { Signatures } from '../src/game/signatures.ts';
import { enemyProfile } from '../src/survival/config.ts';
import { aimActive, releaseShot } from '../src/aimFire.ts';
import {
  basicAim,
  guideEndpoint,
  interceptSeconds,
  AIM_GUIDANCE,
} from '../src/game/aimGuidance.ts';
import { CastFeedback } from '../src/online/castFeedback.ts';
import { MatchSimulation, Fighter } from '../src/online/simulation.ts';
for (const mage of MAGE_IDS) {
  test(mage + ' first eligible step launches once; held cadence/damage unchanged', () => {
    const c = new CharacterCombat(mage),
      p = PROFILES[mage];
    c.targets = [];
    assert.ok(c.request(0.2));
    c.advance(1, { x: 300, y: 200 }, []);
    assert.equal(c.shots, 1);
    assert.equal(c.projectiles[0].angle, 0.2);
    for (let n = 0; n < 10; n++) assert.equal(c.request(0.2), false);
    c.advance(p.intervalMs - 1, { x: 300, y: 200 }, []);
    assert.ok(c.request(0.2));
    c.advance(1, { x: 300, y: 200 }, []);
    assert.equal(c.shots, 2);
    assert.deepEqual(
      [p.damage, p.intervalMs],
      { wanderer: [26, 650], fire: [26, 900], lightning: [18, 500], wizard: [22, 800] }[mage],
    );
  });
  test(mage + ' custom startup is data driven; signature release still uses native frames', () => {
    const p = { ...PROFILES[mage], startupMs: 75 },
      c = new CharacterCombat(mage, undefined, p);
    c.targets = [];
    c.request(0);
    c.advance(74, { x: 300, y: 200 }, []);
    assert.equal(c.shots, 0);
    c.advance(1, { x: 300, y: 200 }, []);
    assert.equal(c.shots, 1);
    const s = new Signatures(new CharacterCombat(mage));
    assert.equal(s.combat.art.releaseFrame, mageCastTiming(mage).releaseFrame);
  });
  test(mage + ' high speed still sweeps a 1px wall before a target', () => {
    const c = new CharacterCombat(mage),
      target = c.targets[0];
    Object.assign(target, { x: 500, y: 160 });
    c.request(0);
    c.advance(1000, { x: 300, y: 190 }, [{ x: 450, y: 150, width: 1, height: 100 }]);
    assert.equal(target.health, 100);
    assert.equal(c.projectiles.length, 0);
    assert.equal(c.impacts.length, 1);
  });
}
test('AI and boss basic wind-ups and speeds remain separate from player launch', () => {
  for (const [kind, mage, speed] of [
    ['scout', 'wanderer', 470],
    ['hunter', 'lightning', 760],
    ['guardian', 'wizard', 470],
    ['boss', 'fire', 560],
  ] as const) {
    const p = enemyProfile(kind, 'normal', 'citadel'),
      art = mageCastTiming(mage);
    assert.equal(p.startupMs, (art.releaseFrame / art.castFps) * 1000);
    assert.equal(p.speed, speed);
  }
});
test('right-stick activation has hysteresis and release fires only on valid deliberate release', () => {
  assert.equal(aimActive(0.17, false), false);
  assert.equal(aimActive(0.19, false), true);
  assert.equal(aimActive(0.14, true), true);
  assert.equal(aimActive(0.11, true), false);
  assert.equal(releaseShot('release', true, false, false, false), true);
  for (const args of [
    ['release', true, true, false, false],
    ['release', false, false, false, false],
    ['release', true, false, true, false],
    ['release', true, false, false, true],
    ['hold', true, false, false, false],
  ] as const)
    assert.equal(releaseShot(args[0], args[1], args[2], args[3], args[4]), false);
});
const view = { x: 0, y: 0, width: 900, height: 700 },
  origin = { x: 100, y: 200 },
  target = { id: 't', x: 390, y: 180, width: 20, height: 40, health: 100, vx: 0, vy: 0 };
test('intercept computes projectile travel rather than hitscan and handles unsolvable motion', () => {
  assert.equal(interceptSeconds({ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 100, y: 0 }, 1000), 1 / 3);
  assert.equal(interceptSeconds({ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 1100, y: 0 }, 1000), null);
  assert.equal(interceptSeconds(origin, origin, { x: 0, y: 0 }, 1000), 0);
  assert.equal(interceptSeconds(origin, origin, { x: 0, y: 0 }, NaN), null);
});
test('optional help changes no more than two degrees inside a five degree cone', () => {
  const raw = (4 * Math.PI) / 180,
    r = basicAim(origin, raw, 1000, 900, [target], [], view, true, true);
  assert.equal(r.targetId, 't');
  assert.ok(Math.abs(r.angle - raw) <= AIM_GUIDANCE.maxCorrectionRadians + 1e-9);
  assert.ok(r.angle > 0, 'No guaranteed snap to target');
  assert.equal(basicAim(origin, 0.3, 1000, 900, [target], [], view, true, true).targetId, null);
  assert.equal(basicAim(origin, raw, 1000, 900, [target], [], view).angle, raw);
  assert.equal(AIM_GUIDANCE.onlineEnabled, false);
});
test('help ignores hidden, dead, offscreen, distant and occluded opponents and moving lead behind cover', () => {
  for (const t of [
    { ...target, health: 0 },
    { ...target, concealed: true },
    { ...target, visible: false },
    { ...target, x: 800 },
    { ...target, x: 1000 },
  ])
    assert.equal(basicAim(origin, 0, 1000, 900, [t], [], view, true, true).targetId, null);
  assert.equal(
    basicAim(
      origin,
      0,
      1000,
      900,
      [target],
      [{ x: 250, y: 100, width: 1, height: 200 }],
      view,
      true,
      true,
    ).targetId,
    null,
  );
  const t = { ...target, vy: 90 };
  assert.equal(
    basicAim(
      origin,
      0,
      1000,
      900,
      [t],
      [{ x: 350, y: 211, width: 100, height: 20 }],
      view,
      true,
      true,
    ).targetId,
    null,
  );
});
test('guide clips to the near projectile-radius face of walls and destructible cover', () => {
  assert.deepEqual(guideEndpoint(origin, 0, 300, [{ x: 250, y: 170, width: 1, height: 60 }], 3), {
    x: 247,
    y: 200,
  });
  assert.deepEqual(guideEndpoint(origin, 0, 100, [], 3), { x: 200, y: 200 });
});
test('predicted casting reserves once; confirmation suppresses duplicate feedback; rejection/timeout clears', () => {
  const c = new CastFeedback();
  assert.ok(c.attempt(0, 1, 0, 0, 650, true));
  assert.equal(c.attempt(16, 2, 0, 0, 650, true), false);
  assert.equal(c.age(20), 20);
  assert.equal(c.reconcile(1, 1, 50), true);
  assert.equal(c.pending, null);
  assert.equal(c.reconcile(1, 1, 55), false);
  assert.equal(c.attempt(100, 2, 1, 0, 650, true), false);
  assert.ok(c.attempt(650, 2, 1, 0, 650, true));
  assert.equal(c.reconcile(2, 1, 700), false);
  assert.equal(c.pending, null);
  assert.equal(c.attempt(1300, 3, 1, 5, 650, true), false);
  assert.equal(c.attempt(1300, 3, 1, 0, 650, false), false);
  assert.ok(c.attempt(1300, 3, 1, 0, 650, true));
  assert.equal(c.age(2000), null);
  c.clear();
  assert.equal(c.nextAt, 0);
});
test('a short fire pulse between server ticks is consumed once, cooldown and hurt/death remain authoritative', () => {
  const g = new MatchSimulation(),
    a = new Fighter('a', 'a', 'wanderer'),
    b = new Fighter('b', 'b', 'fire');
  a.ready = a.connected = b.ready = b.connected = true;
  g.players.set('a', a);
  g.players.set('b', b);
  g.start();
  g.input('a', { seq: 1, move: 0, fire: true, jump: 0, angle: -Math.PI / 2 });
  g.input('a', { seq: 2, move: 0, fire: false, jump: 0, angle: -Math.PI / 2 });
  g.advance();
  assert.equal(a.combat.shots, 1);
  for (let n = 0; n < 8; n++) {
    g.input('a', { seq: 3 + n, move: 0, fire: true, jump: 0, angle: 0 });
    g.advance();
  }
  assert.equal(a.combat.shots, 1);
  a.life.protectedUntil = 0;
  g.hurt(a, 100, b);
  g.input('a', { seq: 20, move: 0, fire: true, jump: 0, angle: 0 });
  g.advance();
  assert.equal(a.combat.shots, 1);
  assert.equal(a.combat.projectiles.length, 0);
});

test('late confirmation suppresses duplicate cast feedback after visual timeout; receipts stay bounded', () => {
  const c = new CastFeedback();
  assert.ok(c.attempt(0, 10, 0, 0, 650, true, 500));
  assert.equal(c.age(600), null);
  assert.ok(c.pending);
  assert.equal(c.reconcile(9, 0, 650), false);
  assert.ok(c.pending);
  assert.equal(c.reconcile(10, 1, 800), true);
  assert.equal(c.pending, null);
  assert.equal(c.reconcile(11, 1, 900), false);
  assert.ok(c.attempt(1000, 20, 1, 0, 650, true, 500));
  assert.equal(c.age(5001), null);
  assert.equal(c.pending, null);
});

test('confirmed basic keeps one visual clock, rejection and a new signature invalidate it', () => {
  const c = new CastFeedback();
  assert.ok(c.attempt(0, 1, 0, 0, 650, true, 500, 2));
  assert.equal(c.visualAge(100, 0, 2), 100);
  assert.equal(c.reconcile(1, 1, 600), true);
  assert.equal(
    c.visualAge(700, 1, 2),
    700,
    'Render uses completed native clip instead of replaying authority frame zero',
  );
  assert.equal(c.visualAge(710, 1, 3), null, 'A new signature must keep its own animation');
  c.clear();
  c.attempt(1000, 3, 1, 0, 650, true);
  assert.equal(c.reconcile(3, 1, 1100), false);
  assert.equal(c.visualAge(1200, 1, 0), null);
});
