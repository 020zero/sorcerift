import type { PrisonFieldView } from './mysticPrison';
import type Phaser from 'phaser';
import type { MageId } from './characters';
import type { CombatProfile } from './combatProfiles';
import type { Box, Point } from './geometry';
import type { AbilityFx } from './signatures';
import type { AimPreview, TargetCandidate } from './targeting';

type Ink = Phaser.GameObjects.Graphics;
const ink = 0x171128;
const phase = 0xc686fb;
const phaseCore = 0xf4dcff;
const invalid = 0xff9b8e;
const tau = Math.PI * 2;
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const unitFor = (zoom: number) => 1 / zoom;

function diamond(g: Ink, x: number, y: number, size: number) {
  g.fillTriangle(x - size, y, x, y - size, x + size, y);
  g.fillTriangle(x - size, y, x, y + size, x + size, y);
}

function ringArc(
  g: Ink,
  x: number,
  y: number,
  rx: number,
  ry: number,
  start: number,
  end: number,
  steps: number,
) {
  g.beginPath();
  g.moveTo(x + rx * Math.cos(start), y + ry * Math.sin(start));
  for (let i = 1; i <= steps; i++) {
    const a = start + ((end - start) * i) / steps;
    g.lineTo(x + rx * Math.cos(a), y + ry * Math.sin(a));
  }
  g.strokePath();
}

function corners(g: Ink, box: Box, length: number, color: number, stroke: number, alpha: number) {
  const { x, y, width: w, height: h } = box;
  const edge = Math.min(length, w / 2, h / 2);
  if (edge <= 0) return;
  g.lineStyle(stroke, color, alpha);
  for (const dx of [0, w])
    for (const dy of [0, h]) {
      const sx = dx === 0 ? 1 : -1,
        sy = dy === 0 ? 1 : -1;
      g.beginPath()
        .moveTo(x + dx + sx * edge, y + dy)
        .lineTo(x + dx, y + dy)
        .lineTo(x + dx, y + dy + sy * edge)
        .strokePath();
    }
}

function crosshair(g: Ink, p: Point, color: number, unit: number) {
  const size = 8 * unit;
  g.fillStyle(ink, 0.68).fillCircle(p.x, p.y, size + 3 * unit);
  g.lineStyle(2 * unit, color, 0.94)
    .strokeCircle(p.x, p.y, size)
    .lineBetween(p.x - size * 0.42, p.y - size * 0.42, p.x + size * 0.42, p.y + size * 0.42)
    .lineBetween(p.x - size * 0.42, p.y + size * 0.42, p.x + size * 0.42, p.y - size * 0.42);
}

function arcaneTether(
  g: Ink,
  from: Point,
  to: Point,
  unit: number,
  time: number,
  reduced: boolean,
) {
  const dx = to.x - from.x,
    dy = to.y - from.y,
    d = Math.hypot(dx, dy);
  if (d < 6 * unit) return;
  const nx = -dy / d,
    ny = dx / d,
    bow = Math.min(d * 0.12, 27 * unit);
  const trace = (width: number, color: number, alpha: number) => {
    g.lineStyle(width, color, alpha).beginPath().moveTo(from.x, from.y);
    for (let i = 1; i <= 16; i++) {
      const t = i / 16,
        arc = Math.sin(t * Math.PI) * bow * (0.8 + 0.2 * Math.sin(time / 430 + t * 6));
      g.lineTo(from.x + dx * t + nx * arc, from.y + dy * t + ny * arc);
    }
    g.strokePath();
  };
  trace(5 * unit, ink, 0.46);
  trace(3 * unit, phase, 0.46);
  trace(1.15 * unit, phaseCore, 0.86);
  if (!reduced) {
    for (let i = 0; i < 6; i++) {
      const t = (i / 6 + time / 1160) % 1,
        arc = Math.sin(t * Math.PI) * bow * (0.8 + 0.2 * Math.sin(time / 430 + t * 6));
      g.fillStyle(i % 2 ? phase : phaseCore, 0.35 + 0.55 * Math.sin(t * Math.PI));
      diamond(
        g,
        from.x + dx * t + nx * arc,
        from.y + dy * t + ny * arc,
        (i % 3 === 0 ? 2.6 : 1.6) * unit,
      );
    }
  }
}

function portal(g: Ink, point: Point, body: Box, unit: number, time: number, reduced: boolean) {
  const x = point.x,
    y = point.y - body.height * 0.49;
  const rx = Math.max(body.width * 0.7, 11 * unit),
    ry = body.height * 0.49;
  const spin = time / 770;
  g.fillStyle(ink, 0.38).fillEllipse(x, y, rx * 2, ry * 2);
  g.fillStyle(phase, 0.1).fillEllipse(x, y, rx * 2, ry * 2);
  g.lineStyle(5 * unit, ink, 0.6).strokeEllipse(x, y, rx * 2, ry * 2);
  g.lineStyle(3 * unit, phase, 0.68).strokeEllipse(x, y, rx * 2, ry * 2);
  for (let i = 0; i < 3; i++) {
    const a = spin + (i * tau) / 3;
    g.lineStyle(1.6 * unit, phaseCore, 0.97);
    ringArc(g, x, y, rx, ry, a, a + 1.08, 7);
    g.fillStyle(phaseCore, 0.86);
    diamond(g, x + Math.cos(a) * rx, y + Math.sin(a) * ry, 2.5 * unit);
  }
  g.lineStyle(1.35 * unit, phaseCore, 0.84).strokeEllipse(x, point.y, rx * 1.62, 6 * unit);
  g.fillStyle(phaseCore, 0.9);
  diamond(g, x, point.y, 2.1 * unit);
  if (!reduced) {
    for (let i = 0; i < 4; i++) {
      const a = spin * (i % 2 ? 1 : -1) + i * 1.73;
      g.fillStyle(phase, 0.4 + 0.32 * Math.sin(time / 540 + i));
      diamond(g, x + Math.cos(a) * (rx + 6 * unit), y + Math.sin(a) * (ry + 4 * unit), 1.65 * unit);
    }
  }
}

function phasePreview(
  g: Ink,
  aim: AimPreview,
  body: Box,
  unit: number,
  time: number,
  reduced: boolean,
) {
  const point = aim.point;
  if (aim.viewport && !aim.cancelled) corners(g, aim.viewport, 22 * unit, phase, 1.4 * unit, 0.74);
  if (!aim.valid) {
    crosshair(g, point, invalid, unit);
    return;
  }
  arcaneTether(
    g,
    { x: body.x + body.width / 2, y: body.y + body.height * 0.48 },
    { x: point.x, y: point.y - body.height * 0.49 },
    unit,
    time,
    reduced,
  );
  portal(g, point, body, unit, time, reduced);
  const raw = aim.rawPoint;
  if (raw && Math.hypot(raw.x - point.x, raw.y - point.y) > 4)
    crosshair(g, raw, 0xc8a8d6, unit * 0.65);
}

function phaseBursts(
  g: Ink,
  effects: readonly AbilityFx[],
  now: number,
  unit: number,
  reduced: boolean,
  view: Box,
) {
  let previous: AbilityFx | undefined;
  for (const event of effects) {
    if (event.kind !== 'spark' || event.scale !== 2.5) continue;
    const arrival = previous?.bornAt === event.bornAt && previous.id + 1 === event.id;
    previous = event;
    const age = now - event.bornAt - (arrival ? 85 : 0);
    if (age < 0 || age > 440 || !inView(view, event.x, event.y, 55 * unit)) continue;
    const t = age / 440,
      a = (1 - t) ** 1.7;
    const x = event.x,
      y = event.y;
    const rx = (arrival ? 13 + t * 23 : 22 - t * 13) * unit,
      ry = (arrival ? 25 + t * 8 : 32 - t * 18) * unit;
    g.fillStyle(phase, 0.14 * a).fillEllipse(x, y, rx * 2, ry * 2);
    g.lineStyle(3 * unit, phase, 0.66 * a).strokeEllipse(x, y, rx * 2, ry * 2);
    g.lineStyle(1.6 * unit, phaseCore, 0.9 * a);
    ringArc(g, x, y, rx, ry, -1.5 + t * 2, 0.6 + t * 2, 13);
    if (reduced) continue;
    for (let i = 0; i < 7; i++) {
      const angle = (i * tau) / 7 + 0.34,
        d = (arrival ? 12 + t * 29 : 13 + t * 25) * unit;
      g.fillStyle(i % 2 ? phase : phaseCore, a * (0.9 - (i % 3) * 0.16));
      diamond(
        g,
        x + Math.cos(angle) * d,
        y + Math.sin(angle) * d * 1.25 - 10 * t * unit,
        (1.3 + (i % 3) * 0.55) * unit,
      );
    }
  }
}

const ember = 0xff8b4d;
const emberCore = 0xffd79c;
const storm = 0x74d8ff;
const stormCore = 0xd9f7ff;
const prison = 0xae96ff;
const prisonCore = 0xe4d7ff;

function inView(view: Box, x: number, y: number, rx: number, ry = rx) {
  return (
    x + rx >= view.x &&
    x - rx <= view.x + view.width &&
    y + ry >= view.y &&
    y - ry <= view.y + view.height
  );
}

function fireSeal(
  g: Ink,
  point: Point,
  r: number,
  unit: number,
  time: number,
  reduced: boolean,
  warning?: number,
) {
  // The existing splash resolver casts from one world pixel above the placement point.
  const x = point.x,
    y = point.y - 1,
    active = warning !== undefined;
  const spin = time / 880,
    inner = r * 0.82;
  g.fillStyle(ember, active ? 0.1 : 0.055).fillCircle(x, y, r);
  g.lineStyle(4 * unit, ink, active ? 0.64 : 0.49).strokeCircle(x, y, r);
  g.lineStyle(1.15 * unit, ember, active ? 0.9 : 0.65).strokeCircle(x, y, r);
  g.lineStyle(1.1 * unit, emberCore, active ? 0.59 : 0.69);
  for (let i = 0; i < 8; i++) {
    const a = spin + (i * tau) / 8;
    ringArc(g, x, y, inner, inner, a, a + 0.3, 5);
    const tx = x + inner * Math.cos(a + 0.4),
      ty = y + inner * Math.sin(a + 0.4);
    g.fillStyle(emberCore, 0.73);
    diamond(g, tx, ty, 2.1 * unit);
  }
  if (active && warning > 0) {
    g.lineStyle(2 * unit, emberCore, 0.9);
    ringArc(g, x, y, r, r, -Math.PI / 2, -Math.PI / 2 + tau * warning, 32);
  }
  g.lineStyle(1.3 * unit, emberCore, 0.9).strokeEllipse(x, point.y, r * 0.52, 7 * unit);
  if (!reduced) {
    for (let i = 0; i < 5; i++) {
      const a = spin * 0.72 + (i * tau) / 5,
        drift = (i / 5 + time / 970) % 1,
        dist = r * (0.49 + 0.16 * drift);
      g.fillStyle(i % 2 ? ember : emberCore, (0.85 - 0.52 * drift) * (active ? 1 : 0.76));
      diamond(g, x + Math.cos(a) * dist, y + Math.sin(a) * dist - 8 * drift * unit, 1.9 * unit);
    }
  }
}

function firePreview(
  g: Ink,
  aim: AimPreview,
  r: number,
  unit: number,
  time: number,
  reduced: boolean,
) {
  fireSeal(g, aim.point, r, unit, time, reduced);
  if (!aim.fallStart) return;
  const { x, y } = aim.point,
    top = aim.fallStart.y;
  for (let i = 1; i <= 4; i++) {
    const at = y - ((y - top) * i) / 5,
      span = (7 - i * 0.7) * unit;
    g.lineStyle(3 * unit, ink, 0.5);
    g.beginPath()
      .moveTo(x - span, at - span * 0.55)
      .lineTo(x, at)
      .lineTo(x + span, at - span * 0.55)
      .strokePath();
    g.lineStyle(1.3 * unit, emberCore, 0.85 - i * 0.1);
    g.beginPath()
      .moveTo(x - span, at - span * 0.55)
      .lineTo(x, at)
      .lineTo(x + span, at - span * 0.55)
      .strokePath();
  }
}

function fireImpact(g: Ink, fx: AbilityFx, age: number, r: number, unit: number, reduced: boolean) {
  if (age < 0 || age > 420) return;
  const t = age / 420,
    a = (1 - t) ** 1.35;
  const worldY = fx.y - 1;
  g.lineStyle(2.3 * unit, ember, 0.88 * a).strokeCircle(fx.x, worldY, r);
  g.lineStyle(1.45 * unit, emberCore, 0.8 * a).strokeCircle(fx.x, worldY, r * (0.56 + 0.44 * t));
  if (reduced) return;
  for (let i = 0; i < 9; i++) {
    const angle = (i * tau) / 9 + 0.18,
      length = r * (0.65 + 0.27 * t);
    g.fillStyle(i % 2 ? ember : emberCore, a);
    diamond(
      g,
      fx.x + Math.cos(angle) * length,
      worldY + Math.sin(angle) * length,
      (1.3 + (i % 3) * 0.5) * unit,
    );
  }
}

function lightningTrace(
  g: Ink,
  from: Point,
  to: Point,
  unit: number,
  time: number,
  draft: boolean,
  alpha: number,
  reduced: boolean,
) {
  const dx = to.x - from.x,
    dy = to.y - from.y,
    d = Math.hypot(dx, dy);
  if (d < 1) return;
  const nx = -dy / d,
    ny = dx / d,
    steps = Math.max(4, Math.min(14, Math.ceil(d / (18 * unit))));
  const width = Math.min(d * 0.1, (draft ? 5 : 9) * unit);
  const trace = (weight: number, color: number, opacity: number) => {
    g.lineStyle(weight * unit, color, opacity * alpha);
    for (let i = 0; i < steps; i++) {
      const n = i / steps,
        t = (i + 1) / steps;
      const a = i === 0 ? 0 : Math.sin(i * 4.21 + time / 170) * width;
      const b = i === steps - 1 ? 0 : Math.sin((i + 1) * 4.21 + time / 170) * width;
      const cut = draft ? 0.64 : 1;
      g.lineBetween(
        from.x + dx * n + nx * a,
        from.y + dy * n + ny * a,
        from.x + dx * (n + (t - n) * cut) + nx * (a + (b - a) * cut),
        from.y + dy * (n + (t - n) * cut) + ny * (a + (b - a) * cut),
      );
    }
  };
  trace(draft ? 3.5 : 6, ink, 0.59);
  trace(draft ? 1.7 : 3.4, storm, 0.81);
  if (!draft) trace(1.15, stormCore, 1);
  if (reduced || draft) return;
  for (let i = 1; i <= 2; i++) {
    const s = i / 3,
      z = Math.sin(i * 4.21 + time / 170) * width;
    const x = from.x + dx * s + nx * z,
      y = from.y + dy * s + ny * z,
      side = i % 2 ? 1 : -1;
    g.lineStyle(1.15 * unit, stormCore, 0.6 * alpha)
      .beginPath()
      .moveTo(x, y)
      .lineTo(x + dx * 0.035 + nx * side * 8 * unit, y + dy * 0.035 + ny * side * 8 * unit)
      .lineTo(x + dx * 0.085 + nx * side * 15 * unit, y + dy * 0.085 + ny * side * 15 * unit)
      .strokePath();
  }
}

function stormPreview(
  g: Ink,
  aim: AimPreview,
  body: Box,
  targets: readonly TargetCandidate[],
  unit: number,
  time: number,
  reduced: boolean,
) {
  let from = { x: body.x + body.width / 2, y: body.y + body.height - 34 };
  for (const [index, id] of aim.ids.entries()) {
    const target = targets.find((t) => t.id === id);
    if (!target) break;
    const to = { x: target.x + target.width / 2, y: target.y + target.height / 2 };
    lightningTrace(g, from, to, unit, time, true, index ? 0.67 : 0.92, reduced);
    const rx = Math.max(target.width * 0.66, 11 * unit),
      ry = Math.max(target.height * 0.46, 14 * unit);
    for (let i = 0; i < 3; i++) {
      const a = (i * tau) / 3 + time / 1250;
      g.lineStyle(3.8 * unit, ink, 0.61);
      ringArc(g, to.x, to.y, rx, ry, a, a + 0.69, 6);
      g.lineStyle(1.55 * unit, index ? storm : stormCore, index ? 0.7 : 0.94);
      ringArc(g, to.x, to.y, rx, ry, a, a + 0.69, 6);
      if (!reduced) {
        g.fillStyle(stormCore, 0.54);
        diamond(g, to.x + Math.cos(a) * rx, to.y + Math.sin(a) * ry, 1.7 * unit);
      }
    }
    from = to;
  }
}

function prisonSeal(
  g: Ink,
  p: Point,
  w: number,
  h: number,
  unit: number,
  time: number,
  reduced: boolean,
  stage: 'preview' | 'forming' | 'active' | 'expire',
  alpha = 1,
  charge = 1,
) {
  const box = { x: p.x - w / 2, y: p.y - h, width: w, height: h },
    left = box.x,
    right = left + w;
  const preview = stage === 'preview',
    closing = stage === 'expire';
  const borderAlpha = (preview ? 0.77 : stage === 'forming' ? 0.49 : 0.91) * alpha;
  g.fillStyle(prison, (preview ? 0.066 : closing ? 0.014 : 0.071) * alpha).fillRect(
    left,
    box.y,
    w,
    h,
  );
  g.lineStyle(4 * unit, ink, 0.51 * alpha).strokeRect(left, box.y, w, h);
  g.lineStyle(1.25 * unit, prison, borderAlpha).strokeRect(left, box.y, w, h);
  corners(g, box, 13 * unit, prisonCore, 2 * unit, borderAlpha);
  const rx = w * 0.34,
    ry = Math.min(10 * unit, h * 0.13),
    base = p.y - ry - 4 * unit;
  g.lineStyle(1.25 * unit, prisonCore, 0.64 * alpha * charge);
  for (let i = 0; i < 3; i++) {
    const start = (i * tau) / 3 + time / 1050;
    ringArc(g, p.x, base, rx, ry, start, start + 1.24, 9);
  }
  const runeCount = reduced ? 4 : 8;
  for (let i = 0; i < runeCount; i++) {
    const t = (i + 0.5) / runeCount,
      dy = reduced ? 0 : Math.sin(time / 330 + i * 1.4) * 2.3 * unit;
    g.fillStyle(i % 2 ? prison : prisonCore, alpha * (0.5 + charge * 0.29));
    diamond(g, left + w * t, box.y + 6 * unit + dy, (i % 2 ? 1.8 : 2.6) * unit);
  }
  if (stage === 'active') {
    const y1 = p.y - h * charge;
    g.lineStyle(1.45 * unit, prisonCore, alpha * 0.83);
    g.lineBetween(left, y1, left, p.y).lineBetween(right, y1, right, p.y);
  }
}

// A small pose helper shares the existing rune strips without introducing new effects or timing.
export function prisonFrame(
  field: { startsAt: number; endsAt: number },
  now: number,
  warningMs: number,
) {
  const frameMs = 1000 / 12;
  if (now < field.startsAt)
    return {
      phase: 'charge',
      frame: clamp(Math.floor((now - field.startsAt + warningMs) / frameMs), 0, 11),
      alpha: 0.62,
    };
  if (now >= field.endsAt)
    return {
      phase: 'dissipate',
      frame: clamp(Math.floor((now - field.endsAt) / frameMs), 0, 9),
      alpha: 0.5,
    };
  const age = Math.floor((now - field.startsAt) / frameMs);
  return age < 10
    ? { phase: 'activate', frame: age, alpha: 0.68 }
    : { phase: 'idle', frame: age % 16, alpha: 0.56 };
}

export function prisonCaption(
  field: PrisonFieldView,
  now: number,
  profile: Readonly<CombatProfile>,
) {
  if (now < field.startsAt) return 'PRISON FORMING';
  const remaining = (field.endsAt - now) / 1000;
  if (remaining <= 0) return 'FIELD ENDED';
  const time = remaining.toFixed(1) + 's';
  const hit = field.hit;
  if (hit && now >= hit.at && now - hit.at < profile.tickMs + 30) {
    return 'PRISON ' + time + ' · −' + hit.damage + ' HP' + (hit.targets > 1 ? ' TOTAL' : '');
  }
  return 'PRISON ' + time + ' · ' + Math.round(profile.slow * 100) + '% SLOW · JUMP OUT';
}

type SkillState = {
  effects: readonly AbilityFx[];
  meteors: readonly { point: Point; warningEnd: number; impactAt: number }[];
  fields: readonly PrisonFieldView[];
  links: readonly { from: Point; to: Point; bornAt: number }[];
};

function confirmedVisuals(
  g: Ink,
  mage: MageId,
  profile: Readonly<CombatProfile>,
  skill: SkillState,
  now: number,
  unit: number,
  reduced: boolean,
  view: Box,
) {
  const time = reduced ? 0 : now;
  if (mage === 'wanderer') {
    phaseBursts(g, skill.effects, now, unit, reduced, view);
  } else if (mage === 'fire') {
    const r = profile.areaRadius;
    for (const m of skill.meteors) {
      if (!inView(view, m.point.x, m.point.y, r)) continue;
      const start = m.warningEnd - profile.warningMs;
      if (now < start || now >= m.impactAt) continue;
      const t = clamp((now - start) / (m.impactAt - start), 0, 1);
      fireSeal(g, m.point, r, unit, time, reduced, t);
    }
    for (const f of skill.effects) {
      if (f.kind === 'Fire-bomb' && f.ground && inView(view, f.x, f.y, r))
        fireImpact(g, f, now - f.bornAt, r, unit, reduced);
    }
  } else if (mage === 'lightning') {
    for (const link of skill.links) {
      const age = now - link.bornAt;
      if (age < 0 || age >= 800) continue;
      if (
        !inView(
          view,
          (link.from.x + link.to.x) / 2,
          (link.from.y + link.to.y) / 2,
          Math.abs(link.to.x - link.from.x) / 2 + 20,
          Math.abs(link.to.y - link.from.y) / 2 + 20,
        )
      )
        continue;
      const fade = (1 - age / 800) ** 1.7;
      lightningTrace(g, link.from, link.to, unit, reduced ? 0 : age, false, fade, reduced);
      g.lineStyle(1.3 * unit, storm, 0.8 * fade).strokeCircle(
        link.to.x,
        link.to.y,
        (6 + age / 36) * unit,
      );
    }
  } else {
    const { fieldWidth: w, fieldHeight: h, warningMs } = profile;
    for (const field of skill.fields) {
      if (now < field.startsAt - warningMs) continue;
      if (!inView(view, field.point.x, field.point.y - h / 2, w / 2, h / 2)) continue;
      if (now < field.startsAt) {
        const progress = clamp(1 - (field.startsAt - now) / warningMs, 0, 1);
        prisonSeal(
          g,
          field.point,
          w,
          h,
          unit,
          time,
          reduced,
          'forming',
          0.65 + 0.35 * progress,
          progress,
        );
      } else if (now < field.endsAt) {
        const progress = clamp((now - field.startsAt) / 220, 0, 1);
        prisonSeal(g, field.point, w, h, unit, time, reduced, 'active', 1, reduced ? 1 : progress);
      } else {
        const fade = 1 - clamp((now - field.endsAt) / 510, 0, 1);
        if (fade > 0) prisonSeal(g, field.point, w, h, unit, time, reduced, 'expire', fade ** 1.6);
      }
    }
  }
}

interface PreviewFrame {
  mage: MageId;
  aim: AimPreview;
  body: Box;
  profile: Readonly<CombatProfile>;
  targets: readonly TargetCandidate[];
  reduced: boolean;
}

export function makeSignatureVisuals(scene: Phaser.Scene) {
  const preview = scene.add.graphics().setName('signature-preview').setDepth(15);
  const events = scene.add.graphics().setName('signature-events').setDepth(14);
  const label = scene.add
    .text(0, 0, '', {
      fontFamily: 'monospace',
      fontSize: '11px',
      color: '#f4e5ff',
      backgroundColor: '#171128e8',
      padding: { x: 6, y: 4 },
    })
    .setName('signature-label')
    .setOrigin(0.5, 1)
    .setDepth(16)
    .setVisible(false);

  function clearPreview() {
    preview.clear();
    label.setVisible(false);
  }
  function showLabel(aim: AimPreview, point: Point, mage: MageId) {
    const camera = scene.cameras.main;
    const screenX = (point.x - camera.worldView.x) * camera.zoom;
    const screenY = (point.y - camera.worldView.y) * camera.zoom;
    const offscreen = !inView(camera.worldView, aim.point.x, aim.point.y, 0);
    const reason = aim.valid && mage === 'lightning' ? 'POSSIBLE CHAIN · RELEASE' : aim.reason;
    const resolution = unitFor(camera.zoom);
    label
      .setText(reason + (aim.valid && offscreen ? ' · OFFSCREEN' : ''))
      .setColor(aim.valid ? '#f4e5ff' : '#ffc0b2')
      .setScale(resolution)
      .setVisible(true);
    const margin = Math.min(label.width / 2 + 8, camera.width / 2);
    label.setPosition(
      camera.worldView.x + clamp(screenX, margin, camera.width - margin) * resolution,
      camera.worldView.y + clamp(screenY, 51, camera.height - 12) * resolution,
    );
  }

  return {
    clearPreview,
    clearEvents() {
      if (events.commandBuffer.length) events.clear();
    },
    draw({ mage, aim, body, profile, targets, reduced }: PreviewFrame) {
      preview.clear();
      const unit = unitFor(scene.cameras.main.zoom),
        time = reduced ? 0 : scene.time.now;
      if (!Number.isFinite(aim.point.x) || !Number.isFinite(aim.point.y)) {
        label.setVisible(false);
        return;
      }
      if (mage === 'wanderer') phasePreview(preview, aim, body, unit, time, reduced);
      else if (!aim.valid) crosshair(preview, aim.point, invalid, unit);
      else if (mage === 'fire') firePreview(preview, aim, profile.areaRadius, unit, time, reduced);
      else if (mage === 'lightning') stormPreview(preview, aim, body, targets, unit, time, reduced);
      else
        prisonSeal(
          preview,
          aim.point,
          profile.fieldWidth,
          profile.fieldHeight,
          unit,
          time,
          reduced,
          'preview',
        );
      const offset = !aim.valid
        ? 17 * unit
        : mage === 'wanderer'
          ? body.height + 13 * unit
          : mage === 'fire'
            ? profile.areaRadius + 9 * unit
            : mage === 'wizard'
              ? profile.fieldHeight + 8 * unit
              : 52 * unit;
      showLabel(aim, { x: aim.point.x, y: aim.point.y - offset }, mage);
    },
    confirmed(
      mage: MageId,
      profile: Readonly<CombatProfile>,
      skill: SkillState,
      now: number,
      reduced: boolean,
    ) {
      const c = scene.cameras.main;
      confirmedVisuals(events, mage, profile, skill, now, unitFor(c.zoom), reduced, c.worldView);
    },
  };
}
