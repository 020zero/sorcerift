import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
const base = 'http://127.0.0.1:4179/',
  b = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  records = [],
  errors = [];
try {
  for (const [width, height] of [
    [1440, 900],
    [844, 390],
    [667, 375],
    [390, 844],
  ]) {
    const p = await b.newPage({ viewport: { width, height } });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base);
    await p.getByText(/227 unit tests passed/).waitFor();
    for (const map of ['skywood', 'marsh', 'citadel']) {
      await p.locator('#map').selectOption(map);
      await p.waitForFunction(() =>
        [...document.images].every((i) => i.complete && i.naturalWidth > 0),
      );
    }
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.equal(await p.locator('figure').count(), 7);
    await p.locator('summary').click();
    assert.ok((await p.locator('#files').innerText()).includes('src/online/OnlineScene.ts'));
    if (width === 844)
      await p.screenshot({ path: '../../work/game-improvements/review-phone.png', fullPage: true });
    records.push({ width, height, imagesLoaded: true, noOverflow: true });
    console.log('PASS phased review ' + width + 'x' + height);
    await p.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    '../../work/game-improvements/review-checks.json',
    JSON.stringify({ records, errors }, null, 2),
  );
} finally {
  await b.close();
}
