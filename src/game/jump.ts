// One grounded/coyote jump plus one air jump. Walking off an edge spends the
// ground jump, and only a real landing restores the pair.
export class JumpController {
  private used = 0;
  private coyoteMs = 0;
  private bufferMs = 0;
  get remaining() {
    return 2 - this.used;
  }
  reset() {
    this.used = 0;
    this.coyoteMs = 0;
    this.bufferMs = 0;
  }
  clearBuffer() {
    this.bufferMs = 0;
  }
  advance(dtMs: number, grounded: boolean, pressed: boolean) {
    if (grounded) {
      this.used = 0;
      this.coyoteMs = 100;
    } else this.coyoteMs = Math.max(0, this.coyoteMs - dtMs);
    if (!grounded && this.coyoteMs === 0 && this.used === 0) this.used = 1;
    this.bufferMs = pressed ? 120 : Math.max(0, this.bufferMs - dtMs);
    if (this.bufferMs === 0 || this.used >= 2) return false;
    this.used++;
    this.coyoteMs = 0;
    this.bufferMs = 0;
    return true;
  }
}
