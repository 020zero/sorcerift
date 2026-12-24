import type Phaser from 'phaser';

export function makePracticeTextures(scene: Phaser.Scene) {
  const target = document.createElement('canvas');
  target.width = 40;
  target.height = 44;
  const t = target.getContext('2d')!;
  t.fillStyle = '#68533d';
  t.fillRect(17, 12, 6, 31);
  t.fillRect(6, 39, 28, 5);
  t.fillStyle = '#d2b780';
  t.fillRect(19, 14, 2, 26);
  t.fillRect(7, 39, 26, 2);
  for (const [size, color] of [
    [32, '#273e3c'],
    [28, '#ddc696'],
    [20, '#9f624a'],
    [12, '#e6d5a4'],
    [6, '#a6604a'],
  ] as const) {
    t.fillStyle = color;
    const offset = (40 - size) / 2;
    t.fillRect(offset, 20 - size / 2, size, size);
  }
  t.fillStyle = '#f2dfb4';
  t.fillRect(19, 18, 2, 4);
  t.fillRect(18, 19, 4, 2);
  scene.textures.addCanvas('training-target', target);

  const pack = document.createElement('canvas');
  pack.width = 32;
  pack.height = 28;
  const h = pack.getContext('2d')!;
  const box = (x: number, y: number, w: number, height: number, color: string) => {
    h.fillStyle = color;
    h.fillRect(x, y, w, height);
  };
  box(9, 2, 14, 7, '#172830');
  box(10, 3, 12, 6, '#cba764');
  box(13, 5, 6, 4, '#172830');
  box(3, 8, 26, 19, '#172830');
  box(4, 9, 24, 16, '#edf0dc');
  box(4, 22, 24, 3, '#aabfb5');
  box(5, 10, 22, 2, '#ffffff');
  box(13, 12, 6, 10, '#488d6b');
  box(10, 15, 12, 4, '#488d6b');
  box(14, 12, 2, 10, '#78b78a');
  box(6, 14, 2, 6, '#cba764');
  box(24, 14, 2, 6, '#cba764');
  scene.textures.addCanvas('health-pickup', pack);

  for (const enabled of [false, true]) {
    const pad = document.createElement('canvas');
    pad.width = 56;
    pad.height = 12;
    const p = pad.getContext('2d')!;
    p.fillStyle = '#263b3b';
    p.fillRect(0, 8, 56, 4);
    p.fillStyle = enabled ? '#ad6a4f' : '#60776b';
    p.fillRect(0, 7, 56, 2);
    for (let x = 4; x < 54; x += 9) {
      p.fillStyle = enabled ? '#e3a86d' : '#7b8e76';
      p.fillRect(x, 3, 5, 4);
      p.fillRect(x + 1, 1, 3, 2);
      p.fillRect(x + 2, 0, 1, 1);
      p.fillStyle = enabled ? '#f0d091' : '#a3ab86';
      p.fillRect(x + 1, 3, 1, 3);
    }
    scene.textures.addCanvas(enabled ? 'hazard-on' : 'hazard-off', pad);
  }
}
