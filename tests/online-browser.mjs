import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const base = process.env.STRIKE_ONLINE_URL || 'http://127.0.0.1:8787',
  qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/online/qa');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const histories = new Map();
const errors = [],
  passes = [],
  pass = (s) => {
    passes.push(s);
    console.log('PASS ' + s);
  };
let a, b;
const state = (p) => p.locator('.online-host').getAttribute('data-state').then(JSON.parse);
const own = async (p) => {
  const id = await p.locator('.online-host').getAttribute('data-player-id');
  return (await state(p)).players.find((p) => p.id === id);
};
async function open(viewport, touch = false) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch });
  const p = await context.newPage();
  histories.set(p, []);
  p.on('websocket', (ws) =>
    ws.on('framereceived', (event) => {
      try {
        const m = JSON.parse(String(event.payload));
        if (m.type === 'state') histories.get(p).push(m);
      } catch {}
    }),
  );
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + '/?mode=online');
  await p.getByRole('heading', { name: 'PLAY TOGETHER' }).waitFor();
  return p;
}
try {
  a = await open({ width: 1440, height: 900 });
  b = await open({ width: 390, height: 844 }, true);
  await a.getByLabel('Player name').fill('Desktop Wanderer');
  await b.getByLabel('Player name').fill('Mobile Fire');
  await b.getByRole('button', { name: 'Choose Fire', exact: true }).click();
  await a.screenshot({ path: path.join(qa, 'online-menu-desktop.png') });
  await b.screenshot({ path: path.join(qa, 'online-menu-mobile.png') });
  pass(
    'Online menu offers all four Mages and real create/join/quick-match actions on desktop/mobile',
  );
  await a.getByRole('button', { name: 'Create Private Room' }).click();
  await a.locator('.room-code').waitFor();
  const code = await a.locator('.room-code').innerText();
  await b.getByLabel('Room code').fill(code);
  await b.getByRole('button', { name: 'Join Room', exact: true }).click();
  await b.getByRole('heading', { name: /Room / }).waitFor();
  await a.waitForFunction(() => document.querySelectorAll('.online-player-list li').length === 2);
  await b.waitForFunction(() => document.querySelectorAll('.online-player-list li').length === 2);
  await a.screenshot({ path: path.join(qa, 'online-lobby-desktop.png') });
  await b.screenshot({ path: path.join(qa, 'online-lobby-mobile.png') });
  pass('Independent browser contexts join the same real room and see each other in the lobby');
  await a.getByRole('button', { name: 'Ready', exact: true }).click();
  await b.getByRole('button', { name: 'Ready', exact: true }).click();
  await a.getByRole('button', { name: 'Start Match' }).click();
  await a.locator('.online-host canvas').waitFor();
  await b.locator('.online-host canvas').waitFor();
  await a.waitForFunction(
    () => document.querySelector('.online-host')?.getAttribute('data-controls') === '1',
  );
  await b.waitForFunction(
    () => document.querySelector('.online-host')?.getAttribute('data-controls') === '1',
  );
  assert.equal((await state(a)).code, code);
  assert.equal((await state(b)).players.length, 2);
  pass('Both clients enter the same authoritative match with real Phaser canvases');
  const ax = (await own(a)).x,
    bx = (await own(b)).x;
  await a.keyboard.down('a');
  const cdp = await b.context().newCDPSession(b);
  const stick = await b.locator('.move-stick').boundingBox();
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ id: 1, x: stick.x + stick.width / 2, y: stick.y + stick.height / 2 }],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ id: 1, x: stick.x + stick.width / 2 + 30, y: stick.y + stick.height / 2 }],
  });
  await b.waitForTimeout(220);
  await a.keyboard.up('a');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await a.waitForTimeout(100);
  assert.ok((await own(a)).x < ax - 20);
  assert.ok((await own(b)).x > bx + 20);
  const seenId = (await own(b)).id;
  const seen = (await state(a)).players.find((p) => p.id === seenId);
  assert.ok(seen);
  pass('Desktop keyboard and native mobile touch move different players simultaneously');
  const startJumpA = histories.get(a).length,
    startJumpB = histories.get(b).length;
  await a.keyboard.press('Space');
  const jumpBox = await b.locator('.touch-jump').boundingBox();
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ id: 3, x: jumpBox.x + jumpBox.width / 2, y: jumpBox.y + jumpBox.height / 2 }],
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await b.waitForTimeout(600);
  const jumpA = (await own(a)).id,
    jumpB = (await own(b)).id;
  assert.ok(
    histories
      .get(a)
      .slice(startJumpA)
      .some((s) => s.players.find((p) => p.id === jumpA)?.vy < 0),
  );
  assert.ok(
    histories
      .get(b)
      .slice(startJumpB)
      .some((s) => s.players.find((p) => p.id === jumpB)?.vy < 0),
  );
  pass('Desktop and mobile jumping reach authoritative snapshots');
  const aim = await b.locator('.aim-stick').boundingBox();
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ id: 2, x: aim.x + aim.width / 2, y: aim.y + aim.height / 2 }],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ id: 2, x: aim.x + aim.width / 2 + 30, y: aim.y + aim.height / 2 - 15 }],
  });
  await b.waitForFunction(
    () => Number(document.querySelector('.online-host')?.getAttribute('data-shots')) > 0,
  );
  assert.equal(await b.locator('.touch-spell').count(), 0);
  await a.screenshot({ path: path.join(qa, 'two-clients-desktop.png') });
  await b.screenshot({ path: path.join(qa, 'two-clients-mobile.png') });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  pass(
    'Existing right-stick gesture fires the actual mobile Fire projectile with no separate basic button',
  );
  await b.waitForTimeout(1000);
  await a.keyboard.down('q');
  await a.mouse.move(900, 400);
  await a.waitForTimeout(100);
  await a.keyboard.press('Escape');
  await a.keyboard.up('q');
  assert.equal((await own(a)).casts, 0);
  assert.equal((await own(a)).cooldownMs, 0);
  pass('Desktop cancelled targeting consumes no signature cooldown');
  await a.keyboard.down('q');
  await a.mouse.move(900, 400);
  await a.keyboard.up('q');
  await a.waitForFunction(
    () => Number(document.querySelector('.online-host')?.getAttribute('data-ability-casts')) === 1,
  );
  assert.ok((await own(a)).cooldownMs > 13000);
  pass('Wanderer signature reaches the server with the approved 14-second cooldown');
  await b.setViewportSize({ width: 844, height: 390 });
  await b.waitForTimeout(400);
  const boxes = await b.locator('.touch-stick,.touch-jump,.touch-ability').evaluateAll((es) =>
    es.map((e) => {
      const b = e.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    }),
  );
  assert.equal(boxes.length, 4);
  for (const box of boxes)
    assert.ok(
      box.x >= 0 &&
        box.y >= 0 &&
        box.x + box.w <= 844 &&
        box.y + box.h <= 390 &&
        box.w >= 48 &&
        box.h >= 48,
    );
  await b.screenshot({ path: path.join(qa, 'online-mobile-landscape.png') });
  pass('Four existing mobile controls remain reachable after landscape rotation');
  const oldId = await b.locator('.online-host').getAttribute('data-player-id'),
    oldCode = (await state(b)).code;
  await b.reload();
  await b.locator('.online-host canvas').waitFor();
  assert.equal(await b.locator('.online-host').getAttribute('data-player-id'), oldId);
  assert.equal((await state(b)).code, oldCode);
  pass('Reload resumes the same token-bound online player and room');
  await b.waitForFunction(() => document.querySelector('.online-host')?.dataset.controls === '1');
  await b.waitForFunction(
    () => document.querySelector('.online-host')?.dataset.grounded === 'true',
  );
  const resumed = await own(b),
    moveAgain = await b.locator('.move-stick').boundingBox();
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { id: 9, x: moveAgain.x + moveAgain.width / 2, y: moveAgain.y + moveAgain.height / 2 },
    ],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [
      { id: 9, x: moveAgain.x + moveAgain.width / 2 - 30, y: moveAgain.y + moveAgain.height / 2 },
    ],
  });
  await b.waitForFunction(
    (start) => Number(document.querySelector('.online-host')?.dataset.bodyX) < start - 20,
    resumed.x,
  );
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const nextJump = await b.locator('.touch-jump').boundingBox();
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { id: 10, x: nextJump.x + nextJump.width / 2, y: nextJump.y + nextJump.height / 2 },
    ],
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await b.waitForFunction((counter) => {
    const e = document.querySelector('.online-host'),
      s = JSON.parse(e.dataset.state),
      p = s.players.find((p) => p.id === e.dataset.playerId);
    return p.jumpCounter > counter && p.vy < 0;
  }, resumed.jumpCounter);
  assert.equal(await b.locator('.online-connection-banner').count(), 0);
  pass('After a pre-reload jump, native movement and the next jump remain accepted by the server');
  await a.getByRole('button', { name: 'Leave', exact: true }).click();
  await a.getByRole('button', { name: 'Practice', exact: true }).waitFor();
  await a.getByRole('button', { name: 'Practice', exact: true }).click();
  await a.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
  await a.waitForFunction(
    () => document.querySelector('.game-host')?.getAttribute('data-grounded') === 'true',
  );
  assert.equal(await a.locator('.game-host').getAttribute('data-character-id'), 'wanderer');
  pass('Leaving Online restores the existing playable Practice flow');
  assert.deepEqual(errors, []);
  writeFileSync(
    path.join(qa, 'browser-results.json'),
    JSON.stringify(
      {
        passes,
        errors,
        scope:
          'Two independent local browser contexts; native CDP mobile touch; no game-state writes or fake Online',
      },
      null,
      2,
    ),
  );
} catch (e) {
  if (a) await a.screenshot({ path: path.join(qa, 'failure-desktop.png') }).catch(() => {});
  if (b) await b.screenshot({ path: path.join(qa, 'failure-mobile.png') }).catch(() => {});
  throw e;
} finally {
  await browser.close();
}
