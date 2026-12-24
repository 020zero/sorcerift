import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4183',
  out = process.env.STRIKE_QA_ROOT || '../../work/phase11/targeting';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [];
const own = async (p) =>
  p
    .locator('.survival-host')
    .evaluate((e) => JSON.parse(e.dataset.state).players.find((p) => p.id === 'hero'));
try {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.log('PAGE ERROR', e.stack);
  });
  await p.goto(base);
  await p.getByRole('button', { name: 'Practice', exact: true }).click();
  await p.getByRole('button', { name: 'Survival', exact: true }).click();
  await p.getByRole('button', { name: 'Select Wanderer', exact: true }).click();
  await p.getByRole('button', { name: 'Select Arcane Skywood arena', exact: true }).click();
  await p.getByRole('button', { name: 'Difficulty easy', exact: true }).click();
  await p.getByRole('button', { name: 'START SURVIVAL', exact: true }).click();
  await p.waitForFunction(
    () =>
      Number(document.querySelector('.survival-host')?.dataset.zoom) > 0 &&
      !document.querySelector('.survival-loading'),
  );
  await p.waitForTimeout(500);
  const h = await own(p),
    view = await p.locator('.survival-host').evaluate((e) => ({ ...e.dataset })),
    point = { x: h.x + 14 + 220, y: h.y + 60 },
    screen = {
      x: (point.x - Number(view.viewX)) * Number(view.zoom),
      y: (point.y - Number(view.viewY)) * Number(view.zoom),
    };
  await p.mouse.move(screen.x, screen.y, { steps: 4 });
  await p.waitForTimeout(100);
  await p.keyboard.down('q');
  await p.waitForFunction(
    () =>
      JSON.parse(document.querySelector('.survival-host').dataset.phasePreview || 'null')?.valid,
  );
  await p.keyboard.press('Escape');
  await p.keyboard.up('q');
  assert.equal((await own(p)).casts, 0);
  assert.equal((await own(p)).cooldownMs, 0);
  assert.equal(await p.getByRole('dialog', { name: 'Survival pause' }).count(), 0);
  await p.keyboard.down('q');
  await p.waitForTimeout(150);
  await p.keyboard.up('q');
  await p.waitForFunction(
    () =>
      JSON.parse(document.querySelector('.survival-host').dataset.state).players.find(
        (p) => p.id === 'hero',
      ).casts === 1,
  );
  assert.ok((await own(p)).cooldownMs > 12000);
  await p.locator('.survival-cooldown').waitFor();
  assert.match(await p.locator('.survival-cooldown').innerText(), /^Q \d+s$/);
  await p.keyboard.press('q');
  await p.waitForTimeout(250);
  assert.equal((await own(p)).casts, 1);
  await p.screenshot({ path: out + '/desktop-phase-cooldown.png' });
  await p.getByRole('button', { name: 'Pause survival' }).click();
  await p.getByRole('button', { name: 'Back to Practice', exact: true }).click();
  await p.getByRole('button', { name: 'Survival', exact: true }).click();
  await p.setViewportSize({ width: 667, height: 375 });
  await p.waitForTimeout(150);
  for (const button of await p.locator('.survival-setup-grid button').all()) {
    const r = await button.boundingBox();
    assert.ok(r.height >= 48 && r.y >= 0 && r.y + r.height <= 375);
  }
  await p.screenshot({ path: out + '/small-phone-setup.png' });
  assert.deepEqual(errors, []);
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        checks: [
          'desktop Q preview and cancellation',
          'cancel does not consume cooldown',
          'actual Phase Shift starts 14s cooldown',
          'inline desktop cooldown readable',
          'repeat Q cannot bypass cooldown',
          '667x375 setup retains all choices and 48px targets',
        ],
        errors,
        scope: 'Actual compiled UI input with no wave, HP or damage fixture',
      },
      null,
      2,
    ),
  );
  console.log('PASS actual desktop Phase Shift, cancel/cooldown, and small-phone setup');
} finally {
  await b.close();
}
