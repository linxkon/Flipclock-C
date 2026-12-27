import { bindDrops, advanceBridges, bridgeLens, releaseBridge } from './bridge.js'
import { insetAt } from '../environment/plate.js'
import { clamp, rand } from '../environment/wind.js'

// Positions live on the viewing pane. Store the radius at 100% so scaling
// doesn't change the mass of a drop or restart its adhesion timer.
function droplet(x, y, r, initial) {
  return {
    x,
    y,
    r,
    vx: 0,
    vy: 0,
    seed: Math.random(),
    phase: rand(0, 6.28),
    age: initial ? rand(1, 9) : 0,
    life: rand(19, 58),
    pin: rand(3.1, 6.8),
    wait: initial ? rand(0, 4) : rand(0.7, 7),
    run: 0,
    strain: 0,
    residue: rand(6, 22),
  }
}

export function coalesce(a, b) {
  const area = a.r * a.r + b.r * b.r
  const k = (b.r * b.r) / area
  for (const key of ['x', 'y', 'vx', 'vy']) a[key] += (b[key] - a[key]) * k
  a.r = Math.sqrt(area)
  a.strain = 1
  a.life = Math.max(a.age + 9, a.life)
  a.wait = Math.min(a.wait, 0.24)
  a.run = Math.max(a.run, b.run)
}

export class WindowRain {
  drops = []
  film = []
  // Reuse linked buckets. One pointer per bead, no arrays per occupied cell.
  heads = new Int32Array(0)
  links = new Int32Array(0)
  keep = []
  extra = []
  join = (a, d) => {
    coalesce(a, d)
    if (a.r > 10 * this.unit) {
      a.r = 10 * this.unit
      a.run = 1.1
    }
  }
  configure(w, h, quality, strength, scale) {
    const initial = !this.w
    if (this.scale !== scale || this.w !== w || this.h !== h)
      for (const d of this.drops) releaseBridge(d)
    const unit = clamp(Math.sqrt((w * h) / 1e6), 0.79, 1.44)
    if (!initial && (this.w !== w || this.h !== h)) {
      for (const d of this.drops) {
        d.x *= w / this.w
        d.y *= h / this.h
        d.r *= unit / this.unit
        d.trail = null
      }
      this.film.length = 0
    }
    this.w = w
    this.h = h
    this.scale = scale
    this.unit = unit
    const prev = this.target
    this.target = Math.round(
      clamp(
        295 * ((w * h) / 1e6) ** 0.68 * [0.64, 1, 1.28][quality] * (0.33 + strength * 0.012),
        36,
        660,
      ),
    )
    if (this.target < prev && this.drops.length > this.target) {
      for (let i = this.target; i < this.drops.length; i++) releaseBridge(this.drops[i])
      this.drops.length = this.target
    }
    if (initial || this.target !== prev) while (this.drops.length < this.target) this.add(initial)
  }
  add(initial) {
    // Numerous condensation beads and a small, optically legible large tail.
    const r = (0.72 + Math.random() ** 3.6 * 6.8) * this.unit
    this.drops.push(droplet(rand(0, this.w), rand(-8, this.h), r, initial))
  }
  disturb(x, y, radius, u, v, power) {
    for (const d of this.drops) {
      const dx = d.x - x,
        dy = d.y - y
      const force = power * clamp(1 - (dx * dx + dy * dy) / (radius * radius)) ** 2
      if (!force) continue
      d.vx = clamp(d.vx + u * force, -230, 230)
      d.vy = clamp(d.vy + v * force, -150, 270)
      d.strain = Math.min(1, d.strain + force * 0.024)
      if (force > 8 && d.r > 2.3 * this.unit) {
        d.run = 0.35
        d.wait = 0
      }
    }
  }
  sweep(s) {
    const radius = 22 + s.p * 0.12
    this.disturb(s.x, s.y, radius, s.u, s.v, s.p * 1.8)
    for (const f of this.film) {
      const dx = f.x - s.x,
        dy = f.y - s.y
      f.life *= clamp((dx * dx + dy * dy) / (radius * radius))
    }
  }
  shake(c, power) {
    this.disturb(c.x + c.w * 0.5, c.y + c.w * 0.32, c.w * 0.82, 0, 1, power * 61)
  }
  merge(dt) {
    advanceBridges(this.drops, dt, 1, this.join)
    // Each accepted radius is <= 10 units. A 3x3 neighbourhood covers contact.
    const cell = 22 * this.unit * this.scale,
      cols = Math.ceil(this.w / cell) + 8
    const count = cols * (Math.ceil(this.h / cell) + 10)
    if (this.heads.length < count) this.heads = new Int32Array(count)
    if (this.links.length < this.drops.length) this.links = new Int32Array(this.drops.length + 32)
    const heads = this.heads,
      links = this.links,
      keep = this.keep
    heads.fill(-1, 0, count)
    keep.length = 0
    for (const d of this.drops) {
      if (d.bond) {
        links[keep.length] = -1
        keep.push(d)
        continue
      }
      const col = clamp(Math.floor(d.x / cell) + 4, 1, cols - 2)
      const row = clamp(Math.floor(d.y / cell) + 5, 1, count / cols - 2)
      const id = col + row * cols
      let joined = false
      outer: for (let y = -1; y <= 1; y++)
        for (let x = -1; x <= 1; x++) {
          for (let j = heads[id + y * cols + x]; j >= 0; j = links[j]) {
            const a = keep[j]
            if (a.bond) continue
            const r = (a.r + d.r + 0.14 * Math.min(a.r, d.r)) * this.scale
            if ((d.x - a.x) ** 2 + (d.y - a.y) ** 2 > r * r || d.age < 0.16 || a.age < 0.16) continue
            if (bindDrops(a, d, 1, this.scale)) break outer
            this.join(a, d)
            joined = true
            break outer
          }
        }
      if (joined) continue
      links[keep.length] = heads[id]
      heads[id] = keep.length
      keep.push(d)
    }
    this.keep = this.drops
    this.drops = keep
  }
  step(dt, rate = 1) {
    const extra = this.extra
    extra.length = 0
    for (const d of this.drops) {
      d.age += dt
      d.wait -= dt
      d.strain *= Math.exp(-6 * dt)
      const x = d.x,
        y = d.y,
        r = d.r / this.unit
      if (d.wait <= 0 && d.run <= 0 && r > d.pin) {
        d.run = rand(0.32, 1.4)
        d.pin = rand(2.8, 6.4)
      }
      if (d.run > 0) {
        d.run -= dt
        const terminal = clamp((r - 1.4) * 33, 12, 248) * this.unit
        d.vy += (terminal - d.vy) * (1 - Math.exp(-dt * 2.8))
        d.vx += Math.sin(d.phase + d.age * 4.7 + y * 0.035) * dt * 74
        if (d.run <= 0) d.wait = rand(0.35, 4.1)
      } else d.vy *= Math.exp(-dt * 10)
      d.vx *= Math.exp(-dt * 6)
      d.x += dt * d.vx
      d.y += dt * d.vy
      const travel = Math.hypot(d.x - x, d.y - y)
      if (travel > dt * 10 && r > 1.35) {
        const width = d.r * (0.55 + d.seed * 0.42)
        // Join short steps into one ribbon segment, independent of frame rate.
        if (!d.trail || d.trail.length > Math.max(width, 4) || d.trail.life < 0.78) {
          d.trail = { fromX: x, fromY: y, width, life: 1, seed: d.seed }
          this.film.push(d.trail)
        }
        const f = d.trail
        f.x = (f.fromX + d.x) * 0.5
        f.y = (f.fromY + d.y) * 0.5
        f.length = Math.hypot(d.x - f.fromX, d.y - f.fromY)
        f.angle = -Math.atan2(d.x - f.fromX, d.y - f.fromY)
        d.r *= Math.exp((-travel * 0.00094) / this.unit)
        d.residue -= travel
        if (d.residue <= 0 && r > 2.5) {
          const rr = rand(0.55, 1.32) * this.unit
          extra.push(droplet(x + rand(-0.28, 0.28) * d.r, y, rr, false))
          d.r = Math.sqrt(d.r * d.r - rr * rr)
          d.residue = rand(12, 40) * this.unit
        }
      }
    }
    for (const f of this.film) f.life -= dt * (0.3 + f.seed * 0.26)
    let kept = 0
    for (let i = Math.max(0, this.film.length - 480); i < this.film.length; i++) {
      const f = this.film[i]
      if (f.life > 0) this.film[kept++] = f
    }
    this.film.length = kept
    kept = 0
    for (const d of this.drops) {
      if (d.age < d.life && d.y < this.h + 24 && d.x > -30 && d.x < this.w + 30) this.drops[kept++] = d
      else releaseBridge(d)
    }
    this.drops.length = kept
    for (const d of extra) {
      if (this.drops.length + 1 > this.target * 1.13) break
      this.drops.push(d)
    }
    this.merge(dt)
    // Let existing droplets drain naturally during a lull. Replenish
    // gradually so a returning shower cannot repaint the pane in one tick.
    const desired = Math.round(this.target * (0.46 + 0.54 * rate))
    let budget = rate === 1 ? this.target : Math.max(1, Math.ceil(dt * this.target * 0.115))
    while (this.drops.length < desired && budget-- > 0) this.add(false)
  }
  draw(emit, cards) {
    for (const f of this.film) {
      const w = f.width * this.scale
      emit(f.x, f.y, w * 0.5, 1 + f.length / w, f.seed, 7, f.life * 0.55, f.angle)
    }
    for (const d of this.drops) {
      const r = d.r * this.scale
      if (d.bond && d.bond.a !== d) continue
      const stretch = clamp(Math.hypot(d.vx, d.vy) / 210)
      const wobble = d.strain * 0.16 * Math.sin(d.age * 41 + d.phase)
      const aspect = 1 + d.seed * 0.19 + stretch * 0.84 + wobble
      let cover = 0
      for (const c of cards) {
        const inset = insetAt(c, d.x, d.y)
        cover = Math.max(cover, clamp(0.5 + inset / Math.max(14, 3 * r)))
      }
      const visibility = clamp(d.age * 3) * clamp(d.life - d.age) * (1 - 0.72 * cover)
      if (d.bond) {
        bridgeLens(emit, d.bond, 1, this.scale, 0, 0, visibility)
        continue
      }
      emit(
        d.x,
        d.y,
        r / Math.sqrt(aspect),
        aspect,
        d.seed,
        5,
        visibility,
        -Math.atan2(d.vx, Math.max(30, d.vy)) * 0.77,
      )
    }
  }
}
