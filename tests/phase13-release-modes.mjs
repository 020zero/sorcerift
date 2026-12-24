import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { post, connect } from './online-clients.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4183',
  out = process.env.STRIKE_QA_ROOT || '../../work/phase13/release-modes';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  records = [],
  errors = [];
try {
  for (const context of ['Survival', 'Online'])
    for (const mage of ['Wanderer', 'Fire', 'Lightning', 'Wizard']) {
      const ctx = await browser.newContext({
          viewport: { width: 844, height: 390 },
          hasTouch: true,
          isMobile: true,
        }),
        p = await ctx.newPage();
      let peer;
      try {
        p.on('pageerror', (e) => errors.push(e.message));
        await ctx.addInitScript(() =>
          localStorage.setItem('sorcerift.controls', JSON.stringify({ fireMode: 'release' })),
        );
        await p.goto(base + (context === 'Online' ? '/?mode=online' : ''));
        if (context === 'Online') {
          await p.getByLabel('Player name').fill('Release probe');
          await p.getByRole('button', { name: 'Choose ' + mage, exact: true }).click();
          await p.getByRole('button', { name: 'Create Private Room' }).click();
          const code = await p.locator('.room-code').innerText();
          peer = await connect(
            (await post('/api/join', { name: 'Peer', mage: 'wanderer', code })).data,
          );
          peer.send({ type: 'ready', ready: true });
          await p.getByRole('button', { name: 'Ready', exact: true }).click();
          await p.getByRole('button', { name: 'Start Match' }).click();
        } else {
          await p.getByRole('button', { name: 'Practice', exact: true }).click();
          await p.getByRole('button', { name: 'Survival', exact: true }).click();
          await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
          await p.getByRole('button', { name: 'START SURVIVAL', exact: true }).click();
        }
        await p.locator('.touch-controls').waitFor();
        const host = context === 'Online' ? '.online-host' : '.survival-host';
        const own = () =>
          p
            .locator(host)
            .evaluate((e) =>
              JSON.parse(e.dataset.state).players.find((t) => t.host || t.id === 'hero'),
            );
        await p.waitForFunction((host) => {
          const s = JSON.parse(document.querySelector(host).dataset.state),
            p = s.players.find((t) => t.host || t.id === 'hero');
          return !s.countdownMs && p.health > 0 && p.attackMs === 0;
        }, host);
        const cdp = await ctx.newCDPSession(p),
          b = await p.locator('.aim-stick').boundingBox(),
          anchor = { id: 11, x: b.x + b.width / 2, y: b.y + b.height / 2 },
          point = { ...anchor, x: anchor.x - 24, y: anchor.y - 16 },
          touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
        const before = (await own()).shots;
        await touch('touchStart', [anchor]);
        await touch('touchMove', [point]);
        await p.waitForTimeout(200);
        assert.equal((await own()).shots, before);
        await touch('touchEnd', []);
        await p.waitForFunction(
          ({ host, before }) =>
            JSON.parse(document.querySelector(host).dataset.state).players.find(
              (t) => t.host || t.id === 'hero',
            ).shots ===
            before + 1,
          { host, before },
        );
        await touch('touchStart', [anchor]);
        await touch('touchMove', [point]);
        await touch('touchEnd', []);
        await p.waitForTimeout(100);
        assert.equal((await own()).shots, before + 1, 'Cooldown prevents second release');
        await p.waitForFunction((host) => {
          const p = JSON.parse(document.querySelector(host).dataset.state).players.find(
            (t) => t.host || t.id === 'hero',
          );
          return p.attackMs === 0 && p.clip !== 'cast' && p.clip !== 'hurt';
        }, host);
        assert.equal((await own()).shots, before + 1, 'Release never becomes held autofire');
        await touch('touchStart', [anchor]);
        await touch('touchMove', [point]);
        await touch('touchCancel', []);
        await p.waitForTimeout(100);
        assert.equal((await own()).shots, before + 1, 'Cancel cannot fire');
        await p.screenshot({
          path: out + '/' + context.toLowerCase() + '-' + mage.toLowerCase() + '-phone.png',
        });
        records.push({ context, mage, shots: before + 1 });
        console.log(
          'PASS ' + context + '/' + mage + ': release-only pulse, cooldown, no repeat and cancel',
        );
      } catch (e) {
        await p.screenshot({ path: out + '/' + context + '-' + mage + '-failure.png' });
        throw e;
      } finally {
        peer?.leave();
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
          'Actual native CDP touch; Online uses a local authoritative Worker and an independent real WebSocket peer. No simulation mutation.',
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
