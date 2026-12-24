import assert from 'node:assert/strict';
import { post, connect, until, sleep } from './online-clients.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
const clients = [],
  passes = [],
  out = process.env.STRIKE_QA_ROOT || '../../work/phase10/capacity';
mkdirSync(out, { recursive: true });
const pass = (t) => {
  passes.push(t);
  console.log('PASS ' + t);
};
try {
  const room = await post('/api/rooms', { name: 'Same Mage', mage: 'wanderer' });
  assert.equal(room.status, 200);
  const a = await connect(room.data);
  clients.push(a);
  for (const mage of ['fire', 'lightning', 'wizard', 'wanderer', 'fire']) {
    const join = await post('/api/join', { name: 'Same Mage', mage, code: room.data.code });
    assert.equal(join.status, 200);
    clients.push(await connect(join.data));
  }
  await until(() => a.state.players.length === 6);
  assert.equal(a.state.limit, 6);
  assert.equal(new Set(a.state.players.map((p) => p.slot)).size, 6);
  assert.equal(
    (await post('/api/join', { name: 'Seventh', mage: 'wizard', code: room.data.code })).status,
    409,
  );
  pass(
    'Six distinct players, duplicate Mage/name selections, stable P1–P6 slots and seventh-player rejection',
  );
  for (const c of clients) c.send({ type: 'ready', ready: true });
  await until(() => a.state.players.every((p) => p.ready));
  a.send({ type: 'start' });
  await until(() => a.state.phase === 'match' && !a.state.countdownMs);
  const xs = new Map(a.state.players.map((p) => [p.id, p.x]));
  for (const [i, c] of clients.entries()) {
    c.jump = 1;
    c.hold({ move: i % 2 ? 0.5 : -0.5, fire: true, angle: -Math.PI / 2 });
  }
  await until(() => a.state.players.every((p) => p.shots >= 1));
  assert.ok(a.state.players.every((p) => p.x !== xs.get(p.id)));
  pass('All six independently move, jump and release actual authoritative projectiles');
  for (const c of clients) {
    clearInterval(c.timer);
    c.timer = null;
    c.frame({ move: 0, fire: false });
  }
  const lost = clients[5],
    id = lost.credentials.id,
    slot = a.state.players.find((p) => p.id === id).slot;
  lost.close();
  await until(() => a.state.players.find((p) => p.id === id).connected === false);
  const back = await connect(lost.credentials);
  clients.push(back);
  assert.equal(back.state.players.find((p) => p.id === id).slot, slot);
  assert.equal(back.state.players.length, 6);
  pass('Six-player reconnect keeps the authoritative identity and original slot');
  await until(() => a.state.phase === 'finished', 22000);
  assert.ok(
    clients
      .filter((c) => c.ws.readyState === 1)
      .every((c) => JSON.stringify(c.state.winnerIds) === JSON.stringify(a.state.winnerIds)),
  );
  a.send({ type: 'rematch' });
  await until(() => a.state.phase === 'lobby');
  assert.ok(a.state.players.every((p) => !p.ready));
  pass('Six-player results agree and explicit rematch returns all players to unready lobby');
  for (const c of clients) c.leave();
  const quick = [];
  for (let i = 0; i < 7; i++) {
    const j = await post('/api/quick', { name: 'Quick ' + i, mage: 'wizard' });
    assert.equal(j.status, 200);
    quick.push(j.data);
    clients.push(await connect(j.data));
  }
  assert.equal(new Set(quick.slice(0, 6).map((p) => p.code)).size, 1);
  assert.notEqual(quick[6].code, quick[0].code);
  assert.notEqual(quick[0].code, room.data.code);
  pass(
    'Quick Match allocates six slots, opens another public room for player seven, and excludes private rooms',
  );
  writeFileSync(
    out + '/results.json',
    JSON.stringify(
      {
        passes,
        clients: 6,
        scope:
          'Real independent WebSockets against isolated local Durable Objects; test-only 15-second round',
      },
      null,
      2,
    ),
  );
} finally {
  for (const c of clients) c.leave();
  await sleep(100);
}
