import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4183',
  out = process.env.STRIKE_QA_ROOT || '../../work/phase13/current';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  records = [],
  errors = [];
try {
  for (const mode of ['Training', 'Survival'])
    for (const mage of ['Wanderer', 'Fire', 'Lightning', 'Wizard']) {
      const ctx = await browser.newContext({
          viewport: { width: 844, height: 390 },
          hasTouch: true,
          isMobile: true,
        }),
        p = await ctx.newPage();
      p.on('pageerror', (e) => errors.push(e.message));
      await ctx.addInitScript(() => localStorage.setItem('strike.coach', 'done'));
      await ctx.route(/\/(?:Arena|OnlineScene)\.(?:ts|js)(?:\?.*)?$/, async (route) => {
        const r = await route.fetch();
        await route.fulfill({
          response: r,
          body: (await r.text()).replace(
            /super\(["'](?:arena|online-arena)["']\)/,
            (s) => s + ';window.__pipelineScene=this',
          ),
        });
      });
      await ctx.route(/\/src\/survival\/model.ts(?:\?.*)?$/, async (route) => {
        const r = await route.fetch();
        await route.fulfill({
          response: r,
          body: (await r.text()).replace(
            /snapshot\(\)\s*\{/,
            'snapshot(){window.__pipelineRun=this;',
          ),
        });
      });
      await p.goto(base);
      await p.getByRole('button', { name: 'Practice', exact: true }).click();
      await p.getByRole('button', { name: mode, exact: true }).click();
      await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
      await p
        .getByRole('button', {
          name: mode === 'Training' ? 'START PRACTICE' : 'START SURVIVAL',
          exact: true,
        })
        .click();
      await p.waitForFunction(
        (mode) =>
          window.__pipelineScene &&
          (mode === 'Training'
            ? window.__pipelineScene.activePractice
            : window.__pipelineRun && window.__pipelineScene.players.size),
        mode,
      );
      await p.waitForTimeout(300);
      await p.evaluate((mode) => {
        const s = window.__pipelineScene,
          c = mode === 'Training' ? s.combat : window.__pipelineRun.hero.combat;
        window.__pipeline = [];
        let record = null;
        window.addEventListener(
          'keydown',
          (e) => {
            if (e.code === 'KeyF' && !e.repeat) {
              record = {
                event: performance.now(),
                request: null,
                shot: null,
                visible: null,
                rejected: 0,
              };
              window.__pipeline.push(record);
            }
          },
          true,
        );
        const request = c.request;
        c.request = function (...args) {
          const at = performance.now(),
            result = request.apply(this, args);
          if (record) {
            if (result && record.request === null) record.request = at;
            else if (!result) record.rejected++;
          }
          return result;
        };
        const advance = c.advance;
        c.advance = function (...args) {
          const shots = this.shots,
            result = advance.apply(this, args);
          if (record && this.shots > shots && record.shot === null) {
            record.shot = performance.now();
            record.simAt = this.timeMs;
          }
          return result;
        };
        const render = s.renderCombat;
        s.renderCombat = function (...args) {
          const r = render.apply(this, args);
          if (record && record.shot !== null && record.visible === null) {
            const visible =
              mode === 'Training'
                ? s.spellSprites.size
                : [...s.effects.keys()].filter((k) => k.startsWith('hero:bolt:')).length;
            if (visible) record.visible = performance.now();
          }
          return r;
        };
      }, mode);
      await p.locator('canvas').focus();
      await p.mouse.move(400, 120);
      for (let n = 0; n < 3; n++) {
        await p.keyboard.press('f');
        await p.waitForTimeout(1150);
      }
      const samples = await p.evaluate(() =>
        window.__pipeline.map((r) => ({
          ...r,
          eventToRequest: r.request === null ? null : r.request - r.event,
          requestToShot: r.shot === null ? null : r.shot - r.request,
          eventToShot: r.shot === null ? null : r.shot - r.event,
          eventToVisible: r.visible === null ? null : r.visible - r.event,
        })),
      );
      records.push({ mode, mage, samples });
      console.log(mode, mage, JSON.stringify(samples));
      await ctx.close();
    }
  writeFileSync(
    out + '/pipeline.json',
    JSON.stringify(
      {
        base,
        records,
        errors,
        scope:
          'Phone-emulated desktop Chrome; real keyboard input, unchanged normal Training/Survival starts. Read-only test instrumentation, no simulation mutation.',
      },
      null,
      2,
    ),
  );
  if (errors.length) throw Error(JSON.stringify(errors));
} finally {
  await browser.close();
}
