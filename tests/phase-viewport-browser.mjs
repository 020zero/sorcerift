import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { phaseBounds, exactPhase, phasePreview } from '../src/game/phaseShift.ts';
import { PLATFORMS } from '../src/game/config.ts';
import { coverPartsFor } from '../src/game/tactics.ts';
import { post, connect, until, sleep } from './online-clients.mjs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:8877',
  qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/phase-viewport/browser');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [],
  passes = [],
  evidence = [];
const pass = (s) => {
  passes.push(s);
  console.log('PASS ' + s);
};
let current, peer;
const data = (p) => p.locator('.game-host').evaluate((e) => ({ ...e.dataset }));
const preview = async (p) => {
  const s = await data(p);
  return s.phasePreview ? JSON.parse(s.phasePreview) : JSON.parse(s.abilityStateJson).preview;
};
const body = (s) => ({
  x: Number(s.bodyX),
  y: Number(s.bodyY),
  width: Number(s.bodyWidth),
  height: Number(s.bodyHeight),
});
const view = (p, s) => ({
  x: Number(s.viewX),
  y: Number(s.viewY),
  width: p.viewportSize().width / Number(s.zoom),
  height: p.viewportSize().height / Number(s.zoom),
});
const feet = (s) => ({ x: Number(s.playerX), y: Number(s.playerY) });
async function driver(p, mobile) {
  const cdp = mobile ? await p.context().newCDPSession(p) : null,
    points = new Map();
  const center = async (selector) => {
    const b = await p.locator(selector).boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const set = async (id, point) => {
    const type = points.has(id) ? 'touchMove' : 'touchStart';
    points.set(id, { id, ...point });
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...points.values()] });
  };
  const drop = async (id) => {
    const pt = points.get(id);
    points.delete(id);
    if (pt) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [pt] });
  };
  let origin;
  return {
    async aim(point) {
      const s = await data(p);
      if (mobile) {
        origin = await center('.touch-ability');
        const f = feet(s),
          b = phaseBounds(body(s), view(p, s)),
          dx = point.x - f.x,
          dy = point.y - f.y,
          rx = dx < 0 ? f.x - b.x : b.x + b.width - f.x,
          ry = dy < 0 ? f.y - b.y : b.y + b.height - f.y;
        await set(3, origin);
        await set(3, { x: origin.x + (90 * dx) / rx, y: origin.y + (90 * dy) / ry });
      } else {
        await p.mouse.move(
          (point.x - Number(s.viewX)) * Number(s.zoom),
          (point.y - Number(s.viewY)) * Number(s.zoom),
        );
        await p.keyboard.down('q');
      }
      await p.waitForFunction(() => document.querySelector('main.is-targeting'));
      await p.waitForTimeout(100);
    },
    async release() {
      if (mobile) await drop(3);
      else await p.keyboard.up('q');
    },
    async cancel() {
      if (mobile) {
        await set(3, { x: origin.x - 160, y: origin.y });
        await drop(3);
      } else {
        await p.keyboard.press('Escape');
        await p.keyboard.up('q');
      }
    },
    async move(on) {
      if (mobile) {
        if (on) {
          const c = await center('.move-stick');
          await set(1, c);
          await set(1, { x: c.x + 30, y: c.y });
        } else await drop(1);
      } else if (on) await p.keyboard.down('d');
      else await p.keyboard.up('d');
    },
    async jump() {
      if (mobile) {
        await set(4, await center('.touch-jump'));
        await drop(4);
      } else await p.keyboard.press('Space');
    },
    async holdCorner() {
      if (mobile) await set(3, { x: origin.x + 90, y: origin.y - 90 });
    },
  };
}
async function startPractice(map, mobile) {
  const p = (current = await browser.newPage({
    viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
  }));
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base);
  await p.getByRole('button', { name: 'Practice', exact: true }).click();
  await p.getByRole('button', { name: 'Select Wanderer', exact: true }).click();
  await p
    .getByRole('button', {
      name:
        'Select ' +
        { skywood: 'Arcane Skywood', marsh: 'Rune Marsh', citadel: 'Gothic Citadel' }[map] +
        ' arena',
      exact: true,
    })
    .click();
  await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
  await p.locator('.game-host[data-grounded=true]').waitFor();
  await p.waitForTimeout(350);
  return p;
}
async function reset(p) {
  await p.getByRole('button', { name: 'Pause practice' }).click();
  await p.getByRole('button', { name: 'Restart session', exact: true }).click();
  await p.locator('.game-host[data-grounded=true]').waitFor();
  await p.waitForTimeout(250);
}
async function cast(p, d, point, map, label) {
  const before = await data(p),
    from = feet(before);
  await d.aim(point);
  const shown = await preview(p);
  assert.ok(shown.valid, JSON.stringify(shown));
  assert.ok(exactPhase(body(before), shown.point, [...PLATFORMS, ...coverPartsFor(map)]).valid);
  await p.screenshot({ path: path.join(qa, label + '-preview.png') });
  await d.release();
  await p.waitForFunction(
    (point) => {
      const s = document.querySelector('.game-host').dataset;
      return (
        Number(s.abilityCasts) > 0 &&
        Math.abs(Number(s.playerX) - point.x) < 1 &&
        Number(s.playerY) >= point.y - 1 &&
        Number(s.playerY) < point.y + 30
      );
    },
    shown.point,
    { timeout: 6000 },
  );
  const after = await data(p),
    state = JSON.parse(after.abilityStateJson);
  assert.deepEqual(state.lastPlacement, shown.point);
  assert.ok(Number(after.abilityCooldownMs) > 12500);
  assert.equal(Number(after.health), 100);
  await p.screenshot({ path: path.join(qa, label + '-arrival.png') });
  evidence.push({
    label,
    from,
    desired: point,
    landing: shown.point,
    distance: Math.hypot(shown.point.x - from.x, shown.point.y - from.y),
  });
  return shown.point;
}
try {
  if (process.env.SORCERIFT_PHASE_SCOPE !== 'online')
    for (const mobile of [true, false])
      for (const map of ['skywood', 'marsh', 'citadel']) {
        const p = await startPractice(map, mobile),
          d = await driver(p, mobile),
          label = map + '-' + (mobile ? 'mobile' : 'desktop'),
          walls = [...PLATFORMS, ...coverPartsFor(map)];
        await d.aim({ x: 1220, y: 800 });
        assert.ok((await preview(p)).valid);
        await d.cancel();
        let s = await data(p);
        assert.equal(s.abilityCasts, '0');
        assert.equal(s.abilityCooldownMs, '0');
        pass(label + ': cancelling viewport aim consumes no cooldown');
        await d.aim({ x: 1220, y: 800 });
        const oldView = Number((await data(p)).viewX);
        await d.move(true);
        await p.waitForTimeout(550);
        await d.move(false);
        await p.waitForTimeout(100);
        s = await data(p);
        const moving = await preview(p);
        assert.ok(Number(s.viewX) > oldView + 1, 'camera should scroll during targeting');
        assert.ok(moving.viewport);
        assert.ok(moving.point.x <= moving.viewport.x + moving.viewport.width);
        await d.jump();
        await p.waitForTimeout(100);
        assert.equal(await p.locator('.aim-stick').getAttribute('data-active'), 'false');
        await d.cancel();
        assert.equal((await data(p)).abilityCasts, '0');
        pass(
          label +
            ': live camera scrolling, independent movement and Jump keep targeting in world coordinates',
        );
        await reset(p);
        const edgeState = await data(p),
          edge = phaseBounds(body(edgeState), view(p, edgeState));
        if (!mobile) {
          await d.aim({ x: 60, y: 700 });
          const invalid = await preview(p);
          assert.equal(invalid.valid, false);
          assert.match(invalid.reason, /VISIBLE ARENA|BOUNDARY/);
          await p.screenshot({ path: path.join(qa, label + '-invalid-boundary.png') });
          await d.cancel();
          assert.equal((await data(p)).abilityCooldownMs, '0');
          pass(label + ': invalid boundary preview does not spend cooldown');
        }
        const tests = [
          ['visible-edge', { x: edge.x + edge.width - 2, y: 700 }],
          ['upper-edge', { x: 1000, y: edge.y + 2 }],
          ['elevated', { x: 1220, y: 800 }],
          ['lower', { x: 1100, y: 1152 }],
          ['gap', { x: 980, y: 1000 }],
          ['platform-interior', { x: 1220, y: 816 }],
          ['cover-interior', { x: 416, y: 986 }],
        ];
        for (const [name, point] of tests) {
          if (name !== tests[0][0]) await reset(p);
          const before = await data(p),
            landing = await cast(p, d, point, map, label + '-' + name);
          assert.ok(exactPhase(body(before), landing, walls).valid);
          if (name.includes('interior')) {
            assert.equal(exactPhase(body(before), point, walls).valid, false);
            assert.ok(Math.hypot(point.x - landing.x, point.y - landing.y) <= 72.001);
          }
          const pixel = 1 / Number(before.zoom) + 0.05;
          if (name === 'elevated') assert.ok(Math.abs(landing.y - 800) < pixel);
          if (name === 'lower') assert.ok(Math.abs(landing.y - 1152) < pixel);
          pass(label + ': ' + name + ' preview matches the real collision-safe teleport');
        }
        await reset(p);
        await cast(p, d, { x: 190, y: 800 }, map, label + '-left');
        await p.waitForFunction(
          () => Number(document.querySelector('.game-host').dataset.abilityCooldownMs) === 0,
          null,
          { timeout: 15000 },
        );
        await p.waitForTimeout(350);
        const first = feet(await data(p)),
          landing = await cast(p, d, { x: 1220, y: 800 }, map, label + '-screen-crossing');
        assert.ok(landing.x - first.x > 1000);
        pass(
          label +
            ': crossed over 1,000 world pixels across the visible screen after the real 14-second cooldown',
        );
        const casts = (await data(p)).abilityCasts;
        await p.keyboard.press('q');
        await p.keyboard.press('q');
        assert.equal((await data(p)).abilityCasts, casts);
        pass(label + ': repeated input cannot bypass cooldown');
        await p.close();
      }
  if (process.env.SORCERIFT_PHASE_SCOPE !== 'practice')
    for (const mobile of [true, false])
      for (const map of ['skywood', 'marsh', 'citadel']) {
        const p = (current = await browser.newPage({
          viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
          isMobile: mobile,
          hasTouch: mobile,
        }));
        p.on('pageerror', (e) => errors.push(e.message));
        await p.goto(base + '/?mode=online');
        await p.getByLabel('Player name').fill('Phase QA');
        await p.getByRole('button', { name: 'Choose Wanderer', exact: true }).click();
        await p.getByRole('button', { name: 'Create Private Room' }).click();
        const code = await p.locator('.room-code').innerText();
        await p.getByLabel('Online arena').selectOption(map);
        peer = await connect(
          (await post('/api/join', { name: 'Observer', mage: 'wanderer', code })).data,
        );
        peer.send({ type: 'ready', ready: true });
        await p.getByRole('button', { name: 'Ready', exact: true }).click();
        await p.getByRole('button', { name: 'Start Match' }).click();
        await p.waitForFunction(
          () => document.querySelector('.online-host')?.dataset.controls === '1',
        );
        await p.waitForTimeout(450);
        const d = await driver(p, mobile),
          label = 'online-' + map + '-' + (mobile ? 'mobile' : 'desktop');
        await d.aim({ x: 1220, y: 720 });
        assert.ok((await preview(p)).valid);
        await d.cancel();
        assert.equal((await data(p)).abilityCasts, '0');
        assert.equal((await data(p)).abilityCooldownMs, '0');
        const peerSelf = () => peer.state.players.find((v) => v.id === peer.credentials.id);
        for (const ability of [
          { x: -50, y: 700 },
          { x: 4000, y: 700 },
          { x: 2000, y: 0 },
          { x: 2000, y: 1601 },
        ]) {
          peer.frame({ ability });
          await sleep(100);
          assert.equal(peerSelf().casts, 0);
          assert.equal(peerSelf().cooldownMs, 0);
        }
        await d.aim({ x: 1220, y: 720 });
        const shown = await preview(p);
        assert.ok(shown.valid);
        await p.screenshot({ path: path.join(qa, label + '-preview.png') });
        await d.release();
        const id = await p.locator('.online-host').getAttribute('data-player-id');
        await until(() =>
          peer.messages.some(
            (m) =>
              m.type === 'state' &&
              m.players.some(
                (v) =>
                  v.id === id &&
                  v.casts === 1 &&
                  Math.abs(v.x + v.width / 2 - shown.point.x) < 0.1 &&
                  Math.abs(v.y + v.height - shown.point.y) < 8,
              ),
          ),
        );
        await p.waitForFunction(
          () => document.querySelector('.online-host').dataset.abilityCasts === '1',
        );
        assert.ok(Number((await data(p)).abilityCooldownMs) > 12500);
        const raw = { x: 416, y: 986 },
          peerBody = peerSelf(),
          expected = phasePreview(peerBody, raw, [...PLATFORMS, ...coverPartsFor(map)]);
        assert.ok(expected.valid);
        peer.frame({ ability: raw });
        await until(() => peerSelf().casts === 1);
        await until(() =>
          peer.messages.some(
            (m) =>
              m.type === 'state' &&
              m.players.some(
                (v) =>
                  v.id === peer.credentials.id &&
                  Math.abs(v.x + v.width / 2 - expected.point.x) < 0.1 &&
                  Math.abs(v.y + v.height - expected.point.y) < 8,
              ),
          ),
        );
        peer.frame({ ability: { x: 3000, y: 700 } });
        await sleep(200);
        assert.equal(peerSelf().casts, 1);
        assert.equal(peerSelf().health, 100);
        await p.screenshot({ path: path.join(qa, label + '-arrival.png') });
        evidence.push({ label, landing: shown.point, serverAssisted: expected.point });
        pass(
          label +
            ': cancellation, visible long-range preview, synchronized teleport, forged boundary rejection, authoritative cover resolution and cooldown',
        );
        peer.leave();
        peer = null;
        await p.getByRole('button', { name: 'Leave', exact: true }).click();
        await p.close();
      }
  assert.deepEqual(errors, []);
  writeFileSync(
    path.join(qa, 'results.json'),
    JSON.stringify(
      {
        base,
        passes,
        evidence,
        errors,
        scope:
          'Actual keyboard/CDP multi-touch; local real authoritative Worker; no scene/state mutation',
      },
      null,
      2,
    ),
  );
} catch (error) {
  if (current) {
    console.log('FAIL STATE', await data(current).catch(() => null));
    await current.screenshot({ path: path.join(qa, 'failure.png') }).catch(() => {});
  }
  throw error;
} finally {
  peer?.leave();
  await browser.close();
}
