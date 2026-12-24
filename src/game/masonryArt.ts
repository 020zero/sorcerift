import type Phaser from 'phaser';
import type { MapId } from './maps';

export const MASONRY = {
  skywood: {
    mortar: '#29243b',
    blocks: ['#453c59', '#4b405b', '#534562', '#514663', '#554b68'],
    light: '#84718a',
    dark: '#322a44',
    accent: '#b59a83',
    inlay: '#aba0dc',
    vine: '#65744f',
  },
  marsh: {
    mortar: '#243337',
    blocks: ['#38464a', '#3f5050', '#44544f', '#46564e', '#495952'],
    light: '#718477',
    dark: '#2b3b3b',
    accent: '#9b9d72',
    inlay: '#8bbca9',
    vine: '#71824d',
  },
  citadel: {
    mortar: '#201e34',
    blocks: ['#332d43', '#3c3149', '#40354e', '#473850', '#41384f'],
    light: '#716079',
    dark: '#2a243a',
    accent: '#997487',
    inlay: '#9688be',
    vine: '#526c61',
  },
} as const;

export type MasonryPalette = (typeof MASONRY)[MapId];
export type Point = readonly [number, number];

export function polygon(c: CanvasRenderingContext2D, points: readonly Point[], color: string) {
  c.beginPath();
  for (const [i, [x, y]] of points.entries()) {
    if (i === 0) c.moveTo(Math.round(x), Math.round(y));
    else c.lineTo(Math.round(x), Math.round(y));
  }
  c.closePath();
  c.fillStyle = color;
  c.fill();
}

export function noise(n: number) {
  const v = Math.imul((n ^ (n >>> 16)) >>> 0, 0x45d9f3b);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
}

// Static masonry is painted at half world resolution and shared for the life of the game.
export function sceneryTexture(
  scene: Phaser.Scene,
  key: string,
  w: number,
  h: number,
  paint: (c: CanvasRenderingContext2D, width: number, height: number) => void,
) {
  if (!scene.textures.exists(key)) {
    const texture = scene.textures.createCanvas(key, Math.ceil(w / 2), Math.ceil(h / 2))!;
    paint(texture.context, texture.width, texture.height);
    texture.refresh();
  }
  return key;
}

export function stonework(
  c: CanvasRenderingContext2D,
  width: number,
  height: number,
  p: MasonryPalette,
  seed: number,
  course = 13,
  block = 32,
) {
  c.fillStyle = p.mortar;
  c.fillRect(0, 0, width, height);
  for (let row = 0, y = 1; y < height; y += course, row++) {
    for (
      let column = 0, x = 1 - (row % 2) * Math.round(block * 0.52);
      x < width;
      x += block, column++
    ) {
      const n = seed + row * 401 + column * 17,
        j = Math.round(noise(n + 49) * 5);
      const left = x + j - 2,
        right = x + block - 2 + j,
        top = y + Math.round(noise(n + 901) * 2);
      const tone = p.blocks[Math.floor(noise(n) * p.blocks.length)];
      polygon(
        c,
        [
          [left, top + 2],
          [left + 3, top],
          [right - 4, top],
          [right, top + 3],
          [right - 1, y + course - 3],
          [right - 5, y + course - 1],
          [left + 2, y + course - 2],
        ],
        tone,
      );
      c.fillStyle = p.light;
      c.globalAlpha = 0.45;
      c.fillRect(left + 3, top + 1, block - 12, 1);
      c.fillRect(left + 2, top + 3, 1, course - 7);
      c.globalAlpha = 0.65;
      c.fillStyle = p.dark;
      c.fillRect(left + 4, y + course - 4, block - 10, 2);
      c.fillRect(right - 4, top + 4, 2, course - 8);
      c.globalAlpha = 1;
      for (let k = 0; k < 3; k++) {
        const grain = seed + n * 13 + k * 211;
        c.fillStyle = k % 2 ? p.dark : p.light;
        c.globalAlpha = 0.24 + noise(grain + 33) * 0.26;
        c.fillRect(
          left + 3 + Math.round(noise(grain) * Math.max(4, block - 13)),
          top + 3 + Math.round(noise(grain + 47) * Math.max(3, course - 7)),
          2 + Math.round(noise(grain + 14) * 5),
          1,
        );
      }
      c.globalAlpha = 1;
      if (noise(n + 881) > 0.67)
        polygon(
          c,
          [
            [left + 7, top + 2],
            [left + 11, top + 5],
            [left + 10, top + 7],
            [left + 15, y + course - 2],
            [left + 10, top + 8],
            [left + 9, top + 5],
          ],
          p.dark,
        );
    }
  }
}

export function floorFascia(
  scene: Phaser.Scene,
  map: MapId,
  id: string,
  width: number,
  height: number,
  seed: number,
) {
  const key = sceneryTexture(scene, 'fascia:' + map + ':' + id, width, height, (c, w, h) => {
    const p = MASONRY[map];
    stonework(c, w, h, p, seed, 11, 29);
    c.fillStyle = p.dark;
    c.fillRect(0, 1, w, 2);
    c.fillStyle = p.light;
    c.fillRect(0, 3, w, 1);
    c.fillStyle = p.mortar;
    c.fillRect(0, h - 2, w, 2);
    for (let x = 10; x < w - 14; x += 31 + Math.floor(noise(x + seed) * 29)) {
      if (map === 'citadel' && noise(x + 99) < 0.6) continue;
      const run = 6 + Math.floor(noise(x + seed + 321) * 12);
      polygon(
        c,
        [
          [x, 4],
          [x + run, 4],
          [x + run - 3, 6],
          [x + 5, 6],
          [x + 2, 8],
          [x, 7],
        ],
        p.vine,
      );
      c.fillStyle = p.accent;
      c.fillRect(x + 1, 4, 2, 1);
    }
  });
  return scene.add.image(0, 0, key).setOrigin(0).setDisplaySize(width, height);
}

export function organicFascia(
  scene: Phaser.Scene,
  id: string,
  width: number,
  height: number,
  material: 'earth' | 'root' | 'wood',
  seed: number,
) {
  const key = sceneryTexture(scene, 'fascia:marsh:' + id, width, height, (c, w, h) => {
    const earth = material === 'earth',
      wood = material === 'wood';
    c.fillStyle = earth ? '#393138' : wood ? '#51404a' : '#3a4842';
    c.fillRect(0, 0, w, h);
    for (let i = 0, x = 3; x < w - 5; x += 17 + Math.round(noise(seed + i * 113) * 22), i++) {
      const n = seed + i * 277;
      if (earth) {
        for (let y = 15; y < h; y += 8) {
          const sx = x + Math.round(noise(n + y) * 12) - 4;
          c.fillStyle = y % 3 ? '#555146' : '#67634d';
          c.fillRect(sx, y, 3 + Math.round(noise(n + y + 17) * 8), 1);
          c.fillStyle = '#2d3034';
          c.fillRect(sx + 2, y + 2, 5, 2);
        }
      } else if (wood) {
        c.fillStyle = i % 3 ? '#654f53' : '#786063';
        c.fillRect(x, 2, 15, h - 3);
        c.fillStyle = '#342d3b';
        c.fillRect(x + 13, 4, 2, h - 5);
        c.fillStyle = '#997d73';
        c.fillRect(x + 2, 4, 6, 1);
      } else {
        const reach = 16 + Math.floor(noise(n + 19) * 23);
        polygon(
          c,
          [
            [x, 3],
            [x + reach, 3],
            [x + reach - 7, 6],
            [x + 8, 7],
            [x + 5, 11],
            [x, 13],
          ],
          i % 3 ? '#66745b' : '#768265',
        );
        polygon(
          c,
          [
            [x, 7],
            [x + reach - 5, 6],
            [x + reach - 11, 8],
            [x + 8, 10],
            [x + 6, h],
            [x + 2, h],
          ],
          '#2a3834',
        );
        c.fillStyle = '#879377';
        c.fillRect(x + 5, 4, Math.floor(reach * 0.48), 1);
      }
    }
    c.fillStyle = '#2c3037';
    c.fillRect(0, h - 1, w, 1);
  });
  return scene.add.image(0, 0, key).setOrigin(0).setDisplaySize(width, height);
}
