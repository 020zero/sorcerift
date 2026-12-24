import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:8876',
  qa = path.resolve('../../work/floating-joysticks/review-page');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  passes = [],
  errors = [];
try {
  for (const [mage, preset] of [
    ['Wanderer', '844,390'],
    ['Fire', '568,320'],
    ['Lightning', '932,430'],
    ['Wizard', '390,844'],
    ['Wanderer', '1024,768'],
  ]) {
    const p = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base + '/floating-review.html');
    if (mage !== 'Wanderer') await p.getByLabel('Mage').selectOption(mage);
    await p.getByLabel('Phone').selectOption(preset);
    const host = p
      .frameLocator('iframe')
      .locator(`.game-host[data-character-id="${mage.toLowerCase()}"][data-grounded="true"]`);
    await host.waitFor({ timeout: 30000 });
    assert.equal(
      await p
        .frameLocator('iframe')
        .locator('.floating-controls')
        .getAttribute('data-joystick-mode'),
      'floating',
    );
    for (const selector of ['.aim-zone', '.move-zone', '.touch-jump', '.touch-ability'])
      assert.equal(
        await p.frameLocator('iframe').locator(selector).isVisible(),
        true,
        selector + ' must remain visible in the desktop preview',
      );
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await p.screenshot({
      path: path.join(qa, mage.toLowerCase() + '-' + preset.replace(',', 'x') + '.png'),
    });
    passes.push(
      mage + ' ' + preset + ': live review enters the correct Practice Mage with floating controls',
    );
    console.log('PASS ' + passes.at(-1));
    await p.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(path.join(qa, 'results.json'), JSON.stringify({ passes, errors }, null, 2));
} finally {
  await browser.close();
}
