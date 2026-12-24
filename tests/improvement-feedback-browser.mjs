import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fireOnce } from './touch-basic.mjs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4178',
  out = '../../work/game-improvements/phase2';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [],
  records = [];
try {
  for (const mobile of [false, true])
    for (const mage of ['Wanderer', 'Fire', 'Lightning', 'Wizard']) {
      const p = await b.newPage({
        viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
        hasTouch: mobile,
        isMobile: mobile,
      });
      p.on('pageerror', (e) => errors.push(e.message));
      await p.route(/\/src\/game\/Arena.ts(?:\?.*)?$/, async (r) => {
        const response = await r.fetch();
        await r.fulfill({
          response,
          body: (await response.text()).replace(
            /super\(["']arena["']\)/,
            (m) => m + ';window.__arena=this',
          ),
        });
      });
      await p.goto(base);
      await p.getByRole('button', { name: 'Practice', exact: true }).click();
      await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
      await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
      await p.waitForFunction(() => window.__arena?.player.body.blocked.down);
      await p.keyboard.press('Space');
      await p.waitForTimeout(140);
      await p.keyboard.press('Space');
      await p.waitForFunction(() => window.__arena.feedback.cues.some((c) => c.kind === 'double'));
      await p.waitForFunction(
        () => document.querySelector('.game-host').dataset.jumpsRemaining === '0',
      );
      await p.screenshot({
        path: out + '/' + mage.toLowerCase() + '-' + (mobile ? 'phone' : 'desktop') + '-jump.png',
      });
      await p.waitForFunction(() => window.__arena.player.body.blocked.down);
      if (mobile) await fireOnce(p, { angle: 0 });
      else await p.keyboard.press('f');
      await p.waitForFunction(() => window.__arena.combat.shots === 1);
      await p.waitForFunction(() => window.__arena.feedback.cues.some((c) => c.kind === 'blocked'));
      const result = await p.evaluate(() => ({
        cues: window.__arena.feedback.cues.length,
        pool: window.__arena.feedback.pool.length,
        kind: window.__arena.feedback.cues.at(-1).kind,
        shots: window.__arena.combat.shots,
      }));
      assert.equal(result.cues + result.pool, 12);
      await p.screenshot({
        path: out + '/' + mage.toLowerCase() + '-' + (mobile ? 'phone' : 'desktop') + '-impact.png',
      });
      records.push({ mage, mobile, ...result });
      console.log(
        'PASS ' +
          mage +
          '/' +
          (mobile ? 'phone' : 'desktop') +
          ': real double jump, real spell impact, bounded feedback',
      );
      await p.close();
    }
  assert.deepEqual(errors, []);
  writeFileSync(out + '/results.json', JSON.stringify({ records, errors }, null, 2));
} finally {
  await b.close();
}
