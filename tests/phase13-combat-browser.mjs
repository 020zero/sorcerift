import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { state } from './arena-navigation.mjs';
import { PROFILES } from '../src/game/combatProfiles.ts';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4183',
  out = process.env.STRIKE_QA_ROOT || '../../work/phase13/combat';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  records = [],
  errors = [];
let current;
try {
  for (const [index, mage] of ['Wanderer', 'Fire', 'Lightning', 'Wizard'].entries()) {
    const p = (current = await browser.newPage({
      viewport: index % 2 ? { width: 1440, height: 900 } : { width: 844, height: 390 },
      hasTouch: index % 2 === 0,
      isMobile: index % 2 === 0,
    }));
    p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(() => localStorage.setItem('sorcerift.coachDone', 'true'));
    await p.route(/\/src\/game\/Arena.ts(?:\?.*)?$/, async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        /this.resetPlayer\(\);\s*this.resetSession\(\);\s*this.setPaused\(false\);\s*this.resize\(\);/,
        (m) =>
          m +
          'this.player.body.reset(1970,1120);this.player.setVelocity(0,0);this.cameras.main.centerOn(1970,975);',
      );
      await route.fulfill({ response, body });
    });
    await p.goto(base);
    await p.getByRole('button', { name: 'Practice', exact: true }).click();
    await p.getByRole('button', { name: 'Training', exact: true }).click();
    await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
    await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
    await p.locator('.game-host[data-grounded=true]').waitFor();
    await p.getByRole('button', { name: 'Pause practice', exact: true }).click();
    await p.getByRole('checkbox', { name: /Three-target drill/ }).check();
    await p.getByRole('button', { name: 'RESUME EXPLORATION', exact: true }).click();
    await p.locator('canvas').focus();
    await p.waitForFunction(() => document.querySelector('.game-host').dataset.platformId === 'C0');
    const before = await state(p),
      a = JSON.parse(before.targetsJson)[0],
      profile = PROFILES[mage.toLowerCase()];
    const aim = async (point) => {
      const s = await state(p);
      await p.mouse.move(
        (point.x - Number(s.viewX)) * Number(s.zoom),
        (point.y - Number(s.viewY)) * Number(s.zoom),
      );
      await p.waitForTimeout(80);
    };
    await aim({ x: a.x + a.width / 2, y: a.y + 25 });
    await p.keyboard.press('f');
    await p.waitForFunction(
      (hp) => Number(document.querySelector('.game-host').dataset.targetHealth) === hp,
      100 - profile.damage,
    );
    if (mage === 'Wizard')
      await p.waitForFunction(
        () => Number(document.querySelector('.game-host').dataset.basicHits) === 2,
      );
    const after = await state(p);
    assert.equal(Number(after.basicHits), mage === 'Wizard' ? 2 : 1);
    assert.equal(Number(after.shots), 1);
    if (mage === 'Wizard')
      assert.deepEqual(
        JSON.parse(after.targetsJson).map((t) => t.health),
        [78, 78, 100],
      );
    await p.screenshot({ path: out + '/' + mage.toLowerCase() + '-basic-hit.png' });
    await p.waitForFunction(
      () => document.querySelector('.game-host').dataset.castPhase === 'ready',
    );
    const dest =
      mage === 'Wanderer'
        ? { x: 2070, y: 1120 }
        : mage === 'Lightning'
          ? { x: a.x + a.width / 2, y: a.y + 25 }
          : { x: a.x + a.width / 2, y: 1120 };
    await aim(dest);
    await p.keyboard.down('q');
    await p.waitForFunction(
      () => document.querySelector('.game-host').dataset.targetingValid === 'true',
    );
    await p.screenshot({ path: out + '/' + mage.toLowerCase() + '-signature-preview.png' });
    await p.keyboard.up('q');
    await p.waitForFunction(
      () => document.querySelector('.game-host').dataset.abilityCasts === '1',
    );
    const result = {
      Wanderer: 'PHASED',
      Fire: 'METEOR IMPACT',
      Lightning: 'CHAIN STRIKE',
      Wizard: 'FIELD PLACED',
    }[mage];
    await p.waitForFunction(
      (r) => document.querySelector('.game-host').dataset.abilityResult === r,
      result,
    );
    if (mage === 'Lightning') await p.waitForTimeout(350);
    if (mage === 'Wizard') await p.waitForTimeout(3600);
    const final = await state(p),
      health = JSON.parse(final.targetsJson).map((t) => t.health);
    if (mage === 'Fire') assert.deepEqual(health, [29, 55, 100]);
    if (mage === 'Lightning') assert.deepEqual(health, [50, 78, 86]);
    if (mage === 'Wizard') assert.deepEqual(health, [58, 58, 100]);
    if (mage === 'Wanderer') assert.ok(Math.abs(Number(final.playerX) - 2070) < 3);
    assert.ok(Number(final.abilityCooldownMs) > 0);
    await p.keyboard.press('q');
    assert.equal((await state(p)).abilityCasts, '1');
    await p.screenshot({ path: out + '/' + mage.toLowerCase() + '-signature-result.png' });
    records.push({
      mage,
      basicDamage: profile.damage,
      health,
      ability: profile.ability,
      cooldownMs: profile.cooldownMs,
    });
    console.log('PASS real combat ' + mage + ': exact basic damage and ' + profile.ability);
    await p.close();
    current = null;
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        records,
        errors,
        scope:
          'Actual keyboard/mouse and public Practice drill switches. Test-only courtyard starting-position fixture avoids obsolete navigation graph paths; no target HP, cooldown, spell or damage mutation. Movement/double jump independently covered by the full arena matrix and native-touch suite.',
      },
      null,
      2,
    ),
  );
} catch (e) {
  if (current) {
    console.log('STATE', await state(current));
    await current.screenshot({ path: out + '/failure.png' });
  }
  throw e;
} finally {
  await browser.close();
}
