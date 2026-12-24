import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { needsLocalArt } from './local-art.ts';
const root = new URL('../public/art/signatures/', import.meta.url),
  hash = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
test('Ansimuz animated effects retain exact original hashes, transparent cell sizes and measured pivots', () => {
  const m = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));
  assert.equal(m.cost, 0);
  assert.equal(m.licence, 'CC0 1.0');
  for (const f of m.files) {
    const b = readFileSync(new URL(f.file, root));
    assert.equal(hash(b), f.sha256);
    assert.equal(b.readUInt32BE(16), f.width * f.frames);
    assert.equal(b.readUInt32BE(20), f.height);
    for (const p of Object.values(f.origins) as { x: number; y: number; bottom: number }[]) {
      assert.ok(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && p.bottom <= 1);
    }
  }
});
test(
  'the new rune is a licensed real four-phase animation, not a static field substitute',
  needsLocalArt,
  () => {
    const m = JSON.parse(readFileSync(new URL('rune-manifest.json', root), 'utf8'));
    assert.equal(m.cost, 0);
    assert.equal(m.creator, 'Mira Forge');
    assert.equal(m.fps, 12);
    for (const [file, h] of Object.entries(m.files)) {
      const b = readFileSync(new URL(file, root));
      assert.equal(hash(b), h);
      assert.equal(b.readUInt32BE(20), 64);
      assert.equal(
        b.readUInt32BE(16),
        128 * m.size.animations[String(file).split('-')[1].split('.')[0]].frames,
      );
    }
    assert.match(
      readFileSync(new URL('MIRA-FORGE-LICENSE.txt', root), 'utf8'),
      /personal or commercial/,
    );
  },
);
