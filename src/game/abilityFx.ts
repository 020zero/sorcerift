import type Phaser from 'phaser';
import manifest from '../../public/art/signatures/manifest.json' with { type: 'json' };
import type { Signatures } from './signatures';
export function queueAbilityFx(scene: Phaser.Scene) {
  for (const phase of ['charge', 'idle', 'activate', 'dissipate'])
    scene.load.spritesheet('rune-' + phase, 'art/signatures/rune-' + phase + '.png', {
      frameWidth: 128,
      frameHeight: 64,
    });
  for (const f of manifest.files)
    scene.load.spritesheet('signature:' + f.file.replace('.png', ''), 'art/signatures/' + f.file, {
      frameWidth: f.width,
      frameHeight: f.height,
    });
}
export function makeAbilityFx(scene: Phaser.Scene) {
  const sprites = new Map<number, Phaser.GameObjects.Sprite>();
  return {
    render(model: Signatures) {
      const active = new Set(model.effects.map((f) => f.id));
      for (const [id, s] of sprites)
        if (!active.has(id)) {
          s.destroy();
          sprites.delete(id);
        }
      for (const f of model.effects) {
        const spec = manifest.files.find((s) => s.file === f.kind + '.png')!;
        let sprite = sprites.get(f.id);
        if (!sprite) {
          sprite = scene.add.sprite(f.x, f.y, 'signature:' + f.kind, 0).setDepth(14);
          sprites.set(f.id, sprite);
        }
        const start = f.kind === 'Fire-bomb' ? 8 : 0;
        const frame = Math.min(
          spec.frames - 1,
          start + Math.floor(((model.now - f.bornAt) / f.duration) * (spec.frames - start)),
        );
        const origin = spec.origins[String(frame) as keyof typeof spec.origins]!;
        sprite.setOrigin(origin.x, f.ground ? origin.bottom : origin.y);
        sprite.setFrame(frame).setPosition(f.x, f.y).setScale(f.scale);
      }
    },
    clear() {
      for (const s of sprites.values()) s.destroy();
      sprites.clear();
    },
  };
}
