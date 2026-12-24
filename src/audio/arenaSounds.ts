import { gameAudio, mageCue, type Cue } from './gameAudio';
import type { MageId } from '../game/characters';
import type { Box, Point } from '../game/geometry';
import { platformsFor, RULES } from '../game/config';
import { livingLayout, type PropState } from '../game/livingState';
import type { MapId } from '../game/maps';
import type { CombatView, RoomSnapshot } from '../online/protocol';
import type { Signatures } from '../game/signatures';
import type { SurvivalRun } from '../survival/model';

type Material = 'stone' | 'wood' | 'earth';
type Motion = Box & { grounded: boolean; vx: number; vy: number };
type SkillAudio = Pick<CombatView, 'effects' | 'meteors' | 'fields' | 'links'>;
const pointOf = (body: Box): Point => ({ x: body.x + body.width / 2, y: body.y + body.height });
const stepMaterials: Record<string, Material> = { wood: 'wood', root: 'wood', earth: 'earth' };
const spatial = (point: Point, listener: Point) => ({
  level: Math.max(0, 1 - Math.hypot(point.x - listener.x, point.y - listener.y) / 920) ** 1.55,
  pan: Math.max(-0.72, Math.min(0.72, (point.x - listener.x) / 640)),
});

class Stride {
  private lastX?: number;
  private distance = 0;
  private take = 0;

  sample(body: Motion, map: MapId): Cue | undefined {
    const travel = this.lastX === undefined ? 0 : Math.abs(body.x - this.lastX);
    this.lastX = body.x;
    if (!body.grounded || Math.abs(body.vx) < 40 || travel > 90) {
      this.distance = 0;
      return;
    }
    this.distance += travel;
    if (this.distance < 68) return;
    this.distance %= 68;
    const feet = pointOf(body);
    const surface = platformsFor(map).find(
      (platform) =>
        Math.abs(feet.y - platform.y) <= 4 &&
        feet.x >= platform.x - body.width / 2 &&
        feet.x <= platform.x + platform.width + body.width / 2,
    );
    const material = stepMaterials[surface?.material ?? 'stone'] ?? 'stone';
    this.take = (this.take + (Math.random() < 0.5 ? 1 : 2)) % 3;
    return ('step-' + material + '-' + this.take) as Cue;
  }
}

type VoiceRole = 'own' | 'nearby' | 'threat';

export class ArenaSounds {
  private localStride = new Stride();
  private readonly strides = new Map<string, Stride>();
  private readonly seen = new Map<string, number>();
  private readonly propVersions = new Map<string, number>();
  private readonly targetHealth = new Map<string, number>();
  private readonly regeneration = new Set<string>();
  private last?: RoomSnapshot;
  private map?: MapId;
  private listener: Point = { x: 0, y: 0 };
  private fieldLevel = 0;
  private fieldPan = 0;
  private pruneAt = 0;

  reset() {
    this.last = undefined;
    this.map = undefined;
    this.localStride = new Stride();
    this.strides.clear();
    this.seen.clear();
    this.targetHealth.clear();
    this.propVersions.clear();
    this.regeneration.clear();
    this.pruneAt = 0;
  }

  move(body: Motion, map: MapId) {
    this.listener = pointOf(body);
    const cue = this.localStride.sample(body, map);
    if (cue) gameAudio.play(cue, { priority: 2, volume: 0.21 });
  }

  cue(cue: Cue, at: Point, role: VoiceRole, volume: number, rate?: number, delay?: number) {
    if (role === 'own') {
      gameAudio.play(cue, { priority: 4, volume, rate, delay });
      return;
    }
    const { level, pan } = spatial(at, this.listener);
    if (level < 0.035 && role !== 'threat') return;
    gameAudio.play(cue, {
      pan,
      rate,
      delay,
      volume: volume * (role === 'threat' ? Math.max(0.47, level) : level),
      priority: role === 'threat' ? 5 : 1,
      duck: role === 'threat',
    });
  }

  private fresh(key: string, now: number, active: boolean) {
    if (this.seen.has(key)) return false;
    this.seen.set(key, now);
    if (now >= this.pruneAt) {
      for (const [id, at] of this.seen) if (now - at > 12000) this.seen.delete(id);
      this.pruneAt = now + 2500;
    }
    return active;
  }

  private signature(
    owner: string,
    mage: MageId,
    skill: SkillAudio,
    now: number,
    active: boolean,
    role: VoiceRole,
  ) {
    const play = (
      key: string,
      cue: Cue,
      point: Point,
      volume: number,
      rate?: number,
      priority = role,
      delay?: number,
    ) => {
      if (this.fresh(owner + ':' + key, now, active))
        this.cue(cue, point, priority, volume, rate, delay);
    };
    if (mage === 'wanderer') {
      const sparks = skill.effects.filter(
        (effect) => effect.kind === 'spark' && effect.scale === 2.5,
      );
      for (let i = 0; i < sparks.length; i++) {
        const spark = sparks[i];
        // Teleport emits departure and arrival in one simulation step.
        const arrival = sparks[i - 1]?.bornAt === spark.bornAt;
        play(
          'phase-' + spark.id,
          arrival ? 'phase-in' : 'phase-out',
          spark,
          arrival ? 0.42 : 0.38,
          1,
          role,
          arrival ? 0.085 : 0,
        );
      }
    } else if (mage === 'fire') {
      for (const meteor of skill.meteors) {
        const incoming =
          role === 'nearby' &&
          Math.hypot(meteor.point.x - this.listener.x, meteor.point.y - this.listener.y) < 200
            ? 'threat'
            : role;
        if (now < meteor.warningEnd)
          play('meteor-warn-' + meteor.id, 'meteor-warn', meteor.point, 0.39, 1, incoming);
        else if (now < meteor.impactAt)
          play('meteor-fall-' + meteor.id, 'meteor-fall', meteor.point, 0.51, 1, incoming);
      }
      for (const effect of skill.effects) {
        if (effect.kind === 'Fire-bomb' && effect.ground)
          play('meteor-hit-' + effect.id, 'meteor-impact', effect, 0.65);
      }
    } else if (mage === 'lightning') {
      for (const link of skill.links) {
        play('chain-' + link.bornAt, 'chain', link.to, 0.46, 1 + (link.bornAt % 89) * 0.0015);
      }
    } else {
      for (const field of skill.fields) {
        if (now < field.startsAt) continue;
        if (now >= field.endsAt) {
          if (this.seen.has(owner + ':prison-open-' + field.id))
            play('prison-close-' + field.id, 'prison-close', field.point, 0.35);
          continue;
        }
        play('prison-open-' + field.id, 'prison-open', field.point, 0.48);
        const { level, pan } = spatial(field.point, this.listener);
        if (active && level * 0.14 > this.fieldLevel) {
          this.fieldLevel = level * 0.14;
          this.fieldPan = pan;
        }
      }
    }
  }

  props(states: readonly PropState[], map: MapId, active = true) {
    const layout = livingLayout(map);
    for (const state of states) {
      const previous = this.propVersions.get(state.id) ?? 0;
      if (state.v === previous) continue;
      this.propVersions.set(state.id, state.v);
      if (!active || state.v <= previous || !state.hits) continue;
      const prop = layout.find((item) => item.id === state.id);
      if (prop?.limit)
        this.cue(
          state.hits >= prop.limit ? 'prop-break' : 'prop-damage',
          pointOf(prop),
          'nearby',
          state.hits >= prop.limit ? 0.59 : 0.43,
        );
    }
  }

  practice(
    skill: Signatures,
    map: MapId,
    props: readonly PropState[],
    targets: readonly (Box & { id: string; health: number })[],
  ) {
    if (map !== this.map) {
      this.map = map;
      this.propVersions.clear();
    }
    this.fieldLevel = 0;
    this.signature('practice', skill.combat.mage, skill, skill.now, true, 'own');
    gameAudio.setField(this.fieldLevel, this.fieldPan);
    this.props(props, map);
    for (const target of targets) {
      const old = this.targetHealth.get(target.id);
      if (old && !target.health) this.cue('enemy-down', pointOf(target), 'own', 0.51);
      this.targetHealth.set(target.id, target.health);
    }
  }

  snapshot(state: RoomSnapshot, selfId: string, active: boolean, local: boolean, bossId?: string) {
    const self = state.players.find((player) => player.id === selfId);
    if (!self || self.x === null || self.y === null) return;
    this.listener = { x: self.x + self.width / 2, y: self.y + self.height };
    if (
      this.last &&
      (this.last.code !== state.code || this.last.map !== state.map || state.now < this.last.now)
    )
      this.reset();
    const old = this.last;
    this.last = state;
    active = !!old && active && state.phase === 'match' && !state.countdownMs;
    this.fieldLevel = 0;
    for (const player of state.players) {
      const earlier = old?.players.find((value) => value.id === player.id);
      if (player.x === null || player.y === null || (player.id !== selfId && player.concealed)) {
        this.strides.delete(player.id);
        continue;
      }
      const body = { ...player, x: player.x, y: player.y };
      const point = pointOf(body);
      const own = player.id === selfId;
      if (active && earlier && (own || !player.concealed)) {
        if (earlier.health > 0 && !player.health && (own || player.id !== bossId)) {
          this.cue(own ? 'player-down' : 'enemy-down', point, own ? 'own' : 'nearby', 0.65);
        }
        if (own && player.health > earlier.health && earlier.health > 0) {
          const regenLimit =
            (Math.max(0, state.now - (old?.now ?? state.now)) * RULES.regenPerSecond) / 1000;
          const pickup = state.pickups?.some(
            (pack, index) =>
              !pack.available &&
              old?.pickups?.[index]?.available &&
              Math.abs(point.x - pack.x - pack.width / 2) < 70 &&
              Math.abs(point.y - pack.y - pack.height) < 65,
          );
          if (pickup || player.health - earlier.health > regenLimit + 0.01) {
            this.cue('heal', point, 'own', 0.57);
            this.regeneration.delete(player.id);
          } else if (player.health < RULES.maxHealth && !this.regeneration.has(player.id)) {
            this.cue('regen', point, 'own', 0.29);
            this.regeneration.add(player.id);
          }
        }
        if (player.health < earlier.health || player.health >= RULES.maxHealth)
          this.regeneration.delete(player.id);
        if (own && earlier.health === 0 && player.protectedMs > 0)
          this.cue('shield', point, 'own', 0.43);
        if (player.casts > earlier.casts)
          this.cue(mageCue(player.mage, 'ability'), point, own ? 'own' : 'nearby', 0.46);
        if (!own && player.shots > earlier.shots && player.id !== bossId) {
          this.cue(mageCue(player.mage, 'cast'), point, 'nearby', 0.43);
        }
        if (
          !own &&
          local &&
          player.health > 0 &&
          player.health < earlier.health &&
          player.id !== bossId
        ) {
          this.cue('hurt', point, 'nearby', 0.25, 1.18);
        }
        if (!own && player.health > 0 && earlier.health > 0) {
          if (earlier.grounded && !player.grounded && player.vy < -120)
            this.cue('jump', point, 'nearby', 0.27);
          if (!earlier.grounded && player.grounded) this.cue('land', point, 'nearby', 0.25);
        }
      }
      if (!own && active && player.health > 0) {
        let stride = this.strides.get(player.id);
        if (!stride) this.strides.set(player.id, (stride = new Stride()));
        const step = stride.sample(body, state.map);
        if (step) this.cue(step, point, 'nearby', 0.18);
      }
      const combat = state.combat.find((value) => value.owner === player.id);
      if (combat) {
        const boss = player.id === bossId;
        if (!boss)
          this.signature(player.id, player.mage, combat, state.now, active, own ? 'own' : 'nearby');
        if (!own)
          for (const impact of combat.impacts) {
            if (this.fresh(player.id + ':impact-' + impact.id, state.now, active)) {
              this.cue(
                impact.kind === 'hit' ? mageCue(combat.mage, 'hit') : 'wall',
                impact,
                'nearby',
                0.33,
              );
            }
          }
      }
    }
    for (const id of this.strides.keys())
      if (!state.players.some((player) => player.id === id)) this.strides.delete(id);
    gameAudio.setField(this.fieldLevel, this.fieldPan);
    this.props(state.environment ?? [], state.map, active);
  }
}

export class SurvivalSounds {
  private wave = 0;
  private finished = false;
  private readonly enemies = new Map<
    string,
    {
      health: number;
      shots: number;
      phase: number;
      warning?: { id: number; endsAt: number; point: Point };
      detected: boolean;
      defeated: boolean;
    }
  >();
  private readonly warnings = new Set<number>();

  update(run: SurvivalRun) {
    if (run.over && !this.finished && run.reason === 'defeated') {
      gameAudio.play('player-down', { priority: 5, volume: 0.6, duck: true, carryToResult: true });
    }
    this.finished = run.over;
    if (run.paused || run.over) return;
    if (run.wave !== this.wave) {
      gameAudio.play('wave', { volume: 0.38, priority: 4 });
      this.wave = run.wave;
    }
    const hero = pointOf(run.hero.body);
    const playNearby = (cue: Cue, point: Point, volume: number, critical = false) => {
      const { level, pan } = spatial(point, hero);
      if (critical || level >= 0.035)
        gameAudio.play(cue, {
          volume: volume * (critical ? Math.max(0.48, level) : level),
          pan,
          priority: critical ? 5 : 1,
          duck: critical,
        });
    };
    for (const warning of run.warnings) {
      if (!this.warnings.has(warning.id))
        playNearby(
          'alert',
          warning.point,
          warning.kind === 'boss' ? 0.5 : 0.29,
          warning.kind === 'boss',
        );
    }
    this.warnings.clear();
    for (const warning of run.warnings) this.warnings.add(warning.id);
    for (const enemy of run.enemies.values()) {
      const fighter = run.game.players.get(enemy.id);
      if (!fighter) continue;
      const boss = enemy.boss;
      const old = this.enemies.get(enemy.id);
      const point = pointOf(fighter.body);
      const defeated = enemy.defeatedAt !== null;
      const detected = !!enemy.brain && Number.isFinite(enemy.brain.detectedAt);
      if (boss) {
        const sound = (
          action: 'enter' | 'warning' | 'cast' | 'special' | 'hurt' | 'phase' | 'defeat',
          at: Point,
          volume: number,
          critical = false,
        ) => playNearby(('boss-' + run.map + '-' + action) as Cue, at, volume, critical);
        if (!old) sound('enter', point, 0.67, true);
        if (old && defeated && !old.defeated) sound('defeat', point, 0.63, true);
        if (!defeated && old) {
          if (boss.phase > old.phase) sound('phase', point, 0.6, true);
          if (boss.warning && boss.warning.id !== old.warning?.id)
            sound('warning', boss.warning.point, 0.59, true);
          if (!boss.warning && old.warning && run.game.now >= old.warning.endsAt)
            sound('special', old.warning.point, 0.58, true);
          if (fighter.combat.shots > old.shots) sound('cast', point, 0.52);
          if (fighter.life.health < old.health) sound('hurt', point, 0.34);
        }
      } else if (!defeated && detected && old && !old.detected) {
        playNearby('alert', point, 0.29);
      }
      this.enemies.set(enemy.id, {
        health: fighter.life.health,
        shots: fighter.combat.shots,
        phase: boss?.phase ?? 0,
        warning: boss?.warning ?? undefined,
        detected,
        defeated,
      });
    }
    for (const id of this.enemies.keys()) if (!run.enemies.has(id)) this.enemies.delete(id);
  }
}
