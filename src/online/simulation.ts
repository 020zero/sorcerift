import { LivingState, isGroundImpact } from '../game/livingState.ts';
import { CHARACTERS, type MageId, type MageClip } from '../game/characters.ts';
import { SPAWNS, WORLD, RULES, platformsFor, spawnsFor, pickupBoxesFor } from '../game/config.ts';
import { PlayerLife } from '../game/life.ts';
import { HealthPickup } from '../game/pickup.ts';
import { JumpController } from '../game/jump.ts';
import { CharacterCombat, type DrillTarget } from '../game/uniqueCombat.ts';
import { Signatures } from '../game/signatures.ts';
import { concealmentFor, coverPartsFor, tacticsFor, MAGE_VISIBILITY } from '../game/tactics.ts';
import type { Point, Box } from '../game/geometry.ts';
import type { MapId } from '../game/maps.ts';
import { clearRay } from '../game/targeting.ts';
import { moveBody, type Motion } from './movement.ts';
import { NET } from './rules.ts';
import type { InputFrame, RoomSnapshot, PublicPlayer } from './protocol.ts';

export class Fighter {
  slot = 0;
  id: string;
  name: string;
  mage: MageId;
  ready = false;
  connected = false;
  tokenHash = '';
  lastSeen = 0;
  disconnectedAt = 0;
  body: Motion;
  life = new PlayerLife();
  combat: CharacterCombat;
  signature: Signatures;
  input: InputFrame = { seq: 0, move: 0, angle: 0, fire: false, jump: 0 };
  inputAt = -Infinity;
  ack = 0;
  lastJump = 0;
  slow = 0;
  hurtAt = -Infinity;
  kills = 0;
  ability: Point | null = null;
  tapFire = false;
  constructor(id: string, name: string, mage: MageId) {
    this.id = id;
    this.name = name;
    this.mage = mage;
    this.combat = new CharacterCombat(mage);
    this.signature = new Signatures(this.combat);
    const b = CHARACTERS[mage].body;
    this.body = {
      x: SPAWNS[0].x - b.width / 2,
      y: SPAWNS[0].y - b.height,
      ...b,
      vx: 0,
      vy: 0,
      grounded: true,
      jumps: new JumpController(),
    };
  }
  clearInput() {
    this.input = { ...this.input, fire: false, move: 0 };
    this.ability = null;
    this.tapFire = false;
    this.lastJump = this.input.jump;
    this.body.jumps.clearBuffer();
  }
  select(mage: MageId) {
    this.mage = mage;
    this.ready = false;
    this.combat = new CharacterCombat(mage);
    this.signature = new Signatures(this.combat);
    Object.assign(this.body, CHARACTERS[mage].body);
  }
}
export class MatchSimulation {
  measure?: (name: string, ms: number) => void;
  environment = new LivingState();
  players = new Map<string, Fighter>();
  map: MapId = 'skywood';
  phase: RoomSnapshot['phase'] = 'lobby';
  now = 0;
  durationMs: number = NET.matchMs;
  endedReason = '';
  pickups = pickupBoxesFor('skywood').map((p) => new HealthPickup(p));
  private geometryMap = '';
  private geometry: ReturnType<typeof coverPartsFor> = [];
  get pickup() {
    return this.pickups[0];
  }
  get walls() {
    if (this.geometryMap !== this.map) {
      this.geometryMap = this.map;
      this.geometry = [...platformsFor(this.map), ...coverPartsFor(this.map)] as ReturnType<
        typeof coverPartsFor
      >;
    }
    return this.geometry;
  }
  spawn(p: Fighter, index: number) {
    const points = spawnsFor(this.map),
      enemies = [...this.players.values()].filter(
        (v) => v.id !== p.id && !v.life.dead && v.connected,
      );
    const score = (s: { x: number; y: number }) =>
      Math.min(
        ...enemies.map((e) =>
          Math.hypot(s.x - e.body.x - e.body.width / 2, s.y - e.body.y - e.body.height),
        ),
        WORLD.width,
      ) -
      enemies.filter((e) =>
        clearRay(
          { x: s.x, y: s.y - 30 },
          { x: e.body.x + e.body.width / 2, y: e.body.y + e.body.height / 2 },
          this.walls,
        ),
      ).length *
        140;
    const chosen =
      this.now > 0
        ? [...points].sort((a, b) => score(b) - score(a))[0]
        : points[index % points.length];
    Object.assign(p.body, {
      x: chosen.x - p.body.width / 2,
      y: chosen.y - p.body.height,
      vx: 0,
      vy: 0,
      grounded: true,
    });
    p.body.jumps.reset();
    p.clearInput();
  }

  returnToLobby() {
    if (this.phase !== 'finished') return false;
    this.phase = 'lobby';
    this.now = 0;
    this.endedReason = '';
    for (const p of this.players.values()) {
      p.ready = false;
      p.clearInput();
    }
    return true;
  }
  start(countdownMs = 0) {
    if (
      this.phase !== 'lobby' ||
      this.players.size < NET.minPlayers ||
      [...this.players.values()].some((p) => !p.ready || !p.connected)
    )
      return false;
    this.phase = 'match';
    this.now = -Math.max(0, Math.min(3000, countdownMs));
    this.environment = new LivingState(this.map);
    this.pickups = pickupBoxesFor(this.map).map((p) => new HealthPickup(p));
    let index = 0;
    for (const p of this.players.values()) {
      p.life.reset();
      p.combat.reset();
      p.signature = new Signatures(p.combat);
      p.kills = 0;
      p.hurtAt = -Infinity;
      this.spawn(p, index++);
    }
    return true;
  }
  input(id: string, input: InputFrame) {
    const p = this.players.get(id);
    if (
      !p ||
      this.phase !== 'match' ||
      input.seq <= p.input.seq ||
      input.seq - p.input.seq > 100000 ||
      input.jump < p.lastJump ||
      input.jump - p.lastJump > 8
    )
      return false;
    if (input.fire && !p.input.fire) p.tapFire = true;
    p.input = { ...input };
    p.inputAt = this.now;
    if (input.ability && !p.life.dead) p.ability = { ...input.ability };
    return true;
  }
  hurt(victim: Fighter, amount: number, killer?: Fighter) {
    const result = victim.life.damage(amount);
    if (result === 'ignored') return;
    victim.hurtAt = victim.life.timeMs;
    victim.combat.action = null;
    victim.signature.action = null;
    if (result === 'dead') {
      victim.clearInput();
      victim.combat.cancel();
      victim.signature.cancel();
      if (killer && killer !== victim) killer.kills++;
    }
  }
  targets(owner: Fighter): DrillTarget[] {
    return [...this.players.values()]
      .filter((p) => p.id !== owner.id && !p.life.dead && !p.life.protected)
      .map((p) => ({
        ...p.body,
        id: p.id,
        health: p.life.health,
        resetAt: Infinity,
        vy: 0,
        slow: 0,
        floor: p.body.y,
        direction: 1,
        escaped: 0,
      }));
  }
  movementObstacles(_player: Fighter): readonly Box[] {
    return this.walls;
  }
  advance(dt = 1000 / NET.tickHz) {
    if (this.phase !== 'match') return;
    const previousTime = this.now;
    this.now += dt;
    if (previousTime < 0) {
      for (const p of this.players.values()) {
        p.clearInput();
        p.body.vx = 0;
        p.body.vy = 0;
        p.ack = p.input.seq;
      }
      this.now = Math.min(0, this.now);
      return;
    }
    for (const pack of this.pickups) pack.advance(dt);
    const walls = this.walls;
    for (const p of this.players.values()) {
      const respawn = p.life.advance(dt);
      if (respawn) {
        this.spawn(p, 0);
        p.combat.resetLife();
        p.hurtAt = -Infinity;
      }
      if (!p.connected || this.now - p.inputAt > NET.inputTimeoutMs) p.clearInput();
      const jump = p.input.jump > p.lastJump;
      p.lastJump = p.input.jump;
      p.ack = p.input.seq;
      if (!p.life.dead) {
        const previous = { ...p.body };
        const movementAt = this.measure ? performance.now() : 0;
        moveBody(p.body, dt, p.input.move, jump, this.movementObstacles(p), p.slow);
        if (this.measure) this.measure('movementCollision', performance.now() - movementAt);
        for (const pack of this.pickups) pack.tryCollect(p.life, p.body, previous);
        if (p.body.y + p.body.height > WORLD.height + 40) this.hurt(p, RULES.maxHealth);
      }
      p.slow = 0;
    }
    for (const p of this.players.values()) {
      // Rebind shared combat targets to live opponent hitboxes each tick. The
      // original swept projectile, splash, pierce and signature code runs unchanged.
      p.combat.targets = this.targets(p);
      const before = new Map(p.combat.targets.map((t) => [t.id, t.health]));
      const art = CHARACTERS[p.mage],
        hurtMs =
          ((art.animations.hurt.end - art.animations.hurt.start + 1) / art.animations.hurt.fps) *
          1000;
      const canAct = !p.life.dead && p.connected,
        pending = p.ability;
      p.ability = null;
      const ctx = { body: p.body, walls, canAct };
      if (canAct && p.life.timeMs - p.hurtAt >= hurtMs) {
        if (pending) p.signature.request(pending, ctx);
        else if ((p.input.fire || p.tapFire) && !p.signature.casting)
          p.combat.request(p.input.angle);
      }
      p.tapFire = false;
      const angle = p.combat.action?.angle ?? p.input.angle,
        x = p.body.x + p.body.width / 2,
        y = p.body.y + p.body.height;
      p.combat.advance(
        dt,
        { x: x + (Math.cos(angle) < 0 ? -1 : 1) * art.castOffset.x, y: y + art.castOffset.y },
        walls,
        canAct,
        { x, y: y + art.castOffset.y },
        this.environment,
        p.id,
      );
      p.signature.advance(ctx);
      for (const trace of p.combat.traces) this.environment.trace(p.id, p.mage, trace, this.now);
      for (const fx of p.combat.impacts)
        this.environment.react(p.id, p.mage, fx, 'impact:' + fx.id, this.now);
      for (const fx of p.signature.effects)
        this.environment.react(
          p.id,
          p.mage,
          fx,
          'ability:' + fx.id,
          this.now,
          isGroundImpact(fx) ? p.combat.profile.areaRadius : 110,
          isGroundImpact(fx),
          walls,
        );
      if (p.signature.teleport) {
        const dest = p.signature.teleport;
        p.body.x = dest.x - p.body.width / 2;
        p.body.y = dest.y - p.body.height;
        p.body.grounded = false;
        p.signature.teleport = null;
      }
      for (const t of p.combat.targets) {
        const other = this.players.get(t.id);
        if (!other) continue;
        const damage = (before.get(t.id) ?? t.health) - t.health;
        if (damage > 0) this.hurt(other, damage, p);
        other.slow = Math.max(other.slow, t.slow);
      }
    }
    if (this.now >= this.durationMs) {
      this.phase = 'finished';
      this.endedReason = 'TIME LIMIT';
      for (const p of this.players.values()) p.clearInput();
    }
  }
  snapshot(
    code: string,
    privateRoom: boolean,
    host: string,
    limit: number,
    viewer: string,
  ): RoomSnapshot {
    const players: PublicPlayer[] = [...this.players.values()].map((p) => {
      const b = p.body,
        hidden = concealmentFor(
          b,
          tacticsFor(this.map).bushes,
          MAGE_VISIBILITY.characters[p.mage],
        ).concealed;
      const a = CHARACTERS[p.mage].animations,
        dead = p.life.dead,
        hurt = p.life.timeMs - p.hurtAt < ((a.hurt.end - a.hurt.start + 1) / a.hurt.fps) * 1000;
      let clip: MageClip = dead
        ? 'death'
        : hurt
          ? 'hurt'
          : p.signature.casting || p.combat.action
            ? 'cast'
            : !b.grounded
              ? b.vy < 0
                ? 'jump'
                : 'fall'
              : b.vx
                ? 'run'
                : 'idle';
      if (this.phase === 'lobby') clip = 'idle';
      const spec = a[clip],
        elapsed = dead
          ? p.life.timeMs - (p.life.respawnAt - RULES.respawnMs)
          : hurt
            ? p.life.timeMs - p.hurtAt
            : p.signature.action
              ? p.combat.timeMs - p.signature.action.startAt
              : p.combat.action
                ? p.combat.timeMs - p.combat.action.startAt
                : Math.max(0, this.now);
      const frames = spec.end - spec.start + 1,
        frame =
          spec.start +
          (spec.loop
            ? Math.floor((elapsed * spec.fps) / 1000) % frames
            : Math.min(frames - 1, Math.floor((Math.max(0, elapsed) * spec.fps) / 1000)));
      return {
        slot: p.slot || [...this.players.keys()].indexOf(p.id) + 1,
        damageDealt: p.combat.damageDealt,
        basicHits: p.combat.basicHits,
        signatureHits: p.combat.signatureHits,
        id: p.id,
        name: p.name,
        mage: p.mage,
        ready: p.ready,
        connected: p.connected,
        host: p.id === host,
        x: hidden && viewer !== p.id ? null : b.x,
        y: hidden && viewer !== p.id ? null : b.y,
        vx: hidden && viewer !== p.id ? 0 : b.vx,
        vy: hidden && viewer !== p.id ? 0 : b.vy,
        width: b.width,
        height: b.height,
        grounded: b.grounded,
        jumps: b.jumps.remaining,
        jumpState: viewer === p.id ? ({ ...b.jumps } as unknown as Record<string, number>) : {},
        health: p.life.health,
        deaths: p.life.deaths,
        kills: p.kills,
        concealed: hidden,
        protectedMs: p.life.protectionRemainingMs,
        respawnMs: p.life.respawnRemainingMs,
        cooldownMs: p.signature.remaining,
        attackMs: p.combat.attackRemainingMs,
        seq: p.ack,
        jumpCounter: viewer === p.id ? p.lastJump : undefined,
        angle: hidden && viewer !== p.id ? 0 : p.input.angle,
        clip,
        frame,
        hurtAt: p.hurtAt,
        shots: p.combat.shots,
        casts: p.signature.casts,
      };
    });
    const sorted = [...players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths),
      top = sorted[0];
    const prisonSlows: Record<string, number> = {};
    for (const p of players) {
      const slow = this.players.get(p.id)!.slow;
      if (p.x !== null && slow > 0) prisonSlows[p.id] = slow;
    }
    return {
      prisonSlows,
      pickups: this.pickups.map((p) => ({
        ...p.box,
        available: p.available,
        remainingMs: p.respawnRemainingMs,
      })),
      countdownMs: Math.max(0, -this.now),
      durationMs: this.durationMs,
      environment: this.environment.snapshot(),
      type: 'state',
      version: NET.version,
      code,
      private: privateRoom,
      phase: this.phase,
      map: this.map,
      now: this.now,
      remainingMs: Math.max(0, this.durationMs - Math.max(0, this.now)),
      limit,
      players,
      combat:
        this.phase === 'lobby'
          ? []
          : [...this.players.values()].map((p) => ({
              owner: p.id,
              mage: p.mage,
              projectiles: p.combat.projectiles.map((b) => ({ ...b, hitIds: [...b.hitIds] })),
              impacts: p.combat.impacts,
              effects: p.signature.effects,
              links: p.signature.links,
              fields: p.signature.fields.map(({ id, point, startsAt, endsAt, hit }) => ({
                id,
                point,
                startsAt,
                endsAt,
                ...(hit ? { hit } : {}),
              })),
              meteors: p.signature.meteors,
            })),
      pickup: { available: this.pickup.available, remainingMs: this.pickup.respawnRemainingMs },
      winnerIds:
        this.phase === 'finished' && top
          ? sorted.filter((p) => p.kills === top.kills && p.deaths === top.deaths).map((p) => p.id)
          : [],
      reason: this.endedReason,
    };
  }
  // Common combat/environment is constructed once; only owner-private state differs.
  snapshots(
    code: string,
    privateRoom: boolean,
    host: string,
    limit: number,
    viewers: readonly string[],
  ): RoomSnapshot[] {
    const base = this.snapshot(code, privateRoom, host, limit, '');
    return viewers.map((viewer) => {
      const own = this.players.get(viewer);
      return {
        ...base,
        prisonSlows: own?.slow ? { ...base.prisonSlows, [viewer]: own.slow } : base.prisonSlows,
        players: base.players.map((p) =>
          own && p.id === viewer
            ? {
                ...p,
                x: own.body.x,
                y: own.body.y,
                vx: own.body.vx,
                vy: own.body.vy,
                angle: own.input.angle,
                jumpState: { ...own.body.jumps } as unknown as Record<string, number>,
                jumpCounter: own.lastJump,
              }
            : p,
        ),
      };
    });
  }
  // Versioned checkpoint, including cooldowns, pierce hit sets, active fields,
  // life clocks and reconnect hashes. No client can submit this format.
  save() {
    return JSON.stringify(
      {
        environment: this.environment.save(),
        map: this.map,
        phase: this.phase,
        now: this.now,
        durationMs: this.durationMs,
        endedReason: this.endedReason,
        pickup: this.pickup,
        pickups: this.pickups,
        players: [...this.players.values()].map((p) => ({
          ...p,
          combat: { ...p.combat },
          signature: { ...p.signature, combat: undefined },
        })),
      },
      (_k, v) =>
        v instanceof Set
          ? { __set: [...v] }
          : typeof v === 'number' && !Number.isFinite(v)
            ? { __number: String(v) }
            : v,
    );
  }
  static restore(text: string) {
    const v = JSON.parse(text, (_k, v) =>
      v && typeof v === 'object' && '__set' in v
        ? new Set(v.__set)
        : v && typeof v === 'object' && '__number' in v
          ? Number(v.__number)
          : v,
    );
    const game = new MatchSimulation();
    Object.assign(game, {
      map: v.map,
      phase: v.phase,
      now: v.now,
      durationMs: v.durationMs,
      endedReason: v.endedReason,
    });
    game.pickups = pickupBoxesFor(game.map).map((box, i) =>
      Object.assign(new HealthPickup(box), v.pickups?.[i] ?? (i === 0 ? v.pickup : {}), { box }),
    );
    game.environment = new LivingState(game.map);
    if (v.environment) game.environment.restore(v.environment);
    for (const data of v.players) {
      const p = new Fighter(data.id, data.name, data.mage);
      const { combat, signature, body, life, ...rest } = data;
      Object.assign(p, rest);
      Object.assign(p.life, life);
      Object.assign(p.body, body, { jumps: Object.assign(new JumpController(), body.jumps) });
      Object.assign(p.combat, combat);
      const cooldown = p.signature.cooldown;
      Object.assign(cooldown, signature.cooldown);
      Object.assign(p.signature, signature, { combat: p.combat, cooldown });
      game.players.set(p.id, p);
    }
    const usedSlots = new Set(
      [...game.players.values()].map((p) => p.slot).filter((n) => n >= 1 && n <= 6),
    );
    for (const p of game.players.values())
      if (!p.slot) {
        p.slot = [1, 2, 3, 4, 5, 6].find((n) => !usedSlots.has(n)) ?? 6;
        usedSlots.add(p.slot);
      }
    return game;
  }
}
