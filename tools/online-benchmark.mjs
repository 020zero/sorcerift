import { performance } from 'node:perf_hooks';
import { writeFileSync } from 'node:fs';
import { MatchSimulation, Fighter } from '../src/online/simulation.ts';
const game = new MatchSimulation();
for (const [i, mage] of ['wanderer', 'fire', 'lightning', 'wizard'].entries()) {
  const p = new Fighter(String(i), mage, mage);
  p.ready = true;
  p.connected = true;
  game.players.set(p.id, p);
}
game.start();
for (const [i, p] of [...game.players.values()].entries()) {
  p.life.protectedUntil = 0;
  Object.assign(p.body, { x: 1750 + i * 100, y: 484 });
}
let snapshotBytes = 0,
  steps = [];
for (let n = 0; n < 4000; n++) {
  for (const [i, p] of [...game.players.values()].entries()) {
    game.input(p.id, {
      seq: n + 1,
      move: Math.sin(n / 30 + i) * 0.1,
      angle: i % 2 ? Math.PI : 0,
      fire: true,
      jump: Math.floor(n / 60),
      ...(n % 700 === 0 ? { ability: { x: 1920, y: 544 } } : {}),
    });
  }
  const t = performance.now();
  game.advance();
  if (n % 2 === 0)
    snapshotBytes = Math.max(
      snapshotBytes,
      Buffer.byteLength(JSON.stringify(game.snapshot('ABCDEFGH', false, '0', 4, '0'))),
    );
  steps.push(performance.now() - t);
}
steps.sort((a, b) => a - b);
const result = {
  scope: 'Local Node CPU benchmark only; not public Durable Object latency or capacity',
  players: 4,
  simulatedTicks: 4000,
  meanMs: steps.reduce((a, b) => a + b) / steps.length,
  p95Ms: steps[Math.floor(steps.length * 0.95)],
  p99Ms: steps[Math.floor(steps.length * 0.99)],
  maxMs: steps.at(-1),
  maxSnapshotBytes: snapshotBytes,
};
writeFileSync('../../work/online/benchmark.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
