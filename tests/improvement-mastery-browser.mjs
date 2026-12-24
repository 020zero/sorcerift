import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const out = '../../work/game-improvements/phase5',
  base = process.env.STRIKE_URL || 'http://127.0.0.1:4178';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  records = [],
  errors = [];
try {
  for (const mage of ['Wanderer', 'Fire', 'Lightning', 'Wizard']) {
    const p = await b.newPage({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
    });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base);
    await p.getByRole('button', { name: 'Practice', exact: true }).click();
    await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
    await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
    await p.waitForFunction(() => document.querySelector('.game-host').dataset.grounded === 'true');
    const startX = Number(await p.locator('.game-host').getAttribute('data-player-x'));
    await p.keyboard.down('d');
    await p.waitForFunction(
      (x) => Number(document.querySelector('.game-host').dataset.playerX) > x + 70,
      startX,
    );
    await p.keyboard.up('d');
    await p.getByText('STEP 2 / 4', { exact: true }).waitFor();
    await p.keyboard.press('Space');
    await p.waitForTimeout(150);
    await p.keyboard.press('Space');
    await p.getByText('STEP 3 / 4', { exact: true }).waitFor();
    await p.waitForFunction(
      (id) => JSON.parse(localStorage.getItem('sorcerift.mastery') || 'null')?.tracks[id]?.air,
      mage.toLowerCase(),
    );
    await p.getByRole('button', { name: 'Skip steps', exact: true }).click();
    await p.getByRole('button', { name: 'Pause practice', exact: true }).click();
    await p.getByRole('button', { name: 'Return to menu', exact: true }).click();
    await p.getByRole('button', { name: 'MAGE MASTERY', exact: true }).click();
    await p.getByRole('dialog', { name: 'Mage Mastery', exact: true }).waitFor();
    await p.getByText('Complete', { exact: true }).waitFor();
    await p.screenshot({ path: out + '/' + mage.toLowerCase() + '-mastery.png' });
    await p.getByRole('button', { name: 'Close Mastery', exact: true }).click();
    await p.reload();
    await p.getByRole('button', { name: 'MAGE MASTERY', exact: true }).click();
    await p.getByText('Complete', { exact: true }).waitFor();
    const data = await p.evaluate(() => JSON.parse(localStorage.getItem('sorcerift.mastery')));
    assert.equal(data.version, 1);
    assert.ok(data.tracks[mage.toLowerCase()].air);
    assert.ok(
      Object.entries(data.tracks)
        .filter(([id]) => id !== mage.toLowerCase())
        .every(([, t]) => !t.air),
    );
    records.push({ mage, saved: true, otherMagesIndependent: true });
    console.log(
      'PASS ' +
        mage +
        ': contextual steps, actual air jump badge, reload persistence and independent tracks',
    );
    await p.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(out + '/results.json', JSON.stringify({ records, errors }, null, 2));
} finally {
  await b.close();
}
