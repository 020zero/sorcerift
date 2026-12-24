import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const out = '../../work/phase13/hit-timing';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  records = [],
  errors = [];
try {
  for (const [version, base] of [
    ['baseline', 'http://127.0.0.1:4185'],
    ['optimized', process.env.STRIKE_URL || 'http://127.0.0.1:4183'],
  ])
    for (const mage of ['Wanderer', 'Fire', 'Lightning', 'Wizard']) {
      const p = await browser.newPage({
        viewport: { width: 844, height: 390 },
        hasTouch: true,
        isMobile: true,
      });
      p.on('pageerror', (e) => errors.push(e.message));
      await p.addInitScript(() => localStorage.setItem('sorcerift.coachDone', 'true'));
      await p.route(/Arena(?:-[^/]+)?\.(?:ts|js)(?:\?.*)?$/, async (route) => {
        const r = await route.fetch();
        let body = (await r.text()).replace(
          /super\(["']arena["']\)/,
          (m) => m + ';window.__hitScene=this',
        );
        const fixture =
          'this.player.body.reset(1970,1120);this.player.setVelocity(0,0);this.cameras.main.centerOn(1970,975);';
        if (
          body.includes('this.resetPlayer(),this.resetSession(),this.setPaused(!1),this.resize()')
        )
          body = body.replace(
            'this.resetPlayer(),this.resetSession(),this.setPaused(!1),this.resize()',
            (m) => m + ',' + fixture.replaceAll(';', ',').replace(/,$/, ''),
          );
        else
          body = body.replace(
            /this.resetPlayer\(\);\s*this.resetSession\(\);\s*this.setPaused\(false\);\s*this.resize\(\);/,
            (m) => m + fixture,
          );
        await route.fulfill({ response: r, body });
      });
      await p.goto(base);
      await p.getByRole('button', { name: 'Practice', exact: true }).click();
      await p.getByRole('button', { name: 'Training', exact: true }).click();
      await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
      await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
      await p.waitForFunction(
        () => window.__hitScene?.activePractice && Math.abs(window.__hitScene.player.x - 1970) < 2,
      );
      await p.getByRole('button', { name: 'Pause practice', exact: true }).click();
      await p.getByRole('checkbox', { name: /Three-target drill/ }).check();
      await p.getByRole('button', { name: 'RESUME EXPLORATION', exact: true }).click();
      await p.waitForTimeout(300);
      const point = await p.evaluate(() => {
        const s = window.__hitScene,
          t = s.combat.targets[0],
          c = s.cameras.main;
        return {
          x: (t.x + t.width / 2 - c.worldView.x) * c.zoom,
          y: (t.y + 25 - c.worldView.y) * c.zoom,
        };
      });
      await p.mouse.move(point.x, point.y);
      await p.locator('canvas').focus();
      await p.evaluate(() => {
        const s = window.__hitScene,
          c = s.combat;
        window.__hitTrace = {
          event: null,
          request: null,
          launch: null,
          damage: null,
          feedback: null,
          speed: c.profile.speed,
          damageValue: c.profile.damage,
          intervalMs: c.profile.intervalMs,
        };
        const r = window.__hitTrace;
        window.addEventListener(
          'keydown',
          (e) => {
            if (e.code === 'KeyF') r.event = performance.now();
          },
          true,
        );
        const request = c.request;
        c.request = function (...a) {
          const at = performance.now(),
            v = request.apply(this, a);
          if (v) r.request = at;
          return v;
        };
        const advance = c.advance;
        c.advance = function (...a) {
          const before = this.shots;
          const v = advance.apply(this, a);
          if (this.shots > before && r.launch === null) r.launch = performance.now();
          return v;
        };
        const damage = c.damage;
        c.damage = function (t, ...args) {
          const before = t.health,
            at = performance.now(),
            v = damage.call(this, t, ...args);
          if (t.health < before && r.damage === null) r.damage = at;
          return v;
        };
        const emit = s.feedback.emit;
        s.feedback.emit = function (...a) {
          const v = emit.apply(this, a);
          if (a[0] === 'hit' && r.feedback === null) r.feedback = performance.now();
          return v;
        };
      });
      await p.keyboard.press('f');
      await p.waitForFunction(() => window.__hitTrace.feedback !== null);
      const trace = await p.evaluate(() => window.__hitTrace);
      for (const key of ['event', 'request', 'launch', 'damage', 'feedback'])
        assert.equal(typeof trace[key], 'number', key);
      records.push({
        version,
        mage,
        ...trace,
        eventToRequest: trace.request - trace.event,
        requestToLaunch: trace.launch - trace.request,
        launchToDamage: trace.damage - trace.launch,
        damageToFeedback: trace.feedback - trace.damage,
        eventToHit: trace.damage - trace.event,
      });
      console.log('PASS timed hit', version, mage, JSON.stringify(records.at(-1)));
      await p.screenshot({ path: out + '/' + version + '-' + mage.toLowerCase() + '-hit.png' });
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
          'Same stationary drill target, Mage, phone viewport and courtyard starting-position fixture in preserved production build and updated build. Real keyboard cast, swept collision, actual HP damage and HIT feedback. No health/hit/projectile mutation.',
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
