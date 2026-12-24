// Actual gameplay canvases, captured through the existing Practice UI.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:8787',
  out = path.resolve(process.env.STRIKE_QA_ROOT || '../../work/arenas-redesign/captures');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  evidence = [];
try {
  for (const [id, name] of [
    ['skywood', 'Arcane Skywood'],
    ['marsh', 'Rune Marsh'],
    ['citadel', 'Gothic Citadel'],
  ]) {
    const p = await browser.newPage({ viewport: { width: 1000, height: 850 } });
    await p.goto(base);
    await p.getByRole('button', { name: 'Practice', exact: true }).click();
    await p.getByRole('button', { name: 'Select ' + name + ' arena', exact: true }).click();
    await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
    await p.waitForFunction((id) => {
      const d = document.querySelector('.game-host')?.dataset;
      return d?.mapId === id && d.grounded === 'true' && d.characterActive === 'true';
    }, id);
    await p.waitForTimeout(650);
    const state = await p.locator('.game-host').evaluate((e) => ({ ...e.dataset }));
    assert.equal(state.mapId, id);
    assert.equal(state.worldWidth, '3840');
    assert.equal(state.worldHeight, '1600');
    await p.addStyleTag({
      content: 'main.is-playing > :not(.game-host){visibility:hidden!important}',
    });
    await p.locator('.game-host canvas').screenshot({ path: path.join(out, id + '.png') });
    evidence.push({
      id,
      name,
      state,
      viewport: p.viewportSize(),
      capture:
        'Actual unmodified Phaser gameplay canvas; React HUD hidden with a capture-only stylesheet; simulation and camera unmodified.',
    });
    await p.close();
    console.log('Captured ' + name);
  }
  writeFileSync(path.join(out, 'capture-record.json'), JSON.stringify(evidence, null, 2));
} finally {
  await browser.close();
}
