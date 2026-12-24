import type { MageId } from './game/characters.ts';
export type MasteryTrack = { air: boolean; hits: number; skillHits: number; casts: number };
export type MasterySave = { version: 1; tracks: Record<MageId, MasteryTrack> };
export const masteryBlank = (): MasterySave => ({
  version: 1,
  tracks: {
    wanderer: { air: false, hits: 0, skillHits: 0, casts: 0 },
    fire: { air: false, hits: 0, skillHits: 0, casts: 0 },
    lightning: { air: false, hits: 0, skillHits: 0, casts: 0 },
    wizard: { air: false, hits: 0, skillHits: 0, casts: 0 },
  },
});
const finite = (v: unknown, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0;
export function parseMastery(raw: string | null): MasterySave | null {
  try {
    const v = JSON.parse(raw || 'null');
    if (v?.version !== 1 || !v.tracks) return null;
    const save = masteryBlank();
    for (const id of Object.keys(save.tracks) as MageId[]) {
      const t = v.tracks[id] ?? {};
      save.tracks[id] = {
        air: t.air === true,
        hits: finite(t.hits, 20),
        skillHits: finite(t.skillHits, 20),
        casts: finite(t.casts, 10),
      };
    }
    return save;
  } catch {
    return null;
  }
}
export function advanceMastery(
  save: MasterySave,
  mage: MageId,
  events: { air?: boolean; hits?: number; skillHits?: number; casts?: number },
): MasterySave {
  const t = save.tracks[mage];
  return {
    version: 1,
    tracks: {
      ...save.tracks,
      [mage]: {
        air: t.air || events.air === true,
        hits: Math.min(20, t.hits + finite(events.hits, 20)),
        skillHits: Math.min(20, t.skillHits + finite(events.skillHits, 20)),
        casts: Math.min(10, t.casts + finite(events.casts, 10)),
      },
    },
  };
}
export function masteryBadges(mage: MageId, t: MasteryTrack) {
  return [
    { name: 'Airborne', done: t.air, progress: t.air ? 'Complete' : 'Perform a double jump' },
    {
      name: 'Spellweaver',
      done: t.hits >= 10,
      progress: `${Math.min(10, t.hits)} / 10 direct target hits`,
    },
    {
      name: {
        wanderer: 'Riftwalker',
        fire: 'Meteor Scholar',
        lightning: 'Storm Conductor',
        wizard: 'Rune Keeper',
      }[mage],
      done: mage === 'wanderer' ? t.casts >= 3 : t.skillHits >= 3,
      progress:
        mage === 'wanderer'
          ? `${Math.min(3, t.casts)} / 3 successful phases`
          : `${Math.min(3, t.skillHits)} / 3 signature target hits`,
    },
  ];
}
