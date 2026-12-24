import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  tacticsFor,
  coverPartsFor,
  concealmentFor,
  MAGE_VISIBILITY,
  type CoverPart,
  type BushZone,
} from '../src/game/tactics.ts';
import { TARGET } from '../src/game/combat.ts';
import { CharacterCombat as MageCombat } from '../src/game/uniqueCombat.ts';
import { platformsFor, spawnsFor, WORLD, RULES } from '../src/game/config.ts';
import { MAP_IDS } from '../src/game/maps.ts';
import { needsLocalArt } from './local-art.ts';
const legacyBushes: Record<string, { bushes: BushZone[] }> = JSON.parse(
  readFileSync(
    new URL(
      '../archive/complete-concealment-v0.15.1/src/game/tactical-layout.json',
      import.meta.url,
    ),
    'utf8',
  ),
).maps;
const manifest = JSON.parse(
  readFileSync(new URL('../public/art/tactics/manifest.json', import.meta.url), 'utf8'),
);
const hash = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const intersects = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
test('jump controller and combat rules are preserved while the three arena geometries expand', () => {
  assert.equal(
    hash(readFileSync(new URL('../src/game/jump.ts', import.meta.url))),
    hash(
      readFileSync(
        new URL('../archive/complete-concealment-v0.15.1/src/game/jump.ts', import.meta.url),
      ),
    ),
  );
  assert.equal(RULES.maxHealth, 100);
  assert.equal(RULES.pickupRespawnMs, 25000);
  assert.equal(new Set(MAP_IDS.map((m) => JSON.stringify(platformsFor(m)))).size, 3);
});
test('all three arenas retain balanced native cover, sparse decorative foliage and clear spawns', () => {
  for (const map of MAP_IDS) {
    const data = tacticsFor(map),
      surfaces = platformsFor(map);
    assert.equal(data.bushes.length, 8);
    assert.equal(data.covers.length, 8);
    assert.equal(data.covers.filter((c) => c.x + c.width / 2 < WORLD.width / 2).length, 4);
    for (const c of data.covers) {
      const floor = surfaces.find((p) => p.id === c.platformId)!;
      assert.ok(c.x >= floor.x + 28 && c.x + c.width <= floor.x + floor.width - 28);
      assert.ok(Math.abs(c.y + c.height - floor.y) < 0.01);
      assert.ok(c.height <= 80);
      assert.ok(c.parts.length > 0);
      for (const spawn of spawnsFor(map))
        assert.equal(
          intersects(c, { x: spawn.x - 35, y: spawn.y - 80, width: 70, height: 80 }),
          false,
        );
      assert.equal(
        surfaces.some(
          (p) =>
            p.y < floor.y &&
            intersects(c, { x: p.x - 14, y: p.y - 60, width: p.width + 28, height: p.height + 60 }),
        ),
        false,
        'cover must not squeeze a Mage beneath a physical ceiling',
      );
    }
    for (const b of data.bushes) {
      assert.ok(b.zone.width > 0 && b.zone.height > 0);
      assert.equal(b.hiding, false);
      assert.equal(b.canopy, null);
      assert.equal(b.sprites.length, 1);
      assert.ok(surfaces.some((p) => p.id === b.platformId && p.y === b.sprites[0].y));
    }
  }
});

test('cover collision parts are contained in their visible objects; bushes are separate non-solid data', () => {
  for (const map of MAP_IDS) {
    const data = tacticsFor(map);
    for (const c of data.covers)
      for (const p of c.parts) {
        assert.equal(p.coverId, c.id);
        assert.ok(
          p.x >= c.x - 0.01 &&
            p.y >= c.y - 0.01 &&
            p.x + p.width <= c.x + c.width + 0.01 &&
            p.y + p.height <= c.y + c.height + 0.01,
        );
        assert.ok(p.width > 0 && p.height > 0);
      }
    assert.equal(
      coverPartsFor(map).length,
      data.covers.reduce((n, c) => n + c.parts.length, 0),
    );
    for (const b of data.bushes) assert.equal(Object.hasOwn(b, 'parts'), false);
  }
});
test('dense hiding uses full art bounds and a deep foot zone, never partial alpha', () => {
  for (const map of MAP_IDS) {
    const b = legacyBushes[map].bushes.find((b) => b.variant === 'leafy')!,
      x = b.sprites[0].x,
      ground = b.sprites[0].y,
      inside = { x: x - 14, y: ground - 60, width: 28, height: 60 };
    for (const envelope of Object.values(MAGE_VISIBILITY.characters)) {
      const hidden = concealmentFor(inside, [b], envelope);
      assert.equal(hidden.concealed, true);
      assert.equal(hidden.zoneId, b.id);
      assert.equal(hidden.alpha, 0);
      assert.equal(
        concealmentFor({ ...inside, y: inside.y - 1e-10 }, [b], envelope).alpha,
        0,
        'fractional floor contact must not reveal a fully covered pose',
      );
      assert.equal(
        concealmentFor({ ...inside, x: b.zone.x - 27 }, [b], envelope).alpha,
        1,
        'grazing the edge must not hide',
      );
      assert.equal(
        concealmentFor({ ...inside, x: b.zone.x + b.zone.width + 1 }, [b], envelope).alpha,
        1,
      );
      assert.equal(
        concealmentFor({ ...inside, y: inside.y - 20 }, [b], envelope).alpha,
        1,
        'jumping out of the ground-level zone reveals',
      );
      assert.equal(
        concealmentFor({ ...inside, y: b.canopy!.y - 60 }, [b], envelope).alpha,
        1,
        'standing above foliage cannot hide',
      );
      assert.equal(
        concealmentFor(inside, [b], envelope, true).alpha,
        1,
        'inactive menu never hides the Mage',
      );
    }
    const low = tacticsFor(map).bushes.find((b) => !b.hiding)!;
    assert.equal(
      concealmentFor(
        { x: low.sprites[0].x - 14, y: low.sprites[0].y - 60, width: 28, height: 60 },
        [low],
      ).alpha,
      1,
    );
  }
});
test(
  'all measured native character frames and both facings fit fixed art envelopes',
  needsLocalArt,
  () => {
    for (const mage of Object.values(MAGE_VISIBILITY.characters)) {
      assert.ok(mage.frames.length > 0);
      assert.deepEqual(
        new Set(mage.frames.map((f) => f.clip)),
        new Set(['idle', 'run', 'jump', 'fall', 'cast', 'hurt', 'death']),
      );
      for (const f of mage.frames) {
        assert.equal(hash(readFileSync(new URL('../public/' + f.path, import.meta.url))), f.sha256);
        for (const flip of [false, true]) {
          const left = flip ? -f.right : f.left,
            right = flip ? -f.left : f.right;
          assert.ok(
            left >= mage.left &&
              right <= mage.right &&
              f.top >= mage.top &&
              f.bottom <= mage.bottom,
          );
        }
      }
    }
  },
);
test('changing pose dimensions cannot flicker concealment; an oversized sprite is rejected', () => {
  const b = legacyBushes.skywood.bushes.find((b) => b.hiding)!,
    body = { x: b.sprites[0].x - 14, y: b.sprites[0].y - 60, width: 28, height: 60 };
  for (const mage of Object.values(MAGE_VISIBILITY.characters))
    for (const frame of mage.frames)
      assert.equal(concealmentFor(body, [b], mage).alpha, 0, frame.clip);
  assert.equal(
    concealmentFor(body, [b], { left: -150, top: -150, right: 150, bottom: 0 }).alpha,
    1,
    'a body-sized zone alone cannot hide oversized art',
  );
});
test(
  'every tactical PNG has verified source provenance, permission and native dimensions',
  needsLocalArt,
  () => {
    const root = new URL('../public/art/tactics/', import.meta.url);
    assert.equal(manifest.cost, 0);
    assert.equal(Object.keys(manifest.assets).length, 15);
    for (const a of Object.values(manifest.assets) as {
      file: string;
      sha256: string;
      width: number;
      height: number;
      licence: { commercial: boolean; modification: boolean };
      source: { url: string; sha256: string };
    }[]) {
      const bytes = readFileSync(new URL(a.file, root));
      assert.equal(hash(bytes), a.sha256);
      assert.equal(bytes.readUInt32BE(16), a.width);
      assert.equal(bytes.readUInt32BE(20), a.height);
      assert.equal(a.licence.commercial, true);
      assert.equal(a.licence.modification, true);
      assert.match(a.source.url, /craftpix.net|ansimuz.itch.io/);
      assert.match(a.source.sha256, /^[a-f0-9]{64}$/);
    }
    assert.equal(readdirSync(root).filter((f) => f.endsWith('.png')).length, 15);
  },
);
const start = { x: TARGET.x - 210, y: TARGET.y + 35 };
const wall = (id = 'stone'): CoverPart => ({
  x: TARGET.x - 80,
  y: start.y - 60,
  width: 8,
  height: 120,
  coverId: id,
});
test('swept collision catches a thin cover wall during a long step and never damages the target behind', () => {
  const c = new MageCombat();
  c.request(0);
  c.advance(800, start, [wall()], true, start);
  assert.equal(c.shots, 1);
  assert.equal(c.hits, 0);
  assert.equal(c.targetHealth, 100);
  assert.equal(c.projectiles.length, 0);
  assert.equal(c.coverHits, 1);
  assert.equal(c.lastCoverImpact?.coverId, 'stone');
  assert.equal(c.impacts[0].kind, 'cover');
  c.advance(300, start, [wall()], true, start);
  assert.equal(c.coverHits, 1, 'one projectile cannot cause repeated cover hits');
});
test('cover tracing uses nearest collision independent of input order, from either direction', () => {
  for (const reverse of [false, true]) {
    const c = new MageCombat(),
      near = wall('near'),
      far = { ...wall('far'), x: TARGET.x - 40 };
    const origin = reverse ? { x: TARGET.x + 160, y: TARGET.y - 120 } : start;
    const blocks = reverse
      ? [
          { ...far, x: TARGET.x + 110, y: origin.y - 20 },
          { ...near, x: TARGET.x + 140, y: origin.y - 20 },
        ]
      : [far, near];
    c.request(reverse ? Math.PI : 0);
    c.advance(900, origin, blocks, true, origin);
    assert.equal(c.lastCoverImpact?.coverId, 'near');
    assert.equal(c.hits, 0);
  }
});
test('staff-tip release cannot shoot through cover when the caster anchor is behind it', () => {
  const c = new MageCombat(),
    w = wall();
  c.request(0);
  c.advance(300, { x: w.x + w.width + 5, y: start.y }, [w], true, { x: w.x - 20, y: start.y });
  assert.equal(c.coverHits, 1);
  assert.equal(c.projectiles.length, 0);
  assert.equal(c.hits, 0);
});
test('foliage alone permits a valid 26-damage hit and the 650ms interval still rejects rapid presses', () => {
  const c = new MageCombat();
  assert.equal(c.request(0), true);
  for (let i = 0; i < 5; i++) assert.equal(c.request(0), false);
  c.advance(649, start, [], true, start);
  assert.equal(c.targetHealth, 74);
  assert.equal(c.request(0), false);
  c.advance(1, start, [], true, start);
  assert.equal(c.request(0), true);
  c.advance(649, start, [], true, start);
  assert.equal(c.targetHealth, 48);
  assert.equal(c.hits, 2);
  assert.equal(c.coverHits, 0);
});
test('each actual cover silhouette stops a standing spell, with an open path above it', () => {
  for (const map of MAP_IDS)
    for (const cover of tacticsFor(map).covers) {
      const dx = TARGET.x - 100 - cover.x,
        dy = 1024 - (cover.y + cover.height),
        parts = cover.parts.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
      const origin = { x: TARGET.x - 200, y: 999 };
      const blocked = new MageCombat();
      blocked.request(0);
      blocked.advance(1000, origin, parts, true, origin);
      assert.equal(blocked.coverHits, 1, `${map}/${cover.id} must block the standing spell`);
      assert.equal(blocked.hits, 0);
      const above = { x: origin.x, y: 1024 - cover.height - 15 };
      const clear = new MageCombat();
      clear.request(0);
      clear.advance(400, above, parts, true, above);
      assert.equal(clear.coverHits, 0, `${map}/${cover.id} must allow spells over its top`);
    }
});
test('spell cover remains solid from above and below even though player jumps ignore native undersides', () => {
  for (const direction of [1, -1]) {
    const w = wall('vertical'),
      origin = { x: w.x + w.width / 2, y: direction > 0 ? w.y - 100 : w.y + w.height + 100 },
      c = new MageCombat();
    c.request((direction * Math.PI) / 2);
    c.advance(800, origin, [w], true, origin);
    assert.equal(c.coverHits, 1);
    assert.equal(c.projectiles.length, 0);
    assert.equal(c.targetHealth, 100);
    assert.equal(c.lastCoverImpact?.coverId, 'vertical');
  }
});

test('active arenas have eight balanced decorative bushes and never conceal opponents', () => {
  for (const map of MAP_IDS)
    for (const b of tacticsFor(map).bushes) {
      assert.equal(b.hiding, false);
      assert.equal(b.canopy, null);
      assert.equal(b.sprites.length, 1);
      for (const envelope of Object.values(MAGE_VISIBILITY.characters))
        assert.equal(
          concealmentFor(
            { x: b.sprites[0].x - 14, y: b.sprites[0].y - 60, width: 28, height: 60 },
            [b],
            envelope,
          ).concealed,
          false,
        );
    }
});
