import { CharacterCombat } from '../src/game/uniqueCombat.ts';
import { PROFILES } from '../src/game/combatProfiles.ts';
import { writeFileSync, mkdirSync } from 'node:fs';
const out = process.env.STRIKE_QA_ROOT || '../../work/phase13/current';
mkdirSync(out, { recursive: true });
const results = [];
for (const mage of ['wanderer', 'fire', 'lightning', 'wizard']) {
  const p = PROFILES[mage],
    c = new CharacterCombat(mage);
  c.targets = [];
  c.request(0);
  let delay = 0;
  while (!c.shots) {
    c.advance(1000 / 30, { x: 300, y: 200 }, []);
    delay += 1000 / 30;
  }
  const cases = [];
  for (const distance of [150, 350, 650])
    for (const motion of ['stationary', 'walk', 'jump', 'doubleJump', 'platform'])
      for (const error of [-4, -2, 0, 2, 4]) {
        const shot = new CharacterCombat(mage),
          t = {
            ...shot.targets[0],
            x: 300 + distance,
            y: 170,
            width: 28,
            height: 60,
            floor: 170,
            id: 'A',
          };
        shot.targets = [t];
        shot.request((error * Math.PI) / 180);
        let time = 0;
        for (let n = 0; n < 100 && t.health === 100; n++) {
          time += 1000 / 30;
          const s = time / 1000;
          t.x =
            300 + distance + (motion === 'walk' ? 100 * s : motion === 'platform' ? 160 * s : 0);
          t.y =
            170 -
            (motion === 'jump'
              ? 130 * Math.sin(Math.min(Math.PI, s * 4))
              : motion === 'doubleJump'
                ? Math.max(0, 130 * Math.sin(s * 4)) +
                  Math.max(0, 100 * Math.sin(Math.max(0, s - 0.35) * 5))
                : 0);
          shot.advance(1000 / 30, { x: 300, y: 200 }, []);
          if (shot.shots && !shot.projectiles.length) break;
        }
        cases.push({
          distance,
          motion,
          error,
          hit: t.health < 100,
          damage: 100 - t.health,
          hitMs: t.health < 100 ? time : null,
        });
      }
  results.push({
    mage,
    startupMs: p.startupMs ?? (c.art.releaseFrame / c.art.castFps) * 1000,
    speed: p.speed,
    intervalMs: p.intervalMs,
    damage: p.damage,
    requestToShotMs: delay,
    travel: [150, 350, 650].map((distance) => ({ distance, ms: (distance / p.speed) * 1000 })),
    cases,
  });
}
writeFileSync(
  out + '/model.json',
  JSON.stringify(
    {
      results,
      scope:
        'Controlled deterministic 30 Hz model experiment; stationary/walking/jumping/double-jumping/crossing trajectories with fixed -4/-2/0/2/4 degree aim errors. Synthetic accuracy is not human PvP fairness.',
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify(
    results.map(({ cases, ...r }) => ({
      ...r,
      hitRate: cases.filter((c) => c.hit).length / cases.length,
    })),
  ),
);
