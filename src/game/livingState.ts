import { platformsFor, spawnsFor } from './config.ts';
import { coverPartsFor } from './tactics.ts';
import { segmentHit, type Point, type Box } from './geometry.ts';
import { clearRay } from './targeting.ts';
import type { MapId } from './maps.ts';
import type { MageId } from './characters.ts';
export type PropKind = 'crate' | 'barrel' | 'urn' | 'crystal';
export interface LivingProp extends Box {
  id: string;
  kind: PropKind;
  limit: number;
  variant: number;
}
export interface PropState {
  id: string;
  hits: number;
  v: number;
  at: number;
  mage: MageId;
}
export interface PropBarrier extends Box {
  propId: string;
}
export interface SpellTrace {
  from: Point;
  to: Point;
  id: number;
  radius?: number;
}
const layouts = {} as Record<MapId, readonly LivingProp[]>;
for (const map of ['skywood', 'marsh', 'citadel'] as const) {
  const list: LivingProp[] = [],
    kinds: PropKind[] =
      map === 'skywood'
        ? ['crate', 'barrel', 'crystal', 'urn']
        : map === 'marsh'
          ? ['barrel', 'urn', 'crystal', 'crate']
          : ['crystal', 'urn', 'crate', 'barrel'];
  for (const [i, pid] of ['W0', 'E0', 'WG', 'EG', 'CL', 'CR', 'WR', 'ER'].entries()) {
    const p = platformsFor(map).find((p) => p.id === pid)!;
    if (!p) continue;
    const width = 28,
      height = 42;
    const candidates =
      p.width > 416
        ? [p.x + 320, p.x + p.width - 180, p.x + 180]
        : [p.x + p.width * 0.5, p.x + 64, p.x + p.width - 64];
    const x = candidates.find(
      (x) =>
        x - width / 2 > p.x + 24 &&
        x + width / 2 < p.x + p.width - 24 &&
        !coverPartsFor(map).some(
          (c) =>
            x + width / 2 + 12 > c.x &&
            x - width / 2 - 12 < c.x + c.width &&
            p.y - height < c.y + c.height &&
            p.y > c.y,
        ) &&
        !spawnsFor(map).some((s) => Math.abs(x - s.x) < 55 && Math.abs(p.y - s.y) < 80),
    );
    if (x === undefined) continue;
    const kind = kinds[i % kinds.length];
    list.push({
      id: pid + ':living',
      x: x - width / 2,
      y: p.y - height,
      width,
      height,
      kind,
      limit: kind === 'crystal' ? 0 : kind === 'urn' ? 2 : 3,
      variant: i % 3,
    });
  }
  layouts[map] = Object.freeze(list.map((p) => Object.freeze(p)));
}
export const isGroundImpact = (fx: { kind: string; ground: boolean }) =>
  fx.kind === 'Fire-bomb' && fx.ground;
export const livingLayout = (map: MapId) => layouts[map];
// Breakables block projectiles only; never player physics, ability targeting or loot.
export class LivingState {
  private blockers: PropBarrier[] = [];
  readonly layout;
  readonly states: PropState[];
  private seen: Map<string, string[]>;
  readonly map: MapId;
  constructor(map: MapId = 'skywood') {
    this.map = map;
    this.layout = livingLayout(map);
    this.states = this.layout.map((p) => ({
      id: p.id,
      hits: 0,
      v: 0,
      at: -10000,
      mage: 'wanderer',
    }));
    this.seen = new Map(this.layout.map((p) => [p.id, []]));
    this.rebuildBarriers();
  }
  get barriers(): readonly PropBarrier[] {
    return this.blockers;
  }
  private rebuildBarriers() {
    this.blockers = this.layout
      .filter((p, i) => p.limit > 0 && this.states[i].hits < p.limit)
      .map((p) => ({ x: p.x, y: p.y, width: p.width, height: p.height, propId: p.id }));
  }
  projectileHit(owner: string, mage: MageId, bolt: number, propId: string, now: number) {
    const i = this.layout.findIndex((p) => p.id === propId && p.limit > 0);
    if (i >= 0) this.hit(i, owner + ':bolt:' + bolt, mage, now);
  }
  private hit(index: number, key: string, mage: MageId, now: number) {
    const p = this.layout[index],
      s = this.states[index],
      seen = this.seen.get(p.id)!;
    if ((p.limit && s.hits >= p.limit) || seen.includes(key)) return;
    seen.push(key);
    if (seen.length > 32) seen.shift();
    if (p.limit) s.hits++;
    s.v++;
    s.at = now;
    s.mage = mage;
    if (p.limit && s.hits === p.limit) this.rebuildBarriers();
  }
  trace(owner: string, mage: MageId, trace: SpellTrace, now: number) {
    const radius = Math.max(0, Math.min(12, trace.radius ?? 0));
    for (let i = 0; i < this.layout.length; i++) {
      const p = this.layout[i];
      if (
        p.kind === 'crystal' &&
        segmentHit(trace.from, trace.to, {
          x: p.x - radius,
          y: p.y - radius,
          width: p.width + radius * 2,
          height: p.height + radius * 2,
        }) !== null
      )
        this.hit(i, owner + ':bolt:' + trace.id, mage, now);
    }
  }
  react(
    owner: string,
    mage: MageId,
    point: Point,
    key: string,
    now: number,
    radius = 90,
    breakable = false,
    walls: readonly Box[] = [],
  ) {
    const from = breakable ? { x: point.x, y: point.y - 1 } : point;
    for (let i = 0; i < this.layout.length; i++) {
      const p = this.layout[i];
      if (p.kind === 'crystal') {
        if (Math.hypot(p.x + p.width / 2 - point.x, p.y + p.height / 2 - point.y) <= radius)
          this.hit(i, owner + ':fx:' + key, mage, now);
      } else if (breakable) {
        const near = {
          x: Math.max(p.x, Math.min(from.x, p.x + p.width)),
          y: Math.max(p.y, Math.min(from.y, p.y + p.height)),
        };
        if (Math.hypot(near.x - from.x, near.y - from.y) <= radius && clearRay(from, near, walls))
          this.hit(i, owner + ':fx:' + key, mage, now);
      }
    }
  }
  snapshot() {
    return this.states.map((s) => ({ ...s }));
  }
  save() {
    return { states: this.snapshot(), seen: [...this.seen] };
  }
  restore(v: ReturnType<LivingState['save']>) {
    for (const s of v.states) {
      const local = this.states.find((p) => p.id === s.id);
      if (local) Object.assign(local, s);
    }
    for (const [id, keys] of v.seen) if (this.seen.has(id)) this.seen.set(id, keys.slice(-32));
    this.rebuildBarriers();
  }
}
