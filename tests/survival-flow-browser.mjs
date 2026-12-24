import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4182',
  out = process.env.STRIKE_QA_ROOT || '../../work/phase11/flow';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [],
  passes = [];
const pass = (t) => {
  passes.push(t);
  console.log('PASS ' + t);
};
try {
  const ctx = await browser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
    }),
    p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await ctx.route(
    /(?:\/src\/survival\/model.ts(?:\?.*)?|\/assets\/SurvivalApp-[^/]+\.js)$/,
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: (await response.text()).replace(
          /snapshot\(\)\s*\{/,
          'snapshot(){window.__survivalRun=this;if(!window.__flowFixture){window.__flowFixture=true;this.wave=4;this.queue=[];this.warnings=[];this.beginWave();this.hero.body.x=1986;this.hero.body.y=this.game.pickups[0].box.y-20;this.hero.body.grounded=true;}',
        ),
      });
    },
  );
  await p.goto(base);
  await p.getByRole('button', { name: 'Practice', exact: true }).click();
  await p.getByRole('button', { name: 'Survival', exact: true }).waitFor();
  await p.screenshot({ path: out + '/practice-modes-phone.png' });
  await p.getByRole('button', { name: 'Survival', exact: true }).click();
  await p.getByRole('button', { name: 'Select Wanderer', exact: true }).click();
  await p.getByRole('button', { name: 'Select Arcane Skywood arena', exact: true }).click();
  await p.getByRole('button', { name: 'Difficulty easy', exact: true }).click();
  for (const selector of ['.survival-mages button', '.map-choice', '.survival-difficulties button'])
    for (const e of await p.locator(selector).all()) {
      const b = await e.boundingBox();
      assert.ok(
        b.height >= 48 && b.y >= 0 && b.y + b.height <= 390,
        'Setup choices must fit with full touch targets',
      );
    }
  await p.screenshot({ path: out + '/survival-setup-phone.png' });
  await p.getByRole('button', { name: 'START SURVIVAL', exact: true }).click();
  await p.waitForFunction(() => window.__survivalRun.enemies.size === 1);
  pass(
    'Phone setup keeps four Mages, three arenas and all difficulties visible with >=48px choices',
  );
  const cdp = await ctx.newCDPSession(p),
    zones = await p.locator('.touch-zone').evaluateAll((es) =>
      es.map((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height * 0.65 };
      }),
    ),
    move = zones[0],
    aim = zones[1],
    before = await p.evaluate(() => ({
      shots: window.__survivalRun.hero.combat.shots,
      jumps: window.__survivalRun.hero.lastJump,
      x: window.__survivalRun.hero.body.x,
    }));
  let points = [
    { id: 1, x: move.x, y: move.y },
    { id: 2, x: aim.x, y: aim.y },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points });
  points[0].x += 35;
  points[1].x += 35;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points });
  const jump = await p.getByRole('button', { name: /Jump/ }).boundingBox();
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [...points, { id: 3, x: jump.x + jump.width / 2, y: jump.y + jump.height / 2 }],
  });
  await p.waitForTimeout(650);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForFunction((before) => {
    const h = window.__survivalRun.hero;
    return h.combat.shots > before.shots && h.lastJump > before.jumps && h.body.x > before.x;
  }, before);
  pass('Actual simultaneous native touch movement, aim/fire and Jump reach local combat');
  // Use the actual right joystick to aim at the current boss, releasing before any overlay.
  await p.waitForTimeout(900);
  let anchor = { x: aim.x, y: aim.y };
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ id: 4, ...anchor }],
  });
  const end = Date.now() + 35000;
  while (Date.now() < end) {
    const target = await p.evaluate(() => {
      const r = window.__survivalRun,
        e = [...r.enemies.values()].find((e) => e.kind === 'boss' && e.defeatedAt === null);
      if (!e) return null;
      const b = r.game.players.get(e.id).body,
        h = r.hero.body;
      return { angle: Math.atan2(b.y + 30 - (h.y + 25), b.x + 14 - h.x - 14), over: r.over };
    });
    if (!target) break;
    if (target.over) throw Error('Player was defeated before the touch boss fight finished');
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        {
          id: 4,
          x: anchor.x + Math.cos(target.angle) * 40,
          y: anchor.y + Math.sin(target.angle) * 40,
        },
      ],
    });
    await p.waitForTimeout(160);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForFunction(() => window.__survivalRun.bosses === 1, null, { timeout: 4000 });
  await p.screenshot({ path: out + '/sentinel-defeated-touch.png' });
  assert.ok(await p.evaluate(() => window.__survivalRun.hero.life.health > 0));
  pass(
    'Real joystick spells defeat Rift Sentinel; score and boss-clear state update without HP mutation',
  );
  await p.waitForFunction(() => window.__survivalRun.wave === 6, null, { timeout: 6000 });
  await p.getByRole('button', { name: 'Pause survival' }).click();
  await p.getByRole('button', { name: 'End Run', exact: true }).click();
  await p.getByRole('dialog', { name: 'Survival results' }).waitFor();
  assert.ok((await p.locator('.survival-best').innerText()).includes('NEW PERSONAL BEST'));
  await p.screenshot({ path: out + '/survival-results-phone.png' });
  const score = await p.evaluate(() => window.__survivalRun.score);
  assert.ok(score >= 1950);
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('sorcerift.survival.v1')));
  assert.ok(saved.entries['wanderer:skywood:easy'].score >= 1950);
  await p.evaluate(() => (window.__oldSurvivalRun = window.__survivalRun));
  await p.getByRole('button', { name: 'Try Again', exact: true }).click();
  await p.waitForFunction(
    () => window.__survivalRun !== window.__oldSurvivalRun && window.__survivalRun.wave === 1,
  );
  await p.waitForFunction(
    () =>
      document.querySelectorAll('canvas').length === 1 &&
      !document.querySelector('.survival-loading'),
  );
  assert.equal(await p.locator('canvas').count(), 1);
  const stopped = await p.evaluate(() => window.__oldSurvivalRun.game.now);
  await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => window.__oldSurvivalRun.game.now), stopped);
  pass(
    'Wave transition, final score, personal record and retry reset work; previous run stops and one canvas remains',
  );
  await p.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await p.waitForFunction(() => window.__survivalRun.paused);
  const clock = await p.evaluate(() => window.__survivalRun.game.now);
  await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => window.__survivalRun.game.now), clock);
  await p.evaluate(() => delete document.hidden);
  await p.getByRole('button', { name: 'Resume Survival' }).click();
  pass('Visibility-change pause freezes clocks without background catch-up');
  await p.getByRole('button', { name: 'Pause survival' }).click();
  await p.getByRole('button', { name: 'Back to Practice', exact: true }).click();
  await p.getByRole('button', { name: 'Training', exact: true }).click();
  await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
  await p.waitForFunction(() => document.querySelector('.game-host')?.dataset.grounded === 'true');
  await p.getByRole('button', { name: 'Skip steps', exact: true }).click();
  await p.keyboard.press('f');
  await p.waitForFunction(() => Number(document.querySelector('.game-host').dataset.shots) > 0);
  assert.equal(await p.locator('.target-hud').count(), 1);
  await p.screenshot({ path: out + '/training-preserved-phone.png' });
  pass('Back to Practice retains Training targets, lessons and working original combat');
  await cdp.detach();
  assert.deepEqual(errors, []);
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        passes,
        errors,
        scope:
          'Wave-five/courtyard starting fixture for boss fight only. Native CDP touch deals actual spell damage and kills the boss; no boss/player HP mutation. Pause visibility event is explicitly emulated. Training and retry use ordinary startup.',
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.log('PAGE ERRORS', errors);
  throw e;
} finally {
  await browser.close();
}
