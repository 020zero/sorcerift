import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const out = process.env.STRIKE_QA_ROOT || '../../work/phase11/defeat',
  base = process.env.STRIKE_URL || 'http://127.0.0.1:4182';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [];
try {
  const p = await b.newPage({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route(
    /(?:\/src\/survival\/model.ts(?:\?.*)?|\/assets\/SurvivalApp-[^/]+\.js)$/,
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: (await response.text()).replace(
          /snapshot\(\)\s*\{/,
          'snapshot(){window.__survivalRun=this;if(!window.__deathFixture){window.__deathFixture=true;this.wave=4;this.queue=[];this.warnings=[];this.beginWave();this.hero.body.x=1986;this.hero.body.y=this.game.pickups[0].box.y-20;this.hero.body.grounded=true;}',
        ),
      });
    },
  );
  await p.goto(base);
  await p.getByRole('button', { name: 'Practice', exact: true }).click();
  await p.getByRole('button', { name: 'Survival', exact: true }).click();
  await p.getByRole('button', { name: 'Select Gothic Citadel arena', exact: true }).click();
  await p.getByRole('button', { name: 'Difficulty hard', exact: true }).click();
  await p.getByRole('button', { name: 'START SURVIVAL', exact: true }).click();
  await p.waitForFunction(() => window.__survivalRun?.hero.life.health < 100, null, {
    timeout: 25000,
  });
  await p.screenshot({ path: out + '/actual-boss-damage-phone.png' });
  await p.getByRole('dialog', { name: 'Survival results' }).waitFor({ timeout: 65000 });
  assert.equal(await p.evaluate(() => window.__survivalRun.hero.life.health), 0);
  const deaths = await p.evaluate(() => window.__survivalRun.hero.life.deaths);
  await p.waitForTimeout(3500);
  assert.equal(await p.evaluate(() => window.__survivalRun.hero.life.health), 0);
  assert.equal(await p.evaluate(() => window.__survivalRun.hero.life.deaths), deaths);
  await p.screenshot({ path: out + '/actual-defeat-phone.png' });
  await p.getByRole('button', { name: 'Try Again', exact: true }).click();
  await p.waitForFunction(
    () =>
      window.__survivalRun.wave === 1 &&
      !window.__survivalRun.over &&
      !document.querySelector('.survival-loading'),
  );
  assert.equal(await p.evaluate(() => window.__survivalRun.hero.life.health), 100);
  assert.deepEqual(errors, []);
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        checks: [
          'real boss spells damage the player',
          'actual lethal damage opens results',
          'no automatic PvP respawn',
          'retry resets to wave one and 100 HP',
        ],
        errors,
        scope:
          'Test-only wave-five/courtyard start; player HP and enemy attacks are unchanged. Defeat is caused by real attacks, not a debug damage call.',
      },
      null,
      2,
    ),
  );
  console.log('PASS real lethal boss attacks, permanent run defeat and fresh retry');
} finally {
  await b.close();
}
