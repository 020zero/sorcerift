import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
import ts from 'typescript';
const w = path.resolve('../../work/aim-fire'),
  hash = (s) => createHash('sha256').update(s).digest('hex'),
  prior = JSON.parse(readFileSync(path.join(w, 'protected.json'), 'utf8'));
const wrapperScript = (f) => readFileSync(f, 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
assert.equal(
  wrapperScript('public/mobile-review.html'),
  wrapperScript(path.join(w, 'before/public/mobile-review.html')),
  'Review resize/orientation logic changed',
);
for (const [file, h] of Object.entries(prior)) {
  if (file === 'src/game/Arena.ts') {
    const original = readFileSync(path.join(w, 'before', file), 'utf8').replaceAll('\r\n', '\n'),
      current = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
    const old =
        'const a=this.combat.action?.angle??this.aimAngle,dx=Math.cos(a),dy=Math.sin(a),zoom=this.cameras.main.zoom;',
      updated =
        "const a=this.aimSource==='stick'&&this.stickAimAngle!==null?this.aimAngle:(this.combat.action?.angle??this.aimAngle),dx=Math.cos(a),dy=Math.sin(a),zoom=this.cameras.main.zoom;";
    assert.equal(current.split(updated).length, 2);
    assert.equal(
      current.replace(updated, old),
      original,
      'Arena changes exceed the single reticle-rendering expression',
    );
  } else assert.equal(hash(readFileSync(file)), h, 'Protected gameplay/art changed: ' + file);
}
for (const folder of ['src/game', 'public/art']) {
  const walk = (d) =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name).replaceAll('\\', '/')],
    );
  assert.deepEqual(
    walk(folder).sort(),
    Object.keys(prior)
      .filter((f) => f.startsWith(folder + '/'))
      .sort(),
  );
}
for (const file of ['package.json', 'package-lock.json']) {
  const old = JSON.parse(readFileSync(path.join(w, 'before', file), 'utf8')),
    now = JSON.parse(readFileSync(file, 'utf8'));
  old.version = now.version;
  if (old.packages) old.packages[''].version = now.packages[''].version;
  assert.deepEqual(now, old, 'Dependencies or package scripts changed');
}
function events(file) {
  const s = readFileSync(file, 'utf8'),
    t = ts.createSourceFile(file, s, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX),
    result = [];
  function visit(n) {
    if (ts.isJsxAttribute(n) && /^on[A-Z]/.test(n.name.getText(t))) {
      const key = n.name.getText(t),
        value = n.initializer?.getText(t);
      if (key !== 'onAttack' && !value?.includes('setStickSensitivity')) result.push([key, value]);
    }
    ts.forEachChild(n, visit);
  }
  visit(t);
  return result;
}
for (const file of ['src/App.tsx', 'src/MageSelection.tsx', 'src/MapSelection.tsx'])
  assert.deepEqual(
    events(file),
    events(path.join(w, 'before', file)),
    'Existing menu/desktop/selection binding changed: ' + file,
  );
console.log(
  `PASS ${Object.keys(prior).length - 1} exact protected hashes; Arena differs only in the live reticle expression; original App/selection bindings and dependencies preserved.`,
);
