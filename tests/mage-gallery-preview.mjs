import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:5173',
  qa = path.resolve(process.env.STRIKE_QA_ROOT || '../../work/mages-redesign/preview');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  results = [],
  errors = [];
try {
  for (const [name, width, height, mobile] of [
    ['desktop', 1440, 900, false],
    ['landscape', 844, 390, true],
    ['small-landscape', 568, 320, true],
    ['portrait', 390, 844, true],
    ['small-phone', 320, 568, true],
    ['tablet', 1024, 768, true],
    ['ultrawide', 2560, 1080, false],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      isMobile: mobile,
      hasTouch: mobile,
    });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base + '/?screen=mages');
    await p.locator('.sorcerift-loading').waitFor({ state: 'hidden' });
    await p.locator('.mage-gallery').waitFor();
    await p.waitForTimeout(250);
    await p.screenshot({ path: path.join(qa, name + '.png') });
    const boxes = await p
      .locator(
        '.home-nav button,.home-utilities button,.mage-gallery-card,.mage-selected,.home-brand,.mage-gallery-stage,.mage-gallery-details',
      )
      .evaluateAll((es) =>
        es.map((e) => {
          const b = e.getBoundingClientRect();
          return {
            name: e.getAttribute('aria-label') || e.textContent.trim(),
            x: b.x,
            y: b.y,
            w: b.width,
            h: b.height,
          };
        }),
      );
    results.push({ name, width, height, boxes });
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    console.log('PASS ' + name + ' gallery render');
    await p.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(path.join(qa, 'results.json'), JSON.stringify({ results, errors }, null, 2));
} finally {
  await browser.close();
}
