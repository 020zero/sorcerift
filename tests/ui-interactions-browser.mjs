import { fireOnce } from './touch-basic.mjs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { state } from './arena-navigation.mjs';
const qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/aim-fire/qa/interactions');
mkdirSync(qa, { recursive: true });
const errors = [],
  results = [];
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const wait = (p, k, v) =>
  p.waitForFunction(
    ({ k, v }) => document.querySelector('.game-host')?.getAttribute('data-' + k) === String(v),
    { k, v },
    { timeout: 10000 },
  );
try {
  for (const [name, width, height] of [
    ['small-phone', 320, 568],
    ['small-landscape', 568, 320],
    ['tablet', 1024, 768],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 1,
    });
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(process.env.STRIKE_URL || 'http://127.0.0.1:4173/');
    await p.getByRole('button', { name: 'Practice' }).click();
    await p.getByRole('button', { name: 'Back', exact: true }).click();
    await p.getByRole('button', { name: 'Practice' }).click();
    await p.getByRole('button', { name: 'Select Fire', exact: true }).click();
    await p.getByRole('button', { name: 'START PRACTICE' }).click();
    await wait(p, 'grounded', true);
    await p.waitForTimeout(1700);
    const c = await p.context().newCDPSession(p),
      point = async (sel) => {
        const b = await p.locator(sel).boundingBox();
        return { id: 1, x: b.x + b.width / 2, y: b.y + b.height / 2 };
      };
    const touch = (type, points) =>
      c.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    const origin = await point('.move-stick'),
      start = await state(p);
    await touch('touchStart', [origin]);
    await touch('touchMove', [{ ...origin, x: origin.x + 34 }]);
    await p.waitForTimeout(230);
    await touch('touchEnd', []);
    const moved = await state(p);
    assert.ok(Number(moved.playerX) > Number(start.playerX) + 35);
    assert.equal(moved.shots, '0');
    await fireOnce(p, { angle: Math.atan2(-20, 25) });
    assert.ok(Number((await state(p)).aimAngle) < -0.2);
    await wait(p, 'shots', 1);
    assert.equal(await p.locator('.touch-spell').count(), 0);
    await p.getByRole('button', { name: 'Jump', exact: true }).tap();
    await wait(p, 'jumps-remaining', 1);
    await p.getByRole('button', { name: 'Jump', exact: true }).tap();
    await wait(p, 'jumps-remaining', 0);
    await wait(p, 'grounded', true);
    const a = await point('.touch-ability');
    await touch('touchStart', [a]);
    await touch('touchMove', [{ ...a, x: a.x + 18, y: a.y - 24 }]);
    await wait(p, 'targeting-valid', true);
    await touch('touchCancel', []);
    await wait(p, 'ability-aiming', false);
    assert.equal((await state(p)).abilityCasts, '0');
    assert.equal((await state(p)).abilityCooldownMs, '0');
    await touch('touchStart', [a]);
    await touch('touchMove', [{ ...a, x: a.x + 18, y: a.y - 24 }]);
    await wait(p, 'targeting-valid', true);
    await touch('touchEnd', []);
    await wait(p, 'ability-result', 'METEOR IMPACT');
    assert.equal((await state(p)).abilityCasts, '1');
    assert.ok(Number((await state(p)).abilityCooldownMs) > 18000);
    assert.ok(await p.getByRole('button', { name: 'Meteor Fall', exact: true }).isDisabled());
    await p.screenshot({ path: path.join(qa, name + '-touch-combat.png') });
    results.push({ name, state: await state(p) });
    await p.getByRole('button', { name: 'Pause practice' }).click();
    await p.getByRole('button', { name: 'Restart session', exact: true }).click();
    await wait(p, 'shots', 0);
    await p.getByRole('button', { name: 'Pause practice' }).click();
    await p.getByRole('button', { name: 'Return to menu', exact: true }).click();
    await p.getByRole('button', { name: 'Practice' }).waitFor();
    console.log(
      'PASS ' +
        name +
        ' real touch movement, aim, basic, double jump, cancelled skill, cooldown and reachable restart/menu',
    );
    await p.close();
  }
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(process.env.STRIKE_URL || 'http://127.0.0.1:4173/');
  await p.getByRole('button', { name: 'Practice' }).waitFor();
  await p.getByRole('button', { name: 'Enter fullscreen' }).click();
  await p.waitForFunction(() => !!document.fullscreenElement);
  await p.evaluate(() => document.exitFullscreen());
  await p.waitForFunction(() => !document.fullscreenElement);
  await p.keyboard.press('Tab');
  await p.getByRole('button', { name: 'Settings', exact: true }).first().focus();
  assert.notEqual(
    await p.locator(':focus').evaluate((e) => getComputedStyle(e).outlineStyle),
    'none',
  );
  await p.keyboard.press('Enter');
  await p.getByRole('button', { name: 'Close dialog' }).click();
  assert.ok(
    await p
      .getByRole('button', { name: 'Settings', exact: true })
      .first()
      .evaluate((e) => e === document.activeElement),
  );
  console.log(
    'PASS desktop fullscreen, keyboard activation, visible focus and restored modal focus',
  );
  await p.close();
  assert.deepEqual(errors, []);
  writeFileSync(path.join(qa, 'results.json'), JSON.stringify({ results, errors }, null, 2));
} finally {
  await browser.close();
}
