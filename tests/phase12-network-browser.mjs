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
    const impairment = { omitted: 0, burst: 0, holdUntil: 0 };
    await p.exposeFunction('__holdConnection', () => {
      impairment.holdUntil = Date.now() + 2200;
    });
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
    if (delay || process.env.STRIKE_STALE === '1')
      await ctx.routeWebSocket(/\/socket$/, (ws) => {
        const server = ws.connectToServer();
        let n = 0;
        const lag = () => {
          n++;
          if (n === 350 && Number(process.env.STRIKE_BURST_MS || 0)) impairment.burst++;
          return (
            delay +
            [0, 12, 4, 24][n % 4] +
            (n === 350 ? Number(process.env.STRIKE_BURST_MS || 0) : 0) +
            Math.max(0, impairment.holdUntil - Date.now())
          );
        };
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
        const upstream = pipe((m) => server.send(m));
        ws.onMessage((m) => {
          const v = JSON.parse(String(m));
          if (
            process.env.STRIKE_OMIT_INPUT === '1' &&
            v.type === 'input' &&
            !v.input.ability &&
            v.input.seq % 7 === 0
          ) {
            impairment.omitted++;
            return;
          }
          upstream(m);
        });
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
      await ctx.addInitScript(() => {
        const Native = WebSocket;
        window.__networkMeasure = {
          sent: 0,
          received: 0,
          bytesIn: 0,
          bytesOut: 0,
          rtt: [],
          gaps: [],
          last: 0,
          packed: 0,
          inputDispatchMs: [],
          pendingInput: null,
        };
        for (const type of ['keydown', 'keyup'])
          window.addEventListener(
            type,
            (e) => {
              if (!e.repeat && ['KeyD', 'KeyA', 'Space', 'KeyF'].includes(e.code))
                window.__networkMeasure.pendingInput = performance.now();
            },
            true,
          );
        window.WebSocket = class extends Native {
          constructor(...args) {
            super(...args);
            const d = window.__networkMeasure;
            this.addEventListener('message', (e) => {
              d.received++;
              d.bytesIn += typeof e.data === 'string' ? new TextEncoder().encode(e.data).length : 0;
              const m = JSON.parse(e.data);
              if (m.type === 'packed') d.packed++;
              if (m.type === 'pong') d.rtt.push(Date.now() - m.sent);
              if (m.type === 'state' || m.type === 'packed') {
                const now = performance.now();
                if (d.last) d.gaps.push(now - d.last);
                d.last = now;
              }
            });
            const timer = setInterval(() => {
              if (this.readyState === 1)
                this.send(JSON.stringify({ type: 'ping', sent: Date.now() }));
            }, 1000);
            this.addEventListener('close', () => clearInterval(timer));
          }
          send(value) {
            const d = window.__networkMeasure;
            d.sent++;
            if (
              typeof value === 'string' &&
              JSON.parse(value).type === 'input' &&
              d.pendingInput !== null
            ) {
              d.inputDispatchMs.push(performance.now() - d.pendingInput);
              d.pendingInput = null;
            }
            d.bytesOut += typeof value === 'string' ? new TextEncoder().encode(value).length : 0;
            return super.send(value);
          }
        };
      });
      await p.goto(
        base + '/?mode=online' + (process.env.STRIKE_DIAGNOSTICS === '1' ? '&perf=1' : ''),
      );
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
      await p.locator('canvas').focus();
      await p.waitForFunction(
        () =>
          document.activeElement?.tagName === 'CANVAS' &&
          !window.__netScene.connection.delayed &&
          !window.__netScene.suspended,
      );
      await p.keyboard.press('Space');
      await p.keyboard.down('a');
      await p.keyboard.down('f');
      try {
        await p.waitForFunction(
          (x) => {
            const s = window.__netScene.self();
            return s.shots > 0 && s.x < x - 1 && s.jumpCounter > 0;
          },
          self.x,
          { timeout: 8000 },
        );
      } finally {
        await p.keyboard.up('a');
        await p.keyboard.up('f');
      }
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
      await p.locator('canvas').focus();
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
        frameP99: percent([...times], 0.99),
        sceneUpdateP95: percent(
          samples.map((v) => v.cost),
          0.95,
        ),
        labelUpdates: samples.at(-1).labels,
        maxEffects: Math.max(...samples.map((v) => v.projectiles)),
        maxCorrection: Math.max(...samples.map((v) => Math.abs(v.offset))),
        perDirectionLatencyMs: delay,
        burstMs: Number(process.env.STRIKE_BURST_MS || 0),
        omittedInputMessages: process.env.STRIKE_OMIT_INPUT === '1',
        browserReconnect: process.env.STRIKE_RECONNECT === '1',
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
      let staleRecovery = false;
      if (process.env.STRIKE_STALE === '1') {
        await p.evaluate(() => window.__holdConnection());
        await p.waitForFunction(() => window.__netScene.connection.delayed, null, {
          timeout: 4000,
        });
        await p
          .getByText('Connection delayed · waiting for authoritative state', { exact: true })
          .waitFor();
        const frozen = await p.evaluate(() => window.__netScene.prediction.position);
        await p.waitForTimeout(250);
        const later = await p.evaluate(() => window.__netScene.prediction.position);
        assert.ok(
          Math.abs(frozen.x - later.x) < 0.01 && Math.abs(frozen.y - later.y) < 0.01,
          'Prediction must stop during a silent connection stall',
        );
        assert.equal(await p.locator('.touch-controls').count(), 0);
        await p.waitForFunction(
          () =>
            !window.__netScene.connection.delayed &&
            window.__netScene.connection.status === 'Connected',
          null,
          { timeout: 5000 },
        );
        await p.locator('.touch-controls').waitFor();
        assert.equal((await read(p)).players.length, 6);
        staleRecovery = true;
      }
      let graphicsReset = false;
      if (process.env.STRIKE_GRAPHICS_RESET === '1') {
        graphicsReset = await p.evaluate(() => {
          window.__resetExtension =
            window.__netScene.game.renderer.gl?.getExtension('WEBGL_lose_context');
          if (window.__resetExtension) window.__resetExtension.loseContext();
          return !!window.__resetExtension;
        });
        if (graphicsReset) {
          await p
            .getByText('Restoring graphics · gameplay inputs stopped', { exact: true })
            .waitFor();
          assert.equal(await p.locator('.touch-controls').count(), 0);
          await p.waitForTimeout(500);
          await p.evaluate(() => window.__resetExtension.restoreContext());
          await p.waitForFunction(() => !window.__netScene.game.renderer.contextLost);
          await p.locator('.touch-controls').waitFor();
          assert.equal(await p.locator('.online-connection-banner').count(), 0);
        }
      }
      if (process.env.STRIKE_RECONNECT === '1') {
        await p.evaluate(() =>
          window.__netScene.connection.socket.close(4011, 'QA transport interruption'),
        );
        await p.waitForFunction(
          () =>
            window.__netScene.connection.status === 'Connected' &&
            window.__netScene.connection.state.players.find(
              (v) => v.id === window.__netScene.connection.credentials.id,
            )?.connected,
          null,
          { timeout: 10000 },
        );
        assert.equal((await read(p)).players.length, 6);
      }
      await p.locator('canvas').focus();
      for (let probe = 0; probe < 20; probe++) {
        await p.keyboard.down('d');
        await p.waitForTimeout(37);
        await p.keyboard.up('d');
        await p.waitForTimeout(41);
      }
      const msg = bots[0].messages.filter((m) => m.type === 'state'),
        bytes = msg.map((m) => Buffer.byteLength(JSON.stringify(m)));
      const network = await p.evaluate(() => window.__networkMeasure),
        overlay = await p
          .locator('.performance-overlay')
          .getAttribute('data-performance')
          .catch(() => null);
      records.push({
        map,
        network,
        impairment,
        graphicsReset,
        staleRecovery,
        diagnostics: overlay ? JSON.parse(overlay) : null,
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
          'One actual mobile Chrome renderer and five independent real WebSocket clients. Native CDP touch, real keyboard/mouse, original authoritative Phase Shift. No simulation mutation. Local network only. When set, ordered Playwright WebSocket queues delay the browser peer in each direction by the base delay plus deterministic 0/12/4/24 ms jitter. Optional one-time burst at message 350 and omission of each seventh ordinary input are application-level impairments, not measured TCP packet loss. Other five peers remain local.',
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
