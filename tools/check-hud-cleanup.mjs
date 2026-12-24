import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import postcss from 'postcss';
const baseline = '../../work/hud-cleanup',
  allowed = new Set([
    'src/App.tsx',
    'src/online/OnlineApp.tsx',
    'src/style.css',
    'src/ui-theme.css',
    'src/online/online.css',
  ]);
const hashes = JSON.parse(readFileSync(baseline + '/before-hashes.json', 'utf8'));
let unchanged = 0;
for (const [file, expected] of Object.entries(hashes))
  if (!allowed.has(file)) {
    assert.equal(
      createHash('sha256').update(readFileSync(file)).digest('hex'),
      expected,
      file + ' changed',
    );
    unchanged++;
  }
const read = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
for (const file of ['src/App.tsx', 'src/online/OnlineApp.tsx']) {
  const before = read(baseline + '/before/' + file),
    expected = before
      .split(/(?<=\n)/)
      .filter(
        (line) =>
          !['spell-hud', 'ability-hud', 'online-spells'].some((c) =>
            line.includes('className="' + c + '"'),
          ),
      )
      .join('');
  assert.equal(read(file), expected, file + ' changed beyond removing the redundant panel nodes');
}
for (const file of ['src/style.css', 'src/ui-theme.css', 'src/online/online.css']) {
  const root = postcss.parse(read(baseline + '/before/' + file));
  root.walkRules((rule) => {
    const keep = rule.selectors.filter(
      (s) => !/(?<![\w-])\.(?:spell-hud|ability-hud|online-spells)(?![\w-])/.test(s),
    );
    if (keep.length !== rule.selectors.length) {
      if (keep.length) rule.selectors = keep;
      else rule.remove();
    }
  });
  root.walkAtRules((rule) => {
    if (rule.nodes?.length === 0) rule.remove();
  });
  assert.equal(
    read(file),
    root.toString(),
    file + ' changed beyond removing obsolete panel selectors',
  );
}
console.log(
  `PASS ${unchanged} protected files unchanged; only three status-panel DOM nodes and their obsolete CSS selectors removed. Controls, cooldowns, server, combat, physics and configuration are byte-identical.`,
);
