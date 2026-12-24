import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { post, connect, until, sleep, base } from './online-clients.mjs';
const clients = [];
let checks = 0;
const pass = (s) => {
  checks++;
  console.log('PASS ' + s);
};
try {
  const created = await post('/api/rooms', { name: 'Host', mage: 'wanderer' });
  assert.equal(created.status, 200);
  assert.match(created.data.code, /^[A-Z2-9]{8}$/);
  assert.equal(created.data.token.length, 64);
  pass('Private room receives a random code and server-issued guest session');
  const a = await connect(created.data);
  clients.push(a);
  const join = await post('/api/join', { name: 'Friend', mage: 'fire', code: created.data.code });
  assert.equal(join.status, 200);
  const b = await connect(join.data);
  clients.push(b);
  await until(() => a.state.players.length === 2 && b.state.players.length === 2);
  assert.notEqual(a.credentials.id, b.credentials.id);
  pass('Two independent WebSocket clients share the same room and distinct identities');
  b.send({ type: 'arena', map: 'marsh' });
  await until(() => b.messages.some((m) => m.type === 'error'));
  assert.equal(a.state.map, 'skywood');
  a.send({ type: 'arena', map: 'marsh' });
  await until(() => b.state.map === 'marsh');
  pass('Only host changes the synchronized arena');
  b.send({ type: 'select', mage: 'lightning' });
  b.send({ type: 'ready', ready: true });
  a.send({ type: 'ready', ready: true });
  await until(() => a.state.players.every((p) => p.ready));
  assert.equal(a.state.players.find((p) => p.id === b.credentials.id).mage, 'lightning');
  pass('Character choice and readiness synchronize');
  const reconnectToken = { ...b.credentials };
  b.close();
  await until(() => a.state.players.find((p) => p.id === reconnectToken.id)?.connected === false);
  const reconnected = await connect(reconnectToken);
  clients.push(reconnected);
  assert.equal(reconnected.state.players.length, 2);
  assert.equal(reconnected.state.players.find((p) => p.id === reconnectToken.id).connected, true);
  pass('Disconnect and token-bound reconnection retain the same player');
  for (const mage of Array.from(
    { length: a.state.limit - 2 },
    (_, i) => ['fire', 'wizard'][i % 2],
  )) {
    const j = await post('/api/join', { name: mage, mage, code: a.credentials.code });
    assert.equal(j.status, 200);
    const c = await connect(j.data);
    clients.push(c);
  }
  assert.equal(
    (await post('/api/join', { name: 'Overflow', mage: 'fire', code: a.credentials.code })).status,
    409,
  );
  pass('Configured ' + a.state.limit + '-player capacity rejects an overflow join');
  const forged = new WebSocket(
    base.replace(/^http/, 'ws') + '/api/rooms/' + a.credentials.code + '/socket',
    ['strike-v1', '0'.repeat(64)],
  );
  const rejected = await new Promise((resolve) => {
    forged.on('unexpected-response', (_r, res) => {
      res.resume();
      resolve(res.statusCode);
    });
    forged.on('open', () => resolve(101));
    forged.on('error', () => resolve(401));
  });
  assert.equal(rejected, 401);
  forged.terminate();
  pass('Forged credentials cannot open a player socket');
  const bad = await fetch(base + '/api/rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://untrusted.example' },
    body: JSON.stringify({ name: 'x', mage: 'wizard' }),
  });
  assert.equal(bad.status, 403);
  pass('Cross-origin lobby requests are rejected');
  a.ws.send('{broken');
  await until(() => a.messages.some((m) => m.error === 'Invalid message'));
  a.send({ type: 'damage', id: b.credentials.id, amount: 100 });
  await until(() => a.messages.filter((m) => m.error === 'Invalid message').length >= 2);
  assert.equal(a.state.phase, 'lobby');
  pass('Malformed and invented damage messages cannot mutate room state');
  // Private rooms never enter the Quick Match pool.
  const quick = await post('/api/quick', { name: 'Quick One', mage: 'wizard' });
  const quick2 = await post('/api/quick', { name: 'Quick Two', mage: 'fire' });
  assert.equal(quick.status, 200);
  assert.equal(quick2.status, 200);
  assert.equal(quick.data.code, quick2.data.code);
  assert.notEqual(quick.data.code, a.credentials.code);
  const q = await connect(quick.data),
    q2 = await connect(quick2.data);
  clients.push(q, q2);
  pass('Quick Match joins an available public room and excludes private rooms');
  console.log(
    `Verified ${checks} foundation/lobby checks against the real local Durable Object runtime.`,
  );
} finally {
  for (const c of clients) c.leave();
  await sleep(100);
}
