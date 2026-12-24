// A bounded local animation reservation. Never creates projectiles, impacts or damage.
export class CastFeedback {
  visual: { at: number; shots: number; casts: number } | null = null;
  pending: { seq: number; shots: number; at: number; expires: number } | null = null;
  nextAt = 0;
  attempt(
    now: number,
    seq: number,
    shots: number,
    remainingMs: number,
    intervalMs: number,
    allowed: boolean,
    timeoutMs = 500,
    casts = 0,
  ) {
    if (!allowed || remainingMs > 0.5 || now < this.nextAt || this.pending) return false;
    this.visual = { at: now, shots: shots + 1, casts };
    this.pending = { seq, shots, at: now, expires: now + Math.min(1000, Math.max(250, timeoutMs)) };
    this.nextAt = now + intervalMs;
    return true;
  }
  reconcile(seq: number, shots: number, now: number) {
    const p = this.pending;
    if (!p) return false;
    const confirmed = shots > p.shots;
    if (!confirmed && (seq >= p.seq || now >= p.at + 4000)) this.visual = null;
    if (confirmed || seq >= p.seq || now >= p.at + 4000) this.pending = null;
    return confirmed;
  }
  // Animation expiry and acknowledgment are separate: a late accepted shot must
  // not replay the cast cue. Only one unacknowledged reservation, capped at 4s.
  age(now: number) {
    if (this.pending && now >= this.pending.at + 4000) this.pending = null;
    return this.pending && now < this.pending.expires ? now - this.pending.at : null;
  }
  visualAge(now: number, shots: number, casts: number) {
    const v = this.visual;
    if (!v) return null;
    if (now - v.at >= 4000 || casts !== v.casts || shots > v.shots) {
      this.visual = null;
      return null;
    }
    return this.pending || shots === v.shots ? now - v.at : null;
  }
  clear() {
    this.pending = null;
    this.visual = null;
    this.nextAt = 0;
  }
}
