import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { post, connect, until } from './online-clients.mjs';
const base = process.env.STRIKE_ONLINE_URL || 'http://127.0.0.1:8800',
  out = '../../work/phase10/results-ui';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  bots = [],
  errors = [];
try {
  const p = await browser.newPage({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + '/?mode=online');
  await p.getByLabel('Player name').fill('Results Host');
  await p.getByRole('button', { name: 'Create Private Room' }).click();
  const code = await p.locator('.room-code').innerText();
  for (const mage of ['fire', 'lightning', 'wizard', 'wanderer', 'fire']) {
    const j = await post('/api/join', { name: 'Results ' + (bots.length + 2), mage, code });
    assert.equal(j.status, 200);
    bots.push(await connect(j.data));
  }
  await p.waitForFunction(() => document.querySelectorAll('.online-player-list li').length === 6);
  for (const b of bots) b.send({ type: 'ready', ready: true });
  await p.getByRole('button', { name: 'Ready', exact: true }).click();
  await p.getByRole('button', { name: 'Start Match' }).click();
  await p.getByRole('heading', { name: 'MATCH COMPLETE', exact: true }).waitFor({ timeout: 40000 });
  assert.equal(await p.locator('.online-score tbody tr').count(), 6);
  await until(() => bots.every((b) => b.state.phase === 'finished'));
  const winners = bots[0].state.winnerIds;
  assert.ok(bots.every((b) => JSON.stringify(b.state.winnerIds) === JSON.stringify(winners)));
  await p.screenshot({ path: out + '/six-results-phone.png' });
  await p.getByRole('button', { name: 'Return Room to Lobby' }).click();
  await p.waitForFunction(() => document.querySelectorAll('.online-player-list li').length === 6);
  await until(() =>
    bots.every((b) => b.state.phase === 'lobby' && b.state.players.every((v) => !v.ready)),
  );
  await p.screenshot({ path: out + '/six-rematch-lobby-phone.png' });
  assert.deepEqual(errors, []);
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        players: 6,
        checks: [
          'compiled six-row mobile match-complete dialog',
          'all peers agree on winners',
          'visible host rematch action',
          'same six identities return to unready lobby',
        ],
        errors,
        scope:
          'Actual compiled browser UI plus five independent sockets. Separate local test-only MATCH_SECONDS=15; normal game remains 180 seconds.',
      },
      null,
      2,
    ),
  );
  console.log('PASS compiled six-player results, shared winner state and explicit mobile rematch');
} finally {
  for (const b of bots) b.leave();
  await browser.close();
}
