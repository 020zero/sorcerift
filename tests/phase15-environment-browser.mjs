import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const base = process.env.STRIKE_URL ?? 'http://127.0.0.1:8816';
const output = process.env.STRIKE_QA_ROOT ?? '../../work/phase15/after';
const polished = process.env.STRIKE_PHASE15_BASELINE !== '1';
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const maps = [
  [
    'skywood',
    'Arcane Skywood',
    [
      { x: 750, y: 884 },
      { x: 2304, y: 562 },
      { x: 2350, y: 1230 },
    ],
  ],
  [
    'marsh',
    'Rune Marsh',
    [
      { x: 1160, y: 965 },
      { x: 2285, y: 1090 },
      { x: 3695, y: 930 },
    ],
  ],
  [
    'citadel',
    'Gothic Citadel',
    [
      { x: 760, y: 885 },
      { x: 3355, y: 863 },
      { x: 2285, y: 1255 },
    ],
  ],
];

mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ executablePath: chrome, headless: true });
const errors = [],
  records = [];
const button = (page, name) => page.getByRole('button', { name, exact: true });
const observe = (page) =>
  page.evaluate(() => {
    const s = window.phase15Arena,
      d = document.querySelector('.game-host').dataset,
      env = s.environment;
    return {
      map: env.mapId,
      x: s.player.x,
      y: s.player.y,
      objects: env.objectCount,
      solids: s.physics.world.staticBodies.size,
      platform: d.platformId,
      shots: Number(d.shots),
      packs: s.extraPacks.length + 1,
      living: env.livingMetrics,
      atmosphere: env.atmosphereMetrics,
    };
  });
async function focus(page, point) {
  await page.evaluate(({ x, y }) => {
    const camera = window.phase15Arena.cameras.main;
    camera.stopFollow().centerOn(x, y);
  }, point);
  await page.waitForTimeout(250);
}
async function record(page, map) {
  await page.evaluate(() => {
    const stream = document.querySelector('canvas').captureStream(25);
    const chunks = [];
    const recorder = new MediaRecorder(stream, {
      mimeType: 'video/webm;codecs=vp8',
      videoBitsPerSecond: 4200000,
    });
    recorder.ondataavailable = (event) => chunks.push(event.data);
    recorder.onstop = async () => {
      window.phase15Clip = Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
      stream.getTracks().forEach((track) => track.stop());
    };
    window.phase15Recorder = recorder;
    recorder.start();
  });
  const bounds = await page.locator('canvas').boundingBox();
  await page.mouse.move(bounds.x + bounds.width * 0.74, bounds.y + bounds.height * 0.33);
  await page.keyboard.down('f');
  try {
    await page.keyboard.down('d');
    await page.waitForTimeout(250);
    await page.keyboard.press('Space');
    await page.waitForTimeout(140);
    await page.keyboard.press('Space');
    await page.waitForTimeout(280);
    await page.keyboard.up('d');
    await page.waitForTimeout(1750);
  } finally {
    await page.keyboard.up('d');
    await page.keyboard.up('f');
  }
  await page.waitForTimeout(800);
  await page.evaluate(() => window.phase15Recorder.stop());
  await page.waitForFunction(() => window.phase15Clip?.length > 1000);
  writeFileSync(
    output + '/' + map + '-gameplay.webm',
    Buffer.from(await page.evaluate(() => window.phase15Clip)),
  );
}

try {
  for (const [map, name, views] of maps)
    for (const mobile of [true, false]) {
      const context = await browser.newContext({
        viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
        hasTouch: mobile,
        isMobile: mobile,
      });
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript(() => {
        localStorage.setItem('sorcerift.coachDone', 'true');
        localStorage.setItem('sorcerift.soundMuted', 'true');
      });
      await page.route(
        /(?:\/src\/game\/Arena\.ts(?:\?.*)?|\/assets\/Arena-[^/]+\.js)$/,
        async (route) => {
          const response = await route.fetch();
          const body = (await response.text()).replace(
            /super\(["']arena["']\)/,
            (match) => match + ';window.phase15Arena=this',
          );
          await route.fulfill({ response, body });
        },
      );
      await page.goto(base);
      await button(page, 'Practice').click();
      await button(page, 'Training').click();
      await button(page, 'Select ' + name + ' arena').click();
      await button(page, 'START PRACTICE').click();
      await page.locator('.game-host[data-grounded=true]').waitFor();
      await page.locator('canvas').focus();
      await page.waitForTimeout(250);
      const before = await observe(page),
        type = mobile ? 'phone' : 'desktop';
      assert.equal(before.map, map);
      assert.equal(before.packs, 3);
      await page.screenshot({ path: output + '/' + map + '-' + type + '.png' });
      if (mobile) {
        await record(page, map);
        const played = await observe(page);
        assert.ok(played.shots > before.shots, 'The recorded player must fire');
        assert.ok(played.x > before.x + 20, 'The recorded player must actually move');
        if (polished) {
          await page.locator('.game-host[data-grounded=true]').waitFor();
          const stick = await page.locator('.move-stick').boundingBox();
          const cdp = await context.newCDPSession(page);
          const start = { id: 25, x: stick.x + stick.width / 2, y: stick.y + stick.height / 2 };
          const at = (await observe(page)).x;
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
          try {
            await cdp.send('Input.dispatchTouchEvent', {
              type: 'touchMove',
              touchPoints: [{ ...start, x: start.x - 34 }],
            });
            await page.waitForFunction((x) => window.phase15Arena.player.x < x - 12, at);
          } finally {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          }
          await cdp.detach();
          await button(page, 'Jump').tap();
          await page.waitForFunction(
            () => document.querySelector('.game-host').dataset.grounded === 'false',
          );
          const canvas = page.locator('canvas');
          const core = await page.evaluate(() => window.phase15Arena.environment.atmosphereMetrics);
          assert.ok(core.wisps > 0 && core.motes > 0);
          await button(page, 'Settings').click();
          await page.getByRole('checkbox', { name: 'Low effects', exact: true }).check();
          await button(page, 'Close dialog').click();
          await button(page, 'RESUME EXPLORATION').click();
          await page.waitForFunction(
            () => window.phase15Arena.environment.atmosphereMetrics.reduced,
          );
          const low = await page.evaluate(() => window.phase15Arena.environment.atmosphereMetrics);
          assert.equal(low.motes, 0);
          assert.ok(low.wisps < core.wisps);
          await canvas.screenshot({ path: output + '/' + map + '-low.png' });
        }
      } else {
        for (const [index, point] of views.entries()) {
          await focus(page, point);
          await page
            .locator('canvas')
            .screenshot({ path: output + '/' + map + '-landmark-' + (index + 1) + '.png' });
        }
      }
      records.push({ map, type, ...before });
      console.log('PASS', map, type, 'map, three pickups, native canvas and gameplay evidence');
      await context.close();
    }
  assert.deepEqual(errors, []);
  writeFileSync(
    output + '/results.json',
    JSON.stringify({ base, polished, records, errors }, null, 2),
  );
} finally {
  await browser.close();
}
