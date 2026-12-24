import type Phaser from 'phaser';
import manifest from '../../public/art/tactics/manifest.json' with { type: 'json' };
import { TACTICAL_LAYOUTS } from './tactics.ts';
export const TACTICAL_ASSETS = manifest.assets;
export type TacticalAssetId = keyof typeof TACTICAL_ASSETS;
export const tacticalTexture = (id: string) => `tactics:${id}`;
export const runtimeTacticalIds = [
  ...new Set(
    Object.values(TACTICAL_LAYOUTS).flatMap((layout) => layout.covers.map((c) => c.asset)),
  ),
] as TacticalAssetId[];
export function queueTacticalAssets(scene: Phaser.Scene) {
  const base = new URL(import.meta.env.BASE_URL, document.baseURI);
  for (const id of runtimeTacticalIds)
    scene.load.image(
      tacticalTexture(id),
      new URL(`art/tactics/${TACTICAL_ASSETS[id].file}`, base).href,
    );
}
export function validateTacticalAssets(scene: Phaser.Scene) {
  for (const id of runtimeTacticalIds)
    if (!scene.textures.exists(tacticalTexture(id)))
      throw new Error(`Missing tactical artwork: ${id}`);
}
