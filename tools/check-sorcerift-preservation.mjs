import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const baseline = '../../work/sorcerift',
  read = (p) => readFileSync(p, 'utf8').replaceAll('\r\n', '\n');
const hashes = JSON.parse(read(baseline + '/before-hashes.json'));
const presentation = new Set([
  'src/App.tsx',
  'src/online/OnlineApp.tsx',
  'src/main.tsx',
  'index.html',
  'public/mobile-review.html',
]);
let unchanged = 0;
for (const [file, hash] of Object.entries(hashes)) {
  if (presentation.has(file)) continue;
  if (['src/game/Arena.ts', 'src/online/OnlineScene.ts'].includes(file)) {
    assert.equal(
      read(file),
      read(baseline + '/before/' + file).replaceAll('Project Strike', 'SORCERIFT'),
    );
    continue;
  }
  assert.equal(
    createHash('sha256').update(readFileSync(file)).digest('hex'),
    hash,
    file + ' changed',
  );
  unchanged++;
}
const app = read('src/App.tsx'),
  before = read(baseline + '/before/src/App.tsx');
for (const key of ['strike.map', 'strike.character', 'strike.reduced', 'strike.aimSensitivity'])
  assert.ok(app.includes(key));
const events = (s) => s.match(/(?:onClick|onChange|onAbility|onInput|onJump)=\{[^}]*\}/g);
assert.deepEqual(events(app), events(before), 'Practice event bindings changed');
assert.ok(!/Project Strike|PROJECT STRIKE|PROJECT<br\/>/.test(app));
assert.ok(!/localhost|127\.0\.0\.1/.test(read('wrangler.production.jsonc')));
const prod = JSON.parse(read('wrangler.production.jsonc')),
  local = JSON.parse(read('wrangler.jsonc'));
assert.deepEqual(prod.durable_objects, local.durable_objects);
assert.deepEqual(prod.migrations, local.migrations);
assert.equal(prod.vars.ALLOWED_ORIGINS, '');
console.log(
  `PASS ${unchanged} existing files byte-identical; Arena/OnlineScene change only accessible brand text; controls, room/storage identifiers, combat, health, geometry and networking are preserved. Production configuration has no localhost origins.`,
);
