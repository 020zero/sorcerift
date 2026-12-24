import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4178',
  out = '../../work/game-improvements/phase7';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  pages = [],
  errors = [];
let activeRoute;
const read = (p) =>
  p
    .locator('.online-host')
    .evaluate((e) => ({ id: e.dataset.playerId, ...JSON.parse(e.dataset.state) }));
try {
  for (let n = 0; n < 2; n++) {
    const p = await browser.newPage({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
    });
    pages.push(p);
    if (n === 0)
      await p.routeWebSocket(/\/socket$/, (route) => {
        activeRoute = route;
        const server = route.connectToServer();
        server.onMessage((m) =>
          setTimeout(() => {
            try {
              route.send(m);
            } catch {}
          }, 30),
        );
        route.onMessage((m) =>
          setTimeout(() => {
            try {
              server.send(m);
            } catch {}
          }, 30),
        );
      });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base + '/?mode=online');
    await p.getByLabel('Player name').fill(n ? 'Reconnect Guest' : 'Reconnect Host');
    if (n) {
      await p.getByLabel('Room code').fill(await pages[0].locator('.room-code').innerText());
      await p.getByRole('button', { name: 'Join Room', exact: true }).click();
    } else await p.getByRole('button', { name: 'Create Private Room', exact: true }).click();
    await p.locator('.room-code').waitFor();
  }
  const [a, b] = pages;
  for (const p of pages) await p.getByRole('button', { name: 'Ready', exact: true }).click();
  await a.getByRole('button', { name: 'Start Match', exact: true }).click();
  await a.waitForFunction(
    () =>
      document.querySelector('.online-host')?.dataset.controls === '1' &&
      !JSON.parse(document.querySelector('.online-host').dataset.state).countdownMs,
  );
  const initial = await read(a),
    id = initial.id;
  await a.keyboard.down('d');
  await a.waitForTimeout(180);
  await activeRoute.close({ code: 4000, reason: 'Local reconnect test' });
  await a.keyboard.up('d');
  await a.waitForFunction(() => document.querySelector('.online-connection-banner'), null, {
    timeout: 5000,
  });
  await a.waitForFunction(() => !document.querySelector('.online-connection-banner'), null, {
    timeout: 10000,
  });
  const returned = await read(a);
  assert.equal(returned.id, id);
  assert.equal(returned.players.length, 2);
  const own = returned.players.find((p) => p.id === id);
  const shots = own.shots;
  await a.waitForTimeout(600);
  const quiet = await read(a);
  assert.equal(quiet.players.find((p) => p.id === id).shots, shots);
  assert.equal(quiet.players.find((p) => p.id === id).vx, 0);
  await a.keyboard.press('Space');
  await a.waitForFunction(
    () => document.querySelector('.online-host').dataset.grounded === 'false',
  );
  await a.screenshot({ path: out + '/phone-reconnected.png' });
  const other = await read(b);
  assert.equal(other.players.find((p) => p.id === id).connected, true);
  assert.deepEqual(errors, []);
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        clients: 2,
        latencyPerDirection: 30,
        identityPreserved: true,
        noQueuedShots: true,
        movementStopped: true,
        newJumpWorks: true,
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    'PASS delayed two-client reconnect retains identity, clears held inputs and pending attacks, and accepts new jump',
  );
} finally {
  for (const p of pages)
    await p
      .getByRole('button', { name: 'Leave', exact: true })
      .click({ timeout: 2000 })
      .catch(() => {});
  await browser.close();
}
