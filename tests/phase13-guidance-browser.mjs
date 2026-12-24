import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4183',
  out = '../../work/phase13/guidance';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  errors = [],
  records = [];
try {
  for (const mobile of [true, false]) {
    const p = await b.newPage({
      viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
      hasTouch: mobile,
      isMobile: mobile,
    });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(() => {
      localStorage.setItem(
        'sorcerift.controls',
        JSON.stringify({ trainingAssist: true, leadMarker: true, fireMode: 'release' }),
      );
      localStorage.setItem('sorcerift.coachDone', 'true');
    });
    await p.route(/\/src\/game\/Arena.ts(?:\?.*)?$/, async (route) => {
      const r = await route.fetch();
      let body = (await r.text())
        .replace(/super\(["']arena["']\)/, (m) => m + ';window.__guideScene=this')
        .replace(
          /this.resetPlayer\(\);\s*this.resetSession\(\);\s*this.setPaused\(false\);\s*this.resize\(\);/,
          (m) =>
            m +
            'this.player.body.reset(1970,1120);this.player.setVelocity(0,0);this.cameras.main.centerOn(1970,975);',
        );
      await route.fulfill({ response: r, body });
    });
    await p.goto(base);
    await p.getByRole('button', { name: 'Practice', exact: true }).click();
    await p.getByRole('button', { name: 'Training', exact: true }).click();
    await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
    await p.waitForFunction(
      () => window.__guideScene?.activePractice && window.__guideScene.player.x > 1900,
    );
    await p.getByRole('button', { name: 'Pause practice', exact: true }).click();
    await p.getByRole('checkbox', { name: /Three-target drill/ }).check();
    await p.getByRole('button', { name: 'RESUME EXPLORATION', exact: true }).click();
    await p.waitForTimeout(400);
    const aim = await p.evaluate(() => {
      const s = window.__guideScene,
        t = s.combat.targets[0],
        from = { x: s.player.x, y: s.player.y + s.character.castOffset.y },
        raw = Math.atan2(t.y + t.height / 2 - from.y, t.x + t.width / 2 - from.x) + Math.PI / 60,
        c = s.cameras.main;
      return {
        raw,
        x: (from.x + Math.cos(raw) * 260 - c.worldView.x) * c.zoom,
        y: (from.y + Math.sin(raw) * 260 - c.worldView.y) * c.zoom,
      };
    });
    let cdp, anchor;
    const setAim = async () => {
      if (mobile) {
        cdp ??= await p.context().newCDPSession(p);
        const box = await p.locator('.aim-stick').boundingBox();
        anchor = { id: 11, x: box.x + box.width / 2, y: box.y + box.height / 2 };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [anchor] });
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [
            {
              ...anchor,
              x: anchor.x + Math.cos(aim.raw) * 30,
              y: anchor.y + Math.sin(aim.raw) * 30,
            },
          ],
        });
      } else await p.mouse.move(aim.x, aim.y);
      await p.waitForTimeout(100);
    };
    await setAim();
    let r = await p.evaluate(() =>
      (() => {
        const s = window.__guideScene,
          w = s.cameras.main.getWorldPoint(s.mouseAimPoint.x, s.mouseAimPoint.y);
        return {
          angle: s.aimAngle,
          lead: s.leadPoint,
          raw:
            s.aimSource === 'stick'
              ? (s.stickAimAngle ?? 0)
              : Math.atan2(w.y - s.player.y - s.character.castOffset.y, w.x - s.player.x),
        };
      })(),
    );
    assert.ok(r.lead);
    assert.ok(Math.abs(r.angle - r.raw) > Math.PI / 180);
    assert.ok(Math.abs(r.angle - r.raw) <= Math.PI / 90 + 0.002);
    await p.locator('canvas').focus();
    await p.keyboard.press('f');
    await p.waitForTimeout(40);
    const shot = await p.evaluate(() => ({
      guide: window.__guideScene.aimAngle,
      shot: window.__guideScene.combat.action?.angle,
    }));
    assert.ok(Math.abs(shot.guide - shot.shot) < 1e-6);
    await p.waitForFunction(() => window.__guideScene.combat.basicHits === 1);
    await p.screenshot({ path: out + '/' + (mobile ? 'phone' : 'desktop') + '-guided-hit.png' });
    if (mobile) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await p.getByRole('button', { name: 'Settings', exact: true }).click();
    await p.getByRole('checkbox', { name: 'Training aim help', exact: true }).uncheck();
    await p.getByRole('checkbox', { name: 'Estimated lead marker', exact: true }).uncheck();
    await p.getByRole('checkbox', { name: 'Low effects', exact: true }).check();
    await p.getByLabel('Right-stick firing', { exact: true }).selectOption('release');
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('sorcerift.controls')));
    assert.equal(saved.trainingAssist, false);
    assert.equal(saved.fireMode, 'release');
    assert.equal(saved.lowEffects, true);
    await p.screenshot({ path: out + '/' + (mobile ? 'phone' : 'desktop') + '-settings.png' });
    await p.getByRole('button', { name: 'Close dialog', exact: true }).click();
    if (await p.getByRole('button', { name: 'RESUME EXPLORATION', exact: true }).isVisible())
      await p.getByRole('button', { name: 'RESUME EXPLORATION', exact: true }).click();
    await setAim();
    r = await p.evaluate(() =>
      (() => {
        const s = window.__guideScene,
          w = s.cameras.main.getWorldPoint(s.mouseAimPoint.x, s.mouseAimPoint.y);
        return {
          angle: s.aimAngle,
          lead: s.leadPoint,
          raw:
            s.aimSource === 'stick'
              ? (s.stickAimAngle ?? 0)
              : Math.atan2(w.y - s.player.y - s.character.castOffset.y, w.x - s.player.x),
        };
      })(),
    );
    assert.equal(r.lead, null);
    assert.ok(Math.abs(r.angle - r.raw) < 0.005);
    assert.equal(await p.locator('.touch-controls').getAttribute('data-fire-mode'), 'release');
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    if (mobile)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    records.push({
      mobile,
      shot,
      saved,
      checks: [
        'two-degree local help',
        'real assisted hit',
        'guide matches launch',
        'preferences via actual settings',
        'manual aim restored',
        'lead marker off',
        'low effects',
        'no overflow',
      ],
    });
    console.log('PASS guide/settings', mobile ? 'phone' : 'desktop');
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
          'Native mouse/keyboard and actual settings; same courtyard starting-position fixture as combat test. No HP/hit/angle mutation.',
      },
      null,
      2,
    ),
  );
} finally {
  await b.close();
}
