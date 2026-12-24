import type Phaser from 'phaser';
import { tacticsFor } from './tactics';
import { tacticalTexture, TACTICAL_ASSETS, type TacticalAssetId } from './tacticalAssets';
import type { MapId } from './maps';
import { RIFT_ART, RIFT_THEMES, riftTexture } from './riftArt';
// Static native foliage is composed once per map/style, not per frame. Back
// and front copies occupy identical pixels; switching layers never pops the
// plant's shape or changes its opacity. Physics is owned separately by Arena.
export function makeTacticalScenery(scene: Phaser.Scene, initial: MapId = 'skywood') {
  let map = initial,
    activeZone = '';
  const shrubs: Phaser.GameObjects.Image[] = [],
    covers: Phaser.GameObjects.Image[] = [];
  const objects: Phaser.GameObjects.GameObject[] = [],
    foliage = new Map<
      string,
      { back: Phaser.GameObjects.Image; front: Phaser.GameObjects.Image }
    >();
  const keep = <T extends Phaser.GameObjects.GameObject>(object: T): T => {
    objects.push(object);
    return object;
  };
  function canopyTexture(id: MapId, variant: string) {
    const key = `tactics:rift-canopy:${id}:${variant}`;
    if (scene.textures.exists(key)) return key;
    const source = scene.textures
        .get(riftTexture('blossom-bush'))
        .getSourceImage() as HTMLImageElement,
      bounds = RIFT_ART['blossom-bush'].bounds;
    const texture = scene.textures.createCanvas(key, 200, 88)!,
      context = texture.context;
    context.imageSmoothingEnabled = false;
    // Compact, varied clumps; only artwork changes, never the authored hiding zones.
    // Keep every silhouette inside the canvas instead of cutting foliage into a box.
    const shoulder = variant === 'dense' ? 100 : 92;
    for (const [x, width, bottom] of [
      [67, 42, 88],
      [133, 42, 88],
      [100, shoulder, 88],
      [84, 54, 76],
      [116, 48, 79],
      [100, 70, 68],
    ]) {
      const h = (width * bounds.height) / bounds.width;
      context.drawImage(
        source,
        bounds.x,
        bounds.y,
        bounds.width,
        bounds.height,
        Math.round(x - width / 2),
        Math.round(bottom - h),
        width,
        h,
      );
    }
    texture.refresh();
    return key;
  }
  function rebuild(id: MapId) {
    for (const object of objects) object.destroy();
    objects.length = 0;
    foliage.clear();
    covers.length = 0;
    shrubs.length = 0;
    activeZone = '';
    map = id;
    const data = tacticsFor(id);
    for (const c of data.covers) {
      covers.push(
        keep(
          scene.add
            .image(c.x, c.y, tacticalTexture(c.asset))
            .setOrigin(0)
            .setScale(c.scale)
            .setFlipX(c.flip)
            .setTint(RIFT_THEMES[id].cover)
            .setDepth(9),
        ),
      );
      const mark = keep(scene.add.graphics().setDepth(12));
      mark.lineStyle(1, 0xe4c88b, 0.8);
      mark
        .lineBetween(c.x - 3, c.y + c.height - 5, c.x - 3, c.y + c.height)
        .lineBetween(c.x - 3, c.y + c.height, c.x + 5, c.y + c.height);
      mark
        .lineBetween(c.x + c.width + 3, c.y + c.height - 5, c.x + c.width + 3, c.y + c.height)
        .lineBetween(c.x + c.width - 5, c.y + c.height, c.x + c.width + 3, c.y + c.height);
    }
    for (const b of data.bushes) {
      const centre = b.sprites[0];
      if (b.hiding) {
        const texture = canopyTexture(id, b.variant);
        const image = (depth: number) =>
          keep(
            scene.add
              .image(centre.x, centre.y, texture)
              .setOrigin(0.5, 1)
              .setFlipX(centre.flip)
              .setTint(RIFT_THEMES[id].foliage)
              .setDepth(depth),
          );
        foliage.set(b.id, { back: image(8), front: image(11).setVisible(false) });
        for (const s of b.sprites.slice(1)) smallBush(s, 8, id);
      } else
        for (const s of b.sprites) {
          // Low shrubs remain cosmetic; they never hide a whole character.
          smallBush(s, 8, id);
        }
    }
  }
  function smallBush(
    s: { asset: string; x: number; y: number; scale: number; flip: boolean },
    depth: number,
    id: MapId,
  ) {
    const height = Math.min(
      id === 'skywood' ? 22 : id === 'marsh' ? 20 : 18,
      TACTICAL_ASSETS[s.asset as TacticalAssetId].height * s.scale * 0.32,
    );
    shrubs.push(
      keep(
        scene.add
          .image(s.x, s.y, riftTexture('blossom-bush'), 'trim')
          .setOrigin(0.5, 1)
          .setScale(height / RIFT_ART['blossom-bush'].bounds.height)
          .setFlipX(s.flip)
          .setTint(RIFT_THEMES[id].foliage)
          .setDepth(depth),
      ),
    );
  }
  rebuild(initial);
  return {
    animate(
      clock: number,
      reduced: boolean,
      reaction?: { x: number; y: number; age: number; color: number },
    ) {
      for (const c of covers)
        c.setTint(
          reaction &&
            reaction.age < 160 &&
            Math.hypot(
              c.x + c.displayWidth / 2 - reaction.x,
              c.y + c.displayHeight / 2 - reaction.y,
            ) < 100
            ? reaction.color
            : RIFT_THEMES[map].cover,
        );
      const gust = 1 + Math.pow(Math.max(0, Math.sin(clock / 7900)), 8);
      let i = 0;
      for (const pair of foliage.values()) {
        const a = reduced ? 0 : Math.sin(clock / 1700 + i++) * 0.009 * gust;
        pair.back.setRotation(a);
        pair.front.setRotation(a);
      }
      for (let j = 0; j < shrubs.length; j++)
        shrubs[j].setRotation(reduced ? 0 : Math.sin(clock / 1400 + j) * 0.016 * gust);
    },
    setMap: (id: MapId) => {
      if (id !== map) rebuild(id);
    },
    setConcealedZone: (id: string) => {
      activeZone = id;
      for (const [zone, pair] of foliage) {
        const hidden = zone === id;
        pair.back.setVisible(!hidden);
        pair.front.setVisible(hidden);
      }
    },
    get objectCount() {
      return objects.length;
    },
    get frontVisible() {
      return foliage.get(activeZone)?.front.visible ?? false;
    },
    get frontAlpha() {
      return foliage.get(activeZone)?.front.alpha ?? 1;
    },
    get frontDepth() {
      return foliage.get(activeZone)?.front.depth ?? 11;
    },
  };
}
