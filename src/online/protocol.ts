import type { PrisonFieldView } from '../game/mysticPrison.ts';
import type { PropState } from '../game/livingState.ts';
import { MAGE_IDS, type MageId, type MageClip } from '../game/characters.ts';
import type { MapId } from '../game/maps.ts';
import type { Point } from '../game/geometry.ts';
import type { Bolt, HitFx } from '../game/uniqueCombat.ts';
import type { AbilityFx } from '../game/signatures.ts';
import { NET } from './rules.ts';
export interface InputFrame {
  seq: number;
  move: number;
  angle: number;
  fire: boolean;
  jump: number;
  ability?: Point;
}
export type ClientMessage =
  | { type: 'input'; input: InputFrame }
  | { type: 'ready'; ready: boolean }
  | { type: 'select'; mage: MageId }
  | { type: 'arena'; map: MapId }
  | { type: 'start' }
  | { type: 'rematch' }
  | { type: 'duration'; seconds: 90 | 120 | 180 }
  | { type: 'ping'; sent: number; diagnostics?: boolean }
  | { type: 'leave' };
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const exact = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).every((k) => keys.includes(k));
const finite = (v: unknown, n: number) =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= n;
export function parseMessage(text: string): ClientMessage | null {
  if (
    text.length > NET.maxMessageBytes ||
    new TextEncoder().encode(text).length > NET.maxMessageBytes
  )
    return null;
  try {
    const v: unknown = JSON.parse(text);
    if (!object(v) || typeof v.type !== 'string') return null;
    if (v.type === 'input' && exact(v, ['type', 'input']) && object(v.input)) {
      const i = v.input;
      if (
        !exact(i, ['seq', 'move', 'angle', 'fire', 'jump', 'ability']) ||
        !Number.isSafeInteger(i.seq) ||
        Number(i.seq) < 0 ||
        !Number.isSafeInteger(i.jump) ||
        Number(i.jump) < 0 ||
        !finite(i.move, 1) ||
        !finite(i.angle, Math.PI * 2) ||
        typeof i.fire !== 'boolean'
      )
        return null;
      if (
        i.ability !== undefined &&
        (!object(i.ability) ||
          !exact(i.ability, ['x', 'y']) ||
          !finite(i.ability.x, 10000) ||
          !finite(i.ability.y, 10000))
      )
        return null;
      return v as unknown as ClientMessage;
    }
    if (v.type === 'ready' && exact(v, ['type', 'ready']) && typeof v.ready === 'boolean')
      return v as ClientMessage;
    if (
      v.type === 'select' &&
      exact(v, ['type', 'mage']) &&
      (MAGE_IDS as readonly unknown[]).includes(v.mage)
    )
      return v as ClientMessage;
    if (
      v.type === 'arena' &&
      exact(v, ['type', 'map']) &&
      typeof v.map === 'string' &&
      ['skywood', 'marsh', 'citadel'].includes(v.map)
    )
      return v as ClientMessage;
    if (
      v.type === 'duration' &&
      exact(v, ['type', 'seconds']) &&
      [90, 120, 180].includes(Number(v.seconds)) &&
      typeof v.seconds === 'number'
    )
      return v as ClientMessage;
    if ((v.type === 'start' || v.type === 'rematch' || v.type === 'leave') && exact(v, ['type']))
      return v as ClientMessage;
    if (
      v.type === 'ping' &&
      exact(v, ['type', 'sent', 'diagnostics']) &&
      finite(v.sent, Number.MAX_SAFE_INTEGER) &&
      (v.diagnostics === undefined || typeof v.diagnostics === 'boolean')
    )
      return v as ClientMessage;
  } catch {
    /* Reject malformed input without advancing simulation. */
  }
  return null;
}
export interface PublicPlayer {
  slot?: number;
  damageDealt?: number;
  basicHits?: number;
  signatureHits?: number;
  id: string;
  name: string;
  mage: MageId;
  ready: boolean;
  connected: boolean;
  host: boolean;
  x: number | null;
  y: number | null;
  vx: number;
  vy: number;
  width: number;
  height: number;
  grounded: boolean;
  jumps: number;
  jumpState: Record<string, number>;
  health: number;
  deaths: number;
  kills: number;
  concealed: boolean;
  protectedMs: number;
  respawnMs: number;
  cooldownMs: number;
  attackMs: number;
  seq: number;
  jumpCounter?: number;
  angle: number;
  clip: MageClip;
  frame: number;
  hurtAt: number;
  shots: number;
  casts: number;
}
export interface CombatView {
  owner: string;
  mage: MageId;
  projectiles: (Omit<Bolt, 'hitIds'> & { hitIds: string[] })[];
  impacts: HitFx[];
  effects: AbilityFx[];
  links: { from: Point; to: Point; bornAt: number }[];
  fields: PrisonFieldView[];
  meteors: { id: number; point: Point; fallStart: Point; warningEnd: number; impactAt: number }[];
}
export interface RoomSnapshot {
  prisonSlows?: Readonly<Record<string, number>>;
  pickups?: {
    x: number;
    y: number;
    width: number;
    height: number;
    available: boolean;
    remainingMs: number;
  }[];
  countdownMs?: number;
  durationMs?: number;
  environment?: PropState[];
  type: 'state';
  version: number;
  code: string;
  private: boolean;
  phase: 'lobby' | 'match' | 'finished';
  map: MapId;
  now: number;
  remainingMs: number;
  limit: number;
  players: PublicPlayer[];
  combat: CombatView[];
  pickup: { available: boolean; remainingMs: number };
  winnerIds: string[];
  reason: string;
}
export interface Credentials {
  code: string;
  id: string;
  token: string;
}
