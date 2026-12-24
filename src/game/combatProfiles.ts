import type { MageId } from './characters.ts';
import { WORLD } from './config.ts';
// Phase 13: player basic startup is immediate; speeds are conservative provisional trials.
// Enemy profiles explicitly retain native wind-up and their prior travel speeds.
// Phase Shift uses viewport targeting, with world-only authority validation.
// Its shared numeric profile range is only an arena-wide envelope, not a radial cap.
// Only signature cooldowns and 100 HP are approved balance. Every other number
// is a provisional Practice implementation profile, based on the reviewed trials.
export interface CombatProfile {
  name: string;
  ability: string;
  cooldownMs: number;
  startupMs: number;
  damage: number;
  intervalMs: number;
  speed: number;
  range: number;
  radius: number;
  pierce: number;
  splash: number;
  splashDamage: number;
  abilityRange: number;
  abilityDamage: number;
  areaRadius: number;
  warningMs: number;
  durationMs: number;
  chainDamage: readonly number[];
  chainRange: number;
  fieldWidth: number;
  fieldHeight: number;
  slow: number;
  tickMs: number;
  maxTicks: number;
  meteorFallMs: number;
  chainStepMs: number;
  chainMaxTargets: number;
}
const common = {
  startupMs: 0,
  areaRadius: 100,
  warningMs: 800,
  durationMs: 2500,
  chainDamage: [32, 22, 14],
  chainRange: 180,
  fieldWidth: 256,
  fieldHeight: 130,
  slow: 0.25,
  tickMs: 500,
  maxTicks: 5,
  meteorFallMs: 350,
  chainStepMs: 120,
  chainMaxTargets: 3,
};
export const COMBAT_STATUS = 'PROVISIONAL PRACTICE · FINAL BALANCE PENDING';
export const PROFILES: Readonly<Record<MageId, Readonly<CombatProfile>>> = Object.freeze({
  wanderer: Object.freeze({
    ...common,
    name: 'Arcane Bolt',
    ability: 'Phase Shift',
    cooldownMs: 14000,
    damage: 26,
    intervalMs: 650,
    speed: 1000,
    range: 900,
    radius: 3,
    pierce: 1,
    splash: 0,
    splashDamage: 0,
    abilityRange: Math.hypot(WORLD.width, WORLD.height),
    abilityDamage: 0,
  }),
  fire: Object.freeze({
    ...common,
    name: 'Fireball',
    ability: 'Meteor Fall',
    cooldownMs: 20000,
    damage: 26,
    intervalMs: 900,
    speed: 620,
    range: 700,
    radius: 5,
    pierce: 1,
    splash: 60,
    splashDamage: 14,
    abilityRange: 600,
    abilityDamage: 45,
  }),
  lightning: Object.freeze({
    ...common,
    name: 'Lightning Bolt',
    ability: 'Storm Chain',
    cooldownMs: 18000,
    damage: 18,
    intervalMs: 500,
    speed: 1300,
    range: 800,
    radius: 3,
    pierce: 1,
    splash: 0,
    splashDamage: 0,
    abilityRange: 600,
    abilityDamage: 32,
  }),
  wizard: Object.freeze({
    ...common,
    name: 'Piercing Comet',
    ability: 'Mystic Prison',
    cooldownMs: 20000,
    damage: 22,
    intervalMs: 800,
    speed: 680,
    range: 760,
    radius: 8,
    pierce: 2,
    splash: 0,
    splashDamage: 0,
    abilityRange: 520,
    abilityDamage: 4,
    warningMs: 1000,
  }),
});
export class Cooldown {
  readyAt = 0;
  remaining(now: number) {
    return Math.max(0, this.readyAt - now);
  }
  start(now: number, duration: number) {
    if (this.remaining(now) > 0) return false;
    this.readyAt = now + duration;
    return true;
  }
  reset() {
    this.readyAt = 0;
  }
}
