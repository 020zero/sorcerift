// Captures the README media from a real local match: four Wizards in the Gothic Citadel.
// Only redistributable (CC0) characters and arena art appear on screen. Images are saved to
// recordings/media, ready to crop and compress for docs/media.
//
//   npm run build && npm run online:dev      (in one terminal)
//   npm run media                            (in another; add -- desktop or -- phone for one)
//
// Set CHROME_PATH to use an installed Chrome instead of Playwright's Chromium, and
// STRIKE_FRAMES_DIR to also save the frames for the animated clip.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { base, connect, post, sleep, until } from '../tests/online-clients.mjs';

const out = process.env.STRIKE_MEDIA_DIR || 'recordings/media';
const frames = process.env.STRIKE_FRAMES_DIR;
const executablePath = process.env.CHROME_PATH || undefined;
const only = process.argv[2];
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ executablePath, headless: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const centre = (p) => ({ x: p.x + p.width / 2, y: p.y + p.height / 2 });

async function openLobby(options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => localStorage.setItem('sorcerift.soundMuted', 'true'));
  // Expose the live scene so the capture can aim at real opponents.
  await page.route(/OnlineScene(?:-[^/]+)?\.js/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /super\(["'`]online-arena["'`]\)/,
      (call) => call + ';window.captureScene=this',
    );
    await route.fulfill({ response, body });
  });
  await page.goto(base + '/?mode=online');
  await page.getByLabel('Player name').fill('Aldric');
  await button(page, 'Choose Wizard').click();
  await page.getByRole('button', { name: /Gothic Citadel/ }).click();
  await button(page, 'Create Private Room').click();
  const code = await page.locator('.room-code').innerText();
  const peers = [];
  for (const name of ['Morwen', 'Thessaly', 'Corvin']) {
    const joined = await post('/api/join', { name, mage: 'wizard', code });
    assert.equal(joined.status, 200);
    peers.push(await connect(joined.data));
  }
  return { context, page, peers };
}

async function startMatch(page, peers) {
  for (const peer of peers) peer.send({ type: 'ready', ready: true });
  await button(page, 'Ready').click();
  await button(page, 'Start Match').click();
  await page.waitForFunction(
    () => window.captureScene?.players.size === 4 && !window.captureScene.state.countdownMs,
    null,
    { timeout: 20000 },
  );
}

// Simple sparring partners: close in on the host, then strafe, jump and fire.
function spar(peers) {
  const timers = peers.map((peer, index) => {
    const side = [-1, 1, 1][index] * [240, 260, 420][index];
    let nextJump = 0;
    return setInterval(() => {
      const me = peer.state?.players.find((p) => p.id === peer.credentials.id);
      const host = peer.state?.players.find((p) => p.host);
      if (!me?.health || host?.x == null) return peer.hold({ move: 0, fire: false });
      const from = centre(me);
      const to = centre(host);
      const gap = to.x + side - from.x;
      const now = Date.now();
      const above = to.y < from.y - 60;
      if (now > nextJump && (Math.abs(gap) > 220 || above)) {
        peer.jump++;
        nextJump = now + (above ? 420 : 1500);
      }
      peer.hold({
        move: Math.abs(gap) < 30 ? 0 : Math.sign(gap),
        angle: Math.atan2(to.y - from.y, to.x - from.x) + 0.12 * Math.sin(now / 170 + index),
        fire: Math.abs(to.x - from.x) < 700 && !host.protectedMs && now % 2600 < 1300 + index * 200,
      });
    }, 50);
  });
  return () => timers.forEach(clearInterval);
}

// Wait for two partners to close in. A slow route is fine; the fight finds them later.
const gather = (peers, range) =>
  until(() => {
    const { players } = peers[0].state;
    const host = players.find((p) => p.host);
    return players.filter((p) => !p.host && Math.abs(p.x - host.x) < range).length >= 2;
  }, 12000).catch(() => {});

// Screen position of the closest living opponent.
const aim = (page) =>
  page.evaluate(() => {
    const scene = window.captureScene;
    const me = scene.state.players.find((p) => p.host);
    const camera = scene.cameras.main;
    const canvas = scene.game.canvas.getBoundingClientRect();
    const target = scene.state.players
      .filter((p) => !p.host && p.health > 0 && p.x != null)
      .sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
    if (!target) return null;
    const scale = (canvas.width / camera.width) * camera.zoom;
    const toScreen = (x, y) => ({
      x: (x - camera.worldView.x) * scale + canvas.left,
      y: (y - camera.worldView.y) * scale + canvas.top,
    });
    const x = target.x + target.width / 2;
    return {
      ...toScreen(x, target.y + target.height / 2),
      feet: toScreen(x, target.y + target.height).y,
      own: toScreen(me.x + me.width / 2, me.y + me.height),
      grounded: target.grounded && me.grounded,
    };
  });

async function desktop() {
  const { context, page, peers } = await openLobby({ viewport: { width: 1280, height: 720 } });
  let stop = () => {};
  try {
    await startMatch(page, peers);
    stop = spar(peers);
    await page.locator('canvas').focus();
    await gather(peers, 520);
    // Record the browser's own frames while fighting.
    const cdp = await context.newCDPSession(page);
    // Held in memory: writing during the match would slow the local server's own saves.
    const recorded = [];
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      if (frames) recorded.push({ data, at: metadata.timestamp });
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92 });
    await page.mouse.move(800, 360);
    await page.mouse.down();
    let best = 0;
    let castAt = 0;
    let attempts = 0;
    let captured = false;
    const started = Date.now();
    for (let step = 0; Date.now() - started < 16000; step++) {
      const target = await aim(page);
      if (target) await page.mouse.move(target.x, target.y);
      if (step % 16 === 5) await page.keyboard.press('Space');
      if (step % 40 === 0) await page.keyboard.down(step % 80 ? 'a' : 'd');
      if (step % 40 === 9) await page.keyboard.up(step % 80 > 40 ? 'a' : 'd');
      const { action, prison } = await page.evaluate(() => {
        const { state } = window.captureScene;
        const view = window.captureScene.cameras.main.worldView;
        const host = state.players.find((p) => p.host);
        const own = state.combat.find((c) => c.owner === host.id);
        return {
          // More fighters and spells in view make a better still.
          action:
            2 * state.players.filter((p) => p.health > 0 && view.contains(p.x, p.y)).length +
            state.combat.flatMap((c) => c.projectiles).filter((b) => view.contains(b.x, b.y))
              .length,
          prison: !!own?.fields?.some((f) => state.now > f.startsAt + 500 && state.now < f.endsAt),
        };
      });
      if (!captured && Date.now() - castAt > 2500 && target?.grounded) {
        // Hold Q, aim at the closest opponent's feet, release: Mystic Prison. Every other try
        // uses the host's own feet, which are always in range.
        const point = attempts++ % 2 ? target.own : { x: target.x, y: target.feet };
        castAt = Date.now();
        await page.mouse.up();
        await page.keyboard.down('q');
        await page.mouse.move(point.x, point.y - 2);
        await sleep(180);
        await page.keyboard.up('q');
        await page.mouse.down();
      }
      if (prison && !captured) {
        captured = true;
        await page.screenshot({ path: out + '/signature.png' });
      } else if (!prison && action > best) {
        best = action;
        await page.screenshot({ path: out + '/match.png' });
      }
      await sleep(50);
    }
    assert.ok(captured, 'Mystic Prison was never on screen');
    await page.mouse.up();
    await cdp.send('Page.stopScreencast');
    if (frames) {
      mkdirSync(frames, { recursive: true });
      recorded.forEach(({ data }, index) =>
        writeFileSync(
          `${frames}/${String(index).padStart(4, '0')}.jpg`,
          Buffer.from(data, 'base64'),
        ),
      );
      writeFileSync(frames + '/stamps.json', JSON.stringify(recorded.map(({ at }) => at)));
    }
  } finally {
    stop();
    for (const peer of peers) peer.close();
    await context.close();
  }
}

async function phone() {
  const { context, page, peers } = await openLobby({
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  let stop = () => {};
  try {
    await startMatch(page, peers);
    stop = spar(peers);
    await gather(peers, 420);
    await sleep(500);
    await page.screenshot({ path: out + '/phone.png' });
  } finally {
    stop();
    for (const peer of peers) peer.close();
    await context.close();
  }
}

try {
  // One match at a time keeps the frame rate steady.
  if (only !== 'phone') await desktop();
  if (only !== 'desktop') await phone();
  console.log('Captured README media in ' + out);
} finally {
  await browser.close();
}
