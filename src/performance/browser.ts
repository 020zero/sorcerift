import type Phaser from 'phaser';
import { Samples } from './stats';
export const diagnosticsEnabled = () =>
  typeof location !== 'undefined' && new URLSearchParams(location.search).get('perf') === '1';
class BrowserMetrics {
  readonly enabled = diagnosticsEnabled();
  private metrics = new Map<string, Samples>();
  private counters: Record<string, number> = {};
  private gauges: Record<string, number | string> = {};
  private inputAt: number | null = null;
  private inputStages = new Set<string>();
  begin() {
    return this.enabled ? performance.now() : undefined;
  }
  end(name: string, start: number | undefined) {
    if (start !== undefined) this.sample(name, performance.now() - start);
  }
  sample(name: string, value: number) {
    if (!this.enabled) return;
    let s = this.metrics.get(name);
    if (!s) {
      s = new Samples();
      this.metrics.set(name, s);
    }
    s.add(value);
  }
  count(name: string, value = 1) {
    if (this.enabled) this.counters[name] = (this.counters[name] ?? 0) + value;
  }
  gauge(name: string, value: number | string) {
    if (this.enabled) this.gauges[name] = value;
  }
  input() {
    if (this.enabled) {
      this.inputAt = performance.now();
      this.inputStages.clear();
    }
  }
  consumeInput(stage: string) {
    if (this.inputAt !== null && !this.inputStages.has(stage)) {
      this.sample(stage, performance.now() - this.inputAt);
      this.inputStages.add(stage);
    }
  }
  snapshot() {
    return {
      metrics: Object.fromEntries([...this.metrics].map(([k, v]) => [k, v.snapshot()])),
      counters: { ...this.counters },
      gauges: { ...this.gauges },
      scope:
        'Milliseconds are measured JS wall time. Render submit excludes GPU/compositor/display. Input metrics start at JS event dispatch, not physical touch. RTT is round trip. WebSocket packet loss and GPU memory are not measured.',
    };
  }
  attach(game: Phaser.Game, mode: string) {
    if (!this.enabled) return;
    this.metrics.clear();
    this.counters = {};
    this.gauges = {
      mode,
      renderer: game.renderer.type === 2 ? 'WebGL' : 'Canvas',
      pixelRatio: devicePixelRatio,
      canvas: game.canvas.width + 'x' + game.canvas.height,
    };
    let last = 0,
      scene = 0,
      render = 0;
    const panel = document.createElement('pre');
    panel.className = 'performance-overlay';
    panel.setAttribute('aria-label', 'Developer performance diagnostics');
    panel.style.cssText =
      'position:fixed;z-index:200;right:8px;top:80px;max-width:290px;max-height:60vh;overflow:hidden;pointer-events:none;background:#0b0919e8;color:#d8f7e2;border:1px solid #8b77aa;padding:8px;font:10px/1.4 monospace;white-space:pre-wrap';
    document.body.append(panel);
    const pre = () => {
        const n = performance.now();
        if (last && n - last < 1000) {
          this.sample('frame', n - last);
          this.count(
            'estimatedMissed60HzSlots',
            Math.max(0, Math.round((n - last) / (1000 / 60)) - 1),
          );
        }
        last = n;
        scene = n;
      },
      post = () => {
        this.end('engineStep', scene);
        this.consumeInput('eventToScene');
      },
      beforeRender = () => {
        render = performance.now();
      },
      afterRender = () => {
        this.end('renderSubmit', render);
        this.consumeInput('eventToRenderSubmit');
      };
    const hidden = () => {
      last = 0;
      this.inputAt = null;
    };
    document.addEventListener('visibilitychange', hidden);
    game.events.on('prestep', pre);
    game.events.on('poststep', post);
    game.events.on('prerender', beforeRender);
    game.events.on('postrender', afterRender);
    let observer: PerformanceObserver | undefined;
    try {
      observer = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          this.sample('longTask', e.duration);
          this.count('longTasks');
        }
      });
      observer.observe({ type: 'longtask', buffered: false });
    } catch {
      /* Safari may not expose long tasks. */
    }
    let ratesAt = performance.now(),
      previousIn = 0,
      previousOut = 0;
    const timer = setInterval(() => {
      const n = performance.now(),
        seconds = (n - ratesAt) / 1000;
      this.gauge(
        'inboundMessagesPerSecond',
        ((this.counters.inboundMessages ?? 0) - previousIn) / seconds,
      );
      this.gauge(
        'outboundMessagesPerSecond',
        ((this.counters.outboundMessages ?? 0) - previousOut) / seconds,
      );
      previousIn = this.counters.inboundMessages ?? 0;
      previousOut = this.counters.outboundMessages ?? 0;
      ratesAt = n;
      const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
      if (heap) this.gauge('jsHeapBytes', heap.usedJSHeapSize);
      const state = this.snapshot(),
        f = state.metrics.frame;
      panel.dataset.performance = JSON.stringify(state);
      panel.textContent =
        'DEV PERFORMANCE · ' +
        mode +
        '\n' +
        (f
          ? `Frame median ${f.median.toFixed(1)} / p95 ${f.p95.toFixed(1)} / p99 ${f.p99.toFixed(1)} ms\nCurrent ${(1000 / f.current).toFixed(1)} / average ${(1000 / f.mean).toFixed(1)} FPS · variance ${f.variance.toFixed(2)}\n`
          : 'Collecting…\n') +
        Object.entries(state.metrics)
          .filter(([k]) => k !== 'frame')
          .map(([k, v]) => k + ': ' + v?.p95.toFixed(2) + ' ms p95')
          .join('\n') +
        '\n' +
        Object.entries(state.gauges)
          .map(([k, v]) => k + ': ' + v)
          .join('\n') +
        '\nJS timings; RTT ≠ one-way latency; packet loss unmeasured';
    }, 1000);
    game.events.once('destroy', () => {
      clearInterval(timer);
      observer?.disconnect();
      panel.remove();
      document.removeEventListener('visibilitychange', hidden);
      game.events.off('prestep', pre);
      game.events.off('poststep', post);
      game.events.off('prerender', beforeRender);
      game.events.off('postrender', afterRender);
    });
  }
}
export const perf = new BrowserMetrics();
