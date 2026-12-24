import { InputBuffer } from './inputBuffer';
import { unpackSnapshot } from './packed';
import { perf } from '../performance/browser';
import type { Credentials, RoomSnapshot, ClientMessage, InputFrame } from './protocol';
import { NET } from './rules';
// The server answers every heartbeat, so this much silence means a dead socket.
const SILENCE_MS = NET.heartbeatMs * 2.5;
const endpoint = () => import.meta.env.VITE_ONLINE_URL || location.origin;
export class OnlineConnection {
  readonly local: boolean = false;
  credentials: Credentials | null = null;
  state: RoomSnapshot | null = null;
  status = 'Choose a room';
  error = '';
  rtt = 0;
  private inputBuffer = new InputBuffer();
  private lastSnapshotAt = 0;
  private lastMessageAt = 0;
  private firstState = true;
  private sentInputs = new Map<number, number>();
  private blockedAt = 0;
  private lastAckAt = 0;
  private lastAckSeq = 0;
  private lastInputAt = 0;
  private delayedBefore = false;
  private watchdog: ReturnType<typeof setInterval> | undefined;
  private lastRtt: number | undefined;
  private socket: WebSocket | null = null;
  private listeners = new Set<() => void>();
  private retry: ReturnType<typeof setTimeout> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private stopped = true;
  private lostAt = 0;
  private attempts = 0;
  get delayed() {
    const now = performance.now();
    return (
      this.status === 'Connected' &&
      this.state?.phase === 'match' &&
      this.lastSnapshotAt > 0 &&
      (now - this.lastSnapshotAt > 750 ||
        (this.lastInputAt > this.lastAckAt && now - this.lastAckAt > 750))
    );
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  notify() {
    for (const fn of this.listeners) fn();
  }
  async join(
    kind: 'rooms' | 'quick' | 'join',
    name: string,
    mage: string,
    code?: string,
    signal?: AbortSignal,
  ) {
    this.error = '';
    this.status = 'Connecting…';
    this.notify();
    try {
      const result = await fetch(endpoint() + '/api/' + kind, {
        signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, mage, ...(code ? { code } : {}) }),
      });
      if (!result.headers.get('Content-Type')?.includes('application/json'))
        throw new Error('Online is temporarily unavailable. Please try again.');
      const data = await result.json();
      if (signal?.aborted) return;
      if (!result.ok) throw new Error(data.error || 'Room unavailable');
      this.credentials = data;
      try {
        sessionStorage.setItem('strike.online', JSON.stringify(data));
      } catch {}
      this.stopped = false;
      this.lostAt = 0;
      this.connect();
    } catch (error) {
      if (signal?.aborted) return;
      this.status = 'Not connected';
      this.error = error instanceof Error ? error.message : 'Online server unavailable';
      this.notify();
    }
  }
  resume() {
    try {
      const v = JSON.parse(sessionStorage.getItem('strike.online') || 'null');
      if (v?.id && v?.code && v?.token) {
        this.credentials = v;
        this.stopped = false;
        this.connect();
      }
    } catch {
      /* Optional saved session. */
    }
  }
  private connect() {
    if (!this.credentials || this.stopped) return;
    clearTimeout(this.retry);
    this.retry = undefined;
    clearInterval(this.heartbeat);
    clearInterval(this.watchdog);
    this.heartbeat = undefined;
    const previous = this.socket;
    this.socket = null;
    previous?.close(1000, 'Replaced connection');
    this.status = this.lostAt ? 'Reconnecting…' : 'Connecting…';
    this.notify();
    const url = new URL('/api/rooms/' + this.credentials.code + '/socket', endpoint());
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = (this.socket = new WebSocket(url, [
      'strike-v1',
      'strike-packed-v1',
      this.credentials.token,
    ]));
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.firstState = true;
      this.lastSnapshotAt = performance.now();
      this.lastMessageAt = this.lastSnapshotAt;
      this.lastAckAt = this.lastSnapshotAt;
      this.lastInputAt = 0;
      this.delayedBefore = false;
      this.lastRtt = undefined;
      this.inputBuffer.clear();
      this.sentInputs.clear();
      this.blockedAt = 0;
      this.status = 'Connected';
      this.error = '';
      this.lostAt = 0;
      this.attempts = 0;
      this.watchdog = setInterval(() => {
        if (performance.now() - this.lastMessageAt > SILENCE_MS) {
          this.lostAt = Date.now();
          this.connect();
          return;
        }
        const d = this.delayed;
        if (d !== this.delayedBefore) {
          this.delayedBefore = d;
          this.notify();
        }
      }, 200);
      this.heartbeat = setInterval(
        () =>
          this.send({
            type: 'ping',
            sent: Date.now(),
            ...(perf.enabled ? { diagnostics: true } : {}),
          }),
        NET.heartbeatMs,
      );
      this.notify();
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      this.lastMessageAt = performance.now();
      perf.count('inboundMessages');
      perf.count(
        'inboundBytes',
        perf.enabled && typeof event.data === 'string'
          ? new TextEncoder().encode(event.data).byteLength
          : 0,
      );
      try {
        let m = JSON.parse(event.data);
        if (m.type === 'packed') {
          m = unpackSnapshot(m);
          if (!m) throw new Error('Invalid packed state');
        }
        if (m.type === 'state' && m.version === NET.version) {
          if (
            !this.firstState &&
            this.state &&
            m.code === this.state.code &&
            m.map === this.state.map &&
            m.phase === this.state.phase &&
            m.now < this.state.now
          ) {
            perf.count('obsoleteSnapshots');
            return;
          }
          const first = this.firstState;
          this.firstState = false;
          const received = performance.now();
          if (this.lastSnapshotAt) {
            perf.sample('snapshotGap', received - this.lastSnapshotAt);
            perf.gauge('latestSnapshotGapMs', received - this.lastSnapshotAt);
          }
          this.lastSnapshotAt = received;
          const ack = m.players.find((p: { id: string }) => p.id === this.credentials?.id)?.seq;
          if (first || ack !== this.lastAckSeq) {
            this.lastAckSeq = ack ?? 0;
            this.lastAckAt = received;
          }
          const sent = this.sentInputs.get(ack);
          if (sent !== undefined) perf.sample('inputToAcknowledgement', received - sent);
          for (const seq of this.sentInputs.keys()) if (seq <= ack) this.sentInputs.delete(seq);
          /* A rejected action belongs to the phase it was sent in. */ if (
            this.state &&
            m.phase !== this.state.phase
          )
            this.error = '';
          this.state = m;
          this.notify();
        } else if (m.type === 'pong') {
          this.rtt = Math.max(0, Math.min(30000, Date.now() - m.sent));
          perf.sample('RTT', this.rtt);
          if (this.lastRtt !== undefined)
            perf.sample('RTT variation', Math.abs(this.rtt - this.lastRtt));
          this.lastRtt = this.rtt;
          if (m.timing)
            for (const [name, v] of Object.entries(m.timing))
              if (typeof v === 'number') perf.gauge('server.' + name, v);
        } else if (m.type === 'error') {
          this.error = m.error;
          this.notify();
        }
      } catch {
        this.error = 'Invalid server response';
        this.notify();
      }
    };
    socket.onerror = () => {
      if (this.socket !== socket) return;
      this.error = 'Cannot reach the Online server';
      this.notify();
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      clearInterval(this.heartbeat);
      clearInterval(this.watchdog);
      this.heartbeat = undefined;
      if (this.stopped) return;
      this.lostAt ||= Date.now();
      this.status = 'Disconnected';
      if (
        [1000, 4001, 4002, 4008].includes(event.code) ||
        Date.now() - this.lostAt > NET.reconnectMs
      ) {
        this.stopped = true;
        this.error = event.reason || 'Session expired. Join another room.';
        this.credentials = null;
        this.state = null;
        try {
          sessionStorage.removeItem('strike.online');
        } catch {}
      } else
        this.retry = setTimeout(() => this.connect(), Math.min(5000, 500 * 2 ** this.attempts++));
      this.notify();
    };
  }
  send(message: ClientMessage) {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    // Drop superseded input during backpressure; never queue a burst of old movement/casts.
    if (message.type === 'input') {
      const now = performance.now(),
        next = this.inputBuffer.next(message.input, this.socket.bufferedAmount, now);
      if (!next) {
        perf.count('supersededInputs');
        this.blockedAt ||= now;
        if (now - this.blockedAt > 1000) {
          this.inputBuffer.clear();
          this.socket.close(4010, 'Connection send queue stalled');
        }
        return;
      }
      this.blockedAt = 0;
      this.lastInputAt = now;
      message = { type: 'input', input: next };
      if (perf.enabled) {
        this.sentInputs.set(next.seq, now);
        if (this.sentInputs.size > 120)
          this.sentInputs.delete(this.sentInputs.keys().next().value!);
      }
    }
    const encoded = JSON.stringify(message);
    this.socket.send(encoded);
    perf.count('outboundMessages');
    perf.count('outboundBytes', perf.enabled ? new TextEncoder().encode(encoded).byteLength : 0);
    perf.gauge('socketQueueBytes', this.socket.bufferedAmount);
  }
  input(input: InputFrame) {
    if (this.status === 'Connected') this.send({ type: 'input', input });
  }
  leave() {
    this.send({ type: 'leave' });
    this.dispose();
    this.credentials = null;
    this.state = null;
    this.error = '';
    this.status = 'Choose a room';
    try {
      sessionStorage.removeItem('strike.online');
    } catch {}
    this.notify();
  }
  dispose() {
    this.stopped = true;
    this.inputBuffer.clear();
    this.sentInputs.clear();
    clearTimeout(this.retry);
    clearInterval(this.heartbeat);
    clearInterval(this.watchdog);
    this.socket?.close(1000, 'Left Online');
    this.socket = null;
  }
}
