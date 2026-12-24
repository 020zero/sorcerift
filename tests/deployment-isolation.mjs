import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { mkdirSync, writeFileSync } from 'node:fs';
const production = process.env.SORCERIFT_PRODUCTION_URL,
  staging = process.env.SORCERIFT_STAGING_URL;
assert.ok(
  production && staging && production !== staging,
  'Two distinct explicit deployment URLs required',
);
const sockets = [],
  results = [];
const post = async (base, path, data) => {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify(data),
  });
  return { status: response.status, data: await response.json() };
};
async function socket(base, credentials) {
  const ws = new WebSocket(
    base.replace(/^http/, 'ws') + '/api/rooms/' + credentials.code + '/socket',
    ['strike-v1', credentials.token],
  );
  sockets.push(ws);
  return new Promise((resolve, reject) => {
    ws.once('unexpected-response', (_req, res) => {
      res.resume();
      resolve({ status: res.statusCode, ws });
    });
    ws.once('error', reject);
    ws.once('message', (raw) => resolve({ status: 101, ws, state: JSON.parse(String(raw)) }));
  });
}
try {
  const rooms = [];
  for (const base of [production, staging]) {
    const health = await fetch(base + '/api/health');
    assert.equal(health.status, 200);
    assert.equal((await health.json()).authority, 'durable-object');
    const created = await post(base, '/api/rooms', { name: 'Isolation QA', mage: 'wanderer' });
    assert.equal(created.status, 200);
    const connected = await socket(base, created.data);
    assert.equal(connected.status, 101);
    assert.equal(connected.state.players.length, 1);
    rooms.push(created.data);
  }
  for (const [i, base] of [production, staging].entries()) {
    const foreign = rooms[1 - i];
    assert.equal(
      (await post(base, '/api/join', { name: 'Foreign room', mage: 'fire', code: foreign.code }))
        .status,
      404,
      'Foreign room must not exist in this directory',
    );
    assert.ok(
      [401, 410].includes((await socket(base, foreign)).status),
      'Foreign room must not open a socket in the other namespace',
    );
    assert.equal(
      (await socket(base, { ...foreign, code: rooms[i].code })).status,
      401,
      'Foreign token must be rejected even for a real room in this environment',
    );
    const blocked = await fetch(base + '/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: [staging, production][i] },
      body: JSON.stringify({ name: 'Foreign origin', mage: 'wizard' }),
    });
    assert.equal(blocked.status, 403);
    results.push({
      base,
      health: true,
      ownRoomAndWss: true,
      foreignRoomRejected: true,
      foreignSocketRejected: true,
      crossOriginRejected: true,
    });
  }
  console.log(
    'PASS Both public Workers serve health and independent authenticated WSS rooms; cross-environment room codes, tokens and origins are rejected',
  );
  const qa = process.env.STRIKE_QA_ROOT;
  if (qa) {
    mkdirSync(qa, { recursive: true });
    writeFileSync(qa + '/isolation.json', JSON.stringify({ results }, null, 2));
  }
} finally {
  for (const ws of sockets) {
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'leave' }));
    ws.close();
  }
}
