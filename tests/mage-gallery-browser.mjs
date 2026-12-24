// Real UI input and observable state only; no Phaser or network state mutation.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:5173',
  qa = path.resolve(process.env.STRIKE_QA_ROOT || '../../work/mages-redesign/qa');
mkdirSync(qa, { recursive: true });
const manifest = JSON.parse(readFileSync('public/art/mages/manifest.json', 'utf8'));
const mages = [
  ['Wanderer', 'Arcane Bolt', 'Phase Shift'],
  ['Fire', 'Fireball', 'Meteor Fall'],
  ['Lightning', 'Lightning Bolt', 'Storm Chain'],
  ['Wizard', 'Piercing Comet', 'Mystic Prison'],
];
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  passes = [],
  errors = [],
  evidence = [];
let current;
const pass = (s) => {
  passes.push(s);
  console.log('PASS ' + s);
};
const open = async (width, height, mobile) => {
  const p = (current = await browser.newPage({
    viewport: { width, height },
    hasTouch: mobile,
    isMobile: mobile,
  }));
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + '/?screen=mages');
  await p.locator('.mage-gallery').waitFor();
  await p.locator('.sorcerift-loading').waitFor({ state: 'hidden' });
  return p;
};
const activate = async (p, locator, mobile) => (mobile ? locator.tap() : locator.click());
const overlap = (a, b) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;
try {
  for (const [label, width, height, mobile] of [
    ['desktop', 1440, 900, false],
    ['large-desktop', 1920, 1080, false],
    ['small-desktop', 1280, 720, false],
    ['ultrawide', 2560, 1080, false],
    ['tablet', 1024, 768, true],
    ['tablet-portrait', 768, 1024, true],
    ['landscape', 844, 390, true],
    ['landscape-phone', 667, 375, true],
    ['large-landscape', 932, 430, true],
    ['safe-landscape', 844, 390, true],
    ['small-landscape', 568, 320, true],
    ['portrait', 390, 844, true],
    ['small-phone', 320, 568, true],
  ]) {
    const p = await open(width, height, mobile),
      portrait = height > width;
    if (label === 'safe-landscape')
      await p.addStyleTag({ content: ':root{--home-safe-left:44px;--home-safe-right:44px}' });
    assert.equal(await p.locator('.mage-gallery-card').count(), 4);
    assert.deepEqual(await p.locator('.home-nav button').allTextContents(), [
      'Play',
      'Mages',
      'Arenas',
      'Guide',
    ]);
    assert.equal(await p.locator('.home-nav button[aria-current=page]').innerText(), 'Mages');
    assert.deepEqual(
      await p
        .locator('.home-utilities button')
        .evaluateAll((es) => es.map((e) => e.getAttribute('aria-label'))),
      ['Settings', 'Enable sound', 'Enter fullscreen'],
    );
    assert.equal(await p.locator('#mage-gallery-title').innerText(), 'MAGES');
    assert.equal(
      await p.locator('.mage-gallery-heading p').innerText(),
      'Choose your mage and master their arcane power.',
    );
    assert.doesNotMatch(
      await p.locator('.mage-gallery').innerText(),
      /Brawler|Ranger|Magebinder|\bXP\b|\bLevel\b|\bRank\b|\bCurrency\b/i,
    );
    for (const [name, basic, signature] of mages) {
      const id = name.toLowerCase();
      await activate(p, p.getByRole('button', { name: 'Select ' + name, exact: true }), mobile);
      assert.equal(await p.locator('.mage-gallery-card[aria-pressed=true]').count(), 1);
      assert.equal(
        await p
          .getByRole('button', { name: 'Select ' + name, exact: true })
          .getAttribute('aria-pressed'),
        'true',
      );
      assert.equal(await p.locator('.mage-info-card h2').textContent(), name);
      assert.equal(await p.locator('.mage-basic h3').innerText(), basic);
      assert.equal(await p.locator('.mage-signature h3').innerText(), signature);
      assert.equal(
        await p.locator('.mage-selected').getAttribute('aria-label'),
        name + ' selected',
      );
      assert.equal(await p.locator('.mage-selected').isDisabled(), true);
      assert.equal(await p.evaluate(() => localStorage.getItem('strike.character')), id);
      const native = manifest.characters.find((c) => c.id === id),
        style = await p
          .locator('.mage-gallery-hero .mage-portrait')
          .evaluate((e) => ({
            image: e.style.backgroundImage,
            size: e.style.backgroundSize,
            frames: e.style.getPropertyValue('--idle-frames'),
            duration: e.style.getPropertyValue('--idle-duration'),
            animation: getComputedStyle(e).animationName,
          }));
      assert.ok(style.image.includes(native.animations.idle.path));
      assert.equal(Number(style.frames), native.animations.idle.sheetFrames);
      assert.equal(style.animation, 'mage-idle');
      assert.equal(
        style.duration,
        native.animations.idle.sheetFrames / native.animations.idle.fps + 's',
      );
      assert.equal((await p.request.get(base + '/' + native.animations.idle.path)).status(), 200);
      if (width > height && height <= 600) {
        const fit = await p
          .locator('.mage-info-card')
          .evaluate((e) => ({ height: e.clientHeight, content: e.scrollHeight, top: e.scrollTop }));
        assert.ok(
          fit.content <= fit.height + 1,
          label + '/' + name + ' abilities must fit without scrolling',
        );
        assert.equal(fit.top, 0);
      }
      if (label === 'desktop' || label === 'landscape') {
        await p.screenshot({ path: path.join(qa, label + '-' + id + '.png') });
      }
    }
    // Every selection and navigation control stays accessible at 48px or larger.
    if (portrait) await p.locator('.mage-gallery').evaluate((e) => e.scrollTo({ top: 0 }));
    const boxes = await p
      .locator('.home-brand,.home-utilities button,.home-nav button,.mage-gallery-card')
      .evaluateAll((es) =>
        es.map((e) => {
          const b = e.getBoundingClientRect();
          return {
            name: e.getAttribute('aria-label') || e.textContent,
            x: b.x,
            y: b.y,
            w: b.width,
            h: b.height,
          };
        }),
      );
    for (const b of boxes) {
      assert.ok(b.w >= 48 && b.h >= 48, label + ' small touch area ' + JSON.stringify(b));
      assert.ok(
        b.x >= -0.5 && b.y >= -0.5 && b.x + b.w <= width + 0.5 && b.y + b.h <= height + 0.5,
        label + ' clipped control ' + JSON.stringify(b),
      );
    }
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++)
        assert.ok(
          !overlap(boxes[i], boxes[j]),
          label + ' overlap ' + boxes[i].name + ' / ' + boxes[j].name,
        );
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    // Ability copy remains reachable on portrait; landscape is already fully visible.
    await p.locator('.mage-signature').scrollIntoViewIfNeeded();
    assert.equal(
      await p.locator('.mage-signature').evaluate((e) => {
        const r = e.getBoundingClientRect(),
          p = e.closest('.mage-info-card').getBoundingClientRect();
        return r.top >= Math.max(0, p.top) - 1 && r.bottom <= Math.min(innerHeight, p.bottom) + 1;
      }),
      true,
      label + ' signature content accessible',
    );
    if (label === 'landscape' || label === 'small-landscape')
      await p.screenshot({ path: path.join(qa, label + '-abilities.png') });
    await p.locator('.mage-selected').scrollIntoViewIfNeeded();
    assert.equal(await p.locator('.mage-selected').isVisible(), true);
    if (portrait) await p.locator('.mage-gallery').evaluate((e) => e.scrollTo({ top: 0 }));
    else await p.locator('.mage-info-card').evaluate((e) => e.scrollTo({ top: 0 }));
    await p.screenshot({ path: path.join(qa, label + '-layout.png') });
    evidence.push({ label, width, height, mobile, boxes });
    pass(
      label +
        ': four canonical selections, native idle sheets, correct spells, accessible information, 48px controls, no overlap/overflow',
    );
    await p.close();
  }
  for (const mobile of [false, true]) {
    const label = mobile ? 'mobile' : 'desktop',
      p = await open(mobile ? 844 : 1440, mobile ? 390 : 900, mobile);
    for (const [name] of mages) {
      const id = name.toLowerCase();
      await activate(p, p.getByRole('button', { name: 'Select ' + name, exact: true }), mobile);
      await activate(p, p.getByRole('button', { name: 'Play', exact: true }), mobile);
      await p.locator('.home-practice:enabled').waitFor();
      assert.match(await p.locator('.home-profile').innerText(), new RegExp(name, 'i'));
      await activate(p, p.getByRole('button', { name: 'Practice', exact: true }), mobile);
      assert.equal(
        await p
          .getByRole('button', { name: 'Select ' + name, exact: true })
          .getAttribute('aria-pressed'),
        'true',
      );
      await activate(p, p.getByRole('button', { name: 'START PRACTICE', exact: true }), mobile);
      await p.locator('.game-host[data-grounded=true]').waitFor();
      assert.equal(await p.locator('.game-host').getAttribute('data-character-id'), id);
      assert.equal(await p.locator('.game-host').getAttribute('data-health'), '100');
      if (mobile) {
        const cdp = await p.context().newCDPSession(p),
          r = await p.locator('.aim-stick').boundingBox(),
          point = {
            x: r.x + r.width / 2 + 30,
            y: r.y + r.height / 2,
            id: 2,
            radiusX: 4,
            radiusY: 4,
            force: 1,
          };
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ ...point, x: r.x + r.width / 2 }],
        });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
        await p.waitForFunction(
          () => Number(document.querySelector('.game-host').dataset.shots) > 0,
        );
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
      } else {
        await p.keyboard.press('f');
        await p.waitForFunction(
          () => Number(document.querySelector('.game-host').dataset.shots) > 0,
        );
      }
      await activate(p, p.getByRole('button', { name: 'Pause practice', exact: true }), mobile);
      await activate(p, p.getByRole('button', { name: 'Return to menu', exact: true }), mobile);
      await p.locator('.home-practice:enabled').waitFor();
      await activate(p, p.getByRole('button', { name: 'Quick Match', exact: true }), mobile);
      assert.equal(
        await p
          .getByRole('button', { name: 'Choose ' + name, exact: true })
          .getAttribute('aria-pressed'),
        'true',
      );
      await p.getByLabel('Player name').fill('Gallery ' + id);
      await activate(p, p.getByRole('button', { name: 'Quick Match', exact: true }), mobile);
      await p.locator('.room-code').waitFor();
      assert.match(
        await p.locator('.online-player-list li').filter({ hasText: '(you)' }).innerText(),
        new RegExp(name),
      );
      await activate(p, p.getByRole('button', { name: 'Leave Room', exact: true }), mobile);
      await activate(p, p.getByRole('button', { name: 'Back to Practice', exact: true }), mobile);
      await p.locator('.home-practice:enabled').waitFor();
      await activate(p, p.getByRole('button', { name: 'Mages', exact: true }), mobile);
      assert.equal(
        await p
          .getByRole('button', { name: 'Select ' + name, exact: true })
          .getAttribute('aria-pressed'),
        'true',
      );
      pass(
        label +
          '/' +
          name +
          ': gallery selection spawns and fires in real Practice and reaches actual WebSocket Quick Match lobby',
      );
    }
    await p.getByRole('button', { name: 'Select Fire', exact: true }).focus();
    await p.keyboard.press('Enter');
    assert.equal(
      await p
        .getByRole('button', { name: 'Select Fire', exact: true })
        .getAttribute('aria-pressed'),
      'true',
    );
    await activate(p, p.getByRole('button', { name: 'Mages', exact: true }), mobile);
    assert.equal(
      await p
        .getByRole('button', { name: 'Select Fire', exact: true })
        .evaluate((e) => e === document.activeElement),
      true,
    );
    const sprite = p.locator('.mage-gallery-hero .mage-portrait'),
      before = await sprite.evaluate((e) => getComputedStyle(e).backgroundPosition);
    await p.waitForTimeout(260);
    assert.notEqual(await sprite.evaluate((e) => getComputedStyle(e).backgroundPosition), before);
    await activate(p, p.getByRole('button', { name: 'Settings', exact: true }), mobile);
    await p.getByRole('checkbox', { name: 'Reduced motion' }).check();
    await activate(p, p.getByRole('button', { name: 'Close dialog', exact: true }), mobile);
    assert.equal(await sprite.evaluate((e) => getComputedStyle(e).animationName), 'none');
    await activate(p, p.getByRole('button', { name: 'Enable sound', exact: true }), mobile);
    await p.getByRole('button', { name: 'Mute sound', exact: true }).waitFor();
    assert.equal(await p.evaluate(() => localStorage.getItem('sorcerift.soundMuted')), 'false');
    await activate(p, p.getByRole('button', { name: 'Mute sound', exact: true }), mobile);
    await activate(p, p.getByRole('button', { name: 'Enter fullscreen', exact: true }), mobile);
    await p.waitForFunction(() => !!document.fullscreenElement);
    await activate(p, p.getByRole('button', { name: 'Exit fullscreen', exact: true }), mobile);
    await p.waitForFunction(() => !document.fullscreenElement);
    await activate(p, p.getByRole('button', { name: 'Guide', exact: true }), mobile);
    await p.locator('.guide-screen').waitFor();
    await p.keyboard.press('Escape');
    await p.locator('.guide-screen').waitFor({ state: 'hidden' });
    assert.equal(
      await p
        .getByRole('button', { name: 'Guide', exact: true })
        .evaluate((e) => e === document.activeElement),
      true,
    );
    await activate(p, p.getByRole('button', { name: 'Arenas', exact: true }), mobile);
    await activate(
      p,
      p.getByRole('button', { name: 'Select Rune Marsh arena', exact: true }),
      mobile,
    );
    await activate(p, p.getByRole('button', { name: 'Play', exact: true }), mobile);
    assert.equal(await p.evaluate(() => localStorage.getItem('strike.map')), 'marsh');
    await activate(p, p.getByRole('button', { name: 'Mages', exact: true }), mobile);
    await p.reload();
    assert.equal(
      await p
        .getByRole('button', { name: 'Select Fire', exact: true })
        .getAttribute('aria-pressed'),
      'true',
    );
    assert.equal(await p.evaluate(() => localStorage.getItem('strike.map')), 'marsh');
    pass(
      label +
        ': keyboard selection/focus, actual idle animation, reduced motion, shared Settings/sound/fullscreen, Guide, Arenas and reload persistence',
    );
    await p.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    path.join(qa, 'results.json'),
    JSON.stringify(
      {
        base,
        passes,
        evidence,
        errors,
        scope:
          'Real UI actions, native Chrome multi-touch, actual local Worker matchmaking; no state writes or mocked transport',
      },
      null,
      2,
    ),
  );
} catch (error) {
  if (current && !current.isClosed())
    await current.screenshot({ path: path.join(qa, 'failure.png') }).catch(() => {});
  throw error;
} finally {
  await browser.close();
}
