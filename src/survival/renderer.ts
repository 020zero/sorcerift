import type Phaser from 'phaser';
import { CHARACTERS } from '../game/characters';
import type { PublicPlayer } from '../online/protocol';
import type { SurvivalRun } from './model';
import { controlPreferences } from '../controlPreferences';
export function survivalRenderer(scene: Phaser.Scene, run: SurvivalRun) {
  const warningLabel = scene.add
    .text(0, 0, '', {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#fff0cf',
      backgroundColor: '#21162ef0',
      padding: { x: 6, y: 4 },
    })
    .setOrigin(0.5)
    .setDepth(16)
    .setVisible(false);
  const g = scene.add.graphics().setDepth(12),
    poses = new Map<string, { x: number; y: number }>();
  const style = (
    p: PublicPlayer,
    sprite: Phaser.GameObjects.Sprite,
    label: Phaser.GameObjects.Text,
  ) => {
    if (p.id === 'hero') {
      label.setVisible(false);
      return;
    }
    const meta = run.enemies.get(p.id);
    if (!meta) return;
    const boss = meta.kind === 'boss';
    sprite
      .setScale(CHARACTERS[p.mage].art.scale * (boss ? 1.35 : 1))
      .setTint(p.clip === 'hurt' ? 0xffe4d3 : meta.color);
    label.setPosition(sprite.x, sprite.y - (boss ? 112 : 86));
    poses.set(p.id, { x: sprite.x, y: sprite.y });
  };
  const update = () => {
    g.clear();
    warningLabel.setVisible(false);
    const now = run.game.now,
      low = controlPreferences.get().lowEffects;
    for (const [id, meta] of run.enemies) {
      const p = run.game.players.get(id),
        pose = poses.get(id);
      if (!p || !pose || p.life.dead) continue;
      const width = meta.kind === 'boss' ? 70 : 42;
      g.fillStyle(0x20162c, 0.9)
        .fillRect(pose.x - width / 2, pose.y - (meta.kind === 'boss' ? 104 : 78), width, 4)
        .fillStyle(meta.color)
        .fillRect(
          pose.x - width / 2,
          pose.y - (meta.kind === 'boss' ? 104 : 78),
          (width * p.life.health) / meta.maxHP,
          4,
        );
      if (meta.kind === 'boss') {
        const turn = low ? 0 : now / 1500;
        g.lineStyle(2, meta.color, 0.6).strokeEllipse(pose.x, pose.y - 42, 94, 70);
        for (let n = 0; n < 6; n++) {
          const a = turn + (n * Math.PI) / 3,
            x = pose.x + Math.cos(a) * 48,
            y = pose.y - 42 + Math.sin(a) * 35;
          g.fillStyle(meta.color, 0.8).fillTriangle(x, y - 6, x - 5, y + 3, x + 5, y + 3);
        }
      }
      const b = meta.boss,
        w = b?.warning;
      if (w) {
        const text =
          w.kind === 'shockwave'
            ? 'JUMP · SHOCKWAVE'
            : w.kind === 'phase'
              ? 'PHASE SHIFT'
              : w.kind === 'roots' || w.kind === 'zone'
                ? 'MOVE / JUMP · FIELD'
                : 'MOVE · IMPACT';
        warningLabel
          .setVisible(true)
          .setText(text)
          .setFontSize(Math.round(11 / scene.cameras.main.zoom))
          .setPosition(w.point.x, w.point.y - 145);
        const progress = Math.min(1, (now - w.startsAt) / (w.endsAt - w.startsAt)),
          color = meta.color;
        g.fillStyle(color, 0.07 + progress * 0.1).lineStyle(2, color, 0.9);
        if (w.kind === 'phase')
          g.strokeRect(w.point.x - 20, w.point.y - 85, 40, 85).strokeCircle(
            w.origin.x,
            w.origin.y - 35,
            32,
          );
        else if (w.kind === 'shockwave')
          g.fillRect(w.origin.x - 320, w.origin.y - 28, 640, 28)
            .strokeRect(w.origin.x - 320, w.origin.y - 28, 640, 28)
            .fillRect(w.origin.x - 320, w.origin.y - 3, 640 * progress, 3);
        else if (w.kind === 'roots' || w.kind === 'zone')
          g.strokeRect(w.point.x - 128, w.point.y - 130, 256, 130).fillRect(
            w.point.x - 128,
            w.point.y - 130,
            256 * progress,
            3,
          );
        else
          g.fillCircle(w.point.x, w.point.y, w.radius).strokeCircle(
            w.point.x,
            w.point.y,
            w.radius * (0.4 + progress * 0.6),
          );
      }
      for (const wave of b?.waves ?? []) {
        g.lineStyle(3, meta.color, 0.9).strokeEllipse(wave.x, wave.y - 12, 30, 24);
      }
      for (const zone of b?.zones ?? []) {
        const alpha = now < zone.endsAt - 400 ? 0.65 : 0.3;
        g.lineStyle(2, meta.color, alpha).strokeRect(
          zone.point.x - 128,
          zone.point.y - 130,
          256,
          130,
        );
        if (!low)
          for (let n = 0; n < 7; n++) {
            const x = zone.point.x - 110 + n * 36,
              h = 10 + Math.sin(now / 170 + n) * 6;
            g.lineBetween(x, zone.point.y, x - 5, zone.point.y - h).lineBetween(
              x - 5,
              zone.point.y - h,
              x + 4,
              zone.point.y - h - 10,
            );
          }
      }
    }
    for (const w of run.warnings) {
      const pulse = low ? 1 : 0.8 + Math.sin(now / 90) * 0.2;
      g.lineStyle(2, w.kind === 'boss' ? 0xf5bd90 : 0xc6a5ff, 0.8)
        .strokeEllipse(w.point.x, w.point.y - 2, 70 * pulse, 20 * pulse)
        .strokeCircle(w.point.x, w.point.y - 36, 30 * pulse);
    }
    for (const id of poses.keys()) if (!run.enemies.has(id)) poses.delete(id);
  };
  const label = (p: PublicPlayer) =>
    p.id === 'hero'
      ? ''
      : p.health
        ? `${p.name.toUpperCase()} ${Math.ceil(p.health)}${run.enemies.get(p.id)?.kind === 'guardian' && run.enemies.get(p.id)?.brain?.coverGoal !== null ? ' · COVER' : ''}`
        : 'DEFEATED';
  scene.events.once('shutdown', () => {
    g.destroy();
    warningLabel.destroy();
    poses.clear();
  });
  return { style, label, update };
}
