import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { MAP_IDS, MAPS, getMapId } from '../src/game/maps.ts';
import {
  WORLD,
  SPAWNS,
  platformsFor,
  spawnsFor,
  MOVEMENT,
  ARENA_FLOOR_Y,
  ARENA_CENTER_X,
} from '../src/game/config.ts';
import { HEALTH_PICKUP } from '../src/game/pickup.ts';
import { TARGET } from '../src/game/combat.ts';
import { needsLocalArt } from './local-art.ts';
const manifest = JSON.parse(
  readFileSync(new URL('../public/art/environments/manifest.json', import.meta.url), 'utf8'),
);
test('A is the default; approved B/C are separate selectable map IDs', () => {
  assert.deepEqual(MAP_IDS, ['skywood', 'marsh', 'citadel']);
  for (const id of MAP_IDS) assert.equal(getMapId(id), id);
  for (const value of [null, undefined, '', 'ranger', 'brawler', 'constructor', '__proto__'])
    assert.equal(getMapId(value), 'skywood');
  assert.equal(MAPS.skywood.label, 'A · MAIN ARENA');
});
test('expanded surfaces remain broad, inside bounds and independent of theme artwork', () => {
  assert.deepEqual(WORLD, { width: 4608, height: 1792, gravity: 1450 });
  for (const map of MAP_IDS) {
    const surfaces = platformsFor(map);
    assert.ok(surfaces.length >= 20);
    assert.equal(new Set(surfaces.map((p) => p.id)).size, surfaces.length);
    for (const p of surfaces) {
      assert.ok(p.width >= 128 && p.height >= 32);
      assert.ok(p.x >= 110 && p.x + p.width <= WORLD.width - 110);
      assert.ok(p.y >= 0 && p.y + p.height < WORLD.height);
    }
  }
  for (const id of MAP_IDS)
    assert.equal(Object.hasOwn(manifest.environments[id], 'platforms'), false);
});
test('spawn headroom preserves the first jump without an immediate overhead hit', () => {
  const jumpHeight = MOVEMENT.jumpSpeed ** 2 / (2 * WORLD.gravity);
  for (const map of MAP_IDS)
    for (const spawn of spawnsFor(map)) {
      const PLATFORMS = platformsFor(map);
      assert.ok(
        PLATFORMS.some(
          (p) => p.y === spawn.y && spawn.x - 14 >= p.x && spawn.x + 14 <= p.x + p.width,
        ),
      );
      assert.equal(
        PLATFORMS.some(
          (p) =>
            p.y < spawn.y &&
            p.x < spawn.x + 14 &&
            p.x + p.width > spawn.x - 14 &&
            p.y + p.height > spawn.y - 60 - jumpHeight,
        ),
        false,
      );
    }
});
test('the one shared pack and target keep their relative placement and timing', () => {
  assert.equal(HEALTH_PICKUP.x + 20, ARENA_CENTER_X);
  assert.equal(HEALTH_PICKUP.y + 40, ARENA_FLOOR_Y);
  assert.equal(TARGET.x + TARGET.width / 2 - (HEALTH_PICKUP.x + 20), 96);
  assert.equal(ARENA_CENTER_X - SPAWNS[0].x, SPAWNS[1].x - ARENA_CENTER_X);
});
test('all three exact approved archives are available, distinct and commercially licensed', () => {
  const archiveHashes = new Set<string>();
  for (const id of MAP_IDS) {
    const p = manifest.environments[id];
    assert.equal(p.available, true);
    assert.equal(p.cost, 0);
    assert.equal(p.licence.commercial, true);
    assert.equal(p.licence.modification, true);
    assert.match(p.archiveSha256, /^[a-f0-9]{64}$/);
    archiveHashes.add(p.archiveSha256);
  }
  assert.equal(archiveHashes.size, 3);
  assert.equal(manifest.environments.citadel.licence.name, 'CC0 1.0 Universal');
});
test(
  'used PNGs match preparation hashes and native atlas/animation dimensions',
  needsLocalArt,
  () => {
    let count = 0;
    for (const id of MAP_IDS) {
      const p = manifest.environments[id],
        root = new URL(`../public/art/environments/${id}/`, import.meta.url);
      for (const [file, hash] of Object.entries(p.files)) {
        assert.ok(file.endsWith('.png'));
        const bytes = readFileSync(new URL(file, root));
        assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
        count++;
      }
      const atlas = readFileSync(new URL('terrain.png', root));
      assert.equal(atlas.readUInt32BE(16), p.tileSize * 3);
      assert.equal(atlas.readUInt32BE(20), p.tileSize);
      if (p.animation) {
        const a = p.animation,
          bytes = readFileSync(new URL(a.file, root));
        assert.equal(bytes.readUInt32BE(16), a.width * a.frames);
        assert.equal(bytes.readUInt32BE(20), a.height);
      }
      assert.deepEqual(readdirSync(root).sort(), Object.keys(p.files).sort());
    }
    assert.equal(count, 32);
  },
);
test('Skywood floating crystal follows its six original 150ms animation cells', () => {
  const a = manifest.environments.skywood.animation;
  assert.equal(a.frames, 6);
  assert.equal(a.width, 160);
  assert.equal(a.height, 128);
  assert.equal(a.fps, 1000 / 150);
});
