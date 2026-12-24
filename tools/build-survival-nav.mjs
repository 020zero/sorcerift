import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const maps = {};
for (const map of ['skywood', 'marsh', 'citadel']) {
  const run = spawnSync(
    process.execPath,
    ['--experimental-strip-types', 'tools/verify-expanded-arena.mjs', map, '--cover'],
    { stdio: 'inherit' },
  );
  if (run.status !== 0) process.exit(run.status ?? 1);
  maps[map] = JSON.parse(readFileSync('tests/arena-routes/' + map + '-cover.json', 'utf8')).edges;
}
writeFileSync('src/survival/navigation.json', JSON.stringify(maps));
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
writeFileSync(
  'src/survival/navigation-meta.json',
  JSON.stringify(
    {
      layout: sha('src/game/arena-layout.json'),
      cover: sha('src/game/tactical-layout.json'),
      source: 'Verified real run/double-jump solver edges with native cover',
    },
    null,
    2,
  ),
);
