import { perf } from '../performance/browser';
import { FixedClock, PublicationClock } from '../performance/stats';
import { OnlineConnection } from '../online/client';
import type { ClientMessage, InputFrame } from '../online/protocol';
import { SurvivalRun } from './model';
// Renderer adapter only: no fetch, WebSocket, room creation or online credentials.
export class SurvivalConnection extends OnlineConnection {
  override readonly local: boolean = true;
  readonly run: SurvivalRun;
  private frameId = 0;
  private last = 0;
  private clock = new FixedClock(30);
  private publication = new PublicationClock(1000 / 30);
  private disposed = false;
  constructor(run: SurvivalRun) {
    super();
    this.run = run;
    if (perf.enabled) {
      run.measure = (name, ms) => perf.sample(name, ms);
      run.game.measure = run.measure;
    }
    this.credentials = { id: 'hero', code: 'LOCAL', token: '' };
    this.status = 'Connected';
    this.state = structuredClone(run.snapshot());
  }
  override input(input: InputFrame) {
    this.run.input(input);
  }
  override send(_message: ClientMessage) {}
  start() {
    if (this.frameId) return;
    this.disposed = false;
    this.last = performance.now();
    this.publication.reset();
    const tick = (now: number) => {
      if (this.disposed) return;
      const elapsed = Math.min(100, now - this.last);
      this.last = now;
      if (!this.run.paused && !document.hidden) {
        const batch = this.clock.advance(elapsed);
        for (let n = 0; n < batch.steps; n++) {
          this.run.advance();
          perf.consumeInput('eventToLocalSimulation');
        }
        if (batch.dropped) perf.count('discardedCatchupMs', batch.dropped);
      } else this.clock.reset();
      if (!this.run.paused && this.publication.due(now)) {
        this.state = structuredClone(this.run.snapshot());
        this.notify();
      }
      this.frameId = requestAnimationFrame(tick);
    };
    this.frameId = requestAnimationFrame(tick);
  }
  setPaused(paused: boolean) {
    this.run.paused = paused;
    this.clock.reset();
    for (const p of this.run.game.players.values()) p.clearInput();
    this.state = structuredClone(this.run.snapshot());
    this.notify();
  }
  override dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    this.frameId = 0;
  }
}
