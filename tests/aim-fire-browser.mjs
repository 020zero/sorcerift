import { phaseBounds } from '../src/game/phaseShift.ts';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { state, walkTo } from './arena-navigation.mjs';
import { PROFILES } from '../src/game/combatProfiles.ts';
import { CHARACTERS } from '../src/game/characters.ts';
const qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/aim-fire/qa/new');
mkdirSync(qa, { recursive: true });
mkdirSync(path.join(qa, 'frames'), { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [],
  missing = [],
  passes = [],
  evidence = [];
let current;
const pass = (t) => {
  passes.push(t);
  console.log('PASS ' + t);
};
const wait = (p, k, v) =>
  p.waitForFunction(
    ({ k, v }) => document.querySelector('.game-host')?.getAttribute('data-' + k) === String(v),
    { k, v },
    { timeout: 12000 },
  );
async function touch(p) {
  const c = await p.context().newCDPSession(p),
    points = new Map();
  const point = async (sel, dx = 0, dy = 0) => {
    const b = await p.locator(sel).boundingBox();
    return { x: b.x + b.width / 2 + dx, y: b.y + b.height / 2 + dy };
  };
  const set = async (id, pt) => {
    const fresh = !points.has(id);
    if (fresh) {
      const kind = await p.evaluate((pt) => {
        const e = document.elementFromPoint(pt.x, pt.y);
        return e?.classList.contains('move-zone')
          ? 'move'
          : e?.classList.contains('aim-zone')
            ? 'aim'
            : null;
      }, pt);
      if (kind) {
        const anchor = await point('.' + kind + '-stick');
        points.set(id, { id, ...anchor });
        await c.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [...points.values()],
        });
        points.set(id, { id, ...pt });
        await c.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [...points.values()],
        });
        return;
      }
    }
    const type = fresh ? 'touchStart' : 'touchMove';
    points.set(id, { id, ...pt });
    await c.send('Input.dispatchTouchEvent', { type, touchPoints: [...points.values()] });
  };
  const drop = async (id, cancel = false) => {
    const ended = points.get(id);
    if (!ended) return;
    points.delete(id);
    await c.send('Input.dispatchTouchEvent', {
      type: cancel ? 'touchCancel' : 'touchEnd',
      touchPoints: cancel ? [] : [ended],
    });
    if (cancel) points.clear();
  };
  const control = {
    move: async (d) => {
      if (d) await set(1, await point('.move-stick', d * 34));
      else await drop(1);
    },
    jump: async () => {
      await set(4, await point('.touch-jump'));
      await p.waitForTimeout(40);
      await drop(4);
    },
  };
  return { c, point, set, drop, control };
}
async function record(p, id) {
  const c = await p.context().newCDPSession(p),
    prefix = id + '-' + Date.now(),
    timestamps = [];
  let i = 0;
  c.on('Page.screencastFrame', async (f) => {
    timestamps.push(f.metadata.timestamp);
    writeFileSync(
      path.join(qa, 'frames', prefix + '-' + String(i++).padStart(4, '0') + '.jpg'),
      Buffer.from(f.data, 'base64'),
    );
    await c.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await c.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 80,
    maxWidth: 844,
    maxHeight: 844,
    everyNthFrame: 3,
  });
  return async () => {
    await c.send('Page.stopScreencast');
    return { prefix, count: i, timestamps };
  };
}
async function quiet(p, ms = 1100) {
  await p.waitForTimeout(ms);
  const n = (await state(p)).shots;
  await p.waitForTimeout(1050);
  assert.equal((await state(p)).shots, n, 'released/neutral stick must not keep firing');
}
try {
  let index = 0;
  for (const [id, profile] of Object.entries(PROFILES).filter(
    ([id]) => !process.env.STRIKE_MAGES || process.env.STRIKE_MAGES.split(',').includes(id),
  )) {
    const map = ['Arcane Skywood', 'Rune Marsh', 'Gothic Citadel', 'Arcane Skywood'][index++],
      p = (current = await browser.newPage({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        deviceScaleFactor: 1,
      }));
    p.on('pageerror', (e) => errors.push(String(e)));
    p.on('response', (r) => {
      if (r.status() >= 400) missing.push(r.url());
    });
    await p.goto(process.env.STRIKE_URL || 'http://127.0.0.1:4173/');
    await p.getByRole('button', { name: 'Practice' }).click();
    await p.getByRole('button', { name: 'Select ' + map + ' arena', exact: true }).click();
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
    await p.waitForTimeout(1700);
    const d = await touch(p);
    assert.equal(await p.locator('.touch-spell').count(), 0);
    assert.equal(await p.getByRole('button', { name: /^Cast / }).count(), 0);
    assert.equal(await p.locator('.spell-hud,.ability-hud').count(), 0);
    assert.equal(await p.locator('.player-hud,.timer,.target-hud').count(), 3);
    await p.screenshot({ path: path.join(qa, id + '-clean-hud.png') });
    pass(id + ': no redundant spell panels, useful status retained, no separate basic button');
    const a = await d.point('.aim-stick');
    await d.set(2, a);
    await p.waitForTimeout(250);
    await d.set(2, { x: a.x + 3, y: a.y - 2 });
    await p.waitForTimeout(300);
    assert.equal((await state(p)).shots, '0');
    assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'false');
    pass(id + ': centre/dead-zone holds do not fire');
    await p.evaluate(() => {
      const e = document.querySelector('.game-host');
      window.__shotTimes = [];
      let last = Number(e.dataset.shots);
      window.__shotObserver = new MutationObserver(() => {
        const n = Number(e.dataset.shots);
        if (n !== last) {
          window.__shotTimes.push({ n, time: (300 - Number(e.dataset.sessionSeconds)) * 1000 });
          last = n;
        }
      });
      window.__shotObserver.observe(e, { attributes: true, attributeFilter: ['data-shots'] });
    });
    await d.set(2, { x: a.x + 34, y: a.y });
    const start = Number((await state(p)).sessionSeconds);
    while (start - Number((await state(p)).sessionSeconds) < (profile.intervalMs * 3.2) / 1000)
      await p.waitForTimeout(20);
    const samples = await p.evaluate(() => {
      window.__shotObserver.disconnect();
      return window.__shotTimes;
    });
    let times = samples.map((x) => x.time);
    for (let i = 1; i < samples.length; i++) assert.equal(samples[i].n, samples[i - 1].n + 1);
    assert.ok(times.length >= 3);
    for (let i = 1; i < times.length; i++)
      assert.ok(
        times[i] - times[i - 1] >= profile.intervalMs - 55,
        `${id} interval ${times[i] - times[i - 1]}`,
      );
    assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'true');
    await d.drop(2);
    await quiet(p);
    pass(
      id +
        ': continuous held fire uses the existing interval, without duplicate shots; release stops requests',
    );
    for (let k = 0; k < 8; k++) {
      const angle = (k * Math.PI) / 4;
      await d.set(2, { x: a.x + 34 * Math.cos(angle), y: a.y + 34 * Math.sin(angle) });
      await p.waitForTimeout(160);
      const actual = Number((await state(p)).aimAngle);
      assert.ok(
        Math.abs(Math.atan2(Math.sin(actual - angle), Math.cos(actual - angle))) < 0.1,
        `${id} ${angle} vs ${actual}`,
      );
      if (k === 2 || k === 6)
        await p.screenshot({
          path: path.join(qa, id + (k === 2 ? '-aim-down' : '-aim-up') + '.png'),
        });
    }
    await d.set(2, a);
    await quiet(p);
    assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'false');
    await d.drop(2);
    pass(id + ': eight compass directions cover 360 degrees; returning to neutral stops fire');
    await d.set(2, { x: a.x + 34, y: a.y - 12 });
    await wait(p, 'cast-phase', 'windup');
    await d.drop(2, true);
    await quiet(p);
    await d.set(2, { x: a.x - 34, y: a.y });
    await p.setViewportSize({ width: 844, height: 390 });
    await quiet(p);
    assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'false');
    await d.drop(2);
    pass(id + ': touch cancellation and rotation clear held fire without a ghost input');
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(200);
    await walkTo(p, 1760, 544, { touchControl: d.control });
    const stop = await record(p, id),
      before = await state(p);
    await d.control.move(1);
    await d.set(2, await d.point('.aim-stick', 28, -24));
    await p.waitForTimeout(60);
    await d.control.jump();
    await wait(p, 'jumps-remaining', 1);
    await p.waitForTimeout(90);
    await d.control.jump();
    await wait(p, 'jumps-remaining', 0);
    await p.waitForTimeout(350);
    const mid = await state(p);
    await d.control.move(-1);
    await p.waitForFunction(
      () => Number(document.querySelector('.move-stick').dataset.inputX) < -0.9,
    );
    await p.waitForFunction(
      (x) => Number(document.querySelector('.game-host').dataset.playerX) < x - 100,
      Number(mid.playerX),
      { timeout: 3000 },
    );
    await d.control.move(0);
    await d.drop(2);
    await p.waitForTimeout(450);
    const after = await state(p),
      frames = await stop();
    assert.ok(Number(mid.playerX) > Number(before.playerX) + 100);
    assert.ok(Number(after.playerX) < Number(mid.playerX) - 100);
    assert.ok(Number(after.shots) > Number(before.shots));
    assert.ok(Number(mid.viewX) !== Number(before.viewX));
    assert.ok(Math.abs(Number(after.aimAngle) - Math.atan2(-24, 28)) < 0.04);
    assert.equal(after.deaths, '0');
    await quiet(p);
    pass(
      id +
        ': real simultaneous movement, aim/fire, double jump and scrolling camera; recorded gameplay',
    );
    // Basic input stays held while an independent third finger targets a signature.
    await walkTo(p, 1760, 544, { touchControl: d.control });
    await p.getByRole('button', { name: 'Pause practice' }).click();
    await p.getByRole('checkbox', { name: /Three-target drill/ }).check();
    await p.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
    await d.set(2, await d.point('.aim-stick', 0, -34));
    await wait(p, 'cast-phase', 'windup');
    await d.control.move(0.25);
    const s = await state(p),
      dest = {
        x: id === 'wanderer' ? Number(s.playerX) + 140 : 1936,
        y: id === 'lightning' ? 510 : Number(s.playerY),
      },
      origin = await d.point('.touch-ability');
    await d.set(3, origin);
    const phase = phaseBounds(
        { width: Number(s.bodyWidth), height: Number(s.bodyHeight) },
        {
          x: Number(s.viewX),
          y: Number(s.viewY),
          width: p.viewportSize().width / Number(s.zoom),
          height: p.viewportSize().height / Number(s.zoom),
        },
      ),
      rx =
        id === 'wanderer'
          ? dest.x < Number(s.playerX)
            ? Number(s.playerX) - phase.x
            : phase.x + phase.width - Number(s.playerX)
          : profile.abilityRange,
      ry =
        id === 'wanderer'
          ? dest.y < Number(s.playerY)
            ? Number(s.playerY) - phase.y
            : phase.y + phase.height - Number(s.playerY)
          : profile.abilityRange;
    await d.set(3, {
      x: origin.x + ((dest.x - Number(s.playerX)) / rx) * 90,
      y: origin.y + ((dest.y - Number(s.playerY)) / ry) * 90,
    });
    await wait(p, 'targeting-valid', true);
    await p.waitForTimeout(200);
    assert.ok(Number((await state(p)).bodyVx) > 20);
    assert.ok(Number((await state(p)).playerX) > Number(s.playerX) + 5);
    assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'false');
    await d.drop(3);
    await wait(p, 'ability-casts', 1);
    await d.control.move(0);
    await p.waitForTimeout(1600);
    assert.ok(Number((await state(p)).abilityCooldownMs) > 0);
    assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'true');
    await d.drop(2);
    await quiet(p);
    await p.screenshot({ path: path.join(qa, id + '-independent-signature.png') });
    pass(
      id +
        ': three simultaneous fingers keep movement, aim/fire and signature targeting independent',
    );
    evidence.push({ id, map, times, before, mid, after, frames, state: await state(p) });
    await p.close();
  }
  const probe = (current = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  }));
  probe.on('pageerror', (e) => errors.push(String(e)));
  await probe.goto(process.env.STRIKE_URL || 'http://127.0.0.1:4173/');
  await probe.getByRole('button', { name: 'Practice' }).click();
  await probe.getByRole('button', { name: 'Select Fire', exact: true }).click();
  await probe.getByRole('button', { name: 'START PRACTICE' }).click();
  await wait(probe, 'grounded', true);
  await probe.waitForTimeout(1700);
  const pd = await touch(probe),
    pa = await pd.point('.aim-stick');
  await pd.set(2, { x: pa.x + 34, y: pa.y });
  await wait(probe, 'cast-phase', 'windup');
  await pd.set(2, { x: pa.x, y: pa.y - 34 });
  await probe.waitForFunction(
    () =>
      Math.abs(Number(document.querySelector('.game-host').dataset.aimAngle) + Math.PI / 2) < 0.04,
  );
  const selected = Number((await state(probe)).aimAngle);
  assert.ok(selected < -0.9);
  await pd.set(2, pa);
  await pd.drop(2);
  assert.ok(Math.abs(Number((await state(probe)).aimAngle) - selected) < 0.1);
  await probe.screenshot({ path: path.join(qa, 'reticle-neutral-committed-cast.png') });
  await wait(probe, 'shots', 1);
  const committed = await state(probe);
  assert.ok(
    Math.abs(
      Number(committed.projectileY) - (Number(committed.playerY) + CHARACTERS.fire.castOffset.y),
    ) < 1.1,
  );
  await quiet(probe);
  assert.equal((await state(probe)).shots, '1');
  pass(
    'neutral/release keeps the selected reticle direction while the already-committed spell retains its original direction and timing',
  );
  await probe.close();
  const p = (current = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  }));
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(process.env.STRIKE_URL || 'http://127.0.0.1:4173/');
  await p.getByRole('button', { name: 'Settings', exact: true }).first().click();
  const slider = p.getByRole('slider', { name: 'Aim/fire sensitivity' });
  await slider.focus();
  await slider.press('End');
  for (let i = 0; i < 5; i++) await slider.press('ArrowLeft');
  assert.equal(await slider.inputValue(), '1.5');
  await p.getByRole('button', { name: 'Close dialog' }).click();
  await p.reload();
  await p.getByRole('button', { name: 'Settings', exact: true }).first().click();
  assert.equal(await p.getByRole('slider', { name: 'Aim/fire sensitivity' }).inputValue(), '1.5');
  await p.getByRole('button', { name: 'Close dialog' }).click();
  await p.getByRole('button', { name: 'Practice' }).click();
  await p.getByRole('button', { name: 'START PRACTICE' }).click();
  await wait(p, 'grounded', true);
  const d = await touch(p),
    a = await d.point('.aim-stick');
  await d.set(2, { x: a.x + 5, y: a.y });
  await wait(p, 'shots', 1);
  await d.drop(2);
  await quiet(p);
  pass('sensitivity persists and changes the physical thumb travel needed to fire');
  await d.set(2, await d.point('.aim-stick', 30, -10));
  await wait(p, 'cast-phase', 'windup');
  await p.evaluate(() => window.dispatchEvent(new Event('blur')));
  await wait(p, 'paused', true);
  await d.drop(2);
  await p.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
  await quiet(p);
  assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'false');
  pass('focus loss clears held fire and resume requires a fresh right-stick gesture');
  await walkTo(p, 1690);
  await p.getByRole('button', { name: 'Pause practice' }).click();
  await p.getByRole('checkbox', { name: /Damage trial/ }).check();
  await p.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
  await d.set(2, await d.point('.aim-stick', 0, -30));
  await p.keyboard.down('d');
  await wait(p, 'health', 75);
  await p.keyboard.up('d');
  await wait(p, 'dead', true);
  const deadShots = (await state(p)).shots;
  await p.waitForTimeout(200);
  assert.equal((await state(p)).shots, deadShots);
  await d.drop(2);
  await wait(p, 'dead', false);
  await quiet(p);
  assert.equal((await state(p)).health, '100');
  assert.equal(await p.locator('.aim-stick').getAttribute('data-firing'), 'false');
  pass('death blocks held input and respawn does not resume stale automatic fire');
  await p.close();
  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  pass('no runtime errors or missing assets in the four-Mage twin-stick checks');
  writeFileSync(
    path.join(qa, 'results.json'),
    JSON.stringify({ passes, evidence, errors, missing }, null, 2),
  );
} catch (e) {
  if (current && !current.isClosed()) {
    console.log('STATE', await state(current));
    console.log(
      'CONTROLS',
      JSON.stringify(
        await current
          .locator('.move-stick,.aim-stick')
          .evaluateAll((es) => es.map((e) => ({ ...e.dataset }))),
      ),
    );
    await current.screenshot({ path: path.join(qa, 'failure.png') });
  }
  throw e;
} finally {
  await browser.close();
}
