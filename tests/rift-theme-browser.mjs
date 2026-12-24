import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { walkTo, state } from './arena-navigation.mjs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:8792',
  qa = path.resolve(process.env.STRIKE_QA_ROOT || '../../work/arena-theme/preview');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const results = [],
  errors = [],
  missing = [];
try {
  for (const [map, name] of [
    ['skywood', 'Arcane Skywood'],
    ['marsh', 'Rune Marsh'],
    ['citadel', 'Gothic Citadel'],
  ])
    for (const mobile of [false, true]) {
      const p = await browser.newPage({
        viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
        hasTouch: mobile,
        isMobile: mobile,
      });
      p.on('pageerror', (e) => errors.push(e.message));
      p.on('response', (r) => {
        if (r.status() >= 400) missing.push(r.url() + ' ' + r.status());
      });
      // Capture-only read access: no test hook is added to the generated game.
      await p.route(/\/assets\/Arena-[^/]+\.js$/, async (route) => {
        const r = await route.fetch(),
          body = (await r.text()).replace(
            /super\(["']arena["']\)/,
            (m) => m + ';window.__themeScene=this',
          );
        await route.fulfill({ response: r, body });
      });
      await p.goto(base);
      await p.getByRole('button', { name: 'Practice', exact: true }).click();
      await p.getByRole('button', { name: `Select ${name} arena`, exact: true }).click();
      await p.getByRole('button', { name: 'Select Wanderer', exact: true }).click();
      await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
      await p.waitForFunction(
        () => document.querySelector('.game-host')?.dataset.grounded === 'true',
      );
      await p.waitForTimeout(300);
      const initial = await state(p);
      assert.equal(initial.mapId, map);
      assert.equal(initial.platformCount, '19');
      assert.equal(initial.worldWidth, '3840');
      assert.equal(initial.worldHeight, '1600');
      const art = await p.evaluate(() => {
        const s = window.__themeScene,
          containers = s.children.list.filter((o) => o.type === 'Container' && o.depth === 7),
          roots = containers.flatMap((o) =>
            o.list.filter((c) => c.type === 'Image' && c.texture.key === 'rift:island'),
          ),
          decks = containers.flatMap((o) => o.list.filter((c) => c.type === 'TileSprite'));
        return {
          roots: roots.map((o) => ({ frame: o.frame.name, height: o.displayHeight })),
          decks: decks.map((o) => o.displayFrame.name),
          playerDepth: s.player.depth,
        };
      });
      assert.ok(art.roots.length >= 19);
      assert.ok(art.roots.every((o) => o.frame === '__BASE' && o.height > 40));
      assert.equal(art.decks.length, 19);
      assert.ok(art.decks.every((n) => n === 'deck'));
      assert.ok(art.playerDepth > 7);
      const vegetation = await p.evaluate(() => {
        const s = window.__themeScene,
          images = s.children.list.filter((o) => o.type === 'Image');
        const foreground = images.filter(
            (o) => o.texture.key === 'rift:blossom-tree' && o.depth === 4,
          ),
          background = images.filter((o) => o.texture.key === 'rift:blossom-tree' && o.depth < 0);
        const bounds = Object.keys(s.textures.list)
          .filter((k) => k.startsWith('tactics:rift-canopy:'))
          .map((k) => {
            const canvas = s.textures.get(k).getSourceImage(),
              pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
            let left = canvas.width,
              top = canvas.height,
              right = 0,
              bottom = 0;
            for (let y = 0; y < canvas.height; y++)
              for (let x = 0; x < canvas.width; x++)
                if (pixels[(y * canvas.width + x) * 4 + 3] >= 16) {
                  left = Math.min(left, x);
                  top = Math.min(top, y);
                  right = Math.max(right, x);
                  bottom = Math.max(bottom, y);
                }
            return { key: k, width: right - left + 1, height: bottom - top + 1 };
          });
        return {
          foreground: foreground.map((o) => ({
            height: o.displayHeight,
            alpha: o.alpha,
            depth: o.depth,
            scaleX: o.scaleX,
            scaleY: o.scaleY,
          })),
          background: background.map((o) => ({ alpha: o.alpha, depth: o.depth })),
          shrubs: images
            .filter((o) => o.texture.key === 'rift:blossom-bush')
            .map((o) => ({ height: o.displayHeight, depth: o.depth })),
          bounds,
        };
      });
      assert.ok(vegetation.foreground.length <= 4);
      for (const t of vegetation.foreground) {
        assert.ok(t.height <= 110);
        assert.equal(t.scaleX, t.scaleY);
        assert.ok(t.depth < art.playerDepth);
      }
      assert.equal(vegetation.background.length, 10);
      for (const t of vegetation.background) assert.ok(t.depth < 0 && t.alpha <= 0.16);
      assert.equal(
        vegetation.bounds.length,
        0,
        'Decorative-only bushes need no concealment canopy',
      );
      assert.equal(vegetation.shrubs.length, 8);
      for (const b of vegetation.bounds)
        assert.ok(b.width <= 112 && b.height <= 46, JSON.stringify(b));
      for (const shrub of vegetation.shrubs)
        assert.ok(shrub.height <= 22 && shrub.depth < art.playerDepth);
      await p.screenshot({
        path: path.join(qa, `${map}-${mobile ? 'landscape' : 'desktop'}-spawn.png`),
      });
      if (mobile) {
        const c = await p.context().newCDPSession(p),
          b = await p.locator('.move-stick').boundingBox(),
          a = await p.locator('.aim-stick').boundingBox(),
          start = [
            { id: 1, x: b.x + b.width / 2, y: b.y + b.height / 2 },
            { id: 2, x: a.x + a.width / 2, y: a.y + a.height / 2 },
          ];
        await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: start });
        await c.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [
            { ...start[0], x: start[0].x - 30 },
            { ...start[1], y: start[1].y - 30 },
          ],
        });
        await p.waitForFunction(
          (x) => Number(document.querySelector('.game-host').dataset.playerX) < x - 20,
          Number(initial.playerX),
        );
        await p.waitForFunction(
          () => Number(document.querySelector('.game-host').dataset.shots) > 0,
        );
        await p.screenshot({ path: path.join(qa, `${map}-landscape-active.png`) });
        await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        const boxes = await p.locator('.touch-stick,.touch-jump,.touch-ability').evaluateAll((es) =>
          es.map((e) => {
            const r = e.getBoundingClientRect();
            return { x: r.x, y: r.y, w: r.width, h: r.height };
          }),
        );
        assert.equal(boxes.length, 4);
        for (const b of boxes)
          assert.ok(
            b.w >= 48 && b.h >= 48 && b.x >= 0 && b.y >= 0 && b.x + b.w <= 844 && b.y + b.h <= 390,
          );
      } else if (process.env.STRIKE_TRAVERSE === '1') {
        await walkTo(p, 1920, 544);
        await p.screenshot({ path: path.join(qa, `${map}-desktop-crown.png`) });
      }
      results.push({ map, mobile, art, vegetation, state: await state(p) });
      console.log(
        `PASS ${map}: ${mobile ? 'native simultaneous touch movement/fire and landscape HUD' : 'desktop scenery and original solids'}`,
      );
      await p.close();
    }
  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  writeFileSync(
    path.join(qa, 'results.json'),
    JSON.stringify({ results, errors, missing }, null, 2),
  );
} finally {
  await browser.close();
}
