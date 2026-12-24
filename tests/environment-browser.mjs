import { fireOnce } from './touch-basic.mjs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { walkTo, arenaLayout, state } from './arena-navigation.mjs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4173/';
const browser = await chromium.launch({
  executablePath:
    process.env.STRIKE_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/environment-integration/qa');
mkdirSync(qa, { recursive: true });
const errors = [],
  missing = [],
  results = [],
  pass = (t) => console.log(`PASS ${t}`);
const maps = [
  ['skywood', 'Arcane Skywood'],
  ['marsh', 'Rune Marsh'],
  ['citadel', 'Gothic Citadel'],
];
const wait = (p, key, value, timeout = 12000) =>
  p.waitForFunction(
    ({ key, value }) =>
      document.querySelector('.game-host')?.getAttribute(`data-${key}`) === String(value),
    { key, value },
    { timeout },
  );
const open = async (p) => {
  p.on('pageerror', (e) => errors.push(e.stack || e.message));
  p.on('response', (r) => {
    if (r.status() >= 400) missing.push(`${r.status()} ${r.url()}`);
  });
  await p.goto(base);
  await p.getByRole('button', { name: 'Practice' }).waitFor({ timeout: 30000 });
};
const choose = async (p, id) => {
  await p.getByRole('button', { name: 'Practice' }).click();
  assert.equal(await p.locator('.map-choice').count(), 3);
  await p
    .getByRole('button', { name: `Select ${maps.find((m) => m[0] === id)[1]} arena`, exact: true })
    .click();
  await p.getByRole('button', { name: 'START PRACTICE' }).click();
  await wait(p, 'grounded', true);
  await wait(p, 'map-id', id);
};
const menu = async (p) => {
  await p.getByRole('button', { name: 'Pause practice' }).click();
  await p.getByRole('button', { name: 'Return to menu' }).click();
};
const fit = async (p) => {
  const size = p.viewportSize();
  for (const b of await p.locator('.touch-stick,.touch-jump,.touch-ability').evaluateAll((nodes) =>
    nodes.map((e) => {
      const b = e.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    }),
  )) {
    assert.ok(
      b.w >= 48 &&
        b.h >= 48 &&
        b.x >= 0 &&
        b.y >= 0 &&
        b.x + b.w <= size.width &&
        b.y + b.h <= size.height,
    );
  }
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
};
let desktop, mobile;
try {
  desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await desktop.addInitScript(() => {
    if (!sessionStorage.getItem('map-fixture-initialized')) {
      localStorage.setItem('strike.map', 'removed-theme');
      sessionStorage.setItem('map-fixture-initialized', 'true');
    }
  });
  await open(desktop);
  assert.equal(await desktop.evaluate(() => localStorage.getItem('strike.map')), 'skywood');
  await choose(desktop, 'skywood');
  let s = await state(desktop);
  assert.equal(s.worldWidth, '3840');
  assert.equal(s.worldHeight, '1600');
  assert.equal(s.platformCount, '19');
  assert.equal(Number(s.solidBodies), 19 + Number(s.coverBodies));
  assert.equal(s.platformId, 'W0');
  pass('A is the default; stale saved maps fall back safely; all 19 expanded solids load');
  await desktop.keyboard.press('Space');
  await desktop.waitForFunction(
    () => Number(document.querySelector('.game-host')?.getAttribute('data-player-y')) < 950,
    undefined,
    { timeout: 1500 },
  );
  assert.ok(Number((await state(desktop)).playerY) < 950);
  await wait(desktop, 'grounded', true);

  const visited = [];
  for (const id of [
    'WR',
    'WG',
    'WT',
    'CR',
    'ET',
    'EG',
    'ER',
    'ES',
    'E0',
    'E1',
    'EL',
    'CL',
    'WL',
    'W1',
    'C0',
    'CA',
    'CH',
    'WS',
    'W0',
  ]) {
    if (id === 'WL') {
      // WL overhangs CL. Rise beside its edge before steering across; the
      // approximate route model steers left immediately and hits its underside.
      // These are real inputs, with the same zero-death assertion below.
      await walkTo(desktop, 1560, 1280);
      await desktop.keyboard.press('Space');
      await desktop.waitForTimeout(230);
      await desktop.keyboard.press('Space');
      await desktop.waitForFunction(
        () => Number(document.querySelector('.game-host')?.getAttribute('data-player-y')) < 1148,
        undefined,
        { timeout: 1500 },
      );
      await desktop.keyboard.down('a');
      try {
        await desktop.waitForFunction(
          () => Number(document.querySelector('.game-host')?.getAttribute('data-player-x')) < 1500,
          undefined,
          { timeout: 1500 },
        );
      } finally {
        await desktop.keyboard.up('a');
      }
      await wait(desktop, 'grounded', true);
      assert.equal((await state(desktop)).platformId, 'WL');
    }
    const platform = arenaLayout.platforms.find((p) => p.id === id);
    await walkTo(desktop, platform.x + platform.width / 2, platform.y);
    s = await state(desktop);
    assert.equal(s.platformId, id);
    assert.equal(s.deaths, '0', `input route to ${id} must not fall out of bounds`);
    assert.equal(Number(s.solidBodies), 19 + Number(s.coverBodies));
    visited.push(id);
    console.log('LANDED', id, s.playerX, s.playerY, s.sessionSeconds);
    if (id === 'E0') {
      await walkTo(desktop, 3200);
      await desktop.keyboard.press('Space');
      await desktop.waitForFunction(
        () => Number(document.querySelector('.game-host')?.getAttribute('data-player-y')) < 950,
        undefined,
        { timeout: 1500 },
      );
      assert.ok(Number((await state(desktop)).playerY) < 950);
      await wait(desktop, 'grounded', true);
    }
    if (['CR', 'CL', 'ES'].includes(id))
      await desktop.screenshot({ path: path.join(qa, `skywood-route-${id}.png`) });
  }
  assert.equal(new Set(visited).size, 19);
  pass(
    'real Phaser keyboard traversal lands on every intended platform, including crown, side islands and lower recovery route',
  );
  await walkTo(desktop, 1690);
  s = await state(desktop);
  assert.ok(Number(s.viewX) > 500);
  assert.ok(Number(s.parallaxX) > 0);
  const initialParallax = Number(s.parallaxX);
  await desktop.keyboard.down('d');
  await desktop.waitForTimeout(300);
  await desktop.keyboard.up('d');
  await desktop.waitForTimeout(250);
  assert.ok(Number((await state(desktop)).parallaxX) > initialParallax);
  pass('camera follows into the expanded world and actual background texture offsets move with it');
  const counts = {};
  for (const [id, name] of maps) {
    if (id !== 'skywood') {
      await menu(desktop);
      await choose(desktop, id);
    }
    await walkTo(desktop, 1690);
    await desktop.waitForTimeout(250);
    s = await state(desktop);
    counts[id] = Number(s.environmentObjects);
    assert.equal(s.mapId, id);
    assert.equal(Number(s.solidBodies), 19 + Number(s.coverBodies));
    assert.equal(s.characterId, 'wanderer');
    assert.ok(counts[id] > 100 && counts[id] < 300);
    assert.match(await desktop.locator('.timer').innerText(), new RegExp(name.toUpperCase()));
    await desktop.mouse.move(
      (2016 - Number(s.viewX)) * Number(s.zoom),
      (989 - Number(s.viewY)) * Number(s.zoom),
    );
    await desktop.keyboard.press('f');
    await wait(desktop, 'projectiles', 1);
    await desktop.screenshot({ path: path.join(qa, `${id}-desktop-spell.png`) });
    await wait(desktop, 'target-health', 74);
    assert.equal((await state(desktop)).hits, '1');
    results.push({ map: id, desktop: await state(desktop) });
    await desktop.getByRole('button', { name: 'Pause practice' }).click();
    await desktop.getByRole('button', { name: 'Restart session' }).click();
    await wait(desktop, 'grounded', true);
    assert.equal((await state(desktop)).mapId, id);
    assert.equal(Number((await state(desktop)).environmentObjects), counts[id]);
  }
  pass(
    'all three original themes actually render and accept 26-damage spell hits; restart retains the map without duplicating decoration or solids',
  );
  await walkTo(desktop, 1690);
  await desktop.getByRole('button', { name: 'Pause practice' }).click();
  await desktop.getByRole('checkbox', { name: /Damage trial/ }).check();
  await desktop.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
  await desktop.keyboard.down('d');
  await wait(desktop, 'health', 75);
  await desktop.keyboard.up('d');
  await wait(desktop, 'dead', true);
  await wait(desktop, 'dead', false);
  s = await state(desktop);
  assert.equal(s.mapId, 'citadel');
  assert.equal(s.characterId, 'wanderer');
  assert.equal(s.health, '100');
  assert.equal(Number(s.environmentObjects), counts.citadel);
  assert.equal(Number(s.solidBodies), 19 + Number(s.coverBodies));
  pass(
    'Gothic Citadel persists through actual damage, death and protected respawn with the correct platform and cover bodies',
  );

  await desktop.reload();
  await desktop.getByRole('button', { name: 'Practice' }).click();
  assert.equal(
    await desktop
      .getByRole('button', { name: 'Select Gothic Citadel arena', exact: true })
      .getAttribute('aria-pressed'),
    'true',
  );
  await desktop.screenshot({ path: path.join(qa, 'arena-selection-desktop.png') });
  pass('chosen map persists across browser reload');
  mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  await open(mobile);
  await mobile.getByRole('button', { name: 'Practice' }).tap();
  for (const button of await mobile
    .locator('.map-choice,.mage-choice,.selection-bottom .play-button')
    .all()) {
    const b = await button.boundingBox();
    assert.ok(b.width >= 48 && b.height >= 48 && b.y >= 0 && b.y + b.height <= 844);
  }
  await mobile.screenshot({ path: path.join(qa, 'arena-selection-portrait.png') });
  await mobile.setViewportSize({ width: 844, height: 390 });
  await mobile.waitForTimeout(150);
  for (const button of await mobile
    .locator('.map-choice,.mage-choice,.selection-bottom .play-button')
    .all()) {
    const b = await button.boundingBox();
    assert.ok(b.width >= 48 && b.height >= 48 && b.y >= 0 && b.y + b.height <= 390);
  }
  await mobile.screenshot({ path: path.join(qa, 'arena-selection-landscape.png') });
  await mobile.getByRole('button', { name: 'START PRACTICE' }).tap();
  await wait(mobile, 'grounded', true);
  await fit(mobile);
  const cdp = await mobile.context().newCDPSession(mobile);
  let moving = 0;
  const point = async (selector, dx = 0) => {
    const b = await mobile.locator(selector).boundingBox();
    return { x: b.x + b.width / 2 + dx, y: b.y + b.height / 2 };
  };
  const event = async (type, points) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map((p) => ({ ...p, radiusX: 5, radiusY: 5, force: 1 })),
    });
  const movePoint = async () => ({ id: 1, ...(await point('.move-stick', moving * 34)) });
  // CDP touchEnd releases the synthesized contact sequence; reacquire Move
  // after each Jump release. This driver never supplies keyboard movement.
  const controls = {
    move: async (direction) => {
      if (direction === moving) return;
      const old = moving;
      moving = direction;
      if (direction) await event(old ? 'touchMove' : 'touchStart', [await movePoint()]);
      else await event('touchEnd', []);
    },
    jump: async () => {
      const held = moving;
      const points = moving ? [await movePoint()] : [],
        jump = { id: 4, ...(await point('.touch-jump')) };
      await event('touchStart', [...points, jump]);
      await mobile.waitForTimeout(32);
      await event('touchEnd', []);
      moving = 0;
      if (held) await controls.move(held);
    },
  };
  await walkTo(mobile, 1690, 1024, { touchControl: controls });
  assert.equal((await state(mobile)).deaths, '0');
  assert.equal((await state(mobile)).platformId, 'C0');
  await fireOnce(mobile, { angle: 0 });
  await wait(mobile, 'target-health', 74);
  await mobile.screenshot({ path: path.join(qa, 'skywood-mobile-landscape.png') });
  pass(
    'touch-only Move and separate Jump inputs cross the expanded west route into combat; Spell hits the target',
  );
  for (const [id] of maps) {
    if (id !== 'skywood') {
      await menu(mobile);
      await choose(mobile, id);
      await walkTo(mobile, 1690, 1024, { touchControl: controls });
    }
    await mobile.setViewportSize({ width: 390, height: 844 });
    await mobile.waitForTimeout(200);
    await fit(mobile);
    s = await state(mobile);
    const x = (Number(s.playerX) - Number(s.viewX)) * Number(s.zoom),
      y = (Number(s.playerY) - Number(s.viewY)) * Number(s.zoom);
    assert.ok(
      x > 20 && x < 370 && y > 180 && y < 650,
      `Mage must remain visible above the controls: ${x},${y}`,
    );
    await mobile.screenshot({ path: path.join(qa, `${id}-mobile-portrait.png`) });
    results.push({ map: id, mobile: await state(mobile) });
    await mobile.setViewportSize({ width: 844, height: 390 });
    await mobile.waitForTimeout(150);
    await fit(mobile);
    await mobile.screenshot({ path: path.join(qa, `${id}-mobile-landscape.png`) });
  }
  pass(
    'all three maps retain a visible Mage, playable camera and safe controls in portrait and landscape',
  );
  const failed = await browser.newPage();
  await failed.route('**/art/environments/skywood/terrain.png', (r) => r.abort());
  await failed.goto(base);
  await failed.getByRole('alert').waitFor();
  assert.equal(await failed.locator('.menu-panel>.play-button').isDisabled(), true);
  await failed.close();
  pass('missing environment terrain reports an error and prevents a broken Practice start');
  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  writeFileSync(
    path.join(qa, 'environment-browser-results.json'),
    JSON.stringify(
      {
        visited,
        results,
        counts,
        errors,
        missing,
        scope: 'Chrome desktop and touch emulation; not physical-device performance certification',
      },
      null,
      2,
    ),
  );
  pass('no runtime errors or missing network artwork in complete environment workflow');
} catch (error) {
  if (desktop) console.log('DESKTOP', await state(desktop).catch(() => null));
  if (mobile) console.log('MOBILE', await state(mobile).catch(() => null));
  throw error;
} finally {
  await browser.close();
}
