import { packSnapshot } from '../src/online/packed.ts';
import { MatchSimulation, Fighter } from '../src/online/simulation.ts';
import { writeFileSync, mkdirSync } from 'node:fs';
const out = process.env.STRIKE_QA_ROOT || '../../work/phase12/baseline-simulation';
mkdirSync(out, { recursive: true });
const percentile = (a, p) => [...a].sort((a, b) => a - b)[Math.floor((a.length - 1) * p)];
const stats = (a) => ({
    median: percentile(a, 0.5),
    p95: percentile(a, 0.95),
    p99: percentile(a, 0.99),
  }),
  records = [];
for (const map of ['skywood', 'marsh', 'citadel']) {
  for (let repeat = 0; repeat < 3; repeat++) {
    const g = new MatchSimulation();
    g.map = map;
    g.durationMs = 1e9;
    for (let n = 0; n < 6; n++) {
      const p = new Fighter(
        'p' + n,
        'Benchmark ' + n,
        ['wanderer', 'fire', 'lightning', 'wizard'][n % 4],
      );
      p.connected = p.ready = true;
      p.slot = n + 1;
      g.players.set(p.id, p);
    }
    g.start();
    const ticks = [],
      snapshots = [],
      serializes = [],
      bytes = [],
      counts = [];
    for (let n = 0; n < 900; n++) {
      for (const [i, p] of [...g.players.values()].entries())
        g.input(p.id, {
          seq: n + 1,
          move: Math.sin(n / 60 + i) > 0.5 ? 0.4 : 0,
          angle: -Math.PI / 2,
          fire: true,
          jump: Math.floor(n / 90),
        });
      let t = performance.now();
      g.advance();
      const dt = performance.now() - t;
      counts.push([...g.players.values()].reduce((a, p) => a + p.combat.projectiles.length, 0));
      if (n > 90) ticks.push(dt);
      if (n % 2 === 0) {
        t = performance.now();
        const states = process.env.STRIKE_OPTIMIZED
          ? g.snapshots('BENCH', true, 'p0', 6, [...g.players.keys()])
          : [...g.players.keys()].map((id) => g.snapshot('BENCH', true, 'p0', 6, id));
        const st = performance.now() - t;
        t = performance.now();
        const json = states.map((s) =>
          JSON.stringify(process.env.STRIKE_OPTIMIZED ? packSnapshot(s) : s),
        );
        const jt = performance.now() - t;
        if (n > 90) {
          snapshots.push(st);
          serializes.push(jt);
          bytes.push(json.reduce((a, s) => a + Buffer.byteLength(s), 0));
        }
      }
    }
    records.push({
      map,
      repeat,
      tickMs: stats(ticks),
      sixSnapshotsMs: stats(snapshots),
      sixSerializationsMs: stats(serializes),
      broadcastBytes: stats(bytes),
      maxProjectiles: Math.max(...counts),
    });
  }
  console.log('PASS simulation ' + map);
}
writeFileSync(
  out + '/results.json',
  JSON.stringify(
    {
      records,
      scope:
        'Local Node pure authoritative simulation, six actual Fighter inputs, 900 fixed ticks per case, three repeats per map; CPU timings exclude Cloudflare isolate and network latency.',
    },
    null,
    2,
  ),
);
console.log(JSON.stringify(records));
