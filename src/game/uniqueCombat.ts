import type { LivingState, PropBarrier, SpellTrace } from './livingState.ts';
import { PROFILES, type CombatProfile } from './combatProfiles.ts';
import { mageCastTiming, type MageId } from './characters.ts';
import { TARGET } from './combat.ts';
import type { MapId } from './maps.ts';
import { WORLD, arenaFor } from './config.ts';
import { segmentHit, type Box, type Point } from './geometry.ts';
import { clearRay } from './targeting.ts';
import type { CoverPart } from './tactics.ts';
export interface DrillTarget extends Box {
  id: string;
  health: number;
  resetAt: number;
  vy: number;
  slow: number;
  floor: number;
  direction: number;
  escaped: number;
}
export interface Bolt extends Point {
  id: number;
  vx: number;
  vy: number;
  angle: number;
  bornAt: number;
  ageMs: number;
  distance: number;
  hitIds: Set<string>;
  guardFrom?: Point;
  history: Point[];
}
export interface HitFx extends Point {
  id: number;
  angle: number;
  bornAt: number;
  ageMs: number;
  kind: 'wall' | 'hit' | 'cover';
  coverId?: string;
}
export class CharacterCombat {
  traces: SpellTrace[] = [];
  readonly profile;
  readonly art;
  damageDealt = 0;
  basicHits = 0;
  signatureHits = 0;
  projectiles: Bolt[] = [];
  impacts: HitFx[] = [];
  targets: DrillTarget[] = [];
  shots = 0;
  hits = 0;
  casts = 0;
  timeMs = 0;
  nextCastAt = 0;
  coverHits = 0;
  lastCoverImpact: { x: number; y: number; coverId: string } | null = null;
  moving = false;
  drill = false;
  action: { angle: number; startAt: number; released: boolean; id: number } | null = null;
  private serial = 0;
  damageLog: { id: string; amount: number; source: string; time: number }[] = [];
  readonly mage: MageId;
  readonly map: MapId | undefined;
  constructor(mage: MageId = 'wanderer', map?: MapId, profile?: Readonly<CombatProfile>) {
    this.map = map;
    this.mage = mage;
    this.profile = profile ?? PROFILES[mage];
    this.art = mageCastTiming(mage);
    this.reset();
  }
  get targetHealth() {
    return this.targets[0].health;
  }
  get resetAt() {
    return this.targets[0].resetAt;
  }
  get castRemainingMs() {
    return this.action
      ? Math.max(
          0,
          this.action.startAt + (this.art.castFrames / this.art.castFps) * 1000 - this.timeMs,
        )
      : 0;
  }
  get attackRemainingMs() {
    const remaining = this.nextCastAt - this.timeMs;
    return remaining > 1e-7 ? remaining : 0;
  }
  get phase() {
    return this.action ? (this.action.released ? 'casting' : 'windup') : 'ready';
  }
  get frame() {
    return this.action
      ? Math.min(
          this.art.castFrames - 1,
          Math.floor(((this.timeMs - this.action.startAt) * this.art.castFps) / 1000),
        )
      : 0;
  }
  setDrill(enabled: boolean) {
    this.drill = enabled;
    const x = this.map ? WORLD.width / 2 : 1960,
      y = this.map ? arenaFor(this.map).floorY - 60 : enabled ? 484 : TARGET.y,
      primary = this.targets[0];
    this.targets = [{ ...primary, x: enabled ? x - 144 : TARGET.x, y, floor: y, vy: 0 }];
    if (enabled)
      for (const [id, offset] of [
        ['B', -24],
        ['C', 96],
      ] as const)
        this.targets.push({
          ...TARGET,
          x: x + offset,
          y,
          id,
          health: 100,
          resetAt: 0,
          vy: 0,
          slow: 0,
          floor: y,
          direction: 1,
          escaped: 0,
        });
  }

  request(angle: number) {
    if (!Number.isFinite(angle) || this.action || this.attackRemainingMs) return false;
    this.action = { angle, startAt: this.timeMs, released: false, id: this.serial++ };
    this.nextCastAt = this.timeMs + this.profile.intervalMs;
    this.casts++;
    return true;
  }
  cancel() {
    this.action = null;
    this.projectiles = [];
    this.impacts = [];
  }
  resetLife() {
    this.cancel();
    this.nextCastAt = this.timeMs;
  }
  reset() {
    this.cancel();
    this.timeMs = 0;
    this.nextCastAt = 0;
    this.shots = 0;
    this.hits = 0;
    this.damageDealt = 0;
    this.basicHits = 0;
    this.signatureHits = 0;
    this.casts = 0;
    this.coverHits = 0;
    this.lastCoverImpact = null;
    this.damageLog = [];
    this.targets = [
      {
        ...TARGET,
        id: 'A',
        health: 100,
        resetAt: 0,
        vy: 0,
        slow: 0,
        floor: TARGET.y,
        direction: 1,
        escaped: 0,
      },
    ];
    this.setDrill(this.drill);
  }
  effect(point: Point, kind: HitFx['kind'] = 'hit', coverId?: string, angle = 0) {
    this.impacts.push({
      ...point,
      id: this.serial++,
      angle,
      bornAt: this.timeMs,
      ageMs: 0,
      kind,
      coverId,
    });
  }
  damage(target: DrillTarget, amount: number, source: string) {
    if (target.health <= 0) return;
    const applied = Math.min(target.health, amount);
    target.health -= applied;
    this.hits++;
    this.damageDealt += applied;
    if (source === 'basic') this.basicHits++;
    else if (source !== 'splash') this.signatureHits++;
    this.damageLog.push({ id: target.id, amount: applied, source, time: this.timeMs });
    this.damageLog = this.damageLog.slice(-100);
    if (target.health === 0) target.resetAt = this.timeMs + 2000;
  }
  area(
    point: Point,
    radius: number,
    amount: number,
    walls: readonly Box[],
    source: string,
    exclude = '',
  ) {
    for (const t of this.targets) {
      const nearest = {
        x: Math.max(t.x, Math.min(point.x, t.x + t.width)),
        y: Math.max(t.y, Math.min(point.y, t.y + t.height)),
      };
      if (
        t.id !== exclude &&
        t.health > 0 &&
        Math.hypot(nearest.x - point.x, nearest.y - point.y) <= radius &&
        clearRay(point, nearest, walls)
      )
        this.damage(t, amount, source);
    }
  }
  advance(
    dt: number,
    origin: Point,
    walls: readonly (Box | CoverPart)[],
    alive = true,
    anchor = origin,
    scenery?: LivingState,
    owner = 'practice',
  ) {
    if (!Number.isFinite(dt) || dt < 0) throw new Error('Invalid combat step');
    this.traces.length = 0;
    const previous = this.timeMs;
    this.timeMs += dt;
    const p = this.profile;
    for (const t of this.targets) {
      if (!t.health && this.timeMs >= t.resetAt) {
        t.health = 100;
        t.resetAt = 0;
      }
      if (this.moving && t.id !== 'A') {
        if (
          t.id === 'B' &&
          Math.floor(previous / 3000) !== Math.floor(this.timeMs / 3000) &&
          t.y >= t.floor
        )
          t.vy = -650;
        t.vy += (1450 * dt) / 1000;
        t.y = Math.min(t.floor, t.y + (t.vy * dt) / 1000);
        if (t.y === t.floor) t.vy = 0;
        if (t.id === 'C') {
          t.x += (t.direction * 65 * (1 - t.slow) * dt) / 1000;
          if (t.x > (this.map ? WORLD.width / 2 + 160 : 2080)) {
            t.x = this.map ? WORLD.width / 2 + 160 : 2080;
            t.direction = -1;
          }
          if (t.x < (this.map ? WORLD.width / 2 + 96 : 2020)) {
            t.x = this.map ? WORLD.width / 2 + 96 : 2020;
            t.direction = 1;
          }
        }
      }
      t.slow = 0;
    }
    this.impacts = this.impacts.filter(
      (f) =>
        (f.ageMs = this.timeMs - f.bornAt) < (this.art.impactFrames / this.art.impactFps) * 1000,
    );
    if (!alive) this.cancel();
    const a = this.action;
    if (a) {
      const at = a.startAt + (this.profile.startupMs ?? 0);
      if (!a.released && this.timeMs >= at) {
        a.released = true;
        this.shots++;
        this.projectiles.push({
          ...origin,
          id: this.serial++,
          vx: Math.cos(a.angle) * p.speed,
          vy: Math.sin(a.angle) * p.speed,
          angle: a.angle,
          bornAt: at,
          ageMs: 0,
          distance: 0,
          hitIds: new Set(),
          guardFrom: { ...anchor },
          history: [],
        });
      }
      if (this.castRemainingMs === 0) this.action = null;
    }
    const expand = (b: Box) => ({
      x: b.x - p.radius,
      y: b.y - p.radius,
      width: b.width + 2 * p.radius,
      height: b.height + 2 * p.radius,
    });
    this.projectiles = this.projectiles.filter((b) => {
      const step = Math.max(0, this.timeMs - Math.max(previous, b.bornAt)) / 1000,
        travel = Math.min(p.range - b.distance, p.speed * step),
        end = { x: b.x + (b.vx / p.speed) * travel, y: b.y + (b.vy / p.speed) * travel };
      let wall: { t: number; box: Box | CoverPart | PropBarrier; point: Point } | null = null;
      for (const box of walls) {
        const guard = b.guardFrom ? segmentHit(b.guardFrom, b, expand(box)) : null,
          t = guard === null ? segmentHit(b, end, expand(box)) : 0;
        if (t !== null && (!wall || t < wall.t))
          wall = {
            t,
            box,
            point:
              guard !== null
                ? {
                    x: b.guardFrom!.x + (b.x - b.guardFrom!.x) * guard,
                    y: b.guardFrom!.y + (b.y - b.guardFrom!.y) * guard,
                  }
                : { x: b.x + (end.x - b.x) * t, y: b.y + (end.y - b.y) * t },
          };
      }
      // Resolve the earliest destructible contact in the same swept pipeline.
      // Re-read live barriers for every bolt: another bolt may have just broken one.
      if (scenery)
        for (const box of scenery.barriers) {
          const guard = b.guardFrom ? segmentHit(b.guardFrom, b, expand(box)) : null,
            t = guard === null ? segmentHit(b, end, expand(box)) : 0;
          if (t !== null && (!wall || t < wall.t))
            wall = {
              t,
              box,
              point:
                guard !== null
                  ? {
                      x: b.guardFrom!.x + (b.x - b.guardFrom!.x) * guard,
                      y: b.guardFrom!.y + (b.y - b.guardFrom!.y) * guard,
                    }
                  : { x: b.x + (end.x - b.x) * t, y: b.y + (end.y - b.y) * t },
            };
        }
      delete b.guardFrom;
      const targets = this.targets
        .filter((t) => t.health > 0 && !b.hitIds.has(t.id))
        .map((target) => ({ target, t: segmentHit(b, end, expand(target)) }))
        .filter((v) => v.t !== null && v.t < (wall?.t ?? 2))
        .sort((a, c) => a.t! - c.t!);
      // Observe only the swept path that the original collision pipeline permits.
      const stop = targets[Math.max(0, p.pierce - b.hitIds.size - 1)];
      const reach = Math.min(1, wall?.t ?? 1, stop?.t ?? 1);
      this.traces.push({
        id: b.id,
        radius: p.radius,
        from: { x: b.x, y: b.y },
        to: { x: b.x + (end.x - b.x) * reach, y: b.y + (end.y - b.y) * reach },
      });
      for (const h of targets) {
        const point = { x: b.x + (end.x - b.x) * h.t!, y: b.y + (end.y - b.y) * h.t! };
        b.hitIds.add(h.target.id);
        this.damage(h.target, p.damage, 'basic');
        this.effect(point, 'hit', undefined, b.angle);
        if (p.splash) this.area(point, p.splash, p.splashDamage, walls, 'splash', h.target.id);
        if (b.hitIds.size >= p.pierce) return false;
      }
      if (wall) {
        if ('propId' in wall.box)
          scenery!.projectileHit(owner, this.mage, b.id, wall.box.propId, this.timeMs);
        const id = 'coverId' in wall.box ? wall.box.coverId : undefined;
        if (id) {
          this.coverHits++;
          this.lastCoverImpact = { ...wall.point, coverId: id };
        }
        this.effect(wall.point, id ? 'cover' : 'wall', id, b.angle);
        if (p.splash)
          this.area(
            {
              x: wall.point.x - Math.cos(b.angle) * 0.1,
              y: wall.point.y - Math.sin(b.angle) * 0.1,
            },
            p.splash,
            p.splashDamage,
            walls,
            'splash',
          );
        return false;
      }
      b.history.push({ x: b.x, y: b.y });
      b.history = b.history.slice(-9);
      b.x = end.x;
      b.y = end.y;
      b.ageMs = this.timeMs - b.bornAt;
      b.distance += travel;
      return (
        b.distance < p.range && b.x >= 0 && b.x <= WORLD.width && b.y >= -150 && b.y <= WORLD.height
      );
    });
  }
}
