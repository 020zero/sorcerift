import type Phaser from 'phaser';
import { arenaFor } from './config';
import type { MapId } from './maps';
import { envTexture } from './environmentAssets';
import { riftTexture, RIFT_ART } from './riftArt';
import {
  MASONRY,
  noise,
  polygon,
  sceneryTexture,
  stonework,
  type MasonryPalette,
  type Point,
} from './masonryArt';

type Landmark = ReturnType<typeof arenaFor>['landmarks'][number];
type Opening = { x: number; top: number; width: number; bottom: number };
const margin = 30;

function archPath(o: Opening, pointed: boolean): Point[] {
  const { x, top, width, bottom } = o,
    rise = Math.min(width * (pointed ? 0.8 : 0.5), (bottom - top) * 0.61);
  const points: Point[] = [];
  for (let i = 0; i <= 12; i++) {
    const angle = Math.PI - (i / 12) * Math.PI;
    const lateral = Math.abs(Math.cos(angle)),
      shape = pointed ? 1 - 0.67 * lateral - 0.33 * lateral ** 3 : Math.sin(angle);
    points.push([x + width / 2 + (Math.cos(angle) * width) / 2, top + rise * (1 - shape)]);
  }
  return [[x, bottom], ...points, [x + width, bottom]];
}

function archRing(c: CanvasRenderingContext2D, o: Opening, p: MasonryPalette, pointed: boolean) {
  const rim = archPath(o, pointed);
  const outer = archPath(
    { x: o.x - 5, top: o.top - 7, width: o.width + 10, bottom: o.bottom },
    pointed,
  );
  polygon(c, outer, p.dark);
  for (let i = 1; i < rim.length; i++) {
    const color = i % 4 === 0 ? p.light : i % 3 ? p.blocks[4] : p.blocks[2];
    polygon(c, [rim[i - 1], outer[i - 1], outer[i], rim[i]], color);
    if (i > 1 && i < rim.length - 1) {
      c.fillStyle = p.mortar;
      c.fillRect(Math.round(outer[i][0]), Math.round(outer[i][1]), 2, 2);
    }
  }
  c.globalCompositeOperation = 'destination-out';
  polygon(c, rim, '#000');
  c.globalCompositeOperation = 'source-over';
}

function medallion(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  p: MasonryPalette,
  glowing: boolean,
) {
  polygon(
    c,
    [
      [x - 10, y],
      [x, y - 12],
      [x + 10, y],
      [x, y + 12],
    ],
    p.dark,
  );
  polygon(
    c,
    [
      [x - 7, y],
      [x, y - 9],
      [x + 7, y],
      [x, y + 9],
    ],
    p.light,
  );
  polygon(
    c,
    [
      [x - 5, y],
      [x, y - 7],
      [x + 5, y],
      [x, y + 7],
    ],
    p.mortar,
  );
  polygon(
    c,
    [
      [x - 2, y],
      [x, y - 5],
      [x + 2, y],
      [x, y + 5],
    ],
    glowing ? p.inlay : p.accent,
  );
  if (glowing) {
    c.fillStyle = p.inlay;
    c.fillRect(x - 1, y - 8, 2, 2);
    c.fillRect(x - 1, y + 6, 2, 2);
  }
}

function ruins(c: CanvasRenderingContext2D, w: number, h: number, l: Landmark, map: MapId) {
  const p = MASONRY[map],
    left = margin / 2,
    right = w - margin / 2,
    base = h - margin / 4;
  const underground = l.kind === 'arcade' || l.kind === 'crypt';
  const shrine = l.kind === 'chapel' || l.kind === 'shrine' || l.kind === 'cathedral';
  const bastion = l.kind === 'battlement';
  const gothic = map === 'citadel';
  const crown = shrine ? 47 : 32;
  const seed = l.x + l.y + map.length * 53;
  const bays =
    l.kind === 'cathedral'
      ? 5
      : shrine
        ? 3
        : Math.max(2, Math.round(l.width / (underground ? 245 : 205)));
  const span = (right - left) / bays;

  // Break the silhouette before laying the wall so damage opens onto real sky.
  const skyline: Point[] = [
    [left, base],
    [left, crown + 18],
    [left + 7, crown + 18],
    [left + 7, crown],
  ];
  for (let i = 0; i < bays; i++) {
    const x = left + i * span,
      end = x + span;
    const top = crown + (!shrine && !underground ? Math.round(noise(seed + i * 131) * 23) : 4);
    if (bastion || underground) {
      skyline.push(
        [x, top + 16],
        [x + 10, top + 16],
        [x + 10, top],
        [x + span * 0.46, top],
        [x + span * 0.46, top + 12],
        [end, top + 12],
      );
    } else if (shrine && i === Math.floor(bays / 2)) {
      skyline.push(
        [x, top + 8],
        [x + span * 0.2, top + 8],
        [x + span * 0.47, 14],
        [x + span * 0.56, 18],
        [x + span * 0.58, 28],
        [x + span * 0.71, 28],
        [end, top + 8],
      );
    } else {
      skyline.push(
        [x, top + 14],
        [x + 10, top + 14],
        [x + 10, top - 5],
        [x + span * 0.5, top - 5],
        [x + span * 0.5, top + 4],
        [x + span * 0.76, top + 4],
        [x + span * 0.76, top + 11],
        [end, top + 11],
      );
    }
  }
  skyline.push([right, base]);
  c.save();
  polygon(c, skyline, p.mortar);
  c.clip();
  stonework(c, w, h, p, seed, 14, gothic ? 28 : 34);
  for (let i = 0; i < bays; i++) {
    const x = Math.round(left + i * span + 2);
    c.fillStyle = p.dark;
    c.fillRect(x, crown + 7, 10, base - crown);
    c.fillStyle = p.blocks[3];
    c.fillRect(x + 2, crown + 7, 5, base - crown);
    c.fillStyle = p.light;
    for (let y = crown + 12; y < base - 12; y += 22) c.fillRect(x + 1, y, 6, 1);
    c.fillStyle = p.dark;
    c.fillRect(x - 2, base - 12, 14, 10);
    c.fillStyle = p.light;
    c.fillRect(x - 2, base - 12, 14, 2);
  }
  const band = shrine ? crown + 21 : underground ? crown + 19 : crown + 31;
  c.fillStyle = p.dark;
  c.fillRect(left, band, w - margin, 8);
  c.fillStyle = p.light;
  c.fillRect(left, band, w - margin, 2);
  c.fillStyle = p.accent;
  for (let x = left + 8; x < right - 6; x += 13) c.fillRect(x, band + 4, 6, 1);
  c.restore();

  for (let i = 0; i < bays; i++) {
    const x = left + span * i,
      center = Math.round(x + span / 2);
    const lowerTop = shrine
      ? crown + 48
      : underground
        ? crown + 34
        : Math.round(base - (h - crown) * 0.55);
    const edge = bastion ? 12 : gothic ? span * 0.23 : span * 0.17;
    archRing(
      c,
      {
        x: x + edge,
        top: lowerTop + (i % 3 === 1 ? 0 : 5),
        width: span - edge * 2,
        bottom: base + 2,
      },
      p,
      gothic || shrine,
    );
    if (
      !shrine &&
      !underground &&
      !bastion &&
      lowerTop > crown + 72 &&
      (i !== bays - 1 || gothic)
    ) {
      const opening = span * (gothic ? 0.3 : 0.43);
      archRing(
        c,
        { x: center - opening / 2, top: crown + 55, width: opening, bottom: lowerTop - 14 },
        p,
        gothic,
      );
    }
    if (i === Math.floor(bays / 2))
      medallion(c, center, Math.round(shrine ? 37 : lowerTop - 16), p, true);
    for (let j = 0; j < 4; j++) {
      const vineX = Math.round(x + 6 + j * 2),
        vy = Math.round(band + 7 + j * 3);
      if (noise(seed + i * 19 + j * 57) > (map === 'marsh' ? 0.17 : 0.62)) {
        c.fillStyle = p.vine;
        c.fillRect(vineX, vy, 1, 8 + j * 2);
        c.fillRect(vineX - 2, vy + 4, 3, 2);
        c.fillRect(vineX + 1, vy + 9, 3, 1);
      }
    }
  }
  // Flanking jambs and surviving wall footings are darker than the walkable cap.
  for (const x of [left - 4, right - 8]) {
    polygon(
      c,
      [
        [x, base],
        [x, base - 20],
        [x + 4, base - 27],
        [x + 15, base - 27],
        [x + 15, base],
      ],
      p.dark,
    );
    c.fillStyle = p.light;
    c.fillRect(x + 2, base - 19, 10, 2);
  }
}

function roots(c: CanvasRenderingContext2D, w: number, h: number, l: Landmark, p: MasonryPalette) {
  const tree = l.kind === 'ancient-tree',
    count = tree ? 9 : 11,
    bottom = h - margin / 4;
  for (let i = 0; i < count; i++) {
    const seed = l.x + i * 157,
      lean = i % 2 ? -1 : 1;
    const tip = tree ? w * (0.09 + i * 0.089) : w * (0.06 + i * 0.086);
    const trunk = tree ? w * (0.4 + lean * 0.046) : tip + lean * (42 + noise(seed + 43) * 44);
    const top = tree ? bottom - 53 - noise(seed + 9) * 28 : 31 + noise(seed + 9) * 36;
    const thick = (tree ? 11 : 15) + noise(seed + 181) * 8,
      ledge = bottom - 5 + noise(seed + 71) * 4;
    const upper: Point[] = [],
      lower: Point[] = [],
      grain: Point[] = [],
      grainDark: Point[] = [];
    for (let step = 0; step <= 10; step++) {
      const t = step / 10,
        spread = t * t * (3 - 2 * t),
        curve = Math.sin(t * Math.PI) * Math.sin(t * 6 + i) * 17;
      const x = trunk + (tip - trunk) * spread + curve * lean,
        y = top + (ledge - top) * (1 - (1 - t) ** 1.46);
      const radius = Math.max(1.1, thick * (1 - t) ** 0.72);
      upper.push([x - radius, y]);
      lower.push([x + radius, y]);
      grain.push([x - radius * 0.66, y + 1]);
      grainDark.push([x + radius * 0.32, y - 1]);
    }
    polygon(c, [...upper, ...lower.slice().reverse()], p.dark);
    polygon(c, [...upper.slice(1), ...grainDark.slice(1).reverse()], p.blocks[i % p.blocks.length]);
    polygon(c, [...grain.slice(2, -1), ...upper.slice(2, -1).reverse()], p.light);
    for (let k = 3; k < 9; k += 2) {
      const [x, y] = upper[k],
        cluster = 3 + Math.round(noise(seed + k * 67) * 7);
      c.fillStyle = p.vine;
      c.fillRect(Math.round(x), Math.round(y), cluster, 2);
      c.fillRect(Math.round(x + cluster - 3), Math.round(y + 2), 3, 2);
    }
  }
}

function monolith(c: CanvasRenderingContext2D, w: number, h: number, p: MasonryPalette) {
  const middle = Math.round(w * 0.49),
    base = h - margin / 4;
  const silhouette: Point[] = [
    [middle - 39, base],
    [middle - 33, base - 56],
    [middle - 18, 23],
    [middle - 7, 19],
    [middle + 18, 21],
    [middle + 25, 30],
    [middle + 35, base - 24],
    [middle + 40, base],
  ];
  polygon(c, silhouette, p.mortar);
  c.save();
  c.clip();
  stonework(c, w, h, p, 133, 19, 32);
  c.restore();
  polygon(
    c,
    [
      [middle + 18, 21],
      [middle + 25, 30],
      [middle + 35, base - 24],
      [middle + 40, base],
      [middle + 23, base],
    ],
    p.dark,
  );
  medallion(c, middle, Math.round(base * 0.49), p, true);
  c.fillStyle = p.inlay;
  c.fillRect(middle - 1, Math.round(base * 0.66), 2, 5);
}

// Separate gameplay and architecture systems share only landmark/world coordinates.
export function makeArchitecture(scene: Phaser.Scene, map: MapId) {
  const objects: Phaser.GameObjects.Image[] = [];
  const p = MASONRY[map];
  for (const landmark of arenaFor(map).landmarks) {
    const { x, y, width, height, kind } = landmark,
      lower = kind === 'arcade' || kind === 'crypt' || kind === 'root-tunnel';
    const drawnHeight = lower ? height - 72 : height;
    const key = sceneryTexture(
      scene,
      'ruin:' + map + ':' + kind,
      width + margin,
      drawnHeight + margin,
      (c, w, h) => {
        if (kind === 'ancient-tree' || kind === 'root-tunnel') roots(c, w, h, landmark, p);
        else if (kind === 'rune-stone') monolith(c, w, h, p);
        else ruins(c, w, h, landmark, map);
      },
    );
    if (kind === 'ancient-tree') {
      const tree = RIFT_ART['blossom-tree'],
        root = (tree.rootX - tree.bounds.x) / tree.bounds.width;
      objects.push(
        scene.add
          .image(x + width * 0.43, y - 26, riftTexture('blossom-tree'), 'trim')
          .setOrigin(root, 1)
          .setScale((height * 0.95) / tree.bounds.height)
          .setTint(0x779c91)
          .setAlpha(0.54)
          .setDepth(0.8),
      );
    }
    if (kind === 'cathedral' || kind === 'gothic-tower') {
      const file = kind === 'cathedral' ? 'church.png' : 'house.png';
      const texture = envTexture(map, file),
        source = scene.textures.get(texture).getSourceImage();
      const scale = Math.min((width * 0.83) / source.width, (height * 0.91) / source.height);
      objects.push(
        scene.add
          .image(x + width * 0.51, y - 26, texture)
          .setOrigin(0.5, 1)
          .setScale(scale)
          .setTint(0x8d83b5)
          .setAlpha(0.42)
          .setDepth(1.8),
      );
    }
    objects.push(
      scene.add
        .image(x - margin / 2, lower ? y + 72 - margin / 2 : y - height - margin / 2, key)
        .setOrigin(0)
        .setDisplaySize(width + margin, drawnHeight + margin)
        .setDepth(2)
        .setAlpha(lower ? 0.79 : 0.89),
    );
  }
  return {
    animate() {
      const v = scene.cameras.main.worldView;
      for (const item of objects) {
        const left = item.x - item.displayOriginX * item.scaleX,
          top = item.y - item.displayOriginY * item.scaleY;
        item.setVisible(
          left + item.displayWidth > v.x - 80 &&
            left < v.right + 80 &&
            top + item.displayHeight > v.y - 80 &&
            top < v.bottom + 80,
        );
      }
    },
    destroy() {
      for (const object of objects) object.destroy();
    },
    get count() {
      return objects.length;
    },
  };
}
