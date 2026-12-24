import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/aim-fire/qa/after');
mkdirSync(qa, { recursive: true });
const b = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [],
  results = [];
try {
  for (const mage of ['Wanderer', 'Fire', 'Lightning', 'Wizard'])
    for (const [name, width, height, mobile] of [
      ['desktop', 1440, 900, false],
      ['portrait', 390, 844, true],
      ['landscape', 844, 390, true],
    ]) {
      const p = await b.newPage({
        viewport: { width, height },
        hasTouch: mobile,
        isMobile: mobile,
        deviceScaleFactor: 1,
      });
      p.on('pageerror', (e) => errors.push(String(e)));
      await p.goto(process.env.STRIKE_URL || 'http://127.0.0.1:4173/');
      await p.getByRole('button', { name: 'Practice' }).click();
      await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
      await p.getByRole('button', { name: 'START PRACTICE' }).click();
      await p.locator('.game-host[data-grounded=true]').waitFor();
      await p.waitForTimeout(1700);
      assert.equal(
        await p.locator('.spell-hud,.ability-hud,.online-spells,.touch-spell').count(),
        0,
      );
      assert.equal(await p.locator('.player-hud,.timer,.target-hud,.pause-button').count(), 4);
      if (mobile) assert.equal(await p.locator('.aim-stick,.touch-ability').count(), 2);
      await p.screenshot({ path: path.join(qa, mage.toLowerCase() + '-' + name + '-hud.png') });
      results.push({
        mage,
        name,
        state: await p.locator('.game-host').evaluate((e) => ({ ...e.dataset })),
      });
      if (name === 'portrait') {
        const c = await p.context().newCDPSession(p),
          r = await p.locator('.aim-stick').boundingBox(),
          pt = { id: 2, x: r.x + r.width / 2 + 29, y: r.y + r.height / 2 - 16 };
        await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
        await p.waitForFunction(
          () => Number(document.querySelector('.game-host').dataset.shots) > 0,
        );
        assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'true');
        await p.screenshot({ path: path.join(qa, mage.toLowerCase() + '-portrait-aim-fire.png') });
        await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
      await p.close();
      console.log(
        'PASS ' +
          mage +
          ' ' +
          name +
          ': no spell status panels, remaining HUD intact, captured actual game',
      );
    }
  assert.deepEqual(errors, []);
  writeFileSync(path.join(qa, 'results.json'), JSON.stringify({ results, errors }, null, 2));
} finally {
  await b.close();
}
