import type { ReactNode } from 'react';
export type UIIconName =
  | 'crest'
  | 'spark'
  | 'flame'
  | 'bolt'
  | 'comet'
  | 'phase'
  | 'meteor'
  | 'chain'
  | 'prison'
  | 'jump'
  | 'move'
  | 'aim'
  | 'pause'
  | 'settings'
  | 'fullscreen'
  | 'close'
  | 'arrow'
  | 'back'
  | 'help'
  | 'check'
  | 'circle'
  | 'network'
  | 'gamepad'
  | 'mage'
  | 'map'
  | 'book'
  | 'swords'
  | 'party'
  | 'sound'
  | 'sound-off'
  | 'fullscreen-exit';
const icons: Record<UIIconName, ReactNode> = {
  gamepad: (
    <>
      <path d="M8 7H6c-3 0-4 4-4 9 0 3 3 3 6-1h8c3 4 6 4 6 1 0-5-1-9-4-9h-2l-2-2h-4Z" />
      <path d="M7 10v5m-2-2h4m7-2h.1m3 3h.1" />
    </>
  ),
  mage: (
    <>
      <path d="M4 18C4 9 8 3 12 2c4 1 8 7 8 16l-5 4H9Z" />
      <path d="m7 12 5-5 5 5-2 5h-6Zm-1 8 3-3m6 0 3 3" />
    </>
  ),
  map: (
    <>
      <path d="m3 4 6 2 6-3 6 2v16l-6-2-6 3-6-2Zm6 2v16m6-19v16" />
      <path d="m5 12 2 2m4-4 2 2m4-3 2 2m-8 5 2-2" />
    </>
  ),
  book: (
    <>
      <path d="M12 5C8 2 4 3 2 4v15c3-2 7-1 10 1 3-2 7-3 10-1V4c-3-2-7-1-10 1Zm0 0v15M5 8l4 1m-4 3 4 1m6-4 4-1m-4 5 4-1" />
    </>
  ),
  swords: (
    <>
      <path d="m4 3 7 5 7 10-2 2L6 10Zm16 0-7 5-7 10 2 2L18 10ZM4 16l4 4m8-4 4 4M3 21l3-3m12 0 3 3" />
    </>
  ),
  party: (
    <>
      <circle cx="12" cy="7" r="3" />
      <path d="M6 21v-4a6 6 0 0 1 12 0v4ZM4 5a3 3 0 0 0 0 6m16-6a3 3 0 0 1 0 6M4 14c-2 0-3 2-3 4v3h3m16-7c2 0 3 2 3 4v3h-3" />
    </>
  ),
  sound: (
    <>
      <path d="m11 4-5 5H2v6h4l5 5Zm4 4c3 2 3 6 0 8m3-11c5 4 5 10 0 14" />
    </>
  ),
  'sound-off': (
    <>
      <path d="m11 4-5 5H2v6h4l5 5Zm5 5 6 6m0-6-6 6" />
    </>
  ),
  'fullscreen-exit': <path d="M3 8h5V3m13 5h-5V3M8 21v-5H3m13 5v-5h5" />,

  crest: (
    <>
      <path d="M12 2 3 7v10l9 5 9-5V7Z" />
      <path d="m12 6-5 6 5 6 5-6Z" />
    </>
  ),
  spark: (
    <>
      <path d="m12 3 2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3Z" />
    </>
  ),
  flame: (
    <>
      <path d="M13 3c1 5-4 5-2 9 1-2 3-3 4-4 3 3 5 6 3 10-2 4-9 5-12 0-3-5 2-7 3-11 0 3 2 4 3 4-1-3 2-5 1-8Z" />
    </>
  ),
  bolt: <path d="m14 2-9 12h6l-1 8 9-12h-6Z" />,
  comet: (
    <>
      <circle cx="15" cy="15" r="5" />
      <path d="m3 3 8 8M3 9l4 4M9 3l4 4m-1 10 5-5" />
    </>
  ),
  phase: (
    <>
      <path d="M8 4H4v16h4m8-16h4v16h-4M7 12h10m-4-4 4 4-4 4" />
    </>
  ),
  meteor: (
    <>
      <path d="m4 3 8 8M3 9l4 4m2-10 4 4M5 20h15m-4-11a5 5 0 1 0 5 5c0-1-1-3-2-4l-1 3Z" />
    </>
  ),
  chain: (
    <>
      <path d="M7 7 3 12l4 5m10-10 4 5-4 5m-7-5 4-5-1 5h4l-7 7 1-7Z" />
    </>
  ),
  prison: (
    <>
      <path d="m3 7 9-4 9 4v10l-9 4-9-4Z" />
      <path d="M8 7v10m4-12v14m4-12v10M3 12h18" />
    </>
  ),
  jump: <path d="M12 20V5m-6 6 6-6 6 6M5 20h14" />,
  move: (
    <path d="M12 3v18M3 12h18m-9-9-3 3m3-3 3 3m-3 15-3-3m3 3 3-3M3 12l3-3m-3 3 3 3m15-3-3-3m3 3-3 3" />
  ),
  aim: (
    <>
      <circle cx="12" cy="12" r="6" />
      <path d="M12 2v5m0 10v5M2 12h5m10 0h5" />
      <circle cx="12" cy="12" r="1" />
    </>
  ),
  pause: <path d="M8 5v14M16 5v14" strokeWidth="3" />,
  settings: (
    <>
      <path d="m9 3-1 3-3 1-2 3 2 2-1 3 2 3 3-1 2 3h3l1-3 3-1 2-3-2-2 1-3-2-3-3 1-2-3Z" />
      <circle cx="11.5" cy="11.5" r="3" />
    </>
  ),
  fullscreen: <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
  back: <path d="M20 12H4m6-6-6 6 6 6" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 8a2.5 2.5 0 1 1 4 2c-1.5 1-1.5 2-1.5 3m0 3v1" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  circle: <circle cx="12" cy="12" r="7" />,
  network: (
    <>
      <circle cx="12" cy="5" r="2" />
      <circle cx="5" cy="18" r="2" />
      <circle cx="19" cy="18" r="2" />
      <path d="m11 7-5 9m7-9 5 9M7 18h10" />
    </>
  ),
};
export function UIIcon({ name, className = '' }: { name: UIIconName; className?: string }) {
  return (
    <svg
      className={`ui-icon ${className}`}
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
    >
      {icons[name]}
    </svg>
  );
}
export function spellIcon(name: string): UIIconName {
  return name === 'Fireball'
    ? 'flame'
    : name === 'Lightning Bolt'
      ? 'bolt'
      : name === 'Piercing Comet'
        ? 'comet'
        : 'spark';
}
export function abilityIcon(name: string): UIIconName {
  return name === 'Phase Shift'
    ? 'phase'
    : name === 'Meteor Fall'
      ? 'meteor'
      : name === 'Storm Chain'
        ? 'chain'
        : 'prison';
}
