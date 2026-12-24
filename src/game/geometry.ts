export interface Point {
  x: number;
  y: number;
}
export interface Box extends Point {
  width: number;
  height: number;
}
// Swept collision prevents fast projectiles skipping thin surfaces between frames.
export function segmentHit(a: Point, b: Point, box: Box): number | null {
  let entry = 0,
    exit = 1;
  for (const axis of ['x', 'y'] as const) {
    const delta = b[axis] - a[axis],
      extent = axis === 'x' ? box.width : box.height;
    if (Math.abs(delta) < 1e-9) {
      if (a[axis] < box[axis] || a[axis] > box[axis] + extent) return null;
    } else {
      let near = (box[axis] - a[axis]) / delta,
        far = (box[axis] + extent - a[axis]) / delta;
      if (near > far) [near, far] = [far, near];
      entry = Math.max(entry, near);
      exit = Math.min(exit, far);
      if (entry > exit) return null;
    }
  }
  return entry;
}
