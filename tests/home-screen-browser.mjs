import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:5173',
  qa = path.resolve(process.env.STRIKE_QA_ROOT || '../../work/home-redesign/qa');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  passes = [],
  errors = [],
  evidence = [];
const pass = (s) => {
  passes.push(s);
  console.log('PASS ' + s);
};
let current;
const overlap = (a, b) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;
const ready = async (p) => {
  await p.locator('.home-practice:enabled').waitFor();
  await p.locator('.sorcerift-loading').waitFor({ state: 'hidden' });
};
const page = async (width = 1440, height = 900, mobile = false) => {
  const p = (current = await browser.newPage({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
  }));
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
};
try {
  for (const [name, width, height, mobile] of [
    ['desktop', 1440, 900, false],
    ['large-desktop', 1920, 1080, false],
    ['small-desktop', 1280, 720, false],
    ['ultrawide', 2560, 1080, false],
    ['tablet', 1024, 768, true],
    ['large-landscape', 932, 430, true],
    ['landscape', 844, 390, true],
    ['small-landscape', 568, 320, true],
    ['portrait', 390, 844, true],
    ['small-phone', 320, 568, true],
  ]) {
    const p = await page(width, height, mobile);
    await p.goto(base);
    await ready(p);
    await p.waitForTimeout(100);
    const utilities = p.locator('.home-utilities button');
    assert.equal(await utilities.count(), 3);
    assert.deepEqual(
      await utilities.evaluateAll((es) => es.map((e) => e.getAttribute('aria-label'))),
      ['Settings', 'Enable sound', 'Enter fullscreen'],
    );
    assert.deepEqual(await p.locator('.home-nav button').allTextContents(), [
      'Play',
      'Mages',
      'Arenas',
      'Guide',
    ]);
    assert.equal(await p.locator('.home-mode').count(), 3);
    assert.doesNotMatch(
      await p.locator('.home-screen').innerText(),
      /\bXP\b|\bLv\.|\bLevel\b|\bRank\b|\bCurrency\b/i,
    );
    const boxes = await p
      .locator('.home-nav button,.home-utilities button,.home-mode,.home-profile,.home-brand')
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
      assert.ok(b.w >= 48 && b.h >= 48, name + ' touch area ' + JSON.stringify(b));
      assert.ok(
        b.x >= -0.1 && b.y >= -0.1 && b.x + b.w <= width + 0.5 && b.y + b.h <= height + 0.5,
        name + ' clipped ' + JSON.stringify(b),
      );
    }
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++)
        assert.ok(
          !overlap(boxes[i], boxes[j]),
          name + ' overlap: ' + boxes[i].name + ' / ' + boxes[j].name,
        );
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.equal(
      await p.locator('.home-brand img').evaluate(async (i) => {
        await i.decode();
        const b = i.getBoundingClientRect();
        return Math.abs(b.width / b.height - 3) < 0.01;
      }),
      true,
    );
    await p.getByRole('button', { name: 'Play', exact: true }).click();
    assert.equal(
      await p.locator('.home-quick').evaluate((e) => e === document.activeElement),
      true,
    );
    await p.screenshot({ path: path.join(qa, name + '-home.png') });
    evidence.push({ name, width, height, mobile, boxes });
    pass(
      name +
        ': real home, three ordered utilities, four navigation destinations, mode hierarchy, 48px targets, no overlap/XP/overflow',
    );
    await p.close();
  }
  {
    const p = await page(844, 390, true);
    await p.goto(base);
    await ready(p);
    await p.addStyleTag({ content: ':root{--home-safe-left:44px;--home-safe-right:44px}' });
    const edges = await p
      .locator('.home-nav button,.home-profile,.home-mode,.home-utilities button,.home-brand')
      .evaluateAll((es) =>
        es.map((e) => {
          const b = e.getBoundingClientRect();
          return { x: b.x, right: b.right };
        }),
      );
    for (const edge of edges) assert.ok(edge.x >= 44 && edge.right <= 800.5, JSON.stringify(edge));
    await p.screenshot({ path: path.join(qa, 'landscape-safe-insets.png') });
    pass(
      'Landscape notch margins keep branding, navigation, mode cards and utilities inside safe edges',
    );
    await p.close();
  }
  for (const mobile of [false, true]) {
    const label = mobile ? 'mobile-landscape' : 'desktop',
      p = await page(mobile ? 844 : 1440, mobile ? 390 : 900, mobile);
    await p.goto(base);
    await ready(p);
    for (const mage of ['Wanderer', 'Fire', 'Lightning', 'Wizard']) {
      await p.getByRole('button', { name: 'Mages', exact: true }).click();
      await p.getByRole('button', { name: 'Select ' + mage, exact: true }).click();
      await p.getByRole('button', { name: 'Play', exact: true }).click();
      await ready(p);
      assert.match(await p.locator('.home-profile').innerText(), new RegExp(mage, 'i'));
      assert.equal(
        await p.locator('.home-hero').getAttribute('aria-label'),
        'Selected ' + mage + ' character artwork',
      );
      assert.equal(
        await p.evaluate(() => localStorage.getItem('strike.character')),
        mage.toLowerCase(),
      );
    }
    pass(
      label + ': existing four-Mage selection updates the hero, profile and persisted selection',
    );
    await p.getByRole('button', { name: 'Arenas', exact: true }).click();
    await p.getByRole('button', { name: 'Select Rune Marsh arena', exact: true }).click();
    await p.getByRole('button', { name: 'Play', exact: true }).click();
    assert.equal(await p.evaluate(() => localStorage.getItem('strike.map')), 'marsh');
    pass(label + ': Arenas opens real selection and keeps the chosen arena');
    await p.getByRole('button', { name: 'Guide', exact: true }).click();
    await p.locator('.guide-screen').waitFor();
    assert.equal(await p.locator('#guide-title').innerText(), 'GUIDE');
    await p.keyboard.press('Escape');
    await p.locator('.guide-screen').waitFor({ state: 'hidden' });
    assert.equal(
      await p
        .getByRole('button', { name: 'Guide', exact: true })
        .evaluate((e) => e === document.activeElement),
      true,
    );
    pass(label + ': Guide opens existing instructions and restores keyboard focus');
    await p.getByRole('button', { name: 'Settings', exact: true }).click();
    assert.equal(await p.getByRole('checkbox', { name: 'Sound', exact: true }).count(), 1);
    await p.getByRole('checkbox', { name: 'Reduced motion' }).check();
    const slider = p.getByRole('slider', { name: 'Aim/fire sensitivity' });
    await slider.focus();
    await slider.press('Home');
    for (let i = 0; i < 17; i++) await slider.press('ArrowRight');
    await p.getByRole('button', { name: 'Close dialog' }).click();
    assert.equal(await p.evaluate(() => localStorage.getItem('strike.reduced')), 'true');
    assert.equal(await p.evaluate(() => localStorage.getItem('strike.aimSensitivity')), '1.35');
    pass(label + ': existing reduced-motion and sensitivity settings still persist');
    await p.getByRole('button', { name: 'Quick Match', exact: true }).click();
    await p.getByRole('heading', { name: 'QUICK MATCH', exact: true }).waitFor();
    assert.equal(
      await p
        .getByRole('button', { name: 'Choose Wizard', exact: true })
        .getAttribute('aria-pressed'),
      'true',
    );
    await p.getByLabel('Player name').fill('Home quick QA');
    await p.getByRole('button', { name: 'Quick Match', exact: true }).click();
    await p.locator('.room-code').waitFor();
    assert.match(await p.locator('.online-status').innerText(), /QUICK MATCH/);
    await p.getByRole('button', { name: 'Leave Room' }).click();
    await p.getByRole('button', { name: 'Back to Practice' }).click();
    await ready(p);
    assert.match(await p.locator('.home-profile').innerText(), /Wizard/i);
    pass(label + ': Quick Match uses actual matchmaking and keeps the selected Mage on return');
    await p.getByRole('button', { name: 'Private Room', exact: true }).click();
    await p.getByRole('heading', { name: 'PRIVATE ROOMS', exact: true }).waitFor();
    await p.getByRole('button', { name: 'Choose Fire', exact: true }).click();
    await p.getByLabel('Player name').fill('Home host QA');
    await p.getByRole('button', { name: 'Create Private Room' }).click();
    await p.locator('.room-code').waitFor();
    const code = await p.locator('.room-code').innerText();
    const peer = await page(1280, 800, false);
    await peer.goto(base + '/?mode=online&flow=private');
    await peer.getByLabel('Player name').fill('Home guest QA');
    await peer.getByLabel('Room code').fill(code);
    await peer.getByRole('button', { name: 'Join Room', exact: true }).click();
    await p.waitForFunction(() => document.querySelectorAll('.online-player-list li').length === 2);
    await peer.waitForFunction(
      () => document.querySelectorAll('.online-player-list li').length === 2,
    );
    await p.getByRole('button', { name: 'Ready', exact: true }).click();
    await peer.getByRole('button', { name: 'Ready', exact: true }).click();
    await p.getByRole('button', { name: 'Start Match' }).click();
    await p.waitForFunction(() => document.querySelector('.online-host')?.dataset.controls === '1');
    await peer.waitForFunction(
      () => document.querySelector('.online-host')?.dataset.controls === '1',
    );
    assert.equal(await p.locator('.online-host').getAttribute('data-player-count'), '2');
    await p.screenshot({ path: path.join(qa, label + '-private-match.png') });
    await p.getByRole('button', { name: 'Leave', exact: true }).click();
    await peer.getByRole('button', { name: 'Leave', exact: true }).click();
    await peer.close();
    current = p;
    await ready(p);
    assert.match(await p.locator('.home-profile').innerText(), /Fire/i);
    pass(
      label + ': real private create/join, two WSS players, ready/start and return to home work',
    );
    await p.getByRole('button', { name: 'Practice', exact: true }).click();
    assert.equal(
      await p
        .getByRole('button', { name: 'Select Fire', exact: true })
        .getAttribute('aria-pressed'),
      'true',
    );
    await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
    await p.locator('.game-host[data-grounded=true]').waitFor();
    assert.equal(await p.locator('.game-host').getAttribute('data-character-id'), 'fire');
    assert.equal(await p.locator('.game-host').getAttribute('data-map-id'), 'marsh');
    await p.keyboard.press('f');
    await p.waitForFunction(() => Number(document.querySelector('.game-host').dataset.shots) > 0);
    await p.getByRole('button', { name: 'Pause practice' }).click();
    await p.getByRole('button', { name: 'Return to menu' }).click();
    await ready(p);
    pass(
      label +
        ': Practice launches the retained Mage/arena and functional spell, then returns cleanly',
    );
    await p.close();
  }
  {
    const p = await page();
    await p.addInitScript(() => {
      const Native = window.AudioContext;
      window.AudioContext = class extends Native {
        constructor(...args) {
          super(...args);
          const factory = this.createGain.bind(this);
          this.createGain = () => {
            const node = factory(),
              connect = node.connect.bind(node);
            node.connect = (destination, ...args) => {
              const result = connect(destination, ...args);
              if (destination === this.destination) {
                const analyser = this.createAnalyser();
                analyser.fftSize = 1024;
                connect(analyser);
                window.__homeAudio = { context: this, master: node, analyser };
              }
              return result;
            };
            return node;
          };
        }
      };
    });
    await p.goto(base);
    await ready(p);
    await p.getByRole('button', { name: 'Enable sound', exact: true }).click();
    await p.getByRole('button', { name: 'Mute sound', exact: true }).waitFor();
    await p.waitForFunction(() => window.__homeAudio?.context.state === 'running');
    const peak = await p.evaluate(async () => {
      let peak = 0;
      const monitor = window.__homeAudio,
        buffer = new Float32Array(1024);
      for (let n = 0; n < 8; n++) {
        monitor.analyser.getFloatTimeDomainData(buffer);
        for (const v of buffer) peak = Math.max(peak, Math.abs(v));
        await new Promise((r) => setTimeout(r, 12));
      }
      return { peak, state: monitor.context.state, gain: monitor.master.gain.value };
    });
    assert.equal(peak.state, 'running');
    assert.ok(peak.gain > 0.1 && peak.peak > 0.0001, JSON.stringify(peak));
    pass('Sound on produces actual nonzero audio samples through a running master bus');
    await p.getByRole('button', { name: 'Mute sound', exact: true }).click();
    await p.waitForTimeout(100);
    await p.getByRole('button', { name: 'Play', exact: true }).click();
    const muted = await p.evaluate(() => {
      const m = window.__homeAudio,
        a = new Float32Array(1024);
      m.analyser.getFloatTimeDomainData(a);
      return {
        gain: m.master.gain.value,
        peak: Math.max(...a.map(Math.abs)),
        saved: localStorage.getItem('sorcerift.soundMuted'),
      };
    });
    assert.equal(muted.gain, 0);
    assert.ok(muted.peak < 0.000001);
    assert.equal(muted.saved, 'true');
    await p.reload();
    await ready(p);
    assert.equal(
      await p.getByRole('button', { name: 'Enable sound' }).getAttribute('aria-pressed'),
      'false',
    );
    pass('Sound off truly mutes output, silences new menu input and survives reload');
    await p.getByRole('button', { name: 'Enable sound' }).click();
    await p.reload();
    await ready(p);
    assert.equal(
      await p.getByRole('button', { name: 'Mute sound' }).getAttribute('aria-pressed'),
      'true',
    );
    await p.getByRole('button', { name: 'Settings', exact: true }).click();
    assert.equal(await p.getByRole('checkbox', { name: 'Sound', exact: true }).isChecked(), true);
    await p.getByRole('checkbox', { name: 'Sound', exact: true }).uncheck();
    await p.getByRole('button', { name: 'Close dialog' }).click();
    await p.getByRole('button', { name: 'Enable sound' }).waitFor();
    pass('Enabled sound preference and existing Settings stay synchronized');
    assert.equal(await p.evaluate(() => document.fullscreenEnabled), true);
    await p.getByRole('button', { name: 'Enter fullscreen' }).click();
    await p.waitForFunction(() => !!document.fullscreenElement);
    await p.getByRole('button', { name: 'Exit fullscreen' }).click();
    await p.waitForFunction(() => !document.fullscreenElement);
    pass('Fullscreen button enters and exits the real browser Fullscreen API');
    await p.close();
  }
  for (const failure of ['denied', 'unsupported', 'audio-unavailable']) {
    const p = await page();
    await p.addInitScript((failure) => {
      if (failure === 'denied')
        Element.prototype.requestFullscreen = () =>
          Promise.reject(new DOMException('Denied', 'NotAllowedError'));
      else if (failure === 'unsupported')
        Object.defineProperty(document, 'fullscreenEnabled', { get: () => false });
      else {
        window.AudioContext = undefined;
        window.webkitAudioContext = undefined;
      }
    }, failure);
    await p.goto(base);
    await ready(p);
    await p
      .getByRole('button', {
        name: failure === 'audio-unavailable' ? 'Enable sound' : 'Enter fullscreen',
        exact: true,
      })
      .click();
    await p
      .getByRole('status')
      .filter({ hasText: /unavailable/ })
      .waitFor();
    assert.equal(await p.locator('.home-practice:enabled').count(), 1);
    pass(failure + ': nonblocking availability feedback leaves home controls usable');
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
        audio: 'Actual Web Audio output sampled; master mute measured',
        fullscreen: 'Real enter/exit plus simulated denial and unsupported API',
        network: 'Actual local Worker rooms and WSS, no transport mocks',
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
