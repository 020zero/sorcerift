import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

// Some licensed art cannot be redistributed, so a fresh clone has none of it, or only the
// stand-ins from `npm run assets:placeholder`. Tests that audit the originals run once
// `npm run assets:local` has restored them.
const root = new URL('../', import.meta.url);
const { files } = JSON.parse(readFileSync(new URL('local-assets.json', root), 'utf8')) as {
  files: { path: string; sha256: string }[];
};
// One original is enough: a partial restore then runs the tests and fails loudly.
const restored = files.some(({ path, sha256 }) => {
  const url = new URL(path, root);
  return existsSync(url) && createHash('sha256').update(readFileSync(url)).digest('hex') === sha256;
});

export const needsLocalArt = { skip: !restored && 'licensed art is not in this checkout' };
