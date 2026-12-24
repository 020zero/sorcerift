import type { Fighter, MatchSimulation } from '../online/simulation.ts';
import type { MapId } from '../game/maps.ts';
import type { Point } from '../game/geometry.ts';
import { arenaFor, WORLD } from '../game/config.ts';
import { clearRay } from '../game/targeting.ts';
import { phasePreview, exactPhase } from '../game/phaseShift.ts';
import { BOSSES, DIFFICULTY, type Difficulty } from './config.ts';
export type BossPattern = 'volley' | 'shockwave' | 'phase' | 'blast' | 'roots' | 'burst' | 'zone';
export interface BossWarning {
  id: number;
  kind: BossPattern;
  point: Point;
  origin: Point;
  startsAt: number;
  endsAt: number;
  radius: number;
}
export interface BossZone {
  id: number;
  point: Point;
  startsAt: number;
  endsAt: number;
  nextHit: number;
  kind: 'roots' | 'zone';
  hits: number;
}
export interface Shockwave {
  id: number;
  x: number;
  from: number;
  y: number;
  direction: number;
  end: number;
  hit: boolean;
  fxAt: number;
}
export class BossEncounter {
  readonly map: MapId;
  readonly difficulty: Difficulty;
  readonly maxHP: number;
  phase = 1;
  index = 0;
  nextAt = 0;
  recoverUntil = 0;
  warning: BossWarning | null = null;
  zones: BossZone[] = [];
  waves: Shockwave[] = [];
  serial = 0;
  telegraphs = 0;
  majorHits = 0;
  volleyLeft = 0;
  nextShot = 0;
  shotAngle = 0;
  constructor(map: MapId, difficulty: Difficulty, hp: number, now: number) {
    this.map = map;
    this.difficulty = difficulty;
    this.maxHP = hp;
    this.nextAt = now + 1800;
  }
  update(now: number, boss: Fighter, hero: Fighter, game: MatchSimulation) {
    if (boss.life.dead) {
      this.warning = null;
      this.zones = [];
      this.waves = [];
      boss.clearInput();
      return;
    }
    this.phase = boss.life.health <= this.maxHP * 0.5 ? 2 : 1;
    const floor = arenaFor(this.map).floorY,
      center = WORLD.width / 2,
      feet = { x: boss.body.x + 14, y: boss.body.y + 60 };
    const heroPoint = { x: hero.body.x + 14, y: hero.body.y + 60 },
      damage = Math.round((this.map === 'marsh' ? 19 : 22) * DIFFICULTY[this.difficulty].damage);
    const hit = (point: Point, radius: number, ground = false) => {
      const p = hero.body,
        nearest = {
          x: Math.max(p.x, Math.min(point.x, p.x + p.width)),
          y: Math.max(p.y, Math.min(point.y - 2, p.y + p.height - 1)),
        };
      if (
        (!ground || (p.y + p.height > point.y - 36 && p.y < point.y + 16)) &&
        Math.hypot(nearest.x - point.x, nearest.y - point.y) <= radius &&
        clearRay({ x: point.x, y: point.y - 2 }, nearest, game.walls)
      ) {
        const old = hero.life.health;
        game.hurt(hero, damage, boss);
        if (hero.life.health < old) this.majorHits++;
      }
    };
    for (const wave of this.waves) {
      const previous = wave.x;
      wave.x += (wave.direction * 250) / 30;
      if (!clearRay({ x: previous, y: wave.y - 14 }, { x: wave.x, y: wave.y - 14 }, game.walls))
        wave.end = now;
      if (
        !wave.hit &&
        Math.abs(heroPoint.x - wave.x) < 35 &&
        hero.body.y + 60 > wave.y - 30 &&
        hero.body.y < wave.y + 8
      ) {
        hit({ x: wave.x, y: wave.y - 4 }, 38, true);
        wave.hit = true;
      }
      if (now >= wave.fxAt) {
        boss.signature.fx('Dark-Bolt', { x: wave.x, y: wave.y - 12 }, 1.2, 380);
        wave.fxAt = now + 160;
      }
    }
    this.waves = this.waves.filter((w) => now < w.end);
    for (const z of this.zones) {
      if (now < z.startsAt || now >= z.endsAt) continue;
      const inside =
        Math.abs(heroPoint.x - z.point.x) < 128 &&
        hero.body.y + 30 > z.point.y - 130 &&
        hero.body.y < z.point.y &&
        clearRay(
          { x: z.point.x, y: z.point.y - 2 },
          { x: heroPoint.x, y: hero.body.y + 30 },
          game.walls,
        );
      if (inside) {
        hero.slow = Math.max(hero.slow, 0.25);
        if (now >= z.nextHit && z.hits < 4) {
          game.hurt(hero, Math.round(6 * DIFFICULTY[this.difficulty].damage), boss);
          z.hits++;
          z.nextHit = now + 650;
        }
      }
    }
    this.zones = this.zones.filter((z) => now < z.endsAt);
    if (this.warning && now >= this.warning.endsAt) {
      const w = this.warning;
      this.warning = null;
      if (w.kind === 'phase') {
        const p = phasePreview(boss.body, w.point, game.walls);
        if (
          p.valid &&
          Math.hypot(p.point.x - w.point.x, p.point.y - w.point.y) < 70 &&
          exactPhase(boss.body, p.point, game.walls).valid
        ) {
          boss.signature.fx('spark', { x: feet.x, y: feet.y - 30 }, 2.5, 650);
          Object.assign(boss.body, {
            x: p.point.x - 14,
            y: p.point.y - 60,
            vx: 0,
            vy: 0,
            grounded: false,
          });
          boss.signature.fx('spark', { x: p.point.x, y: p.point.y - 30 }, 2.5, 650);
        }
      } else if (w.kind === 'shockwave') {
        for (const direction of [-1, 1])
          this.waves.push({
            id: this.serial++,
            x: w.origin.x,
            from: w.origin.x,
            y: w.origin.y,
            direction,
            end: now + 1300,
            hit: false,
            fxAt: now,
          });
      } else if (w.kind === 'roots' || w.kind === 'zone') {
        this.zones.push({
          id: this.serial++,
          point: w.point,
          startsAt: now,
          endsAt: now + 2600,
          nextHit: now + 500,
          kind: w.kind,
          hits: 0,
        });
        boss.signature.fx('Dark-Bolt', { x: w.point.x, y: w.point.y - 20 }, 2.5, 700);
      } else {
        hit(w.point, w.radius, w.kind === 'burst');
        boss.signature.fx(
          this.map === 'citadel' ? 'Fire-bomb' : 'Dark-Bolt',
          { x: w.point.x, y: w.point.y - 3 },
          3.4,
          700,
          true,
        );
      }
      this.recoverUntil = now + 1100;
      this.nextAt = now + 2600;
    }
    if (this.volleyLeft && now >= this.nextShot && !this.warning) {
      if (boss.combat.request(this.shotAngle)) {
        this.volleyLeft--;
        this.nextShot = now + boss.combat.profile.intervalMs;
      }
    }
    if (this.warning || now < this.recoverUntil) {
      boss.clearInput();
      return;
    }
    if (now >= this.nextAt) {
      if (Math.hypot(heroPoint.x - feet.x, heroPoint.y - feet.y) > 1000) {
        this.nextAt = now + 700;
        boss.clearInput();
        return;
      }
      const pattern = BOSSES[this.map].patterns[this.index++ % 4] as BossPattern;
      if (pattern === 'volley') {
        const target = { x: hero.body.x + 14, y: hero.body.y + 30 };
        if (
          clearRay({ x: feet.x, y: feet.y - 35 }, target, game.walls) &&
          Math.hypot(target.x - feet.x, target.y - feet.y) < 1000
        ) {
          this.shotAngle =
            Math.atan2(target.y - (feet.y - 35), target.x - feet.x) + Math.sin(this.index) * 0.04;
          this.volleyLeft = this.phase === 2 ? 3 : 1;
          this.nextShot = now;
        }
        this.nextAt = now + 4200;
      } else {
        const ground =
          game.walls
            .filter(
              (w) => heroPoint.x >= w.x && heroPoint.x <= w.x + w.width && w.y >= heroPoint.y - 2,
            )
            .sort((a, b) => a.y - b.y)[0]?.y ?? floor;
        const point =
          pattern === 'phase'
            ? {
                x: Math.max(
                  center - 520,
                  Math.min(center + 520, feet.x + (feet.x < heroPoint.x ? -180 : 180)),
                ),
                y: floor,
              }
            : pattern === 'shockwave' || pattern === 'burst'
              ? { ...feet }
              : {
                  x: heroPoint.x,
                  y: pattern === 'roots' || pattern === 'zone' ? ground : heroPoint.y,
                };
        this.warning = {
          id: this.serial++,
          kind: pattern,
          point,
          origin: { ...feet },
          startsAt: now,
          endsAt: now + (this.difficulty === 'easy' ? 1400 : 1100),
          radius: pattern === 'burst' ? 100 : this.phase === 2 ? 110 : 90,
        };
        this.telegraphs++;
        this.nextAt = Infinity;
      }
    }
    // Bosses remain in the broad courtyard; players can leave and return by any route.
    const desired = Math.max(
        center - 500,
        Math.min(center + 500, heroPoint.x + (feet.x < heroPoint.x ? -300 : 300)),
      ),
      move = Math.abs(desired - feet.x) > 45 ? Math.sign(desired - feet.x) * 0.45 : 0;
    game.input(boss.id, {
      seq: boss.input.seq + 1,
      jump: boss.lastJump,
      move,
      angle: Math.atan2(heroPoint.y - feet.y, heroPoint.x - feet.x),
      fire: false,
    });
  }
}
