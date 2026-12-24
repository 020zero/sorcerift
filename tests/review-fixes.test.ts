import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMessage } from '../src/online/protocol.ts';
import { MatchSimulation, Fighter } from '../src/online/simulation.ts';
import { tacticsFor } from '../src/game/tactics.ts';
import { CharacterCombat } from '../src/game/uniqueCombat.ts';
import { Signatures } from '../src/game/signatures.ts';

test('an arena message must name its map with a string', () => {
  assert.deepEqual(parseMessage('{"type":"arena","map":"marsh"}'), { type: 'arena', map: 'marsh' });
  assert.equal(parseMessage('{"type":"arena","map":["marsh"]}'), null);
});
test('a concealed player keeps their own velocity while opponents still see none', () => {
  const g = new MatchSimulation();
  for (const id of ['A', 'B']) {
    const p = new Fighter(id, id, 'wanderer');
    p.ready = p.connected = true;
    g.players.set(id, p);
  }
  g.start();
  const body = g.players.get('A')!.body;
  Object.assign(body, { vx: 290, vy: -120 });
  // No shipped bush hides players today, so make one cover this fighter.
  const cover = { x: body.x - 400, y: body.y - 400, width: 800, height: 800 },
    bushes = tacticsFor(g.map).bushes,
    original = { ...bushes[0] };
  Object.assign(bushes[0], { hiding: true, canopy: cover, zone: cover });
  try {
    for (const [own, other] of [
      [g.snapshot('R', true, 'A', 6, 'A'), g.snapshot('R', true, 'A', 6, 'B')],
      g.snapshots('R', true, 'A', 6, ['A', 'B']),
    ]) {
      const mine = own.players[0],
        theirs = other.players[0];
      assert.equal(mine.concealed, true);
      assert.deepEqual([mine.vx, mine.vy], [290, -120]);
      assert.deepEqual([theirs.x, theirs.vx, theirs.vy], [null, 0, 0]);
    }
  } finally {
    Object.assign(bushes[0], original);
  }
});
test('a target defeated inside Mystic Prison is not counted as an escape', () => {
  const combat = new CharacterCombat('wizard'),
    skill = new Signatures(combat),
    target = combat.targets[0];
  target.health = 4;
  const feet = { x: target.x + target.width / 2, y: target.y + target.height },
    ctx = {
      body: { x: feet.x - 114, y: feet.y - 60, width: 28, height: 60 },
      walls: [],
      canAct: true,
    };
  assert.equal(skill.request(feet, ctx), true);
  for (let n = 0; n < 75; n++) {
    combat.advance(1000 / 30, feet, []);
    skill.advance(ctx);
  }
  assert.equal(target.health, 0);
  assert.equal(target.escaped, 0);
});
