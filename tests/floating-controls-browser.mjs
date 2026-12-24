import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:8876',
  qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/floating-joysticks/qa');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const passes = [],
  errors = [],
  evidence = [],
  pass = (t) => {
    passes.push(t);
    console.log('PASS ' + t);
  };
let page;
const data = (p) => p.locator('.game-host').evaluate((e) => ({ ...e.dataset }));
async function touch(p) {
  const c = await p.context().newCDPSession(p),
    points = new Map();
  return {
    async set(id, point) {
      const type = points.has(id) ? 'touchMove' : 'touchStart';
      points.set(id, { id, ...point });
      await c.send('Input.dispatchTouchEvent', { type, touchPoints: [...points.values()] });
    },
    async drop(id) {
      const point = points.get(id);
      if (!point) return;
      points.delete(id);
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [point] });
    },
    async cancel() {
      points.clear();
      await c.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    },
  };
}
const active = async (p, kind) => p.locator('.' + kind + '-stick').getAttribute('data-active');
const origin = async (p, kind) =>
  p
    .locator('.' + kind + '-stick')
    .evaluate((e) => ({ x: Number(e.dataset.originX), y: Number(e.dataset.originY) }));
const center = async (p, selector) => {
  const b = await p.locator(selector).boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const offset = (p, x = 0, y = 0) => ({ x: p.x + x, y: p.y + y });
const ready = (p) =>
  p.waitForFunction(() => document.querySelector('.game-host')?.dataset.grounded === 'true');
async function open(mage, width, height) {
  const p = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base);
  await p.getByRole('button', { name: 'Practice', exact: true }).click();
  await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
  await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
  await ready(p);
  await p.waitForTimeout(1650);
  return p;
}
async function shot(p, min) {
  await p.waitForFunction(
    (n) => Number(document.querySelector('.game-host').dataset.shots) >= n,
    min,
    { timeout: 6000 },
  );
}
try {
  for (const mage of ['Wanderer', 'Fire', 'Lightning', 'Wizard'])
    for (const [width, height] of [
      [568, 320],
      [932, 430],
    ]) {
      const p = (page = await open(mage, width, height)),
        d = await touch(p),
        label = mage + ' ' + width + 'x' + height;
      assert.equal(
        await p.locator('.floating-controls').getAttribute('data-joystick-mode'),
        'floating',
      );
      for (const kind of ['move', 'aim']) {
        assert.equal(await active(p, kind), 'false');
        assert.ok(
          Number(
            await p.locator('.' + kind + '-stick').evaluate((e) => getComputedStyle(e).opacity),
          ) < 0.5,
        );
      }
      if (mage === 'Wanderer') await p.screenshot({ path: path.join(qa, `resting-${width}.png`) });
      // Start far away from the ghost circles; initial contact is neutral.
      const left = { x: width * 0.22, y: height * 0.76 },
        right = { x: width * 0.84, y: height * 0.72 },
        before = await data(p);
      await d.set(1, left);
      assert.equal(await active(p, 'move'), 'true');
      await p.waitForTimeout(120);
      assert.ok(Math.abs(Number((await data(p)).playerX) - Number(before.playerX)) < 2);
      const anchor = await origin(p, 'move');
      await d.set(1, offset(left, -30, -10));
      await p.waitForFunction(
        (x) => Number(document.querySelector('.game-host').dataset.playerX) < x - 20,
        Number(before.playerX),
      );
      assert.deepEqual(await origin(p, 'move'), anchor);
      if (mage === 'Wanderer')
        await p.screenshot({ path: path.join(qa, `left-only-${width}.png`) });
      await d.set(2, right);
      assert.equal(await active(p, 'aim'), 'true');
      assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'false');
      await d.set(2, offset(right, 0, -32));
      await shot(p, 1);
      assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'true');
      assert.ok(Number((await data(p)).aimAngle) < -1.4);
      const jump = await center(p, '.touch-jump');
      await d.set(3, jump);
      await d.drop(3);
      await p.waitForFunction(
        () => Number(document.querySelector('.game-host').dataset.jumpsRemaining) < 2,
      );
      assert.equal(await active(p, 'move'), 'true');
      assert.equal(await active(p, 'aim'), 'true');
      if (mage === 'Wanderer')
        await p.screenshot({ path: path.join(qa, `both-active-${width}.png`) });
      await d.drop(1);
      assert.equal(await active(p, 'move'), 'false');
      assert.equal(await active(p, 'aim'), 'true');
      const shots = Number((await data(p)).shots);
      await shot(p, shots + 1);
      if (mage === 'Wanderer')
        await p.screenshot({ path: path.join(qa, `right-only-${width}.png`) });
      await d.set(1, { x: width * 0.18, y: height * 0.67 });
      await d.set(1, { x: width * 0.18 + 25, y: height * 0.67 });
      await d.drop(2);
      assert.equal(await active(p, 'aim'), 'false');
      assert.equal(await active(p, 'move'), 'true');
      await p.waitForTimeout(100);
      await d.drop(1);
      await p.waitForTimeout(1500);
      const stopped = Number((await data(p)).shots);
      await p.waitForTimeout(1000);
      assert.equal(Number((await data(p)).shots), stopped);
      pass(
        label +
          ': floating starts away from ghosts, fixed origins, two sticks + Jump, independent release and preserved held-fire cadence',
      );
      // Edge starts clamp the complete base but do not fire until an actual drag.
      for (const [kind, id, point] of [
        ['move', 1, { x: 2, y: height - 2 }],
        ['aim', 2, { x: width - 2, y: height - 2 }],
      ]) {
        await d.set(id, point);
        const b = await p.locator('.' + kind + '-stick').boundingBox();
        assert.ok(
          b.x >= 21.5 &&
            b.y >= 21.5 &&
            b.x + b.width <= width - 21.5 &&
            b.y + b.height <= height - 21.5,
        );
        assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'false');
        if (kind === 'aim') {
          await d.set(id, offset(point, -30, -30));
          assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'true');
        }
        if (mage === 'Wanderer')
          await p.screenshot({ path: path.join(qa, `edge-${kind}-${width}.png`) });
        await d.drop(id);
      }
      await p.waitForTimeout(1000);
      // The named ability owns its pointer even when dragging across the right zone.
      const skill = await center(p, '.touch-ability');
      await d.set(4, skill);
      assert.equal(await active(p, 'aim'), 'false');
      assert.equal(await active(p, 'move'), 'false');
      await d.set(4, offset(skill, 170, -30));
      await d.drop(4);
      await p.waitForTimeout(120);
      assert.equal(Number((await data(p)).abilityCooldownMs), 0);
      await d.set(1, left);
      await d.set(1, offset(left, -24));
      await d.set(2, right);
      await d.set(2, offset(right, 0, -24));
      await p.setViewportSize({ width: height, height: width });
      await p.waitForTimeout(200);
      assert.equal(await active(p, 'move'), 'false');
      assert.equal(await active(p, 'aim'), 'false');
      assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'false');
      await d.cancel();
      await p.setViewportSize({ width, height });
      await p.waitForTimeout(100);
      await d.set(9, { x: width / 2, y: height * 0.5 });
      assert.equal(await active(p, 'move'), 'false');
      assert.equal(await active(p, 'aim'), 'false');
      await d.drop(9);
      for (let i = 0; i < 6; i++) {
        await d.set(2, right);
        await d.drop(2);
      }
      assert.equal(await active(p, 'aim'), 'false');
      pass(
        label +
          ': safe edge clamp, neutral contact, ability priority/cancellation, rotation reset, clear centre and rapid release',
      );
      evidence.push({ mage, width, height, state: await data(p) });
      await p.close();
    }
  // Simulate a notched safe area through the same computed CSS-inset probe.
  const p = (page = await open('Wanderer', 844, 390)),
    d = await touch(p);
  await p.addStyleTag({ content: '.touch-safe-probe{padding:12px 44px 20px 44px!important}' });
  await p.evaluate(() => window.dispatchEvent(new Event('resize')));
  await p.waitForTimeout(100);
  await d.set(1, { x: 1, y: 388 });
  let b = await p.locator('.move-stick').boundingBox();
  assert.ok(b.x >= 66 && b.y + b.height <= 348.5);
  await p.screenshot({ path: path.join(qa, 'notched-safe-area.png') });
  await d.drop(1);
  await p.setViewportSize({ width: 1194, height: 834 });
  await p.waitForTimeout(120);
  assert.equal(await p.locator('.touch-controls').isVisible(), true);
  b = await p.locator('.aim-zone').boundingBox();
  assert.ok(b.width > 300);
  pass('Simulated notch/home insets and coarse-pointer tablet layout recalculate safely');
  await p.close();
  assert.deepEqual(errors, []);
  writeFileSync(
    path.join(qa, 'results.json'),
    JSON.stringify(
      {
        base,
        passes,
        errors,
        evidence,
        scope:
          'Actual local Practice; Chrome native CDP multi-touch; no game-state writes; physical devices not tested',
      },
      null,
      2,
    ),
  );
} catch (e) {
  if (page && !page.isClosed()) {
    console.log('STATE', await data(page).catch(() => null));
    await page.screenshot({ path: path.join(qa, 'failure.png') });
  }
  throw e;
} finally {
  await browser.close();
}
