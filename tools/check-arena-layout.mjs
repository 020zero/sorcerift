import { spawnSync } from 'node:child_process';
for (const map of ['skywood', 'marsh', 'citadel']) {
  const run = spawnSync(
    process.execPath,
    ['--experimental-strip-types', 'tools/verify-expanded-arena.mjs', map, '--cover'],
    { stdio: 'inherit' },
  );
  if (run.status !== 0) process.exit(run.status ?? 1);
}
