import { fireOnce } from './touch-basic.mjs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { walkTo, state } from './arena-navigation.mjs';
import { PROFILES } from '../src/game/combatProfiles.ts';
const qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/unique-combat/qa'),
  frames = path.join(qa, 'frames');
mkdirSync(frames, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const errors = [],
  missing = [],
  evidence = [],
  passes = [],
  names = { skywood: 'Arcane Skywood', marsh: 'Rune Marsh', citadel: 'Gothic Citadel' },
  chars = { wanderer: 'Wanderer', fire: 'Fire', lightning: 'Lightning', wizard: 'Wizard' };
const pass = (s) => {
    passes.push(s);
    console.log('PASS ' + s);
  },
  wait = (p, key, value, timeout = 10000) =>
    p.waitForFunction(
      ({ key, value }) =>
        document.querySelector('.game-host')?.getAttribute('data-' + key) === String(value),
      { key, value },
      { timeout },
    );
async function open(id, map, mobile) {
  const p = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    hasTouch: mobile,
    isMobile: mobile,
    deviceScaleFactor: mobile ? 2 : 1,
  });
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('response', (r) => {
    if (r.status() >= 400) missing.push(`${r.status()} ${r.url()}`);
  });
  await p.goto('http://127.0.0.1:4173/');
  await p.getByRole('button', { name: 'Practice' }).click();
  await p.getByRole('button', { name: 'Select ' + names[map] + ' arena', exact: true }).click();
  await p.getByRole('button', { name: 'Select ' + chars[id], exact: true }).click();
  await p.getByRole('button', { name: 'START PRACTICE' }).click();
  await wait(p, 'grounded', true);
  return p;
}
async function drill(p, moving = false) {
  await p.getByRole('button', { name: 'Pause practice' }).click();
  await p.getByRole('checkbox', { name: /Three-target drill/ }).check();
  if (moving) await p.getByRole('checkbox', { name: /Moving targets/ }).check();
  await p.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
}
async function driver(p) {
  const cdp = await p.context().newCDPSession(p);
  let moving = 0;
  const point = async (sel, dx = 0) => {
    const b = await p.locator(sel).boundingBox();
    return { x: b.x + b.width / 2 + dx, y: b.y + b.height / 2 };
  };
  const touch = (type, pts) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: pts.map((p) => ({ ...p, radiusX: 5, radiusY: 5, force: 1 })),
    });
  const mv = async () => ({ id: 1, ...(await point('.move-stick', moving * 34)) });
  const control = {
    move: async (d) => {
      if (d === moving) return;
      const before = moving;
      moving = d;
      await touch(d ? (before ? 'touchMove' : 'touchStart') : 'touchEnd', d ? [await mv()] : []);
    },
    jump: async () => {
      const held = moving;
      await touch('touchStart', [
        ...(moving ? [await mv()] : []),
        { id: 4, ...(await point('.touch-jump')) },
      ]);
      await p.waitForTimeout(35);
      await touch('touchEnd', []);
      moving = 0;
      if (held) await control.move(held);
    },
  };
  return { cdp, point, touch, control };
}
const aim = async (p, x, y) => {
  const s = await state(p);
  await p.mouse.move(
    (x - Number(s.viewX)) * Number(s.zoom),
    (y - Number(s.viewY)) * Number(s.zoom),
  );
  await p.waitForTimeout(90);
};
async function record(p, name) {
  const cdp = await p.context().newCDPSession(p);
  let i = 0;
  cdp.on('Page.screencastFrame', async (frame) => {
    writeFileSync(
      path.join(frames, `${name}-${String(i++).padStart(4, '0')}.jpg`),
      Buffer.from(frame.data, 'base64'),
    );
    await cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 75,
    maxWidth: 960,
    maxHeight: 600,
    everyNthFrame: 5,
  });
  return async () => {
    await cdp.send('Page.stopScreencast');
    return i;
  };
}
let current;
try {
  for (const mobile of [false, true])
    for (const [id, profile] of Object.entries(PROFILES))
      for (const map of Object.keys(names)) {
        const p = (current = await open(id, map, mobile)),
          d = mobile ? await driver(p) : null;
        await drill(p);
        await walkTo(p, 1760, 544, d ? { touchControl: d.control } : {});
        await p.waitForTimeout(200);
        let s = await state(p);
        assert.equal(s.health, '100');
        assert.equal(s.platformCount, '19');
        assert.equal(s.bushCount, '14');
        assert.equal(s.coverCount, '8');
        if (mobile) {
          await fireOnce(p, { angle: 0 });
        } else {
          await aim(p, 1840, 510);
          await p.keyboard.press('f');
        }
        await wait(p, 'target-health', 100 - profile.damage);
        await wait(p, 'cast-phase', 'ready');
        await p.waitForTimeout(200);
        if (id === 'wizard')
          assert.deepEqual(
            JSON.parse((await state(p)).targetsJson).map((t) => t.health),
            [78, 78, 100],
          );
        const prefix = `${map}-${id}-${mobile ? 'mobile' : 'desktop'}`;
        if (mobile) {
          const a = await p.locator('.touch-ability').boundingBox();
          assert.ok(a.width >= 64 && a.height >= 64);
          const x = Number((await state(p)).playerX),
            start = { id: 3, ...(await d.point('.touch-ability')) },
            move = await d.point('.move-stick');
          await d.touch('touchStart', [start]);
          await d.touch('touchMove', [{ ...start, x: move.x, y: move.y }]);
          await d.touch('touchEnd', []);
          s = await state(p);
          assert.equal(s.abilityCasts, '0');
          assert.equal(s.abilityCooldownMs, '0');
          assert.ok(Math.abs(Number(s.playerX) - x) < 2);
          assert.equal(s.bodyVx, '0');
        }
        const feet = await state(p),
          dest = {
            x: id === 'wanderer' ? Number(feet.playerX) + 140 : 1936,
            y: id === 'lightning' ? 510 : Number(feet.playerY),
          };
        let stop = async () => 0;
        if (!mobile && map === 'skywood') stop = await record(p, id);
        if (mobile) {
          const start = { id: 3, ...(await d.point('.touch-ability')) },
            dx = ((dest.x - Number(feet.playerX)) / profile.abilityRange) * 90,
            dy = ((dest.y - Number(feet.playerY)) / profile.abilityRange) * 90;
          await d.touch('touchStart', [start]);
          await d.touch('touchMove', [{ ...start, x: start.x + dx, y: start.y + dy }]);
          await wait(p, 'targeting-valid', true);
          await p.screenshot({ path: path.join(qa, prefix + '-targeting.png') });
          await d.touch('touchEnd', []);
        } else {
          await aim(p, dest.x, dest.y);
          await p.keyboard.down('q');
          await wait(p, 'targeting-valid', true);
          await p.screenshot({ path: path.join(qa, prefix + '-targeting.png') });
          await p.keyboard.up('q');
        }
        await wait(p, 'ability-casts', 1);
        if (id === 'wanderer') {
          await wait(p, 'ability-result', 'PHASED');
          assert.ok(Math.abs(Number((await state(p)).playerX) - dest.x) < 3);
          assert.equal((await state(p)).jumpsRemaining, feet.jumpsRemaining);
        }
        if (id === 'fire') {
          await wait(p, 'ability-result', 'METEOR IMPACT');
          assert.deepEqual(
            JSON.parse((await state(p)).targetsJson).map((t) => t.health),
            [29, 55, 100],
          );
        }
        if (id === 'lightning') {
          await wait(p, 'ability-result', 'CHAIN STRIKE');
          await p.waitForTimeout(300);
          assert.deepEqual(
            JSON.parse((await state(p)).targetsJson).map((t) => t.health),
            [50, 78, 86],
          );
        }
        if (id === 'wizard') {
          await wait(p, 'ability-result', 'FIELD PLACED');
          await p.waitForTimeout(1600);
          assert.ok(JSON.parse((await state(p)).targetsJson)[1].slow > 0);
          await p.screenshot({ path: path.join(qa, prefix + '-active-field.png') });
          await p.waitForTimeout(2000);
          assert.deepEqual(
            JSON.parse((await state(p)).targetsJson).map((t) => t.health),
            [58, 58, 100],
          );
        }
        s = await state(p);
        assert.ok(
          Number(s.abilityCooldownMs) > 0 && Number(s.abilityCooldownMs) <= profile.cooldownMs,
        );
        await p.screenshot({ path: path.join(qa, prefix + '-activation.png') });
        await stop();
        if (mobile) {
          assert.equal(await p.locator('.touch-ability').isDisabled(), true);
          await p.setViewportSize({ width: 844, height: 390 });
          await p.waitForTimeout(120);
          const boxes = await p
            .locator('.touch-stick,.touch-jump,.touch-ability')
            .evaluateAll((nodes) =>
              nodes.map((n) => {
                const b = n.getBoundingClientRect();
                return { x: b.x, y: b.y, w: b.width, h: b.height };
              }),
            );
          assert.equal(boxes.length, 4);
          for (const b of boxes)
            assert.ok(
              b.w >= 48 &&
                b.h >= 48 &&
                b.x >= 0 &&
                b.y >= 0 &&
                b.x + b.w <= 844 &&
                b.y + b.h <= 390,
            );
          for (let i = 0; i < boxes.length; i++)
            for (let j = i + 1; j < boxes.length; j++) {
              const a = boxes[i],
                b = boxes[j];
              assert.ok(
                a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y,
              );
            }
          await p.screenshot({ path: path.join(qa, prefix + '-landscape.png') });
        } else {
          await p.keyboard.press('q');
          await p.keyboard.press('q');
          assert.equal((await state(p)).abilityCasts, '1');
        }
        const log = JSON.parse(s.damageLog);
        assert.ok(log.some((h) => h.source === 'basic'));
        evidence.push({ id, map, mobile, state: s });
        pass(
          `${map}/${id}/${mobile ? 'touch' : 'desktop'}: real basic, unique signature, exact damage, cooldown, valid preview and cancellation`,
        );
        await p.close();
      }
  // Actual moving-target physics: B's unmodified jump clears the finite field.
  const p = (current = await open('wizard', 'skywood', false));
  await drill(p, true);
  await walkTo(p, 1760, 544);
  await p.waitForFunction(() => {
    const t =
      ((300 - Number(document.querySelector('.game-host').dataset.sessionSeconds)) * 1000) % 3000;
    return t > 1250 && t < 1400;
  });
  await aim(p, 1936, 544);
  await p.keyboard.down('q');
  await wait(p, 'targeting-valid', true);
  await p.keyboard.up('q');
  await wait(p, 'ability-result', 'FIELD PLACED');
  await p.waitForFunction(() =>
    JSON.parse(document.querySelector('.game-host').dataset.targetsJson).some(
      (t) => t.id === 'B' && t.escaped > 0,
    ),
  );
  const escape = JSON.parse((await state(p)).targetsJson).find((t) => t.id === 'B');
  assert.ok(escape.y < 484);
  assert.equal(escape.slow, 0);
  await p.screenshot({ path: path.join(qa, 'wizard-target-jumped-clear.png') });
  await p.waitForTimeout(2000);
  const escaped = await state(p);
  assert.ok(
    JSON.parse(escaped.damageLog)
      .filter((h) => h.id === 'B')
      .reduce((a, h) => a + h.amount, 0) < 20,
  );
  evidence.push({ movingEscape: escaped });
  pass(
    'live jumping target escapes Mystic Prison and avoids subsequent ticks; no jump restriction or permanent slow',
  );
  await p.close();
  const q = (current = await open('wanderer', 'skywood', false));
  await walkTo(q, 1690);
  await aim(q, 1810, 1024);
  await q.keyboard.down('q');
  await wait(q, 'targeting-valid', true);
  await q.keyboard.up('q');
  await wait(q, 'ability-result', 'PHASED');
  await q.getByRole('button', { name: 'Pause practice' }).click();
  let before = await state(q);
  await q.waitForTimeout(300);
  assert.equal((await state(q)).abilityCooldownMs, before.abilityCooldownMs);
  await q.getByRole('checkbox', { name: /Damage trial/ }).check();
  await q.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
  await wait(q, 'dead', true);
  await q.keyboard.press('q');
  await q.keyboard.press('f');
  assert.equal((await state(q)).abilityCasts, '1');
  await wait(q, 'dead', false);
  const after = await state(q);
  assert.equal(after.health, '100');
  assert.equal(after.abilityCasts, '1');
  assert.ok(
    Number(after.abilityCooldownMs) > 0 &&
      Number(after.abilityCooldownMs) < Number(before.abilityCooldownMs),
  );
  await q.screenshot({ path: path.join(qa, 'cooldown-survives-respawn.png') });
  pass('signature cooldown freezes on pause, survives death/respawn, and dead inputs cannot cast');
  await q.close();
  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  pass(
    'no browser runtime errors or missing assets across the full four-Mage combat acceptance run',
  );
  writeFileSync(
    path.join(qa, 'unique-acceptance-results.json'),
    JSON.stringify(
      {
        passes,
        evidence,
        errors,
        missing,
        scope:
          'Real Phaser input and CDP touch; no state writes or teleport fixtures. Physical handsets not tested.',
      },
      null,
      2,
    ),
  );
} catch (e) {
  if (current && !current.isClosed()) {
    console.log('STATE', await state(current));
    await current.screenshot({ path: path.join(qa, 'acceptance-failure.png') });
  }
  throw e;
} finally {
  await browser.close();
}
