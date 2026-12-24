import type { Box } from './geometry';
import type { MageId } from './characters';
import { LivingState, isGroundImpact, type PropState } from './livingState';
import { makeLivingRenderer } from './livingRenderer';
import type { CharacterCombat } from './uniqueCombat';
import type { Signatures } from './signatures';
import type Phaser from 'phaser';
import { makeArchitecture } from './architecture';
import { makeAtmosphere } from './atmosphere';
import { floorFascia, organicFascia } from './masonryArt';
import { platformsFor } from './config';
import { ENVIRONMENTS, envTexture } from './environmentAssets';
import { RIFT_ART, RIFT_THEMES, riftTexture, cliffPlan, validateRiftArt } from './riftArt';
import type { MapId } from './maps';

// Presentation only. The original slabs, cover parts, camera and rules own collision.
export function makeWorld(scene: Phaser.Scene, initial: MapId = 'skywood') {
  validateRiftArt(scene);
  let PLATFORMS = platformsFor(initial);
  let architecture: ReturnType<typeof makeArchitecture>,
    atmosphere: ReturnType<typeof makeAtmosphere>;
  let theme = initial,
    clock = 0,
    parallax = 0;
  let model = new LivingState(initial),
    remote: readonly PropState[] | null = null,
    worldTime = 0;
  let living: ReturnType<typeof makeLivingRenderer>;
  const vegetation: {
    object: Phaser.GameObjects.Image | Phaser.GameObjects.Graphics;
    phase: number;
    x: number;
    y: number;
  }[] = [];
  const objects: Phaser.GameObjects.GameObject[] = [],
    chunks: { container: Phaser.GameObjects.Container; p: (typeof PLATFORMS)[number] }[] = [],
    runes: Phaser.GameObjects.Sprite[] = [];
  let sky: Phaser.GameObjects.Image;
  const groves: { image: Phaser.GameObjects.Image; offset: number; row: number; factor: number }[] =
    [];
  const keep = <T extends Phaser.GameObjects.GameObject>(object: T): T => {
    objects.push(object);
    return object;
  };
  function rebuild(id: MapId) {
    living?.destroy();
    architecture?.destroy();
    atmosphere?.destroy();
    vegetation.length = 0;
    for (const object of objects) object.destroy();
    objects.length = 0;
    chunks.length = 0;
    runes.length = 0;
    groves.length = 0;
    theme = id;
    PLATFORMS = platformsFor(id);
    architecture = makeArchitecture(scene, id);
    atmosphere = makeAtmosphere(scene, id);
    clock = 0;
    model = new LivingState(id);
    remote = null;
    worldTime = 0;
    living = makeLivingRenderer(scene, id);
    const palette = RIFT_THEMES[id],
      profile = ENVIRONMENTS[id],
      key = (file: string) => envTexture(id, file);
    sky = keep(
      scene.add
        .image(0, 0, riftTexture('moon-sky'))
        .setOrigin(0)
        .setTint(palette.sky)
        .setDepth(-10),
    );
    const tree = RIFT_ART['blossom-tree'],
      treeOrigin = (tree.rootX - tree.bounds.x) / tree.bounds.width;
    // The lush canopy belongs in two distant layers, below all world/player rendering.
    for (let i = 0; i < 10; i++) {
      const row = i % 2,
        height = 170 + ((i * 37) % 110);
      const image = keep(
        scene.add
          .image(0, 0, riftTexture('blossom-tree'), 'trim')
          .setOrigin(0.5, 1)
          .setScale(height / tree.bounds.height)
          .setFlipX(i % 3 === 0)
          .setTint(id === 'marsh' ? 0x6b94a7 : id === 'citadel' ? 0x666b9f : 0x8c82b9)
          .setAlpha(row ? 0.16 : 0.1)
          .setDepth(row ? -5 : -6),
      );
      groves.push({ image, offset: i * 233, row, factor: row ? 0.24 : 0.12 });
    }
    for (const [index, p] of PLATFORMS.entries()) {
      const container = keep(scene.add.container(p.x, p.y).setDepth(7));
      chunks.push({ container, p });
      if (p.material === 'floating') {
        const plan = cliffPlan(p, PLATFORMS);
        for (let n = 0; n < plan.count; n++)
          container.add(
            scene.add
              .image(n * plan.width, 0, riftTexture('island'), '__BASE')
              .setOrigin(0, RIFT_ART.island.surfaceY / RIFT_ART.island.height)
              .setScale(plan.scale)
              .setFlipX(n % 2 === 1)
              .setTint(palette.stone),
          );
      } else if (p.material === 'stone' || p.material === 'crypt')
        container.add(
          floorFascia(scene, id, p.id ?? String(index), p.width, p.height, index * 317 + p.x),
        );
      else if (p.material === 'earth' || p.material === 'root' || p.material === 'wood')
        container.add(
          organicFascia(
            scene,
            p.id ?? String(index),
            p.width,
            p.height,
            p.material,
            index * 317 + p.x,
          ),
        );
      if (p.material === 'earth')
        container.add(
          scene.add
            .tileSprite(0, 0, p.width, 32, key('terrain.png'), 1)
            .setOrigin(0)
            .setTint(0xc4c0e0),
        );
      else if (p.material === 'wood' || p.material === 'root') {
        const plank = scene.add
          .graphics()
          .fillStyle(p.material === 'root' ? 0x698777 : 0x967779)
          .fillRect(0, 0, p.width, 5)
          .lineStyle(1, 0xc4b697, 0.75);
        if (p.material === 'wood')
          for (let x = 16; x < p.width; x += 24) plank.lineBetween(x, 5, x, p.height - 4);
        container.add(plank);
      } else
        container.add(
          scene.add
            .tileSprite(0, 0, p.width, Math.min(32, p.height), riftTexture('island'), 'deck')
            .setOrigin(0)
            .setTileScale(0.25)
            .setTint(palette.stone),
        );
      container.add(scene.add.rectangle(0, 0, p.width, 1.5, palette.edge, 0.95).setOrigin(0));
      if (id === 'marsh' && p.id === 'C0') {
        const water = scene.add
          .graphics()
          .fillStyle(0x6fa6c1, 0.45)
          .fillEllipse(330, 5, 176, 11)
          .fillEllipse(p.width - 330, 5, 176, 11)
          .lineStyle(1, 0xbce2e6, 0.65)
          .lineBetween(260, 3, 395, 3)
          .lineBetween(p.width - 395, 3, p.width - 260, 3);
        container.add(water);
      }
      const stone = profile.props.find((prop) => prop.role === 'stone');
      if (stone && p.width >= 288)
        keep(
          scene.add
            .image(p.x + 48, p.y, key(stone.file))
            .setOrigin(stone.origin?.x ?? 0.5, stone.origin?.y ?? 1)
            .setScale(stone.scale)
            .setAlpha(stone.alpha)
            .setTint(palette.stone)
            .setDepth(6),
        );
      if (p.width >= 540 && index % (id === 'citadel' ? 5 : 3) === 0) {
        const height = palette.treeHeight * (p.route === 'main' ? 1 : 0.76),
          flip = index % 2 === 1,
          x = flip ? p.x + 90 : p.x + p.width - 90;
        vegetation.push({
          object: keep(
            scene.add
              .image(x, p.y + 2, riftTexture('blossom-tree'), 'trim')
              .setOrigin(flip ? 1 - treeOrigin : treeOrigin, 1)
              .setScale(height / tree.bounds.height)
              .setFlipX(flip)
              .setTint(palette.foliage)
              .setAlpha(id === 'marsh' ? 0.55 : 0.68)
              .setDepth(4),
          ),
          phase: index,
          x,
          y: p.y,
        });
      }
      // Tiny authored pixel sprigs: sparse, static and always behind combat sprites.
      const ground = keep(scene.add.graphics().setDepth(6));
      vegetation.push({ object: ground, phase: index * 0.7, x: p.x + p.width / 2, y: p.y });
      const spacing = id === 'marsh' ? 92 : id === 'citadel' ? 170 : 120;
      for (let n = 0, x = 40 + (index % 3) * 15; x < p.width - 36; x += spacing, n++) {
        const y = p.y - 1,
          px = p.x + x,
          h = 3 + ((index + n) % 4);
        ground.lineStyle(1, id === 'citadel' ? 0x637566 : 0x7c9e68, 0.72);
        ground
          .lineBetween(px, y, px - 3, y - h)
          .lineBetween(px, y, px + 1, y - h - 2)
          .lineBetween(px, y, px + 4, y - h + 1);
        // Broken moss accents leave most stone and all landing edges exposed.
        if ((n + index) % 2 === 0) {
          ground.fillStyle(0x879c6b, 0.6);
          ground.fillRect(px - 5, p.y, 9, 1);
          ground.fillRect(px - 2, p.y + 2, 3, 2);
        }
        if ((n + index) % (id === 'citadel' ? 5 : 3) === 0) {
          ground.fillStyle(id === 'marsh' ? 0xaaa0d0 : 0xc39be8, 0.8);
          ground.fillRect(px + 10, y - 4, 2, 2);
          ground.fillRect(px + 8, y - 3, 2, 2);
          ground.fillRect(px + 12, y - 3, 2, 2);
          ground.fillStyle(0xe4c8ae, 0.85);
          ground.fillRect(px + 10, y - 2, 1, 1);
        }
      }
      const pillar = profile.props.find((prop) => prop.role === 'pillar');
      if (pillar && p.width >= 416 && index % 3 === 0)
        for (let row = 0; row < 2; row++)
          keep(
            scene.add
              .image(p.x + p.width - 135, p.y - row * 32, key(pillar.file))
              .setOrigin(0.5, 1)
              .setScale(pillar.scale)
              .setAlpha(0.8)
              .setTint(palette.stone)
              .setDepth(5),
          );
      const lamp = profile.props.find((prop) => prop.role === 'lamp');
      if (lamp && p.route === 'main')
        keep(
          scene.add
            .image(p.x + 90, p.y, key(lamp.file))
            .setOrigin(lamp.origin?.x ?? 0.5, lamp.origin?.y ?? 1)
            .setScale(lamp.scale)
            .setTint(0xe5c1ff)
            .setAlpha(lamp.alpha)
            .setDepth(6),
        );
    }
    // Keep the actual reviewed crystal/rune strips and their native frame order.
    if (profile.animation)
      for (const runeId of ['WR', 'ER', 'CR']) {
        const p = PLATFORMS.find((p) => p.id === runeId)!;
        runes.push(
          keep(
            scene.add
              .sprite(p.x + p.width * 0.5, p.y - 12, key(profile.animation.file), 0)
              .setScale(profile.animation.scale ?? 1.5)
              .setDepth(6)
              .setAlpha(0.85),
          ),
        );
      }
  }
  function animate(dt: number, reduced: boolean) {
    architecture.animate();
    const camera = scene.cameras.main,
      view = camera.worldView,
      w = scene.scale.width / camera.zoom,
      h = scene.scale.height / camera.zoom;
    // The painted sky moves uniformly with the camera beneath the thinner atmosphere layers.
    const scale = Math.max(
      (w + 420) / RIFT_ART['moon-sky'].width,
      (h + 100) / RIFT_ART['moon-sky'].height,
    );
    parallax = view.x * 0.06;
    sky
      .setScale(scale)
      .setPosition(
        view.x + (w - RIFT_ART['moon-sky'].width * scale) / 2 - parallax + 60,
        view.y + (h - RIFT_ART['moon-sky'].height * scale) * 0.28,
      );
    for (const g of groves) {
      const period = w + 600,
        x = (((g.offset - view.x * g.factor) % period) + period) % period;
      g.image.setPosition(
        view.x + x - 300,
        view.y + h * (g.row ? 0.94 : 0.76) - view.y * g.factor * 0.12,
      );
    }
    for (const { container, p } of chunks)
      container.setVisible(
        p.x + p.width > view.x - 250 &&
          p.x < view.x + w + 250 &&
          p.y > view.y - 260 &&
          p.y < view.y + h + 250,
      );
    if (!reduced) clock += Math.min(dt, 50);
    const gust = 1 + Math.pow(Math.max(0, Math.sin(clock / 7900)), 8) * 1.5;
    for (const v of vegetation) {
      const nearby =
        living.reaction.age < 500 &&
        Math.hypot(v.x - living.reaction.x, v.y - living.reaction.y) < 180;
      const sway = reduced ? 0 : Math.sin(clock / 1600 + v.phase) * gust * (nearby ? 1.7 : 1);
      if (v.object.type === 'Image') v.object.setRotation(sway * 0.007);
      else v.object.x = sway * 0.6;
    }
    for (let i = 0; i < groves.length; i++)
      groves[i].image.setRotation(
        reduced ? 0 : Math.sin(clock / (2400 + i * 70) + i) * 0.006 * gust,
      );
    living.update(dt, reduced, remote ?? model.states, worldTime, sky);
    atmosphere.animate(dt, clock, reduced, sky);
    const animation = ENVIRONMENTS[theme].animation;
    if (animation)
      for (const rune of runes) {
        rune.setFrame(reduced ? 0 : Math.floor((clock * animation.fps) / 1000) % animation.frames);
        const near =
          living.reaction.age < 550 &&
          Math.hypot(rune.x - living.reaction.x, rune.y - living.reaction.y) < 170;
        if (near) rune.setTint(living.reaction.color).setAlpha(1);
        else rune.clearTint().setAlpha(0.85);
      }
  }
  scene.events.once('shutdown', () => {
    living?.destroy();
    architecture?.destroy();
    atmosphere?.destroy();
  });
  rebuild(initial);
  return {
    animate,
    get collisionState() {
      return model;
    },
    resetLiving() {
      model = new LivingState(theme);
      remote = null;
      worldTime = 0;
      living.reset();
    },
    react(x: number, y: number, key: string, mage: MageId) {
      living.react(x, y, key, mage);
    },
    observeCombat(
      owner: string,
      c: CharacterCombat,
      signature: Signatures,
      walls: readonly Box[] = [],
    ) {
      worldTime = c.timeMs;
      for (const t of c.traces) model.trace(owner, c.mage, t, worldTime);
      for (const f of c.impacts) {
        model.react(owner, c.mage, f, 'impact:' + f.id, worldTime);
        living.react(f.x, f.y, owner + ':impact:' + f.id, c.mage);
      }
      for (const f of signature.effects) {
        model.react(
          owner,
          c.mage,
          f,
          'ability:' + f.id,
          worldTime,
          isGroundImpact(f) ? c.profile.areaRadius : 110,
          isGroundImpact(f),
          walls,
        );
        living.react(f.x, f.y, owner + ':ability:' + f.id, c.mage);
      }
    },
    useSnapshot(states: readonly PropState[], now: number) {
      remote = states;
      worldTime = now;
    },
    get livingState() {
      return remote ?? model.states;
    },
    get livingMetrics() {
      const air = atmosphere.metrics;
      return { ...living.metrics, fogX: air.fogX, mistAlpha: air.mistAlpha, mistLayers: air.wisps };
    },
    get atmosphereMetrics() {
      return atmosphere.metrics;
    },
    get reaction() {
      return living.reaction;
    },
    get windClock() {
      return clock;
    },
    setTheme: (id: MapId) => {
      if (id !== theme) rebuild(id);
    },
    get objectCount() {
      return (
        objects.length +
        architecture.count +
        living.objectCount +
        atmosphere.objectCount +
        chunks.reduce((sum, c) => sum + c.container.length, 0)
      );
    },
    get parallaxX() {
      return parallax;
    },
    get mapId() {
      return theme;
    },
  };
}
