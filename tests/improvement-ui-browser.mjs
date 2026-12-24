import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4178',
  out = '../../work/game-improvements/phase3';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [],
  records = [];
try {
  for (const [width, height] of [
    [1440, 900],
    [844, 390],
    [667, 375],
  ]) {
    const p = await b.newPage({
      viewport: { width, height },
      hasTouch: width < 1000,
      isMobile: width < 1000,
    });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base);
    await p.getByRole('button', { name: 'Practice', exact: true }).click();
    await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
    await p.waitForFunction(() => document.querySelector('.game-host').dataset.grounded === 'true');
    assert.equal(await p.locator('.spell-hud,.ability-hud').count(), 0);
    const selectors = ['.player-hud', '.timer', '.pause-button', '.topbar .icon-button'];
    const rects = [];
    for (const s of selectors)
      for (const el of await p.locator(s).all()) {
        const box = await el.boundingBox();
        assert.ok(
          box &&
            box.x >= 0 &&
            box.y >= 0 &&
            box.x + box.width <= width + 1 &&
            box.y + box.height <= height,
        );
        rects.push({ ...box, selector: s });
      }
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i],
          c = rects[j];
        assert.ok(
          a.x + a.width <= c.x + 1 ||
            c.x + c.width <= a.x + 1 ||
            a.y + a.height <= c.y + 1 ||
            c.y + c.height <= a.y + 1,
          'HUD overlap ' + JSON.stringify([a, c]),
        );
      }
    await p.screenshot({ path: out + '/practice-' + width + '.png' });
    await p.getByRole('button', { name: 'Settings', exact: true }).click();
    await p.getByRole('checkbox', { name: 'Floating joysticks', exact: true }).uncheck();
    await p.getByRole('slider', { name: 'Movement sensitivity', exact: true }).fill('1.5');
    await p.getByRole('slider', { name: 'Stick height', exact: true }).fill('0.72');
    await p.getByRole('slider', { name: 'Impact shake', exact: true }).fill('0');
    await p.getByRole('checkbox', { name: 'Low effects', exact: true }).check();
    await p.getByRole('button', { name: 'Close dialog', exact: true }).click();
    await p.getByRole('button', { name: 'RESUME EXPLORATION', exact: true }).click();
    assert.equal(await p.locator('.touch-controls').getAttribute('data-joystick-mode'), 'fixed');
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('sorcerift.controls')));
    assert.equal(saved.stickY, 0.72);
    assert.equal(saved.shake, 0);
    assert.equal(saved.lowEffects, true);
    await p.getByRole('button', { name: 'Settings', exact: true }).click();
    await p.getByRole('checkbox', { name: 'Floating joysticks', exact: true }).check();
    await p.getByRole('slider', { name: 'Movement sensitivity', exact: true }).fill('1');
    await p.getByRole('slider', { name: 'Stick height', exact: true }).fill('0.8');
    await p.getByRole('slider', { name: 'Impact shake', exact: true }).fill('0.35');
    await p.getByRole('checkbox', { name: 'Low effects', exact: true }).uncheck();
    await p.getByRole('button', { name: 'Close dialog', exact: true }).click();
    await p.getByRole('button', { name: 'RESUME EXPLORATION', exact: true }).click();
    records.push({ width, height, rects });
    console.log('PASS compact HUD and saved control preferences ' + width + 'x' + height);
    await p.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(out + '/results.json', JSON.stringify({ records, errors }, null, 2));
} finally {
  await b.close();
}
