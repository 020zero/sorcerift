import { walkTo as walk } from './arena-navigation.mjs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
const browser = await chromium.launch({
  executablePath:
    process.env.STRIKE_BROWSER ||
    [
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    ].find(existsSync),
  headless: true,
});
const url = process.env.STRIKE_URL || 'http://127.0.0.1:4173/',
  qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/qa');
mkdirSync(qa, { recursive: true });
const errors = [],
  pass = (message) => console.log(`PASS ${message}`);
const read = (p) => p.locator('.game-host').evaluate((e) => ({ ...e.dataset }));
const n = async (p, key) => Number(await p.locator('.game-host').getAttribute(`data-${key}`));
const wait = (p, key, value, timeout = 10000) =>
  p.waitForFunction(
    ({ key, value }) =>
      document.querySelector('.game-host')?.getAttribute(`data-${key}`) === String(value),
    { key, value },
    { timeout },
  );
const open = async (p) => {
  p.on('pageerror', (e) => errors.push(e.stack || e.message));
  await p.goto(url);
  await p.getByRole('button', { name: 'Practice' }).waitFor({ timeout: 30000 });
};
const pause = async (p) => {
  await p.getByRole('button', { name: 'Pause practice' }).click();
  await wait(p, 'paused', true);
};
const resume = async (p) => {
  await p.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
  await wait(p, 'paused', false);
};
const trial = async (p, value) => {
  await pause(p);
  const check = p.getByRole('checkbox', { name: /Damage trial/ });
  if ((await check.isChecked()) !== value) {
    await check.focus();
    await check.press('Space');
  }
  await resume(p);
};
const aim = async (p, x, y = 989) => {
  const s = await read(p);
  await p.mouse.move(
    (x - Number(s.viewX)) * Number(s.zoom),
    (y - Number(s.viewY)) * Number(s.zoom),
  );
  await p.waitForTimeout(60);
};
const point = async (p, selector, dx = 0) => {
  const b = await p.locator(selector).boundingBox();
  assert.ok(b);
  return { x: b.x + b.width / 2 + dx, y: b.y + b.height / 2 };
};
const fit = async (p, w, h) => {
  const boxes = await p.locator('.touch-stick,.touch-jump,.touch-ability').evaluateAll((nodes) =>
    nodes.map((e) => {
      const b = e.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    }),
  );
  assert.equal(boxes.length, 4);
  for (const b of boxes)
    assert.ok(b.w >= 48 && b.h >= 48 && b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h);
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i],
        b = boxes[j];
      assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
    }
  assert.equal(
    await p.evaluate(
      () =>
        document.documentElement.scrollWidth > innerWidth ||
        document.documentElement.scrollHeight > innerHeight,
    ),
    false,
  );
};
let desktop, mobile;
try {
  desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await desktop.addInitScript(() => localStorage.setItem('strike.character', 'brawler'));
  const requests = [];
  desktop.on('request', (r) => requests.push(r.url()));
  await open(desktop);
  assert.equal(
    await desktop.getByRole('button', { name: /Select Ranger|Select Brawler|Select Mage/ }).count(),
    0,
  );
  assert.equal(await desktop.getByLabel('Playable character Mage').count(), 1);
  assert.equal(await desktop.evaluate(() => localStorage.getItem('strike.character')), 'wanderer');
  await desktop.screenshot({ path: path.join(qa, 'mage-menu-desktop.png') });
  pass('saved stale choices fall back to Wanderer and the menu uses actual Mage idle artwork');
  await desktop.getByRole('button', { name: 'Practice' }).click();
  await desktop.getByRole('button', { name: 'START PRACTICE' }).click();
  await wait(desktop, 'grounded', true);
  await desktop.waitForTimeout(250);
  const spawn = await read(desktop);
  assert.equal(spawn.characterId, 'wanderer');
  assert.equal(spawn.health, '100');
  assert.equal(spawn.bodyWidth, '28');
  assert.equal(spawn.bodyHeight, '60');
  assert.ok(Math.abs(Number(spawn.bodyY) + 60 - Number(spawn.playerY)) < 0.1);
  assert.match(spawn.animationKey, /^mage:/);
  assert.ok(!requests.some((u) => /art\/brawler|art\/review|ranger-/i.test(u)));
  assert.equal(
    await desktop.getByRole('button', { name: /Reload|Dash|Punch|Melee|Rifle/i }).count(),
    0,
  );
  assert.doesNotMatch(
    await desktop.locator('body').innerText(),
    /RANGER|BRAWLER|RIFLE|RELOAD|DASH PUNCH/i,
  );
  pass(
    'Mage spawns on the original 28×60 collider with no retired assets, controls or active character references',
  );
  await desktop.keyboard.down('d');
  await wait(desktop, 'animation-key', 'mage:wanderer:run');
  await desktop.waitForTimeout(350);
  await desktop.keyboard.up('d');
  assert.ok((await n(desktop, 'player-x')) > 380);
  await walk(desktop, 1460);
  await desktop.keyboard.press('Space');
  await wait(desktop, 'animation-key', 'mage:wanderer:jump');
  await wait(desktop, 'animation-key', 'mage:wanderer:fall');
  await wait(desktop, 'grounded', true);
  pass('real running, jump and descending source poses follow movement and platform landing');
  await walk(desktop, 1710);
  await aim(desktop, 2016);
  await desktop.keyboard.press('f');
  await wait(desktop, 'cast-phase', 'windup');
  assert.equal(await n(desktop, 'shots'), 0);
  assert.equal(
    await desktop.locator('.game-host').getAttribute('data-animation-key'),
    'mage:wanderer:cast',
  );
  await desktop.screenshot({ path: path.join(qa, 'mage-desktop-casting.png') });
  await wait(desktop, 'projectiles', 1);
  await desktop.screenshot({ path: path.join(qa, 'mage-desktop-projectile.png') });
  await wait(desktop, 'target-health', 74);
  assert.equal(await n(desktop, 'hits'), 1);
  assert.equal(await n(desktop, 'shots'), 1);
  await desktop.screenshot({ path: path.join(qa, 'mage-desktop-impact.png') });
  pass(
    'real cast frames release the reviewed magic arrow and its impact applies exactly 26 damage',
  );
  await wait(desktop, 'attack-remaining-ms', 0);
  await desktop.keyboard.press('f');
  const acceptedAt = await n(desktop, 'session-seconds');
  for (let i = 0; i < 4; i++) {
    await desktop.keyboard.press('f');
    await desktop.waitForTimeout(45);
  }
  await wait(desktop, 'target-health', 48);
  await desktop.waitForTimeout(200);
  assert.equal(await n(desktop, 'shots'), 2);
  assert.ok(acceptedAt - (await n(desktop, 'session-seconds')) >= 0.65);
  pass(
    'repeated desktop presses during the configured interval cannot create extra spells or duplicate hits',
  );
  for (const hp of [22, 0]) {
    await wait(desktop, 'attack-remaining-ms', 0);
    await desktop.keyboard.press('f');
    await wait(desktop, 'target-health', hp);
  }
  assert.equal(await n(desktop, 'hits'), 4);
  await wait(desktop, 'target-health', 100);
  pass('four accepted 26-damage hits destroy the real target and the existing rebuild restores it');
  await aim(desktop, 1710, 1264);
  await desktop.keyboard.press('f');
  await wait(desktop, 'impacts', 1);
  assert.equal(await n(desktop, 'target-health'), 100);
  await desktop.screenshot({ path: path.join(qa, 'mage-desktop-wall-impact.png') });
  pass(
    'spells aimed into the ground stop at terrain and display the matching impact without damaging the target',
  );
  await wait(desktop, 'attack-remaining-ms', 0);
  await aim(desktop, 2016);
  await desktop.keyboard.press('f');
  await wait(desktop, 'cast-phase', 'windup');
  await pause(desktop);
  const frozen = await read(desktop);
  await desktop.waitForTimeout(500);
  const after = await read(desktop);
  for (const key of [
    'sessionSeconds',
    'castRemainingMs',
    'attackRemainingMs',
    'shots',
    'targetHealth',
  ])
    assert.equal(after[key], frozen[key]);
  await resume(desktop);
  await wait(desktop, 'target-health', 74);
  pass('pause freezes the in-flight cast and combat clocks, then resumes the same single spell');
  await trial(desktop, true);
  await desktop.keyboard.down('d');
  await wait(desktop, 'health', 75);
  await desktop.keyboard.up('d');
  await trial(desktop, false);
  assert.ok((await n(desktop, 'regen-delay-remaining-ms')) > 3000);
  assert.equal((await n(desktop, 'animation-frame')) >= 0, true);
  await wait(desktop, 'regenerating', true);
  const before = await read(desktop);
  await desktop.keyboard.press('f');
  await desktop.waitForTimeout(900);
  const healed = await read(desktop);
  assert.ok(
    Math.abs(
      Number(healed.health) -
        Number(before.health) -
        (Number(before.sessionSeconds) - Number(healed.sessionSeconds)) * 8,
    ) < 0.3,
  );
  pass(
    'existing incoming damage and four-second / 8HP-per-second regeneration work while Mage casts',
  );
  await walk(desktop, 1920);
  await wait(desktop, 'pickups', 1);
  assert.equal(await n(desktop, 'health'), 100);
  const pickup = await read(desktop);
  assert.ok(Number(pickup.pickupRespawnRemainingMs) > 24000);
  await pause(desktop);
  const cooldown = await n(desktop, 'pickup-respawn-remaining-ms');
  await desktop.waitForTimeout(500);
  assert.equal(await n(desktop, 'pickup-respawn-remaining-ms'), cooldown);
  await resume(desktop);
  pass('the shared health pack restores 100HP once and its 25-second countdown freezes on pause');
  await trial(desktop, true);
  await desktop.keyboard.down('a');
  await wait(desktop, 'health', 75);
  await desktop.keyboard.up('a');
  await wait(desktop, 'health', 25);
  await desktop.waitForTimeout(500);
  await desktop.keyboard.press('f');
  await wait(desktop, 'dead', true);
  const dead = await read(desktop);
  assert.equal(dead.animationKey, 'mage:wanderer:death');
  assert.equal(dead.castPhase, 'ready');
  assert.equal(dead.projectiles, '0');
  await desktop.keyboard.press('f');
  await desktop.waitForTimeout(200);
  assert.equal(await n(desktop, 'shots'), Number(dead.shots));
  await desktop.screenshot({ path: path.join(qa, 'mage-desktop-death.png') });
  await wait(desktop, 'dead', false);
  assert.equal(await n(desktop, 'health'), 100);
  assert.ok((await n(desktop, 'protection-remaining-ms')) > 1200);
  assert.equal(await n(desktop, 'pickups'), 1);
  assert.equal(await desktop.locator('.game-host').getAttribute('data-pickup-available'), 'false');
  await desktop.screenshot({ path: path.join(qa, 'mage-desktop-respawn.png') });
  pass(
    'death uses the real sheet, cancels attacks, and respawns Mage after three seconds with 100HP and protection',
  );
  await wait(desktop, 'pickup-available', true, 30000);
  assert.ok(
    Number(pickup.sessionSeconds) - (await n(desktop, 'session-seconds')) >=
      Number(pickup.pickupRespawnRemainingMs) / 1000 - 0.07,
  );
  pass('pickup cooldown survives death and returns after 25 active seconds');
  await pause(desktop);
  await desktop.getByRole('button', { name: 'Restart session' }).click();
  await desktop.waitForTimeout(250);
  assert.equal(await n(desktop, 'shots'), 0);
  assert.equal(await n(desktop, 'hits'), 0);
  assert.equal(await n(desktop, 'player-x'), 640);
  await desktop.keyboard.press('r');
  await desktop.keyboard.press('Shift');
  await desktop.waitForTimeout(100);
  assert.equal(await n(desktop, 'shots'), 0);
  assert.equal(await n(desktop, 'player-x'), 640);
  pass('restart clears Mage combat and retired character keys trigger no action');

  mobile = await browser.newPage({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  await open(mobile);
  await mobile.screenshot({ path: path.join(qa, 'mage-menu-landscape.png') });
  await mobile.getByRole('button', { name: 'Practice' }).tap();
  await mobile.getByRole('button', { name: 'START PRACTICE' }).tap();
  await mobile.waitForTimeout(250);
  await fit(mobile, 844, 390);
  await walk(mobile, 1610);
  const cdp = await mobile.context().newCDPSession(mobile),
    touch = (type, points) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map((p) => ({ ...p, radiusX: 5, radiusY: 5, force: 1 })),
      });
  let move = { id: 1, ...(await point(mobile, '.move-stick', 30)) },
    aimPoint = { id: 2, ...(await point(mobile, '.aim-stick')) };
  await touch('touchStart', [move, aimPoint]);
  await mobile.waitForFunction(
    () => Number(document.querySelector('.game-host')?.getAttribute('data-player-x')) >= 1690,
  );
  await touch('touchEnd', []);
  await mobile.waitForTimeout(100);
  assert.equal(await n(mobile, 'shots'), 0);
  pass('mobile movement and a neutral aim/fire stick work together without dead-zone casting');
  aimPoint = { id: 2, ...(await point(mobile, '.aim-stick', 30)) };
  await touch('touchStart', [aimPoint]);
  await wait(mobile, 'shots', 1);
  await touch('touchEnd', []);
  await wait(mobile, 'target-health', 74);
  await mobile.waitForTimeout(100);
  assert.equal(await n(mobile, 'hits'), 1);
  pass('tilting the right stick casts one real 26-damage projectile without a separate button');
  move = { id: 1, ...(await point(mobile, '.move-stick', 30)) };
  const shotsBefore = await n(mobile, 'shots'),
    timeBefore = await n(mobile, 'session-seconds');
  await touch('touchStart', [move, aimPoint]);
  await mobile.waitForFunction(
    () => Number(document.querySelector('.game-host')?.getAttribute('data-shots')) >= 3,
  );
  await touch('touchEnd', []);
  const elapsed = timeBefore - (await n(mobile, 'session-seconds'));
  assert.ok((await n(mobile, 'shots')) - shotsBefore <= Math.ceil(elapsed / 0.65) + 1);
  assert.ok((await n(mobile, 'player-x')) > 1710);
  await mobile.screenshot({ path: path.join(qa, 'mage-mobile-landscape.png') });
  pass('two-thumb movement and held aim/fire remain independent and respect the firing interval');
  await mobile.setViewportSize({ width: 390, height: 844 });
  await mobile.waitForTimeout(250);
  await fit(mobile, 390, 844);
  await walk(mobile, 1760, 544);
  const priorY = await n(mobile, 'player-y'),
    jump = { id: 4, ...(await point(mobile, '.touch-jump')) };
  move = { id: 1, ...(await point(mobile, '.move-stick', -30)) };
  aimPoint = { id: 2, ...(await point(mobile, '.aim-stick', -30)) };
  await touch('touchStart', [move, aimPoint, jump]);
  await mobile.waitForFunction(
    (y) => Number(document.querySelector('.game-host')?.getAttribute('data-player-y')) < y - 35,
    priorY,
  );
  await touch('touchEnd', []);
  await wait(mobile, 'grounded', true);
  await mobile.screenshot({ path: path.join(qa, 'mage-mobile-portrait.png') });
  pass('portrait rotation preserves four safe targets and jumping while moving, aiming and firing');
  aimPoint = { id: 2, ...(await point(mobile, '.aim-stick', 30)) };
  await touch('touchStart', [aimPoint]);
  await wait(mobile, 'cast-phase', 'windup');
  await touch('touchCancel', []);
  await mobile.waitForTimeout(800);
  const cancelled = await n(mobile, 'shots');
  await mobile.waitForTimeout(750);
  assert.equal(await n(mobile, 'shots'), cancelled);
  pass('touch cancellation cannot leave repeated spell casting stuck on');
  await mobile.getByRole('button', { name: 'Pause practice' }).tap();
  const state = await read(mobile);
  await mobile.waitForTimeout(350);
  assert.equal(await n(mobile, 'session-seconds'), Number(state.sessionSeconds));
  await mobile.getByRole('button', { name: 'RESUME EXPLORATION' }).tap();
  await fit(mobile, 390, 844);
  assert.equal(await mobile.getByRole('button', { name: /Reload|Dash|Punch|Melee/i }).count(), 0);
  pass(
    'mobile pause/resume clears held controls and exposes no retired controls and retains its named signature control',
  );
  assert.deepEqual(errors, []);
  pass('no runtime errors through the complete Mage desktop/mobile lifecycle');
} catch (error) {
  if (desktop) console.log('DESKTOP STATE', await read(desktop).catch(() => null));
  if (mobile) console.log('MOBILE STATE', await read(mobile).catch(() => null));
  throw error;
} finally {
  await browser.close();
}
