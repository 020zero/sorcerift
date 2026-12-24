import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CHARACTERS, MAGE_IDS, getMageId } from '../src/game/characters.ts';
import { needsLocalArt } from './local-art.ts';
test(
  'all shipped Mage sheets retain audited hashes, native slicing and explicit effect provenance',
  needsLocalArt,
  () => {
    const root = new URL('../public/art/mages/', import.meta.url),
      manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));
    assert.equal(manifest.characters.length, 4);
    for (const mage of manifest.characters) {
      assert.equal(mage.licence.commercial, true);
      for (const [file, hash] of Object.entries(mage.files)) {
        const bytes = readFileSync(new URL(`${mage.id}/${file}`, root));
        assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
      }
      for (const spec of Object.values(mage.animations) as {
        path: string;
        width: number;
        height: number;
        sheetFrames: number;
        end: number;
      }[]) {
        const bytes = readFileSync(new URL('../public/' + spec.path, import.meta.url));
        assert.equal(bytes.readUInt32BE(16), spec.width * spec.sheetFrames);
        assert.equal(bytes.readUInt32BE(20), spec.height);
        assert.ok(spec.end < spec.sheetFrames);
      }
    }
    const wizard = manifest.characters.find((p: { id: string }) => p.id === 'wizard');
    assert.equal(wizard.derivedEffects.sourceSha256, wizard.files['Attack2.png']);
    assert.deepEqual(wizard.derivedEffects.projectileFrames, [3, 4, 5]);
    assert.deepEqual(wizard.derivedEffects.impactFrames, [5, 6, 7]);
    assert.equal(wizard.licence.name, 'CC0 1.0 Universal');
    assert.equal(CHARACTERS.wanderer.animations.fall.file, 'Jump.png');
    assert.equal(CHARACTERS.wizard.animations.fall.file, 'Fall.png');
    assert.equal(readdirSync(root).filter((file) => file === 'manifest.json').length, 1);
  },
);
test('saved Mage IDs are validated and old or invalid choices fall back to Wanderer', () => {
  for (const id of MAGE_IDS) assert.equal(getMageId(id), id);
  for (const value of [
    'mage',
    'ranger',
    'brawler',
    'constructor',
    '__proto__',
    '',
    null,
    undefined,
  ])
    assert.equal(getMageId(value), 'wanderer');
});
