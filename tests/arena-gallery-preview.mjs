import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:5173',
  qa = path.resolve(process.env.STRIKE_QA_ROOT || '../../work/arenas-redesign/preview');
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
    ['small-desktop', 1280, 720, false],
    ['ultrawide', 2560, 1080, false],
    ['tablet', 1024, 768, true],
    ['landscape', 844, 390, true],
    ['landscape-phone', 667, 375, true],
    ['small-landscape', 568, 320, true],
    ['portrait', 390, 844, true],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      isMobile: mobile,
      hasTouch: mobile,
    });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base + '/?screen=arenas');
    await p.locator('.sorcerift-loading').waitFor({ state: 'hidden' });
    await p.locator('.arena-gallery').waitFor();
    for (const img of await p.locator('.arena-card-art img').all())
      await img.evaluate((e) => e.decode());
    if (name === 'desktop' || name === 'landscape')
      for (const [id, title] of [
        ['skywood', 'Arcane Skywood'],
        ['marsh', 'Rune Marsh'],
        ['citadel', 'Gothic Citadel'],
      ]) {
        await p.getByRole('button', { name: 'Select ' + title + ' arena', exact: true }).click();
        await p.screenshot({ path: path.join(qa, name + '-' + id + '.png') });
      }
    await p.screenshot({ path: path.join(qa, name + '.png') });
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    results.push({ name, width, height });
    console.log('PASS ' + name + ' arena render');
    await p.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(path.join(qa, 'results.json'), JSON.stringify({ results, errors }, null, 2));
} finally {
  await browser.close();
}
