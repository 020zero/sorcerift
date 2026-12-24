import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { RIFT_ART, RIFT_THEMES, cliffPlan } from '../src/game/riftArt.ts';
import { runtimeEnvironmentFiles, ENVIRONMENTS } from '../src/game/environmentAssets.ts';
import { runtimeTacticalIds } from '../src/game/tacticalAssets.ts';
import { TACTICAL_LAYOUTS } from '../src/game/tactics.ts';
import { PLATFORMS } from '../src/game/config.ts';
test('rift artwork has recorded provenance, checked dimensions and exact deployed hashes', () => {
  for (const a of Object.values(RIFT_ART)) {
    assert.equal(a.technical_checks_passed, true);
    assert.ok(a.source);
    assert.ok(a.rights);
    assert.ok(a.width > 0 && a.height > 0);
    assert.equal(
      createHash('sha256')
        .update(readFileSync(new URL('../public/' + a.file, import.meta.url)))
        .digest('hex'),
      a.sha256,
    );
  }
  assert.equal(RIFT_ART['blossom-tree'].transparent, true);
  assert.equal(RIFT_ART['blossom-bush'].transparent, true);
});
test('all three palettes share the menu art family and decorative cliffs fit existing walkways', () => {
  assert.deepEqual(Object.keys(RIFT_THEMES), ['skywood', 'marsh', 'citadel']);
  for (const p of PLATFORMS) {
    const before = JSON.stringify(p),
      plan = cliffPlan(p, PLATFORMS);
    assert.ok(plan.count >= 1);
    assert.ok(Math.abs(plan.width * plan.count - p.width) < 0.001);
    assert.ok(
      (RIFT_ART.island.height - RIFT_ART.island.surfaceY) * plan.scale <= plan.depth + 0.001,
    );
    assert.ok(plan.depth <= 175);
    assert.equal(JSON.stringify(p), before);
  }
});
test('superseded skies and trees stay unloaded; native Citadel architecture is explicitly retained', () => {
  for (const id of ['skywood', 'marsh', 'citadel'] as const) {
    const files = runtimeEnvironmentFiles(id),
      p = ENVIRONMENTS[id];
    for (const b of p.backgrounds) assert.equal(files.includes(b.file), false);
    for (const a of p.props.filter((a) => a.role === 'tree'))
      assert.equal(files.includes(a.file), false);
    for (const a of p.props.filter((a) => a.role === 'building'))
      assert.equal(files.includes(a.file), id === 'citadel');
    assert.ok(files.includes('terrain.png'));
    if (p.animation) assert.ok(files.includes(p.animation.file));
  }
});
test('every original solid-cover image stays in the runtime loader after cosmetic foliage replacement', () => {
  for (const layout of Object.values(TACTICAL_LAYOUTS))
    for (const c of layout.covers) assert.ok((runtimeTacticalIds as string[]).includes(c.asset));
  assert.equal(new Set(runtimeTacticalIds).size, runtimeTacticalIds.length);
});
