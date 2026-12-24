import type Phaser from 'phaser';
import { livingLayout, type PropState } from './livingState';
import type { MapId } from './maps';
import type { MageId } from './characters';
import { tacticsFor } from './tactics';
import { platformsFor } from './config';
const colors = { wanderer: 0xc69aff, fire: 0xffb060, lightning: 0x8bdfff, wizard: 0xc7a7ff };
// One pooled presentation layer shared by Practice and Online. No physics objects.
export function makeLivingRenderer(scene: Phaser.Scene, map: MapId) {
  const waterfalls = [
    [1040, 270, 12, 175],
    [620, 402, 80, 100],
    [1272, 330, 12, 80],
    [1262, 550, 28, 140],
    [980, 480, 12, 100],
  ];
  const PLATFORMS = platformsFor(map),
    layout = livingLayout(map),
    props = scene.add.graphics().setDepth(8),
    fx = scene.add.graphics().setDepth(9),
    water = scene.add.graphics().setDepth(-7),
    birds = scene.add.graphics().setDepth(-2),
    vines = scene.add.graphics().setDepth(6);
  const mobile = scene.scale.width <= 900 || matchMedia('(pointer: coarse)').matches;
  const pool = Array.from({ length: mobile ? 32 : 64 }, () => ({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    total: 1,
    color: 0xffffff,
    size: 2,
    wood: false,
    dust: false,
  }));
  const recent: string[] = [];
  const reaction = { x: 0, y: 0, at: -10000, age: 10000, color: 0xc69aff };
  const versions = layout.map(() => -1),
    flashes = layout.map(() => -10000);
  let clock = 0,
    accum = 0,
    load = 0,
    lastCombat = -10000,
    reduced = false,
    active = 0,
    frames = 0;
  const anchors = [
    ...tacticsFor(map).bushes.map((b) => ({ x: b.sprites[0].x, y: b.sprites[0].y })),
    ...layout.filter((p) => p.kind === 'crystal').map((p) => ({ x: p.x + 14, y: p.y + 42 })),
  ];
  const fireflies = Array.from({ length: mobile ? 12 : 20 }, (_, i) => {
    const a = anchors[i % anchors.length];
    return {
      x: a.x + ((i % 3) - 1) * 18,
      y: a.y - 24 - (i % 3) * 7,
      phase: i * 2.399,
      color: [0xf1d990, 0xcba3ff, 0x8ce5e9][i % 3],
    };
  });
  let visibleFireflies = 0,
    flyX = 0,
    flyY = 0,
    flyGlow = 0;

  function emit(x: number, y: number, color: number, count: number, wood = false, dust = false) {
    for (let i = 0; i < count; i++) {
      const p = pool.find((p) => p.life <= 0);
      if (!p) break;
      const a = i * 2.399 + clock * 0.01,
        speed = wood ? 35 + i * 6 : 14 + i * 3;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(a) * speed;
      p.vy = -Math.abs(Math.sin(a) * speed) - 12;
      p.life = p.total = wood ? 700 : 450 + i * 30;
      p.color = color;
      p.wood = wood;
      p.dust = dust;
      p.size = dust ? 4 : wood ? 3 : 2;
    }
  }
  function react(x: number, y: number, key: string, mage: MageId) {
    if (recent.includes(key)) return;
    recent.push(key);
    if (recent.length > 96) recent.shift();
    reaction.x = x;
    reaction.y = y;
    reaction.at = clock;
    reaction.age = 0;
    reaction.color = colors[mage];
    lastCombat = clock;
    if (!reduced) emit(x, y, reaction.color, mobile ? 2 : 4);
  }
  function reset() {
    recent.length = 0;
    reaction.at = -10000;
    clock = accum = 0;
    lastCombat = -10000;
    versions.fill(-1);
    flashes.fill(-10000);
    for (const p of pool) p.life = 0;
    props.clear();
    fx.clear();
    water.clear();
    birds.clear();
  }
  function update(
    dt: number,
    low: boolean,
    states: readonly PropState[],
    now: number,
    sky: { x: number; y: number; scaleX: number },
  ) {
    reduced = low;
    load += (Number(dt > 30) - load) * 0.04;
    clock += Math.min(dt, 50);
    reaction.age = clock - reaction.at;
    accum += dt;
    const step = mobile || load > 0.25 ? 50 : 33;
    if (accum < step) return;
    const delta = Math.min(accum, 100);
    accum = 0;
    frames++;
    const view = scene.cameras.main.worldView,
      w = scene.scale.width / scene.cameras.main.zoom,
      h = scene.scale.height / scene.cameras.main.zoom;
    props.clear();
    fx.clear();
    birds.clear();
    water.clear();
    vines.clear();
    active = 0;
    visibleFireflies = 0;
    for (let i = 0; i < layout.length; i++) {
      const p = layout[i],
        s = states[i]?.id === p.id ? states[i] : undefined,
        hits = s?.hits ?? 0,
        v = s?.v ?? 0,
        broken = !!p.limit && hits >= p.limit,
        visible =
          p.x + p.width > view.x - 80 &&
          p.x < view.right + 80 &&
          p.y + p.height > view.y - 80 &&
          p.y < view.bottom + 80;
      if (v !== versions[i]) {
        if (v > 0 && now - (s?.at ?? 0) < 1200) {
          flashes[i] = clock;
          lastCombat = clock;
          if (visible && !reduced) {
            emit(p.x + 14, p.y + 20, colors[s!.mage], 4);
            if (broken) {
              emit(
                p.x + 14,
                p.y + 20,
                p.kind === 'urn' ? 0xb7a4a1 : 0xb18b62,
                mobile ? 8 : 13,
                true,
              );
              emit(p.x + 14, p.y + 34, 0x9e9baa, 5, false, true);
            }
          }
        }
        versions[i] = v;
      }
      if (!visible || broken) continue;
      const nearby =
        clock - reaction.at < 500 && Math.hypot(p.x + 14 - reaction.x, p.y + 20 - reaction.y) < 120;
      const flashColor = nearby ? reaction.color : colors[s?.mage ?? 'wanderer'];
      const flash = Math.max(nearby ? 0.4 : 0, 1 - (clock - flashes[i]) / 420),
        pulse = reduced ? 0 : (1 + Math.sin(clock / 1600 + i)) * 0.5;
      const x = Math.round(p.x),
        y = Math.round(p.y),
        tone = map === 'citadel' ? 0x6b5065 : map === 'marsh' ? 0x74614e : 0x8a6149;
      if (p.kind === 'crystal') {
        props
          .fillStyle(flashColor, 0.08 + 0.1 * pulse + 0.18 * flash)
          .fillCircle(x + 14, y + 23, 22);
        const tint = p.variant === 0 ? 0xc98df5 : p.variant === 1 ? 0x8dcdea : 0x91e2d6;
        props.fillStyle(0x423d66).fillPoints(
          [
            { x: x + 3, y: y + 34 },
            { x: x + 5, y: y + 15 },
            { x: x + 15, y },
            { x: x + 25, y: y + 18 },
            { x: x + 24, y: y + 36 },
            { x: x + 12, y: y + 42 },
          ],
          true,
        );
        props.fillStyle(tint, 0.8 + 0.2 * flash).fillPoints(
          [
            { x: x + 7, y: y + 17 },
            { x: x + 15, y: y + 2 },
            { x: x + 20, y: y + 18 },
            { x: x + 16, y: y + 38 },
          ],
          true,
        );
        props
          .lineStyle(1, 0xede0ff, 0.8)
          .lineBetween(x + 15, y + 3, x + 15, y + 34)
          .lineBetween(x + 7, y + 17, x + 20, y + 18);
      } else {
        const barrel = p.kind === 'barrel',
          urn = p.kind === 'urn',
          indent = barrel ? 3 : urn ? 5 : 0;
        if (barrel) {
          props
            .fillStyle(0x29273b)
            .fillRect(x + 6, y, 16, 42)
            .fillRect(x + 3, y + 5, 22, 32)
            .fillRect(x, y + 12, 28, 18);
          props
            .fillStyle(tone)
            .fillRect(x + 7, y + 3, 14, 36)
            .fillRect(x + 4, y + 10, 20, 22);
        } else {
          props
            .fillStyle(0x29273b)
            .fillRect(x + indent, y + 3, 28 - indent * 2, 39)
            .fillRect(x + 3, y, 22, 42);
          props
            .fillStyle(urn ? 0x827183 : tone)
            .fillRect(x + 3 + indent, y + 5, 22 - indent * 2, 33)
            .fillRect(x + 6, y + 2, 16, 38);
        }
        if (urn) {
          props.fillStyle(0x3c344f).fillRect(x + 7, y + 1, 14, 5);
          props
            .fillStyle(0xb39bad)
            .fillRect(x + 6, y + 8, 16, 2)
            .fillRect(x + 5, y + 25, 18, 2);
        } else {
          if (barrel && p.variant === 1) props.fillStyle(0xa49ea1).fillRect(x + 3, y + 21, 22, 2);
          props.lineStyle(1, 0x382e38, 0.9);
          for (let n = 0; n < 3; n++)
            props.lineBetween(x + 7 + n * 6, y + 5, x + 7 + n * 6, y + 36);
          props
            .fillStyle(barrel ? 0x879097 : 0xc09c70)
            .fillRect(x + 3, y + 8, 22, 3)
            .fillRect(x + 3, y + 31, 22, 3);
          if (!barrel) props.lineStyle(3, 0xba9467).lineBetween(x + 5, y + 12, x + 23, y + 30);
        }
        if (hits) {
          props
            .lineStyle(1.5, 0x201c32)
            .lineBetween(x + 16, y + 8, x + 11, y + 20)
            .lineBetween(x + 11, y + 20, x + 19, y + 27);
          if (hits > 1)
            props
              .lineBetween(x + 19, y + 27, x + 12, y + 38)
              .lineBetween(x + 11, y + 20, x + 5, y + 25);
        }
        if (flash) props.fillStyle(flashColor, flash * 0.26).fillRect(x + 3, y + 3, 22, 36);
      }
    }
    for (let i = 0; i < PLATFORMS.length; i++) {
      const p = PLATFORMS[i];
      if (
        p.width < 416 ||
        p.x > view.right ||
        p.x + p.width < view.x ||
        p.y > view.bottom ||
        p.y + 60 < view.y
      )
        continue;
      const sway = reduced ? 0 : Math.sin(clock / 1800 + i) * 3,
        x = p.x + 24,
        y = p.y + 32;
      vines
        .lineStyle(1, 0x78977b, 0.55)
        .lineBetween(x, y, x + sway * 0.5, y + 8)
        .lineBetween(x + sway * 0.5, y + 8, x + sway, y + 17);
      vines.fillStyle(0x90a18c, 0.6).fillRect(x + sway - 2, y + 12, 3, 2);
    }
    if (!reduced) {
      const zoom = scene.cameras.main.zoom;
      for (let i = 0; i < fireflies.length; i++) {
        if (load > 0.25 && i % 2) continue;
        const f = fireflies[i],
          x = f.x + Math.sin(clock / 2300 + f.phase) * 13 + Math.sin(clock / 8500 + i) * 4,
          y = f.y + Math.sin(clock / 3100 + f.phase) * 8;
        if (x < view.x - 12 || x > view.right + 12 || y < view.y - 12 || y > view.bottom + 12)
          continue;
        const pulse = 0.5 + 0.5 * Math.sin(clock / 1150 + f.phase),
          core = Math.min(4, 2.3 / zoom);
        visibleFireflies++;
        flyX = x;
        flyY = y;
        flyGlow = pulse;
        fx.fillStyle(f.color, 0.07 + 0.08 * pulse).fillCircle(x, y, 5 / zoom);
        fx.fillStyle(f.color, 0.5 + 0.48 * pulse).fillRect(
          Math.round(x - core / 2),
          Math.round(y - core / 2),
          core,
          core,
        );
      }
      for (const p of pool) {
        if (p.life <= 0) continue;
        p.life -= delta;
        p.x += (p.vx * delta) / 1000;
        p.y += (p.vy * delta) / 1000;
        if (p.wood) p.vy += (130 * delta) / 1000;
        else p.vx += Math.sin(clock / 2000) * delta * 0.002;
        if (p.life > 0) {
          active++;
          fx.fillStyle(p.color, (p.life / p.total) * (p.dust ? 0.22 : 0.65)).fillRect(
            Math.round(p.x),
            Math.round(p.y),
            p.size,
            p.dust ? p.size : p.wood ? 2 : 1,
          );
        }
      }
      const fleeing = clock - lastCombat < 2500,
        flight = fleeing ? (clock - lastCombat) / 2500 : ((clock % 31000) - 7000) / 5500;
      if (flight >= 0 && flight <= 1)
        for (let i = 0; i < (mobile ? 2 : 3); i++) {
          const x = view.x - 40 + flight * (w + 80) - i * 19,
            y = view.y + h * 0.23 + Math.sin(flight * 3 + i) * 14,
            wing = Math.sin(clock / 85 + i) * 4;
          birds
            .lineStyle(1.5, 0x77719a, 0.35)
            .lineBetween(x - 5, y + wing, x, y)
            .lineBetween(x, y, x + 5, y + wing);
        }
      // Ripples follow the actual water painted in the shared backdrop, behind combat.
      for (const [x, y, width, height] of waterfalls) {
        for (let i = 0; i < (mobile ? 4 : 7); i++) {
          const t = (clock * 0.045 + (i * height) / 7) % height,
            px = sky.x + (x + ((i % 3) * width) / 4) * sky.scaleX,
            py = sky.y + (y + t) * sky.scaleX;
          water
            .lineStyle(Math.max(0.6, sky.scaleX), 0xc5eaff, 0.15 * (1 - t / height))
            .lineBetween(px, py, px, py + 5 * sky.scaleX);
        }
        const splash = (1 + Math.sin(clock / 500 + x)) * 0.5;
        water
          .lineStyle(1, 0xb8d8f6, 0.06)
          .strokeEllipse(
            sky.x + (x + width / 2) * sky.scaleX,
            sky.y + (y + height) * sky.scaleX,
            (8 + splash * 16) * sky.scaleX,
            (2 + splash * 3) * sky.scaleX,
          );
      }
    } else for (const p of pool) p.life = 0;
  }
  return {
    update,
    reset,
    react,
    reaction,
    get objectCount() {
      return 5;
    },
    destroy() {
      props.destroy();
      fx.destroy();
      water.destroy();
      birds.destroy();
      vines.destroy();
    },
    get metrics() {
      return {
        clock,
        frames,
        active,
        pool: pool.length,
        reduced,
        quality: load > 0.25 ? 'adaptive-low' : mobile ? 'mobile' : 'desktop',
        fireflies: visibleFireflies,
        flyX,
        flyY,
        flyGlow,
        wind: reduced ? 0 : Math.sin(clock / 1700),
        versions: [...versions],
      };
    },
  };
}
