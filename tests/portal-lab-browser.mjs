import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4178',
  out = '../../work/game-improvements/phase6';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [],
  records = [];
try {
  for (const [map, name] of [
    ['skywood', 'Arcane Skywood'],
    ['marsh', 'Rune Marsh'],
    ['citadel', 'Gothic Citadel'],
  ]) {
    const p = await b.newPage({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
    });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base);
    await p.getByRole('button', { name: 'Practice', exact: true }).click();
    await p.getByRole('button', { name: 'Select ' + name + ' arena', exact: true }).click();
    await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
    await p.waitForFunction(() => document.querySelector('.game-host').dataset.grounded === 'true');
    const before = await p.locator('.game-host').evaluate((e) => ({ ...e.dataset }));
    assert.equal(before.portalLab, 'false');
    await p.getByRole('button', { name: 'Skip steps', exact: true }).click();
    await p.getByRole('button', { name: 'Pause practice', exact: true }).click();
    await p.getByRole('checkbox', { name: /Portal Shift lab/ }).check();
    await p.getByRole('button', { name: 'RESUME EXPLORATION', exact: true }).click();
    await p.screenshot({ path: out + '/' + map + '-warning.png' });
    await p.waitForFunction(
      () => document.querySelector('.game-host').dataset.portalPhase === 'open',
    );
    await p.keyboard.down('d');
    await p.waitForFunction(() => document.querySelector('.game-host').dataset.portalUses === '1');
    await p.keyboard.up('d');
    const after = await p.locator('.game-host').evaluate((e) => ({ ...e.dataset }));
    assert.ok(Number(after.playerX) > 2900);
    assert.equal(after.solidBodies, before.solidBodies);
    assert.equal(after.health, '100');
    await p.waitForTimeout(250);
    await p.screenshot({ path: out + '/' + map + '-arrival.png' });
    await p.getByRole('button', { name: 'Pause practice', exact: true }).click();
    await p.getByRole('button', { name: 'Restart session', exact: true }).click();
    await p.waitForFunction(
      () => document.querySelector('.game-host').dataset.portalLab === 'false',
    );
    records.push({
      map,
      portalUses: after.portalUses,
      arrivalX: after.playerX,
      geometryUnchanged: true,
    });
    console.log(
      'PASS ' +
        map +
        ': warning, real collision-safe transfer, no geometry change and restart disables lab',
    );
    await p.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(out + '/results.json', JSON.stringify({ records, errors }, null, 2));
} finally {
  await b.close();
}
