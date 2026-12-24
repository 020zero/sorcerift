import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const base = process.env.STRIKE_URL ?? 'http://127.0.0.1:4189';
const output = process.env.STRIKE_QA_ROOT ?? '../../work/phase14/browser';
const scopes = new Set(
  (process.env.STRIKE_AUDIO_SCOPES ?? 'ui,training,movement,survival,online').split(','),
);
const audioUrl = new URL('/?audioDebug=1', base);
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
mkdirSync(output, { recursive: true });
const records = [];
const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--autoplay-policy=user-gesture-required'],
});

function save(label, details) {
  console.log('PASS ' + label);
  records.push({ label, ...details });
  writeFileSync(output + '/results.json', JSON.stringify(records, null, 2));
}

async function pageFor({ mobile = true, legacy, fallback = false } = {}) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 844, height: 390 } : { width: 1440, height: 900 },
    hasTouch: mobile,
    isMobile: mobile,
  });
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/audio/')) requests.push(request.url());
  });
  if (fallback)
    await page.route('**/audio/*.ogg', (route) => route.fulfill({ status: 404, body: '' }));
  await page.addInitScript(
    ({ legacy }) => {
      localStorage.setItem('sorcerift.coachDone', 'true');
      if (legacy !== undefined && !localStorage.getItem('sorcerift.audio'))
        localStorage.setItem('sorcerift.soundMuted', legacy);
      window.audioProbe = { contexts: 0, sources: [], decoded: 0, maximum: 0 };
      const RealContext = window.AudioContext;
      window.AudioContext = class extends RealContext {
        constructor(...options) {
          super(...options);
          window.audioProbe.contexts++;
          window.audioProbe.context = this;
        }
        createDynamicsCompressor() {
          const compressor = super.createDynamicsCompressor();
          const recorderBus = this.createMediaStreamDestination();
          compressor.connect(recorderBus);
          window.audioProbe.stream = recorderBus.stream;
          return compressor;
        }
        createBufferSource() {
          const source = super.createBufferSource();
          const start = source.start.bind(source);
          source.start = (when, offset, duration) => {
            window.audioProbe.sources.push({
              when,
              offset,
              duration,
              loop: source.loop,
              loopEnd: source.loopEnd,
              length: source.buffer.duration,
            });
            if (window.audioProbe.sources.length > 300) window.audioProbe.sources.shift();
            return start(when, offset, duration);
          };
          return source;
        }
      };
    },
    { legacy },
  );
  return { page, context, errors, requests };
}
const cue = (page, name) =>
  page.waitForFunction(
    (name) => window.sorceriftAudio?.().cues.some((event) => event.cue === name),
    name,
    { timeout: 12000 },
  );
const mix = (page, track, ambience) =>
  page.waitForFunction(
    ({ track, ambience }) => {
      const state = window.sorceriftAudio?.();
      return state?.track === track && (ambience === undefined || state.ambience === ambience);
    },
    { track, ambience },
    { timeout: 20000 },
  );
const probe = (page) =>
  page.evaluate(() => ({
    ...window.sorceriftAudio(),
    contexts: window.audioProbe.contexts,
    sources: window.audioProbe.sources,
  }));
const button = (page, name) => page.getByRole('button', { name, exact: true });
const focusArena = (page) => page.locator('canvas').focus();
const audioSettings = (page) => page.locator('.audio-settings');
const audioWarnings = (page) => page.getByRole('checkbox', { name: 'Mute All Audio', exact: true });

async function verifyMenu() {
  const { page, context, errors, requests } = await pageFor({ legacy: 'true', fallback: true });
  try {
    await page.goto(audioUrl.href);
    assert.equal(await page.evaluate(() => window.audioProbe.contexts), 0);
    await button(page, 'Mages').click();
    assert.equal(
      await page.evaluate(() => window.audioProbe.contexts),
      0,
      'Legacy mute must remain in force',
    );
    await button(page, 'Settings').click();
    assert.ok(await audioWarnings(page).isChecked());
    await button(page, 'Unmute audio').click();
    await mix(page, 'mages');
    assert.ok(
      requests.some((url) => url.endsWith('/mages.mp3')),
      'Music must fall back to MP3',
    );
    assert.ok(
      requests.some((url) => url.endsWith('/effects.wav')),
      'Effects must fall back to WAV',
    );
    const master = audioSettings(page).getByRole('slider', { name: 'Master Volume' });
    await master.fill('67');
    const before = await probe(page);
    assert.equal(before.contexts, 1);
    await page.waitForFunction(() => window.sorceriftAudio().peak > 0.003);
    await audioWarnings(page).check();
    await page.waitForFunction(() => window.sorceriftAudio().peak < 0.001);
    await button(page, 'Close dialog').click();
    await button(page, 'Arenas').click();
    await page.reload();
    await button(page, 'Settings').click();
    assert.ok(await audioWarnings(page).isChecked());
    assert.equal(await master.inputValue(), '67');
    await audioWarnings(page).uncheck();
    await mix(page, 'menu');
    await page.waitForFunction(() => window.sorceriftAudio().peak > 0.003);
    await audioSettings(page).getByRole('slider', { name: 'Music Volume' }).fill('0');
    await page.waitForFunction(() => window.sorceriftAudio().peak < 0.001);
    await audioSettings(page).getByRole('slider', { name: 'Music Volume' }).fill('58');
    await page.evaluate(() => window.audioProbe.context.suspend());
    await button(page, 'Enable audio').waitFor();
    await button(page, 'Enable audio').click();
    await page.waitForFunction(() => window.sorceriftAudio().state === 'running');
    const musicStarts = () =>
      page.evaluate(() => window.audioProbe.sources.filter((source) => source.loop).length);
    const previousStarts = await musicStarts();
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => window.audioProbe.context.state === 'suspended');
    await page.evaluate(() => {
      Reflect.deleteProperty(document, 'hidden');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => window.sorceriftAudio().state === 'running');
    assert.equal(
      await musicStarts(),
      previousStarts,
      'Restoring a visible tab must resume the current music without restarting it',
    );
    await audioSettings(page).screenshot({ path: output + '/phone-audio-settings.png' });
    assert.deepEqual(errors, []);
    save(
      'Phone menu, Mage and Arena selection, independent music level, legacy mute, refresh, tab visibility, resume and decoder fallback',
      { requests, fallback: true },
    );
  } finally {
    await context.close();
  }
}

async function prepareTraining(page, mage) {
  await page.route(/\/src\/game\/Arena.ts(?:\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/super\(["']arena["']\)/, (m) => m + ';window.__audioArena=this')
      .replace(
        /this.resetPlayer\(\);\s*this.resetSession\(\);\s*this.setPaused\(false\);\s*this.resize\(\);/,
        (m) =>
          m +
          'this.player.body.reset(1970,1120);this.player.setVelocity(0,0);this.cameras.main.centerOn(1970,975);',
      );
    await route.fulfill({ response, body });
  });
  await page.goto(audioUrl.href);
  await button(page, 'Practice').click();
  await button(page, 'Training').click();
  await button(page, 'Select ' + mage).click();
  await button(page, 'START PRACTICE').click();
  await page.locator('.game-host[data-grounded=true]').waitFor();
  await mix(page, 'training', 'ambient-skywood');
  await button(page, 'Pause practice').click();
  await page.getByRole('checkbox', { name: /Three-target drill/ }).check();
  await button(page, 'RESUME EXPLORATION').click();
  await focusArena(page);
  await page.waitForFunction(
    () => document.querySelector('.game-host').dataset.platformId === 'C0',
  );
}

async function aim(page, point) {
  const xy = await page.locator('.game-host').evaluate((element, point) => {
    const { viewX, viewY, zoom } = element.dataset;
    return {
      x: (point.x - Number(viewX)) * Number(zoom),
      y: (point.y - Number(viewY)) * Number(zoom),
    };
  }, point);
  await page.mouse.move(xy.x, xy.y);
  await page.waitForTimeout(75);
}

async function training() {
  const expected = {
    Wanderer: ['phase-out', 'phase-in'],
    Fire: ['meteor-warn', 'meteor-fall', 'meteor-impact'],
    Lightning: ['chain'],
    Wizard: ['prison-open', 'prison-close'],
  };
  for (const [mage, cues] of Object.entries(expected)) {
    const { page, context, errors, requests } = await pageFor({ mobile: false });
    try {
      await prepareTraining(page, mage);
      const id = mage.toLowerCase();
      const primary = await page
        .locator('.game-host')
        .evaluate((element) => JSON.parse(element.dataset.targetsJson)[0]);
      await aim(page, { x: primary.x + 24, y: primary.y + 25 });
      if (mage === 'Fire') {
        await page.evaluate(() => {
          const chunks = [];
          const recorder = (window.audioProbe.recorder = new MediaRecorder(
            window.audioProbe.stream,
            { mimeType: 'audio/webm;codecs=opus' },
          ));
          recorder.ondataavailable = (event) => chunks.push(event.data);
          recorder.onstop = async () => {
            window.audioProbe.recording = Array.from(
              new Uint8Array(await new Blob(chunks).arrayBuffer()),
            );
          };
          recorder.start();
        });
      }
      await page.keyboard.press('f');
      await cue(page, id + '-cast');
      await cue(page, id + '-hit');
      await page.waitForFunction(
        () => document.querySelector('.game-host').dataset.castPhase === 'ready',
      );
      const point =
        mage === 'Wanderer'
          ? { x: 2070, y: 1120 }
          : mage === 'Lightning'
            ? { x: primary.x + 24, y: primary.y + 25 }
            : { x: primary.x + 24, y: 1120 };
      await aim(page, point);
      await page.keyboard.down('q');
      await page.locator('.game-host[data-targeting-valid=true]').waitFor();
      await page.keyboard.up('q');
      await cue(page, id + '-ability');
      for (const name of cues) await cue(page, name);
      await page.keyboard.press('q');
      await cue(page, 'unavailable');
      if (mage === 'Wizard') {
        await page.waitForFunction(() => !window.sorceriftAudio().field);
      }
      if (mage === 'Fire') {
        await page.keyboard.press('Space');
        await cue(page, 'jump');
        await page.keyboard.press('Space');
        await cue(page, 'double');
        await page.waitForFunction(() =>
          window.sorceriftAudio().cues.some((c) => c.cue.startsWith('land')),
        );
        await page.evaluate(() => window.audioProbe.recorder.stop());
        await page.waitForFunction(() => window.audioProbe.recording?.length > 1000);
        writeFileSync(
          output + '/training-live-mix.webm',
          Buffer.from(await page.evaluate(() => window.audioProbe.recording)),
        );
      }
      const result = await probe(page);
      assert.equal(result.contexts, 1);
      assert.equal(result.cues.filter((event) => event.cue === id + '-cast').length, 1);
      assert.equal(requests.filter((url) => url.includes('/effects.')).length, 1);
      assert.deepEqual(errors, []);
      save('Training ' + mage + ' cast, confirmed hit, ability progression and cooldown', {
        cues: result.cues.map((event) => event.cue),
      });
    } finally {
      await context.close();
    }
  }
}

async function movement() {
  const { page, context, errors } = await pageFor();
  try {
    await page.route(/\/src\/audio\/gameAudio.ts(?:\?.*)?$/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: (await response.text()) + '\nwindow.audioStress=gameAudio;',
      });
    });
    await prepareTraining(page, 'Wanderer');
    const cdp = await context.newCDPSession(page);
    const stick = await page.locator('.move-stick').boundingBox();
    const start = { id: 41, x: stick.x + stick.width / 2, y: stick.y + stick.height / 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ ...start, x: start.x - 36 }],
    });
    await page.waitForFunction(() =>
      window.sorceriftAudio().cues.some((event) => event.cue.startsWith('step-')),
    );
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(140);
    const steps = async () =>
      (await probe(page)).cues.filter((event) => event.cue.startsWith('step-')).length;
    const before = await steps();
    await page.waitForTimeout(350);
    assert.equal(await steps(), before, 'Footsteps stop when the joystick is released');
    const jump = page.getByRole('button', { name: 'Jump', exact: true });
    await jump.tap();
    await cue(page, 'jump');
    await jump.tap();
    await cue(page, 'double');
    await page.waitForFunction(() =>
      window.sorceriftAudio().cues.some((event) => event.cue.startsWith('land')),
    );
    await page.locator('.game-host[data-grounded=true]').waitFor();
    await button(page, 'Pause practice').click();
    await page.getByRole('checkbox', { name: /Damage trial/ }).check();
    await button(page, 'RESUME EXPLORATION').click();
    const moveFixture = async (name) =>
      page.evaluate((name) => {
        const arena = window.__audioArena;
        const target = name === 'trial' ? arena.trial.box : arena.pickup.box;
        arena.player.body.reset(target.x + target.width / 2, target.y + target.height);
      }, name);
    await moveFixture('trial');
    await cue(page, 'hurt');
    await moveFixture('pickup');
    await cue(page, 'heal');
    await moveFixture('trial');
    await cue(page, 'player-down');
    await cue(page, 'shield');
    await focusArena(page);
    await page.keyboard.press('f');
    await cue(page, 'wall');
    await page.evaluate(() => {
      const arena = window.__audioArena;
      const crate = arena.environment.collisionState.layout.find((prop) => prop.id === 'W0:living');
      arena.player.body.reset(crate.x - 42, crate.y + crate.height);
    });
    const aimStick = await page.locator('.aim-stick').boundingBox();
    const thumb = {
      id: 42,
      x: aimStick.x + aimStick.width / 2,
      y: aimStick.y + aimStick.height / 2,
    };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [thumb] });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ ...thumb, x: thumb.x + 33 }],
    });
    await cue(page, 'prop-damage');
    await cue(page, 'prop-break');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(550);
    const stress = await page.evaluate(() => {
      const a = window.audioStress;
      const remote = Array.from({ length: 18 }, (_, i) =>
        a.play(i % 2 ? 'lightning-cast' : 'fire-cast', {
          priority: 1,
          volume: 0.35,
          pan: i % 2 ? 0.4 : -0.4,
        }),
      );
      const local = Array.from({ length: 9 }, () =>
        a.play('wanderer-cast', { priority: 4, volume: 0.48 }),
      );
      const threat = a.play('boss-citadel-warning', { priority: 5, volume: 0.6, duck: true });
      return {
        remote: remote.filter(Boolean).length,
        local: local.filter(Boolean).length,
        threat,
        ...a.diagnostics(),
      };
    });
    assert.equal(stress.remote, 5);
    assert.ok(stress.threat);
    assert.equal(stress.peakVoices, 12);
    assert.ok(stress.droppedVoices >= 13);
    await page.waitForFunction(
      () => window.sorceriftAudio().voices === 0 && window.sorceriftAudio().fading === 0,
    );
    assert.deepEqual(errors, []);
    save(
      'Native mobile footsteps and jump, real damage/heal/death/respawn/wall cues, and synthetic concurrent voice priority and cleanup',
      { peakVoices: stress.peakVoices, droppedVoices: stress.droppedVoices },
    );
  } finally {
    await context.close();
  }
}

async function survival() {
  for (const [map, mapName, difficulty] of [
    ['skywood', 'Arcane Skywood', 'easy'],
    ['marsh', 'Rune Marsh', 'normal'],
    ['citadel', 'Gothic Citadel', 'hard'],
  ]) {
    const { page, context, errors } = await pageFor();
    try {
      // Begin at wave five near the courtyard. Warnings and boss attacks still run normally.
      await page.route(/\/src\/survival\/model.ts(?:\?.*)?$/, async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replace(
          /snapshot\(\)\s*\{/,
          'snapshot(){window.__audioRun=this;if(!window.__phase14Boss){window.__phase14Boss=true;this.wave=4;this.queue=[];this.warnings=[];this.beginWave();this.hero.body.x=1986;this.hero.body.y=this.game.pickups[0].box.y-20;this.hero.body.grounded=true;}',
        );
        await route.fulfill({ response, body });
      });
      await page.goto(audioUrl.href);
      await button(page, 'Practice').click();
      await button(page, 'Survival').click();
      await button(page, 'Select ' + mapName + ' arena').click();
      await button(page, 'Difficulty ' + difficulty).click();
      await button(page, 'START SURVIVAL').click();
      await mix(page, 'survival', 'ambient-' + map);
      await mix(page, 'boss-' + map, 'ambient-' + map);
      await cue(page, 'boss-' + map + '-enter');
      await cue(page, 'boss-' + map + '-warning');
      await cue(page, 'boss-' + map + '-special');
      const events = await probe(page);
      const warning = events.cues.find((event) => event.cue === 'boss-' + map + '-warning');
      const attack = events.cues.find((event) => event.cue === 'boss-' + map + '-special');
      assert.ok(attack.time - warning.time >= 750, 'Warning must precede detonation');
      await button(page, 'Pause survival').click();
      await page.waitForFunction(() => window.sorceriftAudio().paused);
      await button(page, 'Resume Survival').click();
      await page.waitForFunction(() => !window.sorceriftAudio().paused);
      // End state fixture exercises both boss phase and defeat transitions without a lengthy playthrough.
      await page.evaluate(() => {
        const run = window.__audioRun;
        const meta = [...run.enemies.values()].find((value) => value.boss);
        run.game.players.get(meta.id).life.health = meta.maxHP * 0.49;
      });
      await cue(page, 'boss-' + map + '-phase');
      await page.evaluate(() => {
        const run = window.__audioRun;
        const meta = [...run.enemies.values()].find((value) => value.boss);
        const boss = run.game.players.get(meta.id);
        run.game.hurt(boss, boss.life.health, run.hero);
      });
      await cue(page, 'boss-' + map + '-defeat');
      await mix(page, 'survival', 'ambient-' + map);
      await page.evaluate(() => window.__audioRun.game.hurt(window.__audioRun.hero, 1000));
      await mix(page, 'defeat', null);
      await button(page, 'Try Again').click();
      await mix(page, 'survival', 'ambient-' + map);
      assert.deepEqual(errors, []);
      save(
        'Survival ' +
          difficulty +
          ' and ' +
          map +
          ' boss entrance, mix, actual warning and attack, pause, phase, defeat and retry',
        { warningLeadMs: Math.round(attack.time - warning.time) },
      );
    } finally {
      await context.close();
    }
  }
}

async function performanceCheck() {
  const measures = [];
  for (const muted of [true, false]) {
    const { page, context, errors } = await pageFor({ legacy: String(muted) });
    try {
      await page.route(/\/src\/survival\/model.ts(?:\?.*)?$/, async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replace(
          /snapshot\(\)\s*\{/,
          'snapshot(){window.__audioRun=this;if(!window.__audioPerf){window.__audioPerf=true;this.wave=3;this.queue=[];this.warnings=[];this.beginWave();this.hero.life.protectedUntil=Infinity;this.hero.body.x=1986;this.hero.body.y=this.game.pickups[0].box.y-20;this.hero.body.grounded=true;}',
        );
        await route.fulfill({ response, body });
      });
      await page.goto(audioUrl.href);
      await button(page, 'Practice').click();
      await button(page, 'Survival').click();
      await button(page, 'Difficulty normal').click();
      await button(page, 'START SURVIVAL').click();
      await page.waitForFunction(() => window.__audioRun?.enemies.size === 5);
      if (!muted) await mix(page, 'survival', 'ambient-skywood');
      await focusArena(page);
      await page.evaluate(() => {
        window.__audioFrameTimes = [];
        let previous = performance.now();
        const sample = (now) => {
          window.__audioFrameTimes.push(now - previous);
          previous = now;
          if (window.__audioFrameTimes.length < 900) requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press('f');
        await page.waitForTimeout(750);
      }
      const timings = await page.evaluate(() =>
        window.__audioFrameTimes.slice(1).sort((a, b) => a - b),
      );
      const result = await probe(page);
      assert.ok(timings.length > 250);
      assert.ok(timings[Math.floor(timings.length * 0.95)] < 42);
      assert.deepEqual(errors, []);
      measures.push({
        muted,
        frames: timings.length,
        medianMs: timings[Math.floor(timings.length * 0.5)],
        p95Ms: timings[Math.floor(timings.length * 0.95)],
        peakVoices: result.peakVoices,
        decodedBuffers: result.decoded,
      });
    } finally {
      await context.close();
    }
  }
  save('Representative five-enemy Survival frame pacing with audio muted and enabled', {
    measures,
  });
}

async function online() {
  process.env.STRIKE_ONLINE_URL ??= base;
  const { connect, post, until } = await import('./online-clients.mjs');
  const { page, context, errors, requests } = await pageFor();
  const peers = [];
  try {
    const url = new URL(audioUrl);
    url.searchParams.set('mode', 'online');
    await page.goto(url.href);
    await page.getByLabel('Player name').fill('Audio QA');
    await button(page, 'Quick Match').click();
    const quickCode = await page.locator('.room-code').innerText();
    const quickResponse = await post('/api/quick', { name: 'Quick Audio peer', mage: 'fire' });
    assert.equal(quickResponse.status, 200);
    assert.equal(quickResponse.data.code, quickCode);
    const quickPeer = await connect(quickResponse.data);
    peers.push(quickPeer);
    await mix(page, 'menu');
    quickPeer.send({ type: 'ready', ready: true });
    await button(page, 'Ready').click();
    await button(page, 'Start Match').click();
    await page.locator('.touch-controls').waitFor();
    await mix(page, 'online', 'ambient-skywood');
    await button(page, 'Leave').click();
    quickPeer.leave();
    peers.pop();
    const leaveDialog = page.getByRole('button', { name: 'Leave Match', exact: true });
    if (await leaveDialog.isVisible()) await leaveDialog.click();
    if (!(await button(page, 'Create Private Room').isVisible())) await page.goto(url.href);
    await page.getByLabel('Player name').fill('Audio QA');
    await button(page, 'Create Private Room').click();
    const code = await page.locator('.room-code').innerText();
    await mix(page, 'menu');
    for (const [i, mage] of ['fire', 'lightning', 'wizard', 'wanderer', 'fire'].entries()) {
      const result = await post('/api/join', { name: 'Audio peer ' + (i + 1), mage, code });
      assert.equal(result.status, 200);
      peers.push(await connect(result.data));
    }
    await page.waitForFunction(
      () => document.querySelectorAll('.online-player-list li').length === 6,
    );
    for (const peer of peers) peer.send({ type: 'ready', ready: true });
    await button(page, 'Ready').click();
    await button(page, 'Start Match').click();
    await page.locator('.touch-controls').waitFor();
    await mix(page, 'online', 'ambient-skywood');
    await focusArena(page);
    await page.keyboard.press('f');
    await cue(page, 'wanderer-cast');
    await page.waitForFunction(
      () =>
        JSON.parse(document.querySelector('.online-host').dataset.state).players.find((p) => p.host)
          .shots === 1,
    );
    const castsBefore = (await probe(page)).cues.filter(
      (event) => event.cue === 'wanderer-cast',
    ).length;
    assert.equal(castsBefore, 1);
    for (const peer of peers) peer.hold({ fire: true, angle: -Math.PI / 2 });
    await until(
      () =>
        peers.every(
          (peer) => peer.state.players.find((p) => p.id === peer.credentials.id).shots > 1,
        ),
      6000,
    );
    for (const peer of peers) peer.hold({ fire: false });
    await button(page, 'Scoreboard').click();
    await page.locator('.score-controls summary').click();
    await page.getByRole('checkbox', { name: 'Low effects', exact: true }).check();
    await page.waitForFunction(() => window.sorceriftAudio().paused);
    await button(page, 'Close Scoreboard').click();
    await page.waitForFunction(() => !window.sorceriftAudio().paused);
    await page.waitForFunction(
      () => JSON.parse(document.querySelector('.online-host').dataset.state).phase === 'finished',
      null,
      { timeout: 100000 },
    );
    await page.waitForFunction(() => ['victory', 'defeat'].includes(window.sorceriftAudio().track));
    const result = await probe(page);
    assert.ok(result.peakVoices <= 12);
    assert.equal(result.contexts, 1);
    await button(page, 'Return Room to Lobby').click();
    await page.locator('.room-code').waitFor();
    await mix(page, 'menu', null);
    assert.deepEqual(errors, []);
    for (const peer of peers) peer.send({ type: 'ready', ready: true });
    await button(page, 'Ready').click();
    await button(page, 'Start Match').click();
    await page.locator('.touch-controls').waitFor();
    await mix(page, 'online', 'ambient-skywood');
    assert.deepEqual(errors, []);
    save(
      'Six-client Online casts, prediction deduplication, low effects, results, rematch transition and bounded voices',
      { peakVoices: result.peakVoices, droppedVoices: result.droppedVoices, requests },
    );
  } finally {
    for (const peer of peers) peer.leave();
    await context.close();
  }
}

try {
  if (scopes.has('ui')) await verifyMenu();
  if (scopes.has('training')) await training();
  if (scopes.has('movement')) await movement();
  if (scopes.has('survival')) await survival();
  if (scopes.has('performance')) await performanceCheck();
  if (scopes.has('online')) await online();
} finally {
  await browser.close();
}
