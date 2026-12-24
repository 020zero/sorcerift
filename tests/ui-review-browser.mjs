import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const qa = path.resolve('../../work/aim-fire/qa/review');
mkdirSync(qa, { recursive: true });
const errors = [],
  browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(
    process.env.STRIKE_UI_REVIEW_URL ?? pathToFileURL(path.resolve('UI-REVIEW.html')).href,
  );
  await p.waitForFunction(() =>
    [...document.images]
      .filter((e) => e.getBoundingClientRect().top < innerHeight)
      .every((e) => e.complete && e.naturalWidth > 0),
  );
  assert.equal(await p.locator('.pair').count(), 9);
  await p.screenshot({ path: path.join(qa, 'before-after-gallery.png') });
  console.log(
    'PASS local before/after gallery renders actual images and nine paired review sections',
  );
  await p.goto('http://127.0.0.1:4173/mobile-review.html?v=0.18.0');
  await p.frameLocator('iframe').getByRole('button', { name: 'Practice' }).waitFor();
  let frame = p.frames().find((f) => f.parentFrame());
  assert.deepEqual(await frame.evaluate(() => [innerWidth, innerHeight]), [390, 844]);
  await p.screenshot({ path: path.join(qa, 'mobile-review-portrait.png') });
  await p.getByRole('button', { name: 'Landscape', exact: true }).click();
  await p.waitForTimeout(300);
  assert.deepEqual(await frame.evaluate(() => [innerWidth, innerHeight]), [844, 390]);
  assert.equal(
    await p.getByRole('button', { name: 'Landscape', exact: true }).getAttribute('aria-pressed'),
    'true',
  );
  await p.screenshot({ path: path.join(qa, 'mobile-review-landscape.png') });
  await p.getByRole('button', { name: 'Portrait', exact: true }).click();
  await p.waitForTimeout(300);
  assert.deepEqual(await frame.evaluate(() => [innerWidth, innerHeight]), [390, 844]);
  assert.deepEqual(errors, []);
  writeFileSync(
    path.join(qa, 'results.json'),
    JSON.stringify(
      { galleryPairs: 9, wrapperPortrait: [390, 844], wrapperLandscape: [844, 390], errors },
      null,
      2,
    ),
  );
  console.log(
    'PASS updated mobile wrapper preserves portrait/landscape sizing, buttons and live game',
  );
} finally {
  await browser.close();
}
