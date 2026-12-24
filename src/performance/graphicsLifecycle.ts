import type Phaser from 'phaser';
export function graphicsLifecycle(game: Phaser.Game, change: (lost: boolean) => void) {
  const lost = () => change(true),
    restored = () => change(false);
  game.canvas.addEventListener('webglcontextlost', lost);
  game.canvas.addEventListener('webglcontextrestored', restored);
  game.events.once('destroy', () => {
    game.canvas.removeEventListener('webglcontextlost', lost);
    game.canvas.removeEventListener('webglcontextrestored', restored);
  });
}
