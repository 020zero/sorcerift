import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const base = process.env.STRIKE_URL || 'https://sorcerift.sorceriftgame.workers.dev';
const qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/sorcerift/public/smoke');
mkdirSync(qa, { recursive: true });
const passes = [],
  pass = (s) => {
    passes.push(s);
    console.log('PASS ' + s);
  };
const health = await fetch(base + '/api/health');
assert.equal(health.status, 200);
assert.equal((await health.json()).authority, 'durable-object');
pass('Public HTTPS health reaches the authoritative Worker');
for (const asset of [
  'brand/sorcerift.webp',
  'brand/sorcerift-small.webp',
  'brand/sorcerift-full.webp',
  'brand/sorcerift-icon.png',
  'brand/favicon-32.png',
  'brand/apple-touch-icon.png',
  'favicon.ico',
]) {
  const response = await fetch(base + '/' + asset);
  assert.equal(response.status, 200, asset);
  const remote = Buffer.from(await response.arrayBuffer()),
    local = readFileSync('public/' + asset);
  assert.equal(
    createHash('sha256').update(remote).digest('hex'),
    createHash('sha256').update(local).digest('hex'),
    asset,
  );
}
pass('All seven published logo/icon derivatives exactly match local files');
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
try {
  const p = await browser.newPage({
    viewport: { width: 844, height: 390 },
    isMobile: true,
    hasTouch: true,
  });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/api/**', (r) => r.abort());
  await p.goto(base);
  await p.getByRole('button', { name: 'Practice', exact: true }).click();
  await p.getByRole('button', { name: 'Training', exact: true }).click();
  await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
  await p.waitForFunction(() => document.querySelector('.game-host')?.dataset.grounded === 'true');
  const start = Number(await p.locator('.game-host').getAttribute('data-player-x'));
  await p.keyboard.down('d');
  try {
    await p.waitForFunction(
      (start) => Number(document.querySelector('.game-host').dataset.playerX) > start + 40,
      start,
      { timeout: 5000 },
    );
  } finally {
    await p.keyboard.up('d');
  }
  assert.ok(Number(await p.locator('.game-host').getAttribute('data-player-x')) > start + 40);
  assert.equal(await p.locator('.spell-hud,.ability-hud,.online-spells').count(), 0);
  await p.screenshot({ path: path.join(qa, 'landscape-practice-api-blocked.png') });
  assert.deepEqual(errors, []);
  pass(
    'Public mobile Practice moves normally with all API routes blocked and no redundant spell panels',
  );
  writeFileSync(path.join(qa, 'results.json'), JSON.stringify({ base, passes, errors }, null, 2));
} finally {
  await browser.close();
}
