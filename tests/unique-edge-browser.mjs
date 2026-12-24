import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { walkTo, state } from './arena-navigation.mjs';
import { PROFILES } from '../src/game/combatProfiles.ts';
const qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/unique-combat/qa');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  passes = [],
  errors = [];
const pass = (t) => {
  passes.push(t);
  console.log('PASS ' + t);
};
const wait = (p, key, value) =>
  p.waitForFunction(
    ({ key, value }) =>
      document.querySelector('.game-host')?.getAttribute('data-' + key) === String(value),
    { key, value },
    { timeout: 10000 },
  );
const names = { wanderer: 'Wanderer', fire: 'Fire', lightning: 'Lightning', wizard: 'Wizard' };
async function open(id, mobile) {
  const p = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    hasTouch: mobile,
    isMobile: mobile,
  });
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto('http://127.0.0.1:4173/');
  await p.getByRole('button', { name: 'Practice' }).click();
  await p.getByRole('button', { name: 'Select ' + names[id], exact: true }).click();
  await p.getByRole('button', { name: 'START PRACTICE' }).click();
  await wait(p, 'grounded', true);
  return p;
}
const aim = async (p, x, y) => {
  const s = await state(p);
  await p.mouse.move(
    (x - Number(s.viewX)) * Number(s.zoom),
    (y - Number(s.viewY)) * Number(s.zoom),
  );
  await p.waitForTimeout(70);
};
let current;
try {
  for (const id of Object.keys(PROFILES)) {
    const p = (current = await open(id, true));
    await p.getByRole('button', { name: 'Pause practice' }).click();
    await p.getByRole('checkbox', { name: /Three-target drill/ }).check();
    await p.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
    await walkTo(p, 1760, 544);
    const cdp = await p.context().newCDPSession(p),
      centre = async () => {
        const b = await p.locator('.touch-ability').boundingBox();
        return { id: 2, x: b.x + b.width / 2, y: b.y + b.height / 2 };
      },
      touch = (type, pts) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: pts.map((v) => ({ ...v, radiusX: 5, radiusY: 5, force: 1 })),
        });
    let a = await centre();
    await touch('touchStart', [a]);
    await touch('touchMove', [{ ...a, x: a.x + 20 }]);
    await wait(p, 'ability-aiming', true);
    await p.setViewportSize({ width: 844, height: 390 });
    await p.waitForTimeout(150);
    await touch('touchEnd', []);
    assert.equal((await state(p)).abilityCasts, '0');
    assert.equal((await state(p)).abilityCooldownMs, '0');
    assert.equal((await state(p)).abilityAiming, 'false');
    a = await centre();
    const s = await state(p),
      dx =
        id === 'wanderer'
          ? -90
          : id === 'lightning'
            ? 25
            : ((1936 - Number(s.playerX)) / PROFILES[id].abilityRange) * 90,
      dy = id === 'lightning' ? -5 : 0;
    await touch('touchStart', [a]);
    await touch('touchMove', [{ ...a, x: a.x + dx, y: a.y + dy }]);
    await wait(p, 'targeting-valid', true);
    await p.screenshot({ path: path.join(qa, id + '-landscape-target.png') });
    await touch('touchEnd', []);
    await wait(p, 'ability-casts', 1);
    if (id === 'wanderer') {
      await wait(p, 'ability-result', 'PHASED');
      assert.ok(Math.abs(Number((await state(p)).playerX) - (Number(s.playerX) - 240)) < 3);
    }
    if (id === 'fire') {
      await wait(p, 'ability-result', 'METEOR IMPACT');
      assert.deepEqual(
        JSON.parse((await state(p)).targetsJson).map((t) => t.health),
        [55, 55, 100],
      );
    }
    if (id === 'lightning') {
      await wait(p, 'ability-result', 'CHAIN STRIKE');
      await p.waitForTimeout(300);
      assert.deepEqual(
        JSON.parse((await state(p)).targetsJson).map((t) => t.health),
        [68, 78, 86],
      );
    }
    if (id === 'wizard') {
      await wait(p, 'ability-result', 'FIELD PLACED');
      await p.waitForTimeout(3600);
      assert.deepEqual(
        JSON.parse((await state(p)).targetsJson).map((t) => t.health),
        [80, 80, 100],
      );
    }
    await p.screenshot({ path: path.join(qa, id + '-landscape-activation.png') });
    pass(
      id +
        ': actual rotation cancels without cost; a fresh landscape touch signature works' +
        (id === 'wanderer' ? ' at maximum range' : ''),
    );
    await p.close();
  }
  const p = (current = await open('wanderer', false));
  await walkTo(p, 1760, 544);
  await p.keyboard.press('Space');
  await wait(p, 'jumps-remaining', 1);
  await p.keyboard.press('Space');
  await wait(p, 'jumps-remaining', 0);
  const s = await state(p);
  await aim(p, Number(s.playerX) + 100, Number(s.playerY));
  await p.keyboard.down('q');
  await wait(p, 'targeting-valid', true);
  await p.keyboard.up('q');
  await wait(p, 'ability-result', 'PHASED');
  assert.equal((await state(p)).jumpsRemaining, '0');
  await p.screenshot({ path: path.join(qa, 'airborne-phase-keeps-zero-jumps.png') });
  pass('airborne Phase Shift preserves exhausted double jump rather than granting a new jump');
  await p.close();
  const b = (current = await open('wanderer', false));
  await b.waitForTimeout(600);
  await aim(b, 640, 1150);
  await b.keyboard.down('q');
  await wait(b, 'ability-aiming', true);
  assert.equal((await state(b)).targetingValid, 'false');
  assert.equal((await state(b)).targetingReason, 'BODY PATH BLOCKED');
  await b.screenshot({ path: path.join(qa, 'phase-cover-blocked.png') });
  await b.keyboard.up('q');
  assert.equal((await state(b)).abilityCasts, '0');
  assert.equal((await state(b)).abilityCooldownMs, '0');
  await walkTo(b, 142);
  await aim(b, 100, 1024);
  await b.keyboard.down('q');
  await wait(b, 'ability-aiming', true);
  assert.equal((await state(b)).targetingValid, 'false');
  assert.equal((await state(b)).targetingReason, 'WORLD BOUNDARY');
  await b.screenshot({ path: path.join(qa, 'phase-world-boundary-rejected.png') });
  await b.keyboard.up('q');
  assert.equal((await state(b)).abilityCasts, '0');
  pass('live full-body floor-path and world-boundary teleport rejection leave the cooldown ready');
  await b.close();
  assert.deepEqual(errors, []);
  pass('no browser errors in actual rotation, maximum range, air jump and geometry edge cases');
  writeFileSync(
    path.join(qa, 'unique-edge-results.json'),
    JSON.stringify({ passes, errors }, null, 2),
  );
} catch (e) {
  if (current && !current.isClosed()) {
    console.log('STATE', await state(current));
    await current.screenshot({ path: path.join(qa, 'edge-failure.png') });
  }
  throw e;
} finally {
  await browser.close();
}
