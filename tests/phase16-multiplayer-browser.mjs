import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const base = process.env.STRIKE_URL ?? 'http://127.0.0.1:8821';
process.env.STRIKE_ONLINE_URL ??= base;
const { post, connect, until } = await import('./online-clients.mjs');
const qa = process.env.STRIKE_QA_ROOT ?? '../../work/phase16/after';
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
mkdirSync(qa, { recursive: true });
const evidence = [],
  errors = [];
const button = (page, name) => page.getByRole('button', { name, exact: true });
const hostState = (page) =>
  page.locator('.online-host').evaluate((node) => JSON.parse(node.dataset.state));
const phone = { width: 844, height: 390 },
  desktop = { width: 1440, height: 900 };
const requestUrl = (flow) => base + '/?mode=online&flow=' + flow + '&audioDebug=1';
const peers = [];
function done(name, details = {}) {
  evidence.push({ name, ...details });
  writeFileSync(qa + '/results.json', JSON.stringify({ checks: evidence, errors }, null, 2));
  console.log('PASS', name);
}
function inspect(page) {
  page.on('pageerror', (error) => errors.push(error.message));
  return page;
}
async function shot(page, name) {
  await page
    .locator('.online-brand img')
    .evaluateAll((images) => Promise.all(images.map((image) => image.decode().catch(() => {}))));
  await page.screenshot({ path: qa + '/' + name + '.png', animations: 'disabled' });
}
async function fit(page, selector) {
  const boxes = await page.locator(selector).evaluateAll((nodes) =>
    nodes.map((node) => {
      const b = node.getBoundingClientRect();
      return { x: b.x, y: b.y, r: b.right, b: b.bottom, h: b.height };
    }),
  );
  assert.ok(boxes.length > 0, selector);
  const size = page.viewportSize();
  for (const box of boxes)
    assert.ok(
      box.x >= -1 && box.y >= -1 && box.r <= size.width + 1 && box.b <= size.height + 1,
      selector + ' cropped at ' + JSON.stringify({ box, size }),
    );
}
async function capturePair(page, name) {
  await shot(page, name + '-phone');
  await page.setViewportSize(desktop);
  await shot(page, name + '-desktop');
  await page.setViewportSize(phone);
}
async function paste(page, code) {
  await page.getByLabel('Room code').evaluate((input, code) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData(
      'text/plain',
      code.slice(0, 4).toLowerCase() + ' - ' + code.slice(4).toLowerCase(),
    );
    input.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    );
  }, code);
  await page.waitForFunction(
    (code) => document.querySelector('.rift-code-input').value === code,
    code,
  );
}
async function startRoom(host, peers, guests = []) {
  for (const peer of peers) peer.send({ type: 'ready', ready: true });
  for (const guest of guests) await button(guest, 'Ready').click();
  assert.equal(await button(host, 'Start Match').isEnabled(), false);
  await button(host, 'Ready').click();
  await button(host, 'Start Match').click();
  await host.locator('.match-countdown').waitFor();
  assert.equal(await host.locator('.touch-controls').count(), 0);
  await host.locator('.touch-controls').waitFor();
  assert.equal(await host.locator('.match-countdown').count(), 0);
}

async function setupAndPrivate(context) {
  const host = inspect(await context.newPage());
  await host.goto(requestUrl('quick'));
  await host.getByRole('heading', { name: 'Quick Match', exact: true }).waitFor();
  await capturePair(host, 'quick');
  let resolve;
  const hold = new Promise((r) => {
    resolve = r;
  });
  await host.route('**/api/quick', async (route) => {
    await hold;
    await route.abort().catch(() => {});
  });
  await button(host, 'Find Match').click();
  await host.getByRole('heading', { name: 'Searching for players', exact: true }).waitFor();
  assert.equal(
    await host
      .locator('.rift-wait')
      .getByText(/connected|estimated/i)
      .count(),
    0,
  );
  await shot(host, 'searching-phone');
  await host.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(
    await host
      .locator('.rift-wait .rift-seal>i')
      .evaluate((node) => getComputedStyle(node).animationName),
    'none',
  );
  await host.emulateMedia({ reducedMotion: 'no-preference' });
  await button(host, 'Cancel matchmaking').click();
  resolve();
  await button(host, 'Find Match').waitFor();
  assert.equal(await host.locator('.online-player-list').count(), 0);
  await host.unroute('**/api/quick');
  done('Quick Match setup and cancel before room assignment');

  await button(host, 'Create').click();
  await host.getByRole('heading', { name: 'Create a Room', exact: true }).waitFor();
  await host.getByLabel('Player name').fill('Rift Keeper');
  await button(host, 'Choose Lightning').click();
  await button(host, 'Select Rune Marsh arena').click();
  await host.getByLabel('Round length').selectOption('90');
  await fit(host, '.rift-entry .rift-primary');
  await capturePair(host, 'private');
  await button(host, 'Create Private Room').click();
  const code = await host.locator('.room-code').innerText();
  await host.waitForFunction(
    () =>
      document
        .querySelector('.rift-lobby-settings .map-choice[aria-pressed=true]')
        ?.getAttribute('aria-label') === 'Select Rune Marsh arena' &&
      document.querySelector('.rift-lobby-settings select')?.value === '90' &&
      !document.querySelector('.rift-lobby-actions button[aria-pressed]')?.disabled,
  );
  await button(host, 'Copy Code').click();
  assert.equal(await host.evaluate(() => navigator.clipboard.readText()), code);
  assert.equal(await host.locator('.rift-slot[data-player-id]').count(), 1);
  assert.equal(await host.locator('.rift-vacant').count(), 5);
  assert.ok(
    await host.locator('.rift-slot.is-self').getByText('Host', { exact: true }).isVisible(),
  );
  done('Private preselection, authoritative arena and duration, active slots and clipboard copy', {
    codeLength: code.length,
  });

  const guest = inspect(await context.newPage());
  await guest.goto(requestUrl('join'));
  await guest.getByRole('heading', { name: 'Join a Room', exact: true }).waitFor();
  await capturePair(guest, 'join');
  await guest.getByLabel('Room code').fill('AAAAAAAA');
  await button(guest, 'Join Room').click();
  await guest
    .getByRole('alert')
    .getByText(/closed|no longer valid/i)
    .waitFor();
  await shot(guest, 'join-error-phone');
  await guest.route('**/api/join', (route) => route.abort('failed'));
  await button(guest, 'Join Room').click();
  await guest
    .getByRole('alert')
    .getByText(/check your connection/i)
    .waitFor();
  await guest.unroute('**/api/join');
  await guest.getByLabel('Player name').fill('Moonweaver');
  await guest.locator('.rift-code-input').selectText();
  await paste(guest, code);
  await guest.setViewportSize({ width: 667, height: 258 });
  await guest.getByLabel('Room code').focus();
  await button(guest, 'Join Room').scrollIntoViewIfNeeded();
  await fit(guest, '.rift-entry .rift-primary');
  await guest.setViewportSize(phone);
  await button(guest, 'Choose Wizard').click();
  await button(guest, 'Join Room').click();
  await guest.locator('.rift-slot.is-self').waitFor();
  const identity = await guest.locator('.rift-slot.is-self').getAttribute('data-player-id');
  await guest.reload();
  await guest.locator('.rift-slot.is-self').waitFor();
  assert.equal(await guest.locator('.rift-slot.is-self').getAttribute('data-player-id'), identity);
  assert.equal(await button(guest, 'Select Arcane Skywood arena').isEnabled(), false);
  assert.equal(await guest.getByLabel('Round length').isEnabled(), false);
  done(
    'Join by pasted code, invalid/expired and network feedback, keyboard-sized viewport and same-slot session resume',
  );

  const privatePeers = [];
  for (const [name, mage] of [
    ['Ember Vale', 'fire'],
    ['Storm Herald', 'lightning'],
    ['Arcane Scholar', 'wanderer'],
    ['Citrine Dawnfire XX', 'fire'],
  ]) {
    const joined = await post('/api/join', { name, mage, code });
    assert.equal(joined.status, 200);
    const peer = await connect(joined.data);
    peers.push(peer);
    privatePeers.push(peer);
  }
  await host.waitForFunction(
    () => document.querySelectorAll('.rift-slot[data-player-id]').length === 6,
  );
  assert.deepEqual(
    await host.locator('.rift-slot').evaluateAll((nodes) => nodes.map((n) => n.dataset.slot)),
    ['1', '2', '3', '4', '5', '6'],
  );
  await capturePair(host, 'lobby');
  await host.setViewportSize({ width: 667, height: 375 });
  await shot(host, 'lobby-small-phone');
  await fit(host, '.rift-slot,.rift-lobby-actions .rift-button');
  await host.setViewportSize(phone);

  const visitor = inspect(await context.newPage());
  await visitor.goto(requestUrl('join'));
  await visitor.getByLabel('Room code').fill(code);
  await button(visitor, 'Join Room').click();
  await visitor
    .getByRole('alert')
    .getByText(/room is full/i)
    .waitFor();
  await startRoom(host, privatePeers, [guest]);
  const match = await hostState(host);
  assert.equal(match.map, 'marsh');
  assert.equal(match.durationMs, 90000);
  assert.equal(match.players.length, 6);
  await button(visitor, 'Join Room').click();
  await visitor
    .getByRole('alert')
    .getByText(/already started/i)
    .waitFor();
  await button(host, 'Scoreboard').click();
  await host.getByRole('dialog', { name: 'Scoreboard' }).waitFor();
  await fit(host, '.rift-standings tbody tr,.rift-score-footer button');
  await button(host, 'Close Scoreboard').click();
  await button(host, 'Leave').click();
  await host.getByRole('dialog', { name: 'Leave match' }).waitFor();
  await shot(host, 'leave-phone');
  await button(host, 'Stay').click();
  await host.locator('.touch-controls').waitFor();
  await button(host, 'Leave').click();
  await button(host, 'Leave Match').click();
  await host.getByRole('button', { name: 'Practice', exact: true }).waitFor();
  for (const peer of privatePeers) peer.leave();
  await guest.close();
  await visitor.close();
  await host.close();
  done(
    'All six slots fit on a 667 Ã— 375 viewport; full/in-progress errors, host start and leave confirmation work',
  );
}

async function quickResults(context) {
  const host = inspect(await context.newPage());
  await host.goto(requestUrl('quick'));
  await host.getByLabel('Player name').fill('Rift Keeper');
  await button(host, 'Find Match').click();
  await host.getByText('Searching for players', { exact: true }).waitFor();
  await shot(host, 'one-player-quick-phone');
  const real = [];
  for (const [name, mage] of [
    ['Moonweaver', 'wizard'],
    ['Ember Vale', 'fire'],
    ['Storm Herald', 'lightning'],
    ['Arcane Scholar', 'wanderer'],
    ['Citrine', 'fire'],
  ]) {
    const joined = await post('/api/quick', { name, mage });
    assert.equal(joined.status, 200);
    const peer = await connect(joined.data);
    peers.push(peer);
    real.push(peer);
  }
  await host.waitForFunction(
    () => document.querySelectorAll('.rift-slot[data-player-id]').length === 6,
  );
  assert.equal(new Set(real.map((p) => p.credentials.code)).size, 1);
  await host.getByText('Match found', { exact: true }).waitFor();
  await host.getByText('6 / 6 connected', { exact: true }).waitFor();
  for (const peer of real) peer.send({ type: 'ready', ready: true });
  await button(host, 'Ready').click();
  await button(host, 'Start Match').click();
  await host.locator('.match-countdown').waitFor();
  assert.equal(await host.locator('.touch-controls').count(), 0);
  await shot(host, 'countdown-phone');
  await host.locator('.touch-controls').waitFor();
  assert.equal(await host.locator('.match-countdown').count(), 0);
  await host.getByRole('dialog', { name: 'Match results' }).waitFor({ timeout: 50000 });
  await host.getByRole('heading', { name: 'Shared Victory', exact: true }).waitFor();
  const result = await hostState(host);
  assert.equal(result.winnerIds.length, 6);
  assert.equal(await host.locator('.online-score tbody tr').count(), 6);
  await fit(host, '.rift-score-footer button,.rift-standings tbody tr');
  await capturePair(host, 'results');
  const cues = await host.evaluate(
    () => window.sorceriftAudio?.().cues.map((event) => event.cue) ?? [],
  );
  assert.ok(cues.includes('select') && cues.includes('ui'));
  await button(host, 'Rematch in Lobby').click();
  await host.getByRole('heading', { name: 'Match Lobby', exact: true }).waitFor();
  await until(() =>
    real.every((p) => p.state.phase === 'lobby' && p.state.players.every((q) => !q.ready)),
  );
  assert.equal(await button(host, 'Start Match').isEnabled(), false);
  await shot(host, 'rematch-phone');
  await button(host, 'Cancel matchmaking').click();
  await button(host, 'Find Match').waitFor();
  for (const peer of real) peer.leave();
  await host.close();
  done(
    'Real six-player Quick Match, server countdown, final standings, UI cues and rematch readiness reset',
  );
}

try {
  const context = await browser.newContext({
    viewport: phone,
    hasTouch: true,
    isMobile: true,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  await setupAndPrivate(context);
  await quickResults(context);
  assert.deepEqual(errors, []);
} finally {
  for (const peer of peers) peer.leave();
  await browser.close();
}
