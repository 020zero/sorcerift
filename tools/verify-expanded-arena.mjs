import { platformsFor, spawnsFor, pickupBoxesFor, WORLD, MOVEMENT } from '../src/game/config.ts';
import { moveBody } from '../src/online/movement.ts';
import { JumpController } from '../src/game/jump.ts';
import { exactPhase } from '../src/game/phaseShift.ts';
import { coverPartsFor } from '../src/game/tactics.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const map = process.argv[2],
  p = platformsFor(map),
  withCover = process.argv.includes('--cover'),
  walls = withCover ? [...p, ...coverPartsFor(map)] : p,
  graph = new Map(p.map((s) => [s.id, new Set()])),
  edges = [],
  body = (x, y) => ({
    x: x - 14,
    y: y - 60,
    width: 28,
    height: 60,
    vx: 0,
    vy: 0,
    grounded: true,
    jumps: new JumpController(),
  });
const support = (b) =>
  p.filter(
    (s) =>
      Math.abs(b.y + b.height - s.y) < 0.05 &&
      b.x + b.width > s.x + 0.1 &&
      b.x < s.x + s.width - 0.1,
  );
for (const s of p) {
  const starts = [];
  for (let x = s.x + 20; x <= s.x + s.width - 20; x += 80) starts.push(x);
  starts.push(s.x + s.width - 20);
  for (const x of starts) {
    if (!exactPhase(body(x, s.y), { x, y: s.y }, walls).valid) continue;
    for (const d of [-1, 1])
      for (const second of [-2, -1, 14, 24, 30]) {
        const b = body(x, s.y);
        for (let tick = 0; tick < 120; tick++) {
          moveBody(b, 1000 / 60, d, second !== -2 && (tick === 0 || tick === second), walls);
          if (b.grounded)
            for (const t of support(b))
              if (t.id !== s.id && b.x >= t.x + 8 && b.x + b.width <= t.x + t.width - 8) {
                if (!graph.get(s.id).has(t.id))
                  edges.push({
                    from: s.id,
                    to: t.id,
                    takeoffX: x,
                    landingTargetX: b.x + b.width / 2,
                    jumps: second === -2 ? 0 : second < 0 || tick < second ? 1 : 2,
                    secondJumpAt: second / 60,
                  });
                graph.get(s.id).add(t.id);
              }
          if (b.y > WORLD.height) break;
        }
      }
  }
}
const reach = (start) => {
  const seen = new Set([start]),
    queue = [start];
  for (const at of queue)
    for (const next of graph.get(at)) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  return seen;
};
const missing = [];
for (const s of p) {
  const r = reach(s.id);
  for (const target of p) if (!r.has(target.id)) missing.push(s.id + ' -> ' + target.id);
}
const spawn = spawnsFor(map).map((s) => ({
  point: s,
  valid: exactPhase(body(s.x, s.y), s, walls).valid,
  supported: support(body(s.x, s.y)).length > 0,
}));
assert.equal(spawn.length, 6);
assert.ok(
  spawn.every((s) => s.valid && s.supported),
  JSON.stringify(spawn),
);
assert.equal(new Set(spawn.map((s) => s.point.x + ':' + s.point.y)).size, 6);
const out = 'tests/arena-routes';
mkdirSync(out, { recursive: true });
writeFileSync(
  out + '/' + map + (withCover ? '-cover' : '') + '.json',
  JSON.stringify(
    {
      map,
      platforms: p.length,
      spawn,
      edges,
      graph: Object.fromEntries([...graph].map(([id, v]) => [id, [...v]])),
      missing,
      pickups: pickupBoxesFor(map),
    },
    null,
    2,
  ),
);
console.log(
  map,
  p.length,
  'surfaces,',
  missing.length,
  'unreachable directed routes',
  withCover ? 'with native cover' : 'blockout',
);
if (missing.length) console.log(missing.slice(0, 35));
assert.equal(
  missing.length,
  0,
  'Every surface needs a route back to the arena, using real run/double-jump simulation',
);
