// Current bush policy: decorative only. Earlier dense-hiding checks are archived.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { walkTo, state } from './arena-navigation.mjs';
import { floatingTouchDriver } from './floating-touch-driver.mjs';
import { fireOnce } from './touch-basic.mjs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:8796',
  out = path.resolve(process.env.STRIKE_QA_ROOT || '../../work/living-fix/bush-visibility');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  records = [],
  errors = [];
try {
  for (const [map, name] of [
    ['skywood', 'Arcane Skywood'],
    ['marsh', 'Rune Marsh'],
    ['citadel', 'Gothic Citadel'],
  ])
    for (const mobile of [false, true]) {
      const p = await browser.newPage({
        viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
        isMobile: mobile,
        hasTouch: mobile,
      });
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto(base);
      await p.getByRole('button', { name: 'Practice', exact: true }).click();
      await p.getByRole('button', { name: 'Select ' + name + ' arena', exact: true }).click();
      await p.getByRole('button', { name: 'Select Wizard', exact: true }).click();
      await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
      await p.waitForFunction(
        () => document.querySelector('.game-host')?.dataset.grounded === 'true',
      );
      const before = await state(p),
        controls = mobile ? await floatingTouchDriver(p) : undefined;
      await walkTo(p, 784, 1024, { touchControl: controls });
      const s = await state(p);
      assert.equal(s.concealed, 'false');
      assert.equal(s.characterVisible, 'true');
      assert.equal(s.characterWillRender, 'true');
      assert.equal(s.concealmentAlpha, '1');
      assert.equal(s.bushCount, '8');
      assert.equal(s.solidBodies, before.solidBodies);
      await p.screenshot({
        path: path.join(out, map + '-' + (mobile ? 'phone' : 'desktop') + '-visible-in-bush.png'),
      });
      const shots = Number(s.shots);
      if (mobile) await fireOnce(p, { angle: 0 });
      else await p.keyboard.press('f');
      await p.waitForFunction(
        (n) => Number(document.querySelector('.game-host').dataset.shots) > n,
        shots,
      );
      assert.equal((await state(p)).characterVisible, 'true');
      if (mobile) await p.getByRole('button', { name: 'Jump', exact: true }).tap();
      else await p.keyboard.press('Space');
      await p.waitForFunction(
        () => document.querySelector('.game-host').dataset.grounded === 'false',
      );
      assert.equal((await state(p)).characterVisible, 'true');
      await p.waitForFunction(
        () => document.querySelector('.game-host').dataset.grounded === 'true',
      );
      await walkTo(p, 864, 1024, { touchControl: controls });
      assert.equal((await state(p)).concealed, 'false');
      records.push({ map, mobile, inside: s });
      console.log(
        'PASS ' +
          map +
          '/' +
          (mobile ? 'phone' : 'desktop') +
          ': Wizard remains visible walking, casting and jumping through decorative bushes',
      );
      await p.close();
    }
  assert.deepEqual(errors, []);
  writeFileSync(path.join(out, 'results.json'), JSON.stringify({ records, errors }, null, 2));
} finally {
  await browser.close();
}
