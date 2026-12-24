export interface SignatureInput {
  phase: 'start' | 'move' | 'release' | 'cancel';
  source: 'mouse' | 'touch';
  x: number;
  y: number;
}
export interface SignatureSnapshot {
  abilityName: string;
  abilityCooldownMs: number;
  abilityCasts: number;
  abilityAiming: boolean;
  targetingValid: boolean;
  targetingReason: string;
  targetingX: number;
  targetingY: number;
  abilityResult: string;
  targetsJson: string;
  drill: boolean;
  movingTargets: boolean;
  damageLog: string;
  abilityStateJson: string;
}
export const EMPTY_SIGNATURE: SignatureSnapshot = {
  abilityName: 'Phase Shift',
  abilityCooldownMs: 0,
  abilityCasts: 0,
  abilityAiming: false,
  targetingValid: false,
  targetingReason: '',
  targetingX: 0,
  targetingY: 0,
  abilityResult: '',
  targetsJson: '[]',
  drill: false,
  movingTargets: false,
  damageLog: '[]',
  abilityStateJson: '{}',
};
