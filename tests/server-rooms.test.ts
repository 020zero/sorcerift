import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// Run the real Worker classes under Node: stub the Cloudflare base class and
// resolve the extensionless imports that the bundler normally handles.
const hooks = `import {existsSync} from 'node:fs';import {fileURLToPath} from 'node:url';
export async function resolve(s,c,next){
 if(s==='cloudflare:workers')return{url:'data:text/javascript,export class DurableObject{constructor(ctx,env){this.ctx=ctx;this.env=env}}',shortCircuit:true};
 if(s.startsWith('.')&&c.parentURL?.startsWith('file:')){const url=new URL(s+'.ts',c.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,c);}
 return next(s,c);
}`;
register('data:text/javascript,' + encodeURIComponent(hooks));
const entry = '../server/index.ts';
const { ArenaRoom, RoomDirectory } = await import(entry);

function context(saved = new Map<string, unknown>(), sockets: unknown[] = []) {
  const pending: Promise<unknown>[] = [];
  let ready: Promise<unknown> = Promise.resolve();
  return {
    saved,
    pending,
    get ready() {
      return ready;
    },
    getWebSockets: () => sockets,
    storage: {
      get: async (k: string) => saved.get(k),
      put: async (k: string, v: unknown) => {
        saved.set(k, structuredClone(v));
      },
      setAlarm: async () => {},
      deleteAll: async () => saved.clear(),
    },
    blockConcurrencyWhile(run: () => Promise<unknown>) {
      ready = run();
    },
    waitUntil(p: Promise<unknown>) {
      pending.push(p);
    },
  };
}
async function world() {
  const rooms = new Map<string, { room: any; ctx: ReturnType<typeof context> }>();
  const env: any = { MAX_PLAYERS: '6', MATCH_SECONDS: '180', DAILY_ROOM_LIMIT: '60' };
  env.ROOMS = {
    idFromName: (id: string) => id,
    get: (id: string) => ({
      fetch: async (r: Request) => {
        if (!rooms.has(id)) {
          const ctx = context();
          rooms.set(id, { room: new ArenaRoom(ctx, env), ctx });
          await ctx.ready;
        }
        return rooms.get(id)!.room.fetch(r);
      },
    }),
  };
  const ctx = context(),
    directory = new RoomDirectory(ctx, env);
  await ctx.ready;
  env.DIRECTORY = { idFromName: (id: string) => id, get: () => directory };
  const post = (path: string, value: unknown): Promise<Response> =>
    directory.fetch(
      new Request('https://game' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Client-Hash': 'test' },
        body: JSON.stringify(value),
      }),
    );
  return { rooms, env, post };
}
function connect(room: any, id: string) {
  const sent: any[] = [],
    ws = {
      readyState: 1,
      send: (text: string) => {
        sent.push(JSON.parse(text));
      },
      close: () => {},
      deserializeAttachment: () => ({ id }),
    };
  room.sockets.set(id, ws);
  Object.assign(room.game.players.get(id), {
    connected: true,
    ready: true,
    lastSeen: Date.now(),
    disconnectedAt: 0,
  });
  return { ws, sent };
}
async function pair() {
  const w = await world(),
    host = await (await w.post('/api/rooms', { name: 'Host', mage: 'fire' })).json();
  const guest = await (
    await w.post('/api/join', { name: 'Guest', mage: 'wizard', code: host.code })
  ).json();
  const { room, ctx } = w.rooms.get(host.code)!;
  return { ...w, host, guest, room, ctx, a: connect(room, host.id), b: connect(room, guest.id) };
}
const input = (seq: number) =>
  JSON.stringify({ type: 'input', input: { seq, move: 0, angle: 0, fire: false, jump: 0 } });

test('names with no visible characters are rejected', async () => {
  const { post } = await world();
  for (const name of ['<  >', '   ', '<>'])
    assert.equal((await post('/api/rooms', { name, mage: 'fire' })).status, 400);
  assert.equal((await post('/api/rooms', { name: ' < Ada > ', mage: 'fire' })).status, 200);
});
test('inputs in flight when a match ends are ignored, while replayed match inputs are still rejected', async () => {
  const { room, a } = await pair();
  assert.equal(room.game.start(), true);
  await room.webSocketMessage(a.ws, input(5));
  assert.deepEqual(a.sent, []);
  await room.webSocketMessage(a.ws, input(5));
  assert.deepEqual(a.sent, [{ type: 'error', error: 'Input rejected' }]);
  a.sent.length = 0;
  room.game.phase = 'finished';
  await room.webSocketMessage(a.ws, input(6));
  assert.deepEqual(a.sent, []);
});
test('a rematch keeps the room code joinable past the original listing time', async (t) => {
  const { room, ctx, post, host, a } = await pair();
  room.game.start();
  room.game.phase = 'finished';
  const start = Date.now();
  let now = start + 9 * 60000;
  t.mock.method(Date, 'now', () => now);
  await room.webSocketMessage(a.ws, '{"type":"rematch"}');
  await Promise.all(ctx.pending);
  now = start + 13 * 60000;
  assert.equal(
    (await post('/api/join', { name: 'Late', mage: 'fire', code: host.code })).status,
    200,
  );
});
test('players who lost their socket in a restart get the reconnect window, then leave the room', async (t) => {
  const { room, ctx, env, guest } = await pair();
  await room.save();
  const restartedContext = context(new Map(ctx.saved)),
    restarted = new ArenaRoom(restartedContext, env);
  await restartedContext.ready;
  assert.equal(restarted.game.players.size, 2);
  assert.ok([...restarted.game.players.values()].every((p: any) => !p.connected && !p.ready));
  connect(restarted, guest.id);
  const later = Date.now() + 31000;
  t.mock.method(Date, 'now', () => later);
  restarted.game.players.get(guest.id).lastSeen = later;
  await restarted.alarm();
  assert.deepEqual([...restarted.game.players.keys()], [guest.id]);
  assert.equal(restarted.host, guest.id);
});
test("waking from hibernation keeps sockets but does not reset a silent player's heartbeat", async () => {
  const { room, ctx, env, host, a, b } = await pair(),
    silent = Date.now() - 20000;
  room.game.players.get(host.id).lastSeen = silent;
  await room.save();
  const wokenContext = context(new Map(ctx.saved), [a.ws, b.ws]),
    woken = new ArenaRoom(wokenContext, env);
  await wokenContext.ready;
  assert.ok([...woken.game.players.values()].every((p: any) => p.connected && p.ready));
  assert.equal(woken.game.players.get(host.id).lastSeen, silent);
  await woken.alarm();
  assert.equal(woken.game.players.get(host.id).connected, false);
});
test('a room that fails to open gives its slot back', async () => {
  const { env, post } = await world(),
    working = env.ROOMS;
  for (const fetch of [
    async () => {
      throw new Error('offline');
    },
    async () => new Response('{}', { status: 409 }),
  ]) {
    env.ROOMS = { idFromName: (id: string) => id, get: () => ({ fetch }) };
    for (let n = 0; n < 7; n++)
      assert.notEqual(
        (await (await post('/api/rooms', { name: 'A', mage: 'fire' })).json()).error,
        'All free room slots are busy. Try shortly.',
      );
  }
  env.ROOMS = working;
  assert.equal((await post('/api/rooms', { name: 'A', mage: 'fire' })).status, 200);
});
test('a failed listing renewal is retried by the room alarm', async (t) => {
  const { room, ctx, env, post, host, a } = await pair();
  room.game.start();
  room.game.phase = 'finished';
  const start = Date.now();
  let now = start + 9 * 60000;
  t.mock.method(Date, 'now', () => now);
  const directory = env.DIRECTORY;
  env.DIRECTORY = {
    idFromName: (id: string) => id,
    get: () => ({
      fetch: async () => {
        throw new Error('offline');
      },
    }),
  };
  await room.webSocketMessage(a.ws, '{"type":"rematch"}');
  await Promise.all(ctx.pending);
  env.DIRECTORY = directory;
  for (const p of room.game.players.values()) p.lastSeen = now;
  await room.alarm();
  now = start + 13 * 60000;
  assert.equal(
    (await post('/api/join', { name: 'Late', mage: 'fire', code: host.code })).status,
    200,
  );
});
