import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:8797',
  out = '../../work/game-improvements/final-build';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  records = [],
  errors = [],
  missing = [];
try {
  for (const [map, name, mage] of [
    ['skywood', 'Arcane Skywood', 'Wanderer'],
    ['marsh', 'Rune Marsh', 'Fire'],
    ['citadel', 'Gothic Citadel', 'Wizard'],
  ]) {
    const p = await b.newPage({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
    });
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('response', (r) => {
      if (r.status() >= 400) missing.push(r.url());
    });
    await p.route(/Arena-[^/]+\.js$/, async (r) => {
      const response = await r.fetch();
      await r.fulfill({
        response,
        body: (await response.text()).replace(
          /super\(["']arena["']\)/,
          (m) => m + ';window.__arena=this',
        ),
      });
    });
    await p.goto(base);
    await p.getByRole('button', { name: 'Practice', exact: true }).click();
    await p.getByRole('button', { name: 'Select ' + name + ' arena', exact: true }).click();
    await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
    await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
    await p.waitForFunction(() => window.__arena?.player.body.blocked.down);
    await p.getByRole('button', { name: 'Skip steps', exact: true }).click();
    await p.waitForTimeout(1600);
    await p.screenshot({ path: out + '/' + map + '-phone.png' });
    const normal = await p.evaluate(() => ({
      metrics: window.__arena.environment.livingMetrics,
      solids: window.__arena.physics.world.staticBodies.size,
      feedback: window.__arena.feedback.pool.length + window.__arena.feedback.cues.length,
    }));
    assert.equal(normal.feedback, 12);
    await p.getByRole('button', { name: 'Settings', exact: true }).click();
    await p.getByRole('checkbox', { name: 'Low effects', exact: true }).check();
    await p.getByRole('slider', { name: 'Impact shake', exact: true }).fill('0');
    await p.getByRole('button', { name: 'Close dialog', exact: true }).click();
    await p.getByRole('button', { name: 'RESUME EXPLORATION', exact: true }).click();
    await p.waitForFunction(() => window.__arena.environment.livingMetrics.reduced === true);
    const low = await p.evaluate(() => ({
      metrics: window.__arena.environment.livingMetrics,
      solids: window.__arena.physics.world.staticBodies.size,
    }));
    assert.equal(low.solids, normal.solids);
    assert.equal(low.metrics.fireflies, 0);
    assert.equal(await p.locator('.game-host').getAttribute('data-portal-lab'), 'false');
    if (map === 'skywood') {
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.screenshot({ path: out + '/desktop-low-effects.png' });
    }
    records.push({ map, mage, normal, low });
    console.log(
      'PASS built ' +
        map +
        ': phone artwork, controls, fixed feedback pool, live low-effects fallback and unchanged solids',
    );
    await p.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  writeFileSync(out + '/results.json', JSON.stringify({ records, errors, missing }, null, 2));
} finally {
  await b.close();
}
