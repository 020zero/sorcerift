import { prisonContains, prisonRegion, type PrisonFieldView } from './mysticPrison.ts';
import { Cooldown } from './combatProfiles.ts';
import type { CharacterCombat } from './uniqueCombat.ts';
import {
  blinkPreview,
  exactBlink,
  freeRangePreview,
  chainTargets,
  clearRay,
  type AimPreview,
} from './targeting.ts';
import type { Point, Box } from './geometry.ts';
import { TARGETING } from './targetingConfig.ts';
export interface AbilityContext {
  body: Box;
  walls: readonly Box[];
  canAct: boolean;
  viewport?: Box;
}
export interface AbilityFx extends Point {
  id: number;
  kind: 'spark' | 'Fire-bomb' | 'Lightning' | 'Dark-Bolt';
  bornAt: number;
  duration: number;
  scale: number;
  ground: boolean;
}
export class Signatures {
  readonly combat: CharacterCombat;
  cooldown = new Cooldown();
  effects: AbilityFx[] = [];
  casts = 0;
  lastResult = '';
  teleport: Point | null = null;
  fields: (PrisonFieldView & { nextTick: number; ticks: number; inside: Set<string> })[] = [];
  meteors: { id: number; point: Point; fallStart: Point; warningEnd: number; impactAt: number }[] =
    [];
  lastPlacement: Point | null = null;
  lastImpact: Point | null = null;
  links: { from: Point; to: Point; bornAt: number }[] = [];
  chain: { last: Point; visited: string[]; index: number; nextAt: number } | null = null;
  action: {
    startAt: number;
    point: Point;
    released: boolean;
    initialId?: string;
    preview: AimPreview;
    originBody: Box;
  } | null = null;
  private serial = 0;
  constructor(combat: CharacterCombat) {
    this.combat = combat;
  }
  get profile() {
    return this.combat.profile;
  }
  get now() {
    return this.combat.timeMs;
  }
  get remaining() {
    return this.cooldown.remaining(this.now);
  }
  get casting() {
    return this.action !== null;
  }
  get frame() {
    return this.action
      ? Math.min(
          this.combat.art.castFrames - 1,
          Math.floor(((this.now - this.action.startAt) * this.combat.art.castFps) / 1000),
        )
      : 0;
  }
  get enabled() {
    return true;
  }
  preview(point: Point, ctx: AbilityContext, previous?: AimPreview): AimPreview {
    if (this.combat.mage === 'lightning') {
      const from = { x: ctx.body.x + ctx.body.width / 2, y: ctx.body.y + ctx.body.height - 34 },
        angle = Math.atan2(point.y - from.y, point.x - from.x);
      const targets = chainTargets(
        from,
        angle,
        this.combat.targets,
        ctx.walls,
        this.profile.abilityRange,
        this.profile.chainRange,
        Math.min(this.profile.chainMaxTargets, this.profile.chainDamage.length),
        previous?.ids[0],
      );
      return {
        valid: targets.length > 0,
        point: targets[0]
          ? { x: targets[0].x + targets[0].width / 2, y: targets[0].y + targets[0].height / 2 }
          : point,
        rawPoint: point,
        reason: targets.length ? 'RELEASE TO CHAIN' : 'AIM AT A CLEAR TARGET',
        ids: targets.map((t) => t.id),
      };
    }
    const feet = { x: ctx.body.x + ctx.body.width / 2, y: ctx.body.y + ctx.body.height };
    if (this.combat.mage === 'wizard' || this.combat.mage === 'fire') {
      const p = freeRangePreview(feet, point, this.profile.abilityRange);
      return this.combat.mage === 'fire'
        ? { ...p, fallStart: { x: p.point.x, y: p.point.y - TARGETING.meteorDescentHeight } }
        : p;
    }
    return blinkPreview(ctx.body, point, ctx.walls, ctx.viewport);
  }
  // Validate a committed placement exactly, never run assistance a second time.
  // The same frozen position is used for the cast, warning, effect and damage.
  private placementValid(p: AimPreview, ctx: AbilityContext) {
    if (!p.valid || !Number.isFinite(p.point.x) || !Number.isFinite(p.point.y)) return false;
    if (this.combat.mage === 'wanderer') return exactBlink(ctx.body, p.point, ctx.walls).valid;
    const from = {
      x: ctx.body.x + ctx.body.width / 2,
      y: ctx.body.y + ctx.body.height - (this.combat.mage === 'lightning' ? 34 : 0),
    };
    if (this.combat.mage === 'lightning') {
      const first = this.combat.targets.find((t) => t.id === p.ids[0] && t.health > 0);
      return (
        !!first &&
        Math.hypot(first.x + first.width / 2 - from.x, first.y + first.height / 2 - from.y) <=
          this.profile.abilityRange &&
        clearRay(from, { x: first.x + first.width / 2, y: first.y + first.height / 2 }, ctx.walls)
      );
    }
    return Math.hypot(p.point.x - from.x, p.point.y - from.y) <= this.profile.abilityRange + 0.01;
  }
  request(point: Point, ctx: AbilityContext, resolved?: AimPreview) {
    if (
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y) ||
      !ctx.canAct ||
      !this.enabled ||
      this.casting ||
      this.combat.action ||
      this.remaining
    )
      return false;
    const p = resolved ?? this.preview(point, ctx);
    if (!this.placementValid(p, ctx)) {
      this.lastResult = p.valid ? 'PLACEMENT NO LONGER CLEAR' : p.reason;
      return false;
    }
    this.cooldown.start(this.now, this.profile.cooldownMs);
    const preview = {
      ...p,
      point: { ...p.point },
      ids: [...p.ids],
      fallStart: p.fallStart ? { ...p.fallStart } : undefined,
    };
    this.action = {
      startAt: this.now,
      point: preview.point,
      released: false,
      initialId: p.ids[0],
      preview,
      originBody: { ...ctx.body },
    };
    this.lastPlacement = { ...p.point };
    this.casts++;
    this.lastResult = 'CASTING';
    return true;
  }
  fx(kind: AbilityFx['kind'], point: Point, scale = 2, duration = 600, ground = false) {
    this.effects.push({
      ...point,
      id: this.serial++,
      kind,
      bornAt: this.now,
      duration,
      scale,
      ground,
    });
  }
  cancel() {
    this.action = null;
    this.teleport = null;
    this.effects = [];
    this.meteors = [];
    this.chain = null;
    this.links = [];
    this.fields = [];
  }
  advance(ctx: AbilityContext) {
    this.effects = this.effects.filter((f) => this.now - f.bornAt < f.duration);
    if (!ctx.canAct) {
      this.cancel();
      return;
    }
    this.meteors = this.meteors.filter((m) => {
      if (this.now < m.impactAt) return true;
      this.lastImpact = { ...m.point };
      this.combat.area(
        { x: m.point.x, y: m.point.y - 1 },
        this.profile.areaRadius,
        this.profile.abilityDamage,
        ctx.walls,
        'meteor',
      );
      this.fx('Fire-bomb', { x: m.point.x, y: m.point.y }, 4, 600, true);
      this.lastResult = 'METEOR IMPACT';
      return false;
    });
    this.fields = this.fields.filter((f) => {
      const end = f.endsAt,
        active = this.now >= f.startsAt && this.now < end,
        p = this.profile;
      const region = prisonRegion(f.point, p, ctx.walls);
      const inside = this.combat.targets.filter(
        (t) => t.health > 0 && prisonContains(region, t, ctx.walls),
      );
      if (active) {
        for (const t of inside) t.slow = Math.max(t.slow, p.slow);
        for (const id of f.inside)
          if (!inside.some((t) => t.id === id)) {
            const t = this.combat.targets.find((t) => t.id === id);
            if (t && t.health > 0) {
              t.escaped++;
              this.fx('spark', { x: t.x + t.width / 2, y: t.y + t.height / 2 }, 1.6, 450);
              this.lastResult = 'FIELD ESCAPED';
            }
          }
        f.inside = new Set(inside.map((t) => t.id));
      }
      while (f.nextTick <= Math.min(this.now, end) && f.ticks < p.maxTicks) {
        let damage = 0,
          targets = 0;
        for (const target of inside) {
          if (!target.health) continue;
          const before = target.health;
          this.combat.damage(target, p.abilityDamage, 'mystic-prison');
          damage += before - target.health;
          targets++;
        }
        if (damage > 0) f.hit = { at: this.now, damage, targets };
        f.nextTick += p.tickMs;
        f.ticks++;
      }
      return this.now < end + (1000 / 12) * 10;
    });
    this.links = this.links.filter((l) => this.now - l.bornAt < 800);
    if (this.chain && this.now >= this.chain.nextAt) {
      const c = this.chain,
        next = this.combat.targets
          .filter(
            (t) =>
              t.health > 0 &&
              !c.visited.includes(t.id) &&
              Math.hypot(t.x + t.width / 2 - c.last.x, t.y + t.height / 2 - c.last.y) <=
                this.profile.chainRange &&
              clearRay(c.last, { x: t.x + t.width / 2, y: t.y + t.height / 2 }, ctx.walls),
          )
          .sort(
            (a, b) =>
              Math.hypot(a.x + a.width / 2 - c.last.x, a.y + a.height / 2 - c.last.y) -
                Math.hypot(b.x + b.width / 2 - c.last.x, b.y + b.height / 2 - c.last.y) ||
              a.id.localeCompare(b.id),
          )[0];
      if (
        !next ||
        c.index >= Math.min(this.profile.chainMaxTargets, this.profile.chainDamage.length)
      )
        this.chain = null;
      else {
        const point = { x: next.x + next.width / 2, y: next.y + next.height / 2 };
        this.combat.damage(next, this.profile.chainDamage[c.index], 'storm-chain');
        this.links.push({ from: c.last, to: point, bornAt: this.now });
        this.fx('spark', point, 2);
        c.last = point;
        c.visited.push(next.id);
        c.index++;
        c.nextAt = this.now + this.profile.chainStepMs;
        if (c.index >= Math.min(this.profile.chainMaxTargets, this.profile.chainDamage.length))
          this.chain = null;
      }
    }
    const a = this.action;
    if (!a) return;
    if (
      !a.released &&
      this.now >= a.startAt + (this.combat.art.releaseFrame / this.combat.art.castFps) * 1000
    ) {
      a.released = true;
      const feet = { x: ctx.body.x + ctx.body.width / 2, y: ctx.body.y + ctx.body.height },
        valid =
          this.combat.mage === 'fire' || this.combat.mage === 'wizard'
            ? this.placementValid(a.preview, { ...ctx, body: a.originBody })
            : this.placementValid(a.preview, ctx);
      if (valid) {
        if (this.combat.mage === 'wizard') {
          const startsAt = this.now + this.profile.warningMs;
          this.fields.push({
            id: this.serial++,
            point: a.point,
            startsAt,
            endsAt: startsAt + this.profile.durationMs,
            nextTick: startsAt + this.profile.tickMs,
            ticks: 0,
            inside: new Set(),
          });
          this.fx('Dark-Bolt', { x: a.point.x, y: a.point.y - 35 }, 1.8, 650);
          this.lastResult = 'FIELD PLACED';
        } else if (this.combat.mage === 'lightning') {
          const first = this.combat.targets.find((t) => t.id === a.initialId && t.health > 0);
          if (first) {
            const point = { x: first.x + first.width / 2, y: first.y + first.height / 2 };
            this.combat.damage(first, this.profile.chainDamage[0], 'storm-chain');
            this.fx('Lightning', { x: point.x, y: point.y - 30 }, 1.5, 650);
            this.links.push({ from: { x: feet.x, y: feet.y - 34 }, to: point, bornAt: this.now });
            this.chain = {
              last: point,
              visited: [first.id],
              index: 1,
              nextAt: this.now + this.profile.chainStepMs,
            };
            this.lastResult = 'CHAIN STRIKE';
          }
        } else if (this.combat.mage === 'fire') {
          const warningEnd = this.now + this.profile.warningMs;
          this.meteors.push({
            id: this.serial++,
            point: a.point,
            fallStart: a.preview.fallStart!,
            warningEnd,
            impactAt: warningEnd + this.profile.meteorFallMs,
          });
          this.lastResult = 'METEOR WARNING';
        } else {
          this.teleport = a.point;
          this.fx('spark', { x: feet.x, y: feet.y - 30 }, 2.5);
          this.fx('spark', { x: a.point.x, y: a.point.y - 30 }, 2.5);
          this.lastResult = 'PHASED';
        }
      } else this.lastResult = 'PLACEMENT NO LONGER CLEAR';
    }
    if (this.now >= a.startAt + (this.combat.art.castFrames / this.combat.art.castFps) * 1000)
      this.action = null;
  }
}
