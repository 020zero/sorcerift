import type { MageId } from '../game/characters.ts';
import type { MapId } from '../game/maps.ts';
import type { Difficulty } from './config.ts';
import type { RunStats } from './model.ts';
export const SURVIVAL_RECORDS_KEY = 'sorcerift.survival.v1';
export interface SurvivalRecords {
  version: 1;
  entries: Record<string, RunStats>;
}
export const recordKey = (mage: MageId, map: MapId, difficulty: Difficulty) =>
  [mage, map, difficulty].join(':');
const empty = (): SurvivalRecords => ({ version: 1, entries: {} });
export function parseRecords(raw: string | null): SurvivalRecords {
  try {
    const v = JSON.parse(raw ?? 'null');
    if (v?.version !== 1 || !v.entries || typeof v.entries !== 'object' || Array.isArray(v.entries))
      return empty();
    const entries: Record<string, RunStats> = {};
    for (const [key, value] of Object.entries(v.entries)) {
      if (
        !/^(wanderer|fire|lightning|wizard):(skywood|marsh|citadel):(easy|normal|hard)$/.test(key)
      )
        continue;
      const s = value as RunStats;
      if (
        !s ||
        !['score', 'wave', 'enemies', 'bosses', 'durationMs'].every(
          (k) =>
            Number.isFinite(s[k as keyof RunStats]) &&
            s[k as keyof RunStats] >= 0 &&
            s[k as keyof RunStats] <= 1e12,
        )
      )
        continue;
      entries[key] = {
        score: s.score,
        wave: s.wave,
        enemies: s.enemies,
        bosses: s.bosses,
        durationMs: s.durationMs,
      };
    }
    return { version: 1, entries };
  } catch {
    return empty();
  }
}
export function mergeRecord(records: SurvivalRecords, key: string, stats: RunStats) {
  const old = records.entries[key],
    personalBest = stats.score > (old?.score ?? 0);
  return {
    personalBest,
    records: {
      version: 1 as const,
      entries: {
        ...records.entries,
        [key]: {
          score: Math.max(old?.score ?? 0, stats.score),
          wave: Math.max(old?.wave ?? 0, stats.wave),
          enemies: Math.max(old?.enemies ?? 0, stats.enemies),
          bosses: Math.max(old?.bosses ?? 0, stats.bosses),
          durationMs: Math.max(old?.durationMs ?? 0, stats.durationMs),
        },
      },
    },
  };
}
export function loadRecords(storage: Pick<Storage, 'getItem'>) {
  try {
    const raw = storage.getItem(SURVIVAL_RECORDS_KEY);
    try {
      if (raw && JSON.parse(raw).version > 1) return empty();
    } catch {}
    const current = parseRecords(raw);
    if (Object.keys(current.entries).length || raw === null) return current;
    return parseRecords(storage.getItem(SURVIVAL_RECORDS_KEY + '.bak'));
  } catch {
    return empty();
  }
}
export function saveRecord(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  mage: MageId,
  map: MapId,
  difficulty: Difficulty,
  stats: RunStats,
) {
  try {
    const raw = storage.getItem(SURVIVAL_RECORDS_KEY);
    try {
      if (raw && JSON.parse(raw).version > 1) return { saved: false, personalBest: false };
    } catch {}
    const merged = mergeRecord(loadRecords(storage), recordKey(mage, map, difficulty), stats);
    if (raw && Object.keys(parseRecords(raw).entries).length)
      storage.setItem(SURVIVAL_RECORDS_KEY + '.bak', raw);
    storage.setItem(SURVIVAL_RECORDS_KEY, JSON.stringify(merged.records));
    return { saved: true, personalBest: merged.personalBest };
  } catch {
    return { saved: false, personalBest: false };
  }
}
