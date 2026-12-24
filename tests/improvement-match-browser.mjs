import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4178',
  out = '../../work/game-improvements/phase4';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  pages = [],
  errors = [];
const state = (p) => p.locator('.online-host').evaluate((e) => JSON.parse(e.dataset.state));
try {
  for (const [i, size] of [
    [844, 390],
    [1440, 900],
  ].entries()) {
    const p = await b.newPage({
      viewport: { width: size[0], height: size[1] },
      hasTouch: i === 0,
      isMobile: i === 0,
    });
    pages.push(p);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base + '/?mode=online');
    await p.getByLabel('Player name').fill(i ? 'Match Guest' : 'Match Host');
    if (i) {
      await p.getByLabel('Room code').fill(await pages[0].locator('.room-code').innerText());
      await p.getByRole('button', { name: 'Join Room', exact: true }).click();
    } else await p.getByRole('button', { name: 'Create Private Room', exact: true }).click();
    await p.locator('.room-code').waitFor();
  }
  const [a, c] = pages;
  await a.getByLabel('Round length').selectOption('90000');
  for (const p of pages) await p.getByRole('button', { name: 'Ready', exact: true }).click();
  await a.getByRole('button', { name: 'Start Match', exact: true }).click();
  await a.locator('.match-countdown').waitFor();
  const first = await state(a);
  assert.equal(first.durationMs, 90000);
  await a.keyboard.down('d');
  await a.keyboard.press('f');
  await a.waitForTimeout(650);
  await a.keyboard.up('d');
  const during = await state(a);
  assert.equal(during.players[0].x, first.players[0].x);
  assert.equal(during.players[0].shots, 0);
  await a.screenshot({ path: out + '/phone-countdown.png' });
  await a.locator('.match-countdown').waitFor({ state: 'hidden' });
  console.log('PASS two-client countdown freezes input and preserves 90-second round');
  await a.keyboard.down('d');
  await a.keyboard.press('Space');
  await a.waitForTimeout(300);
  await a.keyboard.up('d');
  await a.screenshot({ path: out + '/phone-match.png' });
  console.log('Waiting for real authoritative 90-second match completion');
  await a
    .getByRole('heading', { name: 'MATCH COMPLETE', exact: true })
    .waitFor({ timeout: 100000 });
  await c.getByRole('heading', { name: 'MATCH COMPLETE', exact: true }).waitFor();
  const finished = await state(a),
    other = await state(c);
  assert.equal(finished.phase, 'finished');
  assert.deepEqual(finished.winnerIds, other.winnerIds);
  assert.equal(await a.locator('.online-score tbody tr').count(), 2);
  await a.screenshot({ path: out + '/phone-results.png' });
  await c.screenshot({ path: out + '/desktop-results.png' });
  await a.getByRole('button', { name: 'Return Room to Lobby', exact: true }).click();
  for (const p of pages) await p.locator('.room-code').waitFor();
  assert.equal(
    await a.getByRole('button', { name: 'Start Match', exact: true }).isDisabled(),
    true,
  );
  for (const p of pages) await p.getByRole('button', { name: 'Ready', exact: true }).click();
  await a.getByRole('button', { name: 'Start Match', exact: true }).click();
  await a.locator('.match-countdown').waitFor();
  const reset = await state(a);
  assert.ok(reset.players.every((p) => p.kills === 0 && p.damageDealt === 0));
  assert.deepEqual(errors, []);
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        countdown: first.countdownMs,
        durationMs: first.durationMs,
        winnersAgree: true,
        explicitRematch: true,
        statisticsReset: true,
        errors,
      },
      null,
      2,
    ),
  );
  console.log('PASS real results, same winners, explicit lobby/readiness and rematch reset');
} finally {
  for (const p of pages) {
    await p
      .getByRole('button', { name: 'Leave', exact: true })
      .click({ timeout: 2000 })
      .catch(() => {});
    await p
      .getByRole('button', { name: 'Leave Room', exact: true })
      .click({ timeout: 1000 })
      .catch(() => {});
  }
  await b.close();
}
