import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JumpController } from '../src/game/jump.ts';

test('ground jump and one air jump exhaust the pair; no third jump while airborne', () => {
  const j = new JumpController();
  assert.ok(j.advance(16, true, true));
  assert.equal(j.remaining, 1);
  assert.equal(j.advance(100, false, false), false);
  assert.ok(j.advance(16, false, true));
  assert.equal(j.remaining, 0);
  for (let i = 0; i < 20; i++) assert.equal(j.advance(16, false, true), false);
});
test('landing restores both jumps, including a jump buffered just before landing', () => {
  const j = new JumpController();
  j.advance(16, true, true);
  j.advance(16, false, true);
  assert.equal(j.advance(16, false, true), false);
  assert.ok(j.advance(30, true, false));
  assert.equal(j.remaining, 1);
  assert.ok(j.advance(16, false, true));
  assert.equal(j.remaining, 0);
  j.advance(16, true, false);
  assert.equal(j.remaining, 2);
});
test('a held jump produces no automatic air jump', () => {
  const j = new JumpController();
  j.advance(16, true, true);
  for (let i = 0; i < 50; i++) assert.equal(j.advance(16, false, false), false);
  assert.equal(j.remaining, 1);
});
test('coyote jump still allows exactly one subsequent air jump', () => {
  const j = new JumpController();
  j.advance(16, true, false);
  assert.ok(j.advance(80, false, true));
  assert.equal(j.remaining, 1);
  assert.ok(j.advance(16, false, true));
  assert.equal(j.advance(16, false, true), false);
});
test('walking off beyond coyote time permits only the air jump', () => {
  const j = new JumpController();
  j.advance(16, true, false);
  j.advance(101, false, false);
  assert.equal(j.remaining, 1);
  assert.ok(j.advance(16, false, true));
  assert.equal(j.remaining, 0);
  assert.equal(j.advance(16, false, true), false);
});
test('expired buffered third jump cannot launch after a much later landing', () => {
  const j = new JumpController();
  j.advance(16, true, true);
  j.advance(16, false, true);
  j.advance(16, false, true);
  j.advance(121, false, false);
  assert.equal(j.advance(16, true, false), false);
  assert.equal(j.remaining, 2);
});
test('pause clears a pending jump; restart and respawn restore the pair', () => {
  const j = new JumpController();
  j.advance(16, true, true);
  j.advance(16, false, true);
  j.advance(16, false, true);
  j.clearBuffer();
  assert.equal(j.advance(16, true, false), false);
  j.advance(16, true, true);
  j.advance(16, false, true);
  j.reset();
  assert.equal(j.remaining, 2);
  assert.ok(j.advance(16, true, true));
});
