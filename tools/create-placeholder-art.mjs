// Fills in stand-ins for the licensed art that this repository cannot redistribute, so a fresh
// clone runs. Existing files are never overwritten, and `npm run assets:local` replaces these
// stand-ins with the originals. Characters are recoloured from the CC0 Wizard sheets by LuizMelo;
// everything else is drawn here.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root));
const { files } = JSON.parse(read('local-assets.json'));
const { characters } = JSON.parse(read('public/art/mages/manifest.json'));
const wizard = characters.find((mage) => mage.id === 'wizard');

const image = (width, height) => ({ width, height, data: Buffer.alloc(width * height * 4) });

function decode(png) {
  const result = image(png.readUInt32BE(16), png.readUInt32BE(20));
  if (png.readUInt16BE(24) !== 0x0806 || png[28]) throw new Error('Expected 8-bit RGBA PNG');
  const parts = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at))
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT')
      parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  const raw = inflateSync(Buffer.concat(parts));
  const stride = result.width * 4;
  const { data } = result;
  for (let y = 0; y < result.height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? data[y * stride + x - 4] : 0;
      const up = y ? data[(y - 1) * stride + x] : 0;
      const corner = x >= 4 && y ? data[(y - 1) * stride + x - 4] : 0;
      const guess = left + up - corner;
      const [a, b, c] = [left, up, corner].map((v) => Math.abs(guess - v));
      const paeth = a <= b && a <= c ? left : b <= c ? up : corner;
      const add = [0, left, up, (left + up) >> 1, paeth][filter];
      data[y * stride + x] = raw[y * (stride + 1) + 1 + x] + add;
    }
  }
  return result;
}

function encode({ width, height, data }) {
  const chunk = (type, body) => {
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length);
    out.write(type, 4, 'latin1');
    body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, body.length + 8)), body.length + 8);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8);
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++)
    data.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// paint(u, v, x, y) gets cell coordinates from 0 to 1 and returns [r, g, b, a] or nothing.
function draw(width, height, paint, frames = 1) {
  const result = image(width, height);
  const cell = width / frames;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const frame = Math.floor(x / cell);
      const colour = paint(((x % cell) + 0.5) / cell, (y + 0.5) / height, x % cell, y, frame);
      if (colour) result.data.set(colour, (y * width + x) * 4);
    }
  return result;
}

const PALETTE = {
  wanderer: { cloth: [70, 150, 120], spell: [150, 235, 200] },
  fire: { cloth: [205, 85, 45], spell: [255, 160, 70] },
  lightning: { cloth: [70, 120, 215], spell: [150, 210, 255] },
};

// The Wizard clip that best matches each licensed sheet.
const CLIPS = { Idle: 'Idle', Run: 'Run', Jump: 'Jump', Hurt: 'Hit', Dead: 'Death' };
const sheets = new Map();
function wizardSheet(name) {
  if (!sheets.has(name)) sheets.set(name, decode(read(`public/art/mages/wizard/${name}.png`)));
  return sheets.get(name);
}

function character(mage, file, width, height) {
  const source = wizardSheet(CLIPS[basename(file, '.png')] ?? 'Attack2');
  const { width: cellWidth, origin, scale } = wizard.art;
  const frames = width / mage.art.width;
  const sourceFrames = source.width / cellWidth;
  const { cloth } = PALETTE[mage.id];
  const paint = (_u, _v, x, y, frame) => {
    const from = Math.min(sourceFrames - 1, Math.floor((frame * sourceFrames) / frames));
    const sx = Math.floor((x - mage.art.origin.x) / scale + origin.x);
    const sy = Math.floor((y - mage.art.origin.y) / scale + origin.y);
    if (sx < 0 || sx >= cellWidth || sy < 0 || sy >= source.height) return;
    const at = (sy * source.width + from * cellWidth + sx) * 4;
    const [r, g, b, a] = source.data.subarray(at, at + 4);
    if (!a) return;
    // Recolour only the purple robe; keep skin, hair and outlines.
    if (b <= g + 18 || r <= g) return [r, g, b, a];
    const light = (Math.max(r, b) / 255) * 1.35;
    return [...cloth.map((v) => Math.min(255, v * light)), a];
  };
  return draw(width, height, paint, frames);
}

function spell(mage, width, height, frames) {
  const { spell: colour } = PALETTE[mage.id];
  const paint = (u, v, _x, _y, frame) => {
    const aspect = height / (width / frames);
    const distance = Math.hypot(u - 0.5, (v - 0.5) * aspect) * 2;
    const radius = 0.3 + 0.25 * (frame / frames);
    if (distance > radius) return;
    return distance < radius * 0.45 ? [255, 255, 255, 255] : [...colour, 200];
  };
  return draw(width, height, paint, frames);
}

const rune = (width, height) => {
  const paint = (u, v) => {
    const distance = Math.hypot(u - 0.5, v - 0.5) * 2;
    const ring = Math.abs(distance - 0.9) < 0.05 || Math.abs(distance - 0.6) < 0.035;
    if (ring) return [205, 150, 255, 230];
    if (distance < 0.9) return [120, 70, 190, 60];
  };
  return draw(width, height, paint, width / 128);
};

const gem = (width, height, frames) =>
  draw(
    width,
    height,
    (u, v) => {
      if (Math.abs(u - 0.5) * 2 + Math.abs(v - 0.5) * 2 > 0.85) return;
      return u < 0.5 ? [200, 150, 250, 255] : [130, 90, 200, 255];
    },
    frames,
  );

const block = (width, height, [r, g, b]) =>
  draw(width, height, (_u, _v, x, y) => {
    const row = Math.floor(y / 12);
    const edge = y < 3 || y % 12 === 11 || (x + (row % 2) * 12) % 24 === 23;
    const shade = y < 3 ? 1.45 : edge ? 0.6 : 1;
    return [r * shade, g * shade, b * shade, 255];
  });

const foliage = (width, height, trunk) =>
  draw(width, height, (u, v) => {
    if (trunk && v > 0.5 && Math.abs(u - 0.5) < 0.06) return [84, 62, 92, 255];
    const y = trunk ? v / 0.65 : v;
    const wobble = 0.86 + 0.14 * Math.sin(u * 31) * Math.sin(y * 23);
    if (Math.hypot(u - 0.5, y - 0.5) * 2 < wobble) return [128, 88, 170, 255];
  });

const sky = (width, height) =>
  draw(width, height, (_u, v) => [44 + 70 * v, 38 + 50 * v, 92 + 70 * v, 255]);

function standIn({ path, width, height }) {
  const name = basename(path);
  const mage = characters.find((c) => path.startsWith(`public/art/mages/${c.id}/`));
  if (mage) {
    const effect = [mage.animations.projectile, mage.animations.impact].find((a) =>
      a.path.endsWith('/' + name),
    );
    if (effect) return spell(mage, width, height, effect.sheetFrames);
    return character(mage, name, width, height);
  }
  const tone = path.includes('marsh') ? [70, 92, 98] : [92, 80, 118];
  if (/signatures\/rune-/.test(path)) return rune(width, height);
  if (/crystal/.test(name)) return gem(width, height, Math.max(1, Math.round(width / 64)));
  if (name === 'rune.png') return gem(width, height, 4);
  if (/arena-cards|preview|Sky|background-1/.test(path)) return sky(width, height);
  // Extra backdrop layers sit in front of the sky, so they stay clear.
  if (/background-|Clouds|Flora/.test(name)) return image(width, height);
  if (/bush/.test(name)) return foliage(width, height, false);
  if (/tree|willow/.test(name)) return foliage(width, height, true);
  return block(width, height, tone);
}

let created = 0;
for (const file of files) {
  const target = fileURLToPath(new URL(file.path, root));
  if (existsSync(target)) continue;
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, encode(standIn(file)));
  created++;
}
console.log(
  created
    ? `Created ${created} stand-in images. Restore the originals with npm run assets:local.`
    : 'All art files are already present.',
);
