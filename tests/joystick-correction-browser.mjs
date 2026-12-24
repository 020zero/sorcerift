import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
const before = process.argv.includes('--before'),
  base = process.env.STRIKE_URL || 'http://127.0.0.1:8876',
  qa = path.resolve('../../work/joystick-correction'),
  out = path.join(qa, before ? 'before' : 'after');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  passes = [],
  errors = [],
  evidence = [];
let page;
const pass = (s) => {
  passes.push(s);
  console.log('PASS ' + s);
};
const active = (p, k) => p.locator('.' + k + '-stick').getAttribute('data-active');
const state = (p) => p.locator('.game-host').evaluate((e) => ({ ...e.dataset }));
const metrics = (p, k) =>
  p.locator('.' + k + '-stick').evaluate((e) => {
    const b = e.getBoundingClientRect(),
      knob = e.querySelector('.stick-thumb').getBoundingClientRect();
    return {
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      knob: knob.width,
      originX: Number(e.dataset.originX),
      originY: Number(e.dataset.originY),
      inputX: Number(e.dataset.inputX),
      inputY: Number(e.dataset.inputY),
    };
  });
const center = async (p, s) => {
  const b = await p.locator(s).boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
async function touch(p) {
  const c = await p.context().newCDPSession(p),
    points = new Map();
  return {
    async set(id, pt) {
      const type = points.has(id) ? 'touchMove' : 'touchStart';
      points.set(id, { id, ...pt });
      await c.send('Input.dispatchTouchEvent', { type, touchPoints: [...points.values()] });
    },
    async drop(id) {
      const pt = points.get(id);
      if (pt) {
        points.delete(id);
        await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [pt] });
      }
    },
    async cancel() {
      if (points.size) {
        points.clear();
        await c.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      }
    },
  };
}
try {
  for (const mage of before ? ['Wanderer'] : ['Wanderer', 'Fire', 'Lightning', 'Wizard'])
    for (const [width, height] of [
      [568, 320],
      [844, 390],
      [932, 430],
    ]) {
      const p = (page = await browser.newPage({
        viewport: { width, height },
        isMobile: true,
        hasTouch: true,
      }));
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto(base);
      await p.getByRole('button', { name: 'Practice', exact: true }).click();
      await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
      await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
      await p.locator('.game-host[data-grounded=true]').waitFor();
      await p.waitForTimeout(1650);
      const d = await touch(p),
        label = mage + ' ' + width + 'x' + height;
      if (!before) {
        for (const y of [0.25, 0.49, 0.57, 0.59])
          for (const [id, x] of [
            [1, width * 0.2],
            [2, width * 0.84],
          ]) {
            await d.set(id, { x, y: height * y });
            assert.equal(await active(p, 'move'), 'false');
            assert.equal(await active(p, 'aim'), 'false');
            await d.drop(id);
          }
        const zone = await p.locator('.move-zone').boundingBox();
        assert.ok(Math.abs(zone.y / height - 0.6) < 0.01);
        assert.ok(zone.width > 150 && zone.height > 100);
        pass(
          label +
            ': upper half and middle touches cannot create either joystick; activation starts at 60%',
        );
      }
      const left = { x: width * 0.22, y: height * 0.62 },
        right = { x: width * 0.84, y: height * 0.62 };
      await d.set(1, left);
      await d.set(2, right);
      if (!before)
        for (const k of ['move', 'aim']) {
          const m = await metrics(p, k);
          assert.equal(await active(p, k), 'true');
          assert.ok(m.width >= 79.9 && m.width <= 96.1);
          assert.ok(m.knob >= 31.9 && m.knob <= 40.1);
          assert.ok(m.originY >= height * 0.72 - 0.5 && m.originY <= height * 0.82 + 0.5);
          assert.ok(
            m.x >= 21.5 && m.x + m.width <= width - 21.5 && m.y + m.height <= height - 21.5,
          );
        }
      const origins = { move: await metrics(p, 'move'), aim: await metrics(p, 'aim') };
      await d.set(1, { x: left.x - 30, y: left.y - 12 });
      await d.set(2, { x: right.x + 30, y: right.y - 12 });
      await p.waitForFunction(
        () =>
          Math.abs(Number(document.querySelector('.move-stick').dataset.inputX)) > 0.1 &&
          Number(document.querySelector('.aim-stick').dataset.inputX) > 0.1,
      );
      const move = await metrics(p, 'move'),
        aim = await metrics(p, 'aim');
      await p.screenshot({
        path: path.join(out, `${mage.toLowerCase()}-${width}x${height}-both.png`),
      });
      evidence.push({ mage, width, height, move, aim });
      if (!before) {
        const baseline = JSON.parse(
          readFileSync(path.join(qa, 'before/results.json'), 'utf8'),
        ).evidence.find((v) => v.width === width);
        for (const k of ['move', 'aim'])
          for (const axis of ['inputX', 'inputY'])
            assert.ok(
              Math.abs((k === 'move' ? move : aim)[axis] - baseline[k][axis]) < 0.002,
              'Input calibration must stay unchanged',
            );
        await d.set(1, { x: left.x - 50, y: height * 0.15 });
        await d.set(2, { x: right.x + 40, y: height * 0.15 });
        for (const k of ['move', 'aim'])
          assert.equal((await metrics(p, k)).originY, origins[k].originY);
        await p.waitForFunction(
          () => Number(document.querySelector('.game-host').dataset.shots) > 0,
        );
        assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'true');
        const jump = await center(p, '.touch-jump');
        await d.set(3, jump);
        await d.drop(3);
        await p.waitForFunction(
          () => Number(document.querySelector('.game-host').dataset.jumpsRemaining) < 2,
        );
        assert.equal(await active(p, 'move'), 'true');
        assert.equal(await active(p, 'aim'), 'true');
        await d.drop(1);
        assert.equal(await active(p, 'move'), 'false');
        assert.equal(await active(p, 'aim'), 'true');
        await d.drop(2);
        await p.waitForTimeout(1100);
        const skill = await center(p, '.touch-ability');
        await d.set(4, skill);
        assert.equal(await active(p, 'aim'), 'false');
        assert.equal(await active(p, 'move'), 'false');
        await d.set(4, { x: skill.x + 175, y: skill.y - 30 });
        await d.drop(4);
        await p.waitForTimeout(100);
        assert.equal(Number((await state(p)).abilityCooldownMs), 0);
        for (const [id, x, k] of [
          [1, 1, 'move'],
          [2, width - 1, 'aim'],
        ]) {
          await d.set(id, { x, y: height - 1 });
          const m = await metrics(p, k);
          assert.ok(m.originY >= height * 0.72 - 0.5 && m.originY <= height * 0.82 + 0.5);
          assert.ok(m.x >= 21.5 && m.x + m.width <= width - 21.5);
          await d.drop(id);
        }
        pass(
          label +
            ': 80-96px bases / 32-40px knobs, lower fixed origins, unchanged calibration, multi-touch fire + Jump, ability ownership/cancel and safe edges',
        );
      }
      await d.cancel();
      await p.close();
    }
  assert.deepEqual(errors, []);
  writeFileSync(
    path.join(out, 'results.json'),
    JSON.stringify(
      {
        base,
        before,
        passes,
        errors,
        evidence,
        scope: 'Real Practice with native Chrome CDP multi-touch; no game-state writes',
      },
      null,
      2,
    ),
  );
} catch (e) {
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(out, 'failure.png') });
  throw e;
} finally {
  await browser.close();
}
