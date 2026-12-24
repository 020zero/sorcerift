export class Samples {
  private values: number[] = [];
  private cursor = 0;
  readonly capacity: number;
  constructor(capacity = 512) {
    this.capacity = capacity;
  }
  add(value: number) {
    if (!Number.isFinite(value) || value < 0) return;
    if (this.values.length < this.capacity) this.values.push(value);
    else {
      this.values[this.cursor] = value;
      this.cursor = (this.cursor + 1) % this.capacity;
    }
  }
  snapshot() {
    if (!this.values.length) return null;
    const a = [...this.values].sort((a, b) => a - b),
      mean = a.reduce((n, v) => n + v, 0) / a.length,
      p = (n: number) => a[Math.floor((a.length - 1) * n)];
    return {
      samples: a.length,
      current:
        this.values.length < this.capacity
          ? this.values.at(-1)!
          : this.values[(this.cursor + this.capacity - 1) % this.capacity],
      median: p(0.5),
      p95: p(0.95),
      p99: p(0.99),
      mean,
      variance: a.reduce((n, v) => n + (v - mean) ** 2, 0) / a.length,
      max: a.at(-1)!,
    };
  }
  clear() {
    this.values = [];
    this.cursor = 0;
  }
}
export class FixedClock {
  private accumulator = 0;
  readonly hz: number;
  readonly maxSteps: number;
  constructor(hz: number, maxSteps = 3) {
    this.hz = hz;
    this.maxSteps = maxSteps;
  }
  advance(elapsed: number) {
    const step = 1000 / this.hz;
    this.accumulator += Math.max(0, Math.min(100, Number.isFinite(elapsed) ? elapsed : 0));
    let steps = Math.min(this.maxSteps, Math.floor((this.accumulator + 1e-8) / step));
    this.accumulator -= steps * step;
    const dropped = this.accumulator >= step ? this.accumulator - (this.accumulator % step) : 0;
    this.accumulator -= dropped;
    return { steps, dropped };
  }
  reset() {
    this.accumulator = 0;
  }
}

// Keep the original deadline phase instead of delaying every send from a late frame.
export class PublicationClock {
  private next = 0;
  readonly interval: number;
  constructor(interval: number) {
    this.interval = interval;
  }
  reset() {
    this.next = 0;
  }
  due(now: number) {
    if (now < this.next) return false;
    this.next += (Math.floor((now - this.next) / this.interval) + 1) * this.interval;
    if (this.next <= now) this.next = now + this.interval;
    return true;
  }
}
