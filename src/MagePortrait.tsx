import type { CSSProperties } from 'react';
import { CHARACTERS, type MageId } from './game/characters';

export function MagePortrait({ id = 'wanderer' }: { id?: MageId }) {
  const p = CHARACTERS[id],
    idle = p.animations.idle;
  const path = new URL(idle.path, new URL(import.meta.env.BASE_URL, document.baseURI)).href;
  const style = {
    width: p.art.width,
    height: p.art.height,
    left: -p.art.origin.x * p.art.scale,
    top: -p.art.origin.y * p.art.scale,
    transform: `scale(${p.art.scale})`,
    backgroundImage: `url("${path}")`,
    backgroundSize: `${idle.sheetFrames * idle.width}px ${idle.height}px`,
    '--idle-end': `${-idle.sheetFrames * idle.width}px`,
    '--idle-frames': idle.sheetFrames,
    '--idle-duration': `${idle.sheetFrames / idle.fps}s`,
  } as CSSProperties;
  return (
    <div className="portrait-window" role="img" aria-label={`${p.name} Mage animated idle preview`}>
      <div className="portrait-anchor">
        <div className="mage-portrait" style={style} />
      </div>
    </div>
  );
}
