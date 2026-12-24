import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { state } from './arena-navigation.mjs';
const phase = process.env.STRIKE_UI_PHASE ?? 'after',
  qa = path.resolve('../../work/aim-fire/qa/' + phase);
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  evidence = [],
  errors = [];
const wait = (p, k, v) =>
  p.waitForFunction(
    ({ k, v }) => document.querySelector('.game-host')?.getAttribute('data-' + k) === String(v),
    { k, v },
    { timeout: 15000 },
  );
async function shot(p, name) {
  await p.screenshot({ path: path.join(qa, name + '.png') });
}
try {
  for (const [name, width, height, mobile] of [
    ['desktop', 1440, 900, false],
    ['portrait', 390, 844, true],
    ['landscape', 844, 390, true],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      hasTouch: mobile,
      isMobile: mobile,
      deviceScaleFactor: 1,
    });
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto('http://127.0.0.1:4173/');
    await p.getByRole('button', { name: 'Practice' }).waitFor();
    await shot(p, name + '-menu');
    await p.getByRole('button', { name: 'How to play' }).click();
    await shot(p, name + '-help');
    await p.keyboard.press('Escape');
    await p.getByRole('button', { name: 'Settings', exact: true }).first().click();
    await shot(p, name + '-settings-menu');
    await p.getByRole('button', { name: 'Close dialog' }).click();
    await p.getByRole('button', { name: 'Practice' }).click();
    await p.getByRole('button', { name: 'Select Fire', exact: true }).click();
    await shot(p, name + '-selection');
    await p.getByRole('button', { name: 'START PRACTICE' }).click();
    await wait(p, 'grounded', true);
    await p.waitForTimeout(1700);
    await shot(p, name + '-hud');
    const boxes = await p.locator('.touch-stick,.touch-jump,.touch-ability').evaluateAll((es) =>
      es
        .filter((e) => e.getBoundingClientRect().width && getComputedStyle(e).display !== 'none')
        .map((e) => {
          const b = e.getBoundingClientRect();
          return { class: e.className, x: b.x, y: b.y, w: b.width, h: b.height };
        }),
    );
    evidence.push({ name, width, height, boxes, state: await state(p) });
    if (mobile) {
      const c = await p.context().newCDPSession(p),
        a = await p.locator('.touch-ability').boundingBox(),
        origin = { id: 3, x: a.x + a.width / 2, y: a.y + a.height / 2 },
        pt = { ...origin, x: origin.x + 18, y: origin.y - 24 };
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [origin] });
      await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt] });
      await wait(p, 'targeting-valid', true);
      await shot(p, name + '-targeting');
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [pt] });
    } else {
      const s = await state(p);
      await p.mouse.move(
        (760 - Number(s.viewX)) * Number(s.zoom),
        (850 - Number(s.viewY)) * Number(s.zoom),
      );
      await p.keyboard.down('q');
      await wait(p, 'targeting-valid', true);
      await shot(p, name + '-targeting');
      await p.keyboard.up('q');
    }
    await wait(p, 'ability-result', 'METEOR IMPACT');
    assert.equal((await state(p)).abilityCasts, '1');
    await shot(p, name + '-cooldown');
    await p.getByRole('button', { name: 'Pause practice' }).click();
    await shot(p, name + '-pause');
    await p.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
    await p.getByRole('button', { name: 'Settings', exact: true }).first().click();
    await shot(p, name + '-settings-practice');
    await p.getByRole('button', { name: 'Close dialog' }).click();
    await p.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
    await p.close();
    console.log(
      'PASS ' +
        phase +
        ' ' +
        name +
        ' actual menu, selection, HUD, target, cooldown, pause and settings captures',
    );
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    path.join(qa, 'results.json'),
    JSON.stringify({ phase, evidence, errors }, null, 2),
  );
} finally {
  await browser.close();
}
