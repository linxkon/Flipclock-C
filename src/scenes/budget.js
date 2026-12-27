// Fractions of the selected tier, never fractions of the DOM or glass size.
// The near layer carries the sharp edges of drops and leaves.
export function pixelRatios(w, h, q, dpr, level) {
  const max = Math.min(
    dpr,
    [1, 1.5, 2][q],
    4096 / Math.max(w, h),
    Math.sqrt([900000, 2300000, 5200000][q] / (w * h)),
  )
  return [
    max * [1, 0.9, 0.81, 0.73][level],
    Math.min(max, Math.max(1, max * [1, 0.97, 0.94, 0.91][level])),
  ]
}

// Observe completed frame intervals (including GPU back pressure) and JS
// submission time. Never introduce a synchronous GPU readback or a poll loop.
export class FrameBudget {
  constructor() {
    this.reset(1, true)
  }
  reset(q, enabled) {
    this.period = 1000 / [15, 30, 60][q]
    this.enabled = enabled
    this.level = 0
    this.backoff = 0
    this.recoveredAt = -Infinity
    this.pause()
  }
  pause() {
    this.last = null
    this.rest = 700
    this.window = this.busy = this.frames = this.pressure = this.headroom = 0
  }
  sample(now, cost) {
    if (!this.enabled) return
    const dt = this.last == null ? 0 : now - this.last
    this.last = now
    if (dt > 1000 || dt < 0) {
      this.pause()
      return
    }
    if (this.rest > 0) {
      this.rest -= dt
      return
    }
    if (!dt) return
    // Limit the influence of a single delayed callback (e.g. a GC pause).
    this.window += Math.min(dt, this.period * 3)
    this.busy += Math.min(cost, this.period)
    this.frames++
    if (this.window < 1000) return
    const budget = this.frames * this.period
    const late = this.window / budget
    const load = this.busy / budget
    this.window = this.frames = this.busy = 0
    this.pressure = late > 1.18 || load > 0.8 ? this.pressure + 1 : 0
    this.headroom = late < 1.06 && load < 0.57 ? this.headroom + 1 : 0
    if (this.pressure >= 2 && this.level < 3) {
      if (now - this.recoveredAt < 10000) this.backoff = Math.min(3, this.backoff + 1)
      this.level++
      this.pause()
    } else if (this.level && this.headroom >= 8 * (1 << this.backoff)) {
      this.recoveredAt = now
      this.level--
      this.pause()
    }
  }
}
