import { CHARACTERS } from '../src/game/characters.ts';
import { chromium } from '@playwright/test';
import { post, connect, until } from './online-clients.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4183',
  out = process.env.STRIKE_QA_ROOT || '../../work/phase13/current';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  records = [];
try {
  for (const delay of process.env.STRIKE_TIMING_DELAY
    ? [Number(process.env.STRIKE_TIMING_DELAY)]
    : [0, 90])
    for (const mage of process.env.STRIKE_TIMING_MAGE
      ? [process.env.STRIKE_TIMING_MAGE]
      : ['wanderer', 'fire', 'lightning', 'wizard']) {
      const ctx = await browser.newContext({
          viewport: { width: 844, height: 390 },
          hasTouch: true,
          isMobile: true,
        }),
        p = await ctx.newPage();
      let peer;
      try {
        if (delay)
          await ctx.routeWebSocket(/\/socket$/, (ws) => {
            const server = ws.connectToServer();
            let n = 0;
            const pipe = (send) => {
              const queue = [];
              let timer;
              const flush = () => {
                timer = undefined;
                while (queue.length && queue[0].at <= performance.now()) send(queue.shift().msg);
                if (queue.length)
                  timer = setTimeout(flush, Math.max(0, queue[0].at - performance.now()));
              };
              return (msg) => {
                const now = performance.now(),
                  at = Math.max(queue.at(-1)?.at ?? 0, now + delay + [0, 12, 4, 24][n++ % 4]);
                queue.push({ msg, at });
                if (!timer) timer = setTimeout(flush, Math.max(0, at - now));
              };
            };
            server.onMessage(pipe((m) => ws.send(m)));
            ws.onMessage(pipe((m) => server.send(m)));
          });
        await ctx.route(/OnlineScene(?:-[^/]+)?\.(?:ts|js)(?:\?.*)?$/, async (route) => {
          const r = await route.fetch();
          await route.fulfill({
            response: r,
            body: (await r.text()).replace(
              /super\(["']online-arena["']\)/,
              (s) => s + ';window.__pipelineScene=this',
            ),
          });
        });
        await p.goto(base + '/?mode=online');
        await p.getByLabel('Player name').fill('Timing probe');
        await p
          .getByRole('button', {
            name: 'Choose ' + mage.charAt(0).toUpperCase() + mage.slice(1),
            exact: true,
          })
          .click();
        await p.getByRole('button', { name: 'Create Private Room' }).click();
        const code = await p.locator('.room-code').innerText();
        const j = await post('/api/join', { code, mage: 'wanderer', name: 'Timing peer' });
        if (j.status !== 200) throw Error(JSON.stringify(j));
        peer = await connect(j.data);
        peer.send({ type: 'ready', ready: true });
        await p.getByRole('button', { name: 'Ready', exact: true }).click();
        await p.getByRole('button', { name: 'Start Match' }).click();
        await p.waitForFunction(
          () =>
            window.__pipelineScene?.state?.phase === 'match' &&
            !window.__pipelineScene.state.countdownMs,
        );
        await p.waitForTimeout(500);
        await p.evaluate(
          (sheet) => (window.__expectedCastSheet = sheet),
          CHARACTERS[mage].animations.cast.file,
        );
        await p.evaluate(() => {
          const s = window.__pipelineScene;
          window.__pipeline = [];
          let record = null;
          window.addEventListener(
            'keydown',
            (e) => {
              if (e.code === 'KeyF' && !e.repeat) {
                record = {
                  event: performance.now(),
                  sent: null,
                  confirmed: null,
                  visible: null,
                  feedback: null,
                  predictedVisual: null,
                  feedbackCount: 0,
                  replayedCast: false,
                  before: s.self().shots,
                };
                window.__pipeline.push(record);
              }
            },
            true,
          );
          const send = s.connection.input;
          s.connection.input = function (input) {
            if (record && input.fire && record.sent === null) record.sent = performance.now();
            return send.call(this, input);
          };
          s.connection.subscribe(() => {
            if (record && s.self().shots > record.before && record.confirmed === null)
              record.confirmed = performance.now();
          });
          const emit = s.feedback.emit;
          s.feedback.emit = function (...args) {
            if (record && args[0] === 'cast') {
              record.feedbackCount++;
              if (record.feedback === null) record.feedback = performance.now();
            }
            return emit.apply(this, args);
          };
          const renderPlayers = s.renderPlayers;
          s.renderPlayers = function (...args) {
            const r = renderPlayers.apply(this, args),
              self = s.self(),
              sprite = s.players.get(self.id)?.sprite;
            const age = s.castFeedback?.visualAge(performance.now(), self.shots, self.casts);
            if (
              record &&
              age !== null &&
              age >= 500 &&
              self.shots === record.before + 1 &&
              sprite?.texture.key.endsWith(':' + window.__expectedCastSheet)
            )
              record.replayedCast = true;
            if (
              record &&
              s.castFeedback?.pending &&
              self.shots === record.before &&
              sprite?.visible &&
              sprite.texture.key.endsWith(':' + window.__expectedCastSheet) &&
              record.predictedVisual === null
            )
              record.predictedVisual = performance.now();
            return r;
          };
          const render = s.renderCombat;
          s.renderCombat = function (...args) {
            const r = render.apply(this, args);
            if (
              record &&
              record.confirmed !== null &&
              record.visible === null &&
              [...s.effects.keys()].some((k) => k.startsWith(s.self().id + ':bolt:'))
            )
              record.visible = performance.now();
            return r;
          };
        });
        await p.locator('canvas').focus();
        await p.mouse.move(400, 80);
        for (let n = 0; n < 2; n++) {
          await p.waitForFunction(() => {
            const s = window.__pipelineScene,
              p = s.self();
            return (
              !s.connection.delayed &&
              s.connection.status === 'Connected' &&
              !s.suspended &&
              p.health > 0 &&
              p.attackMs === 0 &&
              p.clip === 'idle'
            );
          });
          await p.locator('canvas').focus();
          await p.keyboard.press('f');
          await p.waitForTimeout(1300);
        }
        const samples = await p.evaluate(() =>
          window.__pipeline.map((r) => ({
            ...r,
            eventToSend: r.sent - r.event,
            eventToConfirmed: r.confirmed === null ? null : r.confirmed - r.event,
            eventToVisible: r.visible === null ? null : r.visible - r.event,
            eventToFeedback: r.feedback === null ? null : r.feedback - r.event,
            eventToPredictedVisual: r.predictedVisual === null ? null : r.predictedVisual - r.event,
          })),
        );
        writeFileSync(
          out + '/' + mage + '-' + delay + '-timing.json',
          JSON.stringify(
            {
              samples,
              state: await p.evaluate(() => ({
                self: window.__pipelineScene.self(),
                error: window.__pipelineScene.connection.error,
                pending: window.__pipelineScene.castFeedback.pending,
              })),
            },
            null,
            2,
          ),
        );
        if (process.env.STRIKE_EXPECT_PREDICTION === '1')
          for (const r of samples) {
            if (
              r.replayedCast ||
              r.feedbackCount !== 1 ||
              r.predictedVisual === null ||
              r.confirmed === null ||
              r.predictedVisual >= r.confirmed
            )
              throw Error(
                'Predicted cast must precede authority once, with no duplicate feedback: ' +
                  JSON.stringify(r),
              );
          }
        records.push({ mage, oneWayDelayMs: delay, samples });
        console.log(mage, delay, JSON.stringify(samples));
      } finally {
        peer?.leave();
        await ctx.close();
      }
    }
  writeFileSync(
    out + '/network-timing.json',
    JSON.stringify(
      {
        records,
        scope:
          'Local server with one actual Chrome client and one real WebSocket peer; optional ordered 90 ms per-direction application delay plus 0/12/4/24 ms jitter. Not real-internet latency.',
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
