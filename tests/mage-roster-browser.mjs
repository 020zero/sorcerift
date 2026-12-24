import { PROFILES } from '../src/game/combatProfiles.ts';
import { walkTo as walk } from './arena-navigation.mjs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
const profiles = JSON.parse(readFileSync('public/art/mages/manifest.json', 'utf8')).characters;
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4173/';
const browser = await chromium.launch({
  executablePath:
    process.env.STRIKE_BROWSER ||
    [
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    ].find(existsSync),
  headless: true,
});
const qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/qa');
mkdirSync(qa, { recursive: true });
const errors = [],
  pass = (message) => console.log(`PASS ${message}`);
const data = (p) => p.locator('.game-host').evaluate((e) => ({ ...e.dataset }));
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
  await p.goto(base);
  await p.getByRole('button', { name: 'Practice' }).waitFor({ timeout: 30000 });
};
const selection = async (p, mobile = false) => {
  await p.getByRole('button', { name: 'Practice' }).click();
  await p.getByRole('heading', { name: 'Four paths. Your choice.' }).waitFor();
  assert.equal(await p.locator('.mage-choice').count(), 4);
  if (mobile) {
    const size = p.viewportSize();
    for (const node of await p
      .locator('.mage-choice,.selection-back,.selection-bottom .play-button')
      .all()) {
      const box = await node.boundingBox();
      assert.ok(
        box.width >= 48 &&
          box.height >= 48 &&
          box.x >= 0 &&
          box.y >= 0 &&
          box.x + box.width <= size.width + 0.1 &&
          box.y + box.height <= size.height + 0.1,
      );
    }
  }
};
const start = async (p, mage, mobile = false) => {
  const choice = p.getByRole('button', { name: `Select ${mage.name}`, exact: true });
  if (mobile) await choice.tap();
  else await choice.click();
  assert.equal(await choice.getAttribute('aria-pressed'), 'true');
  const button = p.getByRole('button', { name: 'START PRACTICE' });
  if (mobile) await button.tap();
  else await button.click();
  await wait(p, 'character-id', mage.id);
  await wait(p, 'grounded', true);
  await p.waitForFunction(() => {
    const s = document.querySelector('.game-host')?.dataset;
    return s && Math.abs(Number(s.bodyY) + 60 - Number(s.playerY)) < 1.1;
  });
  const s = await data(p);
  assert.equal(s.health, '100');
  assert.ok(
    Math.abs(Number(s.bodyWidth) - 28) < 1e-6 && Math.abs(Number(s.bodyHeight) - 60) < 1e-6,
  );
  assert.ok(Math.abs(Number(s.bodyY) + 60 - Number(s.playerY)) < 1.1);
  assert.match(s.animationKey, new RegExp(`^mage:${mage.id}:`));
  assert.match(await p.locator('.player-hud').innerText(), new RegExp(mage.name.toUpperCase()));
};
const pause = async (p) => {
  await p.getByRole('button', { name: 'Pause practice' }).click();
  await wait(p, 'paused', true);
};
const resume = async (p) => {
  await p.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
  await wait(p, 'paused', false);
};
const menu = async (p) => {
  await pause(p);
  await p.getByRole('button', { name: 'Return to menu' }).click();
};
const aim = async (p, x, y = 989) => {
  const s = await data(p);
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
const controlsFit = async (p) => {
  const { width, height } = p.viewportSize(),
    boxes = await p.locator('.touch-stick,.touch-jump,.touch-ability').evaluateAll((nodes) =>
      nodes.map((n) => {
        const b = n.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      }),
    );
  assert.equal(boxes.length, 4);
  for (const b of boxes)
    assert.ok(
      b.w >= 48 && b.h >= 48 && b.x >= 0 && b.y >= 0 && b.x + b.w <= width && b.y + b.h <= height,
    );
  for (let i = 0; i < 4; i++)
    for (let j = i + 1; j < 4; j++) {
      const a = boxes[i],
        b = boxes[j];
      assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
    }
  assert.equal(
    await p.getByRole('button', { name: /ability|reload|dash|punch|melee/i }).count(),
    0,
  );
};
let desktop, mobile;
try {
  desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await open(desktop);
  await selection(desktop);
  await desktop.screenshot({ path: path.join(qa, 'mages-selection-desktop.png') });
  const positions = await desktop
    .locator('.mage-portrait')
    .evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).backgroundPositionX));
  await desktop.waitForTimeout(230);
  const animated = await desktop
    .locator('.mage-portrait')
    .evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).backgroundPositionX));
  assert.ok(positions.some((value, i) => value !== animated[i]));
  await desktop.getByRole('button', { name: 'Back', exact: true }).click();
  assert.equal(await desktop.getByRole('button', { name: 'START PRACTICE' }).count(), 0);
  await selection(desktop);
  pass(
    'Enter opens a four-Mage selection screen with real animated previews; Back returns without spawning',
  );
  for (const mage of profiles) {
    await start(desktop, mage);
    await walk(desktop, 784);
    await wait(desktop, 'concealed', true);
    assert.equal((await data(desktop)).concealmentAlpha, '0');
    assert.equal((await data(desktop)).characterVisible, 'false');
    assert.equal((await data(desktop)).characterWillRender, 'false');
    await walk(desktop, 640);
    await wait(desktop, 'concealed', false);
    assert.equal((await data(desktop)).concealmentAlpha, '1');
    await desktop.keyboard.down('d');
    await wait(desktop, 'animation-key', `mage:${mage.id}:run`);
    await desktop.waitForTimeout(300);
    await desktop.keyboard.up('d');
    await walk(desktop, 1460);
    await desktop.keyboard.press('Space');
    await wait(desktop, 'animation-key', `mage:${mage.id}:jump`);
    await wait(desktop, 'animation-key', `mage:${mage.id}:fall`);
    await wait(desktop, 'grounded', true);
    await walk(desktop, 1690);
    await aim(desktop, 2016);
    await desktop.keyboard.press('f');
    await wait(desktop, 'cast-phase', 'windup');
    assert.equal(
      await desktop.locator('.game-host').getAttribute('data-animation-key'),
      `mage:${mage.id}:cast`,
    );
    for (let i = 0; i < 3; i++) {
      await desktop.keyboard.press('f');
      await desktop.waitForTimeout(35);
    }
    await wait(desktop, 'projectiles', 1);
    assert.equal(
      await desktop.locator('.game-host').getAttribute('data-spell-texture'),
      `mage:${mage.id}:${mage.animations.projectile.file}`,
    );
    await desktop.screenshot({ path: path.join(qa, `mages-${mage.id}-desktop.png`) });
    await wait(desktop, 'target-health', 100 - PROFILES[mage.id].damage);
    assert.equal(
      await desktop.locator('.game-host').getAttribute('data-impact-texture'),
      `mage:${mage.id}:${mage.animations.impact.file}`,
    );
    await desktop.waitForTimeout(120);
    assert.equal(await n(desktop, 'shots'), 1);
    assert.equal(await n(desktop, 'hits'), 1);
    pass(
      `${mage.name}: selected source sprites run, jump, fall, cast their own projectile/impact and deal its provisional damage once under rapid presses`,
    );
    await walk(desktop, 2110);
    await aim(desktop, 2016);
    await desktop.keyboard.press('f');
    await wait(desktop, 'target-health', 100 - 2 * PROFILES[mage.id].damage);
    assert.ok(Math.cos(await n(desktop, 'aim-angle')) < 0);
    await desktop.screenshot({ path: path.join(qa, `mages-${mage.id}-left.png`) });
    await pause(desktop);
    await desktop.getByRole('button', { name: 'Restart session' }).click();
    await desktop.waitForTimeout(180);
    assert.equal((await data(desktop)).characterId, mage.id);
    assert.equal(await n(desktop, 'shots'), 0);
    assert.equal(await n(desktop, 'target-health'), 100);
    await walk(desktop, 1690);
    await pause(desktop);
    const checkbox = desktop.getByRole('checkbox', { name: /Damage trial/ });
    await checkbox.focus();
    await checkbox.press('Space');
    await resume(desktop);
    await desktop.keyboard.down('d');
    await wait(desktop, 'health', 75);
    await desktop.keyboard.up('d');
    assert.equal((await data(desktop)).animationKey, `mage:${mage.id}:hurt`);
    await wait(desktop, 'dead', true);
    assert.equal((await data(desktop)).animationKey, `mage:${mage.id}:death`);
    await desktop.waitForTimeout(750);
    assert.equal(await n(desktop, 'animation-frame'), mage.animations.death.end);
    await wait(desktop, 'dead', false);
    assert.equal((await data(desktop)).characterId, mage.id);
    assert.equal(await n(desktop, 'health'), 100);
    assert.ok((await n(desktop, 'protection-remaining-ms')) > 1150);
    assert.ok(
      Math.abs((await n(desktop, 'body-width')) - 28) < 1e-6 &&
        Math.abs((await n(desktop, 'body-height')) - 60) < 1e-6,
    );
    pass(
      `${mage.name}: left-facing casts hit, restart keeps the choice, and real hurt/death/respawn preserve its sprite and collider`,
    );
    await menu(desktop);
    await selection(desktop);
  }
  await desktop.reload();
  await desktop.getByRole('button', { name: 'Practice' }).waitFor();
  assert.match(await desktop.locator('.mage-card').innerText(), /WIZARD/);
  await selection(desktop);
  assert.equal(
    await desktop
      .getByRole('button', { name: 'Select Wizard', exact: true })
      .getAttribute('aria-pressed'),
    'true',
  );
  pass(
    'selected Mage persists across menu transitions and reload instead of reverting to Wanderer',
  );

  mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  await open(mobile);
  await selection(mobile, true);
  await mobile.screenshot({ path: path.join(qa, 'mages-selection-portrait.png') });
  const cdp = await mobile.context().newCDPSession(mobile),
    touch = (type, points) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map((point) => ({ ...point, radiusX: 5, radiusY: 5, force: 1 })),
      });
  for (const mage of profiles) {
    await start(mobile, mage, true);
    await mobile.setViewportSize({ width: 844, height: 390 });
    await mobile.waitForTimeout(200);
    await controlsFit(mobile);
    await walk(mobile, 1610);
    const move = { id: 1, ...(await point(mobile, '.move-stick', 30)) },
      neutral = { id: 2, ...(await point(mobile, '.aim-stick')) },
      aimPoint = { id: 2, ...(await point(mobile, '.aim-stick', 30)) };
    await touch('touchStart', [move, neutral]);
    await mobile.waitForFunction(
      () => Number(document.querySelector('.game-host')?.getAttribute('data-player-x')) >= 1680,
    );
    await touch('touchEnd', []);
    await mobile.waitForTimeout(100);
    assert.equal(await n(mobile, 'shots'), 0);
    await touch('touchStart', [move, aimPoint]);
    await wait(mobile, 'projectiles', 1);
    assert.equal(
      (await data(mobile)).spellTexture,
      `mage:${mage.id}:${mage.animations.projectile.file}`,
    );
    await touch('touchEnd', []);
    await wait(mobile, 'target-health', 100 - PROFILES[mage.id].damage);
    await mobile.screenshot({ path: path.join(qa, `mages-${mage.id}-landscape.png`) });
    await mobile.setViewportSize({ width: 390, height: 844 });
    await mobile.waitForTimeout(200);
    await controlsFit(mobile);
    assert.equal((await data(mobile)).characterId, mage.id);
    const y = await n(mobile, 'player-y');
    const left = { id: 1, ...(await point(mobile, '.move-stick', -30)) },
      aimLeft = { id: 2, ...(await point(mobile, '.aim-stick', -30)) },
      jump = { id: 4, ...(await point(mobile, '.touch-jump')) };
    await touch('touchStart', [left, aimLeft, jump]);
    await mobile.waitForFunction(
      (y) => Number(document.querySelector('.game-host')?.getAttribute('data-player-y')) < y - 35,
      y,
    );
    await touch('touchEnd', []);
    await wait(mobile, 'grounded', true);
    await mobile.screenshot({ path: path.join(qa, `mages-${mage.id}-portrait.png`) });
    pass(
      `${mage.name}: mobile selection spawns its actual Mage; movement/aim-fire/third-finger Jump and jumping work through rotation with four separate controls`,
    );
    await menu(mobile);
    await selection(mobile, true);
  }
  await mobile.setViewportSize({ width: 844, height: 390 });
  await mobile.waitForTimeout(150);
  for (const button of await mobile.locator('.mage-choice,.selection-bottom .play-button').all()) {
    const box = await button.boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= 390 && box.width >= 48 && box.height >= 48);
  }
  await mobile.screenshot({ path: path.join(qa, 'mages-selection-landscape.png') });
  await mobile.getByRole('button', { name: 'Select Fire', exact: true }).tap();
  await mobile.reload();
  await mobile.getByRole('button', { name: 'Practice' }).waitFor();
  await selection(mobile, true);
  assert.equal(
    await mobile
      .getByRole('button', { name: 'Select Fire', exact: true })
      .getAttribute('aria-pressed'),
    'true',
  );
  pass('mobile landscape selection stays reachable and saved choice survives browser reload');
  const wizardFxColors = await desktop.evaluate(async () => {
    const im = new Image();
    im.src = 'art/mages/wizard/derived/SpellProjectile.png';
    await im.decode();
    const canvas = document.createElement('canvas');
    canvas.width = im.width;
    canvas.height = im.height;
    const context = canvas.getContext('2d');
    context.drawImage(im, 0, 0);
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const colors = new Set();
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 3]) colors.add([data[i], data[i + 1], data[i + 2], data[i + 3]].join(','));
    return [...colors];
  });
  assert.ok(wizardFxColors.includes('255,255,255,255') && wizardFxColors.length >= 2);
  assert.ok(
    wizardFxColors.every((color) =>
      ['255,255,255,255', '151,110,255,255', '113,74,212,255'].includes(color),
    ),
  );
  pass('Wizard gameplay effects contain only its own extracted original spell colors');
  const failed = await browser.newPage();
  await failed.route('**/art/mages/fire/Fireball.png', (route) => route.abort());
  await failed.goto(base);
  await failed.getByRole('alert').waitFor();
  assert.equal(await failed.locator('.menu-panel>.play-button').isDisabled(), true);
  await failed.close();
  pass(
    'missing Mage artwork reports a load error instead of advertising an unavailable playable selection',
  );
  assert.deepEqual(errors, []);
  pass('no runtime errors across all four selected Mages and desktop/mobile workflows');
} catch (error) {
  if (desktop) console.log('DESKTOP', await data(desktop).catch(() => null));
  if (mobile) console.log('MOBILE', await data(mobile).catch(() => null));
  throw error;
} finally {
  await browser.close();
}
