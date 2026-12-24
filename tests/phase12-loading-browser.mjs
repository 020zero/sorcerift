import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const out = '../../work/phase12/loading-comparison';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  records = [],
  errors = [];
try {
  for (const [kind, base] of [
    ['before', 'http://127.0.0.1:8802'],
    ['after', 'http://127.0.0.1:8801'],
  ])
    for (let repeat = 0; repeat < 3; repeat++) {
      const p = await b.newPage({
        viewport: { width: 844, height: 390 },
        hasTouch: true,
        isMobile: true,
      });
      p.on('pageerror', (e) => errors.push(e.message));
      const t = performance.now();
      await p.goto(base);
      await p.getByRole('button', { name: 'Practice', exact: true }).waitFor({ state: 'visible' });
      await p.waitForTimeout(2500);
      const data = await p.evaluate(() => ({
        resources: performance
          .getEntriesByType('resource')
          .map((r) => ({ name: r.name, size: r.transferSize, duration: r.duration })),
        canvas: document.querySelectorAll('canvas').length,
        heap: performance.memory?.usedJSHeapSize,
      }));
      records.push({
        kind,
        repeat,
        homeReadyMs: performance.now() - t,
        requests: data.resources.length,
        transferBytes: data.resources.reduce((n, r) => n + r.size, 0),
        canvas: data.canvas,
        heap: data.heap,
      });
      if (kind === 'after') {
        assert.equal(data.canvas, 0);
        await p.getByRole('button', { name: 'Practice', exact: true }).click();
        await p.getByRole('button', { name: 'Training', exact: true }).click();
        await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
        await p.waitForFunction(
          () => document.querySelector('.game-host')?.dataset.grounded === 'true',
        );
        await p.keyboard.press('f');
        await p.waitForFunction(
          () => Number(document.querySelector('.game-host').dataset.shots) > 0,
        );
        assert.equal(await p.locator('.performance-overlay').count(), 0);
      }
      await p.close();
    }
  assert.deepEqual(errors, []);
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        records,
        errors,
        scope:
          'Three cold browser contexts per build on the same local Wrangler asset host. Home sampling includes a fixed 2.5-second settling interval, not a claimed first-interaction time. Training then loads/lands/fires; diagnostics remain off.',
      },
      null,
      2,
    ),
  );
  console.log('PASS loading comparison', JSON.stringify(records));
} finally {
  await b.close();
}
