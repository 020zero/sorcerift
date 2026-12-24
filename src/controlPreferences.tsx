import { useSyncExternalStore } from 'react';
export type ControlPreferences = {
  floating: boolean;
  stickY: number;
  movementSensitivity: number;
  shake: number;
  lowEffects: boolean;
  fireMode: 'hold' | 'release';
  trainingAssist: boolean;
  survivalAssist: boolean;
  leadMarker: boolean;
};
const defaults: ControlPreferences = {
    floating: true,
    stickY: 0.8,
    movementSensitivity: 1,
    shake: 0.35,
    lowEffects: false,
    fireMode: 'hold',
    trainingAssist: false,
    survivalAssist: false,
    leadMarker: false,
  },
  listeners = new Set<() => void>();
function load() {
  try {
    const p = JSON.parse(localStorage.getItem('sorcerift.controls') || '{}');
    return {
      floating: p.floating !== false,
      stickY: Number.isFinite(p.stickY) ? Math.max(0.72, Math.min(0.82, p.stickY)) : 0.8,
      movementSensitivity: Number.isFinite(p.movementSensitivity)
        ? Math.max(0.5, Math.min(1.75, p.movementSensitivity))
        : 1,
      shake: Number.isFinite(p.shake) ? Math.max(0, Math.min(1, p.shake)) : 0.35,
      lowEffects: p.lowEffects === true,
      fireMode: p.fireMode === 'release' ? ('release' as const) : ('hold' as const),
      trainingAssist: p.trainingAssist === true,
      survivalAssist: p.survivalAssist === true,
      leadMarker: p.leadMarker === true,
    };
  } catch {
    return defaults;
  }
}
let value = load();
export const controlPreferences = {
  get: () => value,
  subscribe: (fn: () => void) => {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  set: (patch: Partial<ControlPreferences>) => {
    value = { ...value, ...patch };
    try {
      localStorage.setItem('sorcerift.controls', JSON.stringify(value));
    } catch {
      /* Optional device storage. */
    }
    for (const fn of listeners) fn();
  },
};
export const useControlPreferences = () =>
  useSyncExternalStore(controlPreferences.subscribe, controlPreferences.get);
