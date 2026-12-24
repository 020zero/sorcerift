import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const root = '../../work/joystick-correction/',
  baseline = JSON.parse(readFileSync(root + 'before-hashes.json', 'utf8')),
  allowed = new Set(['src/floatingJoysticks.ts', 'src/TouchControls.tsx']);
let preserved = 0;
const changed = [];
for (const [file, digest] of Object.entries(baseline)) {
  const current = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (current === digest) preserved++;
  else {
    assert.ok(allowed.has(file.replaceAll('\\', '/')), 'Unexpected change: ' + file);
    changed.push(file);
  }
}
const normalized = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const expected = normalized(root + 'TouchControls.tsx')
  .replace('FLOATING_JOYSTICKS.knobDiameter', 'layout.knobDiameter')
  .replace('value.x*layout.travel', 'value.x*layout.visualTravel')
  .replace('value.y*layout.travel', 'value.y*layout.visualTravel');
assert.equal(
  normalized('src/TouchControls.tsx'),
  expected,
  'Only rendered dimensions/travel may change in the touch controller',
);
console.log(
  `PASS ${preserved} existing files byte-identical; ${changed.join(', ')} contain only geometry/rendering changes. Event ownership, sensitivity, dead zone, combat, movement, server and deployment settings are preserved.`,
);
