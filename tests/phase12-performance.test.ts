import { InputBuffer, InputCadence } from '../src/online/inputBuffer.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Samples, FixedClock, PublicationClock } from '../src/performance/stats.ts';
import { MatchSimulation, Fighter } from '../src/online/simulation.ts';
import { packSnapshot, unpackSnapshot, PLAYER_KEYS } from '../src/online/packed.ts';
import { tacticsFor } from '../src/game/tactics.ts';
test('timing rings are bounded and report actual percentiles', () => {
  const s = new Samples(4);
  for (const n of [1, 2, 3, 4, 5, NaN, -1]) s.add(n);
  assert.equal(s.snapshot()!.samples, 4);
  assert.equal(s.snapshot()!.max, 5);
  assert.equal(s.snapshot()!.median, 3);
});
test('fixed catch-up is bounded and does not run a hidden-tab backlog', () => {
  const c = new FixedClock(30);
  assert.equal(c.advance(10000).steps, 3);
  assert.equal(c.advance(0).steps, 0);
  c.advance(16);
  c.reset();
  assert.equal(c.advance(16).steps, 0);
});
for (const map of ['skywood', 'marsh', 'citadel'] as const)
  test('lossless compact snapshots and viewer privacy ' + map, () => {
    const g = new MatchSimulation();
    g.map = map;
    for (let n = 0; n < 6; n++) {
      const p = new Fighter(
        'p' + n,
        'Player ' + n,
        ['wanderer', 'fire', 'lightning', 'wizard'][n % 4] as 'wanderer',
      );
      p.connected = p.ready = true;
      p.slot = n + 1;
      g.players.set(p.id, p);
    }
    g.start();
    const bush = tacticsFor(map).bushes.find((b) => b.hiding)!;
    if (bush) {
      const b = g.players.get('p0')!.body;
      Object.assign(b, {
        x: bush.zone.x + bush.zone.width / 2 - b.width / 2,
        y: bush.zone.y + bush.zone.height / 2 - b.height,
      });
    }
    const ids = [...g.players.keys()],
      states = g.snapshots('TEST', true, 'p0', 6, ids);
    for (let i = 0; i < ids.length; i++) {
      const expected = JSON.parse(JSON.stringify(g.snapshot('TEST', true, 'p0', 6, ids[i])));
      assert.deepEqual(JSON.parse(JSON.stringify(states[i])), expected);
      const encoded = JSON.stringify(packSnapshot(states[i]));
      assert.deepEqual(unpackSnapshot(JSON.parse(encoded)), expected);
      assert.ok(encoded.length < JSON.stringify(expected).length * 0.8);
      for (const key of Object.keys(states[i].players[0]))
        assert.ok((PLAYER_KEYS as readonly string[]).includes(key));
    }
    assert.equal(unpackSnapshot({ type: 'packed', version: 99 }), null);
  });

test('backpressure retains one fresh discrete ability and latest movement, never a FIFO', () => {
  const q = new InputBuffer(),
    base = { seq: 1, jump: 1, move: 1, fire: true, angle: 0, ability: { x: 500, y: 600 } };
  assert.equal(q.next(base, 5000, 0), null);
  const result = q.next({ seq: 2, jump: 1, move: 0, fire: false, angle: 1 }, 0, 100)!;
  assert.deepEqual(result.ability, { x: 500, y: 600 });
  assert.equal(result.move, 0);
  assert.equal(result.fire, true);
  assert.equal(
    q.next({ seq: 3, jump: 1, move: 0, fire: false, angle: 1 }, 0, 110)!.ability,
    undefined,
  );
  q.next(base, 5000, 200);
  assert.equal(
    q.next({ seq: 4, jump: 1, move: 0, fire: false, angle: 1 }, 0, 600)!.ability,
    undefined,
  );
});
test('input edges dispatch on the next frame within a bounded message budget', () => {
  const q = new InputCadence();
  assert.equal(q.due(1, true), true);
  let sent = 1;
  for (let n = 0; n < 1000; n++) if (q.due(1, true)) sent++;
  assert.ok(sent <= 47);
  const normal = new InputCadence();
  let periodic = 0;
  for (let n = 0; n < 60; n++) if (normal.due(1000 / 60, false)) periodic++;
  assert.ok(periodic >= 29 && periodic <= 30);
});

test('snapshot publication retains 30 Hz despite fractional render intervals and skips burst catchup', () => {
  const c = new PublicationClock(1000 / 30);
  let n = 0;
  for (let frame = 0; frame < 600; frame++) if (c.due(frame * 16.6)) n++;
  assert.ok(n >= 297 && n <= 300);
  assert.equal(c.due(100000), true);
  assert.equal(c.due(100000), false);
});

for (const fps of [60, 90, 120])
  test('continuous input cadence stays at 30 Hz on ' + fps + ' Hz rendering', () => {
    const c = new InputCadence();
    let count = 0;
    for (let n = 0; n < fps * 10; n++) if (c.due(1000 / fps, false)) count++;
    assert.ok(count >= 299 && count <= 300);
  });
