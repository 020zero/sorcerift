import { phaseBounds } from '../src/game/phaseShift.ts';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { post, connect, until, sleep } from './online-clients.mjs';
const base = process.env.STRIKE_ONLINE_URL || 'http://127.0.0.1:8787',
  qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/online/qa/mobile');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const passes = [],
  errors = [],
  evidence = [],
  pass = (s) => {
    passes.push(s);
    console.log('PASS ' + s);
  };
const intervals = { wanderer: 650, fire: 900, lightning: 500, wizard: 800 },
  ranges = { wanderer: 240, fire: 600, lightning: 600, wizard: 520 },
  damage = { wanderer: 26, fire: 26, lightning: 18, wizard: 22 };
const state = async (p) => JSON.parse(await p.locator('.online-host').getAttribute('data-state'));
const self = async (p) => {
  const id = await p.locator('.online-host').getAttribute('data-player-id');
  return (await state(p)).players.find((p) => p.id === id);
};
let current,
  peers = [];
try {
  for (const [mapIndex, map] of ['skywood', 'marsh', 'citadel'].entries())
    for (const [mageIndex, mage] of ['wanderer', 'fire', 'lightning', 'wizard'].entries()) {
      const landscape = (mapIndex + mageIndex) % 2 === 1,
        context = await browser.newContext({
          viewport: landscape ? { width: 844, height: 390 } : { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
        });
      const p = (current = await context.newPage());
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto(base + '/?mode=online');
      await p.getByLabel('Player name').fill('Touch ' + mage);
      await p
        .getByRole('button', {
          name: 'Choose ' + mage[0].toUpperCase() + mage.slice(1),
          exact: true,
        })
        .click();
      await p.getByRole('button', { name: 'Create Private Room' }).click();
      const code = await p.locator('.room-code').innerText();
      await p.getByLabel('Online arena').selectOption(map);
      peers = [];
      for (const name of ['Far opponent', 'Near opponent']) {
        const j = await post('/api/join', { name, mage: 'wanderer', code });
        assert.equal(j.status, 200);
        const c = await connect(j.data);
        peers.push(c);
        c.send({ type: 'ready', ready: true });
      }
      await p.getByRole('button', { name: 'Ready', exact: true }).click();
      await p.getByRole('button', { name: 'Start Match' }).click();
      await p.waitForFunction(
        () => document.querySelector('.online-host')?.dataset.controls === '1',
        null,
        { timeout: 60000 },
      );
      await p.waitForFunction(
        () => !JSON.parse(document.querySelector('.online-host').dataset.state).countdownMs,
      );
      const cdp = await context.newCDPSession(p);
      const point = async (selector, dx = 0, dy = 0, id = 1) => {
          const r = await p.locator(selector).boundingBox();
          return { id, x: r.x + r.width / 2 + dx, y: r.y + r.height / 2 + dy };
        },
        touch = async (type, points = []) => {
          if (type === 'touchStart') {
            let floating = false;
            const anchors = [];
            for (const pt of points) {
              const kind = await p.evaluate((pt) => {
                const e = document.elementFromPoint(pt.x, pt.y);
                return e?.classList.contains('move-zone')
                  ? 'move'
                  : e?.classList.contains('aim-zone')
                    ? 'aim'
                    : null;
              }, pt);
              if (kind) {
                floating = true;
                anchors.push(await point('.' + kind + '-stick', 0, 0, pt.id));
              } else anchors.push(pt);
            }
            if (floating) {
              await cdp.send('Input.dispatchTouchEvent', {
                type,
                touchPoints: anchors.map((v) => ({ ...v, radiusX: 5, radiusY: 5, force: 1 })),
              });
              type = 'touchMove';
            }
          }
          return cdp.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: points.map((v) => ({ ...v, radiusX: 5, radiusY: 5, force: 1 })),
          });
        };
      let frames = [],
        recording = false;
      if (map === 'skywood' && mage === 'wanderer') {
        mkdirSync(path.join(qa, 'frames'), { recursive: true });
        cdp.on('Page.screencastFrame', async (f) => {
          if (recording) {
            const file = `frame-${String(frames.length).padStart(4, '0')}.jpg`;
            writeFileSync(path.join(qa, 'frames', file), Buffer.from(f.data, 'base64'));
            frames.push({ file, timestamp: f.metadata.timestamp });
          }
          await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
        });
        recording = true;
        await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 75, everyNthFrame: 2 });
      }
      const start = (await self(p)).x;
      let move = await point('.move-stick', -30, 0, 1),
        aim = await point('.aim-stick', 0, -30, 2);
      await touch('touchStart', [move, aim]);
      await p.waitForFunction(
        (start) => {
          const e = document.querySelector('.online-host'),
            s = JSON.parse(e.dataset.state);
          return s.players.find((v) => v.id === e.dataset.playerId).x < start - 50;
        },
        start,
        { timeout: 5000 },
      );
      await touch('touchEnd', []);
      assert.ok((await self(p)).x < start - 50);
      await p.waitForFunction(
        () => Number(document.querySelector('.online-host').dataset.shots) >= 1,
      );
      const jump = await point('.touch-jump', 0, 0, 3);
      await touch('touchStart', [jump]);
      await touch('touchEnd', []);
      await p.waitForTimeout(100);
      await touch('touchStart', [jump]);
      await touch('touchEnd', []);
      await p.waitForFunction(
        () => document.querySelector('.online-host').dataset.jumpsRemaining === '0',
      );
      await p.waitForFunction(
        () => document.querySelector('.online-host').dataset.grounded === 'true',
      );
      await p.waitForTimeout(Math.max(1600, intervals[mage]));
      const near = peers[1].credentials.id;
      const hp = (await state(p)).players.find((v) => v.id === near).health;
      assert.ok(hp >= damage[mage]);
      const shots = (await self(p)).shots;
      aim = await point('.aim-stick', 30, 0, 2);
      await touch('touchStart', [aim]);
      await p.waitForFunction(
        (n) => Number(document.querySelector('.online-host').dataset.shots) > n,
        shots,
      );
      await touch('touchEnd', []);
      await until(() => peers[1].state.players.find((v) => v.id === near).health < hp);
      assert.equal(peers[1].state.players.find((v) => v.id === near).health, hp - damage[mage]);
      if (recording) {
        recording = false;
        await cdp.send('Page.stopScreencast');
        writeFileSync(path.join(qa, 'frames.json'), JSON.stringify(frames, null, 2));
      }
      await p.waitForTimeout(700);
      const own = await self(p),
        target = (await state(p)).players.find((v) => v.id === near),
        dest =
          mage === 'wanderer'
            ? { x: own.x + own.width / 2 + 140, y: own.y + own.height }
            : {
                x: target.x + target.width / 2,
                y: target.y + target.height - (mage === 'lightning' ? 30 : 0),
              },
        r = ranges[mage];
      const origin = await point('.touch-ability', 0, 0, 4),
        cam = await p.locator('.online-host').evaluate((e) => ({ ...e.dataset })),
        bounds = phaseBounds(own, {
          x: Number(cam.viewX),
          y: Number(cam.viewY),
          width: p.viewportSize().width / Number(cam.zoom),
          height: p.viewportSize().height / Number(cam.zoom),
        }),
        feet = { x: own.x + own.width / 2, y: own.y + own.height },
        rx =
          mage === 'wanderer'
            ? dest.x < feet.x
              ? feet.x - bounds.x
              : bounds.x + bounds.width - feet.x
            : r,
        ry =
          mage === 'wanderer'
            ? dest.y < feet.y
              ? feet.y - bounds.y
              : bounds.y + bounds.height - feet.y
            : r,
        end = {
          ...origin,
          x: origin.x + ((dest.x - feet.x) / rx) * 90,
          y: origin.y + ((dest.y - feet.y) / ry) * 90,
        };
      await touch('touchStart', [origin]);
      await touch('touchMove', [end]);
      await p.waitForTimeout(100);
      await touch('touchEnd', [end]);
      await p.waitForFunction(
        () => document.querySelector('.online-host').dataset.abilityCasts === '1',
      );
      assert.ok((await self(p)).cooldownMs > 0);
      assert.equal(await p.locator('.spell-hud,.ability-hud,.online-spells').count(), 0);
      const boxes = await p
        .locator(
          '.touch-stick,.touch-jump,.touch-ability,.online-hud .player-hud,.online-hud .timer,.online-spells,.online-match-top button',
        )
        .evaluateAll((nodes) =>
          nodes
            .filter((e) => getComputedStyle(e).display !== 'none')
            .map((e) => {
              const r = e.getBoundingClientRect();
              return { x: r.x, y: r.y, w: r.width, h: r.height, name: e.className };
            }),
        );
      for (const b of boxes)
        assert.ok(
          b.x >= 0 &&
            b.y >= 0 &&
            b.x + b.w <= p.viewportSize().width + 0.5 &&
            b.y + b.h <= p.viewportSize().height + 0.5,
          JSON.stringify(b),
        );
      const card = boxes.find((b) => b.name === 'player-hud'),
        timer = boxes.find((b) => b.name === 'timer');
      assert.ok(
        card.x + card.w <= timer.x ||
          timer.x + timer.w <= card.x ||
          card.y + card.h <= timer.y ||
          timer.y + timer.h <= card.y,
        'HP and timer must not overlap ' + JSON.stringify({ card, timer }),
      );
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      const file = `${map}-${mage}-${landscape ? 'landscape' : 'portrait'}.png`;
      await p.screenshot({ path: path.join(qa, file) });
      evidence.push({ map, mage, file, health: target.health, casts: (await self(p)).casts });
      pass(
        `${map}/${mage}: native two-stick movement/fire, double jump, exact opponent damage, signature, synchronized arena and clear ${landscape ? 'landscape' : 'portrait'} HUD`,
      );
      for (const c of peers) c.leave();
      peers = [];
      await p.getByRole('button', { name: 'Leave', exact: true }).click();
      await context.close();
    }
  assert.deepEqual(errors, []);
  writeFileSync(
    path.join(qa, 'results.json'),
    JSON.stringify(
      {
        passes,
        errors,
        evidence,
        scope:
          'Native Chrome CDP multi-touch against actual local Durable Object rooms; each Mage in each arena, with independent WebSocket opponents; no game-state writes',
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.log('ERRORS', errors);
  if (current) {
    console.log('STATE', await self(current).catch(() => null));
    await current.screenshot({ path: path.join(qa, 'failure.png') }).catch(() => {});
  }
  throw e;
} finally {
  for (const c of peers) c.leave();
  await browser.close();
}
