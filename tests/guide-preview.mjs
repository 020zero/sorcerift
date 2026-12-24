import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:5173',
  qa = path.resolve(process.env.STRIKE_QA_ROOT || '../../work/guide-redesign/preview');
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
    ['tablet', 1024, 768, true],
    ['portrait', 390, 844, true],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      isMobile: mobile,
      hasTouch: mobile,
    });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base + '/?screen=guide');
    await p.locator('.sorcerift-loading').waitFor({ state: 'hidden' });
    await p.locator('.guide-screen').waitFor();
    for (const step of ['move', 'cast', 'mages', 'survive']) {
      await p.locator('#guide-tab-' + step).click();
      await p.screenshot({ path: path.join(qa, name + '-' + step + '.png') });
    }
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    results.push({ name, width, height });
    console.log('PASS ' + name + ' four Guide lessons');
    await p.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(path.join(qa, 'results.json'), JSON.stringify({ results, errors }, null, 2));
} finally {
  await browser.close();
}
