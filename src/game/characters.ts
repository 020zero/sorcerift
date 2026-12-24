import manifest from '../../public/art/mages/manifest.json' with { type: 'json' };
import { MOVEMENT } from './config.ts';

export const MAGE_IDS = ['wanderer', 'fire', 'lightning', 'wizard'] as const;
export type MageId = (typeof MAGE_IDS)[number];
export type CharacterId = MageId;
export type MageClip =
  | 'idle'
  | 'run'
  | 'jump'
  | 'fall'
  | 'cast'
  | 'hurt'
  | 'death'
  | 'projectile'
  | 'impact';
export interface MageAnimation {
  file: string;
  path: string;
  width: number;
  height: number;
  start: number;
  end: number;
  fps: number;
  loop: boolean;
  sheetFrames: number;
  origins?: Record<string, { x: number; y: number }>;
}
export interface MageDefinition {
  id: MageId;
  name: string;
  spellName: string;
  creator: string;
  health: number;
  art: { width: number; height: number; origin: { x: number; y: number }; scale: number };
  body: { width: number; height: number };
  castOffset: { x: number; y: number };
  releaseFrame: number;
  animations: Record<MageClip, MageAnimation>;
  movement: typeof MOVEMENT;
}
export function getMageId(value: unknown): MageId {
  return typeof value === 'string' && (MAGE_IDS as readonly string[]).includes(value)
    ? (value as MageId)
    : 'wanderer';
}
function definition(id: MageId): MageDefinition {
  const profile = manifest.characters.find((value) => value.id === id);
  if (!profile) throw new Error(`Missing Mage definition: ${id}`);
  return Object.freeze({
    ...profile,
    id,
    movement: MOVEMENT,
    animations: Object.fromEntries(Object.entries(profile.animations)) as Record<
      MageClip,
      MageAnimation
    >,
  });
}
export const CHARACTERS = Object.freeze({
  wanderer: definition('wanderer'),
  fire: definition('fire'),
  lightning: definition('lightning'),
  wizard: definition('wizard'),
});
export const PLAYABLE_CHARACTERS = Object.freeze(MAGE_IDS.map((id) => CHARACTERS[id]));
export const mageTexture = (state: MageClip, id: MageId = 'wanderer') =>
  `mage:${id}:${CHARACTERS[id].animations[state].file}`;
export const mageAnimation = (state: MageClip, id: MageId = 'wanderer') => `mage:${id}:${state}`;
export function mageCastTiming(id: MageId) {
  const p = CHARACTERS[id];
  return {
    castFps: p.animations.cast.fps,
    castFrames: p.animations.cast.end - p.animations.cast.start + 1,
    releaseFrame: p.releaseFrame,
    impactFps: p.animations.impact.fps,
    impactFrames: p.animations.impact.end - p.animations.impact.start + 1,
  };
}
