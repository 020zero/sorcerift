import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { post, connect } from './online-clients.mjs';
const base = process.env.STRIKE_ONLINE_URL || 'http://127.0.0.1:8787',
  qa = process.env.STRIKE_QA_ROOT || '../../work/online/qa/layout';
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
let peer;
const results = [],
  errors = [];
try {
  const context = await browser.newContext({
      viewport: { width: 320, height: 568 },
      hasTouch: true,
      isMobile: true,
    }),
    p = await context.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + '/?mode=online');
  assert.ok(await p.locator('.online-shell').evaluate((e) => e.scrollWidth <= e.clientWidth));
  await p.getByRole('button', { name: 'Create Private Room' }).click();
  const code = await p.locator('.room-code').innerText(),
    j = await post('/api/join', { name: 'Viewport friend', mage: 'fire', code });
  assert.equal(j.status, 200);
  peer = await connect(j.data);
  peer.send({ type: 'ready', ready: true });
  await p.getByRole('button', { name: 'Ready', exact: true }).click();
  await p.getByRole('button', { name: 'Start Match' }).click();
  await p.waitForFunction(
    () => document.querySelector('.online-host')?.dataset.controls === '1',
    null,
    { timeout: 60000 },
  );
  for (const [width, height] of [
    [320, 568],
    [360, 780],
    [430, 932],
    [568, 320],
    [667, 375],
    [896, 414],
    [768, 1024],
    [1024, 768],
    [1440, 900],
    [2560, 1080],
  ]) {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(160);
    assert.equal(await p.locator('.spell-hud,.ability-hud,.online-spells').count(), 0);
    const boxes = await p
      .locator(
        '.online-hud .player-hud,.online-hud .timer,.online-spells,.online-match-top button,.touch-stick,.touch-jump,.touch-ability',
      )
      .evaluateAll((es) =>
        es
          .filter((e) => getComputedStyle(e).display !== 'none')
          .map((e) => {
            const r = e.getBoundingClientRect();
            return { x: r.x, y: r.y, w: r.width, h: r.height, cls: e.className };
          }),
      );
    for (const b of boxes)
      assert.ok(
        b.x >= 0 && b.y >= 0 && b.x + b.w <= width + 0.5 && b.y + b.h <= height + 0.5,
        `${width}x${height}: ${JSON.stringify(b)}`,
      );
    const overlaps = (a, b) =>
      Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 &&
      Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++)
        assert.ok(
          !overlaps(boxes[i], boxes[j]),
          `${width}x${height}: ${boxes[i].cls} overlaps ${boxes[j].cls}`,
        );
    assert.ok(
      await p.locator('.online-hud .player-hud').evaluate((e) => e.scrollWidth <= e.clientWidth),
    );
    await p.screenshot({ path: qa + `/${width}x${height}.png` });
    results.push({ width, height, boxes });
    console.log(
      `PASS Online ${width}x${height}: controls and health/timer panels have no clipping or overlap`,
    );
  }
  assert.deepEqual(errors, []);
  writeFileSync(qa + '/results.json', JSON.stringify({ results, errors }, null, 2));
  await p.getByRole('button', { name: 'Leave', exact: true }).click();
} finally {
  peer?.leave();
  await browser.close();
}
