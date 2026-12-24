import { walkTo } from './arena-navigation.mjs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const executablePath =
  process.env.STRIKE_BROWSER ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].find(existsSync);
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  reducedMotion: 'reduce',
});
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const root = path.resolve('../..');
const qa = path.resolve(process.env.STRIKE_QA_ROOT ?? path.join(root, 'work/qa'));
mkdirSync(qa, { recursive: true });
const metric = async (name) =>
  Number(await page.locator('.game-host').getAttribute(`data-${name}`));
const hold = async (key, ms) => {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
  await page.waitForTimeout(220);
};
const pass = (name) => console.log(`PASS ${name}`);
try {
  await page.goto(process.env.STRIKE_URL || 'http://127.0.0.1:5173/');
  await page.getByRole('button', { name: 'Practice' }).waitFor({ timeout: 30000 });
  await page.screenshot({ path: path.join(qa, 'menu.png') });
  pass('client-loaded Phaser reaches ready state without startup errors');
  await page.getByRole('button', { name: 'Guide' }).click();
  await page.locator('.guide-screen').waitFor();
  assert.match(await page.locator('.guide-screen').innerText(), /Move/);
  await page.keyboard.press('Escape');
  await page.locator('.guide-screen').waitFor({ state: 'hidden' });
  pass('help opens and closes with Escape');
  await page.getByRole('button', { name: 'Private Room' }).click();
  await page.getByRole('heading', { name: 'PRIVATE ROOMS' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Create Private Room' }).count(), 1);
  await page.getByRole('button', { name: 'Back to Practice' }).click();
  pass('online opens the real room menu and returns cleanly to Practice');
  await page.getByRole('button', { name: 'Practice' }).click();
  await page.getByRole('button', { name: 'START PRACTICE' }).click();
  await page.waitForTimeout(800);
  assert.ok(
    Math.abs((await metric('player-y')) - 1024) < 2,
    `spawn feet must align with ground, actual ${await metric('player-y')}`,
  );
  assert.equal(await page.locator('.game-host').getAttribute('data-grounded'), 'true');
  pass('Mage lands on the starting island with aligned collision body');
  const x0 = await metric('player-x');
  await hold('d', 450);
  assert.ok((await metric('player-x')) > x0 + 90);
  pass('D movement changes the actual Phaser player position');
  await walkTo(page, 838, 912);
  assert.ok(Math.abs((await metric('player-y')) - 912) < 2);
  pass('jump and solid platform landing work on the expanded route');
  await page.keyboard.press('Escape');
  await page.getByRole('heading', { name: 'Take a breath.' }).waitFor();
  const frozen = await metric('session-seconds');
  const frozenX = await metric('player-x');
  await hold('d', 700);
  assert.equal(await metric('session-seconds'), frozen);
  assert.equal(await metric('player-x'), frozenX);
  pass('pause freezes both timer and physics');
  await page.getByRole('button', { name: 'Restart session' }).click();
  await page.waitForTimeout(300);
  assert.ok(Math.abs((await metric('player-x')) - 640) < 2);
  assert.ok((await metric('session-seconds')) > 299);
  pass('restart clears previous position and timer');
  await walkTo(page, 1920, 1024);
  await walkTo(page, 3330, 1024);
  assert.ok((await metric('player-x')) > 3200);
  assert.ok(Math.abs((await metric('player-y')) - 1024) < 2);
  pass('real jumps cross both expanded routes and safely reach the eastern sanctuary');
  await page.context().setOffline(true);
  const offlineX = await metric('player-x');
  await hold('a', 350);
  assert.ok((await metric('player-x')) < offlineX - 60);
  await page.context().setOffline(false);
  pass('already-loaded practice keeps running without an internet connection');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.getByRole('heading', { name: 'Take a breath.' }).waitFor();
  await page.getByRole('button', { name: 'RESUME EXPLORATION' }).click();
  pass('window focus loss automatically pauses the session');
  await page.screenshot({ path: path.join(qa, 'practice.png') });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Return to menu' }).click();
  await page.getByRole('button', { name: 'Practice' }).waitFor();
  await page
    .locator('.home-utilities')
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  const reduced = page.getByRole('checkbox', { name: /Reduced motion/ });
  await reduced.uncheck();
  await reduced.check();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Practice' }).waitFor();
  await page
    .locator('.home-utilities')
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  assert.equal(await page.getByRole('checkbox', { name: /Reduced motion/ }).isChecked(), true);
  await page.getByRole('button', { name: 'Close dialog' }).click();
  pass('reduced-motion preference survives reload');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(qa, 'narrow.png') });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert.equal(overflow, false);
  pass('390px menu has no horizontal overflow (emulation only)');
  assert.deepEqual(errors, []);
  pass('no browser runtime errors through menu, gameplay, and refresh');
} finally {
  await browser.close();
}
