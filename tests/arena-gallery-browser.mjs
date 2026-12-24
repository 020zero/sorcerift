// Functional UI and real local networking. No simulation or transport mocks.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { post, connect, until } from './online-clients.mjs';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:5173',
  qa = path.resolve(process.env.STRIKE_QA_ROOT || '../../work/arenas-redesign/qa');
mkdirSync(qa, { recursive: true });
const maps = [
    ['skywood', 'Arcane Skywood'],
    ['marsh', 'Rune Marsh'],
    ['citadel', 'Gothic Citadel'],
  ],
  provenance = JSON.parse(readFileSync('archive/ui/arenas/provenance.json', 'utf8')).captures;
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  passes = [],
  errors = [],
  evidence = [];
let current, peer;
const pass = (s) => {
    passes.push(s);
    console.log('PASS ' + s);
  },
  overlap = (a, b) =>
    Math.min(a.right, b.right) - Math.max(a.x, b.x) > 0.5 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 0.5;
const open = async (width, height, mobile) => {
  const p = (current = await browser.newPage({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
  }));
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + '/?screen=arenas');
  await p.locator('.sorcerift-loading').waitFor({ state: 'hidden' });
  await p.locator('.arena-gallery').waitFor();
  return p;
};
const activate = (p, locator, mobile) => (mobile ? locator.tap() : locator.click());
try {
  for (const [label, width, height, mobile, inset] of [
    ['desktop', 1440, 900, false, 0],
    ['large-desktop', 1920, 1080, false, 0],
    ['small-desktop', 1280, 720, false, 0],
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
    assert.equal(await p.locator('.arena-gallery-card').count(), 3);
    assert.equal(await p.locator('.arena-gallery-heading h1').innerText(), 'ARENAS');
    assert.equal(
      await p.locator('.arena-gallery-heading p').innerText(),
      'Choose an arena to battle in.',
    );
    assert.deepEqual(await p.locator('.home-nav button').allTextContents(), [
      'Play',
      'Mages',
      'Arenas',
      'Guide',
    ]);
    assert.equal(await p.locator('.home-nav button[aria-current=page]').innerText(), 'Arenas');
    assert.deepEqual(
      await p
        .locator('.home-utilities button')
        .evaluateAll((es) => es.map((e) => e.getAttribute('aria-label'))),
      ['Settings', 'Enable sound', 'Enter fullscreen'],
    );
    assert.doesNotMatch(
      await p.locator('.arena-gallery').innerText(),
      /Skyward Ruins|Shadow Fortress|Enchanted Grove|\bXP\b|\bLevel\b|\bCurrency\b/i,
    );
    const hashes = [];
    for (const [id, name] of maps) {
      const card = p.getByRole('button', { name: `Select ${name} arena`, exact: true });
      await activate(p, card, mobile);
      assert.equal(await card.getAttribute('aria-pressed'), 'true');
      assert.equal(await p.locator('.arena-gallery-card[aria-pressed=true]').count(), 1);
      assert.match(await card.locator('.arena-card-state').innerText(), /SELECTED/);
      assert.equal(await p.evaluate(() => localStorage.getItem('strike.map')), id);
      assert.equal(await p.locator('.arena-gallery-footer strong').textContent(), name);
      const img = card.locator('img');
      await img.evaluate((e) => e.decode());
      assert.equal(await img.getAttribute('alt'), 'Gameplay view of ' + name);
      const response = await p.request.get(new URL(await img.getAttribute('src'), base).href),
        hash = createHash('sha256')
          .update(await response.body())
          .digest('hex');
      assert.equal(response.status(), 200);
      assert.equal(hash, provenance.find((v) => v.id === id).previewSha256);
      hashes.push(hash);
      const text = await card
        .locator('.arena-card-name,.arena-card-description,.arena-card-state')
        .evaluateAll((es) =>
          es.map((e) => {
            const r = e.getBoundingClientRect(),
              c = e.closest('button').getBoundingClientRect();
            return {
              text: e.textContent,
              x: r.x,
              y: r.y,
              right: r.right,
              bottom: r.bottom,
              card: { x: c.x, y: c.y, right: c.right, bottom: c.bottom },
              scrollWidth: e.scrollWidth,
              clientWidth: e.clientWidth,
            };
          }),
        );
      for (const t of text)
        assert.ok(
          t.x >= t.card.x &&
            t.right <= t.card.right + 0.5 &&
            t.y >= t.card.y &&
            t.bottom <= t.card.bottom + 0.5 &&
            t.scrollWidth <= t.clientWidth + 1,
          label + ' text clipped ' + JSON.stringify(t),
        );
      if (!portrait) {
        const b = await card.boundingBox();
        assert.ok(
          b.x >= inset - 0.5 &&
            b.x + b.width <= width - inset + 0.5 &&
            b.y >= 0 &&
            b.y + b.height <= height,
          label + ' arena card outside viewport',
        );
      }
      if (label === 'desktop' || label === 'landscape')
        await p.screenshot({ path: path.join(qa, label + '-' + id + '.png') });
    }
    assert.equal(new Set(hashes).size, 3, 'Every arena uses its own real screenshot');
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    if (portrait) await p.locator('.arena-gallery').evaluate((e) => e.scrollTo({ top: 0 }));
    const boxes = await p
      .locator(
        '.home-brand,.home-utilities button,.home-nav button' +
          (portrait ? '' : ',.arena-gallery-card,.arena-start'),
      )
      .evaluateAll((es) =>
        es.map((e) => {
          const r = e.getBoundingClientRect();
          return {
            name: e.getAttribute('aria-label') || e.textContent,
            x: r.x,
            y: r.y,
            right: r.right,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
          };
        }),
      );
    for (const b of boxes) {
      assert.ok(b.width >= 48 && b.height >= 48, label + ' target too small ' + JSON.stringify(b));
      assert.ok(
        b.x >= inset - 0.5 &&
          b.right <= width - inset + 0.5 &&
          b.y >= 0 &&
          b.bottom <= height + 0.5,
        label + ' clipped control ' + JSON.stringify(b),
      );
    }
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++)
        assert.ok(
          !overlap(boxes[i], boxes[j]),
          label + ' overlap ' + boxes[i].name + '/' + boxes[j].name,
        );
    await p.screenshot({ path: path.join(qa, label + '-layout.png') });
    evidence.push({ label, width, height, mobile, inset, boxes });
    pass(
      label +
        ': three real arenas, correct previews, persisted selection, complete card text, visible indicators, 48px targets and no overlap/overflow',
    );
    await p.close();
  }
  for (const mobile of [false, true]) {
    const label = mobile ? 'mobile' : 'desktop',
      p = await open(mobile ? 844 : 1440, mobile ? 390 : 900, mobile);
    await activate(p, p.getByRole('button', { name: 'Mages', exact: true }), mobile);
    await activate(p, p.getByRole('button', { name: 'Select Wizard', exact: true }), mobile);
    await activate(p, p.getByRole('button', { name: 'Arenas', exact: true }), mobile);
    assert.equal(await p.locator('.arena-gallery').count(), 1);
    for (const [id, name] of maps) {
      await activate(
        p,
        p.getByRole('button', { name: `Select ${name} arena`, exact: true }),
        mobile,
      );
      await activate(p, p.getByRole('button', { name: 'START PRACTICE', exact: true }), mobile);
      await p.waitForFunction((id) => {
        const s = document.querySelector('.game-host')?.dataset;
        return s?.mapId === id && s.characterId === 'wizard' && s.grounded === 'true';
      }, id);
      const state = await p.locator('.game-host').evaluate((e) => ({ ...e.dataset }));
      assert.equal(state.health, '100');
      assert.equal(state.worldWidth, '3840');
      assert.equal(state.worldHeight, '1600');
      assert.equal(state.platformCount, '19');
      assert.equal(state.coverCount, '8');
      assert.equal(state.bushCount, '14');
      await p.keyboard.press('f');
      await p.waitForFunction(() => Number(document.querySelector('.game-host').dataset.shots) > 0);
      if (mobile)
        for (const sel of ['.move-stick', '.aim-stick', '.touch-jump', '.touch-ability'])
          assert.equal(await p.locator(sel).isVisible(), true);
      await p.screenshot({ path: path.join(qa, label + '-practice-' + id + '.png') });
      await activate(p, p.getByRole('button', { name: 'Pause practice', exact: true }), mobile);
      await activate(p, p.getByRole('button', { name: 'Return to menu', exact: true }), mobile);
      await p.locator('.home-practice:enabled').waitFor();
      assert.equal(await p.evaluate(() => localStorage.getItem('strike.map')), id);
      // The original Practice chooser uses the same existing state and map identifiers.
      await activate(p, p.getByRole('button', { name: 'Practice', exact: true }), mobile);
      assert.equal(
        await p
          .getByRole('button', { name: `Select ${name} arena`, exact: true })
          .getAttribute('aria-pressed'),
        'true',
      );
      await activate(p, p.getByRole('button', { name: 'Back', exact: true }), mobile);
      await activate(p, p.getByRole('button', { name: 'Arenas', exact: true }), mobile);
      pass(
        label +
          '/' +
          id +
          ': selected arena and Wizard spawn in actual Practice, cast works, original chooser and home retain selection',
      );
    }
    await p.getByRole('button', { name: 'Select Rune Marsh arena', exact: true }).focus();
    await p.keyboard.press('Enter');
    assert.equal(
      await p
        .getByRole('button', { name: 'Select Rune Marsh arena', exact: true })
        .getAttribute('aria-pressed'),
      'true',
    );
    await activate(p, p.getByRole('button', { name: 'Arenas', exact: true }), mobile);
    assert.equal(
      await p
        .getByRole('button', { name: 'Select Rune Marsh arena', exact: true })
        .evaluate((e) => e === document.activeElement),
      true,
    );
    await activate(p, p.getByRole('button', { name: 'Settings', exact: true }), mobile);
    await p.getByRole('checkbox', { name: 'Reduced motion' }).check();
    await activate(p, p.getByRole('button', { name: 'Close dialog', exact: true }), mobile);
    assert.equal(await p.evaluate(() => localStorage.getItem('strike.reduced')), 'true');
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
    await p.reload();
    assert.equal(
      await p
        .getByRole('button', { name: 'Select Rune Marsh arena', exact: true })
        .getAttribute('aria-pressed'),
      'true',
    );
    assert.equal(await p.evaluate(() => localStorage.getItem('strike.character')), 'wizard');
    pass(
      label +
        ': navigation, keyboard selection/focus, Settings, sound, real fullscreen, Guide and reload persistence',
    );
    await p.close();
  }
  // Online retains its existing authoritative room-host arena selection contract.
  for (const [id, name] of maps) {
    const p = await open(844, 390, true);
    await p.getByRole('button', { name: `Select ${name} arena`, exact: true }).tap();
    await p.getByRole('button', { name: 'Play', exact: true }).tap();
    await p.getByRole('button', { name: 'Private Room', exact: true }).tap();
    await p.getByLabel('Player name').fill('Arena host');
    await p.getByRole('button', { name: 'Create Private Room', exact: true }).click();
    const code = await p.locator('.room-code').innerText();
    await p.getByLabel('Online arena').selectOption(id);
    const joined = await post('/api/join', { name: 'Arena peer', mage: 'fire', code });
    assert.equal(joined.status, 200);
    peer = await connect(joined.data);
    await until(() => peer.state.map === id);
    peer.send({ type: 'ready', ready: true });
    await p.getByRole('button', { name: 'Ready', exact: true }).click();
    await p.getByRole('button', { name: 'Start Match', exact: true }).click();
    await p.waitForFunction(() => document.querySelector('.online-host')?.dataset.controls === '1');
    assert.equal(await p.locator('.online-host').getAttribute('data-map-id'), id);
    assert.equal(peer.state.map, id);
    assert.equal(await p.locator('.online-host').getAttribute('data-player-count'), '2');
    await p.screenshot({ path: path.join(qa, 'online-' + id + '.png') });
    peer.leave();
    peer = null;
    await p.getByRole('button', { name: 'Leave', exact: true }).click();
    await p.close();
    pass(
      id +
        ': existing Online arena identifier propagates to actual authoritative room and two-player match',
    );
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
        online:
          'Existing host selector and actual local Worker/WebSockets; Quick Match rules unchanged',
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
  peer?.leave();
  await browser.close();
}
