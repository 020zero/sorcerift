// Browser navigation uses only real keyboard/touch input and observable physics
// snapshots. It never teleports the player or writes Phaser state.
import { readFileSync } from 'node:fs';
const layout = JSON.parse(
  readFileSync(new URL('../src/game/arena-layout.json', import.meta.url), 'utf8'),
);
const graphs = Object.fromEntries(
  ['skywood', 'marsh', 'citadel'].map((map) => [
    map,
    JSON.parse(
      readFileSync(new URL('./arena-routes/' + map + '-cover.json', import.meta.url), 'utf8'),
    ).edges,
  ]),
);
const tactical = JSON.parse(
  readFileSync(new URL('../src/game/tactical-layout.json', import.meta.url), 'utf8'),
).maps;
export const arenaLayout = layout;
const parent = (s) =>
  s.standingOnCover
    ? tactical[s.mapId].covers.find((c) => c.id === s.standingOnCover)?.platformId
    : s.platformId;
export const state = (p) => p.locator('.game-host').evaluate((e) => ({ ...e.dataset }));
const driver = (p) => (p.keyboard ? p : p.page());
const route = (from, to, map) => {
  const graph = graphs[map];
  const distance = new Map([[from, 0]]),
    paths = new Map([[from, []]]),
    queue = [from];
  while (queue.length) {
    queue.sort((a, b) => distance.get(a) - distance.get(b));
    const id = queue.shift();
    if (id === to) return paths.get(id);
    for (const e of graph.filter((e) => e.from === id)) {
      const cost = distance.get(id) + (e.jumps === 1 ? 1 : 4);
      if (cost < (distance.get(e.to) ?? Infinity)) {
        distance.set(e.to, cost);
        paths.set(e.to, [...paths.get(id), e]);
        if (!queue.includes(e.to)) queue.push(e.to);
      }
    }
  }
  throw Error(`No model route ${from} -> ${to}`);
};
async function release(p) {
  const k = driver(p).keyboard;
  await k.up('a');
  await k.up('d');
}
async function hopCover(p, c, d, touchControl) {
  const page = driver(p),
    k = page.keyboard,
    clock = Number((await state(p)).sessionSeconds),
    destination = d > 0 ? c.x + c.width + 24 : c.x - 24;
  const move = async (value) => {
    if (touchControl) return touchControl.move(value);
    await release(p);
    if (value) await k.down(value > 0 ? 'd' : 'a');
  };
  try {
    await move(d);
    if (touchControl) await touchControl.jump();
    else await k.press('Space');
    let stopped = false;
    for (let i = 0; i < 180; i++) {
      await page.waitForTimeout(18);
      const a = await state(p),
        elapsed = clock - Number(a.sessionSeconds),
        past = (Number(a.playerX) - destination) * d >= 0;
      if (past && !stopped) {
        await move(0);
        stopped = true;
      }
      if (a.dead === 'true' || a.paused === 'true') return;
      if (elapsed > 0.25 && a.grounded === 'true' && (past || parent(a) !== c.platformId)) return;
      if (elapsed > 1.6 && a.grounded === 'true') return;
    }
  } finally {
    await move(0);
    await release(p);
    await page.waitForTimeout(70);
  }
}
async function flat(p, x, touchControl) {
  const k = driver(p).keyboard,
    page = driver(p);
  const stop = async () => {
    if (touchControl) await touchControl.move(0);
    await release(p);
  };
  try {
    for (let i = 0; i < 100; i++) {
      const s = await state(p),
        delta = x - Number(s.playerX);
      if (Math.abs(delta) < 7) return;
      if (s.grounded !== 'true') return;
      const direction = Math.sign(delta),
        support = tactical[s.mapId].covers.find((c) => c.id === s.standingOnCover);
      if (
        support &&
        Number(s.playerY) > support.y + 1 &&
        (x < support.x - 14 || x > support.x + support.width + 14)
      ) {
        await hopCover(p, support, direction, touchControl);
        continue;
      }
      const blocking = tactical[s.mapId].covers
        .filter(
          (c) =>
            c.platformId === parent(s) &&
            s.standingOnCover !== c.id &&
            (direction > 0
              ? c.x + c.width + 14 < x && c.x - 14 > Number(s.playerX) - 6
              : c.x - 14 > x && c.x + c.width + 14 < Number(s.playerX) + 6),
        )
        .sort((a, b) => Math.abs(a.x - Number(s.playerX)) - Math.abs(b.x - Number(s.playerX)))[0];
      if (
        blocking &&
        Math.abs(
          (direction > 0 ? blocking.x - 14 : blocking.x + blocking.width + 14) - Number(s.playerX),
        ) < 48
      ) {
        await hopCover(p, blocking, direction, touchControl);
        if (parent(await state(p)) !== parent(s)) return;
        continue;
      }

      if (touchControl)
        await touchControl.move(
          Math.sign(delta) * Math.min(1, Math.max(0.22, Math.abs(delta) / 80)),
        );
      else {
        await k.up(delta > 0 ? 'a' : 'd');
        await k.down(delta > 0 ? 'd' : 'a');
      }
      await page.waitForTimeout(Math.min(180, Math.max(18, (Math.abs(delta) / 290) * 1000 - 18)));
      // Release before sampling again. Continuous corrections against a sampled
      // HUD can oscillate around the goal or walk over a platform edge.
      await stop();
      await page.waitForTimeout(70);
    }
  } finally {
    await stop();
    await page.waitForTimeout(70);
  }
}
async function flight(p, e, touchControl) {
  const page = driver(p),
    k = page.keyboard;
  await flat(p, e.takeoffX, touchControl);
  await page.waitForTimeout(60);
  const s = await state(p);
  if (parent(s) !== e.from) return;
  const clock = Number(s.sessionSeconds);
  let second = false;
  const setDirection = async (direction) => {
    if (touchControl) return touchControl.move(direction);
    await k.up(direction < 0 ? 'd' : 'a');
    if (direction) await k.down(direction < 0 ? 'a' : 'd');
    else await release(p);
  };
  const jump = async () => (touchControl ? touchControl.jump() : k.press('Space'));
  await setDirection(Math.sign(e.landingTargetX - Number(s.playerX)));
  if (e.jumps) await jump();
  try {
    for (let i = 0; i < 220; i++) {
      await page.waitForTimeout(18);
      const a = await state(p),
        elapsed = clock - Number(a.sessionSeconds),
        delta = e.landingTargetX - Number(a.playerX);
      if (e.jumps === 2 && !second && elapsed >= (e.secondJumpAt ?? 0.22)) {
        await jump();
        second = true;
      }
      await setDirection(Math.abs(delta) < 7 ? 0 : Math.sign(delta));
      if (a.dead === 'true') {
        await p.locator('.game-host[data-dead=false]').waitFor({ timeout: 5000 });
        return;
      }
      if (elapsed > 0.15 && a.grounded === 'true' && a.platformId) {
        if (a.platformId !== e.from) return;
      }
    }
  } finally {
    await setDirection(0);
    await release(p);
    await page.waitForTimeout(70);
  }
}
export async function walkTo(p, x, y = 1024, options = {}) {
  const current = await state(p),
    surfaces = layout.maps[current.mapId].platforms,
    goal = surfaces.find((p) => p.y === y && x >= p.x + 14 && x <= p.x + p.width - 14);
  if (!goal) throw Error(`No safe requested landing at ${x},${y}`);
  for (let iteration = 0; iteration < 25; iteration++) {
    await p
      .locator(".game-host[data-grounded=true][data-dead=false]:not([data-platform-id=''])")
      .waitFor({ timeout: 8000 });
    const s = await state(p);
    if (!s.platformId || s.grounded !== 'true') continue;
    if (parent(s) === goal.id) {
      await flat(p, x, options.touchControl);
      const after = await state(p);
      if (after.platformId === goal.id && Math.abs(Number(after.playerX) - x) < 9) return;
      continue;
    }
    const path = route(parent(s), goal.id, s.mapId);
    if (process.env.STRIKE_ROUTE_LOG) console.log('LEG', path[0], s.sessionSeconds);
    await flight(p, path[0], options.touchControl);
  }
  throw Error(`Could not reach ${goal.id} using real input: ${JSON.stringify(await state(p))}`);
}
