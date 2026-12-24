import { RULES, ARENA_CENTER_X, ARENA_FLOOR_Y } from './config.ts';
import { segmentHit, type Box } from './geometry.ts';

export type DamageResult = 'ignored' | 'hurt' | 'dead';
export const TRIAL = {
  x: ARENA_CENTER_X - 136,
  y: ARENA_FLOOR_Y - 24,
  width: 112,
  height: 24,
  damage: 25,
  intervalMs: 750,
} as const;

// Practice owns this clock. Online health will require server-owned state in Stage 5.
export class PlayerLife {
  health: number = RULES.maxHealth;
  timeMs = 0;
  deaths = 0;
  respawnAt = 0;
  protectedUntil: number = RULES.protectionMs;
  lastDamageAt = -Infinity;
  get dead() {
    return this.health === 0;
  }
  get protected() {
    return !this.dead && this.timeMs < this.protectedUntil;
  }
  get respawnRemainingMs() {
    return this.dead ? Math.max(0, this.respawnAt - this.timeMs) : 0;
  }
  get protectionRemainingMs() {
    return this.protected ? this.protectedUntil - this.timeMs : 0;
  }
  get regenDelayRemainingMs() {
    return !this.dead && this.health < RULES.maxHealth && Number.isFinite(this.lastDamageAt)
      ? Math.max(0, this.lastDamageAt + RULES.regenDelayMs - this.timeMs)
      : 0;
  }
  get regenerating() {
    return (
      !this.dead &&
      this.health < RULES.maxHealth &&
      Number.isFinite(this.lastDamageAt) &&
      this.regenDelayRemainingMs === 0
    );
  }

  damage(amount: number): DamageResult {
    if (this.dead || this.protected || !Number.isFinite(amount) || amount <= 0) return 'ignored';
    this.health = Math.max(0, this.health - amount);
    this.lastDamageAt = this.timeMs;
    if (!this.dead) return 'hurt';
    this.deaths++;
    this.respawnAt = this.timeMs + RULES.respawnMs;
    this.protectedUntil = 0;
    return 'dead';
  }
  restoreFullHealth(): boolean {
    if (this.dead || this.health >= RULES.maxHealth) return false;
    this.health = RULES.maxHealth;
    this.lastDamageAt = -Infinity;
    return true;
  }
  advance(dtMs: number): boolean {
    const previousTime = this.timeMs;
    this.timeMs += dtMs;
    if (!this.dead) {
      // Only integrate the part of this step after the delay, including steps that cross it.
      if (this.health < RULES.maxHealth && Number.isFinite(this.lastDamageAt)) {
        const healingMs = Math.max(
          0,
          this.timeMs - Math.max(previousTime, this.lastDamageAt + RULES.regenDelayMs),
        );
        this.health = Math.min(
          RULES.maxHealth,
          this.health + (RULES.regenPerSecond * healingMs) / 1000,
        );
      }
      return false;
    }
    if (this.timeMs < this.respawnAt) return false;
    const spawnedAt = this.respawnAt;
    this.health = RULES.maxHealth;
    this.respawnAt = 0;
    this.protectedUntil = spawnedAt + RULES.protectionMs;
    return true;
  }
  reset() {
    this.health = RULES.maxHealth;
    this.timeMs = 0;
    this.deaths = 0;
    this.respawnAt = 0;
    this.protectedUntil = RULES.protectionMs;
    this.lastDamageAt = -Infinity;
  }
}

export function touchesTrial(body: Box, previous: Box = body, box: Box = TRIAL): boolean {
  // Expand the hazard by body dimensions and sweep the body's top-left point.
  // This includes fast movement crossing the pad even when it finishes beyond the pad.
  return (
    segmentHit(previous, body, {
      x: box.x - body.width,
      y: box.y - body.height,
      width: box.width + body.width,
      height: box.height + body.height,
    }) !== null
  );
}

export class DamageTrial {
  box: Box;
  constructor(box: Box = TRIAL) {
    this.box = box;
  }
  enabled = false;
  nextHitAt = 0;
  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) this.nextHitAt = 0;
  }
  tick(life: PlayerLife, body: Box, previous: Box = body): DamageResult {
    if (
      !this.enabled ||
      life.dead ||
      life.timeMs < this.nextHitAt ||
      !touchesTrial(body, previous, this.box)
    )
      return 'ignored';
    const result = life.damage(TRIAL.damage);
    // Protection does not spend a pulse. Damage can begin as soon as protection expires.
    if (result !== 'ignored') this.nextHitAt = life.timeMs + TRIAL.intervalMs;
    return result;
  }
  reset() {
    this.enabled = false;
    this.nextHitAt = 0;
  }
}
