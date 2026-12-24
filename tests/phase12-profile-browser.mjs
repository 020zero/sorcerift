import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const boss = Number(process.env.STRIKE_BOSS_WAVE || 0),
  sampleMs = Number(process.env.STRIKE_SAMPLE_MS || (boss ? 20000 : 6500));
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4182',
  out = process.env.STRIKE_QA_ROOT || '../../work/phase12/profile';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  records = [],
  errors = [];
const pct = (a, n) => a.sort((a, b) => a - b)[Math.floor((a.length - 1) * n)];
try {
  for (const [map, name, low] of [
    ['skywood', 'Arcane Skywood', false],
    ['marsh', 'Rune Marsh', false],
    ['citadel', 'Gothic Citadel', false],
    ['skywood', 'Arcane Skywood', true],
  ]) {
    if (
      process.env.STRIKE_SINGLE_MAP &&
      (map !== process.env.STRIKE_SINGLE_MAP || (low && process.env.STRIKE_LOW_ONLY !== '1'))
    )
      continue;
    if (process.env.STRIKE_LOW_ONLY === '1' && !low) continue;
    const ctx = await browser.newContext({
        viewport: { width: 844, height: 390 },
        hasTouch: true,
        isMobile: true,
      }),
      p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    if (low)
      await ctx.addInitScript(() =>
        localStorage.setItem('sorcerift.controls', JSON.stringify({ lowEffects: true })),
      );
    await ctx.route(
      /(?:\/src\/survival\/model.ts(?:\?.*)?|\/assets\/SurvivalApp-[^/]+\.js)$/,
      async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          body: (await response.text()).replace(
            /snapshot\(\)\s*\{/,
            'snapshot(){window.__survivalRun=this;if(!window.__perfFixture){window.__perfFixture=true;this.wave=' +
              String(boss ? boss - 1 : 3) +
              ';this.queue=[];this.warnings=[];this.beginWave();this.hero.body.x=1986;this.hero.body.y=this.game.pickups[0].box.y-20;this.hero.body.grounded=true;this.hero.life.protectedUntil=Infinity;}',
          ),
        });
      },
    );
    await ctx.route(/OnlineScene.*\.(?:ts|js)(?:\?.*)?$/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: (await response.text()).replace(
          /super\(["']online-arena["']\)/,
          (m) => m + ';window.__survivalScene=this',
        ),
      });
    });
    await p.goto(base);
    await p.getByRole('button', { name: 'Practice', exact: true }).click();
    await p.getByRole('button', { name: 'Survival', exact: true }).click();
    await p.getByRole('button', { name: 'Select ' + name + ' arena', exact: true }).click();
    await p.getByRole('button', { name: 'Difficulty normal', exact: true }).click();
    await p.getByRole('button', { name: 'START SURVIVAL', exact: true }).click();
    await p.waitForFunction((count) => window.__survivalRun?.enemies.size === count, boss ? 3 : 5, {
      timeout: 20000,
    });
    const cdp = await ctx.newCDPSession(p);
    if (process.env.STRIKE_CPU_THROTTLE)
      await cdp.send('Emulation.setCPUThrottlingRate', {
        rate: Number(process.env.STRIKE_CPU_THROTTLE),
      });
    if (process.env.CPU_PROFILE) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.start');
    }
    await p.evaluate(() => {
      window.__hudMutations = 0;
      window.__mutations = new MutationObserver((rs) => {
        window.__hudMutations += rs.filter((r) =>
          r.target.closest?.('.survival-hud,.touch-controls'),
        ).length;
      });
      window.__mutations.observe(document.querySelector('.survival-match'), {
        subtree: true,
        attributes: true,
        childList: true,
        characterData: true,
      });
      const s = window.__survivalScene,
        r = window.__survivalRun;
      window.__publications = [];
      s.connection.subscribe(() => window.__publications.push(performance.now()));
      window.__frames = [];
      window.__simulationCosts = [];
      window.__frozenSnapshot = s.state;
      window.__frozenSnapshotText = JSON.stringify(s.state);
      window.__labelRedraws = 0;
      for (const r of s.players.values()) {
        const text = r.label.updateText;
        r.label.updateText = function (...a) {
          window.__labelRedraws++;
          return text.apply(this, a);
        };
      }
      const advance = r.advance;
      r.advance = function (...args) {
        const t = performance.now();
        const v = advance.apply(this, args);
        window.__simulationCosts.push(performance.now() - t);
        return v;
      };
      const update = s.sys.sceneUpdate;
      s.sys.sceneUpdate = function (...args) {
        const t = performance.now();
        update.apply(this, args);
        window.__frames.push({
          at: performance.now(),
          cost: performance.now() - t,
          actors: r.enemies.size,
          objects: s.children.list.length,
          snapshots: s.snapshots.length,
          pending: s.prediction.steps.length,
          projectiles: [...r.game.players.values()].reduce(
            (n, p) => n + p.combat.projectiles.length,
            0,
          ),
        });
      };
    });
    await p.waitForTimeout(sampleMs);
    if (process.env.CPU_PROFILE) {
      const cpu = await cdp.send('Profiler.stop');
      writeFileSync(
        out + '/' + map + (low ? '-low' : '') + '-cpu.json',
        JSON.stringify(cpu.profile),
      );
    }
    const data = await p.evaluate(() => ({
      publicationTimes: window.__publications,
      hudMutations: window.__hudMutations,
      memory: performance.memory
        ? { used: performance.memory.usedJSHeapSize, total: performance.memory.totalJSHeapSize }
        : null,
      frames: window.__frames,
      simulation: window.__simulationCosts,
      decisions: [...window.__survivalRun.enemies.values()].map((e) => ({
        kind: e.kind,
        decisions: e.brain?.decisions,
        paths: e.brain?.pathSearches,
        shots: window.__survivalRun.game.players.get(e.id).combat.shots,
      })),
      immutableSnapshot: JSON.stringify(window.__frozenSnapshot) === window.__frozenSnapshotText,
      labelRedraws: window.__labelRedraws,
      objects: window.__survivalScene.children.list.length,
    }));
    assert.ok(data.frames.length > 100);
    assert.ok(
      data.immutableSnapshot,
      'Local renderer history must not mutate when the simulation advances',
    );
    assert.ok(data.frames.every((f) => f.actors === (boss ? 3 : 5)));
    assert.ok(data.decisions.some((e) => e.shots > 0));
    const intervals = data.frames.slice(1).map((f, i) => f.at - data.frames[i].at),
      mean = intervals.reduce((a, b) => a + b, 0) / intervals.length,
      record = {
        map,
        lowEffects: low,
        cpuThrottle: Number(process.env.STRIKE_CPU_THROTTLE || 1),
        publicationHz: data.publicationTimes.length / (sampleMs / 1000),
        bossWave: boss,
        sampleMs,
        publicationGapP95: pct(
          data.publicationTimes.slice(1).map((t, i) => t - data.publicationTimes[i]),
          0.95,
        ),
        hudMutations: data.hudMutations,
        memory: data.memory,
        frames: data.frames.length,
        frameP99Ms: pct([...intervals], 0.99),
        frameVariance: intervals.reduce((n, v) => n + (v - mean) ** 2, 0) / intervals.length,
        frameMedianMs: pct([...intervals], 0.5),
        frameP95Ms: pct([...intervals], 0.95),
        sceneP95Ms: pct(
          data.frames.map((f) => f.cost),
          0.95,
        ),
        simulationP95Ms: pct(data.simulation, 0.95),
        maxProjectiles: Math.max(...data.frames.map((f) => f.projectiles)),
        sceneObjects: data.objects,
        maxSceneObjects: Math.max(...data.frames.map((f) => f.objects)),
        maxSnapshots: Math.max(...data.frames.map((f) => f.snapshots)),
        maxPendingSteps: Math.max(...data.frames.map((f) => f.pending)),
        labelRedraws: data.labelRedraws,
        decisions: data.decisions,
      };
    assert.ok(record.maxSnapshots <= 12 && record.maxPendingSteps <= 120);
    assert.ok(record.frameP95Ms < 100);
    assert.ok(record.sceneP95Ms < 30);
    assert.ok(
      record.labelRedraws < 30,
      'Unchanged role labels must not reraster every rendered frame',
    );
    await p.screenshot({ path: out + '/' + map + (low ? '-low' : '') + '-phone.png' });
    records.push(record);
    console.log('PASS five-AI performance', JSON.stringify(record));
    await ctx.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        records,
        errors,
        scope:
          'Phase 12 fresh phone-emulated Chrome measurement with five active AI. CPU_PROFILE adds V8 sampling overhead when explicitly set. Test-only wave-four or explicit boss-wave/courtyard fixture and infinite player spawn shield keep the benchmark at five enemies. No enemy health or combat timing is altered. Not a physical-device FPS claim.',
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
