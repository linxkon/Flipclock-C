// One small tile of linear data per plate. RGB hold warm and cool irradiance
// and optical extinction. A is the fraction wetted by water in actual contact.
// Work in plate coordinates so the map follows a drag and never crosses a gap.
import { clamp } from './wind.js'

export function glassLayout(width, height, quality, dpr) {
  const limit = [380000, 840000, 1700000][quality]
  const scale = Math.min(
    dpr,
    [1, 1.5, 2][quality],
    Math.sqrt(limit / (width * height)),
    4096 / Math.max(width, height),
  )
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))]
}

export class ContactField {
  constructor(resolution) {
    this.n = resolution
    this.data = new Uint8ClampedArray(resolution * resolution * 4 * 3)
  }
  // Compare the packed map with the last submitted frame. Small changes
  // below a byte are intentionally invisible in this low-frequency layer.
  changed() {
    const packed = (this.packed ??= new Uint32Array(this.data.buffer))
    if (!this.previous) this.previous = packed.slice()
    else {
      let i = 0
      while (i < packed.length && packed[i] === this.previous[i]) i++
      if (i === packed.length) return false
      this.previous.set(packed)
    }
    return true
  }
  // Squared parabolic kernel. Additive deposition, clamped at saturation.
  spot(x, y, rx, ry, warm, cool, shade, wet = 0) {
    const k = this.scale,
      n = this.n
    x = x * k - 0.5
    y = y * k - 0.5
    rx = Math.max(1.22, rx * k)
    ry = Math.max(1.22, ry * k)
    if (x + rx < 0 || x - rx >= n || y + ry < 0 || y - ry >= n) return
    const x0 = Math.max(0, Math.ceil(x - rx)),
      x1 = Math.min(n - 1, Math.floor(x + rx))
    const y0 = Math.max(0, Math.ceil(y - ry)),
      y1 = Math.min(n - 1, Math.floor(y + ry))
    const data = this.data
    for (let j = y0; j <= y1; j++) {
      const dy = (j - y) / ry,
        row = 1 - dy * dy
      let i = this.base + 4 * (j * n + x0)
      for (let col = x0; col <= x1; col++, i += 4) {
        const dx = (col - x) / rx,
          f = row - dx * dx
        if (f <= 0) continue
        const a = 255 * f * f
        data[i] += a * warm
        data[i + 1] += a * cool
        data[i + 2] += a * shade
        data[i + 3] += a * wet
      }
    }
  }
  fill(world, mx, my) {
    this.data.fill(0)
    const { cards, particles } = world
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i],
        w = c.w
      this.scale = this.n / w
      this.base = i * this.n * this.n * 4
      if (c.rain) {
        for (const d of c.rain.drops) {
          const x = d.x * w,
            r = d.r * c.rain.scale
          if (d.bond?.a === d) {
            const b = d.bond.b
            this.spot((x + b.x * w) * 0.5, (d.y + b.y) * 0.5, r * 1.6, r * 1.6, 0, 0.06, 0.18, 0.76)
          }
          this.spot(x, d.y, r * 1.9, r * 2.3, 0, 0, 0.42, 0.98)
          this.spot(x, d.y + r * 1.35, r * 1.64, r * 1.05, 0.16, 0.25, 0, 0.52)
          if (d.y > 5) this.spot(x, d.y * 0.49, r * 0.84, d.y * 0.74, 0, 0.035, 0, 0.55)
        }
      }
      if (c.snow) {
        const h = c.snow.h
        for (let j = 0; j < h.length; j += 2) {
          const d = Math.max(h[j], h[j + 1] || 0) * w
          if (d < 0.05) continue
          const reach = clamp(0.58 * d + 2, 2, w * 0.11 + 2),
            a = clamp(d / 4)
          this.spot((w * j) / (h.length - 1), 0, w * 0.021, reach * 1.7, 0, 0.074 * a, 0.17 * a)
        }
      }
      for (const p of particles) {
        const a = p.opacity * (p.coverage ?? 1) * (p.visibility ?? 1)
        if (a < 0.015) continue
        const par = p.hold ? 0 : 1 - p.depth
        const x = p.x + mx * 11 * par - c.x,
          y = p.y + my * 11 * par - c.y
        const size = p.drawSize ?? p.size
        const edge = Math.max(-x, -y, x - w, y - w)
        if (edge > (p.kind === 3 ? clamp(size * 1.1 + 18, 30, 96) : size + 20)) continue
        const close = 1 / (1 + 5 * par * par),
          f = a * close
        if (p.kind === 2) {
          const r = size * 0.64 + 3
          if (p.hold && p.hold.card === c) {
            this.spot(x, 1, r, r * 0.45, 0.24 * a, 0, 0.48 * a)
          } else {
            const shadow = p.front ? 0.18 : 0.48
            this.spot(x, y + size * 0.11, r, r * 0.82, 0.076 * f, 0, shadow * f)
          }
        } else if (p.kind === 3) {
          const r = clamp(size * 1.1 + 18, 30, 96)
          const hue = clamp((p.seed - 0.06) / 0.87)
          const amber = hue * hue * (3 - 2 * hue)
          const warm = amber * f,
            cool = (1 - amber) * f
          // Wide bounce through the frosted body plus a tight reflection.
          this.spot(x, y, r, r, 0.122 * warm, 0.122 * cool, 0)
          this.spot(x, y, r * 0.41, r * 0.41, 0.26 * warm, 0.26 * cool, 0)
        } else if (p.kind === 0) {
          const r = 3 + size * 0.99
          this.spot(x, y, r, r, 0, 0.095 * f, 0)
        } else if (p.kind === 1) {
          this.spot(x, y, 3 + size, 4 + size * p.aspect * 0.54, 0, 0.052 * f, 0)
        } else if (p.kind === 4) {
          const r = 4 + size * 1.15
          this.spot(x, y, r, r, (Math.abs(y) < 8 ? 0.34 : 0.1) * f, 0, 0)
        }
      }
    }
    return this.data
  }
}
