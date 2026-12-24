import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { post, connect, until, sleep } from './online-clients.mjs';
import { platformsFor, spawnsFor, pickupBoxesFor } from '../src/game/config.ts';
import { coverPartsFor } from '../src/game/tactics.ts';
import { livingLayout } from '../src/game/livingState.ts';
import { exactPhase } from '../src/game/phaseShift.ts';
import { clearRay } from '../src/game/targeting.ts';
const out = '../../work/phase10/environment-live',
  records = [];
mkdirSync(out, { recursive: true });
const body = (x, y) => ({ x: x - 14, y: y - 60, width: 28, height: 60 });
for (const map of ['skywood', 'marsh', 'citadel']) {
  const clients = [];
  try {
    const j = await post('/api/rooms', { name: 'Environment Host', mage: 'wanderer' });
    assert.equal(j.status, 200);
    const host = await connect(j.data);
    clients.push(host);
    host.send({ type: 'arena', map });
    for (let n = 2; n <= 6; n++) {
      const v = await post('/api/join', {
        name: 'Environment ' + n,
        mage: 'wanderer',
        code: j.data.code,
      });
      assert.equal(v.status, 200);
      clients.push(await connect(v.data));
    }
    await until(() => host.state.players.length === 6 && host.state.map === map);
    for (const c of clients) c.send({ type: 'ready', ready: true });
    await until(() => host.state.players.every((p) => p.ready));
    host.send({ type: 'start' });
    await until(() => host.state.phase === 'match' && !host.state.countdownMs);
    for (const c of clients) c.hold({ move: 0, fire: false });
    const walls = [...platformsFor(map), ...coverPartsFor(map)],
      own = (c) => c.state.players.find((p) => p.id === c.credentials.id);
    const phase = async (c, point) => {
      c.frame({ ability: point });
      await until(
        () => Math.abs(own(c).x + 14 - point.x) < 2 && Math.abs(own(c).y + 60 - point.y) < 2,
        8000,
      );
      await until(() => own(c).clip === 'idle');
    };
    let setup;
    for (const prop of livingLayout(map).filter((v) => v.limit > 0)) {
      for (const side of [-1, 1]) {
        const feet = { x: prop.x + prop.width / 2 + side * 110, y: prop.y + prop.height },
          from = { x: feet.x - side * 14, y: feet.y - 34 },
          to = { x: prop.x + prop.width / 2, y: prop.y + prop.height / 2 };
        if (exactPhase(body(feet.x, feet.y), feet, walls).valid && clearRay(from, to, walls)) {
          setup = { prop, feet, to };
          break;
        }
      }
      if (setup) break;
    }
    assert.ok(setup);
    await phase(host, setup.feet);
    const angle = Math.atan2(setup.to.y - (setup.feet.y - 34), setup.to.x - setup.feet.x);
    for (let hit = 1; hit <= setup.prop.limit; hit++) {
      await until(() => own(host).attackMs === 0);
      host.frame({ fire: true, angle });
      await until(
        () =>
          clients.every(
            (c) => c.state.environment.find((v) => v.id === setup.prop.id).hits === hit,
          ),
        7000,
      );
      host.frame({ fire: false });
    }
    assert.ok(
      clients.every(
        (c) => c.state.environment.find((v) => v.id === setup.prop.id).hits === setup.prop.limit,
      ),
    );
    const shooter = clients[1],
      victim = clients[2],
      v = own(victim),
      feet = { x: v.x + 14, y: v.y + 60 };
    let position;
    for (const offset of [-110, 110, -160, 160]) {
      const p = { x: feet.x + offset, y: feet.y };
      if (
        exactPhase(body(p.x, p.y), p, walls).valid &&
        clearRay({ x: p.x, y: p.y - 34 }, { x: feet.x, y: feet.y - 30 }, walls)
      ) {
        position = p;
        break;
      }
    }
    assert.ok(position);
    await phase(shooter, position);
    await until(() => !own(victim).protectedMs);
    shooter.frame({ fire: true, angle: Math.atan2(4, feet.x - position.x) });
    await until(() =>
      clients.every(
        (c) => c.state.players.find((p) => p.id === victim.credentials.id).health === 74,
      ),
    );
    shooter.frame({ fire: false });
    await until(() => own(victim).clip === 'idle');
    const pack = pickupBoxesFor(map)[0];
    await phase(victim, { x: pack.x + 20, y: pack.y + 40 });
    await until(() =>
      clients.every(
        (c) =>
          c.state.players.find((p) => p.id === victim.credentials.id).health === 100 &&
          !c.state.pickups[0].available,
      ),
    );
    assert.ok(host.state.pickups[0].remainingMs > 23000);
    assert.ok(host.state.pickups.slice(1).every((p) => p.available));
    records.push({
      map,
      players: 6,
      prop: setup.prop.id,
      propHits: setup.prop.limit,
      damage: 26,
      pickupRestoredTo: 100,
      independentPacks: true,
    });
    console.log(
      'PASS ' +
        map +
        ': real authoritative breakable hits/destroy state on six clients, exact damage and shared health-pack collection',
    );
  } finally {
    for (const c of clients) c.leave();
    await sleep(100);
  }
}
writeFileSync(
  out + '/results.json',
  JSON.stringify(
    {
      records,
      scope:
        'Six independent real WebSockets per map; actual Phase Shift and basic-spell input. No debug endpoints or direct state mutation. Central pack live; all three packs independently covered by unit tests.',
    },
    null,
    2,
  ),
);
