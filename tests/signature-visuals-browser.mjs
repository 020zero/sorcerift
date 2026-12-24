import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const base = process.env.STRIKE_URL ?? 'http://127.0.0.1:4189';
const out = process.env.STRIKE_QA_ROOT ?? '../../work/signature-visuals/training';
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const records = [];
const captureClips = process.env.STRIKE_SKIP_CAPTURE !== '1';
const button = (page, name) => page.getByRole('button', { name, exact: true });
mkdirSync(out, { recursive: true });

async function training(context, mage, map = 'Arcane Skywood') {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('sorcerift.coachDone', 'true');
    const BaseAudioContext = window.AudioContext;
    window.AudioContext = class extends BaseAudioContext {
      createDynamicsCompressor() {
        const compressor = super.createDynamicsCompressor();
        const tap = this.createMediaStreamDestination();
        compressor.connect(tap);
        window.signatureMix = tap.stream;
        return compressor;
      }
    };
  });
  const floor = map === 'Rune Marsh' ? 1248 : map === 'Gothic Citadel' ? 1152 : 1120;
  await page.route(
    /(?:\/src\/game\/Arena\.ts(?:\?.*)?|\/assets\/Arena-[^/]+\.js)$/,
    async (route) => {
      const response = await route.fetch();
      const body = (await response.text())
        .replace(/super\(["']arena["']\)/, (value) => value + ';window.signatureArena=this')
        .replace(
          /this.resetPlayer\(\),this.resetSession\(\),this.setPaused\(!1\),this.resize\(\)|this.resetPlayer\(\);\s*this.resetSession\(\);\s*this.setPaused\(false\);\s*this.resize\(\);/,
          (value) =>
            value +
            ';this.player.body.reset(1970,' +
            floor +
            ');this.player.setVelocity(0,0);this.cameras.main.centerOn(1970,' +
            (floor - 145) +
            ');',
        );
      await route.fulfill({ response, body });
    },
  );
  await page.goto(new URL('/?audioDebug=1', base).href);
  await button(page, 'Practice').click();
  await button(page, 'Training').click();
  await button(page, 'Select ' + mage).click();
  await button(page, 'Select ' + map + ' arena').click();
  await button(page, 'START PRACTICE').click();
  await page.waitForFunction(
    () => document.querySelector('.game-host').dataset.platformId === 'C0',
  );
  await button(page, 'Pause practice').click();
  await page.getByRole('checkbox', { name: /Three-target drill/ }).check();
  await button(page, 'RESUME EXPLORATION').click();
  await page.locator('canvas').focus();
  await page.waitForTimeout(650);
  return { page, errors };
}

const observation = (page) =>
  page.evaluate(() => {
    const s = window.signatureArena,
      d = document.querySelector('.game-host').dataset;
    const get = (name) => s.children.getByName(name);
    return {
      aim: d.abilityAiming === 'true',
      valid: d.targetingValid === 'true',
      preview: JSON.parse(d.abilityStateJson).preview,
      placement: JSON.parse(d.abilityStateJson).lastPlacement,
      casts: Number(d.abilityCasts),
      cooldown: Number(d.abilityCooldownMs),
      result: d.abilityResult,
      x: Number(d.bodyX) + Number(d.bodyWidth) / 2,
      y: Number(d.bodyY) + Number(d.bodyHeight),
      previewCommands: get('signature-preview')?.commandBuffer.length,
      eventCommands: get('signature-events')?.commandBuffer.length,
      label: get('signature-label')?.visible ? get('signature-label').text : '',
      profile: s.combat.profile,
      impact: JSON.parse(d.abilityStateJson).lastImpact,
      damage: JSON.parse(d.damageLog),
      zoom: Number(d.zoom),
    };
  });
async function hoverPoint(page, point) {
  const screen = await page.evaluate(({ x, y }) => {
    const c = window.signatureArena.cameras.main,
      v = c.worldView;
    return { x: (x - v.x) * c.zoom, y: (y - v.y) * c.zoom };
  }, point);
  await page.mouse.move(screen.x, screen.y);
  await page.waitForTimeout(80);
}

async function phaseCheck(mobile) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
    hasTouch: mobile,
    isMobile: mobile,
  });
  try {
    const { page, errors } = await training(context, 'Wanderer');
    const suffix = mobile ? 'phone' : 'desktop';
    let release;
    if (mobile) {
      const cdp = await context.newCDPSession(page),
        bounds = await page.locator('.touch-ability').boundingBox();
      const origin = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2, id: 8 };
      const drag = async () => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [origin] });
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ ...origin, x: origin.x - 33, y: origin.y - 12 }],
        });
        await page.locator('.game-host[data-targeting-valid=true]').waitFor();
      };
      await drag();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await page.locator('.game-host[data-ability-aiming=false]').waitFor();
      assert.equal((await observation(page)).previewCommands, 0);
      assert.equal((await observation(page)).cooldown, 0);
      if (captureClips) await startClip(page);
      await drag();
      release = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      const view = await page.evaluate(() => window.signatureArena.cameras.main.worldView.y);
      await hoverPoint(page, { x: 2000, y: view + 15 });
      await page.keyboard.down('q');
      await page
        .locator('.game-host[data-ability-aiming=true][data-targeting-valid=false]')
        .waitFor();
      assert.match((await observation(page)).label, /OUTSIDE VISIBLE ARENA/);
      await page.screenshot({ path: out + '/wanderer-invalid.png' });
      await page.keyboard.up('q');
      assert.equal((await observation(page)).cooldown, 0);
      await hoverPoint(page, { x: 2180, y: 1120 });
      await page.keyboard.down('q');
      await page.locator('.game-host[data-targeting-valid=true]').waitFor();
      await page.keyboard.press('Escape');
      await page.keyboard.up('q');
      assert.equal((await observation(page)).casts, 0);
      await page.keyboard.down('q');
      await page.locator('.game-host[data-targeting-valid=true]').waitFor();
      release = () => page.keyboard.up('q');
    }
    await page.waitForTimeout(160);
    const aim = await observation(page);
    assert.ok(aim.previewCommands > 20);
    assert.match(aim.label, /PHASE/);
    await page.screenshot({ path: out + '/wanderer-' + suffix + '-targeting.png' });
    if (mobile) await page.waitForTimeout(330);
    await release();
    await page.waitForFunction(
      () => document.querySelector('.game-host').dataset.abilityResult === 'PHASED',
    );
    await page.waitForFunction(() => {
      const d = document.querySelector('.game-host').dataset,
        p = JSON.parse(d.abilityStateJson).lastPlacement;
      return p && Math.abs(Number(d.bodyX) + Number(d.bodyWidth) / 2 - p.x) < 1.1;
    });
    const landed = await observation(page);
    assert.ok(
      Math.hypot(
        landed.placement.x - aim.preview.point.x,
        landed.placement.y - aim.preview.point.y,
      ) <
        2.5 / aim.zoom,
      JSON.stringify({ aim: aim.preview, landing: landed.placement }),
    );
    assert.equal(landed.casts, 1);
    assert.ok(landed.cooldown > 13000 && landed.cooldown <= 14000);
    assert.equal(landed.previewCommands, 0);
    assert.ok(landed.eventCommands > 0);
    await page.screenshot({ path: out + '/wanderer-' + suffix + '-arrival.png' });
    await page.waitForFunction(
      () => window.signatureArena.children.getByName('signature-events').commandBuffer.length === 0,
    );
    if (mobile && captureClips) await stopClip(page, 'wanderer');
    assert.deepEqual(errors, []);
    records.push({
      mage: 'Wanderer',
      mobile,
      preview: aim.preview.point,
      landed: landed.x,
      cooldown: landed.cooldown,
    });
    console.log(
      'PASS Wanderer',
      suffix,
      'validated portal, cancelled gesture, exactly one cast and fade-out',
    );
  } finally {
    await context.close();
  }
}

const abilities = {
  Fire: { map: 'Rune Marsh', duration: 1650, result: 'METEOR WARNING', sound: 'meteor-impact' },
  Lightning: { map: 'Arcane Skywood', duration: 1150, result: 'CHAIN STRIKE', sound: 'chain' },
  Wizard: { map: 'Gothic Citadel', duration: 4250, result: 'FIELD PLACED', sound: 'prison-close' },
};

async function spellCheck(mage, mobile) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
    hasTouch: mobile,
    isMobile: mobile,
  });
  try {
    const spec = abilities[mage],
      { page, errors } = await training(context, mage, spec.map);
    const id = mage.toLowerCase(),
      suffix = mobile ? 'phone' : 'desktop';
    const start = await observation(page),
      targets = JSON.parse(await page.locator('.game-host').getAttribute('data-targets-json'));
    const first = targets[0],
      point = {
        x: first.x + first.width / 2,
        y: mage === 'Lightning' ? first.y + first.height / 2 : start.y - 24,
      };
    let drag, release;
    if (mobile) {
      const cdp = await context.newCDPSession(page),
        bounds = await page.locator('.touch-ability').boundingBox();
      const origin = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2, id: 9 };
      const begin = () =>
        cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [origin] });
      const move = (dx, dy) =>
        cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ ...origin, x: origin.x + dx, y: origin.y + dy }],
        });
      release = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      drag = async () => {
        await begin();
        await move(
          ((point.x - start.x) / start.profile.abilityRange) * 90,
          ((point.y - start.y) / start.profile.abilityRange) * 90,
        );
      };
      await begin();
      await move(-156, 0);
      await page.waitForFunction(
        () => document.querySelector('.game-host').dataset.targetingReason === 'RELEASE TO CANCEL',
      );
      await page.screenshot({ path: out + '/' + id + '-cancel-phone.png' });
      await release();
      await page.locator('.game-host[data-ability-aiming=false]').waitFor();
    } else {
      if (mage === 'Lightning') {
        await hoverPoint(page, { x: start.x - 200, y: start.y - 90 });
        await page.keyboard.down('q');
        await page
          .locator('.game-host[data-ability-aiming=true][data-targeting-valid=false]')
          .waitFor();
        assert.match((await observation(page)).label, /CLEAR TARGET/);
      } else {
        await page.mouse.move(1417, 395);
        await page.keyboard.down('q');
        await page.waitForFunction(() =>
          document.querySelector('.game-host').dataset.targetingReason.startsWith('MAX RANGE'),
        );
        const edge = await observation(page);
        assert.ok(
          Math.abs(
            Math.hypot(edge.preview.point.x - edge.x, edge.preview.point.y - edge.y) -
              start.profile.abilityRange,
          ) < 1,
        );
      }
      await page.keyboard.press('Escape');
      await page.keyboard.up('q');
      drag = async () => {
        await hoverPoint(page, point);
        await page.keyboard.down('q');
      };
      release = () => page.keyboard.up('q');
    }
    const cancelled = await observation(page);
    assert.equal(cancelled.cooldown, 0);
    assert.equal(cancelled.casts, 0);
    assert.equal(cancelled.previewCommands, 0);
    if (mobile && captureClips) await startClip(page);
    await drag();
    await page.locator('.game-host[data-targeting-valid=true]').waitFor();
    await page.waitForTimeout(170);
    const aim = await observation(page);
    assert.ok(aim.previewCommands > 30);
    if (mage === 'Lightning')
      assert.ok(
        aim.preview.ids.length >= 2 && aim.preview.ids.length <= start.profile.chainMaxTargets,
      );
    await page.screenshot({ path: out + '/' + id + '-' + suffix + '-targeting.png' });
    if (mobile) await page.waitForTimeout(300);
    await release();
    await page.locator('.game-host[data-ability-aiming=false]').waitFor();
    assert.equal((await observation(page)).previewCommands, 0);
    await page.waitForFunction(
      (result) => document.querySelector('.game-host').dataset.abilityResult === result,
      spec.result,
    );
    assert.ok((await observation(page)).cooldown > 0);
    await page.keyboard.press('q');
    assert.equal((await observation(page)).casts, 1);
    if (mage === 'Wizard')
      await page.waitForFunction(() => {
        const s = window.signatureArena,
          f = s.signature.fields[0];
        return f && s.signature.now >= f.startsAt;
      });
    await page.screenshot({ path: out + '/' + id + '-' + suffix + '-active.png' });
    await page.waitForFunction(
      (name) => window.sorceriftAudio?.().cues.some((event) => event.cue === name),
      spec.sound,
    );
    if (mage === 'Fire')
      await page.waitForFunction(
        () => document.querySelector('.game-host').dataset.abilityResult === 'METEOR IMPACT',
      );
    if (mage === 'Lightning')
      await page.waitForFunction(
        () => JSON.parse(document.querySelector('.game-host').dataset.damageLog).length >= 2,
      );
    const committed = await observation(page);
    assert.ok(committed.cooldown > 0 && committed.cooldown <= start.profile.cooldownMs);
    assert.equal(committed.casts, 1);
    assert.ok(
      Math.hypot(
        committed.placement.x - aim.preview.point.x,
        committed.placement.y - aim.preview.point.y,
      ) < 6,
    );
    if (mage === 'Fire') {
      assert.deepEqual(committed.impact, committed.placement);
      assert.ok(committed.damage.some((hit) => hit.source === 'meteor'));
    }
    if (mage === 'Lightning') {
      assert.ok(
        committed.damage.length >= 2 && committed.damage.length <= start.profile.chainMaxTargets,
      );
      assert.equal(new Set(committed.damage.map((hit) => hit.id)).size, committed.damage.length);
    }
    if (mage === 'Wizard')
      assert.ok(committed.damage.some((hit) => hit.source === 'mystic-prison'));
    await page.waitForFunction(
      () => window.signatureArena.children.getByName('signature-events').commandBuffer.length === 0,
    );
    if (mobile && captureClips) await stopClip(page, id);
    assert.deepEqual(errors, []);
    records.push({
      mage,
      map: spec.map,
      mobile,
      preview: aim.preview,
      damage: committed.damage,
      placement: committed.placement,
      cooldown: committed.cooldown,
      audio: spec.sound,
    });
    console.log(
      'PASS',
      mage,
      suffix,
      'valid and cancelled targeting, committed position, confirmed mechanics and audio',
    );
  } finally {
    await context.close();
  }
}

async function startClip(page) {
  await page.waitForFunction(() => window.signatureMix?.getAudioTracks().length > 0);
  await page.evaluate(() => {
    const video = document.querySelector('canvas').captureStream(25);
    const mix = new MediaStream([...video.getTracks(), ...window.signatureMix.getAudioTracks()]);
    const chunks = [];
    const recorder = new MediaRecorder(mix, {
      mimeType: 'video/webm;codecs=vp8,opus',
      videoBitsPerSecond: 4500000,
    });
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = async () => {
      window.signatureClip = Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
      video.getTracks().forEach((track) => track.stop());
    };
    window.signatureClip = null;
    window.signatureRecorder = recorder;
    recorder.start();
  });
}

async function stopClip(page, id) {
  await page.waitForTimeout(270);
  await page.evaluate(() => window.signatureRecorder.stop());
  await page.waitForFunction(() => window.signatureClip?.length > 1000);
  writeFileSync(
    out + '/' + id + '.webm',
    Buffer.from(await page.evaluate(() => window.signatureClip)),
  );
}

try {
  const mages = process.env.STRIKE_SIGNATURE_MAGE
    ? [process.env.STRIKE_SIGNATURE_MAGE]
    : ['Wanderer', ...Object.keys(abilities)];
  for (const mage of mages)
    for (const mobile of process.env.STRIKE_ONLY_TOUCH ? [true] : [false, true]) {
      if (mage === 'Wanderer') await phaseCheck(mobile);
      else await spellCheck(mage, mobile);
      writeFileSync(out + '/results.json', JSON.stringify(records, null, 2));
    }
} finally {
  await browser.close();
}
