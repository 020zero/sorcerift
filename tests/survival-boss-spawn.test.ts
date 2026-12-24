import test from 'node:test';
import assert from 'node:assert/strict';
import { SurvivalRun } from '../src/survival/model.ts';
import { WORLD, arenaFor } from '../src/game/config.ts';

test('a hero waiting anywhere near the courtyard centre cannot stop the boss from arriving', () => {
  for (const map of ['skywood', 'marsh', 'citadel'] as const)
    for (const offset of [-69, 0, 69]) {
      const run = new SurvivalRun('fire', map, 'normal', { startWave: 5 }),
        body = run.hero.body;
      run.hero.life.protectedUntil = Infinity;
      Object.assign(body, {
        x: WORLD.width / 2 + offset - body.width / 2,
        y: arenaFor(map).floorY - body.height,
      });
      for (let n = 0; n < 90 && !run.warnings.length; n++) run.advance();
      assert.equal(run.warnings[0]?.kind, 'boss', map + ' ' + offset);
      const { point } = run.warnings[0];
      assert.ok(Math.hypot(point.x - body.x - 14, point.y - body.y - 60) > 420);
    }
});
