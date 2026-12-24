import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const input = process.argv[2];
if (!input) {
  console.error('Usage: npm run assets:local -- <authorized local SORCERIFT checkout>');
  process.exit(1);
}

const checkout = resolve(input);
const root = fileURLToPath(new URL('..', import.meta.url));
const { files } = JSON.parse(
  readFileSync(new URL('../local-assets.json', import.meta.url), 'utf8'),
);
const missing = [];
for (const file of files) {
  try {
    const bytes = readFileSync(resolve(checkout, file.path));
    if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) missing.push(file.path);
  } catch {
    missing.push(file.path);
  }
}
if (missing.length) {
  console.error('Missing or mismatched assets:\n' + missing.join('\n'));
  process.exit(1);
}

for (const file of files) {
  const target = resolve(root, file.path);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(resolve(checkout, file.path), target);
}
console.log('Restored ' + files.length + ' local assets.');
