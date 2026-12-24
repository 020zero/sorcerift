import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import assert from 'node:assert/strict';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:5173';
const out = process.env.STRIKE_QA_ROOT || '../../work/multiplayer-smoothness/before';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const ctx = await browser.newContext({
  viewport: { width: 844, height: 390 },
  hasTouch: true,
  isMobile: true,
});
const latency = Number(process.env.STRIKE_LATENCY_MS || 0);
if (latency)
  await ctx.routeWebSocket(/\/socket$/, (ws) => {
    const server = ws.connectToServer();
    let count = 0;
    const delay = () => latency + [0, 12, 4, 24][count++ % 4];
    server.onMessage((m) => setTimeout(() => ws.send(m), delay()));
    ws.onMessage((m) => setTimeout(() => server.send(m), delay()));
  });
let hook = 0;
await ctx.route(/OnlineScene.*\.(?:ts|js)(?:\?.*)?$/, async (route) => {
  const response = await route.fetch();
  let body = await response.text();
  if (process.env.STRIKE_BASELINE) {
    const phaser = body.split('\n')[0];
    body = ts.transpileModule(readFileSync(process.env.STRIKE_BASELINE, 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText;
    body = body
      .replace(/import Phaser from ['"]phaser['"];?/, () => phaser)
      .replace(/from ['"]\.\.\/game\/([^'"]+)['"]/g, (_, m) => `from '/src/game/${m}.ts'`)
      .replace(/from ['"]\.\/([^'"]+)['"]/g, (_, m) => `from '/src/online/${m}.ts'`);
  }
  body = body.replace(/super\(["']online-arena["']\)/, (m) => {
    hook++;
    return m + ';window.__netScene=this';
  });
  await route.fulfill({ response, body });
});
const pages = [
  await ctx.newPage(),
  await (await browser.newContext({ viewport: { width: 844, height: 390 } })).newPage(),
];
const errors = [];
console.log('opening', out);
ctx.setDefaultTimeout(15000);
for (const p of pages) {
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + '/?mode=online');
}
try {
  const [a, b] = pages;
  await a.getByLabel('Player name').fill('Motion Probe');
  await a.getByRole('button', { name: 'Create Private Room' }).click();
  const code = await a.locator('.room-code').innerText();
  console.log('room', code);
  await b.getByLabel('Room code').fill(code);
  await b.getByRole('button', { name: 'Join Room', exact: true }).click();
  await a.waitForFunction(() => document.querySelectorAll('.online-player-list li').length === 2);
  for (const p of pages) await p.getByRole('button', { name: 'Ready', exact: true }).click();
  await a.getByRole('button', { name: 'Start Match' }).click();
  await a.waitForFunction(() => window.__netScene?.players.size === 2, null, { timeout: 60000 });
  await a.waitForFunction(
    () => !JSON.parse(document.querySelector('.online-host').dataset.state).countdownMs,
  );
  await a.waitForTimeout(1200);
  await a.evaluate(async () => {
    const s = window.__netScene;
    let data = (window.__motionSamples = []);
    window.__labelUpdates = 0;
    for (const r of s.players.values()) {
      const update = r.label.updateText;
      r.label.updateText = function (...args) {
        window.__labelUpdates++;
        return update.apply(this, args);
      };
    }
    const original = s.sys.sceneUpdate;
    s.sys.sceneUpdate = function (...args) {
      const start = performance.now();
      original.apply(this, args);
      const id = this.connection.credentials.id;
      const own = this.players.get(id)?.sprite;
      const other = [...this.players.entries()].find(([k]) => k !== id)?.[1]?.sprite;
      const bolt = [...this.effects.entries()].find(([k]) => k.includes(':bolt:'));
      data.push({
        at: performance.now(),
        delta: args[1],
        cost: performance.now() - start,
        x: own?.x,
        y: own?.y,
        bodyX: this.body?.x,
        serverX: this.self()?.x,
        labelUpdates: window.__labelUpdates,
        correctionX: this.prediction?.offset.x,
        remoteX: other?.x,
        bolt: bolt?.[1].x,
        boltId: bolt?.[0],
        move: this.touchInput.move || (this.held.has('KeyD') ? 1 : this.held.has('KeyA') ? -1 : 0),
        now: this.state.now,
        camera: this.cameras.main.scrollX,
      });
    };
  });
  await a.locator('canvas').click({ position: { x: 400, y: 150 } });
  await b.locator('canvas').click({ position: { x: 400, y: 150 } });
  await a.keyboard.down('d');
  await b.keyboard.down('a');
  await a.mouse.move(700, 130);
  await a.mouse.down();
  await a.waitForTimeout(900);
  await a.keyboard.up('d');
  await b.keyboard.up('a');
  await a.mouse.up();
  await a.waitForTimeout(200);
  // Keep samples isolated to this diagnostic browser; no production hook is shipped.
  const capture = await a.evaluate(() => window.__motionSamples || null);
  await a.screenshot({ path: out + '/phone-landscape.png' });
  writeFileSync(out + '/samples.json', JSON.stringify(capture));
  const moving = capture.filter((f) => f.move === 1),
    diffs = moving.slice(1).map((f, i) => Math.abs(f.x - moving[i].x)),
    bursts = moving
      .slice(1)
      .filter(
        (f, i) => Math.abs(f.x - moving[i].x) > (390 * Math.min(100, f.delta)) / 1000 + 0.1,
      ).length,
    times = capture
      .slice(1)
      .map((f, i) => f.at - capture[i].at)
      .sort((a, b) => a - b),
    costs = capture.map((f) => f.cost).sort((a, b) => a - b),
    bolts = capture
      .slice(1)
      .flatMap((f, i) =>
        f.boltId && f.boltId === capture[i].boltId ? [Math.abs(f.bolt - capture[i].bolt)] : [],
      );
  const stats = {
    labelUpdates: capture.at(-1)?.labelUpdates ?? 0,
    hook,
    frames: capture.length,
    stationaryRatio: diffs.filter((d) => d < 0.01).length / diffs.length,
    largeSteps: diffs.filter((d) => d > 7).length,
    correctionBursts: bursts,
    projectileStallRatio: bolts.filter((d) => d < 0.01).length / Math.max(1, bolts.length),
    frameP95: times[Math.floor(times.length * 0.95)],
    updateP95: costs[Math.floor(costs.length * 0.95)],
    latencyPerDirection: latency,
    errors,
  };
  writeFileSync(out + '/results.json', JSON.stringify(stats, null, 2));
  console.log(stats);
  assert.ok(capture.length >= 30);
  assert.ok(moving.length >= 20);
  assert.deepEqual(errors, []);
  if (!process.env.STRIKE_BASELINE) {
    assert.ok(stats.stationaryRatio < 0.1, 'Movement must update between network frames');
    assert.ok(
      stats.labelUpdates <= 8,
      'Unchanged player labels must not rerasterize each rendered frame',
    );
    assert.equal(
      stats.correctionBursts,
      0,
      'Displayed movement must stay within movement plus bounded correction speed at the actual frame duration',
    );
  }
} finally {
  for (const p of pages) {
    await p
      .getByRole('button', { name: 'Leave', exact: true })
      .click({ timeout: 2000 })
      .catch(() => {});
  }
  await browser.close();
}
