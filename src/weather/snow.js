import { drawRelief } from './snowRelief.js'
import { GLASS_RADIUS } from '../environment/plate.js'
import { localLight, surfaceRGB } from '../environment/lighting.js'
import { clamp, rand } from '../environment/wind.js'
// Heights are normalized to tile width. Resizing and docking preserve the profile.
export class Snow {
  h = new Float32Array(144)
  loose = new Float32Array(144)
  noise = Float32Array.from(this.h, () => Math.random())
  dirty = true
  elapsed = 0
  constructor() {
    this.phase = rand(0, 6.28)
  }
  top(u) {
    return this.h[Math.round(clamp(u) * 143)]
  }
  deposit(u, w, size, wind) {
    const center = u * 143,
      r = clamp(630 / w, 2.6, 6.8) * rand(0.85, 1.45)
    for (let i = Math.max(0, Math.floor(center - r)); i <= Math.min(143, center + r); i++) {
      const t = i / 143
      const edge = clamp((Math.min(t, 1 - t) - GLASS_RADIUS + 0.025) * 27)
      const bias = 1 + Math.tanh(wind / 16) * 0.29 * (1 - 2 * t)
      const previous = this.h[i]
      const max =
        edge *
        (0.028 +
          0.006 * Math.sin(t * 17 + this.phase) +
          0.005 * Math.sin(t * 35 - this.phase) +
          this.noise[i] * 0.004) *
        bias
      this.h[i] = Math.max(
        this.h[i],
        Math.min(
          max,
          this.h[i] +
            clamp(size / w, 0.004, 0.012) *
              (0.5 + 0.5 * Math.cos((Math.PI * (center - i)) / r)) *
              bias *
              edge,
        ),
      )
      this.loose[i] += this.h[i] - previous
    }
    this.dirty = true
  }
  shed(c, u, r, power, emit) {
    let mass = 0
    for (let i = 0; i < this.h.length; i++) {
      const x = i / 143,
        falloff = clamp(1 - Math.abs(x - u) / r)
      const amount = this.h[i] * falloff * power
      if (amount <= 0) continue
      mass += amount * c.w
      if (mass > 2.2) {
        emit(c.x + x * c.w, c.y - this.h[i] * c.w, x - u)
        mass = 0
      }
      this.h[i] -= amount
      this.loose[i] = Math.max(0, this.loose[i] - amount)
      this.dirty = true
    }
  }
  step(dt, c, emit) {
    this.elapsed += dt
    if (this.elapsed < 0.22) return
    const step = this.elapsed
    this.elapsed = 0
    const h = this.h
    for (let i = 1; i < h.length - 1; i++) {
      if (Math.min(i, 143 - i) / 143 < GLASS_RADIUS - 0.025) continue
      const diff = (h[i - 1] + h[i + 1] - 2 * h[i]) * 0.046
      if (h[i] > 0 || diff > 0) this.dirty = true
      // A fraction of freshly trapped air escapes each step. The remaining
      // grains form a denser, more stable base under the next deposition.
      const settled = this.loose[i] * (1 - Math.exp(-step * 0.17))
      const melt = (h[i] * 0.012 + 0.000036) * step
      h[i] = Math.max(0, h[i] + diff - settled * 0.21 - melt)
      this.loose[i] = clamp(this.loose[i] - settled, 0, h[i])
      const slope = h[i] - Math.min(h[i - 1], h[i + 1])
      if (this.loose[i] > 0.012 && slope > 0.007 && Math.random() < 0.045)
        this.shed(c, i / 143, 0.038, 0.54, emit)
    }
  }
  paint(c, probe, crop, shade, clouds) {
    const w = c.w
    if (!this.dirty && this.w === w && this.probe === probe && this.shade === shade) return
    this.probe = probe
    this.shade = shade
    this.dirty = false
    this.w = w
    const canvas = (this.canvas ??= document.createElement('canvas'))
    if (!canvas.isConnected) {
      canvas.className = 'shelf'
      c.el.append(canvas)
    }
    const res = Math.round(clamp(w * 2, 400, 1800))
    if (canvas.width !== res) {
      canvas.width = res
      canvas.height = Math.round(res * 0.26)
    }
    const ctx = canvas.getContext('2d')
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, res, canvas.height)
    ctx.translate(0, canvas.height / 2)
    ctx.scale(res, res)
    const h = this.h
    if (!h.some((x) => x > 0)) return
    const u = ((c.x + c.w * 0.5) / innerWidth - 0.5) / crop.z + 0.5 - crop.x
    const v = (c.y / innerHeight - 0.5) / crop.z + 0.5 - crop.y
    const source = localLight(probe, u, v)
    const exposure = clamp(0.36 + 0.67 * probe.exposure, 0.54, 1)
    drawRelief(ctx, this, res, probe, u, v, w / innerWidth / crop.z, shade, clouds, c)
    const crystal = surfaceRGB(probe, source, [1.58, 1.69, 1.8], shade).join(',')
    for (let i = 0; i < 144; i++) {
      const d = h[i]
      if (d < 0.0009) continue
      const x = i / 143,
        n = this.noise[i]
      const fresh = clamp(this.loose[i] / d)
      const slope = (h[Math.min(i + 1, 143)] - h[Math.max(0, i - 1)]) * 71.5
      const incoming = probe.direction[0] - (u + ((x - 0.5) * c.w) / innerWidth / crop.z)
      const trans = clamp(0.54 + fresh * 0.19 - slope * incoming * 0.67 + n * 0.22)
      ctx.fillStyle = 'rgba(' + crystal + ',' + trans * exposure * 0.68 + ')'
      ctx.beginPath()
      ctx.ellipse(
        x,
        -d * 0.87,
        0.003 + n * 0.003,
        Math.min(d * (0.29 + 0.19 * fresh), 0.002 + n * 0.005),
        0,
        0,
        6.29,
      )
      ctx.fill()
      ctx.fillStyle = 'rgba(' + crystal + ',' + (0.18 + 0.44 * fresh) * exposure + ')'
      for (let k = 1; k <= 5; k++) {
        const j = this.noise[(i + 17 * k) % 144]
        ctx.beginPath()
        ctx.arc(x + (j - 0.5) * 0.01, d * (j * 0.76 - 0.66), 0.0007 + n * 0.001, 0, 6.29)
        ctx.fill()
      }
      if (d > 0.022 && n > 0.83) {
        ctx.fillStyle = 'rgba(' + crystal + ',.62)'
        ctx.beginPath()
        ctx.ellipse(x, d * 0.23, 0.0026, d * n * 0.16, 0, 0, 6.29)
        ctx.fill()
      }
    }
  }
  dispose() {
    this.canvas?.remove()
  }
}
