import { fireOnce } from './touch-basic.mjs';
import { PROFILES } from '../src/game/combatProfiles.ts';
import { walkTo as walk } from './arena-navigation.mjs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
const profiles = JSON.parse(readFileSync('public/art/mages/manifest.json', 'utf8')).characters;
const browser = await chromium.launch({
  executablePath:
    process.env.STRIKE_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4173/',
  qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/qa'),
  errors = [];
mkdirSync(qa, { recursive: true });
const n = async (p, key) => Number(await p.locator('.game-host').getAttribute(`data-${key}`));
const wait = (p, key, value) =>
  p.waitForFunction(
    ({ key, value }) =>
      document.querySelector('.game-host')?.getAttribute(`data-${key}`) === String(value),
    { key, value },
    { timeout: 12000 },
  );
const pass = (text) => console.log(`PASS ${text}`);
const open = async (p, id) => {
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base);
  await p.getByRole('button', { name: 'Practice' }).click();
  await p
    .getByRole('button', { name: `Select ${profiles.find((c) => c.id === id).name}`, exact: true })
    .click();
  await p.getByRole('button', { name: 'START PRACTICE' }).click();
  await wait(p, 'grounded', true);
};
const point = async (p, selector, dx = 0, dy = 0) => {
  const b = await p.locator(selector).boundingBox();
  return { x: b.x + b.width / 2 + dx, y: b.y + b.height / 2 + dy };
};
try {
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await open(desktop, 'wanderer');
  await walk(desktop, 1460);
  await desktop.keyboard.press('Space');
  await wait(desktop, 'jumps-remaining', 1);
  await desktop.waitForTimeout(140);
  const first = await n(desktop, 'player-y');
  await desktop.keyboard.press('Space');
  await wait(desktop, 'jumps-remaining', 0);
  await desktop.waitForTimeout(240);
  assert.ok((await n(desktop, 'player-y')) < first - 60);
  await desktop.screenshot({ path: path.join(qa, 'mage-double-jump-desktop.png') });
  await desktop.waitForTimeout(260);
  const apex = await n(desktop, 'player-y');
  await desktop.keyboard.press('Space');
  await desktop.waitForTimeout(120);
  assert.ok(
    (await n(desktop, 'player-y')) >= apex - 3,
    'third press must not reset upward velocity',
  );
  assert.equal(await n(desktop, 'jumps-remaining'), 0);
  await wait(desktop, 'grounded', true);
  await wait(desktop, 'jumps-remaining', 2);
  pass('desktop: second press boosts upward in midair; third cannot jump; landing restores both');
  await desktop.keyboard.down('Space');
  await desktop.waitForTimeout(550);
  assert.equal(await n(desktop, 'jumps-remaining'), 1);
  await desktop.keyboard.up('Space');
  await wait(desktop, 'grounded', true);
  pass('desktop: holding Jump never automatically spends the air jump');
  await desktop.close();
  for (const mage of profiles) {
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    await open(p, mage.id);
    await walk(p, 1610);
    const cdp = await p.context().newCDPSession(p),
      touch = (type, points) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: points.map((p) => ({ ...p, radiusX: 5, radiusY: 5, force: 1 })),
        });
    let move = { id: 1, ...(await point(p, '.move-stick', 30)) };
    await touch('touchStart', [move]);
    await p.waitForFunction(
      () => Number(document.querySelector('.game-host')?.getAttribute('data-player-x')) >= 1690,
    );
    await touch('touchEnd', []);
    await p.waitForTimeout(100);
    await fireOnce(p, { angle: 0 });
    assert.ok(Math.abs(await n(p, 'aim-angle')) < 0.01);
    await p.screenshot({ path: path.join(qa, `mage-controls-${mage.id}-projectile.png`) });
    await wait(p, 'target-health', 100 - PROFILES[mage.id].damage);
    await p.screenshot({ path: path.join(qa, `mage-controls-${mage.id}-impact.png`) });
    pass(
      `${mage.name}: portrait right-stick fire shoots horizontally for its own configured damage and visuals`,
    );
    await wait(p, 'attack-remaining-ms', 0);
    await fireOnce(p, { angle: 0, tapMs: 55 });
    await wait(p, 'target-health', 100 - 2 * PROFILES[mage.id].damage);
    pass(
      `${mage.name}: a short outward right-stick gesture commits one existing wind-up without holding a separate button`,
    );
    await wait(p, 'attack-remaining-ms', 0);
    const expected = Math.atan2(-16, 28);
    await fireOnce(p, { angle: expected });
    const angle = await n(p, 'aim-angle');
    assert.ok(angle < -0.3 && angle > -0.9);
    await wait(p, 'attack-remaining-ms', 0);
    move = { id: 1, ...(await point(p, '.move-stick', -30)) };
    await touch('touchStart', [move]);
    await p.waitForTimeout(90);
    assert.ok(Math.abs((await n(p, 'aim-angle')) - angle) < 0.01);
    const up = { id: 2, ...(await point(p, '.aim-stick', 28, -16)) },
      beforeShot = await n(p, 'shots');
    await touch('touchStart', [move, up]);
    await p.waitForFunction(
      (n) => Number(document.querySelector('.game-host').dataset.shots) > n,
      beforeShot,
    );
    assert.ok(Math.abs((await n(p, 'aim-angle')) - angle) < 0.01);
    await touch('touchEnd', []);
    await p.screenshot({ path: path.join(qa, `mage-controls-${mage.id}-upward.png`) });
    assert.equal(await n(p, 'target-health'), 100 - 2 * PROFILES[mage.id].damage);
    pass(
      `${mage.name}: latched upward aim survives opposite movement and the next aim/fire gesture`,
    );
    if (mage.id === 'lightning') {
      await p.setViewportSize({ width: 844, height: 390 });
      await p.waitForTimeout(200);
      await p.getByRole('button', { name: 'Jump', exact: true }).tap();
      await wait(p, 'jumps-remaining', 1);
      await p.waitForTimeout(140);
      const y = await n(p, 'player-y');
      await p.getByRole('button', { name: 'Jump', exact: true }).tap();
      await wait(p, 'jumps-remaining', 0);
      await p.waitForTimeout(200);
      assert.ok((await n(p, 'player-y')) < y - 50);
      await p.screenshot({ path: path.join(qa, 'mage-double-jump-mobile.png') });
      await wait(p, 'grounded', true);
      await wait(p, 'jumps-remaining', 2);
      pass(
        'mobile: two separate real touch taps double jump through rotation, then landing refills both',
      );
    }
    await p.close();
  }
  // The actual review iframe is mouse-operated on a desktop. Crossing the world
  // on the way to a virtual button must not turn the saved stick aim downward.
  const wrapper = await browser.newPage({ viewport: { width: 1100, height: 980 } });
  wrapper.on('pageerror', (e) => errors.push(e.message));
  await wrapper.goto(new URL('mobile-review.html', base).href);
  const f = wrapper.frameLocator('iframe');
  await f.getByRole('button', { name: 'Practice' }).click();
  await f.getByRole('button', { name: 'Select Fire', exact: true }).click();
  await f.getByRole('button', { name: 'START PRACTICE' }).click();
  const game = await wrapper.frames().find((f) => f.url().endsWith('index.html'));
  await wait(game, 'grounded', true);
  await walk(game, 1610);
  let r = await f.locator('.move-stick').boundingBox();
  await wrapper.mouse.move(r.x + r.width / 2 + 30, r.y + r.height / 2);
  await wrapper.mouse.down();
  await game.waitForFunction(
    () => Number(document.querySelector('.game-host')?.getAttribute('data-player-x')) >= 1690,
  );
  await wrapper.mouse.up();
  r = await f.locator('.aim-stick').boundingBox();
  await wrapper.mouse.move(r.x + r.width / 2 + 28, r.y + r.height / 2);
  await wrapper.mouse.down();
  await wait(game, 'shots', 1);
  await wrapper.mouse.up();
  await wait(game, 'target-health', 100 - PROFILES.fire.damage);
  assert.ok(Math.abs(await n(game, 'aim-angle')) < 0.01);
  pass(
    'actual review iframe: mouse-operated right stick fires along its direction rather than at its ground-level UI position',
  );
  await wait(game, 'attack-remaining-ms', 0);
  r = await f.locator('.aim-stick').boundingBox();
  await wrapper.mouse.move(r.x + r.width / 2 + 25, r.y + r.height / 2 - 15);
  await wrapper.mouse.down();
  await wait(game, 'shots', 2);
  assert.ok((await n(game, 'aim-angle')) < -0.3);
  await wrapper.mouse.up();
  await wrapper.waitForTimeout(1100);
  const stopped = await n(game, 'shots');
  await wrapper.waitForTimeout(1000);
  assert.equal(await n(game, 'shots'), stopped);
  pass(
    'actual review iframe: released mouse-operated aim/fire stops new casts without a separate Spell button',
  );
  await wrapper.close();
  assert.deepEqual(errors, []);
  pass('no runtime errors in double jump, all four Mage spells or mouse-operated mobile controls');
} finally {
  await browser.close();
}
