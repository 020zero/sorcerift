import type { SignatureInput, SignatureSnapshot } from './signatureInput';
import type { MageId } from './characters';
import type { MapId } from './maps';
import layout from './arena-layout.json' with { type: 'json' };
export const RULES = Object.freeze({
  onlineSeconds: 180,
  practiceSeconds: 300,
  scoreLimit: 10,
  maxHealth: 100,
  respawnMs: 3000,
  protectionMs: 1500,
  regenDelayMs: 4000,
  regenPerSecond: 8,
  pickupRespawnMs: 25000,
});

export const MOVEMENT = Object.freeze({
  speed: 290,
  jumpSpeed: 650,
  groundAcceleration: 5800,
  airAcceleration: 4350,
  braking: 8700,
});

export interface Platform {
  id?: string;
  name?: string;
  route?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  material?: string;
  kind: 'island' | 'bridge' | 'ledge';
}
export const WORLD = {
  width: layout.world.width,
  height: layout.world.height,
  gravity: 1450,
} as const;
export const arenaFor = (map: MapId = 'skywood') => layout.maps[map];
export const platformsFor = (map: MapId = 'skywood'): readonly Platform[] =>
  arenaFor(map).platforms as Platform[];
export const spawnsFor = (map: MapId = 'skywood') => arenaFor(map).spawns;
export const pickupBoxesFor = (map: MapId = 'skywood') => arenaFor(map).pickups;
export const ARENA_FLOOR_Y = arenaFor().floorY;
export const ARENA_CENTER_X = WORLD.width / 2;
// Default-map aliases retained for pure fixtures. Runtime systems select their map explicitly.
export const PLATFORMS = platformsFor();
export const SPAWNS = spawnsFor();

export function formatTime(seconds: number): string {
  const value = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(value / 60)
    .toString()
    .padStart(2, '0')}:${(value % 60).toString().padStart(2, '0')}`;
}
export function canReachPlatform(fromY: number, toY: number) {
  return fromY - toY <= MOVEMENT.jumpSpeed ** 2 / (2 * WORLD.gravity);
}

export interface TouchInput {
  move: number;
  aimX: number;
  aimY: number;
  aiming: boolean;
  jump: boolean;
  attacking: boolean;
  fireOnce?: boolean;
}
export const EMPTY_TOUCH: TouchInput = {
  move: 0,
  aimX: 1,
  aimY: 0,
  aiming: false,
  jump: false,
  attacking: false,
};
export interface GameSnapshot extends SignatureSnapshot {
  portalLab: boolean;
  portalPhase: string;
  portalUses: number;
  damageDealt: number;
  basicHits: number;
  signatureHits: number;
  footMarkerVisible: boolean;
  characterWillRender: boolean;
  characterActive: boolean;
  characterVisible: boolean;
  characterDepth: number;
  foliageFrontVisible: boolean;
  foliageFrontAlpha: number;
  foliageFrontDepth: number;
  projectileX: number;
  projectileY: number;
  concealed: boolean;
  concealmentAlpha: number;
  concealmentZone: string;
  coverBodies: number;
  coverCount: number;
  bushCount: number;
  coverHits: number;
  lastCoverId: string;
  lastCoverX: number;
  lastCoverY: number;
  standingOnCover: string;
  mapId: MapId;
  platformId: string;
  bodyVx: number;
  bodyVy: number;
  solidBodies: number;
  fps: number;
  platformCount: number;
  worldWidth: number;
  worldHeight: number;
  environmentObjects: number;
  parallaxX: number;
  characterId: MageId;
  animationKey: string;
  animationFrame: number;
  spellTexture: string;
  impactTexture: string;
  castPhase: string;
  castRemainingMs: number;
  attackRemainingMs: number;
  seconds: number;
  grounded: boolean;
  jumpsRemaining: number;
  x: number;
  y: number;
  paused: boolean;
  graphicsLost?: boolean;
  finished: boolean;
  shots: number;
  hits: number;
  projectiles: number;
  impacts: number;
  targetHealth: number;
  targetResetMs: number;
  aimAngle: number;
  viewX: number;
  viewY: number;
  zoom: number;
  health: number;
  dead: boolean;
  deaths: number;
  respawnRemainingMs: number;
  protectionRemainingMs: number;
  hazardEnabled: boolean;
  regenerating: boolean;
  regenDelayRemainingMs: number;
  pickupAvailable: boolean;
  pickupRespawnRemainingMs: number;
  pickups: number;
  bodyX: number;
  bodyY: number;
  bodyWidth: number;
  bodyHeight: number;
}
export interface GameBridge {
  ability: (input: SignatureInput) => void;
  drill: (enabled: boolean) => void;
  movingTargets: (enabled: boolean) => void;
  portalLab: (enabled: boolean) => void;
  start: (id?: MageId, map?: MapId) => void;
  menu: () => void;
  pause: (paused: boolean) => void;
  restart: (id?: MageId, map?: MapId) => void;
  settings: (reduced: boolean) => void;
  touch: (input: TouchInput) => void;
  attack: () => void;
  jump: () => void;
  hazard: (enabled: boolean) => void;
}
