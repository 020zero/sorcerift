import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
const root = process.env.STRIKE_QA_ROOT || '../../work/living-arenas/qa',
  review = process.env.STRIKE_REVIEW_URL || 'http://127.0.0.1:4176/',
  b = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  p = await b.newPage(),
  records = [];
try {
  for (const name of [
    'breakable-crate',
    'wind-fog-water',
    'fire-environment-reaction',
    'lightning-environment-reaction',
    'wizard-environment-reaction',
    ...(existsSync(root + '/breakable-barrel.mp4') ? ['breakable-barrel'] : []),
  ]) {
    const bytes = readFileSync(root + '/' + name + '.mp4');
    assert.ok(bytes.length > 1000);
    await p.goto(review + 'verify-player.html');
    await p.evaluate(
      (src) => {
        const v = document.querySelector('video');
        v.src = src;
        v.load();
      },
      review + 'qa/' + name + '.mp4',
    );
    await p.waitForFunction(() => document.querySelector('video').readyState >= 2, null, {
      timeout: 10000,
      polling: 100,
    });
    await p.evaluate(() => document.querySelector('video').play());
    await p.waitForFunction(() => document.querySelector('video').currentTime > 0.2, null, {
      timeout: 10000,
      polling: 100,
    });
    const v = await p.evaluate(() => {
      const v = document.querySelector('video');
      v.pause();
      return { width: v.videoWidth, height: v.videoHeight, time: v.currentTime };
    });
    assert.ok(v.width > 0 && v.height > 0 && v.time > 0.2);
    records.push({ name, bytes: bytes.length, ...v });
    console.log('PASS playable recording ' + name);
  }
  writeFileSync(root + '/recordings.json', JSON.stringify(records, null, 2));
} catch (e) {
  console.log(
    await p.evaluate(() => {
      const v = document.querySelector('video');
      return {
        ready: v?.readyState,
        time: v?.currentTime,
        duration: v?.duration,
        paused: v?.paused,
        ended: v?.ended,
        error: v?.error?.message,
        visibility: document.visibilityState,
      };
    }),
  );
  throw e;
} finally {
  await b.close();
}
