import type { MageId } from './characters';
// Presentation only: reuse each reviewed sheet at a readable, uniform scale.
// Damage, cadence, projectile speed and collision radius are unchanged.
export const SPELL_VISUALS: Record<
  MageId,
  { color: number; projectileScale: number; impactScale: number }
> = {
  wanderer: { color: 0x9cbfff, projectileScale: 2.5, impactScale: 1.5 },
  fire: { color: 0xffac38, projectileScale: 2, impactScale: 2 },
  lightning: { color: 0xfff08a, projectileScale: 2, impactScale: 2 },
  wizard: { color: 0xbc91ff, projectileScale: 1.5, impactScale: 1.25 },
};
export function spellEffectScale(id: MageId, kind: 'projectile' | 'impact', zoom: number) {
  // Counter the most distant mobile zoom so thin source pixels remain visible.
  return (
    SPELL_VISUALS[id][kind === 'projectile' ? 'projectileScale' : 'impactScale'] *
    Math.max(1, 0.65 / zoom)
  );
}
