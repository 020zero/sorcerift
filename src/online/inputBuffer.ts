import type { InputFrame } from './protocol.ts';
// One pending discrete intent; no FIFO of stale movement. Server remains authoritative.
export class InputBuffer {
  private ability: { point: { x: number; y: number }; at: number } | null = null;
  private fireAt = -Infinity;
  clear() {
    this.ability = null;
    this.fireAt = -Infinity;
  }
  next(frame: InputFrame, bufferedBytes: number, now: number): InputFrame | null {
    if (frame.ability) this.ability = { point: { ...frame.ability }, at: now };
    if (frame.fire) this.fireAt = now;
    if (this.ability && now - this.ability.at > 250) this.ability = null;
    if (bufferedBytes > 4096) return null;
    const result = {
      ...frame,
      fire: frame.fire || now - this.fireAt <= 250,
      ...(this.ability ? { ability: { ...this.ability.point } } : {}),
    };
    this.clear();
    return result;
  }
}

// Urgent edges use the next render frame; analog/aim updates retain 30 Hz.
// The shared token budget leaves room below the server's 60-message/s guard.
export class InputCadence {
  private elapsed = 0;
  private tokens = 1;
  reset() {
    this.elapsed = 0;
    this.tokens = 1;
  }
  due(dt: number, urgent: boolean) {
    dt = Math.max(0, Math.min(100, dt));
    this.elapsed += dt;
    this.tokens = Math.min(2, this.tokens + (dt * 45) / 1000);
    if (this.tokens < 1 || (!urgent && this.elapsed < 1000 / 30)) return false;
    this.tokens--;
    this.elapsed = urgent ? 0 : this.elapsed % (1000 / 30);
    return true;
  }
}
