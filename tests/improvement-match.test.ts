import { SPAWNS } from '../src/game/config.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MatchSimulation, Fighter } from '../src/online/simulation.ts';
import { parseMessage } from '../src/online/protocol.ts';
import { CharacterCombat } from '../src/game/uniqueCombat.ts';
function room() {
  const g = new MatchSimulation();
  for (const id of ['a', 'b']) {
    const p = new Fighter(id, id, 'wanderer');
    p.connected = p.ready = true;
    g.players.set(id, p);
  }
  return g;
}
test('countdown freezes movement, damage clocks, abilities and buffered input until combat starts', () => {
  const g = room();
  assert.ok(g.start(3000));
  const p = g.players.get('a')!,
    x = p.body.x;
  g.input('a', { seq: 1, move: 1, angle: 0, fire: true, jump: 1, ability: { x: 1000, y: 500 } });
  for (let n = 0; n < 90; n++) g.advance(1000 / 30);
  assert.equal(g.now, 0);
  assert.equal(p.body.x, x);
  assert.equal(p.combat.shots, 0);
  assert.equal(p.signature.casts, 0);
  assert.equal(p.body.jumps.remaining, 2);
  assert.equal(g.snapshot('C', true, 'a', 4, 'a').remainingMs, g.durationMs);
  g.advance();
  assert.equal(p.body.x, x);
  assert.equal(p.combat.shots, 0);
  g.input('a', { seq: 2, move: 1, angle: 0, fire: false, jump: 1 });
  g.advance();
  assert.ok(p.body.x > x);
});
test('finished match reopens only a lobby; next match resets scores, counters and readiness', () => {
  const g = room();
  g.start();
  const p = g.players.get('a')!;
  p.kills = 4;
  p.combat.damageDealt = 88;
  assert.equal(g.returnToLobby(), false);
  g.phase = 'finished';
  assert.ok(g.returnToLobby());
  assert.ok([...g.players.values()].every((p) => !p.ready));
  assert.equal(g.start(), false);
  for (const p of g.players.values()) p.ready = true;
  assert.ok(g.start(3000));
  assert.equal(p.kills, 0);
  assert.equal(p.combat.damageDealt, 0);
});
test('tracked damage counts applied health only; signature and direct target hits are separate', () => {
  const c = new CharacterCombat('wizard'),
    t = c.targets[0];
  c.damage(t, 80, 'basic');
  c.damage(t, 50, 'prison');
  c.damage(t, 50, 'basic');
  assert.equal(c.damageDealt, 100);
  assert.equal(c.basicHits, 1);
  assert.equal(c.signatureHits, 1);
  c.resetLife();
  assert.equal(c.damageDealt, 100);
  c.reset();
  assert.equal(c.damageDealt, 0);
});
test('countdown, damage counters and return state survive checkpoint restoration', () => {
  const g = room();
  g.start(3000);
  g.advance();
  g.players.get('a')!.combat.damageDealt = 42;
  const restored = MatchSimulation.restore(g.save());
  assert.equal(restored.now, g.now);
  assert.equal(restored.players.get('a')!.combat.damageDealt, 42);
  assert.equal(restored.snapshot('C', true, 'a', 4, 'a').countdownMs, -g.now);
});
test('round-length messages accept exactly the supported numbers; extra keys are rejected', () => {
  for (const seconds of [90, 120, 180])
    assert.ok(parseMessage(JSON.stringify({ type: 'duration', seconds })));
  for (const seconds of [15, 999, '90', null])
    assert.equal(parseMessage(JSON.stringify({ type: 'duration', seconds })), null);
  assert.equal(parseMessage('{"type":"rematch","admin":true}'), null);
  assert.ok(parseMessage('{"type":"rematch"}'));
});

test('countdown preserves the original indexed initial spawn positions', () => {
  const g = room();
  g.start(3000);
  assert.equal(g.players.get('a')!.body.x, SPAWNS[0].x - 14);
  assert.equal(g.players.get('b')!.body.x, SPAWNS[1].x - 14);
});

test('pre-match snapshots never expose negative animation frames', () => {
  const g = room();
  g.start(3000);
  for (let n = 0; n < 90; n++) {
    const s = g.snapshot('C', true, 'a', 4, 'a');
    assert.ok(s.players.every((p) => p.frame >= 0));
    g.advance();
  }
});
