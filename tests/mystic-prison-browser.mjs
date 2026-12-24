import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const baseline = process.env.STRIKE_PRISON_BASELINE === '1';
const base = process.env.STRIKE_URL ?? 'http://127.0.0.1:8819';
process.env.STRIKE_ONLINE_URL ??= base;
const { post, connect, until } = await import('./online-clients.mjs');
const out = process.env.STRIKE_QA_ROOT ?? '../../work/mystic-prison/browser';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const button = (p, name) => p.getByRole('button', { name, exact: true });
const cases = baseline
  ? [['skywood', false]]
  : [
      ['skywood', false],
      ['marsh', false],
      ['citadel', false],
      ['skywood', true],
    ];
const records = [];

try {
  for (const [map, jump] of cases) {
    const context = await browser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage(),
      errors = [];
    let peer;
    try {
      page.on('pageerror', (e) => errors.push(e.message));
      await page.addInitScript(() => localStorage.setItem('sorcerift.soundMuted', 'true'));
      await page.route(/\/assets\/OnlineScene-[^/]+\.js$/, async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replace(
          /super\(["']online-arena["']\)/,
          (m) => m + ';window.prisonScene=this',
        );
        await route.fulfill({ response, body });
      });
      await page.goto(base + '/?mode=online');
      await page.getByLabel('Player name').fill('Wizard QA');
      await button(page, 'Choose Wizard').click();
      await button(page, 'Create Private Room').click();
      const code = await page.locator('.room-code').innerText();
      if (map !== 'skywood')
        await page.getByLabel('Online arena', { exact: true }).selectOption(map);
      const result = await post('/api/join', { name: 'Prison target', mage: 'wanderer', code });
      assert.equal(result.status, 200);
      peer = await connect(result.data);
      const target = () => ({
        ...peer.state.players.find((p) => p.id === peer.credentials.id),
        slow: peer.state.prisonSlows?.[peer.credentials.id] ?? 0,
      });
      const wizard = () => peer.state.players.find((p) => p.host);
      const field = () => peer.state.combat.find((c) => c.owner === wizard().id)?.fields[0];
      peer.send({ type: 'ready', ready: true });
      await button(page, 'Ready').click();
      await button(page, 'Start Match').click();
      await page.waitForFunction(
        () => window.prisonScene?.players.size === 2 && !window.prisonScene.state.countdownMs,
      );
      const floor = wizard().y + wizard().height,
        point = { x: 170, y: floor + 8 };
      peer.frame({ ability: { x: point.x, y: floor } });
      await until(
        () =>
          Math.abs(target().x + target().width / 2 - point.x) < 1 &&
          target().grounded &&
          !target().protectedMs,
        10000,
      );
      // A real finger drags from Mystic Prison to just inside the playable floor.
      const cdp = await context.newCDPSession(page),
        box = await page.locator('.touch-ability').boundingBox();
      const start = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 8 };
      const delta = await page.evaluate(({ x, y }) => {
        const s = window.prisonScene,
          b = s.body,
          r = s.previewModel.profile.abilityRange;
        return { x: ((x - b.x - b.width / 2) / r) * 90, y: ((y - b.y - b.height) / r) * 90 };
      }, point);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ ...start, x: start.x + delta.x, y: start.y + delta.y }],
      });
      await page.waitForFunction(
        (floor) =>
          window.prisonScene.preview?.valid && window.prisonScene.preview.point.y > floor + 3,
        floor,
      );
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
      await until(() => field() && peer.state.now >= field().startsAt);
      const begins = field().startsAt;
      if (jump) {
        await until(() => target().health === 96 && target().slow === 0.25);
        peer.jump++;
        peer.hold({ move: -1, fire: false });
        await until(
          () => target().y + target().height / 2 < field().point.y - 130 && target().slow === 0,
          2000,
        );
        const escaped = target();
        peer.hold({ move: 0 });
        assert.ok(escaped.jumpCounter >= 1);
        assert.equal(escaped.health, 96);
        records.push({
          map,
          case: 'jump escape',
          hp: escaped.health,
          slow: escaped.slow,
          jumpCounter: escaped.jumpCounter,
        });
      } else {
        await until(() => peer.state.now >= begins + 2200);
        const during = target(),
          activeField = field();
        await page.screenshot({ path: out + '/' + map + '-damage.png' });
        await until(() => peer.state.now >= begins + 2580);
        const after = target();
        if (baseline) {
          assert.equal(
            after.health,
            100,
            'Baseline should reproduce a visible field dealing no damage',
          );
        } else {
          assert.equal(during.health, 84);
          assert.equal(during.slow, 0.25);
          assert.equal(after.health, 80);
          assert.equal(after.slow, 0);
          assert.equal(wizard().signatureHits, 5);
          assert.ok(activeField.hit?.damage === 4);
        }
        records.push({
          map,
          case: 'stand inside',
          placement: activeField.point,
          platformTop: floor,
          hp: after.health,
          slowWhileActive: during.slow,
          slowAfter: after.slow,
          hits: wizard().signatureHits,
          damageFeedback: activeField.hit ?? null,
        });
      }
      assert.deepEqual(errors, []);
      console.log(
        'PASS',
        map,
        jump ? 'jump escape' : baseline ? 'reproduced 0 damage' : 'five ticks and a real slow',
      );
      writeFileSync(out + '/results.json', JSON.stringify(records, null, 2));
    } finally {
      peer?.leave();
      await context.close();
    }
  }
} finally {
  await browser.close();
}
