import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const b = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
try {
  for (const size of [
    { width: 1440, height: 900 },
    { width: 844, height: 390 },
    { width: 390, height: 844 },
  ]) {
    const p = await b.newPage({ viewport: size });
    await p.goto(process.env.STRIKE_REVIEW_URL || 'http://127.0.0.1:4176/');
    await p.getByText(/^[1-9]\d* unit tests passed$/).waitFor();
    for (const map of ['skywood', 'marsh', 'citadel'])
      for (const mode of ['desktop', 'phone']) {
        await p.locator('#map').selectOption(map);
        await p.locator('#mode').selectOption(mode);
        await p.waitForFunction(() =>
          ['before', 'after'].every((id) => {
            const i = document.getElementById(id);
            return i.complete && i.naturalWidth > 0;
          }),
        );
      }
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.equal(await p.locator('video').count(), Number(process.env.STRIKE_REVIEW_VIDEOS || 5));
    console.log(
      'PASS review ' +
        size.width +
        'x' +
        size.height +
        ': six actual comparison pairs, recorded clips and complete test report',
    );
    await p.close();
  }
} finally {
  await b.close();
}
