import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const base = process.env.STRIKE_URL,
  staging = process.env.SORCERIFT_EXPECT_TEST === '1',
  qa = path.resolve(process.env.STRIKE_QA_ROOT);
assert.ok(base && process.env.STRIKE_QA_ROOT, 'Explicit public URL and output directory required');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [],
  results = [],
  requests = [];
try {
  for (const [mi, mage] of ['Wanderer', 'Fire', 'Lightning', 'Wizard'].entries())
    for (const [ai, map] of ['skywood', 'marsh', 'citadel'].entries()) {
      const mobile = (mi + ai) % 2 === 0,
        p = await browser.newPage({
          viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
          hasTouch: mobile,
          isMobile: mobile,
        });
      p.on('pageerror', (e) => errors.push(e.message));
      p.on('request', (r) => {
        if (/\/api\//.test(r.url())) requests.push(r.url());
      });
      await p.route(/Arena(?:-[^/]+)?\.(?:ts|js)(?:\?.*)?$/, async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          body: (await response.text()).replace(
            /super\(["']arena["']\)/,
            (m) => m + ';window.__qaArena=this',
          ),
        });
      });
      await p.goto(base);
      await p.getByRole('button', { name: 'Practice', exact: true }).click();
      await p.getByRole('button', { name: 'Training', exact: true }).click();
      await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
      await p.locator('.map-choice').nth(ai).click();
      await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
      await p.locator('.game-host[data-grounded=true]').waitFor();
      assert.equal(await p.locator('.environment-indicator').count(), staging ? 1 : 0);
      assert.equal((await p.title()).startsWith('[TEST]'), staging);
      const host = p.locator('.game-host');
      assert.equal(await host.getAttribute('data-character-id'), mage.toLowerCase());
      assert.equal(await host.getAttribute('data-map-id'), map);
      const start = Number(await host.getAttribute('data-player-x'));
      await p.locator('canvas').focus();
      await p.keyboard.down('a');
      try {
        await p.waitForFunction(
          (start) => Number(document.querySelector('.game-host').dataset.playerX) < start - 50,
          start,
          { timeout: 4000 },
        );
      } catch (error) {
        console.log(
          'FAIL MOVEMENT',
          mage,
          map,
          await p.locator('.game-host').evaluate((e) => ({ ...e.dataset })),
          await p.evaluate(() => ({
            active: window.__qaArena?.activePractice,
            paused: window.__qaArena?.pausedPractice,
            down: window.__qaArena?.keys.right.isDown,
            enabled: window.__qaArena?.input.keyboard.enabled,
            focus: document.activeElement?.tagName,
          })),
        );
        await p.screenshot({ path: path.join(qa, 'movement-failure.png') });
        throw error;
      } finally {
        await p.keyboard.up('a');
      }
      assert.ok(Number(await host.getAttribute('data-player-x')) < start - 50);
      await p.keyboard.press('Space');
      await p.waitForTimeout(100);
      await p.keyboard.press('Space');
      await p.waitForFunction(
        () => document.querySelector('.game-host').dataset.jumpsRemaining === '0',
      );
      await p.locator('.game-host[data-grounded=true]').waitFor();
      const shots = Number(await host.getAttribute('data-shots'));
      await p.keyboard.press('f');
      await p.waitForFunction(
        (n) => Number(document.querySelector('.game-host').dataset.shots) > n,
        shots,
      );
      assert.equal(await p.locator('.spell-hud,.ability-hud,.online-spells').count(), 0);
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      if (mobile) {
        assert.ok(await p.locator('.move-stick').isVisible());
        assert.ok(await p.locator('.aim-stick').isVisible());
        assert.ok(await p.locator('.touch-ability').isVisible());
      }
      if (staging) {
        const badge = await p.locator('.environment-indicator').boundingBox();
        assert.ok(
          badge.x >= 0 && badge.y >= 0 && badge.y + badge.height <= p.viewportSize().height,
        );
        for (const selector of ['.player-hud', '.timer', '.touch-jump', '.touch-ability']) {
          const el = p.locator(selector).first();
          if (await el.isVisible()) {
            const box = await el.boundingBox();
            assert.ok(
              badge.x + badge.width <= box.x ||
                badge.x >= box.x + box.width ||
                badge.y + badge.height <= box.y ||
                badge.y >= box.y + box.height,
              'TEST badge overlaps ' + selector,
            );
          }
        }
      }
      const file = `${map}-${mage.toLowerCase()}-${mobile ? 'mobile' : 'desktop'}.png`;
      await p.screenshot({ path: path.join(qa, file) });
      results.push({ mage, map, mobile, file });
      console.log(
        `PASS ${mage}/${map}: public Practice, move, double jump, cast, ${mobile ? 'mobile' : 'desktop'} layout and environment label`,
      );
      await p.close();
    }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, [], 'Practice should work without multiplayer API');
  writeFileSync(
    path.join(qa, 'results.json'),
    JSON.stringify({ base, staging, results, errors }, null, 2),
  );
} finally {
  await browser.close();
}
