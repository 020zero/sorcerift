import { floatingTouchDriver } from './floating-touch-driver.mjs';
import { fireOnce } from './touch-basic.mjs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { walkTo, state, arenaLayout } from './arena-navigation.mjs';
const layouts = JSON.parse(readFileSync('src/game/tactical-layout.json', 'utf8')).maps;
const names = { skywood: 'Arcane Skywood', marsh: 'Rune Marsh', citadel: 'Gothic Citadel' };
const qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/tactical-cover/qa');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
  executablePath:
    process.env.STRIKE_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4173/',
  errors = [],
  missing = [],
  records = [],
  evidence = [],
  pass = (t) => console.log('PASS ' + t);
const wait = (p, key, value, timeout = 12000) =>
  p.waitForFunction(
    ({ key, value }) =>
      document.querySelector('.game-host')?.getAttribute('data-' + key) === String(value),
    { key, value },
    { timeout },
  );
const until = (p, fn, arg, timeout = 5000) => p.waitForFunction(fn, arg, { timeout });
const open = async (p, map) => {
  p.on('pageerror', (e) => errors.push(e.stack || e.message));
  p.on('response', (r) => {
    if (r.status() >= 400) missing.push(`${r.status()} ${r.url()}`);
  });
  await p.goto(base);
  await p.getByRole('button', { name: 'Practice' }).click();
  await p.getByRole('button', { name: `Select ${names[map]} arena`, exact: true }).click();
  await p.getByRole('button', { name: 'START PRACTICE' }).click();
  await wait(p, 'grounded', true);
};
const aim = async (p, x, y) => {
  const s = await state(p);
  await p.mouse.move(
    (x - Number(s.viewX)) * Number(s.zoom),
    (y - Number(s.viewY)) * Number(s.zoom),
  );
  await p.waitForTimeout(70);
};
const capture = (p, name) => p.screenshot({ path: path.join(qa, name + '.png') });
const pause = async (p) => {
  await p.getByRole('button', { name: 'Pause practice' }).click();
  await wait(p, 'paused', true);
};
let current;
try {
  for (const [map, data] of Object.entries(layouts)) {
    const p = (current = await browser.newPage({ viewport: { width: 1440, height: 900 } }));
    await open(p, map);
    let s = await state(p);
    const bodies = 19 + data.covers.reduce((n, c) => n + c.parts.length, 0);
    assert.equal(Number(s.solidBodies), bodies);
    assert.equal(Number(s.coverBodies), bodies - 19);
    assert.equal(s.bushCount, '14');
    assert.equal(s.coverCount, '8');
    const bush = data.bushes.find((b) => b.id === 'bush-1-0');
    await walkTo(p, bush.sprites[0].x);
    await wait(p, 'concealed', true);
    await p.waitForTimeout(500);
    s = await state(p);
    assert.equal(s.concealmentZone, bush.id);
    assert.ok(
      s.concealmentAlpha === '0' &&
        s.characterVisible === 'false' &&
        s.characterWillRender === 'false',
    );
    assert.equal(s.health, '100');
    assert.equal(s.playerY, '1024');
    evidence.push({ map, case: 'hidden', state: s });
    await capture(p, map + '-hidden-desktop');
    await walkTo(p, 870);
    await wait(p, 'concealed', false);
    assert.equal((await state(p)).concealmentAlpha, '1');
    assert.equal(Number((await state(p)).solidBodies), bodies);
    pass(
      `${map}: deep bush entry fully conceals the Mage, walking through is unobstructed, leaving restores alpha`,
    );
    await walkTo(p, 1296, 800);
    await wait(p, 'concealed', true);
    await p.keyboard.press('Space');
    await until(
      p,
      () => Number(document.querySelector('.game-host')?.getAttribute('data-player-y')) < 735,
    );
    await wait(p, 'concealed', false);
    assert.equal((await state(p)).concealmentAlpha, '1');
    await capture(p, map + '-jump-out-of-bush');
    await wait(p, 'grounded', true);
    await wait(p, 'concealed', true);
    pass(`${map}: actual jumping clears the foliage zone and landing reapplies concealment`);
    await walkTo(p, 1240, 800);
    await wait(p, 'attack-remaining-ms', 0);
    await aim(p, 1450, 775);
    const hitCount = Number((await state(p)).coverHits);
    await p.keyboard.press('f');
    await wait(p, 'projectiles', 1);
    await p.waitForTimeout(300);
    s = await state(p);
    assert.equal(Number(s.coverHits), hitCount);
    assert.ok(Number(s.projectiles) > 0, 'foliage must not absorb the spell');
    const zone = data.bushes.find((b) => b.id === 'bush-3-0').canopy;
    assert.ok(
      Number(s.projectileX) > zone.x + zone.width + 10,
      'the actual projectile must have crossed the entire foliage zone',
    );
    evidence.push({ map, case: 'spell-cleared-foliage', state: s });
    await capture(p, map + '-spell-through-foliage');
    pass(`${map}: a real projectile travels through the dense foliage without a cover collision`);
    for (const id of ['cover-0-0', 'cover-1-0', 'cover-2-0', 'cover-3-0']) {
      const c = data.covers.find((c) => c.id === id),
        floor = arenaLayout.platforms.find((f) => f.id === c.platformId);
      await walkTo(p, c.x + c.width + 48, floor.y);
      await p.waitForTimeout(100);
      await wait(p, 'attack-remaining-ms', 0);
      s = await state(p);
      const before = Number(s.coverHits);
      await aim(p, c.x + c.width / 2, floor.y - 25);
      await p.keyboard.press('f');
      await until(
        p,
        (before) =>
          Number(document.querySelector('.game-host')?.getAttribute('data-cover-hits')) > before,
        before,
      );
      s = await state(p);
      assert.equal(Number(s.coverHits), before + 1);
      assert.equal(s.lastCoverId, c.id);
      assert.ok(Number(s.lastCoverX) >= c.x - 4 && Number(s.lastCoverX) <= c.x + c.width + 4);
      assert.equal(s.projectiles, '0');
      evidence.push({ map, case: 'cover-impact', cover: id, state: s });
      if (id === 'cover-0-0') await capture(p, map + '-wall-impact');
      if (id === 'cover-1-0') await capture(p, map + '-using-cover');
      // Without jumping, the real collider stops the Mage at the visible cover.
      await p.keyboard.down('a');
      await p.waitForTimeout(450);
      await p.keyboard.up('a');
      await p.waitForTimeout(80);
      s = await state(p);
      assert.ok(
        Number(s.playerX) > c.x + c.width / 2,
        'walking alone cannot pass through the solid object',
      );
      assert.equal(s.dead, 'false');
      if (id === 'cover-0-0') {
        await wait(p, 'attack-remaining-ms', 0);
        const before = Number(s.coverHits);
        await p.keyboard.press('f');
        await until(
          p,
          (before) =>
            Number(document.querySelector('.game-host')?.getAttribute('data-cover-hits')) > before,
          before,
        );
        s = await state(p);
        assert.equal(s.lastCoverId, c.id);
        assert.equal(s.projectiles, '0');
        evidence.push({ map, case: 'staff-tip-at-contact', state: s });
      }
      await walkTo(p, c.x - 40, floor.y);
      s = await state(p);
      assert.ok(Number(s.playerX) < c.x - 25);
      assert.equal(s.platformId, floor.id);
      assert.equal(s.deaths, '0');
      if (id === 'cover-1-0') {
        await wait(p, 'attack-remaining-ms', 0);
        await aim(p, 2016, 989);
        const before = Number((await state(p)).coverHits);
        await p.keyboard.press('f');
        await until(
          p,
          (before) =>
            Number(document.querySelector('.game-host')?.getAttribute('data-cover-hits')) > before,
          before,
        );
        s = await state(p);
        assert.equal(s.lastCoverId, c.id);
        assert.equal(s.targetHealth, '100');
        assert.equal(s.hits, '0');
        assert.equal(s.projectiles, '0');
        evidence.push({ map, case: 'target-protected-by-wall', state: s });
        await capture(p, map + '-protected-target');
      }
      await walkTo(p, c.x + c.width + 48, floor.y);
      assert.equal((await state(p)).platformId, floor.id);
      console.log('COVER CLEARED BOTH WAYS', map, id);
    }
    pass(
      `${map}: all cover types at four representative placements stop spells and player bodies, matching impacts play, and the Mage escapes over them in both directions`,
    );
    await walkTo(p, 1690);
    await wait(p, 'attack-remaining-ms', 0);
    await aim(p, 2016, 989);
    await p.keyboard.press('f');
    await wait(p, 'target-health', 74);
    assert.equal((await state(p)).hits, '1');
    pass(`${map}: the open training lane still applies exactly 26 damage`);
    await pause(p);
    await p.getByRole('button', { name: 'Restart session' }).click();
    await wait(p, 'grounded', true);
    s = await state(p);
    assert.equal(Number(s.solidBodies), bodies);
    assert.equal(s.concealed, 'false');
    assert.equal(s.concealmentAlpha, '1');
    assert.equal(s.coverHits, '0');
    assert.equal(s.mapId, map);
    records.push({ map, desktop: s });
    await p.close();
  }
  for (const [map, data] of Object.entries(layouts)) {
    const p = (current = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    }));
    await open(p, map);
    const control = await floatingTouchDriver(p);
    await walkTo(p, 784, 1024, { touchControl: control });
    await wait(p, 'concealed', true);
    assert.equal((await state(p)).health, '100');
    await capture(p, map + '-hidden-mobile-portrait');
    await walkTo(p, 640, 1024, { touchControl: control });
    await wait(p, 'concealed', false);
    assert.equal((await state(p)).concealmentAlpha, '1');
    const c = data.covers[0];
    await walkTo(p, c.x + c.width + 48, 1024, { touchControl: control });
    await fireOnce(p, { angle: Math.PI });
    await wait(p, 'cover-hits', 1);
    assert.equal((await state(p)).lastCoverId, c.id);
    await capture(p, map + '-impact-mobile-portrait');
    await walkTo(p, c.x - 40, 1024, { touchControl: control });
    assert.equal((await state(p)).deaths, '0');
    await p.setViewportSize({ width: 844, height: 390 });
    await p.waitForTimeout(200);
    await walkTo(p, c.x + c.width + 48, 1024, { touchControl: control });
    await capture(p, map + '-cover-mobile-landscape');
    const size = p.viewportSize(),
      boxes = await p.locator('.touch-stick,.touch-jump,.touch-ability').evaluateAll((nodes) =>
        nodes.map((e) => {
          const r = e.getBoundingClientRect();
          return { x: r.x, y: r.y, w: r.width, h: r.height };
        }),
      );
    assert.equal(boxes.length, 4);
    for (const b of boxes)
      assert.ok(
        b.w >= 48 &&
          b.h >= 48 &&
          b.x >= 0 &&
          b.y >= 0 &&
          b.x + b.w <= size.width &&
          b.y + b.h <= size.height,
      );
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.equal(await p.getByRole('button', { name: /Ability|Reload|Dash|Punch/i }).count(), 0);
    records.push({ map, mobile: await state(p) });
    pass(
      `${map}: touch-only movement hides/exits, mobile Spell hits cover, touch jumping crosses it both ways through portrait/landscape rotation`,
    );
    await p.close();
  }
  const failed = (current = await browser.newPage());
  await failed.route('**/art/tactics/skywood-wall.png', (r) => r.abort());
  await failed.goto(base);
  await failed.getByRole('alert').waitFor();
  assert.equal(
    await failed.getByRole('button', { name: 'Practice', exact: true }).isDisabled(),
    true,
  );
  await failed.close();
  pass('missing tactical artwork blocks a broken Practice start');
  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  writeFileSync(
    path.join(qa, 'tactics-results.json'),
    JSON.stringify(
      {
        records,
        evidence,
        errors,
        missing,
        scope:
          'Actual Phaser keyboard/mouse and CDP touch emulation; no state mutation or teleporting; physical handsets not verified',
      },
      null,
      2,
    ),
  );
  pass('no runtime errors or missing artwork across all three tactical arenas');
} catch (e) {
  if (current && !current.isClosed()) {
    console.log('STATE', await state(current).catch(() => null));
    await capture(current, 'failure').catch(() => {});
  }
  throw e;
} finally {
  await browser.close();
}
