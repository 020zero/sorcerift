import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { livingLayout } from '../src/game/livingState.ts';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:8795',
  out = path.resolve(process.env.STRIKE_QA_ROOT || '../../work/living-arenas/online');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [],
  records = [];
const state = (p) => p.locator('.online-host').getAttribute('data-state').then(JSON.parse);
async function open(mobile) {
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
    hasTouch: mobile,
    isMobile: mobile,
  });
  await ctx.route(/OnlineScene.*\.(?:ts|js)(?:\?.*)?$/, async (r) => {
    const response = await r.fetch();
    await r.fulfill({
      response,
      body: (await response.text()).replace(
        /super\(["']online-arena["']\)/,
        (m) => m + ';window.__onlineScene=this',
      ),
    });
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + '/?mode=online');
  return p;
}
try {
  for (const map of ['skywood', 'marsh', 'citadel']) {
    const a = await open(false),
      b = await open(true);
    await a.getByLabel('Player name').fill('Living host');
    await a.getByRole('button', { name: 'Create Private Room', exact: true }).click();
    const code = await a.locator('.room-code').innerText();
    await a.getByLabel('Online arena').selectOption(map);
    await b.getByLabel('Player name').fill('Living phone');
    await b.getByLabel('Room code').fill(code);
    await b.getByRole('button', { name: 'Join Room', exact: true }).click();
    for (const p of [a, b]) await p.getByRole('button', { name: 'Ready', exact: true }).click();
    await a.getByRole('button', { name: 'Start Match', exact: true }).click();
    for (const p of [a, b])
      await p.waitForFunction(
        () => document.querySelector('.online-host')?.dataset.controls === '1',
      );
    await a.waitForFunction(
      () => !JSON.parse(document.querySelector('.online-host').dataset.state).countdownMs,
    );
    assert.ok(
      (await state(a)).environment.every((p) => p.v === 0),
      'new room starts clean',
    );
    const aId = await a.locator('.online-host').getAttribute('data-player-id');
    const prop = livingLayout(map)[0];
    await a.locator('canvas').focus();
    const d = await a.locator('.online-host').evaluate((e) => ({ ...e.dataset }));
    await a.mouse.move(
      (prop.x + 14 - Number(d.viewX)) * Number(d.zoom),
      (prop.y + 10 - Number(d.viewY)) * Number(d.zoom),
    );
    for (let n = 1; n <= 3; n++) {
      await a.waitForFunction(() => {
        const e = document.querySelector('.online-host'),
          s = JSON.parse(e.dataset.state);
        return s.players.find((p) => p.id === e.dataset.playerId).attackMs === 0;
      });
      await a.keyboard.press('f');
      for (const p of [a, b])
        await p.waitForFunction((n) => window.__onlineScene?.environment.livingState[0].v === n, n);
      assert.deepEqual((await state(a)).environment, (await state(b)).environment);
      if (prop.limit) {
        const s = await state(a);
        assert.equal(
          s.combat.find((c) => c.owner === aId).projectiles.length,
          0,
          'Server must consume the actual projectile',
        );
      }
    }
    const result = await state(a);
    assert.equal(result.environment[0].hits, prop.limit ? 3 : 0);
    assert.ok(result.players.every((p) => p.health === 100));
    assert.ok(result.players.every((p) => p.kills === 0));
    await a.screenshot({ path: path.join(out, map + '-desktop.png') });
    await b.screenshot({ path: path.join(out, map + '-phone.png') });
    records.push({
      map,
      environment: result.environment,
      health: result.players.map((p) => p.health),
    });
    console.log(
      'PASS ' +
        map +
        ': two independent renderers receive identical server-owned prop destruction; player health and scoring unaffected',
    );
    for (const p of [a, b]) {
      await p.getByRole('button', { name: 'Leave', exact: true }).click();
      await p.context().close();
    }
  }
  assert.deepEqual(errors, []);
  writeFileSync(path.join(out, 'results.json'), JSON.stringify({ records, errors }, null, 2));
} finally {
  await browser.close();
}
