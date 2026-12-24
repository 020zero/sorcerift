import Phaser from 'phaser';
import { controlPreferences } from '../controlPreferences';
import { gameAudio, mageCue, type Cue as AudioCue } from '../audio/gameAudio';
import type { MageId } from './characters';
import { SPELL_VISUALS } from './spellVisuals';
type Cue = {
  x: number;
  y: number;
  age: number;
  kind: string;
  color: number;
  text: Phaser.GameObjects.Text;
};
// Bounded, presentation-only feedback. Never alters simulation time or hitboxes.
export class ArenaFeedback {
  private graphics: Phaser.GameObjects.Graphics;
  private cues: Cue[] = [];
  private pool: Phaser.GameObjects.Text[] = [];
  private lastShake = -Infinity;
  constructor(private scene: Phaser.Scene) {
    this.graphics = scene.add.graphics().setDepth(16);
    for (let n = 0; n < 12; n++)
      this.pool.push(
        scene.add
          .text(0, 0, '', {
            fontFamily: 'monospace',
            fontSize: '12px',
            color: '#fff0d5',
            stroke: '#160e29',
            strokeThickness: 3,
          })
          .setOrigin(0.5)
          .setDepth(17)
          .setVisible(false),
      );
  }
  emit(
    kind: 'jump' | 'double' | 'land' | 'hit' | 'blocked' | 'cast' | 'hurt' | 'ability',
    x: number,
    y: number,
    mage: MageId,
    reduced = false,
    landingSpeed = 0,
  ) {
    const sound: AudioCue =
      kind === 'cast' || kind === 'hit' || kind === 'ability'
        ? mageCue(mage, kind)
        : kind === 'blocked'
          ? 'wall'
          : kind === 'land' && landingSpeed > 560
            ? 'land-heavy'
            : kind;
    gameAudio.play(sound, {
      priority: kind === 'hurt' ? 5 : kind === 'land' ? 2 : 4,
      volume: kind === 'land' ? (landingSpeed > 560 ? 0.47 : 0.28) : kind === 'hurt' ? 0.55 : 0.48,
      duck: kind === 'hurt',
    });
    if (kind === 'cast') return;
    if (kind === 'land' && reduced) return;
    const text = this.pool.pop();
    if (!text) return;
    const label =
      kind === 'double'
        ? 'AIR JUMP'
        : kind === 'hit'
          ? 'HIT'
          : kind === 'blocked'
            ? 'BLOCKED'
            : kind === 'hurt'
              ? 'HIT TAKEN'
              : kind === 'ability'
                ? 'SKILL'
                : '';
    const color = kind === 'hurt' ? 0xffbb97 : SPELL_VISUALS[mage].color;
    text
      .setText(label)
      .setPosition(x, y - 28)
      .setVisible(!!label)
      .setAlpha(1)
      .setFontSize(Math.round(11 / this.scene.cameras.main.zoom));
    this.cues.push({ x, y, age: 0, kind, color, text });
    const now = performance.now(),
      strength = controlPreferences.get().shake;
    if (
      !reduced &&
      strength > 0 &&
      (kind === 'hurt' || (kind === 'hit' && mage === 'fire')) &&
      now - this.lastShake > 350
    ) {
      this.scene.cameras.main.shake(90, 0.002 * strength);
      this.lastShake = now;
    }
  }
  update(dt: number, reduced = false) {
    this.graphics.clear();
    const zoom = this.scene.cameras.main.zoom;
    for (let n = this.cues.length - 1; n >= 0; n--) {
      const c = this.cues[n];
      c.age += Math.min(100, dt);
      if (c.age >= 420) {
        c.text.setVisible(false);
        this.pool.push(c.text);
        this.cues.splice(n, 1);
        continue;
      }
      const t = c.age / 420;
      c.text.setPosition(c.x, c.y - 28 - (reduced ? 0 : t * 18)).setAlpha(1 - t);
      if (!reduced)
        this.graphics
          .lineStyle(1.5 / zoom, c.color, (1 - t) * 0.7)
          .strokeEllipse(c.x, c.y + 1, (14 + t * 22) / zoom, (4 + t * 8) / zoom);
    }
  }
  clear() {
    for (const c of this.cues) {
      c.text.setVisible(false);
      this.pool.push(c.text);
    }
    this.cues = [];
    this.graphics.clear();
  }
}
