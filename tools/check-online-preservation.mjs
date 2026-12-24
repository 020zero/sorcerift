import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
const root = process.cwd(),
  baseline = path.resolve('../../work/online/before'),
  hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const files = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
let source = 0,
  art = 0;
for (const p of files(path.join(baseline, 'src'))) {
  const relative = path.relative(baseline, p);
  if (relative.replaceAll('\\', '/') === 'src/App.tsx') continue;
  assert.equal(hash(path.join(root, relative)), hash(p), relative + ' changed');
  source++;
}
const prior = JSON.parse(readFileSync('../../work/aim-fire/protected.json', 'utf8'));
for (const [name, expected] of Object.entries(prior))
  if (name.startsWith('public/art/')) {
    assert.equal(hash(name), expected, name + ' changed');
    art++;
  }
const old = readFileSync(path.join(baseline, 'src/App.tsx'), 'utf8').replaceAll('\r\n', '\n');
let current = readFileSync('src/App.tsx', 'utf8').replaceAll('\r\n', '\n');
current = current.replace("import {OnlineApp} from './online/OnlineApp';\n", '');
current = current.replace(
  /export function App\(\)\{[\s\S]*?function PracticeApp\(\{onOnline\}:\{onOnline:\(\)=>void\}\)\{/,
  'export function App(){',
);
current = current
  .replace("type Modal='help'|'settings'|null;", "type Modal='help'|'settings'|'online'|null;")
  .replace('onClick={onOnline}', "onClick={()=>setModal('online')}")
  .replace('v0.19.0 / PRACTICE + ONLINE', 'v0.18.0 / TWIN-STICK COMBAT')
  .replace(
    'Choose Online from the main menu to join a room.',
    'This build has no multiplayer connection. Practice lets you explore the arena now.',
  );
assert.equal(
  current,
  old,
  'Practice App differs beyond the Online entry wrapper, menu action and version/readout whitelist',
);
const before = JSON.parse(readFileSync(path.join(baseline, 'package.json'), 'utf8')),
  after = JSON.parse(readFileSync('package.json', 'utf8'));
assert.deepEqual(after.dependencies, before.dependencies);
assert.equal(after.overrides.esbuild, before.overrides.esbuild);
console.log(
  `PASS ${source} existing source files and ${art} artwork files are byte-identical; Practice App differs only at the Online entry/version whitelist; runtime dependencies and Vite esbuild override preserved.`,
);
