import type Phaser from 'phaser';
import manifest from '../../public/art/environments/manifest.json' with { type: 'json' };
import { MAP_IDS, type MapId } from './maps.ts';
import { queueRiftArt, validateRiftArt } from './riftArt.ts';
export interface EnvironmentLayer {
  file: string;
  factor: number;
  scale: number;
  alpha: number;
}
export interface EnvironmentProp {
  file: string;
  role: 'tree' | 'stone' | 'building' | 'pillar' | 'lamp';
  scale: number;
  alpha: number;
  origin?: { x: number; y: number };
}
export interface EnvironmentDefinition {
  id: MapId;
  available: boolean;
  tileSize: number;
  sky: number;
  edge: number;
  ambient: number;
  horizonColor: number;
  backgrounds: EnvironmentLayer[];
  props: EnvironmentProp[];
  animation?: {
    file: string;
    width: number;
    height: number;
    frames: number;
    fps: number;
    scale?: number;
  };
  files: Record<string, string>;
}
export const ENVIRONMENTS = manifest.environments as unknown as Record<
  MapId,
  EnvironmentDefinition
>;
export const envTexture = (id: MapId, file: string) => `environment:${id}:${file}`;
export function runtimeEnvironmentFiles(id: MapId) {
  const p = ENVIRONMENTS[id],
    used = new Set([
      'terrain.png',
      ...p.props.filter((a) => a.role !== 'tree').map((a) => a.file),
      ...(p.animation ? [p.animation.file] : []),
    ]);
  return Object.keys(p.files).filter((file) => used.has(file));
}
export function queueEnvironmentAssets(scene: Phaser.Scene) {
  queueRiftArt(scene);
  const base = new URL(import.meta.env.BASE_URL, document.baseURI);
  for (const id of MAP_IDS) {
    const p = ENVIRONMENTS[id];
    if (!p.available) continue;
    for (const file of runtimeEnvironmentFiles(id)) {
      const key = envTexture(id, file),
        url = new URL(`art/environments/${id}/${file}`, base).href;
      if (file === 'terrain.png')
        scene.load.spritesheet(key, url, { frameWidth: p.tileSize, frameHeight: p.tileSize });
      else if (file === p.animation?.file)
        scene.load.spritesheet(key, url, {
          frameWidth: p.animation.width,
          frameHeight: p.animation.height,
        });
      else scene.load.image(key, url);
    }
  }
}
export function validateEnvironmentAssets(scene: Phaser.Scene) {
  validateRiftArt(scene);
  for (const id of MAP_IDS) {
    const p = ENVIRONMENTS[id];
    if (!p.available) continue;
    for (const file of runtimeEnvironmentFiles(id))
      if (!scene.textures.exists(envTexture(id, file)))
        throw new Error(`Missing ${id} environment artwork: ${file}`);
    const terrain = scene.textures.get(envTexture(id, 'terrain.png'));
    if (!terrain.has('2')) throw new Error(`Invalid ${id} terrain slicing`);
  }
}
