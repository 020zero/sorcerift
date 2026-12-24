import type Phaser from 'phaser';
import manifest from '../../public/art/rift/manifest.json' with { type: 'json' };
import type { Box } from './geometry';
import type { MapId } from './maps';
export const RIFT_ART = manifest.files;
export const riftTexture = (id: keyof typeof RIFT_ART) => 'rift:' + id;
export const RIFT_THEMES = {
  skywood: {
    sky: 0xffffff,
    stone: 0xe8dcff,
    foliage: 0xffffff,
    edge: 0xe9d498,
    cover: 0xc7b9ed,
    ambient: 0xf3b8ff,
    treeHeight: 104,
  },
  marsh: {
    sky: 0xcbdfe8,
    stone: 0xbcd3e8,
    foliage: 0xbddcff,
    edge: 0x96ddd7,
    cover: 0xb2bde3,
    ambient: 0xa1efe9,
    treeHeight: 86,
  },
  citadel: {
    sky: 0xbdb8e6,
    stone: 0xaaa0d8,
    foliage: 0xc1aae7,
    edge: 0xd7b9f4,
    cover: 0xb3a3d9,
    ambient: 0xd8bdff,
    treeHeight: 92,
  },
} as const satisfies Record<MapId, unknown>;
export function queueRiftArt(scene: Phaser.Scene) {
  const base = new URL(import.meta.env.BASE_URL, document.baseURI);
  for (const id of Object.keys(RIFT_ART) as (keyof typeof RIFT_ART)[])
    if (!scene.textures.exists(riftTexture(id)))
      scene.load.image(riftTexture(id), new URL(RIFT_ART[id].file, base).href);
}
export function validateRiftArt(scene: Phaser.Scene) {
  for (const id of Object.keys(RIFT_ART) as (keyof typeof RIFT_ART)[])
    if (!scene.textures.exists(riftTexture(id))) throw new Error('Missing rift artwork: ' + id);
  for (const id of ['blossom-tree', 'blossom-bush'] as const) {
    const t = scene.textures.get(riftTexture(id)),
      b = RIFT_ART[id].bounds;
    if (!t.has('trim')) t.add('trim', 0, b.x, b.y, b.width, b.height);
  }
  const island = scene.textures.get(riftTexture('island'));
  // Native 128px source windows displayed uniformly at 1/4 scale: 32px solids.
  if (!island.has('deck')) island.add('deck', 0, 880, RIFT_ART.island.surfaceY, 128, 128);
}
// Decoration is bounded by the next lower walkway; it never becomes geometry.
export function cliffPlan(platform: Box, platforms: readonly Box[]) {
  const lower = platforms.filter(
    (p) => p.y > platform.y && p.x < platform.x + platform.width && p.x + p.width > platform.x,
  );
  const gap = Math.min(...lower.map((p) => p.y - platform.y), 320),
    depth = Math.max(36, Math.min(175, gap - 96));
  const sourceDepth = RIFT_ART.island.height - RIFT_ART.island.surfaceY;
  const count = Math.ceil(
    platform.width / Math.min(560, (RIFT_ART.island.width * depth) / sourceDepth),
  );
  return {
    count,
    width: platform.width / count,
    scale: platform.width / count / RIFT_ART.island.width,
    depth,
  };
}
