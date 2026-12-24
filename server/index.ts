import { Samples } from '../src/performance/stats';
import { packSnapshot } from '../src/online/packed';
import { DurableObject } from 'cloudflare:workers';
import { Fighter, MatchSimulation } from '../src/online/simulation';
import { NET } from '../src/online/rules';
import { parseMessage } from '../src/online/protocol';
import { MAGE_IDS, type MageId } from '../src/game/characters';
interface Env {
  ROOMS: DurableObjectNamespace<ArenaRoom>;
  DIRECTORY: DurableObjectNamespace<RoomDirectory>;
  ASSETS: Fetcher;
  MAX_PLAYERS?: string;
  MATCH_SECONDS?: string;
  DAILY_ROOM_LIMIT?: string;
  CLIENT_OPEN_ROOMS?: string;
  CLIENT_DAILY_ROOMS?: string;
  ALLOWED_ORIGINS?: string;
}
const json = (v: unknown, status = 200) =>
  Response.json(v, { status, headers: { 'Cache-Control': 'no-store' } });
const error = (message: string, status = 400) => json({ error: message }, status);
const bounded = (v: string | undefined, fallback: number, min: number, max: number) =>
  v && Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Math.floor(Number(v)))) : fallback;
const random = () => crypto.randomUUID().replaceAll('-', '');
async function hash(value: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
  )
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
// One IPv6 customer controls a whole /64, so count that range as one visitor.
export function clientNetwork(ip: string) {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head, tail] = ip.split('::'),
    left = head ? head.split(':') : [],
    right = tail ? tail.split(':') : [],
    gap = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array<string>(gap).fill('0'), ...right].slice(0, 4).join(':');
}
async function body(request: Request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json'))
    throw new Error('JSON required');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('JSON required');
  let text = '',
    bytes = 0;
  const decoder = new TextDecoder();
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    bytes += r.value.byteLength;
    if (bytes > 1024) {
      await reader.cancel();
      throw new Error('Request too large');
    }
    text += decoder.decode(r.value, { stream: true });
  }
  const value: unknown = JSON.parse(text + decoder.decode());
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Object required');
  return value as Record<string, unknown>;
}
// Outlives one whole lobby + match + results cycle; every rematch renews it.
const LISTING_MS = 12 * 60000;
const roomStub = (env: Env, code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const origin = request.headers.get('Origin'),
      allowed = [url.origin, ...(env.ALLOWED_ORIGINS ?? '').split(',').filter(Boolean)];
    if (origin && !allowed.includes(origin)) return error('Origin rejected', 403);
    const headers = {
      'Access-Control-Allow-Origin': origin ?? url.origin,
      Vary: 'Origin',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers });
    let result: Response;
    try {
      if (url.pathname === '/api/health')
        result = json({
          ok: true,
          protocol: NET.version,
          authority: 'durable-object',
          tickHz: NET.tickHz,
        });
      else if (
        /^\/api\/rooms\/[A-Z2-9]{8}\/socket$/.test(url.pathname) &&
        request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
      )
        return roomStub(env, url.pathname.split('/')[3]).fetch(request);
      else if (
        request.method === 'POST' &&
        ['/api/rooms', '/api/quick', '/api/join'].includes(url.pathname)
      ) {
        // CF-Connecting-IP is supplied by Cloudflare, never a browser player ID.
        const ip = await hash(clientNetwork(request.headers.get('CF-Connecting-IP') ?? 'local'));
        const forward = new Request(request);
        forward.headers.set('X-Client-Hash', ip);
        result = await env.DIRECTORY.get(env.DIRECTORY.idFromName('v1')).fetch(forward);
      } else result = error('Not found', 404);
    } catch {
      result = error('Request rejected');
    }
    const response = new Response(result.body, result);
    for (const [k, v] of Object.entries(headers)) response.headers.set(k, v);
    return response;
  },
};
interface RoomEntry {
  code: string;
  private: boolean;
  expires: number;
  owner?: string;
}
export class RoomDirectory extends DurableObject<Env> {
  rooms: RoomEntry[] = [];
  day = '';
  created = 0;
  // Rooms opened today by each visitor. The daily salt keeps saved keys from identifying anyone.
  salt = '';
  opened: Record<string, number> = {};
  rates = new Map<string, { at: number; n: number }>();
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const saved =
        await ctx.storage.get<Pick<RoomDirectory, 'rooms' | 'day' | 'created' | 'salt' | 'opened'>>(
          'directory',
        );
      if (saved) Object.assign(this, saved);
    });
  }
  async save() {
    await this.ctx.storage.put('directory', {
      rooms: this.rooms,
      day: this.day,
      created: this.created,
      salt: this.salt,
      opened: this.opened,
    });
  }
  async fetch(request: Request) {
    if (new URL(request.url).pathname === '/retire') {
      const v = (await request.json()) as { code: string };
      this.rooms = this.rooms.filter((r) => r.code !== v.code);
      await this.save();
      return json({ ok: true });
    }
    if (new URL(request.url).pathname === '/renew') {
      const v = (await request.json()) as { code: string },
        entry = this.rooms.find((r) => r.code === v.code);
      if (entry) {
        entry.expires = Date.now() + LISTING_MS;
        await this.save();
      }
      return json({ ok: !!entry });
    }
    const now = Date.now(),
      ip = request.headers.get('X-Client-Hash') ?? '',
      r = this.rates.get(ip);
    if (r && now - r.at < 60000) {
      if (++r.n > 40) return error('Too many lobby requests. Try again shortly.', 429);
    } else this.rates.set(ip, { at: now, n: 1 });
    for (const [key, v] of this.rates) if (now - v.at > 60000) this.rates.delete(key);
    let value: Record<string, unknown>;
    try {
      value = await body(request);
    } catch {
      return error('Invalid lobby request');
    }
    if (Object.keys(value).some((k) => !['name', 'mage', 'code'].includes(k)))
      return error('Unknown lobby fields');
    const name =
      typeof value.name === 'string'
        ? value.name
            .replace(/[\p{C}<>]/gu, '')
            .trim()
            .slice(0, 20)
        : '';
    if (!name || !(MAGE_IDS as readonly unknown[]).includes(value.mage))
      return error('Choose a name and Mage');
    this.rooms = this.rooms.filter((v) => v.expires > now);
    const path = new URL(request.url).pathname;
    if (path === '/api/join') {
      if (typeof value.code !== 'string' || !/^[A-Z2-9]{8}$/.test(value.code))
        return error('Enter an eight-character room code');
      const room = this.rooms.find((r) => r.code === value.code);
      if (!room) return error('Room expired or unavailable', 404);
      return roomStub(this.env, room.code).fetch(
        new Request('https://room/join', {
          method: 'POST',
          body: JSON.stringify({ name, mage: value.mage }),
        }),
      );
    }
    if (path === '/api/quick')
      for (const room of this.rooms.filter((r) => !r.private)) {
        const joined = await roomStub(this.env, room.code).fetch(
          new Request('https://room/join', {
            method: 'POST',
            body: JSON.stringify({ name, mage: value.mage }),
          }),
        );
        if (joined.ok) return joined;
      }
    const day = new Date(now).toISOString().slice(0, 10);
    if (day !== this.day || !this.salt) {
      if (day !== this.day) this.created = 0;
      this.day = day;
      this.salt = random();
      this.opened = {};
    }
    // Nothing may wait between these checks and reserving the room, or a burst could pass them.
    const owner = await hash(this.salt + ip);
    if (this.created >= bounded(this.env.DAILY_ROOM_LIMIT, 60, 1, 60))
      return error('Daily free room allowance reached. Try tomorrow.', 503);
    // Short rooms plus six simultaneous room slots keep the first release small.
    if (this.rooms.length >= 6) return error('All free room slots are busy. Try shortly.', 503);
    // Rooms are shared by everyone, so one visitor must not be able to take them all.
    if (
      this.rooms.filter((r) => r.owner === owner).length >=
      bounded(this.env.CLIENT_OPEN_ROOMS, 3, 1, 6)
    )
      return error('You already have several rooms open. Close one first.', 429);
    if ((this.opened[owner] ?? 0) >= bounded(this.env.CLIENT_DAILY_ROOMS, 20, 1, 60))
      return error('You have opened a lot of rooms today. Try tomorrow.', 429);
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    do {
      code = Array.from(
        crypto.getRandomValues(new Uint8Array(8)),
        (b) => alphabet[b % alphabet.length],
      ).join('');
    } while (this.rooms.some((r) => r.code === code));
    const privateRoom = path !== '/api/quick',
      entry = { code, private: privateRoom, expires: now + LISTING_MS, owner };
    this.rooms.push(entry);
    this.created++;
    this.opened[owner] = (this.opened[owner] ?? 0) + 1;
    await this.save();
    await this.ctx.storage.setAlarm(now + LISTING_MS);
    // A room that never opened must not hold one of the six slots.
    const release = async () => {
      this.rooms = this.rooms.filter((r) => r.code !== code);
      await this.save();
    };
    try {
      const opened = await roomStub(this.env, code).fetch(
        new Request('https://room/create', {
          method: 'POST',
          body: JSON.stringify({ code, private: privateRoom, name, mage: value.mage }),
        }),
      );
      if (!opened.ok) await release();
      return opened;
    } catch {
      await release();
      return error('Could not open a room. Try again.', 503);
    }
  }
  async alarm() {
    const now = Date.now();
    this.rooms = this.rooms.filter((r) => r.expires > now);
    await this.save();
    if (this.rooms.length)
      await this.ctx.storage.setAlarm(Math.min(...this.rooms.map((r) => r.expires)));
  }
}
interface RoomSave {
  version: 1;
  code: string;
  privateRoom: boolean;
  host: string;
  expires: number;
  matchEnd: number;
  game: string;
}
export class ArenaRoom extends DurableObject<Env> {
  tickSamples = new Samples(256);
  snapshotSamples = new Samples(256);
  serializationSamples = new Samples(256);
  diagUntil = 0;
  timing = {
    tickMs: 0,
    movementCollisionMs: 0,
    tickIntervalMs: 0,
    snapshotMs: 0,
    serializationMs: 0,
    discardedCatchupMs: 0,
  };
  game = new MatchSimulation();
  code = '';
  privateRoom = true;
  host = '';
  expires = 0;
  matchEnd = 0;
  sockets = new Map<string, WebSocket>();
  packed = new WeakSet<WebSocket>();
  loop: ReturnType<typeof setInterval> | undefined;
  lastWall = 0;
  accum = 0;
  frame = 0;
  lastSave = 0;
  closed = false;
  attempts = new Map<string, { at: number; n: number }>();
  get limit() {
    return bounded(this.env.MAX_PLAYERS, NET.maxPlayers, 2, 6);
  }
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<RoomSave>('room');
      if (saved) {
        this.code = saved.code;
        this.privateRoom = saved.privateRoom;
        this.host = saved.host;
        this.expires = saved.expires;
        this.matchEnd = saved.matchEnd ?? Date.now() + NET.matchMs;
        this.game = MatchSimulation.restore(saved.game);
      }
      for (const ws of ctx.getWebSockets()) {
        const a = ws.deserializeAttachment() as { id: string; packed?: boolean };
        if (a.packed) this.packed.add(ws);
        if (this.game.players.has(a.id)) {
          this.sockets.set(a.id, ws);
          const p = this.game.players.get(a.id)!;
          p.connected = true;
          p.clearInput();
        }
      }
      // A restart drops sockets without a close event. Start the normal reconnect
      // window for those players instead of leaving them connected forever.
      for (const p of this.game.players.values())
        if (p.connected && !this.sockets.has(p.id)) {
          p.connected = false;
          p.ready = false;
          p.disconnectedAt = Date.now();
          p.clearInput();
        }
      if (this.game.phase === 'match') this.startLoop();
    });
  }
  async save() {
    await this.ctx.storage.put('room', {
      version: 1,
      code: this.code,
      privateRoom: this.privateRoom,
      host: this.host,
      expires: this.expires,
      matchEnd: this.matchEnd,
      game: this.game.save(),
    } satisfies RoomSave);
  }
  send(ws: WebSocket, data: unknown) {
    try {
      if (ws.readyState === 1) {
        const t = Date.now() < this.diagUntil ? performance.now() : undefined;
        const encoded = JSON.stringify(
          this.packed.has(ws) && (data as { type?: string })?.type === 'state'
            ? packSnapshot(data as import('../src/online/protocol').RoomSnapshot)
            : data,
        );
        if (t !== undefined) this.timing.serializationMs += performance.now() - t;
        ws.send(encoded);
      }
    } catch {
      /* Close callback owns disconnect. */
    }
  }
  broadcast() {
    const t = Date.now() < this.diagUntil ? performance.now() : undefined;
    this.timing.serializationMs = 0;
    const peers = [...this.sockets],
      states = this.game.snapshots(
        this.code,
        this.privateRoom,
        this.host,
        this.limit,
        peers.map(([id]) => id),
      );
    if (t !== undefined) {
      this.timing.snapshotMs = performance.now() - t;
      this.snapshotSamples.add(this.timing.snapshotMs);
    }
    for (let n = 0; n < peers.length; n++) this.send(peers[n][1], states[n]);
    if (t !== undefined) this.serializationSamples.add(this.timing.serializationMs);
  }
  timingView() {
    const tick = this.tickSamples.snapshot(),
      snapshot = this.snapshotSamples.snapshot(),
      serialization = this.serializationSamples.snapshot();
    return {
      ...this.timing,
      tickSamples: tick?.samples ?? 0,
      tickMedianMs: tick?.median ?? 0,
      tickP95Ms: tick?.p95 ?? 0,
      tickP99Ms: tick?.p99 ?? 0,
      snapshotP95Ms: snapshot?.p95 ?? 0,
      serializationP95Ms: serialization?.p95 ?? 0,
    };
  }
  async fetch(request: Request) {
    const path = new URL(request.url).pathname,
      now = Date.now();
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      if (now > this.expires || this.closed) return error('Room expired', 410);
      const protocols = (request.headers.get('Sec-WebSocket-Protocol') ?? '')
        .split(',')
        .map((s) => s.trim());
      const token = protocols.find((p) => /^[a-f0-9]{64}$/.test(p));
      if (!token || !protocols.includes('strike-v1')) return error('Session required', 401);
      const tokenHash = await hash(token),
        p = [...this.game.players.values()].find((p) => p.tokenHash === tokenHash);
      // Count each player apart from strangers, who could otherwise block a reconnect.
      const caller = p?.id ?? '';
      let tries = this.attempts.get(caller);
      if (!tries || now - tries.at > 60000) this.attempts.set(caller, (tries = { at: now, n: 0 }));
      if (++tries.n > 60) return error('Too many connection attempts', 429);
      if (!p || (!p.connected && p.disconnectedAt && now - p.disconnectedAt > NET.reconnectMs))
        return error('Session expired', 401);
      const old = this.sockets.get(p.id);
      if (old) {
        this.sockets.delete(p.id);
        old.close(4001, 'Session replaced');
      }
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      const packed = protocols.includes('strike-packed-v1');
      if (packed) this.packed.add(pair[1]);
      pair[1].serializeAttachment({ id: p.id, packed });
      this.sockets.set(p.id, pair[1]);
      p.connected = true;
      p.lastSeen = now;
      p.disconnectedAt = 0;
      p.clearInput();
      await this.save();
      this.broadcast();
      return new Response(null, {
        status: 101,
        webSocket: pair[0],
        headers: { 'Sec-WebSocket-Protocol': 'strike-v1' },
      });
    }
    if (path === '/create') {
      if (this.code) return error('Already created', 409);
      const v = (await request.json()) as {
        code: string;
        private: boolean;
        name: string;
        mage: MageId;
      };
      this.code = v.code;
      this.privateRoom = v.private;
      this.expires = now + NET.lobbyMs;
      this.game.durationMs = bounded(this.env.MATCH_SECONDS, NET.matchMs / 1000, 15, 180) * 1000;
      return this.add(v.name, v.mage);
    }
    if (path === '/join') {
      if (!this.code || this.closed || now > this.expires) return error('Room expired', 410);
      if (this.game.phase !== 'lobby') return error('Match already started', 409);
      if (this.game.players.size >= this.limit) return error('Room is full', 409);
      const v = (await request.json()) as { name: string; mage: MageId };
      return this.add(v.name, v.mage);
    }
    return error('Not found', 404);
  }
  async add(name: string, mage: MageId) {
    const id = crypto.randomUUID(),
      token = random() + random(),
      p = new Fighter(id, name, mage);
    p.tokenHash = await hash(token);
    if (this.game.phase !== 'lobby' || this.game.players.size >= this.limit)
      return error('Room is full or already started', 409);
    p.lastSeen = Date.now();
    p.disconnectedAt = p.lastSeen;
    p.slot =
      [1, 2, 3, 4, 5, 6].find((n) => ![...this.game.players.values()].some((v) => v.slot === n)) ??
      6;
    this.game.players.set(id, p);
    if (!this.host) this.host = id;
    await this.save();
    await this.ctx.storage.setAlarm(Math.min(this.expires, Date.now() + 15000));
    this.broadcast();
    return json({ code: this.code, id, token });
  }
  rates = new Map<string, { at: number; n: number; bad: number }>();
  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    const id = (ws.deserializeAttachment() as { id: string }).id;
    if (this.sockets.get(id) !== ws) return;
    const p = this.game.players.get(id);
    if (!p) return;
    const now = Date.now();
    let r = this.rates.get(id);
    if (!r || now - r.at >= 1000) {
      r = { at: now, n: 0, bad: r?.bad ?? 0 };
      this.rates.set(id, r);
    }
    if (++r.n > NET.maxMessagesPerSecond) {
      ws.close(4008, 'Rate limit');
      this.disconnect(ws);
      return;
    }
    const message = typeof data === 'string' ? parseMessage(data) : null;
    if (!message) {
      this.send(ws, { type: 'error', error: 'Invalid message' });
      if (++r.bad >= 4) {
        ws.close(4002, 'Invalid messages');
        this.disconnect(ws);
      }
      return;
    }
    p.lastSeen = now;
    if (message.type === 'ping') {
      if (message.diagnostics) this.diagUntil = now + 15000;
      this.send(ws, {
        type: 'pong',
        sent: message.sent,
        server: now,
        ...(message.diagnostics ? { timing: this.timingView() } : {}),
      });
      return;
    }
    // Inputs already in flight when a match ends are stale, not a player error.
    if (message.type === 'input') {
      if (this.game.phase === 'match' && !this.game.input(id, message.input))
        this.send(ws, { type: 'error', error: 'Input rejected' });
      return;
    }
    if (message.type === 'leave') {
      ws.close(1000, 'Left room');
      this.sockets.delete(id);
      this.game.players.delete(id);
      this.reassignHost();
      await this.save();
      this.broadcast();
      return;
    }
    if (message.type === 'rematch') {
      if (id !== this.host || !this.game.returnToLobby()) {
        this.send(ws, { type: 'error', error: 'Only the host can reopen finished results' });
        return;
      }
      this.matchEnd = 0;
      this.expires = now + NET.lobbyMs;
      this.ctx.waitUntil(this.renewListing());
      await this.save();
      await this.ctx.storage.setAlarm(now + 15000);
      this.broadcast();
      return;
    }
    if (this.game.phase !== 'lobby') {
      this.send(ws, { type: 'error', error: 'Lobby is closed' });
      return;
    }
    if (message.type === 'duration') {
      if (id !== this.host || !this.privateRoom) {
        this.send(ws, { type: 'error', error: 'Only a private-room host can change round length' });
        return;
      }
      this.game.durationMs = message.seconds * 1000;
      for (const v of this.game.players.values()) v.ready = false;
    }
    if (message.type === 'ready') p.ready = message.ready;
    if (message.type === 'select') p.select(message.mage);
    if (message.type === 'arena') {
      if (id !== this.host) {
        this.send(ws, { type: 'error', error: 'Only host can select arena' });
        return;
      }
      this.game.map = message.map;
      for (const p of this.game.players.values()) p.ready = false;
    }
    if (message.type === 'start') {
      if (id !== this.host || !this.game.start(NET.countdownMs)) {
        this.send(ws, { type: 'error', error: 'Host needs at least two connected, ready players' });
        return;
      }
      this.matchEnd = now + NET.countdownMs + this.game.durationMs;
      this.expires = this.matchEnd + NET.resultMs;
      this.startLoop();
    }
    await this.save();
    this.broadcast();
  }
  // Keep the room code joinable after a rematch. The room alarm retries a failed renewal.
  renewDue = false;
  async renewListing() {
    this.renewDue = true;
    try {
      await this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName('v1')).fetch(
        new Request('https://directory/renew', {
          method: 'POST',
          body: JSON.stringify({ code: this.code }),
        }),
      );
      this.renewDue = false;
    } catch {
      /* The current listing stays until it expires. */
    }
  }
  reassignHost() {
    if (!this.game.players.has(this.host) || !this.game.players.get(this.host)?.connected)
      this.host =
        [...this.game.players.values()].find((p) => p.connected)?.id ??
        [...this.game.players.keys()][0] ??
        '';
  }
  disconnect(ws: WebSocket) {
    const id = (ws.deserializeAttachment() as { id: string }).id;
    if (this.sockets.get(id) !== ws) return;
    this.sockets.delete(id);
    const p = this.game.players.get(id);
    if (p) {
      p.connected = false;
      p.ready = false;
      p.disconnectedAt = Date.now();
      p.clearInput();
    }
    this.rates.delete(id);
    this.reassignHost();
    this.broadcast();
    this.ctx.waitUntil(this.save());
  }
  webSocketClose(ws: WebSocket) {
    this.disconnect(ws);
    try {
      ws.close();
    } catch {
      /* already closed */
    }
  }
  webSocketError(ws: WebSocket) {
    this.disconnect(ws);
  }
  startLoop() {
    if (this.loop) return;
    this.lastWall = Date.now();
    this.loop = setInterval(() => {
      const now = Date.now(),
        profile = now < this.diagUntil,
        t = profile ? performance.now() : undefined;
      this.timing.movementCollisionMs = 0;
      this.game.measure = profile
        ? (_name, ms) => {
            this.timing.movementCollisionMs += ms;
          }
        : undefined;
      this.timing.tickIntervalMs = now - this.lastWall;
      this.accum += Math.max(0, Math.min(200, now - this.lastWall));
      this.lastWall = now;
      let steps = 0;
      while (this.accum >= 1000 / NET.tickHz && steps++ < 6) {
        this.game.advance();
        this.accum -= 1000 / NET.tickHz;
        this.frame++;
        if (this.frame % 2 === 0) this.broadcast();
      }
      if (t !== undefined) {
        this.timing.tickMs = performance.now() - t;
        this.tickSamples.add(this.timing.tickMs);
      }
      if (this.accum >= 1000 / NET.tickHz) {
        this.timing.discardedCatchupMs += this.accum - (this.accum % (1000 / NET.tickHz));
        this.accum %= 1000 / NET.tickHz;
      }
      if (now >= this.matchEnd && this.game.phase === 'match') {
        this.game.now = this.game.durationMs;
        this.game.phase = 'finished';
        this.game.endedReason = 'TIME LIMIT';
        for (const p of this.game.players.values()) p.clearInput();
      }
      if (now - this.lastSave >= 5000) {
        this.lastSave = now;
        this.ctx.waitUntil(this.save());
      }
      for (const [id, ws] of this.sockets)
        if (now - this.game.players.get(id)!.lastSeen > NET.disconnectMs) {
          ws.close(4000, 'Heartbeat timeout');
          this.disconnect(ws);
        }
      if (this.game.phase === 'finished') {
        if (this.loop !== undefined) clearInterval(this.loop);
        this.loop = undefined;
        this.broadcast();
        this.ctx.waitUntil(this.save());
      }
    }, 1000 / NET.tickHz);
  }
  async alarm() {
    const now = Date.now();
    for (const [id, p] of this.game.players) {
      if (p.connected && now - p.lastSeen > NET.disconnectMs) {
        const ws = this.sockets.get(id);
        if (ws) {
          ws.close(4000, 'Heartbeat timeout');
          this.disconnect(ws);
        }
      }
      if (!p.connected && now - p.disconnectedAt > NET.reconnectMs) {
        this.game.players.delete(id);
        this.rates.delete(id);
        this.attempts.delete(id);
      }
    }
    this.reassignHost();
    if (now >= this.expires || this.game.players.size === 0) {
      this.closed = true;
      if (this.loop !== undefined) clearInterval(this.loop);
      this.loop = undefined;
      for (const ws of this.sockets.values()) ws.close(1000, 'Room expired');
      this.sockets.clear();
      await this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName('v1')).fetch(
        new Request('https://directory/retire', {
          method: 'POST',
          body: JSON.stringify({ code: this.code }),
        }),
      );
      await this.ctx.storage.deleteAll();
      return;
    }
    if (this.renewDue) await this.renewListing();
    await this.save();
    this.broadcast();
    await this.ctx.storage.setAlarm(Math.min(this.expires, now + 15000));
  }
}
