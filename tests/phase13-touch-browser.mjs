import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PROFILES } from '../src/game/combatProfiles.ts';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4183',
  out = process.env.STRIKE_QA_ROOT || '../../work/phase13/touch';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  records = [],
  errors = [];
try {
  for (const mode of ['hold', 'release'])
    for (const mage of ['Wanderer', 'Fire', 'Lightning', 'Wizard']) {
      const ctx = await browser.newContext({
          viewport: { width: 844, height: 390 },
          hasTouch: true,
          isMobile: true,
        }),
        p = await ctx.newPage();
      p.on('pageerror', (e) => errors.push(e.message));
      try {
        await ctx.addInitScript((mode) => {
          localStorage.setItem('sorcerift.coachDone', 'true');
          localStorage.setItem('sorcerift.controls', JSON.stringify({ fireMode: mode }));
        }, mode);
        await p.goto(base);
        await p.getByRole('button', { name: 'Practice', exact: true }).click();
        await p.getByRole('button', { name: 'Training', exact: true }).click();
        await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
        await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
        await p.locator('.game-host[data-grounded=true]').waitFor();
        await p.evaluate(() => {
          window.__touchEvents = [];
          for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture'])
            window.addEventListener(
              type,
              (e) =>
                window.__touchEvents.push({
                  type,
                  id: e.pointerId,
                  target: e.target.className,
                  at: performance.now(),
                }),
              true,
            );
        });
        const cdp = await ctx.newCDPSession(p),
          points = new Map(),
          read = () => p.locator('.game-host').evaluate((e) => ({ ...e.dataset })),
          center = async (sel) => {
            const b = await p.locator(sel).boundingBox();
            return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
          };
        const dispatch = async (type, id, point) => {
          let touches;
          if (type === 'touchStart' || type === 'touchMove') {
            points.set(id, { id, ...point });
            touches = [...points.values()];
          } else {
            touches = points.size > 1 ? [points.get(id)] : [];
            points.delete(id);
          }
          await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: touches });
        };
        const aim = await center('.aim-stick'),
          mv = await center('.move-stick'),
          jump = await center('.touch-jump'),
          interval = PROFILES[mage.toLowerCase()].intervalMs;
        let before = Number((await read()).shots);
        await dispatch('touchStart', 11, aim);
        await dispatch('touchEnd', 11);
        await p.waitForTimeout(80);
        assert.equal(Number((await read()).shots), before, 'Centre tap must not fire');
        await dispatch('touchStart', 11, aim);
        await dispatch('touchMove', 11, { x: aim.x - 24, y: aim.y - 16 });
        await p.waitForTimeout(100);
        if (mode === 'release')
          assert.equal(Number((await read()).shots), before, 'Drag alone must not fire');
        else
          await p.waitForFunction(
            (n) => Number(document.querySelector('.game-host').dataset.shots) > n,
            before,
          );
        const x = Number((await read()).playerX);
        await dispatch('touchStart', 22, mv);
        await dispatch('touchMove', 22, { x: mv.x - 24, y: mv.y });
        await dispatch('touchStart', 33, jump);
        await p.waitForTimeout(70);
        await dispatch('touchEnd', 33);
        await p.waitForTimeout(30);
        await dispatch('touchStart', 33, jump);
        await p.waitForTimeout(60);
        await dispatch('touchEnd', 33);
        await dispatch('touchMove', 11, { x: aim.x + 24, y: aim.y - 16 });
        await p.waitForTimeout(35);
        assert.ok(
          Math.abs(Number((await read()).aimAngle) - Math.atan2(-16, 24)) < 0.02,
          'Direction follows latest thumb position without angular lag',
        );
        assert.equal((await read()).jumpsRemaining, '0');
        assert.ok(Number((await read()).playerX) < x - 20);
        await dispatch('touchEnd', 11);
        await dispatch('touchEnd', 22);
        await p.waitForTimeout(120);
        const shots = Number((await read()).shots);
        assert.ok(shots > before);
        if (mode === 'release') assert.equal(shots, before + 1, 'One release means one spell');
        await p.waitForTimeout(interval + 150);
        assert.equal(Number((await read()).shots), shots, 'Released stick cannot repeat');
        await p.locator('.game-host[data-grounded=true]').waitFor();
        // A cancelled pointer and a return to centre never count as a release shot.
        before = Number((await read()).shots);
        await dispatch('touchStart', 11, aim);
        await dispatch('touchMove', 11, { x: aim.x - 24, y: aim.y - 16 });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
        points.clear();
        await p.waitForTimeout(80);
        if (mode === 'release') assert.equal(Number((await read()).shots), before);
        await p.waitForTimeout(interval + 100);
        before = Number((await read()).shots);
        await dispatch('touchStart', 11, aim);
        await dispatch('touchMove', 11, { x: aim.x - 24, y: aim.y - 16 });
        await dispatch('touchMove', 11, aim);
        await dispatch('touchEnd', 11);
        await p.waitForTimeout(100);
        if (mode === 'release') assert.equal(Number((await read()).shots), before);
        await p.waitForTimeout(interval + 100);
        before = Number((await read()).shots);
        await dispatch('touchStart', 11, aim);
        await dispatch('touchMove', 11, { x: aim.x - 24, y: aim.y - 16 });
        await p.waitForTimeout(25);
        await dispatch('touchEnd', 11);
        await p.waitForFunction(
          (n) => Number(document.querySelector('.game-host').dataset.shots) === n + 1,
          before,
        );
        assert.equal(await p.locator('.aim-stick').getAttribute('data-ready'), 'false');
        await p.screenshot({ path: out + '/' + mage.toLowerCase() + '-' + mode + '-phone.png' });
        if (mode === 'release') {
          await dispatch('touchStart', 11, aim);
          await dispatch('touchMove', 11, { x: aim.x - 24, y: aim.y - 16 });
          await dispatch('touchEnd', 11);
          await p.waitForTimeout(100);
          assert.equal(
            Number((await read()).shots),
            before + 1,
            'Repeated release cannot bypass cooldown',
          );
        }
        assert.equal(
          await p.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
        );
        assert.deepEqual(errors, []);
        records.push({
          mage,
          mode,
          checks: [
            'centre tap safe',
            'latest direction',
            'simultaneous move/aim/double jump',
            'release stops repeat',
            'pointer cancel',
            'centre cancellation',
            '25ms gesture retained',
            'cooldown readiness',
            'no bypass',
          ],
        });
        console.log('PASS native touch', mage, mode);
      } catch (e) {
        await p.screenshot({ path: out + '/' + mage.toLowerCase() + '-' + mode + '-failure.png' });
        console.log('EVENTS', await p.evaluate(() => window.__touchEvents));
        console.log('STATE', await p.locator('.game-host').evaluate((e) => ({ ...e.dataset })));
        throw e;
      } finally {
        await ctx.close();
      }
    }
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        records,
        errors,
        scope:
          'Native Chrome CDP multi-touch at 844x390. Actual game input, no scene/HP/shot mutation. Not physical-device validation.',
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
