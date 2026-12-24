import { test } from 'node:test';
import assert from 'node:assert/strict';
import { masteryBlank, parseMastery, advanceMastery, masteryBadges } from '../src/mastery.ts';
test('versioned mastery save round-trips and rejects corruption/future versions', () => {
  const s = advanceMastery(masteryBlank(), 'fire', { hits: 3, skillHits: 2, air: true });
  assert.deepEqual(parseMastery(JSON.stringify(s)), s);
  assert.equal(parseMastery('{'), null);
  assert.equal(parseMastery('{"version":999,"tracks":{}}'), null);
});
test('Mage tracks are independent; invalid and repeated idle events never inflate progression', () => {
  const s = advanceMastery(masteryBlank(), 'wizard', { hits: NaN, casts: -8 });
  assert.deepEqual(s, masteryBlank());
  const a = advanceMastery(s, 'wizard', { hits: 10, skillHits: 3, air: true });
  assert.equal(masteryBadges('wizard', a.tracks.wizard).filter((b) => b.done).length, 3);
  assert.deepEqual(a.tracks.fire, s.tracks.fire);
  assert.equal(s.tracks.wizard.hits, 0);
});
test('Wanderer title uses successful phases; other signature titles require actual target hits', () => {
  const s = advanceMastery(masteryBlank(), 'wanderer', { casts: 3 });
  assert.equal(masteryBadges('wanderer', s.tracks.wanderer)[2].done, true);
  const f = advanceMastery(s, 'fire', { casts: 100 });
  assert.equal(masteryBadges('fire', f.tracks.fire)[2].done, false);
});
