import WebSocket from 'ws';
export const base = process.env.STRIKE_ONLINE_URL || 'http://127.0.0.1:8787';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function post(path, data) {
  const r = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return { status: r.status, data: await r.json() };
}
export async function until(fn, timeout = 7000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = fn();
    if (result) return result;
    await sleep(20);
  }
  throw new Error('Network condition timed out');
}
export async function connect(credentials) {
  const c = {
    credentials,
    state: null,
    messages: [],
    seq: 0,
    jump: 0,
    input: { move: 0, angle: 0, fire: false },
    ws: new WebSocket(base.replace(/^http/, 'ws') + '/api/rooms/' + credentials.code + '/socket', [
      'strike-v1',
      credentials.token,
    ]),
  };
  c.ws.on('message', (data) => {
    const m = JSON.parse(String(data));
    c.messages.push(m);
    if (m.type === 'state') c.state = m;
  });
  await new Promise((resolve, reject) => {
    c.ws.once('open', resolve);
    c.ws.once('error', reject);
  });
  c.send = (m) => {
    if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m));
  };
  c.frame = (extra = {}) => {
    c.seq = Math.max(c.seq, c.state?.players.find((p) => p.id === credentials.id)?.seq ?? 0) + 1;
    c.send({ type: 'input', input: { seq: c.seq, jump: c.jump, ...c.input, ...extra } });
  };
  c.heartbeat = setInterval(() => c.send({ type: 'ping', sent: Date.now() }), 4000);
  c.hold = (input) => {
    Object.assign(c.input, input);
    c.frame();
    if (!c.timer) c.timer = setInterval(() => c.frame(), 1000 / 30);
  };
  c.close = () => {
    clearInterval(c.heartbeat);
    clearInterval(c.timer);
    c.ws.close();
  };
  c.leave = () => {
    c.send({ type: 'leave' });
    c.close();
  };
  await until(() => c.state);
  c.seq = c.state.players.find((p) => p.id === credentials.id)?.seq ?? 0;
  return c;
}
