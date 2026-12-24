import type { RoomSnapshot, PublicPlayer } from './protocol.ts';
// Optional lossless full snapshots. No deltas, quantization or omitted combat events.
export const PLAYER_KEYS = [
  'slot',
  'damageDealt',
  'basicHits',
  'signatureHits',
  'id',
  'name',
  'mage',
  'ready',
  'connected',
  'host',
  'x',
  'y',
  'vx',
  'vy',
  'width',
  'height',
  'grounded',
  'jumps',
  'jumpState',
  'health',
  'deaths',
  'kills',
  'concealed',
  'protectedMs',
  'respawnMs',
  'cooldownMs',
  'attackMs',
  'seq',
  'jumpCounter',
  'angle',
  'clip',
  'frame',
  'hurtAt',
  'shots',
  'casts',
] as const satisfies readonly (keyof PublicPlayer)[];
export function packSnapshot(state: RoomSnapshot) {
  const { players, ...rest } = state;
  return {
    type: 'packed',
    version: 1,
    state: rest,
    players: players.map((p) => PLAYER_KEYS.map((k) => p[k])),
  };
}
export function unpackSnapshot(value: unknown): RoomSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as ReturnType<typeof packSnapshot>;
  if (
    v.type !== 'packed' ||
    v.version !== 1 ||
    v.state?.type !== 'state' ||
    v.state.version !== 1 ||
    !Array.isArray(v.players) ||
    v.players.length > 6
  )
    return null;
  if (v.players.some((row) => !Array.isArray(row) || row.length !== PLAYER_KEYS.length))
    return null;
  const players = v.players.map(
    (row) =>
      Object.fromEntries(
        PLAYER_KEYS.flatMap((key, i) =>
          row[i] !== null || ['x', 'y', 'hurtAt'].includes(key) ? [[key, row[i]]] : [],
        ),
      ) as unknown as PublicPlayer,
  );
  return { ...v.state, players };
}
