import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:5173',
  qa = path.resolve(process.env.STRIKE_QA_ROOT || '../../work/mages-landscape-fit/qa');
mkdirSync(qa, { recursive: true });
const mages = ['Wanderer', 'Fire', 'Lightning', 'Wizard'];
const cases = [
  ['landscape', 844, 390, 0],
  ['small-landscape', 568, 320, 0],
  ['landscape-phone', 667, 375, 0],
  ['short-landscape', 844, 320, 0],
  ['narrow-landscape', 740, 360, 0],
  ['iphone-landscape', 812, 375, 0],
  ['wide-landscape', 896, 414, 0],
  ['large-landscape', 932, 430, 0],
  ['safe-landscape', 844, 390, 44],
  ['small-safe-landscape', 568, 320, 44],
];
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  results = [],
  errors = [];
let current;
const overlap = (a, b) =>
  Math.min(a.right, b.right) - Math.max(a.x, b.x) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 0.5;
try {
  for (const [label, width, height, inset] of cases) {
    const p = (current = await browser.newPage({
      viewport: { width, height },
      isMobile: true,
      hasTouch: true,
    }));
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base + '/?screen=mages');
    await p.locator('.sorcerift-loading').waitFor({ state: 'hidden' });
    if (inset)
      await p.addStyleTag({ content: ':root{--home-safe-left:44px;--home-safe-right:44px}' });
    for (const mage of mages) {
      await p.getByRole('button', { name: 'Select ' + mage, exact: true }).tap();
      const layout = await p.evaluate(() => {
        const pane = document.querySelector('.mage-info-card'),
          rect = (e) => {
            const r = e.getBoundingClientRect();
            return {
              x: r.x,
              y: r.y,
              right: r.right,
              bottom: r.bottom,
              width: r.width,
              height: r.height,
            };
          };
        return {
          pane: {
            ...rect(pane),
            scrollHeight: pane.scrollHeight,
            clientHeight: pane.clientHeight,
            scrollWidth: pane.scrollWidth,
            clientWidth: pane.clientWidth,
            scrollTop: pane.scrollTop,
          },
          text: [...pane.querySelectorAll('h2,.mage-power h3,.mage-power p')].map((e) => ({
            ...rect(e),
            text: e.textContent,
            display: getComputedStyle(e).display,
            scrollWidth: e.scrollWidth,
            clientWidth: e.clientWidth,
            fontSize: parseFloat(getComputedStyle(e).fontSize),
          })),
          controls: [
            ...document.querySelectorAll(
              '.home-brand,.home-utilities button,.home-nav button,.mage-gallery-card,.mage-selected',
            ),
          ].map((e) => ({ ...rect(e), name: e.getAttribute('aria-label') || e.textContent })),
          stage: rect(document.querySelector('.mage-gallery-stage')),
          feet: rect(document.querySelector('.mage-gallery-hero .portrait-anchor')),
          cards: document.querySelectorAll('.mage-gallery-card').length,
          bodyOverflow: document.documentElement.scrollWidth > innerWidth,
        };
      });
      assert.equal(layout.pane.scrollTop, 0, label + '/' + mage + ' starts at top');
      assert.ok(
        layout.pane.scrollHeight <= layout.pane.clientHeight + 1,
        label + '/' + mage + ' detail overflow ' + JSON.stringify(layout.pane),
      );
      assert.ok(layout.pane.scrollWidth <= layout.pane.clientWidth + 1);
      assert.equal(layout.text.length, 5);
      for (const t of layout.text) {
        assert.notEqual(t.display, 'none');
        assert.ok(t.width > 0 && t.height > 0);
        assert.ok(t.fontSize >= 12);
        assert.ok(
          t.x >= layout.pane.x &&
            t.right <= layout.pane.right + 0.5 &&
            t.y >= layout.pane.y &&
            t.bottom <= layout.pane.bottom + 0.5,
          label + '/' + mage + ' clipped text ' + JSON.stringify(t),
        );
        assert.ok(
          t.y >= 0 && t.bottom <= height && t.scrollWidth <= t.clientWidth + 1,
          label + '/' + mage + ' text outside screen',
        );
      }
      assert.equal(layout.cards, 4);
      assert.equal(layout.bodyOverflow, false);
      for (const c of layout.controls) {
        assert.ok(c.width >= 48 && c.height >= 48);
        assert.ok(
          c.x >= inset - 0.5 &&
            c.right <= width - inset + 0.5 &&
            c.y >= 0 &&
            c.bottom <= height + 0.5,
          label + '/' + mage + ' clipped control ' + JSON.stringify(c),
        );
      }
      for (let i = 0; i < layout.controls.length; i++)
        for (let j = i + 1; j < layout.controls.length; j++)
          assert.ok(
            !overlap(layout.controls[i], layout.controls[j]),
            label +
              '/' +
              mage +
              ' control overlap ' +
              layout.controls[i].name +
              '/' +
              layout.controls[j].name,
          );
      assert.ok(layout.stage.width >= 80 && layout.stage.height >= 80);
      assert.ok(
        layout.feet.x >= 0 &&
          layout.feet.right <= width &&
          layout.feet.y > 145 &&
          layout.feet.bottom < height - 48,
        label + '/' + mage + ' preview feet visible',
      );
      const file = label + '-' + mage.toLowerCase() + '.png';
      await p.screenshot({ path: path.join(qa, file) });
      results.push({ label, mage, width, height, inset, file, layout });
      console.log(
        'PASS ' +
          label +
          '/' +
          mage +
          ': name and both complete abilities fit without scrolling; four 48px cards, preview and utilities visible',
      );
    }
    await p.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(path.join(qa, 'results.json'), JSON.stringify({ base, results, errors }, null, 2));
} catch (error) {
  if (current && !current.isClosed())
    await current.screenshot({ path: path.join(qa, 'failure.png') });
  throw error;
} finally {
  await browser.close();
}
