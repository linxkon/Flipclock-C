import { clamp } from '../environment/wind.js'

export const seasonal = (mode) => mode === 'fog' || mode === 'frost'
export function randomSequence(seed) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
}
const smooth = (t) => t * t * (3 - 2 * t)
const lerp = (a, b, k) => a + (b - a) * k
function noise(grid, size, x, y) {
  const i = Math.floor(x),
    j = Math.floor(y),
    mask = size - 1
  const a = i & mask,
    b = (i + 1) & mask,
    c = (j & mask) * size,
    d = ((j + 1) & mask) * size
  const f = smooth(x - i)
  return lerp(lerp(grid[c + a], grid[c + b], f), lerp(grid[d + a], grid[d + b], f), smooth(y - j))
}
// A periodic, band-limited noise tile is shared by the WebGL and 2D paths.
// Each moving bank uses a different scale, wind velocity and domain warp.
export const SIDE = 256
let cloud
export function cloudNoise() {
  if (cloud) return cloud
  const rng = randomSequence(95073)
  const sum = new Float32Array(SIDE * SIDE)
  let gain = 1
  for (let size = 4; size <= 128; size *= 2) {
    const grid = Float32Array.from({ length: size * size }, rng)
    for (let y = 0; y < SIDE; y++)
      for (let x = 0; x < SIDE; x++)
        sum[x + y * SIDE] += (noise(grid, size, (x * size) / SIDE, (y * size) / SIDE) - 0.5) * gain
    gain *= 0.54
  }
  cloud = Uint8Array.from(sum, (v) => 255 * clamp(0.5 + v * 0.8))
  return cloud
}
export function vapor(x, y) {
  return noise(cloudNoise(), SIDE, x * SIDE, y * SIDE) / 255
}
export function valleyStrength(depth, trust) {
  const valley = smooth(clamp((depth - 0.07) / 0.19)) * (1 - smooth(clamp((depth - 0.37) / 0.31)))
  return lerp(0.44, 0.025 + valley * 0.975, trust)
}
export function density(x, y, t) {
  const bend = vapor(0.35 * x - 0.008 * t, 0.77 * y + 0.003 * t) - 0.5
  const a = vapor(x * 0.68 - 0.015 * t, y * 2.45 + 0.22 * bend)
  const b = vapor(x * 1.27 - 0.032 * t + 0.12 * a, y * 5.34 - 0.16 * bend + 0.006 * t)
  const c = vapor(x * 2.73 - 0.041 * t, y * 8.25 + 0.18 * b + 0.3)
  const bank = y - 0.055 * bend - 0.066 * (a - 0.5)
  const envelope = Math.exp(-((bank - 0.55) ** 2) * 14) + 0.58 * Math.exp(-((bank - 0.77) ** 2) * 61)
  return clamp((0.11 + 0.89 * smooth(clamp((0.52 * a + 0.32 * b + 0.16 * c - 0.23) / 0.54))) * envelope)
}

export class CanvasValley {
  canvas = document.createElement('canvas')
  last = -1
  draw(view, fade, crop, time) {
    const { ctx, w, h, terrain, probe } = view
    // The haze has low spatial frequency, so interpolate a small raster.
    if (this.last < 0 || time < this.last || time - this.last >= 0.067 || this.w !== w || this.h !== h) {
      this.last = time
      this.w = w
      this.h = h
      const k = Math.min(1, 272 / Math.max(w, h)),
        cw = Math.max(1, Math.round(w * k)),
        ch = Math.max(1, Math.round(h * k))
      if (!this.img || this.canvas.width !== cw || this.canvas.height !== ch) {
        this.canvas.width = cw
        this.canvas.height = ch
        this.g = this.canvas.getContext('2d')
        this.img = this.g.createImageData(cw, ch)
      }
      const out = this.img.data
      const cold = view.mode === 'frost'
      const colors = (cold ? [151, 194, 220] : [195, 202, 206]).map(
        (v, n) => (1 - view.shadeAmount * 0.63) * (v + 32 * Math.sqrt(probe.sky[n])),
      )
      for (let j = 0; j < ch; j++)
        for (let i = 0; i < cw; i++) {
          const x = ((i + 0.5) / cw - 0.5) / crop.z + 0.5 - crop.x
          const y = ((j + 0.5) / ch - 0.5) / crop.z + 0.5 - crop.y
          const idx = (j * cw + i) * 4
          let weight = 0.44
          if (terrain) {
            const { map, rect } = terrain
            const col = Math.min(map.width - 1, Math.floor(clamp(rect[0] + rect[2] * x) * map.width))
            const row = Math.min(map.height - 1, Math.floor(clamp(rect[1] + rect[3] * y) * map.height))
            const at = 4 * (col + row * map.width)
            weight = valleyStrength(map.data[at] / 255, map.data[at + 1] / 255)
          }
          const amount = density((x * w) / h, y, time) * weight * (cold ? 0.48 : 1)
          for (let n = 0; n < 3; n++) out[idx + n] = colors[n]
          out[idx + 3] = 255 * clamp(amount)
        }
      this.g.putImageData(this.img, 0, 0)
    }
    ctx.save()
    ctx.globalAlpha = fade
    ctx.drawImage(this.canvas, 0, 0, w, h)
    ctx.restore()
  }
}
