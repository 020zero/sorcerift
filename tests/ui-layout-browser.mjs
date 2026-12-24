// Presentation acceptance: real DOM, real Practice, no Phaser state mutation.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { state } from './arena-navigation.mjs';
const qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/aim-fire/qa/layout');
mkdirSync(qa, { recursive: true });
const before = JSON.parse(
  readFileSync('../../work/ui-overhaul/qa/before/results.json', 'utf8'),
).evidence;
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const cases = [
  ['small-phone', 320, 568, true],
  ['phone', 360, 780, true],
  ['portrait', 390, 844, true],
  ['large-phone', 430, 932, true],
  ['small-landscape', 568, 320, true],
  ['landscape-phone', 667, 375, true],
  ['landscape', 844, 390, true],
  ['wide-phone', 896, 414, true],
  ['tablet-portrait', 768, 1024, true],
  ['tablet-landscape', 1024, 768, true],
  ['small-desktop', 1280, 720, false],
  ['desktop', 1440, 900, false],
  ['large-desktop', 1920, 1080, false],
  ['ultrawide', 2560, 1080, false],
];
const errors = [],
  results = [];
const overlap = (a, b) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;
async function boxes(p, selector) {
  return p.locator(selector).evaluateAll((es) =>
    es
      .filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width)
      .map((e) => {
        const b = e.getBoundingClientRect();
        return { class: e.className.trim(), x: b.x, y: b.y, w: b.width, h: b.height };
      }),
  );
}
async function noOverflow(p, label) {
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    label + ' horizontal document overflow',
  );
}
try {
  for (const [name, width, height, mobile] of cases) {
    const p = await browser.newPage({
      viewport: { width, height },
      hasTouch: mobile,
      isMobile: mobile,
      deviceScaleFactor: 1,
    });
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(process.env.STRIKE_URL || 'http://127.0.0.1:4173/');
    await p.getByRole('button', { name: 'Practice' }).waitFor();
    await noOverflow(p, name + ' menu');
    await p.screenshot({ path: path.join(qa, name + '-menu.png') });
    await p.getByRole('button', { name: 'Practice' }).click();
    for (const mage of ['Wanderer', 'Fire', 'Lightning', 'Wizard']) {
      await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
      await noOverflow(p, name + ' ' + mage);
    }
    for (const map of ['Rune Marsh', 'Gothic Citadel', 'Arcane Skywood'])
      await p.getByRole('button', { name: 'Select ' + map + ' arena', exact: true }).click();
    await p.getByRole('button', { name: 'START PRACTICE' }).scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(qa, name + '-selection.png') });
    await p.getByRole('button', { name: 'START PRACTICE' }).click();
    await p.locator('.game-host[data-grounded=true]').waitFor();
    await p.waitForTimeout(1700);
    await noOverflow(p, name + ' HUD');
    const controls = await boxes(p, '.touch-stick,.touch-jump,.touch-ability');
    assert.equal(controls.length, mobile ? 4 : 0, name + ' expected controls');
    for (const c of controls) {
      assert.ok(c.w >= 48 && c.h >= 48, name + ' target minimum ' + c.class);
      assert.ok(
        c.x >= 0 && c.y >= 0 && c.x + c.w <= width + 1 && c.y + c.h <= height + 1,
        name + ' control clipped ' + c.class,
      );
      const old = before.find((x) => x.name === name)?.boxes.find((x) => x.class === c.class);
      if (old) assert.ok(c.w >= old.w && c.h >= old.h, name + ' target shrank ' + c.class);
    }
    for (let i = 0; i < controls.length; i++)
      for (let j = i + 1; j < controls.length; j++)
        assert.ok(
          !overlap(controls[i], controls[j]),
          name + ' controls overlap ' + controls[i].class + '/' + controls[j].class,
        );
    assert.equal(await p.locator('.spell-hud,.ability-hud').count(), 0);
    const panels = await boxes(p, '.player-hud,.timer,.target-hud,.pause-button');
    writeFileSync(
      path.join(qa, name + '-geometry.json'),
      JSON.stringify({ controls, panels, state: await state(p) }, null, 2),
    );
    await p.screenshot({ path: path.join(qa, name + '-hud.png') });
    for (let i = 0; i < panels.length; i++)
      for (let j = i + 1; j < panels.length; j++)
        assert.ok(
          !overlap(panels[i], panels[j]),
          name + ' panels overlap ' + panels[i].class + '/' + panels[j].class,
        );
    for (const c of controls)
      for (const h of panels)
        assert.ok(!overlap(c, h), name + ' control/HUD overlap ' + c.class + '/' + h.class);
    const s = await state(p),
      z = Number(s.zoom),
      mage = {
        class: 'Mage body',
        x: (Number(s.bodyX) - Number(s.viewX)) * z,
        y: (Number(s.bodyY) - Number(s.viewY)) * z,
        w: Number(s.bodyWidth) * z,
        h: Number(s.bodyHeight) * z,
      };
    for (const h of [...panels, ...controls])
      assert.ok(!overlap(mage, h), name + ' initial Mage covered by ' + h.class);
    assert.equal(s.characterId, 'wizard');
    assert.equal(s.mapId, 'skywood');
    assert.equal(s.health, '100');
    assert.equal(s.platformCount, '19');
    await p.screenshot({ path: path.join(qa, name + '-hud.png') });
    await p.getByRole('button', { name: 'Pause practice' }).click();
    await p.getByRole('button', { name: 'RESUME EXPLORATION' }).scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(qa, name + '-pause.png') });
    await p.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
    await p.getByRole('button', { name: 'Settings', exact: true }).first().click();
    await p.getByRole('button', { name: 'Close dialog' }).click();
    await p.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
    results.push({ name, width, height, mobile, controls, panels, mage });
    await p.close();
    console.log(
      'PASS ' + name + ' selection, HUD, hit areas, unobstructed Mage, pause and settings',
    );
  }
  assert.deepEqual(errors, []);
  writeFileSync(path.join(qa, 'results.json'), JSON.stringify({ results, errors }, null, 2));
} finally {
  await browser.close();
}
