import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const baseline = JSON.parse(
  readFileSync('../../work/floating-joysticks/before-hashes.json', 'utf8'),
);
const allowed = new Set([
  'src/TouchControls.tsx',
  'src/aimFire.ts',
  'src/main.tsx',
  'public/mobile-review.html',
]);
let preserved = 0;
const changed = [];
for (const [file, digest] of Object.entries(baseline)) {
  const current = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (current !== digest) {
    assert.ok(allowed.has(file.replaceAll('\\', '/')), 'Unexpected gameplay/asset change: ' + file);
    changed.push(file);
  } else preserved++;
}
const prior = JSON.parse(readFileSync('../../work/sorcerift/mcp-repair-game-hashes.json', 'utf8'));
for (const file of [
  'package.json',
  'package-lock.json',
  'wrangler.jsonc',
  'wrangler.production.jsonc',
  'index.html',
])
  assert.equal(
    createHash('sha256').update(readFileSync(file)).digest('hex'),
    prior[file],
    file + ' must remain unchanged',
  );
console.log(
  `PASS ${preserved} existing source/asset files unchanged; edits confined to ${changed.join(', ')}. Combat, physics, arenas, health, server, dependencies and deployment config preserved.`,
);
