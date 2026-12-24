import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { platformsFor, spawnsFor } from '../src/game/config.ts';
import { coverPartsFor } from '../src/game/tactics.ts';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4180',
  out = process.env.STRIKE_QA_ROOT || '../../work/phase10/practice';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [],
  missing = [],
  records = [],
  previews = [];
try {
  for (const [map, name] of [
    ['skywood', 'Arcane Skywood'],
    ['marsh', 'Rune Marsh'],
    ['citadel', 'Gothic Citadel'],
  ])
    for (const mobile of process.env.STRIKE_CAPTURE_ONLY ? [true] : [false, true]) {
      const p = await browser.newPage({
        viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
        hasTouch: mobile,
        isMobile: mobile,
      });
      p.on('pageerror', (e) => errors.push(e.message));
      p.on('response', (r) => {
        if (r.status() >= 400) missing.push(r.url());
      });
      await p.route(
        /(?:\/src\/game\/Arena.ts(?:\?.*)?|\/assets\/Arena-[^/]+\.js)$/,
        async (route) => {
          const response = await route.fetch();
          await route.fulfill({
            response,
            body: (await response.text()).replace(
              /super\(["']arena["']\)/,
              (m) => m + ';window.__arena=this',
            ),
          });
        },
      );
      await p.goto(base);
      await p.getByRole('button', { name: 'Practice', exact: true }).click();
      await p.getByRole('button', { name: 'Training', exact: true }).click();
      await p.getByRole('button', { name: 'Select ' + name + ' arena', exact: true }).click();
      await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
      await p.waitForFunction(
        () => document.querySelector('.game-host')?.dataset.grounded === 'true',
      );
      await p.getByRole('button', { name: 'Skip steps', exact: true }).click();
      const observed = await p.evaluate(() => ({
        map: window.__arena.environment.mapId,
        solids: window.__arena.physics.world.staticBodies.size,
        packs: window.__arena.extraPacks.length + 1,
        art: window.__arena.environment.objectCount,
        x: window.__arena.player.x,
        y: window.__arena.player.y,
        zoom: window.__arena.cameras.main.zoom,
      }));
      assert.equal(observed.map, map);
      assert.equal(observed.solids, platformsFor(map).length + coverPartsFor(map).length);
      assert.equal(observed.packs, 3);
      assert.ok(Math.abs(observed.x - spawnsFor(map)[0].x) < 1);
      await p.keyboard.down('d');
      await p.waitForTimeout(130);
      await p.keyboard.press('Space');
      await p.waitForTimeout(120);
      await p.keyboard.press('Space');
      await p.waitForFunction(
        () => document.querySelector('.game-host').dataset.jumpsRemaining === '0',
      );
      await p.keyboard.up('d');
      await p.keyboard.press('f');
      await p.waitForFunction(() => Number(document.querySelector('.game-host').dataset.shots) > 0);
      await p.waitForTimeout(450);
      await p.screenshot({ path: out + '/' + map + '-' + (mobile ? 'phone' : 'desktop') + '.png' });
      const camera = await p.evaluate(() => {
        const c = window.__arena.cameras.main;
        return {
          x: c.worldView.x,
          y: c.worldView.y,
          right: c.worldView.right,
          bottom: c.worldView.bottom,
        };
      });
      assert.ok(
        camera.x >= -0.1 && camera.y >= -0.1 && camera.right <= 4608.1 && camera.bottom <= 1792.1,
      );
      if (mobile) {
        await p.addStyleTag({
          content: '.is-playing > :not(.game-host){visibility:hidden!important}',
        });
        await p.setViewportSize({ width: 1000, height: 850 });
        await p.waitForFunction(
          () => window.__arena.scale.width === 1000 && window.__arena.scale.height === 850,
        );
        await p.waitForTimeout(250);
        await p.evaluate(() => {
          const s = window.__arena,
            focus = {
              skywood: { x: 900, y: 900, zoom: 0.8 },
              marsh: { x: 1300, y: 1000, zoom: 0.8 },
              citadel: { x: 3400, y: 1000, zoom: 0.7 },
            }[s.environment.mapId];
          s.cameras.main.stopFollow().setZoom(focus.zoom).centerOn(focus.x, focus.y);
        });
        await p.waitForTimeout(200);
        const framing = await p.evaluate(() => {
          const c = window.__arena.cameras.main;
          return {
            x: c.worldView.x,
            y: c.worldView.y,
            width: c.worldView.width,
            height: c.worldView.height,
            zoom: c.zoom,
          };
        });
        const focus = {
          skywood: { x: 900, zoom: 0.8 },
          marsh: { x: 1300, zoom: 0.8 },
          citadel: { x: 3400, zoom: 0.7 },
        }[map];
        assert.equal(framing.zoom, focus.zoom);
        assert.ok(
          Math.abs(framing.x + framing.width / 2 - focus.x) < 2,
          'Capture camera must retain the selected landmark center',
        );
        previews.push({ map, ...framing });
        await p.locator('canvas').screenshot({ path: out + '/' + map + '-preview.png' });
        await p.evaluate(() => {
          const s = window.__arena;
          s.cameras.main
            .stopFollow()
            .setZoom(Math.min(1000 / 4608, 850 / 1792))
            .centerOn(2304, 896);
        });
        await p.waitForTimeout(150);
        await p.locator('canvas').screenshot({ path: out + '/' + map + '-overview.png' });
      }
      records.push({ map, mobile, ...observed, camera });
      console.log(
        'PASS ' +
          map +
          '/' +
          (mobile ? 'phone' : 'desktop') +
          ': selected geometry, matching physical surfaces, three packs, movement, double jump, spell and bounded camera',
      );
      await p.close();
    }
  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        records,
        previews,
        errors,
        missing,
        scope:
          'Actual Practice keyboard input and read-only observations. HUD is hidden and camera is reframed only for overview/preview captures; simulation is not altered.',
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.log('ERRORS', errors);
  throw e;
} finally {
  await browser.close();
}
