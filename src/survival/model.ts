import { MatchSimulation, Fighter } from '../online/simulation.ts';
import { PlayerLife } from '../game/life.ts';
import { CharacterCombat, type DrillTarget } from '../game/uniqueCombat.ts';
import { Signatures } from '../game/signatures.ts';
import { LivingState } from '../game/livingState.ts';
import { HealthPickup } from '../game/pickup.ts';
import { platformsFor, spawnsFor, pickupBoxesFor, arenaFor, WORLD } from '../game/config.ts';
import { exactPhase } from '../game/phaseShift.ts';
import { tacticsFor } from '../game/tactics.ts';
import { CHARACTERS, type MageId } from '../game/characters.ts';
import type { MapId } from '../game/maps.ts';
import type { InputFrame } from '../online/protocol.ts';
import type { Point } from '../game/geometry.ts';
import { EnemyBrain } from './brain.ts';
import { BossEncounter } from './boss.ts';
import {
  ENEMIES,
  BOSSES,
  DIFFICULTY,
  SURVIVAL,
  waveComposition,
  enemyProfile,
  type Difficulty,
  type EnemyKind,
} from './config.ts';
export class SurvivalSimulation extends MatchSimulation {
  private clearanceMap = '';
  private clearance: readonly import('../game/geometry.ts').Box[] = [];
  get enemyWalls() {
    if (this.clearanceMap !== this.map) {
      this.clearanceMap = this.map;
      this.clearance = [
        ...platformsFor(this.map),
        ...tacticsFor(this.map).covers.map((c) => ({
          x: c.x,
          y: c.y,
          width: c.width,
          height: c.height,
        })),
      ];
    }
    return this.clearance;
  }
  override movementObstacles(p: Fighter) {
    return p.id === 'hero' ? this.walls : this.enemyWalls;
  }

  override targets(owner: Fighter): DrillTarget[] {
    return super
      .targets(owner)
      .filter((p) => (owner.id === 'hero' ? p.id !== 'hero' : p.id === 'hero'));
  }
  override hurt(victim: Fighter, amount: number, killer?: Fighter) {
    if (killer && (killer.id === 'hero') === (victim.id === 'hero')) return;
    super.hurt(victim, amount, killer);
  }
}
class EnemyLife extends PlayerLife {
  override restoreFullHealth() {
    return false;
  }
  override advance(dt: number) {
    const saved = this.lastDamageAt;
    this.lastDamageAt = -Infinity;
    const respawn = super.advance(dt);
    this.lastDamageAt = saved;
    return respawn;
  }
}
export interface EnemyMeta {
  id: string;
  kind: EnemyKind;
  maxHP: number;
  score: number;
  color: number;
  bornAt: number;
  defeatedAt: number | null;
  brain: EnemyBrain | null;
  boss: BossEncounter | null;
}
export interface SpawnWarning {
  id: number;
  kind: EnemyKind;
  point: Point;
  at: number;
}
export interface RunStats {
  score: number;
  wave: number;
  enemies: number;
  bosses: number;
  durationMs: number;
}
export class SurvivalRun {
  measure?: (name: string, ms: number) => void;
  readonly game = new SurvivalSimulation();
  readonly mage: MageId;
  readonly map: MapId;
  readonly difficulty: Difficulty;
  readonly enemies = new Map<string, EnemyMeta>();
  warnings: SpawnWarning[] = [];
  queue: EnemyKind[] = [];
  wave = 0;
  score = 0;
  defeated = 0;
  bosses = 0;
  over = false;
  reason = '';
  paused = false;
  nextWaveAt = 0;
  nextSpawnAt = 0;
  serial = 0;
  waveCleared = false;
  announcement = '';
  announcementUntil = 0;
  finishedAt = 0;
  peakEnemies = 0;
  constructor(
    mage: MageId,
    map: MapId,
    difficulty: Difficulty,
    options: { startWave?: number } = {},
  ) {
    this.mage = mage;
    this.map = map;
    this.difficulty = difficulty;
    const g = this.game;
    g.map = map;
    g.phase = 'match';
    g.durationMs = Number.MAX_SAFE_INTEGER;
    g.environment = new LivingState(map);
    g.pickups = pickupBoxesFor(map).map((b) => new HealthPickup(b));
    const h = new Fighter('hero', 'You', mage);
    h.slot = 1;
    h.ready = h.connected = true;
    g.players.set(h.id, h);
    g.spawn(h, 0);
    this.wave = Math.max(0, (options.startWave ?? 1) - 1);
    this.beginWave();
  }
  get hero() {
    return this.game.players.get('hero')!;
  }
  get remaining() {
    return (
      this.queue.length +
      this.warnings.length +
      [...this.enemies.values()].filter((e) => e.defeatedAt === null).length
    );
  }
  get stats(): RunStats {
    return {
      score: this.score,
      wave: this.wave,
      enemies: this.defeated,
      bosses: this.bosses,
      durationMs: this.over ? this.finishedAt : this.game.now,
    };
  }
  input(input: InputFrame) {
    return !this.over && !this.paused && this.game.input('hero', input);
  }
  beginWave() {
    this.wave++;
    this.waveCleared = false;
    this.queue = waveComposition(this.wave, this.difficulty);
    this.announcement = this.wave % 5 === 0 ? 'BOSS INCOMING' : 'WAVE ' + this.wave;
    this.announcementUntil = this.game.now + 2100;
    this.nextSpawnAt = this.game.now + 800;
  }
  finish(reason = 'defeated') {
    if (this.over) return;
    this.over = true;
    this.reason = reason;
    this.finishedAt = this.game.now;
    this.game.phase = 'finished';
    this.announcement = reason === 'defeated' ? 'SURVIVAL OVER' : 'RUN COMPLETE';
    this.announcementUntil = Infinity;
    for (const p of this.game.players.values()) {
      p.clearInput();
      p.combat.cancel();
      p.signature.cancel();
    }
    this.warnings = [];
    for (const e of this.enemies.values())
      if (e.boss) {
        e.boss.warning = null;
        e.boss.zones = [];
        e.boss.waves = [];
      }
  }
  spawnPoint(kind: EnemyKind): Point | null {
    const h = this.hero.body,
      origin = { x: h.x + 14, y: h.y + 60 };
    let candidates: Point[];
    if (kind === 'boss') {
      const floor = arenaFor(this.map).floorY;
      candidates = [
        { x: WORLD.width / 2 + (origin.x < WORLD.width / 2 ? 350 : -350), y: floor },
        { x: WORLD.width / 2, y: floor },
      ];
    } else {
      candidates = [
        ...spawnsFor(this.map),
        ...platformsFor(this.map)
          .filter((p) => p.width >= 320)
          .flatMap((p) => [0.25, 0.6].map((f) => ({ x: p.x + p.width * f, y: p.y }))),
      ];
    }
    const occupied = [...this.enemies.values()]
      .filter((e) => e.defeatedAt === null)
      .map((e) => this.game.players.get(e.id)!.body);
    const nearest = (points: Point[]) =>
      points
        .filter(
          (p) =>
            Math.hypot(p.x - origin.x, p.y - origin.y) > 420 &&
            exactPhase({ x: p.x - 14, y: p.y - 60, width: 28, height: 60 }, p, this.game.enemyWalls)
              .valid &&
            !occupied.some((b) => Math.hypot(b.x + 14 - p.x, b.y + 60 - p.y) < 120) &&
            !this.warnings.some((w) => Math.hypot(w.point.x - p.x, w.point.y - p.y) < 150),
        )
        .sort(
          (a, b) =>
            Math.hypot(a.x - origin.x, a.y - origin.y) - Math.hypot(b.x - origin.x, b.y - origin.y),
        )[0] ?? null;
    const point = nearest(candidates);
    if (point || kind !== 'boss') return point;
    // A hero near the centre is too close to both usual spots. Use the courtyard's edges.
    return nearest(
      [-500, 500].map((offset) => ({ x: WORLD.width / 2 + offset, y: arenaFor(this.map).floorY })),
    );
  }
  spawnEnemy(kind: EnemyKind, point: Point) {
    const id = 'enemy-' + ++this.serial,
      a = kind === 'boss' ? BOSSES[this.map] : ENEMIES[kind],
      p = new Fighter(id, a.name, a.mage);
    p.slot = this.serial + 1;
    p.connected = p.ready = true;
    p.life = new EnemyLife();
    p.life.health = a.hp;
    p.life.timeMs = this.game.now;
    p.life.protectedUntil = 0;
    p.combat = new CharacterCombat(a.mage, this.map, enemyProfile(kind, this.difficulty, this.map));
    p.combat.timeMs = this.game.now;
    p.signature = new Signatures(p.combat);
    Object.assign(p.body, { x: point.x - 14, y: point.y - 60, vx: 0, vy: 0, grounded: true });
    this.game.players.set(id, p);
    const meta: EnemyMeta = {
      id,
      kind,
      maxHP: a.hp,
      score: kind === 'boss' ? 1200 : ENEMIES[kind].score,
      color: a.color,
      bornAt: this.game.now,
      defeatedAt: null,
      brain:
        kind === 'boss'
          ? null
          : new EnemyBrain(
              kind,
              this.difficulty,
              this.map,
              { x: this.hero.body.x + 14, y: this.hero.body.y + 60 },
              this.serial * 79,
            ),
      boss:
        kind === 'boss' ? new BossEncounter(this.map, this.difficulty, a.hp, this.game.now) : null,
    };
    this.enemies.set(id, meta);
    this.peakEnemies = Math.max(this.peakEnemies, this.enemies.size);
    if (kind === 'boss') {
      this.announcement = a.name.toUpperCase();
      this.announcementUntil = this.game.now + 2400;
    }
    return p;
  }
  advance(dt = 1000 / 30) {
    if (this.paused) return;
    if (this.over) {
      if (this.hero.life.dead)
        this.hero.life.timeMs = Math.min(this.hero.life.respawnAt - 1, this.hero.life.timeMs + dt);
      this.game.now += dt;
      return;
    }
    const now = this.game.now,
      aiAt = this.measure ? performance.now() : 0;
    for (const meta of this.enemies.values()) {
      const p = this.game.players.get(meta.id)!;
      if (meta.defeatedAt !== null) continue;
      if (meta.boss) meta.boss.update(now, p, this.hero, this.game);
      else {
        const b = meta.brain!;
        b.tick(now, p, this.hero, this.game.walls, this.hero.combat.projectiles);
        this.game.input(p.id, {
          seq: p.input.seq + 1,
          move: b.move,
          jump: b.jumps,
          angle: b.angle,
          fire: b.fire,
        });
      }
    }
    if (this.measure) this.measure('AI', performance.now() - aiAt);
    const simulationAt = this.measure ? performance.now() : 0;
    this.game.advance(dt);
    if (this.measure) this.measure('simulation', performance.now() - simulationAt);
    for (const [id, meta] of this.enemies) {
      const p = this.game.players.get(id)!;
      if (p.life.dead && meta.defeatedAt === null) {
        meta.defeatedAt = this.game.now;
        this.defeated++;
        this.score += meta.score;
        if (meta.kind === 'boss') {
          this.bosses++;
          this.announcement = 'BOSS DEFEATED';
          this.announcementUntil = this.game.now + 2500;
        }
        meta.boss?.update(this.game.now, p, this.hero, this.game);
      }
      if (meta.defeatedAt !== null && this.game.now - meta.defeatedAt > SURVIVAL.deathMs) {
        this.enemies.delete(id);
        this.game.players.delete(id);
      }
    }
    if (this.hero.life.dead) {
      this.finish();
      return;
    }
    for (const warning of this.warnings.filter((w) => this.game.now >= w.at)) {
      const hero = this.hero.body,
        tooClose = Math.hypot(hero.x + 14 - warning.point.x, hero.y + 60 - warning.point.y) < 180;
      if (tooClose) {
        const next = this.spawnPoint(warning.kind);
        if (next) warning.point = next;
        warning.at = this.game.now + SURVIVAL.spawnWarningMs;
      } else this.spawnEnemy(warning.kind, warning.point);
    }
    this.warnings = this.warnings.filter((w) => this.game.now < w.at);
    if (
      this.queue.length &&
      this.enemies.size + this.warnings.length < SURVIVAL.activeCap &&
      this.game.now >= this.nextSpawnAt
    ) {
      const kind = this.queue[0],
        point = this.spawnPoint(kind);
      if (point) {
        this.queue.shift();
        this.warnings.push({
          id: this.serial + this.warnings.length + 1000,
          kind,
          point,
          at: this.game.now + SURVIVAL.spawnWarningMs,
        });
      }
      this.nextSpawnAt = this.game.now + SURVIVAL.spawnGapMs;
    }
    if (this.remaining === 0 && !this.waveCleared) {
      this.waveCleared = true;
      this.score += this.wave * 150;
      this.nextWaveAt = this.game.now + DIFFICULTY[this.difficulty].recoveryMs;
      this.announcement = this.announcement.startsWith('BOSS DEFEATED')
        ? 'BOSS DEFEATED · WAVE CLEARED'
        : 'WAVE CLEARED';
      this.announcementUntil = this.nextWaveAt;
    }
    if (this.waveCleared && this.game.now >= this.nextWaveAt) this.beginWave();
  }
  snapshot() {
    const state = this.game.snapshot('LOCAL', true, 'hero', SURVIVAL.activeCap + 1, 'hero');
    state.remainingMs = 0;
    for (const e of this.enemies.values())
      if (e.boss) {
        const combat = state.combat.find((c) => c.owner === e.id)!;
        combat.fields.push(
          ...e.boss.zones.map((z) => ({
            id: 50000 + z.id,
            point: z.point,
            startsAt: z.startsAt,
            endsAt: z.endsAt,
          })),
        );
      }
    for (const e of this.enemies.values())
      if (e.boss?.warning) {
        const p = state.players.find((p) => p.id === e.id)!;
        const a = e.boss.warning,
          anim = CHARACTERS[p.mage].animations.cast;
        p.clip = 'cast';
        p.frame =
          anim.start +
          Math.min(
            anim.end - anim.start,
            Math.floor(((this.game.now - a.startsAt) * anim.fps) / 1000),
          );
      }
    return state;
  }
}
