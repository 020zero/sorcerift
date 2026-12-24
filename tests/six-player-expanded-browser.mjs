import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { post, connect, until, sleep } from './online-clients.mjs';
import { spawnsFor } from '../src/game/config.ts';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4180',
  out = process.env.STRIKE_QA_ROOT || '../../work/phase10/six-player',
  delay = Number(process.env.STRIKE_LATENCY_MS || 0),
  low = process.env.STRIKE_LOW_EFFECTS === '1';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  records = [],
  errors = [];
const read = (p) => p.locator('.online-host').evaluate((e) => JSON.parse(e.dataset.state));
const percent = (a, p) => a.sort((a, b) => a - b)[Math.floor((a.length - 1) * p)];
try {
  for (const map of process.env.STRIKE_MAP
    ? [process.env.STRIKE_MAP]
    : ['skywood', 'marsh', 'citadel']) {
    const bots = [],
      ctx = await browser.newContext({
        viewport: { width: 844, height: 390 },
        hasTouch: true,
        isMobile: true,
      }),
      p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    const wire = [];
    p.on('websocket', (socket) => {
      socket.on('framesent', (e) => {
        const m = JSON.parse(String(e.payload));
        if (m.type === 'input') wire.push({ type: 'sent', at: Date.now(), input: m.input });
      });
      socket.on('framereceived', (e) => {
        const m = JSON.parse(String(e.payload));
        if (m.type === 'error') {
          wire.push({ type: 'error', at: Date.now(), message: m });
          console.log('WIRE ERROR', JSON.stringify(wire.slice(-8)));
        }
      });
    });
    await ctx.addInitScript(
      ({ low }) => {
        localStorage.setItem('strike.coach', 'done');
        if (low)
          localStorage.setItem(
            'sorcerift.controls',
            JSON.stringify({ version: 1, lowEffects: true }),
          );
      },
      { low },
    );
    if (delay)
      await ctx.routeWebSocket(/\/socket$/, (ws) => {
        const server = ws.connectToServer();
        let n = 0;
        const lag = () => delay + [0, 12, 4, 24][n++ % 4];
        const pipe = (send) => {
          const queue = [];
          let timer;
          const flush = () => {
            timer = undefined;
            while (queue.length && queue[0].at <= Date.now()) send(queue.shift().message);
            if (queue.length) timer = setTimeout(flush, Math.max(0, queue[0].at - Date.now()));
          };
          return (message) => {
            queue.push({ message, at: Math.max(queue.at(-1)?.at ?? 0, Date.now() + lag()) });
            if (!timer) timer = setTimeout(flush, Math.max(0, queue[0].at - Date.now()));
          };
        };
        server.onMessage(pipe((m) => ws.send(m)));
        ws.onMessage(pipe((m) => server.send(m)));
      });
    await ctx.route(/OnlineScene.*\.(?:ts|js)(?:\?.*)?$/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: (await response.text()).replace(
          /super\(["']online-arena["']\)/,
          (m) => m + ';window.__netScene=this',
        ),
      });
    });
    try {
      await p.goto(base + '/?mode=online');
      await p.getByLabel('Player name').fill('Six Player Probe');
      await p.getByRole('button', { name: 'Create Private Room' }).click();
      const code = await p.locator('.room-code').innerText();
      await p.getByLabel('Online arena', { exact: true }).selectOption(map);
      for (const mage of ['fire', 'wanderer', 'lightning', 'wizard', 'fire']) {
        const j = await post('/api/join', { name: 'Peer ' + (bots.length + 2), mage, code });
        assert.equal(j.status, 200);
        bots.push(await connect(j.data));
      }
      await p.waitForFunction(
        () => document.querySelectorAll('.online-player-list li').length === 6,
      );
      await p.screenshot({ path: out + '/' + map + '-lobby-phone.png' });
      for (const b of bots) b.send({ type: 'ready', ready: true });
      await p.getByRole('button', { name: 'Ready', exact: true }).click();
      await p.getByRole('button', { name: 'Start Match' }).click();
      await p.waitForFunction(
        () => window.__netScene?.players.size === 6 && !window.__netScene.state.countdownMs,
        null,
        { timeout: 60000 },
      );
      const start = await read(p),
        self = start.players.find((v) => v.host);
      assert.equal(start.map, map);
      assert.deepEqual(
        start.players.map((v) => v.slot),
        [1, 2, 3, 4, 5, 6],
      );
      assert.equal(start.pickups.length, 3);
      for (const [i, b] of bots.entries()) {
        b.jump++;
        b.hold({ move: i % 2 ? 0.6 : -0.6, fire: true, angle: -Math.PI / 2 });
      }
      await p.keyboard.press('Space');
      await p.keyboard.down('d');
      await p.keyboard.down('f');
      await sleep(300);
      await p.keyboard.up('d');
      await p.keyboard.up('f');
      await until(
        () => bots.every((b) => b.state.players.find((v) => v.id === b.credentials.id).shots > 0),
        12000,
      );
      for (const b of bots) b.hold({ move: 0, fire: false });
      await p.waitForFunction(
        () => window.__netScene.state.players.every((v) => v.grounded),
        null,
        { timeout: 10000 },
      );
      const moved = await read(p);
      assert.ok(moved.players.every((v) => v.shots > 0));
      assert.ok(
        moved.players.every((v) => Math.abs(v.x - start.players.find((a) => a.id === v.id).x) > 1),
      );
      console.log('PASS ' + map + ': six unique slots/spawns, all six move, jump and cast');
      // Real committed Phase Shift inputs form a close-range duel. No state mutation or test endpoints.
      const floor = spawnsFor(map)[0].y,
        victim = bots[1],
        id = victim.credentials.id;
      victim.frame({ move: 0, fire: false, ability: { x: 740, y: floor } });
      await until(
        () => Math.abs(victim.state.players.find((v) => v.id === id).x + 14 - 740) < 2,
        10000,
      );
      await p.locator('canvas').click({ position: { x: 400, y: 180 } });
      await p.mouse.up();
      await p.keyboard.down('q');
      await p.waitForTimeout(100);
      await p.evaluate(
        ({ x, y }) => {
          const c = window.__netScene.cameras.main;
          window.__aimPoint = { x: (x - c.worldView.x) * c.zoom, y: (y - c.worldView.y) * c.zoom };
        },
        { x: 600, y: floor },
      );
      const xy = await p.evaluate(() => window.__aimPoint);
      await p.mouse.move(xy.x, xy.y);
      await p.waitForTimeout(200);
      await p.keyboard.up('q');
      await p.waitForFunction(() => Math.abs(window.__netScene.self().x + 14 - 600) < 3, null, {
        timeout: 10000,
      });
      await p.waitForFunction(() => window.__netScene.self().clip === 'idle');
      const aim = async (point) => {
        const xy = await p.evaluate((point) => {
          const c = window.__netScene.cameras.main;
          return { x: (point.x - c.worldView.x) * c.zoom, y: (point.y - c.worldView.y) * c.zoom };
        }, point);
        await p.mouse.move(xy.x, xy.y);
        await sleep(70);
      };
      // Wait out any unrelated hurt/shield, then one precise basic hit must be 26 and visible to all peers.
      await until(
        () =>
          victim.state.players.find((v) => v.id === id).health === 100 &&
          !victim.state.players.find((v) => v.id === id).protectedMs,
        12000,
      );
      await aim({ x: 740, y: floor - 30 });
      await p.keyboard.press('f');
      await until(
        () => bots.every((b) => b.state.players.find((v) => v.id === id).health === 74),
        10000,
      );
      await p.waitForFunction(
        (id) => window.__netScene.state.players.find((v) => v.id === id).health === 74,
        id,
      );
      await p.screenshot({ path: out + '/' + map + '-combat-phone.png' });
      await p.mouse.down();
      await until(
        () => bots.every((b) => b.state.players.find((v) => v.id === id).deaths === 1),
        12000,
      );
      await p.mouse.up();
      await p.waitForFunction(
        (id) => window.__netScene.state.players.find((v) => v.id === id).deaths === 1,
        id,
      );
      assert.ok(bots.every((b) => b.state.players.find((v) => v.id === self.id).kills === 1));
      await until(
        () =>
          bots.every((b) => {
            const v = b.state.players.find((v) => v.id === id);
            return v.health === 100 && v.protectedMs > 0;
          }),
        6000,
      );
      console.log(
        'PASS ' +
          map +
          ': exact 26 HP direct hit, identical elimination/kill results, authoritative respawn + shield',
      );
      // Native simultaneous touch move/aim/jump, with all five peers firing. Samples observe real scene work.
      await p.evaluate(() => {
        const s = window.__netScene;
        window.__samples = [];
        window.__labelUpdates = 0;
        for (const r of s.players.values()) {
          const f = r.label.updateText;
          r.label.updateText = function (...a) {
            window.__labelUpdates++;
            return f.apply(this, a);
          };
        }
        const f = s.sys.sceneUpdate;
        s.sys.sceneUpdate = function (...args) {
          const start = performance.now();
          f.apply(this, args);
          window.__samples.push({
            at: performance.now(),
            cost: performance.now() - start,
            delta: args[1],
            x: this.prediction.position?.x,
            offset: this.prediction.offset.x,
            labels: window.__labelUpdates,
            projectiles: this.effects.size,
          });
        };
      });
      const cdp = await ctx.newCDPSession(p),
        zones = await p.locator('.touch-zone').evaluateAll((es) =>
          es.map((e) => {
            const r = e.getBoundingClientRect();
            return { x: r.x + r.width * 0.5, y: r.y + r.height * 0.65 };
          }),
        );
      assert.equal(zones.length, 2);
      const [move, aimZone] = zones;
      const touch = (points) =>
        cdp.send('Input.dispatchTouchEvent', {
          type: points.length ? 'touchMove' : 'touchEnd',
          touchPoints: points,
        });
      const points = [
        { id: 1, x: move.x, y: move.y },
        { id: 2, x: aimZone.x, y: aimZone.y },
      ];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points });
      points[0].x += 40;
      points[1].y -= 40;
      await touch(points);
      for (const b of bots) b.hold({ move: 0, fire: true, angle: -Math.PI / 2 });
      const touchBefore = (await read(p)).players.find((v) => v.id === self.id),
        shotBefore = touchBefore.shots;
      await p.waitForTimeout(350);
      const jump = await p.getByRole('button', { name: /Jump/ }).boundingBox();
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [
          ...points,
          { id: 3, x: jump.x + jump.width / 2, y: jump.y + jump.height / 2 },
        ],
      });
      await touch(points);
      await p.waitForTimeout(6000);
      await touch([]);
      for (const b of bots) b.hold({ move: 0, fire: false });
      const after = await read(p);
      assert.ok(after.players.find((v) => v.id === self.id).shots > shotBefore);
      assert.ok(
        after.players.find((v) => v.id === self.id).jumpCounter > touchBefore.jumpCounter,
        'Native touch Jump must advance the authoritative jump event counter',
      );
      assert.ok(after.players.find((v) => v.id === self.id).x > self.x + 100);
      const samples = await p.evaluate(() => window.__samples),
        times = samples.slice(1).map((v, i) => v.at - samples[i].at);
      assert.ok(samples.length > 100);
      const perf = {
        frames: samples.length,
        frameP50: percent([...times], 0.5),
        frameP95: percent([...times], 0.95),
        sceneUpdateP95: percent(
          samples.map((v) => v.cost),
          0.95,
        ),
        labelUpdates: samples.at(-1).labels,
        maxEffects: Math.max(...samples.map((v) => v.projectiles)),
        maxCorrection: Math.max(...samples.map((v) => Math.abs(v.offset))),
        perDirectionLatencyMs: delay,
        lowEffects: low,
      };
      assert.ok(
        perf.sceneUpdateP95 < 30,
        'Scene updates must stay bounded under six-player rendering',
      );
      await p.screenshot({ path: out + '/' + map + '-touch-phone.png' });
      await cdp.detach();
      const lost = bots[4],
        old = lost.credentials,
        slot = lost.state.players.find((v) => v.id === old.id).slot;
      lost.close();
      await until(() => bots[0].state.players.find((v) => v.id === old.id).connected === false);
      const back = await connect(old);
      bots.push(back);
      assert.equal(back.state.players.length, 6);
      assert.equal(back.state.players.find((v) => v.id === old.id).slot, slot);
      await p.getByRole('button', { name: /Score/ }).click();
      assert.equal(await p.locator('.online-score tbody tr').count(), 6);
      const closeBox = await p.getByRole('button', { name: 'Close Scoreboard' }).boundingBox();
      assert.ok(
        closeBox.y >= 0 && closeBox.y + closeBox.height <= 390,
        'Six rows and close action must fit phone landscape without scrolling',
      );
      await p.screenshot({ path: out + '/' + map + '-score-phone.png' });
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.getByRole('button', { name: 'Close Scoreboard' }).click();
      await p.waitForTimeout(200);
      await p.screenshot({ path: out + '/' + map + '-desktop.png' });
      const msg = bots[0].messages.filter((m) => m.type === 'state'),
        bytes = msg.map((m) => Buffer.byteLength(JSON.stringify(m)));
      records.push({
        map,
        players: 6,
        initialSpawns: start.players.map((v) => ({ slot: v.slot, x: v.x, y: v.y })),
        perf,
        snapshotMeanBytes: Math.round(bytes.reduce((a, b) => a + b, 0) / bytes.length),
        snapshotMaxBytes: Math.max(...bytes),
        checks: [
          'six moves/jumps/casts',
          '26 HP hit on all six clients',
          'same kill/death results',
          '100 HP respawn + shield',
          'native simultaneous touch move/aim/jump/fire',
          'six-row scoreboard',
          'sixth-player identity reconnect',
        ],
      });
      console.log(
        'PASS ' + map + ': native touch, six-row scoreboard and reconnect',
        JSON.stringify(perf),
      );
    } catch (e) {
      await p.screenshot({ path: out + '/' + map + '-failure.png' }).catch(() => {});
      writeFileSync(out + '/' + map + '-wire.json', JSON.stringify(wire, null, 2));
      console.log('STATE', JSON.stringify(await read(p).catch(() => null)));
      throw e;
    } finally {
      for (const b of bots) b.leave();
      await ctx.close();
    }
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        records,
        errors,
        scope:
          'One actual mobile Chrome renderer and five independent real WebSocket clients. Native CDP touch, real keyboard/mouse, original authoritative Phase Shift. No simulation mutation. Local network only.',
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
