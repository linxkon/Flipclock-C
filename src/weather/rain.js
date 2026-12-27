import { bindDrops, advanceBridges, bridgeLens, releaseBridge } from './bridge.js'
import { rand, clamp } from '../environment/wind.js'
// Local coordinates keep the meniscus attached during layout transitions.
// Merge using projected area, then release once weight exceeds adhesion.
export class Rain {
  drops = []
  scale = 1
  hit(x, c) {
    const d = {
      x,
      seed: Math.random(),
      wait: 0,
      nextPin: rand(7, 24),
      y: 1.2,
      r: rand(1.1, 2.45),
      speed: 0,
      limit: rand(2.9, 4.55),
      wobble: 0,
      age: 0,
      expiry: rand(3.2, 9.5),
    }
    // Excess impacts bounce off the wet lip or feed the nearest bead.
    const cap = clamp(Math.ceil(c.w / (16 * Math.sqrt(this.scale))), 5, 27)
    if (this.drops.length < cap) this.drops.push(d)
    else {
      const nearest = this.drops.reduce((a, b) =>
        Math.abs(a.x - x) + a.y / c.w < Math.abs(b.x - x) + b.y / c.w ? a : b,
      )
      if (Math.abs(nearest.x - x) * c.w < 12 * this.scale) {
        nearest.r = Math.min(7, Math.hypot(nearest.r, d.r))
        nearest.wobble = 0.6
      }
    }
  }
  shake(power, center, radius) {
    for (const d of this.drops) {
      if (center !== undefined && Math.abs(d.x - center) > radius) continue
      d.wobble = power
      if (Math.random() < power * 0.36 && d.r > 1.6) d.speed += power * 78
    }
  }
  join = (b, d) => {
    const area = b.r ** 2 + d.r ** 2
    b.x = (b.x * b.r ** 2 + d.x * d.r ** 2) / area
    b.y = (b.y * b.r ** 2 + d.y * d.r ** 2) / area
    b.wobble = 0.9
    b.r = Math.min(7, Math.sqrt(area))
    b.speed = Math.max(d.speed, b.speed)
  }
  step(dt, c, draw, fall) {
    const drops = this.drops
    if (this.prevScale !== this.scale || Math.abs(c.w - this.width) > c.w * 0.12)
      for (const d of drops) releaseBridge(d)
    this.prevScale = this.scale
    this.width = c.w
    advanceBridges(drops, dt, c.w, this.join)
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i]
      if (d.bond) continue
      for (let j = 0; j < i; j++) {
        const b = drops[j]
        if (b.bond) continue
        if (Math.hypot((d.x - b.x) * c.w, d.y - b.y) > (d.r + b.r) * this.scale + 1.7) continue
        if (bindDrops(b, d, c.w, this.scale)) break
        this.join(b, d)
        drops.splice(i, 1)
        break
      }
    }
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i]
      d.age += dt
      if (d.bond) {
        const link = d.bond
        if (link.a === d) {
          const b = link.b
          // Sliding contacts keep moving while capillarity closes the gap.
          const v = (d.speed * d.r ** 2 + b.speed * b.r ** 2) / (d.r ** 2 + b.r ** 2)
          d.y += dt * v
          b.y += dt * v
          bridgeLens(draw, link, c.w, this.scale, c.x, c.y, 1)
          if (v > 0 && d.y > 5) {
            const width = Math.max(0.8, d.r * this.scale * 0.56)
            draw(c.x + d.x * c.w, c.y + d.y * 0.5, width * 0.5, d.y / width, d.seed, 7, 0.26)
          }
        }
        continue
      }
      d.wobble *= Math.exp(-dt * 5)
      if (d.y > d.nextPin && d.age < d.expiry + 1.5 && d.speed > 0) {
        d.nextPin += rand(13, 28)
        d.wait = rand(0.1, 0.54)
        d.speed *= 0.32
      }
      d.wait -= dt
      if (d.wait > 0) d.speed *= Math.exp(-dt * 9)
      else if (d.r > d.limit || d.age > d.expiry || d.speed > 0 || d.y > 5) {
        d.speed = clamp(d.speed + (66 + 16 * d.r) * dt, 0, 225)
        d.y += dt * d.speed
        d.x += Math.sin(d.age * 5 + d.seed * 6) * 0.008 * dt
      } else d.y = 0.46 + d.r * this.scale * (0.18 + 0.64 * d.seed)
      const x = c.x + d.x * c.w,
        y = c.y + d.y
      if (d.y > c.w * 0.13 + d.r * 2) {
        fall(x, y, d)
        drops.splice(i, 1)
        continue
      }
      const r = d.r * this.scale * (1 + d.wobble * 0.2 * Math.sin(d.age * 47))
      const neck = 1.03 + d.seed * 0.29 + d.speed * 0.005
      draw(x, y, r, neck, d.seed)
      if (d.y > 5 && d.speed > 0) {
        const width = Math.max(0.8, r * 0.56)
        draw(x, c.y + d.y * 0.5, width * 0.5, d.y / width, d.seed, 7, 0.26)
      }
      if (d.speed > 5) draw(x, y - r * 2, r * 0.38, 1.45, d.seed)
    }
  }
}
