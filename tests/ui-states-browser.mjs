import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const qa = path.resolve('../../work/aim-fire/qa/states');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  results = [];
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  async function press(selector, label) {
    const e = p.locator(selector).first();
    await e.scrollIntoViewIfNeeded();
    await e.hover();
    await p.waitForTimeout(150);
    const style = () =>
      e.evaluate((e) => {
        const s = getComputedStyle(e);
        return [s.backgroundColor, s.boxShadow, s.borderColor];
      });
    const hover = await style();
    await p.mouse.down();
    await p.waitForTimeout(150);
    const pressed = await style();
    assert.notDeepEqual(pressed, hover, label + ' pressed style must visibly differ from hover');
    await p.screenshot({ path: path.join(qa, label + '.png') });
    await p.mouse.up();
    results.push({ label, hover, pressed });
  }
  await p.goto('http://127.0.0.1:4173/');
  await p.getByRole('button', { name: 'Practice' }).waitFor();
  await press('.brand', 'brand');
  await press('.mode-switch button', 'mode');
  await press('.secondary-actions button:last-child', 'secondary');
  await p.getByRole('button', { name: 'Close dialog' }).waitFor();
  await press('.close', 'close');
  await press('.play-button', 'primary');
  await press('.mage-choice[aria-pressed=true]', 'selected-mage');
  await press('.map-choice[aria-pressed=true]', 'selected-map');
  await press('.selection-back', 'back');
  await p.getByRole('button', { name: 'Practice' }).click();
  await p.getByRole('button', { name: 'START PRACTICE' }).click();
  await p.locator('.game-host[data-grounded=true]').waitFor();
  await press('.pause-button', 'pause');
  await press('.text-button', 'secondary-pause');
  assert.equal(results.length, 10);
  writeFileSync(path.join(qa, 'results.json'), JSON.stringify(results, null, 2));
  console.log(
    'PASS 10 real pressed/hover states, including selected cards, menus, pause and confirmation actions',
  );
} finally {
  await browser.close();
}
