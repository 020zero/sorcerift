import assert from 'node:assert/strict';
import { post, connect, until, sleep } from './online-clients.mjs';
const clients = [];
const pass = (s) => console.log('PASS ' + s);
try {
  const a = await connect((await post('/api/rooms', { name: 'Left', mage: 'wanderer' })).data);
  clients.push(a);
  const b = await connect(
    (await post('/api/join', { name: 'Right', mage: 'wizard', code: a.credentials.code })).data,
  );
  clients.push(b);
  a.send({ type: 'ready', ready: true });
  b.send({ type: 'ready', ready: true });
  await until(() => a.state.players.every((p) => p.ready));
  a.send({ type: 'start' });
  await until(() => b.state.phase === 'match');
  const own = (c) => c.state.players.find((p) => p.id === c.credentials.id),
    firstA = own(a),
    firstB = own(b);
  a.hold({ move: -1 });
  b.hold({ move: 1 });
  await until(() => own(a).x < firstA.x - 30 && own(b).x > firstB.x + 30);
  assert.equal(a.state.map, b.state.map);
  assert.equal(a.state.players.length, 2);
  pass('Two independent clients see authoritative positions and move simultaneously');
  a.hold({ move: 0 });
  b.hold({ move: 0 });
  a.jump++;
  b.jump++;
  await until(() => own(a).y < firstA.y - 40 && own(b).y < firstB.y - 40);
  a.jump++;
  b.jump++;
  await until(() => own(a).jumps === 0 && own(b).jumps === 0);
  pass('Independent simultaneous jumping and double-jump limits synchronize');
  a.hold({ move: 0 });
  b.hold({ move: 0 });
  await until(() => own(a).grounded && own(b).grounded);
  const x = own(a).x;
  a.frame({ move: 99 });
  await until(() => a.messages.some((m) => m.error === 'Invalid message'));
  await sleep(120);
  assert.ok(Math.abs(own(a).x - x) < 2);
  pass('Out-of-range movement input cannot alter server speed');
  clearInterval(a.timer);
  a.timer = null;
  a.frame({ move: 1 });
  await sleep(600);
  const stopped = own(a).x;
  await sleep(200);
  assert.ok(Math.abs(own(a).x - stopped) < 2);
  pass('Stale input expires instead of causing ghost movement');
  assert.equal(
    (await post('/api/join', { name: 'Late', mage: 'fire', code: a.credentials.code })).status,
    409,
  );
  pass('New joins are rejected after authoritative match start');
} finally {
  for (const c of clients) c.leave();
  await sleep(100);
}
