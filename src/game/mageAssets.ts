import type Phaser from 'phaser';
import { PLAYABLE_CHARACTERS, mageTexture, mageAnimation, type MageClip } from './characters';
export function queueMageSheets(scene: Phaser.Scene) {
  const base = new URL(import.meta.env.BASE_URL, document.baseURI),
    seen = new Set<string>();
  for (const mage of PLAYABLE_CHARACTERS)
    for (const [state, spec] of Object.entries(mage.animations)) {
      const key = mageTexture(state as MageClip, mage.id);
      if (seen.has(key)) continue;
      seen.add(key);
      scene.load.spritesheet(key, new URL(spec.path, base).href, {
        frameWidth: spec.width,
        frameHeight: spec.height,
      });
    }
}
export function registerMageAnimations(scene: Phaser.Scene) {
  for (const mage of PLAYABLE_CHARACTERS)
    for (const [state, spec] of Object.entries(mage.animations)) {
      const texture = mageTexture(state as MageClip, mage.id);
      if (!scene.textures.exists(texture))
        throw new Error(`Missing ${mage.name} sheet: ${spec.file}`);
      const sheet = scene.textures.get(texture),
        image = sheet.getSourceImage() as HTMLImageElement;
      if (
        image.height !== spec.height ||
        image.width !== spec.width * spec.sheetFrames ||
        !sheet.has(String(spec.end))
      )
        throw new Error(`Invalid ${mage.name} slicing: ${spec.file}`);
      if (state !== 'projectile' && state !== 'impact')
        for (let i = 0; i < spec.sheetFrames; i++) {
          // These source sheets have off-centre foot anchors. Phaser's custom frame
          // pivot makes mirroring happen around that anchor, keeping the artwork on
          // the unchanged collider in both directions without editing source pixels.
          const frame = sheet.get(String(i));
          frame.customPivot = true;
          frame.pivotX = mage.art.origin.x / mage.art.width;
          frame.pivotY = mage.art.origin.y / mage.art.height;
        }
      const key = mageAnimation(state as MageClip, mage.id);
      if (!scene.anims.exists(key))
        scene.anims.create({
          key,
          frames: scene.anims.generateFrameNumbers(texture, { start: spec.start, end: spec.end }),
          frameRate: spec.fps,
          repeat: spec.loop ? -1 : 0,
        });
    }
}
