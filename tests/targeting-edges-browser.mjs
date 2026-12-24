import { fireOnce } from './touch-basic.mjs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { state, walkTo } from './arena-navigation.mjs';
import { TARGETING as T } from '../src/game/targetingConfig.ts';
import { PROFILES } from '../src/game/combatProfiles.ts';
import { PLATFORMS } from '../src/game/config.ts';
import { coverPartsFor } from '../src/game/tactics.ts';
const qa = path.resolve(
  process.env.STRIKE_QA_ROOT
    ? path.join(process.env.STRIKE_QA_ROOT, 'edges')
    : '../../work/free-range/qa/edges',
);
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
async function drill(p) {
  await p.getByRole('button', { name: 'Pause practice' }).click();
  await p.getByRole('checkbox', { name: /Three-target drill/ }).check();
  await p.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
}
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
    .getByRole('button', {
      name:
        'Select ' +
        { fire: 'Fire', wizard: 'Wizard', wanderer: 'Wanderer', lightning: 'Lightning' }[id],
      exact: true,
    })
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
try {
  for (const mobile of [true, false])
    for (const map of ['skywood', 'marsh', 'citadel']) {
      const prefix = `${map}-${mobile ? 'mobile' : 'desktop'}`;
      const w = await open('wanderer', map, mobile),
        wd = mobile ? await touchDriver(w) : null;
      await w.waitForTimeout(700);
      await aim(w, wd, { x: 420, y: 1000 });
      await wait(w, 'targeting-valid', true);
      let preview = await state(w);
      assert.ok(Number(preview.targetingX) > 450);
      await w.screenshot({ path: path.join(qa, prefix + '-phase-safe-assistance.png') });
      await release(w, wd);
      await wait(w, 'ability-result', 'PHASED');
      await w.waitForFunction(() => {
        const e = document.querySelector('.game-host').dataset,
          p = JSON.parse(e.abilityStateJson).lastPlacement;
        return p && Math.abs(Number(e.bodyX) + Number(e.bodyWidth) / 2 - p.x) < 1.1;
      });
      let s = await state(w),
        body = {
          x: Number(s.bodyX),
          y: Number(s.bodyY),
          width: Number(s.bodyWidth),
          height: Number(s.bodyHeight),
        };
      const accepted = JSON.parse(s.abilityStateJson).lastPlacement;
      assert.ok(Math.abs(feet(s).x - accepted.x) < 1.1);
      assert.ok(Math.abs(accepted.x - Number(preview.targetingX)) < 4);
      assert.ok(
        [...PLATFORMS, ...coverPartsFor(map)].every(
          (r) =>
            body.x + body.width <= r.x + 0.02 ||
            body.x >= r.x + r.width - 0.02 ||
            body.y + body.height <= r.y + 0.02 ||
            body.y >= r.y + r.height - 0.02,
        ),
      );
      evidence.push({ map, mobile, kind: 'safe-phase', preview, state: s });
      pass(`${prefix}: obstructed Phase intent finds a nearby full-body safe destination`);
      await w.getByRole('button', { name: 'Pause practice' }).click();
      await w.getByRole('button', { name: 'Restart session', exact: true }).click();
      await w.waitForTimeout(750);
      await aim(w, wd, { x: 640, y: 1150 });
      await wait(w, 'ability-aiming', true);
      s = await state(w);
      assert.equal(s.targetingValid, 'false');
      await release(w, wd);
      assert.equal((await state(w)).abilityCasts, '0');
      assert.equal((await state(w)).abilityCooldownMs, '0');
      pass(
        `${prefix}: impossible Phase path through the wide floor stays blocked without spending cooldown`,
      );
      await w.close();
      const l = await open('lightning', map, mobile),
        ld = mobile ? await touchDriver(l) : null;
      await drill(l);
      await walkTo(l, 1760, 544, ld ? { touchControl: ld.control } : {});
      await l.waitForTimeout(400);
      await aim(l, ld, { x: 1840, y: 440 });
      await wait(l, 'targeting-valid', true);
      await l.screenshot({ path: path.join(qa, prefix + '-chain-forgiving-preview.png') });
      await release(l, ld);
      await wait(l, 'ability-result', 'CHAIN STRIKE');
      await l.waitForTimeout(300);
      s = await state(l);
      assert.deepEqual(
        JSON.parse(s.targetsJson).map((t) => t.health),
        [68, 78, 86],
      );
      assert.equal(JSON.parse(s.damageLog).filter((h) => h.source === 'storm-chain').length, 3);
      evidence.push({ map, mobile, kind: 'chain', state: s });
      pass(
        `${prefix}: forgiving Chain chooses the nearest clear initial target and preserves three unique falloff hits`,
      );
      await l.close();
      for (const id of ['fire', 'wizard']) {
        const p = await open(id, map, mobile),
          d = mobile ? await touchDriver(p) : null;
        await drill(p);
        await walkTo(p, 1760, 544, d ? { touchControl: d.control } : {});
        await p.waitForTimeout(650);
        const stop =
          map === 'skywood' ? await record(p, prefix + '-' + id + '-combat-air') : async () => {};
        if (d) {
          await fireOnce(p, { angle: 0 });
        } else {
          const a = await state(p);
          await p.mouse.move(
            (1840 - Number(a.viewX)) * Number(a.zoom),
            (510 - Number(a.viewY)) * Number(a.zoom),
          );
          await p.keyboard.press('f');
        }
        await wait(p, 'target-health', 100 - PROFILES[id].damage);
        await wait(p, 'cast-phase', 'ready');
        await p.waitForTimeout(120);
        await aim(p, d, { x: 1936, y: 534 });
        await wait(p, 'targeting-valid', true);
        preview = await state(p);
        assert.ok(Math.abs(Number(preview.targetingY) - 534) < 0.5);
        await p.screenshot({ path: path.join(qa, prefix + '-' + id + '-combat-air-preview.png') });
        await release(p, d);
        const committed = JSON.parse((await state(p)).abilityStateJson).lastPlacement,
          before = feet(await state(p));
        if (d) await d.control.move(0.4);
        else await p.keyboard.down('d');
        await p.waitForTimeout(200);
        if (d) await d.control.move(0);
        else await p.keyboard.up('d');
        assert.ok(feet(await state(p)).x > before.x + 10);
        await wait(p, 'ability-result', id === 'fire' ? 'METEOR IMPACT' : 'FIELD PLACED');
        if (id === 'wizard') await p.waitForTimeout(3600);
        s = await state(p);
        const placed = JSON.parse(s.abilityStateJson);
        assert.deepEqual(placed.lastPlacement, committed);
        if (id === 'fire') assert.deepEqual(placed.lastImpact, committed);
        assert.deepEqual(
          JSON.parse(s.targetsJson).map((t) => t.health),
          id === 'fire' ? [29, 55, 100] : [58, 58, 100],
        );
        await p.screenshot({ path: path.join(qa, prefix + '-' + id + '-combat-air-damage.png') });
        await stop();
        evidence.push({ map, mobile, kind: id + '-air-combat', preview, state: s });
        pass(
          `${prefix}/${id}: basic and free-air signature apply exact existing damage during movement without relocating the committed point`,
        );
        await p.close();
      }
    }
  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  pass(
    'no runtime errors or missing assets in physical teleport, chain and moving free-air combat checks',
  );
  writeFileSync(
    path.join(qa, 'results.json'),
    JSON.stringify({ passes, errors, missing, evidence }, null, 2),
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
