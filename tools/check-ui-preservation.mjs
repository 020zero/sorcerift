import ts from 'typescript';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
const baseline = path.resolve('../../work/ui-overhaul'),
  files = ['src/App.tsx', 'src/TouchControls.tsx', 'src/MageSelection.tsx', 'src/MapSelection.tsx'];
const sha = (s) => createHash('sha256').update(s).digest('hex');
if (!process.argv.includes('--save')) {
  assert.equal(
    sha(readFileSync('src/style.css')),
    sha(readFileSync(path.join(baseline, 'before/src/style.css'))),
    'Original styles/portrait animation keyframes changed',
  );
  assert.equal(
    readFileSync('src/main.tsx', 'utf8')
      .replaceAll('\r\n', '\n')
      .replace("import './ui-theme.css';\n", ''),
    readFileSync(path.join(baseline, 'before/src/main.tsx'), 'utf8').replaceAll('\r\n', '\n'),
    'Application initialization changed',
  );
  const script = (f) => readFileSync(f, 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.equal(
    script('public/mobile-review.html'),
    script(path.join(baseline, 'before/public/mobile-review.html')),
    'Mobile review input/resize code changed',
  );
  const oldPackage = JSON.parse(readFileSync(path.join(baseline, 'before/package.json'), 'utf8')),
    currentPackage = JSON.parse(readFileSync('package.json', 'utf8'));
  oldPackage.version = currentPackage.version;
  assert.deepEqual(currentPackage, oldPackage, 'Package scripts/dependencies changed');
  const oldLock = JSON.parse(readFileSync(path.join(baseline, 'before/package-lock.json'), 'utf8')),
    currentLock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  oldLock.version = currentLock.version;
  oldLock.packages[''].version = currentLock.packages[''].version;
  assert.deepEqual(currentLock, oldLock, 'Dependency lock changed');
}
function inspect(file) {
  const source = readFileSync(file, 'utf8'),
    tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX),
    events = [],
    controlled = [],
    logic = [];
  for (const n of tree.statements) {
    if (ts.isFunctionDeclaration(n) && n.body) {
      const result = n.body.statements.find(
        (s) =>
          ts.isReturnStatement(s) &&
          s.expression &&
          (ts.isJsxElement(s.expression) ||
            ts.isJsxSelfClosingElement(s.expression) ||
            ts.isJsxFragment(s.expression)),
      );
      if (result)
        logic.push({
          name: n.name.text,
          prefix: source.slice(n.body.pos, result.pos).replaceAll('\r\n', '\n'),
        });
    } else if (
      !ts.isImportDeclaration(n) &&
      !ts.isInterfaceDeclaration(n) &&
      !ts.isTypeAliasDeclaration(n)
    )
      logic.push(n.getText(tree).replaceAll('\r\n', '\n'));
  }
  function visit(n) {
    if (ts.isJsxAttribute(n)) {
      const key = n.name.getText(tree),
        value = n.initializer?.getText(tree).replaceAll('\r\n', '\n') ?? '';
      if (/^on[A-Z]/.test(key)) events.push([key, value]);
      if (['disabled', 'checked', 'value', 'aria-pressed', 'style'].includes(key))
        controlled.push([key, value]);
    }
    ts.forEachChild(n, visit);
  }
  visit(tree);
  return { events, controlled, logic };
}
const snapshot = Object.fromEntries(files.map((f) => [f, inspect(f)]));
if (process.argv.includes('--save')) {
  writeFileSync(path.join(baseline, 'handlers.json'), JSON.stringify(snapshot, null, 2));
  console.log('Saved handler, state, lifecycle and controlled-value fingerprints.');
} else {
  const prior = JSON.parse(readFileSync(path.join(baseline, 'handlers.json'), 'utf8'));
  for (const f of files)
    assert.deepEqual(snapshot[f], prior[f], `Functional JSX/handler/state changed: ${f}`);
  const protectedFiles = JSON.parse(readFileSync(path.join(baseline, 'protected.json'), 'utf8'));
  for (const [f, h] of Object.entries(protectedFiles))
    assert.equal(sha(readFileSync(f)), h, `Protected file changed: ${f}`);
  for (const dir of ['src/game', 'public/art']) {
    const visit = (d) =>
      readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory()
          ? visit(path.join(d, e.name))
          : [path.join(d, e.name).replaceAll('\\', '/')],
      );
    assert.deepEqual(
      visit(dir).sort(),
      Object.keys(protectedFiles)
        .filter((f) => f.startsWith(dir + '/'))
        .sort(),
      `Protected file inventory changed: ${dir}`,
    );
  }
  console.log(
    `PASS ${Object.keys(protectedFiles).length} protected hashes and exact UI event/state/controlled-value fingerprints match.`,
  );
}
