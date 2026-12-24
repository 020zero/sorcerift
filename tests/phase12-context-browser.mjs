import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
const b = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
try {
  const p = await b.newPage({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route(/OnlineScene.*\.js$/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({
      response: r,
      body: (await r.text()).replace(
        /super\(["']online-arena["']\)/,
        (m) => m + ';window.__contextScene=this',
      ),
    });
  });
  await p.goto('http://127.0.0.1:8801/?perf=1');
  await p.getByRole('button', { name: 'Practice', exact: true }).click();
  await p.getByRole('button', { name: 'Survival', exact: true }).click();
  await p.getByRole('button', { name: 'START SURVIVAL', exact: true }).click();
  await p.waitForFunction(() => window.__contextScene?.connection.state?.now > 1000);
  const before = await p.evaluate(() => {
    const s = window.__contextScene;
    window.__contextExt = s.game.renderer.gl?.getExtension('WEBGL_lose_context');
    return { clock: s.connection.run.game.now, extension: !!window.__contextExt };
  });
  if (before.extension) {
    await p.evaluate(() => window.__contextExt.loseContext());
    await p.waitForTimeout(600);
    const during = await p.evaluate(() => ({
      clock: window.__contextScene.connection.run.game.now,
      paused: window.__contextScene.connection.run.paused,
      lost: window.__contextScene.game.renderer.contextLost,
    }));
    assert.equal(during.paused, true);
    assert.ok(during.clock - before.clock <= 34);
    await p.evaluate(() => window.__contextExt.restoreContext());
    await p.waitForFunction(() => !window.__contextScene.game.renderer.contextLost);
    await p.getByRole('button', { name: 'Resume Survival', exact: true }).click();
    await p.waitForFunction(
      (clock) => window.__contextScene.connection.run.game.now > clock,
      during.clock,
    );
    await p.keyboard.press('f');
    await p.waitForFunction(() => window.__contextScene.connection.run.hero.combat.shots > 0);
    await p.waitForFunction(
      () => document.querySelector('.performance-overlay')?.dataset.performance,
    );
    const diagnostics = await p.locator('.performance-overlay').getAttribute('data-performance');
    await p.screenshot({ path: '../../work/phase12/context/restored-phone.png' });
    mkdirSync('../../work/phase12/context', { recursive: true });
    writeFileSync(
      '../../work/phase12/context/after.json',
      JSON.stringify(
        {
          before,
          during,
          restored: true,
          resumedAndCast: true,
          diagnostics: JSON.parse(diagnostics),
          errors,
          scope: 'Actual WEBGL_lose_context test extension, not a physical GPU reset',
        },
        null,
        2,
      ),
    );
    assert.deepEqual(errors, []);
    console.log(
      'PASS graphics reset pauses, restores, resumes and casts',
      JSON.stringify({ before, during }),
    );
  }
} finally {
  await b.close();
}
