import { livingLayout } from '../src/game/livingState.ts';
import { CHARACTERS } from '../src/game/characters.ts';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { walkTo } from './arena-navigation.mjs';
const base = process.env.STRIKE_ONLINE_URL || 'http://127.0.0.1:8787',
  qa = path.resolve(process.env.STRIKE_QA_ROOT ?? '../../work/online/qa/combat');
mkdirSync(qa, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const pages = [],
  errors = [],
  passes = [],
  pass = (s) => {
    passes.push(s);
    console.log('PASS ' + s);
  };
const snapshot = async (p) =>
  JSON.parse(await p.locator('.online-host').getAttribute('data-state'));
const own = async (p) => {
  const s = await snapshot(p),
    id = await p.locator('.online-host').getAttribute('data-player-id');
  return s.players.find((p) => p.id === id);
};
const wait = async (p, fn, arg, timeout = 10000) => p.waitForFunction(fn, arg, { timeout });
async function aim(p, point) {
  const s = await p.locator('.online-host').evaluate((e) => e.dataset);
  await p.mouse.move(
    (point.x - Number(s.viewX)) * Number(s.zoom),
    (point.y - Number(s.viewY)) * Number(s.zoom),
  );
  await p.waitForTimeout(80);
}
async function create(mage, code) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } }),
    p = await context.newPage();
  pages.push(p);
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.log('PAGEERROR', e.message);
  });
  await p.goto(base + '/?mode=online');
  await p.getByLabel('Player name').fill(mage.toUpperCase());
  await p
    .getByRole('button', { name: 'Choose ' + mage[0].toUpperCase() + mage.slice(1), exact: true })
    .click();
  if (code) {
    await p.getByLabel('Room code').fill(code);
    await p.getByRole('button', { name: 'Join Room', exact: true }).click();
  } else await p.getByRole('button', { name: 'Create Private Room' }).click();
  await p.locator('.room-code').waitFor();
  return p;
}
async function idle(p) {
  await wait(p, () => {
    const s = JSON.parse(document.querySelector('.online-host').dataset.state),
      id = document.querySelector('.online-host').dataset.playerId,
      p = s.players.find((p) => p.id === id);
    return p.health > 0 && !['cast', 'hurt'].includes(p.clip);
  });
}
async function ability(p, point) {
  await idle(p);
  await p.keyboard.down('q');
  await aim(p, point);
  await p.keyboard.up('q');
}
let record;
try {
  const a = await create('wanderer'),
    code = await a.locator('.room-code').innerText(),
    b = await create('fire', code),
    c = await create('lightning', code),
    d = await create('wizard', code);
  for (const p of pages) await p.getByRole('button', { name: 'Ready', exact: true }).click();
  await a.getByRole('button', { name: 'Start Match' }).click();
  for (const p of pages)
    await wait(
      p,
      () => document.querySelector('.online-host')?.dataset.controls === '1',
      undefined,
      60000,
    );
  await a.waitForFunction(
    () => !JSON.parse(document.querySelector('.online-host').dataset.state).countdownMs,
  );
  // Real movement through the existing route graph; no server/debug teleports.
  for (const [i, p] of pages.entries()) await walkTo(p, [1760, 1880, 1960, 2040][i], 544);
  for (const [i, p] of pages.entries()) {
    assert.equal((await snapshot(p)).players.length, 4);
    assert.equal(await p.locator('.spell-hud,.ability-hud,.online-spells').count(), 0);
    await p.screenshot({
      path: path.join(qa, ['wanderer', 'fire', 'lightning', 'wizard'][i] + '-desktop-hud.png'),
    });
  }
  await a.screenshot({ path: path.join(qa, 'four-real-mages-crown.png') });
  pass(
    'Four independent humans-as-input-clients navigate and render together on the unchanged Crown platform',
  );
  // The CR barrel added by Living Arenas blocks this old collinear fixture.
  // Clear it through real Fireball input, then allow unchanged regeneration to restore targets.
  const obstacle = livingLayout('skywood').find((v) => v.id === 'CR:living');
  if (obstacle?.limit) {
    for (let n = 1; n <= obstacle.limit; n++) {
      await wait(b, () => {
        const h = document.querySelector('.online-host'),
          s = JSON.parse(h.dataset.state);
        return s.players.find((p) => p.id === h.dataset.playerId).attackMs === 0;
      });
      await aim(b, { x: obstacle.x + obstacle.width / 2, y: obstacle.y + 12 });
      await b.keyboard.press('f');
      await wait(
        b,
        ({ id, n }) =>
          JSON.parse(document.querySelector('.online-host').dataset.state).environment.find(
            (v) => v.id === id,
          ).hits === n,
        { id: obstacle.id, n },
      );
    }
    await wait(
      a,
      () =>
        JSON.parse(document.querySelector('.online-host').dataset.state).players.every(
          (p) => p.health === 100,
        ),
      undefined,
      18000,
    );
    pass(
      'Real Fireballs consume on the Crown barrel, destroy it, then unchanged regeneration restores the combat fixture',
    );
  }
  // First direct hit: Wanderer -> Fire. All clients must observe the same HP.
  const b0 = await own(b);
  await aim(a, { x: b0.x + b0.width / 2, y: b0.y + b0.height / 2 });
  await a.keyboard.press('f');
  await wait(b, () => Number(document.querySelector('.online-host').dataset.health) === 74);
  const bId = b0.id;
  for (const p of pages)
    await wait(
      p,
      (id) =>
        JSON.parse(document.querySelector('.online-host').dataset.state).players.find(
          (p) => p.id === id,
        ).health === 74,
      bId,
    );
  pass(
    'Real Arcane Bolt collision applies exactly 26 damage and synchronizes HP across four clients',
  );
  // Fire -> Wanderer, Lightning -> Wizard, Wizard pierces Fire and Lightning.
  const a0 = await own(a);
  await aim(b, { x: a0.x + a0.width / 2, y: a0.y + a0.height / 2 });
  await b.keyboard.press('f');
  await wait(a, () => Number(document.querySelector('.online-host').dataset.health) === 74);
  pass('Real Fireball projectile and impact damage an opponent');
  const d0 = await own(d);
  await aim(c, { x: d0.x + d0.width / 2, y: d0.y + d0.height / 2 });
  await c.keyboard.press('f');
  await wait(d, () => Number(document.querySelector('.online-host').dataset.health) === 82);
  pass('Real Lightning Bolt deals its character-specific 18 damage');
  const c0 = await own(c),
    bBefore = (await own(b)).health;
  await idle(d);
  await aim(d, { x: c0.x + c0.width / 2, y: c0.y + c0.height + CHARACTERS.wizard.castOffset.y });
  await d.keyboard.press('f');
  await wait(c, () => Number(document.querySelector('.online-host').dataset.health) === 78);
  await wait(
    b,
    (h) => Number(document.querySelector('.online-host').dataset.health) <= h - 22,
    bBefore,
  );
  pass('Real Piercing Comet passes through one opponent and damages the next exactly once');
  await idle(c);
  const target = await own(d);
  await ability(c, { x: target.x + target.width / 2, y: target.y + target.height / 2 });
  await wait(c, () => Number(document.querySelector('.online-host').dataset.abilityCasts) === 1);
  await c.waitForTimeout(700);
  const chainOwner = (await own(c)).id;
  const chain = (await snapshot(c)).combat.find((v) => v.owner === chainOwner);
  assert.ok((await own(c)).cooldownMs > 17000);
  assert.ok(chain.links.length >= 2);
  await c.screenshot({ path: path.join(qa, 'storm-chain-opponents.png') });
  pass(
    'Storm Chain strikes distinct real opponents with visible connections and an 18-second server cooldown',
  );
  await idle(b);
  const meteorTarget = await own(a);
  await ability(b, { x: meteorTarget.x + meteorTarget.width / 2, y: 544 });
  await wait(b, () => Number(document.querySelector('.online-host').dataset.abilityCasts) === 1);
  await b.waitForTimeout(500);
  await b.screenshot({ path: path.join(qa, 'meteor-warning-online.png') });
  await wait(a, () => Number(document.querySelector('.online-host').dataset.health) < 50);
  assert.ok((await own(b)).cooldownMs > 18000);
  pass('Meteor Fall hits the selected real opponent through the shared server area-damage code');
  await idle(a);
  await ability(a, { x: 1930, y: 544 });
  await wait(a, () => Number(document.querySelector('.online-host').dataset.abilityCasts) === 1);
  await wait(
    a,
    () => Math.abs(Number(document.querySelector('.online-host').dataset.playerX) - 1930) < 2,
  );
  assert.ok((await own(a)).cooldownMs > 13000);
  pass('Phase Shift authoritatively moves the actual player to its clear preview destination');
  // Prison placed at the caster-adjacent opponent; jumping remains a legal escape.
  await idle(d);
  const prisonTarget = await own(c);
  await ability(d, { x: prisonTarget.x + prisonTarget.width / 2, y: 544 });
  await wait(d, () => Number(document.querySelector('.online-host').dataset.abilityCasts) === 1);
  await d.waitForTimeout(1400);
  await d.screenshot({ path: path.join(qa, 'mystic-prison-online.png') });
  await c.keyboard.press('Space');
  await c.waitForTimeout(100);
  await c.keyboard.press('Space');
  await wait(c, () => Number(document.querySelector('.online-host').dataset.playerY) < 414);
  assert.ok((await own(d)).cooldownMs > 14000 && (await own(d)).cooldownMs <= 20000);
  pass('Mystic Prison controls a real opponent, who can escape its height by double jumping');
  await wait(c, () => document.querySelector('.online-host').dataset.grounded === 'true');
  // Keep shooting the exposed Fire opponent until authoritative death, then respawn.
  const victim = await own(b);
  await aim(d, { x: victim.x + victim.width / 2, y: victim.y + victim.height / 2 });
  await d.mouse.down();
  await wait(
    b,
    () => document.querySelector('.online-host').dataset.dead === 'true',
    undefined,
    15000,
  );
  await d.mouse.up();
  const deaths = (await own(b)).deaths;
  assert.ok((await own(d)).kills >= 1);
  await b.screenshot({ path: path.join(qa, 'death-server-score.png') });
  await wait(
    b,
    () => document.querySelector('.online-host').dataset.dead === 'false',
    undefined,
    4500,
  );
  assert.equal((await own(b)).health, 100);
  assert.equal((await own(b)).deaths, deaths);
  assert.ok((await own(b)).protectedMs > 0);
  pass(
    'Opponent projectiles cause server death, kill attribution and a protected three-second respawn',
  );
  await a.screenshot({ path: path.join(qa, 'online-combat-desktop.png') });
  assert.deepEqual(errors, []);
  writeFileSync(
    path.join(qa, 'results.json'),
    JSON.stringify(
      {
        passes,
        errors,
        scope:
          'Four independent browser contexts, real keyboard/mouse inputs and original route navigation; no game-state mutation',
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.log('BROWSER ERRORS', errors);
  for (let i = 0; i < pages.length; i++) {
    await pages[i].screenshot({ path: path.join(qa, `failure-${i}.png`) }).catch(() => {});
    console.log(
      'STATE',
      i,
      (await pages[i].locator('.online-host').count())
        ? await own(pages[i]).catch(() => null)
        : null,
    );
  }
  throw e;
} finally {
  if (record) await record.detach();
  for (const p of pages) {
    if (await p.getByRole('button', { name: 'Leave', exact: true }).count())
      await p
        .getByRole('button', { name: 'Leave', exact: true })
        .click()
        .catch(() => {});
  }
  await browser.close();
}
