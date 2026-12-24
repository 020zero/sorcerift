import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PortalLab } from '../src/game/portalLab.ts';
import { PLATFORMS } from '../src/game/config.ts';
import { coverPartsFor } from '../src/game/tactics.ts';
import { exactPhase } from '../src/game/phaseShift.ts';
const body = { x: 626, y: 964, width: 28, height: 60 };
for (const map of ['skywood', 'marsh', 'citadel'] as const)
  test('optional portals resolve safe endpoints without changing geometry: ' + map, () => {
    const l = new PortalLab(),
      walls = [...PLATFORMS, ...coverPartsFor(map)],
      original = JSON.stringify(walls);
    assert.equal(l.advance(100, body, walls, true), null);
    assert.equal(l.phase, 'off');
    l.reset(true);
    const points = l.points(body, walls);
    assert.equal(points.length, 2);
    for (const p of points) assert.ok(exactPhase(body, p, walls).valid);
    for (let n = 0; n < 29; n++) assert.equal(l.advance(100, body, walls, true), null);
    assert.equal(l.phase, 'warning');
    l.advance(100, body, walls, true);
    assert.equal(l.phase, 'open');
    const entrance = { ...body, x: points[0].x - 14, y: points[0].y - 60 };
    const exit = l.advance(16, entrance, walls, true);
    assert.deepEqual(exit, points[1]);
    assert.equal(
      l.advance(16, { ...body, x: points[1].x - 14, y: points[1].y - 60 }, walls, true),
      null,
    );
    assert.equal(l.uses, 1);
    assert.equal(JSON.stringify(walls), original);
    l.reset();
    assert.equal(l.phase, 'off');
  });
test('jumping over a portal never forces transfer; pause does not advance the cycle', () => {
  const l = new PortalLab();
  l.reset(true);
  l.clock = 3500;
  l.armed = true;
  assert.equal(l.advance(16, { ...body, x: 786, y: 900 }, PLATFORMS, false), null);
  const t = l.clock;
  l.advance(100, body, PLATFORMS, true, false);
  assert.equal(l.clock, t);
});
