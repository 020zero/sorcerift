import { fireOnce } from './touch-basic.mjs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { state } from './arena-navigation.mjs';
import { TARGETING as T } from '../src/game/targetingConfig.ts';
import { PROFILES } from '../src/game/combatProfiles.ts';
const qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/free-range/qa');
mkdirSync(qa, { recursive: true });
mkdirSync(path.join(qa, 'frames'), { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const passes = [],
  errors = [],
  missing = [],
  evidence = [];
let current;
const wait = (p, key, value, timeout = 10000) =>
  p.waitForFunction(
    ({ key, value }) =>
      document.querySelector('.game-host')?.getAttribute('data-' + key) === String(value),
    { key, value },
    { timeout },
  );
const pass = (s) => {
  passes.push(s);
  console.log('PASS ' + s);
};
const feet = (s) => ({
  x: Number(s.bodyX) + Number(s.bodyWidth) / 2,
  y: Number(s.bodyY) + Number(s.bodyHeight),
});
const close = (a, b, tolerance = 0.8) => assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);
async function open(id, map, mobile) {
  const p = (current = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    hasTouch: mobile,
    isMobile: mobile,
    deviceScaleFactor: 1,
  }));
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('response', (r) => {
    if (r.status() >= 400) missing.push(r.url());
  });
  await p.goto('http://127.0.0.1:4173/');
  await p.getByRole('button', { name: 'Practice' }).click();
  await p
    .getByRole('button', {
      name:
        'Select ' +
        { skywood: 'Arcane Skywood', marsh: 'Rune Marsh', citadel: 'Gothic Citadel' }[map] +
        ' arena',
      exact: true,
    })
    .click();
  await p
    .getByRole('button', { name: 'Select ' + (id === 'fire' ? 'Fire' : 'Wizard'), exact: true })
    .click();
  await p.getByRole('button', { name: 'START PRACTICE' }).click();
  await wait(p, 'grounded', true);
  await p.waitForTimeout(200);
  return p;
}
async function touchDriver(p) {
  const cdp = await p.context().newCDPSession(p),
    points = new Map();
  const box = async (sel) => {
    const b = await p.locator(sel).boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const set = async (id, point) => {
    const type = points.has(id) ? 'touchMove' : 'touchStart';
    points.set(id, { id, ...point, radiusX: 5, radiusY: 5, force: 1 });
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...points.values()] });
  };
  const drop = async (id) => {
    const ended = points.get(id);
    if (!ended) return;
    points.delete(id);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [ended] });
  };
  const control = {
    move: async (d) => {
      if (!d) return drop(1);
      const b = await box('.move-stick');
      await set(1, { x: b.x + d * 34, y: b.y });
    },
    jump: async () => {
      await set(4, await box('.touch-jump'));
      await p.waitForTimeout(35);
      await drop(4);
    },
  };
  return { box, set, drop, control };
}
async function aim(p, d, point) {
  if (d) {
    const s = await state(p),
      range = PROFILES[s.characterId].abilityRange,
      a = await d.box('.touch-ability');
    await d.set(3, a);
    await d.set(3, {
      x: a.x + ((point.x - feet(s).x) / range) * T.touchFullRangePx,
      y: a.y + ((point.y - feet(s).y) / range) * T.touchFullRangePx,
    });
    return a;
  }
  const s = await state(p);
  await p.mouse.move(
    (point.x - Number(s.viewX)) * Number(s.zoom),
    (point.y - Number(s.viewY)) * Number(s.zoom),
  );
  await p.keyboard.down('q');
}
async function release(p, d) {
  if (d) await d.drop(3);
  else await p.keyboard.up('q');
}
async function record(p, name) {
  const cdp = await p.context().newCDPSession(p);
  let i = 0;
  cdp.on('Page.screencastFrame', async (f) => {
    writeFileSync(
      path.join(qa, 'frames', `${name}-${String(i++).padStart(4, '0')}.jpg`),
      Buffer.from(f.data, 'base64'),
    );
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 75,
    maxWidth: 960,
    maxHeight: 844,
    everyNthFrame: 4,
  });
  return () => cdp.send('Page.stopScreencast');
}
async function settle(p) {
  await p.waitForFunction(() => {
    const e = document.querySelector('.game-host').dataset;
    return e.grounded === 'true' && Math.abs(Number(e.bodyY) + Number(e.bodyHeight) - 1024) < 0.01;
  });
  await p.waitForTimeout(600);
}
async function restart(p) {
  await p.getByRole('button', { name: 'Pause practice' }).click();
  await p.getByRole('button', { name: 'Restart session', exact: true }).click();
  await settle(p);
}
try {
  for (const mobile of [true, false])
    for (const id of ['fire', 'wizard'])
      for (const map of ['skywood', 'marsh', 'citadel']) {
        const p = await open(id, map, mobile),
          d = mobile ? await touchDriver(p) : null,
          prefix = `${map}-${id}-${mobile ? 'mobile' : 'desktop'}`,
          range = PROFILES[id].abilityRange;
        await settle(p);
        const cases =
          id === 'fire'
            ? ['platform', 'gap', 'above', 'below', 'inside', 'wall', 'self', 'maximum', 'beyond']
            : ['air', 'wall', 'edge', 'above', 'below', 'self', 'maximum', 'beyond'];
        for (const name of cases) {
          if (name !== cases[0]) await restart(p);
          let s = await state(p),
            from = feet(s);
          const point = {
            platform: { x: 760, y: 1024 },
            gap: { x: 980, y: 1050 },
            air: { x: 980, y: 1050 },
            above: { x: 760, y: 850 },
            below: { x: 680, y: 1110 },
            inside: { x: 760, y: 1036 },
            wall: { x: 416, y: 986 },
            edge: { x: 885, y: 1030 },
            self: from,
            maximum: { x: from.x + range / Math.SQRT2, y: from.y - range / Math.SQRT2 },
            beyond: {
              x: from.x + (range * 1.1) / Math.SQRT2,
              y: from.y - (range * 1.1) / Math.SQRT2,
            },
          }[name];
          // Existing outer-ring / Escape cancellation remains free, including when
          // the ability finger crosses the movement control.
          if (name === cases[0]) {
            await aim(p, d, point);
            await wait(p, 'targeting-valid', true);
            if (d) {
              await d.set(3, await d.box('.move-stick'));
              await release(p, d);
            } else {
              await p.keyboard.press('Escape');
              await release(p, d);
            }
            s = await state(p);
            assert.equal(s.abilityCasts, '0');
            assert.equal(s.abilityCooldownMs, '0');
            assert.equal(s.bodyVx, '0');
          }
          if (name === 'gap' || name === 'air') {
            if (d) await fireOnce(p, { angle: 0 });
            else await p.keyboard.press('f');
            await p.waitForFunction(
              () => Number(document.querySelector('.game-host').dataset.shots) > 0,
            );
            await wait(p, 'cast-phase', 'ready');
          }
          const stop =
            map === 'skywood' && ['gap', 'air', 'wall', 'beyond'].includes(name)
              ? await record(p, prefix + '-' + name)
              : async () => {};
          await aim(p, d, point);
          await wait(p, 'targeting-valid', true);
          await p.waitForTimeout(80);
          const preview = await state(p),
            dx = point.x - from.x,
            dy = point.y - from.y,
            len = Math.hypot(dx, dy),
            k = len > range ? range / len : 1;
          const pixel = mobile ? 0.05 : 1 / Number(preview.zoom) + 0.01;
          close(Number(preview.targetingX), from.x + dx * k, pixel);
          close(Number(preview.targetingY), from.y + dy * k, pixel);
          assert.ok(!/PLATFORM|BLOCKED|CLEAR SPACE|GROUND/.test(preview.targetingReason));
          if (name === 'beyond') assert.match(preview.targetingReason, /MAX RANGE/);
          if (mobile)
            assert.ok(
              Number(await p.locator('.target-hud').evaluate((e) => getComputedStyle(e).opacity)) <
                0.5,
            );
          await p.screenshot({ path: path.join(qa, `${prefix}-${name}-preview.png`) });
          await release(p, d);
          await wait(p, 'ability-casts', 1);
          const expected = { x: Number(preview.targetingX), y: Number(preview.targetingY) };
          let placed = JSON.parse((await state(p)).abilityStateJson);
          close(placed.lastPlacement.x, expected.x, 0.01);
          close(placed.lastPlacement.y, expected.y, 0.01);
          if (id === 'fire') {
            await wait(p, 'ability-result', 'METEOR WARNING');
            placed = JSON.parse((await state(p)).abilityStateJson);
            assert.deepEqual(placed.meteors[0].point, placed.lastPlacement);
            await p.waitForTimeout(900);
            await p.screenshot({ path: path.join(qa, `${prefix}-${name}-fall.png`) });
            await wait(p, 'ability-result', 'METEOR IMPACT');
            placed = JSON.parse((await state(p)).abilityStateJson);
            assert.deepEqual(placed.lastImpact, placed.lastPlacement);
          } else {
            await wait(p, 'ability-result', 'FIELD PLACED');
            placed = JSON.parse((await state(p)).abilityStateJson);
            assert.deepEqual(placed.fields[0].point, placed.lastPlacement);
            await p.waitForTimeout(1150);
          }
          s = await state(p);
          assert.ok(Number(s.abilityCooldownMs) > 0);
          await p.screenshot({ path: path.join(qa, `${prefix}-${name}-activation.png`) });
          await stop();
          if (!mobile) {
            await p.keyboard.press('q');
            await p.keyboard.press('q');
          } else assert.equal(await p.locator('.touch-ability').isDisabled(), true);
          assert.equal((await state(p)).abilityCasts, '1');
          evidence.push({ map, id, mobile, name, point, preview, state: s });
          pass(
            `${prefix}/${name}: exact free coordinate, valid preview, real ${id === 'fire' ? 'Meteor impact' : 'full field'}, cooldown enforced`,
          );
          writeFileSync(
            path.join(qa, 'progress.json'),
            JSON.stringify({ passes, errors, missing, evidence }, null, 2),
          );
        }
        assert.equal((await state(p)).deaths, '0');
        await p.close();
      }
  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  pass('no browser errors or missing assets across free-range casting checks');
  writeFileSync(
    path.join(qa, 'results.json'),
    JSON.stringify(
      {
        passes,
        errors,
        missing,
        evidence,
        input: 'Real keyboard/mouse and CDP touch; read-only DOM snapshots, no game-state writes.',
      },
      null,
      2,
    ),
  );
} catch (e) {
  if (current && !current.isClosed()) {
    console.log('STATE', await state(current));
    await current.screenshot({ path: path.join(qa, 'failure.png') });
  }
  throw e;
} finally {
  await browser.close();
}
