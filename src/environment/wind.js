import { hinge } from '../clock/flip.js'
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
export const rand = (a, b) => a + (b - a) * Math.random()

// Pointer segments carry momentum for 1.2 seconds. Weight by travelled distance,
// so a 120 Hz stylus and a 30 Hz mouse produce comparable impulses.
export class Wind {
  strokes = []
  flips = []
  sources = []
  last = null
  pointer(x, y, t, id) {
    const a = this.last
    this.last = { x, y, t, id }
    if (!a || a.id !== id || t - a.t > 300) return
    const dx = x - a.x,
      dy = y - a.y,
      d = Math.hypot(dx, dy)
    if (d < 0.2) return
    const v = clamp(d / Math.max(t - a.t, 6) / 1.9)
    const n = Math.min(14, Math.ceil(d / 32))
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n
      this.strokes.push({
        x: a.x + dx * f,
        y: a.y + dy * f,
        r: 90 + 150 * v,
        u: dx / d,
        v: dy / d,
        p: Math.min(65, d / n) * (3 + v * 3),
        t,
        fresh: true,
      })
    }
    if (this.strokes.length > 54) this.strokes.splice(0, this.strokes.length - 54)
  }
  flip(index, start, duration, power) {
    this.flips.push({ index, start, duration, power, hit: false })
  }
  advance(t, cards, sweep, impact) {
    const sources = this.sources
    sources.length = 0
    if (!this.strokes.length && !this.flips.length) return
    this.strokes = this.strokes.filter((s) => t - s.t < 1200)
    for (const s of this.strokes) {
      if (s.fresh) {
        sweep(s)
        s.fresh = false
      }
      const force = s.p * Math.exp(-Math.max(0, t - s.t) / 245)
      if (force > 0.4) sources.push({ ...s, force })
    }
    this.flips = this.flips.filter((f) => {
      const c = cards[f.index]
      if (!c) return false
      const age = Math.max(0, t - f.start),
        p = age / f.duration
      const { lift, back, covered } = hinge(p)
      if (p >= 0.86 && !f.hit) {
        impact(c, f.power)
        f.hit = true
      }
      if (age > f.duration + 720) return false
      const force =
        f.power *
        (p < 0.2
          ? -130 * p * 5
          : p < 0.86
            ? (400 + 960 * lift) * (back ? 1.35 : 0.95)
            : 890 * Math.exp(-(age - 0.86 * f.duration) / 195))
      sources.push({
        flip: true,
        x: c.x + c.w * 0.5,
        y: c.y + c.w * (0.5 + (back ? 1 : -1) * covered * 0.36),
        r: Math.max(126, c.w * 1.24),
        force,
      })
      return true
    })
  }
  sample(p, dt, drag) {
    if (!this.sources.length) return
    let fx = 0,
      fy = 0,
      twist = 0
    for (const s of this.sources) {
      const dx = (p.x - s.x) / s.r,
        dy = (p.y - s.y) / s.r,
        rr = dx * dx + dy * dy
      if (rr >= 1) continue
      const f = (1 - rr) ** 2 * s.force
      if (s.flip) {
        fx += f * 1.6 * Math.tanh(dx * 5)
        fy += f * (0.29 + dy * 1.9)
        twist += f * dx
      } else {
        const cross = dx * s.v - dy * s.u
        fx += f * (s.u + dx * 1.35 + dy * cross * 3)
        fy += f * (s.v + dy * 1.35 - dx * cross * 3)
        twist += f * cross
      }
    }
    const k = dt * drag
    p.u += clamp(fx, -2400, 2400) * k
    p.v += clamp(fy, -2400, 2400) * k
    p.spin += clamp(twist, -700, 700) * k * 0.055
  }
}
