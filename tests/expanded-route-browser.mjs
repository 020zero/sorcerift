import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { walkTo, state } from './arena-navigation.mjs';
import { platformsFor } from '../src/game/config.ts';
const base = process.env.STRIKE_URL || 'http://127.0.0.1:4180',
  out = '../../work/phase10/traversal';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  records = [];
try {
  for (const [map, name, goals] of [
    ['skywood', 'Arcane Skywood', ['WR', 'CH', 'C0', 'CR']],
    ['marsh', 'Rune Marsh', ['WR', 'SH', 'C0', 'CR']],
    ['citadel', 'Gothic Citadel', ['WR', 'CH', 'C0', 'CR']],
  ]) {
    if (process.env.STRIKE_MAP && process.env.STRIKE_MAP !== map) continue;
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await p.goto(base);
    await p.getByRole('button', { name: 'Practice', exact: true }).click();
    await p.getByRole('button', { name: 'Training', exact: true }).click();
    await p.getByRole('button', { name: 'Select ' + name + ' arena', exact: true }).click();
    await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
    await p.getByRole('button', { name: 'Skip steps', exact: true }).click();
    await p.locator('.game-host[data-grounded=true]').waitFor();
    try {
      for (const id of goals) {
        const floor = platformsFor(map).find((v) => v.id === id),
          x = floor.x + floor.width * 0.5;
        console.log('TRAVEL', map, id, x, floor.y);
        await walkTo(p, x, floor.y);
        const reached = await state(p);
        records.push({
          map,
          goal: id,
          x: reached.playerX,
          y: reached.playerY,
          support: reached.platformId,
          grounded: reached.grounded,
        });
        await p.screenshot({ path: out + '/' + map + '-' + id + '.png' });
        console.log('PASS live traversal', map, id);
      }
    } catch (e) {
      await p.screenshot({ path: out + '/' + map + '-failure.png' });
      throw e;
    } finally {
      await p.close();
    }
  }
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        records,
        scope:
          'Actual Phaser keyboard movement and jumping. Solver graph suggests routes; browser observations prove landings. No player-state mutation or teleport.',
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
