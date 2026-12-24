import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const base = process.env.STRIKE_URL ?? 'http://127.0.0.1:8818';
process.env.STRIKE_ONLINE_URL ??= base;
const { post, connect, until } = await import('./online-clients.mjs');
const out = process.env.STRIKE_QA_ROOT ?? '../../work/signature-visuals/online';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const mages = ['Wanderer', 'Fire', 'Lightning', 'Wizard'];
const records = [];
const button = (p, name) => p.getByRole('button', { name, exact: true });
const info = (p) =>
  p.evaluate(() => {
    const s = window.signatureOnline;
    const owner = s.connection.credentials.id;
    const data = s.state.combat.find((c) => c.owner === owner);
    return {
      owner,
      self: s.self(),
      preview: s.preview,
      now: s.state.now,
      data,
      label: s.children.getByName('signature-label').visible
        ? s.children.getByName('signature-label').text
        : '',
      active: s.children.getByName('signature-events').commandBuffer.length,
    };
  });

async function aim(p, point, mobile) {
  if (!mobile) {
    const screen = await p.evaluate(({ x, y }) => {
      const c = window.signatureOnline.cameras.main,
        v = c.worldView;
      return { x: (x - v.x) * c.zoom, y: (y - v.y) * c.zoom };
    }, point);
    await p.locator('canvas').focus();
    await p.mouse.move(screen.x, screen.y, { steps: 3 });
    await p.waitForTimeout(110);
    await p.keyboard.down('q');
    return {
      release: () => p.keyboard.up('q'),
      cancel: async () => {
        await p.keyboard.press('Escape');
        await p.keyboard.up('q');
      },
    };
  }
  const cdp = await p.context().newCDPSession(p),
    box = await p.locator('.touch-ability').boundingBox();
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 17 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  const delta = await p.evaluate(({ x, y }) => {
    const s = window.signatureOnline,
      b = s.body,
      range = s.previewModel.profile.abilityRange;
    return { x: ((x - b.x - b.width / 2) / range) * 90, y: ((y - b.y - b.height) / range) * 90 };
  }, point);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: start.x + delta.x, y: start.y + delta.y, id: start.id }],
  });
  const finish = async (type) => {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [] });
    await cdp.detach();
  };
  return { release: () => finish('touchEnd'), cancel: () => finish('touchCancel') };
}

try {
  for (const mage of mages) {
    const mobile = mage === 'Fire' || mage === 'Wizard',
      reduced = mage === 'Wizard';
    const context = await browser.newContext({
      viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
      hasTouch: mobile,
      isMobile: mobile,
      reducedMotion: reduced ? 'reduce' : 'no-preference',
    });
    const p = await context.newPage(),
      peers = [],
      errors = [];
    const id = mage.toLowerCase();
    try {
      p.on('pageerror', (e) => errors.push(e.message));
      await p.addInitScript(
        ({ reduced }) => {
          if (reduced)
            localStorage.setItem('sorcerift.controls', JSON.stringify({ lowEffects: true }));
        },
        { reduced },
      );
      await p.route(/\/assets\/OnlineScene-[^/]+\.js$/, async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          body: (await response.text()).replace(
            /super\(["']online-arena["']\)/,
            (m) => m + ';window.signatureOnline=this',
          ),
        });
      });
      await p.goto(base + '/?mode=online&audioDebug=1');
      await p.getByLabel('Player name').fill('Ability visual QA');
      await button(p, 'Choose ' + mage).click();
      await button(p, 'Create Private Room').click();
      const code = await p.locator('.room-code').innerText(),
        peerCount = mage === 'Fire' ? 5 : 1;
      for (let i = 0; i < peerCount; i++) {
        const join = await post('/api/join', { name: 'Peer ' + (i + 2), mage: 'wanderer', code });
        assert.equal(join.status, 200);
        peers.push(await connect(join.data));
      }
      for (const peer of peers) peer.send({ type: 'ready', ready: true });
      await button(p, 'Ready').click();
      await button(p, 'Start Match').click();
      await p.waitForFunction(
        (count) =>
          window.signatureOnline?.players.size === count &&
          !window.signatureOnline.state.countdownMs,
        peerCount + 1,
        { timeout: 45000 },
      );
      if (peerCount === 5)
        await p.evaluate(() => {
          const scene = window.signatureOnline,
            draw = scene.signatureVisuals,
            record = [];
          let cost = 0;
          const confirmed = draw.confirmed.bind(draw),
            clear = draw.clearEvents.bind(draw);
          draw.clearEvents = () => {
            const commands = scene.children.getByName('signature-events').commandBuffer.length;
            if (commands) record.push({ cost, commands });
            cost = 0;
            clear();
          };
          draw.confirmed = (...args) => {
            const start = performance.now();
            confirmed(...args);
            cost += performance.now() - start;
          };
          window.signatureVisualTimings = record;
        });
      const self = (await info(p)).self,
        floor = self.y + self.height;
      for (const [i, peer] of peers.entries())
        peer.frame({ ability: { x: [170, 490, 566, 642, 718][i], y: floor } });
      await until(
        () =>
          peers.every(
            (peer) => peer.state.players.find((v) => v.id === peer.credentials.id).casts === 1,
          ),
        10000,
      );
      if (peerCount === 5) {
        await p.waitForFunction(
          () =>
            window.signatureOnline.state.combat.filter(
              (c) => c.effects.filter((f) => f.kind === 'spark').length === 2,
            ).length === 5,
        );
        await p.screenshot({ path: out + '/six-player-confirmed-phase-bursts.png' });
      }
      const peer = peers[0],
        peerId = peer.credentials.id;
      await until(() => {
        const t = peer.state.players.find((v) => v.id === peerId);
        return (
          t.x !== null && Math.abs(t.x + t.width / 2 - 170) < 1 && t.grounded && !t.protectedMs
        );
      }, 10000);
      await p.waitForFunction(
        () =>
          window.signatureOnline.children.getByName('signature-events').commandBuffer.length === 0,
      );
      const dest =
        mage === 'Wanderer'
          ? { x: 505, y: floor }
          : { x: 170, y: floor - (mage === 'Lightning' ? 30 : 24) };
      const first = await aim(p, dest, mobile);
      await p.waitForFunction(() => window.signatureOnline.preview?.valid);
      await first.cancel();
      await p.waitForFunction(() => !window.signatureOnline.preview);
      const cancelled = await info(p);
      assert.equal(cancelled.self.casts, 0);
      assert.equal(cancelled.self.cooldownMs, 0);
      assert.equal(cancelled.active, 0);

      const cast = await aim(p, dest, mobile);
      await p.waitForFunction(
        () =>
          window.signatureOnline.preview?.valid &&
          window.signatureOnline.children.getByName('signature-label').visible,
      );
      await p.waitForTimeout(220);
      const shown = await info(p);
      if (mage === 'Lightning') assert.deepEqual(shown.preview.ids, [peerId]);
      await p.screenshot({ path: out + '/' + id + '-preview.png' });
      await cast.release();
      await p.waitForFunction(() => window.signatureOnline.self()?.casts === 1);
      await p.waitForFunction(
        () =>
          window.signatureOnline.children.getByName('signature-events').commandBuffer.length > 0,
      );
      const active = await info(p);
      assert.equal(active.preview, null);
      assert.equal(active.label, '');
      assert.equal(active.self.casts, 1);
      if (mage === 'Wanderer') {
        assert.equal(active.data.effects.filter((f) => f.kind === 'spark').length, 2);
        assert.ok(Math.abs(active.self.x + active.self.width / 2 - shown.preview.point.x) < 1);
      } else if (mage === 'Fire') {
        assert.equal(active.data.meteors.length, 1);
        const point = active.data.meteors[0].point;
        assert.ok(Math.hypot(point.x - shown.preview.point.x, point.y - shown.preview.point.y) < 4);
      } else if (mage === 'Lightning') {
        assert.equal(active.data.links.length, 1);
        assert.equal(active.self.signatureHits, 1);
      } else {
        assert.equal(active.data.fields.length, 1);
        const point = active.data.fields[0].point;
        assert.ok(Math.hypot(point.x - shown.preview.point.x, point.y - shown.preview.point.y) < 4);
      }
      await p.screenshot({ path: out + '/' + id + '-confirmed.png' });
      await p.waitForFunction(
        () =>
          window.signatureOnline.children.getByName('signature-events').commandBuffer.length === 0,
      );
      assert.equal((await info(p)).self.casts, 1);
      assert.deepEqual(errors, []);
      const samples = peerCount === 5 ? await p.evaluate(() => window.signatureVisualTimings) : [];
      const timings = samples.map((s) => s.cost).sort((x, y) => x - y);
      const measured = samples.length
        ? {
            frames: samples.length,
            p95: timings[Math.floor((timings.length - 1) * 0.95)],
            peakCommands: Math.max(...samples.map((s) => s.commands)),
          }
        : null;
      if (peerCount === 5) assert.ok(measured?.frames > 20 && measured.p95 < 8);
      records.push({
        mage,
        players: peerCount + 1,
        mobile,
        reduced,
        cast: active.self.casts,
        point: shown.preview.point,
        commands: active.active,
        confirmed: active.data,
        measured,
      });
      writeFileSync(out + '/results.json', JSON.stringify(records, null, 2));
      console.log(
        'PASS Online',
        mage,
        peerCount + 1,
        'players, canceled preview, authoritative effect and cleanup',
      );
    } catch (error) {
      await p.screenshot({ path: out + '/' + id + '-error.png' }).catch(() => {});
      writeFileSync(
        out + '/' + id + '-error.json',
        JSON.stringify(await info(p).catch(() => null), null, 2),
      );
      throw error;
    } finally {
      for (const peer of peers) peer.leave();
      await context.close();
    }
  }
} finally {
  await browser.close();
}
