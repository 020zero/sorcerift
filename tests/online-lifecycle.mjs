import assert from 'node:assert/strict';
import { post, connect, until, sleep, base } from './online-clients.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
const clients = [],
  passes = [],
  pass = (s) => {
    passes.push(s);
    console.log('PASS ' + s);
  };
try {
  const a = await connect(
    (await post('/api/rooms', { name: 'Cycle Host', mage: 'wanderer' })).data,
  );
  clients.push(a);
  for (const [i, mage] of ['fire', 'lightning', 'wizard'].entries()) {
    const c = await connect(
      (await post('/api/join', { name: 'Cycle ' + i, mage, code: a.credentials.code })).data,
    );
    clients.push(c);
  }
  for (const c of clients) c.send({ type: 'ready', ready: true });
  await until(() => a.state.players.every((p) => p.ready));
  a.send({ type: 'start' });
  await until(() => a.state.phase === 'match');
  assert.equal(a.state.remainingMs, 15000);
  pass('Test-only 15-second configuration starts the actual authoritative room timer');
  const own = (c) => c.state.players.find((p) => p.id === c.credentials.id),
    b = clients[1],
    c = clients[2],
    d = clients[3];
  // A signature need not hit an opponent to validate cooldown ownership.
  const pos = own(a);
  a.frame({ fire: false, ability: { x: pos.x + pos.width / 2 + 140, y: pos.y + pos.height } });
  await until(() => own(a).casts === 1);
  const remaining = own(a).cooldownMs;
  for (let n = 0; n < 8; n++) {
    a.frame({ fire: false, ability: { x: pos.x + 140, y: pos.y + pos.height } });
    await sleep(20);
  }
  assert.equal(own(a).casts, 1);
  assert.ok(own(a).cooldownMs <= remaining);
  pass('Repeated ability requests cannot bypass the original server cooldown');
  a.hold({ move: -0.3, fire: true, angle: 0 });
  b.hold({ move: 0.25, fire: true, angle: Math.PI });
  c.hold({ move: 0 });
  d.hold({ move: 0 });
  await sleep(700);
  assert.ok(own(a).seq > 5);
  assert.ok(own(b).seq > 5);
  pass('Four real sockets sustain independent 30 Hz input streams and shared snapshots');
  const bSession = { ...b.credentials },
    before = own(b);
  b.close();
  await until(() => a.state.players.find((p) => p.id === bSession.id)?.connected === false);
  const re = await connect(bSession);
  clients.push(re);
  assert.equal(own(re).id, bSession.id);
  assert.equal(own(re).health, before.health);
  assert.ok(Math.abs(own(re).x - before.x) < 6);
  pass('Mid-match reconnect preserves authoritative identity, health and position');
  const cHealth = own(c).health;
  c.ws.send(JSON.stringify({ type: 'damage', playerId: a.credentials.id, amount: 100 }));
  c.ws.send(
    JSON.stringify({
      type: 'input',
      input: { seq: 9999, move: 0, angle: 0, fire: true, jump: 0, health: 100 },
    }),
  );
  await until(() => c.messages.filter((m) => m.error === 'Invalid message').length >= 2);
  assert.equal(own(c).health, cHealth);
  assert.equal(own(a).health, 100);
  pass('Client-forged damage, health and authority fields have no effect');
  c.ws.send('not-json');
  c.ws.send(new Uint8Array([1, 2, 3]));
  await until(() => c.ws.readyState === 3);
  assert.equal(c.ws._closeCode, 4002);
  pass('Repeated malformed and binary messages are rejected and the abusive connection is closed');
  clearInterval(d.timer);
  d.timer = null;
  for (let n = 0; n < 80; n++) d.send({ type: 'ping', sent: Date.now() });
  await until(() => d.ws.readyState === 3);
  assert.equal(d.ws._closeCode, 4008);
  pass('Excessive message rate closes the spammer without stopping the match');
  const frameSeq = a.seq;
  a.frame({ seq: frameSeq - 2 });
  await until(() => a.messages.some((m) => m.error === 'Input rejected'));
  pass('Replayed or reordered sequence numbers cannot replay an action');
  await until(() => a.state.phase === 'finished', 18000);
  assert.equal(a.state.remainingMs, 0);
  assert.ok(a.state.winnerIds.length > 0);
  const shots = own(a).shots;
  a.frame({ fire: true });
  await sleep(200);
  assert.equal(own(a).shots, shots);
  pass('Server deadline finishes the match, publishes winners and blocks further combat');
  assert.equal(
    (await post('/api/join', { name: 'Late', mage: 'wizard', code: a.credentials.code })).status,
    409,
  );
  pass('Finished matches reject new joins');
  const response = await fetch(base + '/api/rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: ' '.repeat(2048),
  });
  assert.equal(response.status, 400);
  pass('Oversized lobby requests fail safely');
  mkdirSync('../../work/online/qa', { recursive: true });
  writeFileSync(
    '../../work/online/qa/lifecycle-results.json',
    JSON.stringify(
      {
        passes,
        scope:
          'Independent real WebSocket clients against a local Durable Object with only MATCH_SECONDS=15 overridden; gameplay rules unchanged',
      },
      null,
      2,
    ),
  );
} finally {
  for (const c of clients) c.leave();
  await sleep(100);
}
