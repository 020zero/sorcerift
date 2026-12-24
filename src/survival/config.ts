import { PROFILES, type CombatProfile } from '../game/combatProfiles.ts';
import { mageCastTiming, type MageId } from '../game/characters.ts';
import type { MapId } from '../game/maps.ts';
export const DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export type EnemyKind = 'scout' | 'hunter' | 'guardian' | 'boss';
export const SURVIVAL = {
  activeCap: 5,
  decisionMs: 100,
  repathMs: 600,
  spawnWarningMs: 1100,
  spawnGapMs: 700,
  bossEvery: 5,
  deathMs: 1000,
} as const;
// Local PvE starting values only. Player/PvP profiles are never changed.
export const DIFFICULTY = {
  easy: {
    recoveryMs: 4200,
    reactionMs: 420,
    interval: 1.35,
    error: 0.12,
    count: 0,
    damage: 0.75,
    description: 'Slower reactions and longer breathing room.',
  },
  normal: {
    recoveryMs: 2800,
    reactionMs: 300,
    interval: 1,
    error: 0.075,
    count: 0,
    damage: 1,
    description: 'Read attacks, move and counter.',
  },
  hard: {
    recoveryMs: 2400,
    reactionMs: 210,
    interval: 0.85,
    error: 0.045,
    count: 1,
    damage: 1,
    description: 'Quicker decisions and tougher combinations.',
  },
} as const;
export const ENEMIES = {
  scout: {
    name: 'Arcane Scout',
    mage: 'wanderer' as MageId,
    hp: 65,
    speed: 0.78,
    damage: 12,
    interval: 1500,
    distance: 340,
    score: 100,
    color: 0xa99ce9,
  },
  hunter: {
    name: 'Rift Hunter',
    mage: 'lightning' as MageId,
    hp: 80,
    speed: 1,
    damage: 10,
    interval: 1100,
    distance: 230,
    score: 175,
    color: 0x9bdce9,
  },
  guardian: {
    name: 'Arcane Guardian',
    mage: 'wizard' as MageId,
    hp: 140,
    speed: 0.67,
    damage: 17,
    interval: 1900,
    distance: 390,
    score: 250,
    color: 0xf0cd8c,
  },
} as const;
export const BOSSES = {
  skywood: {
    name: 'Rift Sentinel',
    mage: 'wanderer' as MageId,
    hp: 390,
    color: 0xc399ff,
    damage: 19,
    interval: 1300,
    patterns: ['volley', 'shockwave', 'phase', 'blast'],
  },
  marsh: {
    name: 'Thorn Warden',
    mage: 'wizard' as MageId,
    hp: 420,
    color: 0xa5e49a,
    damage: 20,
    interval: 1450,
    patterns: ['roots', 'burst', 'zone', 'volley'],
  },
  citadel: {
    name: 'Cursed Archmage',
    mage: 'fire' as MageId,
    hp: 400,
    color: 0xf3a0c7,
    damage: 18,
    interval: 1200,
    patterns: ['volley', 'blast', 'zone', 'phase'],
  },
} as const;
export function enemyProfile(
  kind: EnemyKind,
  difficulty: Difficulty,
  map: MapId,
): Readonly<CombatProfile> {
  const a = kind === 'boss' ? BOSSES[map] : ENEMIES[kind],
    d = DIFFICULTY[difficulty],
    art = mageCastTiming(a.mage);
  return Object.freeze({
    ...PROFILES[a.mage],
    startupMs: (art.releaseFrame / art.castFps) * 1000,
    damage: Math.round(a.damage * d.damage),
    intervalMs: a.interval * d.interval,
    speed: kind === 'hunter' ? 760 : kind === 'boss' ? 560 : 470,
    range: kind === 'boss' ? 1000 : 850,
    radius: PROFILES[a.mage].radius * (kind === 'boss' ? 1.4 : 1),
    splash: 0,
    splashDamage: 0,
    pierce: 1,
  });
}
export function waveComposition(wave: number, difficulty: Difficulty): EnemyKind[] {
  if (wave % SURVIVAL.bossEvery === 0)
    return [
      'boss',
      ...Array.from(
        { length: wave > 5 ? Math.min(2, Math.floor(wave / 10)) : 0 },
        () => 'scout' as const,
      ),
    ];
  const count = Math.min(9, 1 + wave + DIFFICULTY[difficulty].count);
  return Array.from({ length: count }, (_, i) =>
    wave >= 4 && i % 3 === 2 ? 'guardian' : wave >= 3 && i % 2 === 1 ? 'hunter' : 'scout',
  );
}
