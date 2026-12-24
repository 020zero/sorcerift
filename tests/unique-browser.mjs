import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { walkTo, state } from './arena-navigation.mjs';
const stage = Number(process.env.STRIKE_STAGE || 2),
  qa = path.resolve('../../work/unique-combat/qa');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const errors = [],
  results = [];
const names = { skywood: 'Arcane Skywood', marsh: 'Rune Marsh', citadel: 'Gothic Citadel' },
  damage = { wanderer: 26, fire: 26, lightning: 18, wizard: 22 };
const wait = (p, key, value, timeout = 8000) =>
  p.waitForFunction(
    ({ key, value }) =>
      document.querySelector('.game-host')?.getAttribute('data-' + key) === String(value),
    { key, value },
    { timeout },
  );
async function open(id, map, mobile = false) {
  const p = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    hasTouch: mobile,
    isMobile: mobile,
  });
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto('http://127.0.0.1:4173/');
  await p.getByRole('button', { name: 'Practice' }).click();
  await p.getByRole('button', { name: 'Select ' + names[map] + ' arena', exact: true }).click();
  await p
    .getByRole('button', {
      name:
        'Select ' +
        { wanderer: 'Wanderer', fire: 'Fire', lightning: 'Lightning', wizard: 'Wizard' }[id],
      exact: true,
    })
    .click();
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
  await p.waitForTimeout(60);
};
const skill = async (p, x, y) => {
  await aim(p, x, y);
  await p.keyboard.down('q');
  await p.waitForTimeout(100);
  const s = await state(p);
  assert.equal(s.targetingValid, 'true', s.targetingReason);
  await p.keyboard.up('q');
};
try {
  if (stage === 2) {
    for (const id of Object.keys(damage)) {
      const p = await open(id, 'skywood');
      await walkTo(p, 1690);
      await aim(p, 2016, 989);
      await p.keyboard.press('f');
      await wait(p, 'target-health', 100 - damage[id]);
      assert.equal((await state(p)).hits, '1');
      console.log('PASS foundation actual ' + id + ' basic damage and real native cast');
      await p.close();
    }
    for (const map of Object.keys(names)) {
      const p = await open('wanderer', map);
      await walkTo(p, 700);
      let s = await state(p);
      const x = Number(s.playerX),
        y = Number(s.playerY);
      await skill(p, x + 100, y);
      await wait(p, 'ability-result', 'PHASED');
      s = await state(p);
      assert.ok(Math.abs(Number(s.playerX) - (x + 100)) < 4);
      assert.equal(s.abilityCasts, '1');
      assert.ok(Number(s.abilityCooldownMs) > 13000);
      await p.keyboard.press('q');
      assert.equal((await state(p)).abilityCasts, '1');
      await p.screenshot({ path: path.join(qa, map + '-phase.png') });
      results.push({ map, phase: s });
      console.log(
        'PASS ' + map + ' actual Phase Shift movement, 14 s cooldown, no repeated activation',
      );
      await p.close();
    }
    const p = await open('wanderer', 'skywood', true);
    await walkTo(p, 700);
    const cdp = await p.context().newCDPSession(p),
      box = await p.getByRole('button', { name: 'Phase Shift', exact: true }).boundingBox(),
      point = { id: 2, x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const touch = (type, points) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map((p) => ({ ...p, radiusX: 5, radiusY: 5, force: 1 })),
      });
    await touch('touchStart', [point]);
    await touch('touchMove', [{ ...point, x: point.x - 110 }]);
    await touch('touchEnd', []);
    assert.equal((await state(p)).abilityCasts, '0');
    await touch('touchStart', [point]);
    await touch('touchMove', [{ ...point, x: point.x + 35 }]);
    await touch('touchEnd', []);
    await wait(p, 'ability-result', 'PHASED');
    assert.equal((await state(p)).abilityCasts, '1');
    await p.screenshot({ path: path.join(qa, 'phase-mobile.png') });
    console.log('PASS mobile raw-range cancel and actual touch-release teleport');
    await p.close();
  } else {
    const ids =
      stage === 3
        ? ['fire']
        : stage === 4
          ? ['lightning']
          : stage === 5
            ? ['wizard']
            : Object.keys(damage);
    for (const id of ids)
      for (const map of Object.keys(names)) {
        const page = await open(id, map);
        await page.getByRole('button', { name: 'Pause practice' }).click();
        await page.getByRole('checkbox', { name: /Three-target drill/ }).check();
        await page.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
        await walkTo(page, 1760, 544);
        let t = JSON.parse((await state(page)).targetsJson)[0];
        await aim(page, t.x + 20, t.y + 25);
        await page.keyboard.press('f');
        await wait(page, 'target-health', 100 - damage[id]);
        if (id === 'fire') {
          await wait(page, 'cast-phase', 'ready');
          await page.waitForTimeout(150);
          await skill(page, 1936, 544);
          await wait(page, 'ability-result', 'METEOR IMPACT');
          await wait(page, 'target-health', 29);
          const targets = JSON.parse((await state(page)).targetsJson);
          assert.deepEqual(
            targets.map((t) => t.health),
            [29, 55, 100],
          );
          assert.ok(Number((await state(page)).abilityCooldownMs) > 17500);
        }
        if (id === 'lightning') {
          await wait(page, 'cast-phase', 'ready');
          await skill(page, 1840, 510);
          await wait(page, 'ability-result', 'CHAIN STRIKE');
          await page.waitForTimeout(400);
          assert.deepEqual(
            JSON.parse((await state(page)).targetsJson).map((t) => t.health),
            [50, 78, 86],
          );
          assert.ok(Number((await state(page)).abilityCooldownMs) > 17000);
        }
        if (id === 'wizard') {
          await wait(page, 'cast-phase', 'ready');
          await skill(page, 1936, 544);
          await wait(page, 'ability-result', 'FIELD PLACED');
          await page.waitForTimeout(3600);
          assert.deepEqual(
            JSON.parse((await state(page)).targetsJson).map((t) => t.health),
            [58, 58, 100],
          );
          assert.ok(Number((await state(page)).abilityCooldownMs) > 15000);
        }
        await page.screenshot({ path: path.join(qa, map + '-' + id + '-ability.png') });
        results.push({ map, id, state: await state(page) });
        console.log(
          'PASS ' + map + ' ' + id + ' actual basic, ability, damage, range and cooldown',
        );
        await page.close();
      }
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    path.join(qa, 'stage' + stage + '-results.json'),
    JSON.stringify({ results, errors }, null, 2),
  );
} finally {
  await browser.close();
}
