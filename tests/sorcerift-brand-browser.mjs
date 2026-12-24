import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:8791/',
  qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/sorcerift/qa');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [],
  results = [];
const check = async (p, label) => {
  assert.doesNotMatch(await p.locator('body').innerText(), /PROJECT\s*STRIKE/i, label);
  assert.match(await p.title(), /SORCERIFT/);
  assert.equal(await p.locator('.spell-hud,.ability-hud,.online-spells').count(), 0);
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    label + ' overflow',
  );
  for (const img of await p.locator('.sorcerift-brand').all()) {
    assert.ok(
      await img.evaluate(async (i) => {
        await i.decode();
        return (
          i.naturalWidth > 0 &&
          Math.abs(i.getBoundingClientRect().width / i.getBoundingClientRect().height - 3) < 0.01
        );
      }),
      label + ' real logo ratio',
    );
  }
};
try {
  for (const [name, width, height, mobile] of [
    ['desktop', 1440, 900, false],
    ['portrait', 390, 844, true],
    ['landscape', 844, 390, true],
    ['small-phone', 320, 568, true],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      hasTouch: mobile,
      isMobile: mobile,
    });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base);
    await p.getByRole('button', { name: 'Practice', exact: true }).waitFor();
    await p.locator('.sorcerift-loading').waitFor({ state: 'hidden' });
    await check(p, name + ' menu');
    await p.screenshot({ path: path.join(qa, name + '-menu.png') });
    await p.getByRole('button', { name: 'Settings', exact: true }).first().click();
    await check(p, name + ' settings');
    await p.screenshot({ path: path.join(qa, name + '-settings.png') });
    await p.getByRole('button', { name: 'Close dialog' }).click();
    await p.getByRole('button', { name: 'Practice', exact: true }).click();
    await check(p, name + ' selection');
    await p.screenshot({ path: path.join(qa, name + '-selection.png') });
    await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
    await p.locator('.game-host[data-grounded=true]').waitFor();
    await check(p, name + ' gameplay');
    await p.screenshot({ path: path.join(qa, name + '-practice.png') });
    await p.getByRole('button', { name: 'Pause practice' }).click();
    await check(p, name + ' pause');
    await p.screenshot({ path: path.join(qa, name + '-pause.png') });
    await p.getByRole('button', { name: 'Return to menu' }).click();
    await p.getByRole('button', { name: 'Private Room' }).click();
    await check(p, name + ' online');
    await p.screenshot({ path: path.join(qa, name + '-online.png') });
    await p.getByRole('button', { name: 'Create Private Room' }).click();
    await p.locator('.room-code').waitFor();
    await check(p, name + ' lobby');
    assert.equal(await p.locator('.lobby-brand .sorcerift-brand').count(), 1);
    await p.screenshot({ path: path.join(qa, name + '-lobby.png') });
    await p.getByRole('button', { name: 'Leave Room' }).click();
    await p.close();
    results.push({ name, width, height, mobile });
    console.log(
      'PASS ' +
        name +
        ': actual logo, title, menus, selection, Practice, pause, settings, Online and lobby rebranded without overflow or restored spell panels',
    );
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    path.join(qa, 'branding-results.json'),
    JSON.stringify({ results, errors }, null, 2),
  );
} catch (e) {
  console.log('ERRORS', errors);
  for (const p of browser.contexts().flatMap((c) => c.pages()))
    await p.screenshot({ path: path.join(qa, 'branding-failure.png') }).catch(() => {});
  throw e;
} finally {
  await browser.close();
}
