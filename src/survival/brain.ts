import type { Fighter } from '../online/simulation.ts';
import type { Box, Point } from '../game/geometry.ts';
import type { Bolt } from '../game/uniqueCombat.ts';
import type { MapId } from '../game/maps.ts';
import { platformsFor } from '../game/config.ts';
import { clearRay } from '../game/targeting.ts';
import { tacticsFor } from '../game/tactics.ts';
import { surfaceAt, nearestSurface, routeBetween, type NavEdge } from './navigation.ts';
import { DIFFICULTY, ENEMIES, SURVIVAL, type Difficulty } from './config.ts';
export type BrainState =
  | 'patrol'
  | 'detect'
  | 'approach'
  | 'attack'
  | 'reposition'
  | 'retreat'
  | 'defeated';
export class EnemyBrain {
  coverGoal: number | null = null;
  state: BrainState = 'patrol';
  stateAt = 0;
  lastKnown: Point;
  seenAt = -Infinity;
  detectedAt = Infinity;
  nextThink = 0;
  nextPath = 0;
  pathSearches = 0;
  decisions = 0;
  jumps = 0;
  dodgeAt = 0;
  stuckMs = 0;
  lastX = 0;
  lastShots = 0;
  edge: NavEdge | null = null;
  launchedAt: number | null = null;
  lastSurface = '';
  previousSurface = '';
  move = 0;
  fire = false;
  angle = 0;
  changes = 0;
  readonly kind: 'scout' | 'hunter' | 'guardian';
  readonly difficulty: Difficulty;
  readonly map: MapId;
  readonly seed: number;
  constructor(
    kind: 'scout' | 'hunter' | 'guardian',
    difficulty: Difficulty,
    map: MapId,
    known: Point,
    seed: number,
  ) {
    this.kind = kind;
    this.difficulty = difficulty;
    this.map = map;
    this.lastKnown = { ...known };
    this.seed = seed;
    this.nextThink = seed % 100;
  }
  change(state: BrainState, now: number) {
    if (state !== this.state && (state === 'defeated' || now - this.stateAt >= 400)) {
      this.state = state;
      this.stateAt = now;
      this.changes++;
    }
  }
  tick(now: number, p: Fighter, hero: Fighter, walls: readonly Box[], bolts: readonly Bolt[]) {
    if (p.life.dead) {
      this.change('defeated', now);
      this.move = 0;
      this.fire = false;
      return;
    }
    if (now < this.nextThink) return;
    const dt = SURVIVAL.decisionMs;
    this.nextThink = now + dt;
    this.decisions++;
    const stats = ENEMIES[this.kind],
      d = DIFFICULTY[this.difficulty],
      feet = { x: p.body.x + 14, y: p.body.y + 60 },
      target = { x: hero.body.x + 14, y: hero.body.y + 30 },
      distance = Math.hypot(target.x - feet.x, target.y - feet.y);
    const sight =
      distance < 1150 &&
      [target, { x: target.x, y: target.y - 18 }].some((t) =>
        clearRay({ x: feet.x, y: feet.y - 35 }, t, walls),
      );
    if (sight) {
      this.lastKnown = { x: target.x, y: target.y + 30 };
      this.seenAt = now;
      if (!Number.isFinite(this.detectedAt)) this.detectedAt = now;
    } else if (
      (hero.combat.shots !== this.lastShots && distance < 1400) ||
      (distance < 650 && Math.abs(hero.body.vx) > 80 && now - this.seenAt > 1200)
    ) {
      this.lastKnown = {
        x: Math.round(target.x / 128) * 128,
        y: Math.round((target.y + 30) / 128) * 128,
      };
    }
    this.lastShots = hero.combat.shots;
    if (!sight && now - this.seenAt > 2000) this.detectedAt = Infinity;
    const ready = sight && now - this.detectedAt >= d.reactionMs;
    this.angle =
      Math.atan2(target.y - (feet.y - 35), target.x - feet.x) +
      Math.sin(this.seed * 3 + Math.floor(now / 600)) * d.error;
    const support = p.body.grounded ? surfaceAt(p.body, this.map) : undefined;
    if (support && support !== this.lastSurface) {
      this.previousSurface = this.lastSurface;
      this.lastSurface = support;
    }
    const goal = nearestSurface(this.lastKnown, this.map),
      same = support === goal;
    this.fire =
      ready &&
      distance < Math.min(p.combat.profile.range - 70, 650) &&
      p.combat.projectiles.length < 3;
    if (this.kind === 'hunter' && (now + this.seed) % 4400 > 2300) this.fire = false;
    let desired: BrainState = !Number.isFinite(this.detectedAt)
      ? 'patrol'
      : !ready && sight
        ? 'detect'
        : this.fire
          ? 'attack'
          : 'approach';
    const retreat =
      (ready || now - this.seenAt < 2600) && this.kind === 'guardian' && p.life.health < 55;
    if (retreat) desired = 'retreat';
    else if (ready && distance < stats.distance * 0.65) desired = 'reposition';
    this.change(desired, now);
    this.move = 0;
    if (same && ready) {
      const dx = target.x - feet.x;
      this.move =
        retreat || distance < stats.distance * 0.65
          ? -Math.sign(dx) * stats.speed
          : distance > stats.distance + 80
            ? Math.sign(dx) * stats.speed
            : Math.sin(now / 1200 + this.seed) > 0.35
              ? Math.sign(dx) * stats.speed * 0.4
              : 0;
      const platform = platformsFor(this.map).find((s) => s.id === support)!;
      if (
        (feet.x < platform.x + 32 && this.move < 0) ||
        (feet.x > platform.x + platform.width - 32 && this.move > 0)
      )
        this.move = 0;
      this.edge = null;
      this.launchedAt = null;
    } else {
      if (this.edge && support && support !== this.edge.from) {
        this.edge = null;
        this.launchedAt = null;
        this.nextPath = 0;
      }
      if (!this.edge && support && now >= this.nextPath) {
        this.pathSearches++;
        this.edge = routeBetween(this.map, support, goal, this.previousSurface)[0] ?? null;
        this.nextPath = now + SURVIVAL.repathMs;
      }
      const e = this.edge;
      if (e) {
        if (this.launchedAt === null) {
          const delta = e.takeoffX - feet.x;
          this.move = Math.sign(delta) * stats.speed;
          if (Math.abs(delta) < 18) {
            this.launchedAt = now;
            this.move = Math.sign(e.landingTargetX - feet.x);
            if (e.jumps > 0) {
              this.jumps++;
              p.body.jumps.clearBuffer();
            }
          }
        } else {
          this.move = Math.sign(e.landingTargetX - feet.x);
          if (
            e.jumps === 2 &&
            now - this.launchedAt >= e.secondJumpAt * 1000 &&
            p.body.jumps.remaining > 0 &&
            p.lastJump >= this.jumps
          ) {
            this.jumps++;
            this.edge = { ...e, jumps: 1 };
          }
          if (now - this.launchedAt > 4200) {
            this.edge = null;
            this.launchedAt = null;
            this.nextPath = 0;
          }
        }
      } else if (support) {
        const surface = platformsFor(this.map).find((s) => s.id === support)!;
        const tx = Math.max(
          surface.x + 38,
          Math.min(surface.x + surface.width - 38, this.lastKnown.x),
        );
        this.move =
          Math.abs(tx - feet.x) > 25
            ? Math.sign(tx - feet.x) * stats.speed * 0.7
            : Math.sin(now / 1700 + this.seed) * stats.speed * 0.3;
      }
    }
    this.coverGoal = null;
    if (
      this.kind === 'guardian' &&
      support &&
      (ready || now - this.seenAt < 2600) &&
      (retreat || (now + this.seed) % 7000 < 1600)
    ) {
      const platform = platformsFor(this.map).find((p) => p.id === support)!;
      const goals = tacticsFor(this.map)
        .covers.filter((c) => c.platformId === support)
        .map((c) => (this.lastKnown.x < feet.x ? c.x + c.width + 35 : c.x - 35))
        .filter(
          (x) =>
            x > platform.x + 25 &&
            x < platform.x + platform.width - 25 &&
            Math.abs(x - feet.x) < 320 &&
            (x - this.lastKnown.x) * (feet.x - this.lastKnown.x) > 0,
        )
        .sort((a, b) => Math.abs(a - feet.x) - Math.abs(b - feet.x));
      if (goals.length) {
        this.coverGoal = goals[0];
        this.move =
          Math.abs(this.coverGoal - feet.x) > 12
            ? Math.sign(this.coverGoal - feet.x) * stats.speed
            : 0;
        this.fire = false;
        this.edge = null;
        this.launchedAt = null;
        this.change(retreat ? 'retreat' : 'reposition', now);
      }
    }
    const blocked = Math.abs(feet.x - this.lastX) < 2 && Math.abs(this.move) > 0.2;
    this.stuckMs = blocked ? this.stuckMs + dt : 0;
    this.lastX = feet.x;
    if (this.stuckMs >= 350 && (p.body.grounded || p.body.jumps.remaining > 0)) {
      this.jumps++;
      this.stuckMs = 0;
      this.change('reposition', now);
    }
    if (
      this.kind === 'hunter' &&
      now >= this.dodgeAt &&
      ready &&
      bolts.some(
        (b) => Math.hypot(b.x - feet.x, b.y - feet.y + 30) < 160 && b.vx * (feet.x - b.x) > 0,
      )
    ) {
      if (p.body.jumps.remaining) {
        this.jumps++;
        this.dodgeAt = now + 3200;
        this.change('reposition', now);
      }
    }
    if (this.state === 'detect') this.fire = false;
  }
}
