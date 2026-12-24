import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PROFILES } from '../src/game/combatProfiles.ts';
import { platformsFor } from '../src/game/config.ts';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:5173',
  qa = path.resolve(process.env.STRIKE_QA_ROOT || '../../work/guide-redesign/qa');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  passes = [],
  errors = [],
  evidence = [];
let current;
const mages = ['Wanderer', 'Fire', 'Lightning', 'Wizard'],
  steps = ['move', 'cast', 'mages', 'survive'];
const pass = (s) => {
  passes.push(s);
  console.log('PASS ' + s);
};
const open = async (width, height, mobile, url = '/?screen=guide') => {
  const p = (current = await browser.newPage({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
  }));
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + url);
  await p.locator('.sorcerift-loading').waitFor({ state: 'hidden' });
  return p;
};
const overlap = (a, b) =>
  Math.min(a.right, b.right) - Math.max(a.x, b.x) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 0.5;
async function fit(p, label, portrait) {
  const s = await p.locator('.guide-screen').evaluate((root) => {
    const rect = (e) => {
        const r = e.getBoundingClientRect();
        return {
          x: r.x,
          y: r.y,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        };
      },
      visible = (e) => e.getBoundingClientRect().width && getComputedStyle(e).display !== 'none';
    return {
      width: innerWidth,
      height: innerHeight,
      overflow: document.documentElement.scrollWidth > innerWidth,
      controls: [
        ...document.querySelectorAll('.home-brand,.home-utilities button,.guide-screen button'),
      ]
        .filter(visible)
        .map((e) => ({ ...rect(e), name: e.getAttribute('aria-label') || e.textContent })),
      text: [...root.querySelectorAll('.guide-cue h2,.guide-cue p')].map((e) => ({
        ...rect(e),
        text: e.textContent,
        scrollWidth: e.scrollWidth,
        clientWidth: e.clientWidth,
        card: rect(e.closest('article')),
      })),
      cards: [...root.querySelectorAll('.guide-cue')].map(rect),
      panel: rect(root.querySelector('.guide-content')),
      footer: rect(root.querySelector('.guide-footer')),
    };
  });
  assert.equal(s.overflow, false, label + ' page overflow');
  assert.equal(s.cards.length, 2);
  for (const t of s.text) {
    assert.ok(t.width > 0 && t.height > 0);
    assert.ok(
      t.x >= t.card.x - 0.5 &&
        t.right <= t.card.right + 0.5 &&
        t.y >= t.card.y - 0.5 &&
        t.bottom <= t.card.bottom + 0.5 &&
        t.scrollWidth <= t.clientWidth + 1,
      label + ' clipped text ' + JSON.stringify(t),
    );
    if (!portrait) assert.ok(t.y >= 0 && t.bottom <= s.height, label + ' offscreen text');
  }
  for (const c of s.controls) {
    assert.ok(
      c.width >= 47.5 && c.height >= 47.5,
      label + ' undersized control ' + JSON.stringify(c),
    );
    if (!portrait)
      assert.ok(
        c.x >= -0.5 && c.right <= s.width + 0.5 && c.y >= -0.5 && c.bottom <= s.height + 0.5,
        label + ' clipped control ' + JSON.stringify(c),
      );
  }
  if (!portrait) {
    for (let i = 0; i < s.controls.length; i++)
      for (let j = i + 1; j < s.controls.length; j++)
        assert.ok(
          !overlap(s.controls[i], s.controls[j]),
          label + ' overlapping ' + s.controls[i].name + '/' + s.controls[j].name,
        );
    for (const c of s.cards)
      assert.ok(
        c.bottom <= s.footer.y + 0.5 && c.y >= s.panel.y - 0.5,
        label + ' footer covers lesson',
      );
  }
  return s;
}
try {
  for (const [label, width, height, mobile, inset] of [
    ['desktop', 1440, 900, false, 0],
    ['small-desktop', 1280, 720, false, 0],
    ['large-desktop', 1920, 1080, false, 0],
    ['ultrawide', 2560, 1080, false, 0],
    ['tablet', 1024, 768, true, 0],
    ['landscape', 844, 390, true, 0],
    ['landscape-phone', 667, 375, true, 0],
    ['small-landscape', 568, 320, true, 0],
    ['short-landscape', 844, 320, true, 0],
    ['wide-landscape', 932, 430, true, 0],
    ['safe-landscape', 844, 390, true, 44],
    ['small-safe-landscape', 568, 320, true, 44],
    ['portrait', 390, 844, true, 0],
    ['small-phone', 320, 568, true, 0],
  ]) {
    const p = await open(width, height, mobile),
      portrait = height > width;
    if (inset)
      await p.addStyleTag({ content: ':root{--home-safe-left:44px;--home-safe-right:44px}' });
    assert.equal(await p.locator('.home-nav [aria-current=page]').innerText(), 'Guide');
    assert.equal(await p.locator('.home-utilities button').count(), 3);
    assert.equal(await p.getByRole('tab').count(), 4);
    const states = [];
    const touchLandscape = !portrait && (mobile || width <= 900);
    if (touchLandscape)
      assert.equal(
        await p.getByRole('button', { name: 'Keyboard controls', exact: true }).count(),
        0,
      );
    for (const mode of touchLandscape ? ['Touch'] : ['Touch', 'Keyboard']) {
      if (!touchLandscape)
        await p.getByRole('button', { name: mode + ' controls', exact: true }).click();
      for (const step of steps) {
        await p.locator('#guide-tab-' + step).click();
        assert.equal(await p.locator('#guide-tab-' + step).getAttribute('aria-selected'), 'true');
        assert.equal(await p.getByRole('tabpanel').count(), 1);
        if (step === 'move')
          assert.match(
            await p.locator('#guide-panel').innerText(),
            mode === 'Touch' ? /left stick/ : /A \/ D/,
          );
        if (step === 'cast')
          assert.match(
            await p.locator('#guide-panel').innerText(),
            mode === 'Touch' ? /outer ring cancels/ : /Hold Q, aim, release Q/,
          );
        if (step === 'mages')
          for (const name of mages) {
            const id = name.toLowerCase();
            await p.getByRole('button', { name: 'Learn about ' + name, exact: true }).click();
            assert.equal(await p.locator('.guide-basic-cue h2').innerText(), PROFILES[id].name);
            assert.equal(
              await p.locator('.guide-signature-cue h2>span').textContent(),
              PROFILES[id].ability,
            );
            assert.equal(
              await p.locator('.guide-cooldown').textContent(),
              PROFILES[id].cooldownMs / 1000 + 's',
            );
            assert.equal(
              await p.evaluate(() => localStorage.getItem('strike.character')),
              'wanderer',
            );
            states.push({
              mode,
              step,
              mage: id,
              layout: await fit(p, label + '/' + mode + '/' + id, portrait),
            });
            if ((label === 'desktop' || label === 'landscape') && mode === 'Touch')
              await p.screenshot({ path: path.join(qa, label + '-' + id + '.png') });
          }
        else
          states.push({
            mode,
            step,
            layout: await fit(p, label + '/' + mode + '/' + step, portrait),
          });
        if (step === 'survive') {
          assert.match(await p.locator('#guide-panel').innerText(), /4s safe/);
          assert.match(await p.locator('#guide-panel').innerText(), /25s reset/);
        }
        if (
          (label === 'desktop' || label === 'landscape' || label === 'small-landscape') &&
          mode === 'Touch'
        )
          await p.screenshot({ path: path.join(qa, label + '-' + step + '.png') });
      }
    }
    evidence.push({ label, width, height, inset, states });
    pass(
      label +
        ': four short lessons, input-appropriate instructions, every Mage profile, complete readable cards, 48px controls and no landscape scrolling/overlap',
    );
    await p.close();
  }
  for (const mobile of [false, true]) {
    const p = await open(mobile ? 844 : 1440, mobile ? 390 : 900, mobile, '/'),
      label = mobile ? 'mobile' : 'desktop';
    for (const origin of ['Play', 'Mages', 'Arenas']) {
      if (origin !== 'Play') await p.getByRole('button', { name: origin, exact: true }).click();
      await p.getByRole('button', { name: 'Guide', exact: true }).click();
      await p.locator('.guide-screen').waitFor();
      await p.keyboard.press('Escape');
      await p.locator('.guide-screen').waitFor({ state: 'hidden' });
      assert.equal(
        await p
          .getByRole('button', { name: 'Guide', exact: true })
          .evaluate((e) => e === document.activeElement),
        true,
      );
      if (origin !== 'Play') await p.getByRole('button', { name: 'Play', exact: true }).click();
    }
    pass(
      label +
        ': Guide opens from Home/Mages/Arenas and Escape restores the original screen and focus',
    );
    await p.getByRole('button', { name: 'Guide', exact: true }).click();
    await p.locator('#guide-tab-move').focus();
    await p.keyboard.press('ArrowRight');
    assert.equal(await p.locator('#guide-tab-cast').getAttribute('aria-selected'), 'true');
    await p.keyboard.press('End');
    assert.equal(await p.locator('#guide-tab-survive').getAttribute('aria-selected'), 'true');
    await p.keyboard.press('Home');
    assert.equal(await p.locator('#guide-tab-move').getAttribute('aria-selected'), 'true');
    await p.getByRole('button', { name: 'Next lesson', exact: true }).click();
    assert.equal(await p.locator('#guide-tab-cast').getAttribute('aria-selected'), 'true');
    await p.locator('.guide-previous').click();
    assert.equal(await p.locator('#guide-tab-move').getAttribute('aria-selected'), 'true');
    await p.getByRole('button', { name: 'Credits', exact: true }).click();
    assert.match(await p.getByRole('dialog').innerText(), /CraftPix/);
    await p.keyboard.press('Escape');
    await p.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.equal(await p.locator('.guide-screen').count(), 1);
    assert.equal(
      await p
        .getByRole('button', { name: 'Credits', exact: true })
        .evaluate((e) => e === document.activeElement),
      true,
    );
    if (!mobile) await p.getByRole('button', { name: 'Touch controls', exact: true }).click();
    await p.getByRole('button', { name: 'Settings', exact: true }).click();
    await p.getByRole('tab', { name: 'Motion', exact: true }).click();
    await p.getByRole('checkbox', { name: 'Reduced motion' }).check();
    await p.keyboard.press('Escape');
    await p.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.equal(await p.locator('.guide-screen').count(), 1);
    assert.equal(
      await p.locator('.guide-stick-thumb').evaluate((e) => getComputedStyle(e).animationName),
      'none',
    );
    const mute = p.getByRole('button', { name: 'Mute sound', exact: true });
    if (await mute.isVisible()) await mute.click();
    await p.getByRole('button', { name: 'Enable sound', exact: true }).click();
    await p.getByRole('button', { name: 'Mute sound', exact: true }).waitFor();
    await p.getByRole('button', { name: 'Mute sound', exact: true }).click();
    await p.getByRole('button', { name: 'Enter fullscreen', exact: true }).click();
    await p.waitForFunction(() => !!document.fullscreenElement);
    await p.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
    await p.waitForFunction(() => !document.fullscreenElement);
    pass(
      label +
        ': keyboard tabs, Next/Back, Credits, Settings, reduced motion, sound and real fullscreen work',
    );
    for (const name of mages) {
      await p.locator('#guide-tab-mages').click();
      await p.getByRole('button', { name: 'Learn about ' + name, exact: true }).click();
      await p.locator('#guide-tab-survive').click();
      await p.getByRole('button', { name: `Try ${name} in Practice`, exact: true }).click();
      await p.getByRole('button', { name: 'Training', exact: true }).click();
      assert.equal(
        await p
          .getByRole('button', { name: 'Select ' + name, exact: true })
          .getAttribute('aria-pressed'),
        'true',
      );
      await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
      await p.waitForFunction(
        (id) =>
          document.querySelector('.game-host')?.dataset.characterId === id &&
          document.querySelector('.game-host')?.dataset.grounded === 'true',
        name.toLowerCase(),
      );
      const host = p.locator('.game-host');
      assert.equal(await host.getAttribute('data-health'), '100');
      assert.equal(
        await host.getAttribute('data-platform-count'),
        String(platformsFor('skywood').length),
      );
      const x = Number(await host.getAttribute('data-player-x'));
      await p.keyboard.down('d');
      await p.waitForTimeout(350);
      await p.keyboard.up('d');
      assert.ok(Number(await host.getAttribute('data-player-x')) > x + 25);
      await p.keyboard.press('Space');
      await p.waitForTimeout(90);
      await p.keyboard.press('Space');
      await p.waitForFunction(
        () => document.querySelector('.game-host').dataset.jumpsRemaining === '0',
      );
      await p.keyboard.press('f');
      await p.waitForFunction(() => Number(document.querySelector('.game-host').dataset.shots) > 0);
      await p.getByRole('button', { name: 'Pause practice', exact: true }).click();
      await p.getByRole('button', { name: 'Return to menu', exact: true }).click();
      await p.getByRole('button', { name: 'Guide', exact: true }).click();
      pass(
        label +
          '/' +
          name +
          ': explicit Try action selects the learned Mage; real Practice movement, double jump, cast and return work',
      );
    }
    await p.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    path.join(qa, 'results.json'),
    JSON.stringify({ base, passes, evidence, errors }, null, 2),
  );
} catch (error) {
  if (current && !current.isClosed())
    await current.screenshot({ path: path.join(qa, 'failure.png') }).catch(() => {});
  throw error;
} finally {
  await browser.close();
}
