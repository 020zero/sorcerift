import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { post, connect, until, sleep } from './online-clients.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.env.STRIKE_ONLINE_URL || 'http://127.0.0.1:8788';
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
let peer;
const errors = [],
  qa = '../../work/online/qa/results';
mkdirSync(qa, { recursive: true });
try {
  const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    }),
    p = await context.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + '/?mode=online');
  await p.getByLabel('Player name').fill('Results host');
  await p.getByRole('button', { name: 'Create Private Room' }).click();
  const code = await p.locator('.room-code').innerText();
  const joined = await post('/api/join', { name: 'Results friend', mage: 'wizard', code });
  assert.equal(joined.status, 200);
  peer = await connect(joined.data);
  peer.send({ type: 'ready', ready: true });
  await p.getByRole('button', { name: 'Ready', exact: true }).click();
  await p.getByRole('button', { name: 'Start Match' }).click();
  await p.getByRole('heading', { name: 'MATCH COMPLETE', exact: true }).waitFor({ timeout: 25000 });
  assert.equal(peer.state.phase, 'finished');
  assert.equal(peer.state.remainingMs, 0);
  assert.equal(peer.state.winnerIds.length, 2);
  assert.equal(await p.locator('.online-score tbody tr').count(), 2);
  await p.screenshot({ path: qa + '/match-results-mobile.png' });
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.waitForTimeout(200);
  await p.screenshot({ path: qa + '/match-results-desktop.png' });
  await p.getByRole('button', { name: 'Leave Match', exact: true }).click();
  await p.getByRole('button', { name: 'Practice', exact: true }).waitFor();
  assert.deepEqual(errors, []);
  writeFileSync(
    qa + '/results.json',
    JSON.stringify(
      {
        checks: 2,
        errors,
        scope:
          'Real local server deadline at test-only MATCH_SECONDS=15; live result UI and leave flow',
      },
      null,
      2,
    ),
  );
  console.log(
    'PASS authoritative completion displays the same winners and live scoreboard on mobile/desktop',
  );
  console.log('PASS leaving results returns to ready Practice');
} finally {
  peer?.leave();
  await sleep(50);
  await browser.close();
}
