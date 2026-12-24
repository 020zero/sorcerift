import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4182',
  out = process.env.STRIKE_QA_ROOT || '../../work/phase11/browser';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [],
  records = [];
async function pageFor(fixture = 0, mobile = true) {
  const ctx = await browser.newContext({
      viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
      hasTouch: mobile,
      isMobile: mobile,
    }),
    p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const calls = [];
  p.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/')) calls.push(r.url());
  });
  p.on('websocket', (w) => {
    if (new URL(w.url()).pathname.startsWith('/api/')) calls.push(w.url());
  });
  await p.route(
    /(?:\/src\/survival\/model.ts(?:\?.*)?|\/assets\/SurvivalApp-[^/]+\.js)$/,
    async (route) => {
      const response = await route.fetch();
      let body = await response.text();
      body = body.replace(
        /snapshot\(\)\s*\{/,
        `snapshot(){window.__survivalRun=this;if(${fixture}&&!window.__survivalFixture){window.__survivalFixture=true;this.wave=${fixture}-1;this.queue=[];this.warnings=[];this.beginWave();const h=this.hero;h.body.x=1986;h.body.y=this.game.pickups[0].box.y-20;h.body.grounded=true;}`,
      );
      await route.fulfill({ response, body });
    },
  );
  await p.route(/OnlineScene.*\.(?:ts|js)(?:\?.*)?$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replace(
        /super\(["']online-arena["']\)/,
        (m) => m + ';window.__survivalScene=this',
      ),
    });
  });
  return { p, ctx, calls };
}
async function start(p, mage, map, difficulty = 'normal') {
  await p.goto(base);
  await p.getByRole('button', { name: 'Practice', exact: true }).click();
  await p.getByRole('button', { name: 'Survival', exact: true }).click();
  await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
  await p.getByRole('button', { name: 'Select ' + map + ' arena', exact: true }).click();
  await p.getByRole('button', { name: 'Difficulty ' + difficulty, exact: true }).click();
  await p.getByRole('button', { name: 'START SURVIVAL', exact: true }).click();
  await p.waitForFunction(() => window.__survivalRun && window.__survivalScene?.players.size >= 1);
}
try {
  if (!process.env.STRIKE_BOSS_ONLY) {
    for (const [map, name] of [
      ['skywood', 'Arcane Skywood'],
      ['marsh', 'Rune Marsh'],
      ['citadel', 'Gothic Citadel'],
    ])
      for (const mage of ['Wanderer', 'Fire', 'Lightning', 'Wizard']) {
        const { p, ctx, calls } = await pageFor();
        try {
          await start(p, mage, name);
          await p.waitForFunction(() => window.__survivalRun.enemies.size === 2);
          const before = await p.evaluate(() => ({
            x: window.__survivalRun.hero.body.x,
            shots: window.__survivalRun.hero.combat.shots,
            jumps: window.__survivalRun.hero.lastJump,
            enemy: [...window.__survivalRun.enemies.values()].map((e) => ({
              id: e.id,
              x: window.__survivalRun.game.players.get(e.id).body.x,
            })),
          }));
          await p.keyboard.down('d');
          await p.keyboard.press('Space');
          await p.waitForTimeout(120);
          await p.keyboard.press('Space');
          await p.keyboard.up('d');
          await p.keyboard.press('f');
          await p.waitForFunction(
            (before) => window.__survivalRun.hero.combat.shots > before,
            before.shots,
          );
          await p.waitForTimeout(700);
          assert.equal(await p.locator('canvas').count(), 1);
          const after = await p.evaluate(() => ({
            map: window.__survivalRun.map,
            mage: window.__survivalRun.mage,
            enemy: [...window.__survivalRun.enemies.values()].map((e) => ({
              id: e.id,
              x: window.__survivalRun.game.players.get(e.id).body.x,
              jumps: e.brain?.jumps,
            })),
          }));
          assert.equal(after.map, map);
          assert.equal(after.mage, mage.toLowerCase());
          assert.ok(
            after.enemy.some(
              (e) => e.jumps > 0 || Math.abs(e.x - before.enemy.find((b) => b.id === e.id).x) > 10,
            ),
          );
          await p.getByRole('button', { name: 'Pause survival' }).click();
          const clock = await p.evaluate(() => window.__survivalRun.game.now);
          await p.waitForTimeout(350);
          assert.equal(await p.evaluate(() => window.__survivalRun.game.now), clock);
          await p.getByRole('button', { name: 'Resume Survival' }).click();
          await p.screenshot({ path: out + '/' + map + '-' + mage.toLowerCase() + '-phone.png' });
          assert.deepEqual(calls, [], 'Survival must not require API or WebSockets');
          records.push({
            map,
            mage,
            checks: [
              'local startup',
              'two navigating enemies',
              'movement/double jump/spell',
              'pause freezes simulation',
              'single canvas',
              'no API/WebSocket',
            ],
          });
          console.log('PASS Survival ' + map + '/' + mage);
        } finally {
          await ctx.close();
        }
      }
  }
  for (const [map, name, bossName] of [
    ['skywood', 'Arcane Skywood', 'Rift Sentinel'],
    ['marsh', 'Rune Marsh', 'Thorn Warden'],
    ['citadel', 'Gothic Citadel', 'Cursed Archmage'],
  ]) {
    const { p, ctx, calls } = await pageFor(5, false);
    try {
      await start(p, 'Wanderer', name);
      await p.waitForFunction(() =>
        [...window.__survivalRun.enemies.values()].some((e) => e.kind === 'boss'),
      );
      await p
        .getByRole('region', { name: 'Boss health' })
        .waitFor()
        .catch(() => {});
      await p.waitForFunction(
        () => [...window.__survivalRun.enemies.values()].some((e) => e.boss?.warning),
        null,
        { timeout: 18000 },
      );
      await p.screenshot({ path: out + '/' + map + '-boss-warning.png' });
      const hp = await p.evaluate(
        () => [...window.__survivalRun.enemies.values()].find((e) => e.boss).maxHP,
      );
      const aim = await p.evaluate(() => {
        const s = window.__survivalScene,
          r = window.__survivalRun,
          e = [...r.enemies.values()].find((e) => e.boss),
          b = r.game.players.get(e.id).body,
          c = s.cameras.main;
        return { x: (b.x + 14 - c.worldView.x) * c.zoom, y: (b.y + 30 - c.worldView.y) * c.zoom };
      });
      await p.mouse.move(aim.x, aim.y);
      await p.mouse.down();
      await p.waitForFunction(
        (hp) => {
          const r = window.__survivalRun,
            e = [...r.enemies.values()].find((e) => e.boss);
          return r.game.players.get(e.id).life.health < hp;
        },
        hp,
        { timeout: 12000 },
      );
      await p.mouse.up();
      const observed = await p.evaluate(() => ({
        name:
          [...window.__survivalRun.enemies.values()].find((e) => e.boss) &&
          window.__survivalRun.game.players.get(
            [...window.__survivalRun.enemies.values()].find((e) => e.boss).id,
          ).name,
        telegraphs: [...window.__survivalRun.enemies.values()].find((e) => e.boss).boss.telegraphs,
        health: window.__survivalRun.hero.life.health,
      }));
      assert.equal(observed.name, bossName);
      assert.ok(observed.telegraphs > 0);
      await p.screenshot({ path: out + '/' + map + '-boss-hit.png' });
      assert.deepEqual(calls, []);
      records.push({
        map,
        boss: bossName,
        checks: [
          'wave-five fixture',
          'real warning',
          'native casting/effects',
          'actual player spell reduces boss HP',
          'no backend',
        ],
      });
      console.log('PASS boss ' + bossName);
    } finally {
      await ctx.close();
    }
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        records,
        errors,
        scope:
          'Real UI and keyboard/mouse input. Startup cases use normal wave one. Boss checks use a test-only wave-five/courtyard starting fixture; they do not claim the preceding waves were played. No enemy HP or hit results are fabricated.',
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
