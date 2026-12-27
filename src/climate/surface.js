import { clamp } from '../environment/wind.js'
import { insetAt } from '../environment/plate.js'
import { randomSequence, vapor } from './valley.js'

// Generate the path and arrival time of each branch only once. Branches
// sprout at 60 degrees, and cannot nucleate before the parent reaches them.
export function growBranches(rng, emit) {
  function fern(x, y, angle, len, start, duration, level) {
    const count = [14, 9, 5][level]
    const dir = angle + (rng() - 0.5) * 0.09
    for (let i = 0; i < count; i++) {
      const f = i / count,
        dx = (Math.cos(angle) * len) / count,
        dy = (Math.sin(angle) * len) / count
      const t = start + duration * f
      emit(x, y, x + dx, y + dy, t, duration / count, (1 - 0.55 * f) * [1, 0.61, 0.39][level])
      x += dx
      y += dy
      angle = dir + (rng() - 0.5) * 0.14
      if (level === 2 || i === count - 1 || i === 0) continue
      for (const side of [-1, 1]) {
        if (rng() < (level === 0 ? 0.19 : 0.43)) continue
        const ratio = (0.16 + 0.27 * rng()) * (1 - 0.67 * f)
        fern(
          x,
          y,
          angle + side * (Math.PI / 3 + (rng() - 0.5) * 0.16),
          len * ratio,
          t + duration / count,
          duration * ratio * 1.15,
          level + 1,
        )
      }
    }
  }
  for (let i = 0; i < 24; i++) {
    const a = ((i + rng()) * Math.PI) / 12
    // Intersect a radial line with the rounded plate perimeter.
    const dx = Math.cos(a),
      dy = Math.sin(a)
    let lo = 0.28,
      hi = 0.72
    for (let k = 0; k < 12; k++) {
      const r = (lo + hi) / 2
      if (insetAt({ x: 0, y: 0, w: 1 }, 0.5 + dx * r, 0.5 + dy * r) > 0) lo = r
      else hi = r
    }
    const x = 0.5 + dx * lo,
      y = 0.5 + dy * lo
    const span = (i % 3 === 0 ? 0.23 : 0.085) + rng() * 0.135
    const t = i % 4 === 0 ? 0 : rng() * 0.46
    fern(x, y, a + Math.PI + (rng() - 0.5) * 1.23, span, t, span * 1.53, 0)
  }
}
// One vertical atlas holds three independent plates. Channels hold the
// spherical cap height, crystal coverage, premultiplied age and humidity.
export function makeSurface(n, ice) {
  const data = new Uint8ClampedArray(3 * n * n * 4)
  for (let card = 0; card < 3; card++) {
    const base = card * n * n
    const random = randomSequence(930521 + card * 101)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = (i + 0.5) / n,
          y = (j + 0.5) / n
        const cloud = vapor(x * 0.94 + card * 0.29, y * 0.81) + 0.52 * vapor(x * 4, y * 3 + card * 0.15)
        const humidity = 0.33 + 0.36 * cloud + 0.19 * random()
        data[4 * (base + j * n + i) + 3] = 255 * humidity
      }
    // Drop radii follow a skewed distribution: pinpricks with a few lenses.
    for (let d = 0; d < 1450; d++) {
      const x = random() * n,
        y = random() * n
      const r = Math.max(0.64, (0.002 + 0.012 * random() ** 5) * n)
      const eccentricity = 1 + 0.24 * random()
      for (
        let j = Math.max(0, Math.floor(y - r * eccentricity));
        j < Math.min(n, y + r * eccentricity);
        j++
      ) {
        for (let i = Math.max(0, Math.floor(x - r)); i < Math.min(n, x + r); i++) {
          const q = 1 - ((i + 0.5 - x) / r) ** 2 - ((j + 0.5 - y) / (r * eccentricity)) ** 2
          if (q <= 0) continue
          const k = 4 * (base + j * n + i)
          data[k] = Math.max(data[k], 255 * Math.sqrt(q) * clamp(0.38 + (54 * r) / n))
        }
      }
    }
    if (!ice) continue
    growBranches(random, (x, y, bx, by, age, dt, weight) => {
      const steps = Math.ceil(Math.hypot(bx - x, by - y) * n * 1.5)
      const radius = 0.26 + weight * n * 0.0038
      for (let s = 0; s <= steps; s++) {
        const f = s / steps,
          u = (x + (bx - x) * f) * n,
          v = (y + (by - y) * f) * n
        const birth = clamp(age + dt * f)
        for (let j = Math.max(0, Math.floor(v - radius)); j < Math.min(n, v + radius + 1); j++)
          for (let i = Math.max(0, Math.floor(u - radius)); i < Math.min(n, u + radius + 1); i++) {
            const k = 4 * (base + j * n + i)
            const alpha =
              255 * clamp(radius + 0.55 - Math.hypot(i + 0.5 - u, j + 0.5 - v)) * (0.58 + 0.42 * weight)
            if (alpha > data[k + 1]) {
              data[k + 1] = alpha
              data[k + 2] = alpha * birth
            }
          }
      }
    })
  }
  return new Uint8Array(data.buffer)
}

export const MASK = 96
export class WipeField {
  heat = new Float32Array(MASK * MASK * 3)
  bytes = new Uint8Array(this.heat.length)
  active = false
  revision = 0
  // Swept capsule in plate-local space. Sample the entire segment even if
  // pointer events arrive more slowly than the hand moves.
  stroke(card, x0, y0, x1, y1, radius) {
    const dx = x1 - x0,
      dy = y1 - y0,
      length = dx * dx + dy * dy
    const left = Math.max(0, Math.floor((Math.min(x0, x1) - radius) * MASK))
    const top = Math.max(0, Math.floor((Math.min(y0, y1) - radius) * MASK))
    const right = Math.min(MASK, (Math.max(x0, x1) + radius) * MASK)
    const bottom = Math.min(MASK, (Math.max(y0, y1) + radius) * MASK)
    let hit = false
    for (let j = top; j < bottom; j++)
      for (let i = left; i < right; i++) {
        const x = (i + 0.5) / MASK,
          y = (j + 0.5) / MASK
        const f = length ? clamp(((x - x0) * dx + (y - y0) * dy) / length) : 0
        const r = Math.hypot(x - x0 - f * dx, y - y0 - f * dy) / radius
        if (r >= 1 || insetAt({ x: 0, y: 0, w: 1 }, x, y) < 0) continue
        const k = (card * MASK + j) * MASK + i
        const v = clamp((1 - r) * 3)
        this.heat[k] = Math.max(this.heat[k], v * v * (3 - 2 * v))
        this.bytes[k] = Math.round(255 * this.heat[k])
        hit = true
      }
    if (hit) {
      this.active = true
      this.revision++
    }
  }
  cool(dt, seconds) {
    if (!this.active || dt <= 0) return
    this.active = false
    for (let k = 0; k < this.heat.length; k++) {
      if (!this.heat[k]) continue
      this.heat[k] = Math.max(0, this.heat[k] - dt / seconds)
      this.bytes[k] = Math.round(255 * this.heat[k])
      if (this.bytes[k]) this.active = true
    }
    this.revision++
  }
}
export class Surface {
  mask = new WipeField()
  age = 0
  constructor(mode, quality) {
    this.ice = mode === 'frost'
    this.n = [160, 256, 384][quality]
    this.atlas = makeSurface(this.n, this.ice)
  }
  advance(dt) {
    this.age += dt
    this.mask.cool(dt, this.ice ? 19 : 11)
  }
  get growth() {
    return clamp(this.ice ? 0.135 + this.age / 32 : 0.57 + this.age / 12)
  }
  wipe(tiles, a, b) {
    for (const [i, { el }] of tiles.entries()) {
      const { left, top, width: w } = el.getBoundingClientRect()
      if (!w) continue
      const radius = clamp(w * 0.113, 14, 46) / w
      this.mask.stroke(i, (a.x - left) / w, (a.y - top) / w, (b.x - left) / w, (b.y - top) / w, radius)
    }
  }
}
