import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { coverPartsFor, tacticsFor } from '../src/game/tactics.ts';
import { spawnsFor, platformsFor } from '../src/game/config.ts';
import { livingLayout } from '../src/game/livingState.ts';

const base = process.env.STRIKE_URL ?? 'http://127.0.0.1:8816';
process.env.STRIKE_ONLINE_URL ??= base;
const { post, connect, until } = await import('./online-clients.mjs');
const output = process.env.STRIKE_QA_ROOT ?? '../../work/phase15/online-review';
const maps = process.env.STRIKE_MAP ? [process.env.STRIKE_MAP] : ['skywood', 'marsh', 'citadel'];
mkdirSync(output, { recursive: true });

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const errors = [],
  results = [];
const button = (page, name) => page.getByRole('button', { name, exact: true });
const read = (page) => page.locator('.online-host').evaluate((el) => JSON.parse(el.dataset.state));

function positions(map) {
  const floor = spawnsFor(map)[0].y;
  const objects = [
    ...platformsFor(map),
    ...coverPartsFor(map),
    ...livingLayout(map),
    ...tacticsFor(map)
      .bushes.filter((bush) => bush.hiding)
      .map((bush) => bush.zone),
  ];
  const places = [];
  for (let x = 490; x < 930 && places.length < 5; x += 38) {
    if (places.length && x < places.at(-1).x + 48) continue;
    if (
      objects.some(
        (shape) =>
          shape.x < x + 20 &&
          shape.x + shape.width > x - 20 &&
          shape.y < floor - 0.1 &&
          shape.y + shape.height > floor - 64,
      )
    )
      continue;
    places.push({ x, y: floor });
  }
  assert.equal(places.length, 5, map + ' needs five open positions');
  return places;
}

try {
  for (const map of maps) {
    const context = await browser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    const peers = [];
    try {
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript(() => localStorage.setItem('sorcerift.soundMuted', 'true'));
      await page.route(/\/assets\/OnlineScene-[^/]+\.js$/, async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replace(
          /super\(["']online-arena["']\)/,
          (value) => value + ';window.phase15Online=this',
        );
        await route.fulfill({ response, body });
      });
      await page.goto(base + '/?mode=online');
      await page.getByLabel('Player name').fill('Arena review');
      await button(page, 'Create Private Room').click();
      const code = await page.locator('.room-code').innerText();
      await page.getByLabel('Online arena', { exact: true }).selectOption(map);
      for (let i = 0; i < 5; i++) {
        const response = await post('/api/join', {
          name: 'Peer ' + (i + 2),
          mage: 'wanderer',
          code,
        });
        assert.equal(response.status, 200);
        peers.push(await connect(response.data));
      }
      await page.waitForFunction(
        () => document.querySelectorAll('.online-player-list li').length === 6,
      );
      for (const peer of peers) peer.send({ type: 'ready', ready: true });
      await button(page, 'Ready').click();
      await button(page, 'Start Match').click();
      await page.waitForFunction(
        () => window.phase15Online?.players.size === 6 && !window.phase15Online.state.countdownMs,
        null,
        { timeout: 45000 },
      );

      // Gather all six into one camera through normal, uncapped server-validated Phase Shift input.
      const places = positions(map);
      for (let i = 0; i < peers.length; i++) peers[i].frame({ ability: places[i] });
      await until(
        () =>
          peers.every(
            (peer) => peer.state.players.find((p) => p.id === peer.credentials.id).casts === 1,
          ),
        10000,
      );
      await page.waitForFunction(() => {
        const scene = window.phase15Online,
          v = scene.cameras.main.worldView;
        return [...scene.players.values()].every(
          ({ sprite }) =>
            sprite.visible &&
            sprite.x > v.x + 10 &&
            sprite.x < v.right - 10 &&
            sprite.y > v.y + 40 &&
            sprite.y < v.bottom + 1,
        );
      });
      const host = page.locator('.online-host');
      await page.locator('canvas').focus();
      const combatStart = await read(page);
      assert.equal(combatStart.pickups.length, 3);
      for (const [i, peer] of peers.entries()) {
        peer.jump++;
        peer.hold({ move: 0, fire: true, angle: i % 2 ? -0.35 : -2.79 });
      }
      await page.keyboard.down('f');
      try {
        await page.waitForFunction(
          () => {
            const scene = window.phase15Online,
              v = scene.cameras.main.worldView;
            const count = [...scene.effects].filter(
              ([id, sprite]) =>
                (id.includes(':bolt:') || id.includes(':impact:')) &&
                sprite.visible &&
                sprite.x >= v.x &&
                sprite.x <= v.right &&
                sprite.y >= v.y &&
                sprite.y <= v.bottom,
            ).length;
            return count >= 3;
          },
          null,
          { timeout: 12000 },
        );
        await page.screenshot({ path: output + '/' + map + '-six-visible.png' });
        await page.waitForTimeout(1350);
      } finally {
        await page.keyboard.up('f');
        for (const peer of peers) peer.hold({ fire: false });
      }
      const end = await read(page);
      assert.equal(end.map, map);
      assert.ok(
        end.players.every((p) => p.shots > combatStart.players.find((a) => a.id === p.id).shots),
      );
      assert.equal(await host.getAttribute('data-visible-players'), '6');
      const observation = {
        map,
        players: end.players.length,
        shots: end.players.map((p) => p.shots),
        places,
        atmosphere: await page.evaluate(() => window.phase15Online.environment.atmosphereMetrics),
      };
      assert.ok(observation.atmosphere.wisps >= 3);
      results.push(observation);
      console.log(
        'PASS',
        map,
        'six visible players and a live exchange of projectiles and impacts in a real local room',
      );
    } catch (error) {
      await page.screenshot({ path: output + '/' + map + '-review-error.png' }).catch(() => {});
      writeFileSync(
        output + '/' + map + '-review-error.json',
        JSON.stringify(await read(page).catch(() => null), null, 2),
      );
      throw error;
    } finally {
      for (const peer of peers) peer.leave();
      await context.close();
    }
  }
  assert.deepEqual(errors, []);
  writeFileSync(output + '/results.json', JSON.stringify({ results, errors }, null, 2));
} finally {
  await browser.close();
}
